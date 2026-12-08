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

const STEP_LABELS: Record<StudioStageId, string> = {
  'stage-1-anatomy': '第 1 步 · 认清事物与连线',
  'stage-2-rules-shacl': '第 2 步 · 拦错漏与自动贴标签',
  'stage-3-sparql': '第 3 步 · 顺藤摸瓜查真相',
  'stage-4-action': '第 4 步 · 先试算再安全办事',
  'stage-5-harness': '第 5 步 · 给 AI 装上四道安检门',
}

export function V3StageStepper({
  stages,
  activeStage,
  onSelectStage,
}: V3StageStepperProps): JSX.Element {
  return (
    <nav className="v3-stepper" aria-label="五步学习路径" data-testid="v3-stage-stepper">
      {stages.map((step) => {
        const isCurrent = step.id === activeStage
        const badgeText = step.passed ? '已完成' : isCurrent ? '进行中' : '待学习'
        const badgeTone = step.passed ? 'is-pass' : isCurrent ? 'is-active' : 'is-pending'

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
                <span>第 {step.order} 步</span>
              </span>
              <span className={`v3-step-status ${badgeTone}`}>{badgeText}</span>
            </div>
            <strong className="v3-step-title">{STEP_LABELS[step.id] ?? step.title}</strong>
            <span className="v3-step-meta">{step.summary}</span>
          </button>
        )
      })}
    </nav>
  )
}
