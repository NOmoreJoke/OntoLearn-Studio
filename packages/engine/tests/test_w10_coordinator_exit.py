"""W10-2 W-PYI-EXIT-RACE coordinator shutdown and open-stdin exit stress tests."""

import asyncio
import json
import os
import subprocess
import sys
import threading
import time
from types import SimpleNamespace
from uuid import uuid4

import pytest
from ontolearn_engine import coordinator as runtime
from ontolearn_engine.process_environment import worker_environment


@pytest.mark.skipif(os.name != "posix", reason="POSIX select() wakeup test")
def test_coordinator_serve_exits_cleanly_with_open_stdin_pipe_stress(tmp_path, monkeypatch):
    actual_thread = threading.Thread
    monkeypatch.setenv("ONTOLEARN_DB_PATH", str(tmp_path / "exit-stress.sqlite"))
    monkeypatch.setenv("ONTOLEARN_ALLOWED_PROJECTS", "[]")

    for _ in range(10):
        read_fd, write_fd = os.pipe()
        started = threading.Event()

        def thread_factory(*args, _started=started, **kwargs):
            thread = actual_thread(*args, **kwargs)
            _started.set()
            return thread

        async def tick(self, _started=started):
            if _started.is_set():
                self.closed = True
            else:
                await asyncio.sleep(0.001)

        monkeypatch.setattr(runtime.threading, "Thread", thread_factory)
        monkeypatch.setattr(runtime.sys, "stdin", SimpleNamespace(fileno=lambda fd=read_fd: fd))
        monkeypatch.setattr(runtime.Coordinator, "tick", tick)
        try:
            observed = asyncio.run(runtime.serve(profile="business3"))
            assert observed["threadCreated"] is True
            assert observed["threadStarted"] is True
            assert observed["stopRequested"] is True
            assert observed["readerStopped"] is True
            assert observed["threadFinished"] is True
            assert observed["threadAlive"] is False
            assert observed["settled"] is True
        finally:
            os.close(read_fd)
            os.close(write_fd)


def test_subprocess_exits_cleanly_even_when_stdin_pipe_remains_open(tmp_path):
    command = (
        [os.environ["ONTOLEARN_TEST_ENGINE"]]
        if os.environ.get("ONTOLEARN_TEST_ENGINE")
        else [sys.executable, "-I", "-m", "ontolearn_engine"]
    )
    process = subprocess.Popen(
        command,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=worker_environment()
        | {
            "ONTOLEARN_DB_PATH": str(tmp_path / "open-stdin-exit.sqlite"),
            "ONTOLEARN_ALLOWED_PROJECTS": "[]",
        },
    )
    try:
        frame = {
            "kind": "request",
            "id": str(uuid4()),
            "protocolVersion": 2,
            "engineSessionId": None,
            "method": "health",
            "params": {},
        }
        process.stdin.write(json.dumps(frame).encode() + b"\n")
        process.stdin.flush()
        reply = json.loads(process.stdout.readline())
        assert reply["ok"] is False
        assert reply["error"]["code"] == "HANDSHAKE_REQUIRED"

        started = time.monotonic()
        assert process.wait(timeout=7) == 0
        assert time.monotonic() - started < 6.5
        assert process.stderr.read() == b""
    finally:
        if process.poll() is None:
            process.kill()
            process.wait(timeout=3)
        if process.stdin:
            try:
                process.stdin.close()
            except OSError:
                pass
        if process.stdout:
            process.stdout.close()
        if process.stderr:
            process.stderr.close()


def test_coordinator_falls_back_to_os_read_when_monkeypatched(tmp_path, monkeypatch):
    actual_thread = threading.Thread
    started = threading.Event()
    read_fd_seen = []

    def thread_factory(*args, **kwargs):
        thread = actual_thread(*args, **kwargs)
        started.set()
        return thread

    def fake_read(_fd, _size):
        read_fd_seen.append(_fd)
        return b""

    def failing_select(*_args, **_kwargs):
        raise AssertionError("select.select must be bypassed when os.read is monkeypatched")

    async def tick(self):
        if started.is_set() and read_fd_seen:
            self.closed = True
        else:
            await asyncio.sleep(0.001)

    monkeypatch.setattr(runtime.select, "select", failing_select)
    monkeypatch.setattr(runtime.threading, "Thread", thread_factory)
    monkeypatch.setattr(runtime.os, "read", fake_read)
    monkeypatch.setattr(runtime.sys, "stdin", SimpleNamespace(fileno=lambda: 0))
    monkeypatch.setattr(runtime.Coordinator, "tick", tick)
    monkeypatch.setenv("ONTOLEARN_DB_PATH", str(tmp_path / "fallback-exit.sqlite"))
    monkeypatch.setenv("ONTOLEARN_ALLOWED_PROJECTS", "[]")

    observed = asyncio.run(runtime.serve(profile="business3"))
    assert read_fd_seen == [0]
    assert observed["readerStopped"] is True
    assert observed["threadFinished"] is True
    assert observed["threadAlive"] is False
    assert observed["settled"] is True
