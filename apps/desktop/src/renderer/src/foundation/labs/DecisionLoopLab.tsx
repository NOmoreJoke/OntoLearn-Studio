import { useState } from 'react'
import { DECISION_LOOP_ENGINE_BOUNDARY, microLabProgressStore } from './micro-lab-engine'

type WritebackMode = 'sync' | 'async' | 'batch'

export type DecisionLoopLabProps = {
  inParallelCompare?: boolean
}

const WRITEBACK_METRICS: Readonly<
  Record<
    WritebackMode,
    { label: string; latency: string; consistency: string; sourceLoad: string; tip: string }
  >
> = {
  sync: {
    label: '同步写回（Synchronous）',
    latency: '即时（阻塞等待源系统返回）',
    consistency: '强一致（失败即整单回滚）',
    sourceLoad: '高（源库慢则拖垮前端动作）',
    tip: '仅适合核心财务记账或必须即时锁定库存的原子动作。',
  },
  async: {
    label: '异步事件写回（Asynchronous）',
    latency: '低（入队后先返回确认）',
    consistency: '最终一致（需配合幂等键与死信重试）',
    sourceLoad: '中（削峰填谷）',
    tip: '最适合派发巡检工单、发优惠券或推送企微通知。',
  },
  batch: {
    label: '批量对账写回（Batch）',
    latency: '小时/天级窗口',
    consistency: '窗口快照一致',
    sourceLoad: '低（避开白天交易高峰）',
    tip: '适合夜间批量同步会员流失标签或财务对账表。',
  },
}

export function DecisionLoopLab({ inParallelCompare = false }: DecisionLoopLabProps) {
  const [eventClicks, setEventClicks] = useState(0)
  const [cascadeDepth, setCascadeDepth] = useState(1)
  const [writebackMode, setWritebackMode] = useState<WritebackMode>('async')

  const orders = eventClicks > 0 ? ['W:E-B01（工单 #1 · 已锁定幂等键）'] : []
  const tripped = cascadeDepth > 3
  const wb = WRITEBACK_METRICS[writebackMode]

  return (
    <section
      className="lab-container"
      data-testid="decision-loop-lab"
      aria-label="Lab 5 Palantir 决策闭环与安全边界"
    >
      <div className="lab-header-card">
        <div>
          <p className="foundation-eyebrow">
            LAB 5 · PALANTIR 决策闭环（OBJECT – ACTION – WRITEBACK）
          </p>
          <h2>事件幂等、副作用级联断路器与 Writeback 三角权衡</h2>
        </div>
        <span className="foundation-scale-pill">对应 05 行为定义 · 06 情景推演</span>
      </div>

      <div className="lab-cards-grid">
        <article className="lab-poe-step" data-testid="lab5-idempotency-card">
          <span className="lab-step-badge">实验 1 · 事件幂等（E-B01 重提不重复建单）</span>
          <p className="lab-prompt">
            连续两次提交同一高危告警事件 <code>E-B01</code>，观察工单生成数量：
          </p>
          <div className="lab-toggle-group">
            <button
              type="button"
              className={inParallelCompare ? 'sandbox-secondary-btn' : 'sandbox-primary-btn'}
              data-testid="lab5-submit-eb01"
              onClick={() => {
                const next = eventClicks + 1
                setEventClicks(next)
                if (next >= 2) microLabProgressStore.markLabCompleted('lab-05-decision-loop')
              }}
            >
              提交事件 E-B01（已提交 {eventClicks} 次）
            </button>
            <button
              type="button"
              className="sandbox-secondary-btn"
              onClick={() => setEventClicks(0)}
            >
              重置
            </button>
          </div>
          <div className="lab-verdict is-ok" data-testid="lab5-idempotency-result">
            当前工单数：{orders.length} 张
            {orders.length > 0 ? ` → ${orders[0]}` : '（点击提交触发）'}
            {eventClicks > 1 && ' · 第二次到达因消费快照命中幂等键，直接跳过重复建单！'}
          </div>
        </article>

        <article className="lab-poe-step" data-testid="lab5-circuit-breaker-card">
          <span className="lab-step-badge">实验 2 · 副作用级联断路器（紫皮书 5.9.3）</span>
          <p className="lab-prompt">
            设置动作链式触发深度（第 1 层发工单 → 第 2 层扣备件 → 第 3 层改排程 → 第 4
            层再触发告警）：
          </p>
          <div className="lab-toggle-group">
            {[1, 2, 3, 4].map((depth) => (
              <button
                key={depth}
                type="button"
                className={`pb-chip-btn${cascadeDepth === depth ? ' is-active' : ''}`}
                data-testid={`lab5-cascade-depth-${depth}`}
                onClick={() => {
                  setCascadeDepth(depth)
                  if (depth > 3) microLabProgressStore.markLabCompleted('lab-05-decision-loop')
                }}
              >
                级联 {depth} 层
              </button>
            ))}
          </div>
          <div
            className={tripped ? 'graph-conflict-box' : 'lab-verdict is-ok'}
            data-testid="lab5-circuit-breaker-status"
          >
            {tripped ? (
              <p>
                <strong>[CIRCUIT_BREAKER_TRIPPED]</strong> 第 4 层级联触发断路器拦截！安全准则：
                限制级联深度 ≤ 3 层，防止动作互触发形成死循环雪崩。
              </p>
            ) : (
              <p>
                当前级联深度 {cascadeDepth} / 3 层：允许在隔离沙盘内继续执行并追踪完整动作轨迹。
              </p>
            )}
          </div>
        </article>

        <article className="lab-poe-step" data-testid="lab5-writeback-card">
          <span className="lab-step-badge">
            实验 3 · Writeback 同步 / 异步 / 批量取舍（紫皮书 5.4.3）
          </span>
          <div className="lab-toggle-group">
            {(['sync', 'async', 'batch'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`pb-chip-btn${writebackMode === mode ? ' is-active' : ''}`}
                data-testid={`lab5-writeback-${mode}`}
                onClick={() => setWritebackMode(mode)}
              >
                {WRITEBACK_METRICS[mode].label}
              </button>
            ))}
          </div>
          <dl className="pb-detail-grid">
            <div>
              <dt>响应延迟</dt>
              <dd>{wb.latency}</dd>
            </div>
            <div>
              <dt>一致性模型</dt>
              <dd>{wb.consistency}</dd>
            </div>
            <div>
              <dt>源系统压力</dt>
              <dd>{wb.sourceLoad}</dd>
            </div>
          </dl>
          <p className="pb-pitfall-callout">
            <strong>本软件安全边界：</strong>
            {wb.tip} 本软件 05–06 刻意保持隔离沙盘推演，不直接向外部生产 ERP/CRM 执行无审计回写。
          </p>
        </article>
      </div>

      <div
        className="lab-engine-boundary-banner"
        data-testid={
          inParallelCompare ? 'lab5-engine-boundary-banner' : 'lab-engine-boundary-banner'
        }
        role="note"
      >
        <strong>引擎边界声明：</strong>
        {DECISION_LOOP_ENGINE_BOUNDARY}
      </div>
    </section>
  )
}
