import { useState } from 'react'
import type { StudyChatController } from '../hooks/useStudyChat'
import './study-chat.css'

const DEEPSEEK_PLATFORM_URL = 'https://platform.deepseek.com'

const TEST_ERROR_HINTS: Record<string, string> = {
  API_KEY_MISSING: '请先输入并保存 DeepSeek API Key。',
  CREDENTIAL_UNAVAILABLE: '系统钥匙串加密不可用，无法保存或清除密钥。',
  AUTH_FAILED: 'API Key 无效或已过期（401/403）。',
  INSUFFICIENT_BALANCE: 'DeepSeek 账户余额不足（402）。',
  RATE_LIMITED: '请求频次受限（429），请稍后重试。',
  TIMED_OUT: '连接 DeepSeek 超时，请检查网络环境。',
  BUSY: '当前已有连接测试正在进行，请稍候。',
  PROVIDER_UNAVAILABLE: '无法连通 DeepSeek 官方端点。',
}

export function DeepSeekConfigCard({ controller }: { controller: StudyChatController }) {
  const [apiKeyInput, setApiKeyInput] = useState('')
  const { state, configBusy, configError } = controller
  const { config } = state

  async function handleSaveAndTest() {
    const trimmed = apiKeyInput.trim()
    if (trimmed.length > 0) {
      const saved = await controller.saveKey(trimmed, config.defaultModel)
      if (!saved) return
      setApiKeyInput('')
    }
    await controller.testConnection()
  }

  const effectiveErrorCode =
    configError ?? (config.lastTestStatus === 'failed' ? config.lastErrorCode : null)
  const bannerStateClass =
    configError || config.lastTestStatus === 'failed'
      ? 'failed'
      : config.lastTestStatus === 'ok'
        ? 'ok'
        : 'not-tested'

  return (
    <section
      className="deepseek-config-section"
      data-testid="deepseek-config-card"
      aria-labelledby="deepseek-config-title"
    >
      <div className="deepseek-config-head">
        <div>
          <h2 id="deepseek-config-title">DeepSeek 协同学习接入</h2>
          <p className="deepseek-config-subtitle">
            本地课程与微实验室默认离线可用；填入单个 DeepSeek API Key
            即可开启右侧协同问答与官方联网查询。
          </p>
        </div>
        <span className="deepseek-offline-pill" data-testid="deepseek-offline-pill">
          离线模式已就绪
        </span>
      </div>

      <div className="deepseek-card-body">
        <div className="deepseek-endpoint-row">
          <strong>接口端点</strong>
          <code className="deepseek-endpoint-lock">https://api.deepseek.com（已锁定）</code>
        </div>

        <label className="deepseek-field">
          <span>DeepSeek API Key</span>
          <input
            type="password"
            autoComplete="off"
            data-testid="deepseek-api-key-input"
            placeholder={
              config.hasApiKey
                ? '已加密保存（输入新 Key 可覆盖更新）'
                : '输入 sk- 开头的 DeepSeek API Key'
            }
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.currentTarget.value)}
          />
          <small>
            经系统钥匙串（OS safeStorage）加密保存在本机，绝不写入项目库、日志或导出报告。
          </small>
        </label>

        <div className="deepseek-guide-row">
          <button
            type="button"
            className="study-chat-inline-link"
            data-testid="deepseek-platform-link"
            onClick={() => void controller.openCitation(DEEPSEEK_PLATFORM_URL)}
          >
            前往 DeepSeek 开放平台申请 API Key（platform.deepseek.com）↗
          </button>
        </div>

        <div className="deepseek-model-row">
          <span>默认对话模型</span>
          <div className="deepseek-model-options">
            <button
              type="button"
              className={
                config.defaultModel === 'deepseek-flash'
                  ? 'study-chat-toggle-active'
                  : 'study-chat-toggle-idle'
              }
              aria-pressed={config.defaultModel === 'deepseek-flash'}
              disabled={configBusy}
              onClick={() => void controller.setModel('deepseek-flash')}
            >
              deepseek-flash（支持官方联网查询 · 推荐）
            </button>
            <button
              type="button"
              className={
                config.defaultModel === 'deepseek-chat'
                  ? 'study-chat-toggle-active'
                  : 'study-chat-toggle-idle'
              }
              aria-pressed={config.defaultModel === 'deepseek-chat'}
              disabled={configBusy}
              onClick={() => void controller.setModel('deepseek-chat')}
            >
              deepseek-chat（纯对话对照）
            </button>
          </div>
        </div>

        <div className="deepseek-actions-row">
          <button
            type="button"
            className="deepseek-primary-btn"
            data-testid="deepseek-save-test-btn"
            disabled={configBusy || (apiKeyInput.trim().length === 0 && !config.hasApiKey)}
            onClick={() => void handleSaveAndTest()}
          >
            {configBusy
              ? '正在验证 DeepSeek 接口…'
              : apiKeyInput.trim()
                ? '保存并测试连接'
                : '测试连接'}
          </button>
          <button
            type="button"
            className="study-chat-secondary-btn"
            data-testid="deepseek-clear-key-btn"
            disabled={configBusy || !config.hasApiKey}
            onClick={() => {
              setApiKeyInput('')
              void controller.clearKey()
            }}
          >
            清除 Key
          </button>
        </div>

        <div
          className={`deepseek-status-banner deepseek-status-${bannerStateClass}`}
          role="status"
          data-testid="deepseek-test-status"
        >
          {effectiveErrorCode ? (
            <span>
              {TEST_ERROR_HINTS[effectiveErrorCode] ?? `连接测试未通过（${effectiveErrorCode}）。`}
            </span>
          ) : config.lastTestStatus === 'ok' ? (
            <span>
              ✓ 连通测试通过 · {config.defaultModel} 可用 · 延迟 {config.lastLatencyMs ?? 0}ms ·
              本会话累计 {config.sessionTokens} tokens
            </span>
          ) : (
            <span>
              {config.hasApiKey
                ? '已保存 DeepSeek API Key，点击「测试连接」可核验服务可用性。'
                : '尚未配置 API Key，当前工作台处于完全离线轻量学习状态。'}
            </span>
          )}
        </div>
      </div>

      <div className="deepseek-guard-card">
        <h3>安全与零越权边界承诺</h3>
        <ul>
          <li>仅用于右侧多轮学习答疑与 DeepSeek 官方原生联网查询（deepseek_web_search）。</li>
          <li>
            物理隔离全部项目写入与读取工具：绝不生成 Diff、绝不触发 ChangeSet、绝不读写 SQLite
            项目数据。
          </li>
          <li>「带上当前学习主题」默认关闭，勾选后也仅传递公开课程/微实验室标题。</li>
        </ul>
      </div>
    </section>
  )
}
