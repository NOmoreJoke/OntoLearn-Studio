import { useState } from 'react'
import type { ConceptLabId } from './four-quadrants'
import {
  DEFAULT_DECISION_ANSWERS,
  FOUR_SELECTION_PITFALLS,
  SIXTEEN_SCENARIO_MATRIX,
  THREE_EVOLUTION_PATTERNS,
  evaluateSelectionDecision,
  type DecisionAnswerMap,
} from './selection-decision-tree'
import './learning-architecture.css'

export type QuadrantSelectorWizardProps = {
  onOpenLab?(labId: ConceptLabId): void
}

type ArchitectReferenceTab = 'wizard' | 'matrix16' | 'evolution' | 'pitfalls'

export function QuadrantSelectorWizard({ onOpenLab }: QuadrantSelectorWizardProps) {
  const [answers, setAnswers] = useState<DecisionAnswerMap>(DEFAULT_DECISION_ANSWERS)
  const [activeTab, setActiveTab] = useState<ArchitectReferenceTab>('wizard')

  const recommendation = evaluateSelectionDecision(answers)

  return (
    <section
      className="pb-selector-wizard"
      data-testid="quadrant-selector-wizard"
      aria-label="紫皮书第 8 章交互式本体选型决策器"
    >
      <div className="pb-section-head">
        <div>
          <p className="pb-eyebrow">STAGE 4 · ARCHITECT（紫皮书第 8 章逐层排除法）</p>
          <h3>交互式四象选型决策器</h3>
          <p className="pb-muted">
            通过 3 步业务问题排除伪需求，确定首选本体象限、世界假设警示与演进路径。
          </p>
        </div>
        <div className="pb-ref-tabs" role="tablist" aria-label="选型参考视图切换">
          <button
            type="button"
            role="tab"
            className={`pb-chip-btn${activeTab === 'wizard' ? ' is-active' : ''}`}
            data-testid="wizard-tab-decision"
            aria-selected={activeTab === 'wizard'}
            onClick={() => setActiveTab('wizard')}
          >
            3 步决策向导
          </button>
          <button
            type="button"
            role="tab"
            className={`pb-chip-btn${activeTab === 'matrix16' ? ' is-active' : ''}`}
            data-testid="wizard-tab-matrix16"
            aria-selected={activeTab === 'matrix16'}
            onClick={() => setActiveTab('matrix16')}
          >
            16 场景匹配表
          </button>
          <button
            type="button"
            role="tab"
            className={`pb-chip-btn${activeTab === 'evolution' ? ' is-active' : ''}`}
            data-testid="wizard-tab-evolution"
            aria-selected={activeTab === 'evolution'}
            onClick={() => setActiveTab('evolution')}
          >
            3 种演进组合
          </button>
          <button
            type="button"
            role="tab"
            className={`pb-chip-btn${activeTab === 'pitfalls' ? ' is-active' : ''}`}
            data-testid="wizard-tab-pitfalls"
            aria-selected={activeTab === 'pitfalls'}
            onClick={() => setActiveTab('pitfalls')}
          >
            4 大选型误区
          </button>
        </div>
      </div>

      {activeTab === 'wizard' && (
        <div className="pb-wizard-layout">
          <div className="pb-wizard-steps">
            <fieldset className="pb-wizard-step">
              <legend>第 1 步 · 核心诉求是否需要“执行动作 / 约束 AI 行动”？</legend>
              <div className="pb-wizard-options">
                <button
                  type="button"
                  className={`pb-option-btn${answers.needsDynamicAction === 'static' ? ' is-selected' : ''}`}
                  data-testid="wizard-step1-static"
                  aria-pressed={answers.needsDynamicAction === 'static'}
                  onClick={() => setAnswers((prev) => ({ ...prev, needsDynamicAction: 'static' }))}
                >
                  <strong>静态知识建模 / 查询 / 推导（Static）</strong>
                  <span>聚焦口径统一、逻辑检查、风险识别与关系溯源</span>
                </button>
                <button
                  type="button"
                  className={`pb-option-btn${answers.needsDynamicAction === 'dynamic' ? ' is-selected' : ''}`}
                  data-testid="wizard-step1-dynamic"
                  aria-pressed={answers.needsDynamicAction === 'dynamic'}
                  onClick={() => setAnswers((prev) => ({ ...prev, needsDynamicAction: 'dynamic' }))}
                >
                  <strong>动态决策执行 / Agent 行动约束（Dynamic）</strong>
                  <span>需要触发工单/回写源系统，或对 AI 工具调用设防线</span>
                </button>
              </div>
            </fieldset>

            {answers.needsDynamicAction === 'static' ? (
              <fieldset className="pb-wizard-step">
                <legend>第 2 步 · 更侧重形式化逻辑推导校验，还是多跳路径检索？</legend>
                <div className="pb-wizard-options">
                  <button
                    type="button"
                    className={`pb-option-btn${answers.staticGoal === 'reasoning' ? ' is-selected' : ''}`}
                    data-testid="wizard-step2-reasoning"
                    aria-pressed={answers.staticGoal === 'reasoning'}
                    onClick={() => setAnswers((prev) => ({ ...prev, staticGoal: 'reasoning' }))}
                  >
                    <strong>自动分类推理 + 逻辑与 SHACL 校验</strong>
                    <span>如高风险设备推导、法规互斥审计、概念子类继承</span>
                  </button>
                  <button
                    type="button"
                    className={`pb-option-btn${answers.staticGoal === 'traversal' ? ' is-selected' : ''}`}
                    data-testid="wizard-step2-traversal"
                    aria-pressed={answers.staticGoal === 'traversal'}
                    onClick={() => setAnswers((prev) => ({ ...prev, staticGoal: 'traversal' }))}
                  >
                    <strong>N 跳路径遍历 + 边权重 + GraphRAG</strong>
                    <span>如股权穿透、会员-订单-门店关系串联、断供影响半径</span>
                  </button>
                </div>
              </fieldset>
            ) : (
              <fieldset className="pb-wizard-step">
                <legend>第 2 步 · 动态层面的核心痛点是什么？</legend>
                <div className="pb-wizard-options">
                  <button
                    type="button"
                    className={`pb-option-btn${answers.dynamicGoal === 'operational-loop' ? ' is-selected' : ''}`}
                    data-testid="wizard-step2-operational"
                    aria-pressed={answers.dynamicGoal === 'operational-loop'}
                    onClick={() =>
                      setAnswers((prev) => ({ ...prev, dynamicGoal: 'operational-loop' }))
                    }
                  >
                    <strong>企业级 Object–Action–Writeback 决策闭环</strong>
                    <span>要求事件幂等、防级联死循环与受控源系统写回</span>
                  </button>
                  <button
                    type="button"
                    className={`pb-option-btn${answers.dynamicGoal === 'agent-guardrail' ? ' is-selected' : ''}`}
                    data-testid="wizard-step2-agent"
                    aria-pressed={answers.dynamicGoal === 'agent-guardrail'}
                    onClick={() =>
                      setAnswers((prev) => ({ ...prev, dynamicGoal: 'agent-guardrail' }))
                    }
                  >
                    <strong>约束 AI Agent 遵守业务红线与 SOP</strong>
                    <span>防止越权修改、超额退款、跳过 CRITICAL 必检步骤</span>
                  </button>
                </div>
              </fieldset>
            )}

            <fieldset className="pb-wizard-step">
              <legend>第 3 步 · 团队当前工程与合规成熟度？</legend>
              <div className="pb-wizard-options">
                <button
                  type="button"
                  className={`pb-option-btn${answers.teamReadiness === 'lean-pragmatic' ? ' is-selected' : ''}`}
                  data-testid="wizard-step3-lean"
                  aria-pressed={answers.teamReadiness === 'lean-pragmatic'}
                  onClick={() =>
                    setAnswers((prev) => ({ ...prev, teamReadiness: 'lean-pragmatic' }))
                  }
                >
                  <strong>业务敏捷起步（先用 3–5 类跑通最小闭环）</strong>
                  <span>优先控制复杂度与学习成本，逐步演进约束</span>
                </button>
                <button
                  type="button"
                  className={`pb-option-btn${answers.teamReadiness === 'strict-compliance' ? ' is-selected' : ''}`}
                  data-testid="wizard-step3-strict"
                  aria-pressed={answers.teamReadiness === 'strict-compliance'}
                  onClick={() =>
                    setAnswers((prev) => ({ ...prev, teamReadiness: 'strict-compliance' }))
                  }
                >
                  <strong>强审计合规（须保留完整证据链与不可绕过门禁）</strong>
                  <span>要求静态检查、版本快照与人工 Diff 批复闭环</span>
                </button>
              </div>
            </fieldset>
          </div>

          <article className="pb-wizard-result" data-testid="wizard-recommendation">
            <span className="pb-axis-pill">选型建议输出</span>
            <h4>{recommendation.title}</h4>
            <p>{recommendation.rationale}</p>

            <div className="pb-warning-box">
              <strong>世界假设警示：</strong>
              {recommendation.worldAssumptionWarning}
            </div>

            <div className="pb-stack-row">
              <strong>推荐技术栈：</strong>
              <div className="pb-stack-pills">
                {recommendation.techStack.map((tech) => (
                  <span key={tech} className="pb-stack-pill">
                    {tech}
                  </span>
                ))}
              </div>
            </div>

            <p className="pb-evolution-note">
              <strong>演进路径：</strong>
              {recommendation.evolutionAdvice}
            </p>
            <p className="pb-pitfall-callout">
              <strong>避坑提醒：</strong>
              {recommendation.pitfallReminder}
            </p>

            {onOpenLab && (
              <button
                type="button"
                className="pb-secondary-btn"
                data-testid="wizard-open-recommended-lab"
                onClick={() => onOpenLab(recommendation.recommendedLabId)}
              >
                去对应微实验室实证体验 →
              </button>
            )}
          </article>
        </div>
      )}

      {activeTab === 'matrix16' && (
        <div className="pb-table-wrap" data-testid="wizard-matrix-16">
          <table className="pb-data-table">
            <thead>
              <tr>
                <th>业务场景</th>
                <th>行业</th>
                <th>推荐象限</th>
                <th>选型依据</th>
              </tr>
            </thead>
            <tbody>
              {SIXTEEN_SCENARIO_MATRIX.map((row) => (
                <tr key={row.id}>
                  <td>{row.scenario}</td>
                  <td>{row.industry}</td>
                  <td>
                    <span className="pb-axis-pill">{row.quadrantLabel}</span>
                  </td>
                  <td>{row.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'evolution' && (
        <div className="pb-cards-3col" data-testid="wizard-evolution-3">
          {THREE_EVOLUTION_PATTERNS.map((item) => (
            <article key={item.id} className="pb-info-card">
              <h4>{item.title}</h4>
              <p className="pb-path-badge">{item.path}</p>
              <p>{item.whenToUse}</p>
              <p className="pb-pitfall-callout">
                <strong>关键护栏：</strong>
                {item.keyGuardrail}
              </p>
            </article>
          ))}
        </div>
      )}

      {activeTab === 'pitfalls' && (
        <div className="pb-cards-2col" data-testid="wizard-pitfalls-4">
          {FOUR_SELECTION_PITFALLS.map((item) => (
            <article key={item.id} className="pb-info-card is-warn">
              <h4>{item.title}</h4>
              <p>
                <strong>常见症状：</strong>
                {item.symptom}
              </p>
              <p>
                <strong>正确解法：</strong>
                {item.fix}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
