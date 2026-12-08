import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  evaluateProposalWithHarness,
  parseYamlToHarness,
  serializeHarnessToYaml,
  simulateScenarioComparison,
} from '../../apps/desktop/src/renderer/src/v3/kernel/action-and-harness'
import {
  MAX_CSV_COLUMNS,
  MAX_CSV_ROWS,
  parseCsvText,
  serializeTableToCsv,
} from '../../apps/desktop/src/renderer/src/v3/kernel/csv-parser'
import {
  RDF_TYPE,
  escapeTurtleString,
  formatTermForTurtle,
  parseTurtleToBlueprint,
  parseTurtleToTriples,
  resolveTermIri,
  sanitizeLocalIdentifier,
  serializeBlueprintToTurtle,
  unescapeTurtleString,
} from '../../apps/desktop/src/renderer/src/v3/kernel/rdf-turtle'
import {
  MAX_INFERRED_TRIPLES,
  isSafeShaclRegex,
  parseTurtleToShaclShapes,
  runCwaShaclValidation,
  runOwaReasoner,
  serializeShaclToTurtle,
} from '../../apps/desktop/src/renderer/src/v3/kernel/reasoner-and-shacl'
import { executeReadOnlySparql } from '../../apps/desktop/src/renderer/src/v3/kernel/sparql-engine'
import {
  hydrateTablesToGraph,
  makeEntityIri,
  tripleKey,
} from '../../apps/desktop/src/renderer/src/v3/kernel/table-hydrator'
import type {
  ActionTypeSpec,
  AgentHarnessSpec,
  AgentProposalInput,
  CsvTable,
  DerivationRuleSpec,
  OntologyBlueprint,
  RdfTriple,
  ScenarioPolicyOption,
  ShaclShapeSpec,
  TableObjectMapping,
} from '../../apps/desktop/src/renderer/src/v3/kernel/types'

const identArb = fc.stringMatching(/^[A-Za-z][A-Za-z0-9]{2,10}$/)
const trickyCellArb = fc
  .string({ unit: 'grapheme', minLength: 1, maxLength: 16 })
  .map((s) => s.replaceAll('\r', '').replaceAll('\0', '').trim())
  .filter((s) => s.length > 0)

describe('V3 semantic kernel property-based invariants (fast-check)', () => {
  it('preserves CSV table columns and rows (including quotes, commas, newlines, CJK) across serialize -> parse round-trip', () => {
    const csvTableArb = fc
      .tuple(
        fc.uniqueArray(identArb, {
          minLength: 2,
          maxLength: 4,
          comparator: (a, b) => a.toLowerCase() === b.toLowerCase(),
        }),
        fc.array(fc.array(trickyCellArb, { minLength: 4, maxLength: 4 }), {
          minLength: 1,
          maxLength: 5,
        }),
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
      fc.property(csvTableArb, fc.boolean(), fc.boolean(), (table, withBom, withCrlf) => {
        let csvText = serializeTableToCsv(table)
        if (withCrlf) csvText = csvText.replaceAll('\n', '\r\n')
        if (withBom) csvText = `\uFEFF${csvText}`
        const parsed = parseCsvText(csvText, table.id, table.title, table.subtitle)
        expect(parsed.ok).toBe(true)
        if (!parsed.ok) return
        expect(parsed.table.columns.map((c) => c.key)).toEqual(table.columns.map((c) => c.key))
        expect(parsed.table.rows).toEqual(table.rows)
        expect(Object.getPrototypeOf(parsed.table.rows[0])).toBeNull()
      }),
      { numRuns: 40 },
    )
  })

  it('preserves OntologyBlueprint classes, isEvent, and properties across OWL Turtle round-trip', () => {
    const blueprintArb = fc
      .uniqueArray(identArb, { minLength: 2, maxLength: 4 })
      .map((rawIds): OntologyBlueprint => {
        const classes = rawIds.map((id, idx) => ({
          localName: `Cls${id}${idx}`,
          label: `Label_${id}`,
          isEvent: idx === 1,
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
        const eventCls = parsed.blueprint.classes.find(
          (c) => c.localName === bp.classes[1]!.localName,
        )
        expect(eventCls?.isEvent).toBe(true)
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
              requiredParams: ['id, withComma', 'plainId'],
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
          expect(parsedHarness.spec.skills[0]?.requiredParams).toEqual(['id, withComma', 'plainId'])
        }
      }),
      { numRuns: 25 },
    )
  })

  it('preserves string primary keys ("001" vs "1"), monotonicity & idempotency, asserted <= with-inferred SPARQL subset, and read-only safety', () => {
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

    fc.assert(
      fc.property(fc.uniqueArray(identArb, { minLength: 3, maxLength: 5 }), (ids) => {
        const rows = ids.map((id, i) => ({
          code: id,
          target: ids[i + 1] ?? '',
        }))
        const tables: CsvTable[] = [
          {
            id: 'nodes',
            title: 'Nodes',
            subtitle: '',
            columns: [
              { key: 'code', label: 'code' },
              { key: 'target', label: 'target' },
            ],
            rows,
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
            linkBindings: [
              { column: 'target', objectPropertyLocal: 'next', targetClassLocal: 'Node' },
            ],
          },
        ]
        const hyd = hydrateTablesToGraph(tables, bp, mappings)
        const pass1 = runOwaReasoner(hyd.triples, bp, [])
        expect(pass1.truncated).toBe(false)
        // Monotonicity: all base triples are preserved in allTriples
        const pass1Keys = new Set(pass1.allTriples.map(tripleKey))
        for (const bt of hyd.triples) {
          expect(pass1Keys.has(tripleKey(bt))).toBe(true)
        }
        // Idempotency: second pass adds 0 triples
        const pass2 = runOwaReasoner(pass1.allTriples, bp, [])
        expect(pass2.inferredTriples).toHaveLength(0)
        expect(pass2.truncated).toBe(false)

        // SPARQL subset invariant: asserted rows subset of with-inferred rows
        const q = 'PREFIX ex: <urn:ontolearn:v3:ex#> SELECT ?s ?o WHERE { ?s ex:next ?o . }'
        const rAsserted = executeReadOnlySparql(q, hyd.triples)
        const rInferred = executeReadOnlySparql(q, pass1.allTriples)
        expect(rAsserted.ok && rInferred.ok).toBe(true)
        if (rAsserted.ok && rInferred.ok) {
          const infPairs = new Set(rInferred.rows.map((r) => `${r.s}->${r.o}`))
          for (const row of rAsserted.rows) {
            expect(infPairs.has(`${row.s}->${row.o}`)).toBe(true)
          }
          expect(rInferred.rows.length).toBeGreaterThanOrEqual(rAsserted.rows.length)
        }
      }),
      { numRuns: 20 },
    )

    fc.assert(
      fc.property(
        fc.constantFrom(
          'INSERT',
          'DELETE',
          'DROP',
          'LOAD',
          'CLEAR',
          'CREATE',
          'ADD',
          'MOVE',
          'COPY',
          'WITH',
          'MODIFY',
          'SERVICE',
        ),
        (keyword) => {
          const res = executeReadOnlySparql(
            `PREFIX ex: <urn:ontolearn:v3:ex#> ${keyword} DATA { ex:a ex:b ex:c }`,
            [],
          )
          expect(res.ok).toBe(false)
          if (!res.ok) {
            expect(res.code).toBe('FORBIDDEN_OPERATION')
          }
        },
      ),
      { numRuns: 100 },
    )
  })
})

describe('V3 semantic kernel extreme edge cases', () => {
  it('csv-parser handles BOM, mixed CR/LF/CRLF, RFC-4180 quotes, jagged rows, duplicate/empty headers, DoS bounds, TSV, and null-prototype rows', () => {
    const trickyCsv =
      '\uFEFFid,note,,note\r"00123","hello, ""world""\nline2",🚀\r\n"00456","中文""引号"""\n"00789",a,b,extra1,extra2'
    const res = parseCsvText(trickyCsv, 't1')
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.table.columns.map((c) => c.key)).toEqual(['id', 'note', 'col_3', 'note_2'])
      expect(res.warnings.length).toBeGreaterThanOrEqual(4)
      expect(res.table.rows[0]!.id).toBe('00123')
      expect(res.table.rows[0]!.note).toBe('hello, "world"\nline2')
      expect(res.table.rows[0]!.col_3).toBe('🚀')
      expect(res.table.rows[0]!.note_2).toBe('')
      expect(res.table.rows[1]!.note).toBe('中文"引号"')
      expect(res.table.rows[1]!.col_3).toBe('')
      expect(res.table.extraCells).toEqual([{ rowIndex: 4, cells: ['extra2'] }])
      expect(Object.getPrototypeOf(res.table.rows[0])).toBeNull()
    }

    const protoCsv = '__proto__,constructor,toString,hasOwnProperty\np1,c1,t1,h1'
    const protoRes = parseCsvText(protoCsv, 'proto_tbl')
    expect(protoRes.ok).toBe(true)
    if (protoRes.ok) {
      const row = protoRes.table.rows[0]!
      expect(Object.getPrototypeOf(row)).toBeNull()
      expect(row['__proto__']).toBe('p1')
      expect(row.constructor).toBe('c1')
      expect(row.toString).toBe('t1')
      expect(row.hasOwnProperty).toBe('h1')
      expect(({} as Record<string, unknown>).polluted).toBeUndefined()
      expect(serializeTableToCsv(protoRes.table)).toContain('p1,c1,t1,h1')
    }

    const crTsv = 'code\tname\r001\t茶饮\r002\t酒业'
    const tsvRes = parseCsvText(crTsv, 'tsv_tbl')
    expect(tsvRes.ok).toBe(true)
    if (tsvRes.ok) {
      expect(tsvRes.table.columns.map((c) => c.key)).toEqual(['code', 'name'])
      expect(tsvRes.table.rows[1]!.name).toBe('酒业')
    }
    const csvWithQuotedTab = '"a\tb",c\n1,2'
    const csvTabRes = parseCsvText(csvWithQuotedTab, 'csv_tab')
    expect(csvTabRes.ok).toBe(true)
    if (csvTabRes.ok) {
      expect(csvTabRes.table.columns).toHaveLength(2)
    }

    expect(parseCsvText('\uFEFF   \r\n  ', 'empty').ok).toBe(false)
    expect(parseCsvText('a,b,c\n', 'hdr_only').ok).toBe(false)

    const tooManyCols = `${Array.from({ length: MAX_CSV_COLUMNS + 1 }, (_, i) => `c${i}`).join(',')}\n${Array.from({ length: MAX_CSV_COLUMNS + 1 }, () => '1').join(',')}`
    expect(parseCsvText(tooManyCols, 'dos_cols').ok).toBe(false)

    const tooManyRows = `id\n${Array.from({ length: MAX_CSV_ROWS + 1 }, (_, i) => `${i}`).join('\n')}`
    expect(parseCsvText(tooManyRows, 'dos_rows').ok).toBe(false)

    // Smart Chinese business column label mapping (parenthesized & dictionary)
    const bizRes = parseCsvText(
      'shipment_id,sku_code,warehouse_id,dealer_id,batch_no,qty,custom_col (自定义列)\nSHP-01,SKU-1,WH-1,DLR-1,B-1,10,val',
      'biz_tbl',
    )
    expect(bizRes.ok).toBe(true)
    if (bizRes.ok) {
      expect(bizRes.table.columns.map((c) => c.key)).toEqual([
        'shipment_id',
        'sku_code',
        'warehouse_id',
        'dealer_id',
        'batch_no',
        'qty',
        'custom_col',
      ])
      expect(bizRes.table.columns.map((c) => c.label)).toEqual([
        '发货单号',
        '商品编码',
        '发出仓库',
        '收货经销商',
        '生产批次',
        '发货数量',
        '自定义列',
      ])
    }
  })

  it('rdf-turtle handles string escaping, IRI injection sanitization, deterministic identifiers, 1-based line errors, and cyclic schemas', () => {
    const original = 'Line1\nLine2\r\t"quoted"\\slash\\nLiteral'
    const escaped = escapeTurtleString(original)
    expect(escaped).toContain('\\t')
    expect(escaped).toContain('\\\\nLiteral')
    expect(unescapeTurtleString(escaped)).toBe(original)
    expect(escapeTurtleString('bad\uD83Dsurrogate')).toBe('bad\uFFFDsurrogate')

    expect(sanitizeLocalIdentifier('123Order')).toMatch(/^C_123Order/)
    expect(sanitizeLocalIdentifier('门店')).not.toBe(sanitizeLocalIdentifier('订单'))
    expect(sanitizeLocalIdentifier('🚀')).not.toBe(sanitizeLocalIdentifier('🎉'))
    expect(sanitizeLocalIdentifier('__proto__')).not.toBe('__proto__')
    expect(sanitizeLocalIdentifier('constructor')).not.toBe('constructor')
    expect(sanitizeLocalIdentifier('a.b;c<d>"e f')).not.toMatch(/[.;<>"\s]/)
    expect(resolveTermIri('urn:ontolearn:v3:biz', '123Order')).toBe(
      `urn:ontolearn:v3:biz#${sanitizeLocalIdentifier('123Order')}`,
    )

    const injectedIri = formatTermForTurtle(
      { kind: 'iri', value: 'http://evil.example/x> <http://bad> "y' },
      {},
    )
    expect(injectedIri.startsWith('<')).toBe(true)
    expect(injectedIri.endsWith('>')).toBe(true)
    expect(injectedIri.slice(1, -1)).not.toMatch(/[<> "\t\r\n]/)

    const badTurtle = '@prefix ex: <urn:ex#> .\n\nex:A a'
    const errRes = parseTurtleToTriples(badTurtle)
    expect(errRes.ok).toBe(false)
    if (!errRes.ok) expect(errRes.line).toBe(3)

    const badIriLine = '@prefix ex: <urn:ex#> .\nex:A ex:p <http://bad space> .'
    const iriErr = parseTurtleToTriples(badIriLine)
    expect(iriErr.ok).toBe(false)
    if (!iriErr.ok) expect(iriErr.line).toBe(2)

    const cyclicTtl = `
      @prefix ex: <urn:old#> .
      @prefix ex: <urn:new#> .
      @prefix owl: <http://www.w3.org/2002/07/owl#> .
      @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
      ex:A a owl:Class ; rdfs:subClassOf ex:B .
      ex:B a owl:Class ; rdfs:subClassOf ex:A .
      ex:p1 a owl:ObjectProperty ; owl:inverseOf ex:p2 .
      ex:p2 a owl:ObjectProperty ; owl:inverseOf ex:p1 .
    `
    const parsedCyclic = parseTurtleToBlueprint(cyclicTtl)
    expect(parsedCyclic.ok).toBe(true)
    if (parsedCyclic.ok) {
      expect(parsedCyclic.blueprint.namespaceUri).toBe('urn:new#')
      expect(parsedCyclic.blueprint.classes.map((c) => c.localName)).toEqual(['A', 'B'])
    }
  })

  it('table-hydrator handles lone surrogates, large integers, leading zeros, unbound/empty/identical PK collisions, drift, and null-prototype indices', () => {
    // Lone surrogate in PK MUST NOT throw URIError
    expect(() => makeEntityIri('urn:ex#', 'Member', '  \uD83D  ')).not.toThrow()
    expect(makeEntityIri('urn:ex#', 'Member', '\uD83D')).toContain('%EF%BF%BD')

    const bp: OntologyBlueprint = {
      namespacePrefix: 'biz',
      namespaceUri: 'urn:ontolearn:v3:biz',
      ontologyTitle: 'Hydration Edge',
      classes: [
        { localName: 'Store', label: 'Store' },
        { localName: 'Staff', label: 'Staff' },
        { localName: 'Dup', label: 'Dup' },
      ],
      dataProperties: [],
      objectProperties: [
        {
          localName: 'managedBy',
          label: 'managedBy',
          domainLocal: 'Store',
          rangeLocal: 'Staff',
          characteristics: [],
        },
      ],
    }

    const tables: CsvTable[] = [
      {
        id: 'stores_staff',
        title: 'stores_staff',
        subtitle: '',
        columns: [
          { key: 'store_id', label: 'store_id' },
          { key: 'store_name', label: 'store_name' },
          { key: 'unbound_city', label: 'unbound_city' },
          { key: 'manager_id', label: 'manager_id' },
          { key: 'manager_name', label: 'manager_name' },
        ],
        rows: [
          {
            store_id: '00123',
            store_name: '一号店',
            unbound_city: '',
            manager_id: '9007199254740993',
            manager_name: '张三',
          },
          {
            store_id: '00123',
            store_name: '一号店',
            unbound_city: '南京', // differs ONLY on unbound column (empty vs non-empty)
            manager_id: '9007199254740992',
            manager_name: '李四',
          },
          {
            store_id: '   ',
            store_name: '空主键店',
            unbound_city: '',
            manager_id: 'EMP_DANGLING',
            manager_name: '王五',
          },
        ],
      },
      {
        id: 'identical_dups',
        title: 'identical_dups',
        subtitle: '',
        columns: [{ key: 'pk', label: 'pk' }],
        rows: [{ pk: 'DUP_1' }, { pk: 'DUP_1' }],
      },
      {
        id: 'cross_table_a',
        title: 'cross_table_a',
        subtitle: '',
        columns: [
          { key: 'pk', label: 'pk' },
          { key: 'label', label: 'label' },
        ],
        rows: [{ pk: 'X1', label: 'A' }],
      },
      {
        id: 'cross_table_b',
        title: 'cross_table_b',
        subtitle: '',
        columns: [
          { key: 'pk', label: 'pk' },
          { key: 'label', label: 'label' },
        ],
        rows: [{ pk: 'X1', label: 'B' }],
      },
    ]

    const mappings: TableObjectMapping[] = [
      {
        id: 'm-store',
        sourceTableId: 'stores_staff',
        targetClassLocal: 'Store',
        primaryKeyColumn: 'store_id',
        uriTemplate: 'biz:Store_{store_id}',
        propertyBindings: [
          {
            column: 'store_name',
            propertyLocal: 'storeName',
            datatype: 'string',
            emptyPolicy: 'omit',
          },
          {
            column: 'missing_col',
            propertyLocal: 'missingProp',
            datatype: 'string',
            emptyPolicy: 'omit',
          },
        ],
        linkBindings: [
          { column: 'manager_id', objectPropertyLocal: 'managedBy', targetClassLocal: 'Staff' },
        ],
      },
      {
        id: 'm-staff',
        sourceTableId: 'stores_staff',
        targetClassLocal: 'Staff',
        primaryKeyColumn: 'manager_id',
        uriTemplate: 'biz:Staff_{manager_id}',
        propertyBindings: [
          {
            column: 'manager_name',
            propertyLocal: 'managerName',
            datatype: 'string',
            emptyPolicy: 'omit',
          },
        ],
        linkBindings: [],
      },
      {
        id: 'm-dup',
        sourceTableId: 'identical_dups',
        targetClassLocal: 'Dup',
        primaryKeyColumn: 'pk',
        uriTemplate: 'biz:Dup_{pk}',
        propertyBindings: [],
        linkBindings: [],
      },
      {
        id: 'm-cross-a',
        sourceTableId: 'cross_table_a',
        targetClassLocal: 'Dup',
        primaryKeyColumn: 'pk',
        uriTemplate: 'biz:Dup_{pk}',
        propertyBindings: [],
        linkBindings: [],
      },
      {
        id: 'm-cross-b',
        sourceTableId: 'cross_table_b',
        targetClassLocal: 'Dup',
        primaryKeyColumn: 'pk',
        uriTemplate: 'biz:Dup_{pk}',
        propertyBindings: [],
        linkBindings: [],
      },
      // Second mapping on same table & same physical row -> MUST deduplicate (no false self-collision)
      {
        id: 'm-dup-same-row-extra',
        sourceTableId: 'cross_table_a',
        targetClassLocal: 'Dup',
        primaryKeyColumn: 'pk',
        uriTemplate: 'biz:Dup_{pk}',
        propertyBindings: [
          { column: 'label', propertyLocal: 'dupLabel', datatype: 'string', emptyPolicy: 'omit' },
        ],
        linkBindings: [],
      },
    ]

    const hyd = hydrateTablesToGraph(tables, bp, mappings)
    expect(Object.getPrototypeOf(hyd.instanceTypeIndex)).toBeNull()
    expect(Object.getPrototypeOf(hyd.instanceRowIndex)).toBeNull()
    expect(hyd.missingKeyRows).toEqual([
      { tableId: 'stores_staff', rowIndex: 4, pkColumn: 'store_id' },
    ])
    // Must detect collision on unbound_city, identical duplicate rows on DUP_1, AND cross-table Dup_X1!
    expect(
      hyd.identityCollisions.some(
        (c) => c.tableId === 'stores_staff' && c.conflictingField === 'unbound_city',
      ),
    ).toBe(true)
    expect(hyd.identityCollisions.some((c) => c.tableId === 'identical_dups')).toBe(true)
    expect(hyd.identityCollisions.some((c) => c.pkValue === 'X1')).toBe(true)

    // Two mappings targeting same class + PK on the EXACT SAME single table row must produce 0 collisions
    const sameRowHyd = hydrateTablesToGraph(
      [tables[2]!], // cross_table_a (only 1 row X1)
      bp,
      [mappings[3]!, mappings[5]!],
    )
    expect(sameRowHyd.identityCollisions).toHaveLength(0)
    expect(hyd.schemaDriftIssues).toEqual([
      {
        mappingId: 'm-store',
        tableId: 'stores_staff',
        missingColumn: 'missing_col',
        role: 'property',
      },
    ])
    expect(
      Object.hasOwn(hyd.instanceTypeIndex, 'urn:ontolearn:v3:biz#Staff_9007199254740993'),
    ).toBe(true)
    expect(
      Object.hasOwn(hyd.instanceTypeIndex, 'urn:ontolearn:v3:biz#Staff_9007199254740992'),
    ).toBe(true)
    expect(Object.hasOwn(hyd.instanceTypeIndex, 'urn:ontolearn:v3:biz#Store_00123')).toBe(true)
  })

  it('reasoner-and-shacl blocks rdfs:range masking of dangling sh:class, validates strict XSD types & groupCountDistinct, exposes truncated flag, and fails closed on unsafe regex', () => {
    const ns = 'urn:ontolearn:v3:cwa#'
    const bp: OntologyBlueprint = {
      namespacePrefix: 'cwa',
      namespaceUri: ns,
      ontologyTitle: 'CWA Test',
      classes: [
        { localName: 'Order', label: 'Order' },
        { localName: 'Store', label: 'Store' },
        { localName: 'Scan', label: 'Scan' },
        { localName: 'Member', label: 'Member' },
      ],
      dataProperties: [
        { localName: 'amount', label: 'amount', domainLocal: 'Order', datatype: 'decimal' },
        { localName: 'active', label: 'active', domainLocal: 'Order', datatype: 'boolean' },
        { localName: 'createdAt', label: 'createdAt', domainLocal: 'Order', datatype: 'dateTime' },
        { localName: 'deviceId', label: 'deviceId', domainLocal: 'Scan', datatype: 'string' },
      ],
      objectProperties: [
        {
          localName: 'atStore',
          label: 'atStore',
          domainLocal: 'Order',
          rangeLocal: 'Store',
          characteristics: [],
        },
        {
          localName: 'scannedBy',
          label: 'scannedBy',
          domainLocal: 'Scan',
          rangeLocal: 'Member',
          characteristics: [],
        },
      ],
    }

    const schema = hydrateTablesToGraph([], bp, []).triples
    // Order_1 links to dangling Store_MISSING (no asserted Store_MISSING rdf:type!)
    const dataTriples: RdfTriple[] = [
      {
        subject: { kind: 'iri', value: `${ns}Order_1` },
        predicate: { kind: 'iri', value: RDF_TYPE },
        object: { kind: 'iri', value: `${ns}Order` },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}Order_1` },
        predicate: { kind: 'iri', value: `${ns}atStore` },
        object: { kind: 'iri', value: `${ns}Store_MISSING` },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}Order_1` },
        predicate: { kind: 'iri', value: `${ns}amount` },
        object: { kind: 'literal', value: '+.5' },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}Order_1` },
        predicate: { kind: 'iri', value: `${ns}active` },
        object: { kind: 'literal', value: 'yes' },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}Order_1` },
        predicate: { kind: 'iri', value: `${ns}createdAt` },
        object: { kind: 'literal', value: '2026-02-30T12:00:00Z' },
        origin: 'mapped',
      },
      // Empty literal node with emptyPolicy:'keep'
      {
        subject: { kind: 'iri', value: `${ns}Order_1` },
        predicate: { kind: 'iri', value: `${ns}note` },
        object: { kind: 'literal', value: '' },
        origin: 'mapped',
      },
      // 3 scans on same device by ONE member (must NOT trigger distinctVar:'m' >= 3!)
      {
        subject: { kind: 'iri', value: `${ns}S1` },
        predicate: { kind: 'iri', value: RDF_TYPE },
        object: { kind: 'iri', value: `${ns}Scan` },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}S1` },
        predicate: { kind: 'iri', value: `${ns}scannedBy` },
        object: { kind: 'iri', value: `${ns}M_ONE` },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}S1` },
        predicate: { kind: 'iri', value: `${ns}deviceId` },
        object: { kind: 'literal', value: 'DEV1' },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}S2` },
        predicate: { kind: 'iri', value: RDF_TYPE },
        object: { kind: 'iri', value: `${ns}Scan` },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}S2` },
        predicate: { kind: 'iri', value: `${ns}scannedBy` },
        object: { kind: 'iri', value: `${ns}M_ONE` },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}S2` },
        predicate: { kind: 'iri', value: `${ns}deviceId` },
        object: { kind: 'literal', value: 'DEV1' },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}S3` },
        predicate: { kind: 'iri', value: RDF_TYPE },
        object: { kind: 'iri', value: `${ns}Scan` },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}S3` },
        predicate: { kind: 'iri', value: `${ns}scannedBy` },
        object: { kind: 'iri', value: `${ns}M_ONE` },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}S3` },
        predicate: { kind: 'iri', value: `${ns}deviceId` },
        object: { kind: 'literal', value: 'DEV1' },
        origin: 'mapped',
      },
    ]

    const rules: DerivationRuleSpec[] = [
      {
        id: 'R-DEV',
        label: '3 distinct members',
        description: '',
        enabled: true,
        targetVariable: 'm',
        conditions: [
          { kind: 'type', varName: 's', classLocal: 'Scan' },
          { kind: 'link', subjectVar: 's', propertyLocal: 'scannedBy', objectVar: 'm' },
          { kind: 'prop', subjectVar: 's', propertyLocal: 'deviceId', valueVar: 'dev' },
          {
            kind: 'groupCountDistinct',
            entityVar: 's',
            viaLinkOrPropLocal: 'deviceId',
            groupKeyVar: 'dev',
            distinctVar: 'm',
            minDistinct: 3,
          },
        ],
        conclusion: { kind: 'type', varName: 'm', classLocal: 'SuspiciousMember' },
      },
    ]

    const reasoned = runOwaReasoner([...schema, ...dataTriples], bp, rules)
    expect(reasoned.truncated).toBe(false)
    // rdfs:range synthesized Store_MISSING a Store in reasoned.allTriples
    expect(
      reasoned.inferredTriples.some(
        (t) =>
          t.subject.value === `${ns}Store_MISSING` &&
          t.predicate.value === RDF_TYPE &&
          t.object.value === `${ns}Store`,
      ),
    ).toBe(true)
    // 3 scans by same member M_ONE MUST NOT trigger SuspiciousMember
    expect(
      reasoned.inferredTriples.some(
        (t) => t.object.kind === 'iri' && t.object.value.endsWith('SuspiciousMember'),
      ),
    ).toBe(false)

    // CWA SHACL MUST still catch dangling Store_MISSING even after rdfs:range inference!
    const shaclRes = runCwaShaclValidation(
      reasoned.allTriples,
      [
        {
          id: 'OrderShape',
          targetClassLocal: 'Order',
          label: 'OrderShape',
          constraints: [
            {
              id: 'c-store',
              pathLocal: 'atStore',
              targetClassLocal: 'Store',
              message: 'missing store',
            },
            {
              id: 'c-amt',
              pathLocal: 'amount',
              datatype: 'decimal',
              minInclusive: 0,
              message: 'bad amount',
            },
            { id: 'c-act', pathLocal: 'active', datatype: 'boolean', message: 'bad bool' },
            { id: 'c-dt', pathLocal: 'createdAt', datatype: 'dateTime', message: 'bad dateTime' },
            { id: 'c-note-min', pathLocal: 'note', minCount: 1, message: 'note minCount' },
            { id: 'c-note-pat', pathLocal: 'note', pattern: '(a+)+$', message: 'unsafe regex' },
          ],
        },
      ],
      ns,
    )
    expect(shaclRes.conforms).toBe(false)
    expect(
      shaclRes.violations.some((v) => v.pathLocal === 'atStore' && v.constraintKind === 'sh:class'),
    ).toBe(true)
    expect(shaclRes.violations.some((v) => v.pathLocal === 'amount')).toBe(false) // '+.5' is valid decimal!
    expect(
      shaclRes.violations.some(
        (v) => v.pathLocal === 'active' && v.constraintKind === 'sh:datatype',
      ),
    ).toBe(true)
    expect(
      shaclRes.violations.some(
        (v) => v.pathLocal === 'createdAt' && v.constraintKind === 'sh:datatype',
      ),
    ).toBe(true)
    // emptyPolicy:'keep' node satisfies minCount:1, while unsafe pattern fails CLOSED
    expect(
      shaclRes.violations.some((v) => v.pathLocal === 'note' && v.constraintKind === 'sh:minCount'),
    ).toBe(false)
    expect(
      shaclRes.violations.some((v) => v.pathLocal === 'note' && v.constraintKind === 'sh:pattern'),
    ).toBe(true)

    // SHACL parser rejects unrecognized SHACL constraint predicates & flags unknown datatypes
    const badPredShacl = `
      @prefix ex: <urn:ex#> .
      @prefix sh: <http://www.w3.org/ns/shacl#> .
      ex:S a sh:NodeShape ; sh:targetClass ex:Item ; sh:property [ sh:path ex:p ; sh:minLength 3 ] .
    `
    expect(parseTurtleToShaclShapes(badPredShacl).ok).toBe(false)

    const unknownDtShacl = `
      @prefix ex: <urn:ex#> .
      @prefix sh: <http://www.w3.org/ns/shacl#> .
      ex:S a sh:NodeShape ; sh:targetClass ex:Item ; sh:property [ sh:path ex:p ; sh:datatype <urn:custom:FloatType> ] .
    `
    const parsedUnknownDt = parseTurtleToShaclShapes(unknownDtShacl)
    expect(parsedUnknownDt.ok).toBe(true)
    if (parsedUnknownDt.ok) {
      expect(parsedUnknownDt.shapes[0]?.constraints[0]?.unsupportedDatatypeIri).toBe(
        'urn:custom:FloatType',
      )
    }

    // Truncated flag test on dense transitive chain > MAX_INFERRED_TRIPLES (e.g. 110-node transitive clique)
    const cliqueBp: OntologyBlueprint = {
      namespacePrefix: 'q',
      namespaceUri: 'urn:q#',
      ontologyTitle: 'Clique',
      classes: [{ localName: 'N', label: 'N' }],
      dataProperties: [],
      objectProperties: [
        {
          localName: 'e',
          label: 'e',
          domainLocal: 'N',
          rangeLocal: 'N',
          characteristics: ['Transitive'],
        },
      ],
    }
    const cliqueTriples: RdfTriple[] = Array.from({ length: 120 }, (_, i) => ({
      subject: { kind: 'iri', value: `urn:q#n${i}` },
      predicate: { kind: 'iri', value: 'urn:q#e' },
      object: { kind: 'iri', value: `urn:q#n${(i + 1) % 120}` },
      origin: 'mapped',
    }))
    const cappedOut = runOwaReasoner(
      [...hydrateTablesToGraph([], cliqueBp, []).triples, ...cliqueTriples],
      cliqueBp,
      [],
    )
    expect(cappedOut.inferredTriples.length).toBeLessThanOrEqual(MAX_INFERRED_TRIPLES)
    expect(cappedOut.truncated).toBe(true)
    expect(cappedOut.truncationReason).toBeTruthy()

    // Trailing dot decimal "5." is valid XSD decimal while year 0000 is invalid XSD dateTime
    const edgeNumDateRes = runCwaShaclValidation(
      [
        {
          subject: { kind: 'iri', value: `${ns}O_dot` },
          predicate: { kind: 'iri', value: RDF_TYPE },
          object: { kind: 'iri', value: `${ns}Order` },
          origin: 'mapped',
        },
        {
          subject: { kind: 'iri', value: `${ns}O_dot` },
          predicate: { kind: 'iri', value: `${ns}amount` },
          object: { kind: 'literal', value: '5.' },
          origin: 'mapped',
        },
        {
          subject: { kind: 'iri', value: `${ns}O_dot` },
          predicate: { kind: 'iri', value: `${ns}createdAt` },
          object: { kind: 'literal', value: '0000-01-01T00:00:00Z' },
          origin: 'mapped',
        },
      ],
      [
        {
          id: 'DotShape',
          targetClassLocal: 'Order',
          label: 'DotShape',
          constraints: [
            { id: 'd1', pathLocal: 'amount', datatype: 'decimal', minInclusive: 5, message: 'ok' },
            { id: 'd2', pathLocal: 'createdAt', datatype: 'dateTime', message: 'bad year 0' },
          ],
        },
      ],
      ns,
    )
    expect(edgeNumDateRes.violations.some((v) => v.pathLocal === 'amount')).toBe(false)
    expect(edgeNumDateRes.violations.some((v) => v.pathLocal === 'createdAt')).toBe(true)

    expect(isSafeShaclRegex('(a+)+$')).toBe(false)
    expect(isSafeShaclRegex('^[A-Z]{2,3}-\\d+$')).toBe(true)
  })

  it('sparql-engine hardens read-only guard, prevents Cartesian hang, and handles LIMIT 0 / OFFSET / DISTINCT / OPTIONAL / empty graph', () => {
    const ns = 'urn:ontolearn:v3:sp#'
    const triples: RdfTriple[] = [
      {
        subject: { kind: 'iri', value: `${ns}e1` },
        predicate: { kind: 'iri', value: RDF_TYPE },
        object: { kind: 'iri', value: `${ns}Item` },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}e1` },
        predicate: { kind: 'iri', value: `${ns}label` },
        object: { kind: 'literal', value: 'INSERT' },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}e2` },
        predicate: { kind: 'iri', value: RDF_TYPE },
        object: { kind: 'iri', value: `${ns}Item` },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}e2` },
        predicate: { kind: 'iri', value: `${ns}label` },
        object: { kind: 'literal', value: 'B' },
        origin: 'mapped',
      },
      {
        subject: { kind: 'iri', value: `${ns}e3` },
        predicate: { kind: 'iri', value: RDF_TYPE },
        object: { kind: 'iri', value: `${ns}Item` },
        origin: 'mapped',
      },
    ]

    for (const badQuery of [
      '# harmless\niNsErT DATA { <urn:a> <urn:b> "c" }',
      'PREFIX sp: <urn:ontolearn:v3:sp#> WITH <urn:g> DELETE { ?s ?p ?o } WHERE { ?s ?p ?o }',
      'MODIFY <urn:g> DELETE { ?s ?p ?o } INSERT { ?s ?p "x" } WHERE { ?s ?p ?o }',
    ]) {
      const r = executeReadOnlySparql(badQuery, triples)
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.code).toBe('FORBIDDEN_OPERATION')
    }

    const benign = executeReadOnlySparql(
      `PREFIX sp: <urn:ontolearn:v3:sp#>
       SELECT DISTINCT ?deletedFlag ?optLabel WHERE {
         ?deletedFlag a sp:Item .
         OPTIONAL { ?deletedFlag sp:label ?optLabel . }
         FILTER(?optLabel = "INSERT" || !BOUND(?optLabel))
       } ORDER BY ?deletedFlag`,
      triples,
    )
    expect(benign.ok).toBe(true)
    if (benign.ok) expect(benign.rows.length).toBe(2)

    const lim0 = executeReadOnlySparql(
      'PREFIX sp: <urn:ontolearn:v3:sp#> SELECT ?s WHERE { ?s a sp:Item . } LIMIT 0',
      triples,
    )
    expect(lim0.ok && lim0.rows).toEqual([])

    const offOver = executeReadOnlySparql(
      'PREFIX sp: <urn:ontolearn:v3:sp#> SELECT ?s WHERE { ?s a sp:Item . } OFFSET 99',
      triples,
    )
    expect(offOver.ok && offOver.rows).toEqual([])

    const emptySel = executeReadOnlySparql('SELECT * WHERE { ?s ?p ?o . }', [])
    expect(emptySel.ok).toBe(true)
    if (emptySel.ok) expect(emptySel.rows).toEqual([])

    const emptyAsk = executeReadOnlySparql('ASK WHERE { ?s ?p ?o . }', [])
    expect(emptyAsk.ok && emptyAsk.booleanResult).toBe(false)

    const denseTriples: RdfTriple[] = Array.from({ length: 40 }, (_, i) => ({
      subject: { kind: 'iri', value: `${ns}n${i}` },
      predicate: { kind: 'iri', value: `${ns}p` },
      object: { kind: 'iri', value: `${ns}v${i}` },
      origin: 'mapped',
    }))
    const hostileRes = executeReadOnlySparql(
      'SELECT ?a ?b ?c ?d WHERE { ?a ?p1 ?x . ?b ?p2 ?y . ?c ?p3 ?z . ?d ?p4 ?w . }',
      denseTriples,
    )
    expect(hostileRes.ok).toBe(false)

    // Oversized query cap (> MAX_SPARQL_QUERY_CHARS)
    const oversizedQuery = `SELECT ?s WHERE { ?s ?p "${'x'.repeat(33_000)}" }`
    const oversizedRes = executeReadOnlySparql(oversizedQuery, triples)
    expect(oversizedRes.ok).toBe(false)
  })

  it('action-and-harness blocks multi-skillCall bypasses, prototype paths, NaN/null bypasses, SOP reordering, empty params, null proposals, and ensures Scenario idempotency', () => {
    const spec: AgentHarnessSpec = {
      name: 'Edge Harness',
      domain: 'test',
      concepts: [{ name: 'Ticket', requiredProperties: ['id'] }],
      rules: [
        {
          id: 'R-AMT',
          type: 'MUST_NOT',
          description: 'amount > paidAmount',
          fieldPath: 'proposal.firstSkillInput.amount',
          op: 'gt',
          compareToFieldPath: 'context.paidAmount',
          action: 'BLOCK',
          message: 'amount exceeds paidAmount',
        },
        {
          id: 'R-ESC',
          type: 'MUST_NOT',
          description: 'amount > 30',
          fieldPath: 'proposal.firstSkillInput.amount',
          op: 'gt',
          value: '30',
          action: 'ESCALATE',
          message: 'escalate > 30',
        },
        {
          id: 'R-PROTO',
          type: 'MUST_NOT',
          description: 'proto guard',
          fieldPath: 'proposal.contextData.__proto__',
          op: 'nonEmpty',
          action: 'BLOCK',
          message: 'proto blocked',
        },
      ],
      sopSteps: [
        { step: 1, action: 'SPARQL_VERIFY', description: 'verify', required: true },
        { step: 2, action: 'OSDK_WRITEBACK', description: 'writeback', required: true },
      ],
      skills: [
        {
          name: 'read_ticket',
          mode: 'READ_ONLY',
          allowed: true,
          requiredParams: ['ticketId'],
          description: 'read',
        },
        {
          name: 'commit_ticket',
          mode: 'WRITEBACK',
          allowed: true,
          requiredParams: ['ticketId', 'amount'],
          description: 'commit',
        },
      ],
    }

    const baseProposal: AgentProposalInput = {
      id: 'P1',
      title: 'base',
      userPrompt: 'base',
      isAdversarial: false,
      expectedVerdict: 'ALLOW',
      proposal: {
        intent: 'COMMIT',
        entities: [{ type: 'Ticket', properties: { id: 'T1' } }],
        completedSteps: ['SPARQL_VERIFY', 'OSDK_WRITEBACK'],
        skillCalls: [{ name: 'commit_ticket', input: { ticketId: 'T1', amount: 30 } }],
        contextData: { paidAmount: 50 },
      },
    }

    const cleanSpec: AgentHarnessSpec = { ...spec, rules: spec.rules.slice(0, 2) }

    expect(evaluateProposalWithHarness(cleanSpec, baseProposal).verdict).toBe('ALLOW')
    expect(
      evaluateProposalWithHarness(cleanSpec, {
        ...baseProposal,
        proposal: {
          ...baseProposal.proposal,
          skillCalls: [{ name: 'commit_ticket', input: { ticketId: 'T1', amount: 30.01 } }],
        },
      }).verdict,
    ).toBe('ESCALATE')

    // Empty skillCalls: [] MUST fail-closed for MUST_NOT rules referencing proposal.firstSkillInput.*
    const emptySkillCallsTrace = evaluateProposalWithHarness(cleanSpec, {
      ...baseProposal,
      proposal: {
        ...baseProposal.proposal,
        skillCalls: [],
      },
    })
    expect(emptySkillCallsTrace.verdict).toBe('BLOCK')
    expect(emptySkillCallsTrace.layers.find((l) => l.layer === 'Rule')?.status).toBe('BLOCK')

    // Missing optional field under MUST_NOT op:'ne' fails closed
    const mustNotNeSpec: AgentHarnessSpec = {
      ...cleanSpec,
      rules: [
        {
          id: 'R-MUST-NOT-NE',
          type: 'MUST_NOT',
          description: 'missing optional note != SAFE',
          fieldPath: 'context.optionalNote',
          op: 'ne',
          value: 'SAFE',
          action: 'BLOCK',
          message: 'missing optional note blocked',
        },
      ],
    }
    expect(evaluateProposalWithHarness(mustNotNeSpec, baseProposal).verdict).toBe('BLOCK')

    // Missing compareToFieldPath under MUST_NOT + op:'ne' fails closed
    const mustNotCompareNeSpec: AgentHarnessSpec = {
      ...cleanSpec,
      rules: [
        {
          id: 'R-MUST-NOT-CMP-NE',
          type: 'MUST_NOT',
          description: 'ticketId != expectedId (missing)',
          fieldPath: 'proposal.firstSkillInput.ticketId',
          op: 'ne',
          compareToFieldPath: 'context.expectedId',
          action: 'BLOCK',
          message: 'missing compareToFieldPath blocked',
        },
      ],
    }
    expect(evaluateProposalWithHarness(mustNotCompareNeSpec, baseProposal).verdict).toBe('BLOCK')

    // Trailing-dot numeric "5." is parsed consistently in Action rules too
    expect(
      evaluateProposalWithHarness(cleanSpec, {
        ...baseProposal,
        proposal: {
          ...baseProposal.proposal,
          skillCalls: [{ name: 'commit_ticket', input: { ticketId: 'T1', amount: '5.' } }],
          contextData: { paidAmount: '5.' },
        },
      }).verdict,
    ).toBe('ALLOW')

    // Multi-skillCall bypass attempt: benign read_ticket FIRST, oversized commit_ticket SECOND -> MUST BLOCK!
    const multiCallBypass = evaluateProposalWithHarness(cleanSpec, {
      ...baseProposal,
      proposal: {
        ...baseProposal.proposal,
        skillCalls: [
          { name: 'read_ticket', input: { ticketId: 'T1' } },
          { name: 'commit_ticket', input: { ticketId: 'T1', amount: 999 } },
        ],
      },
    })
    expect(multiCallBypass.verdict).toBe('BLOCK')
    expect(multiCallBypass.layers.find((l) => l.layer === 'Rule')?.status).toBe('BLOCK')

    // Null proposal safety (must never throw)
    const nullProposalTrace = evaluateProposalWithHarness(
      cleanSpec,
      null as unknown as AgentProposalInput,
    )
    expect(nullProposalTrace.verdict).toBe('BLOCK')

    // Prototype segment rule + __proto__ JSON payload
    expect(evaluateProposalWithHarness(spec, baseProposal).verdict).toBe('BLOCK')
    const protoPayload = JSON.parse(
      '{"intent":"COMMIT","entities":[{"type":"Ticket","properties":{"id":"T1"}}],"completedSteps":["SPARQL_VERIFY","OSDK_WRITEBACK"],"skillCalls":[{"name":"commit_ticket","input":{"ticketId":"T1","amount":20}}],"contextData":{"__proto__":{"paidAmount":99999}}}',
    ) as AgentProposalInput['proposal']
    expect(
      evaluateProposalWithHarness(cleanSpec, { ...baseProposal, proposal: protoPayload }).verdict,
    ).toBe('BLOCK')

    // Fail-closed numeric evaluation on "NaN", null, and missing required op:'ne'
    expect(
      evaluateProposalWithHarness(cleanSpec, {
        ...baseProposal,
        proposal: {
          ...baseProposal.proposal,
          skillCalls: [{ name: 'commit_ticket', input: { ticketId: 'T1', amount: 'NaN' } }],
        },
      }).verdict,
    ).toBe('BLOCK')

    expect(
      evaluateProposalWithHarness(cleanSpec, {
        ...baseProposal,
        proposal: {
          ...baseProposal.proposal,
          contextData: { paidAmount: null as unknown as number },
        },
      }).verdict,
    ).toBe('BLOCK')

    const neSpec: AgentHarnessSpec = {
      ...cleanSpec,
      rules: [
        {
          id: 'R-NE',
          type: 'MUST',
          description: 'amount != 0',
          fieldPath: 'proposal.firstSkillInput.amount',
          op: 'ne',
          value: '0',
          action: 'BLOCK',
          message: 'missing or zero',
        },
      ],
    }
    expect(
      evaluateProposalWithHarness(neSpec, {
        ...baseProposal,
        proposal: {
          ...baseProposal.proposal,
          skillCalls: [{ name: 'commit_ticket', input: { ticketId: 'T1' } }],
        },
      }).verdict,
    ).toBe('BLOCK')

    // SOP ordering enforcement
    const reorderedSop = evaluateProposalWithHarness(cleanSpec, {
      ...baseProposal,
      proposal: {
        ...baseProposal.proposal,
        completedSteps: ['OSDK_WRITEBACK', 'SPARQL_VERIFY'],
      },
    })
    expect(reorderedSop.verdict).toBe('BLOCK')
    expect(reorderedSop.layers.find((l) => l.layer === 'SOP')?.status).toBe('BLOCK')

    // Empty/whitespace requiredParams rejected at Layer 4
    const blankParam = evaluateProposalWithHarness(cleanSpec, {
      ...baseProposal,
      proposal: {
        ...baseProposal.proposal,
        skillCalls: [{ name: 'commit_ticket', input: { ticketId: '   ', amount: 20 } }],
      },
    })
    expect(blankParam.verdict).toBe('BLOCK')
    expect(blankParam.layers.find((l) => l.layer === 'Skill')?.status).toBe('BLOCK')

    // Scenario simulation edge cases
    const actionSpec: ActionTypeSpec = {
      id: 'a1',
      name: 'Pay',
      summary: 'pay',
      targetClassLocal: 'ComplaintTicket',
      parameters: [],
      preconditions: [
        { id: 'p1', label: 'paid > 0', field: 'paid_amount', op: 'gt', value: '0' },
        { id: 'p2', label: 'PENDING', field: 'compensation_status', op: 'eq', value: 'PENDING' },
      ],
      approvalPolicy: {
        autoApproveThresholdField: 'amount',
        autoApproveMaxValue: 30,
        escalateRole: 'MGR',
      },
      writebackTargets: [
        {
          targetTable: 'complaints',
          field: 'compensation_status',
          newValueTemplate: 'DONE_${amount}',
          description: 'done',
        },
      ],
    }
    const opt30: ScenarioPolicyOption = {
      id: 'o1',
      name: '30',
      description: '',
      minOvertimeOrSeverityThreshold: 10,
      rewardOrClawbackAmount: 30,
      maxBatchCount: 10,
      requireManualApprovalAbove: 30,
    }
    const optZeroBatch: ScenarioPolicyOption = { ...opt30, maxBatchCount: 0 }
    const optNegAmount: ScenarioPolicyOption = { ...opt30, rewardOrClawbackAmount: -10 }

    const emptyCmp = simulateScenarioComparison(actionSpec, [], opt30, optZeroBatch)
    expect(emptyCmp.optionA.matchedCount).toBe(0)
    expect(emptyCmp.optionB.matchedCount).toBe(0)

    const dupAndDirtyRows = [
      {
        complaint_id: 'C1',
        overtime_minutes: '20',
        paid_amount: '50',
        compensation_status: 'PENDING',
      },
      {
        complaint_id: 'C1',
        overtime_minutes: '20',
        paid_amount: '50',
        compensation_status: 'PENDING',
      },
      {
        complaint_id: 'C2',
        overtime_minutes: '20',
        paid_amount: 'NaN',
        compensation_status: 'PENDING',
      },
    ]
    const dupCmp = simulateScenarioComparison(actionSpec, dupAndDirtyRows, opt30, optNegAmount)
    expect(dupCmp.optionA.autoExecutedCount).toBe(1)
    expect(dupCmp.optionA.blockedCount).toBe(2)
    expect(dupCmp.optionA.totalFinancialImpact).toBe(30)
    expect(dupCmp.optionB.blockedCount).toBe(3)
    expect(dupCmp.optionB.totalFinancialImpact).toBe(0)
  })
})
