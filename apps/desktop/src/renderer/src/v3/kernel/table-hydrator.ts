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

export function makeEntityIri(
  namespaceUri: string,
  classLocal: string,
  rawPkValue: string,
): string {
  const base =
    namespaceUri.endsWith('#') || namespaceUri.endsWith('/') ? namespaceUri : `${namespaceUri}#`
  const encoded = encodeURIComponent(rawPkValue.trim())
  return `${base}${classLocal}_${encoded}`
}

export function blueprintToSchemaTriples(blueprint: OntologyBlueprint): RdfTriple[] {
  const ns = blueprint.namespaceUri
  const triples: RdfTriple[] = [
    {
      subject: { kind: 'iri', value: `${ns}Ontology` },
      predicate: { kind: 'iri', value: RDF_TYPE },
      object: { kind: 'iri', value: OWL_ONTOLOGY },
      origin: 'schema',
    },
    {
      subject: { kind: 'iri', value: `${ns}Ontology` },
      predicate: { kind: 'iri', value: RDFS_LABEL },
      object: { kind: 'literal', value: blueprint.ontologyTitle, lang: 'zh' },
      origin: 'schema',
    },
  ]

  for (const cls of blueprint.classes) {
    const clsIri = `${ns}${cls.localName}`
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
        object: { kind: 'iri', value: `${ns}${cls.parentLocal}` },
        origin: 'schema',
      })
    }
  }

  for (const op of blueprint.objectProperties) {
    const propIri = `${ns}${op.localName}`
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
        object: { kind: 'iri', value: `${ns}${op.inverseOf}` },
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
      object: { kind: 'iri', value: `${ns}${op.domainLocal}` },
      origin: 'schema',
    })
    triples.push({
      subject: { kind: 'iri', value: propIri },
      predicate: { kind: 'iri', value: RDFS_RANGE },
      object: { kind: 'iri', value: `${ns}${op.rangeLocal}` },
      origin: 'schema',
    })
  }

  for (const dp of blueprint.dataProperties) {
    const propIri = `${ns}${dp.localName}`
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
      object: { kind: 'iri', value: `${ns}${dp.domainLocal}` },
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
  const ns = blueprint.namespaceUri
  const tableMap = new Map(tables.map((t) => [t.id, t]))
  const dedup = new Map<string, RdfTriple>()
  const schemaTriples = blueprintToSchemaTriples(blueprint)
  for (const t of schemaTriples) {
    dedup.set(tripleKey(t), t)
  }

  const instanceTypeMap = new Map<string, Set<string>>()
  const instanceRowIndex: Record<string, SourceRowRef> = {}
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

  for (const mapping of mappings) {
    const table = tableMap.get(mapping.sourceTableId)
    if (!table) continue
    const colSet = new Set(table.columns.map((c) => c.key))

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

    // Track property values per subject IRI to detect non-unique primary key collisions
    const seenSubjects = new Map<
      string,
      { pkValue: string; rowIndices: number[]; fieldValues: Map<string, Set<string>> }
    >()

    for (let rowIdx = 0; rowIdx < table.rows.length; rowIdx += 1) {
      const row = table.rows[rowIdx]!
      const rowNumber = rowIdx + 2 // 1-based CSV file line including header
      const pkRaw = (row[mapping.primaryKeyColumn] ?? '').trim()
      if (!pkRaw) {
        missingKeyRows.push({
          tableId: table.id,
          rowIndex: rowNumber,
          pkColumn: mapping.primaryKeyColumn,
        })
        continue
      }

      const subjectIri = makeEntityIri(ns, mapping.targetClassLocal, pkRaw)
      const rowRef: SourceRowRef = { tableId: table.id, rowIndex: rowNumber, pkValue: pkRaw }
      if (!instanceRowIndex[subjectIri]) {
        instanceRowIndex[subjectIri] = rowRef
      }

      let tracker = seenSubjects.get(subjectIri)
      if (!tracker) {
        tracker = { pkValue: pkRaw, rowIndices: [rowNumber], fieldValues: new Map() }
        seenSubjects.set(subjectIri, tracker)
      } else {
        tracker.rowIndices.push(rowNumber)
      }

      const typeTriple: RdfTriple = {
        subject: { kind: 'iri', value: subjectIri },
        predicate: { kind: 'iri', value: RDF_TYPE },
        object: { kind: 'iri', value: `${ns}${mapping.targetClassLocal}` },
        origin: 'mapped',
        sourceRowRef: rowRef,
      }
      dedup.set(tripleKey(typeTriple), typeTriple)
      if (!instanceTypeMap.has(subjectIri)) instanceTypeMap.set(subjectIri, new Set())
      instanceTypeMap.get(subjectIri)!.add(`${ns}${mapping.targetClassLocal}`)

      for (const pb of mapping.propertyBindings) {
        if (!colSet.has(pb.column)) continue
        const val = (row[pb.column] ?? '').trim()
        if (!val && pb.emptyPolicy === 'omit') continue

        let valSet = tracker.fieldValues.get(pb.column)
        if (!valSet) {
          valSet = new Set()
          tracker.fieldValues.set(pb.column, valSet)
        }
        if (val) valSet.add(val)

        const dt = xsdIri(pb.datatype)
        const propTriple: RdfTriple = {
          subject: { kind: 'iri', value: subjectIri },
          predicate: { kind: 'iri', value: `${ns}${pb.propertyLocal}` },
          object: { kind: 'literal', value: val, datatype: dt },
          origin: 'mapped',
          sourceRowRef: rowRef,
        }
        dedup.set(tripleKey(propTriple), propTriple)
      }

      for (const lb of mapping.linkBindings) {
        if (!colSet.has(lb.column)) continue
        const targetPk = (row[lb.column] ?? '').trim()
        if (!targetPk) continue

        let valSet = tracker.fieldValues.get(lb.column)
        if (!valSet) {
          valSet = new Set()
          tracker.fieldValues.set(lb.column, valSet)
        }
        valSet.add(targetPk)

        const targetIri = makeEntityIri(ns, lb.targetClassLocal, targetPk)
        const predIri = `${ns}${lb.objectPropertyLocal}`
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
          targetClassLocal: lb.targetClassLocal,
        })
      }
    }

    for (const [subjectIri, tracker] of seenSubjects.entries()) {
      if (tracker.rowIndices.length < 2) continue
      for (const [field, distinct] of tracker.fieldValues.entries()) {
        if (distinct.size > 1) {
          identityCollisions.push({
            id: `${mapping.id}:${subjectIri}:${field}`,
            mappingId: mapping.id,
            tableId: table.id,
            targetClassLocal: mapping.targetClassLocal,
            subjectIri,
            pkColumn: mapping.primaryKeyColumn,
            pkValue: tracker.pkValue,
            rowIndices: [...tracker.rowIndices],
            conflictingField: field,
            distinctValues: [...distinct],
          })
        }
      }
    }
  }

  const danglingReferences: DanglingReferenceIssue[] = []
  for (const cand of linkCandidates) {
    const types = instanceTypeMap.get(cand.targetIri)
    const targetClassIri = `${ns}${cand.targetClassLocal}`
    if (!types || !types.has(targetClassIri)) {
      danglingReferences.push(cand)
    }
  }

  const instanceTypeIndex: Record<string, readonly string[]> = {}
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
