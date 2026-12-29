"""A single manifest comparison must use one coherent definition set."""

from uuid import uuid4

from ontolearn_engine.job_store import JobStore
from ontolearn_engine.resources import CONTRACT


def test_manifest_reasons_load_definitions_once_and_refresh_after_commit(tmp_path):
    store = JobStore(tmp_path / "manifest.sqlite", contract=CONTRACT, target_format=3)
    project = str(uuid4())
    try:
        store.create_project(project)
        vector, manifests = store._dependencies(
            "reasoning.execute",
            {"definitionId": "quality-reasoning", "scope": "asserted", "derivedResultIds": []},
            store._snapshot_projection(project),
        )
        assert set(manifests) == {"ontology", "mapping", "rule"}

        def compare(groups):
            statements = []
            with store._read():
                store._db.set_trace_callback(statements.append)
                try:
                    changes = store._set_reasons(vector, groups, project)
                finally:
                    store._db.set_trace_callback(None)
            reads = sum("SELECT layer,id,payload FROM definitions" in sql for sql in statements)
            return changes, reads

        assert compare({}) == ([], 0)
        assert compare(manifests) == ([], 1)
        store.commit(
            project,
            0,
            str(uuid4()),
            str(uuid4()),
            definitions=[{"layer": "rule", "id": "first", "value": {"enabled": False}}],
        )
        assert compare(manifests) == (
            [{"code": "RULE_CHANGED", "dependency": "rule:first", "before": 0, "after": 1}],
            1,
        )
    finally:
        store.close()
