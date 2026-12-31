"""The eviction check and the derived worker rebuild share one read transaction."""

import pytest
from ontolearn_engine.job_store import JobFault
from ontolearn_engine.resources import LIMITS, semantic_identity
from ontolearn_engine.storage import digest
from test_w3a_quality_b3 import request_input, run_semantic, seed_quality
from test_w4_a2_harness import open_blank, runtime, uid


@pytest.fixture
def derived_validation(tmp_path):
    with runtime(tmp_path) as (actor, store):
        project = open_blank(actor)
        seed_quality(store, project)
        reasoning = run_semantic(store, project, "reasoning.execute")
        source = reasoning["resultRef"]["resultId"]
        input_ = {
            **request_input(reasoning["inputSnapshotId"], "name-required", "asserted+derived"),
            "parametersHash": store.put_blob(project, {"inputSelection": "current"}),
            "derivedResultIds": [source],
        }
        job = store.create_job(
            project, uid(), "validation.execute", input_, None, semantic_identity(), LIMITS
        )
        yield store, job, store.job_context(job["jobId"]), source


def test_worker_reads_source_metadata_once_per_rebuild(derived_validation, monkeypatch):
    store, job, context, source = derived_validation
    project = job["projectId"]
    metadata = store.result_get(project, source)
    original_get = store.result_get
    lookups = []

    def observe(project_id, result_id):
        lookups.append((project_id, result_id, store._db.in_transaction))
        return original_get(project_id, result_id)

    monkeypatch.setattr(store, "result_get", observe)
    request = store.worker_semantic_request(job, context)
    assert digest(request) == context["semanticRequestSha256"]
    assert lookups == [(project, source, True)]

    # A pre-R8 digest binds the former 17-key projection. Its fallback still
    # reads live metadata separately after the request transaction has ended.
    legacy = dict(context)
    del legacy["semanticRequestVersion"]
    legacy["semanticRequestSha256"] = digest(
        {**request, "selected": {**request["selected"], "metadata": metadata}}
    )
    lookups.clear()
    assert store.worker_semantic_request(job, legacy) == request
    assert lookups == [(project, source, True), (project, source, False)]

    lookups.clear()
    with pytest.raises(JobFault, match="INVALID_STATE"):
        store.worker_semantic_request(job, dict(context, semanticRequestSha256="0" * 64))
    assert lookups == [(project, source, True)]


def test_worker_rechecks_eviction_before_request_validation(derived_validation):
    store, job, context, source = derived_validation
    project = job["projectId"]
    wrong_params = dict(context, parameters={})
    multiple = dict(job, input=dict(job["input"], derivedResultIds=[source, source]))
    with pytest.raises(JobFault, match="INVALID_REQUEST") as error:
        store.worker_semantic_request(multiple, context)
    assert error.value.params == {"field": "identity"}
    with pytest.raises(JobFault, match="INVALID_REQUEST") as error:
        store.worker_semantic_request(multiple, wrong_params)
    assert error.value.params == {"field": "params"}

    missing = dict(job, input=dict(job["input"], derivedResultIds=[source, uid()]))
    with pytest.raises(JobFault, match="NOT_FOUND") as error:
        store.worker_semantic_request(missing, wrong_params)
    assert error.value.params == {"resource": "result"}

    # Same-snapshot replacement permits replay, but a new current request
    # must still reject the old source. Eviction takes priority over bad params.
    before = store.worker_semantic_request(job, context)
    run_semantic(store, project, "reasoning.execute")
    assert store.result_get(project, source)["state"] == "historical"
    assert store.worker_semantic_request(job, context) == before
    with pytest.raises(JobFault, match="INVALID_REQUEST") as error:
        store.prepare_semantic_request(
            project,
            job["capability"],
            job["input"],
            context["parameters"],
            context["snapshot"],
            job["implementation"],
            job["confirmationRef"],
        )
    assert error.value.params == {"field": "identity"}
    assert source in store.collect_cache()
    with pytest.raises(JobFault, match="PAYLOAD_EVICTED") as error:
        store.worker_semantic_request(job, wrong_params)
    assert error.value.params == {"resultId": source}
