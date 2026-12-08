import { useMemo, useState, type JSX } from 'react'
import type {
  CsvTable,
  HydrationResult,
  OntologyBlueprint,
  RubricReport,
  ShaclValidationOutput,
  TableObjectMapping,
} from '../kernel/types'
import { V3Icon } from '../components/V3Icon'
import type { StudioStageId } from '../components/V3StageStepper'

export interface JinshiyuanExamOverviewProps {
  tables: readonly CsvTable[]
  blueprint: OntologyBlueprint
  mappings: readonly TableObjectMapping[]
  hydration: HydrationResult
  shaclResult?: ShaclValidationOutput
  rubricReport: RubricReport
  onOpenExportModal: () => void
  onJumpToStage?: (stage: StudioStageId) => void
}

const EXAM_TAB_LABELS: Record<string, string> = {
  obj_dealer: '经销商档案表',
  obj_terminal: '终端门店表',
  obj_bottle_unit: '单瓶码台账',
  fact_bottle_scan: '开瓶扫码记录表',
  obj_member: '会员档案表',
  act_risk_case: '风控处置工单表',
}

function formatSeverityLabel(raw: string): {
  text: string
  tone: 'is-danger' | 'is-warn' | 'is-muted'
} {
  if (raw === 'HIGH') return { text: '高风险', tone: 'is-danger' }
  if (raw === 'MEDIUM') return { text: '中风险', tone: 'is-warn' }
  return { text: raw || '常规', tone: 'is-muted' }
}

function formatCaseStatusLabel(raw: string): string {
  if (raw === 'PENDING') return '待审批处置'
  if (raw === 'REVIEWING') return '待复核'
  return raw
}

export function JinshiyuanExamOverview({
  tables,
  blueprint,
  mappings,
  hydration,
  shaclResult,
  rubricReport,
  onOpenExportModal,
  onJumpToStage,
}: JinshiyuanExamOverviewProps): JSX.Element {
  const defaultTab = tables.some((t) => t.id === 'act_risk_case')
    ? 'act_risk_case'
    : (tables[0]?.id ?? '')
  const [selectedTableId, setSelectedTableId] = useState<string>(defaultTab)

  const activeTable = useMemo(
    () => tables.find((t) => t.id === selectedTableId) ?? tables[0],
    [selectedTableId, tables],
  )

  const linkStatus = useMemo(() => {
    const hasLink = (propLocal: string, targetClass?: string) =>
      mappings.some((m) =>
        m.linkBindings.some(
          (lb) =>
            lb.objectPropertyLocal === propLocal &&
            (!targetClass || lb.targetClassLocal === targetClass),
        ),
      )

    const hasRiskMapping = mappings.some((m) => m.targetClassLocal === 'RiskCase')
    const dealerWired = mappings.some((m) => m.targetClassLocal === 'Dealer')
    const bottleWired = hasLink('bottleAtDealer', 'Dealer')
    const terminalWired = hasLink('belongsToDealer', 'Dealer')
    const scanBottleWired = hasLink('scansBottle', 'BottleUnit')
    const scanDealerWired = hasLink('scanAtDealer', 'Dealer')
    const scanMemberWired = hasLink('scannedBy', 'Member')
    const riskMemberWired = hasRiskMapping && hasLink('caseForMember', 'Member')
    const riskDealerWired = hasRiskMapping && hasLink('caseForDealer', 'Dealer')

    const shaclCount = shaclResult?.violations.length ?? 0
    const entityCount = Object.keys(hydration.instanceTypeIndex).length
    const collisionCount = hydration.identityCollisions.length

    return {
      dealerWired,
      bottleWired,
      terminalWired,
      scanBottleWired,
      scanDealerWired,
      scanMemberWired,
      hasRiskMapping,
      riskFullyWired: hasRiskMapping && riskMemberWired && riskDealerWired,
      shaclCount,
      entityCount,
      collisionCount,
    }
  }, [
    hydration.identityCollisions.length,
    hydration.instanceTypeIndex,
    mappings,
    shaclResult?.violations.length,
  ])

  const connectedEdgesCount = [
    linkStatus.bottleWired,
    linkStatus.terminalWired,
    linkStatus.scanBottleWired,
    linkStatus.scanDealerWired,
    linkStatus.scanMemberWired,
    linkStatus.riskFullyWired,
  ].filter(Boolean).length

  return (
    <section className="v3-exam-overview" data-testid="jinshiyuan-exam-overview">
      <div className="v3-exam-two-zone">
        <div className="v3-exam-left-zone">
          <div className="v3-exam-brief-card">
            <div className="v3-panel-header">
              <div>
                <h2 className="v3-exam-title">
                  独立实战挑战：今世缘酒业「一物一码防窜货与黑产刷分排查」
                </h2>
              </div>
              <span className="v3-mini-pill is-warn" data-testid="exam-mode-badge">
                独立考核 · 无捷径提示
              </span>
            </div>
            <p className="v3-small-copy">
              请独立梳理 6 张酒企真实台账：查明南京授权酒为何未报备跨城流向苏州与上海，揪出 4
              个账号共用黑产设备 <code>DEV_BLACK_000</code>{' '}
              刷分团伙，并确保同昵称「缘聚行者」的两位会员严格按会员主编号区分。
            </p>
          </div>

          <div className="v3-table-tabs" role="tablist" aria-label="今世缘 6 张台账速览">
            {tables.map((t) => {
              const active = activeTable?.id === t.id
              const label = EXAM_TAB_LABELS[t.id] ?? t.title
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`exam-table-tab-${t.id}`}
                  className={`v3-pill-btn ${active ? 'is-active' : ''}`}
                  onClick={() => setSelectedTableId(t.id)}
                >
                  {label}
                </button>
              )
            })}
          </div>

          {activeTable ? (
            <div className="v3-panel" data-testid="exam-active-table-card">
              <div className="v3-panel-header">
                <div>
                  <strong>
                    {EXAM_TAB_LABELS[activeTable.id] ?? activeTable.title} · 共{' '}
                    {activeTable.rows.length} 条记录
                  </strong>
                  <span className="v3-muted-text">{activeTable.subtitle}</span>
                </div>
                <span className="v3-mini-pill">
                  {activeTable.id === 'act_risk_case'
                    ? linkStatus.riskFullyWired
                      ? '已连线：会员档案表 · 经销商档案表'
                      : '待在下方第 1 步完成对象与连线映射'
                    : `当前已连通 ${connectedEdgesCount} / 6 条核心关系`}
                </span>
              </div>

              <div className="v3-csv-scroll">
                <table className="v3-data-table" data-testid="exam-inspector-table">
                  <thead>
                    <tr>
                      {activeTable.columns.map((col) => (
                        <th key={col.key}>{col.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeTable.rows.map((row, idx) => (
                      <tr key={`${activeTable.id}-${idx}`}>
                        {activeTable.columns.map((col) => {
                          const val = row[col.key] ?? ''
                          if (activeTable.id === 'act_risk_case' && col.key === 'severity') {
                            const sev = formatSeverityLabel(val)
                            return (
                              <td key={col.key}>
                                <span className={`v3-mini-pill ${sev.tone}`}>{sev.text}</span>
                              </td>
                            )
                          }
                          if (activeTable.id === 'act_risk_case' && col.key === 'case_status') {
                            return (
                              <td key={col.key}>
                                <span className="v3-mini-pill">{formatCaseStatusLabel(val)}</span>
                              </td>
                            )
                          }
                          if (activeTable.id === 'act_risk_case' && col.key === 'clawback_points') {
                            return <td key={col.key}>{val} 积分</td>
                          }
                          return <td key={col.key}>{val || '—'}</td>
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="v3-role-choice-grid">
                <div className="v3-info-card">
                  <strong>唯一身份证 · 工单号 / 主编号</strong>
                  <span className="v3-small-copy">
                    每张工单和会员靠主编号唯一识别，同名昵称也不会混淆
                  </span>
                </div>
                <div className="v3-info-card">
                  <strong>关系连线 · 涉事会员与经销商</strong>
                  <span className="v3-small-copy">
                    连好线后即可顺藤摸瓜查到对应瓶码、扫码记录与经销商档案
                  </span>
                </div>
                <div className="v3-info-card">
                  <strong>自身特征 · 状态与扣回积分</strong>
                  <span className="v3-small-copy">记录当前核查进度与需追回的异常积分额度</span>
                </div>
              </div>

              {linkStatus.collisionCount > 0 ? (
                <div className="v3-alert is-danger" data-testid="exam-nickname-alert">
                  <strong>防重名告警（检测到 {linkStatus.collisionCount} 处撞车）：</strong>
                  当前把非唯一字段当成了唯一编号，同名会员「缘聚行者」数据发生混淆合并！请立即切回会员主编号。
                </div>
              ) : (
                <div className="v3-alert is-warning" data-testid="exam-nickname-alert">
                  <strong>防重名提醒：</strong>
                  会员 <code>MBR_005700</code> 与 <code>MBR_014838</code>{' '}
                  昵称同为「缘聚行者」，系统已按会员主编号分开建档，不会误合并两人积分。
                </div>
              )}
            </div>
          ) : null}

          <div className="v3-panel" data-testid="exam-trace-diagram">
            <div className="v3-panel-header">
              <div>
                <strong>窜货与黑产团伙溯源链路图（跨 6 张表动态连通状态）</strong>
                <span className="v3-muted-text">
                  随下方第 1 步操作实时点亮未连线节点（已识别 {linkStatus.entityCount} 个实例 · 打通{' '}
                  {connectedEdgesCount} / 6 条主链路）
                </span>
              </div>
              <div className="v3-badge-row">
                <span className="v3-mini-pill is-pass">● 已连线</span>
                <span className="v3-mini-pill is-warn">● 待补连线</span>
              </div>
            </div>

            <div className="v3-exam-trace-canvas">
              <div
                className={`v3-exam-node ${linkStatus.dealerWired ? 'is-wired is-risk' : 'is-unwired'}`}
                data-wired={String(linkStatus.dealerWired)}
              >
                <span className="v3-mini-pill is-danger">疑似窜货经销商</span>
                <strong>南京缘聚商贸</strong>
                <span className="v3-muted-text">DLR_NJ_001 · 授权南京市</span>
              </div>

              <div
                className={`v3-exam-edge ${linkStatus.bottleWired ? 'is-wired' : 'is-unwired'}`}
                data-wired={String(linkStatus.bottleWired)}
              >
                <span>发货瓶码 →</span>
              </div>

              <div
                className={`v3-exam-node ${linkStatus.bottleWired ? 'is-wired' : 'is-unwired'}`}
                data-wired={String(linkStatus.bottleWired)}
              >
                <span className="v3-mini-pill">单瓶码溯源</span>
                <strong>单瓶 BTL_2026_001</strong>
                <span className="v3-muted-text">BOX_001 · 授权南京市</span>
              </div>

              <div
                className={`v3-exam-edge ${linkStatus.scanBottleWired && linkStatus.scanDealerWired ? 'is-wired' : 'is-unwired'}`}
                data-wired={String(linkStatus.scanBottleWired && linkStatus.scanDealerWired)}
              >
                <span>
                  {linkStatus.scanBottleWired && linkStatus.scanDealerWired
                    ? '异地未报备 →'
                    : '待连线 scansBottle / scanAtDealer'}
                </span>
              </div>

              <div
                className={`v3-exam-node ${linkStatus.scanBottleWired ? 'is-wired is-risk' : 'is-unwired'}`}
                data-wired={String(linkStatus.scanBottleWired)}
              >
                <span className="v3-mini-pill is-warn">异地异常扫码</span>
                <strong>苏州扫码 SCN_001</strong>
                <span className="v3-muted-text">苏州市 · 异地报备单为空</span>
              </div>

              <div
                className={`v3-exam-node ${linkStatus.terminalWired ? 'is-wired' : 'is-unwired'}`}
                data-wired={String(linkStatus.terminalWired)}
              >
                <span className="v3-mini-pill">终端门店</span>
                <strong>六合祥缘烟酒店</strong>
                <span className="v3-muted-text">TERM_00001 · MBR_011297</span>
              </div>

              <div
                className={`v3-exam-edge ${linkStatus.scanMemberWired ? 'is-wired' : 'is-unwired'}`}
                data-wired={String(linkStatus.scanMemberWired)}
              >
                <span>同设备作弊 →</span>
              </div>

              <div
                className={`v3-exam-node ${linkStatus.scanMemberWired ? 'is-wired is-risk' : 'is-unwired'}`}
                data-wired={String(linkStatus.scanMemberWired)}
              >
                <span className="v3-mini-pill is-danger">黑产高风险团伙</span>
                <strong>4 位关联会员</strong>
                <span className="v3-muted-text">设备 DEV_BLACK_000 · 含重名</span>
              </div>

              <div
                className={`v3-exam-edge ${linkStatus.riskFullyWired ? 'is-wired' : 'is-unwired'}`}
                data-wired={String(linkStatus.riskFullyWired)}
              >
                <span>
                  {linkStatus.riskFullyWired ? '立案追缴 →' : '待映射 RiskCase 及会员/经销商连线'}
                </span>
              </div>

              <div
                className={`v3-exam-node ${linkStatus.riskFullyWired ? 'is-wired' : 'is-unwired'}`}
                data-wired={String(linkStatus.riskFullyWired)}
              >
                <span className="v3-mini-pill">风控处置工单</span>
                <strong>工单 RSK_001</strong>
                <span className="v3-muted-text">高风险 · 扣回 1,200 积分</span>
              </div>
            </div>
          </div>
        </div>

        <div className="v3-exam-right-zone">
          <div className="v3-panel" data-testid="exam-scorecard">
            <div className="v3-panel-header">
              <div>
                <strong>
                  独立实战通关成绩单（{rubricReport.passedCount} / {rubricReport.totalCount} 项
                  {rubricReport.allPassed ? '全部达成' : '考核中'}）
                </strong>
                <span className="v3-muted-text">根据你在下方 5 个实训步骤的操作实时自动阅卷</span>
              </div>
              <span className={`v3-mini-pill ${rubricReport.allPassed ? 'is-pass' : 'is-warn'}`}>
                {rubricReport.allPassed ? '已通关' : '待完成'}
              </span>
            </div>

            <div className="v3-stack-xs">
              {rubricReport.items.map((chk) => (
                <div
                  key={chk.id}
                  className={`v3-rubric-item ${chk.passed ? 'is-pass' : 'is-pending'}`}
                >
                  <div className="v3-rubric-head">
                    <V3Icon name={chk.passed ? 'check' : 'alert'} size={14} />
                    <strong>{chk.title}</strong>
                    <span className={`v3-mini-pill ${chk.passed ? 'is-pass' : 'is-warn'}`}>
                      {chk.passed ? '已达标' : '待达标'}
                    </span>
                  </div>
                  <p className="v3-small-copy">{chk.detail}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="v3-panel">
            <strong>系统自动生成的实战成果摘要（可直接移交研发团队）</strong>
            <div className="v3-stack-xs">
              <div className="v3-kv-line">
                <span>业务对象与关系词典</span>
                <span>
                  {blueprint.classes.length} 类对象 · {blueprint.objectProperties.length} 条连线 ·
                  已映射 {mappings.length} / {tables.length} 表
                </span>
              </div>
              <div className="v3-kv-line">
                <span>入库体检与风险贴标</span>
                <span>
                  {shaclResult ? `拦截 ${linkStatus.shaclCount} 条错漏` : '入库体检门禁就绪'} · 核验{' '}
                  {rubricReport.passedCount} / {rubricReport.totalCount} 项
                </span>
              </div>
              <div className="v3-kv-line">
                <span>跨表追查与审批安全线</span>
                <span>跨 {tables.length} 张台账追查 · 500 积分审批线</span>
              </div>
              <div className="v3-kv-line">
                <span>AI 助手四道安检门配置</span>
                <span>禁止删瓶码 · 超额转总监审</span>
              </div>
            </div>

            <div className="v3-btn-row">
              {onJumpToStage && !rubricReport.allPassed ? (
                <button
                  type="button"
                  className="v3-btn-secondary"
                  onClick={() => onJumpToStage('stage-1-anatomy')}
                >
                  前往第 1 步完成连线与映射
                </button>
              ) : null}
              <button
                type="button"
                className="v3-btn-secondary"
                data-testid="exam-export-btn"
                onClick={onOpenExportModal}
              >
                <span>提交实战报告并导出交付包 →</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
