"""Cross-runtime conformance tests between V3 TS semantic kernel and Python RDFLib/pySHACL."""

import json
import subprocess
from pathlib import Path

from pyshacl import validate
from rdflib import Graph

ROOT = Path(__file__).resolve().parents[3]


def _dump_v3_artifacts() -> dict:
    script = """
const path = require('path');
const { createJiti } = require(path.join(process.cwd(), 'node_modules', 'jiti'));
const jiti = createJiti(path.join(process.cwd(), 'package.json'));
const rdf = jiti('./apps/desktop/src/renderer/src/v3/kernel/rdf-turtle.ts');
const hyd = jiti('./apps/desktop/src/renderer/src/v3/kernel/table-hydrator.ts');
const rs = jiti('./apps/desktop/src/renderer/src/v3/kernel/reasoner-and-shacl.ts');
const sp = jiti('./apps/desktop/src/renderer/src/v3/kernel/sparql-engine.ts');
const tea = jiti('./apps/desktop/src/renderer/src/v3/curricula/tea-bootcamp.ts');
const jsy = jiti('./apps/desktop/src/renderer/src/v3/curricula/jinshiyuan-exam.ts');

const teaCleanHyd = hyd.hydrateTablesToGraph(
  tea.TEA_TABLES_CLEAN,
  tea.TEA_REFERENCE_BLUEPRINT,
  tea.TEA_REFERENCE_MAPPINGS,
);
const teaCleanReason = rs.runOwaReasoner(
  teaCleanHyd.triples,
  tea.TEA_REFERENCE_BLUEPRINT,
  tea.TEA_DERIVATION_RULES,
);
const teaStressHyd = hyd.hydrateTablesToGraph(
  tea.TEA_TABLES_STRESS,
  tea.TEA_REFERENCE_BLUEPRINT,
  tea.TEA_REFERENCE_MAPPINGS,
);
const teaStressReason = rs.runOwaReasoner(
  teaStressHyd.triples,
  tea.TEA_REFERENCE_BLUEPRINT,
  tea.TEA_DERIVATION_RULES,
);

const teaPrefixMap = {
  [tea.TEA_REFERENCE_BLUEPRINT.namespacePrefix]: tea.TEA_REFERENCE_BLUEPRINT.namespaceUri,
  rdf: rdf.RDF_NS,
  rdfs: rdf.RDFS_NS,
  owl: rdf.OWL_NS,
  xsd: rdf.XSD_NS,
};

const teaShaclTtl = rs.serializeShaclToTurtle(
  tea.TEA_SHACL_SHAPES,
  tea.TEA_REFERENCE_BLUEPRINT.namespacePrefix,
  tea.TEA_REFERENCE_BLUEPRINT.namespaceUri,
);

const teaSparqlText = tea.TEA_SPARQL_QUESTIONS[0].sparql;
const tsSparqlRes = sp.executeReadOnlySparql(teaSparqlText, teaStressReason.allTriples);

const jsyPrefixMap = {
  [jsy.JINSHIYUAN_INITIAL_BLUEPRINT.namespacePrefix]: jsy.JINSHIYUAN_INITIAL_BLUEPRINT.namespaceUri,
  rdf: rdf.RDF_NS,
  rdfs: rdf.RDFS_NS,
  owl: rdf.OWL_NS,
  xsd: rdf.XSD_NS,
};

const jsyHyd = hyd.hydrateTablesToGraph(
  jsy.JINSHIYUAN_TABLES,
  jsy.JINSHIYUAN_INITIAL_BLUEPRINT,
  jsy.JINSHIYUAN_REFERENCE_MAPPINGS,
);
const jsyReason = rs.runOwaReasoner(
  jsyHyd.triples,
  jsy.JINSHIYUAN_INITIAL_BLUEPRINT,
  jsy.JINSHIYUAN_DERIVATION_RULES,
);
const jsyShaclTtl = rs.serializeShaclToTurtle(
  jsy.JINSHIYUAN_SHACL_SHAPES,
  jsy.JINSHIYUAN_INITIAL_BLUEPRINT.namespacePrefix,
  jsy.JINSHIYUAN_INITIAL_BLUEPRINT.namespaceUri,
);

process.stdout.write(JSON.stringify({
  teaOntologyTtl: rdf.serializeBlueprintToTurtle(tea.TEA_REFERENCE_BLUEPRINT),
  teaCleanDataTtl: rdf.serializeTriplesToTurtle(teaCleanReason.allTriples, teaPrefixMap),
  teaStressDataTtl: rdf.serializeTriplesToTurtle(teaStressReason.allTriples, teaPrefixMap),
  teaShaclTtl,
  teaSparqlText,
  tsSparqlCount: tsSparqlRes.ok ? tsSparqlRes.rows.length : -1,
  jsyOntologyTtl: rdf.serializeBlueprintToTurtle(jsy.JINSHIYUAN_INITIAL_BLUEPRINT),
  jsyDataTtl: rdf.serializeTriplesToTurtle(jsyReason.allTriples, jsyPrefixMap),
  jsyShaclTtl,
}));
"""
    proc = subprocess.run(
        ["node", "-e", script],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout)


def test_v3_generated_turtle_and_shacl_conform_to_rdflib_and_pyshacl():
    artifacts = _dump_v3_artifacts()

    tea_ont_graph = Graph().parse(data=artifacts["teaOntologyTtl"], format="turtle")
    assert len(tea_ont_graph) > 10

    tea_clean_data = Graph().parse(data=artifacts["teaCleanDataTtl"], format="turtle")
    tea_shacl = Graph().parse(data=artifacts["teaShaclTtl"], format="turtle")
    conforms_clean, _, report_clean = validate(
        tea_clean_data,
        shacl_graph=tea_shacl,
        ont_graph=tea_ont_graph,
    )
    assert conforms_clean is True, f"Clean tea data unexpectedly failed pySHACL:\n{report_clean}"

    tea_stress_data = Graph().parse(data=artifacts["teaStressDataTtl"], format="turtle")
    conforms_stress, _, _ = validate(
        tea_stress_data,
        shacl_graph=tea_shacl,
        ont_graph=tea_ont_graph,
    )
    assert conforms_stress is False, "Stress tea dataset must trigger pySHACL violations"

    # Verify RDFLib SPARQL result parity on the primary tea competency question
    rdflib_rows = list(tea_stress_data.query(artifacts["teaSparqlText"]))
    assert len(rdflib_rows) == artifacts["tsSparqlCount"]

    # Verify Jinshiyuan 6-table artifacts parse as W3C Turtle & trigger violations
    jsy_ont = Graph().parse(data=artifacts["jsyOntologyTtl"], format="turtle")
    jsy_data = Graph().parse(data=artifacts["jsyDataTtl"], format="turtle")
    jsy_shacl = Graph().parse(data=artifacts["jsyShaclTtl"], format="turtle")
    assert len(jsy_ont) > 5
    assert len(jsy_data) > 20
    jsy_conforms, _, _ = validate(jsy_data, shacl_graph=jsy_shacl, ont_graph=jsy_ont)
    assert jsy_conforms is False
