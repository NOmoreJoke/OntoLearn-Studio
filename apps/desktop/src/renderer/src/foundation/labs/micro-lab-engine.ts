import type { SandboxTriple } from '../foundation-types'
import type { ConceptLabId } from '../../learning/purple-book/four-quadrants'
import type { FoundationMicroStepId } from '../../learning/scenarios/retail-membership-orders'

export type OwlCharacteristicId =
  | 'transitive'
  | 'symmetric'
  | 'asymmetric'
  | 'reflexive'
  | 'irreflexive'
  | 'functional'
  | 'inverse-functional'
  | 'inverse-of'
  | 'disjoint-with'
  | 'some-all-values'

export interface MicroLabEdge {
  id: string
  subjectId: string
  subjectLabel: string
  predicateId: string
  predicateLabel: string
  objectId: string
  objectLabel: string
  objectKind?: 'entity' | 'literal'
  derived?: boolean
}

export interface MicroLabConflict {
  code: string
  message: string
  edgeIds: readonly string[]
}

export interface MicroLabGraphState {
  assertedEdges: readonly MicroLabEdge[]
  derivedEdges: readonly MicroLabEdge[]
  sameAsPairs: readonly [string, string][]
  conflicts: readonly MicroLabConflict[]
  traceLogs: readonly string[]
}

export interface OwlCharacteristicSpec {
  id: OwlCharacteristicId
  code: string
  title: string
  owlTerm: string
  logicFormula: string
  businessUseCases: readonly { domain: string; example: string }[]
  predictPrompt: string
  predictOptions: readonly { id: string; text: string }[]
  correctOptionId: string
  antiIntuitionTrap: string
  engineBoundaryNote: string
  initialEdges: readonly MicroLabEdge[]
}

export interface OwlLabOptions {
  enabled: boolean
  differentFrom?: boolean
  shaclMaxCount1?: boolean
  extraReverseEdge?: boolean
  extraSelfLoop?: boolean
  extraDisjointClass?: boolean
  missingEngine?: boolean
  forbiddenPart?: boolean
}

export const OWL_LAB_ENGINE_BOUNDARY =
  '本实验为受控教学微推演，用于建立 OWL 语义直觉；本软件 01–04 生产项目引擎仅开启 RDFS 闭包 + 一阶段受控规则 + pySHACL，以确保工程可判定性与确定性。'

export const DECISION_LOOP_ENGINE_BOUNDARY =
  '本实验为前端隔离沙盘模拟，用于理解 Palantir 动作幂等、级联断路器与 Writeback 取舍；本软件 05–06 生产工作台仅执行受控本地沙盘推演，不向外部 ERP/CRM 直接执行无审计回写。'

export const AGENT_HARNESS_ENGINE_BOUNDARY =
  '本实验为前端四层护栏模拟（Concept → Rule → SOP → Skill）；本软件右侧 AI 助手与生产引擎严格遵循相同原则——模型只生成 Proposal 草稿，必须经白名单校验、Diff 预览与人工确认后才提交。'

function edgeSignature(edge: Pick<MicroLabEdge, 'subjectId' | 'predicateId' | 'objectId'>): string {
  return `${edge.subjectId}|${edge.predicateId}|${edge.objectId}`
}

/** Pure deterministic transitive closure over arbitrary MicroLabEdge graphs (idempotent). */
export function computeTransitiveClosure(edges: readonly MicroLabEdge[]): MicroLabEdge[] {
  const assertedSigs = new Set(edges.map(edgeSignature))
  const all = new Map<string, MicroLabEdge>()
  for (const edge of edges) {
    all.set(edgeSignature(edge), edge)
  }

  let changed = true
  while (changed) {
    changed = false
    const snapshot = [...all.values()]
    for (const a of snapshot) {
      for (const b of snapshot) {
        if (a.predicateId !== b.predicateId || a.objectId !== b.subjectId) continue
        const sig = `${a.subjectId}|${a.predicateId}|${b.objectId}`
        if (!all.has(sig)) {
          all.set(sig, {
            id: `derived-trans-${a.subjectId}-${a.predicateId}-${b.objectId}`,
            subjectId: a.subjectId,
            subjectLabel: a.subjectLabel,
            predicateId: a.predicateId,
            predicateLabel: a.predicateLabel,
            objectId: b.objectId,
            objectLabel: b.objectLabel,
            objectKind: 'entity',
            derived: true,
          })
          changed = true
        }
      }
    }
  }

  return [...all.values()].filter((edge) => !assertedSigs.has(edgeSignature(edge)))
}

/** Pure deterministic symmetric closure over arbitrary MicroLabEdge graphs (idempotent). */
export function computeSymmetricClosure(edges: readonly MicroLabEdge[]): MicroLabEdge[] {
  const assertedSigs = new Set(edges.map(edgeSignature))
  const derived = new Map<string, MicroLabEdge>()
  for (const edge of edges) {
    const revSig = `${edge.objectId}|${edge.predicateId}|${edge.subjectId}`
    if (!assertedSigs.has(revSig) && !derived.has(revSig)) {
      derived.set(revSig, {
        id: `derived-sym-${edge.objectId}-${edge.predicateId}-${edge.subjectId}`,
        subjectId: edge.objectId,
        subjectLabel: edge.objectLabel,
        predicateId: edge.predicateId,
        predicateLabel: edge.predicateLabel,
        objectId: edge.subjectId,
        objectLabel: edge.subjectLabel,
        objectKind: 'entity',
        derived: true,
      })
    }
  }
  return [...derived.values()]
}

/** Pure deterministic asymmetric conflict detector (reverse edges + self-loops). */
export function detectAsymmetricConflicts(edges: readonly MicroLabEdge[]): MicroLabConflict[] {
  const conflicts: MicroLabConflict[] = []
  const byPredicate = new Map<string, MicroLabEdge[]>()
  for (const edge of edges) {
    const group = byPredicate.get(edge.predicateId) ?? []
    group.push(edge)
    byPredicate.set(edge.predicateId, group)
  }

  const seenPairs = new Set<string>()
  for (const [pred, group] of byPredicate) {
    for (const edge of group) {
      if (edge.subjectId === edge.objectId) {
        conflicts.push({
          code: 'CONFLICT_ASYMMETRIC',
          message: `非对称性冲突：${edge.subjectLabel} 不能对自己触发「${edge.predicateLabel}」（非对称必隐含非自反）。`,
          edgeIds: [edge.id],
        })
        continue
      }
      const reverse = group.find(
        (other) => other.subjectId === edge.objectId && other.objectId === edge.subjectId,
      )
      if (reverse) {
        const pairKey = [edge.id, reverse.id].sort().join('|') + `|${pred}`
        if (!seenPairs.has(pairKey)) {
          seenPairs.add(pairKey)
          conflicts.push({
            code: 'CONFLICT_ASYMMETRIC',
            message: `非对称性冲突：${edge.subjectLabel} 与 ${edge.objectLabel} 在「${edge.predicateLabel}」上同时存在双向边。`,
            edgeIds: [edge.id, reverse.id],
          })
        }
      }
    }
  }
  return conflicts
}

/** Pure deterministic irreflexive conflict detector (x -> x self-loops). */
export function detectIrreflexiveConflicts(edges: readonly MicroLabEdge[]): MicroLabConflict[] {
  return edges
    .filter((edge) => edge.subjectId === edge.objectId)
    .map((edge) => ({
      code: 'CONFLICT_IRREFLEXIVE',
      message: `非自反性拦截：禁止 ${edge.subjectLabel} 通过「${edge.predicateLabel}」指向自身。`,
      edgeIds: [edge.id],
    }))
}

export function evaluateOwlMicroLab(
  spec: OwlCharacteristicSpec,
  options: OwlLabOptions,
): MicroLabGraphState {
  const assertedEdges: MicroLabEdge[] = [...spec.initialEdges]
  const derivedEdges: MicroLabEdge[] = []
  const sameAsPairs: [string, string][] = []
  const conflicts: MicroLabConflict[] = []
  const traceLogs: string[] = []

  if (!options.enabled) {
    traceLogs.push(`当前未开启 ${spec.owlTerm}，图谱仅展示已显式录入的断言边。`)
  }

  switch (spec.id) {
    case 'transitive': {
      if (options.enabled) {
        const derived = computeTransitiveClosure(assertedEdges)
        derivedEdges.push(...derived)
        traceLogs.push(
          `开启 owl:TransitiveProperty 后，按传递闭包派生 ${derived.length} 条虚线直达边。`,
        )
      }
      break
    }
    case 'symmetric': {
      if (options.enabled) {
        const derived = computeSymmetricClosure(assertedEdges)
        derivedEdges.push(...derived)
        traceLogs.push(
          `开启 owl:SymmetricProperty 后，自动补全 ${derived.length} 条反向虚线对称边。`,
        )
      }
      break
    }
    case 'asymmetric': {
      if (options.extraReverseEdge) {
        assertedEdges.push({
          id: 'asym-extra-rev',
          subjectId: 'clause/A',
          subjectLabel: '条款A',
          predicateId: 'supersedes',
          predicateLabel: '取代',
          objectId: 'clause/D',
          objectLabel: '条款D',
        })
      }
      if (options.enabled) {
        const found = detectAsymmetricConflicts(assertedEdges)
        conflicts.push(...found)
        traceLogs.push(
          found.length
            ? `触发 ${found[0]!.code}：非对称关系禁止双向或自环。`
            : '当前仅单向“取代”边，满足 owl:AsymmetricProperty 一致性。',
        )
      }
      break
    }
    case 'reflexive': {
      if (options.enabled) {
        const nodes = new Map<string, string>()
        for (const e of assertedEdges) {
          nodes.set(e.subjectId, e.subjectLabel)
          nodes.set(e.objectId, e.objectLabel)
        }
        const pred = assertedEdges[0]!
        for (const [nodeId, nodeLabel] of nodes) {
          derivedEdges.push({
            id: `derived-refl-${nodeId}`,
            subjectId: nodeId,
            subjectLabel: nodeLabel,
            predicateId: pred.predicateId,
            predicateLabel: pred.predicateLabel,
            objectId: nodeId,
            objectLabel: nodeLabel,
            derived: true,
          })
        }
        traceLogs.push(
          `开启 owl:ReflexiveProperty 后，全图 ${nodes.size} 个个体均自动派生自环虚线边（注意全局自反噪音膨胀）。`,
        )
      }
      break
    }
    case 'irreflexive': {
      if (options.extraSelfLoop) {
        assertedEdges.push({
          id: 'irrefl-self-loop',
          subjectId: 'staff/emp-07',
          subjectLabel: '阿杰 #EMP-07',
          predicateId: 'approves',
          predicateLabel: '审批',
          objectId: 'staff/emp-07',
          objectLabel: '阿杰 #EMP-07',
        })
      }
      if (options.enabled) {
        const found = detectIrreflexiveConflicts(assertedEdges)
        conflicts.push(...found)
        traceLogs.push(
          found.length
            ? `触发 ${found[0]!.code}：员工不得自我审批；提示：对称 + 非自反可以合法共存。`
            : '当前无自环边，符合 owl:IrreflexiveProperty 约束。',
        )
      }
      break
    }
    case 'functional': {
      if (options.enabled) {
        if (options.shaclMaxCount1) {
          sameAsPairs.push(['member/M-018', 'member/M-209'])
          conflicts.push({
            code: 'CONFLICT_SHACL_MAX_COUNT',
            message:
              'SHACL sh:maxCount 1 封闭世界拦截：订单 #SO-101 的「下单会员」出现了 2 个值（#M-018 与 #M-209），禁止入库！',
            edgeIds: assertedEdges.map((e) => e.id),
          })
          traceLogs.push(
            'OWA 默认推理仍推出 #M-018 owl:sameAs #M-209；同时 SHACL sh:maxCount 1（CWA）独立触发基数违规拦截，两层互补而非替代。',
          )
        } else if (options.differentFrom) {
          conflicts.push({
            code: 'CONFLICT_FUNCTIONAL_DIFFERENT_FROM',
            message:
              'OWL 逻辑冲突：orderedBy 为函数属性推出 #M-018 owl:sameAs #M-209，与显式声明的 owl:differentFrom 矛盾！',
            edgeIds: assertedEdges.map((e) => e.id),
          })
          sameAsPairs.push(['member/M-018', 'member/M-209'])
          traceLogs.push(
            '同时存在 FunctionalProperty + owl:differentFrom 时才产生逻辑不可满足冲突。',
          )
        } else {
          sameAsPairs.push(['member/M-018', 'member/M-209'])
          traceLogs.push(
            'OWA 默认推理：未声明 differentFrom，owl:FunctionalProperty 不报错，而是自动推出 #M-018 owl:sameAs #M-209！',
          )
        }
      }
      break
    }
    case 'inverse-functional': {
      if (options.enabled) {
        sameAsPairs.push(['staff/ajie', 'staff/jie'])
        traceLogs.push(
          '开启 owl:InverseFunctionalProperty 后，因二者持有唯一工牌 #Badge-07，自动推出 阿杰 owl:sameAs Jie。',
        )
      }
      break
    }
    case 'inverse-of': {
      if (options.enabled) {
        derivedEdges.push({
          id: 'derived-inv-orderedBy',
          subjectId: 'order/SO-101',
          subjectLabel: '门店订单 #SO-101',
          predicateId: 'orderedBy',
          predicateLabel: '下单会员 (逆)',
          objectId: 'member/M-018',
          objectLabel: '王敏 #M-018',
          derived: true,
        })
        traceLogs.push(
          '开启 owl:inverseOf 后，从“王敏 —发起订单→ #SO-101”自动派生反向边“#SO-101 ┄下单会员→ 王敏”。',
        )
      }
      break
    }
    case 'disjoint-with': {
      if (options.extraDisjointClass) {
        assertedEdges.push({
          id: 'disjoint-s01-franchise',
          subjectId: 'store/S-01',
          subjectLabel: '静安旗舰店 #S-01',
          predicateId: 'rdfType',
          predicateLabel: '属于类型',
          objectId: 'class/FranchiseStore',
          objectLabel: '加盟店（类）',
        })
      }
      if (options.enabled && options.extraDisjointClass) {
        conflicts.push({
          code: 'CONFLICT_DISJOINT_CLASS',
          message:
            '类互斥冲突：直营店 owl:disjointWith 加盟店，静安旗舰店 #S-01 不能同时属于两个互斥类！',
          edgeIds: assertedEdges.map((e) => e.id),
        })
        traceLogs.push('开启 owl:disjointWith 后检测到个体同属互斥类，触发不可满足矛盾。')
      } else if (options.extraDisjointClass) {
        traceLogs.push(
          '未声明 owl:disjointWith 时，OWL 默认兄弟类可以重叠，#S-01 可同时持有两类标签。',
        )
      } else {
        traceLogs.push('可尝试勾选“同时打上加盟店标签”，对比是否开启类互斥的结果差异。')
      }
      break
    }
    case 'some-all-values': {
      if (options.missingEngine) {
        // Replace engine link with abstract aircraft type only
        assertedEdges.splice(0, assertedEdges.length, {
          id: 'some-aircraft-only',
          subjectId: 'aircraft/C919-01',
          subjectLabel: '飞机 #C919-01',
          predicateId: 'rdfType',
          predicateLabel: '属于类型',
          objectId: 'class/Aircraft',
          objectLabel: '飞机（∃hasEngine.Engine）',
        })
      }
      if (options.forbiddenPart) {
        assertedEdges.push({
          id: 'all-offroad-part',
          subjectId: 'config/SportTrim',
          subjectLabel: '运动套件配置',
          predicateId: 'hasPart',
          predicateLabel: '包含配件',
          objectId: 'part/OffroadSuspension',
          objectLabel: '越野套件部件',
        })
      }
      if (options.enabled) {
        if (options.missingEngine) {
          traceLogs.push(
            'someValuesFrom（OWA 存在量词）：虽然图谱没录发动机，但 OWL 假设“某台发动机存在但尚未录入”，因此不报错！',
          )
        }
        if (options.forbiddenPart) {
          conflicts.push({
            code: 'CONFLICT_ALL_VALUES_FROM',
            message:
              'allValuesFrom（全称约束违规）：运动套件配置声明 ∀hasPart.¬越野套件，检测到违规挂载「越野套件部件」！',
            edgeIds: ['all-offroad-part'],
          })
          traceLogs.push('allValuesFrom 遇到显式违规配件时立即触发逻辑矛盾。')
        }
        if (!options.missingEngine && !options.forbiddenPart) {
          traceLogs.push(
            '已启用量词公理：试试勾选“隐藏发动机三元组（测存在量词）”或“误挂越野配件（测全称量词）”。',
          )
        }
      }
      break
    }
  }

  return {
    assertedEdges,
    derivedEdges,
    sameAsPairs,
    conflicts,
    traceLogs,
  }
}

/** Real target-outcome validation for Lab 2 steps (fixes old W7 any-triple completion bug). */
export function evaluateFoundationStepTarget(
  stepId: FoundationMicroStepId,
  triples: readonly SandboxTriple[],
  reified: boolean,
): { satisfied: boolean; reason: string } {
  switch (stepId) {
    case 'step-01': {
      const ok = triples.some(
        (t) =>
          t.id.startsWith('excel-') &&
          t.subjectId === 'order/SO-101' &&
          (t.predicateId === 'paidAmount' ||
            t.predicateId === 'orderAtStore' ||
            t.predicateId === 'orderedBy'),
      )
      return ok
        ? { satisfied: true, reason: '已从订单 #SO-101 成功拆出标准 S–P–O 原子三元组。' }
        : {
            satisfied: false,
            reason: '请先选择订单 #SO-101 并构建“实付金额”或“下单门店/会员”三元组以完成本步目标。',
          }
    }
    case 'step-02': {
      const ok = triples.some(
        (t) =>
          t.id.startsWith('excel-') &&
          (t.subjectId === 'member/M-018' || t.subjectId === 'member/M-209') &&
          t.predicateId === 'displayName',
      )
      return ok
        ? { satisfied: true, reason: '已对照并构建同名“王敏”的独立 IRI 身份事实。' }
        : {
            satisfied: false,
            reason: '请点击会员表中“王敏 (#M-018 或 #M-209)”完成唯一身份三元组构建。',
          }
    }
    case 'step-03': {
      const hasEntity = triples.some((t) => t.id.startsWith('excel-') && t.objectKind === 'entity')
      const hasLiteral = triples.some((t) => t.objectKind === 'literal')
      return hasEntity && hasLiteral
        ? { satisfied: true, reason: '已验证对象关系连圆节点、数值属性填方字面量。' }
        : {
            satisfied: false,
            reason: '请构建一条对象关系三元组（如订单 #SO-101 → 下单门店 → 静安旗舰店圆节点）。',
          }
    }
    case 'step-04': {
      const ok = triples.some(
        (t) =>
          t.id.startsWith('excel-') &&
          t.subjectId === 'member/M-018' &&
          (t.predicateId === 'rdfType' || t.predicateId.endsWith('#type')) &&
          t.objectKind === 'entity',
      )
      return ok
        ? { satisfied: true, reason: '已为个体王敏 #M-018 声明所属业务类（rdf:type）。' }
        : {
            satisfied: false,
            reason: '请选择 #M-018 并使用「属于类型（类模具）」为个体建立类声明。',
          }
    }
    case 'step-05': {
      return reified
        ? { satisfied: true, reason: '已完成门店订单 #SO-101 事件实体化重构。' }
        : {
            satisfied: false,
            reason: '请在坏模型诊所中点击“一键重构为标准订单实体模型 (#SO-101)”。',
          }
    }
    case 'step-06': {
      const ok = triples.some((t) => t.derived === true)
      return ok
        ? { satisfied: true, reason: '已生成并观察规则推导虚线边与开放世界体检逻辑。' }
        : {
            satisfied: false,
            reason: '请点击“一键预览：规则自动推导 高流失风险会员（虚线边）”完成本步推演。',
          }
    }
  }
}

export const OWL_COMPLETED_THRESHOLD = 7

export interface MicroLabProgressSnapshot {
  triples: readonly SandboxTriple[]
  userCleared: boolean
  completedSteps: Readonly<Record<string, boolean>>
  reified: boolean
  completedOwlItems: Readonly<Record<string, boolean>>
  completedLabs: Readonly<Record<ConceptLabId, boolean>>
}

const ALL_STEP_IDS: readonly FoundationMicroStepId[] = [
  'step-01',
  'step-02',
  'step-03',
  'step-04',
  'step-05',
  'step-06',
]

function recomputeStepsFromTriples(
  previous: Readonly<Record<string, boolean>>,
  triples: readonly SandboxTriple[],
  reified: boolean,
): Record<string, boolean> {
  const next: Record<string, boolean> = {}
  for (const id of ALL_STEP_IDS) {
    if (previous[id] && evaluateFoundationStepTarget(id, triples, reified).satisfied) {
      next[id] = true
    }
  }
  return next
}

class MicroLabProgressStore {
  #state: MicroLabProgressSnapshot = {
    triples: [],
    userCleared: false,
    completedSteps: {},
    reified: false,
    completedOwlItems: {},
    completedLabs: {
      'lab-01-quadrants': false,
      'lab-02-triples-clinic': false,
      'lab-03-owl-semantics': false,
      'lab-04-owa-shacl-drift': false,
      'lab-05-decision-loop': false,
      'lab-06-agent-harness': false,
    },
  }
  #listeners = new Set<() => void>()

  getSnapshot = () => this.#state

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  #emit() {
    for (const listener of this.#listeners) listener()
  }

  ensureStepPreset(preset: SandboxTriple) {
    if (this.#state.userCleared) return
    if (this.#state.triples.some((t) => t.id === preset.id)) return
    this.#state = {
      ...this.#state,
      triples: [...this.#state.triples, preset],
    }
    this.#emit()
  }

  addStepTriple(
    stepId: FoundationMicroStepId,
    triple: SandboxTriple,
  ): { satisfied: boolean; reason: string } {
    const nextTriples = this.#state.triples.some((item) => item.id === triple.id)
      ? this.#state.triples
      : [...this.#state.triples, triple]
    const evaluation = evaluateFoundationStepTarget(stepId, nextTriples, this.#state.reified)
    const nextCompletedSteps = evaluation.satisfied
      ? { ...this.#state.completedSteps, [stepId]: true }
      : this.#state.completedSteps
    const allStepsDone = ALL_STEP_IDS.every((id) => Boolean(nextCompletedSteps[id]))

    this.#state = {
      ...this.#state,
      userCleared: false,
      triples: nextTriples,
      completedSteps: nextCompletedSteps,
      completedLabs: allStepsDone
        ? { ...this.#state.completedLabs, 'lab-02-triples-clinic': true }
        : this.#state.completedLabs,
    }
    this.#emit()
    return evaluation
  }

  removeTriple(id: string) {
    const nextTriples = this.#state.triples.filter((item) => item.id !== id)
    const nextCompletedSteps = recomputeStepsFromTriples(
      this.#state.completedSteps,
      nextTriples,
      this.#state.reified,
    )
    const allStepsDone = ALL_STEP_IDS.every((stepId) => Boolean(nextCompletedSteps[stepId]))
    this.#state = {
      ...this.#state,
      userCleared: nextTriples.length === 0,
      triples: nextTriples,
      completedSteps: nextCompletedSteps,
      completedLabs: {
        ...this.#state.completedLabs,
        'lab-02-triples-clinic': allStepsDone,
      },
    }
    this.#emit()
  }

  clearTriples() {
    this.#state = {
      ...this.#state,
      userCleared: true,
      triples: [],
      reified: false,
      completedSteps: {},
      completedLabs: {
        ...this.#state.completedLabs,
        'lab-02-triples-clinic': false,
      },
    }
    this.#emit()
  }

  reifyOrderModel(reifiedTriples: readonly SandboxTriple[]) {
    const existing = new Set(this.#state.triples.map((t) => t.id))
    const nextTriples = [
      ...this.#state.triples,
      ...reifiedTriples.filter((t) => !existing.has(t.id)),
    ]
    const nextCompletedSteps: Record<string, boolean> = {
      ...this.#state.completedSteps,
      'step-05': true,
    }
    const allStepsDone = ALL_STEP_IDS.every((stepId) => Boolean(nextCompletedSteps[stepId]))
    this.#state = {
      ...this.#state,
      userCleared: false,
      reified: true,
      triples: nextTriples,
      completedSteps: nextCompletedSteps,
      completedLabs: allStepsDone
        ? { ...this.#state.completedLabs, 'lab-02-triples-clinic': true }
        : this.#state.completedLabs,
    }
    this.#emit()
  }

  markOwlItemCompleted(id: OwlCharacteristicId) {
    const nextOwl = { ...this.#state.completedOwlItems, [id]: true }
    const count = Object.values(nextOwl).filter(Boolean).length
    this.#state = {
      ...this.#state,
      completedOwlItems: nextOwl,
      completedLabs:
        count >= OWL_COMPLETED_THRESHOLD
          ? { ...this.#state.completedLabs, 'lab-03-owl-semantics': true }
          : this.#state.completedLabs,
    }
    this.#emit()
  }

  markLabCompleted(labId: ConceptLabId) {
    if (this.#state.completedLabs[labId]) return
    this.#state = {
      ...this.#state,
      completedLabs: { ...this.#state.completedLabs, [labId]: true },
    }
    this.#emit()
  }

  resetForTests() {
    this.#state = {
      triples: [],
      userCleared: false,
      completedSteps: {},
      reified: false,
      completedOwlItems: {},
      completedLabs: {
        'lab-01-quadrants': false,
        'lab-02-triples-clinic': false,
        'lab-03-owl-semantics': false,
        'lab-04-owa-shacl-drift': false,
        'lab-05-decision-loop': false,
        'lab-06-agent-harness': false,
      },
    }
    this.#emit()
  }
}

export const microLabProgressStore = new MicroLabProgressStore()
