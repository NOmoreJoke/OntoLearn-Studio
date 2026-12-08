import { useAssistantBridge } from './hooks/useAssistantBridge'
import { useProjectLifecycle } from './hooks/useProjectLifecycle'
import { useWorkspaceRouting } from './hooks/useWorkspaceRouting'
import { ErrorDetails, PortalViews } from './shell/PortalViews'
import { SidebarNav } from './shell/SidebarNav'
import { WorkspaceViewport } from './shell/WorkspaceViewport'
import './shell/shell.css'

// Pure cross-workspace snapshot selection, re-exported for direct unit tests.
export {
  pickLatestDomainSnapshotId,
  type DomainSnapshotCandidate,
} from './learning/domain-snapshot'

export function App() {
  const routing = useWorkspaceRouting()
  let clearArtifacts = () => {}
  const lifecycle = useProjectLifecycle({
    routing,
    clearAssistantArtifacts: () => clearArtifacts(),
  })
  const assistant = useAssistantBridge({
    tasks: lifecycle.tasks,
    workspaceModule: routing.workspaceModule,
    learningCtl: lifecycle.learningCtl,
    learningState: lifecycle.learningState,
    setActiveRailTab: routing.setActiveRailTab,
    setRailOpen: routing.setRailOpen,
    setProjectNotice: lifecycle.setProjectNotice,
  })
  clearArtifacts = assistant.clearAssistantArtifacts

  const { primaryView, setPrimaryView, mobileNavOpen, setMobileNavOpen, workspaceModule } = routing
  const {
    managementState,
    learningState,
    learningTasks,
    learningDisabled,
    activeFixture,
    currentDomainSnapshotId,
    workspaceControlsDisabled,
    result,
    tasks,
    taskError,
    connection,
    restore,
    selectCourseStep,
  } = lifecycle

  return (
    <div
      className="app-shell"
      data-workspace-mode={managementState?.selected?.metadata.mode ?? 'guided'}
      data-primary-view={primaryView}
    >
      <SidebarNav
        primaryView={primaryView}
        hasProject={Boolean(tasks?.project)}
        workspaceModule={workspaceModule}
        focusedTaskId={learningState?.focusedTaskId}
        workspaceControlsDisabled={workspaceControlsDisabled}
        qualityStepDisabled={learningDisabled || Boolean(activeFixture)}
        learningTasks={learningTasks}
        currentDomainSnapshotId={currentDomainSnapshotId}
        learningSnapshotRef={learningState?.learning?.domainSnapshotRef}
        engineHealth={result}
        connectionOffline={Boolean(connection)}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        onSelectPrimaryView={(view) => setPrimaryView(view)}
        onSelectStep={(step) => selectCourseStep(step)}
      />
      <main id="overview">
        <PortalViews
          routing={routing}
          lifecycle={lifecycle}
          studyChat={assistant.studyChat}
          onAgentModelChanged={assistant.bumpModelSyncVersion}
        />
        <WorkspaceViewport routing={routing} lifecycle={lifecycle} assistant={assistant} />
        {connection && (
          <section role="status" aria-label="引擎连接状态">
            <h2>
              {connection.state === 'offline'
                ? '引擎连接已离线；任务状态待对账'
                : '引擎连接中断；正在对账'}
            </h2>
            <p>任务卡片仅显示最后记录，当前状态尚未确认。不会重发写任务。</p>
            <p>已尝试 {connection.attempt}/3 次只读恢复。</p>
            <ErrorDetails error={connection.error} context="task" />
            <button onClick={() => void restore()} disabled={connection.state === 'reconnecting'}>
              重新连接并对账
            </button>
          </section>
        )}
        {taskError && !connection && <ErrorDetails error={taskError} context="task" />}
        <footer>
          需求基准 PRD V0.6
          <span>本地工作台全模块已集成；实验与验收边界以当前项目版本与真实检查记录为准。</span>
        </footer>
      </main>
    </div>
  )
}
