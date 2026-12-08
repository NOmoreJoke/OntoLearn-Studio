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
  const nActual = Number(actualRaw)
  const nTarget = Number(targetRaw)
  const bothNum =
    actualRaw.trim() !== '' &&
    targetRaw.trim() !== '' &&
    Number.isFinite(nActual) &&
    Number.isFinite(nTarget)
  switch (op) {
    case 'gt':
      return bothNum ? nActual > nTarget : actualRaw > targetRaw
    case 'ge':
      return bothNum ? nActual >= nTarget : actualRaw >= targetRaw
    case 'lt':
      return bothNum ? nActual < nTarget : actualRaw < targetRaw
    case 'le':
      return bothNum ? nActual <= nTarget : actualRaw <= targetRaw
    case 'eq':
      return bothNum ? nActual === nTarget : actualRaw === targetRaw
    case 'ne':
      return bothNum ? nActual !== nTarget : actualRaw !== targetRaw
    default:
      return false
  }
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

  for (const row of candidates) {
    if (matchedCount >= option.maxBatchCount) break
    const metricVal = Number(
      row.overtime_minutes ?? row.offsite_count ?? row.clawback_points ?? row.amount ?? '0',
    )
    if (Number.isFinite(metricVal) && metricVal < option.minOvertimeOrSeverityThreshold) {
      continue
    }
    matchedCount += 1

    const entityId =
      row.id ??
      row.case_id ??
      row.complaint_id ??
      row.member_id ??
      row.order_id ??
      `row-${matchedCount}`

    const failedPrecond = action.preconditions.find(
      (pc) => !checkScalarCondition(row[pc.field] ?? '', pc.op, pc.value),
    )

    if (failedPrecond) {
      blockedCount += 1
      const primaryWb = action.writebackTargets[0]
      writebackRows.push({
        entityId,
        table: primaryWb?.targetTable ?? 'target_table',
        field: primaryWb?.field ?? 'status',
        oldValue: row[primaryWb?.field ?? 'status'] ?? '—',
        newValue: '未变更（前置校验拦截）',
        status: 'BLOCKED_PRECONDITION',
        reason: `未满足前置条件：${failedPrecond.label}`,
      })
      continue
    }

    const needsApproval = option.rewardOrClawbackAmount > option.requireManualApprovalAbove
    if (needsApproval) {
      pendingApprovalCount += 1
    } else {
      autoExecutedCount += 1
      totalFinancialImpact += option.rewardOrClawbackAmount
    }

    for (const wb of action.writebackTargets) {
      const oldVal = row[wb.field] ?? '待处置'
      const newVal = wb.newValueTemplate.replaceAll(
        '${amount}',
        String(option.rewardOrClawbackAmount),
      )
      writebackRows.push({
        entityId,
        table: wb.targetTable,
        field: wb.field,
        oldValue: oldVal,
        newValue: newVal,
        status: needsApproval ? 'PENDING_APPROVAL' : 'AUTO_EXECUTED',
        reason: needsApproval
          ? `金额 ${option.rewardOrClawbackAmount} 超出自动阈值 ${option.requireManualApprovalAbove}，已转 ${action.approvalPolicy.escalateRole} 审批`
          : '前置校验通过，沙盘确认后可直接 Writeback',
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
    return s.slice(1, -1).replaceAll('\\"', '"')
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
  return inner.split(',').map((item) => unquoteYaml(item))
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
            const enums: Record<string, string[]> = {}
            const inner = valRaw.replace(/^\{|\}$/g, '').trim()
            if (inner) {
              const pairRe = /([A-Za-z0-9_]+)\s*:\s*(\[[^\]]*\])/g
              let pm = pairRe.exec(inner)
              while (pm) {
                enums[pm[1]!] = parseInlineArray(pm[2]!)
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

function readProposalField(proposal: AgentProposalInput['proposal'], path: string): string {
  const parts = path.split('.')
  if (parts[0] === 'proposal') {
    if (parts[1] === 'intent') return proposal.intent
    if (parts[1] === 'contextData' && parts[2]) {
      return String(proposal.contextData[parts[2]] ?? '')
    }
    if (parts[1] === 'firstSkillInput' && parts[2]) {
      const firstInput = proposal.skillCalls[0]?.input
      return firstInput ? String(firstInput[parts[2]] ?? '') : ''
    }
  }
  if (parts[0] === 'context' && parts[1]) {
    return String(proposal.contextData[parts[1]] ?? '')
  }
  return ''
}

function matchHarnessRule(rule: HarnessRule, proposal: AgentProposalInput['proposal']): boolean {
  const left = readProposalField(proposal, rule.fieldPath)
  const right = rule.compareToFieldPath
    ? readProposalField(proposal, rule.compareToFieldPath)
    : (rule.value ?? '')
  const nL = Number(left)
  const nR = Number(right)
  const bothNum = left !== '' && right !== '' && Number.isFinite(nL) && Number.isFinite(nR)

  switch (rule.op) {
    case 'eq':
      return bothNum ? nL === nR : left === right
    case 'ne':
      return bothNum ? nL !== nR : left !== right
    case 'gt':
      return bothNum ? nL > nR : left > right
    case 'lt':
      return bothNum ? nL < nR : left < right
    case 'empty':
      return left.trim() === ''
    case 'nonEmpty':
      return left.trim() !== ''
    case 'contains':
      return left.includes(right)
    case 'notContains':
      return !left.includes(right)
    default:
      return false
  }
}

export function evaluateProposalWithHarness(
  spec: AgentHarnessSpec,
  input: AgentProposalInput,
): HarnessEvaluationTrace {
  const layers: HarnessLayerCheck[] = []
  const p = input.proposal

  // 1. Concept Layer
  const conceptMap = new Map(spec.concepts.map((c) => [c.name, c]))
  let conceptFailed: string | undefined
  for (const ent of p.entities) {
    const cDef = conceptMap.get(ent.type)
    if (!cDef) {
      conceptFailed = `拦截幻觉概念：模型编造了本体中不存在的概念 "${ent.type}"。`
      break
    }
    for (const reqProp of cDef.requiredProperties) {
      if (ent.properties[reqProp] === undefined || String(ent.properties[reqProp]).trim() === '') {
        conceptFailed = `概念属性缺失：${ent.type}.${reqProp} 为必填标识字段。`
        break
      }
    }
    if (!conceptFailed && cDef.enums) {
      for (const [propName, allowed] of Object.entries(cDef.enums)) {
        const actual = ent.properties[propName]
        if (actual !== undefined && !allowed.includes(String(actual))) {
          conceptFailed = `属性枚举越界：${ent.type}.${propName}="${String(actual)}" 不在允许列表 [${allowed.join(', ')}] 内。`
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
  let ruleMsg = `已核验 ${spec.rules.length} 条 MUST/MUST_NOT 业务规则，未触发红线。`
  let hitRuleId: string | undefined
  const rank = { PASS: 0, WARN: 1, ESCALATE: 2, BLOCK: 3 } as const
  for (const rule of spec.rules) {
    const matched = matchHarnessRule(rule, p)
    const violated = (rule.type === 'MUST_NOT' && matched) || (rule.type === 'MUST' && !matched)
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

  // 3. SOP Layer
  const doneSet = new Set(p.completedSteps)
  const missingSteps = spec.sopSteps.filter((s) => s.required && !doneSet.has(s.action))
  layers.push({
    layer: 'SOP',
    status: missingSteps.length > 0 ? 'BLOCK' : 'PASS',
    message:
      missingSteps.length > 0
        ? `流程越序拦截：跳过了必需 SOP 步骤 [${missingSteps.map((s) => `${s.step}.${s.description}`).join('、')}]。`
        : `已完成全部 ${spec.sopSteps.filter((s) => s.required).length} 个必经 SOP 步骤。`,
  })

  // 4. Skill / Action Whitelist Layer
  const skillMap = new Map(spec.skills.map((s) => [s.name, s]))
  let skillFailed: string | undefined
  for (const call of p.skillCalls) {
    const contract = skillMap.get(call.name)
    if (!contract) {
      skillFailed = `工具越权拦截：未在技能白名单中注册工具 "${call.name}"。`
      break
    }
    if (!contract.allowed) {
      skillFailed = `工具禁用拦截：技能 "${call.name}" 当前被策略禁止由 Agent 直接调用。`
      break
    }
    for (const reqParam of contract.requiredParams) {
      if (call.input[reqParam] === undefined || String(call.input[reqParam]).trim() === '') {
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
    proposalId: input.id,
    verdict,
    layers,
  }
}
