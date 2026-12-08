import { useMemo, useState, type JSX } from 'react'
import { CROSS_PARADIGM_GLOSSARY, PURPLE_BOOK_QUADRANTS } from '../curricula/purple-book-reference'
import type { RubricCheckItem } from '../kernel/types'
import { V3Icon } from './V3Icon'

interface V3ReferenceRailProps {
  open: boolean
  onClose: () => void
  rubricChecks: readonly RubricCheckItem[]
  trackTitle: string
}

export function V3ReferenceRail({
  open,
  onClose,
  rubricChecks,
  trackTitle,
}: V3ReferenceRailProps): JSX.Element {
  const [tab, setTab] = useState<'quadrants' | 'glossary' | 'rubric'>('rubric')
  const [query, setQuery] = useState('')

  const filteredGlossary = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) {
      return CROSS_PARADIGM_GLOSSARY
    }
    return CROSS_PARADIGM_GLOSSARY.filter(
      (item) =>
        item.term.toLowerCase().includes(q) ||
        item.plain.toLowerCase().includes(q) ||
        item.semantic.toLowerCase().includes(q) ||
        item.palantir.toLowerCase().includes(q) ||
        item.agent.toLowerCase().includes(q),
    )
  }, [query])

  return (
    <aside
      className={`v3-reference-rail ${open ? 'is-open' : ''}`}
      data-testid="v3-reference-rail"
      aria-label="紫皮书与工程规范参考栏"
    >
      <div className="v3-rail-header">
        <div>
          <strong>随行工程字典</strong>
          <span className="v3-muted-text">{trackTitle}</span>
        </div>
        <button
          type="button"
          className="v3-btn-ghost v3-rail-close-btn"
          data-testid="v3-rail-close-btn"
          aria-label="收起参考栏"
          onClick={onClose}
        >
          <V3Icon name="close" size={16} />
        </button>
      </div>

      <div className="v3-rail-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'rubric'}
          className={`v3-pill-btn ${tab === 'rubric' ? 'is-active' : ''}`}
          onClick={() => setTab('rubric')}
        >
          过关判据
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'quadrants'}
          className={`v3-pill-btn ${tab === 'quadrants' ? 'is-active' : ''}`}
          onClick={() => setTab('quadrants')}
        >
          紫皮书四象限
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'glossary'}
          className={`v3-pill-btn ${tab === 'glossary' ? 'is-active' : ''}`}
          onClick={() => setTab('glossary')}
        >
          跨范式术语
        </button>
      </div>

      <div className="v3-rail-body">
        {tab === 'rubric' ? (
          <div className="v3-stack-sm" data-testid="v3-rail-rubric">
            {rubricChecks.map((check) => (
              <div
                key={check.id}
                className={`v3-rubric-item ${check.passed ? 'is-pass' : 'is-pending'}`}
              >
                <div className="v3-rubric-head">
                  <V3Icon name={check.passed ? 'check' : 'alert'} size={14} />
                  <strong>{check.title}</strong>
                  <span className="v3-mini-pill">{check.passed ? '通过' : '待达成'}</span>
                </div>
                <p className="v3-small-copy">{check.detail}</p>
              </div>
            ))}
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
                  <span>世界假设：</span>
                  <span>{q.worldAssumption}</span>
                </div>
                <div className="v3-kv-line">
                  <span>核心原语：</span>
                  <span>{q.corePrimitive}</span>
                </div>
                <p className="v3-muted-text">
                  <strong>对应环节：</strong>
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

        {tab === 'glossary' ? (
          <div className="v3-stack-sm" data-testid="v3-rail-glossary">
            <input
              type="search"
              className="v3-input"
              placeholder="搜索术语 / SHACL / OSDK / Harness..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {filteredGlossary.map((item) => (
              <article key={item.term} className="v3-info-card">
                <strong>{item.term}</strong>
                <p className="v3-small-copy">{item.plain}</p>
                <div className="v3-kv-line">
                  <span>W3C 语义栈:</span>
                  <code>{item.semantic}</code>
                </div>
                <div className="v3-kv-line">
                  <span>LPG 属性图:</span>
                  <code>{item.lpg}</code>
                </div>
                <div className="v3-kv-line">
                  <span>Palantir OSDK:</span>
                  <code>{item.palantir}</code>
                </div>
                <div className="v3-kv-line">
                  <span>Agent Harness:</span>
                  <span>{item.agent}</span>
                </div>
              </article>
            ))}
          </div>
        ) : null}
      </div>
    </aside>
  )
}
