# OntoLearn Studio V3.0 第一性原理重构迭代计划

> **基准**：`origin/main` (`112290e2` / `v0.2.0`)
> **工作树**：`.worktrees/V3-first-principles-studio` · 分支 `feature/v3-first-principles-studio`
> **依据**：《本体论紫皮书：四种本体的技术本质、实践案例与选型决策》、Palantir 官方博客系列（#1 / #3 / #5 / #6 / #8）、《企业本体论 4.3》与知爻 AIP 会员建模实战数据集。

## 一、核心定舵结论

1. **受众与定位**：兼顾零代码业务顾问直觉与技术交付工程师标准规约实操（`业务表列解剖 ⇄ 标准 OWL / SHACL / SPARQL + Cypher / OSDK / Harness YAML 双向同源`）。
2. **双阶梯课程体系 + 自由工坊**：
   - **阶梯一（`tea-bootcamp`）**：知味茶饮 4 表（12 行微缩集 + 32 行脏数据/Schema 漂移压力集）五阶带脚手架引导训练营。
   - **阶梯二（`jinshiyuan-exam`）**：今世缘一物一码防窜货与黑产风控 6 表（`obj_dealer`、`obj_terminal`、`obj_bottle_unit`、`fact_bottle_scan`、`obj_member`、`act_risk_case`）脱拐毕业大考，配备 4 项自动化工程验收判据（Rubric）。
   - **自由工坊（`free-studio`）**：支持拖入/粘贴用户本地任意多张 CSV/TSV 业务表走通五阶建模，并导出全套 5 份标准工程交付物。
3. **彻底重构与安全隔离策略**：
   - 渲染入口 `apps/desktop/src/renderer/src/main.tsx` 直接切换挂载 `<V3StudioApp />`，彻底告别旧版 `00–08` 九菜单与四层嵌套 Tab；
   - 保持 `apps/desktop/src/main/**`、`apps/desktop/src/preload/**`、`packages/contracts/**`、`packages/engine/src/**`、归档锁文件及旧 `App.tsx` 零改动，确保 Electron 安全沙箱、CSP 与存量门禁全绿。

## 二、架构分层

- `apps/desktop/src/renderer/src/v3/kernel/`：纯 TypeScript 确定性语义与决策内核（零 DOM/React/Electron 依赖），包含 CSV RFC-4180 解析、双向 OWL Turtle 解析与序列化、字符串主键保真水合与碰撞/漂移检测、OWA 前向链推理机（附 Proof 证据链）、CWA SHACL 闭口校验、只读 SPARQL 1.1 查询引擎（含安全写禁令与子图高亮）、Palantir OSDK Action 沙盘对比与 Agent Harness 4-Layer YAML 求值器。
- `apps/desktop/src/renderer/src/v3/curricula/`：茶饮引导数据、今世缘防窜货 6 表数据与 4 项自动化阅卷函数、紫皮书四象与 24 词四社区对照词典。
- `apps/desktop/src/renderer/src/v3/components/` & `stages/`：五阶双模态交互界面。
- `scripts/check-v3-guardrails.mjs` & `tests/unit/v3-*.test.ts` & `packages/engine/tests/test_v3_standards_conformance.py` & `tests/e2e/v3-first-principles-studio.spec.ts`：确定性架构门禁、fast-check 属性测试、Python RDFLib/pySHACL 标准一致性差分测试及真实 Electron 双视口 E2E 验收。
