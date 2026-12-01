import { useState } from 'react'
import { LiveTripleMiniGraph } from '../LiveTripleMiniGraph'
import type { SandboxTriple } from '../foundation-types'
import {
  OWL_COMPLETED_THRESHOLD,
  OWL_LAB_ENGINE_BOUNDARY,
  evaluateOwlMicroLab,
  microLabProgressStore,
  type MicroLabEdge,
  type OwlCharacteristicId,
  type OwlLabOptions,
} from './micro-lab-engine'
import { OWL_CHARACTERISTIC_SPECS } from './owl-characteristics-spec'

export type OwlSemanticsLabProps = {
  completedItems: Readonly<Record<string, boolean>>
}

function edgeToSandboxTriple(edge: MicroLabEdge): SandboxTriple {
  const kind = edge.objectKind ?? 'entity'
  return {
    id: edge.id,
    subjectId: edge.subjectId,
    subjectLabel: edge.subjectLabel,
    predicateId: edge.predicateId,
    predicateLabel: edge.predicateLabel,
    objectValue: edge.objectId,
    objectLabel: edge.objectLabel,
    objectKind: kind,
    derived: edge.derived,
    rdfSubject: `urn:ontolearn:lab:${edge.subjectId}`,
    rdfPredicate: `urn:ontolearn:lab:${edge.predicateId}`,
    rdfObject: kind === 'entity' ? `<urn:ontolearn:lab:${edge.objectId}>` : `"${edge.objectLabel}"`,
  }
}

export function OwlSemanticsLab({ completedItems }: OwlSemanticsLabProps) {
  const [selectedId, setSelectedId] = useState<OwlCharacteristicId>('transitive')
  const [predictions, setPredictions] = useState<Record<string, string>>({})
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})
  const [optionsByItem, setOptionsByItem] = useState<Record<string, OwlLabOptions>>({})

  const spec =
    OWL_CHARACTERISTIC_SPECS.find((item) => item.id === selectedId) ?? OWL_CHARACTERISTIC_SPECS[0]!
  const options: OwlLabOptions = optionsByItem[spec.id] ?? { enabled: false }
  const graphState = evaluateOwlMicroLab(spec, options)
  const chosenPrediction = predictions[spec.id]
  const isRevealed = Boolean(revealed[spec.id])
  const completedCount = OWL_CHARACTERISTIC_SPECS.filter((item) => completedItems[item.id]).length

  const displayTriples = [
    ...graphState.assertedEdges.map(edgeToSandboxTriple),
    ...graphState.derivedEdges.map(edgeToSandboxTriple),
  ]

  function updateOptions(patch: Partial<OwlLabOptions>) {
    if (!isRevealed) return
    const nextOptions: OwlLabOptions = {
      ...(optionsByItem[spec.id] ?? { enabled: false }),
      ...patch,
    }
    setOptionsByItem((prev) => ({
      ...prev,
      [spec.id]: nextOptions,
    }))
    if (nextOptions.enabled) {
      microLabProgressStore.markOwlItemCompleted(spec.id)
    }
  }

  return (
    <section
      className="lab-container"
      data-testid="owl-semantics-lab"
      aria-label="Lab 3 OWL 语义特征互动推演台"
    >
      <div className="lab-header-card">
        <div>
          <p className="foundation-eyebrow">LAB 3 · OWL 7 大属性特征 + 3 组 4 项核心公理对照</p>
          <h2>POE 互动推演：先预测，再拨动开关观察虚线推导与逻辑冲突</h2>
        </div>
        <span className="foundation-progress-pill" data-testid="owl-lab-progress">
          已完成 {completedCount} / {OWL_CHARACTERISTIC_SPECS.length} 项（达标需 ≥{' '}
          {OWL_COMPLETED_THRESHOLD} 项）
        </span>
      </div>

      <div className="lab-pill-grid" role="tablist" aria-label="OWL 10 项微实验切换">
        {OWL_CHARACTERISTIC_SPECS.map((item) => {
          const active = item.id === spec.id
          const done = Boolean(completedItems[item.id])
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              className={`lab-item-pill${active ? ' is-current' : ''}${done ? ' is-done' : ''}`}
              data-testid={`owl-item-${item.id}`}
              aria-selected={active}
              onClick={() => setSelectedId(item.id)}
            >
              <span>
                {done ? '✓ ' : ''}
                {item.code}
              </span>
              <strong>{item.title}</strong>
            </button>
          )
        })}
      </div>

      <div className="foundation-main-split">
        <div className="lab-poe-column">
          <article className="lab-spec-card">
            <div className="lab-spec-head">
              <span className="lab-code-badge">{spec.owlTerm}</span>
              <code className="lab-formula">{spec.logicFormula}</code>
            </div>
            <ul className="lab-usecase-list">
              {spec.businessUseCases.map((uc) => (
                <li key={uc.domain}>
                  <strong>{uc.domain}：</strong>
                  {uc.example}
                </li>
              ))}
            </ul>
          </article>

          <article className="lab-poe-step" data-testid="owl-step-predict">
            <span className="lab-step-badge">1 · PREDICT（先预测）</span>
            <p className="lab-prompt">{spec.predictPrompt}</p>
            <div className="lab-option-list">
              {spec.predictOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid="owl-predict-option"
                  data-option-id={opt.id}
                  className={`lab-option-btn${chosenPrediction === opt.id ? ' is-selected' : ''}`}
                  aria-pressed={chosenPrediction === opt.id}
                  onClick={() => {
                    setPredictions((prev) => ({ ...prev, [spec.id]: opt.id }))
                  }}
                >
                  {opt.text}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="sandbox-secondary-btn"
              data-testid="owl-submit-prediction"
              disabled={!chosenPrediction}
              onClick={() => {
                setRevealed((prev) => ({ ...prev, [spec.id]: true }))
              }}
            >
              锁定预测并解锁观察
            </button>
            {isRevealed && (
              <p
                className={
                  chosenPrediction === spec.correctOptionId
                    ? 'lab-verdict is-ok'
                    : 'lab-verdict is-warn'
                }
                data-testid="owl-predict-verdict"
              >
                {chosenPrediction === spec.correctOptionId
                  ? '预测准确！请继续在下方拨动特征开关实证观察。'
                  : '与直觉相反！请拨动下方特征开关，亲眼看图谱如何演化。'}
              </p>
            )}
          </article>

          <article className="lab-poe-step" data-testid="owl-step-observe">
            <span className="lab-step-badge">2 · OBSERVE（拨动特性开关观察图谱）</span>
            <div className="lab-toggle-group">
              <button
                type="button"
                className={`sandbox-primary-btn${options.enabled ? ' is-on' : ''}`}
                data-testid="owl-toggle-enable"
                aria-pressed={options.enabled}
                disabled={!isRevealed}
                onClick={() => updateOptions({ enabled: !options.enabled })}
              >
                {options.enabled ? `✓ 已开启 ${spec.owlTerm}` : `开启 ${spec.owlTerm}`}
              </button>

              {spec.id === 'asymmetric' && (
                <button
                  type="button"
                  className="sandbox-secondary-btn"
                  data-testid="owl-toggle-reverse-edge"
                  aria-pressed={Boolean(options.extraReverseEdge)}
                  disabled={!isRevealed}
                  onClick={() =>
                    updateOptions({ enabled: true, extraReverseEdge: !options.extraReverseEdge })
                  }
                >
                  {options.extraReverseEdge
                    ? '✓ 已加反向边：条款A → 条款D'
                    : '注入反向边：条款A → 条款D'}
                </button>
              )}

              {spec.id === 'irreflexive' && (
                <button
                  type="button"
                  className="sandbox-secondary-btn"
                  data-testid="owl-toggle-self-loop"
                  aria-pressed={Boolean(options.extraSelfLoop)}
                  disabled={!isRevealed}
                  onClick={() =>
                    updateOptions({ enabled: true, extraSelfLoop: !options.extraSelfLoop })
                  }
                >
                  {options.extraSelfLoop
                    ? '✓ 已注入自批边：阿杰 → 阿杰'
                    : '注入自批边：阿杰 → 阿杰'}
                </button>
              )}

              {spec.id === 'functional' && (
                <>
                  <button
                    type="button"
                    className="sandbox-secondary-btn"
                    data-testid="owl-toggle-different-from"
                    aria-pressed={Boolean(options.differentFrom)}
                    disabled={!isRevealed}
                    onClick={() =>
                      updateOptions({
                        enabled: true,
                        differentFrom: !options.differentFrom,
                        shaclMaxCount1: false,
                      })
                    }
                  >
                    {options.differentFrom
                      ? '✓ 已声明 #M-018 owl:differentFrom #M-209'
                      : '添加 owl:differentFrom'}
                  </button>
                  <button
                    type="button"
                    className="sandbox-secondary-btn"
                    data-testid="owl-toggle-shacl-max1"
                    aria-pressed={Boolean(options.shaclMaxCount1)}
                    disabled={!isRevealed}
                    onClick={() =>
                      updateOptions({
                        enabled: true,
                        shaclMaxCount1: !options.shaclMaxCount1,
                        differentFrom: false,
                      })
                    }
                  >
                    {options.shaclMaxCount1
                      ? '✓ 已启用 SHACL sh:maxCount 1 (CWA)'
                      : '切换为 SHACL maxCount=1'}
                  </button>
                </>
              )}

              {spec.id === 'disjoint-with' && (
                <button
                  type="button"
                  className="sandbox-secondary-btn"
                  data-testid="owl-toggle-disjoint-tag"
                  aria-pressed={Boolean(options.extraDisjointClass)}
                  disabled={!isRevealed}
                  onClick={() =>
                    updateOptions({
                      enabled: true,
                      extraDisjointClass: !options.extraDisjointClass,
                    })
                  }
                >
                  {options.extraDisjointClass
                    ? '✓ 已同时打上「加盟店」类标签'
                    : '同时打上「加盟店」类标签'}
                </button>
              )}

              {spec.id === 'some-all-values' && (
                <>
                  <button
                    type="button"
                    className="sandbox-secondary-btn"
                    data-testid="owl-toggle-missing-engine"
                    aria-pressed={Boolean(options.missingEngine)}
                    disabled={!isRevealed}
                    onClick={() =>
                      updateOptions({ enabled: true, missingEngine: !options.missingEngine })
                    }
                  >
                    {options.missingEngine
                      ? '✓ 已隐藏发动机（测 ∃ OWA）'
                      : '隐藏发动机（测 ∃ OWA）'}
                  </button>
                  <button
                    type="button"
                    className="sandbox-secondary-btn"
                    data-testid="owl-toggle-forbidden-part"
                    aria-pressed={Boolean(options.forbiddenPart)}
                    disabled={!isRevealed}
                    onClick={() =>
                      updateOptions({ enabled: true, forbiddenPart: !options.forbiddenPart })
                    }
                  >
                    {options.forbiddenPart
                      ? '✓ 已误挂越野套件（测 ∀ 冲突）'
                      : '误挂越野套件（测 ∀ 冲突）'}
                  </button>
                </>
              )}
            </div>

            <ul className="lab-trace-list" data-testid="owl-trace-logs">
              {graphState.traceLogs.map((log, i) => (
                <li key={i}>{log}</li>
              ))}
            </ul>
          </article>

          <article className="lab-poe-step is-explain" data-testid="owl-step-explain">
            <span className="lab-step-badge">3 · EXPLAIN（反直觉坑）</span>
            {isRevealed && options.enabled ? (
              <div data-testid="owl-explain-unlocked">
                <p>{spec.antiIntuitionTrap}</p>
                <p className="pb-muted">
                  <strong>本软件引擎边界：</strong>
                  {spec.engineBoundaryNote}
                </p>
              </div>
            ) : (
              <p className="pb-muted" data-testid="owl-explain-locked">
                {!isRevealed
                  ? '步骤 1：请先在上方完成【预测（Predict）】并锁定，避免直接剧透答案。'
                  : '步骤 2：预测已锁定！请拨动上方开关执行【观察（Observe）】，随后自动解锁实证解释。'}
              </p>
            )}
          </article>
        </div>

        <LiveTripleMiniGraph
          triples={displayTriples}
          sameAsPairs={graphState.sameAsPairs}
          conflicts={graphState.conflicts}
        />
      </div>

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
