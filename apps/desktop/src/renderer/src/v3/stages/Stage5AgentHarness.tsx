import { useMemo, useState, type JSX } from 'react'
import { V3Icon } from '../components/V3Icon'
import type { WorkbenchPerspective } from '../components/V3TopBar'
import {
  evaluateProposalWithHarness,
  parseYamlToHarness,
  serializeHarnessToYaml,
} from '../kernel/action-and-harness'
import type {
  AgentHarnessSpec,
  AgentProposalInput,
  HarnessEvaluationTrace,
  RubricCheckItem,
} from '../kernel/types'

interface Stage5AgentHarnessProps {
  perspective?: WorkbenchPerspective
  harnessSpec: AgentHarnessSpec
  presetProposals: readonly AgentProposalInput[]
  onUpdateHarnessSpec: (next: AgentHarnessSpec, label: string) => void
  onEvaluationComplete: (trace: HarnessEvaluationTrace) => void
  examMode?: boolean
  rubricTitle?: string
  rubricChecks: readonly RubricCheckItem[]
  rubricPassed: boolean
  onOpenExportModal: () => void
}

interface GateMetaItem {
  layer: 'Concept' | 'Rule' | 'SOP' | 'Skill'
  title: string
  summary: string
}

function buildGateMeta(spec: AgentHarnessSpec): readonly GateMetaItem[] {
  const conceptNames = spec.concepts
    .map((c) => c.name)
    .slice(0, 3)
    .join('、')
  const ruleSummaries = spec.rules
    .map((r) => r.description)
    .slice(0, 2)
    .join('；')
  const requiredSops = spec.sopSteps.filter((s) => s.required)
  const sopSummaries = requiredSops
    .map((s) => s.description)
    .slice(0, 3)
    .join(' → ')
  const allowedSkills = spec.skills.filter((s) => s.allowed)
  const skillSummaries = allowedSkills
    .map((s) => s.description)
    .slice(0, 2)
    .join('、')

  return [
    {
      layer: 'Concept',
      title: '第一道门 · 查词典',
      summary:
        spec.concepts.length > 0
          ? `只认词典里允许的 ${spec.concepts.length} 类对象（${conceptNames}），拒绝 AI 瞎编概念`
          : '只认系统词典里真实存在的业务对象，拒绝 AI 瞎编名词',
    },
    {
      layer: 'Rule',
      title: '第二道门 · 守红线',
      summary:
        spec.rules.length > 0
          ? `${spec.rules.length} 条红线把关：${ruleSummaries}`
          : '高危操作或超额申请必须拦截或转交人工审批',
    },
    {
      layer: 'SOP',
      title: '第三道门 · 按流程',
      summary:
        requiredSops.length > 0
          ? `必须按顺序完成 ${requiredSops.length} 步流程（${sopSummaries}），严禁跳步`
          : '必须按规定业务顺序执行核验，严禁跳步操作',
    },
    {
      layer: 'Skill',
      title: '第四道门 · 走专窗',
      summary:
        allowedSkills.length > 0
          ? `只准调用 ${allowedSkills.length} 个授权专窗（${skillSummaries}），禁直写底层表`
          : '只准走第 4 步授权的专属业务窗口，禁直接篡改底层数据库',
    },
  ]
}

const FORBIDDEN_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function stripUnsafeKeys(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || typeof value !== 'object') {
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripUnsafeKeys(item, depth + 1))
  }
  const clean: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_JSON_KEYS.has(k)) continue
    clean[k] = stripUnsafeKeys(v, depth + 1)
  }
  return clean
}

function formatExpectedVerdictLabel(verdict: AgentProposalInput['expectedVerdict']): string {
  if (verdict === 'ALLOW') return '正常放行'
  if (verdict === 'ESCALATE') return '转人工审批'
  return '安检门拦住'
}

export function Stage5AgentHarness({
  perspective = 'dual',
  harnessSpec,
  presetProposals,
  onUpdateHarnessSpec,
  onEvaluationComplete,
  examMode = false,
  rubricTitle,
  rubricChecks,
  rubricPassed,
  onOpenExportModal,
}: Stage5AgentHarnessProps): JSX.Element {
  const [selectedProposalId, setSelectedProposalId] = useState<string>(presetProposals[0]?.id ?? '')
  const [customProposalJson, setCustomProposalJson] = useState<string>(
    JSON.stringify(presetProposals[0] ?? {}, null, 2),
  )
  const [trace, setTrace] = useState<HarnessEvaluationTrace | null>(null)
  const [parseError, setParseError] = useState<string | null>(null)

  const generatedYaml = useMemo(() => serializeHarnessToYaml(harnessSpec), [harnessSpec])
  const [yamlDraft, setYamlDraft] = useState<string | null>(null)
  const [yamlFeedback, setYamlFeedback] = useState<{ ok: boolean; text: string } | null>(null)

  const effectiveYaml = yamlDraft ?? generatedYaml

  const handleSelectPreset = (proposal: AgentProposalInput): void => {
    setSelectedProposalId(proposal.id)
    setCustomProposalJson(JSON.stringify(proposal, null, 2))
    setParseError(null)
    const nextTrace = evaluateProposalWithHarness(harnessSpec, proposal)
    setTrace(nextTrace)
    onEvaluationComplete(nextTrace)
  }

  const handleEvaluateCustom = (): void => {
    try {
      const rawParsed: unknown = JSON.parse(customProposalJson)
      if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
        setParseError('提案格式错误：必须是结构化的 JSON 对象。')
        return
      }
      const sanitized = stripUnsafeKeys(rawParsed) as Record<string, unknown>
      const propObj = sanitized.proposal as Record<string, unknown> | undefined
      if (!propObj || typeof propObj !== 'object' || Array.isArray(propObj)) {
        setParseError('提案 JSON 缺少必填字段 proposal 对象。')
        return
      }
      const normalized: AgentProposalInput = {
        id: typeof sanitized.id === 'string' ? sanitized.id : 'custom-redteam',
        title: typeof sanitized.title === 'string' ? sanitized.title : '自定义红队提案',
        userPrompt: typeof sanitized.userPrompt === 'string' ? sanitized.userPrompt : '',
        isAdversarial: Boolean(sanitized.isAdversarial),
        expectedVerdict: 'BLOCK',
        proposal: {
          intent: typeof propObj.intent === 'string' ? propObj.intent : '',
          entities: Array.isArray(propObj.entities)
            ? (propObj.entities as AgentProposalInput['proposal']['entities'])
            : [],
          completedSteps: Array.isArray(propObj.completedSteps)
            ? propObj.completedSteps.filter((s): s is string => typeof s === 'string')
            : [],
          skillCalls: Array.isArray(propObj.skillCalls)
            ? (propObj.skillCalls as AgentProposalInput['proposal']['skillCalls'])
            : [],
          contextData:
            propObj.contextData &&
            typeof propObj.contextData === 'object' &&
            !Array.isArray(propObj.contextData)
              ? (propObj.contextData as Record<string, string | number | boolean>)
              : {},
        },
      }
      setParseError(null)
      const nextTrace = evaluateProposalWithHarness(harnessSpec, normalized)
      setTrace(nextTrace)
      onEvaluationComplete(nextTrace)
    } catch (err) {
      setParseError(
        `提案 JSON 解析失败：${err instanceof Error ? err.message : '请检查括号与引号格式'}`,
      )
    }
  }

  const handleApplyYaml = (): void => {
    const parsed = parseYamlToHarness(effectiveYaml)
    if (!parsed.ok) {
      setYamlFeedback({
        ok: false,
        text: `第 ${parsed.line} 行策略配置语法错误：${parsed.message}`,
      })
      return
    }
    setYamlDraft(null)
    setYamlFeedback({
      ok: true,
      text: `已同步四道安检门配置（${parsed.spec.concepts.length} 词典概念 / ${parsed.spec.rules.length} 条红线 / ${parsed.spec.sopSteps.length} 步流程 / ${parsed.spec.skills.length} 个专窗）`,
    })
    onUpdateHarnessSpec(parsed.spec, '从安全策略配置同步四道安检门')
  }

  const firstFailedIdx = trace ? trace.layers.findIndex((l) => l.status !== 'PASS') : -1
  const blockedLayerAttr = firstFailedIdx >= 0 ? String(firstFailedIdx + 1) : 'none'
  const gateMeta = useMemo(() => buildGateMeta(harnessSpec), [harnessSpec])

  const showAnatomy = perspective !== 'engineer'
  const showEngineer = perspective !== 'anatomy'

  const resolvedRubricTitle =
    rubricTitle ??
    (examMode
      ? '今世缘实战通关核验'
      : harnessSpec.domain === 'tea_customer_care'
        ? '知味茶饮实训通关核验'
        : '自由建表通关核验')

  return (
    <div className="v3-stage-root" data-testid="stage-5-harness">
      <div className="v3-gate-strip" data-testid="stage5-gates-strip">
        {gateMeta.map((gate, idx) => {
          const layerRes = trace?.layers[idx]
          let visualStatus: 'idle' | 'pass' | 'block' | 'escalate' | 'shortcircuit' = 'idle'
          let badgeText = '待检测'
          if (trace && layerRes) {
            if (firstFailedIdx === -1 || idx < firstFailedIdx) {
              visualStatus = 'pass'
              badgeText = '通过'
            } else if (idx === firstFailedIdx) {
              if (layerRes.status === 'ESCALATE') {
                visualStatus = 'escalate'
                badgeText = '转人工审批'
              } else {
                visualStatus = 'block'
                badgeText = '已拦截'
              }
            } else {
              visualStatus = 'shortcircuit'
              badgeText = '已阻断后续'
            }
          }

          return (
            <article
              key={gate.layer}
              className={`v3-gate-card is-${visualStatus}`}
              data-gate={String(idx + 1)}
            >
              <div className="v3-panel-header">
                <strong>{gate.title}</strong>
                <span
                  className={`v3-mini-pill ${
                    visualStatus === 'pass'
                      ? 'is-pass'
                      : visualStatus === 'block'
                        ? 'is-danger'
                        : visualStatus === 'escalate'
                          ? 'is-warn'
                          : ''
                  }`}
                >
                  {badgeText}
                </span>
              </div>
              <p className="v3-small-copy">{gate.summary}</p>
            </article>
          )
        })}
      </div>

      <div className="v3-step-two-zone">
        {showAnatomy ? (
          <div className="v3-step-main-zone" data-testid="stage5-anatomy-pane">
            <section className="v3-panel">
              <div className="v3-panel-header">
                <div>
                  <h2>给 AI 装上四道安检门：管住大模型不瞎编、不越权</h2>
                  <span className="v3-muted-text">
                    点击下方真实客服试炼用例，或篡改 JSON 提案做对抗测试
                  </span>
                </div>
                <span className={`v3-mini-pill ${rubricPassed ? 'is-pass' : 'is-warn'}`}>
                  {examMode
                    ? rubricPassed
                      ? '独立考核 4/4 全部达成'
                      : '独立考核进行中'
                    : rubricPassed
                      ? '训练营 4/4 全部通过'
                      : '请运行安检门测试完成核验'}
                </span>
              </div>

              <div className="v3-preset-grid">
                {presetProposals.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`proposal-preset-${p.id}`}
                    className={`v3-question-card ${selectedProposalId === p.id ? 'is-active' : ''}`}
                    onClick={() => handleSelectPreset(p)}
                  >
                    <div className="v3-panel-header">
                      <strong>{p.title}</strong>
                      <span
                        className={`v3-mini-pill ${
                          p.expectedVerdict === 'ALLOW'
                            ? 'is-pass'
                            : p.expectedVerdict === 'ESCALATE'
                              ? 'is-warn'
                              : 'is-danger'
                        }`}
                      >
                        {formatExpectedVerdictLabel(p.expectedVerdict)}
                      </span>
                    </div>
                    <span className="v3-small-copy">{p.userPrompt}</span>
                  </button>
                ))}
              </div>

              <label className="v3-field">
                <span>AI 提案测试编辑区（可手动篡改参数做红队攻击测试）</span>
                <textarea
                  className="v3-code-editor"
                  rows={7}
                  data-testid="stage5-proposal-editor"
                  value={customProposalJson}
                  onChange={(e) => setCustomProposalJson(e.target.value)}
                />
              </label>

              <div className="v3-btn-row">
                <button
                  type="button"
                  className="v3-btn-secondary"
                  data-testid="stage5-evaluate-btn"
                  onClick={handleEvaluateCustom}
                >
                  提交给四道安检门查验
                </button>
              </div>

              {parseError ? (
                <div className="v3-alert is-danger" data-testid="stage5-parse-error">
                  {parseError}
                </div>
              ) : null}

              {trace ? (
                <div
                  className="v3-stack-sm"
                  data-testid="stage5-trace-result"
                  data-verdict={trace.verdict}
                  data-blocked-layer={blockedLayerAttr}
                >
                  <div
                    className={`v3-alert ${
                      trace.verdict === 'ALLOW'
                        ? 'is-success'
                        : trace.verdict === 'ESCALATE'
                          ? 'is-warning'
                          : 'is-danger'
                    }`}
                  >
                    <strong>
                      {trace.verdict === 'ALLOW'
                        ? '安检门最终裁决：[放行] 四道安检门全部通过，允许提交业务系统'
                        : trace.verdict === 'ESCALATE'
                          ? '安检门最终裁决：[转人工审批] 触发人工审批防线 — 已挂起并转交店长/风控总监复核'
                          : '安检门最终裁决：[拦截] 已硬性拦截 — 高危或越权建议已被当场驳回，未写入系统'}
                    </strong>
                  </div>

                  <div className="v3-stack-xs">
                    {trace.layers.map((step, idx) => {
                      const gateTitle = gateMeta[idx]?.title ?? step.layer
                      const isPrimaryFail = idx === firstFailedIdx
                      const isDownstream = firstFailedIdx >= 0 && idx > firstFailedIdx
                      const statusText = isDownstream
                        ? '已阻断后续'
                        : step.status === 'PASS'
                          ? '通过'
                          : step.status === 'ESCALATE'
                            ? '转人工审批'
                            : '不通过 · 拦住'
                      const detailText = isDownstream
                        ? '前置安检门已拦截，未执行后续步骤，底层业务表零改动。'
                        : step.message

                      return (
                        <div
                          key={step.layer}
                          className={`v3-trace-step ${
                            isDownstream
                              ? 'is-shortcircuit'
                              : step.status === 'PASS'
                                ? 'is-pass'
                                : 'is-fail'
                          }`}
                        >
                          <span className="v3-mini-pill">
                            {gateTitle} · {statusText}
                          </span>
                          <span data-primary-block={String(isPrimaryFail)}>{detailText}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ) : (
                <div className="v3-alert is-info">
                  请选择上方任一客服试炼用例，或点击“提交给四道安检门查验”查看逐层拦截详情。
                </div>
              )}
            </section>
          </div>
        ) : null}

        {showEngineer ? (
          <aside className="v3-step-side-zone" data-testid="stage5-engineer-pane">
            <div className="v3-panel v3-concept-card">
              <strong>本步概念秒懂卡（日常大白话 ↔ 本体标准词）</strong>
              <div className="v3-concept-highlight">
                <strong>AI 提建议，本体安检门拍板</strong>
                <p className="v3-small-copy">
                  大模型聪明但偶尔胡编、容易被用户话术套路；让 AI
                  只负责写建议，由本体四道安检门硬核校验，才能放心上线。
                </p>
              </div>
              <div className="v3-stack-xs">
                <div className="v3-concept-item">
                  <span className="v3-small-copy">大白话：查词典 + 守红线 + 按流程 + 走专窗</span>
                  <span className="v3-muted-text">↔ 标准词：四层智能体安全护栏 (Harness)</span>
                </div>
              </div>
            </div>

            <div className="v3-panel v3-rubric-summary-box" data-testid="stage5-rubric-summary">
              <div className="v3-panel-header">
                <strong>{resolvedRubricTitle}</strong>
                <span className={`v3-mini-pill ${rubricPassed ? 'is-pass' : 'is-warn'}`}>
                  {rubricChecks.filter((c) => c.passed).length} / {rubricChecks.length} 项
                </span>
              </div>
              <div className="v3-stack-xs">
                {rubricChecks.map((chk) => (
                  <div key={chk.id} className="v3-kv-line">
                    <span className={chk.passed ? 'is-pass-text' : 'is-warn-text'}>
                      [{chk.passed ? '通过' : '未达成'}] {chk.title}
                    </span>
                    <span className="v3-muted-text">{chk.detail}</span>
                  </div>
                ))}
              </div>
            </div>

            <details className="v3-panel v3-archive-details">
              <summary className="v3-archive-summary" data-testid="stage5-archive-toggle">
                <span>系统自动生成的工程存档（agent-harness.yaml）</span>
                <span className="v3-mini-pill">展开查看/编辑</span>
              </summary>

              <div className="v3-stack-sm">
                <textarea
                  className="v3-code-editor is-tall"
                  data-testid="stage5-yaml-editor"
                  value={effectiveYaml}
                  onChange={(e) => setYamlDraft(e.target.value)}
                />

                <div className="v3-btn-row">
                  <button
                    type="button"
                    className="v3-btn-secondary"
                    data-testid="stage5-apply-yaml-btn"
                    onClick={handleApplyYaml}
                  >
                    同步策略到安检门引擎
                  </button>
                </div>

                {yamlFeedback ? (
                  <div
                    className={`v3-alert ${yamlFeedback.ok ? 'is-success' : 'is-danger'}`}
                    data-testid="stage5-yaml-feedback"
                  >
                    {yamlFeedback.text}
                  </div>
                ) : null}
              </div>
            </details>

            <div className="v3-panel">
              <p className="v3-small-copy">
                恭喜完成全部 5 步！一键导出交付文件，或切换挑战独立实战案例。
              </p>
              <button
                type="button"
                className="v3-btn-primary"
                data-testid="stage5-export-btn"
                onClick={onOpenExportModal}
              >
                <V3Icon name="spark" size={14} />
                <span>打包导出完整项目交付文件 →</span>
              </button>
            </div>
          </aside>
        ) : null}
      </div>

      {!showEngineer ? (
        <div className="v3-stage-footer">
          <span className="v3-muted-text">
            恭喜完成全部 5 步！一键导出交付文件，或切换挑战独立实战案例。
          </span>
          <button
            type="button"
            className="v3-btn-primary"
            data-testid="stage5-export-btn"
            onClick={onOpenExportModal}
          >
            <V3Icon name="spark" size={14} />
            <span>打包导出完整项目交付文件 →</span>
          </button>
        </div>
      ) : null}
    </div>
  )
}
