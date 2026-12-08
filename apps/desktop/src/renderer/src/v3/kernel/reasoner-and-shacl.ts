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
  normalizeNamespaceUri,
  parseKnownXsdDatatype,
  parseTurtleToTriples,
  resolveTermIri,
  sanitizeLocalIdentifier,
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

export const MAX_REASONING_ROUNDS = 12
export const MAX_INFERRED_TRIPLES = 10_000
export const MAX_RULE_BINDING_STATES = 5_000
const MAX_REGEX_PATTERN_LENGTH = 256
const MAX_REGEX_INPUT_LENGTH = 4096

const SUPPORTED_SHACL_PREDICATES = new Set([
  `${SHACL_NS}path`,
  `${SHACL_NS}minCount`,
  `${SHACL_NS}maxCount`,
  `${SHACL_NS}datatype`,
  `${SHACL_NS}class`,
  `${SHACL_NS}minInclusive`,
  `${SHACL_NS}maxInclusive`,
  `${SHACL_NS}pattern`,
  `${SHACL_NS}message`,
  `${SHACL_NS}in`,
  `${SHACL_NS}name`,
  `${SHACL_NS}description`,
  `${SHACL_NS}severity`,
  `${SHACL_NS}nodeKind`,
])

function parseStrictFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
    return null
  }
  const num = Number(trimmed)
  if (!Number.isFinite(num)) return null
  return Object.is(num, -0) ? 0 : num
}

function isValidXsdDateTime(raw: string): boolean {
  const m =
    /^(-?\d{4,})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|([+-])(\d{2}):(\d{2}))?$/.exec(
      raw.trim(),
    )
  if (!m) return false
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const hour = Number(m[4])
  const minute = Number(m[5])
  const second = Number(m[6])
  if (year === 0 || month < 1 || month > 12 || day < 1) return false
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const maxDays = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!
  if (day > maxDays) return false
  if (hour === 24) {
    if (minute !== 0 || second !== 0 || (m[7] && Number(m[7]) !== 0)) return false
  } else if (hour > 23 || minute > 59 || second > 59) {
    return false
  }
  if (m[8] && m[8] !== 'Z') {
    const tzH = Number(m[10])
    const tzM = Number(m[11])
    if (tzH > 14 || tzM > 59 || (tzH === 14 && tzM !== 0)) return false
  }
  return true
}

export function isSafeShaclRegex(pattern: string): boolean {
  if (!pattern || pattern.length > MAX_REGEX_PATTERN_LENGTH) {
    return false
  }

  // Reject nested quantifiers, quantified alternation groups, and stacked quantifiers (ReDoS risks)
  const groupStack: { hasInnerQuantifierOrAlt: boolean }[] = []
  let inCharClass = false
  let prevWasQuantifier = false

  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i]!
    if (ch === '\\') {
      const next = pattern[i + 1]
      if (next !== undefined && /[1-9]/.test(next)) {
        const afterRef = pattern[i + 2]
        if (afterRef && /[*+?{]/.test(afterRef)) return false
      }
      prevWasQuantifier = false
      i += 1
      continue
    }
    if (inCharClass) {
      if (ch === ']') inCharClass = false
      continue
    }
    if (ch === '[') {
      inCharClass = true
      prevWasQuantifier = false
      continue
    }
    if (ch === '(') {
      groupStack.push({ hasInnerQuantifierOrAlt: false })
      prevWasQuantifier = false
      continue
    }
    if (ch === ')') {
      const popped = groupStack.pop()
      const next = pattern[i + 1]
      const isQuantifiedGroup = next === '*' || next === '+' || next === '{'
      if (popped?.hasInnerQuantifierOrAlt && isQuantifiedGroup) {
        return false
      }
      if (
        popped &&
        groupStack.length > 0 &&
        (popped.hasInnerQuantifierOrAlt || isQuantifiedGroup)
      ) {
        groupStack[groupStack.length - 1]!.hasInnerQuantifierOrAlt = true
      }
      prevWasQuantifier = false
      continue
    }
    if (ch === '|') {
      if (groupStack.length > 0) {
        groupStack[groupStack.length - 1]!.hasInnerQuantifierOrAlt = true
      }
      prevWasQuantifier = false
      continue
    }
    if (ch === '*' || ch === '+' || ch === '?') {
      if (prevWasQuantifier && ch !== '?') {
        return false
      }
      if (groupStack.length > 0 && ch !== '?') {
        groupStack[groupStack.length - 1]!.hasInnerQuantifierOrAlt = true
      }
      prevWasQuantifier = true
      continue
    }
    if (ch === '{') {
      const braceMatch = /^\{\d+(?:,\d*)?\}/.exec(pattern.slice(i))
      if (braceMatch) {
        if (prevWasQuantifier) return false
        if (groupStack.length > 0) {
          groupStack[groupStack.length - 1]!.hasInnerQuantifierOrAlt = true
        }
        prevWasQuantifier = true
        i += braceMatch[0].length - 1
        continue
      }
    }
    prevWasQuantifier = false
  }

  try {
    new RegExp(pattern)
    return true
  } catch {
    return false
  }
}

const REGEX_CACHE = new Map<string, RegExp | null>()

function getSafeCompiledRegex(pattern: string): RegExp | null {
  if (REGEX_CACHE.has(pattern)) {
    return REGEX_CACHE.get(pattern) ?? null
  }
  if (!isSafeShaclRegex(pattern)) {
    if (REGEX_CACHE.size < 512) REGEX_CACHE.set(pattern, null)
    return null
  }
  try {
    const re = new RegExp(pattern)
    if (REGEX_CACHE.size < 512) REGEX_CACHE.set(pattern, re)
    return re
  } catch {
    if (REGEX_CACHE.size < 512) REGEX_CACHE.set(pattern, null)
    return null
  }
}

export function serializeShaclToTurtle(
  shapes: readonly ShaclShapeSpec[],
  prefix: string,
  nsUri: string,
): string {
  const safePrefix = sanitizeLocalIdentifier(prefix, 'biz')
  const safeNsUri = normalizeNamespaceUri(nsUri, 'urn:ontolearn:v3:biz#')
  const lines: string[] = [
    `@prefix ${safePrefix}: <${safeNsUri}> .`,
    `@prefix sh: <${SHACL_NS}> .`,
    `@prefix xsd: <${XSD_NS}> .`,
    `@prefix rdf: <${RDF_NS}> .`,
    '',
  ]

  for (const shape of shapes) {
    const shapeId = sanitizeLocalIdentifier(shape.id, 'Shape')
    const targetClassLocal = sanitizeLocalIdentifier(shape.targetClassLocal, 'Entity')
    const blocks: string[] = [`a sh:NodeShape`, `sh:targetClass ${safePrefix}:${targetClassLocal}`]
    for (const c of shape.constraints) {
      const pathLocal = sanitizeLocalIdentifier(c.pathLocal, 'prop')
      const inner: string[] = [`sh:path ${safePrefix}:${pathLocal}`]
      if (c.minCount !== undefined) inner.push(`sh:minCount ${c.minCount}`)
      if (c.maxCount !== undefined) inner.push(`sh:maxCount ${c.maxCount}`)
      if (c.unsupportedDatatypeIri) {
        inner.push(`sh:datatype <${c.unsupportedDatatypeIri}>`)
      } else if (c.datatype !== undefined) {
        inner.push(`sh:datatype xsd:${c.datatype}`)
      }
      if (c.targetClassLocal !== undefined) {
        inner.push(
          `sh:class ${safePrefix}:${sanitizeLocalIdentifier(c.targetClassLocal, 'Entity')}`,
        )
      }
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
    lines.push(`${safePrefix}:${shapeId} ${blocks.join(' ;\n  ')} .`, '')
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
  const domainNs = normalizeNamespaceUri(
    Object.entries(parsed.prefixes).find(([k]) => !standardKeys.has(k))?.[1] ?? nsUriFallback,
  )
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
    const visited = new Set<string>()
    let cur: RdfTerm = head
    let guard = 0
    while (guard < 64) {
      guard += 1
      if (cur.kind === 'iri' && cur.value === `${RDF_NS}nil`) break
      const key = cur.kind === 'bnode' ? `_:${cur.value}` : cur.value
      if (visited.has(key)) break
      visited.add(key)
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
      for (let idx = 0; idx < propRows.length; idx += 1) {
        const pr = propRows[idx]!
        const bKey = pr.object.kind === 'bnode' ? `_:${pr.object.value}` : pr.object.value
        const innerRows = bySubject.get(bKey) ?? []
        const pathRow = innerRows.find(
          (r) => r.predicate.kind === 'iri' && r.predicate.value === `${SHACL_NS}path`,
        )
        if (!pathRow || pathRow.object.kind !== 'iri') continue
        const constraint: ShaclPropertyConstraint = {
          id: `${shapeId}_p${idx + 1}`,
          pathLocal: localOf(pathRow.object.value),
          message: '违反 SHACL 形状约束',
        }
        for (const r of innerRows) {
          if (r.predicate.kind !== 'iri') continue
          const pred = r.predicate.value
          if (!SUPPORTED_SHACL_PREDICATES.has(pred)) {
            return {
              ok: false,
              line: 1,
              message: `暂不支持的 SHACL 约束谓词：${localOf(pred)}`,
            }
          }
          if (pred === `${SHACL_NS}minCount` && r.object.kind === 'literal') {
            const n = parseStrictFiniteNumber(r.object.value)
            if (n !== null) constraint.minCount = n
          } else if (pred === `${SHACL_NS}maxCount` && r.object.kind === 'literal') {
            const n = parseStrictFiniteNumber(r.object.value)
            if (n !== null) constraint.maxCount = n
          } else if (pred === `${SHACL_NS}datatype` && r.object.kind === 'iri') {
            const known = parseKnownXsdDatatype(r.object.value)
            if (known) constraint.datatype = known
            else constraint.unsupportedDatatypeIri = r.object.value
          } else if (pred === `${SHACL_NS}class` && r.object.kind === 'iri') {
            constraint.targetClassLocal = localOf(r.object.value)
          } else if (pred === `${SHACL_NS}minInclusive` && r.object.kind === 'literal') {
            const n = parseStrictFiniteNumber(r.object.value)
            if (n !== null) constraint.minInclusive = n
          } else if (pred === `${SHACL_NS}maxInclusive` && r.object.kind === 'literal') {
            const n = parseStrictFiniteNumber(r.object.value)
            if (n !== null) constraint.maxInclusive = n
          } else if (pred === `${SHACL_NS}pattern` && r.object.kind === 'literal') {
            constraint.pattern = r.object.value
          } else if (pred === `${SHACL_NS}message` && r.object.kind === 'literal') {
            constraint.message = r.object.value
          } else if (pred === `${SHACL_NS}in`) {
            constraint.inValues = readRdfList(r.object)
          }
        }
        constraints.push(constraint)
      }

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
  const ns = normalizeNamespaceUri(blueprint.namespaceUri)
  const ontologyIri = resolveTermIri(ns, 'Ontology')
  const graph = new Map<string, RdfTriple>()
  const baseKeys = new Set<string>()
  for (const t of baseTriples) {
    const k = tripleKey(t)
    graph.set(k, t)
    baseKeys.add(k)
  }

  let inferredCount = 0
  let tripleCapReached = false
  let bindingCapReached = false

  const addInferred = (
    subject: RdfTerm,
    predicate: RdfTerm,
    object: RdfTerm,
    proof: InferenceProof,
  ): boolean => {
    if (tripleCapReached || inferredCount >= MAX_INFERRED_TRIPLES) {
      tripleCapReached = true
      return false
    }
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
    inferredCount += 1
    return true
  }

  let rounds = 0
  let changed = true
  while (changed && !tripleCapReached && rounds < MAX_REASONING_ROUNDS) {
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
        if (t.subject.value !== t.object.value) {
          subClassPairs.push([t.subject.value, t.object.value])
        }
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
        if (t.subject.value !== t.object.value) {
          inversePairs.push([t.subject.value, t.object.value])
          inversePairs.push([t.object.value, t.subject.value])
        }
      }
    }

    // 1. RDFS subClassOf inheritance + domain/range + OWL property axioms
    for (const t of snapshot) {
      if (tripleCapReached) break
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
      if (propDomains && t.subject.value !== ontologyIri) {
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

    // OWL TransitiveProperty closure (bounded & cycle-safe)
    for (const tp of transitiveProps) {
      if (tripleCapReached) break
      const edges = snapshot.filter(
        (t) =>
          t.subject.kind === 'iri' &&
          t.predicate.kind === 'iri' &&
          t.predicate.value === tp &&
          t.object.kind === 'iri',
      )
      for (const e1 of edges) {
        if (tripleCapReached) break
        for (const e2 of edges) {
          if (tripleCapReached) break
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
      if (tripleCapReached) break
      if (!rule.enabled) continue
      const evaluated = evaluateRuleConditions(rule.conditions, snapshot, ns)
      if (evaluated.bindingCapped) {
        bindingCapReached = true
      }
      for (const { bindings, premises } of evaluated.states) {
        if (tripleCapReached) break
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
              { kind: 'iri', value: resolveTermIri(ns, rule.conclusion.classLocal, 'Class') },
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
              { kind: 'iri', value: resolveTermIri(ns, rule.conclusion.propertyLocal, 'prop') },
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
              {
                kind: 'iri',
                value: resolveTermIri(ns, rule.conclusion.objectPropertyLocal, 'rel'),
              },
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

  const roundCapReached = rounds >= MAX_REASONING_ROUNDS && changed
  const truncated = tripleCapReached || bindingCapReached || roundCapReached
  const truncationReason = tripleCapReached
    ? `推理生成三元组数量达到安全上限（${MAX_INFERRED_TRIPLES}），结果已截断`
    : bindingCapReached
      ? `规则中间绑定状态数达到安全上限（${MAX_RULE_BINDING_STATES}），结果已截断`
      : roundCapReached
        ? `推理迭代轮数达到安全上限（${MAX_REASONING_ROUNDS}），尚未收敛至不动点`
        : undefined

  const allTriples = [...graph.values()]
  const inferredTriples = allTriples.filter((t) => !baseKeys.has(tripleKey(t)))
  return {
    inferredTriples,
    allTriples,
    rounds,
    truncated,
    ...(truncationReason ? { truncationReason } : {}),
  }
}

type BindingState = {
  bindings: Record<string, string>
  premises: { subject: string; predicate: string; object: string }[]
}

function compareScalar(actual: string, op: string, target: string): boolean {
  if (op === 'empty') return actual.trim() === ''
  if (op === 'nonEmpty') return actual.trim() !== ''

  const nActual = parseStrictFiniteNumber(actual)
  const nTarget = parseStrictFiniteNumber(target)
  const bothNum = nActual !== null && nTarget !== null

  if (op === 'gt' || op === 'ge' || op === 'lt' || op === 'le') {
    // Fail-safe: never coerce "", "NaN", "Infinity", or "abc" to 0 or compare lexicographically
    if (!bothNum) return false
    if (op === 'gt') return nActual > nTarget
    if (op === 'ge') return nActual >= nTarget
    if (op === 'lt') return nActual < nTarget
    return nActual <= nTarget
  }

  switch (op) {
    case 'eq':
      return bothNum ? nActual === nTarget : actual === target
    case 'ne':
      return bothNum ? nActual !== nTarget : actual !== target
    default:
      return false
  }
}

function evaluateRuleConditions(
  conditions: readonly RuleCondition[],
  triples: readonly RdfTriple[],
  ns: string,
): { states: BindingState[]; bindingCapped: boolean } {
  let states: BindingState[] = [
    { bindings: Object.create(null) as Record<string, string>, premises: [] },
  ]
  let bindingCapped = false

  for (const cond of conditions) {
    const nextStates: BindingState[] = []
    const pushState = (st: BindingState) => {
      if (nextStates.length < MAX_RULE_BINDING_STATES) {
        nextStates.push(st)
      } else {
        bindingCapped = true
      }
    }

    if (cond.kind === 'type') {
      const targetClass = resolveTermIri(ns, cond.classLocal, 'Class')
      for (const st of states) {
        const bound = Object.hasOwn(st.bindings, cond.varName)
          ? st.bindings[cond.varName]
          : undefined
        for (const t of triples) {
          if (nextStates.length >= MAX_RULE_BINDING_STATES) {
            bindingCapped = true
            break
          }
          if (
            t.subject.kind === 'iri' &&
            t.predicate.kind === 'iri' &&
            t.predicate.value === RDF_TYPE &&
            t.object.kind === 'iri' &&
            t.object.value === targetClass
          ) {
            if (!bound || bound === t.subject.value) {
              const nb = Object.assign(Object.create(null), st.bindings, {
                [cond.varName]: t.subject.value,
              })
              pushState({
                bindings: nb,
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
      const predIri = resolveTermIri(ns, cond.propertyLocal, 'rel')
      for (const st of states) {
        const boundS = Object.hasOwn(st.bindings, cond.subjectVar)
          ? st.bindings[cond.subjectVar]
          : undefined
        const boundO = Object.hasOwn(st.bindings, cond.objectVar)
          ? st.bindings[cond.objectVar]
          : undefined
        for (const t of triples) {
          if (nextStates.length >= MAX_RULE_BINDING_STATES) {
            bindingCapped = true
            break
          }
          if (
            t.subject.kind === 'iri' &&
            t.predicate.kind === 'iri' &&
            t.predicate.value === predIri &&
            t.object.kind === 'iri'
          ) {
            if (boundS && boundS !== t.subject.value) continue
            if (boundO && boundO !== t.object.value) continue
            const nb = Object.assign(Object.create(null), st.bindings, {
              [cond.subjectVar]: t.subject.value,
              [cond.objectVar]: t.object.value,
            })
            pushState({
              bindings: nb,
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
      const predIri = resolveTermIri(ns, cond.propertyLocal, 'prop')
      for (const st of states) {
        const boundS = Object.hasOwn(st.bindings, cond.subjectVar)
          ? st.bindings[cond.subjectVar]
          : undefined
        const boundV = Object.hasOwn(st.bindings, cond.valueVar)
          ? st.bindings[cond.valueVar]
          : undefined
        for (const t of triples) {
          if (nextStates.length >= MAX_RULE_BINDING_STATES) {
            bindingCapped = true
            break
          }
          if (
            t.subject.kind === 'iri' &&
            t.predicate.kind === 'iri' &&
            t.predicate.value === predIri &&
            t.object.kind === 'literal'
          ) {
            if (boundS && boundS !== t.subject.value) continue
            if (boundV && boundV !== t.object.value) continue
            const nb = Object.assign(Object.create(null), st.bindings, {
              [cond.subjectVar]: t.subject.value,
              [cond.valueVar]: t.object.value,
            })
            pushState({
              bindings: nb,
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
        const actual = Object.hasOwn(st.bindings, cond.varName)
          ? st.bindings[cond.varName]
          : undefined
        if (actual === undefined) {
          if (cond.op === 'empty') pushState(st)
          continue
        }
        if (compareScalar(actual, cond.op, cond.value ?? '')) {
          pushState(st)
        }
      }
    } else if (cond.kind === 'compareVars') {
      for (const st of states) {
        const left = Object.hasOwn(st.bindings, cond.leftVar)
          ? st.bindings[cond.leftVar]
          : undefined
        const right = Object.hasOwn(st.bindings, cond.rightVar)
          ? st.bindings[cond.rightVar]
          : undefined
        if (left === undefined || right === undefined) continue
        if (cond.op === 'eq' ? left === right : left !== right) {
          pushState(st)
        }
      }
    } else if (cond.kind === 'groupCountDistinct') {
      // Group across matched states by groupKeyVar and count distinct distinctVar values
      const hasBoundDistinctVar = states.some(
        (st) => Object.hasOwn(st.bindings, cond.distinctVar) && st.bindings[cond.distinctVar],
      )
      if (hasBoundDistinctVar) {
        const distinctByGroupKey = new Map<string, Set<string>>()
        for (const st of states) {
          const gVal = Object.hasOwn(st.bindings, cond.groupKeyVar)
            ? st.bindings[cond.groupKeyVar]
            : undefined
          const dVal = Object.hasOwn(st.bindings, cond.distinctVar)
            ? st.bindings[cond.distinctVar]
            : undefined
          if (!gVal || !dVal) continue
          let set = distinctByGroupKey.get(gVal)
          if (!set) {
            set = new Set()
            distinctByGroupKey.set(gVal, set)
          }
          set.add(dVal)
        }
        for (const st of states) {
          const gVal = Object.hasOwn(st.bindings, cond.groupKeyVar)
            ? st.bindings[cond.groupKeyVar]
            : undefined
          if (!gVal) continue
          const set = distinctByGroupKey.get(gVal)
          if (set && set.size >= cond.minDistinct) {
            pushState({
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
      } else {
        const viaIri = resolveTermIri(ns, cond.viaLinkOrPropLocal, 'prop')
        const distinctByGroupKey = new Map<string, Set<string>>()
        for (const t of triples) {
          if (
            t.subject.kind !== 'iri' ||
            t.predicate.kind !== 'iri' ||
            t.predicate.value !== viaIri
          ) {
            continue
          }
          const gVal = t.object.value
          let set = distinctByGroupKey.get(gVal)
          if (!set) {
            set = new Set()
            distinctByGroupKey.set(gVal, set)
          }
          set.add(t.subject.value)
        }
        for (const st of states) {
          const gVal = Object.hasOwn(st.bindings, cond.groupKeyVar)
            ? st.bindings[cond.groupKeyVar]
            : undefined
          if (!gVal) continue
          const set = distinctByGroupKey.get(gVal)
          if (set && set.size >= cond.minDistinct) {
            pushState({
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
    }
    states = nextStates
  }

  return { states, bindingCapped }
}

export function runCwaShaclValidation(
  allTriples: readonly RdfTriple[],
  shapes: readonly ShaclShapeSpec[],
  nsUri: string,
  instanceRowIndex: Readonly<Record<string, SourceRowRef>> = {},
  options?: { excludeInferredFromClassCheck?: boolean },
): ShaclValidationOutput {
  const ns = normalizeNamespaceUri(nsUri)
  const excludeInferredFromClassCheck = options?.excludeInferredFromClassCheck ?? true
  const violations: ShaclViolation[] = []
  const instancesByClass = new Map<string, Set<string>>()
  const assertedInstancesByClass = new Map<string, Set<string>>()
  const schemaSubClasses = new Map<string, Set<string>>()
  const propsBySubject = new Map<string, RdfTriple[]>()

  for (const t of allTriples) {
    if (t.subject.kind !== 'iri' || t.predicate.kind !== 'iri') continue
    const list = propsBySubject.get(t.subject.value)
    if (list) list.push(t)
    else propsBySubject.set(t.subject.value, [t])

    if (
      t.predicate.value === RDFS_SUBCLASS_OF &&
      t.object.kind === 'iri' &&
      t.origin === 'schema'
    ) {
      let supSet = schemaSubClasses.get(t.subject.value)
      if (!supSet) {
        supSet = new Set()
        schemaSubClasses.set(t.subject.value, supSet)
      }
      supSet.add(t.object.value)
    }

    if (t.predicate.value === RDF_TYPE && t.object.kind === 'iri') {
      let set = instancesByClass.get(t.object.value)
      if (!set) {
        set = new Set()
        instancesByClass.set(t.object.value, set)
      }
      set.add(t.subject.value)

      if (t.origin !== 'inferred') {
        let assertedSet = assertedInstancesByClass.get(t.object.value)
        if (!assertedSet) {
          assertedSet = new Set()
          assertedInstancesByClass.set(t.object.value, assertedSet)
        }
        assertedSet.add(t.subject.value)
      }
    }
  }

  // Propagate asserted rdf:type along schema rdfs:subClassOf ONLY (never rdfs:range / rdfs:domain)
  if (schemaSubClasses.size > 0) {
    for (const [subCls, instances] of [...assertedInstancesByClass.entries()]) {
      const queue = [...(schemaSubClasses.get(subCls) ?? [])]
      const visited = new Set<string>([subCls])
      while (queue.length > 0) {
        const sup = queue.pop()!
        if (visited.has(sup)) continue
        visited.add(sup)
        let supInst = assertedInstancesByClass.get(sup)
        if (!supInst) {
          supInst = new Set()
          assertedInstancesByClass.set(sup, supInst)
        }
        for (const inst of instances) supInst.add(inst)
        for (const nextSup of schemaSubClasses.get(sup) ?? []) {
          if (!visited.has(nextSup)) queue.push(nextSup)
        }
      }
    }
  }

  for (const shape of shapes) {
    const classIri = resolveTermIri(ns, shape.targetClassLocal, 'Entity')
    const focusNodes = instancesByClass.get(classIri) ?? new Set<string>()

    for (const focusIri of focusNodes) {
      const subjectTriples = propsBySubject.get(focusIri) ?? []
      const fallbackRowRef =
        subjectTriples.find(
          (t) =>
            t.sourceRowRef &&
            t.predicate.kind === 'iri' &&
            t.predicate.value === RDF_TYPE &&
            t.object.kind === 'iri' &&
            t.object.value === classIri,
        )?.sourceRowRef ??
        subjectTriples.find((t) => t.sourceRowRef)?.sourceRowRef ??
        (Object.hasOwn(instanceRowIndex, focusIri) ? instanceRowIndex[focusIri] : undefined)

      for (const c of shape.constraints) {
        const pathIri = resolveTermIri(ns, c.pathLocal, 'prop')
        const values = subjectTriples.filter(
          (t) => t.predicate.kind === 'iri' && t.predicate.value === pathIri,
        )
        const constraintRowRef = values.find((t) => t.sourceRowRef)?.sourceRowRef ?? fallbackRowRef

        if (c.minCount !== undefined && values.length < c.minCount) {
          violations.push({
            id: `${shape.id}:${focusIri}:${c.pathLocal}:minCount`,
            focusNodeIri: focusIri,
            focusClassLocal: shape.targetClassLocal,
            pathLocal: c.pathLocal,
            constraintKind: 'sh:minCount',
            actualValue: `仅 ${values.length} 项（要求至少 ${c.minCount} 项）`,
            message: c.message,
            sourceRowRef: constraintRowRef,
          })
        }

        if (c.maxCount !== undefined && values.length > c.maxCount) {
          violations.push({
            id: `${shape.id}:${focusIri}:${c.pathLocal}:maxCount`,
            focusNodeIri: focusIri,
            focusClassLocal: shape.targetClassLocal,
            pathLocal: c.pathLocal,
            constraintKind: 'sh:maxCount',
            actualValue: `${values.length} 项（上限 ${c.maxCount} 项）`,
            message: c.message,
            sourceRowRef: constraintRowRef,
          })
        }

        for (const v of values) {
          const itemRowRef = v.sourceRowRef ?? constraintRowRef

          if (c.targetClassLocal) {
            if (v.object.kind !== 'iri') {
              violations.push({
                id: `${shape.id}:${focusIri}:${c.pathLocal}:class:${v.object.value}`,
                focusNodeIri: focusIri,
                focusClassLocal: shape.targetClassLocal,
                pathLocal: c.pathLocal,
                constraintKind: 'sh:class',
                actualValue: summarizeTerm(v.object, ns),
                message: c.message,
                sourceRowRef: itemRowRef,
              })
            } else {
              const targetClassIri = resolveTermIri(ns, c.targetClassLocal, 'Entity')
              const classMap = excludeInferredFromClassCheck
                ? assertedInstancesByClass
                : instancesByClass
              const targetTypes = classMap.get(targetClassIri)
              if (!targetTypes || !targetTypes.has(v.object.value)) {
                violations.push({
                  id: `${shape.id}:${focusIri}:${c.pathLocal}:class:${v.object.value}`,
                  focusNodeIri: focusIri,
                  focusClassLocal: shape.targetClassLocal,
                  pathLocal: c.pathLocal,
                  constraintKind: 'sh:class',
                  actualValue: summarizeTerm(v.object, ns),
                  message: c.message,
                  sourceRowRef: itemRowRef,
                })
              }
            }
          }

          if (v.object.kind === 'literal') {
            const val = v.object.value
            let datatypeFailed = false

            if (c.unsupportedDatatypeIri) {
              datatypeFailed = true
              violations.push({
                id: `${shape.id}:${focusIri}:${c.pathLocal}:datatype`,
                focusNodeIri: focusIri,
                focusClassLocal: shape.targetClassLocal,
                pathLocal: c.pathLocal,
                constraintKind: 'sh:datatype',
                actualValue: `${val} (未知数据类型 ${c.unsupportedDatatypeIri})`,
                message: c.message,
                sourceRowRef: itemRowRef,
              })
            } else if (c.datatype === 'decimal' || c.datatype === 'integer') {
              const trimmed = val.trim()
              const validFormat =
                c.datatype === 'integer'
                  ? /^[+-]?\d+$/.test(trimmed)
                  : /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed)
              const num = parseStrictFiniteNumber(trimmed)
              if (!validFormat || num === null) {
                datatypeFailed = true
                violations.push({
                  id: `${shape.id}:${focusIri}:${c.pathLocal}:datatype`,
                  focusNodeIri: focusIri,
                  focusClassLocal: shape.targetClassLocal,
                  pathLocal: c.pathLocal,
                  constraintKind: 'sh:datatype',
                  actualValue: val,
                  message: c.message,
                  sourceRowRef: itemRowRef,
                })
              }
            } else if (c.datatype === 'boolean') {
              if (!/^(?:true|false|1|0)$/.test(val.trim())) {
                datatypeFailed = true
                violations.push({
                  id: `${shape.id}:${focusIri}:${c.pathLocal}:datatype`,
                  focusNodeIri: focusIri,
                  focusClassLocal: shape.targetClassLocal,
                  pathLocal: c.pathLocal,
                  constraintKind: 'sh:datatype',
                  actualValue: val,
                  message: c.message,
                  sourceRowRef: itemRowRef,
                })
              }
            } else if (c.datatype === 'dateTime') {
              if (!isValidXsdDateTime(val)) {
                datatypeFailed = true
                violations.push({
                  id: `${shape.id}:${focusIri}:${c.pathLocal}:datatype`,
                  focusNodeIri: focusIri,
                  focusClassLocal: shape.targetClassLocal,
                  pathLocal: c.pathLocal,
                  constraintKind: 'sh:datatype',
                  actualValue: val,
                  message: c.message,
                  sourceRowRef: itemRowRef,
                })
              }
            }

            if (!datatypeFailed && (c.minInclusive !== undefined || c.maxInclusive !== undefined)) {
              const num = parseStrictFiniteNumber(val)
              if (num === null) {
                violations.push({
                  id: `${shape.id}:${focusIri}:${c.pathLocal}:numericRange`,
                  focusNodeIri: focusIri,
                  focusClassLocal: shape.targetClassLocal,
                  pathLocal: c.pathLocal,
                  constraintKind:
                    c.minInclusive !== undefined ? 'sh:minInclusive' : 'sh:maxInclusive',
                  actualValue: val,
                  message: c.message,
                  sourceRowRef: itemRowRef,
                })
              } else {
                if (c.minInclusive !== undefined && num < c.minInclusive) {
                  violations.push({
                    id: `${shape.id}:${focusIri}:${c.pathLocal}:minInclusive`,
                    focusNodeIri: focusIri,
                    focusClassLocal: shape.targetClassLocal,
                    pathLocal: c.pathLocal,
                    constraintKind: 'sh:minInclusive',
                    actualValue: val,
                    message: c.message,
                    sourceRowRef: itemRowRef,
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
                    sourceRowRef: itemRowRef,
                  })
                }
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
                sourceRowRef: itemRowRef,
              })
            }

            if (c.pattern) {
              const compiled = getSafeCompiledRegex(c.pattern)
              if (!compiled || val.length > MAX_REGEX_INPUT_LENGTH) {
                violations.push({
                  id: `${shape.id}:${focusIri}:${c.pathLocal}:pattern`,
                  focusNodeIri: focusIri,
                  focusClassLocal: shape.targetClassLocal,
                  pathLocal: c.pathLocal,
                  constraintKind: 'sh:pattern',
                  actualValue:
                    val.length > MAX_REGEX_INPUT_LENGTH ? `<长度 ${val.length} 超出安全上限>` : val,
                  message: `${c.message}（正则不安全、语法无效或输入超限）`,
                  sourceRowRef: itemRowRef,
                })
              } else if (!compiled.test(val)) {
                violations.push({
                  id: `${shape.id}:${focusIri}:${c.pathLocal}:pattern`,
                  focusNodeIri: focusIri,
                  focusClassLocal: shape.targetClassLocal,
                  pathLocal: c.pathLocal,
                  constraintKind: 'sh:pattern',
                  actualValue: val,
                  message: c.message,
                  sourceRowRef: itemRowRef,
                })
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
