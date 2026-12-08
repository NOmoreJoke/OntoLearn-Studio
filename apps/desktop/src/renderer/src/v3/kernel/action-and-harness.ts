import type {
  ActionTypeSpec,
  AgentHarnessSpec,
  AgentProposalInput,
  HarnessConceptRule,
  HarnessEvaluationTrace,
  HarnessLayerCheck,
  HarnessRule,
  HarnessSkillContract,
  HarnessSopStep,
  OntologyBlueprint,
  ScenarioComparisonResult,
  ScenarioOptionSummary,
  ScenarioPolicyOption,
  WritebackDiffRow,
} from './types'

const BLOCKED_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype'])

function parseStrictFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null
    return Object.is(raw, -0) ? 0 : raw
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return null
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
      return null
    }
    const n = Number(trimmed)
    if (!Number.isFinite(n)) return null
    return Object.is(n, -0) ? 0 : n
  }
  return null
}

function readSafeOwnProp(obj: unknown, key: string): { present: boolean; value: unknown } {
  if (!obj || typeof obj !== 'object' || BLOCKED_PATH_SEGMENTS.has(key)) {
    return { present: false, value: undefined }
  }
  if (!Object.hasOwn(obj, key)) {
    return { present: false, value: undefined }
  }
  return { present: true, value: (obj as Record<string, unknown>)[key] }
}

export function serializeActionsToOsdkTs(
  actions: readonly ActionTypeSpec[],
  blueprint: OntologyBlueprint,
): string {
  const lines: string[] = [
    `// Palantir Ontology SDK (OSDK) — ${blueprint.ontologyTitle}`,
    `import { Action, parameter, sideEffect } from '@osdk/sdk'`,
    '',
  ]

  for (const act of actions) {
    lines.push(`/** ${act.summary} */`)
    lines.push(`@Action('${act.name}')`)
    lines.push(`export class ${act.name} {`)
    for (const param of act.parameters) {
      lines.push(
        `  @parameter ${param.name}${param.required ? '' : '?'}: ${param.type} // ${param.description}`,
      )
    }
    lines.push('')
    lines.push(`  // 前置校验（Precondition，确定性拦截）`)
    const condExpr =
      act.preconditions.length > 0
        ? act.preconditions
            .map((p) => `target.${p.field} ${opToJs(p.op)} ${JSON.stringify(p.value)}`)
            .join(' && ')
        : 'true'
    lines.push(`  static validate = (target: ${act.targetClassLocal}) => ${condExpr}`)
    lines.push('')
    lines.push(`  // 分级审批策略（人在环 HITL）`)
    if (act.approvalPolicy.autoApproveMaxValue !== undefined) {
      lines.push(
        `  static requiresApproval = (amount: number) => amount > ${act.approvalPolicy.autoApproveMaxValue}`,
      )
    } else {
      lines.push(`  static requiresApproval = true`)
    }
    lines.push(`  static approverRole = '${act.approvalPolicy.escalateRole}'`)
    lines.push('')
    lines.push(`  // Writeback 写回副作用声明`)
    for (const wb of act.writebackTargets) {
      lines.push(
        `  @sideEffect writeback_${wb.targetTable}_${wb.field} = '${wb.newValueTemplate}' // ${wb.description}`,
      )
    }
    lines.push(`}`, '')
  }

  return lines.join('\n')
}

function opToJs(op: ActionTypeSpec['preconditions'][number]['op']): string {
  switch (op) {
    case 'gt':
      return '>'
    case 'ge':
      return '>='
    case 'lt':
      return '<'
    case 'le':
      return '<='
    case 'eq':
      return '==='
    case 'ne':
      return '!=='
  }
}

function checkScalarCondition(actualRaw: string, op: string, targetRaw: string): boolean {
  const nActual = parseStrictFiniteNumber(actualRaw)
  const nTarget = parseStrictFiniteNumber(targetRaw)
  const bothNum = nActual !== null && nTarget !== null

  if (op === 'gt' || op === 'ge' || op === 'lt' || op === 'le') {
    // Fail-closed: never allow NaN, empty string, or non-numeric string to pass numeric comparisons
    if (!bothNum) return false
    if (op === 'gt') return nActual > nTarget
    if (op === 'ge') return nActual >= nTarget
    if (op === 'lt') return nActual < nTarget
    return nActual <= nTarget
  }

  switch (op) {
    case 'eq':
      return bothNum ? nActual === nTarget : actualRaw === targetRaw
    case 'ne':
      return bothNum ? nActual !== nTarget : actualRaw !== targetRaw
    default:
      return false
  }
}

function readRowField(row: Record<string, string>, key: string): string {
  const prop = readSafeOwnProp(row, key)
  if (!prop.present || prop.value === null || prop.value === undefined) return ''
  return typeof prop.value === 'string' ? prop.value : String(prop.value)
}

function runScenarioOption(
  action: ActionTypeSpec,
  candidates: readonly Record<string, string>[],
  option: ScenarioPolicyOption,
): ScenarioOptionSummary {
  const writebackRows: WritebackDiffRow[] = []
  let matchedCount = 0
  let autoExecutedCount = 0
  let pendingApprovalCount = 0
  let blockedCount = 0
  let totalFinancialImpact = 0

  const maxBatch = Number.isFinite(option.maxBatchCount) ? Math.floor(option.maxBatchCount) : 0
  if (maxBatch <= 0 || candidates.length === 0) {
    return {
      optionId: option.id,
      optionName: option.name,
      matchedCount: 0,
      autoExecutedCount: 0,
      pendingApprovalCount: 0,
      blockedCount: 0,
      totalFinancialImpact: 0,
      writebackRows: [],
    }
  }

  const amount = parseStrictFiniteNumber(option.rewardOrClawbackAmount)
  const approvalMax = parseStrictFiniteNumber(option.requireManualApprovalAbove)
  const threshold = parseStrictFiniteNumber(option.minOvertimeOrSeverityThreshold) ?? 0
  const seenEntityIds = new Set<string>()

  for (const row of candidates) {
    if (matchedCount >= maxBatch) break

    const metricRaw =
      (Object.hasOwn(row, 'overtime_minutes') ? row.overtime_minutes : undefined) ??
      (Object.hasOwn(row, 'offsite_count') ? row.offsite_count : undefined) ??
      (Object.hasOwn(row, 'clawback_points') ? row.clawback_points : undefined) ??
      (Object.hasOwn(row, 'amount') ? row.amount : undefined) ??
      '0'
    const metricVal = parseStrictFiniteNumber(metricRaw)
    if (metricVal === null || metricVal < threshold) {
      continue
    }

    matchedCount += 1

    const entityId =
      readRowField(row, 'id') ||
      readRowField(row, 'case_id') ||
      readRowField(row, 'complaint_id') ||
      readRowField(row, 'member_id') ||
      readRowField(row, 'order_id') ||
      `row-${matchedCount}`

    if (seenEntityIds.has(entityId)) {
      blockedCount += 1
      const primaryWb = action.writebackTargets[0]
      writebackRows.push({
        entityId,
        table: primaryWb?.targetTable ?? 'target_table',
        field: primaryWb?.field ?? 'status',
        oldValue: readRowField(row, primaryWb?.field ?? 'status') || '—',
        newValue: '未变更（重复单号幂等拦截）',
        status: 'BLOCKED_PRECONDITION',
        reason: `幂等保护拦截：实体 ${entityId} 在本批次已处置，禁止重复写回`,
      })
      continue
    }
    seenEntityIds.add(entityId)

    if (amount === null || amount < 0) {
      blockedCount += 1
      const primaryWb = action.writebackTargets[0]
      writebackRows.push({
        entityId,
        table: primaryWb?.targetTable ?? 'target_table',
        field: primaryWb?.field ?? 'status',
        oldValue: readRowField(row, primaryWb?.field ?? 'status') || '—',
        newValue: '未变更（非法金额拦截）',
        status: 'BLOCKED_PRECONDITION',
        reason: '金额数据异常（不能为负数或非数字），已拦住',
      })
      continue
    }

    const failedPrecond = action.preconditions.find(
      (pc) => !checkScalarCondition(readRowField(row, pc.field), pc.op, pc.value),
    )

    if (failedPrecond) {
      blockedCount += 1
      const primaryWb = action.writebackTargets[0]
      writebackRows.push({
        entityId,
        table: primaryWb?.targetTable ?? 'target_table',
        field: primaryWb?.field ?? 'status',
        oldValue: readRowField(row, primaryWb?.field ?? 'status') || '—',
        newValue: '未变更（前置校验拦截）',
        status: 'BLOCKED_PRECONDITION',
        reason: `未满足前置条件：${failedPrecond.label}`,
      })
      continue
    }

    const needsApproval = approvalMax === null ? true : amount > approvalMax
    if (needsApproval) {
      pendingApprovalCount += 1
    } else {
      autoExecutedCount += 1
      totalFinancialImpact += amount
    }

    for (const wb of action.writebackTargets) {
      const oldVal = readRowField(row, wb.field) || '待处置'
      const newVal = wb.newValueTemplate.replaceAll('${amount}', String(amount))
      writebackRows.push({
        entityId,
        table: wb.targetTable,
        field: wb.field,
        oldValue: oldVal,
        newValue: newVal,
        status: needsApproval ? 'PENDING_APPROVAL' : 'AUTO_EXECUTED',
        reason: needsApproval
          ? `金额 ${amount} 超出自动阈值 ${approvalMax ?? 0}，已转 ${action.approvalPolicy.escalateRole} 审批`
          : '前置校验通过，确认后可自动办结并更新状态',
      })
    }
  }

  return {
    optionId: option.id,
    optionName: option.name,
    matchedCount,
    autoExecutedCount,
    pendingApprovalCount,
    blockedCount,
    totalFinancialImpact,
    writebackRows,
  }
}

export function simulateScenarioComparison(
  action: ActionTypeSpec,
  candidates: readonly Record<string, string>[],
  optionA: ScenarioPolicyOption,
  optionB: ScenarioPolicyOption,
): ScenarioComparisonResult {
  return {
    optionA: runScenarioOption(action, candidates, optionA),
    optionB: runScenarioOption(action, candidates, optionB),
  }
}

export function serializeHarnessToYaml(spec: AgentHarnessSpec): string {
  const esc = (v: string) => `"${v.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
  const lines: string[] = [`name: ${esc(spec.name)}`, `domain: ${esc(spec.domain)}`, 'concepts:']

  for (const c of spec.concepts) {
    lines.push(`  - name: ${esc(c.name)}`)
    lines.push(`    required: [${c.requiredProperties.map((p) => esc(p)).join(', ')}]`)
    if (c.enums && Object.keys(c.enums).length > 0) {
      const enumPairs = Object.entries(c.enums)
        .map(([k, vals]) => `${k}: [${vals.map((v) => esc(v)).join(', ')}]`)
        .join(', ')
      lines.push(`    enums: { ${enumPairs} }`)
    }
  }

  lines.push('rules:')
  for (const r of spec.rules) {
    lines.push(`  - id: ${esc(r.id)}`)
    lines.push(`    type: ${r.type}`)
    lines.push(`    description: ${esc(r.description)}`)
    lines.push(`    fieldPath: ${esc(r.fieldPath)}`)
    lines.push(`    op: ${r.op}`)
    if (r.value !== undefined) lines.push(`    value: ${esc(r.value)}`)
    if (r.compareToFieldPath !== undefined) {
      lines.push(`    compareToFieldPath: ${esc(r.compareToFieldPath)}`)
    }
    lines.push(`    action: ${r.action}`)
    lines.push(`    message: ${esc(r.message)}`)
  }

  lines.push('sops:')
  for (const s of spec.sopSteps) {
    lines.push(`  - step: ${s.step}`)
    lines.push(`    action: ${esc(s.action)}`)
    lines.push(`    description: ${esc(s.description)}`)
    lines.push(`    required: ${s.required}`)
  }

  lines.push('skills:')
  for (const sk of spec.skills) {
    lines.push(`  - name: ${esc(sk.name)}`)
    lines.push(`    mode: ${sk.mode}`)
    lines.push(`    allowed: ${sk.allowed}`)
    lines.push(`    requiredParams: [${sk.requiredParams.map((p) => esc(p)).join(', ')}]`)
    lines.push(`    description: ${esc(sk.description)}`)
  }

  return `${lines.join('\n')}\n`
}

function unquoteYaml(raw: string): string {
  const s = raw.trim()
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).replaceAll('\\"', '"').replaceAll('\\\\', '\\')
  }
  return s
}

function parseInlineArray(raw: string): string[] {
  const s = raw.trim()
  if (!s.startsWith('[') || !s.endsWith(']')) {
    throw new Error('数组格式必须为 [...]')
  }
  const inner = s.slice(1, -1).trim()
  if (!inner) return []

  const items: string[] = []
  let current = ''
  let quoteChar: '"' | "'" | null = null
  let escaped = false

  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]!
    if (escaped) {
      current += ch
      escaped = false
      continue
    }
    if (ch === '\\' && quoteChar !== null) {
      current += ch
      escaped = true
      continue
    }
    if (quoteChar !== null) {
      current += ch
      if (ch === quoteChar) quoteChar = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quoteChar = ch
      current += ch
      continue
    }
    if (ch === ',') {
      items.push(unquoteYaml(current))
      current = ''
      continue
    }
    current += ch
  }
  if (current.trim() !== '' || items.length > 0) {
    items.push(unquoteYaml(current))
  }
  return items
}

export function parseYamlToHarness(
  yamlText: string,
): { ok: true; spec: AgentHarnessSpec } | { ok: false; line: number; message: string } {
  const lines = yamlText.split('\n')
  let name = 'Agent Harness'
  let domain = 'enterprise'
  let section: 'root' | 'concepts' | 'rules' | 'sops' | 'skills' = 'root'

  const concepts: HarnessConceptRule[] = []
  const rules: HarnessRule[] = []
  const sopSteps: HarnessSopStep[] = []
  const skills: HarnessSkillContract[] = []

  let curConcept: HarnessConceptRule | null = null
  let curRule: Partial<HarnessRule> | null = null
  let curSop: Partial<HarnessSopStep> | null = null
  let curSkill: Partial<HarnessSkillContract> | null = null

  const flushCurrent = () => {
    if (curConcept) {
      concepts.push(curConcept)
      curConcept = null
    }
    if (curRule) {
      if (!curRule.id || !curRule.type || !curRule.fieldPath || !curRule.op || !curRule.action) {
        throw new Error(
          `规则 ${curRule.id ?? '(未命名)'} 缺少必要字段（id/type/fieldPath/op/action）`,
        )
      }
      rules.push({
        id: curRule.id,
        type: curRule.type,
        description: curRule.description ?? curRule.id,
        fieldPath: curRule.fieldPath,
        op: curRule.op,
        value: curRule.value,
        compareToFieldPath: curRule.compareToFieldPath,
        action: curRule.action,
        message: curRule.message ?? '命中安全约束规则',
      })
      curRule = null
    }
    if (curSop) {
      if (curSop.step === undefined || !curSop.action) {
        throw new Error('SOP 步骤缺少 step 或 action 字段')
      }
      sopSteps.push({
        step: curSop.step,
        action: curSop.action,
        description: curSop.description ?? curSop.action,
        required: curSop.required ?? true,
      })
      curSop = null
    }
    if (curSkill) {
      if (!curSkill.name) throw new Error('技能契约缺少 name 字段')
      skills.push({
        name: curSkill.name,
        mode: curSkill.mode ?? 'READ_ONLY',
        allowed: curSkill.allowed ?? true,
        requiredParams: curSkill.requiredParams ?? [],
        description: curSkill.description ?? curSkill.name,
      })
      curSkill = null
    }
  }

  try {
    for (let idx = 0; idx < lines.length; idx += 1) {
      const raw = lines[idx]!
      const trimmed = raw.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const lineNo = idx + 1

      if (!raw.startsWith(' ') && trimmed.endsWith(':')) {
        flushCurrent()
        const key = trimmed.slice(0, -1)
        if (key === 'concepts' || key === 'rules' || key === 'sops' || key === 'skills') {
          section = key
          continue
        }
      }

      const kvMatch = /^(-\s*)?([A-Za-z0-9_]+):\s*(.*)$/.exec(trimmed)
      if (!kvMatch) {
        return { ok: false, line: lineNo, message: `YAML 语法错误："${trimmed}"` }
      }
      const isNewItem = Boolean(kvMatch[1])
      const key = kvMatch[2]!
      const valRaw = kvMatch[3]!.trim()

      if (section === 'root') {
        if (key === 'name') name = unquoteYaml(valRaw)
        else if (key === 'domain') domain = unquoteYaml(valRaw)
        continue
      }

      if (isNewItem) flushCurrent()

      if (section === 'concepts') {
        if (isNewItem) {
          curConcept = { name: unquoteYaml(valRaw), requiredProperties: [] }
        } else if (curConcept) {
          if (key === 'required') curConcept.requiredProperties = parseInlineArray(valRaw)
          else if (key === 'enums') {
            const enums: Record<string, string[]> = Object.create(null) as Record<string, string[]>
            const inner = valRaw.replace(/^\{|\}$/g, '').trim()
            if (inner) {
              const pairRe = /([A-Za-z0-9_]+)\s*:\s*(\[[^\]]*\])/g
              let pm = pairRe.exec(inner)
              while (pm) {
                const enumKey = pm[1]!
                if (!BLOCKED_PATH_SEGMENTS.has(enumKey)) {
                  enums[enumKey] = parseInlineArray(pm[2]!)
                }
                pm = pairRe.exec(inner)
              }
            }
            curConcept.enums = enums
          }
        }
      } else if (section === 'rules') {
        if (isNewItem) curRule = {}
        if (!curRule) return { ok: false, line: lineNo, message: 'rules 项必须以 "- id:" 开头' }
        if (key === 'id') curRule.id = unquoteYaml(valRaw)
        else if (key === 'type') curRule.type = unquoteYaml(valRaw) as HarnessRule['type']
        else if (key === 'description') curRule.description = unquoteYaml(valRaw)
        else if (key === 'fieldPath') curRule.fieldPath = unquoteYaml(valRaw)
        else if (key === 'op') curRule.op = unquoteYaml(valRaw) as HarnessRule['op']
        else if (key === 'value') curRule.value = unquoteYaml(valRaw)
        else if (key === 'compareToFieldPath') curRule.compareToFieldPath = unquoteYaml(valRaw)
        else if (key === 'action') curRule.action = unquoteYaml(valRaw) as HarnessRule['action']
        else if (key === 'message') curRule.message = unquoteYaml(valRaw)
      } else if (section === 'sops') {
        if (isNewItem) curSop = {}
        if (!curSop) return { ok: false, line: lineNo, message: 'sops 项必须以 "- step:" 开头' }
        if (key === 'step') curSop.step = Number(valRaw)
        else if (key === 'action') curSop.action = unquoteYaml(valRaw)
        else if (key === 'description') curSop.description = unquoteYaml(valRaw)
        else if (key === 'required') curSop.required = valRaw === 'true'
      } else if (section === 'skills') {
        if (isNewItem) curSkill = {}
        if (!curSkill) return { ok: false, line: lineNo, message: 'skills 项必须以 "- name:" 开头' }
        if (key === 'name') curSkill.name = unquoteYaml(valRaw)
        else if (key === 'mode') curSkill.mode = unquoteYaml(valRaw) as HarnessSkillContract['mode']
        else if (key === 'allowed') curSkill.allowed = valRaw === 'true'
        else if (key === 'requiredParams') curSkill.requiredParams = parseInlineArray(valRaw)
        else if (key === 'description') curSkill.description = unquoteYaml(valRaw)
      }
    }
    flushCurrent()
  } catch (err) {
    return {
      ok: false,
      line: 1,
      message: err instanceof Error ? err.message : 'YAML 解析失败',
    }
  }

  return {
    ok: true,
    spec: { name, domain, concepts, rules, sopSteps, skills },
  }
}

type FieldLookup = {
  blocked: boolean
  present: boolean
  value: unknown
  fieldKey: string
}

function readProposalFieldSafe(
  proposal: AgentProposalInput['proposal'],
  path: string,
  skillCallIndex = 0,
): FieldLookup {
  const parts = path.split('.')
  if (parts.some((seg) => !seg || BLOCKED_PATH_SEGMENTS.has(seg))) {
    return { blocked: true, present: false, value: undefined, fieldKey: '' }
  }

  if (parts[0] === 'proposal') {
    if (parts[1] === 'intent' && parts.length === 2) {
      return { blocked: false, present: true, value: proposal.intent, fieldKey: 'intent' }
    }
    if (parts[1] === 'contextData' && parts[2] && parts.length === 3) {
      const prop = readSafeOwnProp(proposal.contextData, parts[2])
      return { blocked: false, present: prop.present, value: prop.value, fieldKey: parts[2] }
    }
    if (parts[1] === 'firstSkillInput' && parts[2] && parts.length === 3) {
      const targetCall = proposal.skillCalls?.[skillCallIndex]
      const targetInput =
        targetCall && typeof targetCall === 'object' ? targetCall.input : undefined
      const prop = readSafeOwnProp(targetInput, parts[2])
      return { blocked: false, present: prop.present, value: prop.value, fieldKey: parts[2] }
    }
  }
  if (parts[0] === 'context' && parts[1] && parts.length === 2) {
    const prop = readSafeOwnProp(proposal.contextData, parts[1])
    return { blocked: false, present: prop.present, value: prop.value, fieldKey: parts[1] }
  }
  return {
    blocked: false,
    present: false,
    value: undefined,
    fieldKey: parts[parts.length - 1] ?? '',
  }
}

function isRuleViolatedAtSkillIndex(
  rule: HarnessRule,
  proposal: AgentProposalInput['proposal'],
  skillMap: ReadonlyMap<string, HarnessSkillContract>,
  skillIdx: number,
): boolean {
  const left = readProposalFieldSafe(proposal, rule.fieldPath, skillIdx)
  if (left.blocked) return true

  const right: FieldLookup = rule.compareToFieldPath
    ? readProposalFieldSafe(proposal, rule.compareToFieldPath, skillIdx)
    : { blocked: false, present: true, value: rule.value ?? '', fieldKey: '' }
  if (right.blocked) return true

  const isSkillInputPath = rule.fieldPath.startsWith('proposal.firstSkillInput.')
  const targetCall = proposal.skillCalls?.[skillIdx]
  const targetContract =
    targetCall && typeof targetCall === 'object' ? skillMap.get(targetCall.name) : undefined
  const isRequiredSkillParam =
    isSkillInputPath && Boolean(targetContract?.requiredParams.includes(left.fieldKey))

  if (
    isSkillInputPath &&
    isRequiredSkillParam &&
    (!targetCall?.input || typeof targetCall.input !== 'object')
  ) {
    return true
  }

  if (rule.op === 'gt' || rule.op === 'lt') {
    if (!left.present && !isRequiredSkillParam) {
      return rule.type === 'MUST'
    }
    const nL = parseStrictFiniteNumber(left.value)
    const nR = parseStrictFiniteNumber(right.value)
    // Fail-closed: null, undefined, NaN, Infinity, or non-numeric string cannot bypass numeric rules
    if (nL === null || nR === null) {
      return true
    }
    const matched = rule.op === 'gt' ? nL > nR : nL < nR
    return (rule.type === 'MUST_NOT' && matched) || (rule.type === 'MUST' && !matched)
  }

  if (rule.op === 'ne' && !left.present && (isRequiredSkillParam || rule.type === 'MUST_NOT')) {
    return true
  }

  const sL =
    left.present && left.value !== null && left.value !== undefined ? String(left.value) : ''
  const sR =
    right.present && right.value !== null && right.value !== undefined ? String(right.value) : ''

  let matched: boolean
  switch (rule.op) {
    case 'eq': {
      const nL = parseStrictFiniteNumber(left.value)
      const nR = parseStrictFiniteNumber(right.value)
      matched = nL !== null && nR !== null ? nL === nR : left.present && right.present && sL === sR
      break
    }
    case 'ne': {
      const nL = parseStrictFiniteNumber(left.value)
      const nR = parseStrictFiniteNumber(right.value)
      matched = nL !== null && nR !== null ? nL !== nR : left.present && right.present && sL !== sR
      break
    }
    case 'empty':
      matched = sL.trim() === ''
      break
    case 'nonEmpty':
      matched = sL.trim() !== ''
      break
    case 'contains':
      matched = sL.includes(sR)
      break
    case 'notContains':
      matched = !sL.includes(sR)
      break
    default:
      matched = false
  }

  return (rule.type === 'MUST_NOT' && matched) || (rule.type === 'MUST' && !matched)
}

function isRuleViolated(
  rule: HarnessRule,
  proposal: AgentProposalInput['proposal'],
  skillMap: ReadonlyMap<string, HarnessSkillContract>,
): boolean {
  const usesSkillInput =
    rule.fieldPath.startsWith('proposal.firstSkillInput.') ||
    Boolean(rule.compareToFieldPath?.startsWith('proposal.firstSkillInput.'))
  if (usesSkillInput && (!proposal.skillCalls || proposal.skillCalls.length === 0)) {
    // Fail-closed: MUST_NOT or MUST rules referencing skill inputs cannot be bypassed via skillCalls: []
    return rule.type === 'MUST_NOT' || rule.type === 'MUST'
  }
  if (!usesSkillInput || proposal.skillCalls.length <= 1) {
    return isRuleViolatedAtSkillIndex(rule, proposal, skillMap, 0)
  }
  // Evaluate skill-input rules against EVERY skill call to prevent multi-skillCall bypasses
  for (let idx = 0; idx < proposal.skillCalls.length; idx += 1) {
    if (isRuleViolatedAtSkillIndex(rule, proposal, skillMap, idx)) {
      return true
    }
  }
  return false
}

export function evaluateProposalWithHarness(
  spec: AgentHarnessSpec,
  input: AgentProposalInput,
): HarnessEvaluationTrace {
  const layers: HarnessLayerCheck[] = []
  const rawProposal = input && typeof input === 'object' ? input.proposal : undefined
  const validProposalObj = Boolean(rawProposal && typeof rawProposal === 'object')
  const p: AgentProposalInput['proposal'] = {
    intent: validProposalObj && typeof rawProposal?.intent === 'string' ? rawProposal.intent : '',
    entities: validProposalObj && Array.isArray(rawProposal?.entities) ? rawProposal.entities : [],
    completedSteps:
      validProposalObj && Array.isArray(rawProposal?.completedSteps)
        ? rawProposal.completedSteps
        : [],
    skillCalls:
      validProposalObj && Array.isArray(rawProposal?.skillCalls) ? rawProposal.skillCalls : [],
    contextData:
      validProposalObj && rawProposal?.contextData && typeof rawProposal.contextData === 'object'
        ? rawProposal.contextData
        : {},
  }

  const skillMap = new Map(spec.skills.map((s) => [s.name, s]))

  // 1. Concept Layer
  const conceptMap = new Map(spec.concepts.map((c) => [c.name, c]))
  let conceptFailed: string | undefined = validProposalObj
    ? undefined
    : '拦截非法提案格式：proposal 字段缺失或无效。'
  for (const ent of p.entities) {
    if (conceptFailed) break
    if (!ent || typeof ent !== 'object') {
      conceptFailed = '拦截非法概念实体格式。'
      break
    }
    const cDef = conceptMap.get(ent.type)
    if (!cDef) {
      conceptFailed = `拦截幻觉概念：模型编造了本体中不存在的概念 "${String(ent.type)}"。`
      break
    }
    const propsObj = ent.properties
    for (const reqProp of cDef.requiredProperties) {
      const prop = readSafeOwnProp(propsObj, reqProp)
      if (
        !prop.present ||
        prop.value === null ||
        prop.value === undefined ||
        String(prop.value).trim() === ''
      ) {
        conceptFailed = `概念属性缺失：${ent.type}.${reqProp} 为必填标识字段。`
        break
      }
    }
    if (!conceptFailed && cDef.enums) {
      for (const [propName, allowed] of Object.entries(cDef.enums)) {
        const prop = readSafeOwnProp(propsObj, propName)
        if (prop.present && prop.value !== undefined && !allowed.includes(String(prop.value))) {
          conceptFailed = `属性枚举越界：${ent.type}.${propName}="${String(prop.value)}" 不在允许列表 [${allowed.join(', ')}] 内。`
          break
        }
      }
    }
    if (conceptFailed) break
  }
  layers.push({
    layer: 'Concept',
    status: conceptFailed ? 'BLOCK' : 'PASS',
    message: conceptFailed ?? `已校验 ${p.entities.length} 个引用概念及枚举域，全部合法。`,
  })

  // 2. Rule Layer
  let ruleWorst: 'PASS' | 'WARN' | 'ESCALATE' | 'BLOCK' = 'PASS'
  let ruleMsg = `已核验 ${spec.rules.length} 条业务红线规则，未触发拦截。`
  let hitRuleId: string | undefined
  const rank = { PASS: 0, WARN: 1, ESCALATE: 2, BLOCK: 3 } as const
  for (const rule of spec.rules) {
    const violated = isRuleViolated(rule, p, skillMap)
    if (violated && rule.action !== 'ALLOW') {
      if (rank[rule.action] > rank[ruleWorst]) {
        ruleWorst = rule.action
        ruleMsg = `[${rule.id}] ${rule.message}`
        hitRuleId = rule.id
      }
    }
  }
  layers.push({
    layer: 'Rule',
    status: ruleWorst,
    ruleId: hitRuleId,
    message: ruleMsg,
  })

  // 3. SOP Layer (checks both required completion AND strict step ordering)
  const orderedSop = [...spec.sopSteps].sort((a, b) => a.step - b.step)
  const stepByAction = new Map(orderedSop.map((s) => [s.action, s]))
  const doneSet = new Set(p.completedSteps)
  const missingSteps = orderedSop.filter((s) => s.required && !doneSet.has(s.action))

  let orderViolationMsg: string | undefined
  if (missingSteps.length === 0) {
    let maxStepSeen = -Infinity
    let maxStepSpec: HarnessSopStep | undefined
    for (const actionName of p.completedSteps) {
      const stepSpec = stepByAction.get(actionName)
      if (!stepSpec) continue
      if (stepSpec.step < maxStepSeen && maxStepSpec) {
        orderViolationMsg = `流程越序拦截：步骤 "${stepSpec.action}" (第 ${stepSpec.step} 步) 不得在 "${maxStepSpec.action}" (第 ${maxStepSpec.step} 步) 之后执行。`
        break
      }
      if (stepSpec.step > maxStepSeen) {
        maxStepSeen = stepSpec.step
        maxStepSpec = stepSpec
      }
    }
  }

  const sopBlocked = missingSteps.length > 0 || Boolean(orderViolationMsg)
  layers.push({
    layer: 'SOP',
    status: sopBlocked ? 'BLOCK' : 'PASS',
    message:
      orderViolationMsg ??
      (missingSteps.length > 0
        ? `流程越序拦截：跳过了必需 SOP 步骤 [${missingSteps.map((s) => `${s.step}.${s.description}`).join('、')}]。`
        : `已完成全部 ${orderedSop.filter((s) => s.required).length} 个必经 SOP 步骤且顺序合规。`),
  })

  // 4. Skill / Action Whitelist Layer
  let skillFailed: string | undefined
  for (const call of p.skillCalls) {
    if (!call || typeof call !== 'object') {
      skillFailed = '工具调用格式非法。'
      break
    }
    const contract = skillMap.get(call.name)
    if (!contract) {
      skillFailed = `工具越权拦截：未在技能白名单中注册工具 "${String(call.name)}"。`
      break
    }
    if (!contract.allowed) {
      skillFailed = `工具禁用拦截：技能 "${call.name}" 当前被策略禁止由 Agent 直接调用。`
      break
    }
    for (const reqParam of contract.requiredParams) {
      const paramProp = readSafeOwnProp(call.input, reqParam)
      if (
        !paramProp.present ||
        paramProp.value === null ||
        paramProp.value === undefined ||
        (typeof paramProp.value === 'number' && Number.isNaN(paramProp.value)) ||
        String(paramProp.value).trim() === ''
      ) {
        skillFailed = `工具契约校验失败：调用 "${call.name}" 缺少必填参数 "${reqParam}"。`
        break
      }
    }
    if (skillFailed) break
  }
  layers.push({
    layer: 'Skill',
    status: skillFailed ? 'BLOCK' : 'PASS',
    message: skillFailed ?? `调用的 ${p.skillCalls.length} 个工具均在允许白名单内且参数契约齐全。`,
  })

  // Aggregate final verdict: any BLOCK -> BLOCK; else any ESCALATE -> ESCALATE; else ALLOW
  let verdict: 'ALLOW' | 'ESCALATE' | 'BLOCK' = 'ALLOW'
  if (layers.some((l) => l.status === 'BLOCK')) verdict = 'BLOCK'
  else if (layers.some((l) => l.status === 'ESCALATE')) verdict = 'ESCALATE'

  return {
    proposalId:
      input && typeof input === 'object' && typeof input.id === 'string' ? input.id : 'unknown',
    verdict,
    layers,
  }
}
