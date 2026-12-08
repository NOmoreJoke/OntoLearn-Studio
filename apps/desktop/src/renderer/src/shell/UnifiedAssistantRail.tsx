import type { AgentDraftPlanDTO, AgentMode } from '@ontolearn/contracts'
import type { AgentContextSnapshot } from '../agent/agent-context-store'
import type { AgentAction } from '../agent/context-actions'
import { AgentPanel } from '../agent/agent-panel'
import type { StudyChatController } from '../hooks/useStudyChat'
import type { QueryDraftDTO } from '../query/api002-source-types'
import type { LearningFixtureTaskId } from '../learning/content'
import type { LearningController } from '../learning/learning-controller'
import type { ConceptLabId } from '../learning/purple-book/four-quadrants'
import { MentorPanel } from '../learning/MentorPanel'
import { StudyChatPanel } from '../study-chat/StudyChatPanel'

export type AssistantRailTab = 'mentor' | 'agent'

export type UnifiedAssistantRailProps = {
  open: boolean
  activeTab: AssistantRailTab
  onSelectTab(tab: AssistantRailTab): void
  onClose(): void
  projectId: string
  generation: number
  projectRevision: number
  inputSnapshotId: string
  learningCtl?: LearningController
  learningReady?: boolean
  learningDisabled: boolean
  currentDomainSnapshotId?: string
  onOpenOntologyRepair(): void
  onOpenQueryWorkspace(): void
  onOpenQualityWorkspace(): void
  onOpenCheckpoints(): void
  onLoadTaskFixture(taskId: LearningFixtureTaskId): void
  taskFixture?: {
    taskId: LearningFixtureTaskId
    rows: readonly unknown[]
    approve(): void
    discard(): void
  }
  taskFixtureStatus?: string
  onResetToGBase(taskId: string): void
  refreshCheckpoints(): Promise<void>
  agentContext: AgentContextSnapshot
  modelSyncVersion: number
  onModeChange(mode: AgentMode): void | Promise<void>
  onQueryDraft(draft: QueryDraftDTO): void
  onDraftPlan(plan: AgentDraftPlanDTO): void
  onLocalAction(action: AgentAction): void | Promise<void>
  onOpenConceptLab?(labId: ConceptLabId): void
  studyChat?: StudyChatController
  publicTopicTitle?: string
  onOpenSettings?(): void
}

export function UnifiedAssistantRail({
  open,
  activeTab,
  onSelectTab,
  onClose,
  projectId,
  generation,
  projectRevision,
  inputSnapshotId,
  learningCtl,
  learningReady = true,
  learningDisabled,
  currentDomainSnapshotId,
  onOpenOntologyRepair,
  onOpenQueryWorkspace,
  onOpenQualityWorkspace,
  onOpenCheckpoints,
  onLoadTaskFixture,
  taskFixture,
  taskFixtureStatus,
  onResetToGBase,
  refreshCheckpoints,
  agentContext,
  modelSyncVersion,
  onModeChange,
  onQueryDraft,
  onDraftPlan,
  onLocalAction,
  onOpenConceptLab,
  studyChat,
  publicTopicTitle = '本地本体学习工作台',
  onOpenSettings,
}: UnifiedAssistantRailProps) {
  return (
    <aside
      className="assistant-rail"
      data-testid="unified-assistant-rail"
      data-open={open ? 'true' : 'false'}
      hidden={!open}
      aria-label="课程导师与 AI 助手"
    >
      <div className="assistant-rail-bar">
        <div className="assistant-rail-tabs" role="tablist" aria-label="辅助面板切换">
          <button
            type="button"
            role="tab"
            data-testid="rail-tab-mentor"
            aria-selected={activeTab === 'mentor'}
            disabled={!learningCtl}
            onClick={() => onSelectTab('mentor')}
          >
            课程导师
          </button>
          <button
            type="button"
            role="tab"
            data-testid="rail-tab-agent"
            aria-selected={activeTab === 'agent'}
            onClick={() => onSelectTab('agent')}
          >
            AI 助手
          </button>
        </div>
        <button
          type="button"
          className="assistant-rail-close"
          aria-label="收起右侧辅助栏"
          onClick={onClose}
        >
          收起
        </button>
      </div>

      <div className="assistant-rail-body">
        {learningCtl && (
          <div
            role="tabpanel"
            aria-labelledby="rail-tab-mentor"
            hidden={!open || activeTab !== 'mentor'}
          >
            <MentorPanel
              controller={learningCtl}
              disabled={learningDisabled}
              currentDomainSnapshotId={currentDomainSnapshotId}
              onOpenOntologyRepair={onOpenOntologyRepair}
              onOpenQueryWorkspace={onOpenQueryWorkspace}
              onOpenQualityWorkspace={onOpenQualityWorkspace}
              onOpenCheckpoints={onOpenCheckpoints}
              onLoadTaskFixture={onLoadTaskFixture}
              taskFixture={taskFixture}
              taskFixtureStatus={taskFixtureStatus}
              onResetToGBase={onResetToGBase}
              refreshCheckpoints={refreshCheckpoints}
            />
          </div>
        )}
        <div
          role="tabpanel"
          aria-labelledby="rail-tab-agent"
          hidden={!open || (Boolean(learningCtl) && activeTab !== 'agent')}
        >
          {studyChat && onOpenSettings && (
            <StudyChatPanel
              controller={studyChat}
              publicTopicTitle={publicTopicTitle}
              onOpenSettings={onOpenSettings}
            />
          )}
          <details className="legacy-compat-disclosure" data-testid="legacy-agent-panel-disclosure">
            <summary className="legacy-compat-summary" data-testid="legacy-agent-panel-summary">
              经典本地工具演示（W3b/W9 兼容 · 默认折叠）
            </summary>
            <section
              className="w9-agent-harness-bar"
              data-testid="agent-harness-rail-bar"
              aria-label="Agent Harness 四层透明护栏"
            >
              <div className="w9-agent-harness-bar-top">
                <strong>Agent Harness 护栏</strong>
                {onOpenConceptLab && (
                  <button
                    type="button"
                    className="pb-chip-btn"
                    data-testid="agent-harness-open-lab6"
                    onClick={() => onOpenConceptLab('lab-06-agent-harness')}
                  >
                    Lab 6 护栏演练 ↗
                  </button>
                )}
              </div>
              <span>
                LLM 负责提出 Proposal → 概念/规则/白名单与 Diff 校验拦截 →
                人工确认后原子提交（紫皮书第 6 章）。
              </span>
            </section>
            <AgentPanel
              key={`${projectId}:${generation}`}
              projectId={projectId}
              projectRevision={projectRevision}
              inputSnapshotId={inputSnapshotId}
              module={agentContext.module}
              mode={agentContext.mode}
              selectedObjectIds={agentContext.selectedObjectIds}
              localActions={learningCtl && learningReady ? ['hint', 'check', 'demonstrate'] : []}
              modelSyncVersion={modelSyncVersion}
              onModeChange={onModeChange}
              onQueryDraft={onQueryDraft}
              onDraftPlan={onDraftPlan}
              onLocalAction={onLocalAction}
            />
          </details>
        </div>
      </div>
    </aside>
  )
}
