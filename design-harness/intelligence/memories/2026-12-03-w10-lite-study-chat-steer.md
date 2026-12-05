---
title: 2026-12-03 W10 极简 DeepSeek 协同学习助手与轻量体验收口定舵
slug: memories-2026-12-03-w10-lite-study-chat-steer
description: 记录用户在 Wave 10 规划阶段拍板的定位回归、单一 DeepSeek 原生联网 Chatbot 边界、公开学习主题开关及 W10-2 收口策略。
chips:
  - 'Steer Confirmed'
  - 'Local-First Learning'
  - 'DeepSeek Study Chat'
  - 'Web Search Only'
---

## Rule

1. **定位回归（Steer 1）**：坚持 **本地离线轻量学习为主**。任何用户无需注册账号、无需填写模型 API Key，即可离线完整学习 `Map → Lab → Studio → Architect` 全流程与 `00–08` 工作台；AI 能力定位为**极简协同学习 Chatbot**（概念答疑 + 联网查资料），**不做任何其他事情**。
2. **单一模型接入（Steer 2）**：只接入 **DeepSeek 官方开放平台**（唯一外发端点 `https://api.deepseek.com/chat/completions`，测试态仅允许 `127.0.0.1` loopback），通过单个 OS `safeStorage` 加密保存的 API Key 驱动，界面去除多厂商模板、字段目录及复杂探测表单负担。
3. **官方原生联网与零项目越权（Steer 3）**：联网查询采用 DeepSeek 服务端原生工具 `deepseek_web_search`（路由 `deepseek-flash`），单 Key 完成检索、不引入第三方搜索 Key、不做本地网页爬虫。新的协同学习通道（`studyChat:*`）**物理隔离全部本地项目读写与写入工具**——绝不生成 Diff、绝不触发 `ChangeSet`、绝不修改 SQLite。
4. **默认关闭的公开学习主题开关（Steer 4 / 1A 确认）**：聊天输入框旁提供 **默认关闭、用户可手动勾选** 的「带上当前学习主题」开关；仅允许传递当前公开课程/微实验室标题（<=120 字），严禁附带任何本地项目实例、三元组或源表数据。
5. **W10-2 纳入与原型先行（Steer 5 / 2 纳入）**：将 `FR-1001` 同源 Markdown 学习报告导出、`App.tsx` 架构拆分与 ESLint 裸 `useEffect` 护栏固化、`W-PYI-EXIT-RACE` / `ZCode N10` 修复一并纳入 Wave 10；延续“原型第 14 组画板与规划先行、编码在后”的节奏。

## Why it holds

对于初学本体论的零代码/业务学习者而言，重型 Agent 工具编排和复杂的模型网关参数会直接制造认知障碍；同时，用户最真实的高频辅助需求仅仅是在遇到抽象概念时“问一句并联网查一下行业例子”。将 AI 收缩为单 Key DeepSeek 联网答疑 Chatbot，既保护了本地工程引擎的确定性与零污染，也让学习体验回归轻量直观。

## When it doesn't

仅当未来明确进入企业级正式项目辅助阶段（需要恢复 `FR-803` 项目提案/Diff 审查流）时，才应通过独立审批启用受控的 `ChangeSet` 草稿通道；不得在本波次的 `studyChat:*` 协同学习通道中暗渡任何项目读/写工具。

## Where it's used

- `design/prototypes/OntoLearn-Studio-Prototype-v2.pen`（第 14 组画板 `14A`、`14B`）
- `docs/iterations/W10/plan.md` & `docs/iterations/W10/feature-spec.md`
