import { useState } from 'react'
import {
  FOUR_QUADRANTS,
  SAME_SCENARIO_COMPARISON,
  type ConceptLabId,
  type OntologyQuadrantId,
  type QuadrantScenarioId,
} from './four-quadrants'
import './learning-architecture.css'

export type FourQuadrantsOverviewProps = {
  initialQuadrant?: OntologyQuadrantId
  onOpenLab?(labId: ConceptLabId): void
  compact?: boolean
}

export function FourQuadrantsOverview({
  initialQuadrant = 'semantic',
  onOpenLab,
  compact = false,
}: FourQuadrantsOverviewProps) {
  const [selectedQuadrant, setSelectedQuadrant] = useState<OntologyQuadrantId>(initialQuadrant)
  const [scenarioId, setScenarioId] = useState<QuadrantScenarioId>('retail-complaint')

  const activeQuadrant = FOUR_QUADRANTS.find((q) => q.id === selectedQuadrant) ?? FOUR_QUADRANTS[0]!
  const activeScenario =
    SAME_SCENARIO_COMPARISON.find((s) => s.id === scenarioId) ?? SAME_SCENARIO_COMPARISON[0]!
  const scenarioView = activeScenario.quadrants[activeQuadrant.id]

  return (
    <section
      className={`pb-quadrants-overview${compact ? ' is-compact' : ''}`}
      data-testid="four-quadrants-overview"
      aria-label="紫皮书四象本体定位全景"
    >
      <div className="pb-section-head">
        <div>
          <p className="pb-eyebrow">STAGE 1 · 建立坐标（静态/动态 × 严谨/务实）</p>
          <h3>四象本体全景：先问清楚我们在用哪一种“本体”</h3>
          <p className="pb-muted">
            点击任意象限卡片，对比同一业务事件在四大社区下的核心操作、世界假设与本软件实操位置。
          </p>
        </div>

        <div
          className="pb-scenario-switch"
          data-testid="quadrant-scenario-switch"
          role="group"
          aria-label="同场景四象对照切换"
        >
          {SAME_SCENARIO_COMPARISON.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`pb-chip-btn${scenarioId === item.id ? ' is-active' : ''}`}
              data-testid={`quadrant-scenario-${item.id}`}
              aria-pressed={scenarioId === item.id}
              onClick={() => setScenarioId(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="pb-scenario-banner" data-testid="quadrant-scenario-banner">
        <strong>当前对照事件：{activeScenario.label}</strong>
        <span>{activeScenario.subtitle}</span>
      </div>

      <div className="pb-quadrant-grid">
        {FOUR_QUADRANTS.map((quadrant) => {
          const isActive = quadrant.id === activeQuadrant.id
          const sc = activeScenario.quadrants[quadrant.id]
          return (
            <button
              key={quadrant.id}
              type="button"
              className={`pb-quadrant-card${isActive ? ' is-active' : ''}`}
              data-testid={`quadrant-card-${quadrant.id}`}
              aria-pressed={isActive}
              onClick={() => setSelectedQuadrant(quadrant.id)}
            >
              <div className="pb-quadrant-card-top">
                <span className="pb-axis-pill">{quadrant.axisLabel}</span>
                <span className="pb-world-pill">{quadrant.worldAssumption}</span>
              </div>
              <strong>{quadrant.title}</strong>
              <p className="pb-quadrant-op">{quadrant.coreOperation}</p>
              <div className="pb-quadrant-case-line">
                <span>本例关注：</span>
                <em>{sc.focus}</em>
              </div>
            </button>
          )
        })}
      </div>

      <article className="pb-quadrant-detail" data-testid="quadrant-active-detail">
        <div className="pb-quadrant-detail-head">
          <div>
            <span className="pb-axis-pill">{activeQuadrant.englishTitle}</span>
            <h4>{activeQuadrant.title}</h4>
          </div>
          {onOpenLab && (
            <button
              type="button"
              className="pb-secondary-btn"
              data-testid="quadrant-open-matching-lab"
              onClick={() => onOpenLab(activeQuadrant.recommendedLabId)}
            >
              进入对应微实验室 →
            </button>
          )}
        </div>

        <p>{activeQuadrant.summary}</p>

        <dl className="pb-detail-grid">
          <div>
            <dt>本例工件</dt>
            <dd>
              <code>{scenarioView.artifact}</code>
            </dd>
          </div>
          <div>
            <dt>本例判定</dt>
            <dd>{scenarioView.verdict}</dd>
          </div>
          <div>
            <dt>本工作台位置</dt>
            <dd>{activeQuadrant.workbenchMapping}</dd>
          </div>
          <div>
            <dt>典型技术栈</dt>
            <dd>{activeQuadrant.representativeStack}</dd>
          </div>
        </dl>

        <p className="pb-pitfall-callout">
          <strong>高频误区：</strong>
          {activeQuadrant.pitfall}
        </p>
      </article>
    </section>
  )
}
