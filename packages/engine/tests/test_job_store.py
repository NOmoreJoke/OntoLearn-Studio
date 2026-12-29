"""Real S2 SQLite evidence, faults, fencing and immutable pagination; no GUI."""

import importlib.util
import json
import sqlite3
import subprocess
import sys
from copy import deepcopy
from pathlib import Path
from uuid import uuid4

import pytest
from ontolearn_engine.job_store import JobFault, JobStore
from ontolearn_engine.storage import Store, digest

ROOT = Path(__file__).resolve().parents[3]
SPEC = importlib.util.spec_from_file_location(
    "storage_contract", ROOT / "packages/contracts/python/contract_v2.py"
)
CONTRACT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CONTRACT)
IMPL = {
    "engineVersion": "0.1.0",
    "executionSemanticsVersion": "test-v1",
    "dependencyLockHash": "a" * 64,
}
LIMITS = {
    "startupMs": 10000,
    "handshakeMs": 5000,
    "requestMs": 5000,
    "heartbeatMs": 10000,
    "cancelGraceMs": 5000,
    "totalMs": 120000,
    "maxFrameBytes": 262144,
    "maxQueuedJobs": 32,
    "maxConcurrentJobs": 2,
    "maxPageItems": 100,
    "maxPageBytes": 131072,
    "maxWorkerMemoryBytes": 536870912,
}


def uid():
    return str(uuid4())


def row(i, cells=None):
    return {"rowId": uid(), "ordinal": i, "cells": cells if cells is not None else [i]}


@pytest.fixture
def store(tmp_path):
    s = JobStore(tmp_path / "test.sqlite", contract=CONTRACT)
    s.create_project("legacy-project")
    s.project = s.public_project("legacy-project")
    yield s
    s.close()


def create(s, capability="test.read", parameters=None, plan=None, operation=None, project=None):
    project = project or s.project
    snap = s.project_get(project)
    input_ = {
        "inputSnapshotId": snap["inputSnapshotId"],
        "scope": "scenario" if capability == "test.rounds" else "asserted",
        "definitionId": "probe",
        "parametersHash": s.put_blob(project, parameters if parameters is not None else {}),
        "derivedResultIds": [],
        "preparedPlanRef": None,
    }
    confirm = None
    if capability == "test.atomic":
        prepared = s.prepare_plan(
            project, snap["projectRevision"], plan or {}, actor=uid(), permission="write"
        )
        input_["preparedPlanRef"] = prepared["preparedPlanRef"]
        confirm = prepared["confirmationRef"]
    return s.create_job(project, operation or uid(), capability, input_, confirm, IMPL, LIMITS)


def test_input_fingerprint_global_claim_and_mapping(store):
    s = store
    job = create(s, parameters={"workMs": 1})
    assert s.public_project("legacy-project") == s.project
    assert s._project(s.project) == "legacy-project"
    assert CONTRACT.validate("job", job)
    assert (
        s.create_job(
            s.project, job["operationId"], job["capability"], job["input"], None, IMPL, LIMITS
        )
        == job
    )
    for change in [
        {"definitionId": "other"},
        {"parametersHash": s.put_blob(s.project, {"workMs": 2})},
    ]:
        with pytest.raises(JobFault, match="IDENTITY_CONFLICT"):
            s.create_job(
                s.project,
                job["operationId"],
                job["capability"],
                {**job["input"], **change},
                None,
                IMPL,
                LIMITS,
            )
    s.create_project("second")
    second = s.public_project("second")
    with pytest.raises(JobFault, match="IDENTITY_CONFLICT"):
        create(s, operation=job["operationId"], project=second)
    with pytest.raises(JobFault, match="NOT_FOUND"):
        s.get_job(second, job["jobId"])
    assert s._db.execute("SELECT count(*) FROM operation_claims").fetchone()[0] == 1
    with pytest.raises(sqlite3.IntegrityError):
        s._db.execute("UPDATE jobs SET context='{}' WHERE id=?", (job["jobId"],))


@pytest.mark.parametrize(
    "parameters",
    [
        [],
        {"arbitrary": True},
        {"workMs": True},
        {"workMs": 10001},
        {"maxRounds": 0},
        {"events": ["a", "a"]},
        {"events": [1]},
        {"rows": [{"cells": ["bad"]}]},
        {"allocateBytes": 2147483649},
    ],
)
def test_test_parameter_bounds_have_no_claim(store, parameters):
    with pytest.raises(JobFault, match="INVALID_REQUEST"):
        create(store, parameters=parameters)
    assert store._db.execute("SELECT count(*) FROM jobs").fetchone()[0] == 0


def test_confirmation_bound_full_plan_and_preview_rollback(store):
    s = store
    plan = {"definitions": [{"layer": "rule", "id": "new", "value": {"enabled": True}}]}
    old = s.state("legacy-project")
    job = create(s, "test.atomic", plan=plan)
    assert s.revision("legacy-project") == 0
    assert s.state("legacy-project") == old
    assert s.marker("legacy-project", job["operationId"]) is None
    for bad in [
        {**job["input"], "preparedPlanRef": "0" * 64},
        {**job["input"], "definitionId": "different"},
    ]:
        with pytest.raises(JobFault, match="IDENTITY_CONFLICT"):
            s.create_job(
                s.project,
                job["operationId"],
                "test.atomic",
                bad,
                job["confirmationRef"],
                IMPL,
                LIMITS,
            )
    s.start_job(job["jobId"])
    success = s.commit_job(job["jobId"])
    assert success["state"] == "succeeded"
    assert s.revision("legacy-project") == 1
    marker = s.operation_get(s.project, job["operationId"])
    assert CONTRACT.validate("commitMarker", marker)
    assert marker["planHash"] == digest(s.job_context(job["jobId"])["plan"])
    result = s.result_get(s.project, success["resultRef"]["resultId"])
    assert result["state"] == "historical" and result["kind"] == "receipt"
    assert s.cancel_job(s.project, job["jobId"])["disposition"] == "alreadyTerminal"


PHASES = [
    "before",
    "mid_data",
    "mid_ownership",
    "mid_invalidation",
    "mid_marker",
    "mid_job_terminal",
    "before_commit",
    "after_commit",
]


@pytest.mark.parametrize("mode", ["changeset", "mapping", "definition-remove"])
@pytest.mark.parametrize("phase", PHASES)
@pytest.mark.parametrize("failure", ["exception", "disk", "cancel", "exit"])
def test_atomic_job_fault_reconcile_matrix(store, mode, phase, failure):
    s = store
    internal = "legacy-project"

    def fact(subject, value):
        return {
            "id": digest([subject, "urn:name", value]),
            "subject": subject,
            "predicate": "urn:name",
            "object": value,
        }

    def stored_fact(value, owner=None, source_row=None):
        return {
            **value,
            "owner": owner,
            "source_row": source_row,
            "managed_value": value["object"] if owner else None,
        }

    def records(database, query):
        return [dict(row) for row in database._db.execute(query)]

    kept = fact("urn:kept-manual", '"kept"')
    old_owned = fact("urn:owned", '"old managed value"')
    added = fact("urn:probe", '"real"')
    s.commit(
        internal,
        0,
        "seed-source",
        "seed-source-job",
        definitions=[
            {"layer": "rule", "id": "R", "value": {"enabled": True}},
            {"layer": "mapping", "id": "M1", "value": {"source": "matrix-seed"}},
        ],
        manual=[kept],
        mapping={"id": "M1", "rows": [{"row": "old-row", "facts": [old_owned]}]},
    )
    # Each S2 fault cell owns an actual available result produced through a real
    # JobStore read job. Its actual facts/mapping/rule inputs can become stale.
    seeded_result = read_result(s, [row(0, ["seeded source payload"])])
    seeded_payload = s.result(seeded_result["resultId"])
    assert seeded_result["state"] == "current" and seeded_result["staleReason"] == []
    assert seeded_result["dependencyVector"] == {"facts:asserted": 1, "mapping:M1": 1, "rule:R": 1}
    plan = {
        "changeset": {"manual": [added]},
        "mapping": {"mapping": {"id": "M1", "rows": [{"row": "1", "facts": [added]}]}},
        "definition-remove": {"remove_definitions": [{"layer": "rule", "id": "R"}]},
    }[mode]
    before_revision = s.revision(internal)
    before_state = s.state(internal)
    before_vector = s.vector(internal)
    assert before_vector == {"facts:asserted": 1, "mapping:M1": 1, "rule:R": 1}
    assert before_state["definitions"] == [
        {"layer": "mapping", "id": "M1", "payload": '{"source":"matrix-seed"}'},
        {"layer": "rule", "id": "R", "payload": '{"enabled":true}'},
    ]
    expected_state = deepcopy(before_state)
    expected_vector = dict(before_vector)
    expected_ledger = dict(before_vector)
    if mode == "changeset":
        expected_state["facts"] = sorted(
            [*before_state["facts"], stored_fact(added)], key=lambda f: f["id"]
        )
        expected_vector["facts:asserted"] = expected_ledger["facts:asserted"] = 2
        expected_stale = [
            {"code": "FACTS_CHANGED", "dependency": "facts:asserted", "before": 1, "after": 2}
        ]
    elif mode == "mapping":
        expected_state["facts"] = sorted(
            [stored_fact(kept), stored_fact(added, "M1", "1")], key=lambda f: f["id"]
        )
        expected_state["mappingState"] = {"M1": {"generatedVersion": 2, "stale": []}}
        expected_vector.update({"facts:asserted": 2, "mapping:M1": 2})
        expected_ledger.update({"facts:asserted": 2, "mapping:M1": 2})
        expected_stale = [
            {"code": "FACTS_CHANGED", "dependency": "facts:asserted", "before": 1, "after": 2},
            {"code": "MAPPING_INPUT_CHANGED", "dependency": "mapping:M1", "before": 1, "after": 2},
        ]
    else:
        expected_state["definitions"] = [
            d for d in before_state["definitions"] if d["layer"] != "rule"
        ]
        expected_vector.pop("rule:R")
        expected_ledger["rule:R"] = 2  # The counter is retained even though membership is absent.
        expected_stale = [{"code": "RULE_CHANGED", "dependency": "rule:R", "before": 1, "after": 0}]
    assert before_state["facts"] == sorted(
        [stored_fact(kept), stored_fact(old_owned, "M1", "old-row")], key=lambda f: f["id"]
    )
    assert before_state["mappingState"] == {"M1": {"generatedVersion": 1, "stale": []}}

    job = create(s, "test.atomic", plan=plan)
    running = s.start_job(job["jobId"])
    frozen = dict(s._db.execute("SELECT * FROM jobs WHERE id=?", (job["jobId"],)).fetchone())
    frozen_context = json.loads(frozen["context"])
    claims = records(s, "SELECT * FROM operation_claims ORDER BY operation")
    assert next(c for c in claims if c["operation"] == job["operationId"]) == {
        "operation": job["operationId"],
        "project": s.project,
        "job": job["jobId"],
        "fingerprint": digest(frozen_context),
    }
    immutable_tables = {
        query: records(s, query)
        for query in [
            "SELECT * FROM job_blobs ORDER BY project,ref",
            "SELECT * FROM job_plans ORDER BY ref",
            "SELECT * FROM job_confirmations ORDER BY id",
        ]
    }
    before_commits = records(s, "SELECT * FROM commits ORDER BY project,operation")
    before_evidence = records(s, "SELECT * FROM commit_evidence ORDER BY project,operation")
    before_snapshots = records(s, "SELECT * FROM snapshots ORDER BY id")
    before_current = records(s, "SELECT * FROM job_current ORDER BY key")
    before_versions = records(s, "SELECT * FROM versions ORDER BY project,key")
    before_retirements = records(
        s, "SELECT * FROM definition_retirements ORDER BY project,layer,id"
    )
    path, project = s.path, s.project
    s.close()
    if failure == "exit":
        code = """
import importlib.util,os,sys
from ontolearn_engine.job_store import JobStore
spec=importlib.util.spec_from_file_location('c',sys.argv[1])
c=importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)
s=JobStore(sys.argv[2],contract=c)
def hook(stage):
 if stage==sys.argv[4]: os._exit(73)
s.commit_job(sys.argv[3],hook)
"""
        process = subprocess.run(
            [
                sys.executable,
                "-c",
                code,
                str(ROOT / "packages/contracts/python/contract_v2.py"),
                str(path),
                job["jobId"],
                phase,
            ],
            capture_output=True,
            timeout=15,
        )
        assert process.returncode == 73, process.stderr
    else:
        s = JobStore(path, contract=CONTRACT)
        exception = {"exception": RuntimeError, "disk": OSError, "cancel": KeyboardInterrupt}[
            failure
        ]

        def hook(stage):
            if stage == phase:
                raise exception("not returned across protocol")

        # An injected cancellation interrupt is not a persisted cancel request;
        # the original recovery expectation remains failed before durable commit.
        with pytest.raises(exception):
            s.commit_job(job["jobId"], hook)
        s.close()
    reopened = JobStore(path, contract=CONTRACT)
    recovered = reopened.reconcile_jobs()
    saved = reopened.get_job(project, job["jobId"])
    marker = reopened.operation_get(project, job["operationId"])
    committed = phase == "after_commit"
    assert CONTRACT.validate("job", saved)
    assert saved["stateVersion"] == 3
    assert saved["finishedAtMs"] == saved["updatedAtMs"] >= running["updatedAtMs"]
    for key in set(running) - {
        "state",
        "stateVersion",
        "updatedAtMs",
        "finishedAtMs",
        "resultRef",
        "error",
        "commitProgress",
    }:
        assert saved[key] == running[key]
    final_row = dict(
        reopened._db.execute("SELECT * FROM jobs WHERE id=?", (job["jobId"],)).fetchone()
    )
    for key in ("id", "project", "operation", "context", "fingerprint", "run"):
        assert final_row[key] == frozen[key]
    assert records(reopened, "SELECT * FROM operation_claims ORDER BY operation") == claims
    for query, original in immutable_tables.items():
        assert records(reopened, query) == original
    assert reopened.job_context(job["jobId"])["plan"] == frozen_context["plan"]

    formal = expected_state if committed else before_state
    vector = expected_vector if committed else before_vector
    ledger = expected_ledger if committed else before_vector
    assert reopened.revision(internal) == before_revision + committed
    assert reopened.state(internal) == formal
    assert reopened.vector(internal) == vector
    assert records(reopened, "SELECT * FROM versions ORDER BY project,key") == [
        {"project": internal, "key": key, "version": version}
        for key, version in sorted(ledger.items())
    ]
    assert records(reopened, "SELECT * FROM facts ORDER BY project,id") == [
        {"project": internal, **value} for value in formal["facts"]
    ]
    assert records(reopened, "SELECT * FROM mapping_state ORDER BY project,owner") == [
        {
            "project": internal,
            "owner": "M1",
            "generated_version": 2 if committed and mode == "mapping" else 1,
        }
    ]
    expected_result = deepcopy(seeded_result)
    expected_payload = deepcopy(seeded_payload)
    if committed:
        expected_result.update(
            state="stale", staleReason=expected_stale, historicalSelectionRequired=True
        )
        expected_payload.update(state="stale", stale=expected_stale)
    assert reopened.result_get(project, seeded_result["resultId"]) == expected_result
    assert reopened.result(seeded_result["resultId"]) == expected_payload
    assert records(reopened, "SELECT * FROM job_current ORDER BY key") == (
        [] if committed else before_current
    )
    assert records(reopened, "SELECT * FROM current_results") == []
    assert records(reopened, "SELECT * FROM definition_retirements ORDER BY project,layer,id") == (
        [{"project": internal, "layer": "rule", "id": "R"}]
        if committed and mode == "definition-remove"
        else before_retirements
    )
    if committed:
        assert recovered == [] and saved["state"] == "succeeded" and saved["error"] is None
        assert marker is not None and CONTRACT.validate("commitMarker", marker)
        expected_after_snapshot = {
            "project": internal,
            "projectRevision": before_revision + 1,
            "dependencyVector": expected_vector,
            "state": expected_state,
        }
        assert marker == {
            "projectId": project,
            "operationId": job["operationId"],
            "jobId": job["jobId"],
            "projectRevision": before_revision + 1,
            "beforeSnapshotId": job["inputSnapshotId"],
            "afterSnapshotId": digest(expected_after_snapshot),
            "planHash": digest(frozen_context["plan"]),
        }
        assert saved["commitProgress"] == {
            "mode": "atomic",
            "operationId": job["operationId"],
            "marker": {
                key: marker[key]
                for key in ("projectRevision", "beforeSnapshotId", "afterSnapshotId", "planHash")
            },
        }
        raw_marker = reopened.marker(internal, job["operationId"])
        assert json.loads(raw_marker["plan"]) == frozen_context["plan"]
        assert raw_marker["fingerprint"] == marker["planHash"] and raw_marker["job"] == job["jobId"]
        assert reopened.load_snapshot(marker["afterSnapshotId"]) == expected_after_snapshot
        assert reopened.load_snapshot(marker["beforeSnapshotId"]) == frozen_context["snapshot"]
        assert (
            saved["resultRef"] is not None
            and saved["resultRef"]["inputSnapshotId"] == job["inputSnapshotId"]
        )
        receipt_id = saved["resultRef"]["resultId"]
        receipt = reopened.result_get(project, receipt_id)
        expected_receipt = {
            "resultId": receipt_id,
            "projectId": project,
            "jobId": job["jobId"],
            "kind": "receipt",
            "definitionId": job["input"]["definitionId"],
            "inputSnapshotId": job["inputSnapshotId"],
            "inputProjectRevision": before_revision,
            "dependencyVector": job["dependencyVector"],
            "definitionSetDigests": job["definitionSetDigests"],
            "implementation": IMPL,
            "scope": job["scope"],
            "parametersHash": job["parametersHash"],
            "state": "historical",
            "staleReason": [],
            "payloadStatus": "available",
            "createdAtMs": receipt["createdAtMs"],
            "historicalSelectionRequired": True,
        }
        assert receipt == expected_receipt
        assert job["createdAtMs"] <= receipt["createdAtMs"] <= saved["updatedAtMs"]
        page = reopened.result_page(page_binding(receipt), 100, None)
        assert page["nextCursor"] is None and len(page["rows"]) == 1
        assert CONTRACT.validate("row", page["rows"][0])
        assert page["rows"][0]["ordinal"] == 0
        assert page["rows"][0]["cells"] == [
            "commit.receipt.v1",
            job["operationId"],
            before_revision + 1,
            marker["beforeSnapshotId"],
            marker["afterSnapshotId"],
            marker["planHash"],
        ]
        assert {r["id"] for r in records(reopened, "SELECT id FROM results")} == {
            seeded_result["resultId"],
            receipt_id,
        }
        assert {r["id"] for r in records(reopened, "SELECT id FROM job_results")} == {
            seeded_result["resultId"],
            receipt_id,
        }
        assert records(reopened, "SELECT * FROM commits ORDER BY project,operation") == sorted(
            [
                *before_commits,
                {
                    key: raw_marker[key]
                    for key in ("project", "operation", "job", "revision", "fingerprint", "plan")
                },
            ],
            key=lambda r: (r["project"], r["operation"]),
        )
        assert records(
            reopened, "SELECT * FROM commit_evidence ORDER BY project,operation"
        ) == sorted(
            [
                *before_evidence,
                {
                    "project": internal,
                    "operation": job["operationId"],
                    "before_snapshot": marker["beforeSnapshotId"],
                    "after_snapshot": marker["afterSnapshotId"],
                },
            ],
            key=lambda r: (r["project"], r["operation"]),
        )
        snapshots = records(reopened, "SELECT * FROM snapshots ORDER BY id")
        assert [r for r in snapshots if r["id"] != marker["afterSnapshotId"]] == before_snapshots
    else:
        assert recovered == [saved] and saved["state"] == "failed" and marker is None
        assert saved["resultRef"] is None
        assert saved["error"] == {
            "code": "ENGINE_EXITED",
            "messageKey": "engine.exited",
            "params": {},
            "retryable": True,
        }
        assert saved["commitProgress"] == {
            "mode": "atomic",
            "operationId": job["operationId"],
            "marker": None,
        }
        assert records(reopened, "SELECT * FROM versions ORDER BY project,key") == before_versions
        assert (
            records(reopened, "SELECT * FROM commits ORDER BY project,operation") == before_commits
        )
        assert (
            records(reopened, "SELECT * FROM commit_evidence ORDER BY project,operation")
            == before_evidence
        )
        assert records(reopened, "SELECT * FROM snapshots ORDER BY id") == before_snapshots
        assert {r["id"] for r in records(reopened, "SELECT id FROM results")} == {
            seeded_result["resultId"]
        }
        assert {r["id"] for r in records(reopened, "SELECT id FROM job_results")} == {
            seeded_result["resultId"]
        }
    assert reopened.reconcile_jobs() == []
    assert reopened.get_job(project, job["jobId"]) == saved
    reopened.close()
    store.close = lambda: None


def test_lease_fences_old_coordinator_and_recovery_never_replays(store):
    s = store
    job = create(s)
    with pytest.raises(JobFault, match="STORAGE_BUSY"):
        JobStore(s.path, contract=CONTRACT)
    s.start_job(job["jobId"])
    path, project = s.path, s.project
    s.close()
    recovered = JobStore(path, contract=CONTRACT)
    assert recovered.reconcile_jobs()[0]["state"] == "failed"
    assert recovered.get_job(project, job["jobId"])["stateVersion"] == 3
    assert recovered.reconcile_jobs() == []
    recovered.close()
    store.close = lambda: None


def run_rounds(s, count=2, pending=True):
    job = create(
        s,
        "test.rounds",
        parameters={
            "maxRounds": count,
            "events": ["a"] if pending else ["a", "b"],
            "consumePerRound": 0 if pending else 2,
        },
    )
    s.start_job(job["jobId"])
    config = s.job_context(job["jobId"])["runConfig"]
    s.start_job_run(job["jobId"], config)
    for _n in range(count):
        state = {
            "pendingEvents": ["a"] if pending else [],
            "consumedEvents": [] if pending else ["a", "b"],
            "inputEvents": ["a"] if pending else ["a", "b"],
        }
        s.commit_job_round(job["jobId"], state)
    return job, state


@pytest.mark.parametrize("pending", [False, True])
def test_f6_summary_real_rounds_terminal_result_page(store, pending):
    job, state = run_rounds(store, pending=pending)
    saved = store.finish_job_run(
        job["jobId"],
        pending_events=state["pendingEvents"],
        event_consumption=state["consumedEvents"],
    )
    progress = saved["commitProgress"]["committedProgress"]
    assert progress["lastCommittedRound"] == 2
    result = store.result_get(store.project, saved["resultRef"]["resultId"])
    binding = page_binding(result)
    page = store.result_page(binding, 1, None)
    cells = page["rows"][0]["cells"]
    assert cells[:7] == [
        "run.summary.v1",
        progress["runId"],
        2,
        progress["snapshotRef"],
        True,
        pending,
        int(pending),
    ]
    assert page["nextCursor"] is not None
    assert store.history(progress["runId"])["terminal"]["status"] == "succeeded"
    assert store.cancel_job(store.project, job["jobId"])["state"] == "succeeded"


def test_last_round_without_final_evidence_is_failed_not_success(store):
    job, _ = run_rounds(store)
    project, path = store.project, store.path
    store.close()
    s = JobStore(path, contract=CONTRACT)
    recovered = s.reconcile_jobs()[0]
    assert recovered["state"] == "failed" and recovered["resultRef"] is None
    assert recovered["commitProgress"]["committedProgress"]["lastCommittedRound"] == 2
    assert s.get_job(project, job["jobId"]) == recovered
    assert s._db.execute("SELECT count(*) FROM results").fetchone()[0] == 0
    s.close()
    store.close = lambda: None


@pytest.mark.parametrize("rounds", [0, 1])
def test_cancel_preserves_rounds_zero_null_and_cancel_snapshot(store, rounds):
    job = create(store, "test.rounds", parameters={"maxRounds": 2})
    store.start_job(job["jobId"])
    store.start_job_run(job["jobId"], store.job_context(job["jobId"])["runConfig"])
    if rounds:
        store.commit_job_round(
            job["jobId"], {"pendingEvents": [], "consumedEvents": [], "inputEvents": []}
        )
    cancel = store.cancel_job(store.project, job["jobId"])
    assert cancel["state"] == "cancelling"
    cancelled = store.cancelled_job(job["jobId"])
    assert cancelled["state"] == "cancelled" and cancelled["resultRef"] is None
    progress = cancelled["commitProgress"]["committedProgress"]
    assert (progress["lastCommittedRound"] if progress else 0) == rounds
    assert cancel["state"] == "cancelling"  # Immutable response decision snapshot.
    with pytest.raises(JobFault, match="INVALID_STATE"):
        store.commit_job_round(job["jobId"], {})


def page_binding(result):
    return {
        k: result[k]
        for k in ("projectId", "resultId", "inputSnapshotId", "scope", "parametersHash")
    } | {"order": "ordinal+rowId:asc"}


def read_result(s, rows, parameters=None):
    job = create(s, parameters=parameters)
    s.start_job(job["jobId"])
    saved = s.finish_read_job(job["jobId"], rows)
    return s.result_get(s.project, saved["resultRef"]["resultId"])


def test_each_result_page_reads_its_payload_once(store):
    rows = [row(i, ["泵站", i]) for i in range(3)]
    metadata = read_result(store, rows)
    assert "payload" not in metadata
    binding = page_binding(metadata)
    cursor = None
    for expected in (rows[:2], rows[2:]):
        trace = []
        store._db.set_trace_callback(trace.append)
        try:
            page = store.result_page(binding, 2, cursor)
        finally:
            store._db.set_trace_callback(None)
        assert page["rows"] == expected
        assert sum("FROM results " in sql for sql in trace) == 1
        cursor = page["nextCursor"]
    assert cursor is None


def test_stable_result_pages_bindings_restarts_expiry_eviction(store):
    store.now_ms = lambda: 1000
    result = read_result(store, [row(i) for i in range(5)])
    binding = page_binding(result)
    first = store.result_page(binding, 2, None)
    second = store.result_page(binding, 2, first["nextCursor"])
    assert [r["ordinal"] for r in second["rows"]] == [2, 3]
    assert store.result_page(binding, 2, first["nextCursor"])["rows"] == second["rows"]
    for bad_binding, size, cursor in [
        ({**binding, "parametersHash": "b" * 64}, 2, first["nextCursor"]),
        (binding, 3, first["nextCursor"]),
        (binding, 2, uid()),
    ]:
        with pytest.raises(JobFault, match="CURSOR_MISMATCH"):
            store.result_page(bad_binding, size, cursor)
    store.now_ms = lambda: 61000
    with pytest.raises(JobFault, match="CURSOR_EXPIRED"):
        store.result_page(binding, 2, first["nextCursor"])
    # Publish another immutable result with same complete identity; old payload is reclaimable.
    newer = read_result(store, [])
    assert newer["resultId"] != result["resultId"]
    store.collect_cache()
    with pytest.raises(JobFault, match="PAYLOAD_EVICTED"):
        store.result_page(binding, 2, None)
    assert store.result_page(page_binding(newer), 2, None)["rows"] == []


def test_list_snapshot_fixed_members_and_dtos(store):
    store.now_ms = lambda: 1000
    original = [create(store) for _ in range(3)]
    first = store.job_list(store.project, "active", 1, None, None)
    listed = first["jobs"]
    store.cancel_job(store.project, original[0]["jobId"])
    create(store)
    current = first
    while current["nextCursor"]:
        current = store.job_list(
            store.project, "active", 1, first["binding"]["listSnapshotId"], current["nextCursor"]
        )
        listed.extend(current["jobs"])
    assert [j["jobId"] for j in listed] == sorted(j["jobId"] for j in original)
    assert {j["state"] for j in listed} == {"queued"}
    with pytest.raises(JobFault, match="CURSOR_MISMATCH"):
        store.job_list(
            store.project, "all", 1, first["binding"]["listSnapshotId"], first["nextCursor"]
        )


def test_definition_set_first_addition_invalidates_same_transaction(store):
    result = read_result(store, [])
    assert result["definitionSetDigests"]["rule"] == digest([])
    store.commit(
        "legacy-project",
        0,
        "internal-commit",
        "internal-job",
        definitions=[{"layer": "rule", "id": "first", "value": {"enabled": False}}],
    )
    changed = store.result_get(store.project, result["resultId"])
    assert changed["state"] == "stale"
    assert changed["staleReason"] == [
        {"code": "RULE_CHANGED", "dependency": "rule:first", "before": 0, "after": 1}
    ]
    assert (
        store.result_current(
            store.project, "test", "probe", "asserted", result["parametersHash"], IMPL
        )
        is None
    )


def test_old_revision_completion_historical_even_no_dependency_changes(store):
    job = create(store)
    store.start_job(job["jobId"])
    store.commit(
        "legacy-project",
        0,
        "model-change",
        "internal",
        definitions=[{"layer": "model", "id": "m", "value": {"temperature": 0}}],
    )
    saved = store.finish_read_job(job["jobId"], [])
    result = store.result_get(store.project, saved["resultRef"]["resultId"])
    assert result["state"] == "historical" and result["staleReason"] == []


def test_internal_kind_does_not_silently_change_identity(store):
    snapshot = store.snapshot("legacy-project")
    for kind in ["query ", "Query", "unknown-kind"]:
        rid = store.publish("legacy-project", snapshot, ["facts:asserted"], kind, [], IMPL)
        assert store.result(rid)["kind"] == kind
        with pytest.raises(JobFault, match="NOT_FOUND"):
            store.result_get(store.project, rid)
    assert {r[0] for r in store._db.execute("SELECT kind FROM results")} == {
        "query ",
        "Query",
        "unknown-kind",
    }


def test_result_page_byte_budget_and_duplicate_rows(store):
    result = read_result(store, [row(i, ["中" * 8192] * 4) for i in range(3)])
    first = store.result_page(page_binding(result), 200, None)
    assert len(first["rows"]) == 1 and first["nextCursor"]
    assert CONTRACT.encoded_size(first) <= 131072
    too_big = read_result(store, [row(0, ["中" * 8192] * 6)])
    with pytest.raises(JobFault, match="RESOURCE_LIMIT"):
        store.result_page(page_binding(too_big), 1, None)
    job = create(store)
    store.start_job(job["jobId"])
    r = row(0)
    with pytest.raises(JobFault, match="INVALID_REQUEST"):
        store.finish_read_job(job["jobId"], [r, r])


def test_pin_report_all_or_none_idempotent_and_evicted(store):
    a = read_result(store, [row(0)], parameters={"workMs": 1})
    b = read_result(store, [row(0)], parameters={"workMs": 2})
    report = uid()
    store.pin_report(store.project, [a["resultId"], b["resultId"]], report)
    store.pin_report(store.project, [b["resultId"], a["resultId"]], report)
    with pytest.raises(JobFault, match="IDENTITY_CONFLICT"):
        store.pin_report(store.project, [a["resultId"]], report)
    assert store._db.execute("SELECT count(*) FROM result_pins").fetchone()[0] == 2
    assert store.collect_cache() == []


def test_actual_sqlite_readonly_failure_then_fenced_reconciliation(store):
    job = create(
        store, "test.atomic", plan={"definitions": [{"layer": "rule", "id": "x", "value": {}}]}
    )
    store.start_job(job["jobId"])
    before = store.state("legacy-project")
    store._db.execute("PRAGMA query_only=ON")
    with pytest.raises(sqlite3.OperationalError) as error:
        store.commit_job(job["jobId"])
    assert error.value.sqlite_errorcode & 0xFF == sqlite3.SQLITE_READONLY
    store._db.execute("PRAGMA query_only=OFF")
    assert store.state("legacy-project") == before
    assert store.operation_get(store.project, job["operationId"]) is None
    assert store.reconcile_jobs()[0]["state"] == "failed"


def test_old_base_rejected_without_replaying_confirmed_plan(store):
    job = create(
        store, "test.atomic", plan={"definitions": [{"layer": "rule", "id": "x", "value": {}}]}
    )
    store.start_job(job["jobId"])
    store.commit("legacy-project", 0, "other", "other-job")
    with pytest.raises(JobFault, match="REVISION_CONFLICT") as error:
        store.commit_job(job["jobId"])
    assert error.value.params == {"expected": 0, "actual": 1}
    assert store.operation_get(store.project, job["operationId"]) is None
    assert store.state("legacy-project")["definitions"] == []


@pytest.mark.parametrize(
    "mutation", ["missing", "bad-count", "wrong-run", "wrong-snapshot", "malformed"]
)
def test_summary_unavailable_on_missing_malformed_or_inconsistent_evidence(store, mutation):
    job, state = run_rounds(store)
    saved = store.finish_job_run(
        job["jobId"],
        pending_events=state["pendingEvents"],
        event_consumption=state["consumedEvents"],
    )
    result = store.result_get(store.project, saved["resultRef"]["resultId"])
    payload = store.result(result["resultId"])["payload"]
    if mutation == "missing":
        payload = []
    elif mutation == "malformed":
        payload = [row(0, ["bad"])]
    else:
        payload[0]["cells"][{"bad-count": 6, "wrong-run": 1, "wrong-snapshot": 3}[mutation]] = (
            10 if mutation == "bad-count" else "0" * 64
        )
    store._db.execute(
        "UPDATE results SET payload=? WHERE id=?", (json.dumps(payload), result["resultId"])
    )
    with pytest.raises(JobFault, match="INVALID_STATE"):
        store.result_page(page_binding(result), 10, None)


def test_f6_rejects_fabricated_round_or_final_consumption(store):
    job = create(store, "test.rounds", parameters={"maxRounds": 1, "events": ["a"]})
    store.start_job(job["jobId"])
    context = store.job_context(job["jobId"])
    config = context["runConfig"]
    assert config["parametersRef"] == job["parametersHash"]
    assert store.blob(store.project, config["eventsRef"]) == ["a"]
    assert config["initialSnapshotId"] == job["inputSnapshotId"]
    assert config["semantics"] == "I04-test-rounds-v1"
    with pytest.raises(JobFault, match="IDENTITY_CONFLICT"):
        store.start_job_run(job["jobId"], {**config, "maxRounds": 2})
    store.start_job_run(job["jobId"], config)
    state = {"pendingEvents": [], "consumedEvents": ["a"], "inputEvents": ["a"]}
    with pytest.raises(JobFault, match="IDENTITY_CONFLICT"):
        store.commit_job_round(job["jobId"], {**state, "consumedEvents": []})
    assert store.get_job(store.project, job["jobId"])["commitProgress"]["committedProgress"] is None
    store.commit_job_round(job["jobId"], state)
    with pytest.raises(JobFault, match="IDENTITY_CONFLICT"):
        store.finish_job_run(job["jobId"], pending_events=["invented"], event_consumption=["a"])
    assert store.get_job(store.project, job["jobId"])["state"] == "running"


def test_result_cursor_survives_store_restart_and_exact_repeat(store):
    result = read_result(store, [row(i) for i in range(5)])
    binding = page_binding(result)
    first = store.result_page(binding, 2, None)
    second = store.result_page(binding, 2, first["nextCursor"])
    assert store.result_page(binding, 2, first["nextCursor"]) == second
    path = store.path
    store.close()
    reopened = JobStore(path, contract=CONTRACT)
    assert reopened.result_page(binding, 2, first["nextCursor"]) == second
    reopened.close()
    store.close = lambda: None


def test_paging_capacity_is_bounded_not_silently_evicted(store):
    store.max_cursor_records = 1
    result = read_result(store, [row(i) for i in range(5)])
    binding = page_binding(result)
    first = store.result_page(binding, 1, None)
    with pytest.raises(JobFault, match="RESOURCE_LIMIT"):
        store.result_page(binding, 1, first["nextCursor"])
    assert store._db.execute("SELECT count(*) FROM job_cursors").fetchone()[0] == 1


def test_ownership_conflict_has_persistent_safe_detail_and_global_claim_probe(store):
    first = {"subject": "urn:probe", "predicate": "urn:name", "object": '"original"'}
    first["id"] = digest([first["subject"], first["predicate"], first["object"]])
    store.commit(
        "legacy-project",
        0,
        "seed",
        "seed-job",
        mapping={"id": "owner", "rows": [{"row": "1", "facts": [first]}]},
    )
    store.commit(
        "legacy-project", 1, "manual", "manual-job", edits={first["id"]: '"private-value"'}
    )
    before = store.state("legacy-project")
    with pytest.raises(JobFault, match="OWNERSHIP_CONFLICT") as error:
        create(store, "test.atomic", plan={"mapping": {"id": "owner", "rows": []}})
    ref = error.value.params["detailRef"]
    assert CONTRACT.validate("id", ref)
    detail = store.detail_get(store.project, ref)
    assert detail == {"category": "ownership", "resource": "plan", "projectId": store.project}
    assert "private-value" not in json.dumps(detail)
    assert store.state("legacy-project") == before
    job = create(store)
    assert store.has_operation_claim(job["operationId"])
    assert not store.has_operation_claim(uid())
    store.create_project("other")
    other = store.public_project("other")
    with pytest.raises(JobFault, match="NOT_FOUND"):
        store.detail_get(other, ref)


def test_s1_conflict_structured_category_without_message_parsing(store):
    from ontolearn_engine.storage import Conflict

    store.commit("legacy-project", 0, "seed", "seed-job")
    with pytest.raises(Conflict) as error:
        store.commit("legacy-project", 0, "different", "different-job")
    assert error.value.category == "revision"
    assert error.value.code == "REVISION_CONFLICT"
    assert error.value.params == {"expected": 0, "actual": 1}
    with pytest.raises(Conflict) as error:
        store.commit("legacy-project", 0, "seed", "different-job")
    assert error.value.category == "identity"
    assert error.value.code == "IDENTITY_CONFLICT"
    assert error.value.params == {}
    assert Conflict("unknown internal text").code == "INTERNAL_ERROR"


def test_queued_cancel_preserves_valid_decision_snapshot_and_durable_terminal(store):
    job = create(store)
    answer = store.cancel_job(store.project, job["jobId"])
    assert answer == {
        "jobId": job["jobId"],
        "disposition": "accepted",
        "state": "queued",
        "stateVersion": 1,
    }
    assert CONTRACT.validate("result_job.cancel", answer)
    saved = store.get_job(store.project, job["jobId"])
    assert saved["state"] == "cancelled" and saved["stateVersion"] == 2
    terminal = store.cancel_job(store.project, job["jobId"])
    assert terminal["disposition"] == "alreadyTerminal" and terminal["state"] == "cancelled"
    assert CONTRACT.validate("result_job.cancel", terminal)
    assert answer["state"] == "queued" and answer["stateVersion"] == 1


def test_round_progress_new_persistent_version_then_cancel_snapshot(store):
    job = create(store, "test.rounds", parameters={"maxRounds": 2, "events": ["a"]})
    running = store.start_job(job["jobId"])
    assert running["stateVersion"] == 2
    store.start_job_run(job["jobId"], store.job_context(job["jobId"])["runConfig"])
    store.commit_job_round(
        job["jobId"], {"pendingEvents": [], "consumedEvents": ["a"], "inputEvents": ["a"]}
    )
    progress = store.get_job(store.project, job["jobId"])
    assert progress["state"] == "running" and progress["stateVersion"] == 3
    assert progress["updatedAtMs"] >= running["updatedAtMs"]
    answer = store.cancel_job(store.project, job["jobId"])
    assert answer["state"] == "cancelling" and answer["stateVersion"] == 4
    assert CONTRACT.validate("result_job.cancel", answer)
    saved = store.cancelled_job(job["jobId"])
    assert saved["stateVersion"] == 5 and saved["state"] == "cancelled"
    assert saved["commitProgress"]["committedProgress"]["lastCommittedRound"] == 1
    assert answer["state"] == "cancelling" and answer["stateVersion"] == 4


@pytest.mark.parametrize(
    "state", ["queued", "running", "cancelling", "succeeded", "failed", "cancelled"]
)
def test_cancel_dto_all_states_matches_canonical_schema(store, state):
    job = create(store)
    identity = job["jobId"]
    if state in {"running", "cancelling", "succeeded"}:
        store.start_job(identity)
    if state == "cancelling":
        store.cancel_job(store.project, identity)
    elif state == "succeeded":
        store.finish_read_job(identity, [])
    elif state == "failed":
        store.fail_job(
            identity,
            {
                "code": "INTERNAL_ERROR",
                "messageKey": "engine.internal",
                "params": {},
                "retryable": False,
            },
        )
    elif state == "cancelled":
        store.cancel_job(store.project, identity)
    before = store.get_job(store.project, identity)
    answer = store.cancel_job(store.project, identity)
    assert CONTRACT.validate("result_job.cancel", answer)
    expected_disposition = (
        "alreadyTerminal"
        if state in {"succeeded", "failed", "cancelled"}
        else "alreadyRequested"
        if state == "cancelling"
        else "accepted"
    )
    assert answer["disposition"] == expected_disposition
    if state in {"succeeded", "failed", "cancelled", "cancelling"}:
        assert answer["stateVersion"] == before["stateVersion"]
        assert answer["state"] == before["state"]
    else:
        assert answer["state"] == ("queued" if state == "queued" else "cancelling")
    assert set(answer) == {"jobId", "disposition", "state", "stateVersion"}


def atomic_plan(s, plan):
    job = create(s, "test.atomic", plan=plan)
    s.start_job(job["jobId"])
    return s.commit_job(job["jobId"])


def test_formal_definition_withdrawal_readd_and_late_input_preserve_all_history(store):
    s = store
    atomic_plan(s, {"definitions": [{"layer": "rule", "id": "R", "value": {"enabled": True}}]})
    initial = s.project_get(s.project)
    result = read_result(s, [])
    late = create(s)
    s.start_job(late["jobId"])
    deleting = create(s, "test.atomic", plan={"remove_definitions": [{"layer": "rule", "id": "R"}]})
    assert s.project_get(s.project) == initial  # Real preview was rollback-only.
    assert s.state("legacy-project")["definitions"]
    s.start_job(deleting["jobId"])
    saved = s.commit_job(deleting["jobId"])
    assert saved["state"] == "succeeded"
    marker = s.marker("legacy-project", deleting["operationId"])
    assert json.loads(marker["plan"])["remove_definitions"] == [{"layer": "rule", "id": "R"}]
    assert s.load_snapshot(marker["before_snapshot"])["state"]["definitions"]
    assert s.load_snapshot(marker["after_snapshot"])["state"]["definitions"] == []
    assert "rule:R" not in s.project_get(s.project)["dependencyVector"]
    assert (
        s._db.execute(
            "SELECT version FROM versions WHERE project=? AND key='rule:R'", ("legacy-project",)
        ).fetchone()[0]
        == 2
    )
    expected = [{"code": "RULE_CHANGED", "dependency": "rule:R", "before": 1, "after": 0}]
    assert s.result_get(s.project, result["resultId"])["staleReason"] == expected
    late = s.finish_read_job(late["jobId"], [])
    assert s.result_get(s.project, late["resultRef"]["resultId"])["staleReason"] == expected
    after_delete = create(s)
    assert "rule:R" not in after_delete["dependencyVector"]
    assert after_delete["definitionSetDigests"]["rule"] == digest([])
    # Deleted rules cannot enter the new all-rules dependency closure.
    projection = s._definitions(s.load_snapshot(s.project_get(s.project)["inputSnapshotId"]))
    selected = s.contract.derive_dependencies("reasoning.execute", "probe", "asserted", projection)
    assert selected["sets"]["rule"] == [] and "rule:R" not in selected["keys"]
    atomic_plan(s, {"definitions": [{"layer": "rule", "id": "R", "value": {"enabled": True}}]})
    assert s.project_get(s.project)["dependencyVector"]["rule:R"] == 3
    assert s.result_get(s.project, result["resultId"])["staleReason"] == [
        {"code": "RULE_CHANGED", "dependency": "rule:R", "before": 1, "after": 3}
    ]
    assert s.load_snapshot(initial["inputSnapshotId"])["dependencyVector"]["rule:R"] == 1
    with pytest.raises(sqlite3.IntegrityError):
        s._db.execute("DELETE FROM snapshots WHERE id=?", (initial["inputSnapshotId"],))


def test_removal_of_referenced_definition_rejects_whole_plan_until_both_removed(store):
    from ontolearn_engine.storage import Conflict

    s = store
    atomic_plan(
        s,
        {
            "definitions": [
                {"layer": "ontology", "id": "O", "value": {}},
                {
                    "layer": "rule",
                    "id": "R",
                    "value": {"references": [{"layer": "ontology", "id": "O"}]},
                },
            ]
        },
    )
    before = list(s._db.iterdump())
    with pytest.raises(Conflict) as error:
        create(s, "test.atomic", plan={"remove_definitions": [{"layer": "ontology", "id": "O"}]})
    assert error.value.category == "dependency"
    assert list(s._db.iterdump()) == before
    atomic_plan(
        s, {"remove_definitions": [{"layer": "rule", "id": "R"}, {"layer": "ontology", "id": "O"}]}
    )
    assert s.state("legacy-project")["definitions"] == []
    assert "ontology:O" not in s.vector("legacy-project")
    assert "rule:R" not in s.vector("legacy-project")


def test_definition_enable_and_reference_changes_invalidate_with_true_family_versions(store):
    s = store
    atomic_plan(
        s,
        {
            "definitions": [
                {"layer": "ontology", "id": "O", "value": {}},
                {"layer": "rule", "id": "R", "value": {"enabled": False}},
            ]
        },
    )
    result = read_result(s, [])
    atomic_plan(s, {"definitions": [{"layer": "rule", "id": "R", "value": {"enabled": True}}]})
    assert s.result_get(s.project, result["resultId"])["staleReason"] == [
        {"code": "RULE_CHANGED", "dependency": "rule:R", "before": 1, "after": 2}
    ]
    result2 = read_result(s, [])
    atomic_plan(
        s,
        {
            "definitions": [
                {
                    "layer": "rule",
                    "id": "R",
                    "value": {"enabled": True, "references": [{"layer": "ontology", "id": "O"}]},
                }
            ]
        },
    )
    assert s.result_get(s.project, result2["resultId"])["staleReason"] == [
        {"code": "RULE_CHANGED", "dependency": "rule:R", "before": 2, "after": 3}
    ]


def test_definition_withdrawal_project_isolation_and_noop_audit(store):
    s = store
    s.create_project("other")
    other = s.public_project("other")
    for project in [s.project, other]:
        job = create(
            s,
            "test.atomic",
            project=project,
            plan={"definitions": [{"layer": "rule", "id": "R", "value": {}}]},
        )
        s.start_job(job["jobId"])
        s.commit_job(job["jobId"])
    other_before = s.project_get(other)
    atomic_plan(s, {"remove_definitions": [{"layer": "rule", "id": "R"}]})
    assert s.project_get(other) == other_before
    assert s.project_get(other)["dependencyVector"]["rule:R"] == 1
    before = s.vector("legacy-project")
    noop = atomic_plan(s, {"remove_definitions": [{"layer": "rule", "id": "unknown"}]})
    assert s.vector("legacy-project") == before
    marker = s.marker("legacy-project", noop["operationId"])
    assert json.loads(marker["plan"])["remove_definitions"] == [{"layer": "rule", "id": "unknown"}]
    assert (
        s.load_snapshot(marker["before_snapshot"])["state"]
        == s.load_snapshot(marker["after_snapshot"])["state"]
    )


def test_removal_default_none_keeps_old_marker_fingerprint_and_format2_open_is_readonly(tmp_path):
    path = tmp_path / "legacy-format2.sqlite"
    s = Store(path)
    s.create_project("p")
    marker = s.commit("p", 0, "old", "old-job")
    assert set(json.loads(marker["plan"])) == {
        "base",
        "definitions",
        "manual",
        "edits",
        "remove",
        "mapping",
    }
    assert s.commit("p", 0, "old", "old-job", remove_definitions=None) == marker
    s._db.execute("DROP TABLE definition_retirements")
    s.close()
    writer = sqlite3.connect(path, isolation_level=None)
    writer.execute("BEGIN IMMEDIATE")
    reopened = Store(path)  # No implicit DDL on legacy current-format open.
    assert reopened.revision("p") == 1
    assert not reopened._has_retirements()
    reopened.close()
    writer.execute("ROLLBACK")
    writer.close()
    reopened = Store(path)
    added = reopened.commit(
        "p", 1, "add", "job2", definitions=[{"layer": "rule", "id": "R", "value": {}}]
    )
    removed = reopened.commit(
        "p", 2, "remove", "job3", remove_definitions=[{"layer": "rule", "id": "R"}]
    )
    assert reopened._has_retirements()
    assert "rule:R" not in reopened.vector("p")
    assert reopened.load_snapshot(added["after_snapshot"])["dependencyVector"]["rule:R"] == 1
    assert removed["revision"] == 3
    reopened.close()


def test_selected_query_cannot_be_referenced_after_formal_withdrawal(store):
    s = store
    atomic_plan(s, {"definitions": [{"layer": "query", "id": "Q", "value": {}}]})
    before = s._definitions(s.load_snapshot(s.project_get(s.project)["inputSnapshotId"]))
    assert (
        "query:Q"
        in s.contract.derive_dependencies("query.execute", "Q", "asserted", before)["keys"]
    )
    atomic_plan(s, {"remove_definitions": [{"layer": "query", "id": "Q"}]})
    after = s._definitions(s.load_snapshot(s.project_get(s.project)["inputSnapshotId"]))
    assert all(d["id"] != "Q" for d in after)
    with pytest.raises(ValueError):
        s.contract.derive_dependencies("query.execute", "Q", "asserted", after)


def test_withdrawing_mapping_retains_asserted_ownership_and_historical_source(store):
    s = store
    fact = {"subject": "urn:probe", "predicate": "urn:name", "object": '"source-value"'}
    fact["id"] = digest([fact["subject"], fact["predicate"], fact["object"]])
    atomic_plan(
        s,
        {
            "definitions": [{"layer": "mapping", "id": "M", "value": {}}],
            "mapping": {"id": "M", "rows": [{"row": "1", "facts": [fact]}]},
        },
    )
    facts_before = s.state("legacy-project")["facts"]
    result = read_result(s, [])
    atomic_plan(s, {"remove_definitions": [{"layer": "mapping", "id": "M"}]})
    assert s.state("legacy-project")["facts"] == facts_before
    assert s.state("legacy-project")["facts"][0]["owner"] == "M"
    assert "mapping:M" not in s.project_get(s.project)["dependencyVector"]
    assert s.result_get(s.project, result["resultId"])["staleReason"] == [
        {"code": "MAPPING_INPUT_CHANGED", "dependency": "mapping:M", "before": 1, "after": 0}
    ]
    assert s.mapping_status("legacy-project", "M")["generatedVersion"] == 1


def test_retired_mapping_cannot_write_again_without_explicit_readd(store):
    from ontolearn_engine.storage import Conflict

    s = store
    atomic_plan(s, {"definitions": [{"layer": "mapping", "id": "M", "value": {}}]})
    atomic_plan(s, {"remove_definitions": [{"layer": "mapping", "id": "M"}]})
    before = list(s._db.iterdump())
    with pytest.raises(Conflict) as error:
        create(s, "test.atomic", plan={"mapping": {"id": "M", "rows": []}})
    assert error.value.category == "dependency"
    assert list(s._db.iterdump()) == before
    atomic_plan(
        s,
        {
            "definitions": [{"layer": "mapping", "id": "M", "value": {}}],
            "mapping": {"id": "M", "rows": []},
        },
    )
    assert s.project_get(s.project)["dependencyVector"]["mapping:M"] == 3


@pytest.mark.parametrize(
    "removals",
    [
        True,
        {},
        [None],
        [{"layer": "unknown", "id": "R"}],
        [{"layer": "rule", "id": ""}],
        [{"layer": "rule", "id": "R", "extra": True}],
        [{"layer": "rule", "id": "R"}] * 2,
    ],
)
def test_removal_input_shape_rejected_without_effect(store, removals):
    before = list(store._db.iterdump())
    with pytest.raises(ValueError):
        store.commit("legacy-project", 0, uid(), uid(), remove_definitions=removals)
    assert list(store._db.iterdump()) == before


def stored_derived_fixture(s):
    """Real immutable storage metadata only; no semantic executor or capability is opened."""
    job = create(s, "reasoning.execute")
    s.start_job(job["jobId"])
    return s.finish_read_job(job["jobId"], [], kind="reasoning")


def test_existing_full_acceptance_is_idempotent_after_derived_source_payload_is_evicted(store):
    s = store
    source = stored_derived_fixture(s)
    original_input = {**source["input"], "derivedResultIds": [source["resultRef"]["resultId"]]}
    operation = uid()
    accepted = s.create_job(s.project, operation, "test.read", original_input, None, IMPL, LIMITS)
    stored_derived_fixture(s)  # Same result identity is now a newer immutable result.
    assert source["resultRef"]["resultId"] in s.collect_cache()
    assert s.result_get(s.project, source["resultRef"]["resultId"])["payloadStatus"] == "evicted"
    assert (
        s.create_job(s.project, operation, "test.read", original_input, None, IMPL, LIMITS)
        == accepted
    )
    # A new acceptance still requires actual available source payloads.
    with pytest.raises(JobFault, match="IDENTITY_CONFLICT"):
        s.create_job(s.project, uid(), "test.read", original_input, None, IMPL, LIMITS)
    assert s.get_job(s.project, accepted["jobId"]) == accepted


@pytest.mark.parametrize(
    "changed", ["capability", "definition", "parameters", "derived", "implementation", "limits"]
)
def test_existing_claim_compares_every_complete_caller_binding_even_after_eviction(store, changed):
    s = store
    source = stored_derived_fixture(s)
    input_ = {**source["input"], "derivedResultIds": [source["resultRef"]["resultId"]]}
    operation = uid()
    s.create_job(s.project, operation, "test.read", input_, None, IMPL, LIMITS)
    stored_derived_fixture(s)
    s.collect_cache()
    capability, implementation, limits = "test.read", dict(IMPL), dict(LIMITS)
    if changed == "capability":
        capability = "query.execute"
    elif changed == "definition":
        input_ = {**input_, "definitionId": "different"}
    elif changed == "parameters":
        input_ = {**input_, "parametersHash": s.put_blob(s.project, {"workMs": 1})}
    elif changed == "derived":
        input_ = {**input_, "derivedResultIds": []}
    elif changed == "implementation":
        implementation["engineVersion"] = "0.2.0"
    elif changed == "limits":
        limits["totalMs"] += 1
    with pytest.raises(JobFault, match="IDENTITY_CONFLICT"):
        s.create_job(s.project, operation, capability, input_, None, implementation, limits)


def test_existing_atomic_acceptance_keeps_full_frozen_plan_after_later_revision(store):
    s = store
    original = create(
        s, "test.atomic", plan={"definitions": [{"layer": "rule", "id": "R", "value": {}}]}
    )
    atomic_plan(s, {"definitions": [{"layer": "rule", "id": "different", "value": {}}]})
    assert (
        s.create_job(
            s.project,
            original["operationId"],
            original["capability"],
            original["input"],
            original["confirmationRef"],
            IMPL,
            LIMITS,
        )
        == original
    )
    # A distinct genuine confirmation for another complete plan is not interchangeable.
    other = create(
        s, "test.atomic", plan={"definitions": [{"layer": "rule", "id": "different2", "value": {}}]}
    )
    with pytest.raises(JobFault, match="IDENTITY_CONFLICT"):
        s.create_job(
            s.project,
            original["operationId"],
            original["capability"],
            original["input"],
            other["confirmationRef"],
            IMPL,
            LIMITS,
        )


def test_existing_claim_rechecks_frozen_parameter_body_not_only_caller_hash(store, monkeypatch):
    s = store
    original = create(s, parameters={"workMs": 1})
    monkeypatch.setattr(s, "blob", lambda *_: {"workMs": 2})
    with pytest.raises(JobFault, match="INVALID_STATE"):
        s.create_job(
            s.project,
            original["operationId"],
            original["capability"],
            original["input"],
            None,
            IMPL,
            LIMITS,
        )


def test_existing_round_claim_rechecks_frozen_event_blob_binding(store, monkeypatch):
    s = store
    original = create(s, "test.rounds", parameters={"maxRounds": 2, "events": ["a"]})
    events_ref = s.job_context(original["jobId"])["runConfig"]["eventsRef"]
    actual_blob = s.blob
    monkeypatch.setattr(
        s,
        "blob",
        lambda project, ref: ["changed"] if ref == events_ref else actual_blob(project, ref),
    )
    with pytest.raises(JobFault, match="INVALID_STATE"):
        s.create_job(
            s.project,
            original["operationId"],
            original["capability"],
            original["input"],
            None,
            IMPL,
            LIMITS,
        )


class TestColdSnapshotAcceptance:
    def test_accepted_claim_does_not_reconstruct_an_unavailable_snapshot(self, store, monkeypatch):
        s = store
        job = create(s)
        original_load = s.load_snapshot

        def unavailable(identity):
            if identity == job["inputSnapshotId"]:
                raise KeyError("Missing replay input snapshot")
            return original_load(identity)

        # Read-fault injection into our own real store, not a damaged database
        # experiment: accepted idempotence must retain the strict history read.
        monkeypatch.setattr(s, "load_snapshot", unavailable)
        trace = []
        before = "\n".join(s._db.iterdump())
        s._db.set_trace_callback(trace.append)
        with pytest.raises(KeyError, match="Missing replay input snapshot"):
            s.create_job(
                s.project, job["operationId"], job["capability"], job["input"], None, IMPL, LIMITS
            )
        s._db.set_trace_callback(None)
        assert not any("INSERT" in sql.upper() and "SNAPSHOTS" in sql.upper() for sql in trace)
        assert "\n".join(s._db.iterdump()) == before

    def test_cold_input_materializes_atomically_and_replays_after_revision_and_reopen(self, store):
        s = store
        cold = s.project_get(s.project)
        assert s._db.execute("SELECT count(*) FROM snapshots").fetchone()[0] == 0
        job = create(s)
        assert job["inputSnapshotId"] == cold["inputSnapshotId"]
        frozen = s.job_context(job["jobId"])["snapshot"]
        assert s.load_snapshot(cold["inputSnapshotId"]) == frozen
        s.commit(
            "legacy-project",
            0,
            uid(),
            uid(),
            manual=[
                {
                    "id": digest(["urn:cold", "urn:value", '"later"']),
                    "subject": "urn:cold",
                    "predicate": "urn:value",
                    "object": '"later"',
                }
            ],
        )
        assert s.project_get(s.project)["inputSnapshotId"] != cold["inputSnapshotId"]
        s.start_job(job["jobId"])
        done = s.finish_read_job(job["jobId"], [row(0)])
        result_id = done["resultRef"]["resultId"]
        result = s.result_get(s.project, result_id)
        assert result["inputSnapshotId"] == cold["inputSnapshotId"]
        assert result["inputProjectRevision"] == 0 and result["state"] == "stale"
        public, path = s.project, s.path
        s.close()
        reopened = JobStore(path, contract=CONTRACT)
        try:
            assert (
                reopened.create_job(
                    public, job["operationId"], job["capability"], job["input"], None, IMPL, LIMITS
                )
                == done
            )
            assert reopened.load_snapshot(cold["inputSnapshotId"]) == frozen
            assert reopened._project_snapshot(cold["inputSnapshotId"], "legacy-project") == frozen
            assert reopened.result_get(public, result_id)["inputProjectRevision"] == 0
        finally:
            reopened.close()

    @pytest.mark.parametrize("failure", ["invalid-parameters", "before-commit"])
    def test_rejected_acceptance_rolls_back_snapshot_job_and_claim_together(self, store, failure):
        s = store
        cold = s.project_get(s.project)
        parameters = {"arbitrary": True} if failure == "invalid-parameters" else {}
        input_ = {
            "inputSnapshotId": cold["inputSnapshotId"],
            "scope": "asserted",
            "definitionId": "probe",
            "parametersHash": s.put_blob(s.project, parameters),
            "derivedResultIds": [],
            "preparedPlanRef": None,
        }
        before = "\n".join(s._db.iterdump())

        def hook(phase):
            if failure == "before-commit" and phase == "before_commit":
                raise RuntimeError("acceptance rollback")

        expected = JobFault if failure == "invalid-parameters" else RuntimeError
        with pytest.raises(expected):
            s.create_job(
                s.project,
                uid(),
                "test.read",
                input_,
                None,
                IMPL,
                LIMITS,
                _acceptance_hook=hook,
            )
        assert "\n".join(s._db.iterdump()) == before
        assert s._db.execute("SELECT count(*) FROM snapshots").fetchone()[0] == 0
        assert s._db.execute("SELECT count(*) FROM jobs").fetchone()[0] == 0
        assert s._db.execute("SELECT count(*) FROM operation_claims").fetchone()[0] == 0
        assert not s._db.in_transaction

    def test_missing_wrong_project_identity_rejects_without_current_substitution(self, store):
        from ontolearn_engine.storage import Conflict

        s = store
        s.create_project("other-cold")
        other = s.public_project("other-cold")
        foreign = s.project_get(other)["inputSnapshotId"]
        input_ = {
            "inputSnapshotId": foreign,
            "scope": "asserted",
            "definitionId": "probe",
            "parametersHash": s.put_blob(s.project, {}),
            "derivedResultIds": [],
            "preparedPlanRef": None,
        }
        before = "\n".join(s._db.iterdump())
        with pytest.raises(Conflict, match="Current snapshot identity changed") as caught:
            s.create_job(s.project, uid(), "test.read", input_, None, IMPL, LIMITS)
        assert caught.value.code == "IDENTITY_CONFLICT"
        assert "\n".join(s._db.iterdump()) == before
        with pytest.raises(KeyError, match="Missing replay input snapshot"):
            s.load_snapshot(foreign)
        with pytest.raises(KeyError, match="Missing replay input snapshot"):
            s._project_snapshot(foreign, "legacy-project")

    def test_cold_atomic_prepare_materializes_before_strict_plan_consumption(self, store):
        s = store
        cold = s.project_get(s.project)
        assert s._db.execute("SELECT count(*) FROM snapshots").fetchone()[0] == 0
        job = create(
            s,
            "test.atomic",
            plan={
                "definitions": [{"layer": "rule", "id": "cold-rule", "value": {"enabled": True}}]
            },
        )
        assert job["inputSnapshotId"] == cold["inputSnapshotId"]
        assert s.job_context(job["jobId"])["snapshot"] == s.load_snapshot(cold["inputSnapshotId"])
        s.start_job(job["jobId"])
        done = s.commit_job(job["jobId"])
        assert done["state"] == "succeeded"
        marker = s.marker("legacy-project", job["operationId"])
        assert marker["before_snapshot"] == cold["inputSnapshotId"]
        assert (
            s._project_snapshot(marker["after_snapshot"], "legacy-project")["projectRevision"] == 1
        )

    def test_existing_wrong_hash_row_is_rejected_without_repair(self, store):
        s = store
        cold = s.project_get(s.project)
        malformed = deepcopy(s._snapshot_projection("legacy-project"))
        malformed["projectRevision"] = 99
        s._db.execute(
            "INSERT INTO snapshots VALUES(?,?)",
            (cold["inputSnapshotId"], json.dumps(malformed)),
        )
        parameters = s.put_blob(s.project, {})
        before = "\n".join(s._db.iterdump())
        with pytest.raises(ValueError, match="Snapshot integrity failure"):
            s.project_get(s.project)
        with pytest.raises(ValueError, match="Snapshot integrity failure"):
            s.create_job(
                s.project,
                uid(),
                "test.read",
                {
                    "inputSnapshotId": cold["inputSnapshotId"],
                    "scope": "asserted",
                    "definitionId": "probe",
                    "parametersHash": parameters,
                    "derivedResultIds": [],
                    "preparedPlanRef": None,
                },
                None,
                IMPL,
                LIMITS,
            )
        assert "\n".join(s._db.iterdump()) == before

    @pytest.mark.parametrize(
        "variant",
        ["missing", "whitespace", "quoted-name", "wrong-type", "wrong-table", "duplicate"],
    )
    def test_noncanonical_reopen_probe_never_takes_the_healthy_shortcut(
        self, tmp_path, monkeypatch, variant
    ):
        path = tmp_path / "catalog-probe.sqlite"
        original = JobStore(path, contract=CONTRACT)
        before = "\n".join(original._db.iterdump())
        original.close()
        connect = sqlite3.connect
        probes = []
        writes = []

        class CatalogConnection(sqlite3.Connection):
            def execute(self, statement, parameters=()):
                if statement.startswith(
                    "SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name IN ("
                ):
                    rows = [tuple(value) for value in super().execute(statement, parameters)]
                    assert len(rows) == 30
                    changed = list(rows[0])
                    if variant == "missing":
                        rows.pop()
                    elif variant == "whitespace":
                        changed[3] = changed[3].replace("CREATE ", "CREATE  ", 1)
                        rows[0] = tuple(changed)
                    elif variant == "quoted-name":
                        changed[3] = changed[3].replace(changed[1], '"' + changed[1] + '"', 1)
                        rows[0] = tuple(changed)
                    elif variant == "wrong-type":
                        changed[0] = "index"
                        rows[0] = tuple(changed)
                    elif variant == "wrong-table":
                        changed[2] = "not_the_original_owner"
                        rows[0] = tuple(changed)
                    else:
                        rows.append(rows[0])
                    probes.append(rows)
                    return rows
                if statement == "BEGIN IMMEDIATE":
                    writes.append(statement)
                    # A fake catalog observation, not a physical schema mutation.
                    # Stop at the unchanged fallback writer entry, before any DDL.
                    raise RuntimeError("original catalog creation path")
                return super().execute(statement, parameters)

        def observed_connect(*args, **kwargs):
            return connect(*args, **kwargs, factory=CatalogConnection)

        monkeypatch.setattr(sqlite3, "connect", observed_connect)
        with pytest.raises(RuntimeError, match="original catalog creation path"):
            JobStore(path, contract=CONTRACT)
        assert len(probes) == 1
        assert writes == ["BEGIN IMMEDIATE"]
        readback = connect(path, isolation_level=None)
        try:
            assert "\n".join(readback.iterdump()) == before
        finally:
            readback.close()


class TestColdRestoreSnapshot:
    def test_cold_project_get_identity_is_consumed_by_restore_preview_and_commit(self, store):
        from ontolearn_engine.project import ProjectTransactions

        s = store
        cold = s.project_get(s.project)
        identity = cold["inputSnapshotId"]
        expected = s._snapshot_projection("legacy-project")
        assert s._db.execute("SELECT count(*) FROM snapshots").fetchone()[0] == 0
        before_state = s.state("legacy-project")
        service = ProjectTransactions(s)
        preview = service.preview_restore("legacy-project", identity)
        assert preview.intent == "restore" and preview.target == identity
        assert preview.base == cold["projectRevision"] == 0
        assert json.loads(preview.before_json) == before_state
        assert json.loads(preview.after_json) == before_state
        assert preview.overwritten_operations == ()
        assert s.load_snapshot(identity) == expected
        assert s._db.execute("SELECT count(*) FROM snapshots").fetchone()[0] == 1
        assert s._db.execute("SELECT count(*) FROM commits").fetchone()[0] == 0
        assert s.revision("legacy-project") == 0
        marker = service.commit(preview, uid(), uid(), confirmed_preview=preview.identity)
        assert marker["before_snapshot"] == identity
        assert marker["revision"] == 1
        assert s.state("legacy-project") == before_state
        assert s._project_snapshot(identity, "legacy-project") == expected
        assert not s._db.in_transaction

    @pytest.mark.parametrize("kind", ["foreign", "future", "wrong-digest"])
    def test_restore_rejection_keeps_whole_database_unchanged(self, store, kind):
        from ontolearn_engine.project import ProjectFault, ProjectTransactions
        from ontolearn_engine.storage import Conflict

        s = store
        if kind == "foreign":
            s.create_project("foreign-restore")
            public = s.public_project("foreign-restore")
            identity = s.project_get(public)["inputSnapshotId"]
            assert s._db.execute("SELECT count(*) FROM snapshots").fetchone()[0] == 0
        elif kind == "future":
            # Shape-valid future-row negative evidence, not a warmed cold success fixture.
            future = deepcopy(s._snapshot_projection("legacy-project"))
            future["projectRevision"] += 1
            with s._transaction():
                identity = s._snapshot(future)
        else:
            identity = digest({"not": "a project snapshot"})
        before = "\n".join(s._db.iterdump())
        error = ProjectFault if kind == "future" else Conflict
        with pytest.raises(error) as caught:
            ProjectTransactions(s).preview_restore("legacy-project", identity)
        if kind == "future":
            assert caught.value.code == "RESTORE_FUTURE_SNAPSHOT"
        else:
            assert caught.value.category == "identity"
        assert "\n".join(s._db.iterdump()) == before
        assert not s._db.in_transaction

    def test_failed_restore_preview_rolls_back_cold_materialization_and_domain_write(
        self, store, monkeypatch
    ):
        from ontolearn_engine.project import ProjectTransactions

        s = store
        cold = s.project_get(s.project)
        identity = cold["inputSnapshotId"]
        assert s._db.execute("SELECT count(*) FROM snapshots").fetchone()[0] == 0
        before = "\n".join(s._db.iterdump())
        original_commit = s.commit
        reached = []

        def fail_after_domain_write(*args, **kwargs):
            marker = original_commit(*args, **kwargs)
            assert marker["before_snapshot"] == identity
            assert s.load_snapshot(identity)["projectRevision"] == 0
            reached.append(marker["revision"])
            raise RuntimeError("restore preview transaction failure")

        monkeypatch.setattr(s, "commit", fail_after_domain_write)
        with pytest.raises(RuntimeError, match="restore preview transaction failure"):
            ProjectTransactions(s).preview_restore("legacy-project", identity)
        assert reached == [1]
        assert "\n".join(s._db.iterdump()) == before
        assert s._db.execute("SELECT count(*) FROM snapshots").fetchone()[0] == 0
        assert s._db.execute("SELECT count(*) FROM commits").fetchone()[0] == 0
        assert not s._db.in_transaction
        with pytest.raises(KeyError, match="Missing replay input snapshot"):
            s.load_snapshot(identity)
