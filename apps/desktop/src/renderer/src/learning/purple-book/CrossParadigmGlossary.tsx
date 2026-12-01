import { useState } from 'react'
import { offlineGlossary } from '../content'
import { searchGlossary } from '../presentation'
import type { GlossaryCategory, GlossaryEntry } from '../types'
import { CROSS_PARADIGM_CONCEPTS } from './cross-paradigm-glossary'
import './learning-architecture.css'

export type CrossParadigmGlossaryProps = {
  initialTerm?: string
}

type GlossaryMode = 'dictionary' | 'translator'
type CategoryFilter = 'all' | GlossaryCategory

const CATEGORY_LABELS: Readonly<Record<CategoryFilter, string>> = {
  all: '全部词条',
  foundation: '基础建模',
  'owl-semantics': 'OWL 语义',
  engineering: '工程实操',
  architecture: '四象架构',
}

function inferCategory(entry: GlossaryEntry): GlossaryCategory {
  if (
    entry.category === 'foundation' ||
    entry.category === 'owl-semantics' ||
    entry.category === 'engineering' ||
    entry.category === 'architecture'
  ) {
    return entry.category
  }
  if (
    entry.term.includes('OWL') ||
    entry.term.includes('开放世界') ||
    entry.term.includes('定义域') ||
    entry.term.includes('值域')
  ) {
    return 'owl-semantics'
  }
  if (
    entry.term.includes('四象') ||
    entry.term.includes('Agent') ||
    entry.term.includes('Writeback') ||
    entry.term.includes('GraphRAG')
  ) {
    return 'architecture'
  }
  return 'foundation'
}

export function CrossParadigmGlossary({ initialTerm = '本体' }: CrossParadigmGlossaryProps) {
  const [mode, setMode] = useState<GlossaryMode>('dictionary')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<CategoryFilter>('all')
  const [selectedTerm, setSelectedTerm] = useState(initialTerm)

  const trimmed = query.trim()
  const matchedEntries: readonly GlossaryEntry[] = trimmed
    ? searchGlossary(offlineGlossary, trimmed).map((m) => m.entry)
    : offlineGlossary

  const filteredEntries = matchedEntries.filter(
    (entry) => category === 'all' || inferCategory(entry) === category,
  )

  const selectedEntry =
    offlineGlossary.find((entry) => entry.term === selectedTerm) ??
    filteredEntries[0] ??
    offlineGlossary[0]!

  const filteredTranslatorRows = trimmed
    ? CROSS_PARADIGM_CONCEPTS.filter((row) => {
        const q = trimmed.toLowerCase()
        return (
          row.concept.toLowerCase().includes(q) ||
          row.semantic.toLowerCase().includes(q) ||
          row.kg.toLowerCase().includes(q) ||
          row.palantir.toLowerCase().includes(q) ||
          row.agent.toLowerCase().includes(q) ||
          row.blindSpot.toLowerCase().includes(q)
        )
      })
    : CROSS_PARADIGM_CONCEPTS

  return (
    <section
      className="pb-glossary-section"
      data-testid="cross-paradigm-glossary"
      aria-label="完整术语库与四社区术语翻译器"
    >
      <div className="pb-section-head">
        <div>
          <p className="pb-eyebrow">GLOSSARY & TRANSLATOR · 附录一跨范式对齐</p>
          <h3>完整术语检索 & 四社区术语翻译器</h3>
          <p className="pb-muted">
            取消旧版前 8 条截断，完整覆盖全量术语并支持 OWL 语义 / 图谱 LPG / Palantir / Agent
            四社区对照。
          </p>
        </div>

        <div className="pb-glossary-controls">
          <span className="pb-count-pill" data-testid="w9-glossary-count">
            {offlineGlossary.length} 词完整术语库
          </span>
          <div className="pb-ref-tabs" role="tablist" aria-label="术语库模式切换">
            <button
              type="button"
              role="tab"
              className={`pb-chip-btn${mode === 'dictionary' ? ' is-active' : ''}`}
              data-testid="glossary-mode-dictionary"
              aria-selected={mode === 'dictionary'}
              onClick={() => setMode('dictionary')}
            >
              术语词典 ({offlineGlossary.length})
            </button>
            <button
              type="button"
              role="tab"
              className={`pb-chip-btn${mode === 'translator' ? ' is-active' : ''}`}
              data-testid="glossary-mode-translator"
              aria-selected={mode === 'translator'}
              onClick={() => setMode('translator')}
            >
              四社区术语翻译器 ({CROSS_PARADIGM_CONCEPTS.length})
            </button>
          </div>
        </div>
      </div>

      <div className="pb-glossary-toolbar">
        <label htmlFor="w9-glossary-search-input" className="pb-search-label">
          <span>搜索术语、别名或跨社区名词</span>
          <input
            id="w9-glossary-search-input"
            type="search"
            data-testid="w9-glossary-search"
            placeholder="例如：主键 / sameAs / Writeback / Harness / 闭环"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>

        {mode === 'dictionary' && (
          <div className="pb-category-pills" role="group" aria-label="术语分类筛选">
            {(Object.keys(CATEGORY_LABELS) as CategoryFilter[]).map((cat) => (
              <button
                key={cat}
                type="button"
                className={`pb-chip-btn${category === cat ? ' is-active' : ''}`}
                data-testid={`glossary-cat-${cat}`}
                aria-pressed={category === cat}
                onClick={() => setCategory(cat)}
              >
                {CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>
        )}
      </div>

      {mode === 'dictionary' ? (
        <div className="pb-glossary-layout">
          <div className="pb-glossary-chips" role="list" aria-label="完整术语列表">
            {filteredEntries.length === 0 ? (
              <p className="pb-muted">未匹配到包含“{trimmed}”的术语，请清空搜索词查看全部。</p>
            ) : (
              filteredEntries.map((entry) => (
                <button
                  key={entry.term}
                  type="button"
                  data-testid="w9-glossary-chip"
                  className={`pb-term-chip${selectedEntry.term === entry.term ? ' is-active' : ''}`}
                  aria-pressed={selectedEntry.term === entry.term}
                  onClick={() => setSelectedTerm(entry.term)}
                >
                  {entry.term}
                </button>
              ))
            )}
          </div>

          <article className="pb-glossary-detail" data-testid="w9-glossary-detail">
            <div className="pb-quadrant-detail-head">
              <h4>{selectedEntry.term}</h4>
              <span className="pb-axis-pill">{CATEGORY_LABELS[inferCategory(selectedEntry)]}</span>
            </div>
            <p>{selectedEntry.plain}</p>
            <p>
              <strong>在这个项目里：</strong>
              {selectedEntry.example}
            </p>
            <p className="pb-pitfall-callout">
              <strong>边界：</strong>
              {selectedEntry.boundary}
            </p>
            {selectedEntry.aliases.length > 0 && (
              <p className="pb-muted">
                <strong>别名：</strong>
                {selectedEntry.aliases.join('、')}
              </p>
            )}
            {selectedEntry.crossParadigm && (
              <div className="pb-cross-paradigm-box" data-testid="w9-glossary-cross-paradigm">
                <strong>四社区对应表达：</strong>
                <ul>
                  {selectedEntry.crossParadigm.semantic && (
                    <li>
                      <b>语义本体：</b>
                      {selectedEntry.crossParadigm.semantic}
                    </li>
                  )}
                  {selectedEntry.crossParadigm.kg && (
                    <li>
                      <b>图谱 LPG：</b>
                      {selectedEntry.crossParadigm.kg}
                    </li>
                  )}
                  {selectedEntry.crossParadigm.palantir && (
                    <li>
                      <b>Palantir：</b>
                      {selectedEntry.crossParadigm.palantir}
                    </li>
                  )}
                  {selectedEntry.crossParadigm.agent && (
                    <li>
                      <b>Agent：</b>
                      {selectedEntry.crossParadigm.agent}
                    </li>
                  )}
                </ul>
              </div>
            )}
            <details>
              <summary>查看技术定义</summary>
              <p>{selectedEntry.technical}</p>
            </details>
          </article>
        </div>
      ) : (
        <div className="pb-table-wrap" data-testid="w9-translator-table">
          <table className="pb-data-table">
            <thead>
              <tr>
                <th>核心概念</th>
                <th>语义本体 (OWL)</th>
                <th>图谱本体 (LPG)</th>
                <th>Palantir 本体</th>
                <th>Agent 约束本体</th>
                <th>跨社区盲区提醒</th>
              </tr>
            </thead>
            <tbody>
              {filteredTranslatorRows.map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.glossaryTerm &&
                    offlineGlossary.some((e) => e.term === row.glossaryTerm) ? (
                      <button
                        type="button"
                        className="pb-inline-link"
                        onClick={() => {
                          setSelectedTerm(row.glossaryTerm!)
                          setMode('dictionary')
                        }}
                      >
                        {row.concept}
                      </button>
                    ) : (
                      <strong>{row.concept}</strong>
                    )}
                  </td>
                  <td>
                    <code>{row.semantic}</code>
                  </td>
                  <td>
                    <code>{row.kg}</code>
                  </td>
                  <td>
                    <code>{row.palantir}</code>
                  </td>
                  <td>
                    <code>{row.agent}</code>
                  </td>
                  <td>{row.blindSpot}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
