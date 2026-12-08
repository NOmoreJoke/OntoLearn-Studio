import { useMemo, useState, type JSX } from 'react'
import type { WorkbenchPerspective } from '../components/V3TopBar'
import { serializeActionsToOsdkTs, simulateScenarioComparison } from '../kernel/action-and-harness'
import type {
  ActionTypeSpec,
  OntologyBlueprint,
  ScenarioPolicyOption,
  WritebackDiffRow,
} from '../kernel/types'

interface Stage4ActionAndScenarioProps {
  perspective?: WorkbenchPerspective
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

interface CommittedLedgerState {
  policyId: string
  committedEntityIds: readonly string[]
  rows: readonly WritebackDiffRow[]
  totalImpact: number
  executedCount: number
  pendingCount: number
  blockedCount: number
  duplicatePreventedCount: number
  lastClickMessage: string
}

function mapWritebackStatusLabel(status: WritebackDiffRow['status']): {
  label: string
  tone: 'is-pass' | 'is-warn' | 'is-danger'
} {
  if (status.startsWith('AUTO')) {
    return { label: '自动办结', tone: 'is-pass' }
  }
  if (status.startsWith('PENDING')) {
    return { label: '转店长审批', tone: 'is-warn' }
  }
  return { label: '前提未过已拦住', tone: 'is-danger' }
}

function resolveCandidateEntityId(row: Record<string, string>, index: number): string {
  return (
    row.id ?? row.case_id ?? row.complaint_id ?? row.member_id ?? row.order_id ?? `row-${index + 1}`
  )
}

export function Stage4ActionAndScenario({
  perspective = 'dual',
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
  const [committedLedger, setCommittedLedger] = useState<CommittedLedgerState | null>(null)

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
          label: newPrecondDesc.trim() || `${field} 必填前提条件`,
          field,
          op: 'ne',
          value: '',
        },
      ],
    }
    onUpdateActionSpec(nextAction, `新增受控动作前提条件 ${field}`)
    setNewPrecondField('')
    setNewPrecondDesc('')
  }

  const effectivePolicyId = selectedPolicyId || tunedOptionA.id
  const activeOption = effectivePolicyId === tunedOptionB.id ? tunedOptionB : tunedOptionA
  const activeSummary =
    effectivePolicyId === tunedOptionB.id ? comparison.optionB : comparison.optionA

  const handleCommitWriteback = (): void => {
    onSelectPolicyDecision(effectivePolicyId)

    const alreadyCommitted = new Set(committedLedger?.committedEntityIds ?? [])
    const candidatesWithLedgerStatus = candidates.map((row, idx) => {
      const entityId = resolveCandidateEntityId(row, idx)
      if (!alreadyCommitted.has(entityId)) {
        return row
      }
      return {
        ...row,
        compensation_status: 'COMPENSATED',
        case_status: 'RESOLVED',
      }
    })

    const nextSim = simulateScenarioComparison(
      actionSpec,
      candidatesWithLedgerStatus,
      tunedOptionA,
      tunedOptionB,
    )
    const nextSummary = effectivePolicyId === tunedOptionB.id ? nextSim.optionB : nextSim.optionA

    const newlyCommittedIds = nextSummary.writebackRows
      .filter((w) => w.status.startsWith('AUTO'))
      .map((w) => w.entityId)

    if (committedLedger && newlyCommittedIds.length === 0) {
      setCommittedLedger({
        ...committedLedger,
        duplicatePreventedCount: committedLedger.duplicatePreventedCount + 1,
        lastClickMessage: `幂等防重发保护已生效：已办结的 ${committedLedger.executedCount} 单状态已锁定，重复点击新增支出 ¥0（绝不重复发券/扣分）。`,
      })
      return
    }

    const mergedCommittedIds = Array.from(new Set([...alreadyCommitted, ...newlyCommittedIds]))
    const priorRows = committedLedger?.rows ?? []
    const priorImpact = committedLedger?.totalImpact ?? 0
    const mergedRows = [...priorRows, ...nextSummary.writebackRows]

    setCommittedLedger({
      policyId: effectivePolicyId,
      committedEntityIds: mergedCommittedIds,
      rows: mergedRows,
      totalImpact: priorImpact + nextSummary.totalFinancialImpact,
      executedCount: (committedLedger?.executedCount ?? 0) + nextSummary.autoExecutedCount,
      pendingCount: nextSummary.pendingApprovalCount,
      blockedCount: nextSummary.blockedCount,
      duplicatePreventedCount: committedLedger?.duplicatePreventedCount ?? 0,
      lastClickMessage: `已安全写入状态变更账本：采纳 ${activeOption.name}，本次自动办结 ${nextSummary.autoExecutedCount} 单，转主管审批 ${nextSummary.pendingApprovalCount} 单，前提未过拦住 ${nextSummary.blockedCount} 单，累计支出 ¥${priorImpact + nextSummary.totalFinancialImpact}。`,
    })
  }

  const approvalMax = actionSpec.approvalPolicy.autoApproveMaxValue ?? 30
  const isTeaTrack = blueprint.namespacePrefix === 'tea'
  const showAnatomy = perspective !== 'engineer'
  const showEngineer = perspective !== 'anatomy'

  return (
    <div className="v3-stage-root" data-testid="stage-4-action">
      <div className="v3-step-two-zone">
        {showAnatomy ? (
          <div className="v3-step-main-zone" data-testid="stage4-anatomy-pane">
            <section className="v3-break-banner">
              <div className="v3-break-copy">
                <div className="v3-panel-header">
                  <h2>受控业务动作：{actionSpec.summary}</h2>
                  <span className="v3-mini-pill is-pass">
                    三道安全阀已就位 · 体检拦截 {shaclViolationsCount} 条
                  </span>
                </div>
                <p>
                  查出问题后，不能让每个人直接去改原表。把办事动作封装成带规则的“标准办事窗口”，就能防重发、防负金额错单、超额自动找主管签字。
                </p>
              </div>

              <div className="v3-action-cards">
                <article className="v3-action-mini-card">
                  <strong>① 办理前提</strong>
                  <span className="v3-small-copy">
                    {isTeaTrack
                      ? '实付金额 > 0 元且投诉为“待处理”，拦住异常退款单和重复发券。'
                      : actionSpec.preconditions.map((p) => p.label).join('；')}
                  </span>
                </article>
                <article className="v3-action-mini-card">
                  <strong>
                    ② {approvalMax}
                    {isTeaTrack ? '元店长审批线' : ' 积分风控审批线'}
                  </strong>
                  <span className="v3-small-copy">
                    {isTeaTrack
                      ? `${approvalMax} 元及以内直接自动办结；超过 ${approvalMax} 元自动转交负责店长人工审批。`
                      : `${approvalMax} 积分及以内自动处置；超过 ${approvalMax} 积分转交风控总监审批。`}
                  </span>
                </article>
                <article className="v3-action-mini-card">
                  <strong>③ 自动更新投诉进度</strong>
                  <span className="v3-small-copy">
                    {isTeaTrack
                      ? '发券成功后自动把客诉表状态更新为“已赔付”，彻底杜绝二次重复赔付。'
                      : '处置完成后同步写回风控工单与积分台账，杜绝重复扣分。'}
                  </span>
                </article>
              </div>
            </section>

            <section className="v3-panel">
              <div className="v3-panel-header">
                <div>
                  <strong>双方案试算对比沙盘（正式办事之前先算账）</strong>
                  <span className="v3-muted-text">
                    当前状态：{stagePassed ? '已选定试算方案并配置前置门禁' : '点击对比方案 A 与 B'}
                  </span>
                </div>
              </div>

              <div className="v3-scenario-grid" data-testid="stage4-scenario-comparison">
                <article
                  className={`v3-scenario-card ${effectivePolicyId === tunedOptionA.id ? 'is-selected' : ''}`}
                >
                  <div className="v3-panel-header">
                    <strong>{tunedOptionA.name}</strong>
                    <button
                      type="button"
                      className={`v3-pill-btn ${effectivePolicyId === tunedOptionA.id ? 'is-active' : ''}`}
                      data-testid="stage4-select-option-a"
                      onClick={() => onSelectPolicyDecision(tunedOptionA.id)}
                    >
                      {effectivePolicyId === tunedOptionA.id ? '当前试算采纳' : '采纳方案 A'}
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
                    <span>自动办结 {comparison.optionA.autoExecutedCount} 单</span>
                    <span>转店长审批 {comparison.optionA.pendingApprovalCount} 单</span>
                    <span>拦住 {comparison.optionA.blockedCount} 单</span>
                    <span>总支出 ¥{comparison.optionA.totalFinancialImpact}</span>
                  </div>
                </article>

                <article
                  className={`v3-scenario-card ${effectivePolicyId === tunedOptionB.id ? 'is-selected' : ''}`}
                >
                  <div className="v3-panel-header">
                    <strong>{tunedOptionB.name}</strong>
                    <button
                      type="button"
                      className={`v3-pill-btn ${effectivePolicyId === tunedOptionB.id ? 'is-active' : ''}`}
                      data-testid="stage4-select-option-b"
                      onClick={() => onSelectPolicyDecision(tunedOptionB.id)}
                    >
                      {effectivePolicyId === tunedOptionB.id ? '当前试算采纳' : '采纳方案 B'}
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
                    <span>自动办结 {comparison.optionB.autoExecutedCount} 单</span>
                    <span>转店长审批 {comparison.optionB.pendingApprovalCount} 单</span>
                    <span>拦住 {comparison.optionB.blockedCount} 单</span>
                    <span>总支出 ¥{comparison.optionB.totalFinancialImpact}</span>
                  </div>
                </article>
              </div>

              <div className="v3-inline-form">
                <input
                  type="text"
                  className="v3-input"
                  placeholder="前提字段（如 overtime_minutes）"
                  value={newPrecondField}
                  onChange={(e) => setNewPrecondField(e.target.value)}
                />
                <input
                  type="text"
                  className="v3-input"
                  placeholder="前提条件说明"
                  value={newPrecondDesc}
                  onChange={(e) => setNewPrecondDesc(e.target.value)}
                />
                <button
                  type="button"
                  className="v3-btn-secondary"
                  data-testid="stage4-add-precond-btn"
                  onClick={handleAddPrecondition}
                >
                  + 加前提门禁
                </button>
              </div>
            </section>

            <section className="v3-panel">
              <div className="v3-panel-header">
                <div>
                  <strong>模拟执行对账表（试算阶段不改真实业务表）</strong>
                  <span className="v3-muted-text">
                    逐单校验前提与 {approvalMax} 审批线（当前预览：{activeOption.name}）
                  </span>
                </div>
                <button
                  type="button"
                  className="v3-btn-secondary"
                  data-testid="stage4-commit-writeback-btn"
                  onClick={handleCommitWriteback}
                >
                  执行模拟状态写回（生成防重发账本）
                </button>
              </div>

              {activeSummary.writebackRows.length === 0 ? (
                <div className="v3-alert is-info">
                  当前阈值下没有命中的待处理单据，可调低阈值观察试算结果。
                </div>
              ) : (
                <div className="v3-csv-scroll">
                  <table className="v3-data-table" data-testid="stage4-reconciliation-table">
                    <thead>
                      <tr>
                        <th>单号</th>
                        <th>拟发方案</th>
                        <th>模拟结果</th>
                        <th>说明</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeSummary.writebackRows.map((w, idx) => {
                        const statusMeta = mapWritebackStatusLabel(w.status)
                        return (
                          <tr key={`${w.entityId}-${w.field}-${idx}`}>
                            <td>
                              <strong>{w.entityId}</strong>
                            </td>
                            <td>{activeOption.name}</td>
                            <td>
                              <span className={`v3-mini-pill ${statusMeta.tone}`}>
                                {statusMeta.label}
                              </span>
                            </td>
                            <td>{w.reason}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {committedLedger ? (
                <div className="v3-stack-xs" data-testid="stage4-writeback-ledger">
                  <div className="v3-alert is-success">
                    <strong>状态写回账本回执：</strong>
                    {committedLedger.lastClickMessage}
                    {committedLedger.duplicatePreventedCount > 0 ? (
                      <span>
                        {' '}
                        （已累计拦截重复提交 {committedLedger.duplicatePreventedCount} 次）
                      </span>
                    ) : null}
                  </div>
                  <div className="v3-metrics-strip">
                    <span>已写回单据：{committedLedger.committedEntityIds.length} 笔</span>
                    <span>累计支出：¥{committedLedger.totalImpact}</span>
                    <span>防重复拦截：{committedLedger.duplicatePreventedCount} 次</span>
                  </div>
                  {committedLedger.rows.slice(0, 6).map((w, idx) => {
                    const statusMeta = mapWritebackStatusLabel(w.status)
                    return (
                      <div key={`${w.entityId}-${idx}`} className="v3-rule-row">
                        <strong>{w.entityId}</strong> · {w.table}.{w.field}:{' '}
                        <code>{w.oldValue}</code> → <code>{w.newValue}</code>{' '}
                        <span className={`v3-mini-pill ${statusMeta.tone}`}>
                          {statusMeta.label}
                        </span>{' '}
                        — {w.reason}
                      </div>
                    )
                  })}
                </div>
              ) : null}
            </section>
          </div>
        ) : null}

        {showEngineer ? (
          <aside className="v3-step-side-zone" data-testid="stage4-engineer-pane">
            <div className="v3-panel v3-concept-card">
              <strong>本步概念秒懂卡（日常大白话 ↔ 本体标准词）</strong>
              <div className="v3-concept-highlight">
                <strong>为什么本体不只是看大屏？</strong>
                <p className="v3-small-copy">
                  只看报表不能创造利润；把“发券、改状态”做成先试算、带前提校验、有审批线的受控动作，本体才能安全驱动日常业务。
                </p>
              </div>
              <div className="v3-stack-xs">
                <div className="v3-concept-item">
                  <span className="v3-small-copy">大白话：定死前提与审批线的安全办事窗口</span>
                  <span className="v3-muted-text">↔ 标准词：受控业务动作 (ActionType)</span>
                </div>
                <div className="v3-concept-item">
                  <span className="v3-small-copy">大白话：正式执行前先对比两套方案花多少钱</span>
                  <span className="v3-muted-text">↔ 标准词：假设对比沙盘 (Scenario What-If)</span>
                </div>
                <div className="v3-concept-item">
                  <span className="v3-small-copy">大白话：合规办结后把新状态写回业务表</span>
                  <span className="v3-muted-text">↔ 标准词：受控状态回写 (Writeback)</span>
                </div>
              </div>
            </div>

            <details className="v3-panel v3-archive-details">
              <summary className="v3-archive-summary" data-testid="stage4-archive-toggle">
                <span>系统自动生成的工程存档（actions.osdk.ts）</span>
                <span className="v3-mini-pill">展开查看接口契约</span>
              </summary>
              <div className="v3-stack-xs">
                <span className="v3-muted-text">
                  业务员定下的 {approvalMax}{' '}
                  审批线和防重发规矩，已经打包成研发可直接接线的标准动作接口。
                </span>
                <pre className="v3-code-preview is-tall" data-testid="stage4-osdk-preview">
                  {osdkCode}
                </pre>
              </div>
            </details>

            <div className="v3-panel">
              <p className="v3-small-copy">
                已锁定方案与安全回写规则，最后一关把 AI 智能体也管起来！
              </p>
              <button
                type="button"
                className="v3-btn-primary"
                data-testid="stage4-next-btn"
                onClick={onNextStage}
              >
                <span>进入第 5 步：给 AI 装上四道安检门 →</span>
              </button>
            </div>
          </aside>
        ) : null}
      </div>

      {!showEngineer ? (
        <div className="v3-stage-footer">
          <span className="v3-muted-text">
            已锁定方案与安全回写规则，最后一关把 AI 智能体也管起来！
          </span>
          <button
            type="button"
            className="v3-btn-primary"
            data-testid="stage4-next-btn"
            onClick={onNextStage}
          >
            <span>进入第 5 步：给 AI 装上四道安检门 →</span>
          </button>
        </div>
      ) : null}
    </div>
  )
}
