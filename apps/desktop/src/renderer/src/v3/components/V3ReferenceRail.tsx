import { useMemo, useState, type JSX } from 'react'
import {
  CROSS_PARADIGM_GLOSSARY,
  PURPLE_BOOK_QUADRANTS,
  type CrossParadigmTerm,
} from '../curricula/purple-book-reference'
import type { RubricCheckItem } from '../kernel/types'
import { V3Icon } from './V3Icon'
import type { StudioTrackId } from './V3TopBar'

interface V3ReferenceRailProps {
  open: boolean
  onClose: () => void
  rubricChecks: readonly RubricCheckItem[]
  trackTitle: string
  track?: StudioTrackId
}

type ExtendedGlossaryItem = CrossParadigmTerm & {
  industryTag?: string
  teaExample?: string
}

export function V3ReferenceRail({
  open,
  onClose,
  rubricChecks,
  trackTitle,
  track = 'tea-bootcamp',
}: V3ReferenceRailProps): JSX.Element {
  const [tab, setTab] = useState<'glossary' | 'quadrants' | 'rubric'>('glossary')
  const [query, setQuery] = useState('')
  const showTeaExamples = track === 'tea-bootcamp'

  const filteredGlossary = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) {
      return CROSS_PARADIGM_GLOSSARY
    }
    return CROSS_PARADIGM_GLOSSARY.filter((rawItem) => {
      const item = rawItem as ExtendedGlossaryItem
      return (
        item.term.toLowerCase().includes(q) ||
        item.plain.toLowerCase().includes(q) ||
        item.semantic.toLowerCase().includes(q) ||
        item.lpg.toLowerCase().includes(q) ||
        item.palantir.toLowerCase().includes(q) ||
        item.agent.toLowerCase().includes(q) ||
        (item.industryTag?.toLowerCase().includes(q) ?? false) ||
        (showTeaExamples && (item.teaExample?.toLowerCase().includes(q) ?? false))
      )
    })
  }, [query, showTeaExamples])

  return (
    <>
      {open ? <div className="v3-glossary-backdrop" aria-hidden="true" onClick={onClose} /> : null}

      <aside
        className={`v3-reference-rail ${open ? 'is-open' : ''}`}
        data-testid="v3-reference-rail"
        aria-label="随行新手词典"
      >
        <div className="v3-glossary-handle-row" aria-hidden="true">
          <span className="v3-glossary-handle" />
        </div>

        <div className="v3-rail-header">
          <div>
            <strong>随行新手词典（大白话 ↔ 行业术语）</strong>
            <span className="v3-muted-text">
              边练{trackTitle}业务表，边把日常说法对应到标准行业词汇。
            </span>
          </div>
          <button
            type="button"
            className="v3-btn-ghost v3-rail-close-btn"
            data-testid="v3-rail-close-btn"
            aria-label="收起新手词典"
            onClick={onClose}
          >
            <span>收起</span>
          </button>
        </div>

        <div className="v3-rail-tabs" role="tablist" aria-label="词典分类">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'glossary'}
            className={`v3-rail-tab-btn ${tab === 'glossary' ? 'is-active' : ''}`}
            onClick={() => setTab('glossary')}
          >
            核心概念对照
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'quadrants'}
            className={`v3-rail-tab-btn ${tab === 'quadrants' ? 'is-active' : ''}`}
            onClick={() => setTab('quadrants')}
          >
            四种本体怎么选
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'rubric'}
            className={`v3-rail-tab-btn ${tab === 'rubric' ? 'is-active' : ''}`}
            onClick={() => setTab('rubric')}
          >
            本关通关清单
          </button>
        </div>

        <div className="v3-rail-body">
          {tab === 'glossary' ? (
            <div className="v3-stack-sm" data-testid="v3-rail-glossary">
              <div className="v3-glossary-search-wrap">
                <V3Icon name="search" size={14} className="v3-search-icon" />
                <input
                  type="search"
                  className="v3-input v3-glossary-search-input"
                  data-testid="v3-glossary-search"
                  placeholder="搜一搜：身份证、连线、安检门..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              {filteredGlossary.length === 0 ? (
                <div className="v3-empty-state" data-testid="v3-glossary-empty">
                  <p className="v3-small-copy">
                    没有找到与「{query.trim()}
                    」相关的词条，可以换个日常词（如“身份证”“连线”“安检门”）再试。
                  </p>
                  <button type="button" className="v3-btn-secondary" onClick={() => setQuery('')}>
                    清空搜索词
                  </button>
                </div>
              ) : (
                filteredGlossary.map((rawItem) => {
                  const item = rawItem as ExtendedGlossaryItem
                  return (
                    <article key={item.term} className="v3-glossary-card">
                      <div className="v3-rubric-head">
                        <strong>{item.term}</strong>
                        <span className="v3-mini-pill">{item.industryTag ?? item.palantir}</span>
                      </div>
                      <p className="v3-small-copy">{item.plain}</p>
                      {showTeaExamples && item.teaExample ? (
                        <p className="v3-glossary-example">{item.teaExample}</p>
                      ) : (
                        <div className="v3-glossary-meta">
                          <span>语义标准：{item.semantic}</span>
                          <span>图谱：{item.lpg}</span>
                        </div>
                      )}
                    </article>
                  )
                })
              )}
            </div>
          ) : null}

          {tab === 'quadrants' ? (
            <div className="v3-stack-sm" data-testid="v3-rail-quadrants">
              {PURPLE_BOOK_QUADRANTS.map((q) => (
                <article key={q.id} className="v3-info-card">
                  <div className="v3-rubric-head">
                    <strong>{q.title}</strong>
                    <span className="v3-mini-pill">{q.axes}</span>
                  </div>
                  <p className="v3-small-copy">{q.summary}</p>
                  <div className="v3-kv-line">
                    <span>适用前提：</span>
                    <span>{q.worldAssumption}</span>
                  </div>
                  <div className="v3-kv-line">
                    <span>核心能力：</span>
                    <span>{q.corePrimitive}</span>
                  </div>
                  <p className="v3-muted-text">
                    <strong>对应步骤：</strong>
                    {q.v3StageLink}
                  </p>
                  <p className="v3-muted-text">
                    <strong>常见误区：</strong>
                    {q.antiPattern}
                  </p>
                </article>
              ))}
            </div>
          ) : null}

          {tab === 'rubric' ? (
            <div className="v3-stack-sm" data-testid="v3-rail-rubric">
              {rubricChecks.length === 0 ? (
                <div className="v3-empty-state">
                  <p className="v3-small-copy">当前暂无通关校验条目，进入任一步骤后将实时更新。</p>
                </div>
              ) : (
                rubricChecks.map((check) => (
                  <div
                    key={check.id}
                    className={`v3-rubric-item ${check.passed ? 'is-pass' : 'is-pending'}`}
                  >
                    <div className="v3-rubric-head">
                      <V3Icon name={check.passed ? 'check' : 'alert'} size={14} />
                      <strong>{check.title}</strong>
                      <span className="v3-mini-pill">{check.passed ? '已达成' : '待完成'}</span>
                    </div>
                    <p className="v3-small-copy">{check.detail}</p>
                  </div>
                ))
              )}
            </div>
          ) : null}
        </div>

        <div className="v3-glossary-mobile-footer">
          <button
            type="button"
            className="v3-btn-secondary v3-glossary-done-btn"
            data-testid="v3-glossary-mobile-done-btn"
            onClick={onClose}
          >
            看懂了，返回继续练习
          </button>
        </div>
      </aside>
    </>
  )
}
