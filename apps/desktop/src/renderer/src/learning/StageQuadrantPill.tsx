import type { WorkspaceModule } from '../shell/shell-routing'
import { stageQuadrantForWorkspace, type ConceptLabId } from './purple-book/four-quadrants'
import './purple-book/learning-architecture.css'

export type StageQuadrantPillProps = {
  workspaceModule: WorkspaceModule
  focusedTaskId?: string
  onOpenLab(labId: ConceptLabId): void
}

export function StageQuadrantPill({
  workspaceModule,
  focusedTaskId,
  onOpenLab,
}: StageQuadrantPillProps) {
  const meta = stageQuadrantForWorkspace(workspaceModule, focusedTaskId)
  return (
    <div
      className="w9-stage-quadrant-pill"
      data-testid="stage-quadrant-pill"
      role="region"
      aria-label="当前工作台四象坐标"
    >
      <div className="w9-stage-quadrant-meta">
        <span className="pb-axis-pill">
          {meta.stepNum} {meta.stepLabel}
        </span>
        <strong>{meta.quadrantTitle}</strong>
        <span className="pb-world-pill">{meta.worldAssumption}</span>
        <span className="pb-muted">{meta.boundaryHint}</span>
      </div>
      <button
        type="button"
        className="pb-chip-btn"
        data-testid="stage-quadrant-open-lab"
        onClick={() => onOpenLab(meta.labId)}
      >
        回看 {meta.labLabel} ↗
      </button>
    </div>
  )
}
