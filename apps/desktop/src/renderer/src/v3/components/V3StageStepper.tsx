import type { JSX } from 'react'
import { V3Icon, type V3IconName } from './V3Icon'

export type StudioStageId =
  | 'stage-1-anatomy'
  | 'stage-2-rules-shacl'
  | 'stage-3-sparql'
  | 'stage-4-action'
  | 'stage-5-harness'

export interface StageStepStatus {
  id: StudioStageId
  order: number
  title: string
  conceptTag: string
  standardBadge: string
  passed: boolean
  summary: string
}

interface V3StageStepperProps {
  stages: readonly StageStepStatus[]
  activeStage: StudioStageId
  onSelectStage: (stageId: StudioStageId) => void
}

const STAGE_ICONS: Record<StudioStageId, V3IconName> = {
  'stage-1-anatomy': 'table',
  'stage-2-rules-shacl': 'shield',
  'stage-3-sparql': 'search',
  'stage-4-action': 'bolt',
  'stage-5-harness': 'bot',
}

export function V3StageStepper({
  stages,
  activeStage,
  onSelectStage,
}: V3StageStepperProps): JSX.Element {
  return (
    <nav className="v3-stepper" aria-label="五步学习与考核路径" data-testid="v3-stage-stepper">
      {stages.map((step) => {
        const isCurrent = step.id === activeStage
        return (
          <button
            key={step.id}
            type="button"
            data-testid={`step-${step.id}`}
            aria-current={isCurrent ? 'step' : undefined}
            className={`v3-step-card ${isCurrent ? 'is-current' : ''} ${step.passed ? 'is-passed' : ''}`}
            onClick={() => onSelectStage(step.id)}
          >
            <div className="v3-step-head">
              <span className="v3-step-index">
                <V3Icon name={STAGE_ICONS[step.id]} size={14} />
                <span>Stage {step.order}</span>
              </span>
              <span className={`v3-step-status ${step.passed ? 'is-pass' : 'is-pending'}`}>
                {step.passed ? '已过关' : '验证中'}
              </span>
            </div>
            <strong className="v3-step-title">{step.title}</strong>
            <span className="v3-step-meta">
              {step.conceptTag} · {step.standardBadge}
            </span>
          </button>
        )
      })}
    </nav>
  )
}
