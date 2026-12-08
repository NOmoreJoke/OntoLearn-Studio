"""Cross-runtime conformance tests between V3 TS semantic kernel and Python RDFLib/pySHACL."""

import json
import subprocess
import tempfile
from pathlib import Path

from pyshacl import validate
from rdflib import Graph, Namespace
from rdflib.namespace import SH

ROOT = Path(__file__).resolve().parents[3]


def _extract_shacl_focus_paths(results_graph: Graph) -> set[tuple[str, str]]:
    pairs: set[tuple[str, str]] = set()
    for result_node in results_graph.subjects(predicate=SH.focusNode):
        focus = str(results_graph.value(result_node, SH.focusNode) or "")
        path = str(results_graph.value(result_node, SH.resultPath) or "")
        if focus and path:
            pairs.add((focus, path))
    return pairs


def _dump_v3_artifacts() -> dict:
    tsc_bin = ROOT / "node_modules" / ".bin" / "tsc"
    ts_sources = [
        str(ROOT / "apps/desktop/src/renderer/src/v3/kernel/types.ts"),
        str(ROOT / "apps/desktop/src/renderer/src/v3/kernel/rdf-turtle.ts"),
        str(ROOT / "apps/desktop/src/renderer/src/v3/kernel/table-hydrator.ts"),
        str(ROOT / "apps/desktop/src/renderer/src/v3/kernel/reasoner-and-shacl.ts"),
        str(ROOT / "apps/desktop/src/renderer/src/v3/kernel/sparql-engine.ts"),
        str(ROOT / "apps/desktop/src/renderer/src/v3/kernel/action-and-harness.ts"),
        str(ROOT / "apps/desktop/src/renderer/src/v3/curricula/tea-bootcamp.ts"),
        str(ROOT / "apps/desktop/src/renderer/src/v3/curricula/jinshiyuan-exam.ts"),
    ]

    with tempfile.TemporaryDirectory() as tmpdir:
        subprocess.run(
            [
                str(tsc_bin),
                "--outDir",
                tmpdir,
                "--module",
                "commonjs",
                "--moduleResolution",
                "node",
                "--target",
                "es2022",
                "--strict",
                "--skipLibCheck",
                "--esModuleInterop",
                *ts_sources,
            ],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=True,
        )

        v3_compiled = Path(tmpdir)
        # tsc preserves path relative to common root (apps/desktop/src/renderer/src/v3 or v3/)
        candidates = list(v3_compiled.rglob("rdf-turtle.js"))
        assert candidates, f"Compiled rdf-turtle.js not found under {tmpdir}"
        compiled_v3_dir = candidates[0].parent.parent

        script = f"""
const path = require('path');
const v3Dir = {json.dumps(str(compiled_v3_dir))};
const rdf = require(path.join(v3Dir, 'kernel', 'rdf-turtle.js'));
const hyd = require(path.join(v3Dir, 'kernel', 'table-hydrator.js'));
const rs = require(path.join(v3Dir, 'kernel', 'reasoner-and-shacl.js'));
const sp = require(path.join(v3Dir, 'kernel', 'sparql-engine.js'));
const tea = require(path.join(v3Dir, 'curricula', 'tea-bootcamp.js'));
const jsy = require(path.join(v3Dir, 'curricula', 'jinshiyuan-exam.js'));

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

const teaPrefixMap = {{
  [tea.TEA_REFERENCE_BLUEPRINT.namespacePrefix]: tea.TEA_REFERENCE_BLUEPRINT.namespaceUri,
  rdf: rdf.RDF_NS,
  rdfs: rdf.RDFS_NS,
  owl: rdf.OWL_NS,
  xsd: rdf.XSD_NS,
}};

const teaShaclTtl = rs.serializeShaclToTurtle(
  tea.TEA_SHACL_SHAPES,
  tea.TEA_REFERENCE_BLUEPRINT.namespacePrefix,
  tea.TEA_REFERENCE_BLUEPRINT.namespaceUri,
);

const teaStressTsShacl = rs.runCwaShaclValidation(
  teaStressReason.allTriples,
  tea.TEA_SHACL_SHAPES,
  tea.TEA_REFERENCE_BLUEPRINT.namespaceUri,
  teaStressHyd.instanceRowIndex,
);

const teaSparql0 = tea.TEA_SPARQL_QUESTIONS[0].sparql;
const teaSparql1 = tea.TEA_SPARQL_QUESTIONS[1].sparql;
const teaSparql2 = tea.TEA_SPARQL_QUESTIONS[2].sparql;
const tsTeaQ0 = sp.executeReadOnlySparql(teaSparql0, teaStressReason.allTriples);
const tsTeaQ1 = sp.executeReadOnlySparql(teaSparql1, teaStressReason.allTriples);
const tsTeaQ2 = sp.executeReadOnlySparql(teaSparql2, teaStressReason.allTriples);

const jsyPrefixMap = {{
  [jsy.JINSHIYUAN_INITIAL_BLUEPRINT.namespacePrefix]: jsy.JINSHIYUAN_INITIAL_BLUEPRINT.namespaceUri,
  rdf: rdf.RDF_NS,
  rdfs: rdf.RDFS_NS,
  owl: rdf.OWL_NS,
  xsd: rdf.XSD_NS,
}};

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
const jsyTsShacl = rs.runCwaShaclValidation(
  jsyReason.allTriples,
  jsy.JINSHIYUAN_SHACL_SHAPES,
  jsy.JINSHIYUAN_INITIAL_BLUEPRINT.namespaceUri,
  jsyHyd.instanceRowIndex,
);
const jsySparql0 = jsy.JINSHIYUAN_SPARQL_QUESTIONS[0].sparql;
const jsySparql1 = jsy.JINSHIYUAN_SPARQL_QUESTIONS[1].sparql;
const tsJsyQ0 = sp.executeReadOnlySparql(jsySparql0, jsyReason.allTriples);
const tsJsyQ1 = sp.executeReadOnlySparql(jsySparql1, jsyReason.allTriples);

// Edge-case artifacts: escaping, sanitized IDs, IRI neutralization, SHACL datatypes & "5."
const edgeNs = 'urn:ontolearn:v3:edge#';
const edgeClass = rdf.sanitizeLocalIdentifier('123订单');
const edgeReserved = rdf.sanitizeLocalIdentifier('__proto__');
const edgeCodeProp = rdf.sanitizeLocalIdentifier('code.val;1');
const edgeBp = {{
  namespacePrefix: 'edge',
  namespaceUri: edgeNs,
  ontologyTitle: 'Edge "Escaped"\\n\\tOntology',
  classes: [
    {{ localName: edgeClass, label: '订单\\t"引号"\\n事件', isEvent: true }},
    {{ localName: edgeReserved, label: '安全保留词 🚀', isEvent: false }},
  ],
  dataProperties: [
    {{ localName: edgeCodeProp, label: '编码', domainLocal: edgeClass, datatype: 'string' }},
    {{ localName: 'amount', label: '金额', domainLocal: edgeClass, datatype: 'decimal' }},
    {{ localName: 'dotDecimal', label: '尾点小数', domainLocal: edgeClass, datatype: 'decimal' }},
    {{ localName: 'active', label: '启用', domainLocal: edgeClass, datatype: 'boolean' }},
    {{ localName: 'createdAt', label: '创建时间', domainLocal: edgeClass, datatype: 'dateTime' }},
  ],
  objectProperties: [],
}};
const iri = (value) => ({{ kind: 'iri', value }});
const lit = (value, datatype) => ({{ kind: 'literal', value, datatype }});
const edgeTriplesPass = [
  {{
    subject: iri(`${{edgeNs}}${{edgeClass}}_001`),
    predicate: iri(rdf.RDF_TYPE),
    object: iri(`${{edgeNs}}${{edgeClass}}`),
    origin: 'mapped',
  }},
  {{
    subject: iri(`${{edgeNs}}${{edgeClass}}_001`),
    predicate: iri(`${{edgeNs}}${{edgeCodeProp}}`),
    object: lit('ORD-001', `${{rdf.XSD_NS}}string`),
    origin: 'mapped',
  }},
  {{
    subject: iri(`${{edgeNs}}${{edgeClass}}_001`),
    predicate: iri(`${{edgeNs}}amount`),
    object: lit('+30.5', `${{rdf.XSD_NS}}decimal`),
    origin: 'mapped',
  }},
  {{
    subject: iri(`${{edgeNs}}${{edgeClass}}_001`),
    predicate: iri(`${{edgeNs}}dotDecimal`),
    object: lit('5.', `${{rdf.XSD_NS}}decimal`),
    origin: 'mapped',
  }},
  {{
    subject: iri(`${{edgeNs}}${{edgeClass}}_001`),
    predicate: iri(`${{edgeNs}}active`),
    object: lit('true', `${{rdf.XSD_NS}}boolean`),
    origin: 'mapped',
  }},
  {{
    subject: iri(`${{edgeNs}}${{edgeClass}}_001`),
    predicate: iri(`${{edgeNs}}createdAt`),
    object: lit('2026-12-08T10:30:00Z', `${{rdf.XSD_NS}}dateTime`),
    origin: 'mapped',
  }},
  {{
    subject: iri('http://example.com/safe> <http://evil/x'),
    predicate: iri(rdf.RDFS_LABEL),
    object: {{ kind: 'literal', value: 'line1\\nline2\\t"ok"\\\\end', lang: 'en' }},
    origin: 'mapped',
  }},
];
const edgeTriplesFail = [
  {{
    subject: iri(`${{edgeNs}}${{edgeClass}}_002`),
    predicate: iri(rdf.RDF_TYPE),
    object: iri(`${{edgeNs}}${{edgeClass}}`),
    origin: 'mapped',
  }},
  {{
    subject: iri(`${{edgeNs}}${{edgeClass}}_002`),
    predicate: iri(`${{edgeNs}}${{edgeCodeProp}}`),
    object: lit('BAD', `${{rdf.XSD_NS}}string`),
    origin: 'mapped',
  }},
  {{
    subject: iri(`${{edgeNs}}${{edgeClass}}_002`),
    predicate: iri(`${{edgeNs}}amount`),
    object: lit('-5', `${{rdf.XSD_NS}}decimal`),
    origin: 'mapped',
  }},
  {{
    subject: iri(`${{edgeNs}}${{edgeClass}}_002`),
    predicate: iri(`${{edgeNs}}dotDecimal`),
    object: lit('5.', `${{rdf.XSD_NS}}decimal`),
    origin: 'mapped',
  }},
  {{
    subject: iri(`${{edgeNs}}${{edgeClass}}_002`),
    predicate: iri(`${{edgeNs}}active`),
    object: lit('yes', `${{rdf.XSD_NS}}boolean`),
    origin: 'mapped',
  }},
  {{
    subject: iri(`${{edgeNs}}${{edgeClass}}_002`),
    predicate: iri(`${{edgeNs}}createdAt`),
    object: lit('2026-02-30T10:30:00Z', `${{rdf.XSD_NS}}dateTime`),
    origin: 'mapped',
  }},
];
const edgeShapes = [
  {{
    id: 'EdgeOrderShape',
    targetClassLocal: edgeClass,
    label: 'EdgeOrderShape',
    constraints: [
      {{
        id: 'e-code',
        pathLocal: edgeCodeProp,
        minCount: 1,
        pattern: '^ORD-\\\\d+$',
        message: 'code must match ORD-digits',
      }},
      {{
        id: 'e-amt',
        pathLocal: 'amount',
        minCount: 1,
        datatype: 'decimal',
        minInclusive: 0,
        maxInclusive: 100,
        message: 'amount 0..100',
      }},
      {{
        id: 'e-dot',
        pathLocal: 'dotDecimal',
        minCount: 1,
        datatype: 'decimal',
        minInclusive: 5,
        message: 'dotDecimal >= 5',
      }},
      {{
        id: 'e-act',
        pathLocal: 'active',
        minCount: 1,
        datatype: 'boolean',
        message: 'active boolean',
      }},
      {{
        id: 'e-dt',
        pathLocal: 'createdAt',
        minCount: 1,
        datatype: 'dateTime',
        message: 'createdAt dateTime',
      }},
    ],
  }},
];
const edgePrefixMap = {{
  edge: edgeNs,
  rdf: rdf.RDF_NS,
  rdfs: rdf.RDFS_NS,
  owl: rdf.OWL_NS,
  xsd: rdf.XSD_NS,
}};

const edgeFailTsShacl = rs.runCwaShaclValidation(edgeTriplesFail, edgeShapes, edgeNs);

process.stdout.write(JSON.stringify({{
  teaOntologyTtl: rdf.serializeBlueprintToTurtle(tea.TEA_REFERENCE_BLUEPRINT),
  teaCleanDataTtl: rdf.serializeTriplesToTurtle(teaCleanReason.allTriples, teaPrefixMap),
  teaStressDataTtl: rdf.serializeTriplesToTurtle(teaStressReason.allTriples, teaPrefixMap),
  teaShaclTtl,
  teaStressViolationPairs: teaStressTsShacl.violations.map((v) => [
    v.focusNodeIri,
    `${{tea.TEA_REFERENCE_BLUEPRINT.namespaceUri}}${{v.pathLocal}}`,
  ]),
  teaSparql0,
  teaSparql1,
  teaSparql2,
  tsTeaQ0Count: tsTeaQ0.ok ? tsTeaQ0.rows.length : -1,
  tsTeaQ1Count: tsTeaQ1.ok ? tsTeaQ1.rows.length : -1,
  tsTeaQ2Count: tsTeaQ2.ok ? tsTeaQ2.rows.length : -1,
  jsyOntologyTtl: rdf.serializeBlueprintToTurtle(jsy.JINSHIYUAN_INITIAL_BLUEPRINT),
  jsyDataTtl: rdf.serializeTriplesToTurtle(jsyReason.allTriples, jsyPrefixMap),
  jsyShaclTtl,
  jsyViolationPairs: jsyTsShacl.violations.map((v) => [
    v.focusNodeIri,
    `${{jsy.JINSHIYUAN_INITIAL_BLUEPRINT.namespaceUri}}${{v.pathLocal}}`,
  ]),
  jsySparql0,
  jsySparql1,
  tsJsyQ0Count: tsJsyQ0.ok ? tsJsyQ0.rows.length : -1,
  tsJsyQ1Count: tsJsyQ1.ok ? tsJsyQ1.rows.length : -1,
  edgeOntologyTtl: rdf.serializeBlueprintToTurtle(edgeBp),
  edgePassDataTtl: rdf.serializeTriplesToTurtle(edgeTriplesPass, edgePrefixMap),
  edgeFailDataTtl: rdf.serializeTriplesToTurtle(edgeTriplesFail, edgePrefixMap),
  edgeShaclTtl: rs.serializeShaclToTurtle(edgeShapes, 'edge', edgeNs),
  tsEdgePassConforms: rs.runCwaShaclValidation(edgeTriplesPass, edgeShapes, edgeNs).conforms,
  tsEdgeFailConforms: edgeFailTsShacl.conforms,
  tsEdgeFailPairs: edgeFailTsShacl.violations.map((v) => [
    v.focusNodeIri,
    `${{edgeNs}}${{v.pathLocal}}`,
  ]),
  edgeNs,
  edgeClass,
  edgeCodeProp,
}}));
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
    conforms_stress, stress_res_graph, _ = validate(
        tea_stress_data,
        shacl_graph=tea_shacl,
        ont_graph=tea_ont_graph,
    )
    assert conforms_stress is False, "Stress tea dataset must trigger pySHACL violations"

    # FocusNode + resultPath parity between pySHACL and TS runCwaShaclValidation on Tea stress
    py_tea_pairs = _extract_shacl_focus_paths(stress_res_graph)
    ts_tea_pairs = {tuple(p) for p in artifacts["teaStressViolationPairs"]}
    tea_ns = Namespace("urn:ontolearn:v3:tea#")
    assert (str(tea_ns["StoreOrder_SO-106"]), str(tea_ns["orderAtStore"])) in py_tea_pairs
    assert (str(tea_ns["StoreOrder_SO-107"]), str(tea_ns["paidAmount"])) in py_tea_pairs
    assert (str(tea_ns["Store_S-09"]), str(tea_ns["managerCode"])) in py_tea_pairs
    assert py_tea_pairs == ts_tea_pairs

    # Verify RDFLib SPARQL result parity across Tea Q1, Q2, and Q3
    assert len(list(tea_stress_data.query(artifacts["teaSparql0"]))) == artifacts["tsTeaQ0Count"]
    assert len(list(tea_stress_data.query(artifacts["teaSparql1"]))) == artifacts["tsTeaQ1Count"]
    assert len(list(tea_stress_data.query(artifacts["teaSparql2"]))) == artifacts["tsTeaQ2Count"]

    # Verify Jinshiyuan 6-table artifacts parse as W3C Turtle & match SPARQL/SHACL parity
    jsy_ont = Graph().parse(data=artifacts["jsyOntologyTtl"], format="turtle")
    jsy_data = Graph().parse(data=artifacts["jsyDataTtl"], format="turtle")
    jsy_shacl = Graph().parse(data=artifacts["jsyShaclTtl"], format="turtle")
    assert len(jsy_ont) > 5
    assert len(jsy_data) > 20
    jsy_conforms, jsy_res_graph, _ = validate(jsy_data, shacl_graph=jsy_shacl, ont_graph=jsy_ont)
    assert jsy_conforms is False
    py_jsy_pairs = _extract_shacl_focus_paths(jsy_res_graph)
    ts_jsy_pairs = {tuple(p) for p in artifacts["jsyViolationPairs"]}
    jsy_ns = Namespace("urn:ontolearn:v3:jinshiyuan#")
    assert (str(jsy_ns["BottleScan_SCN_DIRTY_NOBTL"]), str(jsy_ns["scansBottle"])) in py_jsy_pairs
    assert (str(jsy_ns["BottleScan_SCN_DIRTY_NEG"]), str(jsy_ns["pointsAwarded"])) in py_jsy_pairs
    assert py_jsy_pairs == ts_jsy_pairs
    assert len(list(jsy_data.query(artifacts["jsySparql0"]))) == artifacts["tsJsyQ0Count"]
    assert len(list(jsy_data.query(artifacts["jsySparql1"]))) == artifacts["tsJsyQ1Count"]


def test_v3_edge_case_escaping_sanitization_and_shacl_parity():
    artifacts = _dump_v3_artifacts()

    edge_ont = Graph().parse(data=artifacts["edgeOntologyTtl"], format="turtle")
    edge_pass = Graph().parse(data=artifacts["edgePassDataTtl"], format="turtle")
    edge_fail = Graph().parse(data=artifacts["edgeFailDataTtl"], format="turtle")
    edge_shacl = Graph().parse(data=artifacts["edgeShaclTtl"], format="turtle")

    assert len(edge_ont) >= 12
    assert len(edge_pass) == 7
    assert len(edge_fail) == 6

    conforms_pass, _, report_pass = validate(
        edge_pass,
        shacl_graph=edge_shacl,
        ont_graph=edge_ont,
    )
    assert conforms_pass is True, f"Edge pass data unexpectedly failed pySHACL:\n{report_pass}"
    assert artifacts["tsEdgePassConforms"] is True

    conforms_fail, fail_res_graph, _ = validate(
        edge_fail,
        shacl_graph=edge_shacl,
        ont_graph=edge_ont,
    )
    assert conforms_fail is False
    assert artifacts["tsEdgeFailConforms"] is False

    py_edge_pairs = _extract_shacl_focus_paths(fail_res_graph)
    ts_edge_pairs = {tuple(p) for p in artifacts["tsEdgeFailPairs"]}
    edge_ns = artifacts["edgeNs"]
    focus_node = f"{edge_ns}{artifacts['edgeClass']}_002"
    expected_paths = {
        (focus_node, f"{edge_ns}{artifacts['edgeCodeProp']}"),
        (focus_node, f"{edge_ns}amount"),
        (focus_node, f"{edge_ns}active"),
        (focus_node, f"{edge_ns}createdAt"),
    }
    assert expected_paths.issubset(py_edge_pairs)
    assert py_edge_pairs == ts_edge_pairs
