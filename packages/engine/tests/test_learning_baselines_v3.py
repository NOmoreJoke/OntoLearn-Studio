"""W9-4 course-3, glossary-3, v2 schema projection and offline-course-2 history tests."""

import json
from pathlib import Path
from uuid import uuid4

from ontolearn_engine.coordinator import _JOB_READY, Coordinator
from ontolearn_engine.job_store import JobStore
from ontolearn_engine.learning.baselines import READING_FORBIDDEN_FRAGMENTS, verify
from ontolearn_engine.learning.service import LearningService
from ontolearn_engine.project import learning_ledger
from ontolearn_engine.resources import CONTRACT

ROOT = Path(__file__).resolve().parents[3]


def test_course_v3_anti_leakage_and_mounted_readings():
    result = verify(ROOT)
    assert result["courseVersion"] == "offline-course-3"
    assert result["glossaryVersion"] == "glossary-3"

    course = json.loads((ROOT / "content/learning/course.json").read_text(encoding="utf-8"))
    for task in course["tasks"]:
        hint_texts = [h["text"] for h in task["hints"] if h["level"] >= 2]
        for reading in task.get("readings", []):
            for fragment in READING_FORBIDDEN_FRAGMENTS:
                assert fragment not in reading["content"]
            for hint in hint_texts:
                assert hint not in reading["content"]

    quality = next(t for t in course["tasks"] if t["id"] == "quality")
    assert [r["id"] for r in quality["readings"]] == ["owa-cwa-and-tbox-abox"]
    assert quality["readings"][0]["optional"] is False


def test_glossary_v3_has_39_entries_and_22_plus_cross_paradigm():
    glossary = json.loads((ROOT / "content/learning/glossary.json").read_text(encoding="utf-8"))
    assert glossary["version"] == "glossary-3"
    assert len(glossary["entries"]) == 39
    with_cp = [e for e in glossary["entries"] if "crossParadigm" in e]
    assert len(with_cp) >= 22
    for entry in glossary["entries"]:
        assert entry["category"] in {"foundation", "owl-semantics", "engineering", "architecture"}


def test_ledger_projection_strips_extra_glossary_fields_and_reads_v2_attempts(tmp_path):
    store = JobStore(tmp_path / "library.sqlite", contract=CONTRACT, target_format=3)
    actor = Coordinator(store, profile="business3", _ready=_JOB_READY)
    try:
        hello_req = {
            "kind": "request",
            "id": str(uuid4()),
            "protocolVersion": 2,
            "engineSessionId": None,
            "method": "hello",
            "params": {"supportedVersions": [3], "clientId": str(uuid4())},
        }
        assert actor.request(hello_req)["ok"]
        actor.finish_query_reply(hello_req["id"], emitted=True)

        create_req = {
            "kind": "request",
            "id": str(uuid4()),
            "protocolVersion": 3,
            "engineSessionId": actor.session,
            "method": "project.create",
            "params": {
                "requestVersion": 1,
                "operationId": str(uuid4()),
                "name": "w9-compat",
                "initialization": {"kind": "blank"},
            },
        }
        create_res = actor.request(create_req)
        actor.finish_query_reply(create_req["id"], emitted=True)
        assert create_res["ok"]
        project_id = create_res["result"]["projectId"]

        open_req = {
            "kind": "request",
            "id": str(uuid4()),
            "protocolVersion": 3,
            "engineSessionId": actor.session,
            "method": "project.open",
            "params": {"projectId": project_id},
        }
        assert actor.request(open_req)["ok"]
        actor.finish_query_reply(open_req["id"], emitted=True)

        internal = store._project(project_id)
        checkpoint = store.project_checkpoint(internal)
        service = LearningService(ROOT)

        # Simulate a historical offline-course-2 attempt persisted before W9 upgrade
        old_payload = learning_ledger.initial_payload(
            service,
            "business-ontology",
            1,
            checkpoint["domainSnapshotRef"],
            checkpoint["domainRevision"],
        )
        old_payload["courseVersion"] = "offline-course-2"
        old_payload["glossaryVersion"] = "glossary-2"
        old_payload["operationComplete"] = True
        old_payload["checkStatus"] = "passed"
        attempt_id = str(uuid4())
        store.apply_application(
            project_id,
            str(uuid4()),
            {
                "type": "learning.record",
                "attempt": attempt_id,
                "course": "offline-course-2",
                "task": "business-ontology",
                "expectedRecordVersion": None,
                "payload": old_payload,
                "assistanceEvent": None,
            },
            actor=actor.session,
            permission="write",
        )

        projection = learning_ledger.read_projection(store, project_id, service)
        assert projection["courseMeta"]["courseVersion"] == "offline-course-3"
        assert projection["courseMeta"]["glossaryVersion"] == "glossary-3"
        assert len(projection["glossary"]) == 39
        allowed_keys = {"term", "aliases", "plain", "example", "technical", "boundary"}
        for item in projection["glossary"]:
            assert set(item.keys()) == allowed_keys

        # Historical offline-course-2 row loads read-only with original completion preserved
        biz = next(t for t in projection["tasks"] if t["taskId"] == "business-ontology")
        assert biz["attemptId"] == attempt_id
        assert biz["operationComplete"] is True
        assert biz["checkStatus"] == "passed"

        # Verify SQLite row retained original offline-course-2 tag without migration
        course_col = store._db.execute(
            "SELECT course FROM app_learning WHERE attempt=?", (attempt_id,)
        ).fetchone()[0]
        assert course_col == "offline-course-2"
    finally:
        actor.mainline.close()
        store.close()
