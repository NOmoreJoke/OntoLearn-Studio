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
} from '../kernel/types'

interface Stage2RulesAndShaclProps {
  perspective: WorkbenchPerspective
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
  onNextStage: () => void
}

export function Stage2RulesAndShacl({
  perspective,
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
  const [newShapePropPath, setNewShapePropPath] = useState('')
  const [newShapeMessage, setNewShapeMessage] = useState('')
  const [newShapeMinCount, setNewShapeMinCount] = useState('1')
  const [newShapePattern, setNewShapePattern] = useState('')

  const effectiveShaclTtl = shaclDraft ?? generatedShaclTtl

  const handleToggleRule = (ruleId: string): void => {
    const next = derivationRules.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r))
    onUpdateDerivationRules(next, `切换推导规则 ${ruleId}`)
  }

  const handleRemoveConstraint = (shapeId: string, constraintId: string): void => {
    const next = shaclShapes
      .map((s) =>
        s.id === shapeId
          ? { ...s, constraints: s.constraints.filter((c) => c.id !== constraintId) }
          : s,
      )
      .filter((s) => s.constraints.length > 0)
    onUpdateShaclShapes(next, `移除 SHACL 约束 ${constraintId}`)
  }

  const handleAddShaclConstraint = (): void => {
    const targetClassLocal = newShapeTargetClass || blueprint.classes[0]?.localName || ''
    const pathLocal = newShapePropPath.trim()
    if (!targetClassLocal || !pathLocal) {
      return
    }
    const minCountNum = Number(newShapeMinCount)
    const constraint = {
      id: `c_${targetClassLocal}_${pathLocal}_${Date.now()}`,
      pathLocal,
      minCount: Number.isFinite(minCountNum) && minCountNum > 0 ? minCountNum : undefined,
      pattern: newShapePattern.trim() || undefined,
      message: newShapeMessage.trim() || `${targetClassLocal}.${pathLocal} 不满足业务写入约束`,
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
            label: `${targetClassLocal} 自定义质量形`,
            constraints: [constraint],
          },
        ]
    onUpdateShaclShapes(nextShapes, `新增 SHACL 约束 ${targetClassLocal}.${pathLocal}`)
    setNewShapePropPath('')
    setNewShapeMessage('')
    setNewShapePattern('')
  }

  const handleApplyShaclTurtle = (): void => {
    const parsed = parseTurtleToShaclShapes(effectiveShaclTtl, blueprint.namespaceUri)
    if (!parsed.ok) {
      setShaclFeedback({
        ok: false,
        text: `第 ${parsed.line} 行 SHACL Turtle 错误：${parsed.message}`,
      })
      return
    }
    setShaclDraft(null)
    setShaclFeedback({
      ok: true,
      text: `已解析并应用 ${parsed.shapes.length} 组 SHACL 校验形`,
    })
    onUpdateShaclShapes(parsed.shapes, '从 .shacl.ttl 代码更新约束规则')
  }

  const proofItems = useMemo(
    () => reasoning.inferredTriples.filter((t) => Boolean(t.proof)),
    [reasoning.inferredTriples],
  )

  const violatedIris = useMemo(
    () => Array.from(new Set(shaclResult.violations.map((v) => v.focusNodeIri))),
    [shaclResult.violations],
  )

  const showAnatomy = perspective !== 'engineer'
  const showEngineer = perspective !== 'anatomy'

  return (
    <div className="v3-stage-root" data-testid="stage-2-rules-shacl">
      <section className="v3-break-banner">
        <div className="v3-break-copy">
          <div className="v3-badge-row">
            <span className="v3-tag is-break">OWA 开放推理 (生出隐含关系)</span>
            <span className="v3-tag is-prove">CWA 封闭校验 (拦截脏数据写入)</span>
          </div>
          <h2>同一批数据：什么时候该宽容推理，什么时候该严格拦截？</h2>
          <p>
            切到 <strong>脏数据压力集</strong> 看 SHACL 如何定位负金额、空门店与孤立外键；切开{' '}
            <strong>Schema 漂移</strong> 体验当源表把 <code>store_id</code> 改名成{' '}
            <code>shop_code</code> 时，如何仅修改映射层保护上层语义不坍塌。
          </p>
        </div>

        <div className="v3-break-actions">
          {track === 'tea-bootcamp' ? (
            <>
              <button
                type="button"
                className={`v3-btn-secondary ${useStressDataset ? 'is-active' : ''}`}
                data-testid="stage2-toggle-stress-btn"
                onClick={() => onToggleStressDataset(!useStressDataset)}
              >
                {useStressDataset ? '当前：含脏数据压力集 (切回纯净基线)' : '切换为含脏数据压力集'}
              </button>
              <button
                type="button"
                className={`v3-btn-secondary ${schemaDriftInjected ? 'is-active' : ''}`}
                data-testid="stage2-toggle-drift-btn"
                onClick={() => onToggleSchemaDrift(!schemaDriftInjected)}
              >
                {schemaDriftInjected ? '关闭 Schema 漂移模拟' : '注入 Schema 列名漂移故障'}
              </button>
              {hydration.schemaDriftIssues.length > 0 && onFixSchemaDrift ? (
                <button
                  type="button"
                  className="v3-btn-ghost"
                  data-testid="stage2-fix-drift-btn"
                  onClick={onFixSchemaDrift}
                >
                  更新映射适配器修复漂移
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      </section>

      {hydration.schemaDriftIssues.length > 0 ? (
        <div className="v3-alert is-danger" data-testid="stage2-drift-alert">
          <strong>源表 Schema 列名漂移拦截：</strong>
          {hydration.schemaDriftIssues.map((d) => (
            <div key={`${d.mappingId}-${d.missingColumn}`}>
              表 <code>{d.tableId}</code> 映射 <code>{d.mappingId}</code> 期待列{' '}
              <code>{d.missingColumn}</code>（角色：{d.role}）——
              只需修改映射适配列名即可修复，上层本体与 SPARQL 零改动！
            </div>
          ))}
        </div>
      ) : null}

      <div className="v3-owa-cwa-grid">
        <article className="v3-contrast-card">
          <strong>OWA（Open-World Assumption · RDFS/OWL）</strong>
          <p>
            “没写出来 ≠ 不存在”。例如会员关联到多条超龄投诉，推理机顺着语义规则自动补全{' '}
            <strong>{reasoning.inferredTriples.length}</strong>{' '}
            条隐含三元组（含可点击追溯的规则证明链）。
          </p>
        </article>
        <article className="v3-contrast-card">
          <strong>CWA（Closed-World Assumption · W3C SHACL）</strong>
          <p>
            “写进动作前必须合格”。缺门店、负实付金额或超限规则立即进入{' '}
            <strong>{shaclResult.violations.length}</strong> 条违规清单并定位原始 CSV 行号。
          </p>
        </article>
      </div>

      <div className={`v3-dual-grid ${!showAnatomy || !showEngineer ? 'is-single' : ''}`}>
        {showAnatomy ? (
          <section className="v3-panel" data-testid="stage2-anatomy-pane">
            <div className="v3-panel-header">
              <div>
                <strong>左侧：推理规则证明链 & SHACL 违规定位</strong>
                <span className="v3-muted-text">支持开关推理规则与增删 SHACL 属性约束</span>
              </div>
              <span className={`v3-mini-pill ${stagePassed ? 'is-pass' : 'is-warn'}`}>
                推理 {reasoning.inferredTriples.length} 条 · 拦截 {shaclResult.violations.length} 条
              </span>
            </div>

            <div className="v3-stack-md">
              <div>
                <h3 className="v3-section-title">1. OWA 派生规则与可解释证明链</h3>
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
                          <strong>{rule.label}</strong>
                          <div className="v3-muted-text">{rule.description}</div>
                        </div>
                      </label>
                    </div>
                  ))}
                </div>

                {proofItems.length > 0 ? (
                  <div className="v3-proof-list" data-testid="stage2-proof-list">
                    {proofItems.slice(0, 6).map((triple, idx) => (
                      <div key={`${triple.proof?.ruleId}-${idx}`} className="v3-proof-item">
                        <span className="v3-mini-pill">{triple.proof?.ruleLabel}</span>{' '}
                        <span>
                          推导结论：<code>{triple.subject.value}</code> →{' '}
                          <code>{triple.object.value}</code>（依据{' '}
                          {triple.proof?.premises.length ?? 0} 条前提）
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="v3-alert is-warning">
                    当前暂无满足条件的派生三元组（请确认已勾选规则，或切换到含脏数据压力集查看推导效果）。
                  </div>
                )}
              </div>

              <div>
                <h3 className="v3-section-title">2. CWA SHACL 写入门禁与违规行追溯</h3>
                <div className="v3-stack-xs">
                  {shaclShapes.map((shape) => (
                    <div key={shape.id} className="v3-rule-row">
                      <strong>
                        {shape.label} (<code>sh:targetClass {shape.targetClassLocal}</code>)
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
                </div>

                <div className="v3-inline-form">
                  <select
                    className="v3-select"
                    value={newShapeTargetClass}
                    onChange={(e) => setNewShapeTargetClass(e.target.value)}
                  >
                    {blueprint.classes.map((c) => (
                      <option key={c.localName} value={c.localName}>
                        {c.localName}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    className="v3-input"
                    placeholder="属性名 (如 paidAmount)"
                    value={newShapePropPath}
                    onChange={(e) => setNewShapePropPath(e.target.value)}
                  />
                  <input
                    type="text"
                    className="v3-input"
                    placeholder="minCount (如 1)"
                    value={newShapeMinCount}
                    onChange={(e) => setNewShapeMinCount(e.target.value)}
                  />
                  <input
                    type="text"
                    className="v3-input"
                    placeholder="正则 (可选)"
                    value={newShapePattern}
                    onChange={(e) => setNewShapePattern(e.target.value)}
                  />
                  <input
                    type="text"
                    className="v3-input"
                    placeholder="违规提示"
                    value={newShapeMessage}
                    onChange={(e) => setNewShapeMessage(e.target.value)}
                  />
                  <button
                    type="button"
                    className="v3-btn-secondary"
                    data-testid="stage2-add-shacl-btn"
                    onClick={handleAddShaclConstraint}
                  >
                    + 加约束
                  </button>
                </div>

                <div className="v3-violation-list" data-testid="stage2-violation-list">
                  {shaclResult.violations.length === 0 ? (
                    <div className="v3-alert is-success">
                      当前数据集 100% 通过所有已配置的 SHACL 约束。
                    </div>
                  ) : (
                    shaclResult.violations.slice(0, 8).map((v) => (
                      <div key={v.id} className="v3-alert is-danger">
                        <strong>
                          [{v.constraintKind}] {v.focusClassLocal}.{v.pathLocal}
                        </strong>{' '}
                        — {v.message}
                        {v.sourceRowRef ? (
                          <span className="v3-muted-text">
                            {' '}
                            (溯源：{v.sourceRowRef.tableId} 第 {v.sourceRowRef.rowIndex} 行 · PK{' '}
                            {v.sourceRowRef.pkValue})
                          </span>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {showEngineer ? (
          <section className="v3-panel" data-testid="stage2-engineer-pane">
            <div className="v3-panel-header">
              <div>
                <strong>右侧：W3C SHACL (.shacl.ttl) 规范代码</strong>
                <span className="v3-muted-text">可由 Python pySHACL 原生校验的 Shapes 图谱</span>
              </div>
              <button
                type="button"
                className="v3-btn-secondary"
                data-testid="stage2-apply-shacl-ttl-btn"
                onClick={handleApplyShaclTurtle}
              >
                同步 .shacl.ttl 到校验器
              </button>
            </div>

            <textarea
              className="v3-code-editor is-tall"
              data-testid="stage2-shacl-editor"
              value={effectiveShaclTtl}
              onChange={(e) => setShaclDraft(e.target.value)}
            />

            {shaclFeedback ? (
              <div
                className={`v3-alert ${shaclFeedback.ok ? 'is-success' : 'is-danger'}`}
                data-testid="stage2-shacl-feedback"
              >
                {shaclFeedback.text}
              </div>
            ) : null}
          </section>
        ) : null}
      </div>

      <OntologyGraphCanvas
        blueprint={blueprint}
        assertedTriples={hydration.triples}
        inferredTriples={reasoning.inferredTriples}
        violatedEntityIris={violatedIris}
        modeDefault="instance"
        title="实例图谱：显式边 + 虚线推导边 + 红框 SHACL 违规节点"
      />

      <div className="v3-stage-footer">
        <span className="v3-muted-text">
          当前规则推导 {reasoning.inferredTriples.length} 条新边 · 发现{' '}
          {shaclResult.violations.length} 条质量违规
        </span>
        <button
          type="button"
          className="v3-btn-primary"
          data-testid="stage2-next-btn"
          onClick={onNextStage}
        >
          <span>进入 Stage 3：多跳图谱遍历与 SPARQL</span>
          <V3Icon name="arrow-right" size={14} />
        </button>
      </div>
    </div>
  )
}
