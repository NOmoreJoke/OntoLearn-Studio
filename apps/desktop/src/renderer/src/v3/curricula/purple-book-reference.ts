export type QuadrantSpec = {
  id: 'semantic' | 'lpg' | 'palantir' | 'agent'
  title: string
  axes: string
  worldAssumption: string
  corePrimitive: string
  v3StageLink: string
  summary: string
  antiPattern: string
}

export const PURPLE_BOOK_QUADRANTS: readonly QuadrantSpec[] = [
  {
    id: 'semantic',
    title: '语义本体 (OWL / RDF / SHACL)',
    axes: '静态知识 × 形式严谨',
    worldAssumption: '开放世界 OWA（推理）+ 封闭世界 SHACL（校验）',
    corePrimitive: '形式化公理与自动推理（Reason）',
    v3StageLink: '第 1 阶 · Turtle 蓝图 & 第 2 阶 · 推理/SHACL',
    summary: '回答“某类事物在逻辑上必然是什么”，通过 TBox 规则推导隐含分类，用 SHACL 拦截脏数据。',
    antiPattern: '误把 OWA 下的 rdfs:domain/range 当成数据库必填/类型报错。',
  },
  {
    id: 'lpg',
    title: '图谱本体 (LPG / Neo4j)',
    axes: '静态知识 × 工程务实',
    worldAssumption: '封闭世界 CWA',
    corePrimitive: '多跳路径遍历与边属性查询（Traverse）',
    v3StageLink: '第 1 阶 · 事件对象化 & 第 3 阶 · SPARQL / Cypher',
    summary: '回答“从经销商出发沿着瓶码和扫码跳 3 步能揪出谁”，支持关系直接挂属性。',
    antiPattern: '把 Cypher 路径遍历当成逻辑推理，或忽略上游改列名导致的 Schema 漂移。',
  },
  {
    id: 'palantir',
    title: 'Palantir 决策本体',
    axes: '动态行动 × 工程务实',
    worldAssumption: '封闭世界 CWA + 状态机',
    corePrimitive: 'Object–Action–Writeback 决策闭环（Execute）',
    v3StageLink: '第 4 阶 · Action 沙盘与 OSDK 回写',
    summary: '把业务对象与带前置校验、审批阈值和副作用的 Action 绑定，打通看数到干活的闭环。',
    antiPattern: '只建对象和看板不建 Action，导致本体退化为“高级数据字典”。',
  },
  {
    id: 'agent',
    title: 'Agent 约束本体 (Harness)',
    axes: '动态行动 × 形式严谨',
    worldAssumption: '混合受控（意图概率开放 + 执行确定性白名单）',
    corePrimitive: 'Concept → Rule → SOP → Skill 四道确定性拦截（Constrain）',
    v3StageLink: '第 5 阶 · 智能体四层护栏测试台',
    summary: 'LLM 只生成 Proposal，必须经过四层确定性校验和人机审批才允许触达业务写接口。',
    antiPattern: '只靠系统提示词“口头叮嘱”大模型，或用第二个大模型做裁判（幻觉叠加）。',
  },
]

export type CrossParadigmTerm = {
  term: string
  plain: string
  semantic: string
  lpg: string
  palantir: string
  agent: string
}

export const CROSS_PARADIGM_GLOSSARY: readonly CrossParadigmTerm[] = [
  {
    term: '业务概念 / 类',
    plain: '对一类稳定业务实体或事件的抽象模具（如订单、会员、经销商）。',
    semantic: 'owl:Class (TBox)',
    lpg: 'Node Label (:Dealer)',
    palantir: 'Object Type',
    agent: 'Concept Layer Schema',
  },
  {
    term: '唯一身份 (PK / IRI)',
    plain: '跨表合并永不撞车的恒定身份证（如 member_id，严禁用姓名充当）。',
    semantic: '全局唯一 IRI',
    lpg: '节点业务主键 + UNIQUE 约束',
    palantir: 'Primary Key Property',
    agent: '实体标识正则校验',
  },
  {
    term: '自身属性',
    plain: '描述对象自身数值或文本的特征（到此为止的方盒子，如实付金额）。',
    semantic: 'owl:DatatypeProperty',
    lpg: 'Node Property',
    palantir: 'Property',
    agent: 'Concept Required/Enum 字段',
  },
  {
    term: '对象关系 (Link)',
    plain: '连接两个独立业务对象、可继续向下游多跳穿透的桥梁（圆节点连线）。',
    semantic: 'owl:ObjectProperty',
    lpg: 'Directed Edge [:SCANS]',
    palantir: 'Link Type',
    agent: 'Tool Dependency / 关联引用',
  },
  {
    term: '事件对象化 (Reification)',
    plain: '当“购买/扫码”关系本身带有时间、金额、城市等事实时，必须升格为独立对象。',
    semantic: 'Event Class + 双向 ObjectProperty',
    lpg: '关系边属性 [:SCAN {city, ts}] 或中间节点',
    palantir: 'Event / Transaction Object Type',
    agent: 'Proposal 审计事件记录',
  },
  {
    term: '开放世界假设 (OWA)',
    plain: '没记录不代表不存在，只代表未知——所以 OWL 推理不会因漏填字段而报错。',
    semantic: 'OWL/RDFS 默认语义（不报缺失错）',
    lpg: '不采用（图上无边即无）',
    palantir: '不采用（强校验状态机）',
    agent: '不采用（未授权即禁止）',
  },
  {
    term: '封闭世界校验 (CWA / SHACL)',
    plain: '把漏填、负金额、悬空外键当成明确违规拦截，守住数据质量底线。',
    semantic: 'SHACL NodeShape (sh:minCount)',
    lpg: 'Schema Constraint',
    palantir: 'Action validate() Precondition',
    agent: 'Harness 参数强校验',
  },
  {
    term: '隐含知识推导',
    plain: '源表不手工录入“疑似窜货经销商”，由确定性规则或传递/子类公理自动算出。',
    semantic: 'Reasoner 前向链闭包 + Proof',
    lpg: '无推理（需 Cypher 显式拼路径）',
    palantir: 'Function 计算与派生属性',
    agent: 'Rule Layer 条件求值',
  },
  {
    term: '多跳穿透查询',
    plain: '从客诉跳订单、跳门店、跳店长，验证关系网络是否真正打通。',
    semantic: 'SPARQL BGP / Property Path',
    lpg: 'Cypher 多跳匹配 ()-[]->()',
    palantir: 'OSDK Link Traversal',
    agent: '只读检索技能 Tool',
  },
  {
    term: '业务动作与写回 (Action & Writeback)',
    plain: '经前置条件校验与风险分级审批后，安全修改对象状态并写回源业务表。',
    semantic: '无原生动作层（只读推理）',
    lpg: '无动作闭环（图节点 CRUD）',
    palantir: 'Action Type + HITL + Writeback',
    agent: '受白名单保护的 Skill 执行',
  },
  {
    term: 'Agent 护栏 (Harness)',
    plain: '把大模型锁进“概念→规则→SOP→白名单”四道确定性闸门：LLM 提议，代码决断。',
    semantic: 'TBox 概念词表输入约束',
    lpg: '只读 Text2Cypher EXPLAIN 拦截',
    palantir: 'AIP Proposal → 审批队列 → Action',
    agent: 'Concept / Rule / SOP / Skill 4-Layer',
  },
  {
    term: 'Schema 漂移',
    plain: '上游业务系统悄悄改列名（如 store_id → shop_code）导致映射静默断裂。',
    semantic: 'URI / Predicate 断链检测',
    lpg: '属性名漂移查不出数据',
    palantir: 'Data Connection 契约比对告警',
    agent: 'Proposal Schema 版本化回归',
  },
]
