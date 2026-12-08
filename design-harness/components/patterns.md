---
title: 核心交互模式规范（Patterns）
slug: components-patterns
description: 定义双模闯关导航、统一右侧双 Tab 辅助栏、顶栏上下文与抽屉模式的组件行为边界。
chips:
  - 'GroupedCourseNav'
  - 'UnifiedAssistantRail'
  - 'ContextTopBar'
  - 'ZeroCodeProgressiveDisclosure'
---

## Rule

1. **双模闯关左侧栏（`GroupedCourseNav`）**：
   - 分三组：`门户`（`我的项目`、`学习路线图`）、`核心工作台`（按 `00 概念与语义实验室（原 00 三元组与概念沙盒） → 01 本体构建 → 02 数据映射 → 03 本体查询 → 04 质量与推导 → 05 行为定义 → 06 情景推演 → 07 迁移练习 → 08 导出与成果` 排序）、`全局设置`（`模型与隐私设置`）。
   - 未打开项目时，`00 概念与语义实验室` 可用于概念预热与微缩练习；`01–08` 正式工作台列表呈现引导空态提示或禁用态（须带 `aria-disabled` 与文字说明“打开或创建项目后可用”）。
   - 底部固定紧凑型 `本地引擎状态` 条：正常时显示绿点与版本摘要，断连/异常时高亮并提供一键检查/展开诊断。
2. **统一右侧辅助栏（`UnifiedAssistantRail`）**：
   - 默认宽度 `320px`，支持顶栏开关收起为 `0px`；展开态顶栏按钮显示 `收起右侧栏`，收起态（如 `13B` / `13C` 宽屏实验模式）必须同步切为 `展开右侧栏`。展开时顶部提供标准 `role="tablist"`：`课程导师`（`MentorPanel`）与 `AI 助手`（`AgentPanel`）。
   - 两个 Tab 切换时使用 CSS 显隐或受控挂载策略保持未提交输入框草稿与已展开提示状态；从学习路线图点击某关卡进入模块时，自动展开右侧栏并切换至 `课程导师` Tab。
3. **顶栏与上下文抽屉（`ContextTopBar` + `WorkspaceDrawers`）**：
   - 检查点恢复（`ProjectCheckpointRestorePanel`）与后台任务列表（`durable-job`）不再平铺在工作台下方或上方，改为顶栏两个带计数徽标的胶囊按钮，点击后以右侧/顶部抽屉展开。
   - **单一主动作原则**：任何弹出抽屉内的操作不得抢夺中间编辑区主按钮的视觉权重。
4. **零代码双视图渐进揭露（`ZeroCodeProgressiveDisclosure`）**：
   - 在 `01 本体构建` 顶部提供 `[零代码业务视图 (推荐) | 标准 RDF/IRI 视图]` 分段切换：零代码视图隐藏裸 `<urn:...>`、技术术语与裸 `JSON.stringify` `<pre>`，以紧凑前缀胶囊、下拉造句器与 `ReadableBusinessDiff` 三列对比表作为默认呈现；同时保留一键切回标准 RDF/IRI 视图与折叠展开底层原文的双通道，不得以伪造/丢失底层三元组为代价换取可读性。
5. **四阶段学习主干与单轨筛选（`FourStageLearningBackbone`）**：
   - 学习门户（`learning`）按 `① 建立坐标 Map → ② 概念微实验室 Lab → ③ 真实引擎实操 Studio → ④ 架构选型 Architect` 组织；案例切换严格遵循单轨渲染（选定赛道后主行动按钮与阶段引导随当前赛道同步），同时兼容保留既有 `data-testid="learning-path-task"`（9 个）与 `learning-start-example` 回归契约。
   - 在 `01–08` 真实工作台顶部展示可折叠的 `TaskPrimerCard`（1 分钟先导卡 + 离线自评）与 `StageQuadrantPill`（四象坐标胶囊），不再把关键概念阅读藏匿于 320px 窄栏折叠区；右侧 `AI 助手` Tab 顶部展示 `Agent Harness` 四层透明护栏条。
   - **工作台协同单主 CTA 与防剧透底线**：展开 `TaskPrimerCard` 时，仅底栏主行动按钮允许使用 `--accent-primary` 实心主样式，工作台编辑区内的重跑/触发按钮（如 `重跑体检与推导`）须降级为 `Button / Secondary`；未作答自评题（如 `Q2 待答`）仅呈现题干与选项，严禁提前泄出答案；界面面向终端用户，严禁残余内部研发备注或测试标识。
6. **全流程概念微实验室与诚实边界（`InteractiveConceptMicroLab`）**：
   - `00 概念与语义实验室` 内所有专业名词微实验统一采用 **POE 三段式交互（预测 Predict → 拨动开关观察 Observe → 实证解释 Explain）** 与实时图谱反馈，且必须显式附带**引擎边界声明条**，清楚区分“教学微推演（含 OWL 7 特征 / LPG 遍历 / Writeback 断路器 / Agent Harness）”与“本机 `01–04` 生产引擎边界（RDFS + 一阶段规则 + pySHACL）”，严禁误导用户以为生产引擎已开放 OWL DL/RL 推理或外部系统写回。
   - **微实验量化口径与并排高亮约束**：`Lab 3` 固定为 `10 项微实验`（OWL 7 大属性特征 + 3 组共 4 项核心公理对照），进度胶囊严格计数 `x / 10`；当两项微实验并排对照呈现（如 `13C` 同屏对照 `Lab 4` 与 `Lab 5（并排对照）`）时，仅主激活实验标签使用实心主色填充，并排对照标签采用描边次级高亮；实时微图谱节点与对比容器须留足内边距严禁边界溢出，且所有节点/徽标字号 `>= 11px`。
7. **V3 双模态第一性原理工作台模式（`V3StudioShell` + `ColumnAnatomyBoard` + `BiDirectionalSpecEditor` + `ProveItRunner`）**：
   - **`V3StudioShell`**：顶部 56px 语境条（赛道切换 + 视角切换 `[双模同屏 | 专注业务解剖 | 专注工程师代码]` + 工程包导出 + 右侧参考栏双向收放）+ 五阶认知跃迁步进条（`1 解剖业务表 → 2 立规与推理 → 3 多跳穿透查询 → 4 决策与行动 → 5 智能体护栏`）+ 中央工作区 + 右侧 `320px`（可收起至 `0px`）参考与自动阅卷栏。
   - **`ColumnAnatomyBoard`**：左侧直接展示原始 CSV 源表列，学习者点选列名即可决定“提炼为业务对象（并指定主键）/ 归入属性 / 升级为关联 Link”，严禁预先塞入与源表脱节的 30 词大杂烩下拉框。
   - **`BiDirectionalSpecEditor`**：与可视化画布同源双向同步的标准代码编辑器（OWL Turtle / SHACL Turtle / 只读 SPARQL 1.1 / Palantir OSDK TypeScript / Agent Harness YAML），每次点击同步均做语法解析与行号级报错。
   - **`ProveItRunner`**：每阶内置“痛点碰壁微演示（Break）”与“即时数据试跑反证（Prove）”，直接高亮主键碰撞行、Schema 漂移缺失列、SHACL 违规源行、SPARQL 多跳子图与 Harness 四层拦截轨迹。

## Why it holds

将高频导航、低频管理、辅助陪练与编辑器本身拆清职责边界，可使 `1440×900` 视口下编辑器有效工作面积提升约 40%–60%。

## When it doesn't

当发生致命连接中断（`connection` 离线对账）或工作区冻结（`workspaceFrozen`）时，必须在工作区中心显式覆盖可恢复操作提示，不得藏在抽屉内。

## Where it's used

- `design/prototypes/OntoLearn-Studio-Prototype-v2.pen`（`Component / AppShell`、`11 V2*`、`12 W7*` 与 `13 W9*` `13A`–`13E` 标杆画板）
- `apps/desktop/src/renderer/src/shell/`（`W6-1` / `W6-2` 创建）
- `apps/desktop/src/renderer/src/learning/purple-book/` 与 `apps/desktop/src/renderer/src/foundation/labs/`（`W9` 创建）
