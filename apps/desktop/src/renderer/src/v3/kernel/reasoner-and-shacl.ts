import {
  OWL_INVERSE_OF,
  OWL_SYMMETRIC_PROPERTY,
  OWL_TRANSITIVE_PROPERTY,
  RDFS_DOMAIN,
  RDFS_RANGE,
  RDFS_SUBCLASS_OF,
  RDF_NS,
  RDF_TYPE,
  SHACL_NS,
  XSD_NS,
  escapeTurtleString,
  parseTurtleToTriples,
  xsdFromIri,
} from './rdf-turtle'
import { tripleKey } from './table-hydrator'
import type {
  DerivationRuleSpec,
  InferenceProof,
  OntologyBlueprint,
  RdfTerm,
  RdfTriple,
  ReasoningOutput,
  RuleCondition,
  ShaclPropertyConstraint,
  ShaclShapeSpec,
  ShaclValidationOutput,
  ShaclViolation,
  SourceRowRef,
} from './types'

export function serializeShaclToTurtle(
  shapes: readonly ShaclShapeSpec[],
  prefix: string,
  nsUri: string,
): string {
  const lines: string[] = [
    `@prefix ${prefix}: <${nsUri}> .`,
    `@prefix sh: <${SHACL_NS}> .`,
    `@prefix xsd: <${XSD_NS}> .`,
    `@prefix rdf: <${RDF_NS}> .`,
    '',
  ]

  for (const shape of shapes) {
    const blocks: string[] = [
      `a sh:NodeShape`,
      `sh:targetClass ${prefix}:${shape.targetClassLocal}`,
    ]
    for (const c of shape.constraints) {
      const inner: string[] = [`sh:path ${prefix}:${c.pathLocal}`]
      if (c.minCount !== undefined) inner.push(`sh:minCount ${c.minCount}`)
      if (c.maxCount !== undefined) inner.push(`sh:maxCount ${c.maxCount}`)
      if (c.datatype !== undefined) inner.push(`sh:datatype xsd:${c.datatype}`)
      if (c.targetClassLocal !== undefined) inner.push(`sh:class ${prefix}:${c.targetClassLocal}`)
      if (c.minInclusive !== undefined) inner.push(`sh:minInclusive ${c.minInclusive}`)
      if (c.maxInclusive !== undefined) inner.push(`sh:maxInclusive ${c.maxInclusive}`)
      if (c.inValues && c.inValues.length > 0) {
        const listItems = c.inValues.map((v) => `"${escapeTurtleString(v)}"`).join(' ')
        inner.push(`sh:in ( ${listItems} )`)
      }
      if (c.pattern !== undefined) inner.push(`sh:pattern "${escapeTurtleString(c.pattern)}"`)
      inner.push(`sh:message "${escapeTurtleString(c.message)}"@zh`)
      blocks.push(`sh:property [\n    ${inner.join(' ;\n    ')}\n  ]`)
    }
    lines.push(`${prefix}:${shape.id} ${blocks.join(' ;\n  ')} .`, '')
  }

  return lines.join('\n')
}

export function parseTurtleToShaclShapes(
  shaclTurtle: string,
  nsUriFallback = 'urn:ontolearn:v3:biz#',
): { ok: true; shapes: ShaclShapeSpec[] } | { ok: false; line: number; message: string } {
  const parsed = parseTurtleToTriples(shaclTurtle)
  if (!parsed.ok) return parsed

  const standardKeys = new Set(['rdf', 'rdfs', 'owl', 'xsd', 'sh'])
  const domainNs =
    Object.entries(parsed.prefixes).find(([k]) => !standardKeys.has(k))?.[1] ?? nsUriFallback
  const localOf = (iri: string): string => {
    if (iri.startsWith(domainNs)) return iri.slice(domainNs.length)
    const cut = Math.max(iri.lastIndexOf('#'), iri.lastIndexOf('/'))
    return cut >= 0 ? iri.slice(cut + 1) : iri
  }

  const bySubject = new Map<string, RdfTriple[]>()
  for (const t of parsed.triples) {
    const key = t.subject.kind === 'bnode' ? `_:${t.subject.value}` : t.subject.value
    const list = bySubject.get(key)
    if (list) list.push(t)
    else bySubject.set(key, [t])
  }

  const readRdfList = (head: RdfTerm): string[] => {
    const out: string[] = []
    let cur: RdfTerm = head
    let guard = 0
    while (guard < 64) {
      guard += 1
      if (cur.kind === 'iri' && cur.value === `${RDF_NS}nil`) break
      const key = cur.kind === 'bnode' ? `_:${cur.value}` : cur.value
      const rows = bySubject.get(key) ?? []
      const first = rows.find(
        (r) => r.predicate.kind === 'iri' && r.predicate.value === `${RDF_NS}first`,
      )
      const rest = rows.find(
        (r) => r.predicate.kind === 'iri' && r.predicate.value === `${RDF_NS}rest`,
      )
      if (first?.object.kind === 'literal') out.push(first.object.value)
      if (!rest) break
      cur = rest.object
    }
    return out
  }

  const shapes: ShaclShapeSpec[] = []
  for (const t of parsed.triples) {
    if (
      t.subject.kind === 'iri' &&
      t.predicate.kind === 'iri' &&
      t.predicate.value === RDF_TYPE &&
      t.object.kind === 'iri' &&
      t.object.value === `${SHACL_NS}NodeShape`
    ) {
      const shapeId = localOf(t.subject.value)
      const rows = bySubject.get(t.subject.value) ?? []
      const targetRow = rows.find(
        (r) => r.predicate.kind === 'iri' && r.predicate.value === `${SHACL_NS}targetClass`,
      )
      const targetClassLocal =
        targetRow?.object.kind === 'iri' ? localOf(targetRow.object.value) : 'Entity'

      const constraints: ShaclPropertyConstraint[] = []
      const propRows = rows.filter(
        (r) => r.predicate.kind === 'iri' && r.predicate.value === `${SHACL_NS}property`,
      )
      propRows.forEach((pr, idx) => {
        const bKey = pr.object.kind === 'bnode' ? `_:${pr.object.value}` : pr.object.value
        const innerRows = bySubject.get(bKey) ?? []
        const pathRow = innerRows.find(
          (r) => r.predicate.kind === 'iri' && r.predicate.value === `${SHACL_NS}path`,
        )
        if (!pathRow || pathRow.object.kind !== 'iri') return
        const constraint: ShaclPropertyConstraint = {
          id: `${shapeId}_p${idx + 1}`,
          pathLocal: localOf(pathRow.object.value),
          message: '违反 SHACL 形状约束',
        }
        for (const r of innerRows) {
          if (r.predicate.kind !== 'iri') continue
          const pred = r.predicate.value
          if (pred === `${SHACL_NS}minCount` && r.object.kind === 'literal') {
            constraint.minCount = Number(r.object.value)
          } else if (pred === `${SHACL_NS}maxCount` && r.object.kind === 'literal') {
            constraint.maxCount = Number(r.object.value)
          } else if (pred === `${SHACL_NS}datatype` && r.object.kind === 'iri') {
            constraint.datatype = xsdFromIri(r.object.value)
          } else if (pred === `${SHACL_NS}class` && r.object.kind === 'iri') {
            constraint.targetClassLocal = localOf(r.object.value)
          } else if (pred === `${SHACL_NS}minInclusive` && r.object.kind === 'literal') {
            constraint.minInclusive = Number(r.object.value)
          } else if (pred === `${SHACL_NS}maxInclusive` && r.object.kind === 'literal') {
            constraint.maxInclusive = Number(r.object.value)
          } else if (pred === `${SHACL_NS}pattern` && r.object.kind === 'literal') {
            constraint.pattern = r.object.value
          } else if (pred === `${SHACL_NS}message` && r.object.kind === 'literal') {
            constraint.message = r.object.value
          } else if (pred === `${SHACL_NS}in`) {
            constraint.inValues = readRdfList(r.object)
          }
        }
        constraints.push(constraint)
      })

      shapes.push({
        id: shapeId,
        targetClassLocal,
        label: `${targetClassLocal} 校验形`,
        constraints,
      })
    }
  }

  return { ok: true, shapes }
}

function summarizeTerm(term: RdfTerm, ns: string): string {
  if (term.kind === 'iri') {
    if (term.value === RDF_TYPE) return 'rdf:type'
    return term.value.startsWith(ns) ? term.value.slice(ns.length) : term.value
  }
  if (term.kind === 'bnode') return `_:${term.value}`
  return term.value
}

export function runOwaReasoner(
  baseTriples: readonly RdfTriple[],
  blueprint: OntologyBlueprint,
  rules: readonly DerivationRuleSpec[],
): ReasoningOutput {
  const ns = blueprint.namespaceUri
  const graph = new Map<string, RdfTriple>()
  const baseKeys = new Set<string>()
  for (const t of baseTriples) {
    const k = tripleKey(t)
    graph.set(k, t)
    baseKeys.add(k)
  }

  const addInferred = (
    subject: RdfTerm,
    predicate: RdfTerm,
    object: RdfTerm,
    proof: InferenceProof,
  ): boolean => {
    const candidate: RdfTriple = {
      subject,
      predicate,
      object,
      origin: 'inferred',
      proof,
    }
    const k = tripleKey(candidate)
    if (graph.has(k)) return false
    graph.set(k, candidate)
    return true
  }

  let rounds = 0
  let changed = true
  while (changed && rounds < 12) {
    changed = false
    rounds += 1
    const snapshot = [...graph.values()]

    // Collect schema axioms
    const subClassPairs: [string, string][] = []
    const domains = new Map<string, string[]>()
    const ranges = new Map<string, string[]>()
    const transitiveProps = new Set<string>()
    const symmetricProps = new Set<string>()
    const inversePairs: [string, string][] = []

    for (const t of snapshot) {
      if (t.subject.kind !== 'iri' || t.predicate.kind !== 'iri') continue
      if (t.predicate.value === RDFS_SUBCLASS_OF && t.object.kind === 'iri') {
        subClassPairs.push([t.subject.value, t.object.value])
      } else if (t.predicate.value === RDFS_DOMAIN && t.object.kind === 'iri') {
        const list = domains.get(t.subject.value) ?? []
        list.push(t.object.value)
        domains.set(t.subject.value, list)
      } else if (t.predicate.value === RDFS_RANGE && t.object.kind === 'iri') {
        const list = ranges.get(t.subject.value) ?? []
        list.push(t.object.value)
        ranges.set(t.subject.value, list)
      } else if (t.predicate.value === RDF_TYPE && t.object.kind === 'iri') {
        if (t.object.value === OWL_TRANSITIVE_PROPERTY) transitiveProps.add(t.subject.value)
        if (t.object.value === OWL_SYMMETRIC_PROPERTY) symmetricProps.add(t.subject.value)
      } else if (t.predicate.value === OWL_INVERSE_OF && t.object.kind === 'iri') {
        inversePairs.push([t.subject.value, t.object.value])
        inversePairs.push([t.object.value, t.subject.value])
      }
    }

    // 1. RDFS subClassOf inheritance + domain/range + OWL property axioms
    for (const t of snapshot) {
      if (t.subject.kind !== 'iri' || t.predicate.kind !== 'iri') continue
      if (t.predicate.value === RDF_TYPE && t.object.kind === 'iri') {
        for (const [sub, sup] of subClassPairs) {
          if (t.object.value === sub) {
            if (
              addInferred(
                t.subject,
                { kind: 'iri', value: RDF_TYPE },
                { kind: 'iri', value: sup },
                {
                  ruleId: 'rdfs:subClassOf',
                  ruleLabel: 'RDFS 子类继承推导',
                  premises: [
                    {
                      subject: summarizeTerm(t.subject, ns),
                      predicate: 'rdf:type',
                      object: summarizeTerm(t.object, ns),
                    },
                    {
                      subject: summarizeTerm({ kind: 'iri', value: sub }, ns),
                      predicate: 'rdfs:subClassOf',
                      object: summarizeTerm({ kind: 'iri', value: sup }, ns),
                    },
                  ],
                },
              )
            ) {
              changed = true
            }
          }
        }
      }

      const propDomains = domains.get(t.predicate.value)
      if (propDomains && t.subject.value !== `${ns}Ontology`) {
        for (const dom of propDomains) {
          if (
            addInferred(
              t.subject,
              { kind: 'iri', value: RDF_TYPE },
              { kind: 'iri', value: dom },
              {
                ruleId: 'rdfs:domain',
                ruleLabel: 'RDFS 定义域类型推导',
                premises: [
                  {
                    subject: summarizeTerm(t.subject, ns),
                    predicate: summarizeTerm(t.predicate, ns),
                    object: summarizeTerm(t.object, ns),
                  },
                  {
                    subject: summarizeTerm(t.predicate, ns),
                    predicate: 'rdfs:domain',
                    object: summarizeTerm({ kind: 'iri', value: dom }, ns),
                  },
                ],
              },
            )
          ) {
            changed = true
          }
        }
      }

      const propRanges = ranges.get(t.predicate.value)
      if (propRanges && t.object.kind === 'iri') {
        for (const rng of propRanges) {
          if (
            addInferred(
              t.object,
              { kind: 'iri', value: RDF_TYPE },
              { kind: 'iri', value: rng },
              {
                ruleId: 'rdfs:range',
                ruleLabel: 'RDFS 值域类型推导',
                premises: [
                  {
                    subject: summarizeTerm(t.subject, ns),
                    predicate: summarizeTerm(t.predicate, ns),
                    object: summarizeTerm(t.object, ns),
                  },
                  {
                    subject: summarizeTerm(t.predicate, ns),
                    predicate: 'rdfs:range',
                    object: summarizeTerm({ kind: 'iri', value: rng }, ns),
                  },
                ],
              },
            )
          ) {
            changed = true
          }
        }
      }

      if (symmetricProps.has(t.predicate.value) && t.object.kind === 'iri') {
        if (
          addInferred(t.object, t.predicate, t.subject, {
            ruleId: 'owl:SymmetricProperty',
            ruleLabel: 'OWL 对称属性双向补全',
            premises: [
              {
                subject: summarizeTerm(t.subject, ns),
                predicate: summarizeTerm(t.predicate, ns),
                object: summarizeTerm(t.object, ns),
              },
            ],
          })
        ) {
          changed = true
        }
      }

      for (const [p1, p2] of inversePairs) {
        if (t.predicate.value === p1 && t.object.kind === 'iri') {
          if (
            addInferred(t.object, { kind: 'iri', value: p2 }, t.subject, {
              ruleId: 'owl:inverseOf',
              ruleLabel: 'OWL 互逆关系推导',
              premises: [
                {
                  subject: summarizeTerm(t.subject, ns),
                  predicate: summarizeTerm(t.predicate, ns),
                  object: summarizeTerm(t.object, ns),
                },
              ],
            })
          ) {
            changed = true
          }
        }
      }
    }

    // OWL TransitiveProperty closure
    for (const tp of transitiveProps) {
      const edges = snapshot.filter(
        (t) => t.predicate.kind === 'iri' && t.predicate.value === tp && t.object.kind === 'iri',
      )
      for (const e1 of edges) {
        for (const e2 of edges) {
          if (
            e1.object.kind === 'iri' &&
            e2.subject.kind === 'iri' &&
            e1.object.value === e2.subject.value
          ) {
            if (
              addInferred(e1.subject, e1.predicate, e2.object, {
                ruleId: 'owl:TransitiveProperty',
                ruleLabel: 'OWL 传递关系自动穿透',
                premises: [
                  {
                    subject: summarizeTerm(e1.subject, ns),
                    predicate: summarizeTerm(e1.predicate, ns),
                    object: summarizeTerm(e1.object, ns),
                  },
                  {
                    subject: summarizeTerm(e2.subject, ns),
                    predicate: summarizeTerm(e2.predicate, ns),
                    object: summarizeTerm(e2.object, ns),
                  },
                ],
              })
            ) {
              changed = true
            }
          }
        }
      }
    }

    // 2. Conjunctive Domain Rules
    for (const rule of rules) {
      if (!rule.enabled) continue
      const bindingsList = evaluateRuleConditions(rule.conditions, snapshot, ns)
      for (const { bindings, premises } of bindingsList) {
        const proof: InferenceProof = {
          ruleId: rule.id,
          ruleLabel: rule.label,
          premises,
        }
        if (rule.conclusion.kind === 'type') {
          const subj = bindings[rule.conclusion.varName]
          if (
            subj &&
            addInferred(
              { kind: 'iri', value: subj },
              { kind: 'iri', value: RDF_TYPE },
              { kind: 'iri', value: `${ns}${rule.conclusion.classLocal}` },
              proof,
            )
          ) {
            changed = true
          }
        } else if (rule.conclusion.kind === 'prop') {
          const subj = bindings[rule.conclusion.subjectVar]
          if (
            subj &&
            addInferred(
              { kind: 'iri', value: subj },
              { kind: 'iri', value: `${ns}${rule.conclusion.propertyLocal}` },
              {
                kind: 'literal',
                value: rule.conclusion.literalValue,
                datatype: `${XSD_NS}${rule.conclusion.datatype}`,
              },
              proof,
            )
          ) {
            changed = true
          }
        } else if (rule.conclusion.kind === 'link') {
          const subj = bindings[rule.conclusion.subjectVar]
          const obj = bindings[rule.conclusion.objectVar]
          if (
            subj &&
            obj &&
            addInferred(
              { kind: 'iri', value: subj },
              { kind: 'iri', value: `${ns}${rule.conclusion.objectPropertyLocal}` },
              { kind: 'iri', value: obj },
              proof,
            )
          ) {
            changed = true
          }
        }
      }
    }
  }

  const allTriples = [...graph.values()]
  const inferredTriples = allTriples.filter((t) => !baseKeys.has(tripleKey(t)))
  return {
    inferredTriples,
    allTriples,
    rounds,
  }
}

type BindingState = {
  bindings: Record<string, string>
  premises: { subject: string; predicate: string; object: string }[]
}

function compareScalar(actual: string, op: string, target: string): boolean {
  const nActual = Number(actual)
  const nTarget = Number(target)
  const bothNum =
    actual.trim() !== '' &&
    target.trim() !== '' &&
    Number.isFinite(nActual) &&
    Number.isFinite(nTarget)
  switch (op) {
    case 'eq':
      return bothNum ? nActual === nTarget : actual === target
    case 'ne':
      return bothNum ? nActual !== nTarget : actual !== target
    case 'gt':
      return bothNum ? nActual > nTarget : actual > target
    case 'ge':
      return bothNum ? nActual >= nTarget : actual >= target
    case 'lt':
      return bothNum ? nActual < nTarget : actual < target
    case 'le':
      return bothNum ? nActual <= nTarget : actual <= target
    case 'empty':
      return actual.trim() === ''
    case 'nonEmpty':
      return actual.trim() !== ''
    default:
      return false
  }
}

function evaluateRuleConditions(
  conditions: readonly RuleCondition[],
  triples: readonly RdfTriple[],
  ns: string,
): BindingState[] {
  let states: BindingState[] = [{ bindings: {}, premises: [] }]

  for (const cond of conditions) {
    const nextStates: BindingState[] = []
    if (cond.kind === 'type') {
      const targetClass = `${ns}${cond.classLocal}`
      for (const st of states) {
        const bound = st.bindings[cond.varName]
        for (const t of triples) {
          if (
            t.subject.kind === 'iri' &&
            t.predicate.kind === 'iri' &&
            t.predicate.value === RDF_TYPE &&
            t.object.kind === 'iri' &&
            t.object.value === targetClass
          ) {
            if (!bound || bound === t.subject.value) {
              nextStates.push({
                bindings: { ...st.bindings, [cond.varName]: t.subject.value },
                premises: [
                  ...st.premises,
                  {
                    subject: summarizeTerm(t.subject, ns),
                    predicate: 'rdf:type',
                    object: cond.classLocal,
                  },
                ],
              })
            }
          }
        }
      }
    } else if (cond.kind === 'link') {
      const predIri = `${ns}${cond.propertyLocal}`
      for (const st of states) {
        const boundS = st.bindings[cond.subjectVar]
        const boundO = st.bindings[cond.objectVar]
        for (const t of triples) {
          if (
            t.subject.kind === 'iri' &&
            t.predicate.kind === 'iri' &&
            t.predicate.value === predIri &&
            t.object.kind === 'iri'
          ) {
            if (boundS && boundS !== t.subject.value) continue
            if (boundO && boundO !== t.object.value) continue
            nextStates.push({
              bindings: {
                ...st.bindings,
                [cond.subjectVar]: t.subject.value,
                [cond.objectVar]: t.object.value,
              },
              premises: [
                ...st.premises,
                {
                  subject: summarizeTerm(t.subject, ns),
                  predicate: cond.propertyLocal,
                  object: summarizeTerm(t.object, ns),
                },
              ],
            })
          }
        }
      }
    } else if (cond.kind === 'prop') {
      const predIri = `${ns}${cond.propertyLocal}`
      for (const st of states) {
        const boundS = st.bindings[cond.subjectVar]
        const boundV = st.bindings[cond.valueVar]
        for (const t of triples) {
          if (
            t.subject.kind === 'iri' &&
            t.predicate.kind === 'iri' &&
            t.predicate.value === predIri &&
            t.object.kind === 'literal'
          ) {
            if (boundS && boundS !== t.subject.value) continue
            if (boundV && boundV !== t.object.value) continue
            nextStates.push({
              bindings: {
                ...st.bindings,
                [cond.subjectVar]: t.subject.value,
                [cond.valueVar]: t.object.value,
              },
              premises: [
                ...st.premises,
                {
                  subject: summarizeTerm(t.subject, ns),
                  predicate: cond.propertyLocal,
                  object: t.object.value,
                },
              ],
            })
          }
        }
      }
    } else if (cond.kind === 'compare') {
      for (const st of states) {
        const actual = st.bindings[cond.varName]
        if (actual === undefined) {
          if (cond.op === 'empty') nextStates.push(st)
          continue
        }
        if (compareScalar(actual, cond.op, cond.value ?? '')) {
          nextStates.push(st)
        }
      }
    } else if (cond.kind === 'compareVars') {
      for (const st of states) {
        const left = st.bindings[cond.leftVar]
        const right = st.bindings[cond.rightVar]
        if (left === undefined || right === undefined) continue
        if (cond.op === 'eq' ? left === right : left !== right) {
          nextStates.push(st)
        }
      }
    } else if (cond.kind === 'groupCountDistinct') {
      // Group distinct values for groupKeyVar across all triples matching viaLinkOrPropLocal
      const viaIri = `${ns}${cond.viaLinkOrPropLocal}`
      const distinctByGroupKey = new Map<string, Set<string>>()
      for (const t of triples) {
        if (
          t.subject.kind !== 'iri' ||
          t.predicate.kind !== 'iri' ||
          t.predicate.value !== viaIri
        ) {
          continue
        }
        const gVal = t.object.kind === 'literal' ? t.object.value : t.object.value
        let set = distinctByGroupKey.get(gVal)
        if (!set) {
          set = new Set()
          distinctByGroupKey.set(gVal, set)
        }
        set.add(t.subject.value)
      }
      for (const st of states) {
        const gVal = st.bindings[cond.groupKeyVar]
        if (!gVal) continue
        const set = distinctByGroupKey.get(gVal)
        if (set && set.size >= cond.minDistinct) {
          nextStates.push({
            bindings: st.bindings,
            premises: [
              ...st.premises,
              {
                subject: gVal,
                predicate: `共享关联实体数 >= ${cond.minDistinct}`,
                object: `${set.size} 个`,
              },
            ],
          })
        }
      }
    }
    states = nextStates
  }

  return states
}

export function runCwaShaclValidation(
  allTriples: readonly RdfTriple[],
  shapes: readonly ShaclShapeSpec[],
  nsUri: string,
  instanceRowIndex: Readonly<Record<string, SourceRowRef>> = {},
): ShaclValidationOutput {
  const violations: ShaclViolation[] = []
  const instancesByClass = new Map<string, Set<string>>()
  const propsBySubject = new Map<string, RdfTriple[]>()

  for (const t of allTriples) {
    if (t.subject.kind !== 'iri' || t.predicate.kind !== 'iri') continue
    const list = propsBySubject.get(t.subject.value)
    if (list) list.push(t)
    else propsBySubject.set(t.subject.value, [t])

    if (t.predicate.value === RDF_TYPE && t.object.kind === 'iri') {
      let set = instancesByClass.get(t.object.value)
      if (!set) {
        set = new Set()
        instancesByClass.set(t.object.value, set)
      }
      set.add(t.subject.value)
    }
  }

  for (const shape of shapes) {
    const classIri = `${nsUri}${shape.targetClassLocal}`
    const focusNodes = instancesByClass.get(classIri) ?? new Set<string>()

    for (const focusIri of focusNodes) {
      const subjectTriples = propsBySubject.get(focusIri) ?? []
      const rowRef = instanceRowIndex[focusIri]

      for (const c of shape.constraints) {
        const pathIri = `${nsUri}${c.pathLocal}`
        const values = subjectTriples.filter(
          (t) => t.predicate.kind === 'iri' && t.predicate.value === pathIri,
        )
        const nonEmptyValues = values.filter(
          (t) => t.object.kind !== 'literal' || t.object.value.trim() !== '',
        )

        if (c.minCount !== undefined && nonEmptyValues.length < c.minCount) {
          violations.push({
            id: `${shape.id}:${focusIri}:${c.pathLocal}:minCount`,
            focusNodeIri: focusIri,
            focusClassLocal: shape.targetClassLocal,
            pathLocal: c.pathLocal,
            constraintKind: 'sh:minCount',
            actualValue: `仅 ${nonEmptyValues.length} 项（要求至少 ${c.minCount} 项）`,
            message: c.message,
            sourceRowRef: rowRef,
          })
        }

        if (c.maxCount !== undefined && nonEmptyValues.length > c.maxCount) {
          violations.push({
            id: `${shape.id}:${focusIri}:${c.pathLocal}:maxCount`,
            focusNodeIri: focusIri,
            focusClassLocal: shape.targetClassLocal,
            pathLocal: c.pathLocal,
            constraintKind: 'sh:maxCount',
            actualValue: `${nonEmptyValues.length} 项（上限 ${c.maxCount} 项）`,
            message: c.message,
            sourceRowRef: rowRef,
          })
        }

        for (const v of nonEmptyValues) {
          if (c.targetClassLocal && v.object.kind === 'iri') {
            const targetTypes = instancesByClass.get(`${nsUri}${c.targetClassLocal}`)
            if (!targetTypes || !targetTypes.has(v.object.value)) {
              violations.push({
                id: `${shape.id}:${focusIri}:${c.pathLocal}:class:${v.object.value}`,
                focusNodeIri: focusIri,
                focusClassLocal: shape.targetClassLocal,
                pathLocal: c.pathLocal,
                constraintKind: 'sh:class',
                actualValue: summarizeTerm(v.object, nsUri),
                message: c.message,
                sourceRowRef: v.sourceRowRef ?? rowRef,
              })
            }
          }

          if (v.object.kind === 'literal') {
            const val = v.object.value
            if (c.datatype === 'decimal' || c.datatype === 'integer') {
              const num = Number(val)
              const validFormat =
                c.datatype === 'integer'
                  ? /^-?\d+$/.test(val.trim())
                  : /^-?\d+(?:\.\d+)?$/.test(val.trim())
              if (!validFormat || !Number.isFinite(num)) {
                violations.push({
                  id: `${shape.id}:${focusIri}:${c.pathLocal}:datatype`,
                  focusNodeIri: focusIri,
                  focusClassLocal: shape.targetClassLocal,
                  pathLocal: c.pathLocal,
                  constraintKind: 'sh:datatype',
                  actualValue: val,
                  message: c.message,
                  sourceRowRef: v.sourceRowRef ?? rowRef,
                })
                continue
              }
              if (c.minInclusive !== undefined && num < c.minInclusive) {
                violations.push({
                  id: `${shape.id}:${focusIri}:${c.pathLocal}:minInclusive`,
                  focusNodeIri: focusIri,
                  focusClassLocal: shape.targetClassLocal,
                  pathLocal: c.pathLocal,
                  constraintKind: 'sh:minInclusive',
                  actualValue: val,
                  message: c.message,
                  sourceRowRef: v.sourceRowRef ?? rowRef,
                })
              }
              if (c.maxInclusive !== undefined && num > c.maxInclusive) {
                violations.push({
                  id: `${shape.id}:${focusIri}:${c.pathLocal}:maxInclusive`,
                  focusNodeIri: focusIri,
                  focusClassLocal: shape.targetClassLocal,
                  pathLocal: c.pathLocal,
                  constraintKind: 'sh:maxInclusive',
                  actualValue: val,
                  message: c.message,
                  sourceRowRef: v.sourceRowRef ?? rowRef,
                })
              }
            }

            if (c.inValues && c.inValues.length > 0 && !c.inValues.includes(val)) {
              violations.push({
                id: `${shape.id}:${focusIri}:${c.pathLocal}:in`,
                focusNodeIri: focusIri,
                focusClassLocal: shape.targetClassLocal,
                pathLocal: c.pathLocal,
                constraintKind: 'sh:in',
                actualValue: val,
                message: c.message,
                sourceRowRef: v.sourceRowRef ?? rowRef,
              })
            }

            if (c.pattern) {
              try {
                const re = new RegExp(c.pattern)
                if (!re.test(val)) {
                  violations.push({
                    id: `${shape.id}:${focusIri}:${c.pathLocal}:pattern`,
                    focusNodeIri: focusIri,
                    focusClassLocal: shape.targetClassLocal,
                    pathLocal: c.pathLocal,
                    constraintKind: 'sh:pattern',
                    actualValue: val,
                    message: c.message,
                    sourceRowRef: v.sourceRowRef ?? rowRef,
                  })
                }
              } catch {
                // Ignore invalid regex patterns safely
              }
            }
          }
        }
      }
    }
  }

  return {
    conforms: violations.length === 0,
    violations,
  }
}
