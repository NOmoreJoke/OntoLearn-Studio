"""Handshake, idle notification and shutdown over the real serve loop."""

import asyncio
import json
import queue
import signal
from types import SimpleNamespace
from uuid import uuid4

import pytest
from ontolearn_engine import coordinator as runtime


@pytest.mark.parametrize("end", ["eof", "malformed", "terminate"])
def test_idle_session_waits_for_input_and_shutdown(tmp_path, monkeypatch, end):
    commands = queue.Queue()
    replies = []
    ticks = []
    sent = set()
    notified = set()
    nonce = str(uuid4())

    def send(method, params):
        request = {
            "kind": "request",
            "id": str(uuid4()),
            "protocolVersion": 2,
            "engineSessionId": replies[0]["engineSessionId"] if replies else None,
            "method": method,
            "params": params,
        }
        commands.put(json.dumps(request).encode() + b"\n")

    class InputReady(asyncio.Event):
        def set(self):
            notified.add(len(replies))
            super().set()

        async def wait(self):
            # Drive the reader only when the consumer is about to suspend.
            stage = len(replies)
            if stage not in sent:
                sent.add(stage)
                if stage == 1:
                    send("session.ping", {"nonce": nonce})
                elif end == "terminate":
                    signal.getsignal(signal.SIGTERM)(signal.SIGTERM, None)
                else:
                    commands.put(b"" if end == "eof" else b"not-json\n")
            return await super().wait()

    original = runtime.Coordinator.tick

    async def tick(self):
        if self.session:
            ticks.append(len(replies))
            assert len(ticks) == len(replies), "idle loop scheduled another empty job scan"
        await original(self)

    monkeypatch.setattr(
        runtime,
        "os",
        SimpleNamespace(
            read=lambda *_: commands.get(timeout=5),
            environ={"ONTOLEARN_DB_PATH": str(tmp_path / "idle.sqlite")},
        ),
    )
    monkeypatch.setattr(runtime, "sys", SimpleNamespace(stdin=SimpleNamespace(fileno=lambda: 123)))
    monkeypatch.setattr(runtime.Coordinator, "tick", tick)
    monkeypatch.setattr(runtime.Coordinator, "_emit", staticmethod(replies.append))
    monkeypatch.setattr(runtime.asyncio, "Event", InputReady)
    send("hello", {"supportedVersions": [2], "clientId": str(uuid4())})

    async def run():
        async with asyncio.timeout(5):
            return await runtime.serve()

    try:
        state = asyncio.run(run())
    finally:
        commands.put(b"")  # Release a synthetic read left open for SIGTERM or failure.
    assert ticks == [1, 2] and sent == {1, 2}
    assert notified == sent  # Fallback signal checks alone must not drive the inbox.
    assert replies[0]["ok"] and replies[1]["result"] == {"nonce": nonce}
    assert state["stopRequested"] and state["queryCleanupSettled"]
    if end != "terminate":
        assert state["settled"]
