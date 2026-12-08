import type { SafeError } from '@ontolearn/contracts'
import type { StudyChatController } from '../hooks/useStudyChat'
import type { ProjectLifecycleState } from '../hooks/useProjectLifecycle'
import type { WorkspaceRoutingState } from '../hooks/useWorkspaceRouting'
import { explainError } from '../task-presentation'
import { ProjectManagementPanel } from '../project/ProjectManagementPanel'
import { ProjectCheckpointRestorePanel } from '../project/ProjectCheckpointRestorePanel'
import { LibraryLocationPanel } from '../project/LibraryLocationPanel'
import { displayedCheckStatus, mentorAssistanceText } from '../learning/learning-controller'
import { offlineCourse } from '../learning/content'
import { DualTrackRoadmapHeader } from '../learning/DualTrackRoadmapHeader'
import { CrossParadigmGlossary } from '../learning/purple-book/CrossParadigmGlossary'
import { FourQuadrantsOverview } from '../learning/purple-book/FourQuadrantsOverview'
import { QuadrantSelectorWizard } from '../learning/purple-book/QuadrantSelectorWizard'
import { CONCEPT_LABS } from '../learning/purple-book/four-quadrants'
import { FoundationSandboxPage } from '../foundation/FoundationSandboxPage'
import { DeepSeekConfigCard } from '../study-chat/DeepSeekConfigCard'
import { ModelPanel } from '../ModelPanel'

export function ErrorDetails({ error, context }: { error: SafeError; context: 'health' | 'task' }) {
  const text = explainError(error, context)
  return (
    <div className="error-details">
      <p>发生了什么：{text.what}</p>
      <p>为什么发生：{text.why}</p>
      <p>如何修复：{text.fix}</p>
      <p>相关知识：{text.detail}</p>
    </div>
  )
}

export function PortalViews({
  routing,
  lifecycle,
  studyChat,
  onAgentModelChanged,
}: {
  routing: WorkspaceRoutingState
  lifecycle: ProjectLifecycleState
  studyChat: StudyChatController
  onAgentModelChanged: () => void
}) {
  const {
    primaryView,
    setPrimaryView,
    setMobileNavOpen,
    learningPortalStage,
    setLearningPortalStage,
    learningTrack,
    setLearningTrack,
    activeConceptLab,
    setActiveConceptLab,
    activeFoundationStep,
    setActiveFoundationStep,
    setFoundationDraftTriples,
  } = routing

  const {
    showIntroduction,
    setShowIntroduction,
    workspaceFrozen,
    workspaceStatus,
    management,
    managementState,
    managementBlocked,
    checkpointCtl,
    checkpointBlocked,
    learningState,
    learningTasks,
    learningBlocked,
    learningDisabled,
    catalog,
    projectName,
    setProjectName,
    projectBusy,
    projectNotice,
    projectError,
    hasCreateIntent,
    result,
    tasks,
    checking,
    checkEngine,
    listProjects,
    openProject,
    createProject,
    selectWorkspace,
    activeProjectId,
    currentDomainSnapshotId,
    projectControlsBusy,
    continueLearningTask,
    startLearningExample,
    openMentorForTask,
    completedTaskCount,
    transferSuccessCount,
    connection,
    freezeWorkspace,
    reportWorkspace,
    hasProjectReadyForDraft,
  } = lifecycle

  return (
    <>
      {primaryView === 'projects' && (
        <div className="portal-view" data-testid="portal-projects-view">
          <header className="portal-topbar">
            <div className="portal-topbar-left">
              <button
                type="button"
                className="mobile-nav-trigger"
                data-testid="mobile-nav-toggle"
                aria-label="打开导航菜单"
                onClick={() => setMobileNavOpen(true)}
              >
                ☰
              </button>
              <span>工作台 / 我的项目</span>
            </div>
            <div className="portal-topbar-actions">
              <button
                type="button"
                className="topbar-chip-btn"
                onClick={() => setPrimaryView('learning')}
              >
                学习路线图
              </button>
              <span className="badge">本地工作台</span>
            </div>
          </header>
          <section className="intro">
            <p className="eyebrow">LEARN. MODEL. UNDERSTAND.</p>
            <h1>
              把业务问题，
              <br />
              转化为可验证的知识。
            </h1>
            <p className="lead">从本体建模到情景推演，在一个本地项目中逐步学习与验证。</p>
          </section>
          <section className="health-panel" aria-labelledby="health-title">
            <div>
              <p className="eyebrow">DEVELOPMENT ENVIRONMENT</p>
              <h2 id="health-title">检查本地引擎连接</h2>
              <p>验证桌面应用与 Python 引擎的真实通信。</p>
            </div>
            <button
              onClick={() => void checkEngine()}
              disabled={checking || workspaceFrozen || managementBlocked}
            >
              {checking ? '正在检查…' : '检查本地引擎'}
              <span aria-hidden="true"> ↗</span>
            </button>
            <div className="health-result" role="status" aria-live="polite">
              {result ? (
                result.ok ? (
                  `本地引擎已连接 · v${result.data.engineVersion} · 协议 v${result.data.protocolVersion}`
                ) : (
                  <ErrorDetails error={result.error} context="health" />
                )
              ) : (
                '尚未检查。'
              )}
            </div>
          </section>
          {tasks?.project && (
            <section className="active-project-banner" aria-label="当前已打开项目">
              <div className="active-project-banner-meta">
                <strong>
                  当前项目：{managementState?.selected?.metadata.name ?? '已打开项目'}
                </strong>
                <span>· 版本 {tasks.project.projectRevision}</span>
              </div>
              <button
                type="button"
                data-testid="enter-active-workspace"
                onClick={() => setPrimaryView('workspace')}
              >
                进入当前工作台 →
              </button>
            </section>
          )}
          <section
            className="project-library"
            aria-labelledby="project-library-title"
            data-testid="project-library"
          >
            <h2 id="project-library-title">我的项目</h2>
            <p>在本机创建项目，或打开已保存的项目继续编辑。无需配置模型 API。</p>
            <div className="project-quickstart" aria-label="首次启动入口">
              <button
                type="button"
                data-testid="learning-start-example"
                disabled={learningDisabled || hasCreateIntent}
                onClick={startLearningExample}
              >
                从设备运维案例开始
              </button>
              <button
                type="button"
                className="topbar-chip-btn"
                disabled={
                  projectControlsBusy ||
                  workspaceFrozen ||
                  managementBlocked ||
                  checkpointBlocked ||
                  learningBlocked
                }
                onClick={() => void listProjects()}
              >
                打开已有项目
              </button>
              <button
                type="button"
                className="topbar-chip-btn"
                onClick={() => setShowIntroduction(true)}
              >
                查看快速介绍
              </button>
            </div>
            {showIntroduction && (
              <section role="dialog" aria-label="快速介绍" className="project-confirmation">
                <h3>从本机项目开始</h3>
                <p>
                  先选择空白项目或设备运维示例，再进入本体构建与查询。已提交修改保存在当前项目库；表单中的未提交编辑需先预览和确认。
                </p>
                <p>
                  项目可以重命名、归档，或复制当前已提交状态。删除会移至回收站，恢复不会续跑旧任务。完整项目包导出可在「导出与迁移」模块执行。
                </p>
                <p>引导模式显示逐步说明；辅助模式收起说明。两者使用相同编辑器与项目数据。</p>
                <button type="button" onClick={() => setShowIntroduction(false)}>
                  关闭介绍
                </button>
              </section>
            )}
            <form
              onSubmit={(event) => {
                event.preventDefault()
                void createProject()
              }}
            >
              <label htmlFor="project-name">项目名称</label>
              <input
                id="project-name"
                data-testid="project-name"
                value={projectName}
                onChange={(event) => setProjectName(event.target.value)}
                maxLength={4096}
                disabled={
                  projectControlsBusy ||
                  hasCreateIntent ||
                  workspaceFrozen ||
                  managementBlocked ||
                  learningBlocked
                }
                required
              />
              <button
                type="submit"
                data-testid="project-create"
                disabled={
                  projectControlsBusy ||
                  !projectName.trim() ||
                  workspaceFrozen ||
                  managementBlocked ||
                  checkpointBlocked ||
                  learningBlocked
                }
              >
                {hasCreateIntent ? '核对创建结果' : '新建空白项目'}
              </button>
              <button
                type="button"
                data-testid="project-create-example"
                disabled={
                  projectControlsBusy ||
                  hasCreateIntent ||
                  workspaceFrozen ||
                  managementBlocked ||
                  checkpointBlocked ||
                  learningBlocked
                }
                onClick={() => void createProject(true)}
              >
                从设备运维示例开始
              </button>
              {!management && (
                <button
                  type="button"
                  data-testid="project-list-refresh"
                  onClick={() => void listProjects()}
                  disabled={projectControlsBusy || checkpointBlocked || learningBlocked}
                >
                  刷新项目列表
                </button>
              )}
            </form>
            <div data-testid="project-status-notice" role="status" aria-live="polite">
              {projectBusy ? '正在处理…' : projectNotice}
            </div>
            {tasks?.project && (
              <p data-testid="selected-project-version">
                当前项目版本 {tasks.project.projectRevision}
              </p>
            )}
            {!management && catalog && (
              <>
                <ul>
                  {catalog.items.map((item) => (
                    <li key={item.projectId}>
                      <span>
                        {item.metadata.name ?? '未命名项目'} · 版本 {item.domainRevision}
                        {item.metadata.archived ? ' · 已归档' : ''}
                      </span>
                      <button
                        type="button"
                        data-testid="project-open"
                        data-project-id={item.projectId}
                        disabled={projectControlsBusy || learningBlocked}
                        onClick={() => void openProject(item.projectId)}
                      >
                        打开
                      </button>
                    </li>
                  ))}
                </ul>
                {catalog.total === 0 && <p>暂无项目。可以先新建空白项目。</p>}
                {catalog.nextCursor && (
                  <button
                    type="button"
                    disabled={projectControlsBusy || learningBlocked}
                    onClick={() => void listProjects(catalog.nextCursor)}
                  >
                    下一页
                  </button>
                )}
              </>
            )}
            {management && (
              <ProjectManagementPanel
                controller={management}
                disabled={
                  projectControlsBusy ||
                  workspaceFrozen ||
                  Boolean(connection) ||
                  checkpointBlocked ||
                  learningBlocked
                }
                destructiveBlocked={workspaceStatus.dirty || workspaceStatus.unresolved}
                openProject={(id) => void openProject(id)}
              />
            )}
            {checkpointCtl && (
              <ProjectCheckpointRestorePanel
                controller={checkpointCtl}
                disabled={
                  projectControlsBusy ||
                  workspaceFrozen ||
                  Boolean(connection) ||
                  managementBlocked ||
                  checkpointBlocked ||
                  learningBlocked
                }
                destructiveBlocked={workspaceStatus.dirty || workspaceStatus.unresolved}
              />
            )}
            {window.ontolearn?.getLibraryLocation && (
              <LibraryLocationPanel
                bridge={window.ontolearn}
                disabled={projectControlsBusy || managementBlocked || learningBlocked}
                report={reportWorkspace}
                freeze={freezeWorkspace}
              />
            )}
            {projectError && <ErrorDetails error={projectError} context="task" />}
          </section>
        </div>
      )}

      {primaryView === 'learning' && (
        <div className="portal-view" data-testid="portal-learning-view">
          <header className="portal-topbar">
            <div className="portal-topbar-left">
              <button
                type="button"
                className="mobile-nav-trigger"
                data-testid="mobile-nav-toggle"
                aria-label="打开导航菜单"
                onClick={() => setMobileNavOpen(true)}
              >
                ☰
              </button>
              <span>工作台 / 学习路线图</span>
            </div>
            <div className="portal-topbar-actions">
              <span className="learning-center-progress-pill">
                已完成 {completedTaskCount} / {offlineCourse.tasks.length} · 独立迁移{' '}
                {transferSuccessCount} / 2
              </span>
              <span className="learning-center-badge">离线课程 · 无需模型 API</span>
            </div>
          </header>
          <section
            id="learning-center"
            className="learning-center"
            data-testid="learning-center"
            aria-labelledby="learning-center-title"
          >
            <div className="learning-center-header">
              <h2 id="learning-center-title">六个模块，一条学习路径</h2>
              <span className="learning-center-badge">
                离线课程 · 无需模型 API · 四阶段主干（Map → Lab → Studio → Architect）
              </span>
            </div>
            <p className="learning-center-meta">
              课程案例：{learningState?.learning?.courseMeta.case ?? offlineCourse.case} ·{' '}
              {learningState?.learning?.courseMeta.businessQuestion ??
                offlineCourse.businessQuestion}
              {learningState?.learning?.courseMeta.manifestSha256
                ? ` · 课程 ${learningState.learning.courseMeta.courseVersion} · manifest ${learningState.learning.courseMeta.manifestSha256.slice(0, 12)}`
                : ` · 课程 ${offlineCourse.version}`}
            </p>
            <div className="learning-center-actions">
              {learningTrack === 'retail' ? (
                <>
                  <button
                    type="button"
                    data-testid="learning-start-retail"
                    onClick={() => {
                      setActiveConceptLab('lab-02-triples-clinic')
                      setActiveFoundationStep('step-01')
                      setPrimaryView('foundation')
                    }}
                  >
                    从知味茶饮 Lv.1 开始
                  </button>
                  <button
                    type="button"
                    className="topbar-chip-btn"
                    data-testid="learning-start-example"
                    disabled={learningDisabled || hasCreateIntent}
                    onClick={startLearningExample}
                  >
                    从设备运维案例开始
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  data-testid="learning-start-example"
                  disabled={learningDisabled || hasCreateIntent}
                  onClick={startLearningExample}
                >
                  从设备运维案例开始
                </button>
              )}
              <button
                type="button"
                className="topbar-chip-btn"
                data-testid="learning-continue-task"
                disabled={learningDisabled || !tasks?.project}
                onClick={continueLearningTask}
              >
                继续当前任务
              </button>
              <button
                type="button"
                className="topbar-chip-btn"
                data-testid="learning-jump-architect"
                onClick={() => setLearningPortalStage('architect')}
              >
                39 词完整术语库 & 选型器 →
              </button>
            </div>
            <DualTrackRoadmapHeader
              selectedStage={learningPortalStage}
              onSelectStage={setLearningPortalStage}
              selectedTrack={learningTrack}
              onSelectTrack={setLearningTrack}
              onOpenFoundationStep={(stepId) => {
                setActiveConceptLab('lab-02-triples-clinic')
                setActiveFoundationStep(stepId)
                setPrimaryView('foundation')
              }}
              onOpenConceptLab={(labId) => {
                setActiveConceptLab(labId)
                setPrimaryView('foundation')
              }}
            />
            {learningPortalStage === 'map' && (
              <FourQuadrantsOverview
                compact
                onOpenLab={(labId) => {
                  setActiveConceptLab(labId)
                  setPrimaryView('foundation')
                }}
              />
            )}
            {learningPortalStage === 'lab' && (
              <section
                className="w9-portal-lab-cards"
                data-testid="w9-portal-lab-grid"
                aria-label="全流程 6 大概念微实验室矩阵"
              >
                {CONCEPT_LABS.map((lab) => (
                  <button
                    key={lab.id}
                    type="button"
                    className="w9-portal-lab-card"
                    data-testid={`stage2-open-${lab.id}`}
                    onClick={() => {
                      setActiveConceptLab(lab.id)
                      setPrimaryView('foundation')
                    }}
                  >
                    <span className="pb-axis-pill">
                      {lab.code} · {lab.badge}
                    </span>
                    <strong>{lab.title}</strong>
                    <span className="pb-muted">{lab.subtitle}</span>
                  </button>
                ))}
              </section>
            )}
            {(learningPortalStage === 'map' || learningPortalStage === 'studio') && (
              <ol
                className="learning-roadmap-grid"
                data-active-foundation-step={activeFoundationStep}
                aria-label="01–08 工作台（9 项检查）· 先导卡学习路径概览"
              >
                {offlineCourse.tasks.map((task, ordinal) => {
                  const state = learningTasks?.find((item) => item.taskId === task.id)
                  const statusText = displayedCheckStatus(
                    state,
                    currentDomainSnapshotId,
                    learningState?.learning?.domainSnapshotRef,
                  )
                  return (
                    <li key={task.id}>
                      <button
                        type="button"
                        data-testid="learning-path-task"
                        data-task-id={task.id}
                        onClick={() => openMentorForTask(task.id)}
                      >
                        <div className="learning-roadmap-top">
                          <span className="learning-step-number">
                            STAGE {String(ordinal + 1).padStart(2, '0')}
                          </span>
                          <span
                            className="learning-step-status-pill"
                            data-testid="learning-path-status"
                            data-status={statusText}
                          >
                            {statusText}
                          </span>
                        </div>
                        <b>{task.module}</b>
                        <small className="learning-step-goal">{task.goal}</small>
                        <span className="learning-step-assist">
                          {state?.operationComplete
                            ? (mentorAssistanceText(state) ?? '')
                            : tasks?.project
                              ? '点击进入对应工作台并打开导师 →'
                              : '新建或打开案例后可联动实操'}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ol>
            )}
            {learningPortalStage === 'architect' && (
              <>
                <QuadrantSelectorWizard
                  onOpenLab={(labId) => {
                    setActiveConceptLab(labId)
                    setPrimaryView('foundation')
                  }}
                />
                <CrossParadigmGlossary />
              </>
            )}
          </section>
        </div>
      )}

      {primaryView === 'foundation' && (
        <div className="portal-view" data-testid="portal-foundation-view">
          <header className="portal-topbar">
            <div className="portal-topbar-left">
              <button
                type="button"
                className="mobile-nav-trigger"
                data-testid="mobile-nav-toggle"
                aria-label="打开导航菜单"
                onClick={() => setMobileNavOpen(true)}
              >
                ☰
              </button>
              <span>工作台 / 00 概念与语义实验室</span>
            </div>
            <div className="portal-topbar-actions">
              <button
                type="button"
                className="topbar-chip-btn"
                onClick={() => setPrimaryView('learning')}
              >
                返回学习路线图
              </button>
              {tasks?.project && (
                <button
                  type="button"
                  className="topbar-chip-btn"
                  onClick={() => selectWorkspace('ontology')}
                >
                  进入 01 本体构建 →
                </button>
              )}
            </div>
          </header>
          <FoundationSandboxPage
            activeLab={activeConceptLab}
            onSelectLab={setActiveConceptLab}
            activeStep={activeFoundationStep}
            hasProject={Boolean(tasks?.project)}
            onSelectStep={setActiveFoundationStep}
            onApplyDraftToOntology={(triples) => {
              setFoundationDraftTriples(triples)
              if (hasProjectReadyForDraft()) {
                selectWorkspace('ontology')
              } else {
                void createProject(false, {
                  name: '知味茶饮 · 零代码练习',
                  initialWorkspace: 'ontology',
                  enterWorkspace: true,
                })
              }
            }}
          />
        </div>
      )}

      {primaryView === 'settings' && (
        <div id="model-settings" className="portal-view" data-testid="portal-settings-view">
          <header className="portal-topbar">
            <div className="portal-topbar-left">
              <button
                type="button"
                className="mobile-nav-trigger"
                data-testid="mobile-nav-toggle"
                aria-label="打开导航菜单"
                onClick={() => setMobileNavOpen(true)}
              >
                ☰
              </button>
              <span>工作台 / 模型与隐私设置</span>
            </div>
            <div className="portal-topbar-actions">
              {tasks?.project && (
                <button
                  type="button"
                  className="topbar-chip-btn"
                  onClick={() => setPrimaryView('workspace')}
                >
                  返回当前工作台
                </button>
              )}
            </div>
          </header>
          <DeepSeekConfigCard controller={studyChat} />
          <details className="legacy-compat-disclosure" data-testid="legacy-model-panel-disclosure">
            <summary className="legacy-compat-summary" data-testid="legacy-model-panel-summary">
              兼容开发/离线网关设置（W3b 历史兼容 · 默认折叠）
            </summary>
            <ModelPanel
              key={activeProjectId ?? 'no-project'}
              jobs={tasks?.jobs ?? []}
              projectId={activeProjectId ?? null}
              onAgentModelChanged={onAgentModelChanged}
            />
          </details>
        </div>
      )}
    </>
  )
}
