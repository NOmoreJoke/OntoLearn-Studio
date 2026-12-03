# Wave 10（`W10`）具体功能开发方案（`feature-spec`）

> **关联迭代计划**：[docs/iterations/W10/plan.md](./plan.md)
> **设计底座**：`design-harness/intelligence/memories/2026-12-03-w10-lite-study-chat-steer.md`、`design/prototypes/OntoLearn-Studio-Prototype-v2.pen` 第 14 组画板（`14A` `L5u8PY`、`14B` `ehiNq`）
> **核心原则**：本地轻量学习为主，协同学习 Chatbot 仅接入 DeepSeek、仅提供对话与服务端原生联网查询，物理级禁止任何本地项目读写与写入行为。

---

## 一、模块拓扑与变更文件清单

```text
packages/contracts/src/
├── study-chat.ts                                        # [W10-1 新增] 极简 DeepSeek 学习聊天契约与 Zod Schema
└── index.ts                                             # [W10-1] 导出 studyChat 契约与 StudyChatBridge

apps/desktop/src/
├── preload/index.ts                                     # [W10-1] 暴露白名单 window.ontolearn.studyChat* 方法
├── main/
│   ├── study-chat/                                      # [W10-1 新增] 极简协同学习聊天主进程模块
│   │   ├── deepseek-client.ts                           # 仅允许 api.deepseek.com / 测试 loopback；构造 deepseek_web_search 请求
│   │   ├── study-chat-service.ts                        # OS safeStorage 单 Key 管理、内存多轮会话、Token/耗时轻量汇总
│   │   ├── study-chat-ipc.ts                            # studyChat:* IPC 注册与参数校验
│   │   └── url-guard.ts                                 # 外部引用链接仅放行 https:// 校验
│   └── project-transfer/                                # [W10-2] 增加 Markdown 学习报告原子发布
└── renderer/src/
    ├── App.tsx                                          # [W10-2] 拆分为 <600 行，集成受控 hooks 与 StudyChat 状态
    ├── hooks/                                           # [W10-2 新增] 收敛全部副作用与轮询
    │   ├── useProjectLifecycle.ts
    │   ├── useWorkspaceRouting.ts
    │   └── useAssistantBridge.ts
    ├── study-chat/                                      # [W10-1 新增]
    │   ├── StudyChatPanel.tsx                           # 右侧 AI 助手极简对话 UI + 联网开关 + 公开主题开关 + 引用展示
    │   ├── DeepSeekConfigCard.tsx                       # 单卡 DeepSeek API Key 配置与连通测试
    │   ├── SafeMarkdownText.tsx                         # 纯 React 节点安全 Markdown 渲染（零 dangerouslySetInnerHTML）
    │   └── study-chat.css                               # 严守 tokens.css 语义变量，零裸 hex
    ├── shell/UnifiedAssistantRail.tsx                   # [W10-1] AI 助手 Tab 切换为 StudyChatPanel
    └── transfer/TransferWorkspace.tsx                   # [W10-2] 新增 Markdown 报告导出入口

packages/engine/src/ontolearn_engine/
├── coordinator.py                                       # [W10-2] 修复 W-PYI-EXIT-RACE stdin 读取线程 teardown
└── transfer/report.py                                   # [W10-2] 同源扩展 export_markdown_report()
```

---

## 二、`studyChat` 极简契约设计（`W10-1`）

### 1. 请求与配置 DTO（纯学习、零项目数据引用）

```ts
export interface StudyChatConfigDTO {
  provider: 'deepseek'
  endpointOrigin: 'https://api.deepseek.com'
  hasApiKey: boolean
  defaultModel: 'deepseek-flash' | 'deepseek-chat'
  lastTestStatus: 'not-tested' | 'ok' | 'failed'
  lastErrorCode: string | null
}

export interface StudyChatSendArgs {
  requestId: string // UUIDv4，防重复提交与取消对齐
  message: string // 1..4000 字符
  webSearch: boolean // 开启时固定使用 deepseek-flash + deepseek_web_search
  thinking: boolean // 是否启用深度思考模式
  publicTopicHint?: string | null // 仅当用户勾选“带上当前学习主题”时允许传入公开课程/微实验标题（<=120字），默认 null
}

export interface StudyChatCitationDTO {
  title: string
  url: string // 经主进程校验为 https:// 协议
  snippet?: string
}

export interface StudyChatUsageDTO {
  durationMs: number
  promptTokens: number
  completionTokens: number
  totalTokens: number
  cachedTokens?: number
}

export interface StudyChatTurnResultDTO {
  requestId: string
  status: 'answered' | 'cancelled' | 'failed'
  model: string
  webSearchUsed: boolean
  replyText: string | null
  reasoningSummary?: string | null
  citations: StudyChatCitationDTO[]
  usage: StudyChatUsageDTO | null
  errorCode: string | null
}
```

### 2. DeepSeek 服务端联网请求体规范

- **关闭联网查询（`webSearch === false`）**：
  - `model`: 用户所选（默认 `deepseek-flash`）；
  - **绝不发送 `tools` 字段**；
  - `system` 提示词仅说明“你是本体论协同学习助手，负责用通俗精准的语言解答概念问题；不要假装能操作用户的本地项目文件”。
- **开启联网查询（`webSearch === true`）**：
  - `model`: 自动路由为 **`deepseek-flash`**；
  - `tools`: 固定且仅包含 DeepSeek 官方服务端工具：
    ```json
    [{ "type": "deepseek_web_search", "name": "deepseek_web_search" }]
    ```
  - 解析服务端返回正文与引用来源（仅保留合法 `https://` URL，剥离非法协议与内联脚本）。

### 3. 安全与隐私硬边界（不可绕过）

1. **端点死锁**：生产运行时只允许向 `https://api.deepseek.com/chat/completions` 发请求（测试态须显式传入测试注入标记才允许 `http://127.0.0.1:<port>` loopback）；拒绝任何自定义第三方 Base URL。
2. **零本地数据泄露**：`StudyChatSendArgs` 结构本身不含 `projectId`、`triples`、`snapshotId`、`sourceFiles` 等字段；勾选「带上当前学习主题」时仅允许传入受白名单长度与字符校验的公开课程/微实验标题。
3. **Key 存储隔离**：API Key 经主进程 `safeStorage` 加密存于独立私密文件，不写入项目 SQLite、不写入学习/导出报告、不返回渲染进程（渲染进程仅能读取 `hasApiKey: boolean`）。
4. **外链点击守卫**：渲染进程禁止直接使用 `<a target="_blank">` 跳转任意模型返回 URL，必须通过 `studyChat:openCitationUrl` IPC 在主进程校验 `new URL(url).protocol === 'https:'` 后调用 `shell.openExternal`。

---

## 三、`StudyChatPanel` 与 `DeepSeekConfigCard` 交互与四态矩阵

| 状态                                 | `StudyChatPanel` 表现                                                                                                                      | `DeepSeekConfigCard` 表现                                                                                               |
| :----------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| **未配置（Offline Ready）**          | 显示“当前处于离线轻量学习模式，所有课程与实验室可正常使用；接入 DeepSeek API Key 后可开启联网协同问答”，提供直达配置按钮，**绝不报红错误** | 仅展示 DeepSeek API Key 输入框（密码掩码）、官方申请指引链接（`https://platform.deepseek.com`）与「保存并测试连接」按钮 |
| **就绪空态（Ready Idle）**           | 顶部状态条（模型标识 + 「联网查询」开关 + 默认关闭的「带上当前学习主题」复选框 + 清空按钮）；中部显示 3 个快捷学习提问芯片                 | 显示“已安全加密保存至本机系统钥匙串”、最近连通状态、一键「测试连接」与「清除 Key」按钮                                  |
| **请求中（Loading）**                | 显示发送中的用户气泡 + 轻量加载指示器（联网开启时标注“DeepSeek 正在联网检索并整理…”）+ 「停止生成」按钮，禁发重复消息                      | 测试期间按钮禁用并显示“正在验证 DeepSeek 接口…”                                                                         |
| **回答成功（Answered）**             | 纯 React SafeMarkdown 渲染回答 + 可折叠「联网参考来源（N）」列表 + 底部单行轻量回执（如 `deepseek-flash · 联网 · 1.8s · 842 tokens`）      | 测试通过显示绿标与延迟（ms）                                                                                            |
| **错误 / 取消（Error / Cancelled）** | 保留用户刚才未发送成功的输入内容（不丢失输入）；显示四段式友好提示与「重试」按钮；本地离线学习完全不受影响                                 | 明确区分鉴权失败（401）、额度不足（402）、网络超时，绝不回显 Key 明文                                                   |

---

## 四、`W10-2` Markdown 学习报告与 `App.tsx` 架构拆分规格

### 1. Markdown 学习报告导出（`transfer/report.py` 与 `@ontolearn/contracts`）

- 复用 `collect()` 生成并经引擎凭据/主机路径扫描（`scan_projection` + `host_path_marker`）的同一份 `ontolearn-report-v1` 结构体：
  - **引擎与桌面同源架构决策（保留 `business3` 冻结）**：因 Wave 4 `business3/schema.json` 与 `registry.json` 处于冻结门禁不可增改 RPC 方法，桌面端 `project:exportMarkdownReport` 通过冻结方法 `project.transfer.report.prepare` 从引擎获取经脱敏、主机路径检查与版本校验的权威 `ontolearn-report-v1` 投影，在主进程调用 `@ontolearn/contracts` `renderPreparedMarkdownReport()`（经跨语言字节差分测试证明与引擎 `report.py:render_markdown()` 逐字节一致），再经 `PreparedMarkdownReportFile`（`fs.link`）原子无覆盖落盘；引擎 `report.py:export_markdown_report()` 对外提供独立汇总、渲染后字节复扫（`scan_projection` + `host_path_marker`）与差分基准 oracle；
  - **章节一致**：项目目标、能力问题、学习尝试及独立迁移成功口径、本体与数据概况、查询/验证/行为/场景结果（显式标注 `current` / `stale` / `historical` 等状态）、主要假设与待解问题；
  - **输出编码安全**：对所有动态字段执行单次换行归一化与 Markdown/GFM 分隔符转义（`\ | < > \` [ ]`），防止表格列注入、内联 HTML 注入与外链注入；
  - **原子发布**：复用 `prepared-report-file.ts` 经用户原生保存对话框写出 `.md` 文件并返回带 `SHA-256` 的不可覆盖发布回执。

### 2. `App.tsx` 拆分目标与确定性 ESLint 护栏

- 将 `App.tsx` 从 **2,495 行**拆解为：
  - `hooks/useProjectLifecycle.ts`（开库、示例、关闭、恢复与项目切换竞态控制）
  - `hooks/useWorkspaceRouting.ts`（一级门户与 `00–08` 工作台路由、抽屉与右侧栏展开/收起联动）
  - `hooks/useAssistantBridge.ts`（`MentorPanel` 与 `StudyChatPanel` 上下文状态桥接）
  - `shell/WorkspaceViewport.tsx`（纯声明式视图分发组件，零副作用）
- 在 `eslint.config.mjs` 与 `scripts/check-design-harness.mjs` 固化规则：**业务渲染组件（`hooks/` 目录外）禁止裸写 `useEffect` 与命令式定时器**，并完成“正向全仓通过 + 负向 `--stdin` 违规样本拦截”双重反证。
- 修复 `packages/engine/src/ontolearn_engine/coordinator.py` 退出阶段的 stdin 线程同步（`W-PYI-EXIT-RACE`），并在 `tests/` 补充针对性退出回归验证。

---

## 五、设计护栏与非回归硬要求

1. **Design Harness 100% 合规**：`study-chat/` 与重构后的组件全部使用 `tokens.css` 语义变量（零裸 hex）、Lucide 图标、字号 `>= 11px`、单主 CTA 权重（`StudyChatPanel` 发送按钮不抢夺工作台主编辑区 CTA）。
2. **三视口实测**：交付前完成 `1440×900`（展开/收起右侧栏）、`1100×720` 与 `390×844` 真实界面截图核查。
3. **跨波次兼容性**：既有 `39` 条 Electron E2E、`3825+` Vitest、`8454+` Pytest 与 `source-manifest.json` 12 份归档文件零回退。
