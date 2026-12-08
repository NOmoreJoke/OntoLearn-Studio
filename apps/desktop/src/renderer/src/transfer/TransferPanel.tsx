import type { ReactNode } from 'react'
import { parsePreparedReport, type PreparedReport } from './report'

export function TransferPanel({
  projection,
  connected,
}: {
  projection?: unknown
  connected?: ReactNode
}) {
  let report: PreparedReport | undefined
  let invalid = false
  if (projection !== undefined) {
    try {
      report = parsePreparedReport(projection)
    } catch {
      invalid = true
    }
  }
  if (connected) {
    return (
      <section aria-labelledby="transfer-title">
        <h1 id="transfer-title">导出与迁移</h1>
        {connected}
      </section>
    )
  }
  return (
    <section aria-labelledby="transfer-title">
      <h1 id="transfer-title">导出与迁移</h1>
      <p role="status">
        请先创建或打开一个本地项目，连接工作台后即可导出项目包（.ontolearn.zip）或学习报告（HTML /
        Markdown）。
      </p>
      <p>API Key、密码、令牌、私有审计及发送授权在任何导出包与学习报告中始终自动排除。</p>
      {invalid && <p role="alert">报告投影无效。请重新读取已提交的业务证据；未生成报告。</p>}
      {report && (
        <section aria-label="报告投影预览">
          <h2>{report.title}</h2>
          <p>项目版本：{report.projectRevision}</p>
          <ul>
            {report.goals.map((goal, index) => (
              <li key={index}>{goal}</li>
            ))}
          </ul>
        </section>
      )}
    </section>
  )
}
