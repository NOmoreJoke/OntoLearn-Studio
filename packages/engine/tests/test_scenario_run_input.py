"""Count input materializations inside the scenario service, excluding host admission."""

from contextlib import contextmanager
from unittest.mock import patch

import pytest
from ontolearn_engine.job_store import JobFault
from ontolearn_engine.scenario import service
from test_w4_a2_harness import (
    before_run,
    commit_changeset,
    create_scenario,
    exchange,
    ok,
    prepared_project,
    runtime,
    uid,
)


@pytest.fixture
def scenario(tmp_path):
    with runtime(tmp_path) as (actor, store):
        project, revision, snapshot_id = prepared_project(actor, store)
        created = ok(create_scenario(actor, project, revision, snapshot_id))
        yield (
            actor,
            store,
            {
                "projectId": project,
                "scenarioId": created["scenario"]["identity"]["scenarioId"],
                "projectVersion": revision,
                "inputSnapshotId": snapshot_id,
            },
        )


def _request(actor, base, **extra):
    operation = uid()
    receipt = ok(
        before_run(actor, base["projectId"], operation, base["projectVersion"], domain="scenario")
    )
    return {**base, "runId": uid(), "operationId": operation, **extra}, receipt["checkpointRef"]


@contextmanager
def _expect_work(store, *, reads, ports):
    with (
        patch.object(store, "_state", wraps=store._state) as state,
        patch.object(service, "_WirePorts", wraps=service._WirePorts) as wire,
    ):
        yield
    assert state.call_count == reads
    assert wire.call_count == ports


def _cancel_after_first_round(scenario, monkeypatch):
    actor, store, base = scenario
    project = base["projectId"]
    source, _ = _request(actor, base)

    def cancel_after_commit():
        if service._round_entries(store, project, source):
            store._scenario_cancel_poll = None
            ok(
                exchange(
                    actor,
                    "project.scenario.cancel",
                    {
                        "projectId": project,
                        "scenarioId": base["scenarioId"],
                        "runId": source["runId"],
                        "operationId": uid(),
                    },
                )
            )

    monkeypatch.setattr(store, "_scenario_cancel_poll", cancel_after_commit, raising=False)
    cancelled = ok(exchange(actor, "project.scenario.run", source))["run"]
    assert cancelled["status"] == "cancelled"
    return cancelled


def test_resume_rejects_unknown_checkpoint_without_claiming_the_run(scenario, monkeypatch):
    actor, store, base = scenario
    cancelled = _cancel_after_first_round(scenario, monkeypatch)
    params, _ = _request(actor, base, sourceRunId=cancelled["runId"], checkpointRef="0" * 64)
    with _expect_work(store, reads=1, ports=1), pytest.raises(JobFault, match="IDENTITY_CONFLICT"):
        service.dispatch(
            store, "project.scenario.resume", params, {"hostClientId": actor.host_client_id}
        )
    assert service.load_run(store, base["projectId"], params["runId"]) is None


@pytest.mark.parametrize("resume", [False, True], ids=["run", "resume"])
def test_run_uses_one_input_and_replays_without_rebuilding(scenario, monkeypatch, resume):
    actor, store, base = scenario
    project = base["projectId"]
    origin = {"hostClientId": actor.host_client_id}
    internal = store._project(project)
    before = store._snapshot_projection(internal)
    method = "project.scenario.run"
    params, checkpoint = _request(actor, base)
    if resume:
        whole = ok(exchange(actor, method, params))["run"]
        cancelled = _cancel_after_first_round(scenario, monkeypatch)
        assert cancelled["rounds"] == whole["rounds"][:1]
        method = "project.scenario.resume"
        params, checkpoint = _request(
            actor, base, sourceRunId=cancelled["runId"], checkpointRef=cancelled["checkpointRef"]
        )

    with _expect_work(store, reads=1, ports=1):
        result = service.dispatch(store, method, params, origin)
    assert result["beforeRunCheckpointRef"] == checkpoint
    assert result["run"]["status"] == "succeeded"
    assert result["run"]["lastCommittedRound"] == 2
    if resume:
        assert result["resumedFrom"] == cancelled["checkpointRef"]
        assert result["run"]["rounds"] == whole["rounds"][1:]
    with _expect_work(store, reads=0, ports=0):
        assert service.dispatch(store, method, params, origin) == result
        with pytest.raises(JobFault, match="IDENTITY_CONFLICT"):
            service.dispatch(store, method, {**params, "runId": uid()}, origin)
    assert store._snapshot_projection(internal) == before


def test_run_rejects_bad_receipt_snapshot_or_revision_before_building_ports(scenario):
    actor, store, base = scenario
    params, _ = _request(actor, base)
    project = base["projectId"]

    def rejected(request, code, reads):
        with _expect_work(store, reads=reads, ports=0), pytest.raises(JobFault, match=code):
            service.dispatch(
                store, "project.scenario.run", request, {"hostClientId": actor.host_client_id}
            )
        assert service.load_run(store, project, params["runId"]) is None

    rejected({**params, "operationId": uid()}, "IDENTITY_CONFLICT", 0)
    rejected({**params, "inputSnapshotId": "0" * 64}, "IDENTITY_CONFLICT", 1)
    commit_changeset(
        actor, store, project, {"definitions": [{"layer": "ontology", "id": "new", "value": {}}]}
    )
    rejected(params, "REVISION_CONFLICT", 0)
