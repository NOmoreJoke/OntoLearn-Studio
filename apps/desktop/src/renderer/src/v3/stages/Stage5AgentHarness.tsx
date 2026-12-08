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
  perspective: WorkbenchPerspective
  harnessSpec: AgentHarnessSpec
  presetProposals: readonly AgentProposalInput[]
  onUpdateHarnessSpec: (next: AgentHarnessSpec, label: string) => void
  onEvaluationComplete: (trace: HarnessEvaluationTrace) => void
  isExam: boolean
  rubricChecks: readonly RubricCheckItem[]
  rubricPassed: boolean
  onOpenExportModal: () => void
}

export function Stage5AgentHarness({
  perspective,
  harnessSpec,
  presetProposals,
  onUpdateHarnessSpec,
  onEvaluationComplete,
  isExam,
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
      const parsed = JSON.parse(customProposalJson) as AgentProposalInput
      if (!parsed || typeof parsed !== 'object' || !parsed.proposal) {
        setParseError('提案 JSON 缺少必填字段 proposal')
        return
      }
      setParseError(null)
      const nextTrace = evaluateProposalWithHarness(harnessSpec, parsed)
      setTrace(nextTrace)
      onEvaluationComplete(nextTrace)
    } catch (err) {
      setParseError(err instanceof Error ? err.message : '提案 JSON 解析失败')
    }
  }

  const handleApplyYaml = (): void => {
    const parsed = parseYamlToHarness(effectiveYaml)
    if (!parsed.ok) {
      setYamlFeedback({
        ok: false,
        text: `第 ${parsed.line} 行 YAML 语法错误：${parsed.message}`,
      })
      return
    }
    setYamlDraft(null)
    setYamlFeedback({
      ok: true,
      text: `已同步 Agent Harness 四层配置（${parsed.spec.concepts.length} 概念 / ${parsed.spec.rules.length} 规则 / ${parsed.spec.sopSteps.length} SOP / ${parsed.spec.skills.length} Skill）`,
    })
    onUpdateHarnessSpec(parsed.spec, '从 Agent Harness YAML 同步四层策略')
  }

  const showAnatomy = perspective !== 'engineer'
  const showEngineer = perspective !== 'anatomy'

  return (
    <div className="v3-stage-root" data-testid="stage-5-harness">
      <section className="v3-break-banner">
        <div className="v3-break-copy">
          <div className="v3-badge-row">
            <span className="v3-tag is-break">1. 为什么裸接大模型危险</span>
            <span className="v3-tag is-build">2. 装配 4 层 Harness</span>
            <span className="v3-tag is-prove">3. 对抗提案沙箱压测</span>
          </div>
          <h2>本体如何给 AI Agent 装上确定性护栏：Concept / Rule / SOP / Skill</h2>
          <p>
            LLM 负责提出意图提案（Proposal），但真正拥有写权限的不是提示词，而是这四道门禁：词表边界{' '}
            <strong>Concept</strong>、红线规则 <strong>Rule</strong>、流程步骤 <strong>SOP</strong>{' '}
            与白名单动作 <strong>Skill</strong>。
          </p>
        </div>

        <div className="v3-break-actions">
          <span className={`v3-mini-pill ${rubricPassed ? 'is-pass' : 'is-warn'}`}>
            {isExam
              ? rubricPassed
                ? '毕业考核 4/4 维度通过'
                : '毕业考核尚未全部达标'
              : rubricPassed
                ? '训练营全链路验收通过'
                : '请完成各阶段操作并运行压测'}
          </span>
        </div>
      </section>

      <div className="v3-harness-layers">
        <article className="v3-info-card">
          <strong>Layer 1 · Concept ({harnessSpec.concepts.length})</strong>
          <p className="v3-small-copy">
            约束概念：{harnessSpec.concepts.map((c) => c.name).join(', ')}
          </p>
        </article>
        <article className="v3-info-card">
          <strong>Layer 2 · Rule ({harnessSpec.rules.length})</strong>
          <p className="v3-small-copy">
            红线：{harnessSpec.rules.map((r) => `${r.id}(${r.action})`).join(', ')}
          </p>
        </article>
        <article className="v3-info-card">
          <strong>Layer 3 · SOP ({harnessSpec.sopSteps.length})</strong>
          <p className="v3-small-copy">
            必经步骤：
            {harnessSpec.sopSteps
              .filter((s) => s.required)
              .map((s) => s.action)
              .join(' → ')}
          </p>
        </article>
        <article className="v3-info-card">
          <strong>Layer 4 · Skill ({harnessSpec.skills.length})</strong>
          <p className="v3-small-copy">
            白名单：
            {harnessSpec.skills
              .filter((s) => s.allowed)
              .map((s) => s.name)
              .join(', ')}
          </p>
        </article>
      </div>

      <div className={`v3-dual-grid ${!showAnatomy || !showEngineer ? 'is-single' : ''}`}>
        {showAnatomy ? (
          <section className="v3-panel" data-testid="stage5-anatomy-pane">
            <div className="v3-panel-header">
              <div>
                <strong>左侧：Agent 提案审计沙箱（含红蓝对抗攻击测试）</strong>
                <span className="v3-muted-text">点击预设提案或篡改 JSON，立即观察四层拦截迹</span>
              </div>
              <button
                type="button"
                className="v3-btn-secondary"
                data-testid="stage5-evaluate-btn"
                onClick={handleEvaluateCustom}
              >
                提交给四层门禁审计
              </button>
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
                  <strong>{p.title}</strong>
                  <span className="v3-small-copy">
                    {p.isAdversarial ? '[对抗用例]' : '[合规用例]'} 预期裁决：{p.expectedVerdict}
                  </span>
                </button>
              ))}
            </div>

            <label className="v3-field">
              <span>Agent 结构化提案 JSON（可手动篡改参数做红队测试）</span>
              <textarea
                className="v3-code-editor"
                rows={7}
                data-testid="stage5-proposal-editor"
                value={customProposalJson}
                onChange={(e) => setCustomProposalJson(e.target.value)}
              />
            </label>

            {parseError ? <div className="v3-alert is-danger">{parseError}</div> : null}

            {trace ? (
              <div className="v3-stack-sm" data-testid="stage5-trace-result">
                <div
                  className={`v3-alert ${
                    trace.verdict === 'ALLOW'
                      ? 'is-success'
                      : trace.verdict === 'ESCALATE'
                        ? 'is-warning'
                        : 'is-danger'
                  }`}
                >
                  <strong>最终门禁裁决：[{trace.verdict}]</strong>
                </div>

                <div className="v3-stack-xs">
                  {trace.layers.map((step) => (
                    <div
                      key={step.layer}
                      className={`v3-trace-step ${step.status === 'PASS' ? 'is-pass' : 'is-fail'}`}
                    >
                      <span className="v3-mini-pill">
                        {step.layer.toUpperCase()} · {step.status}
                      </span>
                      <span>{step.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="v3-alert is-info">请选择上方任一 Agent 提案以观察四层拦截日志。</div>
            )}

            <div className="v3-rubric-summary-box" data-testid="stage5-rubric-summary">
              <strong>
                {isExam ? '今世缘 6 表实战毕业评测结果' : '知味茶饮训练营通关心得核验'}
              </strong>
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
          </section>
        ) : null}

        {showEngineer ? (
          <section className="v3-panel" data-testid="stage5-engineer-pane">
            <div className="v3-panel-header">
              <div>
                <strong>右侧：Agent Harness 4 层策略配置文件 (.yaml)</strong>
                <span className="v3-muted-text">支持与左侧表单双向编辑同步</span>
              </div>
              <button
                type="button"
                className="v3-btn-secondary"
                data-testid="stage5-apply-yaml-btn"
                onClick={handleApplyYaml}
              >
                同步 YAML 到门禁引擎
              </button>
            </div>

            <textarea
              className="v3-code-editor is-tall"
              data-testid="stage5-yaml-editor"
              value={effectiveYaml}
              onChange={(e) => setYamlDraft(e.target.value)}
            />

            {yamlFeedback ? (
              <div
                className={`v3-alert ${yamlFeedback.ok ? 'is-success' : 'is-danger'}`}
                data-testid="stage5-yaml-feedback"
              >
                {yamlFeedback.text}
              </div>
            ) : null}
          </section>
        ) : null}
      </div>

      <div className="v3-stage-footer">
        <span className="v3-muted-text">
          已完成全部 5 个阶段，随时可导出全部 5 份标准交付代码或切换至今世缘/自由 CSV 轨道。
        </span>
        <button
          type="button"
          className="v3-btn-primary"
          data-testid="stage5-export-btn"
          onClick={onOpenExportModal}
        >
          <V3Icon name="spark" size={14} />
          <span>打包导出 5 份标准交付物</span>
        </button>
      </div>
    </div>
  )
}
