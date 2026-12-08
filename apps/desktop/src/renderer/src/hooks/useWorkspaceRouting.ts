import { useState } from 'react'
import type { LearningTrackId } from '../learning/DualTrackRoadmapHeader'
import type { ConceptLabId, LearningPortalStage } from '../learning/purple-book/four-quadrants'
import type { FoundationMicroStepId } from '../learning/scenarios/retail-membership-orders'
import type { SandboxTriple } from '../foundation/foundation-types'
import type { AssistantRailTab } from '../shell/UnifiedAssistantRail'
import type { PrimaryView, WorkspaceModule } from '../shell/shell-routing'

/** UI-only portal, workspace tab, rail, drawer, and concept-lab routing state. */
export function useWorkspaceRouting() {
  // 右侧统一辅助栏默认收起；从学习入口或路线图切入任务时自动展开（PRD 8.2）。
  const [primaryView, setPrimaryView] = useState<PrimaryView>('projects')
  const [railOpen, setRailOpen] = useState(false)
  const [activeRailTab, setActiveRailTab] = useState<AssistantRailTab>('mentor')
  const [checkpointsDrawerOpen, setCheckpointsDrawerOpen] = useState(false)
  const [jobsDrawerOpen, setJobsDrawerOpen] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [learningPortalStage, setLearningPortalStage] = useState<LearningPortalStage>('map')
  const [learningTrack, setLearningTrack] = useState<LearningTrackId>('retail')
  const [activeConceptLab, setActiveConceptLab] = useState<ConceptLabId>('lab-02-triples-clinic')
  const [activeFoundationStep, setActiveFoundationStep] = useState<FoundationMicroStepId>('step-01')
  const [foundationDraftTriples, setFoundationDraftTriples] = useState<readonly SandboxTriple[]>([])
  const [workspaceModule, setWorkspaceModule] = useState<WorkspaceModule>('query')

  return {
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
    mobileNavOpen,
    setMobileNavOpen,
    learningPortalStage,
    setLearningPortalStage,
    learningTrack,
    setLearningTrack,
    activeConceptLab,
    setActiveConceptLab,
    activeFoundationStep,
    setActiveFoundationStep,
    foundationDraftTriples,
    setFoundationDraftTriples,
    workspaceModule,
    setWorkspaceModule,
  }
}

export type WorkspaceRoutingState = ReturnType<typeof useWorkspaceRouting>
