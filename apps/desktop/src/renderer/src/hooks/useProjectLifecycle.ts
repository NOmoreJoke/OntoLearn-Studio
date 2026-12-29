import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  safeError,
  reassembleChangeSetDocument,
  type HealthResult,
  type TaskView,
  type SafeError,
  type ProgressView,
  type TaskUpdate,
  type MainlineCatalogDTO,
  type MainlineCreateRequestDTO,
  type MainlineExampleCreateRequestDTO,
  type LibraryWorkspaceReport,
  type QualityFindingDTO,
} from '@ontolearn/contracts'
import { resultSummary } from '../task-presentation'
import { TaskProgressBuffer } from '../task-progress'
import { QueryWorkspaceController } from '../query'
import { OntologySession } from '../ontology/mainline-session'
import { ontologyOperations } from '../ontology/mainline-operations'
import type { OntologyMainlineBridge } from '../ontology/mainline-api'
import { agentContextStore } from '../agent/agent-context-store'
import { toAgentModule } from '../agent/context-actions'
import { ProjectManagementController } from '../project/management-controller'
import { ProjectRestoreController } from '../project/restore-controller'
import { libraryAdmissionBlocked, settleManagementTail } from '../project/lifecycle-admission'
import { LearningController } from '../learning/learning-controller'
import { pickLatestDomainSnapshotId } from '../learning/domain-snapshot'
import { offlineCourse } from '../learning/content'
import {
  commitLearningTaskFixture,
  prepareLearningTaskFixture,
  type LearningFixtureTaskId,
} from '../learning/task-fixture'
import type { WorkspaceStatus } from '../mapping/workspace-operation'
import {
  workspaceForLearningTask,
  type CourseNavStep,
  type WorkspaceModule,
} from '../shell/shell-routing'
import type { WorkspaceRoutingState } from './useWorkspaceRouting'

export type FixtureProposal = {
  taskId: LearningFixtureTaskId
  generation: number
  operationId: string
  diff: NonNullable<Awaited<ReturnType<typeof prepareLearningTaskFixture>>>
}

export type QualityLocation = {
  projectId: string
  generation: number
  module: WorkspaceModule
  finding: QualityFindingDTO
}

export type OntologyContext = {
  session: OntologySession
  contextKey: string
  projectId: string
  generation: number
}

const cleanConnectedStatus: WorkspaceStatus = { dirty: false, unresolved: false }

/** Owns project open/create/restore lifecycles, serial admission tails, workspace controllers, and IPC subscriptions. */
export function useProjectLifecycle({
  routing,
  clearAssistantArtifacts,
}: {
  routing: WorkspaceRoutingState
  clearAssistantArtifacts?: () => void
}) {
  const clearArtifactsRef = useRef(clearAssistantArtifacts)
  useEffect(() => {
    clearArtifactsRef.current = clearAssistantArtifacts
  }, [clearAssistantArtifacts])

  const {
    setPrimaryView,
    setRailOpen,
    setActiveRailTab,
    setCheckpointsDrawerOpen,
    setJobsDrawerOpen,
    setWorkspaceModule,
  } = routing
  const selectedModule = useRef<WorkspaceModule>('query')
  const hasAutoEnteredWorkspace = useRef(false)

  const [showIntroduction, setShowIntroduction] = useState(false)
  const [workspaceFrozen, setWorkspaceFrozen] = useState(false)
  const frozen = useRef(false)
  const [workspaceStatus, setWorkspaceStatus] = useState({ dirty: false, unresolved: false })
  const workspaceNotify = useRef<() => void>(() => {})
  const ontologyDirty = useRef(false)
  const connectedStatus = useRef(cleanConnectedStatus)
  const [connectedUnresolved, setConnectedUnresolved] = useState(false)
  const workspaceGeneration = useRef(0)

  const [management] = useState(() =>
    window.ontolearn?.getProjectManagementState
      ? new ProjectManagementController(window.ontolearn)
      : undefined,
  )
  const [managementState, setManagementState] = useState(() => management?.getSnapshot())
  const managementBlocked =
    !!managementState &&
    (managementState.busy ||
      !!managementState.pending ||
      managementState.recovery.length > 0 ||
      !managementState.recoveryLoaded)

  const [checkpointCtl] = useState(() =>
    window.ontolearn?.listProjectCheckpoints
      ? new ProjectRestoreController(window.ontolearn)
      : undefined,
  )
  const [checkpointState, setCheckpointState] = useState(() => checkpointCtl?.getSnapshot())

  const [learningCtl] = useState(() =>
    window.ontolearn?.getProjectLearningState
      ? new LearningController(window.ontolearn)
      : undefined,
  )
  const [learningState, setLearningState] = useState(() => learningCtl?.getSnapshot())

  const [sessionDomainSnapshot, setSessionDomainSnapshot] = useState<{
    projectId: string
    snapshotId: string
    revision: number
  }>()
  const [queryDomainSnapshot, setQueryDomainSnapshot] = useState<{
    projectId: string
    snapshotId: string
    revision: number
  }>()
  const [qualityDomainSnapshot, setQualityDomainSnapshot] = useState<{
    projectId: string
    snapshotId: string
    revision: number
  }>()
  const [qualityScopes, setQualityScopes] = useState<
    Record<string, 'asserted' | 'asserted+derived'>
  >({})
  const [qualityLocation, setQualityLocation] = useState<QualityLocation>()
  const [qualityPending, setQualityPending] = useState(false)
  const qualityPendingRef = useRef(false)
  const fixtureBusyRef = useRef(false)
  const [fixtureBusy, setFixtureBusy] = useState(false)
  const [fixtureProposal, setFixtureProposal] = useState<FixtureProposal>()
  const [fixtureStatus, setFixtureStatus] = useState<{
    projectId?: string
    taskId: LearningFixtureTaskId
    text: string
  }>()

  const [checkpointBooted, setCheckpointBooted] = useState(false)
  const checkpointBlocked =
    !!checkpointState &&
    (!checkpointBooted || checkpointState.busy || checkpointState.recovery.length > 0)
  const [checkpointApplied, setCheckpointApplied] = useState<{
    projectId: string
    nonce: number
  }>()
  const [catalog, setCatalog] = useState<MainlineCatalogDTO>()
  const [projectName, setProjectName] = useState('')
  const [projectBusy, setProjectBusy] = useState(false)
  const [projectNotice, setProjectNotice] = useState('')
  const [projectError, setProjectError] = useState<SafeError>()
  const [hasCreateIntent, setHasCreateIntent] = useState(false)

  const queryControllers = useRef(new Map<string, QueryWorkspaceController>())
  const [queryController, setQueryController] = useState<QueryWorkspaceController>()
  const selectedQuery = useRef<QueryWorkspaceController | undefined>(undefined)
  const selectedQueryLease = useRef<(() => void) | undefined>(undefined)

  const documentNonce = useRef<string | undefined>(undefined)
  const contextSerial = useRef(0)
  const documentLeaving = useRef(false)
  const ontologyOwner = useRef<OntologyContext | undefined>(undefined)
  const [ontologyContext, setOntologyContext] = useState<OntologyContext>()
  const readyWorkspace = useRef<TaskView | undefined>(undefined)
  const libraryBusy = useRef(false)
  const admissionTail = useRef<Promise<void> | undefined>(undefined)
  const boot = useRef<Promise<void> | undefined>(undefined)
  const bootActive = useRef(true)
  const selectionTarget = useRef<{ projectId?: string } | undefined>(undefined)
  const createIntent = useRef<
    MainlineCreateRequestDTO | MainlineExampleCreateRequestDTO | undefined
  >(undefined)

  const [result, setResult] = useState<HealthResult>()
  const [tasks, setTasks] = useState<TaskView>()
  const [progress, setProgress] = useState<Record<string, ProgressView>>({})
  const [taskError, setTaskError] = useState<SafeError>()
  const [summaries, setSummaries] = useState<Record<string, string>>({})
  const [connection, setConnection] = useState<Extract<TaskUpdate, { kind: 'connection' }>>()
  const current = useRef<TaskView | undefined>(undefined)
  const latestGeneration = useRef(-1)
  const uncertain = useRef(false)
  const connectionEpoch = useRef(0)
  const pendingProgress = useRef(new TaskProgressBuffer())

  const retireOntology = useCallback(() => {
    contextSerial.current++
    const previous = ontologyOwner.current
    ontologyOwner.current = undefined
    previous?.session.retire()
    ontologyDirty.current = false
    if (clearArtifactsRef.current) {
      clearArtifactsRef.current()
    } else {
      agentContextStore.setSelectedObjectIds([])
    }
    workspaceNotify.current()
    setOntologyContext(undefined)
    setSessionDomainSnapshot(undefined)
  }, [setOntologyContext])

  const disconnectQuery = useCallback(() => {
    selectedQuery.current?.disconnect()
    selectedQueryLease.current?.()
    selectedQueryLease.current = undefined
    selectedQuery.current = undefined
    setQueryController(undefined)
  }, [setQueryController])

  const selectQueryWorkspace = useCallback(
    (view: TaskView) => {
      const bridge = window.ontolearn
      if (!bridge || selectedModule.current !== 'query' || !view.project) return
      const projectId = view.project.projectId
      let controller = queryControllers.current.get(projectId)
      if (!controller) {
        controller = new QueryWorkspaceController(projectId, bridge, reassembleChangeSetDocument)
        queryControllers.current.set(projectId, controller)
        controller.subscribe(() => workspaceNotify.current())
      }
      const previousLease = selectedQueryLease.current
      const nextLease = controller.connect(view)
      selectedQueryLease.current = nextLease
      selectedQuery.current = controller
      setQueryController(controller)
      previousLease?.()
    },
    [selectedModule],
  )

  const activateWorkspace = useCallback(() => {
    const view = readyWorkspace.current
    if (
      documentLeaving.current ||
      libraryBusy.current ||
      uncertain.current ||
      management?.unresolved ||
      !view?.project
    )
      return
    if (selectedModule.current === 'query') {
      const latest = current.current
      if (
        !latest?.project ||
        latest.generation !== view.generation ||
        latest.project.projectId !== view.project.projectId
      )
        return
      selectQueryWorkspace(latest)
      return
    }
    if (selectedModule.current !== 'ontology') return
    const actualBridge = window.ontolearn
    if (!actualBridge) return
    const canonicalBridge: OntologyMainlineBridge = actualBridge
    documentNonce.current ??= crypto.randomUUID()
    let contextKey = JSON.stringify([
      documentNonce.current,
      contextSerial.current,
      view.generation,
      view.project.projectId,
    ])
    const previous = ontologyOwner.current
    if (previous?.contextKey === contextKey && previous.session.bridge === canonicalBridge) return
    if (previous) {
      retireOntology()
      contextKey = JSON.stringify([
        documentNonce.current,
        contextSerial.current,
        view.generation,
        view.project.projectId,
      ])
    }
    const next = {
      session: new OntologySession(canonicalBridge),
      contextKey,
      projectId: view.project.projectId,
      generation: view.generation,
    }
    next.session.subscribe(() => {
      const source = next.session.getSnapshot().source
      if (source)
        setSessionDomainSnapshot((old) =>
          old &&
          old.projectId === source.projectId &&
          old.snapshotId === source.inputSnapshotId &&
          old.revision === source.domain.projectRevision
            ? old
            : {
                projectId: source.projectId,
                snapshotId: source.inputSnapshotId,
                revision: source.domain.projectRevision,
              },
        )
      workspaceNotify.current()
    })
    ontologyOwner.current = next
    setOntologyContext(next)
  }, [management, retireOntology, selectQueryWorkspace, selectedModule])

  function hasCurrentFixtureProposal() {
    const view = readyWorkspace.current
    return (
      fixtureProposal &&
      fixtureProposal.diff.preview.projectId === view?.project?.projectId &&
      fixtureProposal.generation === view?.generation
    )
  }

  function selectWorkspace(module: WorkspaceModule) {
    if (
      qualityPendingRef.current ||
      fixtureBusyRef.current ||
      connectedStatus.current.unresolved ||
      hasCurrentFixtureProposal()
    )
      return
    if (
      libraryAdmissionBlocked({
        documentLeaving: documentLeaving.current,
        libraryBusy: libraryBusy.current,
        frozen: frozen.current,
        managementUnresolved: !!management?.unresolved,
      }) ||
      Boolean(learningCtl?.unresolved)
    )
      return
    if (uncertain.current || !readyWorkspace.current?.project) return
    setPrimaryView('workspace')
    if (selectedModule.current === module) return
    if (
      connectedStatus.current.dirty &&
      !window.confirm('切换工作台将放弃此处未保存的编辑。继续切换？')
    )
      return
    retireOntology()
    disconnectQuery()
    selectedModule.current = module
    setWorkspaceModule(module)
    agentContextStore.setModule(toAgentModule(module))
    activateWorkspace()
  }

  function selectCourseStep(step: CourseNavStep) {
    if (step.id === 'step-07' && learningCtl) {
      const currentFocused = learningCtl.getSnapshot().focusedTaskId
      if (currentFocused !== 'transfer-repair' && currentFocused !== 'transfer-classify') {
        const states = learningCtl.getSnapshot().learning?.tasks
        const nextTransfer =
          states?.find(
            (item) =>
              (item.taskId === 'transfer-repair' || item.taskId === 'transfer-classify') &&
              !item.operationComplete,
          )?.taskId ?? 'transfer-repair'
        learningCtl.focusTask(nextTransfer)
      }
      setActiveRailTab('mentor')
      setRailOpen(true)
    } else if (step.id === 'step-04' && learningCtl) {
      const currentFocused = learningCtl.getSnapshot().focusedTaskId
      if (currentFocused === 'transfer-repair' || currentFocused === 'transfer-classify') {
        learningCtl.focusTask('quality')
      }
    }
    selectWorkspace(step.module)
  }

  const updateTasks = useCallback((value: TaskView) => {
    if (value.generation < latestGeneration.current) return false
    latestGeneration.current = value.generation
    current.current = value
    setTasks(value)
    return true
  }, [])

  const applyRestored = useCallback(
    async (value: TaskView) => {
      if (documentLeaving.current || value.generation < latestGeneration.current) return
      const target = selectionTarget.current
      if (target && (!target.projectId || value.project?.projectId !== target.projectId)) return
      const previous = readyWorkspace.current
      if (
        previous &&
        (previous.generation !== value.generation ||
          previous.project?.projectId !== value.project?.projectId ||
          previous.project?.inputSnapshotId !== value.project?.inputSnapshotId)
      ) {
        retireOntology()
        disconnectQuery()
        setSessionDomainSnapshot(undefined)
        setQueryDomainSnapshot(undefined)
      }
      const owned = admissionTail.current
      if (owned) await owned
      else if (value.project) {
        if (boot.current) await boot.current
        if (management) await settleManagementTail(management, value.project.projectId)
        if (checkpointCtl) {
          checkpointCtl.select(value.project.projectId)
          await checkpointCtl.refreshWhenIdle()
        }
        await learningCtl?.selectAndRefresh(value.project.projectId)
      } else {
        checkpointCtl?.select(undefined)
        learningCtl?.select(undefined)
        setSessionDomainSnapshot(undefined)
      }
      if (documentLeaving.current || value.generation < latestGeneration.current) return
      if (!updateTasks(value)) return
      readyWorkspace.current = value
      management?.select(value.project?.projectId)
      if (uncertain.current) setResult(undefined)
      uncertain.current = false
      setConnection(undefined)
      setTaskError(undefined)
      setProgress(pendingProgress.current.restore(value))
      setSummaries({})
      activateWorkspace()
      if (value.project && !libraryBusy.current && !hasAutoEnteredWorkspace.current) {
        hasAutoEnteredWorkspace.current = true
        setPrimaryView('workspace')
      }
      if (value.jobs.length > 0) setJobsDrawerOpen(true)
    },
    [
      updateTasks,
      management,
      checkpointCtl,
      learningCtl,
      retireOntology,
      disconnectQuery,
      activateWorkspace,
      hasAutoEnteredWorkspace,
      setPrimaryView,
      setJobsDrawerOpen,
    ],
  )

  async function restore() {
    if (documentLeaving.current) return
    const serial = contextSerial.current
    const response = await window.ontolearn?.restoreTasks()
    if (documentLeaving.current || serial !== contextSerial.current) return
    if (response?.ok) {
      await applyRestored(response.data)
    } else if (response) setTaskError(response.error)
  }

  async function listProjects(cursor: string | null = null) {
    if (
      qualityPendingRef.current ||
      fixtureBusyRef.current ||
      connectedStatus.current.unresolved ||
      hasCurrentFixtureProposal()
    )
      return
    const bridge = window.ontolearn
    if (
      documentLeaving.current ||
      !bridge ||
      libraryBusy.current ||
      frozen.current ||
      Boolean(learningCtl?.unresolved)
    )
      return
    if (management) {
      await management.refresh()
      return
    }
    libraryBusy.current = true
    setProjectBusy(true)
    setProjectError(undefined)
    try {
      const response = await bridge.getProjectCatalog({ pageSize: 64, cursor })
      if (response.ok) setCatalog(response.data)
      else setProjectError(response.error)
    } catch {
      setProjectError(safeError(undefined))
    } finally {
      libraryBusy.current = false
      selectionTarget.current = undefined
      setProjectBusy(false)
      activateWorkspace()
    }
  }

  async function openProject(projectId: string) {
    if (
      qualityPendingRef.current ||
      fixtureBusyRef.current ||
      connectedStatus.current.unresolved ||
      hasCurrentFixtureProposal()
    )
      return
    const bridge = window.ontolearn
    if (
      !bridge ||
      libraryAdmissionBlocked({
        documentLeaving: documentLeaving.current,
        libraryBusy: libraryBusy.current,
        frozen: frozen.current,
        managementUnresolved: !!management?.unresolved,
      }) ||
      Boolean(learningCtl?.unresolved)
    )
      return
    if (
      connectedStatus.current.dirty &&
      !window.confirm('打开项目将放弃当前工作台未保存的编辑。继续打开？')
    )
      return
    setProjectBusy(true)
    setProjectError(undefined)
    libraryBusy.current = true
    selectionTarget.current = { projectId }
    readyWorkspace.current = undefined
    try {
      retireOntology()
      disconnectQuery()
      const response = await bridge.openProject({ projectId })
      if (!response.ok) {
        setProjectError(response.error)
        return
      }
      const tail = (async () => {
        await settleManagementTail(management, projectId, { refresh: true })
        checkpointCtl?.select(projectId)
        await checkpointCtl?.refreshWhenIdle()
        await learningCtl?.selectAndRefresh(projectId)
      })()
      admissionTail.current = tail
      await tail
      setProjectNotice(`项目已打开 · 版本 ${response.data.projectRevision}`)
      await restore()
      admissionTail.current = undefined
      libraryBusy.current = false
      selectionTarget.current = undefined
      if (selectedModule.current === 'ontology') {
        flushSync(() => {
          activateWorkspace()
        })
        await ontologyOwner.current?.session.whenInitialReadSettled()
      }
    } catch {
      setProjectError(safeError(undefined))
    } finally {
      admissionTail.current = undefined
      libraryBusy.current = false
      selectionTarget.current = undefined
      setProjectBusy(false)
      activateWorkspace()
    }
  }

  async function createProject(
    example = false,
    options?: {
      name?: string
      initialWorkspace?: WorkspaceModule
      startAttemptTaskId?: string
      enterWorkspace?: boolean
    },
  ) {
    if (
      qualityPendingRef.current ||
      connectedStatus.current.unresolved ||
      (fixtureBusyRef.current && !options?.name) ||
      hasCurrentFixtureProposal()
    )
      return
    const bridge = window.ontolearn
    const name = options?.name ?? (projectName.trim() ? projectName : example ? '设备运维示例' : '')
    if (
      !bridge ||
      !name.trim() ||
      libraryAdmissionBlocked({
        documentLeaving: documentLeaving.current,
        libraryBusy: libraryBusy.current,
        frozen: frozen.current,
        managementUnresolved: !!management?.unresolved,
      }) ||
      Boolean(learningCtl?.unresolved)
    )
      return
    if (
      !createIntent.current &&
      (new TextEncoder().encode(name).length > 4096 || /[\uD800-\uDFFF]/u.test(name))
    ) {
      setProjectNotice('项目名称过长或包含无效字符，请修改后重试。')
      return
    }
    if (
      connectedStatus.current.dirty &&
      !window.confirm('新建项目将放弃当前工作台未保存的编辑。继续创建？')
    )
      return
    setProjectBusy(true)
    setProjectError(undefined)
    let createdProjectId: string | undefined
    let openedProjectId: string | undefined
    libraryBusy.current = true
    selectionTarget.current = {}
    readyWorkspace.current = undefined
    try {
      retireOntology()
      disconnectQuery()
      createIntent.current ??= example
        ? {
            exampleCreateRequestVersion: 1,
            operationId: crypto.randomUUID(),
            name,
            exampleId: 'equipment-maintenance',
            inputDigest: '52952b637b02ba283d47a9e0c34a1691c1d850b94bb9b366a9863a55507c435e',
          }
        : {
            requestVersion: 1,
            operationId: crypto.randomUUID(),
            name,
            initialization: { kind: 'blank' },
          }
      setProjectName(createIntent.current.name)
      setHasCreateIntent(true)
      const created = await ('exampleCreateRequestVersion' in createIntent.current
        ? bridge.createExampleProject(createIntent.current)
        : bridge.createBlankProject(createIntent.current))
      if (!created.ok) {
        setProjectError(created.error)
        setProjectNotice('创建结果尚未确认；再次核对将使用同一次请求。')
        return
      }
      createIntent.current = undefined
      setHasCreateIntent(false)
      createdProjectId = created.data.projectId
      setProjectName('')
      selectionTarget.current = { projectId: created.data.projectId }
      const opened = await bridge.openProject({ projectId: created.data.projectId })
      if (opened.ok) setProjectNotice('项目已创建并打开。已提交的更改将保存在本机。')
      else {
        setProjectNotice('项目已创建，但打开失败。可刷新项目列表后重新打开。')
        setProjectError(opened.error)
      }
      if (!management) {
        const listed = await bridge.getProjectCatalog({ pageSize: 64, cursor: null })
        if (listed.ok) setCatalog(listed.data)
      }
      await management?.refresh()
      if (opened.ok) {
        const tail = (async () => {
          await settleManagementTail(management, created.data.projectId)
          checkpointCtl?.select(created.data.projectId)
          await checkpointCtl?.refreshWhenIdle()
          await learningCtl?.selectAndRefresh(created.data.projectId)
          if (options?.startAttemptTaskId) {
            learningCtl?.focusTask(options.startAttemptTaskId)
            await learningCtl?.restartAttempt()
          }
        })()
        admissionTail.current = tail
        await tail
        if (options?.initialWorkspace && selectedModule.current !== options.initialWorkspace) {
          selectedModule.current = options.initialWorkspace
          setWorkspaceModule(options.initialWorkspace)
          agentContextStore.setModule(toAgentModule(options.initialWorkspace))
        }
        await restore()
        if (options?.enterWorkspace || options?.initialWorkspace) {
          hasAutoEnteredWorkspace.current = true
          setPrimaryView('workspace')
        }
        admissionTail.current = undefined
        libraryBusy.current = false
        selectionTarget.current = undefined
        if (selectedModule.current === 'ontology') {
          flushSync(() => {
            activateWorkspace()
          })
          await ontologyOwner.current?.session.whenInitialReadSettled()
        }
        openedProjectId = created.data.projectId
      }
    } catch {
      setProjectError(safeError(undefined))
      setProjectNotice(
        createdProjectId
          ? '项目已创建，打开结果尚未确认。可刷新项目列表后重新打开。'
          : '创建结果尚未确认，请核对原请求或项目列表。',
      )
    } finally {
      admissionTail.current = undefined
      libraryBusy.current = false
      selectionTarget.current = undefined
      setProjectBusy(false)
      activateWorkspace()
    }
    return openedProjectId
  }

  const aggregateWorkspace = useCallback(() => {
    const queries = [...queryControllers.current.values()]
    const ontology = ontologyOwner.current?.session.getSnapshot()
    const dirtyEditor =
      connectedStatus.current.dirty || queries.some((controller) => controller.getSnapshot().dirty)
    return {
      dirty: ontologyDirty.current || dirtyEditor,
      unresolved:
        connectedStatus.current.unresolved ||
        qualityPendingRef.current ||
        fixtureBusyRef.current ||
        !!createIntent.current ||
        libraryBusy.current ||
        uncertain.current ||
        !!management?.unresolved ||
        !!checkpointCtl?.unresolved ||
        !!learningCtl?.unresolved ||
        queries.some(
          (controller) => controller.hasUnresolvedWrite || controller.getSnapshot().busy,
        ) ||
        ontologyOperations.hasUnresolved ||
        (!!ontology && ['reading', 'preparing', 'submitting', 'unknown'].includes(ontology.phase)),
    }
  }, [management, checkpointCtl, learningCtl])

  const reportWorkspace = useCallback((): LibraryWorkspaceReport => {
    documentNonce.current ??= crypto.randomUUID()
    return {
      documentNonce: documentNonce.current,
      generation: ++workspaceGeneration.current,
      ...aggregateWorkspace(),
    }
  }, [aggregateWorkspace])

  useEffect(() => {
    const notify = () => {
      const state = aggregateWorkspace()
      setWorkspaceStatus((old) =>
        old.dirty === state.dirty && old.unresolved === state.unresolved ? old : state,
      )
      if (window.ontolearn?.reportLibraryWorkspace && !frozen.current)
        void window.ontolearn.reportLibraryWorkspace(reportWorkspace()).catch(() => {})
    }
    workspaceNotify.current = notify
    const release = ontologyOperations.subscribe(notify)
    notify()
    return () => {
      release()
      workspaceNotify.current = () => {}
    }
  }, [
    aggregateWorkspace,
    reportWorkspace,
    hasCreateIntent,
    projectBusy,
    connection,
    ontologyContext,
  ])

  const onConnectedStatus = useCallback((status: WorkspaceStatus) => {
    connectedStatus.current = status
    setConnectedUnresolved(status.unresolved)
    workspaceNotify.current()
  }, [])

  const onQualityPending = useCallback((pending: boolean) => {
    qualityPendingRef.current = pending
    setQualityPending(pending)
    workspaceNotify.current()
  }, [])

  const onOntologyDirty = useCallback((dirty: boolean) => {
    ontologyDirty.current = dirty
    workspaceNotify.current()
  }, [])

  const freezeWorkspace = useCallback((value: boolean) => {
    frozen.current = value
    setWorkspaceFrozen(value)
  }, [])

  useEffect(() => {
    let active = true
    const releases: Array<() => void> = []
    if (management) {
      releases.push(
        management.subscribe(() => {
          setManagementState(management.getSnapshot())
          workspaceNotify.current()
        }),
      )
    }
    if (checkpointCtl) {
      releases.push(
        checkpointCtl.subscribe(() => {
          setCheckpointState(checkpointCtl.getSnapshot())
          workspaceNotify.current()
        }),
      )
    }
    if (learningCtl) {
      releases.push(
        learningCtl.subscribe(() => {
          setLearningState(learningCtl.getSnapshot())
          workspaceNotify.current()
        }),
      )
    }
    management?.setAppliedHandler((receipt) => {
      if (receipt.kind === 'trash' && current.current?.project?.projectId === receipt.projectId) {
        retireOntology()
        disconnectQuery()
        readyWorkspace.current = undefined
        current.current = undefined
        setTasks(undefined)
        management?.select(undefined)
        checkpointCtl?.select(undefined)
        setCheckpointsDrawerOpen(false)
        setPrimaryView('projects')
      }
      workspaceNotify.current()
    })
    checkpointCtl?.setAppliedHandler((applyResult) => {
      workspaceNotify.current()
      setCheckpointApplied((previous) => ({
        projectId: applyResult.projectId,
        nonce: (previous?.nonce ?? 0) + 1,
      }))
    })
    bootActive.current = true
    boot.current ??= (async () => {
      await management?.initialize()
      if (!bootActive.current) return
      await checkpointCtl?.initialize()
    })().catch(() => {})
    void boot.current.then(() => {
      if (!active) return
      if (management) setManagementState(management.getSnapshot())
      if (checkpointCtl) setCheckpointState(checkpointCtl.getSnapshot())
      setCheckpointBooted(true)
    })
    return () => {
      active = false
      bootActive.current = false
      for (const release of releases) release()
    }
  }, [
    management,
    checkpointCtl,
    learningCtl,
    retireOntology,
    disconnectQuery,
    setCheckpointsDrawerOpen,
    setPrimaryView,
  ])

  useEffect(() => {
    if (!tasks?.project?.projectId) {
      checkpointCtl?.select(undefined)
      learningCtl?.select(undefined)
      queueMicrotask(() => {
        if (!current.current?.project?.projectId) setQueryDomainSnapshot(undefined)
      })
    }
  }, [checkpointCtl, learningCtl, tasks?.project?.projectId])

  useEffect(() => {
    if (!queryController) return
    return queryController.subscribe(() => {
      const read = queryController.getSnapshot().read
      if (!read) return
      setQueryDomainSnapshot((old) =>
        old &&
        old.projectId === read.projectId &&
        old.snapshotId === read.inputSnapshotId &&
        old.revision === read.domain.projectRevision
          ? old
          : {
              projectId: read.projectId,
              snapshotId: read.inputSnapshotId,
              revision: read.domain.projectRevision,
            },
      )
    })
  }, [queryController])

  useEffect(() => {
    if (!checkpointApplied) return
    const pending = checkpointApplied
    queueMicrotask(() => {
      void openProject(pending.projectId)
    })
  }, [checkpointApplied]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true
    const progressBuffer = pendingProgress.current
    const stop = window.ontolearn?.onTaskUpdate((update) => {
      if (documentLeaving.current || !live || update.generation < latestGeneration.current) return
      const view = current.current
      if (update.kind === 'connection') {
        if (
          view &&
          update.generation === view.generation &&
          view.project?.projectId !== update.projectId
        )
          return
        retireOntology()
        disconnectQuery()
        readyWorkspace.current = undefined
        latestGeneration.current = update.generation
        connectionEpoch.current++
        uncertain.current = true
        progressBuffer.clear()
        if (view?.project?.projectId === update.projectId)
          updateTasks({ ...view, generation: update.generation })
        else {
          current.current = undefined
          setTasks(undefined)
        }
        setConnection(update)
        setResult({ ok: false, error: update.error })
        setTaskError(undefined)
        setProgress({})
        setSummaries({})
        return
      }
      if (update.kind === 'restored') {
        void applyRestored(update.view)
        return
      }
      if (update.progress) progressBuffer.remember(update)
      if (
        uncertain.current ||
        !view ||
        update.generation !== view.generation ||
        update.job.projectId !== view.project?.projectId
      )
        return
      const old = view.jobs.find((job) => job.jobId === update.job.jobId)
      if (!old || update.job.stateVersion < old.stateVersion) return
      if (update.progress && update.job.stateVersion === old.stateVersion) {
        setProgress((previous) => ({ ...previous, [old.jobId]: update.progress! }))
        return
      }
      if (update.job.stateVersion === old.stateVersion) return
      progressBuffer.forget(old.jobId)
      setProgress((previous) => {
        const next = { ...previous }
        delete next[old.jobId]
        return next
      })
      updateTasks({
        ...view,
        jobs: view.jobs.map((job) => (job.jobId === update.job.jobId ? update.job : job)),
      })
    })
    const initialSerial = contextSerial.current
    void window.ontolearn
      ?.restoreTasks()
      .then((response) => {
        if (documentLeaving.current || !live || initialSerial !== contextSerial.current) return
        if (response.ok) void applyRestored(response.data)
        else if (!current.current) setTaskError(response.error)
      })
      .catch(() => {})
    return () => {
      live = false
      stop?.()
      progressBuffer.clear()
      for (const job of current.current?.jobs ?? [])
        void window.ontolearn?.unsubscribeJob(job.jobId, current.current!.generation)
    }
  }, [applyRestored, updateTasks, retireOntology, disconnectQuery])

  useEffect(() => {
    const pageLeaving = () => {
      documentLeaving.current = true
      management?.close()
      checkpointCtl?.close()
      learningCtl?.close()
      retireOntology()
      disconnectQuery()
      readyWorkspace.current = undefined
    }
    window.addEventListener('pagehide', pageLeaving)
    return () => {
      window.removeEventListener('pagehide', pageLeaving)
      ontologyOwner.current?.session.dispose()
    }
  }, [management, checkpointCtl, learningCtl, retireOntology, disconnectQuery])

  async function loadSummary(job: import('@ontolearn/contracts').JobView) {
    const bridge = window.ontolearn
    if (!bridge || !job.resultRef) return
    const generation = current.current?.generation
    const metadata = await bridge.getResult(job.resultRef.resultId)
    if (current.current?.generation !== generation) return
    if (!metadata.ok) {
      setTaskError(metadata.error)
      return
    }
    const page = await bridge.getResultPage({
      resultId: job.resultRef.resultId,
      pageSize: 20,
      cursor: null,
    })
    if (current.current?.generation !== generation) return
    if (!page.ok) {
      setTaskError(page.error)
      return
    }
    const label =
      metadata.data.state === 'stale'
        ? '结果已过期；显示原输入的历史计算。'
        : metadata.data.state === 'historical'
          ? '历史结果；不代表当前项目状态。'
          : '当前结果。'
    setSummaries((old) => ({ ...old, [job.jobId]: `${label}${resultSummary(page.data, job)}` }))
  }

  const [checking, setChecking] = useState(false)
  async function checkEngine() {
    const generation = latestGeneration.current
    const epoch = connectionEpoch.current
    const acceptsReply = () =>
      generation === latestGeneration.current && epoch === connectionEpoch.current
    setChecking(true)
    try {
      const response = window.ontolearn
        ? await window.ontolearn.getEngineHealth()
        : {
            ok: false as const,
            error: safeError({
              code: 'ENGINE_EXITED',
              messageKey: 'engine.exited',
              params: {},
              retryable: true,
            }),
          }
      if (acceptsReply()) setResult(response)
    } catch {
      if (acceptsReply()) setResult({ ok: false, error: safeError(undefined) })
    } finally {
      setChecking(false)
    }
  }

  const learningTasks = learningState?.learning?.tasks
  const learningBlocked = Boolean(learningState?.busy)
  const activeProjectId = tasks?.project?.projectId
  const currentDomainSnapshotId = pickLatestDomainSnapshotId(activeProjectId, [
    tasks?.project
      ? {
          projectId: tasks.project.projectId,
          snapshotId: tasks.project.inputSnapshotId,
          revision: tasks.project.projectRevision,
        }
      : undefined,
    sessionDomainSnapshot,
    queryDomainSnapshot,
    qualityDomainSnapshot,
    learningState?.learning
      ? {
          projectId: learningState.learning.projectId,
          snapshotId: learningState.learning.domainSnapshotRef,
          revision: learningState.learning.domainRevision,
        }
      : undefined,
  ])
  const activeFixture =
    fixtureProposal?.diff.preview.projectId === activeProjectId &&
    fixtureProposal?.generation === tasks?.generation
      ? fixtureProposal
      : undefined
  const activeLocation =
    qualityLocation?.projectId === activeProjectId &&
    qualityLocation?.generation === tasks?.generation
      ? qualityLocation
      : undefined
  const operationBusy = projectBusy || qualityPending || fixtureBusy
  const projectControlsBusy = operationBusy || connectedUnresolved || Boolean(activeFixture)
  const ontologySessionBusy = Boolean(
    ontologyContext &&
    ['reading', 'preparing', 'submitting', 'unknown'].includes(
      ontologyContext.session.getSnapshot().phase,
    ),
  )
  const learningDisabled =
    operationBusy ||
    connectedUnresolved ||
    ontologySessionBusy ||
    workspaceFrozen ||
    managementBlocked ||
    checkpointBlocked ||
    learningBlocked ||
    Boolean(connection)

  const activeProject = tasks?.project
  const connectedContext =
    activeProject && tasks
      ? {
          projectId: activeProject.projectId,
          revision: activeProject.projectRevision,
          inputSnapshotId: activeProject.inputSnapshotId,
          disabled:
            workspaceFrozen ||
            managementBlocked ||
            checkpointBlocked ||
            fixtureBusy ||
            Boolean(activeFixture),
        }
      : undefined

  function locateQualityFinding(targets: QualityFindingDTO['targets'], finding: QualityFindingDTO) {
    if (!activeProjectId || !tasks || learningDisabled || activeFixture) return
    const module = targets.subject ? 'ontology' : 'quality'
    setQualityLocation({
      projectId: activeProjectId,
      generation: tasks.generation,
      module,
      finding,
    })
    selectWorkspace(module)
  }

  function reportFixtureStatus(taskId: LearningFixtureTaskId, text: string) {
    setFixtureStatus({
      projectId: readyWorkspace.current?.project?.projectId ?? activeProjectId,
      taskId,
      text,
    })
  }

  async function runFixtureAction(taskId: LearningFixtureTaskId, work: () => Promise<void>) {
    if (fixtureBusyRef.current || learningDisabled) return
    fixtureBusyRef.current = true
    setFixtureBusy(true)
    setFixtureStatus(undefined)
    workspaceNotify.current()
    try {
      await work()
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'UNKNOWN'
      reportFixtureStatus(
        taskId,
        message === 'LEARNING_FIXTURE_REQUIRES_G_BASE'
          ? '请从设备运维示例打开 G-base，再载入本关初始数据。'
          : `本关初始数据操作未完成（${message}）。`,
      )
    } finally {
      fixtureBusyRef.current = false
      setFixtureBusy(false)
      workspaceNotify.current()
    }
  }

  function requireFixtureContext(
    projectId: string,
    generation: number,
    allowSuccessorGeneration = false,
    expectedEpoch = connectionEpoch.current,
  ) {
    const view = readyWorkspace.current
    const generationMatches = allowSuccessorGeneration
      ? view?.generation !== undefined && view.generation >= generation
      : view?.generation === generation
    if (
      documentLeaving.current ||
      uncertain.current ||
      frozen.current ||
      management?.unresolved ||
      checkpointCtl?.unresolved ||
      !generationMatches ||
      connectionEpoch.current !== expectedEpoch ||
      view?.project?.projectId !== projectId ||
      current.current?.project?.projectId !== projectId
    )
      throw new Error('PERMISSION_DENIED')
  }

  function loadTaskFixture(taskId: LearningFixtureTaskId) {
    const bridge = window.ontolearn
    if (!bridge || !activeProjectId || activeFixture) return
    if (workspaceStatus.dirty || workspaceStatus.unresolved) {
      reportFixtureStatus(taskId, '请先处理当前工作区未保存或未结算的编辑。')
      return
    }
    void runFixtureAction(taskId, async () => {
      let projectId = activeProjectId
      if (taskId !== 'quality') {
        const opened = await createProject(false, {
          name: taskId === 'transfer-repair' ? '迁移练习 · 设备质量修复' : '迁移练习 · 设备分类',
          initialWorkspace: 'quality',
          startAttemptTaskId: taskId,
        })
        if (!opened) throw new Error('PROJECT_NOT_OPEN')
        projectId = opened
      } else {
        retireOntology()
        disconnectQuery()
        selectedModule.current = 'quality'
        setWorkspaceModule('quality')
        agentContextStore.setModule(toAgentModule('quality'))
        setPrimaryView('workspace')
      }
      const view = readyWorkspace.current
      if (!view || view.project?.projectId !== projectId) throw new Error('PROJECT_NOT_OPEN')
      const generation = view.generation
      const diff = await prepareLearningTaskFixture(bridge, projectId, taskId, () =>
        requireFixtureContext(projectId, generation),
      )
      if (diff) setFixtureProposal({ taskId, generation, diff, operationId: crypto.randomUUID() })
      else reportFixtureStatus(taskId, '本关初始数据已载入。')
    })
  }

  function commitTaskFixture(proposal: FixtureProposal) {
    const epoch = connectionEpoch.current
    const bridge = window.ontolearn
    if (!bridge) return
    void runFixtureAction(proposal.taskId, async () => {
      const projectId = proposal.diff.preview.projectId
      const requireCurrent = () =>
        requireFixtureContext(projectId, proposal.generation, false, epoch)
      const requirePostCommitCurrent = () =>
        requireFixtureContext(projectId, proposal.generation, true, epoch)
      const job = await commitLearningTaskFixture(
        bridge,
        proposal.diff,
        proposal.operationId,
        requireCurrent,
      )
      requirePostCommitCurrent()
      setFixtureProposal(undefined)
      if (job.state !== 'succeeded') throw new Error(job.error?.code ?? job.state)
      const read = await bridge.readProject({ editor: 'quality' })
      requirePostCommitCurrent()
      if (!read.ok) throw new Error(read.error.code)
      if (read.data.projectId !== projectId) throw new Error('PERMISSION_DENIED')
      setQualityDomainSnapshot({
        projectId,
        snapshotId: read.data.inputSnapshotId,
        revision: read.data.domain.projectRevision,
      })
      await learningCtl?.selectAndRefresh(projectId)
      requirePostCommitCurrent()
      reportFixtureStatus(proposal.taskId, '本关初始数据已载入。')
    })
  }

  function openMentorForTask(taskId?: string) {
    if (taskId) learningCtl?.focusTask(taskId)
    setActiveRailTab('mentor')
    setRailOpen(true)
    if (readyWorkspace.current?.project) {
      if (taskId) selectWorkspace(workspaceForLearningTask(taskId))
      else setPrimaryView('workspace')
    }
  }

  async function refreshAfterAgentCommit() {
    await restore()
  }

  function continueLearningTask() {
    const snapshot = learningCtl?.getSnapshot()
    const states = snapshot?.learning?.tasks
    const next =
      states &&
      offlineCourse.tasks.find(
        (course) => !states.find((state) => state.taskId === course.id)?.operationComplete,
      )
    openMentorForTask(next?.id ?? snapshot?.learning?.courseMeta.firstTask)
  }

  function startLearningExample() {
    learningCtl?.focusTask('business-ontology')
    setActiveRailTab('mentor')
    setRailOpen(true)
    void createProject(true, { initialWorkspace: 'ontology', enterWorkspace: true })
  }

  function resetLearningGBase(taskId: string) {
    if (learningDisabled || learningCtl?.unresolved) return
    if (workspaceStatus.dirty || workspaceStatus.unresolved) {
      setProjectNotice('当前工作区仍有未保存或未结算的编辑；请先保存或放弃后再独立还原 G-base。')
      return
    }
    learningCtl?.focusTask(taskId)
    setActiveRailTab('mentor')
    setRailOpen(true)
    void createProject(true, {
      initialWorkspace: workspaceForLearningTask(taskId),
      startAttemptTaskId: taskId,
      enterWorkspace: true,
    })
  }

  const completedTaskCount = offlineCourse.tasks.filter(
    (task) => learningTasks?.find((item) => item.taskId === task.id)?.operationComplete,
  ).length
  const transferSuccessCount = offlineCourse.tasks.filter(
    (task) =>
      task.transfer &&
      learningTasks?.find((item) => item.taskId === task.id)?.independentTransferSuccess,
  ).length
  const workspaceControlsDisabled =
    projectControlsBusy || Boolean(connection) || workspaceFrozen || managementBlocked

  return {
    showIntroduction,
    setShowIntroduction,
    workspaceFrozen,
    workspaceStatus,
    management,
    managementState,
    managementBlocked,
    checkpointCtl,
    checkpointState,
    checkpointBlocked,
    learningCtl,
    learningState,
    learningTasks,
    learningBlocked,
    learningDisabled,
    qualityScopes,
    setQualityScopes,
    activeLocation,
    setQualityLocation,
    setQualityDomainSnapshot,
    fixtureBusy,
    activeFixture,
    setFixtureProposal,
    fixtureStatus,
    catalog,
    setCatalog,
    projectName,
    setProjectName,
    projectBusy,
    projectNotice,
    setProjectNotice,
    projectError,
    hasCreateIntent,
    queryController,
    ontologyContext,
    result,
    tasks,
    progress,
    taskError,
    summaries,
    setSummaries,
    setTaskError,
    connection,
    checking,
    checkEngine,
    restore,
    listProjects,
    openProject,
    createProject,
    selectWorkspace,
    selectCourseStep,
    loadSummary,
    activeProjectId,
    currentDomainSnapshotId,
    projectControlsBusy,
    connectedContext,
    locateQualityFinding,
    loadTaskFixture,
    commitTaskFixture,
    openMentorForTask,
    refreshAfterAgentCommit,
    continueLearningTask,
    startLearningExample,
    resetLearningGBase,
    completedTaskCount,
    transferSuccessCount,
    workspaceControlsDisabled,
    onConnectedStatus,
    onQualityPending,
    onOntologyDirty,
    freezeWorkspace,
    reportWorkspace,
    hasProjectReadyForDraft: () => Boolean(readyWorkspace.current?.project),
  }
}

export type ProjectLifecycleState = ReturnType<typeof useProjectLifecycle>
