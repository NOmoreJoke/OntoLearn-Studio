import { useState } from 'react'
import { OWL_LAB_ENGINE_BOUNDARY, microLabProgressStore } from './micro-lab-engine'

type Lab4SubId = 'owa-shacl' | 'tbox-abox' | 'schema-drift'

export function OwaShaclDriftLab() {
  const [subLab, setSubLab] = useState<Lab4SubId>('owa-shacl')
  const [owaPredict, setOwaPredict] = useState<'error' | 'infer'>()
  const [enableShacl, setEnableShacl] = useState(false)
  const [changeKind, setChangeKind] = useState<'abox' | 'tbox'>('abox')
  const [driftMitigated, setDriftMitigated] = useState(true)

  return (
    <section
      className="lab-container"
      data-testid="owa-shacl-drift-lab"
      aria-label="Lab 4 OWA 与 SHACL、TBox/ABox 分离及 Schema 漂移"
    >
      <div className="lab-header-card">
        <div>
          <p className="foundation-eyebrow">LAB 4 · OWA/CWA 协同、TBox/ABox 分离与 Schema 漂移</p>
          <h2>为什么“缺了字段不报错”？改概念和改数据影响面有什么不同？</h2>
        </div>
        <div className="lab-subtab-row" role="tablist" aria-label="Lab 4 子实验切换">
          <button
            type="button"
            role="tab"
            className={`pb-chip-btn${subLab === 'owa-shacl' ? ' is-active' : ''}`}
            data-testid="lab4-tab-owa"
            aria-selected={subLab === 'owa-shacl'}
            onClick={() => setSubLab('owa-shacl')}
          >
            实验 A：OWA vs SHACL
          </button>
          <button
            type="button"
            role="tab"
            className={`pb-chip-btn${subLab === 'tbox-abox' ? ' is-active' : ''}`}
            data-testid="lab4-tab-tbox"
            aria-selected={subLab === 'tbox-abox'}
            onClick={() => setSubLab('tbox-abox')}
          >
            实验 B：TBox / ABox 分离
          </button>
          <button
            type="button"
            role="tab"
            className={`pb-chip-btn${subLab === 'schema-drift' ? ' is-active' : ''}`}
            data-testid="lab4-tab-drift"
            aria-selected={subLab === 'schema-drift'}
            onClick={() => setSubLab('schema-drift')}
          >
            实验 C：Schema 漂移拦截
          </button>
        </div>
      </div>

      {subLab === 'owa-shacl' && (
        <div className="lab-cards-grid" data-testid="lab4-owa-shacl-panel">
          <article className="lab-poe-step">
            <span className="lab-step-badge">实验 A · 开放世界预测（知味茶饮）</span>
            <p className="lab-prompt">
              定义 <code>orderAtStore rdfs:domain StoreOrder</code> 且 <code>rdfs:range Store</code>
              ，现在录入订单 <code>#SO-204</code> 却漏填下单门店，RDFS 推理会报错吗？
            </p>
            <div className="lab-option-list">
              <button
                type="button"
                className={`lab-option-btn${owaPredict === 'error' ? ' is-selected' : ''}`}
                data-testid="lab4-predict-error"
                onClick={() => setOwaPredict('error')}
              >
                会立即报“缺少下单门店”错误
              </button>
              <button
                type="button"
                className={`lab-option-btn${owaPredict === 'infer' ? ' is-selected' : ''}`}
                data-testid="lab4-predict-infer"
                onClick={() => setOwaPredict('infer')}
              >
                不会报错！domain/range 只在有边时推导类型，漏填靠 SHACL 拦截
              </button>
            </div>
            {owaPredict && (
              <p className={owaPredict === 'infer' ? 'lab-verdict is-ok' : 'lab-verdict is-warn'}>
                {owaPredict === 'infer'
                  ? '正确！开放世界默认“只是还没填”，RDFS 只做推导；必须叠加必填约束（SHACL sh:minCount 1，CWA）才会报错。'
                  : '常见误区！RDFS domain/range 不是必填校验，只有开启右侧 SHACL sh:minCount 1 才会拦截漏填。'}
              </p>
            )}
          </article>

          <article className="lab-poe-step">
            <span className="lab-step-badge">切换对比：OWA 推理 vs CWA SHACL</span>
            <button
              type="button"
              className="sandbox-primary-btn"
              data-testid="lab4-toggle-shacl"
              aria-pressed={enableShacl}
              disabled={!owaPredict}
              onClick={() => {
                setEnableShacl((old) => {
                  const next = !old
                  if (next) microLabProgressStore.markLabCompleted('lab-04-owa-shacl-drift')
                  return next
                })
              }}
            >
              {enableShacl
                ? '✓ 已开启 SHACL sh:minCount 1 (CWA)'
                : '开启 SHACL sh:minCount 1 (CWA)'}
            </button>
            {!owaPredict ? (
              <div className="lab-verdict is-warn" data-testid="lab4-owa-locked">
                <p>请先在左侧完成【预测】选择，再开启 SHACL 约束对照，避免提前剧透结果。</p>
              </div>
            ) : (
              <div className={enableShacl ? 'graph-conflict-box' : 'lab-verdict is-ok'}>
                {enableShacl ? (
                  <p data-testid="lab4-shacl-violation">
                    <strong>[SHACL Violation]</strong> 订单 #SO-204 缺少 <code>orderAtStore</code>（
                    <code>sh:minCount 1</code> 必填违规）；入库门禁阻断提交！
                  </p>
                ) : (
                  <p data-testid="lab4-owa-pass">
                    <strong>[OWA 模式]</strong> 即使订单 #SO-204 缺少下单门店，RDFS
                    也不会报错；它仅依据已有边继续推导 <code>domain/range</code> 所属类型。
                  </p>
                )}
              </div>
            )}
          </article>
        </div>
      )}

      {subLab === 'tbox-abox' && (
        <div className="lab-cards-grid" data-testid="lab4-tbox-abox-panel">
          <article className="lab-poe-step">
            <span className="lab-step-badge">实验 B · 变更影响半径对照（紫皮书 8.4.2）</span>
            <div className="lab-toggle-group">
              <button
                type="button"
                className={`pb-chip-btn${changeKind === 'abox' ? ' is-active' : ''}`}
                data-testid="lab4-change-abox"
                onClick={() => setChangeKind('abox')}
              >
                修改 ABox（实例事实）：新增订单 #SO-104
              </button>
              <button
                type="button"
                className={`pb-chip-btn${changeKind === 'tbox' ? ' is-active' : ''}`}
                data-testid="lab4-change-tbox"
                onClick={() => {
                  setChangeKind('tbox')
                  microLabProgressStore.markLabCompleted('lab-04-owa-shacl-drift')
                }}
              >
                修改 TBox（结构定义）：调整 BlackGoldMember 父类
              </button>
            </div>
            <div className={changeKind === 'tbox' ? 'pb-warning-box' : 'lab-verdict is-ok'}>
              {changeKind === 'abox' ? (
                <p>
                  <strong>ABox 增量影响：</strong>
                  仅更新当前项目快照中的实例事实与该订单关联的推导结论，概念规则版本与所有历史查询模板保持稳定。
                </p>
              ) : (
                <p>
                  <strong>TBox 全局涟漪：</strong>
                  修改类层级或属性定义会使全部依赖旧概念口径的查询、SHACL 规则与学习检查进入{' '}
                  <code>stale（已过期）</code>，必须全量重算并确认差异。
                </p>
              )}
            </div>
          </article>
        </div>
      )}

      {subLab === 'schema-drift' && (
        <div className="lab-cards-grid" data-testid="lab4-schema-drift-panel">
          <article className="lab-poe-step">
            <span className="lab-step-badge">实验 C · 上游字段改名 Schema 漂移</span>
            <p className="lab-prompt">
              上游业务表突然把列名 <code>store_id</code> 改名为 <code>shop_code</code>：
            </p>
            <div className="lab-toggle-group">
              <button
                type="button"
                className={`pb-chip-btn${!driftMitigated ? ' is-active' : ''}`}
                data-testid="lab4-drift-silent"
                onClick={() => {
                  setDriftMitigated(false)
                  microLabProgressStore.markLabCompleted('lab-04-owa-shacl-drift')
                }}
              >
                无防护脚本（静默失效）
              </button>
              <button
                type="button"
                className={`pb-chip-btn${driftMitigated ? ' is-active' : ''}`}
                data-testid="lab4-drift-preview"
                onClick={() => setDriftMitigated(true)}
              >
                本软件 02 映射预览差异与冲突拦截
              </button>
            </div>
            <div className={driftMitigated ? 'lab-verdict is-ok' : 'graph-conflict-box'}>
              {driftMitigated ? (
                <p>
                  <strong>受控拦截：</strong>映射预览立即对比出旧映射列 <code>store_id</code>{' '}
                  缺失与主键冲突，拒绝自动覆写历史快照，保留旧版本并提示人工更新列映射规则。
                </p>
              ) : (
                <p>
                  <strong>静默灾难：</strong>脚本读到 <code>undefined</code>{' '}
                  后生成大量空门店引用，直到月末报表才发现高流失会员推导全军覆没！
                </p>
              )}
            </div>
          </article>
        </div>
      )}

      <div
        className="lab-engine-boundary-banner"
        data-testid="lab-engine-boundary-banner"
        role="note"
      >
        <strong>引擎边界声明：</strong>
        {OWL_LAB_ENGINE_BOUNDARY}
      </div>
    </section>
  )
}
