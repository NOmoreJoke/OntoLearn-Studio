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
  perspective: WorkbenchPerspective
  blueprint: OntologyBlueprint
  assertedTriples: readonly RdfTriple[]
  inferredTriples: readonly RdfTriple[]
  questions: readonly SparqlPresetQuestion[]
  activeSparqlText: string
  onChangeSparqlText: (next: string) => void
  stagePassed: boolean
  onQueryExecutedWithResults: () => void
  onNextStage: () => void
}

export function Stage3SparqlTraversal({
  perspective,
  blueprint,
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

  const showAnatomy = perspective !== 'engineer'
  const showEngineer = perspective !== 'anatomy'

  return (
    <div className="v3-stage-root" data-testid="stage-3-sparql">
      <section className="v3-break-banner">
        <div className="v3-break-copy">
          <div className="v3-badge-row">
            <span className="v3-tag is-break">1. 断链对比 (Break)</span>
            <span className="v3-tag is-build">2. 多跳遍历 (Build)</span>
            <span className="v3-tag is-prove">3. 只读子图求证 (Prove)</span>
          </div>
          <h2>先学会用业务问题驱动图谱多跳查询，再对照 SPARQL 1.1 与 Cypher</h2>
          <p>
            对比开启与关闭 <strong>“包含 OWA 推导边”</strong>{' '}
            的查询结果差异；同时验证安全护栏：图谱查询只读，任何 <code>INSERT / DELETE / DROP</code>{' '}
            都会在解析阶段被拦截（<code>FORBIDDEN_OPERATION</code>），写回必须走 Stage 4 的 Action。
          </p>
        </div>

        <div className="v3-break-actions">
          <button
            type="button"
            className={`v3-btn-secondary ${!includeInferred ? 'is-active' : ''}`}
            data-testid="stage3-scope-toggle-btn"
            onClick={() => {
              const next = !includeInferred
              setIncludeInferred(next)
              runQuery(activeSparqlText, next)
            }}
          >
            {includeInferred
              ? '当前作用域：显式 + OWA 推导边'
              : '当前作用域：仅显式边 (Asserted Only)'}
          </button>
        </div>
      </section>

      <div className={`v3-dual-grid ${!showAnatomy || !showEngineer ? 'is-single' : ''}`}>
        {showAnatomy ? (
          <section className="v3-panel" data-testid="stage3-anatomy-pane">
            <div className="v3-panel-header">
              <div>
                <strong>左侧：业务胜任力问题 (Competency Questions) 与多跳路径构建</strong>
                <span className="v3-muted-text">点击问题即可向实时图谱发起验证</span>
              </div>
              <span className={`v3-mini-pill ${stagePassed ? 'is-pass' : 'is-warn'}`}>
                {stagePassed ? '已命中有效业务证据' : '请执行至少 1 条有结果查询'}
              </span>
            </div>

            <div className="v3-stack-xs">
              {questions.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  data-testid={`sparql-question-${q.id}`}
                  className={`v3-question-card ${activeQuestion?.id === q.id ? 'is-active' : ''}`}
                  onClick={() => handleSelectQuestion(q)}
                >
                  <strong>{q.title}</strong>
                  <span className="v3-small-copy">{q.businessQuestion}</span>
                </button>
              ))}
            </div>

            <div className="v3-hop-builder" data-testid="stage3-hop-builder">
              <strong>可视化单跳/多跳路径生成器：</strong>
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
                      起点类: {c.label} ({c.localName})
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
                      -[{p.label} ({p.localName})]-&gt; {p.rangeLocal}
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
                  类 <code>{hopStartClass}</code> 尚无出边 ObjectProperty！请先在 Stage 1
                  升级外键关系，否则多跳路径在此断开。
                </div>
              ) : null}
            </div>

            <div className="v3-results-box" data-testid="stage3-results-box">
              <div className="v3-panel-header">
                <strong>查询结果表</strong>
                {lastResult?.ok ? (
                  <span className="v3-muted-text">
                    命中 {lastResult.rows.length} 行 · 耗时 {lastResult.elapsedMs} ms
                  </span>
                ) : null}
              </div>

              {!lastResult ? (
                <div className="v3-alert is-info">
                  点击左侧问题或右侧“执行只读 SPARQL”即可查看结果并高亮图谱子图。
                </div>
              ) : !lastResult.ok ? (
                <div className="v3-alert is-danger" data-testid="stage3-query-error">
                  {lastResult.code === 'FORBIDDEN_OPERATION' ? (
                    <strong>[写操作拦截] </strong>
                  ) : null}
                  {lastResult.message}
                </div>
              ) : lastResult.kind === 'ASK' ? (
                <div className="v3-alert is-success" data-testid="stage3-ask-result">
                  ASK 布尔求值结果：
                  <strong>{lastResult.booleanResult ? 'TRUE（成立）' : 'FALSE（不成立）'}</strong>
                </div>
              ) : lastResult.rows.length === 0 ? (
                <div className="v3-alert is-warning">
                  查询执行成功，但返回 0 行（请检查是否关闭了 OWA 推导边或字段命名不匹配）。
                </div>
              ) : (
                <div className="v3-csv-scroll">
                  <table className="v3-csv-table" data-testid="stage3-result-table">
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
            </div>
          </section>
        ) : null}

        {showEngineer ? (
          <section className="v3-panel" data-testid="stage3-engineer-pane">
            <div className="v3-panel-header">
              <div>
                <strong>右侧：W3C SPARQL 1.1 只读查询 & Cypher 对照</strong>
                <span className="v3-muted-text">
                  支持 PREFIX / SELECT / COUNT(DISTINCT) / FILTER / GROUP BY
                </span>
              </div>
              <button
                type="button"
                className="v3-btn-secondary"
                data-testid="stage3-run-sparql-btn"
                onClick={() => runQuery(activeSparqlText, includeInferred)}
              >
                执行只读 SPARQL
              </button>
            </div>

            <textarea
              className="v3-code-editor"
              rows={9}
              data-testid="stage3-sparql-editor"
              value={activeSparqlText}
              onChange={(e) => onChangeSparqlText(e.target.value)}
            />

            <div className="v3-stack-xs">
              <strong>Cypher 属性图等价写法（跨范式对照）：</strong>
              <pre className="v3-code-preview">{cypherText}</pre>
            </div>

            {activeQuestion ? (
              <div className="v3-alert is-info">
                <strong>题目说明：</strong>
                {activeQuestion.expectedHint}
              </div>
            ) : null}
          </section>
        ) : null}
      </div>

      <OntologyGraphCanvas
        blueprint={blueprint}
        assertedTriples={targetTriples}
        inferredTriples={includeInferred ? inferredTriples : []}
        highlightedTriples={lastResult?.ok ? lastResult.matchedTriples : []}
        modeDefault="instance"
        title="SPARQL 命中子图联动高亮（绿框为当前查询命中的实体与三元组）"
      />

      <div className="v3-stage-footer">
        <span className="v3-muted-text">
          当前查询域共 {targetTriples.length} 条三元组（含推导边：{includeInferred ? '是' : '否'}）
        </span>
        <button
          type="button"
          className="v3-btn-primary"
          data-testid="stage3-next-btn"
          onClick={onNextStage}
        >
          <span>进入 Stage 4：Action 写入动作与 Scenario 推演</span>
          <V3Icon name="arrow-right" size={14} />
        </button>
      </div>
    </div>
  )
}
