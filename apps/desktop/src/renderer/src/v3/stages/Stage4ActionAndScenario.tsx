import { useMemo, useState, type JSX } from 'react'
import { V3Icon } from '../components/V3Icon'
import type { WorkbenchPerspective } from '../components/V3TopBar'
import { serializeActionsToOsdkTs, simulateScenarioComparison } from '../kernel/action-and-harness'
import type { ActionTypeSpec, OntologyBlueprint, ScenarioPolicyOption } from '../kernel/types'

interface Stage4ActionAndScenarioProps {
  perspective: WorkbenchPerspective
  blueprint: OntologyBlueprint
  actionSpec: ActionTypeSpec
  optionA: ScenarioPolicyOption
  optionB: ScenarioPolicyOption
  candidates: readonly Record<string, string>[]
  shaclViolationsCount: number
  selectedPolicyId: string
  stagePassed: boolean
  onUpdateActionSpec: (next: ActionTypeSpec, label: string) => void
  onSelectPolicyDecision: (optionId: string) => void
  onNextStage: () => void
}

export function Stage4ActionAndScenario({
  perspective,
  blueprint,
  actionSpec,
  optionA,
  optionB,
  candidates,
  shaclViolationsCount,
  selectedPolicyId,
  stagePassed,
  onUpdateActionSpec,
  onSelectPolicyDecision,
  onNextStage,
}: Stage4ActionAndScenarioProps): JSX.Element {
  const [thresholdA, setThresholdA] = useState<number>(optionA.minOvertimeOrSeverityThreshold)
  const [thresholdB, setThresholdB] = useState<number>(optionB.minOvertimeOrSeverityThreshold)
  const [newPrecondField, setNewPrecondField] = useState('')
  const [newPrecondDesc, setNewPrecondDesc] = useState('')
  const [writebackCommitted, setWritebackCommitted] = useState(false)

  const tunedOptionA = useMemo(
    () => ({ ...optionA, minOvertimeOrSeverityThreshold: thresholdA }),
    [optionA, thresholdA],
  )
  const tunedOptionB = useMemo(
    () => ({ ...optionB, minOvertimeOrSeverityThreshold: thresholdB }),
    [optionB, thresholdB],
  )

  const comparison = useMemo(
    () => simulateScenarioComparison(actionSpec, candidates, tunedOptionA, tunedOptionB),
    [actionSpec, candidates, tunedOptionA, tunedOptionB],
  )

  const osdkCode = useMemo(
    () => serializeActionsToOsdkTs([actionSpec], blueprint),
    [actionSpec, blueprint],
  )

  const handleAddPrecondition = (): void => {
    const field = newPrecondField.trim()
    if (!field) {
      return
    }
    const nextAction: ActionTypeSpec = {
      ...actionSpec,
      preconditions: [
        ...actionSpec.preconditions,
        {
          id: `pre_${field}_${actionSpec.preconditions.length + 1}`,
          label: newPrecondDesc.trim() || `${field} 必填前置条件`,
          field,
          op: 'ne',
          value: '',
        },
      ],
    }
    onUpdateActionSpec(nextAction, `新增 Action 前置条件 ${field}`)
    setNewPrecondField('')
    setNewPrecondDesc('')
  }

  const handleCommitWriteback = (): void => {
    setWritebackCommitted(true)
    onSelectPolicyDecision(selectedPolicyId || tunedOptionA.id)
  }

  const activeSummary =
    selectedPolicyId === tunedOptionB.id ? comparison.optionB : comparison.optionA

  const showAnatomy = perspective !== 'engineer'
  const showEngineer = perspective !== 'anatomy'

  return (
    <div className="v3-stage-root" data-testid="stage-4-action">
      <section className="v3-break-banner">
        <div className="v3-break-copy">
          <div className="v3-badge-row">
            <span className="v3-tag is-break">1. 为什么图谱不能只看大屏</span>
            <span className="v3-tag is-build">2. 定义 Action 写入协议</span>
            <span className="v3-tag is-prove">3. Scenario A/B What-If 推演</span>
          </div>
          <h2>从“静态知识图谱”迈向 Palantir Kinetic + Dynamic 决策闭环</h2>
          <p>
            真正值钱的本体不是画出来的，而是用 <strong>ActionType</strong>{' '}
            安全接管业务写入，并在扣款/冻结/发券之前通过 <strong>Scenario</strong>{' '}
            沙箱横向对比不同策略阈值的收益、审批积压与拦截情况。
          </p>
        </div>

        <div className="v3-break-actions">
          <span className={`v3-mini-pill ${shaclViolationsCount > 0 ? 'is-warn' : 'is-pass'}`}>
            上游 SHACL 违规：{shaclViolationsCount} 条
          </span>
        </div>
      </section>

      <div className={`v3-dual-grid ${!showAnatomy || !showEngineer ? 'is-single' : ''}`}>
        {showAnatomy ? (
          <section className="v3-panel" data-testid="stage4-anatomy-pane">
            <div className="v3-panel-header">
              <div>
                <strong>左侧：Action 动作定义与 Scenario 策略沙箱</strong>
                <span className="v3-muted-text">目标对象：{actionSpec.targetClassLocal}</span>
              </div>
              <span className={`v3-mini-pill ${stagePassed ? 'is-pass' : 'is-warn'}`}>
                {stagePassed ? '已锁定策略与 Writeback 协议' : '请拍板策略方案并执行模拟写回'}
              </span>
            </div>

            <div className="v3-stack-md">
              <div className="v3-info-card">
                <strong>
                  Action：{actionSpec.name} (<code>{actionSpec.id}</code>)
                </strong>
                <p className="v3-small-copy">{actionSpec.summary}</p>
                <div className="v3-kv-line">
                  <span>前置条件 Preconditions：</span>
                  <span>{actionSpec.preconditions.map((p) => p.label).join('；')}</span>
                </div>
                <div className="v3-kv-line">
                  <span>写回目标 Writeback：</span>
                  <span>
                    {actionSpec.writebackTargets
                      .map((w) => `${w.targetTable}.${w.field} = ${w.newValueTemplate}`)
                      .join('，')}
                  </span>
                </div>
              </div>

              <div className="v3-inline-form">
                <input
                  type="text"
                  className="v3-input"
                  placeholder="补充前置字段 (如 overtime_minutes)"
                  value={newPrecondField}
                  onChange={(e) => setNewPrecondField(e.target.value)}
                />
                <input
                  type="text"
                  className="v3-input"
                  placeholder="条件描述"
                  value={newPrecondDesc}
                  onChange={(e) => setNewPrecondDesc(e.target.value)}
                />
                <button
                  type="button"
                  className="v3-btn-secondary"
                  data-testid="stage4-add-precond-btn"
                  onClick={handleAddPrecondition}
                >
                  + 加前置门禁
                </button>
              </div>

              <div className="v3-scenario-grid" data-testid="stage4-scenario-comparison">
                <article
                  className={`v3-scenario-card ${selectedPolicyId === tunedOptionA.id ? 'is-selected' : ''}`}
                >
                  <div className="v3-panel-header">
                    <strong>{tunedOptionA.name}</strong>
                    <button
                      type="button"
                      className={`v3-pill-btn ${selectedPolicyId === tunedOptionA.id ? 'is-active' : ''}`}
                      data-testid="stage4-select-option-a"
                      onClick={() => onSelectPolicyDecision(tunedOptionA.id)}
                    >
                      采纳方案 A
                    </button>
                  </div>
                  <p className="v3-small-copy">{tunedOptionA.description}</p>
                  <label className="v3-field">
                    <span>触发阈值（超时分钟 / 严重度分）</span>
                    <input
                      type="number"
                      className="v3-input"
                      data-testid="stage4-threshold-a"
                      value={thresholdA}
                      onChange={(e) => setThresholdA(Number(e.target.value))}
                    />
                  </label>
                  <div className="v3-metrics-strip">
                    <span>命中：{comparison.optionA.matchedCount}</span>
                    <span>自动执行：{comparison.optionA.autoExecutedCount}</span>
                    <span>转人工：{comparison.optionA.pendingApprovalCount}</span>
                    <span>拦截：{comparison.optionA.blockedCount}</span>
                    <span>总影响：¥{comparison.optionA.totalFinancialImpact}</span>
                  </div>
                </article>

                <article
                  className={`v3-scenario-card ${selectedPolicyId === tunedOptionB.id ? 'is-selected' : ''}`}
                >
                  <div className="v3-panel-header">
                    <strong>{tunedOptionB.name}</strong>
                    <button
                      type="button"
                      className={`v3-pill-btn ${selectedPolicyId === tunedOptionB.id ? 'is-active' : ''}`}
                      data-testid="stage4-select-option-b"
                      onClick={() => onSelectPolicyDecision(tunedOptionB.id)}
                    >
                      采纳方案 B
                    </button>
                  </div>
                  <p className="v3-small-copy">{tunedOptionB.description}</p>
                  <label className="v3-field">
                    <span>触发阈值（超时分钟 / 严重度分）</span>
                    <input
                      type="number"
                      className="v3-input"
                      data-testid="stage4-threshold-b"
                      value={thresholdB}
                      onChange={(e) => setThresholdB(Number(e.target.value))}
                    />
                  </label>
                  <div className="v3-metrics-strip">
                    <span>命中：{comparison.optionB.matchedCount}</span>
                    <span>自动执行：{comparison.optionB.autoExecutedCount}</span>
                    <span>转人工：{comparison.optionB.pendingApprovalCount}</span>
                    <span>拦截：{comparison.optionB.blockedCount}</span>
                    <span>总影响：¥{comparison.optionB.totalFinancialImpact}</span>
                  </div>
                </article>
              </div>

              <div className="v3-btn-row">
                <button
                  type="button"
                  className="v3-btn-secondary"
                  data-testid="stage4-commit-writeback-btn"
                  onClick={handleCommitWriteback}
                >
                  执行模拟 Writeback（生成状态变更台账）
                </button>
              </div>

              {writebackCommitted ? (
                <div className="v3-stack-xs" data-testid="stage4-writeback-ledger">
                  <div className="v3-alert is-success">
                    已生成 Writeback 状态变更台账：采纳策略{' '}
                    <code>{selectedPolicyId || tunedOptionA.id}</code>（命中{' '}
                    {activeSummary.matchedCount} 条，自动执行 {activeSummary.autoExecutedCount} 条，
                    拦截 {activeSummary.blockedCount} 条）。
                  </div>
                  {activeSummary.writebackRows.slice(0, 4).map((w, idx) => (
                    <div key={`${w.entityId}-${idx}`} className="v3-rule-row">
                      <strong>{w.entityId}</strong> · {w.table}.{w.field}: <code>{w.oldValue}</code>{' '}
                      → <code>{w.newValue}</code> [{w.status}] — {w.reason}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {showEngineer ? (
          <section className="v3-panel" data-testid="stage4-engineer-pane">
            <div className="v3-panel-header">
              <div>
                <strong>右侧：Palantir OSDK TypeScript 接口契约 (.osdk.ts)</strong>
                <span className="v3-muted-text">
                  根据 ActionType 自动生成类型安全的参数与写回代码
                </span>
              </div>
            </div>
            <pre className="v3-code-preview is-tall" data-testid="stage4-osdk-preview">
              {osdkCode}
            </pre>
          </section>
        ) : null}
      </div>

      <div className="v3-stage-footer">
        <span className="v3-muted-text">
          已选策略：{selectedPolicyId || '未拍板'} · 动作白名单接口：{actionSpec.id}
        </span>
        <button
          type="button"
          className="v3-btn-primary"
          data-testid="stage4-next-btn"
          onClick={onNextStage}
        >
          <span>进入 Stage 5：Agent 4 层 Harness 治理沙箱</span>
          <V3Icon name="arrow-right" size={14} />
        </button>
      </div>
    </div>
  )
}
