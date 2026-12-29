"""Quality history must index every batch without buffering unrelated blobs."""

import sqlite3
from uuid import uuid4

from ontolearn_engine.job_store import JobStore
from ontolearn_engine.project.quality_definitions import _prepare_batches
from ontolearn_engine.resources import CONTRACT


def test_quality_batches_process_rows_as_read_and_keep_newest_manifest(tmp_path, monkeypatch):
    store = JobStore(tmp_path / "quality.sqlite", contract=CONTRACT, target_format=3)
    try:
        project = str(uuid4())
        store.create_project(project)
        previous = {
            "kind": "quality.prepare.batch.v1",
            "reasoningOperationId": "shared",
            "validationOperations": [{"operationId": "first", "definitionId": "a"}],
        }
        current = previous | {
            "validationOperations": [{"operationId": "second", "definitionId": "b"}]
        }
        store.put_blob(project, previous)
        for i in range(8):
            store.put_blob(project, {"index": i, "data": "x" * 16384})
        store.put_blob(project, current)
        other = str(uuid4())
        store.create_project(other)
        store.put_blob(other, current | {"reasoningOperationId": "foreign"})

        # Count fetched rows at first consumption, independent of timing or GC.
        fetched = 0
        consumed = []

        class ObservedRow(sqlite3.Row):
            def __getitem__(self, key):
                consumed.append(fetched)
                return super().__getitem__(key)

        def observe(cursor, values):
            nonlocal fetched
            fetched += 1
            return ObservedRow(cursor, values)

        with store._read(), monkeypatch.context() as patch:
            patch.setattr(store._db, "row_factory", observe)
            batches = _prepare_batches(store, project)
        assert batches == {"shared": current, "first": previous, "second": current}
        assert batches["shared"] is batches["second"]
        assert consumed[0] < fetched
    finally:
        store.close()
