import {
  CONCEPT_LABS,
  type ConceptLabId,
  type LearningPortalStage,
} from './purple-book/four-quadrants'
import {
  FOUNDATION_MICRO_STEPS,
  RETAIL_SOURCE_TABLES,
  type FoundationMicroStepId,
} from './scenarios/retail-membership-orders'

export type LearningTrackId = 'retail' | 'equipment'

export type DualTrackRoadmapHeaderProps = {
  selectedStage?: LearningPortalStage
  onSelectStage?(stage: LearningPortalStage): void
  selectedTrack: LearningTrackId
  onSelectTrack(track: LearningTrackId): void
  onOpenFoundationStep(stepId: FoundationMicroStepId): void
  onOpenConceptLab?(labId: ConceptLabId): void
}

const PORTAL_STAGES: readonly {
  id: LearningPortalStage
  num: string
  label: string
  subtitle: string
}[] = [
  { id: 'map', num: 'STAGE 1 · MAP', label: '建立坐标', subtitle: '四象本体定位 + 案例选轨' },
  { id: 'lab', num: 'STAGE 2 · LAB', label: '概念微实验室', subtitle: 'Lab 1–6 全流程 POE 推演' },
  {
    id: 'studio',
    num: 'STAGE 3 · STUDIO',
    label: '真实引擎实操',
    subtitle: '01–08 工作台（9 项检查）· 先导卡',
  },
  {
    id: 'architect',
    num: 'STAGE 4 · ARCHITECT',
    label: '架构选型与术语',
    subtitle: '选型决策器 + 四社区翻译',
  },
] as const

export function DualTrackRoadmapHeader({
  selectedStage = 'map',
  onSelectStage,
  selectedTrack,
  onSelectTrack,
  onOpenFoundationStep,
  onOpenConceptLab,
}: DualTrackRoadmapHeaderProps) {
  return (
    <section
      className="w7-dual-track-roadmap"
      data-testid="w7-dual-track-roadmap"
      aria-label="四阶段学习主干与阶梯案例路线"
    >
      {onSelectStage && (
        <nav className="w9-stage-nav" data-testid="w9-stage-nav" aria-label="四阶段学习主干导航">
          {PORTAL_STAGES.map((stage) => {
            const active = selectedStage === stage.id
            return (
              <button
                key={stage.id}
                type="button"
                className={`w9-stage-tab${active ? ' is-active' : ''}`}
                data-testid={`w9-stage-${stage.id}`}
                aria-pressed={active}
                onClick={() => onSelectStage(stage.id)}
              >
                <span className="w9-stage-tab-num">{stage.num}</span>
                <strong>{stage.label}</strong>
                <small>{stage.subtitle}</small>
              </button>
            )
          })}
        </nav>
      )}

      <div className="w7-track-selector" role="group" aria-label="案例阶梯选择">
        <button
          type="button"
          className="w7-track-card"
          data-testid="learning-track-retail"
          aria-pressed={selectedTrack === 'retail'}
          onClick={() => onSelectTrack('retail')}
        >
          <span className="w7-track-badges">
            <span className="w7-track-pill is-accent">Lv.1 零代码入门推荐</span>
            <span className="w7-track-pill">微观沙盒 10 条 ↔ 压力集 80 条</span>
          </span>
          <strong>知味茶饮 · 全渠道会员与门店订单履约</strong>
          <small>
            面向完全零代码的 BA / PM：从 Excel 拆三元组与 PRD 圈词起步，走通 4 表建模与 80
            行脏数据体检。
          </small>
          <span className="w7-track-tables">
            {RETAIL_SOURCE_TABLES.map((tbl) => (
              <span key={tbl.id} className="w7-table-chip">
                {tbl.id}
              </span>
            ))}
          </span>
        </button>

        <button
          type="button"
          className="w7-track-card"
          data-testid="learning-track-equipment"
          aria-pressed={selectedTrack === 'equipment'}
          onClick={() => onSelectTrack('equipment')}
        >
          <span className="w7-track-badges">
            <span className="w7-track-pill">Lv.2 工程进阶迁移</span>
            <span className="w7-track-pill">01–08 工作台（9 项检查）</span>
          </span>
          <strong>智能工厂 · 设备运维与告警闭环</strong>
          <small>完整保留工业设备运维知识图谱、SHACL 约束修复、派生查询与独立迁移考核。</small>
        </button>
      </div>

      {selectedTrack === 'retail' && (
        <div className="w7-foundation-steps-panel" data-testid="w7-foundation-steps-panel">
          <div className="w7-foundation-steps-head">
            <h3>Lv.1 底层本体元概念六步阶梯（00 概念与语义实验室）</h3>
            <span>无需编程基础 · 点击任意微关卡直达沙盒</span>
          </div>
          <ol className="w7-foundation-steps-grid" aria-label="六步底层概念微关卡">
            {FOUNDATION_MICRO_STEPS.map((step) => (
              <li key={step.id}>
                <button
                  type="button"
                  className="w7-foundation-step-btn"
                  data-testid="w7-foundation-step-card"
                  data-step-id={step.id}
                  onClick={() => onOpenFoundationStep(step.id)}
                >
                  <span className="w7-foundation-step-top">
                    <span className="w7-step-mono">{step.num}</span>
                    <span className="w7-step-mode-badge">
                      {step.recommendedMode === 'clinic' ? 'PRD 坏模型诊所' : 'Excel 拆积木'}
                    </span>
                  </span>
                  <strong>{step.title}</strong>
                  <small>{step.conceptSummary}</small>
                </button>
              </li>
            ))}
          </ol>

          {onOpenConceptLab && (
            <div className="w9-portal-lab-pills" aria-label="全流程 6 大微实验室直达">
              {CONCEPT_LABS.map((lab) => (
                <button
                  key={lab.id}
                  type="button"
                  className="pb-chip-btn"
                  data-testid={`portal-open-${lab.id}`}
                  onClick={() => onOpenConceptLab(lab.id)}
                >
                  {lab.code} · {lab.title}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {selectedTrack === 'equipment' && (
        <div className="w9-studio-track-summary" data-testid="w9-equipment-track-banner">
          <div>
            <strong>已切换至 Lv.2 单轨工程路径：智能工厂 · 设备运维与告警闭环</strong>
            <p className="pb-muted">
              本赛道直连 01–08 真实引擎工作台（9 项检查 + 独立迁移考核 + 1 分钟任务先导卡）。
            </p>
          </div>
          {onOpenConceptLab && (
            <button
              type="button"
              className="pb-secondary-btn"
              data-testid="equipment-open-lab3"
              onClick={() => onOpenConceptLab('lab-03-owl-semantics')}
            >
              先预热 Lab 3 OWL 语义 →
            </button>
          )}
        </div>
      )}
    </section>
  )
}
