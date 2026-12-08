---
title: 2026-12-08 V3 第一性原理彻底重构定舵
slug: memories-2026-12-08-v3-first-principles-reconstruction-steer
description: 记录从第一性原理出发彻底重构 OntoLearn Studio 学习路径与交互流程的三项 Steer 拍板、双模同源机制与双阶梯课程体系。
chips:
  - 'Steer Confirmed'
  - 'V3 First-Principles'
  - 'Dual-Mode Anatomy + Spec'
  - 'Tea + Jinshiyuan'
---

## Rule

1. **受众与定位（Steer 1 = 兼顾业务直觉与工程师实操）**：
   - 彻底废除预置 30 词混杂下拉框拼单条实例三元组的交互；业务对象、稳定主键、数值属性、关系连线与事件实体必须由学习者直接从原始 CSV 业务表列亲手解剖产生（`Column → Object / PK / Property / Link / Event`）。
   - 同时在全部 5 阶向技术交付工程师开放双向可编辑、可确定性校验与执行的工业标准规约工作区：`OWL / RDF Turtle (.ttl)`、`SHACL (.shacl.ttl)`、`SPARQL 1.1 (.rq)`（附 LPG `Cypher` 对照）、`Palantir OSDK (.osdk.ts)` 与 `Agent Harness YAML`。
2. **课程案例双阶梯（Steer 2 = 方案一）**：
   - **阶梯一 · 五阶引导训练营（`tea-bootcamp`）**：`知味茶饮 · 全渠道会员与超时客诉闭环`（4 张业务表，12 行微缩集 + 32 行含脏数据/漂移压力集），每阶严格走通「痛点碰壁 → 亲手解剖/编写规约 → 即时试跑反证」。
   - **阶梯二 · 毕业脱拐实战（`jinshiyuan-exam`）**：`今世缘酒业 · 一物一码防窜货与黑产风控`（源自真实 27 表数据集的 6 张高信噪比脱敏核心表），撤掉保姆级步骤提示，采用 4 项自动化工程验收判据（Rubric）自动阅卷。
   - **自由工坊（`free-studio`）**：支持导入任意本地 `.csv / .tsv` 多张业务表，走通 5 阶建模并一键导出 5 份标准工程交付物。
3. **彻底重构策略（Steer 3 = 彻底重构）**：
   - 主入口 `apps/desktop/src/renderer/src/main.tsx` 直接挂载 `<V3StudioApp />`，告别旧版 `00–08` 九菜单与四层嵌套 Tab；
   - 保持 `main/`、`preload/`、`packages/contracts/`、`packages/engine/src/` 及旧 `App.tsx` 零破坏，保证安全边界与既有自动化门禁 100% 绿灯。

## Why it holds

传统下拉造句器把“已经提炼完的概念词表”直接端给学习者，导致“看不出表怎么变成概念”且把 Schema 与单行实例混为一谈。只有让学习者直接对着原始业务表列下刀、在错误主键选择下亲眼看到“两个王敏撞单”、在漏建关系时亲眼看到多跳查询断链，同时让工程师能直接手改 Turtle/SHACL/SPARQL/OSDK/YAML 并在确定性引擎上验证，才能真正打通“从业务数据学懂本体、并把概念转为工程实践”的闭环。

## When it doesn't

当需要运行旧版 V0.2 遗留的专项 E2E 用例或核验历史 PRD V0.6 基线时，旧 `App.tsx` 模块仍完整保留在仓库中供单测覆盖，但面向终端用户的桌面端入口统一由 `<V3StudioApp />` 提供。

## Where it's used

- `apps/desktop/src/renderer/src/main.tsx`
- `apps/desktop/src/renderer/src/v3/**`
- `docs/iterations/V3/plan.md` & `docs/iterations/V3/pedagogy-and-interaction-spec.md`
