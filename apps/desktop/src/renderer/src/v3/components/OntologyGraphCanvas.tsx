import { useMemo, useState, type JSX } from 'react'
import { RDF_TYPE } from '../kernel/rdf-turtle'
import type { OntologyBlueprint, RdfTriple, ShaclViolation } from '../kernel/types'

interface OntologyGraphCanvasProps {
  blueprint: OntologyBlueprint
  assertedTriples: readonly RdfTriple[]
  inferredTriples: readonly RdfTriple[]
  highlightedTriples?: readonly RdfTriple[]
  violatedEntityIris?: readonly string[]
  violations?: readonly ShaclViolation[]
  modeDefault?: 'schema' | 'instance'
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
  modeDefault = 'schema',
  title = '实时语义图谱',
}: OntologyGraphCanvasProps): JSX.Element {
  const [viewMode, setViewMode] = useState<'schema' | 'instance'>(modeDefault)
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

  const violatedSet = useMemo(() => new Set(violatedEntityIris), [violatedEntityIris])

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
            ? `${cls.localName} ⊑ ${cls.parentLocal}`
            : `${cls.localName}${cls.isEvent ? ' (Event)' : ''}`,
          x,
          y,
          isViolated: false,
          isHighlighted: false,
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
    inferredTriples,
    viewMode,
    violatedSet,
  ])

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null

  return (
    <section className="v3-graph-card" data-testid="v3-graph-canvas">
      <div className="v3-graph-header">
        <div className="v3-graph-title-group">
          <strong>{title}</strong>
          <span className="v3-muted-text">
            {blueprint.classes.length} 类 · {blueprint.objectProperties.length} 关系 ·{' '}
            {assertedTriples.length} 显式/基础三元组 · {inferredTriples.length} 推导三元组
          </span>
        </div>
        <div className="v3-graph-controls">
          <button
            type="button"
            className={`v3-pill-btn ${viewMode === 'schema' ? 'is-active' : ''}`}
            data-testid="graph-mode-schema"
            onClick={() => setViewMode('schema')}
          >
            概念蓝图 TBox
          </button>
          <button
            type="button"
            className={`v3-pill-btn ${viewMode === 'instance' ? 'is-active' : ''}`}
            data-testid="graph-mode-instance"
            onClick={() => setViewMode('instance')}
          >
            实例图谱 ABox
          </button>
        </div>
      </div>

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
                  } ${node.isHighlighted ? 'is-highlighted' : ''}`}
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

      <div className="v3-graph-legend">
        <span>实线：显式关系</span>
        <span>虚线：OWA/公理推导边</span>
        <span>绿圈：SPARQL 命中子图</span>
        <span>红框：SHACL 违规实例</span>
        {selectedNode ? <strong>已选节点: {selectedNode.subtitle}</strong> : null}
      </div>
    </section>
  )
}
