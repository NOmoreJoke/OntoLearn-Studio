# 更新日志（Changelog）

本文件按 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 规范记录 **OntoLearn Studio** 的主要版本演进。

## [0.2.0] - 2026-12-02

聚焦学习认知体系升级与社区交付体验优化：完整落地《本体论紫皮书》四象本体体系、6 大主题全流程概念微实验室矩阵、`offline-course-3` / `glossary-3` 离线课程升级，并修复 Apple Silicon 社区 DMG 启动报错与加固门禁策略。

### 新增（Added）

- **紫皮书四象学习主干与交互式架构选型（Wave 9）**：
  - 将学习中心重构为连贯的四阶段主干导航 **`Map → Lab → Studio → Architect`**，新增四象本体定位图（静态/动态 × 严谨/务实）与双行业同场景对比切换。
  - 新增交互式四象选型决策树（3 步逐层二元排除 + 16 场景匹配表 + 演进组合与误区警示），并上线全量 **39 词完整术语库** 搜索与四社区术语翻译器（OWL / KG / Palantir / Agent）。
- **全流程 POE 概念微实验室矩阵（`Lab 1`–`Lab 6`，Wave 9）**：
  - `00 三元组与概念沙盒` 升级为 6 大微实验室切换矩阵，支持基于目标成果的真实断言校验与跨视图进度持久化；`Lab 2` 坏模型诊所扩充至 3 诊室（含 TBox/ABox 混杂与 RDF 事件实体 vs LPG 边属性对照）。
  - 新增 `Lab 3` OWL 语义特征互动推演台：覆盖 10 项微实验（OWL 7 大属性特征 + 逆属性 / 类互斥 / 存在与全称量词公理），采用“先预测 → 拨动开关观察 → 实证解释（POE）”纯前端确定性微推演，零侵入生产引擎 `RDFS 闭包 + 单阶段受控规则 + pySHACL` 可判定边界。
  - 新增 `Lab 4`（OWA/CWA & SHACL & Schema 漂移）、`Lab 5`（Action 幂等 / 副作用级联断路器 / Writeback 权衡）与 `Lab 6`（Agent Harness 概念/规则/SOP/白名单四层护栏沙箱）。
- **`01–08` 真实工作台协同增强与课程资产升级（`offline-course-3` & `glossary-3`）**：
  - 工作台主区顶部新增 **`StageQuadrantPill`**（本关四象坐标胶囊）与可折叠 1 分钟 **`TaskPrimerCard`**（先导概念卡与离线自评），右侧 `AI 助手` 嵌入 **`Agent Harness` 透明护栏状态条**。
  - 课程包升版至 `offline-course-3`（7 个任务挂载 10 份阅读，严格通过反泄题校验）与 `glossary-3`（39 词条含 33 项四社区 `crossParadigm` 对照），保持历史 `offline-course-2` attempt 只读兼容。
- **社区门面文档与模板完善（PR #41）**：上线双语 `README.md` / `README.en.md`、`CONTRIBUTING.md`、`SECURITY.md`、仓内文档索引 `docs/README.md` 及 GitHub Issue/PR 模板。
- **验证与门禁扩展**：新增 `fast-check` 微推演与决策树属性测试、Python `v3` 基线反泄题与回放测试，以及 `1440×900` / `390×844` 双视口 Electron E2E 全链路校验。

### 修复与安全加固（Fixed & Hardened）

- **macOS 社区 DMG 递归 ad-hoc 签名修复**：`.github/workflows/release.yml` 无商业签名凭据回退参数从 `-c.mac.identity=null` 切换为 `-c.mac.identity=-`，封签内部框架/Helper/`Info.plist` 与资源，解决 Apple Silicon Gatekeeper 报错“已损坏”；同步更新中英文 `README` 首次启动引导。
- **Wave 9 审查收敛（`R1..R8`）**：旧版 `offline-course-2` 已完成任务记录阅读/自评观测时保留原 attempt、仅对未完成任务滚动至 `offline-course-3`；`report_record` 引入 `_UNSET` 哨兵区分显式 `None`；移出 `setState` updater 内副作用，并差异化 Lab 5/Lab 6 及 10 项 OWL 边界声明。
- **审查策略硬底线加固**：将 `scripts/release/**`、`scripts/run-w5-packaged-release-hygiene.py` 与 `scripts/check-design-harness.mjs` 纳入 `.github/review-policy.json`、`IMMUTABLE_L2_PATTERNS` 与 `M6` 审查清单。

### 说明（Notes）

- `v0.2.0` 仍为社区发行构建（macOS 采用递归 ad-hoc 签名、Windows 采用未签名 NSIS 安装包），外部正式商业签名/公证与纯净目标真机验收（`H1..H10`）保持独立跟踪与门禁隔离。

## [0.1.0] - 2026-11-27

首个公开开源版本，完整交付零代码本体概念预热、全链路语义工程工作台、双平台桌面安装包与自动化发布流水线。

### 新增（Added）

- **零代码概念沙盒与双案例仿真体系（Wave 7）**：
  - 新增 `00 三元组与概念沙盒`：提供 6 步零代码闯关交互与 PRD 四色圈词 / 坏模型重构诊所。
  - 新增 `Lv.1 知味茶饮 · 全渠道会员与门店订单履约` 仿真课程与 `10 行微缩集 / 80 行含脏数据压力集` 一键切换，完整保留 `Lv.2 智能工厂` 工程迁移案例。
  - `01 本体构建` 新增 `[零代码业务视图 | 标准 RDF/IRI 视图]` 切换、自然语言下拉造句器与三列可读变更预览（`ReadableBusinessDiff`）。
- **Design Harness 与双模 UI 壳层（Wave 6）**：
  - 升级 V2 原型与四层 `design-harness/` 设计底座，引入确定性设计门禁脚本（`scripts/check-design-harness.mjs`）。
  - 统一左侧工作台导航与右侧 `[课程导师 | AI 助手]` 边栏及顶栏快照/检查点抽屉。
- **全链路本体工程工作台（Waves 1–5）**：
  - 落地 `01 本体构建`、`02 数据映射`（CSV / XLSX）、`03 本体查询`（本地只读 SPARQL 与可视化构造、历史快照重跑）、`04 质量与推导`（pySHACL 校验与 RDFS 闭包/单阶段受控规则推导）、`05 行为定义`、`06 情景推演`、`07 迁移练习`、`08 导出与迁移`（`.zip` 整包迁移、检查点整库恢复、离线 HTML 报告）。
  - 落地 `B1a/B1b` 项目生命周期与快照失效追踪、`L1/Lq` 离线学习账本与课程验收闭环、`I06` 可选模型网关（`safeStorage` 加密凭据 + 脱敏外发预览 + 人工确认）。
- **底层安全架构与常驻语义引擎（I01–I04）**：
  - 常驻受监管 Python 3.12 协调器（`RDFLib` + `pySHACL` + SQLite 单库原子事务与 Writer Lease），支持 `ExecutionJob` 取消与主进程崩溃/无响应恢复。
  - 启用 `contextIsolation`、`sandbox`、方法级白名单 Preload 桥与开发/生产双态严格 CSP（零 `unsafe-inline` / `unsafe-eval`）。
- **开源协议与双平台桌面发布（Wave 8）**：
  - 采用 **Apache License 2.0** 开源，补全 `licenses/NOTICE` 与第三方依赖原始许可文本。
  - 补全 macOS（`icon.icns`）、Windows（`icon.ico`）与 Linux（`icon.png`）应用图标，配置 NSIS 自定义安装目录与 GitHub Releases 双平台（`macOS arm64 .dmg` + `Windows x64 .exe` + `SHA256SUMS.txt`）自动构建工作流。
