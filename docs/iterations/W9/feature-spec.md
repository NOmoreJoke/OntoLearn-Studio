# Wave 9（`W9`）具体功能开发方案（`feature-spec`）

> **关联迭代计划**：[docs/iterations/W9/plan.md](./plan.md)
> **原型北极星**：`design/prototypes/OntoLearn-Studio-Prototype-v2.pen` 第 13 组（`13A` `WB1Uk`、`13B` `X9liCN`、`13C` `OBCfC`、`13D` `LeoC2`、`13E` `tEa6W`）
> **工作树与分支**：`.worktrees/W9-learning-experience-v3` · `feature/w9-learning-experience-v3`

---

## 一、模块拓扑与新增文件清单

```text
apps/desktop/src/renderer/src/
├── App.tsx                                              # [W9-1/W9-3] 四阶段学习门户路由 + StageQuadrantPill + TaskPrimerCard 联动
├── learning/
│   ├── DualTrackRoadmapHeader.tsx                       # [W9-1] 严格单轨赛道切换 + 四阶段主干条
│   ├── LearningWorkspace.tsx                            # [W9-1/W9-4] 完整术语搜索 + 四社区对照展示
│   ├── MentorPanel.tsx                                  # [W9-3/W9-4] 支持 TaskPrimerCard 同步与扩展 readings
│   ├── offline-course.json                              # [W9-4] 镜像同步至 offline-course-3
│   ├── types.ts                                         # [W9-1/W9-4] 扩展 CrossParadigmMapping、CourseReading 等类型
│   ├── StageQuadrantPill.tsx                            # [W9-3 新增] 工作台顶部四象坐标胶囊
│   ├── TaskPrimerCard.tsx                               # [W9-3 新增] 可折叠 1 分钟先导卡 + 离线自评
│   └── purple-book/                                     # [W9-1 新增] 紫皮书知识体系与选型工具集
│       ├── four-quadrants.ts                            # 四象定义 + 同场景（茶饮/运维/民航）四象对照数据
│       ├── selection-decision-tree.ts                   # 3 步逐层排除决策树 + 16 场景表 + 3 组合模式 + 4 误区
│       ├── cross-paradigm-glossary.ts                   # 附录一 22 核心概念跨社区映射索引
│       ├── FourQuadrantsOverview.tsx                    # 13A 四象坐标互动卡
│       ├── QuadrantSelectorWizard.tsx                   # 13E 交互选型决策向导
│       ├── CrossParadigmGlossary.tsx                    # 13E 四社区术语翻译器组件
│       └── learning-architecture.css                    # 仅使用 tokens.css 语义变量
├── foundation/
│   ├── FoundationSandboxPage.tsx                        # [W9-2] 升级为 6 大微实验室矩阵 + 进度持久化 + 目标真校验
│   ├── PrdConceptClinic.tsx                             # [W9-2] 扩展至 3 诊室（事件实体化 / TBox-ABox 混杂 / RDF vs LPG）
│   ├── LiveTripleMiniGraph.tsx                          # [W9-2] 支持 owl:sameAs 桥梁边与红框逻辑冲突高亮
│   └── labs/                                            # [W9-2 新增] 全流程概念微实验室
│       ├── owl-characteristics-spec.ts                  # 10 项微实验（OWL 7 大属性特征 + 3 组共 4 项核心公理对照，含公式/用例/反直觉坑）
│       ├── micro-lab-engine.ts                          # 纯函数确定性微推演与冲突检测器（不触碰生产引擎）
│       ├── OwlSemanticsLab.tsx                          # 13B POE 互动实验室：OWL 7 特征 & 4 公理
│       ├── OwaShaclDriftLab.tsx                         # 13C Lab 4：OWA vs SHACL + TBox/ABox + Schema 漂移
│       ├── DecisionLoopLab.tsx                          # 13C Lab 5：Action 幂等 + 副作用级联断路器 + Writeback 三角
│       └── AgentHarnessLab.tsx                          # 13E Lab 6：Concept/Rule/SOP/Skill 四层语义沙箱模拟
└── shell/
    └── UnifiedAssistantRail.tsx                         # [W9-3] AI 助手 Tab 顶部嵌入 Agent Harness 透明护栏状态条

content/learning/
├── course.json                                          # [W9-4] 升版至 offline-course-3（9 任务不变，补齐挂载阅读）
└── glossary.json                                        # [W9-4] 升版至 glossary-3（27 → 39 词条 + crossParadigm 字段）

packages/engine/src/ontolearn_engine/learning/
├── baselines.py                                         # [W9-4] 升版校验 COURSE_VERSION/GLOSSARY_VERSION 与反泄题规则
└── service.py                                           # [W9-4] 同步版本常量与 readings 透传
```

---

## 二、核心 TypeScript 契约与类型设计（纯渲染层）

```ts
export type LearningPortalStage = 'map' | 'lab' | 'studio' | 'architect'

export type OntologyQuadrantId = 'semantic' | 'kg_lpg' | 'palantir' | 'agent_harness'

export type ConceptLabId =
  | 'lab-01-quadrants'
  | 'lab-02-triples-clinic'
  | 'lab-03-owl-semantics'
  | 'lab-04-owa-shacl-drift'
  | 'lab-05-decision-loop'
  | 'lab-06-agent-harness'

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

export interface OwlCharacteristicSpec {
  id: OwlCharacteristicId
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

export interface MicroLabGraphState {
  assertedEdges: readonly MicroLabEdge[]
  derivedEdges: readonly MicroLabEdge[]
  sameAsPairs: readonly [string, string][]
  conflicts: readonly { code: string; message: string; edgeIds: readonly string[] }[]
  traceLogs: readonly string[]
}

export interface CrossParadigmMapping {
  semantic?: string
  kg?: string
  palantir?: string
  agent?: string
}
```

---

## 三、全流程概念微实验室规格矩阵（`Lab 1`–`Lab 6`）

### `Lab 1`：四象本体全景（对应 `13A`）

- **交互**：点击同一业务场景（“知味茶饮超时客诉”或“智能工厂高危告警”）下的 4 个象限卡片，对比四者的核心操作（推理 / 遍历 / 执行 / 约束）、世界假设（OWA / CWA）与在本工作台的位置。

### `Lab 2`：三元组与坏模型 3 诊室（对应 `12B`/`12C` 升级）

- 保留既有 `Step 01–06` Excel 拆积木（并修复为按 `targetOutcome` 真目标校验 + 状态持久化）。
- `PrdConceptClinic` 升级为 3 诊室切换：
  1. **诊室 1（事件实体化）**：`王敏 —购买了→ 杨枝甘露` 重构为 `门店订单 #SO-101`；
  2. **诊室 2（TBox/ABox 混杂，紫皮书 8.4.2）**：诊断“把 `黑金会员 subClassOf 注册会员` 与 `王敏 orderedBy SO-101` 混成同级普通关系”的后果；
  3. **诊室 3（RDF 事件实体 vs LPG 边属性，紫皮书 4.2）**：对比为什么 RDF 必须建订单事件实体，而 Neo4j LPG 可以直接在 `[:INVESTS_IN {shareRatio: 0.51}]` 边上挂属性。

### `Lab 3`：10 项微实验（OWL 7 大语义特征 + 3 组核心公理对照互动台，对应 `13B`，重点）

`micro-lab-engine.ts` 对每项特征执行纯前端确定性图推演（POE：先预测 → 拨动开关 → 看图谱虚线/`sameAs`/红框冲突 + 读反直觉坑）：

| ID                   | 特征 / 公理                                           | 预置业务用例                                                           | 拨动开关后的确定性推演结果                                                                                                                | 核心反直觉坑教学要点                                                          |
| :------------------- | :---------------------------------------------------- | :--------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------- |
| `transitive`         | **传递性** `owl:TransitiveProperty`                   | `静安店 —位于→ 上海 —位于→ 华东区`；`条款A —引用→ 条款B —引用→ 条款C`  | 自动派生虚线边 `静安店 ┄位于→ 华东区`、`条款A ┄引用→ 条款C`                                                                               | 不可对“直属汇报”标传递性；OWL 2 DL 中传递属性禁止叠加基数约束。               |
| `symmetric`          | **对称性** `owl:SymmetricProperty`                    | `泵站A —物理相邻→ 泵站B`；`药物X —相互作用→ 药物Y`                     | 单向录入后自动补齐反向虚线边 `B ┄→ A`                                                                                                     | 区分有向关系（如 `投资`/`关注` 不可标对称）。                                 |
| `asymmetric`         | **非对称性** `owl:AsymmetricProperty`                 | `条款D —取代→ 条款A`；`订单SO-101 —早于→ 客诉CP-301`                   | 若再手动添加反向边 `A → D`，触发红框告警 `CONFLICT_ASYMMETRIC`                                                                            | 严禁双向且隐含非自反；不同于“允许偶尔双向但非必然”的普通有向边。              |
| `reflexive`          | **自反性** `owl:ReflexiveProperty`                    | `固件v2 —兼容→ 固件v2`；`静安店 —同大区→ 静安店`                       | 每个成员节点长出虚线自环 `x ┄→ x`                                                                                                         | 全局自反会让全库个体派生自环，导致图谱噪音膨胀。                              |
| `irreflexive`        | **非自反性** `owl:IrreflexiveProperty`                | `员工A —审批→ 员工A`（禁止自批）；`泵站A —互为备机→ 泵站A`             | 尝试连接 `x → x` 时立即触发红框拦截 `CONFLICT_IRREFLEXIVE`                                                                                | 黄金对比：非对称 ⇒ 必然非自反；但**对称 + 非自反**合法（如互为备机、配偶）。  |
| `functional`         | **函数性** `owl:FunctionalProperty`                   | `#SO-101 —orderedBy→ #M-018` 与 `#M-209`                               | **核心演示**：默认 OWA 下**不报错**，而是生成紫色桥 `#M-018 owl:sameAs #M-209`；勾选 `differentFrom` 或切换 SHACL `maxCount=1` 才红灯拦截 | **全课程最高频误区**：OWL 函数性 ≠ 表单唯一报错；防多值脏数据必须用 SHACL。   |
| `inverse-functional` | **反函数性** `owl:InverseFunctionalProperty`          | `阿杰 —持有工牌→ #Badge-07` 且 `Jie —持有工牌→ #Badge-07`              | 自动推出 `阿杰 owl:sameAs Jie`，完成跨表实体对齐                                                                                          | OWL 2 DL 中反函数性只能用于对象属性；字面量主键需用 `owl:hasKey` 或唯一索引。 |
| `inverse-of`         | **逆属性** `owl:inverseOf`                            | `王敏 —发起订单→ #SO-101` ⇔ `#SO-101 —下单会员→ 王敏`                  | 勾选逆属性后自动补全双向虚线边                                                                                                            | 解释为什么在 `03 查询` 中反向路径查不到，除非声明逆属性或调整三元组方向。     |
| `disjoint-with`      | **类互斥** `owl:disjointWith`                         | `直营店` vs `加盟店`；`运动套件` vs `越野套件`                         | 同时打两个类标签时，未设互斥仅共存；开启 `disjointWith` 后立即报不可满足矛盾                                                              | 在 OWL 中同级兄弟类默认允许重叠，必须显式声明互斥才会冲突。                   |
| `some-all-values`    | **存在与全称量词** `someValuesFrom` / `allValuesFrom` | 民航 `飞机 ⊑ ∃hasEngine.Engine` vs `运动套件配置 ⊑ ∀hasPart.¬越野套件` | 对比“至少有一个”（OWA 下缺发动机不报错）与“所有配件不得违规”                                                                              | 与 `04` 关 `domain/range` 呼应，强化 OWA 量词直觉。                           |

- **强制边界声明**：每个 `Lab 3` 面板底部固定显示不可折叠声明条：“本实验为受控教学微推演，用于建立 OWL 语义直觉；本软件 `01–04` 生产项目引擎仅开启 RDFS 闭包 + 一阶段受控规则 + pySHACL，以确保工程可判定性与确定性。”

### `Lab 4`：OWA/CWA 边界、TBox/ABox 分离与 Schema 漂移（对应 `13C` 左）

- **实验 A（LX-01 概念预热）**：对比 `rdfs:domain/range`（只做类型推导、漏填不报错）与 `SHACL sh:minCount 1`（CWA 立即报错）。
- **实验 B（TBox/ABox 分离）**：演示概念修改影响全量规则版本，而实例修改仅增量影响当前数据。
- **实验 C（Schema 漂移）**：模拟上游 CSV 将 `store_id` 改名为 `shop_code`，对比“静默失效”与本软件映射预览的“差异+冲突拦截”。

### `Lab 5`：Palantir 决策闭环与安全边界（对应 `13C` 右）

- **实验 1（事件幂等）**：连续两次提交 `E-B01`，仅产生 `1` 张工单 `W:E-B01`。
- **实验 2（副作用级联断路器，紫皮书 5.9.3）**：开启 4 层级联触发，第 4 层触发断路器拦截并提示“限制级联深度 ≤ 3 层”。
- **实验 3（Writeback 同步 / 异步 / 批量取舍，紫皮书 5.4.3）**：切换三种模式查看延迟、一致性与源系统压力变化，并说明本软件 `05–06` 刻意隔离外部 Writeback 的安全策略。

### `Lab 6`：Agent Harness 四层语义沙箱（对应 `13E` 右上）

- **原型基准主案例（`13E` 统一单场景）**：民航维修工卡 `{"intent":"SKIP","card_id":"MC-001234","tool":"modify_workcard"}` —— 逐层输出 `① Concept (WorkCard 已识别) → ② Rule (CRITICAL 防护门校验) → ③ SOP (R2.1 前置必检不可跳过) → ④ Skill/Whitelist (拦截 BLOCK)` 判定日志。
- **更多拓展样本**：另提供退单退款超额（`999 元 > 实付 329 元`）、越权修改订单状态、以及 `1` 个合规 PASS 样本切换体验，并与本软件右侧 `AI 助手` 的真实机制（Proposal 草稿 + Diff 确认）一一对照。

---

## 四、`offline-course-3` & `glossary-3` 升级规格（`W9-4`）

### 1. `content/learning/course.json`（升版至 `offline-course-3`）

- **实作任务保持 9 个不变**（`business-ontology` → `mapping` → `query` → `quality` → `behavior` → `scenario` → `transfer-repair` → `transfer-classify` → `report`），保障所有既有检查 ID 与 T01 账本兼容。
- **新增/升级挂载阅读（`readings[]`）**：
  - `business-ontology`：保留 `business-question`，新增可选阅读 `four-ontologies-map`（《先问一句：你说的是哪一种本体？》）。
  - `mapping`：保留 `mapping-diff-read`，新增可选阅读 `rdf-vs-lpg-identity`（《全局 URI vs 局部主键，与源系统 Schema 漂移》）。
  - `query`：保留 `query-scope-read`（补充 OWA 否定查询边界）。
  - `quality`：**补齐必读 `owa-cwa-and-tbox-abox`**（《OWL/RDFS 推理与 SHACL 校验的协同，以及 TBox/ABox 分离》），消除 `quality` 长期缺少挂载阅读的空白。
  - `behavior`：保留 `behavior-conflict-read`，新增可选阅读 `palantir-action-boundary`（《决策闭环 Object–Action–Writeback 与副作用级联边界》）。
  - `scenario`：保留 `scenario-read`。
  - `report`：新增可选阅读 `agent-harness-governance`（《用本体约束 AI Agent：Proposal、Harness 与人工确认》）。
- **反泄题硬约束**：所有新增 `readings[].content` 严格通过 `baselines.py` 中 `READING_FORBIDDEN_FRAGMENTS` 校验，绝不泄露 `urn:ontolearn:learning:Person`、`assignedTo`、`person/L01`、`owl:Class`、`owl:ObjectProperty`、`rdfs:Class` 或 Level 2+ 提示原文。

### 2. `content/learning/glossary.json`（升版至 `glossary-3`）

- **类型扩展**：`GlossaryEntry` 新增可选字段 `crossParadigm?: CrossParadigmMapping` 与 `category?: 'foundation' | 'owl-semantics' | 'engineering' | 'architecture'`。
- **数量扩充**：在原有 27 条基础上新增 **12 条**（共 **39 条**），覆盖：
  - 紫皮书核心概念（`四象本体框架`、`本体五件套`、`TBox / ABox`、`封闭世界假设 (CWA)`、`标签属性图 (LPG)`、`图遍历`、`Writeback（回写）`、`Agent Harness`、`Proposal（操作提案）`、`Schema 漂移`、`GraphRAG`）；
  - `OWL 属性语义特征`（含传递性、对称性、非对称性、自反性、非自反性、函数性、反函数性及 `sameAs` / `disjointWith` 的标准业务用例与边界说明，并关联引导至 `Lab 3`）。
- **附录一 22 概念跨社区翻译**：通过 `cross-paradigm-glossary.ts` 与 `glossary-3` 的 `crossParadigm` 字段完整覆盖紫皮书附录一的 22 个核心术语（概念/类型、关系、属性、约束、实例、查询、推理、校验、本体/模式、规则、公理、分类、继承、实体、标签、路径、动作/操作、权限、变更、一致性、闭包、世界假设）。

---

## 五、工作台协同与既有 E2E 回归保护清单

1. **`StageQuadrantPill`（`13D`）**：固定显示当前所处四象位置与世界假设，不新增额外模态弹窗或遮挡主按钮；左侧导航固定显示 `04 质量与推导`。
2. **`TaskPrimerCard`（`13D`）**：可一键折叠，折叠状态记入组件受控态；未作答自评题（如 `Q2 待答`）仅呈现题干与可选选项，严禁提前泄出参考答案；不改变既有 `MentorPanel` 四大快捷动作按钮（提示/检查/示范/解释）与 `learningObservation` 记录口径。
3. **单主 CTA 与单域纯化（`13D`）**：编辑区内的 `重跑体检与推导` 采用 `Button / Secondary`，仅底栏主行动按钮保留实心 `--accent-primary` 主样式；在 `Lv.1 知味茶饮` 练习态下，数据源计数（4 条）、三元组预览（`orderAtStore`/`Store`/`ChurnRiskMember`/`#EMP-999`/`R-churn`）与 7 项异常统计（3 缺门店 + 2 负金额 + 2 悬空店长 `#EMP-999`）全屏闭环一致。
4. **`UnifiedAssistantRail`（`13B`/`13C`/`13D`）**：`AI 助手` Tab 顶部新增轻量 `Agent Harness` 状态条（不增加第三个侧栏，严守 PRD §8.2）；当右侧栏处于收起宽屏态时，顶栏收放按钮文案必须同步切为 `展开右侧栏`。
5. **既有 E2E 选择器全兼容**：
   - `nav-step-00..08`、`learning-center`、`learning-start-example`、`learning-continue-task`、`learning-path-task`（恰好 9 个）全部保留且语义一致；
   - `OntologyMainlinePage` 的 `[零代码业务视图 | 标准 RDF/IRI 视图]` 与 `ReadableBusinessDiff` 契约完整维持。

---

## 六、原型 `13A`–`13E` 终稿一致性核定清单（`W9-0` 审计闭环）

| 画板      | Node ID  | 场景 / 壳层                                                   | 终稿核定与实现对齐要点                                                                                                                                                                                                                                                                                                                                                                                   |
| :-------- | :------- | :------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`13A`** | `WB1Uk`  | 四阶段学习门户（`PortalShell`）                               | 入口标注 `01–08 工作台（9 项检查）· 先导卡`；术语入口统一 `39 词完整术语库`（对齐 `glossary-3`）；四象定位卡片全部使用面向用户的纯化文案，不含任何研发备注；全文字号 `>= 11px`。                                                                                                                                                                                                                         |
| **`13B`** | `X9liCN` | `Lab 3` OWL 七大特征互动台（`AppShell` 宽屏收起态）           | 右侧栏 `BIicw` 收起，顶栏切换按钮同步显示 `展开右侧栏`；微实验计数 `4 / 10`（覆盖 7 属性特征 + 3 组共 4 项核心公理）；微图谱节点（如 `M209`）与 SHACL 对比盒边界留白充足、零右侧裁切；全图元文字 `>= 11px`。                                                                                                                                                                                             |
| **`13C`** | `OBCfC`  | `Lab 4` + `Lab 5` 协同对照（`AppShell` 宽屏收起态）           | 右侧栏收起且顶栏显示 `展开右侧栏`；`Lab 4` 主激活标签使用实心主色填充，`Lab 5 决策闭环与Writeback（并排对照）` 使用描边次级高亮；进度统一 `8 / 10`；全图元文字 `>= 11px`。                                                                                                                                                                                                                               |
| **`13D`** | `LeoC2`  | `04 质量与推导` 协同工作台（`AppShell` 展开态）               | 左侧导航统一 `04 质量与推导`；全页锁定 `知味茶饮 · 零代码练习`（4 数据源、`orderAtStore`/`Store`/`ChurnRiskMember`/`#EMP-999`/`R-churn`）；异常闭环为 7 项（`3 缺门店 + 2 负金额 + 2 悬空店长 #EMP-999`），与底栏 `SHACL 拦截 5 处 + 悬空引用 2 处 · R-churn 推导 4 名高流失会员` 完全吻合；`重跑体检与推导` 为 `Button / Secondary`，保障全屏唯一主 CTA；`Q2 待答` 不提前泄出答案；全文字号 `>= 11px`。 |
| **`13E`** | `tEa6W`  | `Stage 4` 架构选型、`Lab 6` 与跨社区术语翻译（`PortalShell`） | 右上 `Lab 6` Agent Harness 严格统一为民航维修工卡单一场景（`{"intent":"SKIP","card_id":"MC-001234","tool":"modify_workcard"}`），`Layer 1–4` 逐层判定至 `Layer 4 BLOCK`，无跨领域混拼；选型向导与四社区术语翻译器字号 `>= 11px`。                                                                                                                                                                        |
