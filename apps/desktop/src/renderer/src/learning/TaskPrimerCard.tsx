import { useState, useSyncExternalStore } from 'react'
import type { WorkspaceModule } from '../shell/shell-routing'
import { offlineCourse } from './content'
import type { LearningController, LearningControllerState } from './learning-controller'
import './purple-book/learning-architecture.css'

export type TaskPrimerCardProps = {
  workspaceModule: WorkspaceModule
  controller?: LearningController
  disabled?: boolean
}

const NOOP_SUBSCRIBE = () => () => {}
const EMPTY_SNAPSHOT = (): LearningControllerState | undefined => undefined

function resolveTaskIdForWorkspace(
  workspaceModule: WorkspaceModule,
  focusedTaskId?: string,
): string {
  switch (workspaceModule) {
    case 'ontology':
      return 'business-ontology'
    case 'mapping':
      return 'mapping'
    case 'query':
      return 'query'
    case 'quality':
      return focusedTaskId === 'transfer-repair' || focusedTaskId === 'transfer-classify'
        ? focusedTaskId
        : 'quality'
    case 'behavior':
      return 'behavior'
    case 'scenario':
      return 'scenario'
    case 'transfer':
      return 'report'
  }
}

/** Collapsible 1-minute primer card above 01–08 workspaces (unanswered items never spoil answer keys). */
export function TaskPrimerCard({
  workspaceModule,
  controller,
  disabled = false,
}: TaskPrimerCardProps) {
  const [collapsed, setCollapsed] = useState(true)
  const snapshot = useSyncExternalStore(
    controller ? controller.subscribe : NOOP_SUBSCRIBE,
    controller ? controller.getSnapshot : EMPTY_SNAPSHOT,
    controller ? controller.getSnapshot : EMPTY_SNAPSHOT,
  )

  const activeTaskId = resolveTaskIdForWorkspace(workspaceModule, snapshot?.focusedTaskId)
  const taskState = snapshot?.learning?.tasks.find((item) => item.taskId === activeTaskId)
  const fallbackTask = offlineCourse.tasks.find((item) => item.id === activeTaskId)
  const readings = taskState?.readings ?? fallbackTask?.readings ?? []

  if (!readings.length) return null

  const openedCount = taskState
    ? readings.filter((r) => taskState.observations.openedReadingIds.includes(r.id)).length
    : 0

  return (
    <section
      className="w9-task-primer-card"
      data-testid="task-primer-card"
      aria-label="1 分钟任务先导卡"
    >
      <div className="w9-primer-head">
        <div className="w9-stage-quadrant-meta">
          <span className="pb-axis-pill">1 分钟任务先导卡</span>
          <strong>{taskState?.module ?? fallbackTask?.module}</strong>
          <span className="pb-world-pill">
            已读 {openedCount} / {readings.length} 份概念材料（仅记录理解，不计入实作分数）
          </span>
        </div>
        <button
          type="button"
          className="pb-chip-btn"
          data-testid="task-primer-toggle"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((prev) => !prev)}
        >
          {collapsed ? '展开概念先导卡 ▾' : '收起先导卡 ▴'}
        </button>
      </div>

      {!collapsed && (
        <div className="w9-primer-readings" data-testid="task-primer-body">
          {readings.map((reading) => {
            const opened = Boolean(taskState?.observations.openedReadingIds.includes(reading.id))
            return (
              <article
                key={reading.id}
                className="w9-primer-reading-item"
                data-testid={`task-primer-reading-${reading.id}`}
              >
                <div className="w9-primer-head">
                  <div>
                    <strong>
                      {reading.title}
                      {reading.optional ? '（可选）' : '（核心）'}
                    </strong>
                    <p className="pb-muted">{reading.summary}</p>
                  </div>
                  {controller && taskState && (
                    <button
                      type="button"
                      className="pb-chip-btn"
                      data-testid={`task-primer-open-${reading.id}`}
                      disabled={disabled || snapshot?.busy || opened}
                      onClick={() =>
                        void controller.recordObservation(
                          {
                            kind: 'reading-opened',
                            readingId: reading.id,
                          },
                          activeTaskId,
                        )
                      }
                    >
                      {opened ? '✓ 已记录阅读' : '记录已读并展开'}
                    </button>
                  )}
                </div>

                <p className="pb-muted">
                  <strong>来源：</strong>
                  {reading.sourceRef}
                </p>

                {opened || !controller || !taskState ? (
                  <>
                    <p className="pb-muted">{reading.content}</p>

                    {reading.selfAssessment?.map((item, qIdx) => {
                      const answered = taskState?.observations.answeredAssessments.find(
                        (a) => a.readingId === reading.id && a.questionIndex === qIdx,
                      )
                      const live =
                        snapshot?.lastAssessment &&
                        snapshot.lastAssessment.readingId === reading.id &&
                        snapshot.lastAssessment.questionIndex === qIdx
                          ? snapshot.lastAssessment
                          : undefined
                      const outcome = live ?? answered

                      return (
                        <fieldset key={qIdx} className="pb-wizard-step">
                          <legend>
                            Q{qIdx + 1} ·{' '}
                            {outcome ? (outcome.correct ? '已答对' : '已作答') : '待作答'}
                          </legend>
                          <p className="lab-prompt">{item.question}</p>
                          <div className="w9-primer-options">
                            {item.options.map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                className={`pb-chip-btn${outcome?.selectedOptionId === opt.id ? ' is-active' : ''}`}
                                data-testid={`task-primer-option-${reading.id}-${qIdx}-${opt.id}`}
                                disabled={!controller || !taskState || disabled || snapshot?.busy}
                                onClick={() =>
                                  void controller?.recordObservation(
                                    {
                                      kind: 'self-assessment-answered',
                                      readingId: reading.id,
                                      questionIndex: qIdx,
                                      selectedOptionId: opt.id,
                                    },
                                    activeTaskId,
                                  )
                                }
                              >
                                {opt.text}
                              </button>
                            ))}
                          </div>
                          {live && (
                            <p
                              className={live.correct ? 'lab-verdict is-ok' : 'lab-verdict is-warn'}
                              data-testid={`task-primer-outcome-${reading.id}-${qIdx}`}
                            >
                              {live.correct ? '回答正确。' : '回答不正确。'}
                              {live.explanation}
                            </p>
                          )}
                        </fieldset>
                      )
                    })}
                  </>
                ) : (
                  <p className="pb-muted" data-testid={`task-primer-locked-${reading.id}`}>
                    点击右侧「记录已读并展开」后展示概念正文与离线自评题（与右侧导师状态实时同步）。
                  </p>
                )}
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
