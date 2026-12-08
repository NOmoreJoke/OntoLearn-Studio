import { useMemo, useState, type JSX } from 'react'
import { OntologyGraphCanvas } from '../components/OntologyGraphCanvas'
import { V3Icon } from '../components/V3Icon'
import type { StudioTrackId, WorkbenchPerspective } from '../components/V3TopBar'
import { parseTurtleToShaclShapes, serializeShaclToTurtle } from '../kernel/reasoner-and-shacl'
import type {
  DerivationRuleSpec,
  HydrationResult,
  OntologyBlueprint,
  ReasoningOutput,
  ShaclShapeSpec,
  ShaclValidationOutput,
  ShaclViolation,
} from '../kernel/types'

interface Stage2RulesAndShaclProps {
  perspective?: WorkbenchPerspective
  track: StudioTrackId
  useStressDataset: boolean
  onToggleStressDataset: (useStress: boolean) => void
  schemaDriftInjected: boolean
  onToggleSchemaDrift: (injected: boolean) => void
  onFixSchemaDrift?: () => void
  blueprint: OntologyBlueprint
  hydration: HydrationResult
  shaclShapes: readonly ShaclShapeSpec[]
  derivationRules: readonly DerivationRuleSpec[]
  reasoning: ReasoningOutput
  shaclResult: ShaclValidationOutput
  stagePassed: boolean
  onUpdateShaclShapes: (next: readonly ShaclShapeSpec[], label: string) => void
  onUpdateDerivationRules: (next: readonly DerivationRuleSpec[], label: string) => void
  onVerifyStage2?: () => void
  onNextStage: () => void
}

const TABLE_FRIENDLY_NAMES: Record<string, string> = {
  orders_wide: '订单表.xlsx',
  members: '会员表.xlsx',
  stores_staff: '门店与店长表.xlsx',
  complaints: '超时投诉表.xlsx',
  obj_dealer: '经销商主表',
  obj_terminal: '终端门店表',
  obj_bottle_unit: '单瓶码表',
  fact_bottle_scan: '开瓶扫码表',
  obj_member: '会员档案表',
  act_risk_case: '风控工单表',
}

function formatViolationRow(v: ShaclViolation): {
  sourceLabel: string
  recordLabel: string
  reasonLabel: string
} {
  const tableLabel = v.sourceRowRef
    ? (TABLE_FRIENDLY_NAMES[v.sourceRowRef.tableId] ?? v.sourceRowRef.tableId)
    : '当前数据集'
  const sourceLabel = v.sourceRowRef
    ? `${tableLabel} · 第 ${v.sourceRowRef.rowIndex} 行`
    : tableLabel

  const pk = v.sourceRowRef?.pkValue ?? v.focusNodeIri
  let recordLabel = pk
  let reasonLabel = v.message

  if (pk === 'SO-107') {
    recordLabel = 'SO-107'
    reasonLabel = '实付金额填了 -18.00 元（实付金额必须 >= 0 元）'
  } else if (pk === 'SO-106') {
    recordLabel = 'SO-106'
    reasonLabel = '漏填了下单门店（每笔订单必须关联有效门店）'
  } else if (pk === 'S-09') {
    recordLabel = '陆家嘴快闪店 (S-09)'
    reasonLabel = '填了已离职店长工号 EMP-999（花名册里查无此人）'
  }

  return { sourceLabel, recordLabel, reasonLabel }
}

function formatVipProofCard(
  subjectValue: string,
  objectValue: string,
  ruleLabel: string,
  premisesCount: number,
): {
  title: string
  evidence: string
  tag: string
} {
  if (subjectValue.includes('M-018')) {
    return {
      title: '王敏（编号 M-018 · 黑金会员）',
      evidence: '命中依据：订单 SO-101 超时 24 分钟 + 严重投诉 CMP-01',
      tag: '需优先挽回客户 (ChurnRiskMember)',
    }
  }
  if (subjectValue.includes('M-031')) {
    return {
      title: '林深（编号 M-031 · 黑金会员）',
      evidence: '命中依据：订单 SO-103 超时 28 分钟 + 严重投诉 CMP-02',
      tag: '需优先挽回客户 (ChurnRiskMember)',
    }
  }
  const shortSubject = subjectValue.includes('#')
    ? subjectValue.slice(subjectValue.indexOf('#') + 1)
    : subjectValue
  const shortObject = objectValue.includes('#')
    ? objectValue.slice(objectValue.indexOf('#') + 1)
    : objectValue
  return {
    title: shortSubject,
    evidence: `命中规则：${ruleLabel}（依据 ${premisesCount} 条业务事实）`,
    tag: shortObject,
  }
}

export function Stage2RulesAndShacl({
  perspective = 'dual',
  track,
  useStressDataset,
  onToggleStressDataset,
  schemaDriftInjected,
  onToggleSchemaDrift,
  onFixSchemaDrift,
  blueprint,
  hydration,
  shaclShapes,
  derivationRules,
  reasoning,
  shaclResult,
  stagePassed,
  onUpdateShaclShapes,
  onUpdateDerivationRules,
  onVerifyStage2,
  onNextStage,
}: Stage2RulesAndShaclProps): JSX.Element {
  const generatedShaclTtl = useMemo(
    () => serializeShaclToTurtle(shaclShapes, blueprint.namespacePrefix, blueprint.namespaceUri),
    [blueprint.namespacePrefix, blueprint.namespaceUri, shaclShapes],
  )
  const [shaclDraft, setShaclDraft] = useState<string | null>(null)
  const [shaclFeedback, setShaclFeedback] = useState<{ ok: boolean; text: string } | null>(null)

  const [newShapeTargetClass, setNewShapeTargetClass] = useState(
    blueprint.classes[0]?.localName ?? '',
  )
  const effectiveNewShapeTargetClass = blueprint.classes.some(
    (c) => c.localName === newShapeTargetClass,
  )
    ? newShapeTargetClass
    : (blueprint.classes[0]?.localName ?? '')
  const [newShapePropPath, setNewShapePropPath] = useState('')
  const [newShapeMessage, setNewShapeMessage] = useState('')
  const [newShapeMinCount, setNewShapeMinCount] = useState('1')
  const [newShapePattern, setNewShapePattern] = useState('')

  const effectiveShaclTtl = shaclDraft ?? generatedShaclTtl

  const handleToggleRule = (ruleId: string): void => {
    const next = derivationRules.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r))
    onUpdateDerivationRules(next, `切换自动贴标规则 ${ruleId}`)
    onVerifyStage2?.()
  }

  const handleRemoveConstraint = (shapeId: string, constraintId: string): void => {
    const next = shaclShapes
      .map((s) =>
        s.id === shapeId
          ? { ...s, constraints: s.constraints.filter((c) => c.id !== constraintId) }
          : s,
      )
      .filter((s) => s.constraints.length > 0)
    onUpdateShaclShapes(next, `移除入库体检规则 ${constraintId}`)
    onVerifyStage2?.()
  }

  const handleAddShaclConstraint = (): void => {
    const targetClassLocal = effectiveNewShapeTargetClass || blueprint.classes[0]?.localName || ''
    const pathLocal = newShapePropPath.trim()
    if (!targetClassLocal || !pathLocal) {
      return
    }
    const minCountNum = Number(newShapeMinCount)
    const constraint = {
      id: `c_${targetClassLocal}_${pathLocal}_${shaclShapes.length + 1}`,
      pathLocal,
      minCount: Number.isFinite(minCountNum) && minCountNum > 0 ? minCountNum : undefined,
      pattern: newShapePattern.trim() || undefined,
      message: newShapeMessage.trim() || `${targetClassLocal}.${pathLocal} 未通过入库体检`,
    }

    const existing = shaclShapes.find((s) => s.targetClassLocal === targetClassLocal)
    const nextShapes: ShaclShapeSpec[] = existing
      ? shaclShapes.map((s) =>
          s.id === existing.id ? { ...s, constraints: [...s.constraints, constraint] } : s,
        )
      : [
          ...shaclShapes,
          {
            id: `${targetClassLocal}CustomShape`,
            targetClassLocal,
            label: `${targetClassLocal} 自定义体检规则`,
            constraints: [constraint],
          },
        ]
    onUpdateShaclShapes(nextShapes, `新增体检规则 ${targetClassLocal}.${pathLocal}`)
    onVerifyStage2?.()
    setNewShapePropPath('')
    setNewShapeMessage('')
    setNewShapePattern('')
  }

  const handleApplyShaclTurtle = (): void => {
    const parsed = parseTurtleToShaclShapes(effectiveShaclTtl, blueprint.namespaceUri)
    if (!parsed.ok) {
      setShaclFeedback({
        ok: false,
        text: `第 ${parsed.line} 行校验档案语法错误：${parsed.message}`,
      })
      return
    }
    setShaclDraft(null)
    setShaclFeedback({
      ok: true,
      text: `已同步并启用 ${parsed.shapes.length} 组入库体检规则`,
    })
    onUpdateShaclShapes(parsed.shapes, '从 .shacl.ttl 档案更新体检规则')
    onVerifyStage2?.()
  }

  const proofItems = useMemo(
    () => reasoning.inferredTriples.filter((t) => Boolean(t.proof)),
    [reasoning.inferredTriples],
  )

  const vipProofItems = useMemo(() => {
    const churnOnly = proofItems.filter(
      (t) => t.object.kind === 'iri' && t.object.value.endsWith('ChurnRiskMember'),
    )
    return churnOnly.length > 0 ? churnOnly : proofItems
  }, [proofItems])

  const violatedIris = useMemo(
    () => Array.from(new Set(shaclResult.violations.map((v) => v.focusNodeIri))),
    [shaclResult.violations],
  )

  const showAnatomy = perspective !== 'engineer'
  const showEngineer = perspective !== 'anatomy'
  const isTeaTrack = blueprint.namespacePrefix === 'tea'
  const isJsyTrack = blueprint.namespacePrefix === 'jsy'

  return (
    <div className="v3-stage-root" data-testid="stage-2-rules-shacl">
      <section className="v3-break-banner">
        <div className="v3-break-copy">
          <h2>
            {isJsyTrack
              ? '同一批溯源台账：什么时候该严防错漏，什么时候该自动标出异常？'
              : isTeaTrack
                ? '同一批茶饮数据：什么时候该严防错漏，什么时候该自动贴标签？'
                : '同一批业务数据：什么时候该严防错漏，什么时候该自动贴标签？'}
          </h2>
          <p>
            {isJsyTrack
              ? '积分负数、空瓶码必须在入口拦下来；而对正常入库的扫码流水，系统会根据异地城市与共享设备指纹自动标出疑似窜货与黑产线索。'
              : '异常记录必须先在入口拦下来，避免错账流出；但面对正常订单与投诉，系统可以根据业务经验自动识别重点客户。'}
          </p>
        </div>

        <div className="v3-break-actions">
          {track === 'tea-bootcamp' ? (
            <>
              <button
                type="button"
                className={`v3-btn-secondary ${useStressDataset ? 'is-active' : ''}`}
                data-testid="stage2-toggle-stress-btn"
                onClick={() => {
                  onToggleStressDataset(!useStressDataset)
                  onVerifyStage2?.()
                }}
              >
                {useStressDataset ? '切回正常数据' : '含异常演练数据包'}
              </button>
              <button
                type="button"
                className={`v3-btn-ghost ${schemaDriftInjected ? 'is-active' : ''}`}
                data-testid="stage2-toggle-drift-btn"
                onClick={() => onToggleSchemaDrift(!schemaDriftInjected)}
              >
                {schemaDriftInjected
                  ? '恢复原始列名（门店编号）'
                  : '模拟上游改列名（门店编号 → 新店铺代码）'}
              </button>
            </>
          ) : null}
        </div>
      </section>

      {hydration.schemaDriftIssues.length > 0 ? (
        <div className="v3-alert is-warning v3-drift-banner" data-testid="stage2-drift-alert">
          <div>
            <strong>上游提醒：门店系统把「门店编号」改名成了「新店铺代码」</strong>
            {hydration.schemaDriftIssues.map((d) => (
              <div key={`${d.mappingId}-${d.missingColumn}`} className="v3-small-copy">
                表 <code>{d.tableId}</code> 原先对齐列 <code>{d.missingColumn}</code>
                。不用改业务规则或重画关系图，点右侧按钮重新对齐列名即可恢复数据读取。
              </div>
            ))}
          </div>
          {onFixSchemaDrift ? (
            <button
              type="button"
              className="v3-btn-secondary"
              data-testid="stage2-fix-drift-btn"
              onClick={() => {
                onFixSchemaDrift()
                onVerifyStage2?.()
              }}
            >
              一键对齐到「新店铺代码」
            </button>
          ) : null}
        </div>
      ) : null}

      <div className={`v3-step-two-zone ${!showAnatomy || !showEngineer ? 'is-single' : ''}`}>
        {showAnatomy ? (
          <section className="v3-panel v3-step-main-zone" data-testid="stage2-anatomy-pane">
            <div className="v3-stack-md">
              {/* Section 1: 入库体检门禁 */}
              <div className="v3-stack-sm">
                <div className="v3-panel-header">
                  <div>
                    <strong>
                      1. 入库体检门禁：{shaclResult.violations.length}{' '}
                      条错漏数据已被当场拦下（绝不混入正式台账）
                    </strong>
                    <span className="v3-muted-text">没达标绝不放行，直接定位到原始表格与行号</span>
                  </div>
                  <span
                    className={`v3-mini-pill ${
                      shaclResult.violations.length > 0 ? 'is-warn' : 'is-pass'
                    }`}
                  >
                    {shaclResult.violations.length > 0
                      ? `已拦截 ${shaclResult.violations.length} 条异常`
                      : '全员体检通过'}
                  </span>
                </div>

                <div data-testid="stage2-violation-list">
                  {shaclResult.violations.length === 0 ? (
                    <div className="v3-alert is-success">
                      {isTeaTrack
                        ? '当前数据包 100% 通过所有入库体检门禁。可点击右上角「含异常演练数据包」查看负金额、漏填门店与离职店长的拦截效果。'
                        : '当前数据集 100% 通过所有已配置的入库体检门禁，暂无违规拦截记录。'}
                    </div>
                  ) : (
                    <div className="v3-csv-scroll">
                      <table className="v3-data-table">
                        <thead>
                          <tr>
                            <th>来源表格与行号</th>
                            <th>异常记录</th>
                            <th>体检未通过原因</th>
                            <th>门禁处理</th>
                          </tr>
                        </thead>
                        <tbody>
                          {shaclResult.violations.slice(0, 8).map((v) => {
                            const formatted = formatViolationRow(v)
                            return (
                              <tr key={v.id}>
                                <td>{formatted.sourceLabel}</td>
                                <td>
                                  <strong>{formatted.recordLabel}</strong>
                                </td>
                                <td>{formatted.reasonLabel}</td>
                                <td>
                                  <span className="v3-mini-pill is-warn">已拦截</span>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <details className="v3-inline-create-details">
                  <summary className="v3-muted-text">
                    管理入库体检规则（当前已配置 {shaclShapes.length} 组）
                  </summary>
                  <div className="v3-stack-xs">
                    {shaclShapes.map((shape) => (
                      <div key={shape.id} className="v3-rule-row">
                        <strong>
                          {shape.label} ({shape.targetClassLocal})
                        </strong>
                        <div className="v3-stack-xs">
                          {shape.constraints.map((c) => (
                            <div key={c.id} className="v3-kv-line">
                              <span>
                                <code>{c.pathLocal}</code> — {c.message}
                              </span>
                              <button
                                type="button"
                                className="v3-btn-ghost"
                                onClick={() => handleRemoveConstraint(shape.id, c.id)}
                              >
                                移除
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}

                    <div className="v3-inline-form">
                      <select
                        className="v3-select"
                        value={effectiveNewShapeTargetClass}
                        onChange={(e) => setNewShapeTargetClass(e.target.value)}
                      >
                        {blueprint.classes.map((c) => (
                          <option key={c.localName} value={c.localName}>
                            {c.label} ({c.localName})
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        className="v3-input"
                        placeholder="字段名 (如 paidAmount)"
                        value={newShapePropPath}
                        onChange={(e) => setNewShapePropPath(e.target.value)}
                      />
                      <input
                        type="text"
                        className="v3-input"
                        placeholder="最少填几项 (如 1)"
                        value={newShapeMinCount}
                        onChange={(e) => setNewShapeMinCount(e.target.value)}
                      />
                      <input
                        type="text"
                        className="v3-input"
                        placeholder="格式校验 (可选)"
                        value={newShapePattern}
                        onChange={(e) => setNewShapePattern(e.target.value)}
                      />
                      <input
                        type="text"
                        className="v3-input"
                        placeholder="拦截提示语"
                        value={newShapeMessage}
                        onChange={(e) => setNewShapeMessage(e.target.value)}
                      />
                      <button
                        type="button"
                        className="v3-btn-secondary"
                        data-testid="stage2-add-shacl-btn"
                        onClick={handleAddShaclConstraint}
                      >
                        + 添加体检规则
                      </button>
                    </div>
                  </div>
                </details>
              </div>

              {/* Section 2: 经验自动贴标签 */}
              <div className="v3-stack-sm">
                <div className="v3-panel-header">
                  <div>
                    <strong>2. 经验自动贴标签：原表没写的重点客户，系统自动帮你标出来</strong>
                    <span className="v3-muted-text">
                      开关业务经验规则，实时查看系统自动补上的标签与依据
                    </span>
                  </div>
                  <span className="v3-mini-pill is-pass">
                    自动标出 {vipProofItems.length} 条记录
                  </span>
                </div>

                <div className="v3-stack-xs">
                  {derivationRules.map((rule) => (
                    <div key={rule.id} className="v3-rule-row">
                      <label className="v3-checkbox-row">
                        <input
                          type="checkbox"
                          data-testid={`rule-toggle-${rule.id}`}
                          checked={rule.enabled}
                          onChange={() => handleToggleRule(rule.id)}
                        />
                        <div>
                          <strong>
                            {rule.enabled ? '已开启规则：' : '已暂停规则：'}
                            {rule.label}
                          </strong>
                          <div className="v3-muted-text">{rule.description}</div>
                        </div>
                      </label>
                    </div>
                  ))}
                </div>

                {vipProofItems.length > 0 ? (
                  <div className="v3-vip-grid" data-testid="stage2-proof-list">
                    {vipProofItems.slice(0, 6).map((triple, idx) => {
                      const card = formatVipProofCard(
                        triple.subject.value,
                        triple.object.value,
                        triple.proof?.ruleLabel ?? '经验规则',
                        triple.proof?.premises.length ?? 0,
                      )
                      return (
                        <article key={`${triple.proof?.ruleId}-${idx}`} className="v3-vip-card">
                          <div className="v3-vip-card-head">
                            <strong>{card.title}</strong>
                            <span className="v3-mini-pill is-pass">{card.tag}</span>
                          </div>
                          <div className="v3-small-copy">{card.evidence}</div>
                        </article>
                      )
                    })}
                  </div>
                ) : (
                  <div className="v3-alert is-warning" data-testid="stage2-proof-list">
                    当前暂无满足条件的自动贴标记录（请确认已勾选上方自动贴标规则）。
                  </div>
                )}
              </div>

              <OntologyGraphCanvas
                blueprint={blueprint}
                assertedTriples={hydration.triples}
                inferredTriples={reasoning.inferredTriples}
                violatedEntityIris={violatedIris}
                violations={shaclResult.violations}
                modeDefault="chain"
                diagramKind={isTeaTrack ? 'tea-guard' : 'custom-guard'}
                title="实时体检与贴标关系图：红框代表被门禁拦住的问题记录，紫框代表自动标出的重点标签"
              />
            </div>
          </section>
        ) : null}

        {showEngineer ? (
          <aside className="v3-step-side-zone v3-stack-md" data-testid="stage2-engineer-pane">
            <section className="v3-concept-card">
              <strong>本步概念秒懂卡（日常大白话 ↔ 本体标准词）</strong>
              <div className="v3-stack-xs">
                <div className="v3-concept-item">
                  <div className="v3-concept-item-head">
                    <strong>写进台账前的“入库体检门禁”</strong>
                    <span className="v3-mini-pill">封闭校验 SHACL</span>
                  </div>
                  <span className="v3-muted-text">
                    没达标绝不放行：负金额、漏填门店、已离职店长全部当场拦下。
                  </span>
                </div>

                <div className="v3-concept-item">
                  <div className="v3-concept-item-head">
                    <strong>顺着经验“自动贴标签”</strong>
                    <span className="v3-mini-pill">开放推理 OWL</span>
                  </div>
                  <span className="v3-muted-text">
                    源表从未存过“待挽回”，系统根据规则自动为王敏、林深补上标签。
                  </span>
                </div>

                <div className="v3-concept-item">
                  <div className="v3-concept-item-head">
                    <strong>上游改列名不崩的“列名对齐”</strong>
                    <span className="v3-mini-pill">映射层解耦</span>
                  </div>
                  <span className="v3-muted-text">
                    门店编号改名为新店铺代码，只需在连接处对齐一次，规则零修改。
                  </span>
                </div>
              </div>
            </section>

            <details className="v3-archive-details" open={perspective === 'engineer'}>
              <summary data-testid="stage2-archive-toggle">
                系统自动生成的工程存档（shapes.shacl.ttl · 无需手写代码）
              </summary>
              <div className="v3-stack-sm">
                <p className="v3-small-copy">
                  这些体检红线与自动识人规则会保存成标准校验档案，以后每批新表格导入都会自动执行：
                </p>

                <textarea
                  className="v3-code-editor is-tall"
                  data-testid="stage2-shacl-editor"
                  value={effectiveShaclTtl}
                  onChange={(e) => setShaclDraft(e.target.value)}
                />

                <div className="v3-btn-row">
                  <button
                    type="button"
                    className="v3-btn-secondary"
                    data-testid="stage2-apply-shacl-ttl-btn"
                    onClick={handleApplyShaclTurtle}
                  >
                    同步档案到校验器
                  </button>
                </div>

                {shaclFeedback ? (
                  <div
                    className={`v3-alert ${shaclFeedback.ok ? 'is-success' : 'is-danger'}`}
                    data-testid="stage2-shacl-feedback"
                  >
                    {shaclFeedback.text}
                  </div>
                ) : null}
              </div>
            </details>

            <div className="v3-stage-footer">
              <span className="v3-muted-text">
                体检结果：已拦下 {shaclResult.violations.length} 条异常数据，并自动标记出{' '}
                {vipProofItems.length} 条重点客户标签
                {stagePassed ? ' ✓' : ''}
              </span>
              <button
                type="button"
                className="v3-btn-primary"
                data-testid="stage2-next-btn"
                onClick={() => {
                  onVerifyStage2?.()
                  onNextStage()
                }}
              >
                <span>进入第 3 步：顺藤摸瓜查真相</span>
                <V3Icon name="arrow-right" size={14} />
              </button>
            </div>
          </aside>
        ) : (
          <div className="v3-stage-footer">
            <span className="v3-muted-text">
              体检结果：已拦下 {shaclResult.violations.length} 条异常数据，并自动标记出{' '}
              {vipProofItems.length} 条重点客户标签
              {stagePassed ? ' ✓' : ''}
            </span>
            <button
              type="button"
              className="v3-btn-primary"
              data-testid="stage2-next-btn"
              onClick={() => {
                onVerifyStage2?.()
                onNextStage()
              }}
            >
              <span>进入第 3 步：顺藤摸瓜查真相</span>
              <V3Icon name="arrow-right" size={14} />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
