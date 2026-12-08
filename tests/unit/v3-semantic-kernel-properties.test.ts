import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  parseYamlToHarness,
  serializeHarnessToYaml,
} from '../../apps/desktop/src/renderer/src/v3/kernel/action-and-harness'
import {
  parseCsvText,
  serializeTableToCsv,
} from '../../apps/desktop/src/renderer/src/v3/kernel/csv-parser'
import {
  parseTurtleToBlueprint,
  serializeBlueprintToTurtle,
} from '../../apps/desktop/src/renderer/src/v3/kernel/rdf-turtle'
import {
  parseTurtleToShaclShapes,
  runCwaShaclValidation,
  runOwaReasoner,
  serializeShaclToTurtle,
} from '../../apps/desktop/src/renderer/src/v3/kernel/reasoner-and-shacl'
import { executeReadOnlySparql } from '../../apps/desktop/src/renderer/src/v3/kernel/sparql-engine'
import { hydrateTablesToGraph } from '../../apps/desktop/src/renderer/src/v3/kernel/table-hydrator'
import type {
  AgentHarnessSpec,
  CsvTable,
  OntologyBlueprint,
  ShaclShapeSpec,
  TableObjectMapping,
} from '../../apps/desktop/src/renderer/src/v3/kernel/types'

const identArb = fc.stringMatching(/^[A-Za-z][A-Za-z0-9]{2,10}$/)
const cellArb = fc.stringMatching(/^[A-Za-z0-9]{1,10}$/)

describe('V3 semantic kernel property-based invariants (fast-check)', () => {
  it('preserves CSV table columns and rows across serialize -> parse round-trip', () => {
    const csvTableArb = fc
      .tuple(
        fc.uniqueArray(identArb, {
          minLength: 2,
          maxLength: 4,
          comparator: (a, b) => a.toLowerCase() === b.toLowerCase(),
        }),
        fc.array(fc.array(cellArb, { minLength: 4, maxLength: 4 }), { minLength: 1, maxLength: 5 }),
      )
      .map(([cols, rawRows]): CsvTable => ({
        id: 'prop_tbl',
        title: 'Property Table',
        subtitle: 'test',
        columns: cols.map((key) => ({ key, label: key })),
        rows: rawRows.map((vals) =>
          Object.fromEntries(cols.map((col, idx) => [col, vals[idx] ?? 'x'])),
        ),
      }))

    fc.assert(
      fc.property(csvTableArb, (table) => {
        const csvText = serializeTableToCsv(table)
        const parsed = parseCsvText(csvText, table.id, table.title, table.subtitle)
        expect(parsed.ok).toBe(true)
        if (!parsed.ok) return
        expect(parsed.table.columns.map((c) => c.key)).toEqual(table.columns.map((c) => c.key))
        expect(parsed.table.rows).toEqual(table.rows)
      }),
      { numRuns: 30 },
    )
  })

  it('preserves OntologyBlueprint classes and properties across OWL Turtle round-trip', () => {
    const blueprintArb = fc
      .uniqueArray(identArb, { minLength: 2, maxLength: 4 })
      .map((rawIds): OntologyBlueprint => {
        const classes = rawIds.map((id, idx) => ({
          localName: `Cls${id}${idx}`,
          label: `Label_${id}`,
        }))
        return {
          namespacePrefix: 'v3p',
          namespaceUri: 'urn:ontolearn:v3:prop#',
          ontologyTitle: 'Prop Test Ontology',
          classes,
          dataProperties: [
            {
              localName: 'codeVal',
              label: '编码',
              domainLocal: classes[0]!.localName,
              datatype: 'string',
            },
          ],
          objectProperties: [
            {
              localName: 'linkedTo',
              label: '关联',
              domainLocal: classes[0]!.localName,
              rangeLocal: classes[1]!.localName,
              characteristics: ['Transitive'],
            },
          ],
        }
      })

    fc.assert(
      fc.property(blueprintArb, (bp) => {
        const ttl = serializeBlueprintToTurtle(bp)
        const parsed = parseTurtleToBlueprint(ttl, bp.namespacePrefix, bp.namespaceUri)
        expect(parsed.ok).toBe(true)
        if (!parsed.ok) return
        expect(parsed.blueprint.classes.map((c) => c.localName).sort()).toEqual(
          bp.classes.map((c) => c.localName).sort(),
        )
        const linked = parsed.blueprint.objectProperties.find((p) => p.localName === 'linkedTo')
        expect(linked?.characteristics).toContain('Transitive')
      }),
      { numRuns: 25 },
    )
  })

  it('preserves SHACL shapes and Agent Harness YAML across serialize -> parse round-trips', () => {
    fc.assert(
      fc.property(identArb, fc.integer({ min: 1, max: 5 }), (clsId, minCount) => {
        const shapes: ShaclShapeSpec[] = [
          {
            id: `Shape_${clsId}`,
            targetClassLocal: `C_${clsId}`,
            label: `Shape ${clsId}`,
            constraints: [
              {
                id: 'c_metric',
                pathLocal: 'metric',
                minCount,
                minInclusive: 0,
                message: 'Metric must be >= 0',
              },
            ],
          },
        ]
        const ttl = serializeShaclToTurtle(shapes, 'ex', 'urn:ontolearn:v3:ex#')
        const parsedShacl = parseTurtleToShaclShapes(ttl, 'urn:ontolearn:v3:ex#')
        expect(parsedShacl.ok).toBe(true)
        if (parsedShacl.ok) {
          expect(parsedShacl.shapes[0]?.targetClassLocal).toBe(`C_${clsId}`)
          expect(parsedShacl.shapes[0]?.constraints[0]?.minCount).toBe(minCount)
        }

        const harness: AgentHarnessSpec = {
          name: `H_${clsId}`,
          domain: 'test',
          concepts: [{ name: `C_${clsId}`, requiredProperties: ['id'] }],
          rules: [
            {
              id: 'R1',
              type: 'MUST_NOT',
              description: 'desc',
              fieldPath: 'contextData.flag',
              op: 'eq',
              value: 'bad',
              action: 'BLOCK',
              message: 'blocked',
            },
          ],
          sopSteps: [{ step: 1, action: 'CHECK', description: 'check', required: true }],
          skills: [
            {
              name: 'do_thing',
              mode: 'WRITEBACK',
              allowed: true,
              requiredParams: ['id'],
              description: 'do',
            },
          ],
        }
        const yaml = serializeHarnessToYaml(harness)
        const parsedHarness = parseYamlToHarness(yaml)
        expect(parsedHarness.ok).toBe(true)
        if (parsedHarness.ok) {
          expect(parsedHarness.spec.concepts[0]?.name).toBe(`C_${clsId}`)
          expect(parsedHarness.spec.rules[0]?.id).toBe('R1')
          expect(parsedHarness.spec.skills[0]?.allowed).toBe(true)
        }
      }),
      { numRuns: 25 },
    )
  })

  it('preserves string primary keys ("001" vs "1"), fixpoint idempotency, and read-only SPARQL safety', () => {
    const bp: OntologyBlueprint = {
      namespacePrefix: 'ex',
      namespaceUri: 'urn:ontolearn:v3:ex#',
      ontologyTitle: 'Identity Test',
      classes: [{ localName: 'Node', label: 'Node' }],
      dataProperties: [],
      objectProperties: [
        {
          localName: 'next',
          label: 'Next',
          domainLocal: 'Node',
          rangeLocal: 'Node',
          characteristics: ['Transitive'],
        },
      ],
    }
    const tables: CsvTable[] = [
      {
        id: 'nodes',
        title: 'Nodes',
        subtitle: '',
        columns: [
          { key: 'code', label: 'code' },
          { key: 'target', label: 'target' },
        ],
        rows: [
          { code: '001', target: '1' },
          { code: '1', target: '2' },
          { code: '2', target: '' },
        ],
      },
    ]
    const mappings: TableObjectMapping[] = [
      {
        id: 'map-nodes',
        sourceTableId: 'nodes',
        targetClassLocal: 'Node',
        primaryKeyColumn: 'code',
        uriTemplate: 'ex:Node_{code}',
        propertyBindings: [],
        linkBindings: [{ column: 'target', objectPropertyLocal: 'next', targetClassLocal: 'Node' }],
      },
    ]

    const hydration = hydrateTablesToGraph(tables, bp, mappings)
    expect(Object.keys(hydration.instanceTypeIndex)).toHaveLength(3)
    expect(hydration.identityCollisions).toHaveLength(0)

    const pass1 = runOwaReasoner(hydration.triples, bp, [])
    expect(
      pass1.inferredTriples.some(
        (t) => t.subject.value.endsWith('Node_001') && t.object.value.endsWith('Node_2'),
      ),
    ).toBe(true)
    const pass2 = runOwaReasoner(pass1.allTriples, bp, [])
    expect(pass2.inferredTriples).toHaveLength(0)

    const shaclOut = runCwaShaclValidation(
      hydration.triples,
      [],
      bp.namespaceUri,
      hydration.instanceRowIndex,
    )
    expect(shaclOut.conforms).toBe(true)

    fc.assert(
      fc.property(
        fc.constantFrom('INSERT', 'DELETE', 'DROP', 'LOAD', 'CLEAR', 'CREATE'),
        (keyword) => {
          const res = executeReadOnlySparql(
            `PREFIX ex: <urn:ontolearn:v3:ex#> ${keyword} DATA { ex:a ex:b ex:c }`,
            hydration.triples,
          )
          expect(res.ok).toBe(false)
          if (!res.ok) {
            expect(res.code).toBe('FORBIDDEN_OPERATION')
          }
        },
      ),
      { numRuns: 10 },
    )
  })
})
