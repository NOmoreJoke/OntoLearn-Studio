import { useState } from 'react'
import {
  PRD_ORDER_STORY_SEGMENTS,
  REIFIED_SO101_TRIPLES,
  type PrdSegmentRole,
  type SandboxTriple,
} from './foundation-types'

export type PrdConceptClinicProps = {
  hasProject: boolean
  reified: boolean
  onReifyOrderModel(): void
  onApplyDraftToOntology(triples: readonly SandboxTriple[]): void
}

type ClinicRoomId = 'reification' | 'tbox-abox' | 'rdf-vs-lpg'

const ROLE_CSS: Record<PrdSegmentRole, string> = {
  class: 'prd-token is-class',
  objectProperty: 'prd-token is-object',
  dataProperty: 'prd-token is-data',
  rule: 'prd-token is-rule',
}

export function PrdConceptClinic({
  hasProject,
  reified,
  onReifyOrderModel,
  onApplyDraftToOntology,
}: PrdConceptClinicProps) {
  const [room, setRoom] = useState<ClinicRoomId>('reification')
  const [selectedSegmentId, setSelectedSegmentId] = useState<string>(
    PRD_ORDER_STORY_SEGMENTS[2]!.id,
  )
  const activeSegment =
    PRD_ORDER_STORY_SEGMENTS.find((s) => s.id === selectedSegmentId) ?? PRD_ORDER_STORY_SEGMENTS[0]!

  return (
    <div className="clinic-wrapper">
      <div
        className="clinic-room-tabs"
        data-testid="clinic-room-tabs"
        role="tablist"
        aria-label="坏模型 3 诊室切换"
      >
        <button
          type="button"
          role="tab"
          className={`pb-chip-btn${room === 'reification' ? ' is-active' : ''}`}
          data-testid="clinic-room-reification"
          aria-selected={room === 'reification'}
          onClick={() => setRoom('reification')}
        >
          诊室 1：二元直连 → 事件实体化
        </button>
        <button
          type="button"
          role="tab"
          className={`pb-chip-btn${room === 'tbox-abox' ? ' is-active' : ''}`}
          data-testid="clinic-room-tbox-abox"
          aria-selected={room === 'tbox-abox'}
          onClick={() => setRoom('tbox-abox')}
        >
          诊室 2：TBox 与 ABox 混杂（紫皮书 8.4.2）
        </button>
        <button
          type="button"
          role="tab"
          className={`pb-chip-btn${room === 'rdf-vs-lpg' ? ' is-active' : ''}`}
          data-testid="clinic-room-rdf-lpg"
          aria-selected={room === 'rdf-vs-lpg'}
          onClick={() => setRoom('rdf-vs-lpg')}
        >
          诊室 3：RDF 事件实体 vs LPG 边属性（紫皮书 4.2）
        </button>
      </div>

      {room === 'reification' && (
        <div className="clinic-grid" data-testid="prd-concept-clinic">
          <section className="clinic-prd-panel" aria-label="PRD 业务原文四色圈词">
            <div className="clinic-panel-head">
              <h3>业务 PRD 原文四色圈词</h3>
              <span>点击下方标注词段，查看它属于哪类本体元素</span>
            </div>

            <div className="clinic-legend" aria-label="四色圈词图例">
              <span className="prd-legend is-class">[实体类] 紫标</span>
              <span className="prd-legend is-object">[对象关系/事件] 蓝标</span>
              <span className="prd-legend is-data">[属性数值] 绿标</span>
              <span className="prd-legend is-rule">[规则推导] 橙标</span>
            </div>

            <div className="clinic-story-box">
              {PRD_ORDER_STORY_SEGMENTS.map((seg, idx) => (
                <span key={seg.id}>
                  {idx > 0 && '，'}
                  <button
                    type="button"
                    className={`${ROLE_CSS[seg.role]}${selectedSegmentId === seg.id ? ' is-active' : ''}`}
                    data-testid={`clinic-segment-${seg.id}`}
                    aria-pressed={selectedSegmentId === seg.id}
                    onClick={() => setSelectedSegmentId(seg.id)}
                  >
                    <span className="prd-role-tag">[{seg.roleLabel}]</span> {seg.text}
                  </button>
                </span>
              ))}
              。
            </div>

            <article className="clinic-segment-detail" data-testid="clinic-segment-detail">
              <div className="clinic-detail-head">
                <span className={ROLE_CSS[activeSegment.role]}>{activeSegment.roleLabel}</span>
                <code>{activeSegment.mappedTarget}</code>
              </div>
              <p>{activeSegment.explanation}</p>
            </article>
          </section>

          <section className="clinic-diagnosis-panel" aria-label="坏模型诊所与事件实体化重构">
            <article className="clinic-card is-bad" data-testid="clinic-bad-model">
              <div className="clinic-card-badge is-bad">❌ 常见坏模型：二元直接连线</div>
              <p className="clinic-formula">王敏 #M-018 —[购买了]→ 杨枝甘露</p>
              <ul>
                <li>无法在同一笔购买中挂载“杨枝甘露 + 茉莉奶绿”两杯商品明细；</li>
                <li>
                  实付金额 36.00 元、外卖超时 25 分钟无独立节点可挂，只能错误写到会员或商品上；
                </li>
                <li>复购多次后，客诉单 #CP-301 无法精确定位究竟针对哪一次下单。</li>
              </ul>
            </article>

            <article
              className={`clinic-card is-good${reified ? ' is-reified' : ''}`}
              data-testid="clinic-reified-model"
            >
              <div className="clinic-card-badge is-good">
                ✅ 标准重构：事件实体化（订单 #SO-101）
              </div>
              <p className="clinic-formula">
                门店订单 #SO-101 作为中间事件圆节点，同时挂接会员、门店、多杯商品与实付金额
              </p>
              <ul>
                {REIFIED_SO101_TRIPLES.map((t) => (
                  <li key={t.id}>
                    <code>{t.subjectLabel}</code> — {t.predicateLabel} →{' '}
                    <strong>{t.objectLabel}</strong>
                  </li>
                ))}
              </ul>

              <div className="clinic-actions">
                <button
                  type="button"
                  className="sandbox-primary-btn"
                  data-testid="clinic-reify-btn"
                  onClick={onReifyOrderModel}
                >
                  {reified
                    ? '✓ 已重构为标准订单实体模型 (#SO-101)'
                    : '一键重构为标准订单实体模型 (#SO-101)'}
                </button>

                <button
                  type="button"
                  className="sandbox-secondary-btn"
                  data-testid={
                    hasProject ? 'foundation-apply-to-ontology' : 'foundation-create-and-apply'
                  }
                  disabled={!reified}
                  onClick={() => onApplyDraftToOntology(REIFIED_SO101_TRIPLES)}
                >
                  {hasProject
                    ? '将 #SO-101 重构三元组带入 01 本体构建草稿'
                    : '新建茶饮练习项目并带入 01 本体构建草稿'}
                </button>
              </div>
            </article>
          </section>
        </div>
      )}

      {room === 'tbox-abox' && (
        <div className="clinic-diagnosis-panel" data-testid="clinic-room-tbox-abox-panel">
          <article className="clinic-card is-bad">
            <div className="clinic-card-badge is-bad">
              ❌ 坏模型：TBox 概念层级与 ABox 实例事实混杂
            </div>
            <p className="clinic-formula">
              错误示例：把 <code>黑金会员 subClassOf 注册会员</code> 与{' '}
              <code>#SO-101 orderedBy 王敏</code> 当成同一张普通关系表混存、随意改类目名
            </p>
            <ul>
              <li>将具体人“王敏”建成 owl:Class，导致规则无法遍历或产生元类混乱；</li>
              <li>
                修改 TBox 类层级只影响新数据？错！它会让全部既有推导、SHACL 检验和历史查询瞬间过期；
              </li>
              <li>在实例层手写临时业务枚举替代类声明，导致子类继承失效。</li>
            </ul>
          </article>

          <article className="clinic-card is-good is-reified">
            <div className="clinic-card-badge is-good">
              ✅ 正确分层：TBox 结构定义 vs ABox 实例事实
            </div>
            <ul>
              <li>
                <strong>TBox（结构层）：</strong>
                <code>BlackGoldMember rdfs:subClassOf Member</code>、<code>orderedBy</code> 的
                domain/range —— 稳定、低频变更、全局生效。
              </li>
              <li>
                <strong>ABox（事实层）：</strong>
                <code>#M-018 rdf:type BlackGoldMember</code>、<code>#SO-101 orderedBy #M-018</code>{' '}
                —— 随业务流水高频增量提交，不破坏类结构。
              </li>
            </ul>
          </article>
        </div>
      )}

      {room === 'rdf-vs-lpg' && (
        <div className="clinic-diagnosis-panel" data-testid="clinic-room-rdf-lpg-panel">
          <article className="clinic-card is-compare">
            <div className="clinic-card-badge is-compare">
              图谱本体（Neo4j LPG）：边可直接挂属性
            </div>
            <p className="clinic-formula">
              <code>
                (母公司)-[:INVESTS_IN &#123;shareRatio: 0.51, since: 2024&#125;]-&gt;(子公司)
              </code>
            </p>
            <ul>
              <li>
                在 LPG（标签属性图）里，每条关系边自带内部键值对，适合直接记录持股比例、交易权重；
              </li>
              <li>
                局限：边属性无法再作为主语向外连出第三条边（例如难以让“该笔投资被某份审计报告引用”）。
              </li>
            </ul>
          </article>

          <article className="clinic-card is-good is-reified">
            <div className="clinic-card-badge is-good">
              语义本体（RDF / 本软件）：事件实体化（Reification）
            </div>
            <p className="clinic-formula">
              <code>
                #SO-101 a StoreOrder; orderedBy #M-018; paidAmount 36.00; complaintForOrder #CP-301
              </code>
            </p>
            <ul>
              <li>RDF 三元组只有 (S, P, O) 三个位置，谓词边本身不能直接挂属性；</li>
              <li>
                将“购买/投资”升格为独立事件圆节点（#SO-101），既能挂金额与多杯商品，还能被客诉单
                #CP-301 精准指向！
              </li>
            </ul>
          </article>
        </div>
      )}
    </div>
  )
}
