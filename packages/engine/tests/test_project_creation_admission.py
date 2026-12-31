"""Trace creation admission and independent reconciliation on a real Store3."""

from contextlib import closing

import pytest
from ontolearn_engine.job_store import JobStore
from ontolearn_engine.project.project_lifecycle import CreationFault
from ontolearn_engine.resources import CONTRACT
from test_mainline_example_create import intent


@pytest.fixture
def populated(tmp_path):
    with closing(
        JobStore(tmp_path / "admission.sqlite", contract=CONTRACT, target_format=3)
    ) as store:
        db = store._db
        db.execute('CREATE TABLE "extra""data" ("a""b", payload)')
        db.execute("""INSERT INTO "extra""data" VALUES(CAST(x'c328' AS TEXT), zeroblob(321))""")
        yield store


def create(store, kind, **kwargs):
    value = intent()
    operation = value["request"]["operationId"]
    if kind == "example":
        return store.commit(None, None, operation, None, example_creation=value, **kwargs)
    blank = {
        "projectCreateCoreVersion": 1,
        "request": {
            "requestVersion": 1,
            "operationId": operation,
            "initialization": {"kind": "blank"},
            "name": "空白",
        },
        "origin": value["origin"],
        "readerLimits": value["readerLimits"],
    }
    return store.commit(None, None, operation, None, creation=blank, **kwargs)


@pytest.mark.parametrize("kind", ["blank", "example"])
def test_creation_scans_each_table_once_per_guard(populated, kind):
    db = populated._db
    tables = [
        '"' + name.replace('"', '""') + '"'
        for (name,) in db.execute("SELECT name FROM sqlite_master WHERE type='table'")
    ]
    trace = []
    db.set_trace_callback(trace.append)
    try:
        create(populated, kind)
    finally:
        db.set_trace_callback(None)
    write = next(i for i, sql in enumerate(trace) if sql.startswith("INSERT INTO projects "))

    def aggregates(statements):
        return [
            sql.rsplit(" FROM ", 1)[1]
            for sql in statements
            if sql.startswith("SELECT count(*),coalesce(sum(coalesce(length(")
        ]

    # Before writing: existing-history check, then caller-specific admission.
    # After writing: independent projection reconciliation, then final validation.
    assert aggregates(trace[:write]) == tables * 2
    assert aggregates(trace[write:]) == tables * 2


@pytest.mark.parametrize("kind,phase", [("blank", "create_head"), ("example", "example_receipt")])
def test_unexpected_growth_after_projection_rolls_back(populated, kind, phase):
    db = populated._db

    def grow(event):
        if event == phase:
            db.execute('UPDATE "extra""data" SET payload=zeroblob(322)')

    with pytest.raises(CreationFault, match="^structure$"):
        create(populated, kind, hook=grow)
    assert not db.in_transaction
    assert db.execute('SELECT length(payload) FROM "extra""data"').fetchone()[0] == 321
    assert db.execute("SELECT count(*) FROM projects").fetchone()[0] == 0
