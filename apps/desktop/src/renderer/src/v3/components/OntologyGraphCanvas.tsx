import { useMemo, useState, type JSX } from 'react'
import { RDF_TYPE } from '../kernel/rdf-turtle'
import type { OntologyBlueprint, RdfTriple, ShaclViolation } from '../kernel/types'

export type GraphViewMode = 'chain' | 'schema' | 'instance'
export type GraphDiagramKind =
  'auto' | 'tea-chain' | 'tea-guard' | 'jinshiyuan-chain' | 'custom-chain' | 'custom-guard'

interface OntologyGraphCanvasProps {
  blueprint: OntologyBlueprint
  assertedTriples: readonly RdfTriple[]
  inferredTriples: readonly RdfTriple[]
  highlightedTriples?: readonly RdfTriple[]
  violatedEntityIris?: readonly string[]
  violations?: readonly ShaclViolation[]
  modeDefault?: GraphViewMode
  diagramKind?: GraphDiagramKind
  title?: string
}

interface PositionedNode {
  id: string
  label: string
  subtitle: string
  x: number
  y: number
  isViolated: boolean
  isHighlighted: boolean
  isInferredTag: boolean
}

interface PositionedEdge {
  id: string
  fromX: number
  fromY: number
  toX: number
  toY: number
  label: string
  inferred: boolean
  highlighted: boolean
}

interface ChainNodeItem {
  id: string
  title: string
  subtitle: string
  tone?: 'default' | 'danger' | 'purple' | 'muted'
  edgeToNext?: {
    label: string
    connected: boolean
    tone?: 'default' | 'danger' | 'purple'
  }
}

function localLabel(termValue: string, nsUri: string): string {
  if (termValue.startsWith(nsUri)) {
    return termValue.slice(nsUri.length)
  }
  const hashIdx = termValue.lastIndexOf('#')
  if (hashIdx >= 0 && hashIdx + 1 < termValue.length) {
    return termValue.slice(hashIdx + 1)
  }
  const slashIdx = termValue.lastIndexOf('/')
  if (slashIdx >= 0 && slashIdx + 1 < termValue.length) {
    return termValue.slice(slashIdx + 1)
  }
  return termValue
}

export function OntologyGraphCanvas({
  blueprint,
  assertedTriples,
  inferredTriples,
  highlightedTriples = [],
  violatedEntityIris = [],
  violations = [],
  modeDefault = 'chain',
  diagramKind = 'auto',
  title = '关系连线预览',
}: OntologyGraphCanvasProps): JSX.Element {
  const [viewMode, setViewMode] = useState<GraphViewMode>(modeDefault)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)

  const highlightedEdgeSet = useMemo(() => {
    const set = new Set<string>()
    for (const t of highlightedTriples) {
      set.add(`${t.subject.value}|${t.predicate.value}|${t.object.value}`)
    }
    return set
  }, [highlightedTriples])

  const highlightedNodeSet = useMemo(() => {
    const set = new Set<string>()
    for (const t of highlightedTriples) {
      set.add(t.subject.value)
      if (t.object.kind !== 'literal') {
        set.add(t.object.value)
      }
    }
    return set
  }, [highlightedTriples])

  const inferredTargetNodeSet = useMemo(() => {
    const set = new Set<string>()
    for (const t of inferredTriples) {
      if (t.predicate.value === RDF_TYPE) {
        set.add(t.subject.value)
      }
    }
    return set
  }, [inferredTriples])

  const violatedSet = useMemo(() => new Set(violatedEntityIris), [violatedEntityIris])

  const resolvedDiagramKind = useMemo<Exclude<GraphDiagramKind, 'auto'>>(() => {
    if (diagramKind !== 'auto') {
      return diagramKind
    }
    const hasGuardSignals =
      violations.length > 0 || violatedEntityIris.length > 0 || inferredTriples.length > 0
    if (blueprint.namespacePrefix === 'jsy') {
      return 'jinshiyuan-chain'
    }
    if (blueprint.namespacePrefix === 'tea') {
      return hasGuardSignals ? 'tea-guard' : 'tea-chain'
    }
    return hasGuardSignals ? 'custom-guard' : 'custom-chain'
  }, [
    blueprint.namespacePrefix,
    diagramKind,
    inferredTriples.length,
    violatedEntityIris.length,
    violations.length,
  ])

  const teaChainNodes = useMemo<ChainNodeItem[]>(() => {
    const hasProp = (name: string) => blueprint.objectProperties.some((p) => p.localName === name)
    const hasManagedBy = hasProp('managedBy')
    return [
      {
        id: 'cmp-01',
        title: '投诉单 CMP-01',
        subtitle: '严重超时 24 分钟',
        edgeToNext: { label: '关联订单', connected: hasProp('complaintForOrder') },
      },
      {
        id: 'so-101',
        title: '门店订单 SO-101',
        subtitle: '王敏 M-018 · 36 元',
        edgeToNext: { label: '下单门店', connected: hasProp('orderAtStore') },
      },
      {
        id: 's-01',
        title: '静安旗舰店',
        subtitle: '编号 S-01 · 华东区',
        edgeToNext: {
          label: hasManagedBy ? '负责店长' : '待连线 (manager_id)',
          connected: hasManagedBy,
        },
      },
      {
        id: 'emp-07',
        title: '店长阿杰',
        subtitle: '工号 EMP-07 · 负责门店',
        tone: hasManagedBy ? 'default' : 'muted',
      },
    ]
  }, [blueprint.objectProperties])

  const jinshiyuanChainNodes = useMemo<ChainNodeItem[]>(() => {
    const hasProp = (name: string) => blueprint.objectProperties.some((p) => p.localName === name)
    const hasMappingLink = (propName: string) =>
      assertedTriples.some((t) => t.predicate.value.endsWith(`#${propName}`))
    const scansConnected = hasProp('scansBottle') && hasMappingLink('scansBottle')
    const dealerConnected = hasProp('scanAtDealer') && hasMappingLink('scanAtDealer')
    const caseConnected =
      hasProp('caseForDealer') &&
      hasProp('caseForMember') &&
      hasMappingLink('caseForDealer') &&
      hasMappingLink('caseForMember')
    return [
      {
        id: 'dlr-nj-001',
        title: '经销商 DLR_NJ_001',
        subtitle: '南京缘聚商贸 · 授权南京市',
        edgeToNext: { label: '发货单瓶', connected: hasProp('bottleAtDealer') },
      },
      {
        id: 'btl-001',
        title: '单瓶码 BTL_2026_001',
        subtitle: '入库终端 TERM_00001',
        edgeToNext: { label: scansConnected ? '所扫瓶码' : '待连瓶码', connected: scansConnected },
      },
      {
        id: 'scn-001',
        title: '开瓶扫码 SCN_001',
        subtitle: '苏州异地未报备 · DEV_BLACK_000',
        tone: 'danger',
        edgeToNext: {
          label: dealerConnected ? '溯源经销商' : '待连经销商',
          connected: dealerConnected,
        },
      },
      {
        id: 'rsk-001',
        title: '风控工单 RSK_001',
        subtitle: caseConnected ? '已关联会员与经销商 · 扣回 1200' : '待完成风控工单映射',
        tone: caseConnected ? 'purple' : 'muted',
      },
    ]
  }, [assertedTriples, blueprint.objectProperties])

  const customChainNodes = useMemo<ChainNodeItem[]>(() => {
    const classMap = new Map(blueprint.classes.map((c) => [c.localName, c]))
    const instanceCountByClass = new Map<string, number>()
    for (const t of assertedTriples) {
      if (t.predicate.value === RDF_TYPE && t.object.kind === 'iri') {
        const clsLocal = localLabel(t.object.value, blueprint.namespaceUri)
        instanceCountByClass.set(clsLocal, (instanceCountByClass.get(clsLocal) ?? 0) + 1)
      }
    }

    if (blueprint.objectProperties.length > 0) {
      const items: ChainNodeItem[] = []
      const seenClasses = new Set<string>()
      for (const prop of blueprint.objectProperties.slice(0, 3)) {
        const fromCls = classMap.get(prop.domainLocal)
        const toCls = classMap.get(prop.rangeLocal)
        const hasAssertedLink = assertedTriples.some(
          (t) =>
            t.origin !== 'schema' &&
            localLabel(t.predicate.value, blueprint.namespaceUri) === prop.localName,
        )
        if (!seenClasses.has(prop.domainLocal)) {
          seenClasses.add(prop.domainLocal)
          const count = instanceCountByClass.get(prop.domainLocal) ?? 0
          items.push({
            id: `cls-${prop.domainLocal}`,
            title: fromCls?.label ?? prop.domainLocal,
            subtitle: `${prop.domainLocal} · ${count} 条卡片记录`,
            edgeToNext: { label: prop.label, connected: hasAssertedLink },
          })
        } else if (items.length > 0 && !items[items.length - 1]!.edgeToNext) {
          items[items.length - 1] = {
            ...items[items.length - 1]!,
            edgeToNext: { label: prop.label, connected: hasAssertedLink },
          }
        }
        if (!seenClasses.has(prop.rangeLocal)) {
          seenClasses.add(prop.rangeLocal)
          const count = instanceCountByClass.get(prop.rangeLocal) ?? 0
          items.push({
            id: `cls-${prop.rangeLocal}`,
            title: toCls?.label ?? prop.rangeLocal,
            subtitle: `${prop.rangeLocal} · ${count} 条卡片记录`,
            tone: count > 0 || hasAssertedLink ? 'default' : 'muted',
          })
        }
      }
      return items
    }

    return blueprint.classes.slice(0, 4).map((cls, idx, arr) => {
      const count = instanceCountByClass.get(cls.localName) ?? 0
      return {
        id: `cls-${cls.localName}`,
        title: cls.label,
        subtitle: `${cls.localName} · ${count} 条卡片记录`,
        tone: count > 0 ? 'default' : 'muted',
        edgeToNext: idx < arr.length - 1 ? { label: '待连关系线', connected: false } : undefined,
      }
    })
  }, [assertedTriples, blueprint.classes, blueprint.namespaceUri, blueprint.objectProperties])

  const guardDiagramData = useMemo(() => {
    const isTea = blueprint.namespacePrefix === 'tea'
    const blockedNodes: { id: string; title: string; subtitle: string; linkTo?: string }[] = []
    if (violations.length > 0) {
      const seen = new Set<string>()
      for (const v of violations) {
        const pk = v.sourceRowRef?.pkValue ?? localLabel(v.focusNodeIri, blueprint.namespaceUri)
        if (seen.has(pk)) continue
        seen.add(pk)
        if (isTea && pk === 'SO-107') {
          blockedNodes.push({ id: pk, title: '订单 SO-107', subtitle: '实付 -18 元（已拦截）' })
        } else if (isTea && pk === 'SO-106') {
          blockedNodes.push({ id: pk, title: '订单 SO-106', subtitle: '漏填门店（已拦截）' })
        } else if (isTea && pk === 'S-09') {
          blockedNodes.push({
            id: pk,
            title: '陆家嘴快闪店 S-09',
            subtitle: '引用了门店店长',
            linkTo: '工号 EMP-999 · 已离职（查无此人）',
          })
        } else {
          blockedNodes.push({
            id: pk,
            title: `${v.focusClassLocal} ${pk}`,
            subtitle: v.message,
          })
        }
        if (blockedNodes.length >= 4) break
      }
    }

    const vipTags: { id: string; title: string; subtitle: string }[] = []
    const tagTriples = inferredTriples.filter(
      (t) =>
        t.predicate.value === RDF_TYPE &&
        t.object.kind === 'iri' &&
        (isTea ? t.object.value.endsWith('ChurnRiskMember') : Boolean(t.proof)),
    )
    const seenVip = new Set<string>()
    for (const t of tagTriples) {
      const id = localLabel(t.subject.value, blueprint.namespaceUri)
      if (seenVip.has(id)) continue
      seenVip.add(id)
      if (isTea && id.includes('M-018')) {
        vipTags.push({
          id,
          title: '王敏 · M-018',
          subtitle: '贴标：需优先挽回客户',
        })
      } else if (isTea && id.includes('M-031')) {
        vipTags.push({
          id,
          title: '林深 · M-031',
          subtitle: '贴标：需优先挽回客户',
        })
      } else {
        const targetClass = localLabel(t.object.value, blueprint.namespaceUri)
        vipTags.push({
          id,
          title: id,
          subtitle: `贴标：${t.proof?.ruleLabel ?? targetClass}`,
        })
      }
    }
    return { blockedNodes, vipTags }
  }, [blueprint.namespacePrefix, blueprint.namespaceUri, inferredTriples, violations])

  const { nodes, edges } = useMemo(() => {
    const width = 680
    const height = 300
    const cx = width / 2
    const cy = height / 2

    if (viewMode === 'schema') {
      const classes = blueprint.classes
      const count = Math.max(1, classes.length)
      const rx = 225
      const ry = 98
      const posMap = new Map<string, PositionedNode>()
      const classNodes: PositionedNode[] = classes.map((cls, idx) => {
        const angle = (Math.PI * 2 * idx) / count - Math.PI / 2
        const x = count === 1 ? cx : cx + Math.cos(angle) * rx
        const y = count === 1 ? cy : cy + Math.sin(angle) * ry
        const node: PositionedNode = {
          id: cls.localName,
          label: cls.label,
          subtitle: cls.parentLocal
            ? `${cls.localName} → ${cls.parentLocal}`
            : `${cls.localName}${cls.isEvent ? ' (事件)' : ''}`,
          x,
          y,
          isViolated: false,
          isHighlighted: false,
          isInferredTag: false,
        }
        posMap.set(cls.localName, node)
        return node
      })

      const schemaEdges: PositionedEdge[] = []
      for (const prop of blueprint.objectProperties) {
        const from = posMap.get(prop.domainLocal)
        const to = posMap.get(prop.rangeLocal)
        if (!from || !to) {
          continue
        }
        schemaEdges.push({
          id: prop.localName,
          fromX: from.x,
          fromY: from.y,
          toX: to.x,
          toY: to.y,
          label: prop.label,
          inferred: Boolean(prop.inverseOf || prop.characteristics.length > 0),
          highlighted: false,
        })
      }
      return { nodes: classNodes, edges: schemaEdges }
    }

    const nsUri = blueprint.namespaceUri
    const relTriples: (RdfTriple & { isInferred: boolean })[] = []
    for (const t of assertedTriples) {
      if (t.origin !== 'schema' && t.object.kind !== 'literal' && t.predicate.value !== RDF_TYPE) {
        relTriples.push({ ...t, isInferred: false })
      }
    }
    for (const t of inferredTriples) {
      if (t.object.kind !== 'literal' && t.predicate.value !== RDF_TYPE) {
        relTriples.push({ ...t, isInferred: true })
      }
    }

    const entityIds: string[] = []
    const entitySet = new Set<string>()
    for (const t of relTriples) {
      if (!entitySet.has(t.subject.value)) {
        entitySet.add(t.subject.value)
        entityIds.push(t.subject.value)
      }
      if (!entitySet.has(t.object.value)) {
        entitySet.add(t.object.value)
        entityIds.push(t.object.value)
      }
      if (entityIds.length >= 14) {
        break
      }
    }

    const count = Math.max(1, entityIds.length)
    const rx = 250
    const ry = 108
    const posMap = new Map<string, PositionedNode>()
    const instanceNodes: PositionedNode[] = entityIds.map((iri, idx) => {
      const angle = (Math.PI * 2 * idx) / count - Math.PI / 2
      const x = cx + Math.cos(angle) * rx
      const y = cy + Math.sin(angle) * ry
      const short = localLabel(iri, nsUri)
      const node: PositionedNode = {
        id: iri,
        label: short.length > 18 ? `${short.slice(0, 16)}…` : short,
        subtitle: short,
        x,
        y,
        isViolated: violatedSet.has(iri),
        isHighlighted: highlightedNodeSet.has(iri),
        isInferredTag: inferredTargetNodeSet.has(iri),
      }
      posMap.set(iri, node)
      return node
    })

    const instanceEdges: PositionedEdge[] = []
    for (const t of relTriples) {
      const from = posMap.get(t.subject.value)
      const to = posMap.get(t.object.value)
      if (!from || !to) {
        continue
      }
      const key = `${t.subject.value}|${t.predicate.value}|${t.object.value}`
      instanceEdges.push({
        id: `${key}-${t.isInferred ? 'inf' : 'ast'}`,
        fromX: from.x,
        fromY: from.y,
        toX: to.x,
        toY: to.y,
        label: localLabel(t.predicate.value, nsUri),
        inferred: t.isInferred,
        highlighted: highlightedEdgeSet.has(key),
      })
    }
    return { nodes: instanceNodes, edges: instanceEdges }
  }, [
    assertedTriples,
    blueprint,
    highlightedEdgeSet,
    highlightedNodeSet,
    inferredTargetNodeSet,
    inferredTriples,
    viewMode,
    violatedSet,
  ])

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null
  const isGuardMode = resolvedDiagramKind === 'tea-guard' || resolvedDiagramKind === 'custom-guard'
  const activeChainNodes =
    resolvedDiagramKind === 'jinshiyuan-chain'
      ? jinshiyuanChainNodes
      : resolvedDiagramKind === 'custom-chain'
        ? customChainNodes
        : teaChainNodes

  return (
    <section className="v3-graph-card" data-testid="v3-graph-canvas">
      <div className="v3-graph-header">
        <div className="v3-graph-title-group">
          <strong>{title}</strong>
          <span className="v3-muted-text">
            {blueprint.classes.length} 类事物 · {blueprint.objectProperties.length} 条关系 ·{' '}
            {assertedTriples.length} 条基础连线 · {inferredTriples.length} 条自动标签
          </span>
        </div>
        <div className="v3-graph-controls">
          <button
            type="button"
            className={`v3-pill-btn ${viewMode === 'chain' ? 'is-active' : ''}`}
            data-testid="graph-mode-chain"
            onClick={() => setViewMode('chain')}
          >
            关系链路图
          </button>
          <button
            type="button"
            className={`v3-pill-btn ${viewMode === 'schema' ? 'is-active' : ''}`}
            data-testid="graph-mode-schema"
            onClick={() => setViewMode('schema')}
          >
            概念关系蓝图
          </button>
          <button
            type="button"
            className={`v3-pill-btn ${viewMode === 'instance' ? 'is-active' : ''}`}
            data-testid="graph-mode-instance"
            onClick={() => setViewMode('instance')}
          >
            真实数据连线
          </button>
        </div>
      </div>

      {viewMode === 'chain' ? (
        isGuardMode ? (
          <div className="v3-guard-diagram" data-testid="graph-guard-diagram">
            <div className="v3-guard-zone is-danger">
              <div className="v3-guard-zone-title">红框 · 入库体检已拦下问题记录</div>
              {guardDiagramData.blockedNodes.length === 0 ? (
                <div className="v3-muted-text">
                  {resolvedDiagramKind === 'tea-guard'
                    ? '当前正常数据包全员通过体检，无被拦截记录。'
                    : '当前数据集全员通过已配置的体检规则，暂无被拦截记录。'}
                </div>
              ) : (
                <div className="v3-chain-flow">
                  {guardDiagramData.blockedNodes.map((bn) => (
                    <div key={bn.id} className="v3-chain-step-group">
                      <div className="v3-chain-node is-danger">
                        <strong>{bn.title}</strong>
                        <span>{bn.subtitle}</span>
                      </div>
                      {bn.linkTo ? (
                        <>
                          <div className="v3-chain-arrow is-danger">
                            <span>查无此人 →</span>
                          </div>
                          <div className="v3-chain-node is-danger">
                            <strong>{bn.linkTo.split(' · ')[0]}</strong>
                            <span>{bn.linkTo.split(' · ')[1] ?? '查无此人'}</span>
                          </div>
                        </>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="v3-guard-zone is-purple">
              <div className="v3-guard-zone-title">紫框 · 根据业务经验自动贴出重点标签</div>
              {guardDiagramData.vipTags.length === 0 ? (
                <div className="v3-muted-text">
                  {resolvedDiagramKind === 'tea-guard'
                    ? '未开启自动贴标规则或当前无命中会员。'
                    : '当前暂无满足条件的新增自动标签。'}
                </div>
              ) : (
                <div className="v3-chain-flow">
                  <div className="v3-chain-node">
                    <strong>
                      {resolvedDiagramKind === 'tea-guard'
                        ? '黑金 + 严重超时投诉'
                        : '业务规则触发条件'}
                    </strong>
                    <span>触发经验自动贴标签</span>
                  </div>
                  <div className="v3-chain-arrow is-purple">
                    <span>自动贴标 ➔</span>
                  </div>
                  <div className="v3-vip-stack">
                    {guardDiagramData.vipTags.map((vip) => (
                      <div key={vip.id} className="v3-chain-node is-purple">
                        <strong>{vip.title}</strong>
                        <span>{vip.subtitle}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : activeChainNodes.length === 0 ? (
          <div className="v3-alert is-info" data-testid="graph-chain-empty">
            请先在上方为表格列指定「唯一身份证」与「连向另一件事物的线」，连线后这里会实时呈现关系图。
          </div>
        ) : (
          <div className="v3-chain-diagram" data-testid="graph-chain-diagram">
            <div className="v3-chain-flow">
              {activeChainNodes.map((item) => (
                <div key={item.id} className="v3-chain-step-group">
                  <div className={`v3-chain-node ${item.tone ? `is-${item.tone}` : ''}`}>
                    <strong>{item.title}</strong>
                    <span>{item.subtitle}</span>
                  </div>
                  {item.edgeToNext ? (
                    <div
                      className={`v3-chain-arrow ${
                        item.edgeToNext.connected ? 'is-connected' : 'is-pending'
                      }`}
                    >
                      <span>{item.edgeToNext.label} →</span>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="v3-muted-text">
              {resolvedDiagramKind === 'jinshiyuan-chain'
                ? '效果验证：把 6 张台账通过唯一编号连成线，窜货与黑产异常一眼溯源到经销商与风控工单。'
                : resolvedDiagramKind === 'custom-chain'
                  ? '效果验证：自由导入的业务表格已拆解成独立对象卡片与关系连线，后续校验与追查都基于这张图进行。'
                  : '效果验证：以前要在 4 张表格间来回复制粘贴 VLOOKUP，现在顺着连线一步就能查到负责店长。'}
            </div>
          </div>
        )
      ) : nodes.length === 0 ? (
        <div className="v3-alert is-info">
          当前暂无可展示的关系连线，请先在上方为表格列指定「唯一身份证」与「连向另一件事物的线」。
        </div>
      ) : (
        <div className="v3-graph-svg-wrap">
          <svg viewBox="0 0 680 300" className="v3-graph-svg" role="img" aria-label={title}>
            <defs>
              <marker
                id="v3-arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" className="v3-svg-arrow-head" />
              </marker>
            </defs>

            {edges.map((edge) => {
              const midX = (edge.fromX + edge.toX) / 2
              const midY = (edge.fromY + edge.toY) / 2
              return (
                <g key={edge.id}>
                  <line
                    x1={edge.fromX}
                    y1={edge.fromY}
                    x2={edge.toX}
                    y2={edge.toY}
                    markerEnd="url(#v3-arrow)"
                    className={`v3-svg-edge ${edge.inferred ? 'is-inferred' : ''} ${
                      edge.highlighted ? 'is-highlighted' : ''
                    }`}
                  />
                  <text x={midX} y={midY - 4} textAnchor="middle" className="v3-svg-edge-label">
                    {edge.label}
                  </text>
                </g>
              )
            })}

            {nodes.map((node) => {
              const isSelected = node.id === selectedNodeId
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  className="v3-svg-node-group"
                  onClick={() => setSelectedNodeId(isSelected ? null : node.id)}
                >
                  <rect
                    x={-68}
                    y={-22}
                    width={136}
                    height={44}
                    rx={10}
                    className={`v3-svg-node-box ${isSelected ? 'is-selected' : ''} ${
                      node.isViolated ? 'is-violated' : ''
                    } ${node.isHighlighted ? 'is-highlighted' : ''} ${
                      node.isInferredTag ? 'is-inferred-tag' : ''
                    }`}
                  />
                  <text x={0} y={-2} textAnchor="middle" className="v3-svg-node-title">
                    {node.label}
                  </text>
                  <text x={0} y={14} textAnchor="middle" className="v3-svg-node-sub">
                    {node.subtitle.length > 20 ? `${node.subtitle.slice(0, 18)}…` : node.subtitle}
                  </text>
                </g>
              )
            })}
          </svg>
        </div>
      )}

      <div className="v3-graph-legend">
        <span>实线箭头：从表列升格来的真实连线</span>
        <span>虚线紫框：规则自动贴标</span>
        <span>红框：入库体检已拦截</span>
        {selectedNode ? <strong>已选节点: {selectedNode.subtitle}</strong> : null}
      </div>
    </section>
  )
}
