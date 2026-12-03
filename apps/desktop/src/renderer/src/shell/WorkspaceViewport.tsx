import { flushSync } from 'react-dom'
import { QueryWorkspacePage } from '../query'
import { OntologyMainlinePage } from '../ontology/OntologyMainlinePage'
import { ImportExportPanel } from '../ontology/import-export-panel'
import { DraftDiffPreview } from '../ontology/draft-diff-preview'
import { agentContextStore } from '../agent/agent-context-store'
import { scrollToProjectCheckpoints } from '../learning/MentorPanel'
import { StageQuadrantPill } from '../learning/StageQuadrantPill'
import { TaskPrimerCard } from '../learning/TaskPrimerCard'
import { QualityWorkspace } from '../quality/QualityWorkspace'
import { MappingWorkspace } from '../mapping/MappingWorkspace'
import { ConnectedBehaviorWorkspace } from '../behavior/ConnectedBehaviorWorkspace'
import { ConnectedScenarioWorkspace } from '../scenario/ConnectedScenarioWorkspace'
import { TransferWorkspace } from '../transfer/TransferWorkspace'
import type { ProjectLifecycleState } from '../hooks/useProjectLifecycle'
import type { WorkspaceRoutingState } from '../hooks/useWorkspaceRouting'
import type { useAssistantBridge } from '../hooks/useAssistantBridge'
import { TopContextBar } from './TopContextBar'
import { WorkspaceDrawers } from './WorkspaceDrawers'
import { UnifiedAssistantRail } from './UnifiedAssistantRail'
import { ErrorDetails } from './PortalViews'
import type { ConnectedModule, WorkspaceModule } from './shell-routing'

const connectedModules = {
  mapping: { label: '数据映射', title: '当前项目数据映射' },
  behavior: { label: '行为定义', title: '当前项目行为定义' },
  scenario: { label: '情景推演', title: '当前项目情景推演' },
  transfer: { label: '导出与迁移', title: '当前项目导出与迁移' },
} as const

function isConnectedModule(module: WorkspaceModule): module is ConnectedModule {
  return Object.hasOwn(connectedModules, module)
}

export function WorkspaceViewport({
  routing,
  lifecycle,
  assistant,
}: {
  routing: WorkspaceRoutingState
  lifecycle: ProjectLifecycleState
  assistant: ReturnType<typeof useAssistantBridge>
}) {
  const {
    primaryView,
    setPrimaryView,
    railOpen,
    setRailOpen,
    activeRailTab,
    setActiveRailTab,
    checkpointsDrawerOpen,
    setCheckpointsDrawerOpen,
    jobsDrawerOpen,
    setJobsDrawerOpen,
    setMobileNavOpen,
    setActiveConceptLab,
    foundationDraftTriples,
    setFoundationDraftTriples,
    workspaceModule,
  } = routing

  const {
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
    setCatalog,
    projectBusy,
    projectNotice,
    setProjectNotice,
    queryController,
    ontologyContext,
    tasks,
    progress,
    summaries,
    setSummaries,
    setTaskError,
    connection,
    restore,
    selectWorkspace,
    loadSummary,
    activeProjectId,
    currentDomainSnapshotId,
    projectControlsBusy,
    connectedContext,
    locateQualityFinding,
    loadTaskFixture,
    commitTaskFixture,
    refreshAfterAgentCommit,
    resetLearningGBase,
    onConnectedStatus,
    onQualityPending,
    onOntologyDirty,
  } = lifecycle

  if (!tasks?.project) {
    return null
  }

  const connectedBridge = window.ontolearn

  function locationBanner(module: WorkspaceModule) {
    if (activeLocation?.module !== module) return null
    const { targets, sourceShape } = activeLocation.finding
    return (
      <aside className="quality-location" data-testid="quality-locate-target" role="status">
        <strong>验证问题定位</strong>
        <dl>
          {targets.subject && (
            <>
              <dt>主体</dt>
              <dd>{targets.subject}</dd>
            </>
          )}
          {targets.predicate && (
            <>
              <dt>属性</dt>
              <dd>{targets.predicate}</dd>
            </>
          )}
          {targets.object && (
            <>
              <dt>对象</dt>
              <dd>{targets.object}</dd>
            </>
          )}
          {sourceShape && (
            <>
              <dt>约束形状</dt>
              <dd>{sourceShape}</dd>
            </>
          )}
        </dl>
        <button type="button" onClick={() => setQualityLocation(undefined)}>
          关闭定位
        </button>
      </aside>
    )
  }

  return (
    <div className="workspace-shell" hidden={primaryView !== 'workspace'}>
      <TopContextBar
        visible={primaryView === 'workspace'}
        projectName={managementState?.selected?.metadata.name ?? undefined}
        projectRevision={tasks.project.projectRevision}
        projectBusy={projectBusy}
        projectNotice={projectNotice}
        workspaceModule={workspaceModule}
        focusedTaskId={learningState?.focusedTaskId}
        workspaceMode={managementState?.selected?.metadata.mode ?? 'guided'}
        railOpen={railOpen}
        checkpointsDrawerOpen={checkpointsDrawerOpen}
        jobsDrawerOpen={jobsDrawerOpen}
        jobCount={tasks.jobs.length}
        onOpenMobileNav={() => setMobileNavOpen(true)}
        onBackToProjects={() => setPrimaryView('projects')}
        onToggleCheckpointsDrawer={() => setCheckpointsDrawerOpen((old) => !old)}
        onToggleJobsDrawer={() => setJobsDrawerOpen((old) => !old)}
        onToggleRail={() => setRailOpen((old) => !old)}
      />
      <WorkspaceDrawers
        visible={primaryView === 'workspace'}
        checkpointsOpen={checkpointsDrawerOpen}
        jobsOpen={jobsDrawerOpen}
        hasRecovery={Boolean(checkpointState && checkpointState.recovery.length > 0)}
        checkpointCtl={checkpointCtl}
        checkpointsDisabled={
          projectControlsBusy ||
          workspaceFrozen ||
          Boolean(connection) ||
          managementBlocked ||
          checkpointBlocked ||
          learningBlocked
        }
        destructiveBlocked={workspaceStatus.dirty || workspaceStatus.unresolved}
        projectId={tasks.project.projectId}
        inputSnapshotId={tasks.project.inputSnapshotId}
        jobs={tasks.jobs}
        progress={progress}
        summaries={summaries}
        connectionOffline={Boolean(connection)}
        controlsBusy={projectControlsBusy}
        onCloseCheckpoints={() => setCheckpointsDrawerOpen(false)}
        onCloseJobs={() => setJobsDrawerOpen(false)}
        onRestoreTasks={() => void restore()}
        onCancelJob={(jobId) => {
          void window.ontolearn?.cancelJob(jobId).then((response) => {
            if (!response.ok) setTaskError(response.error)
            else void restore()
          })
        }}
        onInspectOperation={(job) => {
          void window.ontolearn?.getOperation(job.operationId).then((response) => {
            if (!response.ok) setTaskError(response.error)
            else
              setSummaries((old) => ({
                ...old,
                [job.jobId]: response.data
                  ? `已提交 · 项目版本 ${Number(response.data.projectRevision)}`
                  : '未查到完整操作提交点；已提交轮次以任务持久记录为准。',
              }))
          })
        }}
        onLoadSummary={(job) => void loadSummary(job)}
        renderJobError={(job) =>
          job.error ? <ErrorDetails error={job.error} context="task" /> : null
        }
      />
      <p className="guided-help">
        先编辑业务定义或查询，再查看完整差异并确认。项目设置不会改变领域结果；未提交表单需另外保存。
      </p>
      {workspaceFrozen && <p role="status">项目库切换确认期间，编辑与新操作已暂停。</p>}
      <div
        className="workspace-split"
        data-mentor-open={railOpen && !!tasks?.project ? 'true' : 'false'}
      >
        <div className="workspace-split-columns">
          <div className="workspace-main-column">
            <StageQuadrantPill
              workspaceModule={workspaceModule}
              focusedTaskId={learningState?.focusedTaskId}
              onOpenLab={(labId) => {
                setActiveConceptLab(labId)
                setPrimaryView('foundation')
              }}
            />
            <TaskPrimerCard
              workspaceModule={workspaceModule}
              controller={learningCtl}
              disabled={learningDisabled || Boolean(activeFixture)}
            />
            <fieldset className="workspace-freeze" disabled={workspaceFrozen || managementBlocked}>
              {workspaceModule === 'query' &&
                queryController &&
                tasks?.project?.projectId === queryController.projectId &&
                !connection && (
                  <section id="query-workspace" aria-label="当前项目查询">
                    <QueryWorkspacePage
                      controller={queryController}
                      modelDraft={assistant.agentQueryDraft}
                    />
                  </section>
                )}
              {workspaceModule === 'ontology' &&
                ontologyContext &&
                tasks?.project?.projectId === ontologyContext.projectId &&
                tasks.generation === ontologyContext.generation &&
                !connection && (
                  <section
                    id="ontology-workspace"
                    aria-label="当前项目本体"
                    data-foundation-draft-count={foundationDraftTriples.length}
                  >
                    {locationBanner('ontology')}
                    <OntologyMainlinePage
                      session={ontologyContext.session}
                      contextKey={ontologyContext.contextKey}
                      foundationDraftTriples={foundationDraftTriples}
                      onConsumeFoundationDraft={() => setFoundationDraftTriples([])}
                      onDirtyChange={onOntologyDirty}
                      onSelectedObjectChange={(ids) => agentContextStore.setSelectedObjectIds(ids)}
                      extras={
                        <>
                          <ImportExportPanel
                            key={`${tasks.project?.projectId ?? ''}:${tasks.project?.projectRevision ?? ''}`}
                            projectId={tasks.project?.projectId ?? null}
                            projectRevision={tasks.project?.projectRevision ?? null}
                            onImported={() => void refreshAfterAgentCommit()}
                            onError={(message) => setProjectNotice(message)}
                          />
                          <DraftDiffPreview
                            key={`${tasks.project?.projectId ?? ''}:${tasks.generation}:${assistant.agentDraftPlan?.operationId ?? ''}`}
                            plan={assistant.agentDraftPlan}
                            projectId={tasks.project?.projectId ?? null}
                            label="Agent 本体草稿"
                            onCommitted={() => void refreshAfterAgentCommit()}
                            onError={(message) => setProjectNotice(message)}
                          />
                        </>
                      }
                    />
                  </section>
                )}
              {workspaceModule === 'quality' &&
                tasks?.project &&
                window.ontolearn?.getProjectQualityState &&
                !connection &&
                !projectBusy && (
                  <section id="quality-workspace" aria-label="当前项目质量与推导">
                    {locationBanner('quality')}
                    <QualityWorkspace
                      key={JSON.stringify([
                        tasks.project.projectId,
                        tasks.generation,
                        tasks.project.projectRevision,
                      ])}
                      projectId={tasks.project.projectId}
                      bridge={window.ontolearn}
                      validationScope={qualityScopes[tasks.project.projectId] ?? 'asserted+derived'}
                      onValidationScopeChange={(next) => {
                        const projectId = tasks.project?.projectId
                        if (!projectId) return
                        setQualityScopes((prev) =>
                          prev[projectId] === next ? prev : { ...prev, [projectId]: next },
                        )
                      }}
                      disabled={
                        workspaceFrozen ||
                        managementBlocked ||
                        checkpointBlocked ||
                        fixtureBusy ||
                        Boolean(activeFixture)
                      }
                      onDomainSnapshotUpdated={setQualityDomainSnapshot}
                      onLocateTarget={locateQualityFinding}
                      onPendingChange={onQualityPending}
                    />
                  </section>
                )}
              {isConnectedModule(workspaceModule) &&
                connectedContext &&
                connectedBridge &&
                !connection &&
                !projectBusy && (
                  <section
                    key={JSON.stringify([
                      workspaceModule,
                      connectedContext.projectId,
                      tasks?.generation,
                      connectedContext.revision,
                      connectedContext.inputSnapshotId,
                    ])}
                    id={`${workspaceModule}-workspace`}
                    aria-label={connectedModules[workspaceModule].title}
                  >
                    {workspaceModule === 'mapping' && (
                      <fieldset disabled={connectedContext.disabled}>
                        <MappingWorkspace
                          onStatus={onConnectedStatus}
                          {...connectedContext}
                          bridge={connectedBridge}
                          onCommitted={refreshAfterAgentCommit}
                        />
                      </fieldset>
                    )}
                    {workspaceModule === 'behavior' && (
                      <ConnectedBehaviorWorkspace
                        onStatus={onConnectedStatus}
                        {...connectedContext}
                        bridge={connectedBridge}
                      />
                    )}
                    {workspaceModule === 'scenario' && (
                      <ConnectedScenarioWorkspace
                        onStatus={onConnectedStatus}
                        {...connectedContext}
                        bridge={connectedBridge}
                      />
                    )}
                    {workspaceModule === 'transfer' && (
                      <TransferWorkspace
                        onStatus={onConnectedStatus}
                        {...connectedContext}
                        bridge={connectedBridge}
                        onImported={async () => {
                          if (management) await management.refresh()
                          else {
                            const reply = await connectedBridge.getProjectCatalog({
                              pageSize: 64,
                              cursor: null,
                            })
                            if (reply.ok) setCatalog(reply.data)
                          }
                        }}
                      />
                    )}
                  </section>
                )}
            </fieldset>
          </div>
          <UnifiedAssistantRail
            open={railOpen}
            activeTab={activeRailTab}
            onSelectTab={(tab) => setActiveRailTab(tab)}
            onClose={() => setRailOpen(false)}
            onOpenConceptLab={(labId) => {
              setActiveConceptLab(labId)
              setPrimaryView('foundation')
            }}
            projectId={tasks.project.projectId}
            generation={tasks.generation}
            projectRevision={tasks.project.projectRevision}
            inputSnapshotId={tasks.project.inputSnapshotId}
            learningCtl={learningCtl}
            learningReady={assistant.learningReady}
            learningDisabled={learningDisabled}
            currentDomainSnapshotId={currentDomainSnapshotId}
            onOpenOntologyRepair={() => selectWorkspace('ontology')}
            onOpenQueryWorkspace={() => selectWorkspace('query')}
            onOpenQualityWorkspace={() => selectWorkspace('quality')}
            onOpenCheckpoints={() => {
              flushSync(() => setCheckpointsDrawerOpen(true))
              scrollToProjectCheckpoints()
            }}
            onLoadTaskFixture={loadTaskFixture}
            taskFixture={
              activeFixture
                ? {
                    taskId: activeFixture.taskId,
                    rows: activeFixture.diff.rows,
                    approve: () => commitTaskFixture(activeFixture),
                    discard: () => setFixtureProposal(undefined),
                  }
                : undefined
            }
            taskFixtureStatus={
              fixtureStatus?.projectId === activeProjectId &&
              fixtureStatus?.taskId === learningState?.focusedTaskId
                ? fixtureStatus?.text
                : undefined
            }
            onResetToGBase={resetLearningGBase}
            refreshCheckpoints={() => checkpointCtl?.refreshWhenIdle() ?? Promise.resolve()}
            agentContext={assistant.agentContext}
            modelSyncVersion={assistant.modelSyncVersion}
            onModeChange={(mode) => assistant.onAgentModeChange(mode)}
            onQueryDraft={(draft) =>
              assistant.setAgentQueryArtifact({
                projectId: tasks.project?.projectId ?? '',
                generation: tasks.generation,
                value: draft,
              })
            }
            onDraftPlan={(plan) =>
              assistant.setAgentDraftArtifact({
                projectId: tasks.project?.projectId ?? '',
                generation: tasks.generation,
                value: plan,
              })
            }
            onLocalAction={(action) => assistant.runAgentLocalAction(action)}
            studyChat={assistant.studyChat}
            publicTopicTitle={assistant.publicTopicTitle}
            onOpenSettings={() => setPrimaryView('settings')}
          />
        </div>
      </div>
    </div>
  )
}
