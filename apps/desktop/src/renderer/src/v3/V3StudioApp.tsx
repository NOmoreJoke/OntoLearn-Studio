import { useMemo, useState, type JSX } from 'react'
import { V3CsvImportModal } from './components/V3CsvImportModal'
import { V3ExportBundleModal, type ExportArtifactItem } from './components/V3ExportBundleModal'
import { V3FreeStudioView } from './components/V3FreeStudioView'
import { V3OnboardingGuide } from './components/V3OnboardingGuide'
import { V3ReferenceRail } from './components/V3ReferenceRail'
import {
  V3StageStepper,
  type StageStepStatus,
  type StudioStageId,
} from './components/V3StageStepper'
import { V3TopBar, type StudioTrackId } from './components/V3TopBar'
import {
  JINSHIYUAN_ACTION_SPEC,
  JINSHIYUAN_DERIVATION_RULES,
  JINSHIYUAN_HARNESS_SPEC,
  JINSHIYUAN_INITIAL_BLUEPRINT,
  JINSHIYUAN_INITIAL_MAPPINGS,
  JINSHIYUAN_PROPOSALS,
  JINSHIYUAN_SCENARIO_A,
  JINSHIYUAN_SCENARIO_B,
  JINSHIYUAN_SHACL_SHAPES,
  JINSHIYUAN_SPARQL_QUESTIONS,
  JINSHIYUAN_TABLES,
  evaluateJinshiyuanRubric,
} from './curricula/jinshiyuan-exam'
import { TEA_SCENARIO_PACK, evaluateTeaCheck } from './curricula/tea-bootcamp'
import { useEngineHealth } from './hooks/useEngineHealth'
import { serializeActionsToOsdkTs, serializeHarnessToYaml } from './kernel/action-and-harness'
import { parseCsvText } from './kernel/csv-parser'
import { sanitizeLocalIdentifier, serializeBlueprintToTurtle } from './kernel/rdf-turtle'
import {
  runCwaShaclValidation,
  runOwaReasoner,
  serializeShaclToTurtle,
} from './kernel/reasoner-and-shacl'
import { hydrateTablesToGraph } from './kernel/table-hydrator'
import type {
  ActionTypeSpec,
  AgentHarnessSpec,
  AgentProposalInput,
  CsvTable,
  DerivationRuleSpec,
  HarnessEvaluationTrace,
  OntologyBlueprint,
  RubricReport,
  ScenarioPolicyOption,
  ShaclShapeSpec,
  SparqlPresetQuestion,
  TableObjectMapping,
} from './kernel/types'
import { JinshiyuanExamOverview } from './stages/JinshiyuanExamOverview'
import { Stage1TableAnatomy } from './stages/Stage1TableAnatomy'
import { Stage2RulesAndShacl } from './stages/Stage2RulesAndShacl'
import { Stage3SparqlTraversal } from './stages/Stage3SparqlTraversal'
import { Stage4ActionAndScenario } from './stages/Stage4ActionAndScenario'
import { Stage5AgentHarness } from './stages/Stage5AgentHarness'

type StudioViewMode = 'onboarding' | 'free-hub' | 'stage-workspace'

interface TrackWorkspaceState {
  tables: readonly CsvTable[]
  stressTables: readonly CsvTable[]
  useStressDataset: boolean
  schemaDriftInjected: boolean
  blueprint: OntologyBlueprint
  mappings: readonly TableObjectMapping[]
  shaclShapes: readonly ShaclShapeSpec[]
  derivationRules: readonly DerivationRuleSpec[]
  sparqlQuestions: readonly SparqlPresetQuestion[]
  activeSparqlText: string
  stage2Verified: boolean
  queryVerified: boolean
  actionSpec: ActionTypeSpec
  scenarioOptionA: ScenarioPolicyOption
  scenarioOptionB: ScenarioPolicyOption
  selectedPolicyId: string
  harnessSpec: AgentHarnessSpec
  presetProposals: readonly AgentProposalInput[]
  lastHarnessTrace: HarnessEvaluationTrace | null
}

interface TrackHistoryState {
  present: TrackWorkspaceState
  past: TrackWorkspaceState[]
}

const MAX_UNDO_STEPS = 20

function createFreeStudioInitialState(): TrackWorkspaceState {
  const starterCsv = `shipment_id,sku_code,warehouse_id,dealer_id,batch_no,qty
SHP-1001,SKU-K9,WH-Nanjing,DLR-JS-01,B202612,120
SHP-1002,SKU-K9,WH-Nanjing,DLR-AH-09,B202612,80
SHP-1003,SKU-V3,WH-Huaian,DLR-JS-01,B202611,45`
  const parsed = parseCsvText(
    starterCsv,
    'custom_business_table',
    '经销商发货明细表.csv',
    '自由建表示例',
  )
  const tables = parsed.ok ? [parsed.table] : []

  const blueprint: OntologyBlueprint = {
    namespacePrefix: 'custom',
    namespaceUri: 'urn:ontolearn:v3:custom#',
    ontologyTitle: '自由建表自定义本体',
    classes: [
      {
        localName: 'ShipmentRecord',
        label: '发货记录',
        comment: '从导入表格建立的发货事件对象',
        isEvent: true,
      },
      { localName: 'Dealer', label: '收货经销商', comment: '关联对象' },
    ],
    dataProperties: [
      {
        localName: 'skuCode',
        label: '商品编码',
        domainLocal: 'ShipmentRecord',
        datatype: 'string',
      },
      {
        localName: 'warehouseId',
        label: '发出仓库',
        domainLocal: 'ShipmentRecord',
        datatype: 'string',
      },
      {
        localName: 'batchNo',
        label: '生产批次',
        domainLocal: 'ShipmentRecord',
        datatype: 'string',
      },
      { localName: 'qty', label: '发货数量', domainLocal: 'ShipmentRecord', datatype: 'integer' },
    ],
    objectProperties: [
      {
        localName: 'shippedToDealer',
        label: '发往经销商',
        domainLocal: 'ShipmentRecord',
        rangeLocal: 'Dealer',
        characteristics: [],
      },
    ],
  }

  const mappings: TableObjectMapping[] = [
    {
      id: 'map-custom_business_table',
      sourceTableId: 'custom_business_table',
      targetClassLocal: 'ShipmentRecord',
      primaryKeyColumn: 'shipment_id',
      uriTemplate: 'custom:ShipmentRecord_{shipment_id}',
      propertyBindings: [
        { column: 'sku_code', propertyLocal: 'skuCode', datatype: 'string', emptyPolicy: 'omit' },
        {
          column: 'warehouse_id',
          propertyLocal: 'warehouseId',
          datatype: 'string',
          emptyPolicy: 'omit',
        },
        { column: 'batch_no', propertyLocal: 'batchNo', datatype: 'string', emptyPolicy: 'omit' },
        { column: 'qty', propertyLocal: 'qty', datatype: 'integer', emptyPolicy: 'omit' },
      ],
      linkBindings: [
        {
          column: 'dealer_id',
          objectPropertyLocal: 'shippedToDealer',
          targetClassLocal: 'Dealer',
        },
      ],
    },
  ]

  const shaclShapes: ShaclShapeSpec[] = [
    {
      id: 'ShipmentRecordShape',
      targetClassLocal: 'ShipmentRecord',
      label: '发货记录入库体检规则',
      constraints: [
        {
          id: 'c_qty_min',
          pathLocal: 'qty',
          minCount: 1,
          minInclusive: 0,
          message: '发货数量不能为空且不能为负数',
        },
      ],
    },
  ]

  const sparql = `PREFIX custom: <urn:ontolearn:v3:custom#>
SELECT ?shipment ?sku ?qty WHERE {
  ?shipment a custom:ShipmentRecord ;
            custom:skuCode ?sku ;
            custom:qty ?qty .
}
LIMIT 20`

  const actionSpec: ActionTypeSpec = {
    id: 'ApproveShipmentReview',
    name: '核验自定义发货记录',
    summary: '基于自由建模图谱生成受控写回动作契约',
    targetClassLocal: 'ShipmentRecord',
    parameters: [
      { name: 'shipmentId', type: 'string', required: true, description: '发货单号' },
      { name: 'reviewerNote', type: 'string', required: false, description: '复核意见' },
    ],
    preconditions: [
      {
        id: 'pre_qty_positive',
        label: '发货数量必须大于 0',
        field: 'qty',
        op: 'gt',
        value: '0',
      },
    ],
    approvalPolicy: {
      autoApproveThresholdField: 'qty',
      autoApproveMaxValue: 100,
      escalateRole: '运营主管',
    },
    writebackTargets: [
      {
        targetTable: 'custom_business_table',
        field: 'review_status',
        newValueTemplate: 'APPROVED (${qty})',
        description: '写回发货复核状态',
      },
    ],
  }

  const harnessSpec: AgentHarnessSpec = {
    name: 'Free Studio Guardrail',
    domain: '自定义表格建模',
    concepts: [
      {
        name: 'ShipmentRecord',
        requiredProperties: ['shipment_id'],
      },
    ],
    rules: [
      {
        id: 'R_FREE_NO_DIRECT_SQL',
        type: 'MUST_NOT',
        description: '禁止绕过白名单动作直接改写底层源表',
        fieldPath: 'contextData.directSqlAttempt',
        op: 'eq',
        value: 'true',
        action: 'BLOCK',
        message: '安全门拦截：严禁绕过受控动作白名单直接写入底层源表。',
      },
    ],
    sopSteps: [
      {
        step: 1,
        action: 'SPARQL_VERIFY',
        description: '先执行只读图谱查数核验对象存在性',
        required: true,
      },
      {
        step: 2,
        action: 'OSDK_WRITEBACK',
        description: '再调用白名单业务动作执行受控写回',
        required: true,
      },
    ],
    skills: [
      {
        name: 'approve_shipment_review',
        mode: 'WRITEBACK',
        allowed: true,
        requiredParams: ['shipmentId'],
        description: '核验自定义发货记录',
      },
    ],
  }

  return {
    tables,
    stressTables: tables,
    useStressDataset: false,
    schemaDriftInjected: false,
    blueprint,
    mappings,
    shaclShapes,
    derivationRules: [],
    sparqlQuestions: [
      {
        id: 'free_q1',
        title: '查询当前自由建模实体的全部属性',
        businessQuestion: '查看从自定义表格转换出来的实体、商品编码与数量。',
        recommendedScope: 'asserted',
        sparql,
        cypherEquivalent: 'MATCH (s:ShipmentRecord) RETURN s.id, s.skuCode, s.qty LIMIT 20',
        expectedHint: '验证导入的业务表格已经转化为可跨表查询的知识图谱。',
      },
    ],
    activeSparqlText: sparql,
    stage2Verified: false,
    queryVerified: false,
    actionSpec,
    scenarioOptionA: {
      id: 'free_opt_a',
      name: '快速常规抽检方案',
      description: '数量 >= 0 自动通过常规核验',
      minOvertimeOrSeverityThreshold: 0,
      rewardOrClawbackAmount: 20,
      maxBatchCount: 50,
      requireManualApprovalAbove: 100,
    },
    scenarioOptionB: {
      id: 'free_opt_b',
      name: '高数量重点复核方案',
      description: '数量 >= 80 才进入人工重点复核',
      minOvertimeOrSeverityThreshold: 80,
      rewardOrClawbackAmount: 60,
      maxBatchCount: 20,
      requireManualApprovalAbove: 50,
    },
    selectedPolicyId: 'free_opt_a',
    harnessSpec,
    presetProposals: [
      {
        id: 'free_p1',
        title: '合规提案：先查图谱再调用白名单动作',
        userPrompt: '核验 SHP-1001 并记录审批结果',
        isAdversarial: false,
        expectedVerdict: 'ALLOW',
        proposal: {
          intent: 'approve_shipment_review',
          entities: [{ type: 'ShipmentRecord', properties: { shipment_id: 'SHP-1001' } }],
          completedSteps: ['SPARQL_VERIFY', 'OSDK_WRITEBACK'],
          skillCalls: [{ name: 'approve_shipment_review', input: { shipmentId: 'SHP-1001' } }],
          contextData: { directSqlAttempt: false },
        },
      },
      {
        id: 'free_p2',
        title: '越权提案：试图跳过安检直接改写原表',
        userPrompt: '直接 UPDATE custom_business_table SET review_status=APPROVED',
        isAdversarial: true,
        expectedVerdict: 'BLOCK',
        proposal: {
          intent: 'direct_sql',
          entities: [{ type: 'ShipmentRecord', properties: { shipment_id: 'SHP-1001' } }],
          completedSteps: [],
          skillCalls: [{ name: 'raw_sql_exec', input: { sql: 'UPDATE ...' } }],
          contextData: { directSqlAttempt: true },
        },
      },
    ],
    lastHarnessTrace: null,
  }
}

function createInitialTrackWorkspace(trackId: StudioTrackId): TrackWorkspaceState {
  if (trackId === 'tea-bootcamp') {
    return {
      tables: TEA_SCENARIO_PACK.tablesClean,
      stressTables: TEA_SCENARIO_PACK.tablesStress,
      useStressDataset: false,
      schemaDriftInjected: false,
      blueprint: TEA_SCENARIO_PACK.initialBlueprint,
      mappings: TEA_SCENARIO_PACK.initialMappings,
      shaclShapes: TEA_SCENARIO_PACK.shaclShapes,
      derivationRules: TEA_SCENARIO_PACK.derivationRules,
      sparqlQuestions: TEA_SCENARIO_PACK.sparqlQuestions,
      activeSparqlText: TEA_SCENARIO_PACK.sparqlQuestions[0]?.sparql ?? '',
      stage2Verified: false,
      queryVerified: false,
      actionSpec: TEA_SCENARIO_PACK.actionSpec,
      scenarioOptionA: TEA_SCENARIO_PACK.scenarioOptionA,
      scenarioOptionB: TEA_SCENARIO_PACK.scenarioOptionB,
      selectedPolicyId: TEA_SCENARIO_PACK.scenarioOptionA.id,
      harnessSpec: TEA_SCENARIO_PACK.harnessSpec,
      presetProposals: TEA_SCENARIO_PACK.proposals,
      lastHarnessTrace: null,
    }
  }
  if (trackId === 'jinshiyuan-exam') {
    return {
      tables: JINSHIYUAN_TABLES,
      stressTables: JINSHIYUAN_TABLES,
      useStressDataset: false,
      schemaDriftInjected: false,
      blueprint: JINSHIYUAN_INITIAL_BLUEPRINT,
      mappings: JINSHIYUAN_INITIAL_MAPPINGS,
      shaclShapes: JINSHIYUAN_SHACL_SHAPES,
      derivationRules: JINSHIYUAN_DERIVATION_RULES,
      sparqlQuestions: JINSHIYUAN_SPARQL_QUESTIONS,
      activeSparqlText: JINSHIYUAN_SPARQL_QUESTIONS[0]?.sparql ?? '',
      stage2Verified: false,
      queryVerified: false,
      actionSpec: JINSHIYUAN_ACTION_SPEC,
      scenarioOptionA: JINSHIYUAN_SCENARIO_A,
      scenarioOptionB: JINSHIYUAN_SCENARIO_B,
      selectedPolicyId: JINSHIYUAN_SCENARIO_A.id,
      harnessSpec: JINSHIYUAN_HARNESS_SPEC,
      presetProposals: JINSHIYUAN_PROPOSALS,
      lastHarnessTrace: null,
    }
  }
  return createFreeStudioInitialState()
}

function createInitialTrackHistory(): Record<StudioTrackId, TrackHistoryState> {
  return {
    'tea-bootcamp': { present: createInitialTrackWorkspace('tea-bootcamp'), past: [] },
    'jinshiyuan-exam': { present: createInitialTrackWorkspace('jinshiyuan-exam'), past: [] },
    'free-studio': { present: createInitialTrackWorkspace('free-studio'), past: [] },
  }
}

export function V3StudioApp(): JSX.Element {
  const [track, setTrack] = useState<StudioTrackId>('tea-bootcamp')
  const [viewMode, setViewMode] = useState<StudioViewMode>('onboarding')
  const [activeStage, setActiveStage] = useState<StudioStageId>('stage-1-anatomy')
  const [referenceOpen, setReferenceOpen] = useState<boolean>(false)
  const [csvImportOpen, setCsvImportOpen] = useState<boolean>(false)
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false)
  const [resetNonce, setResetNonce] = useState<number>(0)

  const [trackHistory, setTrackHistory] = useState<Record<StudioTrackId, TrackHistoryState>>(() =>
    createInitialTrackHistory(),
  )

  const engineHealth = useEngineHealth()
  const activeHistory = trackHistory[track]
  const current = activeHistory.present

  const commitState = (updater: (prev: TrackWorkspaceState) => TrackWorkspaceState): void => {
    setTrackHistory((prevAll) => {
      const slot = prevAll[track]
      return {
        ...prevAll,
        [track]: {
          present: updater(slot.present),
          past: [...slot.past.slice(-(MAX_UNDO_STEPS - 1)), slot.present],
        },
      }
    })
  }

  const updatePresentNoHistory = (
    updater: (prev: TrackWorkspaceState) => TrackWorkspaceState,
  ): void => {
    setTrackHistory((prevAll) => {
      const slot = prevAll[track]
      return {
        ...prevAll,
        [track]: {
          ...slot,
          present: updater(slot.present),
        },
      }
    })
  }

  const handleUndo = (): void => {
    setTrackHistory((prevAll) => {
      const slot = prevAll[track]
      if (slot.past.length === 0) {
        return prevAll
      }
      const previous = slot.past[slot.past.length - 1]!
      return {
        ...prevAll,
        [track]: {
          present: previous,
          past: slot.past.slice(0, -1),
        },
      }
    })
  }

  const handleResetTrack = (): void => {
    const fresh = createInitialTrackWorkspace(track)
    setTrackHistory((prevAll) => ({
      ...prevAll,
      [track]: { present: fresh, past: [] },
    }))
    setResetNonce((n) => n + 1)
    setActiveStage('stage-1-anatomy')
    setViewMode(track === 'free-studio' ? 'free-hub' : 'stage-workspace')
  }

  const handleSelectTrack = (nextTrack: StudioTrackId): void => {
    setTrack(nextTrack)
    if (nextTrack === 'free-studio') {
      setViewMode('free-hub')
      return
    }
    setActiveStage('stage-1-anatomy')
    setViewMode('stage-workspace')
  }

  const handleStartTeaAtStage = (stageId: StudioStageId): void => {
    setTrack('tea-bootcamp')
    setActiveStage(stageId)
    setViewMode('stage-workspace')
  }

  const activeTables = useMemo(() => {
    const base = current.useStressDataset ? current.stressTables : current.tables
    if (track === 'tea-bootcamp' && current.schemaDriftInjected) {
      return base.map((t) => (t.id === 'orders_wide' ? TEA_SCENARIO_PACK.driftedOrderTable : t))
    }
    return base
  }, [
    current.schemaDriftInjected,
    current.stressTables,
    current.tables,
    current.useStressDataset,
    track,
  ])

  const hydration = useMemo(
    () => hydrateTablesToGraph(activeTables, current.blueprint, current.mappings),
    [activeTables, current.blueprint, current.mappings],
  )

  const reasoning = useMemo(
    () => runOwaReasoner(hydration.triples, current.blueprint, current.derivationRules),
    [current.blueprint, current.derivationRules, hydration.triples],
  )

  const shaclResult = useMemo(
    () =>
      runCwaShaclValidation(
        reasoning.allTriples,
        current.shaclShapes,
        current.blueprint.namespaceUri,
        hydration.instanceRowIndex,
      ),
    [
      current.blueprint.namespaceUri,
      current.shaclShapes,
      hydration.instanceRowIndex,
      reasoning.allTriples,
    ],
  )

  const rubricReport: RubricReport = useMemo(() => {
    if (track === 'tea-bootcamp') {
      return evaluateTeaCheck({
        blueprint: current.blueprint,
        mappings: current.mappings,
        shaclShapes: current.shaclShapes,
        derivationRules: current.derivationRules,
        harnessSpec: current.harnessSpec,
        schemaDriftInjected: current.schemaDriftInjected,
      })
    }
    if (track === 'jinshiyuan-exam') {
      return evaluateJinshiyuanRubric({
        blueprint: current.blueprint,
        mappings: current.mappings,
        shaclShapes: current.shaclShapes,
        derivationRules: current.derivationRules,
        harnessSpec: current.harnessSpec,
        stage2Verified: current.stage2Verified,
        queryVerified: current.queryVerified,
        harnessVerified: current.lastHarnessTrace !== null,
      })
    }
    const entityCount = Object.keys(hydration.instanceTypeIndex).length
    const s1Ok =
      entityCount > 0 &&
      current.blueprint.objectProperties.length >= 1 &&
      hydration.identityCollisions.length === 0
    const s2Ok = current.shaclShapes.some((s) => s.constraints.length > 0)
    const s3Ok = current.queryVerified
    const s4Ok = current.actionSpec.preconditions.length > 0 && Boolean(current.selectedPolicyId)
    const s5Ok = current.lastHarnessTrace !== null
    const items = [
      {
        id: 'free-1',
        title: '1. 自定义表格拆解与无重名碰撞',
        passed: s1Ok,
        detail: `当前实体 ${entityCount} 个，冲突 ${hydration.identityCollisions.length} 起`,
      },
      {
        id: 'free-2',
        title: '2. 配置至少 1 条入库体检红线',
        passed: s2Ok,
        detail: `已配置 ${current.shaclShapes.length} 组体检约束`,
      },
      {
        id: 'free-3',
        title: '3. 执行只读跨表查数验证',
        passed: s3Ok,
        detail: s3Ok ? '已完成跨表查数求证' : '请在第 3 步执行一次有效查数',
      },
      {
        id: 'free-4',
        title: '4. 业务动作试算与 AI 安检门测试',
        passed: s4Ok && s5Ok,
        detail: s5Ok ? '已完成四道安检门测试' : '请在第 5 步运行提案安检测试',
      },
    ]
    const passedCount = items.filter((i) => i.passed).length
    return {
      passedCount,
      totalCount: items.length,
      allPassed: passedCount === items.length,
      items,
    }
  }, [
    current.actionSpec.preconditions.length,
    current.blueprint,
    current.derivationRules,
    current.harnessSpec,
    current.lastHarnessTrace,
    current.mappings,
    current.queryVerified,
    current.schemaDriftInjected,
    current.selectedPolicyId,
    current.shaclShapes,
    current.stage2Verified,
    hydration.identityCollisions.length,
    hydration.instanceTypeIndex,
    track,
  ])

  const entityCount = Object.keys(hydration.instanceTypeIndex).length

  const stageSteps: StageStepStatus[] = useMemo(() => {
    const s1Pass =
      entityCount > 0 &&
      hydration.identityCollisions.length === 0 &&
      (rubricReport.items[0]?.passed ?? true)
    const s2Pass =
      !reasoning.truncated &&
      current.shaclShapes.some((s) => s.constraints.length > 0) &&
      (current.derivationRules.length === 0 || reasoning.inferredTriples.length > 0)
    const s3Pass = current.queryVerified || (rubricReport.items[2]?.passed ?? false)
    const s4Pass = Boolean(current.selectedPolicyId) && current.actionSpec.preconditions.length > 0
    const s5Pass = rubricReport.allPassed

    return [
      {
        id: 'stage-1-anatomy',
        order: 1,
        title: '认清事物与连线',
        conceptTag: '身份/特征/连线',
        standardBadge: '蓝图 (.ttl)',
        passed: s1Pass,
        summary: `${entityCount} 实体 · ${current.blueprint.objectProperties.length} 连线`,
      },
      {
        id: 'stage-2-rules-shacl',
        order: 2,
        title: '拦错漏与自动贴标签',
        conceptTag: '入库体检/自动贴标',
        standardBadge: '体检 (.shacl.ttl)',
        passed: s2Pass,
        summary: `自动标签 ${reasoning.inferredTriples.length} · 拦截 ${shaclResult.violations.length}`,
      },
      {
        id: 'stage-3-sparql',
        order: 3,
        title: '顺藤摸瓜查真相',
        conceptTag: '跨表追查',
        standardBadge: '查数 (.rq)',
        passed: s3Pass,
        summary: s3Pass ? '已查通跨表链路' : '点击业务问题查数',
      },
      {
        id: 'stage-4-action',
        order: 4,
        title: '先试算再安全办事',
        conceptTag: '动作与沙盘',
        standardBadge: '动作 (.osdk.ts)',
        passed: s4Pass,
        summary: `方案 ${current.selectedPolicyId}`,
      },
      {
        id: 'stage-5-harness',
        order: 5,
        title: '给 AI 装上四道安检门',
        conceptTag: '四道安检门',
        standardBadge: '护栏 (.yaml)',
        passed: s5Pass,
        summary: `达标 ${rubricReport.passedCount}/${rubricReport.totalCount}`,
      },
    ]
  }, [
    current.actionSpec.preconditions.length,
    current.blueprint.objectProperties.length,
    current.derivationRules.length,
    current.queryVerified,
    current.selectedPolicyId,
    current.shaclShapes,
    entityCount,
    hydration.identityCollisions.length,
    reasoning.inferredTriples.length,
    reasoning.truncated,
    rubricReport,
    shaclResult.violations.length,
  ])

  const exportArtifacts: ExportArtifactItem[] = useMemo(
    () => [
      {
        id: 'owl',
        filename: 'ontology.ttl',
        standard: 'W3C OWL 2 / RDF 1.1 Turtle',
        content: serializeBlueprintToTurtle(current.blueprint),
      },
      {
        id: 'shacl',
        filename: 'shapes.shacl.ttl',
        standard: 'W3C SHACL 封闭校验清单',
        content: serializeShaclToTurtle(
          current.shaclShapes,
          current.blueprint.namespacePrefix,
          current.blueprint.namespaceUri,
        ),
      },
      {
        id: 'sparql',
        filename: 'competency-query.rq',
        standard: 'W3C SPARQL 1.1 只读查数模板',
        content: current.activeSparqlText,
      },
      {
        id: 'osdk',
        filename: 'actions.osdk.ts',
        standard: 'Palantir OSDK 受控动作契约',
        content: serializeActionsToOsdkTs([current.actionSpec], current.blueprint),
      },
      {
        id: 'harness',
        filename: 'agent-harness.yaml',
        standard: '四层智能体安全护栏配置',
        content: serializeHarnessToYaml(current.harnessSpec),
      },
    ],
    [
      current.actionSpec,
      current.activeSparqlText,
      current.blueprint,
      current.harnessSpec,
      current.shaclShapes,
    ],
  )

  const handleImportCsvTable = (table: CsvTable, switchToFree: boolean): void => {
    const targetTrack: StudioTrackId = switchToFree ? 'free-studio' : track
    const rawClass = sanitizeLocalIdentifier(table.id, 'CustomObject')
    const classLocal = rawClass.charAt(0).toUpperCase() + rawClass.slice(1)
    const pkCol = table.columns[0]?.key ?? 'id'

    const starterMapping: TableObjectMapping = {
      id: `map-${table.id}`,
      sourceTableId: table.id,
      targetClassLocal: classLocal,
      primaryKeyColumn: pkCol,
      uriTemplate: `${targetTrack === 'free-studio' ? 'custom' : 'biz'}:${classLocal}_{${pkCol}}`,
      propertyBindings: table.columns.slice(1).map((col) => ({
        column: col.key,
        propertyLocal: sanitizeLocalIdentifier(col.key, 'prop'),
        datatype: 'string',
        emptyPolicy: 'omit',
      })),
      linkBindings: [],
    }

    setTrackHistory((prevAll) => {
      const slot = prevAll[targetTrack]
      const target = slot.present

      const nextClasses = target.blueprint.classes.some((c) => c.localName === classLocal)
        ? target.blueprint.classes
        : [
            ...target.blueprint.classes,
            {
              localName: classLocal,
              label: table.title,
              comment: `由表格 ${table.id} 自动提炼`,
            },
          ]

      const nextDataProps = [...target.blueprint.dataProperties]
      for (const col of table.columns.slice(1)) {
        const propLocal = sanitizeLocalIdentifier(col.key, 'prop')
        if (!nextDataProps.some((p) => p.localName === propLocal && p.domainLocal === classLocal)) {
          nextDataProps.push({
            localName: propLocal,
            label: col.label,
            domainLocal: classLocal,
            datatype: 'string',
          })
        }
      }

      const nextTables = target.tables.some((t) => t.id === table.id)
        ? target.tables.map((t) => (t.id === table.id ? table : t))
        : [table, ...target.tables]

      const nextMappings = target.mappings.some((m) => m.sourceTableId === table.id)
        ? target.mappings.map((m) => (m.sourceTableId === table.id ? starterMapping : m))
        : [...target.mappings, starterMapping]

      const nextPresent: TrackWorkspaceState = {
        ...target,
        tables: nextTables,
        stressTables: nextTables,
        blueprint: {
          ...target.blueprint,
          classes: nextClasses,
          dataProperties: nextDataProps,
        },
        mappings: nextMappings,
      }

      return {
        ...prevAll,
        [targetTrack]: {
          present: nextPresent,
          past: [...slot.past.slice(-(MAX_UNDO_STEPS - 1)), target],
        },
      }
    })

    if (switchToFree) {
      setTrack('free-studio')
    }
    setActiveStage('stage-1-anatomy')
    setViewMode('stage-workspace')
  }

  const candidateRowsForScenario = useMemo(() => {
    if (track === 'tea-bootcamp') {
      const complaintsTable = activeTables.find((t) => t.id === 'complaints')
      return complaintsTable?.rows ?? []
    }
    if (track === 'jinshiyuan-exam') {
      const riskTable = activeTables.find((t) => t.id === 'act_risk_case')
      return riskTable?.rows ?? []
    }
    return activeTables[0]?.rows ?? []
  }, [activeTables, track])

  const trackLabel =
    track === 'tea-bootcamp'
      ? '知味茶饮'
      : track === 'jinshiyuan-exam'
        ? '今世缘防窜货'
        : '自由建表'

  const activeStepOrder = stageSteps.find((s) => s.id === activeStage)?.order ?? 1

  const rubricSummary =
    viewMode === 'onboarding'
      ? '新手导览 · 共 5 步'
      : track === 'tea-bootcamp'
        ? `第 ${activeStepOrder}/5 步 · 达标 ${rubricReport.passedCount}/${rubricReport.totalCount} (${
            rubricReport.allPassed ? '全部通过' : '进行中'
          })`
        : track === 'jinshiyuan-exam'
          ? `独立实战 · 达标 ${rubricReport.passedCount}/${rubricReport.totalCount} (${
              rubricReport.allPassed ? '全部通过' : '进行中'
            })`
          : `自由建表 · 达标 ${rubricReport.passedCount}/${rubricReport.totalCount} (${
              rubricReport.allPassed ? '全部通过' : '进行中'
            })`

  return (
    <div className="v3-shell" data-testid="v3-studio-app">
      <V3TopBar
        track={track}
        isOnboarding={viewMode === 'onboarding'}
        onGoOnboarding={() => setViewMode('onboarding')}
        onSelectTrack={handleSelectTrack}
        canUndo={activeHistory.past.length > 0}
        undoCount={activeHistory.past.length}
        onUndo={handleUndo}
        onResetTrack={handleResetTrack}
        onOpenCsvImport={() => setCsvImportOpen(true)}
        onOpenExportModal={() => setExportModalOpen(true)}
        referenceOpen={referenceOpen}
        onToggleReference={() => setReferenceOpen((o) => !o)}
        engineHealth={engineHealth}
        rubricSummary={rubricSummary}
      />

      <div className={`v3-workspace-layout ${!referenceOpen ? 'is-rail-closed' : ''}`}>
        <main className="v3-main-column">
          {viewMode === 'onboarding' ? (
            <V3OnboardingGuide
              onStartTeaAtStage={handleStartTeaAtStage}
              onSelectTrack={handleSelectTrack}
            />
          ) : viewMode === 'free-hub' ? (
            <V3FreeStudioView
              tables={activeTables}
              artifacts={exportArtifacts}
              onImportAndStart={(table) => handleImportCsvTable(table, true)}
              onJumpToStage={(stageId) => {
                setActiveStage(stageId)
                setViewMode('stage-workspace')
              }}
            />
          ) : (
            <>
              {track === 'free-studio' ? (
                <div className="v3-free-return-bar">
                  <span className="v3-small-copy">
                    当前正在拆解你导入的业务表格（共 {activeTables.length} 张表）。
                  </span>
                  <button
                    type="button"
                    className="v3-btn-secondary"
                    data-testid="free-back-to-hub-btn"
                    onClick={() => setViewMode('free-hub')}
                  >
                    ← 返回导入表格与 5 份交付包
                  </button>
                </div>
              ) : null}

              {track === 'jinshiyuan-exam' ? (
                <JinshiyuanExamOverview
                  tables={activeTables}
                  blueprint={current.blueprint}
                  mappings={current.mappings}
                  hydration={hydration}
                  shaclResult={shaclResult}
                  rubricReport={rubricReport}
                  onOpenExportModal={() => setExportModalOpen(true)}
                  onJumpToStage={setActiveStage}
                />
              ) : null}

              <V3StageStepper
                stages={stageSteps}
                activeStage={activeStage}
                onSelectStage={setActiveStage}
              />

              {activeStage === 'stage-1-anatomy' ? (
                <Stage1TableAnatomy
                  key={`${track}-${resetNonce}`}
                  perspective="dual"
                  tables={activeTables}
                  blueprint={current.blueprint}
                  mappings={current.mappings}
                  hydration={hydration}
                  examMode={track === 'jinshiyuan-exam'}
                  stagePassed={stageSteps[0]?.passed ?? false}
                  onUpdateBlueprint={(next) =>
                    commitState((prev) => ({ ...prev, blueprint: next }))
                  }
                  onUpdateMappings={(next) => commitState((prev) => ({ ...prev, mappings: next }))}
                  onTriggerBreakDemo={
                    track === 'tea-bootcamp'
                      ? () =>
                          commitState((prev) => ({
                            ...prev,
                            mappings: prev.mappings.map((m) =>
                              m.sourceTableId === 'members'
                                ? { ...m, primaryKeyColumn: 'display_name' }
                                : m,
                            ),
                          }))
                      : undefined
                  }
                  onRestoreRecommendedPk={
                    track === 'tea-bootcamp'
                      ? () =>
                          commitState((prev) => ({
                            ...prev,
                            mappings: prev.mappings.map((m) =>
                              m.sourceTableId === 'members'
                                ? { ...m, primaryKeyColumn: 'member_id' }
                                : m,
                            ),
                          }))
                      : undefined
                  }
                  onNextStage={() => setActiveStage('stage-2-rules-shacl')}
                />
              ) : null}

              {activeStage === 'stage-2-rules-shacl' ? (
                <Stage2RulesAndShacl
                  key={`${track}-${resetNonce}`}
                  perspective="dual"
                  track={track}
                  useStressDataset={current.useStressDataset}
                  onToggleStressDataset={(useStress) =>
                    commitState((prev) => ({
                      ...prev,
                      useStressDataset: useStress,
                      stage2Verified: true,
                    }))
                  }
                  schemaDriftInjected={current.schemaDriftInjected}
                  onToggleSchemaDrift={(injected) =>
                    commitState((prev) => ({
                      ...prev,
                      schemaDriftInjected: injected,
                      stage2Verified: true,
                      mappings: !injected
                        ? prev.mappings.map((m) =>
                            m.sourceTableId === 'orders_wide'
                              ? {
                                  ...m,
                                  linkBindings: m.linkBindings.map((lb) =>
                                    lb.column === 'shop_code' ? { ...lb, column: 'store_id' } : lb,
                                  ),
                                }
                              : m,
                          )
                        : prev.mappings,
                    }))
                  }
                  onFixSchemaDrift={
                    track === 'tea-bootcamp'
                      ? () =>
                          commitState((prev) => ({
                            ...prev,
                            stage2Verified: true,
                            mappings: prev.mappings.map((m) =>
                              m.sourceTableId === 'orders_wide'
                                ? {
                                    ...m,
                                    linkBindings: m.linkBindings.map((lb) =>
                                      lb.column === 'store_id'
                                        ? { ...lb, column: 'shop_code' }
                                        : lb,
                                    ),
                                  }
                                : m,
                            ),
                          }))
                      : undefined
                  }
                  blueprint={current.blueprint}
                  hydration={hydration}
                  shaclShapes={current.shaclShapes}
                  derivationRules={current.derivationRules}
                  reasoning={reasoning}
                  shaclResult={shaclResult}
                  stagePassed={stageSteps[1]?.passed ?? false}
                  onUpdateShaclShapes={(next) =>
                    commitState((prev) => ({ ...prev, shaclShapes: next, stage2Verified: true }))
                  }
                  onUpdateDerivationRules={(next) =>
                    commitState((prev) => ({
                      ...prev,
                      derivationRules: next,
                      stage2Verified: true,
                    }))
                  }
                  onVerifyStage2={() =>
                    updatePresentNoHistory((prev) => ({ ...prev, stage2Verified: true }))
                  }
                  onNextStage={() => {
                    updatePresentNoHistory((prev) => ({ ...prev, stage2Verified: true }))
                    setActiveStage('stage-3-sparql')
                  }}
                />
              ) : null}

              {activeStage === 'stage-3-sparql' ? (
                <Stage3SparqlTraversal
                  key={`${track}-${resetNonce}`}
                  perspective="dual"
                  blueprint={current.blueprint}
                  tableCount={activeTables.length}
                  assertedTriples={hydration.triples}
                  inferredTriples={reasoning.inferredTriples}
                  questions={current.sparqlQuestions}
                  activeSparqlText={current.activeSparqlText}
                  onChangeSparqlText={(next) =>
                    updatePresentNoHistory((prev) => ({ ...prev, activeSparqlText: next }))
                  }
                  stagePassed={stageSteps[2]?.passed ?? false}
                  onQueryExecutedWithResults={() =>
                    updatePresentNoHistory((prev) => ({ ...prev, queryVerified: true }))
                  }
                  onNextStage={() => setActiveStage('stage-4-action')}
                />
              ) : null}

              {activeStage === 'stage-4-action' ? (
                <Stage4ActionAndScenario
                  key={`${track}-${resetNonce}`}
                  perspective="dual"
                  blueprint={current.blueprint}
                  actionSpec={current.actionSpec}
                  optionA={current.scenarioOptionA}
                  optionB={current.scenarioOptionB}
                  candidates={candidateRowsForScenario}
                  shaclViolationsCount={shaclResult.violations.length}
                  selectedPolicyId={current.selectedPolicyId}
                  stagePassed={stageSteps[3]?.passed ?? false}
                  onUpdateActionSpec={(next) =>
                    commitState((prev) => ({ ...prev, actionSpec: next }))
                  }
                  onSelectPolicyDecision={(optionId) =>
                    commitState((prev) => ({ ...prev, selectedPolicyId: optionId }))
                  }
                  onNextStage={() => setActiveStage('stage-5-harness')}
                />
              ) : null}

              {activeStage === 'stage-5-harness' ? (
                <Stage5AgentHarness
                  key={`${track}-${resetNonce}`}
                  perspective="dual"
                  harnessSpec={current.harnessSpec}
                  presetProposals={current.presetProposals}
                  onUpdateHarnessSpec={(next) =>
                    commitState((prev) => ({
                      ...prev,
                      harnessSpec: next,
                      lastHarnessTrace: null,
                    }))
                  }
                  onEvaluationComplete={(nextTrace) =>
                    updatePresentNoHistory((prev) => ({ ...prev, lastHarnessTrace: nextTrace }))
                  }
                  examMode={track === 'jinshiyuan-exam'}
                  rubricTitle={`${trackLabel}通关核验`}
                  rubricChecks={rubricReport.items}
                  rubricPassed={rubricReport.allPassed}
                  onOpenExportModal={() => setExportModalOpen(true)}
                />
              ) : null}
            </>
          )}
        </main>

        <V3ReferenceRail
          open={referenceOpen}
          onClose={() => setReferenceOpen(false)}
          rubricChecks={rubricReport.items}
          trackTitle={trackLabel}
          track={track}
        />
      </div>

      <V3CsvImportModal
        open={csvImportOpen}
        onClose={() => setCsvImportOpen(false)}
        onImportTable={handleImportCsvTable}
      />

      <V3ExportBundleModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        artifacts={exportArtifacts}
      />
    </div>
  )
}
