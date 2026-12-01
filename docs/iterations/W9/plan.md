# Wave 9（`W9`）迭代更新计划：紫皮书四象本体体系、全流程交互微实验室与学习主干重构

> **前置基准**：`origin/develop` @ `7b2bd906`（已合入 Waves 0–8 与 `W8b` 开源文档完善，首个公开社区版本 `v0.1.0` @ `8c73f093`）。
> **工作树与分支**：`.worktrees/W9-learning-experience-v3` · `feature/w9-learning-experience-v3`。
> **设计北极星**：`design/prototypes/OntoLearn-Studio-Prototype-v2.pen` 第 13 组标杆画板（`13A` `WB1Uk`、`13B` `X9liCN`、`13C` `OBCfC`、`13D` `LeoC2`、`13E` `tEa6W`）与 `design-harness/`。
> **归档与隔离红线**：严禁修改脏主目录 `OntoLearn-Studio`（`e6ed8101`）及任何既有冻结工作树；严禁修改 `docs/source-manifest.json` 锁定的 12 份归档文件（尤其是初版 `design/prototypes/OntoLearn-Studio-Prototype.pen` SHA-256 `55529367...` 及 PRD V0.6 原文）。

---

## 一、已确认 `Steer` 与 `Concept` 核心设计决策

1. **交互架构重构：`Concept B`（四阶段统一学习主干 `Map → Lab → Studio → Architect`）**
   - 保留 W6 `AppShell`（左 `00–08` 分组导览 + 中间单一编辑器 + 右侧 `320px` 双 Tab 辅助栏）与 W7 `00 沙盒` 入口。
   - 消除旧版学习首页“多赛道混杂平铺 9 卡、主 CTA 写死设备运维、术语速览硬截断前 8 条”的缝合感，重构为连贯的 4 阶段认知闭环：**① 建立坐标（Map） → ② 全流程概念微实验室（Lab） → ③ 真实引擎工程实操（Studio） → ④ 架构选型与治理落地（Architect）**。
2. **全流程概念互动化（POE 微实验室 + 引擎诚实边界）**
   - 将《本体论紫皮书》的四象框架、**10 项微实验（OWL 7 大属性特征：传递性 / 对称性 / 非对称性 / 自反性 / 非自反性 / 函数性 / 反函数性 + 3 组共 4 项核心类/关系公理对照：逆属性 / 类互斥 / 存在与全称量词）**、TBox/ABox 分离、OWA vs CWA 边界、Schema 漂移、Palantir Action 幂等与级联断路器、Agent Harness 四层拦截全部转化为 **6 大主题互动微实验室（`Lab 1`–`Lab 6`）**。
   - 所有微实验室采用 **POE（先预测 Predict → 拨动开关观察 Observe → 实证解释 Explain）** 交互并在纯前端确定性微推演器中运行，**零侵入底层生产引擎 `semantic.py` 的 RDFS/SHACL 可判定边界**，且每张实验卡均附带显式引擎边界声明条。
3. **一步到位分批实施与 PR 审查分级**
   - **`W9-A`（`W9-1`–`W9-3`，渲染层重构）**：仅修改 `apps/desktop/src/renderer/**`、`design/**`、`design-harness/**`、`docs/iterations/W9/**` 与前端单测/E2E，保持引擎与契约零触碰。
   - **`W9-B`（`W9-4`，课程包与引擎账本升级）**：正式将课程资产升级至 `offline-course-3` 与 `glossary-3`（含 `content/learning/*`、`packages/engine/src/ontolearn_engine/learning/baselines.py` & `service.py`、`tests/fixtures/product-baselines/manifest.json` SHA-256 重算与自评/HTML 报告适配）。因触碰 `content/learning/*` 与引擎 baselines 校验，合入前严格按 **`L2`** 完整门禁（可信机械检查 + Linux 离线容器 + macOS 全量 E2E + 包内验证 + 0% 自审独立复核）执行。
4. **原型先行规范（`W9-0`）**：先完成 V2 `.pen` 第 13 组画板、`design-harness/` 沉淀与 W9 完整规划文档提交并经确认，再启动 `W9-1`–`W9-5` 编码。

---

## 二、六阶段实施路线图（`W9-0` 至 `W9-5`）

### `W9-0`：原型定稿、Design Harness 沉淀与 W9 规划提交（本阶段）

- **交付物**：
  - `design/prototypes/OntoLearn-Studio-Prototype-v2.pen` 新增第 13 组 `13A`–`13E`（`WB1Uk`、`X9liCN`、`OBCfC`、`LeoC2`、`tEa6W`）；
  - `design-harness/` 更新 Steer 记忆（`2026-12-01-w9-learning-experience-steer.md`）、共享词汇表、排版字号底线（`>= 11px`）、间距与收起态按钮同步、交互模式与四态屏幕矩阵；
  - `docs/README.md`、`docs/iterations/W9/plan.md`、`docs/iterations/W9/feature-spec.md` 及外部控制副本 `iteration-control/2026-10-21-weekly-release/w9-learning-experience-plan-20261201.md`。
- **第 13 组画板终稿一致性核定要点**（详表见 [`feature-spec.md` § 六](./feature-spec.md#六原型-13a13e-终稿一致性核定清单)）：
  - `13A` 统一 `39 词完整术语库`、`01–08 工作台（9 项检查）· 先导卡` 并剔除内部研发文案；
  - `13B` / `13C` 右侧栏默认收起且顶栏按钮同步显示 `展开右侧栏`，`Lab 3` 进度 `4/10`、`8/10` 统一 10 项口径，微图谱节点与对比盒零溢出且全文字 `>= 11px`；
  - `13C` 同屏对照采用 `Lab 4` 实心主高亮 + `Lab 5（并排对照）` 描边次级高亮；
  - `13D` 全页纯化为 `知味茶饮 · 零代码练习`（4 数据源、7 异常闭环 = `3 缺门店 + 2 负金额 + 2 悬空 #EMP-999`），编辑区 `重跑体检与推导` 采用 `Button / Secondary` 维持全屏唯一主 CTA，先导卡 `Q2` 未作答不剧透，导航 `04` 统一为 `04 质量与推导`；
  - `13E` 的 `Lab 6` Agent Harness 严格统一为民航维修工卡单场景（`MC-001234`），Layer 1–4 逐层判定至 Layer 4 `BLOCK`。
- **退出验证**：`node scripts/verify-sources.mjs`（12/12）、`node scripts/check-design-harness.mjs`、Prettier 格式校验、`node scripts/review-level.mjs`（`L1`）与 `13A`–`13E` 视觉截图核查。

### `W9-1`：四阶段学习门户重构、`Lab 1` 四象全景与 `Stage 4` 架构选型落地（`W9-A` 第一步）

- **涉及文件**：
  - 新增 `apps/desktop/src/renderer/src/learning/purple-book/`：`four-quadrants.ts`、`selection-decision-tree.ts`、`cross-paradigm-glossary.ts`、`FourQuadrantsOverview.tsx`、`QuadrantSelectorWizard.tsx`、`CrossParadigmGlossary.tsx`、`learning-architecture.css`；
  - 重构 `apps/desktop/src/renderer/src/learning/DualTrackRoadmapHeader.tsx`、`LearningWorkspace.tsx` 与 `apps/desktop/src/renderer/src/App.tsx`（`primaryView === 'learning'` 段）。
- **核心改动**：
  1. 学习首页顶部引入 **四阶段主干导航（`Map | Lab | Studio | Architect`）**；
  2. `Map` 视图展示 **紫皮书四象本体定位图（静态/动态 × 严谨/务实）** 与 **同场景四象切换卡**（知味茶饮超时客诉 / 设备高危告警）；
  3. 案例赛道切换改为**严格单轨**：选中 `Lv.1` 仅展示茶饮路线与 `Lab 1–6` 直达入口，顶部主按钮联动“从知味茶饮 Lv.1 开始”；选中 `Lv.2` 仅展示设备运维 9 步路线与主按钮“从设备运维案例开始”（同时保持 `#learning-center`、`learning-start-example` 与恰好 9 个 `learning-path-task` 的 E2E 兼容性）；
  4. `Architect` 视图落地 **交互式四象选型决策树**（3 步逐层二元排除 + 16 场景匹配表 + 3 种演进组合 + 4 大误区警示）与 **完整术语搜索 & 四社区术语翻译器**（取消 `slice(0, 8)` 硬截断）。

### `W9-2`：全流程概念微实验室矩阵（`Lab 2`–`Lab 6`）与目标真校验持久化（`W9-A` 第二步）

- **涉及文件**：
  - 新增 `apps/desktop/src/renderer/src/foundation/labs/`：`owl-characteristics-spec.ts`、`OwlSemanticsLab.tsx`、`OwaShaclDriftLab.tsx`、`DecisionLoopLab.tsx`、`AgentHarnessLab.tsx`、`micro-lab-engine.ts`；
  - 更新 `apps/desktop/src/renderer/src/foundation/FoundationSandboxPage.tsx`、`PrdConceptClinic.tsx`、`LiveTripleMiniGraph.tsx`、`foundation-types.ts`、`foundation.css`。
- **核心改动**：
  1. 升级 `00` 沙盒为 **6 大微实验室切换矩阵（`Lab 1`–`Lab 6`）**，修补旧版缺陷：按各关卡 `targetOutcome` 执行真实断言校验（不再任意添加 1 条即判完成），并在浏览器会话/内存控制器中保持跨视图切换不丢练习进度；
  2. **`Lab 2` 坏模型诊所扩展至 3 诊室**：保留“二元直连 → 事件实体化”，新增 **“TBox 概念层级与 ABox 实例混杂”**（紫皮书 8.4.2）及 **“RDF 事件实体 vs LPG 边属性对照”**（紫皮书 4.2）；
  3. **`Lab 3` OWL 语义特征互动推演台（重点）**：覆盖 **10 项微实验（OWL 7 大属性特征：传递/对称/非对称/自反/非自反/函数/反函数 + 3 组共 4 项核心公理对照：逆属性/类互斥/存在与全称量词）**，内置纯前端确定性微推演器 `micro-lab-engine.ts`，支持 POE 预测作答、拨动特性开关、实时渲染虚线推导边 / `owl:sameAs` 桥 / 红框矛盾告警与引擎边界声明；
  4. **`Lab 4`（OWA/CWA & SHACL & Schema 漂移）** 与 **`Lab 5`（Action 幂等 / 副作用级联断路器 / Writeback 同步-异步-批量）**、**`Lab 6`（Agent Harness 概念/规则/SOP/白名单四层拦截模拟）**：均配 POE 交互与双行业对照用例。

### `W9-3`：`01–08` 真实工作台协同增强（`W9-A` 第三步）

- **涉及文件**：
  - 新增 `apps/desktop/src/renderer/src/learning/StageQuadrantPill.tsx`、`TaskPrimerCard.tsx`；
  - 更新 `apps/desktop/src/renderer/src/shell/UnifiedAssistantRail.tsx`、`apps/desktop/src/renderer/src/agent/agent-panel.tsx`、`apps/desktop/src/renderer/src/App.tsx`、`apps/desktop/src/renderer/src/learning/MentorPanel.tsx`。
- **核心改动**：
  1. 在 `01–08` 工作台主区顶部放置 **`StageQuadrantPill`（本关四象坐标胶囊）**，一键可跳回对应微实验边界；
  2. 在真实工作台上方放置可折叠的 **1 分钟任务先导卡 `TaskPrimerCard`**，释放被锁在 320px 窄栏的 `readings` 与 2 道离线自评题（支持“已读/答题记录”透传至 T01 观察记录）；
  3. 在右侧 `AI 助手` Tab 顶部嵌入 **`Agent Harness` 透明护栏状态条**（展示“LLM 负责想 Proposal → 白名单 & Diff 校验负责拦 → 人工确认后提交”机制与紫皮书第 6 章链接）。

### `W9-4`：`offline-course-3` & `glossary-3` 课程包与引擎基线升级（`W9-B`）

- **涉及文件**：
  - 更新 `content/learning/course.json`、`content/learning/glossary.json`；
  - 同步镜像 `apps/desktop/src/renderer/src/learning/offline-course.json`、`apps/desktop/src/renderer/src/learning/types.ts`、`LearningWorkspace.tsx`、`MentorPanel.tsx`；
  - 更新 `packages/engine/src/ontolearn_engine/learning/baselines.py`、`service.py`、`tests/fixtures/product-baselines/manifest.json`（重算 SHA-256）；
  - 更新引擎与前端相关单测（保持旧 `offline-course-2` attempt 历史只读可加载、不迁移成绩）。
- **核心改动**：
  1. **`course.json` 升版至 `offline-course-3`**：保持 9 个实作任务 ID、检查器与四级提示不变；将 `REQUIRED_READINGS` 从 5 份扩充为 **9 份全覆盖或 8 份核心阅读**（重点补齐原缺失的 `quality` 挂载阅读《OWL/RDFS 推理与 SHACL 校验：开放世界与封闭世界的协同》，新增 `four-ontologies-map`、`rdf-vs-lpg-identity`、`palantir-action-boundary`、`agent-harness-governance`），严格通过 `READING_FORBIDDEN_FRAGMENTS` 反泄题检查；
  2. **`glossary.json` 升版至 `glossary-3`**：从 27 条扩充至 **39 条**（新增四象本体框架、本体五件套、TBox/ABox、封闭世界假设 CWA、标签属性图 LPG、图遍历、Writeback、Agent Harness、Proposal、Schema 漂移、GraphRAG，及 **OWL 七大属性特征词条组**），并为 22 个核心词条补齐可选字段 `crossParadigm`（对照 OWL / KG / Palantir / Agent）；
  3. **`commonErrors` 工程避坑升级**：按紫皮书第 3.9/4.9/5.9/6.9 节扩充 URI 漂移、动作级联死循环、源系统改字段断裂等反馈文案；
  4. **HTML 学习报告兼容**：验证 `T10` 导出包含 `courseVersion: offline-course-3` 与新增 `learningObservation` 自评记录。

### `W9-5`：属性测试、确定性门禁、Electron E2E、双视口实审与独立复核

- **测试与门禁清单**：
  1. `fast-check` 属性测试（`tests/unit/w9-micro-lab-properties.test.ts`）：验证 OWL 7 特征微推演器的幂等性、对称闭包/传递闭包收敛性、非对称/非自反矛盾不变量、选型决策树全路径覆盖（无死端）；
  2. Python 属性/契约测试（`packages/engine/tests/test_learning_baselines_v3.py`）：验证 `offline-course-3` / `glossary-3` 反泄题校验、`crossParadigm` 结构完整性及旧版本 attempt 兼容性；
  3. 确定性门禁扩展（`scripts/check-design-harness.mjs`）：将 `learning/purple-book/**` 与 `foundation/labs/**` 纳入零裸 hex、禁命令行定时器、`@ts-ignore` 扫描，并完成正向全通 + `--stdin` 负向反证；
  4. 全量 `npm run verify:sources` + `npm run check` + `npm run test:e2e`（既有 37+ 条 E2E 全绿，新增 `tests/e2e/w9-learning-experience.spec.ts` 端到端走通 `Map → Lab 3 OWL 7 特征 → 04 先导卡与体检 → Stage 4 选型器与术语翻译器`）；
  5. `1440×900` 与 `390×844` 双视口真实截图核查、`npm run package:dir && npm run release:hygiene`、`L2` 0% 自审交叉复核。

---

## 三、既有契约与 E2E 非回归保护矩阵

| 保护对象                           | 必保不变量                                                                                                                                                                                                                                                            |
| :--------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`l1-learning-vertical.spec.ts`** | `#learning-center` 在 `1024×720` / `1440×900` 内可见、包含 `'离线课程 · 无需模型 API'` 与 `'设备运维'`、`learning-start-example` 可用、`data-testid="learning-path-task"` 严格保持恰好 `9` 个。                                                                       |
| **`semantic.py` 生产边界**         | 不得私自放开 `UNSUPPORTED_OWL` 或引入 `owlrl` / 外部网络 SPARQL；微实验室必须显式标注“纯前端教学微推演，不等于生产引擎已启用”。                                                                                                                                       |
| **`source-manifest.json`**         | 12 份归档文件（含初版 `.pen` 与 PRD V0.6）SHA-256 零变动。                                                                                                                                                                                                            |
| **`design-harness/` 红线**         | renderer 零裸 hex、零 `useEffect`/定时器在 `shell/` 内、零 `待开发`/`待实现` 占位符、`ReadableBusinessDiff` 保持唯一 `<details><pre>`、全屏唯一主 CTA（重跑/并排次级动作不抢主权重）、右侧栏收起/展开按钮文案双向同步、先导卡未作答题目禁剧透、全界面字号 `>= 11px`。 |
