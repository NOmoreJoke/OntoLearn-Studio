---
title: 2026-12-01 W9 学习主干重构、全流程概念微实验室与紫皮书体系定舵
slug: memories-2026-12-01-w9-learning-experience-steer
description: 记录用户在 Wave 9 规划阶段确认的四项 Steer 决策、Concept B 四阶段学习主干及“原型先行、一步到位规划”的交付策略。
chips:
  - 'Steer Confirmed'
  - 'Concept B'
  - 'Four-Stage Backbone'
  - 'Purple Book Integration'
---

## Rule

1. **交互重构方案（Steer 1）**：采纳 **Concept B（四阶段统一学习主干 `Map → Lab → Studio → Architect`）**，保留 W6 `AppShell`（左导览 + 中编辑器 + 右双 Tab 辅助栏）与 W7 `00 沙盒` 入口，消除旧版学习首页多赛道混杂、计数错位与阅读藏匿问题，将学习域重构为从全局认知、微实验、工程实操到架构落地的连贯主干。
2. **全流程概念互动化（Steer 2）**：不仅针对 **OWL 7 大属性特征（传递性 / 对称性 / 非对称性 / 自反性 / 非自反性 / 函数性 / 反函数性）** 与 3 组共 4 项核心类/关系公理对照（逆属性 / 类互斥 / 存在与全称量词），构成 `Lab 3` 共 **10 项微实验**，且覆盖本体全流程关键专业名词，建设 **6 大主题互动微实验室**（`Lab 1` 四象全景、`Lab 2` 三元组与坏模型 3 诊室、`Lab 3` OWL 语义特征、`Lab 4` OWA/SHACL 与映射漂移、`Lab 5` 决策闭环与 Writeback、`Lab 6` Agent 约束护栏）。所有微实验室采用 **POE（预测 → 拨动规则观察 → 实证解释）** 交互，在纯前端确定性微推演中运行，**零侵入底层生产引擎 `semantic.py` 的 RDFS/SHACL 可判定边界**，并显式展示边界声明条。
3. **一步到位分批实施节奏（Steer 3）**：在规划层面一步到位拉通 **`W9-A`（`W9-1..W9-3` 渲染层流程重构、6 大微实验室、选型器与四社区术语翻译器）** 与 **`W9-B`（`W9-4` 正式升级 `offline-course-3` / `glossary-3` / `baselines.py` / `manifest.json`、离线自评持久化与 HTML 报告归因）**，并严格按各自审查分级门禁交付。
4. **原型先行规范（Steer 4）**：延续 W6/W7 约定，先在 `design/prototypes/OntoLearn-Studio-Prototype-v2.pen` 补齐第 13 组标杆画板（`13A`–`13E`）并完成 `design-harness/` 沉淀与规划提交（`W9-0`），确认后再进入编码实现。`W9-0` 终稿一致性审计同时锁定 6 项原型铁律：
   - **全屏唯一主 CTA**：工作台编辑区与并排实验次级动作采用 `Button / Secondary` 或描边高亮，不与底栏主按钮或主实验标签抢夺视觉主权重；
   - **右侧栏开关双向文案同步**：宽屏微实验室收起右侧栏（`0px`）时，顶栏收放开关文案同步显示 `展开右侧栏`；
   - **量化口径统一**：术语库锁定为 `39 词`（`glossary-3`），`Lab 3` 锁定为 `10 项微实验`（`4/10`、`8/10`），工作台入口标注 `01–08 工作台（9 项检查）`；
   - **单域单场景纯化**：`13D` 严格绑定 `知味茶饮 · 零代码练习`（4 数据源、7 异常闭环 = 3 缺门店 + 2 负金额 + 2 悬空 `#EMP-999`）且未作答自评题不提前剧透答案；`13E` 的 `Lab 6` Agent Harness 严格使用民航维修工卡（`MC-001234`）单一闭环示例；
   - **用户态纯化文字与可读字号**：删除所有研发备注与错别标注，左侧导航 `04` 统一为 `04 质量与推导`，且全图谱节点与微组件标注文字严格保持 `>= 11px`。

## Why it holds

第一性原理下的本体学习必须走通 **“建立坐标系 → 预测观察微实验 → 真实引擎工程实操 → 问题结构选型落地”** 的完整闭环。过去只靠静态文字术语卡无法消除“函数性在开放世界下推 `sameAs` 而非报错”、“非对称必然非自反但反之不然”、“图遍历不等于逻辑推理”、“Agent 规则层不能用第二个 LLM 裁判”等高发误区。

## When it doesn't

当用户在 `01–08` 真实项目工作台操作时，生产引擎依然严格遵守 PRD 附录 C 的 RDFS 闭包 + 一阶段规则 + pySHACL 边界，任何微实验室中的 OWL 2 DL 概念演示都不得冒充生产引擎已支持 OWL-RL/DL 全量推理。

## Where it's used

- `design/prototypes/OntoLearn-Studio-Prototype-v2.pen`（`13A` `WB1Uk`、`13B` `X9liCN`、`13C` `OBCfC`、`13D` `LeoC2`、`13E` `tEa6W`）
- `docs/iterations/W9/plan.md` & `docs/iterations/W9/feature-spec.md`
