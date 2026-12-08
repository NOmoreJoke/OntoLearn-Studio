import {
  OWL_CLASS,
  OWL_DATATYPE_PROPERTY,
  OWL_INVERSE_OF,
  OWL_OBJECT_PROPERTY,
  OWL_ONTOLOGY,
  OWL_SYMMETRIC_PROPERTY,
  OWL_TRANSITIVE_PROPERTY,
  RDFS_DOMAIN,
  RDFS_LABEL,
  RDFS_RANGE,
  RDFS_SUBCLASS_OF,
  RDF_TYPE,
  normalizeNamespaceUri,
  replaceLoneSurrogates,
  resolveTermIri,
  sanitizeLocalIdentifier,
  xsdIri,
} from './rdf-turtle'
import type {
  CsvTable,
  DanglingReferenceIssue,
  HydrationResult,
  IdentityCollision,
  MissingKeyRow,
  OntologyBlueprint,
  RdfTerm,
  RdfTriple,
  SchemaDriftIssue,
  SourceRowRef,
  TableObjectMapping,
} from './types'

export function tripleKey(t: RdfTriple): string {
  const termKey = (term: RdfTerm): string => {
    if (term.kind === 'iri') return `<${term.value}>`
    if (term.kind === 'bnode') return `_:${term.value}`
    return `"${term.value}"@${term.lang ?? ''}^^${term.datatype ?? ''}`
  }
  return `${termKey(t.subject)}|${termKey(t.predicate)}|${termKey(t.object)}`
}

function readRowCell(row: Record<string, string>, column: string): string {
  if (!row || typeof row !== 'object') return ''
  if (!Object.hasOwn(row, column)) return ''
  const raw = row[column]
  if (raw === null || raw === undefined) return ''
  return typeof raw === 'string' ? raw : String(raw)
}

export function makeEntityIri(
  namespaceUri: string,
  classLocal: string,
  rawPkValue: string,
): string {
  const base = normalizeNamespaceUri(namespaceUri)
  const safeClass = sanitizeLocalIdentifier(classLocal, 'Entity')
  const encoded = encodeURIComponent(replaceLoneSurrogates(rawPkValue.trim()))
  return `${base}${safeClass}_${encoded}`
}

export function blueprintToSchemaTriples(blueprint: OntologyBlueprint): RdfTriple[] {
  const ns = normalizeNamespaceUri(blueprint.namespaceUri)
  const triples: RdfTriple[] = [
    {
      subject: { kind: 'iri', value: resolveTermIri(ns, 'Ontology') },
      predicate: { kind: 'iri', value: RDF_TYPE },
      object: { kind: 'iri', value: OWL_ONTOLOGY },
      origin: 'schema',
    },
    {
      subject: { kind: 'iri', value: resolveTermIri(ns, 'Ontology') },
      predicate: { kind: 'iri', value: RDFS_LABEL },
      object: { kind: 'literal', value: blueprint.ontologyTitle, lang: 'zh' },
      origin: 'schema',
    },
  ]

  for (const cls of blueprint.classes) {
    const clsIri = resolveTermIri(ns, cls.localName, 'Class')
    triples.push({
      subject: { kind: 'iri', value: clsIri },
      predicate: { kind: 'iri', value: RDF_TYPE },
      object: { kind: 'iri', value: OWL_CLASS },
      origin: 'schema',
    })
    triples.push({
      subject: { kind: 'iri', value: clsIri },
      predicate: { kind: 'iri', value: RDFS_LABEL },
      object: { kind: 'literal', value: cls.label, lang: 'zh' },
      origin: 'schema',
    })
    if (cls.parentLocal) {
      triples.push({
        subject: { kind: 'iri', value: clsIri },
        predicate: { kind: 'iri', value: RDFS_SUBCLASS_OF },
        object: { kind: 'iri', value: resolveTermIri(ns, cls.parentLocal, 'Entity') },
        origin: 'schema',
      })
    }
  }

  for (const op of blueprint.objectProperties) {
    const propIri = resolveTermIri(ns, op.localName, 'rel')
    triples.push({
      subject: { kind: 'iri', value: propIri },
      predicate: { kind: 'iri', value: RDF_TYPE },
      object: { kind: 'iri', value: OWL_OBJECT_PROPERTY },
      origin: 'schema',
    })
    if (op.characteristics.includes('Transitive')) {
      triples.push({
        subject: { kind: 'iri', value: propIri },
        predicate: { kind: 'iri', value: RDF_TYPE },
        object: { kind: 'iri', value: OWL_TRANSITIVE_PROPERTY },
        origin: 'schema',
      })
    }
    if (op.characteristics.includes('Symmetric')) {
      triples.push({
        subject: { kind: 'iri', value: propIri },
        predicate: { kind: 'iri', value: RDF_TYPE },
        object: { kind: 'iri', value: OWL_SYMMETRIC_PROPERTY },
        origin: 'schema',
      })
    }
    if (op.inverseOf) {
      triples.push({
        subject: { kind: 'iri', value: propIri },
        predicate: { kind: 'iri', value: OWL_INVERSE_OF },
        object: { kind: 'iri', value: resolveTermIri(ns, op.inverseOf, 'inv') },
        origin: 'schema',
      })
    }
    triples.push({
      subject: { kind: 'iri', value: propIri },
      predicate: { kind: 'iri', value: RDFS_LABEL },
      object: { kind: 'literal', value: op.label, lang: 'zh' },
      origin: 'schema',
    })
    triples.push({
      subject: { kind: 'iri', value: propIri },
      predicate: { kind: 'iri', value: RDFS_DOMAIN },
      object: { kind: 'iri', value: resolveTermIri(ns, op.domainLocal, 'Entity') },
      origin: 'schema',
    })
    triples.push({
      subject: { kind: 'iri', value: propIri },
      predicate: { kind: 'iri', value: RDFS_RANGE },
      object: { kind: 'iri', value: resolveTermIri(ns, op.rangeLocal, 'Entity') },
      origin: 'schema',
    })
  }

  for (const dp of blueprint.dataProperties) {
    const propIri = resolveTermIri(ns, dp.localName, 'prop')
    triples.push({
      subject: { kind: 'iri', value: propIri },
      predicate: { kind: 'iri', value: RDF_TYPE },
      object: { kind: 'iri', value: OWL_DATATYPE_PROPERTY },
      origin: 'schema',
    })
    triples.push({
      subject: { kind: 'iri', value: propIri },
      predicate: { kind: 'iri', value: RDFS_LABEL },
      object: { kind: 'literal', value: dp.label, lang: 'zh' },
      origin: 'schema',
    })
    triples.push({
      subject: { kind: 'iri', value: propIri },
      predicate: { kind: 'iri', value: RDFS_DOMAIN },
      object: { kind: 'iri', value: resolveTermIri(ns, dp.domainLocal, 'Entity') },
      origin: 'schema',
    })
    triples.push({
      subject: { kind: 'iri', value: propIri },
      predicate: { kind: 'iri', value: RDFS_RANGE },
      object: { kind: 'iri', value: xsdIri(dp.datatype) },
      origin: 'schema',
    })
  }

  return triples
}

export function hydrateTablesToGraph(
  tables: readonly CsvTable[],
  blueprint: OntologyBlueprint,
  mappings: readonly TableObjectMapping[],
): HydrationResult {
  const ns = normalizeNamespaceUri(blueprint.namespaceUri)
  const tableMap = new Map(tables.map((t) => [t.id, t]))
  const dedup = new Map<string, RdfTriple>()
  const schemaTriples = blueprintToSchemaTriples(blueprint)
  for (const t of schemaTriples) {
    dedup.set(tripleKey(t), t)
  }

  const instanceTypeMap = new Map<string, Set<string>>()
  const instanceRowIndex = Object.create(null) as Record<string, SourceRowRef>
  const identityCollisions: IdentityCollision[] = []
  const missingKeyRows: MissingKeyRow[] = []
  const schemaDriftIssues: SchemaDriftIssue[] = []
  const linkCandidates: {
    tableId: string
    rowIndex: number
    sourceIri: string
    predicateIri: string
    targetIri: string
    targetClassLocal: string
  }[] = []

  // Track ALL column values per subject IRI globally across mappings to catch cross-table collisions
  const seenSubjects = new Map<
    string,
    {
      mappingId: string
      tableId: string
      targetClassLocal: string
      pkColumn: string
      pkValue: string
      rowIndices: number[]
      seenRowRefs: Set<string>
      rowRefsLabel: string[]
      fieldValues: Map<string, Set<string>>
    }
  >()

  for (const mapping of mappings) {
    const table = tableMap.get(mapping.sourceTableId)
    if (!table) continue
    const colSet = new Set(table.columns.map((c) => c.key))
    const targetClassLocal = sanitizeLocalIdentifier(mapping.targetClassLocal, 'Entity')

    if (!colSet.has(mapping.primaryKeyColumn)) {
      schemaDriftIssues.push({
        mappingId: mapping.id,
        tableId: table.id,
        missingColumn: mapping.primaryKeyColumn,
        role: 'primaryKey',
      })
      continue
    }

    for (const pb of mapping.propertyBindings) {
      if (!colSet.has(pb.column)) {
        schemaDriftIssues.push({
          mappingId: mapping.id,
          tableId: table.id,
          missingColumn: pb.column,
          role: 'property',
        })
      }
    }
    for (const lb of mapping.linkBindings) {
      if (!colSet.has(lb.column)) {
        schemaDriftIssues.push({
          mappingId: mapping.id,
          tableId: table.id,
          missingColumn: lb.column,
          role: 'link',
        })
      }
    }

    for (let rowIdx = 0; rowIdx < table.rows.length; rowIdx += 1) {
      const row = table.rows[rowIdx]!
      const rowNumber = rowIdx + 2 // 1-based CSV file line including header
      // Preserve leading-zero strings ("00123") and >MAX_SAFE_INTEGER integers verbatim
      const pkRaw = readRowCell(row, mapping.primaryKeyColumn).trim()
      if (!pkRaw) {
        missingKeyRows.push({
          tableId: table.id,
          rowIndex: rowNumber,
          pkColumn: mapping.primaryKeyColumn,
        })
        continue
      }

      const subjectIri = makeEntityIri(ns, targetClassLocal, pkRaw)
      const rowRef: SourceRowRef = { tableId: table.id, rowIndex: rowNumber, pkValue: pkRaw }
      if (!Object.hasOwn(instanceRowIndex, subjectIri)) {
        instanceRowIndex[subjectIri] = rowRef
      }

      const refKey = `${table.id}#${rowNumber}`
      let tracker = seenSubjects.get(subjectIri)
      if (!tracker) {
        tracker = {
          mappingId: mapping.id,
          tableId: table.id,
          targetClassLocal,
          pkColumn: mapping.primaryKeyColumn,
          pkValue: pkRaw,
          rowIndices: [rowNumber],
          seenRowRefs: new Set([refKey]),
          rowRefsLabel: [refKey],
          fieldValues: new Map(),
        }
        seenSubjects.set(subjectIri, tracker)
      } else if (!tracker.seenRowRefs.has(refKey)) {
        tracker.seenRowRefs.add(refKey)
        tracker.rowIndices.push(rowNumber)
        tracker.rowRefsLabel.push(refKey)
      }

      // Record all table columns (including unbound columns and empty values) for collision detection
      for (const colMeta of table.columns) {
        const cellVal = readRowCell(row, colMeta.key).trim()
        let valSet = tracker.fieldValues.get(colMeta.key)
        if (!valSet) {
          valSet = new Set()
          tracker.fieldValues.set(colMeta.key, valSet)
        }
        valSet.add(cellVal)
      }

      const classIri = resolveTermIri(ns, targetClassLocal, 'Entity')
      const typeTriple: RdfTriple = {
        subject: { kind: 'iri', value: subjectIri },
        predicate: { kind: 'iri', value: RDF_TYPE },
        object: { kind: 'iri', value: classIri },
        origin: 'mapped',
        sourceRowRef: rowRef,
      }
      dedup.set(tripleKey(typeTriple), typeTriple)
      if (!instanceTypeMap.has(subjectIri)) instanceTypeMap.set(subjectIri, new Set())
      instanceTypeMap.get(subjectIri)!.add(classIri)

      for (const pb of mapping.propertyBindings) {
        if (!colSet.has(pb.column)) continue
        const val = readRowCell(row, pb.column).trim()
        if (!val && pb.emptyPolicy === 'omit') continue

        const dt = xsdIri(pb.datatype)
        const propTriple: RdfTriple = {
          subject: { kind: 'iri', value: subjectIri },
          predicate: { kind: 'iri', value: resolveTermIri(ns, pb.propertyLocal, 'prop') },
          object: { kind: 'literal', value: val, datatype: dt },
          origin: 'mapped',
          sourceRowRef: rowRef,
        }
        dedup.set(tripleKey(propTriple), propTriple)
      }

      for (const lb of mapping.linkBindings) {
        if (!colSet.has(lb.column)) continue
        const targetPk = readRowCell(row, lb.column).trim()
        if (!targetPk) continue

        const linkTargetClass = sanitizeLocalIdentifier(lb.targetClassLocal, 'Entity')
        const targetIri = makeEntityIri(ns, linkTargetClass, targetPk)
        const predIri = resolveTermIri(ns, lb.objectPropertyLocal, 'rel')
        const linkTriple: RdfTriple = {
          subject: { kind: 'iri', value: subjectIri },
          predicate: { kind: 'iri', value: predIri },
          object: { kind: 'iri', value: targetIri },
          origin: 'mapped',
          sourceRowRef: rowRef,
        }
        dedup.set(tripleKey(linkTriple), linkTriple)
        linkCandidates.push({
          tableId: table.id,
          rowIndex: rowNumber,
          sourceIri: subjectIri,
          predicateIri: predIri,
          targetIri,
          targetClassLocal: linkTargetClass,
        })
      }
    }
  }

  for (const [subjectIri, tracker] of seenSubjects.entries()) {
    if (tracker.rowIndices.length < 2) continue
    let emittedForSubject = 0
    for (const [field, distinct] of tracker.fieldValues.entries()) {
      if (distinct.size > 1) {
        emittedForSubject += 1
        identityCollisions.push({
          id: `${tracker.mappingId}:${subjectIri}:${field}`,
          mappingId: tracker.mappingId,
          tableId: tracker.tableId,
          targetClassLocal: tracker.targetClassLocal,
          subjectIri,
          pkColumn: tracker.pkColumn,
          pkValue: tracker.pkValue,
          rowIndices: [...tracker.rowIndices],
          conflictingField: field,
          distinctValues: [...distinct],
        })
      }
    }
    // Guarantee ANY subject IRI backed by >=2 source rows emits an identityCollision even on duplicate identical rows
    if (emittedForSubject === 0) {
      identityCollisions.push({
        id: `${tracker.mappingId}:${subjectIri}:${tracker.pkColumn}`,
        mappingId: tracker.mappingId,
        tableId: tracker.tableId,
        targetClassLocal: tracker.targetClassLocal,
        subjectIri,
        pkColumn: tracker.pkColumn,
        pkValue: tracker.pkValue,
        rowIndices: [...tracker.rowIndices],
        conflictingField: tracker.pkColumn,
        distinctValues: tracker.rowRefsLabel.map((ref) => `${ref} 重复主键 "${tracker.pkValue}"`),
      })
    }
  }

  const danglingReferences: DanglingReferenceIssue[] = []
  for (const cand of linkCandidates) {
    const types = instanceTypeMap.get(cand.targetIri)
    const targetClassIri = resolveTermIri(ns, cand.targetClassLocal, 'Entity')
    if (!types || !types.has(targetClassIri)) {
      danglingReferences.push(cand)
    }
  }

  const instanceTypeIndex = Object.create(null) as Record<string, readonly string[]>
  for (const [iri, types] of instanceTypeMap.entries()) {
    instanceTypeIndex[iri] = [...types]
  }

  return {
    triples: [...dedup.values()],
    instanceTypeIndex,
    instanceRowIndex,
    identityCollisions,
    missingKeyRows,
    schemaDriftIssues,
    danglingReferences,
  }
}
