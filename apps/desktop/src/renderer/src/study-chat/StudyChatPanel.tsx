import { useState } from 'react'
import type { StudyChatController } from '../hooks/useStudyChat'
import { SafeMarkdownText } from './SafeMarkdownText'
import './study-chat.css'

const ERROR_TEXT: Record<string, string> = {
  API_KEY_MISSING: '尚未配置 DeepSeek API Key。本地课程与实验室仍可继续离线使用。',
  CREDENTIAL_UNAVAILABLE: '系统安全凭据存储当前不可用，请检查系统钥匙串解锁状态。',
  AUTH_FAILED: 'DeepSeek API Key 鉴权失败（401/403），请核对 Key 是否正确有效。',
  INSUFFICIENT_BALANCE: 'DeepSeek 账户余额不足（402），请充值后再试。',
  RATE_LIMITED: '请求过于频繁（429），请稍等片刻后重试。',
  TIMED_OUT: '请求超时，已保留你的提问内容，可点击重试。',
  CANCELLED: '已停止本次回答，你的输入内容已保留。',
  BUSY: '上一轮回答尚未结束，请先等待完成或点击停止。',
  PROVIDER_UNAVAILABLE: '无法连接 DeepSeek 服务，请检查网络后再试。',
  INVALID_RESPONSE: '模型返回格式异常，请稍后重试。',
  RESPONSE_LIMIT: '返回内容超出安全长度上限，请缩小问题范围。',
}

const QUICK_PROMPTS = [
  {
    label: '通俗解释',
    prompt: '请用零代码业务人员能听懂的例子，通俗解释这个本体概念。',
    web: false,
  },
  {
    label: '联网查做法',
    prompt: '请联网查一下业界在知识图谱与本体落地时有哪些常见做法和坑？',
    web: true,
  },
  {
    label: '对比 OWL/SHACL',
    prompt: 'OWL 开放世界推理和 SHACL 封闭世界数据体检有什么本质区别？',
    web: false,
  },
] as const

export interface StudyChatPanelProps {
  controller: StudyChatController
  publicTopicTitle: string
  onOpenSettings(): void
}

function searchModeLabel(msg: { webSearchUsed?: boolean; webSearchRequested?: boolean }): string {
  if (msg.webSearchUsed) return '已联网检索'
  if (msg.webSearchRequested) return '已请求联网（未返回引用）'
  return '纯对话'
}

export function StudyChatPanel({
  controller,
  publicTopicTitle,
  onOpenSettings,
}: StudyChatPanelProps) {
  const [draft, setDraft] = useState('')
  const [webSearch, setWebSearch] = useState(false)
  const [thinking, setThinking] = useState(false)
  const [includeTopic, setIncludeTopic] = useState(false)

  const { state, sending, pendingTurn, lastTurnError } = controller
  const { config, messages } = state

  async function submitPrompt(text: string, useWebSearch = webSearch) {
    const trimmed = text.trim()
    if (!trimmed || sending) return
    const ok = await controller.sendMessage({
      message: trimmed,
      webSearch: useWebSearch,
      thinking,
      publicTopicHint: includeTopic ? publicTopicTitle : null,
    })
    if (ok) {
      setDraft('')
    }
  }

  return (
    <section
      className="study-chat-panel"
      data-testid="study-chat-panel"
      aria-label="DeepSeek 协同学习助手"
    >
      <header className="study-chat-header">
        <div className="study-chat-title-row">
          <strong>DeepSeek 协同学习</strong>
          <span className="study-chat-mode-badge" data-testid="study-chat-mode-badge">
            {config.hasApiKey ? (webSearch ? 'DeepSeek · 联网' : config.defaultModel) : '离线就绪'}
          </span>
        </div>
        <p className="study-chat-boundary-strip" data-testid="study-chat-boundary-strip">
          仅做协同学习答疑与联网查询 · 零本地项目读写
        </p>
      </header>

      {!config.hasApiKey ? (
        <div className="study-chat-offline-card" data-testid="study-chat-offline-card">
          <p>
            <strong>离线轻量学习已就绪</strong>
          </p>
          <p>
            不填任何模型 Key 也可完整使用全部课程、微实验室与工作台。若需 AI
            答疑或联网查资料，可接入单个 DeepSeek API Key。
          </p>
          <button
            type="button"
            className="study-chat-secondary-btn"
            data-testid="study-chat-open-settings"
            onClick={onOpenSettings}
          >
            去配置 DeepSeek API Key
          </button>
        </div>
      ) : (
        <>
          <div className="study-chat-messages" data-testid="study-chat-messages">
            {messages.length === 0 && !sending ? (
              <div className="study-chat-empty">
                <p>可以随时用自然语言提问本体概念，或打开「联网查询」检索公开标准与业界案例。</p>
                <div className="study-chat-quick-row">
                  {QUICK_PROMPTS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      className="study-chat-chip-btn"
                      disabled={sending}
                      onClick={() => void submitPrompt(item.prompt, item.web)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.map((msg) => (
                  <article
                    key={msg.id}
                    className={
                      msg.role === 'user' ? 'study-chat-bubble-user' : 'study-chat-bubble-bot'
                    }
                    data-testid={`study-chat-msg-${msg.role}`}
                  >
                    <span className="study-chat-role">
                      {msg.role === 'user' ? '我' : 'DeepSeek 协同学习助手'}
                    </span>
                    {msg.role === 'user' ? (
                      <p className="study-chat-user-text">{msg.content}</p>
                    ) : (
                      <>
                        <SafeMarkdownText
                          text={msg.content}
                          onOpenLink={(url) => void controller.openCitation(url)}
                        />
                        {msg.citations.length > 0 && (
                          <details
                            className="study-chat-citations"
                            data-testid="study-chat-citations"
                          >
                            <summary>联网参考来源 ({msg.citations.length})</summary>
                            <ul>
                              {msg.citations.map((cite) => (
                                <li key={cite.url}>
                                  <button
                                    type="button"
                                    className="study-chat-citation-link"
                                    onClick={() => void controller.openCitation(cite.url)}
                                  >
                                    {cite.title}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                        <p className="study-chat-usage-line" data-testid="study-chat-usage-line">
                          {[
                            msg.model ?? config.defaultModel,
                            searchModeLabel(msg),
                            msg.usage ? `${(msg.usage.durationMs / 1000).toFixed(1)}s` : null,
                            msg.usage ? `${msg.usage.totalTokens} tokens` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </>
                    )}
                  </article>
                ))}
                {sending && pendingTurn && (
                  <article className="study-chat-bubble-user" data-testid="study-chat-pending-user">
                    <span className="study-chat-role">我</span>
                    <p className="study-chat-user-text">{pendingTurn.message}</p>
                  </article>
                )}
                {sending && (
                  <article
                    className="study-chat-bubble-bot study-chat-loading"
                    role="status"
                    data-testid="study-chat-loading"
                  >
                    <span className="study-chat-role">DeepSeek 协同学习助手</span>
                    <p className="study-chat-paragraph">
                      {pendingTurn?.webSearch
                        ? 'DeepSeek 正在联网检索并整理…'
                        : 'DeepSeek 正在思考整理…'}
                    </p>
                  </article>
                )}
              </>
            )}
          </div>

          {lastTurnError && (
            <div className="study-chat-error" role="status" data-testid="study-chat-error">
              <p>
                {ERROR_TEXT[lastTurnError] ?? `请求失败（${lastTurnError}），本地学习不受影响。`}
              </p>
              {draft.trim().length > 0 && !sending && (
                <button
                  type="button"
                  className="study-chat-chip-btn"
                  data-testid="study-chat-retry-btn"
                  onClick={() => void submitPrompt(draft)}
                >
                  重试发送
                </button>
              )}
            </div>
          )}

          <div className="study-chat-composer">
            <div className="study-chat-toggles">
              <button
                type="button"
                className={webSearch ? 'study-chat-toggle-active' : 'study-chat-toggle-idle'}
                aria-pressed={webSearch}
                data-testid="study-chat-web-toggle"
                disabled={sending}
                onClick={() => setWebSearch((prev) => !prev)}
              >
                {webSearch ? '✓ 联网查询' : '联网查询'}
              </button>
              <button
                type="button"
                className={thinking ? 'study-chat-toggle-active' : 'study-chat-toggle-idle'}
                aria-pressed={thinking}
                data-testid="study-chat-thinking-toggle"
                disabled={sending}
                onClick={() => setThinking((prev) => !prev)}
              >
                {thinking ? '✓ 深度思考' : '深度思考'}
              </button>
              {messages.length > 0 && (
                <button
                  type="button"
                  className="study-chat-toggle-idle"
                  data-testid="study-chat-clear-btn"
                  disabled={sending}
                  onClick={() => void controller.clearMessages()}
                >
                  清空
                </button>
              )}
            </div>

            <label className="study-chat-topic-label">
              <input
                type="checkbox"
                data-testid="study-chat-topic-toggle"
                checked={includeTopic}
                onChange={(e) => setIncludeTopic(e.currentTarget.checked)}
              />
              <span>带上当前学习主题（仅公开页面标题：{publicTopicTitle}）</span>
            </label>

            <div className="study-chat-input-row">
              <textarea
                rows={2}
                className="study-chat-input"
                data-testid="study-chat-input"
                placeholder="问一个概念问题（零项目数据外发）…"
                value={draft}
                onChange={(e) => setDraft(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void submitPrompt(draft)
                  }
                }}
              />
              {sending ? (
                <button
                  type="button"
                  className="study-chat-secondary-btn"
                  data-testid="study-chat-cancel-btn"
                  onClick={() => void controller.cancelMessage()}
                >
                  停止
                </button>
              ) : (
                <button
                  type="button"
                  className="study-chat-secondary-btn"
                  data-testid="study-chat-send-btn"
                  disabled={draft.trim().length === 0}
                  onClick={() => void submitPrompt(draft)}
                >
                  发送
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  )
}
