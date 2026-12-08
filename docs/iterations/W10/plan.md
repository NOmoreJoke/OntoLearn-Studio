# Wave 10（`W10`）迭代更新计划：极简 DeepSeek 协同学习助手与轻量体验收口

> **前置基准**：`origin/develop` @ `112290e2`（已合入 Waves 0–9 与社区版 `v0.2.0`）。
> **规划工作树与分支**：`.worktrees/W10-0-plan-and-hygiene` · `docs/w10-0-plan-and-hygiene`。
> **设计北极星**：`design/prototypes/OntoLearn-Studio-Prototype-v2.pen`（第 13 组 `13A`–`13E` + 新增第 14 组 `14A` `L5u8PY`、`14B` `ehiNq`）与 `design-harness/`。
> **归档与隔离红线**：严禁修改只读主目录 `OntoLearn-Studio`（`112290e2`）及任何既定冻结 worktree；严禁修改 `docs/source-manifest.json` 锁定的 12 份归档源文件（含初版 `OntoLearn-Studio-Prototype.pen` 与 PRD V0.6 原文）。

---

## 一、已确认 `Steer` 与 `Concept` 核心决策（2026-12-03 用户定舵）

1. **产品核心定位：本地离线轻量学习为主，极简协同学习 Chatbot 为辅**
   - 软件核心价值保持“**本地优先、零账号、默认纯离线完成全部本体课程与 `00–08` 工作台学习**”；
   - 当用户希望联网请教概念或查行业资料时，可在右侧 **`AI 助手`** 启用极简协同学习 Chatbot，**不做任何其他事情**。
2. **唯一模型供应商：仅接入 DeepSeek 官方开放平台**
   - 模型接入收敛为单一的 **DeepSeek API Key** 专属配置（唯一允许外发域名 `https://api.deepseek.com/chat/completions`，本地自动化测试仅允许 `127.0.0.1` loopback）；
   - 不做多厂商路由、不做复杂字段目录映射或自定义端点模板，降低学习者上手心智负担。
3. **联网查询方案：官方服务端原生 `deepseek_web_search`（单 Key、客户端零爬虫）**
   - 用户打开聊天栏内的 **「联网查询」开关** 后，主进程将对话路由至支持服务端联网工具的 `deepseek-flash` 模型，并附带 DeepSeek 原生服务端工具 `deepseek_web_search`（及可选 `deepseek_read_url`）；
   - 全部搜索、页面抓取与引用拼接在 DeepSeek 服务端完成，**无需用户申请任何第三方搜索引擎 Key**，客户端不做 HTML 爬虫；返回链接仅经主进程 `https://` 白名单校验后才允许外部打开。
4. **物理级安全隔离（“不做任何其他事”铁律）**
   - 新的协同学习对话通道（`studyChat:*`）**零本地工具注入**（绝不注册 `ontology_*`、`mapping_*`、`query_*`、`quality_*`、`behavior_*`、`scenario_*` 等任何本地读写工具）；
   - **零项目 SQLite 写入、零 ChangeSet 触发、零 Diff 弹窗、零本地文件读取**；API Key 复用 OS `safeStorage` 加密存储，会话记录默认仅保留在内存（可一键清空）。
   - **默认关闭的公开学习主题附带开关（`1A` 确认）**：提供默认关闭、用户可显式勾选的「带上当前学习页主题」小开关；开启时仅附带公开课程/微实验室名称与核心概念标题（如“当前学习主题：Lab 3 OWL 传递性”），**绝不读取或外发任何本地项目实例/三元组/数据源内容**。
5. **`W10-2` 纳入 Wave 10 收口（`2 纳入` 确认）**
   - 同步落地三项轻量减债与实用扩展：**① `FR-1001` P1 Markdown 学习报告导出**（同源复用 `ontolearn-report-v1`）、**② `App.tsx` 架构拆分与 ESLint `useEffect` 护栏**（2,495 行 → `<600 行`）、**③ 稳定性与护栏修补**（`W-PYI-EXIT-RACE` 引擎退出 teardown 同步与 `ZCode N10` 导师按钮就绪态联动）。

---

## 二、四阶段实施路线图（`W10-0` → `W10-3`）

### `W10-0`：极简原型、规范落盘、文档小修与低危依赖升级（本阶段）

- **交付物（文档分支 `docs/w10-0-plan-and-hygiene`，`L1`）**：
  - `docs/iterations/W10/plan.md` 与 `docs/iterations/W10/feature-spec.md`（外部控制副本同步至 `iteration-control/2026-10-21-weekly-release/w10-lite-study-chat-plan-20261203.md`）；
  - `design-harness/` 沉淀 `2026-12-03-w10-lite-study-chat-steer.md` 及共享词汇表 / 模式 / 四态屏幕矩阵更新；
  - `design/prototypes/OntoLearn-Studio-Prototype-v2.pen` 已新增第 14 组标杆画板（`14A` `L5u8PY` 极简 DeepSeek 协同学习助手面板、`14B` `ehiNq` DeepSeek 专属接入卡）；
  - 修复 `v0.2.0` 遗留文档小修（`CHANGELOG.md` `crossParadigm` 实测 `33` 组修正、双语 `README` 与 `.github/ISSUE_TEMPLATE/bug.yml` `0.2.0` 示例、更新 `docs/README.md`）；
  - 核验并安全清理已合入 `origin/main` 且 `dirty=0` 的近期 `W6`–`W9` 历史工作树（9 个）。
- **独立依赖升级 PR（`chore/w10-0-deps-low-risk`，`L2`）**：
  - 仅合入经筛选的低危升级：`electron-builder` (`26.15.3 → 26.18.0`)、`typescript-eslint` (`8.71.2 → 8.72.0`) 及兼容的 GitHub Actions 升级（跳过 `electron 45.0.0`、`@types/node 26.6.5`、`typescript 7.0.2` 等大版本/跨 Node 运行时升级）；
  - 本地通过 `npm ci`、`verify:sources`、`check-design-harness`、`npm run check` 与 `package:dir && release:hygiene`。

### `W10-1`：极简 DeepSeek 协同学习 Chatbot + 原生联网查询（`L2`）

- **涉及模块**：
  - **契约与 Preload**：新增 `packages/contracts/src/study-chat.ts` 与 `studyChat:*` 受限 IPC 白名单（`studyChat:getConfig`、`studyChat:saveKey`、`studyChat:clearKey`、`studyChat:testConnection`、`studyChat:send`、`studyChat:cancel`、`studyChat:clear`），严格 Zod 参数校验；
  - **主进程轻量服务**：新增 `apps/desktop/src/main/study-chat/`（`deepseek-client.ts`、`study-chat-service.ts`、`study-chat-ipc.ts`、`url-guard.ts`），复用 OS `safeStorage` 加密存储单 DeepSeek Key，强制锁定官方端点 `https://api.deepseek.com/chat/completions`（测试仅放行 `127.0.0.1` loopback），支持 `deepseek_web_search` 联网开关、引用链接提取、轻量耗时/Token 计数回显、随时取消与外部 `https://` 链接白名单打开；
  - **渲染层界面做减法**：
    - 新增 `apps/desktop/src/renderer/src/study-chat/StudyChatPanel.tsx`（接入 `UnifiedAssistantRail` 的 **`AI 助手` Tab**）：未配置引导态 / 多轮安全 Markdown 气泡 / 「联网查询」开关胶囊 / 默认关闭的「带上当前学习主题」开关 / 快捷提问芯片 / 来源引用折叠条 / 轻量耗时与 Token 单行回显；
    - 简化 `ModelPanel.tsx`（或新增 `DeepSeekConfigCard.tsx` 供全局设置入口优先展示）：突出单 DeepSeek API Key 接入、连通性测试与隐私边界说明，彻底隐藏多厂商/字段目录表单心智噪音（同时保持既有合约测试兼容）。

### `W10-2`：Markdown 报告导出、前端重构与高优稳定性修补（拆 `L1` 前端 + `L2` 引擎/主进程）

- **PR A — 前端 `App.tsx` 瘦身与 ESLint 护栏（`L1`）**：
  - 将 2,495 行 `apps/desktop/src/renderer/src/App.tsx` 按领域拆分为 `hooks/useProjectLifecycle.ts`、`hooks/useWorkspaceRouting.ts`、`hooks/useAssistantBridge.ts` 与 `shell/WorkspaceViewport.tsx`，目标 `App.tsx < 600 行`；
  - 收敛 `App.tsx` 与 `OntologyMainlinePage.tsx:34` 的存量裸 `useEffect`/`rAF` 至 `hooks/`，在 ESLint 固化禁止业务组件裸写 `useEffect` 规则并做正/负向 `--stdin` 双重反证；
  - 闭合 `ZCode N10`（`AgentSidebar` / `MentorPanel` 本地按钮与 `learningCtl` 就绪态联动）并清理 `TransferPanel.tsx` 过时死分支文案。
- **PR B — Markdown 学习报告导出与引擎退出修补（`L2`）**：
  - `packages/engine/src/ontolearn_engine/transfer/report.py` 新增 `export_markdown_report()`：与 `ontolearn-report-v1` 共享同一投影结构，严格纯文本转义防 Markdown/HTML 注入，保留课程版本（`offline-course-3`）、任务完成与结果过期标记，复用 `credential_scan` 零凭据检查；
  - `apps/desktop/src/main/project-transfer/` 与 `TransferWorkspace.tsx` 新增 `.md` 报告原子导出（输出 `TransferPublicationReceiptDTO` + SHA-256）；
  - 修复 `W-PYI-EXIT-RACE`：`packages/engine/src/ontolearn_engine/coordinator.py` `serve()` 退出阶段显式同步收敛 stdin 读取线程，消除 Linux PyInstaller `Py_FinalizeEx` 偶发 `SIGSEGV (-11)`。

### `W10-3`：防愚弄属性测试、Loopback E2E 与 `v0.3.0` 社区版发布

- **测试与安全反证**：
  - `fast-check` 属性测试（`tests/unit/w10-study-chat-properties.test.ts`）：验证任意输入下发往 DeepSeek 请求体绝不含本地项目读写/写库工具、关闭联网开关时 `tools` 恒为空、默认关闭「带上当前学习主题」时请求体不含主题前缀、日志与错误栈零 Key 泄露、外链校验拒绝所有非 `https://` URL；
  - Python `Hypothesis` 属性测试（`packages/engine/tests/test_w10_markdown_report.py`）：验证 Markdown 报告与 HTML 报告同源计数守恒、特殊字符转义防注入、零敏感字段泄露；
  - `tests/e2e/w10-study-chat.spec.ts`：真实 Electron + loopback DeepSeek 端到端走通未配置引导、保存 Key、普通问答、开启联网查询带引用、点击外链拦截、取消与超时降级、导出 `.md` 报告；
  - `1440×900`、`1100×720` 与 `390×844` 三视口真实截图核查 + `package:dir` / `release:hygiene` + `L2` 0% 自审交叉复核 + 三平台 CI 全绿后发布 `v0.3.0`。

---

## 三、既有契约与非回归保护矩阵

| 保护对象                   | 必保不变量                                                                                                                                 |
| :------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| **`source-manifest.json`** | 12 份归档文件（含初版 `.pen` 与 PRD V0.6）SHA-256 零变动。                                                                                 |
| **本地离线体验（W7/W9）**  | 不配置 DeepSeek Key 时，离线课程、`Map → Lab → Studio → Architect`、`00–08` 工作台与 `MentorPanel` 100% 正常工作，零阻断弹窗。             |
| **既有测试与选择器**       | `nav-step-00..08`、`learning-center`、`learning-path-task`（恰好 9 个）及既有 39 条 Electron E2E 全绿通过；既有 I06 网关契约单测不被破坏。 |
| **外部发布诚实边界**       | 社区版 `v0.3.0` 继续保持 `H1..H10` 外部非代码 HOLD 独立跟踪，不将社区无签名构建或 loopback 探针冒充正式商业验收。                          |
