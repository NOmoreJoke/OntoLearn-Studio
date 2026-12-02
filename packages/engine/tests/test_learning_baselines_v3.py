"""W9-4 course-3, glossary-3, v2 schema projection and offline-course-2 history tests."""

import json
import shutil
from pathlib import Path
from uuid import uuid4

import pytest
from ontolearn_engine.coordinator import _JOB_READY, Coordinator
from ontolearn_engine.job_store import JobStore
from ontolearn_engine.learning.baselines import READING_FORBIDDEN_FRAGMENTS, file_digest, verify
from ontolearn_engine.learning.service import Attempt, Context, LearningService
from ontolearn_engine.project import learning_ledger
from ontolearn_engine.resources import CONTRACT

ROOT = Path(__file__).resolve().parents[3]


def _refresh_digest(root: Path, relative: str) -> None:
    manifest_path = root / "tests/fixtures/product-baselines/manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["files"][relative] = file_digest(root / relative)
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


def test_verify_rejects_forbidden_fragment_in_reading(tmp_path):
    copy_root = tmp_path / "repo"
    for relative in ("content/learning", "tests/fixtures/product-baselines", "docs/prd"):
        shutil.copytree(ROOT / relative, copy_root / relative)
    course_path = copy_root / "content/learning/course.json"
    course = json.loads(course_path.read_text(encoding="utf-8"))
    quality = next(t for t in course["tasks"] if t["id"] == "quality")
    quality["readings"][0]["content"] += "\n禁用片段示例：owl:Class"
    course_path.write_text(
        json.dumps(course, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    _refresh_digest(copy_root, "content/learning/course.json")

    with pytest.raises(ValueError, match="Reading discloses practice steps"):
        verify(copy_root)


def test_verify_rejects_forbidden_fragment_in_self_assessment_explanation(tmp_path):
    copy_root = tmp_path / "repo"
    for relative in ("content/learning", "tests/fixtures/product-baselines", "docs/prd"):
        shutil.copytree(ROOT / relative, copy_root / relative)
    course_path = copy_root / "content/learning/course.json"
    course = json.loads(course_path.read_text(encoding="utf-8"))
    quality = next(t for t in course["tasks"] if t["id"] == "quality")
    quality["readings"][0]["selfAssessment"][0]["explanation"] += "\n禁用片段示例：owl:Class"
    course_path.write_text(
        json.dumps(course, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    _refresh_digest(copy_root, "content/learning/course.json")

    with pytest.raises(ValueError, match="Reading discloses practice steps"):
        verify(copy_root)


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
        legacy_sha = "2" * 64
        old_payload = learning_ledger.initial_payload(
            service,
            "business-ontology",
            1,
            checkpoint["domainSnapshotRef"],
            checkpoint["domainRevision"],
        )
        old_payload["courseVersion"] = "offline-course-2"
        old_payload["glossaryVersion"] = "glossary-2"
        old_payload["manifestSha256"] = legacy_sha
        old_payload["assistance"] = "partial-hints"
        old_payload["maxHintLevel"] = 1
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

        # Reporting historical attempt binds persisted course-2 metadata rather than course-3
        legacy_attempt = Attempt(
            context=Context(project_id, "business-ontology", attempt_id, biz["inputVersion"]),
            max_hint=1,
            assistance="partial-hints",
            operation_complete=True,
            independent_transfer_success=False,
            check_status="passed",
        )
        legacy_report = service.report_record(
            legacy_attempt,
            course_version=old_payload["courseVersion"],
            manifest_sha256=old_payload["manifestSha256"],
        )
        assert legacy_report["courseVersion"] == "offline-course-2"
        assert legacy_report["manifestSha256"] == legacy_sha

        explicit_none_report = service.report_record(
            legacy_attempt,
            course_version="offline-course-2",
            course_extension_version=None,
            manifest_sha256=None,
        )
        assert explicit_none_report["courseVersion"] == "offline-course-2"
        assert explicit_none_report["courseExtensionVersion"] is None
        assert explicit_none_report["manifestSha256"] is None

        default_report = service.report_record(legacy_attempt)
        assert default_report["courseVersion"] == service.course_version
        assert default_report["courseExtensionVersion"] == service.course_extension_version
        assert default_report["manifestSha256"] == service.manifest_sha256

        # Recording an observation on a completed legacy offline-course-2 task preserves its attempt
        obs_completed = learning_ledger.record_observation(
            store,
            project_id,
            {
                "projectId": project_id,
                "operationId": str(uuid4()),
                "taskId": "business-ontology",
                "observation": {"kind": "reading-opened", "readingId": "business-question"},
            },
            service,
            {"hostClientId": actor.session},
        )
        assert obs_completed["attemptId"] == attempt_id
        assert obs_completed["learningState"]["operationComplete"] is True
        completed_row = store._db.execute(
            "SELECT course, payload FROM app_learning WHERE attempt=?", (attempt_id,)
        ).fetchone()
        assert completed_row[0] == "offline-course-2"
        completed_payload = json.loads(completed_row[1])
        assert completed_payload["courseVersion"] == "offline-course-2"
        assert completed_payload["manifestSha256"] == legacy_sha

        # Recording an observation on an incomplete legacy offline-course-2 task
        # rolls over into a fresh course-3 attempt.
        incomplete_attempt_id = str(uuid4())
        incomplete_payload = learning_ledger.initial_payload(
            service,
            "quality",
            1,
            checkpoint["domainSnapshotRef"],
            checkpoint["domainRevision"],
        )
        incomplete_payload["courseVersion"] = "offline-course-2"
        incomplete_payload["glossaryVersion"] = "glossary-2"
        incomplete_payload["manifestSha256"] = legacy_sha
        incomplete_payload["assistance"] = "partial-hints"
        incomplete_payload["maxHintLevel"] = 1
        store.apply_application(
            project_id,
            str(uuid4()),
            {
                "type": "learning.record",
                "attempt": incomplete_attempt_id,
                "course": "offline-course-2",
                "task": "quality",
                "expectedRecordVersion": None,
                "payload": incomplete_payload,
                "assistanceEvent": None,
            },
            actor=actor.session,
            permission="write",
        )
        incomplete_obs_op = str(uuid4())
        obs_incomplete = learning_ledger.record_observation(
            store,
            project_id,
            {
                "projectId": project_id,
                "operationId": incomplete_obs_op,
                "taskId": "quality",
                "observation": {"kind": "reading-opened", "readingId": "owa-cwa-and-tbox-abox"},
            },
            service,
            {"hostClientId": actor.session},
        )
        assert obs_incomplete["attemptId"] != incomplete_attempt_id
        assert obs_incomplete["learningState"]["assistance"] == "partial-hints"
        old_quality_course = store._db.execute(
            "SELECT course FROM app_learning WHERE attempt=?", (incomplete_attempt_id,)
        ).fetchone()[0]
        assert old_quality_course == "offline-course-2"
        new_quality_course = store._db.execute(
            "SELECT course FROM app_learning WHERE attempt=?", (obs_incomplete["attemptId"],)
        ).fetchone()[0]
        assert new_quality_course == "offline-course-3"

        # Idempotent replay of the same operationId returns the same rolled-over attempt
        # and creates zero duplicate rows in app_learning.
        quality_count_before = store._db.execute(
            "SELECT COUNT(*) FROM app_learning WHERE task=?", ("quality",)
        ).fetchone()[0]
        assert quality_count_before == 2
        obs_replay = learning_ledger.record_observation(
            store,
            project_id,
            {
                "projectId": project_id,
                "operationId": incomplete_obs_op,
                "taskId": "quality",
                "observation": {"kind": "reading-opened", "readingId": "owa-cwa-and-tbox-abox"},
            },
            service,
            {"hostClientId": actor.session},
        )
        assert obs_replay["attemptId"] == obs_incomplete["attemptId"]
        quality_count_after = store._db.execute(
            "SELECT COUNT(*) FROM app_learning WHERE task=?", ("quality",)
        ).fetchone()[0]
        assert quality_count_after == 2

        # Writing under course-3 auto-rolls into a fresh offline-course-3 attempt
        # while keeping the historical course-2 row intact and preserving the assistance floor
        hint_res = learning_ledger.record_hint(
            store,
            project_id,
            {
                "projectId": project_id,
                "operationId": str(uuid4()),
                "taskId": "business-ontology",
                "level": 2,
            },
            service,
            {"hostClientId": actor.session},
        )
        assert hint_res["attemptId"] != attempt_id
        assert hint_res["learningState"]["assistance"] == "partial-hints"
        assert hint_res["learningState"]["maxHintLevel"] == 2

        # Verify historical SQLite row retained original offline-course-2 tag without overwrite
        course_col = store._db.execute(
            "SELECT course FROM app_learning WHERE attempt=?", (attempt_id,)
        ).fetchone()[0]
        assert course_col == "offline-course-2"
        new_course_col = store._db.execute(
            "SELECT course FROM app_learning WHERE attempt=?", (hint_res["attemptId"],)
        ).fetchone()[0]
        assert new_course_col == "offline-course-3"
    finally:
        actor.mainline.close()
        store.close()
