import type { ConceptLabId, OntologyQuadrantId } from './four-quadrants'

export type DecisionAnswerMap = {
  needsDynamicAction: 'static' | 'dynamic'
  staticGoal: 'reasoning' | 'traversal'
  dynamicGoal: 'agent-guardrail' | 'operational-loop'
  teamReadiness: 'lean-pragmatic' | 'strict-compliance'
}

export const DEFAULT_DECISION_ANSWERS: DecisionAnswerMap = {
  needsDynamicAction: 'static',
  staticGoal: 'reasoning',
  dynamicGoal: 'operational-loop',
  teamReadiness: 'lean-pragmatic',
}

export interface DecisionRecommendation {
  primaryQuadrant: OntologyQuadrantId
  title: string
  rationale: string
  worldAssumptionWarning: string
  techStack: readonly string[]
  evolutionAdvice: string
  recommendedLabId: ConceptLabId
  pitfallReminder: string
}

/** Pure total 3-step binary exclusion decision evaluator (Purple Book Ch. 8). */
export function evaluateSelectionDecision(answers: DecisionAnswerMap): DecisionRecommendation {
  if (answers.needsDynamicAction === 'static') {
    if (answers.staticGoal === 'reasoning') {
      return {
        primaryQuadrant: 'semantic',
        title: '推荐起点：语义本体（OWL / RDFS + SHACL）',
        rationale:
          '当业务需要可解释的逻辑分类推导、跨体系概念对齐与形式化一致性验证时，应建立清晰的 TBox 概念体系并用 SHACL 补齐填报红线。',
        worldAssumptionWarning:
          '开放世界假设（OWA）警告：缺失字段与 FunctionalProperty 多值默认不报错，必须配对 SHACL 在入库边界执行封闭世界校验。',
        techStack: ['RDF / OWL 2 DL', 'RDFS + 受控规则', 'pySHACL 校验', 'SPARQL 只读查询'],
        evolutionAdvice:
          answers.teamReadiness === 'strict-compliance'
            ? '先用本软件 01–04 固化 TBox 与 pySHACL 门禁，再按需导出标准 OWL/Turtle 包。'
            : '建议先用 00 沙盒与 01 零代码视图完成核心实体建模，只引入必要的子类与逆属性。',
        recommendedLabId: 'lab-03-owl-semantics',
        pitfallReminder:
          '避免把所有业务表全量转 OWL 公理；优先守住 RDFS + 一阶段规则的可判定边界。',
      }
    }
    return {
      primaryQuadrant: 'kg_lpg',
      title: '推荐起点：图谱本体（LPG / Knowledge Graph）',
      rationale:
        '当核心诉求是多跳关系串联、风控溯源、影响半径检索或 GraphRAG 召回时，轻量级图模型与稳定身份对齐性价比最高。',
      worldAssumptionWarning:
        '封闭世界假设（CWA）提醒：图谱默认“库里没查到即视为不存在”，跨系统融合时务必先校验全局 URI / 局部主键映射。',
      techStack: ['标签属性图 (LPG)', 'Cypher / SPARQL 多跳路径', '稳定身份对齐', 'GraphRAG 检索'],
      evolutionAdvice:
        answers.teamReadiness === 'strict-compliance'
          ? '先搭通实体与边关系图谱，再逐步将高频口径规则抽离为受控本体字典。'
          : '从 3–5 个核心实体与事件节点起步（Lab 2 诊室 3），避免过早上重型推理机。',
      recommendedLabId: 'lab-02-triples-clinic',
      pitfallReminder: '不要把“图谱查得到路径”误当成“模型具备逻辑一致性推导能力”。',
    }
  }

  if (answers.dynamicGoal === 'agent-guardrail') {
    return {
      primaryQuadrant: 'agent_harness',
      title: '推荐起点：Agent 约束本体（Agent Harness）',
      rationale:
        '当 AI Agent 需要读取业务状态并建议操作时，必须将“LLM 提议（Proposal）”与“确定性规则/SOP/工具白名单拦截”物理隔离。',
      worldAssumptionWarning:
        '混合受控边界警告：大模型自然语言理解是开放的概率空间，但规则检查与工具执行必须是封闭的确定性白名单。',
      techStack: [
        'Concept 术语锚定',
        'Rule 硬门槛',
        'SOP 流程状态机',
        'Skill 白名单 + Diff 人工确认',
      ],
      evolutionAdvice:
        answers.teamReadiness === 'strict-compliance'
          ? '先冻结 Concept 词表与高危禁区 Rule（如不可跳过 CRITICAL 步骤），禁止模型直写生产库。'
          : '利用本软件右侧 AI 助手与 DraftDiff 确认流，先实现“Proposal 草稿 → 人工批复提交”。',
      recommendedLabId: 'lab-06-agent-harness',
      pitfallReminder: '严禁用第二个 LLM 去裁判第一个 LLM 是否违规——裁判层必须由确定性代码承担。',
    }
  }

  return {
    primaryQuadrant: 'palantir',
    title: '推荐起点：Palantir 决策本体（Object–Action–Writeback）',
    rationale:
      '当业务需要将静态知识直接驱动工单派发、库存调拨或审批流，并要求幂等执行与可审计回写时，应以 Object 与 Action 为中心建模。',
    worldAssumptionWarning:
      '封闭执行边界警告：所有 Action 必须携带幂等键与级联深度断路器（<= 3 层），否则极易引发级联雪崩或重复建单。',
    techStack: ['Object–Action–Writeback', '事件幂等键', '级联断路器', '同步/异步/批量回写策略'],
    evolutionAdvice:
      answers.teamReadiness === 'strict-compliance'
        ? '先在本软件 05–06 做沙盘压力推演并验证幂等与容量上限，再对接外部系统 Writeback。'
        : '先梳理 2–3 个高频决策动作，明确哪些字段允许写回、哪些只需通知。',
    recommendedLabId: 'lab-05-decision-loop',
    pitfallReminder: '切忌在尚未跑通沙盘隔离验证前，直接开放全量同步写回生产业务库。',
  }
}

export interface ScenarioMatchRow {
  id: string
  scenario: string
  industry: string
  quadrantId: OntologyQuadrantId
  quadrantLabel: string
  reason: string
}

export const SIXTEEN_SCENARIO_MATRIX: readonly ScenarioMatchRow[] = [
  {
    id: 's01',
    scenario: '生物医药/临床术语标准对齐',
    industry: '医药研发',
    quadrantId: 'semantic',
    quadrantLabel: '语义本体',
    reason: '需严格类层级、同义对齐与逻辑互斥校验。',
  },
  {
    id: 's02',
    scenario: '金融监管法规条款一致性审计',
    industry: '金融合规',
    quadrantId: 'semantic',
    quadrantLabel: '语义本体',
    reason: '需传递引用推导与显式冲突证明。',
  },
  {
    id: 's03',
    scenario: '制造 BOM 零件合规与材质互斥检验',
    industry: '高端制造',
    quadrantId: 'semantic',
    quadrantLabel: '语义本体',
    reason: '全称/存在量词与 SHACL 必填校验协同。',
  },
  {
    id: 's04',
    scenario: '跨部门指标口径统一数据字典',
    industry: '企业数据',
    quadrantId: 'semantic',
    quadrantLabel: '语义本体',
    reason: 'TBox 统一定义指标语义，避免口径歧义。',
  },
  {
    id: 's05',
    scenario: '股权穿透与实控人多跳风控图谱',
    industry: '金融风控',
    quadrantId: 'kg_lpg',
    quadrantLabel: '图谱本体',
    reason: '高频边属性（持股比例）与 N 跳路径计算。',
  },
  {
    id: 's06',
    scenario: '全渠道会员同名消歧与消费关系网',
    industry: '新零售',
    quadrantId: 'kg_lpg',
    quadrantLabel: '图谱本体',
    reason: '稳定身份合并与订单-门店-店长多跳关联。',
  },
  {
    id: 's07',
    scenario: '企业文档 GraphRAG 混合检索底座',
    industry: '知识管理',
    quadrantId: 'kg_lpg',
    quadrantLabel: '图谱本体',
    reason: '实体子图召回增强上下文准确率。',
  },
  {
    id: 's08',
    scenario: '供应链上下游断供影响半径分析',
    industry: '供应链',
    quadrantId: 'kg_lpg',
    quadrantLabel: '图谱本体',
    reason: '重点在快速图遍历与瓶颈节点排序。',
  },
  {
    id: 's09',
    scenario: '工厂高危告警自动派发巡检工单',
    industry: '智能制造',
    quadrantId: 'palantir',
    quadrantLabel: 'Palantir 本体',
    reason: '事件幂等触发 + 队列容量约束执行。',
  },
  {
    id: 's10',
    scenario: '茶饮超时客诉自动赔付免单券闭环',
    industry: '新零售',
    quadrantId: 'palantir',
    quadrantLabel: 'Palantir 本体',
    reason: '客诉对象绑定赔付 Action 与回访状态写回。',
  },
  {
    id: 's11',
    scenario: '航司延误航班旅客改签与机组调度',
    industry: '民航运维',
    quadrantId: 'palantir',
    quadrantLabel: 'Palantir 本体',
    reason: '多对象联动决策与 Writeback 审批流。',
  },
  {
    id: 's12',
    scenario: '急诊分诊床位调拨与资源排程',
    industry: '智慧医疗',
    quadrantId: 'palantir',
    quadrantLabel: 'Palantir 本体',
    reason: '实时状态快照驱动确定性动作分配。',
  },
  {
    id: 's13',
    scenario: '民航维修 AI 助手禁止跳过必检工卡',
    industry: '民航安全',
    quadrantId: 'agent_harness',
    quadrantLabel: 'Agent 本体',
    reason: 'Rule/SOP/Skill 拦截高危跳过意图。',
  },
  {
    id: 's14',
    scenario: '智能客服退款金额与权限防越界',
    industry: '电商客服',
    quadrantId: 'agent_harness',
    quadrantLabel: 'Agent 本体',
    reason: '硬阈值校验实付上限与人工升级网关。',
  },
  {
    id: 's15',
    scenario: '企业数据库助手只读查询与 Diff 提案',
    industry: '研发运维',
    quadrantId: 'agent_harness',
    quadrantLabel: 'Agent 本体',
    reason: 'Proposal 草稿隔离，确认后原子提交。',
  },
  {
    id: 's16',
    scenario: '临床辅助决策 Agent 禁忌症刚性拦截',
    industry: '医疗 AI',
    quadrantId: 'agent_harness',
    quadrantLabel: 'Agent 本体',
    reason: '结合药品相互作用规则阻断危险处方建议。',
  },
] as const

export interface EvolutionPatternSpec {
  id: string
  title: string
  path: string
  whenToUse: string
  keyGuardrail: string
}

export const THREE_EVOLUTION_PATTERNS: readonly EvolutionPatternSpec[] = [
  {
    id: 'evo-1',
    title: '路径一：图谱先行 → 语义收敛',
    path: '图谱本体（LPG） → TBox 口径抽离 + pySHACL 门禁',
    whenToUse: '先快速联通多表关系并上线检索，再把高频扯皮的概念与必填规则沉淀为语义约束。',
    keyGuardrail: '迁移时务必保留稳定业务主键到全局 URI 的映射表，避免历史 ID 断裂。',
  },
  {
    id: 'evo-2',
    title: '路径二：语义建模 → 决策闭环',
    path: '语义本体（01–04） → Palantir Action & 情景推演（05–06）',
    whenToUse: '当静态风险识别已经稳定，需要进一步触发工单、派单或资源调度闭环时。',
    keyGuardrail: '区分“推导结论”与“触发动作”：动作必须幂等、有优先级且限制级联深度 <= 3。',
  },
  {
    id: 'evo-3',
    title: '路径三：决策底座 + Agent Harness 双保险',
    path: 'Palantir Object/Action + 四层 Agent 语义护栏',
    whenToUse: '允许 AI 助手参与运营决策，但必须确保零越权写库、零幻觉绕过 SOP。',
    keyGuardrail: 'AI 永远只产出 Proposal，校验与写回全部走确定性引擎与人工确认 Diff。',
  },
] as const

export interface SelectionPitfallSpec {
  id: string
  title: string
  symptom: string
  fix: string
}

export const FOUR_SELECTION_PITFALLS: readonly SelectionPitfallSpec[] = [
  {
    id: 'pitfall-1',
    title: '误区一：拿重型 OWL 推理机替代日常业务校验',
    symptom: '把所有必填、格式、数值范围都写成 OWL 公理，结果 OWA 下既不报错又拖慢查询。',
    fix: '概念分类与继承交给 RDFS/OWL，必填与格式校验一律交给 SHACL（CWA）。',
  },
  {
    id: 'pitfall-2',
    title: '误区二：把图数据库多跳查询当成本体建模完成',
    symptom: '只管往图里灌点和边，同一实体不同表各建一套节点，边属性与核心概念混杂。',
    fix: '建立全局稳定 IRI / 主键规范，区分 TBox 概念层与 ABox 实例层。',
  },
  {
    id: 'pitfall-3',
    title: '误区三：未设断路器与幂等键就开放 Action 回写',
    symptom: '重复事件生成多张工单，或动作互触发导致死循环雪崩。',
    fix: '先在隔离沙盘验证幂等与级联深度限制（<= 3），按场景选同步/异步/批量 Writeback。',
  },
  {
    id: 'pitfall-4',
    title: '误区四：用 Prompt 替代确定性 Agent 护栏',
    symptom: '仅靠“请遵守流程，不要越权”提示词约束大模型调用写接口。',
    fix: '落地 Concept → Rule → SOP → Skill 四层确定性拦截，并强制人工 Diff 确认。',
  },
] as const
