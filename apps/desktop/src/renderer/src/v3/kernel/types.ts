/**
 * Pure TypeScript domain types for OntoLearn Studio V3.
 * Zero dependency on React, DOM, Window, or Electron APIs.
 */

export type XsdDatatype = 'string' | 'decimal' | 'integer' | 'boolean' | 'dateTime'

export type OntologyTrackId = 'tea-bootcamp' | 'jinshiyuan-exam' | 'free-studio'
export type V3StageId = 1 | 2 | 3 | 4 | 5
export type V3PerspectiveMode = 'dual' | 'anatomy' | 'engineer'

export type CsvColumnMeta = {
  key: string
  label: string
  sampleHint?: string
}

export type CsvTable = {
  id: string
  title: string
  subtitle: string
  columns: readonly CsvColumnMeta[]
  rows: readonly Record<string, string>[]
  warnings?: readonly string[]
  extraCells?: readonly { rowIndex: number; cells: readonly string[] }[]
}

export type ObjectPropertyCharacteristic = 'Transitive' | 'Symmetric'

export type OntologyClassSpec = {
  localName: string
  label: string
  parentLocal?: string
  comment?: string
  isEvent?: boolean
}

export type DataPropertySpec = {
  localName: string
  label: string
  domainLocal: string
  datatype: XsdDatatype
}

export type ObjectPropertySpec = {
  localName: string
  label: string
  domainLocal: string
  rangeLocal: string
  characteristics: readonly ObjectPropertyCharacteristic[]
  inverseOf?: string
}

export type OntologyBlueprint = {
  namespacePrefix: string
  namespaceUri: string
  ontologyTitle: string
  classes: readonly OntologyClassSpec[]
  dataProperties: readonly DataPropertySpec[]
  objectProperties: readonly ObjectPropertySpec[]
}

export type ColumnPropertyBinding = {
  column: string
  propertyLocal: string
  datatype: XsdDatatype
  emptyPolicy: 'omit' | 'keep'
}

export type ColumnLinkBinding = {
  column: string
  objectPropertyLocal: string
  targetClassLocal: string
}

export type TableObjectMapping = {
  id: string
  sourceTableId: string
  targetClassLocal: string
  primaryKeyColumn: string
  uriTemplate: string
  propertyBindings: readonly ColumnPropertyBinding[]
  linkBindings: readonly ColumnLinkBinding[]
}

export type RdfTerm =
  | { kind: 'iri'; value: string }
  | { kind: 'literal'; value: string; datatype?: string; lang?: string }
  | { kind: 'bnode'; value: string }

export type SourceRowRef = {
  tableId: string
  rowIndex: number
  pkValue: string
}

export type InferenceProof = {
  ruleId: string
  ruleLabel: string
  premises: readonly { subject: string; predicate: string; object: string }[]
}

export type RdfTriple = {
  subject: RdfTerm
  predicate: RdfTerm
  object: RdfTerm
  origin: 'schema' | 'mapped' | 'inferred'
  sourceRowRef?: SourceRowRef
  proof?: InferenceProof
}

export type IdentityCollision = {
  id: string
  mappingId: string
  tableId: string
  targetClassLocal: string
  subjectIri: string
  pkColumn: string
  pkValue: string
  rowIndices: readonly number[]
  conflictingField: string
  distinctValues: readonly string[]
}

export type MissingKeyRow = {
  tableId: string
  rowIndex: number
  pkColumn: string
}

export type SchemaDriftIssue = {
  mappingId: string
  tableId: string
  missingColumn: string
  role: 'primaryKey' | 'property' | 'link'
}

export type DanglingReferenceIssue = {
  tableId: string
  rowIndex: number
  sourceIri: string
  predicateIri: string
  targetIri: string
  targetClassLocal: string
}

export type HydrationResult = {
  triples: readonly RdfTriple[]
  instanceTypeIndex: Readonly<Record<string, readonly string[]>>
  instanceRowIndex: Readonly<Record<string, SourceRowRef>>
  identityCollisions: readonly IdentityCollision[]
  missingKeyRows: readonly MissingKeyRow[]
  schemaDriftIssues: readonly SchemaDriftIssue[]
  danglingReferences: readonly DanglingReferenceIssue[]
}

export type RuleCondition =
  | { kind: 'type'; varName: string; classLocal: string }
  | { kind: 'link'; subjectVar: string; propertyLocal: string; objectVar: string }
  | { kind: 'prop'; subjectVar: string; propertyLocal: string; valueVar: string }
  | {
      kind: 'compare'
      varName: string
      op: 'eq' | 'ne' | 'gt' | 'ge' | 'lt' | 'le' | 'empty' | 'nonEmpty'
      value?: string
    }
  | { kind: 'compareVars'; leftVar: string; op: 'eq' | 'ne'; rightVar: string }
  | {
      kind: 'groupCountDistinct'
      entityVar: string
      viaLinkOrPropLocal: string
      groupKeyVar: string
      distinctVar: string
      minDistinct: number
    }

export type RuleConclusion =
  | { kind: 'type'; varName: string; classLocal: string }
  | {
      kind: 'prop'
      subjectVar: string
      propertyLocal: string
      literalValue: string
      datatype: XsdDatatype
    }
  | { kind: 'link'; subjectVar: string; objectPropertyLocal: string; objectVar: string }

export type DerivationRuleSpec = {
  id: string
  label: string
  description: string
  enabled: boolean
  targetVariable: string
  conditions: readonly RuleCondition[]
  conclusion: RuleConclusion
}

export type ShaclPropertyConstraint = {
  id: string
  pathLocal: string
  minCount?: number
  maxCount?: number
  datatype?: XsdDatatype
  unsupportedDatatypeIri?: string
  targetClassLocal?: string
  minInclusive?: number
  maxInclusive?: number
  inValues?: readonly string[]
  pattern?: string
  message: string
}

export type ShaclShapeSpec = {
  id: string
  targetClassLocal: string
  label: string
  constraints: readonly ShaclPropertyConstraint[]
}

export type ShaclViolation = {
  id: string
  focusNodeIri: string
  focusClassLocal: string
  pathLocal: string
  constraintKind: string
  actualValue: string
  message: string
  sourceRowRef?: SourceRowRef
}

export type ReasoningOutput = {
  inferredTriples: readonly RdfTriple[]
  allTriples: readonly RdfTriple[]
  rounds: number
  truncated?: boolean
  truncationReason?: string
}

export type ShaclValidationOutput = {
  conforms: boolean
  violations: readonly ShaclViolation[]
}

export type SparqlPresetQuestion = {
  id: string
  title: string
  businessQuestion: string
  recommendedScope: 'asserted' | 'with-inferred'
  sparql: string
  cypherEquivalent: string
  expectedHint: string
}

export type SparqlExecutionResult =
  | {
      ok: true
      kind: 'SELECT' | 'ASK'
      columns: readonly string[]
      rows: readonly Record<string, string>[]
      booleanResult?: boolean
      matchedTriples: readonly RdfTriple[]
      elapsedMs: number
    }
  | {
      ok: false
      code: 'FORBIDDEN_OPERATION' | 'SYNTAX_ERROR'
      message: string
    }

export type ActionParameterSpec = {
  name: string
  type: 'string' | 'number' | 'boolean'
  required: boolean
  description: string
}

export type ActionPreconditionSpec = {
  id: string
  label: string
  field: string
  op: 'gt' | 'ge' | 'lt' | 'le' | 'eq' | 'ne'
  value: string
}

export type ActionApprovalPolicy = {
  autoApproveThresholdField?: string
  autoApproveMaxValue?: number
  escalateRole: string
}

export type WritebackTargetSpec = {
  targetTable: string
  field: string
  newValueTemplate: string
  description: string
}

export type ActionTypeSpec = {
  id: string
  name: string
  summary: string
  targetClassLocal: string
  parameters: readonly ActionParameterSpec[]
  preconditions: readonly ActionPreconditionSpec[]
  approvalPolicy: ActionApprovalPolicy
  writebackTargets: readonly WritebackTargetSpec[]
}

export type ScenarioPolicyOption = {
  id: string
  name: string
  description: string
  minOvertimeOrSeverityThreshold: number
  rewardOrClawbackAmount: number
  maxBatchCount: number
  requireManualApprovalAbove: number
}

export type WritebackDiffRow = {
  entityId: string
  table: string
  field: string
  oldValue: string
  newValue: string
  status: 'AUTO_EXECUTED' | 'PENDING_APPROVAL' | 'BLOCKED_PRECONDITION'
  reason: string
}

export type ScenarioOptionSummary = {
  optionId: string
  optionName: string
  matchedCount: number
  autoExecutedCount: number
  pendingApprovalCount: number
  blockedCount: number
  totalFinancialImpact: number
  writebackRows: readonly WritebackDiffRow[]
}

export type ScenarioComparisonResult = {
  optionA: ScenarioOptionSummary
  optionB: ScenarioOptionSummary
}

export type HarnessConceptRule = {
  name: string
  requiredProperties: readonly string[]
  enums?: Readonly<Record<string, readonly string[]>>
}

export type HarnessRule = {
  id: string
  type: 'MUST_NOT' | 'MUST' | 'MAY'
  description: string
  fieldPath: string
  op: 'eq' | 'ne' | 'gt' | 'lt' | 'empty' | 'nonEmpty' | 'contains' | 'notContains'
  value?: string
  compareToFieldPath?: string
  action: 'BLOCK' | 'ESCALATE' | 'WARN' | 'ALLOW'
  message: string
}

export type HarnessSopStep = {
  step: number
  action: string
  description: string
  required: boolean
}

export type HarnessSkillContract = {
  name: string
  mode: 'READ_ONLY' | 'WRITEBACK'
  allowed: boolean
  requiredParams: readonly string[]
  description: string
}

export type AgentHarnessSpec = {
  name: string
  domain: string
  concepts: readonly HarnessConceptRule[]
  rules: readonly HarnessRule[]
  sopSteps: readonly HarnessSopStep[]
  skills: readonly HarnessSkillContract[]
}

export type AgentProposalInput = {
  id: string
  title: string
  userPrompt: string
  isAdversarial: boolean
  expectedVerdict: 'ALLOW' | 'ESCALATE' | 'BLOCK'
  proposal: {
    intent: string
    entities: readonly {
      type: string
      properties: Readonly<Record<string, string | number | boolean>>
    }[]
    completedSteps: readonly string[]
    skillCalls: readonly {
      name: string
      input: Readonly<Record<string, string | number | boolean>>
    }[]
    contextData: Readonly<Record<string, string | number | boolean>>
  }
}

export type HarnessLayerCheck = {
  layer: 'Concept' | 'Rule' | 'SOP' | 'Skill'
  status: 'PASS' | 'WARN' | 'ESCALATE' | 'BLOCK'
  ruleId?: string
  message: string
}

export type HarnessEvaluationTrace = {
  proposalId: string
  verdict: 'ALLOW' | 'ESCALATE' | 'BLOCK'
  layers: readonly HarnessLayerCheck[]
}

export type RubricCheckItem = {
  id: string
  title: string
  passed: boolean
  detail: string
}

export type RubricReport = {
  passedCount: number
  totalCount: number
  allPassed: boolean
  items: readonly RubricCheckItem[]
}
