import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  AGENT_HARNESS_ENGINE_BOUNDARY,
  DECISION_LOOP_ENGINE_BOUNDARY,
  OWL_COMPLETED_THRESHOLD,
  OWL_LAB_ENGINE_BOUNDARY,
  computeSymmetricClosure,
  computeTransitiveClosure,
  detectAsymmetricConflicts,
  detectIrreflexiveConflicts,
  evaluateFoundationStepTarget,
  evaluateOwlMicroLab,
  microLabProgressStore,
  type MicroLabEdge,
} from '../../apps/desktop/src/renderer/src/foundation/labs/micro-lab-engine'
import { OWL_CHARACTERISTIC_SPECS } from '../../apps/desktop/src/renderer/src/foundation/labs/owl-characteristics-spec'
import {
  REIFIED_SO101_TRIPLES,
  type SandboxTriple,
} from '../../apps/desktop/src/renderer/src/foundation/foundation-types'
import {
  evaluateSelectionDecision,
  type DecisionAnswerMap,
} from '../../apps/desktop/src/renderer/src/learning/purple-book/selection-decision-tree'

const nodeIds = ['A', 'B', 'C', 'D', 'E'] as const

const edgeArb: fc.Arbitrary<MicroLabEdge> = fc
  .tuple(
    fc.constantFrom(...nodeIds),
    fc.constantFrom(...nodeIds),
    fc.constantFrom('locatedIn', 'adjacentTo', 'supersedes'),
  )
  .map(([s, o, p]) => ({
    id: `edge-${s}-${p}-${o}`,
    subjectId: s,
    subjectLabel: s,
    predicateId: p,
    predicateLabel: p,
    objectId: o,
    objectLabel: o,
  }))

const graphArb = fc.array(edgeArb, { minLength: 0, maxLength: 10 }).map((edges) => {
  const seen = new Set<string>()
  return edges.filter((e) => {
    const key = `${e.subjectId}|${e.predicateId}|${e.objectId}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
})

function edgeSignatures(edges: readonly MicroLabEdge[]): Set<string> {
  return new Set(edges.map((e) => `${e.subjectId}|${e.predicateId}|${e.objectId}`))
}

describe('W9 micro-lab deterministic properties (fast-check)', () => {
  it('transitive closure is idempotent, monotonic, and satisfies 2-hop composition oracle', () => {
    fc.assert(
      fc.property(graphArb, (edges) => {
        const onceDerived = computeTransitiveClosure(edges)
        const expanded = [...edges, ...onceDerived]
        const twiceDerived = computeTransitiveClosure(expanded)
        expect(twiceDerived).toEqual([])
        const expandedSigs = edgeSignatures(expanded)
        for (const e of edges) {
          expect(expandedSigs.has(`${e.subjectId}|${e.predicateId}|${e.objectId}`)).toBe(true)
        }
        for (const e1 of expanded) {
          for (const e2 of expanded) {
            if (e1.predicateId === e2.predicateId && e1.objectId === e2.subjectId) {
              expect(expandedSigs.has(`${e1.subjectId}|${e1.predicateId}|${e2.objectId}`)).toBe(
                true,
              )
            }
          }
        }
      }),
      { numRuns: 100 },
    )
  })

  it('symmetric closure is idempotent and yields bidirectional pairs for every edge', () => {
    fc.assert(
      fc.property(graphArb, (edges) => {
        const onceDerived = computeSymmetricClosure(edges)
        const expanded = [...edges, ...onceDerived]
        const twiceDerived = computeSymmetricClosure(expanded)
        expect(twiceDerived).toEqual([])
        const sigs = edgeSignatures(expanded)
        for (const e of expanded) {
          expect(sigs.has(`${e.objectId}|${e.predicateId}|${e.subjectId}`)).toBe(true)
        }
      }),
      { numRuns: 100 },
    )
  })

  it('asymmetric and irreflexive conflict detectors match exact graph invariants', () => {
    fc.assert(
      fc.property(graphArb, (edges) => {
        const selfLoops = edges.filter((e) => e.subjectId === e.objectId)
        const irrefl = detectIrreflexiveConflicts(edges)
        expect(irrefl).toHaveLength(selfLoops.length)

        const sigs = edgeSignatures(edges)
        const hasReverseOrLoop = edges.some(
          (e) =>
            e.subjectId === e.objectId || sigs.has(`${e.objectId}|${e.predicateId}|${e.subjectId}`),
        )
        const asym = detectAsymmetricConflicts(edges)
        expect(asym.length > 0).toBe(hasReverseOrLoop)
      }),
      { numRuns: 100 },
    )
  })

  it('covers all 10 OWL characteristics/axioms including Functional OWA sameAs vs SHACL conflict', () => {
    expect(OWL_CHARACTERISTIC_SPECS).toHaveLength(10)

    const transitiveSpec = OWL_CHARACTERISTIC_SPECS.find((s) => s.id === 'transitive')!
    expect(
      evaluateOwlMicroLab(transitiveSpec, { enabled: true }).derivedEdges.length,
    ).toBeGreaterThan(0)

    const symmetricSpec = OWL_CHARACTERISTIC_SPECS.find((s) => s.id === 'symmetric')!
    expect(
      evaluateOwlMicroLab(symmetricSpec, { enabled: true }).derivedEdges.length,
    ).toBeGreaterThan(0)

    const asymmetricSpec = OWL_CHARACTERISTIC_SPECS.find((s) => s.id === 'asymmetric')!
    const asymState = evaluateOwlMicroLab(asymmetricSpec, { enabled: true, extraReverseEdge: true })
    expect(asymState.conflicts[0]?.code).toBe('CONFLICT_ASYMMETRIC')

    const inverseSpec = OWL_CHARACTERISTIC_SPECS.find((s) => s.id === 'inverse-of')!
    expect(evaluateOwlMicroLab(inverseSpec, { enabled: true }).derivedEdges.length).toBeGreaterThan(
      0,
    )

    const disjointSpec = OWL_CHARACTERISTIC_SPECS.find((s) => s.id === 'disjoint-with')!
    const disjointBaseline = evaluateOwlMicroLab(disjointSpec, {
      enabled: false,
      extraDisjointClass: true,
    })
    expect(disjointBaseline.conflicts).toEqual([])
    expect(disjointBaseline.traceLogs.join('\n')).toContain('未声明 owl:disjointWith')
    expect(
      evaluateOwlMicroLab(disjointSpec, { enabled: true, extraDisjointClass: true }).conflicts[0]
        ?.code,
    ).toBe('CONFLICT_DISJOINT_CLASS')

    expect(DECISION_LOOP_ENGINE_BOUNDARY).not.toBe(OWL_LAB_ENGINE_BOUNDARY)
    expect(AGENT_HARNESS_ENGINE_BOUNDARY).not.toBe(OWL_LAB_ENGINE_BOUNDARY)
    const boundaryNotes = OWL_CHARACTERISTIC_SPECS.map((s) => s.engineBoundaryNote)
    for (const note of boundaryNotes) {
      expect(note.trim().length).toBeGreaterThan(0)
      expect(note).not.toBe(OWL_LAB_ENGINE_BOUNDARY)
    }
    expect(new Set(boundaryNotes).size).toBe(OWL_CHARACTERISTIC_SPECS.length)

    const quantifierSpec = OWL_CHARACTERISTIC_SPECS.find((s) => s.id === 'some-all-values')!
    expect(
      evaluateOwlMicroLab(quantifierSpec, { enabled: true, missingEngine: true }).conflicts,
    ).toEqual([])
    expect(
      evaluateOwlMicroLab(quantifierSpec, { enabled: true, forbiddenPart: true }).conflicts[0]
        ?.code,
    ).toBe('CONFLICT_ALL_VALUES_FROM')

    const functionalSpec = OWL_CHARACTERISTIC_SPECS.find((s) => s.id === 'functional')!
    const owaState = evaluateOwlMicroLab(functionalSpec, { enabled: true })
    expect(owaState.conflicts).toEqual([])
    expect(owaState.sameAsPairs).toEqual([['member/M-018', 'member/M-209']])

    const diffState = evaluateOwlMicroLab(functionalSpec, { enabled: true, differentFrom: true })
    expect(diffState.conflicts[0]?.code).toBe('CONFLICT_FUNCTIONAL_DIFFERENT_FROM')
    expect(diffState.sameAsPairs).toEqual([['member/M-018', 'member/M-209']])

    const shaclState = evaluateOwlMicroLab(functionalSpec, { enabled: true, shaclMaxCount1: true })
    expect(shaclState.conflicts[0]?.code).toBe('CONFLICT_SHACL_MAX_COUNT')
    expect(shaclState.sameAsPairs).toEqual([['member/M-018', 'member/M-209']])
  })

  it('selection decision tree has zero dead ends across all combinations', () => {
    const arbAnswers: fc.Arbitrary<DecisionAnswerMap> = fc.record({
      needsDynamicAction: fc.constantFrom('static', 'dynamic'),
      staticGoal: fc.constantFrom('reasoning', 'traversal'),
      dynamicGoal: fc.constantFrom('agent-guardrail', 'operational-loop'),
      teamReadiness: fc.constantFrom('lean-pragmatic', 'strict-compliance'),
    })

    fc.assert(
      fc.property(arbAnswers, (answers) => {
        const rec = evaluateSelectionDecision(answers)
        expect(['semantic', 'kg_lpg', 'palantir', 'agent_harness']).toContain(rec.primaryQuadrant)
        expect(rec.techStack.length).toBeGreaterThan(0)
        expect(rec.worldAssumptionWarning.length).toBeGreaterThan(0)
        expect(rec.pitfallReminder.length).toBeGreaterThan(0)
      }),
      { numRuns: 50 },
    )
  })

  it('validates Lab 2 step targets strictly instead of passing on arbitrary triples', () => {
    const unrelated: SandboxTriple = {
      id: 'excel-unrelated',
      subjectId: 'product/SKU-Y01',
      subjectLabel: '杨枝甘露',
      predicateId: 'displayName',
      predicateLabel: '显示名称',
      objectValue: '杨枝甘露',
      objectLabel: '杨枝甘露',
      objectKind: 'literal',
      rdfSubject: 'urn:ontolearn:retail:product/SKU-Y01',
      rdfPredicate: 'urn:ontolearn:retail:displayName',
      rdfObject: '"杨枝甘露"@zh',
    }
    expect(evaluateFoundationStepTarget('step-01', [unrelated], false).satisfied).toBe(false)
    expect(evaluateFoundationStepTarget('step-02', [unrelated], false).satisfied).toBe(false)
    expect(evaluateFoundationStepTarget('step-04', [unrelated], false).satisfied).toBe(false)
    expect(
      evaluateFoundationStepTarget('step-05', [...REIFIED_SO101_TRIPLES], false).satisfied,
    ).toBe(false)
    expect(
      evaluateFoundationStepTarget('step-05', [...REIFIED_SO101_TRIPLES], true).satisfied,
    ).toBe(true)

    microLabProgressStore.resetForTests()
    const failRes = microLabProgressStore.addStepTriple('step-02', unrelated)
    expect(failRes.satisfied).toBe(false)
    expect(microLabProgressStore.getSnapshot().completedSteps['step-02']).toBeUndefined()

    // Lab 3 completion threshold requires >= 7 OWL items (1 item must not mark Lab 3 done)
    microLabProgressStore.markOwlItemCompleted('transitive')
    expect(microLabProgressStore.getSnapshot().completedLabs['lab-03-owl-semantics']).toBe(false)
    for (const spec of OWL_CHARACTERISTIC_SPECS.slice(0, OWL_COMPLETED_THRESHOLD)) {
      microLabProgressStore.markOwlItemCompleted(spec.id)
    }
    expect(microLabProgressStore.getSnapshot().completedLabs['lab-03-owl-semantics']).toBe(true)

    // Explicit clearTriples enters userCleared state and resets completed steps cleanly
    microLabProgressStore.clearTriples()
    expect(microLabProgressStore.getSnapshot().triples).toEqual([])
    expect(microLabProgressStore.getSnapshot().userCleared).toBe(true)
    expect(microLabProgressStore.getSnapshot().completedSteps).toEqual({})
  })
})
