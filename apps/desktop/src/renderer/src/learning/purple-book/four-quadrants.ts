import type { WorkspaceModule } from '../../shell/shell-routing'

export type LearningPortalStage = 'map' | 'lab' | 'studio' | 'architect'

export type OntologyQuadrantId = 'semantic' | 'kg_lpg' | 'palantir' | 'agent_harness'

export type ConceptLabId =
  | 'lab-01-quadrants'
  | 'lab-02-triples-clinic'
  | 'lab-03-owl-semantics'
  | 'lab-04-owa-shacl-drift'
  | 'lab-05-decision-loop'
  | 'lab-06-agent-harness'

export interface OntologyQuadrantSpec {
  id: OntologyQuadrantId
  title: string
  englishTitle: string
  axisLabel: string
  worldAssumption: string
  coreOperation: string
  summary: string
  workbenchMapping: string
  recommendedLabId: ConceptLabId
  representativeStack: string
  pitfall: string
}

export const FOUR_QUADRANTS: readonly OntologyQuadrantSpec[] = [
  {
    id: 'semantic',
    title: '语义本体（OWL / RDF）',
    englishTitle: 'Semantic Ontology',
    axisLabel: '静态知识 × 形式严谨',
    worldAssumption: '开放世界（OWA）+ SHACL 闭环门禁',
    coreOperation: '自动推理与一致性证明（Reason）',
    summary: '回答“某类事物在逻辑上必然是什么”，通过等价类、属性特征与子类型推导发现隐含结论。',
    workbenchMapping: '00 Lab 3 · 01 本体构建 · 04 质量与推导',
    recommendedLabId: 'lab-03-owl-semantics',
    representativeStack: 'RDF / OWL 2 DL / RDFS / pySHACL / SPARQL',
    pitfall: '误把 OWA 的 FunctionalProperty 或 domain/range 当成表单必填/唯一报错。',
  },
  {
    id: 'kg_lpg',
    title: '图谱本体（LPG / Graph）',
    englishTitle: 'Knowledge Graph (LPG)',
    axisLabel: '静态知识 × 工程务实',
    worldAssumption: '封闭世界（CWA）',
    coreOperation: '多跳遍历与路径检索（Traverse）',
    summary: '回答“从 A 出发沿着关系跳 3 步能找到谁”，支持在边上直接挂载权重、持股比例等属性。',
    workbenchMapping: '00 Lab 2 诊室 3 · 02 数据映射 · 03 本体查询',
    recommendedLabId: 'lab-02-triples-clinic',
    representativeStack: 'Neo4j / Cypher / GraphRAG / 全局 URI + 局部主键对齐',
    pitfall: '把多跳图遍历误当成逻辑推理，或忽略上游字段改名导致的 Schema 漂移。',
  },
  {
    id: 'palantir',
    title: 'Palantir 决策本体',
    englishTitle: 'Decision / Operational Ontology',
    axisLabel: '动态行动 × 工程务实',
    worldAssumption: '封闭世界（CWA）',
    coreOperation: '动作执行、幂等与系统回写（Execute）',
    summary: '把数据对象与可执行 Action、权限及 Writeback 绑定，把洞察转化为受控的业务动作闭环。',
    workbenchMapping: '00 Lab 5 · 05 行为定义 · 06 情景推演 · 08 导出与迁移',
    recommendedLabId: 'lab-05-decision-loop',
    representativeStack: 'Object–Action–Writeback · 幂等事件键 · 级联断路器',
    pitfall: 'Action 级联无深度上限造成死循环，或未经隔离直接向生产 ERP/CRM 回写脏数据。',
  },
  {
    id: 'agent_harness',
    title: 'Agent 约束本体（Harness）',
    englishTitle: 'Agent Constraint Ontology',
    axisLabel: '动态行动 × 形式严谨',
    worldAssumption: '混合受控（意图开放 + 执行封闭白名单）',
    coreOperation: '四层确定性护栏拦截（Constrain）',
    summary:
      'AI 只负责提出 Proposal，必须依次通过 Concept → Rule → SOP → Skill 白名单校验与人工确认。',
    workbenchMapping: '00 Lab 6 · 右侧 AI 助手护栏条 · DraftDiff 确认流',
    recommendedLabId: 'lab-06-agent-harness',
    representativeStack: 'Concept / Rule / SOP / Skill Whitelist · Proposal + Diff',
    pitfall: '用第二个 LLM 充当规则裁判，或让 Agent 绕过白名单直接调用外部写接口。',
  },
] as const

export type QuadrantScenarioId = 'retail-complaint' | 'equipment-alarm'

export interface ScenarioQuadrantCase {
  id: QuadrantScenarioId
  label: string
  subtitle: string
  incident: string
  quadrants: Readonly<
    Record<
      OntologyQuadrantId,
      {
        focus: string
        artifact: string
        verdict: string
      }
    >
  >
}

export const SAME_SCENARIO_COMPARISON: readonly ScenarioQuadrantCase[] = [
  {
    id: 'retail-complaint',
    label: '知味茶饮超时客诉',
    subtitle: '黑金会员王敏 #M-018 在静安店下单超时 25 分钟并触发客诉 #CP-301',
    incident: '同一笔外卖超时客诉，在四个本体象限分别解决什么问题？',
    quadrants: {
      semantic: {
        focus: '推导高流失风险与数据口径校验',
        artifact: 'R-churn 规则 + SHACL(paidAmount >= 0)',
        verdict: '自动推导 #M-018 属于 ChurnRiskMember；缺失门店由 SHACL 拦截。',
      },
      kg_lpg: {
        focus: '多跳串联订单、门店与店长链路',
        artifact: '#M-018 → #SO-101 → #S-01 → #EMP-07',
        verdict: '快速定位同店长近 7 日超时关联，区分同名“王敏”(#M-018 vs #M-209)。',
      },
      palantir: {
        focus: '执行赔付工单生成与回写节奏控制',
        artifact: 'Action: IssueVoucher(#CP-301) 幂等键',
        verdict: '重复客诉事件只发 1 张免单券；级联深度限 <= 3 层。',
      },
      agent_harness: {
        focus: '约束客服 AI 不可越权超额退款',
        artifact: 'Proposal: 退款 999 元（实付 36 元）',
        verdict: 'Rule 层硬拦截“金额超实付”，强制转人工审批。',
      },
    },
  },
  {
    id: 'equipment-alarm',
    label: '智能工厂高危告警',
    subtitle: '泵站A #001 触发高危未闭环告警 #A01，需安排巡检与隔离风险',
    incident: '同一条高危设备告警，四个象限各自承担什么职责？',
    quadrants: {
      semantic: {
        focus: '类型推导与必填完整性证明',
        artifact: 'R-risk 推导 HighRiskEquipment + SHACL name 必填',
        verdict: '依据 #A01 High/Open 推导 #001 高风险；#003 缺名称被 SHACL 拦截。',
      },
      kg_lpg: {
        focus: '上下游管网影响半径遍历',
        artifact: 'equipment/001 —feeds→ zone/Z2 —serves→ line/L3',
        verdict: '3 跳内定位受影响的下游产线与备用泵站 #003。',
      },
      palantir: {
        focus: '触发巡检工单与积压容量推演',
        artifact: 'B-risk 行为规则 + E.5 队列推演',
        verdict: '重复到达的 E-B01 仅生成 1 张 W:E-B01 工单；对比容量 3 vs 4 积压。',
      },
      agent_harness: {
        focus: '防止运维 Agent 跳过关键安全停机步',
        artifact: 'Proposal: {"intent":"SKIP","card_id":"MC-001234"}',
        verdict: 'Rule/SOP/Skill 逐层拦截跳过 CRITICAL 必检项的违规指令。',
      },
    },
  },
] as const

export interface ConceptLabMeta {
  id: ConceptLabId
  code: string
  title: string
  subtitle: string
  quadrantId: OntologyQuadrantId
  badge: string
}

export const CONCEPT_LABS: readonly ConceptLabMeta[] = [
  {
    id: 'lab-01-quadrants',
    code: 'Lab 1',
    title: '四象本体全景',
    subtitle: '同一业务事件在语义、图谱、Palantir 与 Agent 下的四种视角',
    quadrantId: 'semantic',
    badge: '全局坐标',
  },
  {
    id: 'lab-02-triples-clinic',
    code: 'Lab 2',
    title: '三元组与坏模型 3 诊室',
    subtitle: 'Excel 拆积木、事件实体化、TBox/ABox 混杂与 RDF vs LPG 对照',
    quadrantId: 'kg_lpg',
    badge: '基础建构',
  },
  {
    id: 'lab-03-owl-semantics',
    code: 'Lab 3',
    title: 'OWL 语义特征推演台（10 项）',
    subtitle: '7 大属性特征 + 3 组 4 项核心公理对照（POE 预测-观察-解释）',
    quadrantId: 'semantic',
    badge: '重点核心',
  },
  {
    id: 'lab-04-owa-shacl-drift',
    code: 'Lab 4',
    title: 'OWA / SHACL 与 Schema 漂移',
    subtitle: 'domain/range 误区、TBox/ABox 分离与上游字段改名断链拦截',
    quadrantId: 'semantic',
    badge: '质量边界',
  },
  {
    id: 'lab-05-decision-loop',
    code: 'Lab 5',
    title: 'Palantir 决策闭环与安全边界',
    subtitle: '事件幂等、副作用级联断路器与 Writeback 同步/异步/批量取舍',
    quadrantId: 'palantir',
    badge: '执行闭环',
  },
  {
    id: 'lab-06-agent-harness',
    code: 'Lab 6',
    title: 'Agent Harness 四层语义沙箱',
    subtitle: 'Concept → Rule → SOP → Skill 白名单逐层拦截模拟',
    quadrantId: 'agent_harness',
    badge: 'AI 护栏',
  },
] as const

export interface StageQuadrantMeta {
  stepNum: string
  stepLabel: string
  quadrantId: OntologyQuadrantId
  quadrantTitle: string
  worldAssumption: string
  labId: ConceptLabId
  labLabel: string
  boundaryHint: string
}

export function stageQuadrantForWorkspace(
  module: WorkspaceModule,
  focusedTaskId?: string,
): StageQuadrantMeta {
  if (
    module === 'quality' &&
    (focusedTaskId === 'transfer-repair' || focusedTaskId === 'transfer-classify')
  ) {
    return {
      stepNum: '07',
      stepLabel: '迁移练习',
      quadrantId: 'semantic',
      quadrantTitle: '语义本体（迁移验收）',
      worldAssumption: 'OWA 推导 + CWA 闭环检验',
      labId: 'lab-04-owa-shacl-drift',
      labLabel: 'Lab 4 OWA / SHACL',
      boundaryHint: '独立迁移要求不使用提示与完整示范，仅靠自身理解通过真实检查。',
    }
  }
  switch (module) {
    case 'ontology':
      return {
        stepNum: '01',
        stepLabel: '本体构建',
        quadrantId: 'semantic',
        quadrantTitle: '语义本体（TBox / ABox）',
        worldAssumption: '开放世界（OWA）· RDFS 子集',
        labId: 'lab-03-owl-semantics',
        labLabel: 'Lab 3 OWL 语义特征',
        boundaryHint: '先定义类与对象/数据属性，再区分结构定义（TBox）与实例事实（ABox）。',
      }
    case 'mapping':
      return {
        stepNum: '02',
        stepLabel: '数据映射',
        quadrantId: 'kg_lpg',
        quadrantTitle: '图谱与身份映射',
        worldAssumption: '稳定 URI 对齐 · Diff 预览确认',
        labId: 'lab-02-triples-clinic',
        labLabel: 'Lab 2 坏模型诊所',
        boundaryHint: '用稳定主键构造 IRI，提交前先核对差异与人工冲突。',
      }
    case 'query':
      return {
        stepNum: '03',
        stepLabel: '本体查询',
        quadrantId: 'kg_lpg',
        quadrantTitle: '图谱查询（SPARQL）',
        worldAssumption: '受选范围（断言 vs 断言+推导）',
        labId: 'lab-04-owa-shacl-drift',
        labLabel: 'Lab 4 OWA 查询边界',
        boundaryHint: '空结果只说明当前范围与版本下无匹配，不能直接当成业务否定。',
      }
    case 'quality':
      return {
        stepNum: '04',
        stepLabel: '质量与推导',
        quadrantId: 'semantic',
        quadrantTitle: '语义本体（RDFS + pySHACL）',
        worldAssumption: 'OWA 推理 + CWA 约束协同',
        labId: 'lab-04-owa-shacl-drift',
        labLabel: 'Lab 4 OWA / SHACL 边界',
        boundaryHint: '生产引擎采用 RDFS 闭包 + 一阶段受控规则 + pySHACL；domain/range 不报错。',
      }
    case 'behavior':
      return {
        stepNum: '05',
        stepLabel: '行为定义',
        quadrantId: 'palantir',
        quadrantTitle: 'Palantir 决策本体',
        worldAssumption: '封闭世界（CWA）· 幂等与原子提交',
        labId: 'lab-05-decision-loop',
        labLabel: 'Lab 5 决策闭环',
        boundaryHint: '只做隔离沙盘模拟，不直接向外部生产系统执行 Writeback。',
      }
    case 'scenario':
      return {
        stepNum: '06',
        stepLabel: '情景推演',
        quadrantId: 'palantir',
        quadrantTitle: 'Palantir 情景推演',
        worldAssumption: '隔离沙盘快照 · 容量对照',
        labId: 'lab-05-decision-loop',
        labLabel: 'Lab 5 级联断路器',
        boundaryHint: '沙盘推演基于给定输入快照与容量参数，不改变正式项目事实。',
      }
    case 'transfer':
      return {
        stepNum: '08',
        stepLabel: '导出与迁移',
        quadrantId: 'agent_harness',
        quadrantTitle: '工程交付与 Agent 护栏',
        worldAssumption: '只读报告与受控导出包',
        labId: 'lab-06-agent-harness',
        labLabel: 'Lab 6 Agent 护栏',
        boundaryHint: '学习报告忠实归因独立/提示/示范/Agent 协助与自评观察记录。',
      }
  }
}
