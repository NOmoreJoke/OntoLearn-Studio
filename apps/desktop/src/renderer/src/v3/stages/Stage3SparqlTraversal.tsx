import { useMemo, useState, type JSX } from 'react'
import { OntologyGraphCanvas } from '../components/OntologyGraphCanvas'
import { V3Icon } from '../components/V3Icon'
import type { WorkbenchPerspective } from '../components/V3TopBar'
import { executeReadOnlySparql } from '../kernel/sparql-engine'
import type {
  OntologyBlueprint,
  RdfTriple,
  SparqlExecutionResult,
  SparqlPresetQuestion,
} from '../kernel/types'

interface Stage3SparqlTraversalProps {
  perspective?: WorkbenchPerspective
  blueprint: OntologyBlueprint
  tableCount?: number
  assertedTriples: readonly RdfTriple[]
  inferredTriples: readonly RdfTriple[]
  questions: readonly SparqlPresetQuestion[]
  activeSparqlText: string
  onChangeSparqlText: (next: string) => void
  stagePassed: boolean
  onQueryExecutedWithResults: () => void
  onNextStage: () => void
}

interface MetroStop {
  title: string
  headline: string
  detail: string
  edgeLabel?: string
  wired: boolean
}

function getQuestionTag(q: SparqlPresetQuestion, active: boolean): string {
  if (q.id === 'Q-TEA-01') return active ? '正在查看 · 跨 4 张表' : '跨 4 张表'
  if (q.id === 'Q-TEA-02') return active ? '正在查看 · 自动标签对比' : '自动标签对比 · 命中 2 位'
  if (q.id === 'Q-TEA-03')
    return active ? '正在查看 · 唯一编号核验' : '唯一编号核验 · M-018 与 M-209'
  if (q.id === 'Q-JSY-01') return active ? '正在查看 · 跨表窜货溯源' : '跨表窜货溯源'
  if (q.id === 'Q-JSY-02') return active ? '正在查看 · 共享设备排查' : '共享设备排查'
  return active ? '正在查看' : '点击查验'
}

export function Stage3SparqlTraversal({
  perspective = 'dual',
  blueprint,
  tableCount,
  assertedTriples,
  inferredTriples,
  questions,
  activeSparqlText,
  onChangeSparqlText,
  stagePassed,
  onQueryExecutedWithResults,
  onNextStage,
}: Stage3SparqlTraversalProps): JSX.Element {
  const [selectedQuestionId, setSelectedQuestionId] = useState<string>(questions[0]?.id ?? '')
  const [includeInferred, setIncludeInferred] = useState<boolean>(true)
  const [lastResult, setLastResult] = useState<SparqlExecutionResult | null>(null)
  const [hopStartClass, setHopStartClass] = useState<string>(blueprint.classes[0]?.localName ?? '')
  const [hopPropId, setHopPropId] = useState<string>(blueprint.objectProperties[0]?.localName ?? '')

  const activeQuestion = useMemo(
    () => questions.find((q) => q.id === selectedQuestionId) ?? questions[0],
    [questions, selectedQuestionId],
  )

  const targetTriples = useMemo(
    () => (includeInferred ? [...assertedTriples, ...inferredTriples] : [...assertedTriples]),
    [assertedTriples, includeInferred, inferredTriples],
  )

  const runQuery = (sparqlText: string, withInferred: boolean): void => {
    const scopeTriples = withInferred
      ? [...assertedTriples, ...inferredTriples]
      : [...assertedTriples]
    const res = executeReadOnlySparql(sparqlText, scopeTriples)
    setLastResult(res)
    if (res.ok && (res.rows.length > 0 || res.kind === 'ASK')) {
      onQueryExecutedWithResults()
    }
  }

  const handleSelectQuestion = (q: SparqlPresetQuestion): void => {
    setSelectedQuestionId(q.id)
    onChangeSparqlText(q.sparql)
    runQuery(q.sparql, includeInferred)
  }

  const handleGenerateHopSparql = (): void => {
    const prop = blueprint.objectProperties.find((p) => p.localName === hopPropId)
    if (!prop) {
      return
    }
    const prefix = blueprint.namespacePrefix
    const nsUri = blueprint.namespaceUri
    const generated = `PREFIX ${prefix}: <${nsUri}>
SELECT ?source ?target WHERE {
  ?source a ${prefix}:${prop.domainLocal} ;
          ${prefix}:${prop.localName} ?target .
  ?target a ${prefix}:${prop.rangeLocal} .
}
LIMIT 20`
    onChangeSparqlText(generated)
    runQuery(generated, includeInferred)
  }

  const hopMatchingProps = useMemo(
    () => blueprint.objectProperties.filter((p) => p.domainLocal === hopStartClass),
    [blueprint.objectProperties, hopStartClass],
  )

  const cypherText =
    activeQuestion?.cypherEquivalent ??
    `MATCH (s:${hopStartClass || 'Entity'})-[:${hopPropId || 'LINK'}]->(t)\nRETURN s, t LIMIT 20`

  const metroStops: readonly MetroStop[] = useMemo(() => {
    if (!lastResult?.ok || lastResult.rows.length === 0) {
      return []
    }
    const matched = lastResult.matchedTriples
    const hasPredInMatched = (local: string) =>
      matched.some((t) => t.predicate.value.endsWith(`#${local}`)) ||
      targetTriples.some((t) => t.predicate.value.endsWith(`#${local}`))
    const firstRow = lastResult.rows[0]

    if (blueprint.namespacePrefix === 'tea') {
      if (firstRow?.complaint || firstRow?.order || firstRow?.storeName || firstRow?.managerName) {
        const link1 = hasPredInMatched('complaintForOrder')
        const link2 = hasPredInMatched('orderAtStore')
        const link3 = hasPredInMatched('managedBy')
        return [
          {
            title: '第 1 站 · 客诉单',
            headline: firstRow?.complaint || '命中客诉记录',
            detail: `共命中 ${lastResult.rows.length} 条记录`,
            edgeLabel: '关联订单',
            wired: true,
          },
          {
            title: '第 2 站 · 门店订单',
            headline: firstRow?.order || '已关联订单',
            detail: link1 ? '已通过订单连线打通' : '缺少订单连线',
            edgeLabel: '下单门店',
            wired: link1,
          },
          {
            title: '第 3 站 · 线下门店',
            headline: firstRow?.storeName || '已关联门店',
            detail: link2 ? '已通过门店连线打通' : '缺少门店连线',
            edgeLabel: '负责店长',
            wired: link1 && link2,
          },
          {
            title: '第 4 站 · 责任店长',
            headline: firstRow?.managerName || '待补全店长连线',
            detail: link3 ? '责任人已查清' : '多跳链路在此断开',
            wired: link1 && link2 && link3,
          },
        ]
      }
      return [
        {
          title: '第 1 站 · 目标会员',
          headline: firstRow?.member || '已命中会员',
          detail: `共命中 ${lastResult.rows.length} 位`,
          edgeLabel: '核验属性',
          wired: true,
        },
        {
          title: '第 2 站 · 身份与状态',
          headline: firstRow?.name || firstRow?.tier || '已校验唯一编号',
          detail: includeInferred ? '含第 2 步自动标签结果' : '仅原始表格字面',
          wired: true,
        },
      ]
    }

    if (blueprint.namespacePrefix === 'jsy') {
      if (firstRow?.dealer || firstRow?.dealerName || firstRow?.bottle || firstRow?.scanCity) {
        const link1 = hasPredInMatched('bottleAtDealer')
        const link2 = hasPredInMatched('scansBottle')
        return [
          {
            title: '第 1 站 · 经销商',
            headline: firstRow?.dealerName || firstRow?.dealer || '已命中经销商',
            detail: `共命中 ${lastResult.rows.length} 条链路`,
            edgeLabel: '发货瓶码',
            wired: true,
          },
          {
            title: '第 2 站 · 单瓶码',
            headline: firstRow?.bottle || '已关联瓶码',
            detail: link1 ? '归属关系已连线' : '待补全瓶码归属连线',
            edgeLabel: '所扫瓶码',
            wired: link1,
          },
          {
            title: '第 3 站 · 扫码城市',
            headline: firstRow?.scanCity || '已查明扫码城市',
            detail: link2 ? '未报备异地扫码已确认' : '待补全扫码连线',
            wired: link1 && link2,
          },
        ]
      }
      return [
        {
          title: '第 1 站 · 涉事会员',
          headline: firstRow?.member || firstRow?.nickname || '已命中会员',
          detail: `共命中 ${lastResult.rows.length} 条记录`,
          edgeLabel: '共用设备',
          wired: true,
        },
        {
          title: '第 2 站 · 设备指纹',
          headline: firstRow?.deviceId || '已锁定关联设备',
          detail: '同名昵称保持按唯一主编号隔离',
          wired: true,
        },
      ]
    }

    const classes = blueprint.classes.slice(0, 4)
    if (classes.length === 0) {
      return []
    }
    const rowEntries = firstRow ? Object.entries(firstRow) : []
    return classes.map((cls, idx) => ({
      title: `第 ${idx + 1} 站 · ${cls.label}`,
      headline: rowEntries[idx]?.[1] || cls.localName,
      detail: rowEntries[idx]?.[0]
        ? `字段 ?${rowEntries[idx]![0]}`
        : (cls.comment ?? '自由建表对象'),
      edgeLabel: blueprint.objectProperties[idx]?.label,
      wired: idx === 0 || blueprint.objectProperties.length >= idx,
    }))
  }, [
    blueprint.classes,
    blueprint.namespacePrefix,
    blueprint.objectProperties,
    includeInferred,
    lastResult,
    targetTriples,
  ])

  const inferredHighlightCount = useMemo(() => {
    const inferredScope = [...assertedTriples, ...inferredTriples]
    const q2 = questions[1]
    if (!q2) return 0
    const res = executeReadOnlySparql(q2.sparql, inferredScope)
    return res.ok ? res.rows.length : 0
  }, [assertedTriples, inferredTriples, questions])

  const showAnatomy = perspective !== 'engineer'
  const showEngineer = perspective !== 'anatomy'

  return (
    <div className="v3-stage-root" data-testid="stage-3-sparql">
      <div className="v3-step-two-zone">
        {showAnatomy ? (
          <div className="v3-step-main-zone" data-testid="stage3-anatomy-pane">
            <section className="v3-break-banner">
              <div className="v3-break-copy">
                <div className="v3-panel-header">
                  <h2>
                    {blueprint.namespacePrefix === 'tea'
                      ? '顺藤摸瓜查真相：不用写 Excel 匹配公式，一次查穿 4 张表'
                      : blueprint.namespacePrefix === 'jsy'
                        ? '顺藤摸瓜查真相：跨 6 张酒企台账一键追查窜货与黑产源头'
                        : `顺藤摸瓜查真相：不用写 Excel 匹配公式，顺着连线一次查穿${tableCount ? ` ${tableCount} 张` : '多张'}业务表`}
                  </h2>
                  <span className={`v3-mini-pill ${stagePassed ? 'is-pass' : 'is-warn'}`}>
                    {lastResult?.ok && lastResult.rows.length > 0
                      ? `已找到 ${lastResult.rows.length} 条完整结果`
                      : stagePassed
                        ? '已命中有效业务证据'
                        : '点选下方问题立即验证'}
                  </span>
                </div>
                <p>
                  选一个业务问题点击即查；还可以切换“是否开启第 2
                  步自动标签”，看看原始表格字面和系统推理结果有什么区别。
                </p>
              </div>

              <div className="v3-break-actions">
                <button
                  type="button"
                  className={`v3-btn-secondary ${includeInferred ? 'is-active' : ''}`}
                  data-testid="stage3-scope-toggle-btn"
                  onClick={() => {
                    const next = !includeInferred
                    setIncludeInferred(next)
                    runQuery(activeSparqlText, next)
                  }}
                >
                  {includeInferred
                    ? `✓ 已开启第 2 步自动标签${inferredHighlightCount > 0 ? `（含派生 ${inferredHighlightCount} 项）` : ''}`
                    : '只看原始表格字面（源表未写入自动标签）'}
                </button>
              </div>
            </section>

            <section className="v3-panel">
              <div className="v3-panel-header">
                <div>
                  <strong>点选一个日常业务问题，立刻验证连线</strong>
                  <span className="v3-muted-text">点击问题卡片直接向实时业务图谱发起只读查询</span>
                </div>
              </div>

              <div className="v3-stack-xs">
                {questions.map((q) => {
                  const active = activeQuestion?.id === q.id
                  return (
                    <button
                      key={q.id}
                      type="button"
                      data-testid={`sparql-question-${q.id}`}
                      className={`v3-question-card ${active ? 'is-active' : ''}`}
                      onClick={() => handleSelectQuestion(q)}
                    >
                      <div className="v3-panel-header">
                        <strong>{q.title}</strong>
                        <span className={`v3-mini-pill ${active ? 'is-pass' : ''}`}>
                          {getQuestionTag(q, active)}
                        </span>
                      </div>
                      <span className="v3-small-copy">{q.businessQuestion}</span>
                    </button>
                  )
                })}
              </div>

              <div className="v3-stack-xs" data-testid="stage3-metro-chain">
                <div className="v3-panel-header">
                  <strong>追查路径地铁图：顺着“关系连线”一路查到源头</strong>
                  <span className="v3-muted-text">
                    {metroStops.length > 0
                      ? `${metroStops.length} 站链路已点亮`
                      : '待执行查询后自动绘制'}
                  </span>
                </div>
                {metroStops.length > 0 ? (
                  <div className="v3-metro-chain">
                    {metroStops.map((stop, idx) => (
                      <div key={stop.title} className="v3-metro-step-wrap">
                        <div
                          className={`v3-metro-stop ${stop.wired ? 'is-wired' : 'is-broken'}`}
                          data-wired={String(stop.wired)}
                        >
                          <span className="v3-muted-text">{stop.title}</span>
                          <strong>{stop.headline}</strong>
                          <span className="v3-small-copy">{stop.detail}</span>
                        </div>
                        {idx < metroStops.length - 1 ? (
                          <div
                            className={`v3-metro-edge ${metroStops[idx + 1]?.wired ? 'is-wired' : 'is-broken'}`}
                          >
                            <span>{stop.edgeLabel ?? '关联'}</span>
                            <V3Icon name="arrow-right" size={14} />
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="v3-alert is-info">
                    点击上方问题并执行查询，即可点亮跨表追查路径
                  </div>
                )}
              </div>
            </section>

            <section className="v3-panel" data-testid="stage3-results-box">
              <div className="v3-panel-header">
                <div>
                  <strong>
                    {activeQuestion ? `${activeQuestion.title} · 查询结果` : '查询结果表'}
                  </strong>
                  <span className="v3-muted-text">
                    当前查询范围：{targetTriples.length} 条关系事实（
                    {includeInferred ? '已开启第 2 步自动标签' : '只看原始表格字面'}）
                  </span>
                </div>
                {lastResult?.ok ? (
                  <span className="v3-mini-pill is-pass">
                    共命中 {lastResult.rows.length} 条 · 只读查询模式
                  </span>
                ) : null}
              </div>

              {!lastResult ? (
                <div className="v3-alert is-info">
                  点击上方任意日常业务问题，即可看到跨表追查结果并点亮追查路径图。
                </div>
              ) : !lastResult.ok ? (
                <div className="v3-alert is-danger" data-testid="stage3-query-error">
                  {lastResult.code !== 'SYNTAX_ERROR' ? <strong>[写操作拦截] </strong> : null}
                  {lastResult.message}
                </div>
              ) : lastResult.kind === 'ASK' ? (
                <div className="v3-alert is-success" data-testid="stage3-ask-result">
                  条件核验结果：
                  <strong>{lastResult.booleanResult ? '成立' : '不成立'}</strong>
                </div>
              ) : lastResult.rows.length === 0 ? (
                <div className="v3-alert is-warning">
                  查询执行成功，但返回 0 行（请检查是否关闭了第 2 步自动标签，或第 1
                  步尚未补齐对应连线）。
                </div>
              ) : (
                <div className="v3-csv-scroll">
                  <table className="v3-data-table" data-testid="stage3-result-table">
                    <thead>
                      <tr>
                        {lastResult.columns.map((v) => (
                          <th key={v}>?{v}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {lastResult.rows.slice(0, 15).map((row, idx) => (
                        <tr key={idx}>
                          {lastResult.columns.map((v) => (
                            <td key={v}>{row[v] ?? ''}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="v3-alert is-info">
                查询台只看不改数，修改状态请走第 4
                步受控动作（任何直接插入、删除或改表语句都会被自动拦住）。
              </div>
            </section>
          </div>
        ) : null}

        {showEngineer ? (
          <aside className="v3-step-side-zone" data-testid="stage3-engineer-pane">
            <div className="v3-panel v3-concept-card">
              <strong>本步概念秒懂卡（日常大白话 ↔ 本体标准词）</strong>
              <div className="v3-concept-highlight">
                <strong>关系穿透查询 vs Excel VLOOKUP</strong>
                <p className="v3-small-copy">
                  Excel 要跨 4 张表得连写 3 层
                  VLOOKUP；本体把连线提前建好，一步就能顺藤摸瓜查到店长。
                </p>
              </div>
              <div className="v3-stack-xs">
                <div className="v3-concept-item">
                  <span className="v3-small-copy">大白话：顺着关系连线跨多张表查答案</span>
                  <span className="v3-muted-text">↔ 标准词：多跳图谱查询 (SPARQL / Cypher)</span>
                </div>
                <div className="v3-concept-item">
                  <span className="v3-small-copy">大白话：连第 2 步自动贴好的标签一起查</span>
                  <span className="v3-muted-text">↔ 标准词：含推导闭包查询 (With Inferred)</span>
                </div>
                <div className="v3-concept-item">
                  <span className="v3-small-copy">大白话：只准查数，不允许顺手把表改乱</span>
                  <span className="v3-muted-text">↔ 标准词：只读查询安全门禁 (Read-Only)</span>
                </div>
              </div>
            </div>

            <details className="v3-panel v3-archive-details">
              <summary className="v3-archive-summary" data-testid="stage3-archive-toggle">
                <span>系统自动生成的工程存档（competency-query.rq）</span>
                <span className="v3-mini-pill">展开查看/调试</span>
              </summary>

              <div className="v3-stack-sm">
                <div className="v3-hop-builder" data-testid="stage3-hop-builder">
                  <span className="v3-muted-text">快速生成单跳路径查询：</span>
                  <div className="v3-inline-form">
                    <select
                      className="v3-select"
                      value={hopStartClass}
                      onChange={(e) => {
                        const cls = e.target.value
                        setHopStartClass(cls)
                        const first = blueprint.objectProperties.find((p) => p.domainLocal === cls)
                        if (first) {
                          setHopPropId(first.localName)
                        }
                      }}
                    >
                      {blueprint.classes.map((c) => (
                        <option key={c.localName} value={c.localName}>
                          起点: {c.label} ({c.localName})
                        </option>
                      ))}
                    </select>
                    <select
                      className="v3-select"
                      value={hopPropId}
                      onChange={(e) => setHopPropId(e.target.value)}
                    >
                      {(hopMatchingProps.length > 0
                        ? hopMatchingProps
                        : blueprint.objectProperties
                      ).map((p) => (
                        <option key={p.localName} value={p.localName}>
                          -[{p.label}]-&gt; {p.rangeLocal}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="v3-btn-secondary"
                      data-testid="stage3-build-hop-btn"
                      onClick={handleGenerateHopSparql}
                    >
                      生成路径并执行
                    </button>
                  </div>
                  {hopMatchingProps.length === 0 ? (
                    <div className="v3-alert is-warning">
                      对象 <code>{hopStartClass}</code> 尚无出边连线！请先在第 1
                      步把外键列升级为关系连线。
                    </div>
                  ) : null}
                </div>

                <textarea
                  className="v3-code-editor"
                  rows={8}
                  data-testid="stage3-sparql-editor"
                  value={activeSparqlText}
                  onChange={(e) => onChangeSparqlText(e.target.value)}
                />

                <div className="v3-btn-row">
                  <button
                    type="button"
                    className="v3-btn-secondary"
                    data-testid="stage3-run-sparql-btn"
                    onClick={() => runQuery(activeSparqlText, includeInferred)}
                  >
                    执行只读 SPARQL
                  </button>
                </div>

                <div className="v3-stack-xs">
                  <strong>属性图等价写法对照 (Cypher)：</strong>
                  <pre className="v3-code-preview">{cypherText}</pre>
                </div>

                {activeQuestion ? (
                  <div className="v3-alert is-info">
                    <strong>验证要点：</strong>
                    {activeQuestion.expectedHint}
                  </div>
                ) : null}
              </div>
            </details>

            <div className="v3-panel">
              <p className="v3-small-copy">已找到责任链路与目标对象，下一步来试算安全办事方案！</p>
              <button
                type="button"
                className="v3-btn-primary"
                data-testid="stage3-next-btn"
                onClick={onNextStage}
              >
                <span>进入第 4 步：先试算再安全办事 →</span>
              </button>
            </div>
          </aside>
        ) : null}
      </div>

      <OntologyGraphCanvas
        blueprint={blueprint}
        assertedTriples={targetTriples}
        inferredTriples={includeInferred ? inferredTriples : []}
        highlightedTriples={lastResult?.ok ? lastResult.matchedTriples : []}
        modeDefault="instance"
        title="关系追查命中子图高亮（亮框为当前查询命中的实体与连线）"
      />

      {!showEngineer ? (
        <div className="v3-stage-footer">
          <span className="v3-muted-text">
            已找到责任链路与目标对象，下一步来试算安全办事方案！
          </span>
          <button
            type="button"
            className="v3-btn-primary"
            data-testid="stage3-next-btn"
            onClick={onNextStage}
          >
            <span>进入第 4 步：先试算再安全办事 →</span>
          </button>
        </div>
      ) : null}
    </div>
  )
}
