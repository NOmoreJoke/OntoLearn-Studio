---
title: 设计决策记忆索引
slug: intelligence-memories
description: 汇总已由用户明确拍板的 UI 与交互偏好，后续会话无需重复追问。
chips:
  - 'Steer Memories'
---

## Rule

所有已经由用户拍板的界面品味、布局结构与范围边界决策，必须作为原子 Record 存放在 `design-harness/intelligence/memories/` 下并在开工前读取：

- [2026-11-25 W6 核心壳层与菜单重构定舵](./memories/2026-11-25-w6-steer-decisions.md)：确定 Concept A+B 融合菜单、右侧双 Tab 合并以释放中间编辑器宽度、同步建立 Design Harness 与全模块视觉精修，以及“先更新 `.pen` 原型，再设迭代计划”的执行顺序。
- [2026-11-26 W7 零代码底层概念沙盒与会员订单场景定舵](./memories/2026-11-26-w7-zero-code-steer.md)：确定完全零代码 BA/PM 受众定位、6 步底层三元组概念沙盒、Lv.1 茶饮会员与门店订单双规模仿真数据集、`Concept A+B + Concept C` 零代码辅助轮方案，以及先提交设计方案到 Git 的交付节奏。
- [2026-12-01 W9 学习主干重构、全流程概念微实验室与紫皮书体系定舵](./memories/2026-12-01-w9-learning-experience-steer.md)：确定 `Concept B` 四阶段学习主干（`Map → Lab → Studio → Architect`）、覆盖全流程专业名词与 OWL 7 大语义特征的 6 大 POE 微实验室（零侵入生产引擎）、`W9-A` + `W9-B` 一步到位规划与原型先行节奏。
- [2026-12-03 W10 极简 DeepSeek 协同学习助手与轻量体验收口定舵](./memories/2026-12-03-w10-lite-study-chat-steer.md)：确定本地离线轻量学习为主、单一 DeepSeek API 接入、官方原生 `deepseek_web_search` 联网查询、零项目读写与写入提案隔离、默认关闭的公开学习主题开关（`1A`）及 `W10-2` 收口纳入。
- [2026-12-08 V3 第一性原理彻底重构定舵](./memories/2026-12-08-v3-first-principles-reconstruction-steer.md)：确定“业务表列直接解剖 ⇄ 标准 OWL/SHACL/SPARQL/OSDK/Harness 规约”双模同源工作台、“茶饮五阶训练营 → 今世缘防窜货毕业大考 → 自有 CSV 自由工坊”双阶梯架构，以及主入口彻底重构切换至 `<V3StudioApp />`。

## Why it holds

避免后续子任务或新对话反复就同一导航方案或侧栏布局向用户重新提问。

## When it doesn't

若用户主动提出推翻某项已记录的视觉方案，应新增日期化的记忆文档并标记旧文档为已被取代。

## Where it's used

- `design-harness/intelligence/memories/2026-11-25-w6-steer-decisions.md`
- `design-harness/intelligence/memories/2026-11-26-w7-zero-code-steer.md`
- `design-harness/intelligence/memories/2026-12-01-w9-learning-experience-steer.md`
- `design-harness/intelligence/memories/2026-12-03-w10-lite-study-chat-steer.md`
- `design-harness/intelligence/memories/2026-12-08-v3-first-principles-reconstruction-steer.md`
