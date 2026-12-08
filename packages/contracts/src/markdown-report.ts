export type MarkdownReportLearningAttempt = {
  taskId: string
  attemptId: string
  transferTask: boolean
  operationCompleted: boolean
  hint: string
  agentAssistance: string
  check: {
    status: string
    evidenceRef: string | null
    summary?: string
  }
  stageOutcomes?: Array<string>
  independentTransferSuccess: boolean
}

export type MarkdownReportResultEntry = {
  resultId: string
  inputRevision: number
  semanticsVersion: string
  scope: string
  status: string
  statusNote: string
  summary: string
}

export type MarkdownReportProjection = {
  projectionVersion: 'ontolearn-report-v1'
  projectId: string
  title: string
  generatedAt: string
  projectRevision: number
  goals: Array<string>
  competencyQuestions: Array<string>
  learning: Array<MarkdownReportLearningAttempt>
  ontologySummary: Array<string>
  dataSummary: Array<string>
  queryResults: Array<MarkdownReportResultEntry>
  validationResults: Array<MarkdownReportResultEntry>
  behaviorResults: Array<MarkdownReportResultEntry>
  scenarioComparisons: Array<MarkdownReportResultEntry>
  assumptions: Array<string>
  unresolved: Array<string>
}

export function escapeMarkdownInline(value: unknown): string {
  const normalized = String(value ?? '').replace(/\r\n|\r|\n/g, ' ')
  return normalized.replace(/[\\|<>`[\]]/g, (ch) => `\\${ch}`)
}

function bulletSection(heading: string, values: ReadonlyArray<string> | undefined): string {
  const body =
    values && values.length > 0
      ? values.map((item) => `- ${escapeMarkdownInline(item)}`).join('\n')
      : '暂无。'
  return `## ${heading}\n\n${body}`
}

function learningSection(attempts: ReadonlyArray<MarkdownReportLearningAttempt>): string {
  if (!attempts.length) {
    return '## 学习\n\n暂无学习尝试记录。'
  }
  const rows = attempts.map(
    (attempt) =>
      `| ${escapeMarkdownInline(attempt.taskId)} | ${escapeMarkdownInline(attempt.attemptId)} | ${attempt.transferTask ? '是' : '否'} | ${attempt.operationCompleted ? '是' : '否'} | ${escapeMarkdownInline(attempt.hint)} | ${escapeMarkdownInline(attempt.agentAssistance)} | ${escapeMarkdownInline(attempt.check.status)} | ${escapeMarkdownInline(attempt.check.evidenceRef ?? '')} | ${attempt.independentTransferSuccess ? '是' : '否'} |`,
  )
  return [
    '## 学习',
    '',
    '| 任务 | 尝试 | 迁移任务 | 已完成操作 | 提示 | Agent 协助 | 检查 | 证据 | 独立迁移成功 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n')
}

function resultSection(
  heading: string,
  results: ReadonlyArray<MarkdownReportResultEntry> | undefined,
): string {
  const items = results ?? []
  if (!items.length) {
    return `## ${heading}\n\n暂无。`
  }
  const rows = items.map(
    (item) =>
      `| ${escapeMarkdownInline(item.resultId)} | ${item.inputRevision} | ${escapeMarkdownInline(item.semanticsVersion)} | ${escapeMarkdownInline(item.scope)} | ${escapeMarkdownInline(item.status)} | ${escapeMarkdownInline(item.statusNote)} | ${escapeMarkdownInline(item.summary)} |`,
  )
  return [
    `## ${heading}`,
    '',
    '| 结果 | 输入版本 | 语义版本 | 范围 | 状态 | 说明 | 摘要 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n')
}

export function renderPreparedMarkdownReport(report: MarkdownReportProjection): string {
  const learning = report.learning ?? []
  const independent = learning.reduce(
    (count, attempt) => count + (attempt.independentTransferSuccess ? 1 : 0),
    0,
  )
  const blocks = [
    `# ${escapeMarkdownInline(report.title)}`,
    `> 项目 ${escapeMarkdownInline(report.projectId)} · 版本 ${report.projectRevision} · 生成于 ${escapeMarkdownInline(report.generatedAt)} · 独立迁移成功 ${independent} 项`,
    bulletSection('目标', report.goals),
    bulletSection('能力问题', report.competencyQuestions),
    learningSection(learning),
    bulletSection('本体', report.ontologySummary),
    bulletSection('数据', report.dataSummary),
    resultSection('查询结果', report.queryResults),
    resultSection('验证结果', report.validationResults),
    resultSection('行为结果', report.behaviorResults),
    resultSection('场景对比', report.scenarioComparisons),
    bulletSection('假设', report.assumptions),
    bulletSection('待解决', report.unresolved),
  ]
  return `${blocks.join('\n\n')}\n`
}
