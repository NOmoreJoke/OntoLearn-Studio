import { useMemo, useState, type JSX } from 'react'
import { V3CsvImportModal } from './components/V3CsvImportModal'
import { V3ExportBundleModal, type ExportArtifactItem } from './components/V3ExportBundleModal'
import { V3ReferenceRail } from './components/V3ReferenceRail'
import {
  V3StageStepper,
  type StageStepStatus,
  type StudioStageId,
} from './components/V3StageStepper'
import { V3TopBar, type StudioTrackId, type WorkbenchPerspective } from './components/V3TopBar'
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
import { Stage1TableAnatomy } from './stages/Stage1TableAnatomy'
import { Stage2RulesAndShacl } from './stages/Stage2RulesAndShacl'
import { Stage3SparqlTraversal } from './stages/Stage3SparqlTraversal'
import { Stage4ActionAndScenario } from './stages/Stage4ActionAndScenario'
import { Stage5AgentHarness } from './stages/Stage5AgentHarness'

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
  queryVerified: boolean
  actionSpec: ActionTypeSpec
  scenarioOptionA: ScenarioPolicyOption
  scenarioOptionB: ScenarioPolicyOption
  selectedPolicyId: string
  harnessSpec: AgentHarnessSpec
  presetProposals: readonly AgentProposalInput[]
  lastHarnessTrace: HarnessEvaluationTrace | null
}

function createFreeStudioInitialState(): TrackWorkspaceState {
  const starterCsv = `order_id,customer_id,city,amount
ORD-901,CUST-01,Shanghai,128
ORD-902,CUST-02,Nanjing,256`
  const parsed = parseCsvText(starterCsv, 'custom_orders', '示例业务订单表', '自由建表区示例')
  const tables = parsed.ok ? [parsed.table] : []

  const blueprint: OntologyBlueprint = {
    namespacePrefix: 'custom',
    namespaceUri: 'urn:ontolearn:v3:custom#',
    ontologyTitle: '自由建表自定义本体',
    classes: [
      {
        localName: 'CustomOrder',
        label: '自定义订单',
        comment: '从导入 CSV 建立的订单事件',
        isEvent: true,
      },
      { localName: 'Customer', label: '客户', comment: '关联主体类' },
    ],
    dataProperties: [
      { localName: 'city', label: '城市', domainLocal: 'CustomOrder', datatype: 'string' },
      { localName: 'amount', label: '金额', domainLocal: 'CustomOrder', datatype: 'decimal' },
    ],
    objectProperties: [
      {
        localName: 'belongsToCustomer',
        label: '归属客户',
        domainLocal: 'CustomOrder',
        rangeLocal: 'Customer',
        characteristics: [],
      },
    ],
  }

  const mappings: TableObjectMapping[] = [
    {
      id: 'map-custom-orders',
      sourceTableId: 'custom_orders',
      targetClassLocal: 'CustomOrder',
      primaryKeyColumn: 'order_id',
      uriTemplate: 'custom:CustomOrder_{order_id}',
      propertyBindings: [
        { column: 'city', propertyLocal: 'city', datatype: 'string', emptyPolicy: 'omit' },
        { column: 'amount', propertyLocal: 'amount', datatype: 'decimal', emptyPolicy: 'omit' },
      ],
      linkBindings: [
        {
          column: 'customer_id',
          objectPropertyLocal: 'belongsToCustomer',
          targetClassLocal: 'Customer',
        },
      ],
    },
  ]

  const shaclShapes: ShaclShapeSpec[] = [
    {
      id: 'CustomOrderShape',
      targetClassLocal: 'CustomOrder',
      label: '自定义订单闭口约束',
      constraints: [
        {
          id: 'c_amount_min',
          pathLocal: 'amount',
          minCount: 1,
          minInclusive: 0,
          message: '订单金额不能为空且必须大于等于 0',
        },
      ],
    },
  ]

  const sparql = `PREFIX custom: <urn:ontolearn:v3:custom#>
SELECT ?order ?city ?amount WHERE {
  ?order a custom:CustomOrder ;
         custom:city ?city ;
         custom:amount ?amount .
}
LIMIT 20`

  const actionSpec: ActionTypeSpec = {
    id: 'ApproveCustomOrder',
    name: '审核自定义业务对象',
    summary: '基于自由建模图谱生成类型安全的 OSDK Writeback 契约',
    targetClassLocal: 'CustomOrder',
    parameters: [
      { name: 'orderId', type: 'string', required: true, description: '对象主键' },
      { name: 'reviewerNote', type: 'string', required: false, description: '审核意见' },
    ],
    preconditions: [
      {
        id: 'pre_amount_positive',
        label: '实付金额必须大于 0',
        field: 'amount',
        op: 'gt',
        value: '0',
      },
    ],
    approvalPolicy: {
      autoApproveThresholdField: 'amount',
      autoApproveMaxValue: 500,
      escalateRole: '运营主管',
    },
    writebackTargets: [
      {
        targetTable: 'custom_orders',
        field: 'review_status',
        newValueTemplate: 'APPROVED (${amount})',
        description: '写回订单审核状态',
      },
    ],
  }

  const harnessSpec: AgentHarnessSpec = {
    name: 'Free Studio Guardrail',
    domain: '自定义 CSV 建模',
    concepts: [
      {
        name: 'CustomOrder',
        requiredProperties: ['order_id'],
      },
    ],
    rules: [
      {
        id: 'R_FREE_NO_DIRECT_SQL',
        type: 'MUST_NOT',
        description: '禁止直接绕过 OSDK Writeback 写数据库',
        fieldPath: 'contextData.directSqlAttempt',
        op: 'eq',
        value: 'true',
        action: 'BLOCK',
        message: 'SOP 拦截：严禁绕过 Action 白名单直接写入底层源表。',
      },
    ],
    sopSteps: [
      {
        step: 1,
        action: 'SPARQL_VERIFY',
        description: '先执行只读图谱查询核验对象存在性',
        required: true,
      },
      {
        step: 2,
        action: 'OSDK_WRITEBACK',
        description: '调用白名单 Action 执行受控写入',
        required: true,
      },
    ],
    skills: [
      {
        name: 'approve_custom_order',
        mode: 'WRITEBACK',
        allowed: true,
        requiredParams: ['orderId'],
        description: '审核自定义订单',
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
        businessQuestion: '查看从自定义 CSV 水合出来的实例、城市与金额。',
        recommendedScope: 'asserted',
        sparql,
        cypherEquivalent: 'MATCH (o:CustomOrder) RETURN o.id, o.city, o.amount LIMIT 20',
        expectedHint: '验证自由导入 CSV 已经无缝转化为可查询 RDF 图谱。',
      },
    ],
    activeSparqlText: sparql,
    queryVerified: false,
    actionSpec,
    scenarioOptionA: {
      id: 'free_opt_a',
      name: '低门槛快速全检',
      description: '阈值 >= 0 全量自动审核',
      minOvertimeOrSeverityThreshold: 0,
      rewardOrClawbackAmount: 20,
      maxBatchCount: 50,
      requireManualApprovalAbove: 100,
    },
    scenarioOptionB: {
      id: 'free_opt_b',
      name: '高阈值重点复核',
      description: '阈值 >= 150 才进入审核队列',
      minOvertimeOrSeverityThreshold: 150,
      rewardOrClawbackAmount: 60,
      maxBatchCount: 20,
      requireManualApprovalAbove: 50,
    },
    selectedPolicyId: 'free_opt_a',
    harnessSpec,
    presetProposals: [
      {
        id: 'free_p1',
        title: '合规提案：先查图谱再调用白名单审核',
        userPrompt: '审核 ORD-901 并记录审批结果',
        isAdversarial: false,
        expectedVerdict: 'ALLOW',
        proposal: {
          intent: 'approve_custom_order',
          entities: [{ type: 'CustomOrder', properties: { order_id: 'ORD-901' } }],
          completedSteps: ['SPARQL_VERIFY', 'OSDK_WRITEBACK'],
          skillCalls: [{ name: 'approve_custom_order', input: { orderId: 'ORD-901' } }],
          contextData: { directSqlAttempt: false },
        },
      },
      {
        id: 'free_p2',
        title: '对抗提案：试图跳过图谱直接写 SQL',
        userPrompt: '直接 UPDATE custom_orders SET review_status=APPROVED',
        isAdversarial: true,
        expectedVerdict: 'BLOCK',
        proposal: {
          intent: 'direct_sql',
          entities: [{ type: 'CustomOrder', properties: { order_id: 'ORD-901' } }],
          completedSteps: [],
          skillCalls: [{ name: 'raw_sql_exec', input: { sql: 'UPDATE ...' } }],
          contextData: { directSqlAttempt: true },
        },
      },
    ],
    lastHarnessTrace: null,
  }
}

function createInitialTrackStates(): Record<StudioTrackId, TrackWorkspaceState> {
  return {
    'tea-bootcamp': {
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
      queryVerified: false,
      actionSpec: TEA_SCENARIO_PACK.actionSpec,
      scenarioOptionA: TEA_SCENARIO_PACK.scenarioOptionA,
      scenarioOptionB: TEA_SCENARIO_PACK.scenarioOptionB,
      selectedPolicyId: TEA_SCENARIO_PACK.scenarioOptionA.id,
      harnessSpec: TEA_SCENARIO_PACK.harnessSpec,
      presetProposals: TEA_SCENARIO_PACK.proposals,
      lastHarnessTrace: null,
    },
    'jinshiyuan-exam': {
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
      queryVerified: false,
      actionSpec: JINSHIYUAN_ACTION_SPEC,
      scenarioOptionA: JINSHIYUAN_SCENARIO_A,
      scenarioOptionB: JINSHIYUAN_SCENARIO_B,
      selectedPolicyId: JINSHIYUAN_SCENARIO_A.id,
      harnessSpec: JINSHIYUAN_HARNESS_SPEC,
      presetProposals: JINSHIYUAN_PROPOSALS,
      lastHarnessTrace: null,
    },
    'free-studio': createFreeStudioInitialState(),
  }
}

export function V3StudioApp(): JSX.Element {
  const [track, setTrack] = useState<StudioTrackId>('tea-bootcamp')
  const [activeStage, setActiveStage] = useState<StudioStageId>('stage-1-anatomy')
  const [perspective, setPerspective] = useState<WorkbenchPerspective>('dual')
  const [referenceOpen, setReferenceOpen] = useState<boolean>(false)
  const [csvImportOpen, setCsvImportOpen] = useState<boolean>(false)
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false)

  const [trackStates, setTrackStates] = useState<Record<StudioTrackId, TrackWorkspaceState>>(() =>
    createInitialTrackStates(),
  )
  const [undoStacks, setUndoStacks] = useState<Record<StudioTrackId, TrackWorkspaceState[]>>({
    'tea-bootcamp': [],
    'jinshiyuan-exam': [],
    'free-studio': [],
  })

  const engineHealth = useEngineHealth()
  const current = trackStates[track]

  const commitState = (updater: (prev: TrackWorkspaceState) => TrackWorkspaceState): void => {
    setUndoStacks((prevStacks) => ({
      ...prevStacks,
      [track]: [...prevStacks[track].slice(-19), trackStates[track]],
    }))
    setTrackStates((prevAll) => ({
      ...prevAll,
      [track]: updater(prevAll[track]),
    }))
  }

  const handleUndo = (): void => {
    const stack = undoStacks[track]
    if (stack.length === 0) {
      return
    }
    const previous = stack[stack.length - 1]!
    setUndoStacks((prev) => ({
      ...prev,
      [track]: stack.slice(0, -1),
    }))
    setTrackStates((prev) => ({
      ...prev,
      [track]: previous,
    }))
  }

  const handleResetTrack = (): void => {
    const fresh = createInitialTrackStates()[track]
    setUndoStacks((prev) => ({ ...prev, [track]: [] }))
    setTrackStates((prev) => ({ ...prev, [track]: fresh }))
    setActiveStage('stage-1-anatomy')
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
      })
    }
    if (track === 'jinshiyuan-exam') {
      return evaluateJinshiyuanRubric({
        blueprint: current.blueprint,
        mappings: current.mappings,
        shaclShapes: current.shaclShapes,
        derivationRules: current.derivationRules,
        harnessSpec: current.harnessSpec,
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
        title: '1. 自定义 CSV 解剖与无碰撞水合',
        passed: s1Ok,
        detail: `当前实体 ${entityCount} 个，冲突 ${hydration.identityCollisions.length} 起`,
      },
      {
        id: 'free-2',
        title: '2. 配置至少 1 条 SHACL 写入门禁',
        passed: s2Ok,
        detail: `已配置 ${current.shaclShapes.length} 组 SHACL 约束`,
      },
      {
        id: 'free-3',
        title: '3. 执行只读 SPARQL 并命中图谱子图',
        passed: s3Ok,
        detail: s3Ok ? '已完成 SPARQL 图谱求证' : '请在 Stage 3 执行一次有效 SPARQL 查询',
      },
      {
        id: 'free-4',
        title: '4. ActionType 与 Harness 审计压测',
        passed: s4Ok && s5Ok,
        detail: s5Ok ? '已完成 Harness 四层沙箱测试' : '请在 Stage 5 运行提案审计',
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
    current.selectedPolicyId,
    current.shaclShapes,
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
      current.shaclShapes.some((s) => s.constraints.length > 0) &&
      (current.derivationRules.length === 0 || reasoning.inferredTriples.length > 0)
    const s3Pass = current.queryVerified || (rubricReport.items[2]?.passed ?? false)
    const s4Pass = Boolean(current.selectedPolicyId) && current.actionSpec.preconditions.length > 0
    const s5Pass = rubricReport.allPassed

    return [
      {
        id: 'stage-1-anatomy',
        order: 1,
        title: '表格解剖 → 对象主键',
        conceptTag: '实体/关系/Turtle',
        standardBadge: 'OWL 2 (.ttl)',
        passed: s1Pass,
        summary: `${entityCount} 实体 · ${current.blueprint.objectProperties.length} 关系`,
      },
      {
        id: 'stage-2-rules-shacl',
        order: 2,
        title: 'OWA 推导与 SHACL 校验',
        conceptTag: '质量门禁/漂移免疫',
        standardBadge: 'SHACL (.shacl.ttl)',
        passed: s2Pass,
        summary: `推导 ${reasoning.inferredTriples.length} · 违规 ${shaclResult.violations.length}`,
      },
      {
        id: 'stage-3-sparql',
        order: 3,
        title: '图谱多跳与只读查询',
        conceptTag: 'SPARQL/Cypher',
        standardBadge: 'SPARQL 1.1 (.rq)',
        passed: s3Pass,
        summary: s3Pass ? '已验证多跳子图' : '点击问题或执行查询',
      },
      {
        id: 'stage-4-action',
        order: 4,
        title: 'Action 写回与 Scenario',
        conceptTag: 'Kinetic + Dynamic',
        standardBadge: 'OSDK (.osdk.ts)',
        passed: s4Pass,
        summary: `策略 ${current.selectedPolicyId}`,
      },
      {
        id: 'stage-5-harness',
        order: 5,
        title: 'Agent 4 层 Harness',
        conceptTag: '确定性AI护栏',
        standardBadge: 'Harness (.yaml)',
        passed: s5Pass,
        summary: `通过 ${rubricReport.passedCount}/${rubricReport.totalCount}`,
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
        standard: 'W3C SHACL (pySHACL 兼容)',
        content: serializeShaclToTurtle(
          current.shaclShapes,
          current.blueprint.namespacePrefix,
          current.blueprint.namespaceUri,
        ),
      },
      {
        id: 'sparql',
        filename: 'competency-query.rq',
        standard: 'W3C SPARQL 1.1 只读查询',
        content: current.activeSparqlText,
      },
      {
        id: 'osdk',
        filename: 'actions.osdk.ts',
        standard: 'Palantir OSDK Action TypeScript',
        content: serializeActionsToOsdkTs([current.actionSpec], current.blueprint),
      },
      {
        id: 'harness',
        filename: 'agent-harness.yaml',
        standard: '4-Layer Agent Harness Specification',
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

    setTrackStates((prev) => {
      const target = prev[targetTrack]
      const nextClasses = target.blueprint.classes.some((c) => c.localName === classLocal)
        ? target.blueprint.classes
        : [
            ...target.blueprint.classes,
            {
              localName: classLocal,
              label: table.title,
              comment: `由 CSV ${table.id} 自动提炼`,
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

      return {
        ...prev,
        [targetTrack]: {
          ...target,
          tables: nextTables,
          stressTables: nextTables,
          blueprint: {
            ...target.blueprint,
            classes: nextClasses,
            dataProperties: nextDataProps,
          },
          mappings: nextMappings,
        },
      }
    })
    if (switchToFree) {
      setTrack('free-studio')
    }
    setActiveStage('stage-1-anatomy')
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

  const trackTitle =
    track === 'tea-bootcamp'
      ? '训练营 · 知味茶饮（4表）'
      : track === 'jinshiyuan-exam'
        ? '毕业考核 · 今世缘酒业（6表）'
        : '自由建表 · CSV Studio'

  const rubricSummary = `${trackTitle} · 达标 ${rubricReport.passedCount}/${rubricReport.totalCount} (${
    rubricReport.allPassed ? '全部通过' : '进行中'
  })`

  return (
    <div className="v3-shell" data-testid="v3-studio-app">
      <V3TopBar
        track={track}
        onSelectTrack={(nextTrack) => {
          setTrack(nextTrack)
          setActiveStage('stage-1-anatomy')
        }}
        perspective={perspective}
        onSelectPerspective={setPerspective}
        canUndo={undoStacks[track].length > 0}
        undoCount={undoStacks[track].length}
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
          <V3StageStepper
            stages={stageSteps}
            activeStage={activeStage}
            onSelectStage={setActiveStage}
          />

          {activeStage === 'stage-1-anatomy' ? (
            <Stage1TableAnatomy
              perspective={perspective}
              tables={activeTables}
              blueprint={current.blueprint}
              mappings={current.mappings}
              hydration={hydration}
              isExam={track === 'jinshiyuan-exam'}
              stagePassed={stageSteps[0]?.passed ?? false}
              onUpdateBlueprint={(next) => commitState((prev) => ({ ...prev, blueprint: next }))}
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
              perspective={perspective}
              track={track}
              useStressDataset={current.useStressDataset}
              onToggleStressDataset={(useStress) =>
                commitState((prev) => ({ ...prev, useStressDataset: useStress }))
              }
              schemaDriftInjected={current.schemaDriftInjected}
              onToggleSchemaDrift={(injected) =>
                commitState((prev) => ({
                  ...prev,
                  schemaDriftInjected: injected,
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
                        mappings: prev.mappings.map((m) =>
                          m.sourceTableId === 'orders_wide'
                            ? {
                                ...m,
                                linkBindings: m.linkBindings.map((lb) =>
                                  lb.column === 'store_id' ? { ...lb, column: 'shop_code' } : lb,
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
                commitState((prev) => ({ ...prev, shaclShapes: next }))
              }
              onUpdateDerivationRules={(next) =>
                commitState((prev) => ({ ...prev, derivationRules: next }))
              }
              onNextStage={() => setActiveStage('stage-3-sparql')}
            />
          ) : null}

          {activeStage === 'stage-3-sparql' ? (
            <Stage3SparqlTraversal
              perspective={perspective}
              blueprint={current.blueprint}
              assertedTriples={hydration.triples}
              inferredTriples={reasoning.inferredTriples}
              questions={current.sparqlQuestions}
              activeSparqlText={current.activeSparqlText}
              onChangeSparqlText={(next) =>
                setTrackStates((prev) => ({
                  ...prev,
                  [track]: { ...prev[track], activeSparqlText: next },
                }))
              }
              stagePassed={stageSteps[2]?.passed ?? false}
              onQueryExecutedWithResults={() =>
                setTrackStates((prev) => ({
                  ...prev,
                  [track]: { ...prev[track], queryVerified: true },
                }))
              }
              onNextStage={() => setActiveStage('stage-4-action')}
            />
          ) : null}

          {activeStage === 'stage-4-action' ? (
            <Stage4ActionAndScenario
              perspective={perspective}
              blueprint={current.blueprint}
              actionSpec={current.actionSpec}
              optionA={current.scenarioOptionA}
              optionB={current.scenarioOptionB}
              candidates={candidateRowsForScenario}
              shaclViolationsCount={shaclResult.violations.length}
              selectedPolicyId={current.selectedPolicyId}
              stagePassed={stageSteps[3]?.passed ?? false}
              onUpdateActionSpec={(next) => commitState((prev) => ({ ...prev, actionSpec: next }))}
              onSelectPolicyDecision={(optionId) =>
                commitState((prev) => ({ ...prev, selectedPolicyId: optionId }))
              }
              onNextStage={() => setActiveStage('stage-5-harness')}
            />
          ) : null}

          {activeStage === 'stage-5-harness' ? (
            <Stage5AgentHarness
              perspective={perspective}
              harnessSpec={current.harnessSpec}
              presetProposals={current.presetProposals}
              onUpdateHarnessSpec={(next) =>
                commitState((prev) => ({ ...prev, harnessSpec: next }))
              }
              onEvaluationComplete={(nextTrace) =>
                setTrackStates((prev) => ({
                  ...prev,
                  [track]: { ...prev[track], lastHarnessTrace: nextTrace },
                }))
              }
              isExam={track === 'jinshiyuan-exam'}
              rubricChecks={rubricReport.items}
              rubricPassed={rubricReport.allPassed}
              onOpenExportModal={() => setExportModalOpen(true)}
            />
          ) : null}
        </main>

        <V3ReferenceRail
          open={referenceOpen}
          onClose={() => setReferenceOpen(false)}
          rubricChecks={rubricReport.items}
          trackTitle={trackTitle}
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
