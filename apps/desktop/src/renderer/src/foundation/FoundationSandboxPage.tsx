import { useState, useSyncExternalStore } from 'react'
import { FourQuadrantsOverview } from '../learning/purple-book/FourQuadrantsOverview'
import { CONCEPT_LABS, type ConceptLabId } from '../learning/purple-book/four-quadrants'
import {
  FOUNDATION_MICRO_STEPS,
  type FoundationMicroStepId,
} from '../learning/scenarios/retail-membership-orders'
import { ExcelTripleBuilder } from './ExcelTripleBuilder'
import { LiveTripleMiniGraph } from './LiveTripleMiniGraph'
import { PrdConceptClinic } from './PrdConceptClinic'
import { AgentHarnessLab } from './labs/AgentHarnessLab'
import { DecisionLoopLab } from './labs/DecisionLoopLab'
import { OwaShaclDriftLab } from './labs/OwaShaclDriftLab'
import { OwlSemanticsLab } from './labs/OwlSemanticsLab'
import { microLabProgressStore } from './labs/micro-lab-engine'
import {
  INITIAL_STEP_TRIPLE,
  REIFIED_SO101_TRIPLES,
  type SandboxMode,
  type SandboxTriple,
} from './foundation-types'
import './foundation.css'

export type FoundationSandboxPageProps = {
  activeLab?: ConceptLabId
  onSelectLab?(labId: ConceptLabId): void
  activeStep: FoundationMicroStepId
  hasProject: boolean
  onSelectStep(stepId: FoundationMicroStepId): void
  onApplyDraftToOntology(triples: readonly SandboxTriple[]): void
}

export function FoundationSandboxPage({
  activeLab = 'lab-02-triples-clinic',
  onSelectLab,
  activeStep,
  hasProject,
  onSelectStep,
  onApplyDraftToOntology,
}: FoundationSandboxPageProps) {
  const [localLab, setLocalLab] = useState<ConceptLabId>(activeLab)
  const currentLab: ConceptLabId = onSelectLab ? activeLab : localLab
  const selectLab = (id: ConceptLabId) => {
    if (onSelectLab) onSelectLab(id)
    else setLocalLab(id)
  }

  const progress = useSyncExternalStore(
    microLabProgressStore.subscribe,
    microLabProgressStore.getSnapshot,
    microLabProgressStore.getSnapshot,
  )

  const [modeOverride, setModeOverride] = useState<Record<string, SandboxMode>>({})
  const [stepNotice, setStepNotice] = useState<{ tone: 'ok' | 'warn'; text: string }>()
  const [sideBySideLab5, setSideBySideLab5] = useState(false)

  const stepMeta =
    FOUNDATION_MICRO_STEPS.find((s) => s.id === activeStep) ?? FOUNDATION_MICRO_STEPS[0]!
  const currentMode: SandboxMode = modeOverride[activeStep] ?? stepMeta.recommendedMode
  const triples =
    progress.triples.length > 0
      ? progress.triples
      : progress.userCleared
        ? []
        : [INITIAL_STEP_TRIPLE[activeStep]]
  const completedCount = FOUNDATION_MICRO_STEPS.filter((s) => progress.completedSteps[s.id]).length

  function addTripleAndEvaluate(triple: SandboxTriple) {
    // Seed initial preset only on pristine initial state so clearing canvas keeps canvas empty
    if (progress.triples.length === 0 && !progress.userCleared) {
      microLabProgressStore.ensureStepPreset(INITIAL_STEP_TRIPLE[activeStep])
    }
    const verdict = microLabProgressStore.addStepTriple(activeStep, triple)
    setStepNotice({
      tone: verdict.satisfied ? 'ok' : 'warn',
      text: verdict.reason,
    })
  }

  function handleStepSwitch(nextStepId: FoundationMicroStepId) {
    onSelectStep(nextStepId)
    setStepNotice(undefined)
    microLabProgressStore.ensureStepPreset(INITIAL_STEP_TRIPLE[nextStepId])
  }

  function handleReifyOrderModel() {
    microLabProgressStore.reifyOrderModel(REIFIED_SO101_TRIPLES)
    setStepNotice({
      tone: 'ok',
      text: '已重构为标准订单实体模型 (#SO-101) 并同步进度。',
    })
  }

  const activeLabMeta = CONCEPT_LABS.find((l) => l.id === currentLab) ?? CONCEPT_LABS[1]!

  return (
    <section
      className="foundation-sandbox-page"
      data-testid="foundation-sandbox-page"
      aria-label="00 概念与语义实验室"
    >
      <header className="foundation-hero">
        <div>
          <p className="foundation-eyebrow">
            CONCEPT MICRO-LAB MATRIX · 00 概念与语义实验室（{activeLabMeta.code}）
          </p>
          <h1>{currentLab === 'lab-02-triples-clinic' ? stepMeta.title : activeLabMeta.title}</h1>
          <p className="foundation-subtitle">
            {currentLab === 'lab-02-triples-clinic'
              ? stepMeta.conceptSummary
              : activeLabMeta.subtitle}
          </p>
        </div>
        <div className="foundation-hero-meta">
          <span className="foundation-scale-pill">知味茶饮 · 微缩沙盒 10 行</span>
          <span className="foundation-progress-pill" data-testid="foundation-progress-pill">
            已练通 {completedCount} / {FOUNDATION_MICRO_STEPS.length} 步
          </span>
          {currentLab === 'lab-02-triples-clinic' && (
            <button
              type="button"
              className="foundation-clear-btn"
              data-testid="sandbox-clear-graph"
              onClick={() => microLabProgressStore.clearTriples()}
            >
              清空图谱画布
            </button>
          )}
        </div>
      </header>

      <nav
        className="concept-lab-matrix"
        data-testid="concept-lab-matrix"
        aria-label="全流程 6 大概念微实验室切换"
      >
        {CONCEPT_LABS.map((lab) => {
          const isActive = currentLab === lab.id
          const isSideActive =
            currentLab === 'lab-04-owa-shacl-drift' &&
            lab.id === 'lab-05-decision-loop' &&
            sideBySideLab5
          const isDone = Boolean(progress.completedLabs[lab.id])
          return (
            <button
              key={lab.id}
              type="button"
              className={`concept-lab-tab${isActive ? ' is-active' : ''}${isSideActive ? ' is-side-active' : ''}`}
              data-testid={`concept-lab-tab-${lab.id}`}
              aria-pressed={isActive}
              onClick={() => {
                if (currentLab === 'lab-04-owa-shacl-drift' && lab.id === 'lab-05-decision-loop') {
                  selectLab(lab.id)
                  setSideBySideLab5(false)
                } else {
                  selectLab(lab.id)
                  if (lab.id !== 'lab-04-owa-shacl-drift') setSideBySideLab5(false)
                }
              }}
            >
              <span className="concept-lab-tab-top">
                <span>
                  {isDone ? '✓ ' : ''}
                  {lab.code}
                </span>
                <span className="concept-lab-badge">{lab.badge}</span>
              </span>
              <strong>{lab.title}</strong>
            </button>
          )
        })}
      </nav>

      {currentLab === 'lab-01-quadrants' && (
        <FourQuadrantsOverview
          onOpenLab={(nextLabId) => {
            microLabProgressStore.markLabCompleted('lab-01-quadrants')
            selectLab(nextLabId)
          }}
        />
      )}

      {currentLab === 'lab-02-triples-clinic' && (
        <>
          <nav className="foundation-stepper" aria-label="六步底层元概念关卡">
            {FOUNDATION_MICRO_STEPS.map((step) => {
              const isCurrent = step.id === activeStep
              const isDone = Boolean(progress.completedSteps[step.id])
              return (
                <button
                  key={step.id}
                  type="button"
                  className={`foundation-step-tab${isCurrent ? ' is-current' : ''}${isDone ? ' is-done' : ''}`}
                  data-testid="foundation-step-tab"
                  data-step-id={step.id}
                  aria-current={isCurrent ? 'step' : undefined}
                  onClick={() => handleStepSwitch(step.id)}
                >
                  <span className="step-tab-num">
                    {isDone ? '✓ ' : ''}
                    {step.num}
                  </span>
                  <span className="step-tab-title">{step.title.split('（')[0]}</span>
                </button>
              )
            })}
          </nav>

          <div className="foundation-mode-bar">
            <div className="foundation-mode-toggle" role="group" aria-label="沙盒练习模式切换">
              <button
                type="button"
                data-testid="foundation-mode-excel"
                aria-pressed={currentMode === 'excel'}
                onClick={() => setModeOverride((prev) => ({ ...prev, [activeStep]: 'excel' }))}
              >
                Excel 拆积木沙盒
              </button>
              <button
                type="button"
                data-testid="foundation-mode-clinic"
                aria-pressed={currentMode === 'clinic'}
                onClick={() => setModeOverride((prev) => ({ ...prev, [activeStep]: 'clinic' }))}
              >
                PRD 圈词与坏模型 3 诊室
              </button>
            </div>
            <span className="foundation-goal-chip">本步目标：{stepMeta.targetOutcome}</span>
          </div>

          {stepNotice && (
            <div
              className={`foundation-step-verdict ${stepNotice.tone === 'ok' ? 'is-ok' : 'is-warn'}`}
              data-testid="foundation-step-verdict"
              role="status"
            >
              {stepNotice.text}
            </div>
          )}

          <div className="foundation-main-split">
            <div className="foundation-builder-column">
              {currentMode === 'excel' ? (
                <ExcelTripleBuilder
                  key={`${activeStep}:${stepMeta.defaultTable}`}
                  activeStep={activeStep}
                  defaultTable={stepMeta.defaultTable}
                  onAddTriple={addTripleAndEvaluate}
                />
              ) : (
                <PrdConceptClinic
                  hasProject={hasProject}
                  reified={progress.reified}
                  onReifyOrderModel={handleReifyOrderModel}
                  onApplyDraftToOntology={onApplyDraftToOntology}
                />
              )}
            </div>

            <LiveTripleMiniGraph
              triples={triples}
              onRemoveTriple={(id) => microLabProgressStore.removeTriple(id)}
            />
          </div>
        </>
      )}

      {currentLab === 'lab-03-owl-semantics' && (
        <OwlSemanticsLab completedItems={progress.completedOwlItems} />
      )}

      {currentLab === 'lab-04-owa-shacl-drift' && (
        <div className="lab-parallel-stack">
          <div className="lab-parallel-bar">
            <span className="pb-muted">
              支持单看 Lab 4（OWA/SHACL 与漂移），或与 Lab 5 决策闭环并排对照世界假设差异。
            </span>
            <button
              type="button"
              className={`pb-chip-btn${sideBySideLab5 ? ' is-active' : ''}`}
              data-testid="lab4-toggle-parallel-lab5"
              aria-pressed={sideBySideLab5}
              onClick={() => setSideBySideLab5((v) => !v)}
            >
              {sideBySideLab5
                ? '✓ 已开启 Lab 5（并排对照）'
                : 'Lab 5 决策闭环与 Writeback（并排对照）'}
            </button>
          </div>
          <div className={sideBySideLab5 ? 'lab-parallel-grid' : undefined}>
            <OwaShaclDriftLab />
            {sideBySideLab5 && <DecisionLoopLab inParallelCompare />}
          </div>
        </div>
      )}

      {currentLab === 'lab-05-decision-loop' && <DecisionLoopLab />}

      {currentLab === 'lab-06-agent-harness' && <AgentHarnessLab />}
    </section>
  )
}
