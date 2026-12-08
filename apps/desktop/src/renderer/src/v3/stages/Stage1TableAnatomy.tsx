import { useMemo, useState, type JSX } from 'react'
import { OntologyGraphCanvas } from '../components/OntologyGraphCanvas'
import { V3Icon } from '../components/V3Icon'
import type { WorkbenchPerspective } from '../components/V3TopBar'
import {
  parseTurtleToBlueprint,
  sanitizeLocalIdentifier,
  serializeBlueprintToTurtle,
} from '../kernel/rdf-turtle'
import type {
  CsvTable,
  HydrationResult,
  ObjectPropertyCharacteristic,
  OntologyBlueprint,
  TableObjectMapping,
  XsdDatatype,
} from '../kernel/types'

interface Stage1TableAnatomyProps {
  perspective: WorkbenchPerspective
  tables: readonly CsvTable[]
  blueprint: OntologyBlueprint
  mappings: readonly TableObjectMapping[]
  hydration: HydrationResult
  isExam: boolean
  stagePassed: boolean
  onUpdateBlueprint: (next: OntologyBlueprint, label: string) => void
  onUpdateMappings: (next: readonly TableObjectMapping[], label: string) => void
  onTriggerBreakDemo?: () => void
  onRestoreRecommendedPk?: () => void
  onNextStage: () => void
}

const XSD_DATATYPE_OPTIONS: { value: XsdDatatype; label: string }[] = [
  { value: 'string', label: 'xsd:string (文本)' },
  { value: 'integer', label: 'xsd:integer (整数)' },
  { value: 'decimal', label: 'xsd:decimal (金额/小数)' },
  { value: 'dateTime', label: 'xsd:dateTime (时间)' },
  { value: 'boolean', label: 'xsd:boolean (布尔)' },
]

export function Stage1TableAnatomy({
  perspective,
  tables,
  blueprint,
  mappings,
  hydration,
  isExam,
  stagePassed,
  onUpdateBlueprint,
  onUpdateMappings,
  onTriggerBreakDemo,
  onRestoreRecommendedPk,
  onNextStage,
}: Stage1TableAnatomyProps): JSX.Element {
  const [selectedTableId, setSelectedTableId] = useState<string>(tables[0]?.id ?? '')
  const activeTable = useMemo(
    () => tables.find((t) => t.id === selectedTableId) ?? tables[0],
    [selectedTableId, tables],
  )

  const tableMappings = useMemo(
    () => mappings.filter((m) => m.sourceTableId === activeTable?.id),
    [activeTable?.id, mappings],
  )

  const [selectedMappingId, setSelectedMappingId] = useState<string>('')
  const activeMapping = tableMappings.find((m) => m.id === selectedMappingId) ?? tableMappings[0]

  const [selectedColumn, setSelectedColumn] = useState<string>(activeTable?.columns[0]?.key ?? '')
  const currentColumn =
    activeTable && activeTable.columns.some((c) => c.key === selectedColumn)
      ? selectedColumn
      : (activeTable?.columns[0]?.key ?? '')

  const activeClass = blueprint.classes.find((c) => c.localName === activeMapping?.targetClassLocal)

  const [newClassIdInput, setNewClassIdInput] = useState('')
  const [newClassLabelInput, setNewClassLabelInput] = useState('')
  const [splitTargetClass, setSplitTargetClass] = useState(blueprint.classes[0]?.localName ?? '')
  const [propNameInput, setPropNameInput] = useState('')
  const [propLabelInput, setPropLabelInput] = useState('')
  const [propDatatypeInput, setPropDatatypeInput] = useState<XsdDatatype>('string')
  const [linkTargetClassLocal, setLinkTargetClassLocal] = useState(
    blueprint.classes[0]?.localName ?? '',
  )
  const [linkPropName, setLinkPropName] = useState('')
  const [linkLabelInput, setLinkLabelInput] = useState('')
  const [linkTransitive, setLinkTransitive] = useState(false)
  const [linkSymmetric, setLinkSymmetric] = useState(false)

  const generatedTurtle = useMemo(() => serializeBlueprintToTurtle(blueprint), [blueprint])
  const [turtleDraft, setTurtleDraft] = useState<string | null>(null)
  const [turtleFeedback, setTurtleFeedback] = useState<{ ok: boolean; text: string } | null>(null)

  const effectiveTurtle = turtleDraft ?? generatedTurtle

  const upsertMapping = (updated: TableObjectMapping, label: string): void => {
    const exists = mappings.some((m) => m.id === updated.id)
    const nextMappings = exists
      ? mappings.map((m) => (m.id === updated.id ? updated : m))
      : [...mappings, updated]
    setSelectedMappingId(updated.id)
    onUpdateMappings(nextMappings, label)
  }

  const handleAssignClassToMapping = (targetClassLocal: string): void => {
    if (!activeTable || !targetClassLocal) {
      return
    }
    const pkCol =
      activeMapping?.primaryKeyColumn || currentColumn || activeTable.columns[0]?.key || 'id'
    const updated: TableObjectMapping = activeMapping
      ? {
          ...activeMapping,
          targetClassLocal,
          uriTemplate: `${blueprint.namespacePrefix}:${targetClassLocal}_{${pkCol}}`,
        }
      : {
          id: `map-${activeTable.id}-${targetClassLocal.toLowerCase()}`,
          sourceTableId: activeTable.id,
          targetClassLocal,
          primaryKeyColumn: pkCol,
          uriTemplate: `${blueprint.namespacePrefix}:${targetClassLocal}_{${pkCol}}`,
          propertyBindings: [],
          linkBindings: [],
        }
    upsertMapping(updated, `绑定表 ${activeTable.id} 到类 ${targetClassLocal}`)
  }

  const handleSplitOutEntityMapping = (): void => {
    if (!activeTable || !splitTargetClass) {
      return
    }
    const pkCol = currentColumn || activeTable.columns[0]?.key || 'id'
    const newId = `map-${activeTable.id}-${splitTargetClass.toLowerCase()}-${mappings.length + 1}`
    const created: TableObjectMapping = {
      id: newId,
      sourceTableId: activeTable.id,
      targetClassLocal: splitTargetClass,
      primaryKeyColumn: pkCol,
      uriTemplate: `${blueprint.namespacePrefix}:${splitTargetClass}_{${pkCol}}`,
      propertyBindings: [],
      linkBindings: [],
    }
    upsertMapping(created, `从宽表 ${activeTable.id} 拆出对象 ${splitTargetClass} (PK:${pkCol})`)
  }

  const handleCreateObjectType = (): void => {
    if (!activeTable) {
      return
    }
    const rawId = newClassIdInput.trim() || sanitizeLocalIdentifier(activeTable.id, 'Entity')
    const classLocal = rawId.charAt(0).toUpperCase() + rawId.slice(1)
    const label = newClassLabelInput.trim() || activeTable.title
    const pkCol = currentColumn || activeTable.columns[0]?.key || 'id'

    const nextClasses = blueprint.classes.some((c) => c.localName === classLocal)
      ? blueprint.classes
      : [
          ...blueprint.classes,
          {
            localName: classLocal,
            label,
            comment: `从业务表 ${activeTable.id} 提炼`,
          },
        ]
    onUpdateBlueprint({ ...blueprint, classes: nextClasses }, `新建 ObjectType ${classLocal}`)
    const created: TableObjectMapping = {
      id: `map-${activeTable.id}-${classLocal.toLowerCase()}`,
      sourceTableId: activeTable.id,
      targetClassLocal: classLocal,
      primaryKeyColumn: pkCol,
      uriTemplate: `${blueprint.namespacePrefix}:${classLocal}_{${pkCol}}`,
      propertyBindings: [],
      linkBindings: [],
    }
    upsertMapping(created, `绑定 ${activeTable.id} 至新类 ${classLocal}`)
    setNewClassIdInput('')
    setNewClassLabelInput('')
  }

  const handleSetPrimaryKey = (): void => {
    if (!activeTable || !currentColumn || !activeMapping) {
      return
    }
    const updated: TableObjectMapping = {
      ...activeMapping,
      primaryKeyColumn: currentColumn,
      uriTemplate: `${blueprint.namespacePrefix}:${activeMapping.targetClassLocal}_{${currentColumn}}`,
    }
    upsertMapping(updated, `设 ${currentColumn} 为 ${activeMapping.targetClassLocal} 主键`)
  }

  const handleMarkAsDatatypeProperty = (): void => {
    if (!activeTable || !currentColumn || !activeMapping) {
      return
    }
    const propLocal = sanitizeLocalIdentifier(propNameInput.trim() || currentColumn, 'prop')
    const label = propLabelInput.trim() || currentColumn
    const domainLocal = activeMapping.targetClassLocal

    const nextDataProps = blueprint.dataProperties.some(
      (p) => p.localName === propLocal && p.domainLocal === domainLocal,
    )
      ? blueprint.dataProperties.map((p) =>
          p.localName === propLocal && p.domainLocal === domainLocal
            ? { ...p, label, datatype: propDatatypeInput }
            : p,
        )
      : [
          ...blueprint.dataProperties,
          {
            localName: propLocal,
            label,
            domainLocal,
            datatype: propDatatypeInput,
          },
        ]
    onUpdateBlueprint(
      { ...blueprint, dataProperties: nextDataProps },
      `添加数据属性 ${domainLocal}.${propLocal}`,
    )

    const updated: TableObjectMapping = {
      ...activeMapping,
      propertyBindings: [
        ...activeMapping.propertyBindings.filter((pb) => pb.column !== currentColumn),
        {
          column: currentColumn,
          propertyLocal: propLocal,
          datatype: propDatatypeInput,
          emptyPolicy: 'omit',
        },
      ],
    }
    upsertMapping(updated, `列 ${currentColumn} 绑定为属性 ${propLocal}`)
    setPropNameInput('')
    setPropLabelInput('')
  }

  const handleUpgradeToObjectLink = (): void => {
    if (!activeTable || !currentColumn || !activeMapping || !linkTargetClassLocal) {
      return
    }
    const objectPropertyLocal = sanitizeLocalIdentifier(
      linkPropName.trim() || `ref${linkTargetClassLocal}`,
      'linkedTo',
    )
    const label = linkLabelInput.trim() || `关联${linkTargetClassLocal}`
    const characteristics: ObjectPropertyCharacteristic[] = []
    if (linkTransitive) characteristics.push('Transitive')
    if (linkSymmetric) characteristics.push('Symmetric')

    const nextObjProps = blueprint.objectProperties.some((p) => p.localName === objectPropertyLocal)
      ? blueprint.objectProperties.map((p) =>
          p.localName === objectPropertyLocal
            ? {
                ...p,
                label,
                domainLocal: activeMapping.targetClassLocal,
                rangeLocal: linkTargetClassLocal,
                characteristics,
              }
            : p,
        )
      : [
          ...blueprint.objectProperties,
          {
            localName: objectPropertyLocal,
            label,
            domainLocal: activeMapping.targetClassLocal,
            rangeLocal: linkTargetClassLocal,
            characteristics,
          },
        ]
    onUpdateBlueprint(
      { ...blueprint, objectProperties: nextObjProps },
      `升级外键 ${currentColumn} 为关系 ${objectPropertyLocal}`,
    )

    const updated: TableObjectMapping = {
      ...activeMapping,
      linkBindings: [
        ...activeMapping.linkBindings.filter((lb) => lb.column !== currentColumn),
        {
          column: currentColumn,
          objectPropertyLocal,
          targetClassLocal: linkTargetClassLocal,
        },
      ],
    }
    upsertMapping(updated, `列 ${currentColumn} 升级为关系 ${objectPropertyLocal}`)
    setLinkPropName('')
    setLinkLabelInput('')
  }

  const handleToggleAxiom = (
    propLocal: string,
    characteristic: ObjectPropertyCharacteristic,
  ): void => {
    const nextObjProps = blueprint.objectProperties.map((p) => {
      if (p.localName !== propLocal) {
        return p
      }
      const exists = p.characteristics.includes(characteristic)
      return {
        ...p,
        characteristics: exists
          ? p.characteristics.filter((c) => c !== characteristic)
          : [...p.characteristics, characteristic],
      }
    })
    onUpdateBlueprint(
      { ...blueprint, objectProperties: nextObjProps },
      `切换 ${propLocal} ${characteristic}`,
    )
  }

  const handleApplyTurtle = (): void => {
    const parsed = parseTurtleToBlueprint(
      effectiveTurtle,
      blueprint.namespacePrefix,
      blueprint.namespaceUri,
    )
    if (!parsed.ok) {
      setTurtleFeedback({
        ok: false,
        text: `第 ${parsed.line} 行 Turtle 语法错误：${parsed.message}`,
      })
      return
    }
    setTurtleDraft(null)
    setTurtleFeedback({
      ok: true,
      text: `已同步 ${parsed.tripleCount} 条 TBox 声明（${parsed.blueprint.classes.length} 类 / ${parsed.blueprint.objectProperties.length} 关系）`,
    })
    onUpdateBlueprint(parsed.blueprint, '从 OWL Turtle 代码反向同步蓝图')
  }

  const columnRoleBadge = (colName: string): string => {
    if (activeMapping?.primaryKeyColumn === colName) {
      return '主键 @id'
    }
    const linkFound = activeMapping?.linkBindings.find((lb) => lb.column === colName)
    if (linkFound) {
      return `关系→${linkFound.targetClassLocal}`
    }
    const propFound = activeMapping?.propertyBindings.find((pb) => pb.column === colName)
    if (propFound) {
      return `属性:${propFound.propertyLocal}`
    }
    return '未解剖'
  }

  const entityCount = Object.keys(hydration.instanceTypeIndex).length
  const showAnatomy = perspective !== 'engineer'
  const showEngineer = perspective !== 'anatomy'

  return (
    <div className="v3-stage-root" data-testid="stage-1-anatomy">
      <section className="v3-break-banner">
        <div className="v3-break-copy">
          <div className="v3-badge-row">
            <span className="v3-tag is-break">1. 先见故障 (Break)</span>
            <span className="v3-tag is-build">2. 字段解剖 (Build)</span>
            <span className="v3-tag is-prove">3. 实体水合 (Prove)</span>
          </div>
          <h2>从业务 CSV 的列名出发，而非从玄学三元组菜单猜起</h2>
          <p>
            第一性原理：业务表里的一行是一个<strong>对象实例（Object）</strong>
            ，一张宽表甚至可以拆出多个对象（例如 <code>stores_staff</code> 拆出 <code>Store</code>{' '}
            与 <code>Staff</code>）；同名字段不能充当主键，外键列必须升级为{' '}
            <strong>语义关系（ObjectProperty）</strong>。
          </p>
        </div>

        {!isExam && onTriggerBreakDemo && onRestoreRecommendedPk ? (
          <div className="v3-break-actions">
            <button
              type="button"
              className="v3-btn-secondary"
              data-testid="stage1-break-pk-btn"
              onClick={onTriggerBreakDemo}
            >
              <V3Icon name="alert" size={14} />
              <span>演示故障：拿 display_name 做主键</span>
            </button>
            <button
              type="button"
              className="v3-btn-ghost"
              data-testid="stage1-restore-pk-btn"
              onClick={onRestoreRecommendedPk}
            >
              恢复稳定主键 member_id
            </button>
          </div>
        ) : null}
      </section>

      <div className={`v3-dual-grid ${!showAnatomy || !showEngineer ? 'is-single' : ''}`}>
        {showAnatomy ? (
          <section className="v3-panel" data-testid="stage1-anatomy-pane">
            <div className="v3-panel-header">
              <div>
                <strong>左侧：真实 CSV 列解剖台</strong>
                <span className="v3-muted-text">支持单表多对象拆分与外键升格</span>
              </div>
              <span className={`v3-mini-pill ${stagePassed ? 'is-pass' : 'is-warn'}`}>
                {stagePassed ? '对象与关系骨架就绪' : '请补全关键对象映射、主键与关系连边'}
              </span>
            </div>

            <div className="v3-table-tabs" role="tablist" aria-label="业务数据表">
              {tables.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  data-testid={`csv-tab-${t.id}`}
                  aria-selected={activeTable?.id === t.id}
                  className={`v3-pill-btn ${activeTable?.id === t.id ? 'is-active' : ''}`}
                  onClick={() => {
                    setSelectedTableId(t.id)
                    setSelectedColumn(t.columns[0]?.key ?? '')
                    const firstMap = mappings.find((m) => m.sourceTableId === t.id)
                    setSelectedMappingId(firstMap?.id ?? '')
                  }}
                >
                  {t.title} ({t.rows.length}行)
                </button>
              ))}
            </div>

            {activeTable ? (
              <div className="v3-stack-md">
                <div className="v3-table-bind-bar">
                  {tableMappings.length > 0 ? (
                    <div className="v3-tab-strip">
                      <span className="v3-field-label">当前表已建映射：</span>
                      {tableMappings.map((tm) => (
                        <button
                          key={tm.id}
                          type="button"
                          data-testid={`mapping-tab-${tm.id}`}
                          className={`v3-pill-btn ${activeMapping?.id === tm.id ? 'is-active' : ''}`}
                          onClick={() => setSelectedMappingId(tm.id)}
                        >
                          {tm.targetClassLocal} (PK:{tm.primaryKeyColumn})
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="v3-alert is-warning" data-testid="stage1-unmapped-table-hint">
                      表 <code>{activeTable.id}</code> 尚未建立对象映射，请选择下方已有类或新建
                      ObjectType。
                    </div>
                  )}

                  <div className="v3-inline-form">
                    <label className="v3-inline-field">
                      <span>当前映射目标类：</span>
                      <select
                        className="v3-select"
                        data-testid="stage1-table-class-select"
                        value={activeMapping?.targetClassLocal ?? ''}
                        onChange={(e) => handleAssignClassToMapping(e.target.value)}
                      >
                        <option value="">-- 选择已有类 --</option>
                        {blueprint.classes.map((cls) => (
                          <option key={cls.localName} value={cls.localName}>
                            {cls.label} ({cls.localName})
                          </option>
                        ))}
                      </select>
                    </label>

                    <select
                      className="v3-select"
                      data-testid="stage1-split-class-select"
                      value={splitTargetClass}
                      onChange={(e) => setSplitTargetClass(e.target.value)}
                    >
                      {blueprint.classes.map((cls) => (
                        <option key={cls.localName} value={cls.localName}>
                          拆出类: {cls.label} ({cls.localName})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="v3-btn-secondary"
                      data-testid="stage1-split-mapping-btn"
                      onClick={handleSplitOutEntityMapping}
                    >
                      + 从本表拆出新对象映射
                    </button>
                  </div>

                  <div className="v3-inline-create">
                    <input
                      type="text"
                      className="v3-input"
                      placeholder="新类英文ID (如 Staff)"
                      data-testid="stage1-new-class-id"
                      value={newClassIdInput}
                      onChange={(e) => setNewClassIdInput(e.target.value)}
                    />
                    <input
                      type="text"
                      className="v3-input"
                      placeholder="中文名称"
                      data-testid="stage1-new-class-label"
                      value={newClassLabelInput}
                      onChange={(e) => setNewClassLabelInput(e.target.value)}
                    />
                    <button
                      type="button"
                      className="v3-btn-secondary"
                      data-testid="stage1-create-class-btn"
                      onClick={handleCreateObjectType}
                    >
                      + 新建 ObjectType
                    </button>
                  </div>
                </div>

                <div className="v3-csv-scroll">
                  <table className="v3-csv-table" data-testid="stage1-csv-preview">
                    <thead>
                      <tr>
                        {activeTable.columns.map((col) => {
                          const isSelected = col.key === currentColumn
                          return (
                            <th key={col.key} className={isSelected ? 'is-selected-col' : ''}>
                              <button
                                type="button"
                                className="v3-col-header-btn"
                                data-testid={`col-header-${col.key}`}
                                onClick={() => setSelectedColumn(col.key)}
                              >
                                <strong>{col.key}</strong>
                                <span className="v3-col-role-badge">
                                  {columnRoleBadge(col.key)}
                                </span>
                              </button>
                            </th>
                          )
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {activeTable.rows.slice(0, 4).map((row, idx) => (
                        <tr key={idx}>
                          {activeTable.columns.map((col) => (
                            <td
                              key={col.key}
                              className={col.key === currentColumn ? 'is-selected-col' : ''}
                            >
                              {row[col.key] ?? ''}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="v3-anatomy-inspector" data-testid="stage1-column-inspector">
                  <div className="v3-inspector-head">
                    <strong>
                      正在解剖列：<code>{currentColumn}</code>
                    </strong>
                    <span className="v3-muted-text">
                      所属表 {activeTable.id} → 目标类 {activeClass?.localName ?? '请先绑定类'}
                    </span>
                  </div>

                  <div className="v3-action-cards">
                    <div className="v3-action-mini-card">
                      <strong>动作 A · 设为唯一主键 (@id)</strong>
                      <p className="v3-small-copy">
                        用该列生成实体 URI（如{' '}
                        <code>
                          {blueprint.namespacePrefix}:{activeClass?.localName ?? 'Obj'}_
                          {currentColumn}
                        </code>
                        ），杜绝重名坍缩。
                      </p>
                      <button
                        type="button"
                        className="v3-btn-secondary"
                        data-testid="stage1-set-pk-btn"
                        disabled={!activeMapping}
                        onClick={handleSetPrimaryKey}
                      >
                        <V3Icon name="key" size={14} />
                        <span>设 {currentColumn} 为主键</span>
                      </button>
                    </div>

                    <div className="v3-action-mini-card">
                      <strong>动作 B · 标注为数据属性</strong>
                      <div className="v3-stack-xs">
                        <input
                          type="text"
                          className="v3-input"
                          data-testid="stage1-dataprop-name"
                          placeholder={`属性英文名 (如 managerName)`}
                          value={propNameInput}
                          onChange={(e) => setPropNameInput(e.target.value)}
                        />
                        <input
                          type="text"
                          className="v3-input"
                          placeholder={`中文标签 (默认 ${currentColumn})`}
                          value={propLabelInput}
                          onChange={(e) => setPropLabelInput(e.target.value)}
                        />
                        <select
                          className="v3-select"
                          value={propDatatypeInput}
                          onChange={(e) => setPropDatatypeInput(e.target.value as XsdDatatype)}
                        >
                          {XSD_DATATYPE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="v3-btn-secondary"
                          data-testid="stage1-add-dataprop-btn"
                          disabled={!activeMapping}
                          onClick={handleMarkAsDatatypeProperty}
                        >
                          标注为数据属性
                        </button>
                      </div>
                    </div>

                    <div className="v3-action-mini-card">
                      <strong>动作 C · 升级为语义关系 Link</strong>
                      <div className="v3-stack-xs">
                        <select
                          className="v3-select"
                          data-testid="stage1-link-target-select"
                          value={linkTargetClassLocal}
                          onChange={(e) => setLinkTargetClassLocal(e.target.value)}
                        >
                          {blueprint.classes.map((cls) => (
                            <option key={cls.localName} value={cls.localName}>
                              连向目标类: {cls.label} ({cls.localName})
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          className="v3-input"
                          data-testid="stage1-link-prop-id"
                          placeholder="关系英文ID (如 managedBy / scansBottle)"
                          value={linkPropName}
                          onChange={(e) => setLinkPropName(e.target.value)}
                        />
                        <input
                          type="text"
                          className="v3-input"
                          placeholder="关系中文标签 (如 负责店长)"
                          value={linkLabelInput}
                          onChange={(e) => setLinkLabelInput(e.target.value)}
                        />
                        <div className="v3-checkbox-pair">
                          <label className="v3-checkbox-row">
                            <input
                              type="checkbox"
                              checked={linkTransitive}
                              onChange={(e) => setLinkTransitive(e.target.checked)}
                            />
                            <span>Transitive</span>
                          </label>
                          <label className="v3-checkbox-row">
                            <input
                              type="checkbox"
                              checked={linkSymmetric}
                              onChange={(e) => setLinkSymmetric(e.target.checked)}
                            />
                            <span>Symmetric</span>
                          </label>
                        </div>
                        <button
                          type="button"
                          className="v3-btn-secondary"
                          data-testid="stage1-upgrade-link-btn"
                          disabled={!activeMapping}
                          onClick={handleUpgradeToObjectLink}
                        >
                          <V3Icon name="link" size={14} />
                          <span>升级外键为语义关系</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="v3-diagnostics-box" data-testid="stage1-hydration-diagnostics">
                  <div className="v3-metrics-strip">
                    <span>
                      水合实体：<strong>{entityCount}</strong> 个
                    </span>
                    <span>
                      图谱三元组：<strong>{hydration.triples.length}</strong> 条
                    </span>
                    <span>
                      主键冲突：<strong>{hydration.identityCollisions.length}</strong> 起
                    </span>
                    <span>
                      悬空外键：<strong>{hydration.danglingReferences.length}</strong> 条
                    </span>
                  </div>

                  {hydration.identityCollisions.length > 0 ? (
                    <div className="v3-alert is-danger" data-testid="stage1-collision-alert">
                      <strong>主键身份坍缩警告！</strong>
                      {hydration.identityCollisions.map((col) => (
                        <div key={col.id}>
                          表 <code>{col.tableId}</code> 主键列 <code>{col.pkColumn}</code> 的值{' '}
                          <code>{col.pkValue}</code> 在第 {col.rowIndices.join('、')} 行冲突，导致{' '}
                          {col.conflictingField} 出现多个不同值（{col.distinctValues.join(' vs ')}
                          ）被压扁到同一实体！
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {hydration.danglingReferences.length > 0 ? (
                    <div className="v3-alert is-warning" data-testid="stage1-dangling-alert">
                      <strong>悬空引用提示（可进入 Stage 2 用 SHACL 拦截）：</strong>共{' '}
                      {hydration.danglingReferences.length} 条记录指向不存在的目标实体（例如{' '}
                      <code>{hydration.danglingReferences[0]?.targetIri}</code>）。
                    </div>
                  ) : null}

                  {hydration.identityCollisions.length === 0 && entityCount > 0 ? (
                    <div className="v3-alert is-success">所有已映射表的主键保持零坍缩。</div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        {showEngineer ? (
          <section className="v3-panel" data-testid="stage1-engineer-pane">
            <div className="v3-panel-header">
              <div>
                <strong>右侧：W3C OWL/RDF Turtle (.ttl) 双向代码</strong>
                <span className="v3-muted-text">支持直接编辑 .ttl 并反向解析回概念蓝图</span>
              </div>
              <button
                type="button"
                className="v3-btn-secondary"
                data-testid="stage1-apply-turtle-btn"
                onClick={handleApplyTurtle}
              >
                同步 Turtle 到蓝图
              </button>
            </div>

            <div className="v3-axiom-strip">
              <strong>OWL 关系公理开关（自动推导新边）：</strong>
              <div className="v3-axiom-list">
                {blueprint.objectProperties.map((prop) => (
                  <div key={prop.localName} className="v3-axiom-chip">
                    <span>
                      <code>{prop.localName}</code> ({prop.domainLocal}→{prop.rangeLocal})
                    </span>
                    <button
                      type="button"
                      className={`v3-mini-toggle ${
                        prop.characteristics.includes('Transitive') ? 'is-on' : ''
                      }`}
                      onClick={() => handleToggleAxiom(prop.localName, 'Transitive')}
                    >
                      Transitive
                    </button>
                    <button
                      type="button"
                      className={`v3-mini-toggle ${
                        prop.characteristics.includes('Symmetric') ? 'is-on' : ''
                      }`}
                      onClick={() => handleToggleAxiom(prop.localName, 'Symmetric')}
                    >
                      Symmetric
                    </button>
                    {prop.inverseOf ? (
                      <span className="v3-mini-pill">owl:inverseOf {prop.inverseOf}</span>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            <textarea
              className="v3-code-editor is-tall"
              data-testid="stage1-turtle-editor"
              value={effectiveTurtle}
              onChange={(e) => setTurtleDraft(e.target.value)}
            />

            {turtleFeedback ? (
              <div
                className={`v3-alert ${turtleFeedback.ok ? 'is-success' : 'is-danger'}`}
                data-testid="stage1-turtle-feedback"
              >
                {turtleFeedback.text}
              </div>
            ) : null}
          </section>
        ) : null}
      </div>

      <OntologyGraphCanvas
        blueprint={blueprint}
        assertedTriples={hydration.triples}
        inferredTriples={[]}
        modeDefault="schema"
        title="实时概念蓝图 TBox 与关系预览"
      />

      <div className="v3-stage-footer">
        <span className="v3-muted-text">
          当前实体 {entityCount} 个 · 关系类型 {blueprint.objectProperties.length} 条
        </span>
        <button
          type="button"
          className="v3-btn-primary"
          data-testid="stage1-next-btn"
          onClick={onNextStage}
        >
          <span>进入 Stage 2：规则推导与 SHACL 校验</span>
          <V3Icon name="arrow-right" size={14} />
        </button>
      </div>
    </div>
  )
}
