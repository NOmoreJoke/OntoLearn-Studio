import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { AgentDraftPlanDTO, AgentMode, QueryDraftDTO, TaskView } from '@ontolearn/contracts'
import {
  agentContextStore,
  bindAgentArtifact,
  persistAgentMode,
  readAgentModeMirror,
  writeAgentModeMirror,
  type SourcedAgentArtifact,
} from '../agent/agent-context-store'
import type { AgentAction } from '../agent/context-actions'
import type { LearningController, LearningControllerState } from '../learning/learning-controller'
import type { AssistantRailTab } from '../shell/UnifiedAssistantRail'
import type { WorkspaceModule } from '../shell/shell-routing'
import { useStudyChat } from './useStudyChat'

const PUBLIC_TOPIC_LABELS: Record<WorkspaceModule, string> = {
  ontology: '01 本体构建',
  mapping: '02 数据映射',
  query: '03 本体查询',
  quality: '04 质量与推导',
  behavior: '05 行为定义',
  scenario: '06 情景推演',
  transfer: '08 导出与迁移',
}

/** Coordinates Assistant Rail context, learning-controller readiness, agent artifacts, and StudyChat. */
export function useAssistantBridge({
  tasks,
  workspaceModule,
  learningCtl,
  learningState,
  setActiveRailTab,
  setRailOpen,
  setProjectNotice,
}: {
  tasks: TaskView | undefined
  workspaceModule: WorkspaceModule
  learningCtl: LearningController | undefined
  learningState: LearningControllerState | undefined
  setActiveRailTab: (tab: AssistantRailTab) => void
  setRailOpen: (open: boolean) => void
  setProjectNotice: (notice: string) => void
}) {
  // 跨页共享的 Agent 上下文真值源：仅 UI 状态，不写入项目数据，也不发起 ChangeSet。
  const agentContext = useSyncExternalStore(
    agentContextStore.subscribe,
    agentContextStore.getSnapshot,
    agentContextStore.getSnapshot,
  )
  // 上游 Agent 产出的查询草稿与本体草稿计划；都需人工核对后才进入工作台。
  const [agentQueryArtifact, setAgentQueryArtifact] =
    useState<SourcedAgentArtifact<QueryDraftDTO>>()
  const [agentDraftArtifact, setAgentDraftArtifact] =
    useState<SourcedAgentArtifact<AgentDraftPlanDTO>>()
  // 递增即要求助手面板重新读取模型就绪与隐私状态。
  const [modelSyncVersion, setModelSyncVersion] = useState(0)
  const studyChat = useStudyChat()
  const agentModeMirror = useRef('')

  const activeAgentOwner = useRef<{
    projectId: string | undefined
    generation: number | undefined
  }>({
    projectId: tasks?.project?.projectId,
    generation: tasks?.generation,
  })

  useEffect(() => {
    activeAgentOwner.current = {
      projectId: tasks?.project?.projectId,
      generation: tasks?.generation,
    }
  }, [tasks?.project?.projectId, tasks?.generation])

  // 按 projectId 读取 localStorage 中的“仅 UI 披露偏好”镜像（FR-005）。
  // 这里不写项目数据、不发起 ChangeSet；真实模式由宿主 setAgentMode 持久化。
  useEffect(() => {
    const projectId = tasks?.project?.projectId
    if (!projectId) {
      agentModeMirror.current = ''
      return
    }
    const key = `ontolearn.agent.mode.${projectId}:${tasks?.generation ?? ''}`
    if (agentModeMirror.current === key) return
    agentModeMirror.current = key
    const mode = readAgentModeMirror(projectId)
    agentContextStore.setMode(mode)
  }, [tasks?.project?.projectId, tasks?.generation])

  const onAgentModeChange = useCallback(
    async (mode: AgentMode) => {
      const projectId = tasks?.project?.projectId
      const generation = tasks?.generation
      if (!projectId) {
        setProjectNotice('尚未打开项目；助手模式未改变。')
        throw new Error('NO_PROJECT')
      }
      const ownsCurrentProject = () =>
        activeAgentOwner.current.projectId === projectId &&
        activeAgentOwner.current.generation === generation
      const result = await persistAgentMode({
        host: async (target, next) => {
          const reply = await window.ontolearn?.setAgentMode({ projectId: target, mode: next })
          if (!reply) return { ok: false as const, code: 'AGENT_MODE_UNAVAILABLE' }
          return reply.ok ? { ok: true as const } : { ok: false as const, code: reply.error.code }
        },
        projectId,
        mode,
        apply: (next) => {
          writeAgentModeMirror(projectId, next)
          if (ownsCurrentProject()) agentContextStore.setMode(next)
        },
      })
      if (!result.ok) {
        if (ownsCurrentProject()) setProjectNotice(`助手模式未改变（${result.code}）。`)
        throw new Error(result.code)
      }
    },
    [tasks?.project?.projectId, tasks?.generation, setProjectNotice],
  )

  const clearAssistantArtifacts = useCallback(() => {
    agentContextStore.setSelectedObjectIds([])
    setAgentQueryArtifact(undefined)
    setAgentDraftArtifact(undefined)
  }, [])

  const runAgentLocalAction = useCallback(
    async (action: AgentAction) => {
      setActiveRailTab('mentor')
      setRailOpen(true)
      if (!learningCtl) return
      if (action === 'hint') await learningCtl.requestHint()
      else if (action === 'demonstrate') await learningCtl.requestDemonstration()
      else if (action === 'check') await learningCtl.checkTask()
    },
    [learningCtl, setActiveRailTab, setRailOpen],
  )

  const agentQueryDraft = bindAgentArtifact(
    agentQueryArtifact,
    tasks?.project?.projectId,
    tasks?.generation,
  )
  const agentDraftPlan = bindAgentArtifact(
    agentDraftArtifact,
    tasks?.project?.projectId,
    tasks?.generation,
  )

  const activeProjectId = tasks?.project?.projectId
  // ZCode N10: Gate localActions on learningCtl having loaded the active project's ledger and focus task.
  const learningReady = Boolean(
    learningCtl &&
    activeProjectId &&
    learningState?.selectedProjectId === activeProjectId &&
    learningState.learning?.projectId === activeProjectId &&
    !learningState.busy &&
    learningState.learning.tasks.some((task) => task.taskId === learningState.focusedTaskId),
  )

  const publicTopicTitle = PUBLIC_TOPIC_LABELS[workspaceModule] ?? '本体学习工作台'

  return {
    agentContext,
    agentQueryDraft,
    agentDraftPlan,
    setAgentQueryArtifact,
    setAgentDraftArtifact,
    modelSyncVersion,
    bumpModelSyncVersion: useCallback(() => setModelSyncVersion((value) => value + 1), []),
    studyChat,
    publicTopicTitle,
    learningReady,
    onAgentModeChange,
    clearAssistantArtifacts,
    runAgentLocalAction,
  }
}
