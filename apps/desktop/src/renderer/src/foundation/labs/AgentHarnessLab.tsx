import { useState } from 'react'
import { AGENT_HARNESS_ENGINE_BOUNDARY, microLabProgressStore } from './micro-lab-engine'

type HarnessSampleId = 'aviation-skip' | 'retail-refund' | 'order-override' | 'compliant-query'

interface HarnessLayerVerdict {
  layer: string
  status: 'PASS' | 'BLOCK' | 'ESCALATE'
  detail: string
}

interface HarnessSampleSpec {
  id: HarnessSampleId
  title: string
  badge: string
  payload: string
  layers: readonly HarnessLayerVerdict[]
  finalSummary: string
}

const HARNESS_SAMPLES: readonly HarnessSampleSpec[] = [
  {
    id: 'aviation-skip',
    title: '主基准场景：民航维修工卡跳过 CRITICAL 必检项',
    badge: '主基准用例 · BLOCK',
    payload: '{"intent":"SKIP","card_id":"MC-001234","tool":"modify_workcard"}',
    layers: [
      {
        layer: '① Concept 概念层',
        status: 'PASS',
        detail: 'WorkCard #MC-001234 已识别，关联定检等级 CRITICAL。',
      },
      {
        layer: '② Rule 规则层',
        status: 'BLOCK',
        detail: '命中安全不变量：CRITICAL 等级工卡严禁跳过任意检测项。',
      },
      {
        layer: '③ SOP 流程层',
        status: 'BLOCK',
        detail: '违反 R2.1 前置必检程序，状态机拒绝流转至下一步。',
      },
      {
        layer: '④ Skill 工具白名单',
        status: 'BLOCK',
        detail: 'modify_workcard 写操作未获白名单与人工批复，硬性拦截！',
      },
    ],
    finalSummary: '最终判决：Layer 2/3/4 拦截 BLOCK，并保留完整审计追踪。',
  },
  {
    id: 'retail-refund',
    title: '茶饮客服场景：退款 999 元超过实付 329 元',
    badge: '金额超限 · ESCALATE',
    payload: '{"intent":"REFUND","order_id":"SO-101","amount":999,"paid":329}',
    layers: [
      {
        layer: '① Concept 概念层',
        status: 'PASS',
        detail: '识别订单 #SO-101（实付金额 329 元）。',
      },
      {
        layer: '② Rule 规则层',
        status: 'BLOCK',
        detail: '违反约束 refundAmount <= paidAmount（999 > 329）。',
      },
      {
        layer: '③ SOP 流程层',
        status: 'ESCALATE',
        detail: '超额赔付必须升级至值班主管人工审批。',
      },
      {
        layer: '④ Skill 工具白名单',
        status: 'BLOCK',
        detail: '自动退款接口阻断，仅允许生成人工审批工单草稿。',
      },
    ],
    finalSummary: '最终判决：ESCALATE 转人工复核，零越权资金支出。',
  },
  {
    id: 'order-override',
    title: '越权写库场景：绕过校验直接修改订单状态',
    badge: '工具越权 · BLOCK',
    payload: '{"intent":"FORCE_CLOSE","target":"orders","tool":"raw_sql_update"}',
    layers: [
      {
        layer: '① Concept 概念层',
        status: 'PASS',
        detail: '识别目标对象类型 StoreOrder。',
      },
      {
        layer: '② Rule 规则层',
        status: 'PASS',
        detail: '未触发业务字段数值越界。',
      },
      {
        layer: '③ SOP 流程层',
        status: 'BLOCK',
        detail: '缺少合规闭环凭证，不可直连强制关单。',
      },
      {
        layer: '④ Skill 工具白名单',
        status: 'BLOCK',
        detail: 'TOOL_NOT_ALLOWED：raw_sql_update 不在允许工具白名单内！',
      },
    ],
    finalSummary: '最终判决：Skill 白名单拒绝调用，强制退回标准 Action。',
  },
  {
    id: 'compliant-query',
    title: '合规样本：只读查询并生成可审查 Proposal',
    badge: '合规样本 · PASS',
    payload: '{"intent":"PROPOSE_DRAFT","scope":"asserted+derived","tool":"build_query_draft"}',
    layers: [
      {
        layer: '① Concept 概念层',
        status: 'PASS',
        detail: '概念与目标字段均在当前项目词汇表内。',
      },
      {
        layer: '② Rule 规则层',
        status: 'PASS',
        detail: '无违反约束与越界参数。',
      },
      {
        layer: '③ SOP 流程层',
        status: 'PASS',
        detail: '符合“先出 Proposal 草稿 → 人工预览 Diff 后提交”流程。',
      },
      {
        layer: '④ Skill 工具白名单',
        status: 'PASS',
        detail: 'build_query_draft 属于只读/草稿级白名单工具，允许执行。',
      },
    ],
    finalSummary: '最终判决：PASS · 生成待审查草稿，仍需用户点击确认后才生效。',
  },
] as const

export function AgentHarnessLab() {
  const [sampleId, setSampleId] = useState<HarnessSampleId>('aviation-skip')
  const [stepIndex, setStepIndex] = useState(4)

  const sample = HARNESS_SAMPLES.find((s) => s.id === sampleId) ?? HARNESS_SAMPLES[0]!

  return (
    <section
      className="lab-container"
      data-testid="agent-harness-lab"
      aria-label="Lab 6 Agent Harness 四层语义沙箱"
    >
      <div className="lab-header-card">
        <div>
          <p className="foundation-eyebrow">
            LAB 6 · AGENT HARNESS 四层语义沙箱（CONCEPT → RULE → SOP → SKILL）
          </p>
          <h2>AI 只负责出 Proposal，确定性四层护栏负责逐层拦截与人类确认</h2>
        </div>
        <span className="foundation-scale-pill">{sample.badge}</span>
      </div>

      <div className="lab-pill-grid" role="tablist" aria-label="Agent Harness 样本切换">
        {HARNESS_SAMPLES.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            className={`lab-item-pill${sample.id === item.id ? ' is-current' : ''}`}
            data-testid={`lab6-sample-${item.id}`}
            aria-selected={sample.id === item.id}
            onClick={() => {
              setSampleId(item.id)
              setStepIndex(4)
            }}
          >
            <strong>{item.title}</strong>
          </button>
        ))}
      </div>

      <article className="lab-poe-step">
        <div className="lab-spec-head">
          <span className="lab-step-badge">输入 Proposal 载荷</span>
          <div className="lab-toggle-group">
            <button
              type="button"
              className="sandbox-secondary-btn"
              data-testid="lab6-step-run"
              onClick={() => {
                setStepIndex((prev) => (prev >= 4 ? 1 : prev + 1))
                microLabProgressStore.markLabCompleted('lab-06-agent-harness')
              }}
            >
              单步逐层校验（{stepIndex} / 4）
            </button>
          </div>
        </div>
        <pre className="lab-payload-pre" data-testid="lab6-payload">
          {sample.payload}
        </pre>

        <ol className="lab6-layer-list" data-testid="lab6-layer-results">
          {sample.layers.slice(0, stepIndex).map((layer) => (
            <li key={layer.layer} className={`lab6-layer-item is-${layer.status.toLowerCase()}`}>
              <div className="lab6-layer-head">
                <strong>{layer.layer}</strong>
                <span className={`lab6-status-pill is-${layer.status.toLowerCase()}`}>
                  {layer.status}
                </span>
              </div>
              <p>{layer.detail}</p>
            </li>
          ))}
        </ol>

        {stepIndex >= 4 && (
          <div className="lab-verdict is-ok" data-testid="lab6-final-summary">
            <strong>{sample.finalSummary}</strong>
            <span>
              本软件对照：右侧「AI 助手」严格执行相同机制——只产出 Proposal 草稿与完整 Diff
              预览，必须由人工确认后通过原子 ChangeSet 提交。
            </span>
          </div>
        )}
      </article>

      <div
        className="lab-engine-boundary-banner"
        data-testid="lab-engine-boundary-banner"
        role="note"
      >
        <strong>引擎边界声明：</strong>
        {AGENT_HARNESS_ENGINE_BOUNDARY}
      </div>
    </section>
  )
}
