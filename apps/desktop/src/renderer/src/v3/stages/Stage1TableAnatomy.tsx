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
  perspective?: WorkbenchPerspective
  tables: readonly CsvTable[]
  blueprint: OntologyBlueprint
  mappings: readonly TableObjectMapping[]
  hydration: HydrationResult
  examMode?: boolean
  stagePassed: boolean
  onUpdateBlueprint: (next: OntologyBlueprint, label: string) => void
  onUpdateMappings: (next: readonly TableObjectMapping[], label: string) => void
  onTriggerBreakDemo?: () => void
  onRestoreRecommendedPk?: () => void
  onNextStage: () => void
}

const XSD_DATATYPE_OPTIONS: { value: XsdDatatype; label: string }[] = [
  { value: 'string', label: '文本 (string)' },
  { value: 'integer', label: '整数 (integer)' },
  { value: 'decimal', label: '金额/小数 (decimal)' },
  { value: 'dateTime', label: '时间 (dateTime)' },
  { value: 'boolean', label: '是/否 (boolean)' },
]

function extractChineseColLabel(rawLabel: string, key: string): string {
  const parenMatch = /\(([^)]+)\)/.exec(rawLabel)
  if (parenMatch && parenMatch[1]) {
    return parenMatch[1].trim()
  }
  const cleaned = rawLabel.replace(key, '').trim()
  return cleaned || rawLabel
}

export function Stage1TableAnatomy({
  perspective = 'dual',
  tables,
  blueprint,
  mappings,
  hydration,
  examMode = false,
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

  const classLabelMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of blueprint.classes) {
      map.set(c.localName, c.label)
    }
    return map
  }, [blueprint.classes])

  const [newClassIdInput, setNewClassIdInput] = useState('')
  const [newClassLabelInput, setNewClassLabelInput] = useState('')
  const [splitTargetClass, setSplitTargetClass] = useState(blueprint.classes[0]?.localName ?? '')
  const effectiveSplitTargetClass = blueprint.classes.some((c) => c.localName === splitTargetClass)
    ? splitTargetClass
    : (blueprint.classes[0]?.localName ?? '')
  const [propNameInput, setPropNameInput] = useState('')
  const [propLabelInput, setPropLabelInput] = useState('')
  const [propDatatypeInput, setPropDatatypeInput] = useState<XsdDatatype>('string')
  const [linkTargetClassLocal, setLinkTargetClassLocal] = useState(
    blueprint.classes[0]?.localName ?? '',
  )
  const effectiveLinkTargetClass = blueprint.classes.some(
    (c) => c.localName === linkTargetClassLocal,
  )
    ? linkTargetClassLocal
    : (blueprint.classes[0]?.localName ?? '')
  const [linkPropName, setLinkPropName] = useState('')
  const [linkLabelInput, setLinkLabelInput] = useState('')
  const [linkTransitive, setLinkTransitive] = useState(false)
  const [linkSymmetric, setLinkSymmetric] = useState(false)
  const [mobileRoleSelection, setMobileRoleSelection] = useState<{
    column: string
    role: 'pk' | 'prop' | 'link'
  } | null>(null)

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
    upsertMapping(updated, `绑定表 ${activeTable.id} 到卡片 ${targetClassLocal}`)
  }

  const handleSplitOutEntityMapping = (): void => {
    if (!activeTable || !effectiveSplitTargetClass) {
      return
    }
    const pkCol = currentColumn || activeTable.columns[0]?.key || 'id'
    const newId = `map-${activeTable.id}-${effectiveSplitTargetClass.toLowerCase()}-${mappings.length + 1}`
    const created: TableObjectMapping = {
      id: newId,
      sourceTableId: activeTable.id,
      targetClassLocal: effectiveSplitTargetClass,
      primaryKeyColumn: pkCol,
      uriTemplate: `${blueprint.namespacePrefix}:${effectiveSplitTargetClass}_{${pkCol}}`,
      propertyBindings: [],
      linkBindings: [],
    }
    upsertMapping(
      created,
      `从宽表 ${activeTable.id} 拆出对象 ${effectiveSplitTargetClass} (${pkCol})`,
    )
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
            comment: `从业务表 ${activeTable.id} 拆解`,
          },
        ]
    onUpdateBlueprint({ ...blueprint, classes: nextClasses }, `新建对象类 ${classLocal}`)
    const created: TableObjectMapping = {
      id: `map-${activeTable.id}-${classLocal.toLowerCase()}`,
      sourceTableId: activeTable.id,
      targetClassLocal: classLocal,
      primaryKeyColumn: pkCol,
      uriTemplate: `${blueprint.namespacePrefix}:${classLocal}_{${pkCol}}`,
      propertyBindings: [],
      linkBindings: [],
    }
    upsertMapping(created, `绑定 ${activeTable.id} 至新对象类 ${classLocal}`)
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
    upsertMapping(updated, `设 ${currentColumn} 为 ${activeMapping.targetClassLocal} 唯一身份证`)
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
      `添加自身特征 ${domainLocal}.${propLocal}`,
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
    upsertMapping(updated, `列 ${currentColumn} 标为自身特征 ${propLocal}`)
    setPropNameInput('')
    setPropLabelInput('')
  }

  const handleUpgradeToObjectLink = (): void => {
    if (!activeTable || !currentColumn || !activeMapping || !effectiveLinkTargetClass) {
      return
    }
    const objectPropertyLocal = sanitizeLocalIdentifier(
      linkPropName.trim() || `ref${effectiveLinkTargetClass}`,
      'linkedTo',
    )
    const targetLabel = classLabelMap.get(effectiveLinkTargetClass) ?? effectiveLinkTargetClass
    const label = linkLabelInput.trim() || `连向${targetLabel}`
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
                rangeLocal: effectiveLinkTargetClass,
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
            rangeLocal: effectiveLinkTargetClass,
            characteristics,
          },
        ]
    onUpdateBlueprint(
      { ...blueprint, objectProperties: nextObjProps },
      `将列 ${currentColumn} 连成关系线 ${objectPropertyLocal}`,
    )

    const updated: TableObjectMapping = {
      ...activeMapping,
      linkBindings: [
        ...activeMapping.linkBindings.filter((lb) => lb.column !== currentColumn),
        {
          column: currentColumn,
          objectPropertyLocal,
          targetClassLocal: effectiveLinkTargetClass,
        },
      ],
    }
    upsertMapping(updated, `列 ${currentColumn} 升为关系连线 ${objectPropertyLocal}`)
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
      `切换 ${propLocal} 关系规则`,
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
        text: `第 ${parsed.line} 行档案语法错误：${parsed.message}`,
      })
      return
    }
    setTurtleDraft(null)
    setTurtleFeedback({
      ok: true,
      text: `已同步 ${parsed.tripleCount} 条模型声明（${parsed.blueprint.classes.length} 类事物 / ${parsed.blueprint.objectProperties.length} 条关系连线）`,
    })
    onUpdateBlueprint(parsed.blueprint, '从模型档案反向同步蓝图')
  }

  const getColumnRoleInfo = (
    colName: string,
  ): {
    role: 'pk' | 'prop' | 'link' | 'split' | 'none'
    badgeText: string
  } => {
    if (activeMapping?.primaryKeyColumn === colName) {
      return { role: 'pk', badgeText: '唯一身份证' }
    }
    const linkFound = activeMapping?.linkBindings.find((lb) => lb.column === colName)
    if (linkFound) {
      const targetLabel =
        classLabelMap.get(linkFound.targetClassLocal) ?? linkFound.targetClassLocal
      return { role: 'link', badgeText: `连向${targetLabel}的线` }
    }
    const propFound = activeMapping?.propertyBindings.find((pb) => pb.column === colName)
    if (propFound) {
      return { role: 'prop', badgeText: '自身特征' }
    }
    const otherMapping = tableMappings.find(
      (tm) =>
        tm.id !== activeMapping?.id &&
        (tm.primaryKeyColumn === colName ||
          tm.propertyBindings.some((pb) => pb.column === colName) ||
          tm.linkBindings.some((lb) => lb.column === colName)),
    )
    if (otherMapping) {
      return { role: 'split', badgeText: '拆出新对象特征' }
    }
    return { role: 'none', badgeText: '待定角色' }
  }

  const entityCount = Object.keys(hydration.instanceTypeIndex).length
  const showAnatomy = perspective !== 'engineer'
  const showEngineer = perspective !== 'anatomy'
  const currentColMeta = activeTable?.columns.find((c) => c.key === currentColumn)
  const currentColCn = currentColMeta
    ? extractChineseColLabel(currentColMeta.label, currentColMeta.key)
    : currentColumn
  const currentRoleInfo = getColumnRoleInfo(currentColumn)
  const effectiveMobileRole: 'pk' | 'prop' | 'link' =
    mobileRoleSelection?.column === currentColumn
      ? mobileRoleSelection.role
      : currentRoleInfo.role === 'pk' ||
          currentRoleInfo.role === 'prop' ||
          currentRoleInfo.role === 'link'
        ? currentRoleInfo.role
        : 'pk'
  const mobileRoleBadgeText =
    effectiveMobileRole === 'pk'
      ? '唯一身份证'
      : effectiveMobileRole === 'prop'
        ? '自身特征'
        : `连向${classLabelMap.get(effectiveLinkTargetClass) ?? effectiveLinkTargetClass}的线`

  const handleMobileConfirmAndNext = (): void => {
    if (activeMapping && currentColumn && currentRoleInfo.role !== effectiveMobileRole) {
      if (effectiveMobileRole === 'pk') {
        handleSetPrimaryKey()
      } else if (effectiveMobileRole === 'prop') {
        handleMarkAsDatatypeProperty()
      } else {
        handleUpgradeToObjectLink()
      }
    }
    onNextStage()
  }

  const splitBadgeSummary =
    tableMappings.length > 1
      ? `本表已拆出：${tableMappings
          .map((tm) => classLabelMap.get(tm.targetClassLocal) ?? tm.targetClassLocal)
          .join(' + ')}`
      : stagePassed
        ? '卡片与连线骨架已就绪'
        : '请补全关键卡片与关系连线'

  const linkedOrderToStaff = blueprint.objectProperties.some((p) => p.localName === 'managedBy')
  const isTeaTrack = blueprint.namespacePrefix === 'tea'
  const isJsyTrack = blueprint.namespacePrefix === 'jsy'
  const tableTitleMap = useMemo(() => new Map(tables.map((t) => [t.id, t.title])), [tables])
  const colLabelMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const t of tables) {
      for (const c of t.columns) {
        map.set(c.key, extractChineseColLabel(c.label, c.key))
      }
    }
    return map
  }, [tables])

  const footerSummaryText = isTeaTrack
    ? `完成情况：${tables.length} 张表已识别 ${entityCount} 张卡片，${
        linkedOrderToStaff ? '门店 → 店长连线已接通' : '请将店长工号连成关系线'
      }`
    : isJsyTrack
      ? `完成情况：${tables.length} 张台账已识别 ${entityCount} 张卡片，${
          stagePassed ? '核心溯源连线已接通' : '请补全扫码与风控工单连线'
        }`
      : `完成情况：${tables.length} 张表已识别 ${entityCount} 张卡片，已建立 ${blueprint.objectProperties.length} 条关系连线`

  return (
    <div className="v3-stage-root" data-testid="stage-1-anatomy">
      <section className="v3-break-banner">
        <div className="v3-break-copy">
          <h2>
            {isJsyTrack
              ? '把 6 张防窜货台账拆成“独立卡片 + 溯源连线”'
              : isTeaTrack
                ? '把一锅炖的 Excel 宽表拆成“独立卡片 + 关系连线”'
                : '把业务表格拆成“独立卡片 + 关系连线”'}
          </h2>
          <p>
            {isJsyTrack
              ? '先确认每张表独一无二的身份证（绝不拿重名昵称当编号），再把开瓶扫码事件连向单瓶码、经销商与风控工单。'
              : isTeaTrack
                ? '业务表里的一行就是一件具体的事。像门店与店长表同时塞了两类信息，先拆出各自卡片并用工号连线，再避开重名踩坑。'
                : '点选表头为每一列指定「唯一身份证」「自身特征」或「连向另一件事物的线」，系统会自动沉淀成标准模型档案。'}
          </p>
        </div>

        {!examMode && onTriggerBreakDemo && onRestoreRecommendedPk ? (
          <div className="v3-break-actions">
            <button
              type="button"
              className="v3-btn-secondary"
              data-testid="stage1-break-pk-btn"
              onClick={onTriggerBreakDemo}
            >
              <V3Icon name="alert" size={14} />
              <span>试一试：拿姓名当身份证会怎样</span>
            </button>
            <button
              type="button"
              className={`v3-btn-ghost ${hydration.identityCollisions.length === 0 ? 'is-active' : ''}`}
              data-testid="stage1-restore-pk-btn"
              onClick={onRestoreRecommendedPk}
            >
              <span>
                {hydration.identityCollisions.length === 0
                  ? '恢复用会员编号作唯一身份证 ✓'
                  : '恢复用会员编号作唯一身份证'}
              </span>
            </button>
          </div>
        ) : null}
      </section>

      {tables.length === 0 ? (
        <div className="v3-alert is-warning" data-testid="stage1-empty-tables">
          暂无业务表格可拆解。请点击顶栏「导入表格」上传一份 CSV 或 Excel 数据。
        </div>
      ) : (
        <div className={`v3-step-two-zone ${!showAnatomy || !showEngineer ? 'is-single' : ''}`}>
          {showAnatomy ? (
            <section className="v3-panel v3-step-main-zone" data-testid="stage1-anatomy-pane">
              <div className="v3-panel-header">
                <div>
                  <strong>
                    {examMode
                      ? '业务原始台账拆解（选一张表，给每一列定角色）'
                      : '知味茶饮原始台账拆解（选一张表，给每一列定角色）'}
                  </strong>
                  <span className="v3-muted-text">
                    {activeTable?.subtitle ?? '点击列头为每个字段指定唯一身份证、特征或关系连线'}
                  </span>
                </div>
                <span className={`v3-mini-pill ${stagePassed ? 'is-pass' : 'is-warn'}`}>
                  {splitBadgeSummary}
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
                activeTable.columns.length === 0 ? (
                  <div className="v3-alert is-warning" data-testid="stage1-empty-columns">
                    当前表格缺少列标题，请检查源表格内容。
                  </div>
                ) : (
                  <div className="v3-stack-md">
                    <div className="v3-table-bind-bar">
                      {tableMappings.length > 0 ? (
                        <div className="v3-tab-strip">
                          <span className="v3-field-label">当前表已拆出卡片：</span>
                          {tableMappings.map((tm) => (
                            <button
                              key={tm.id}
                              type="button"
                              data-testid={`mapping-tab-${tm.id}`}
                              className={`v3-pill-btn ${activeMapping?.id === tm.id ? 'is-active' : ''}`}
                              onClick={() => setSelectedMappingId(tm.id)}
                            >
                              {classLabelMap.get(tm.targetClassLocal) ?? tm.targetClassLocal} (
                              {tm.primaryKeyColumn})
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div
                          className="v3-alert is-warning"
                          data-testid="stage1-unmapped-table-hint"
                        >
                          表 <code>{activeTable.id}</code>{' '}
                          尚未关联到事物卡片，请在下方选择或新建一类事物。
                        </div>
                      )}

                      <div className="v3-inline-form">
                        <label className="v3-inline-field">
                          <span>当前对应卡片：</span>
                          <select
                            className="v3-select"
                            data-testid="stage1-table-class-select"
                            value={activeMapping?.targetClassLocal ?? ''}
                            onChange={(e) => handleAssignClassToMapping(e.target.value)}
                          >
                            <option value="">-- 选择已有事物 --</option>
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
                          value={effectiveSplitTargetClass}
                          onChange={(e) => setSplitTargetClass(e.target.value)}
                        >
                          {blueprint.classes.map((cls) => (
                            <option key={cls.localName} value={cls.localName}>
                              拆出新卡片: {cls.label} ({cls.localName})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="v3-btn-secondary"
                          data-testid="stage1-split-mapping-btn"
                          onClick={handleSplitOutEntityMapping}
                        >
                          + 从本表拆出新卡片
                        </button>
                      </div>

                      <details className="v3-inline-create-details">
                        <summary className="v3-muted-text">需要新增事物种类？点击这里创建</summary>
                        <div className="v3-inline-create">
                          <input
                            type="text"
                            className="v3-input"
                            placeholder="英文标识 (如 Staff)"
                            data-testid="stage1-new-class-id"
                            value={newClassIdInput}
                            onChange={(e) => setNewClassIdInput(e.target.value)}
                          />
                          <input
                            type="text"
                            className="v3-input"
                            placeholder="中文名称 (如 门店店长)"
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
                            + 新建事物卡片
                          </button>
                        </div>
                      </details>
                    </div>

                    {/* Desktop structured table */}
                    <div className="v3-desktop-table-wrap">
                      <div className="v3-csv-scroll">
                        <table className="v3-csv-table" data-testid="stage1-csv-preview">
                          <thead>
                            <tr>
                              {activeTable.columns.map((col) => {
                                const isSelected = col.key === currentColumn
                                const roleInfo = getColumnRoleInfo(col.key)
                                const cnLabel = extractChineseColLabel(col.label, col.key)
                                return (
                                  <th key={col.key} className={isSelected ? 'is-selected-col' : ''}>
                                    <button
                                      type="button"
                                      className="v3-col-header-btn"
                                      data-testid={`col-header-${col.key}`}
                                      onClick={() => setSelectedColumn(col.key)}
                                    >
                                      <strong>{cnLabel}</strong>
                                      <span className="v3-col-key-sub">{col.key}</span>
                                      <span className={`v3-col-role-badge is-${roleInfo.role}`}>
                                        {roleInfo.badgeText}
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
                    </div>

                    {/* Mobile card-based preview (02C-1 <= 640px) */}
                    <div className="v3-mobile-only" data-testid="stage1-mobile-preview">
                      <div className="v3-mobile-prompt-card">
                        <span className="v3-mini-pill">当前表格：{activeTable.title}</span>
                        <strong>
                          帮这一列选对角色：{currentColumn}（{currentColCn}）
                        </strong>
                        <p className="v3-small-copy">
                          先看看表格里真实的数据长什么样，再判断这列是身份证、特征还是连线。
                        </p>
                        <div className="v3-table-tabs">
                          {activeTable.columns.map((col) => (
                            <button
                              key={col.key}
                              type="button"
                              className={`v3-pill-btn ${col.key === currentColumn ? 'is-active' : ''}`}
                              onClick={() => setSelectedColumn(col.key)}
                            >
                              {extractChineseColLabel(col.label, col.key)}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="v3-mobile-record-list">
                        {activeTable.rows.slice(0, 2).map((row, idx) => {
                          const firstCol = activeTable.columns[0]?.key ?? ''
                          const secondCol = activeTable.columns[1]?.key ?? ''
                          const restCols = activeTable.columns.slice(2, 4)
                          return (
                            <div key={idx} className="v3-mobile-record-card">
                              <div className="v3-mobile-record-top">
                                <strong>
                                  {firstCol}: {row[firstCol] ?? ''}
                                </strong>
                                {secondCol ? <span>{row[secondCol] ?? ''}</span> : null}
                              </div>
                              {restCols.length > 0 ? (
                                <div className="v3-muted-text">
                                  {restCols
                                    .map(
                                      (c) =>
                                        `${extractChineseColLabel(c.label, c.key)} ${row[c.key] ?? ''}`,
                                    )
                                    .join(' · ')}
                                </div>
                              ) : null}
                            </div>
                          )
                        })}
                      </div>

                      <div className="v3-stack-xs">
                        <strong className="v3-field-label">请选择这一列在业务中的真实角色：</strong>
                        <div
                          className="v3-role-choice-grid"
                          role="radiogroup"
                          aria-label="手机端列角色三选一"
                        >
                          <button
                            type="button"
                            className={`v3-role-choice-card ${
                              effectiveMobileRole === 'pk' ? 'is-selected' : ''
                            }`}
                            disabled={!activeMapping}
                            onClick={() => {
                              setMobileRoleSelection({ column: currentColumn, role: 'pk' })
                              handleSetPrimaryKey()
                            }}
                          >
                            <strong>
                              1. 唯一身份证{effectiveMobileRole === 'pk' ? '（已选）' : ''}
                            </strong>
                            <span className="v3-small-copy">
                              每张卡片独一无二的编号，用来认准是谁、绝不重名混账。
                            </span>
                          </button>

                          <button
                            type="button"
                            className={`v3-role-choice-card ${
                              effectiveMobileRole === 'prop' ? 'is-selected' : ''
                            }`}
                            disabled={!activeMapping}
                            onClick={() => {
                              setMobileRoleSelection({ column: currentColumn, role: 'prop' })
                              handleMarkAsDatatypeProperty()
                            }}
                          >
                            <strong>
                              2. 自身特征{effectiveMobileRole === 'prop' ? '（已选）' : ''}
                            </strong>
                            <span className="v3-small-copy">
                              描述事物自身的名称、地区或金额等普通栏位。
                            </span>
                          </button>

                          <div
                            className={`v3-role-choice-card ${
                              effectiveMobileRole === 'link' ? 'is-selected' : ''
                            }`}
                          >
                            <strong>
                              3. 连向另一件事物的线
                              {effectiveMobileRole === 'link' ? '（已选）' : ''}
                            </strong>
                            <span className="v3-small-copy">
                              顺着这一列编号，去关联另一张表里的对象卡片。
                            </span>
                            <div className="v3-inline-form">
                              <select
                                className="v3-select"
                                value={effectiveLinkTargetClass}
                                onChange={(e) => {
                                  setLinkTargetClassLocal(e.target.value)
                                  setMobileRoleSelection({ column: currentColumn, role: 'link' })
                                }}
                              >
                                {blueprint.classes.map((cls) => (
                                  <option key={cls.localName} value={cls.localName}>
                                    连向: {cls.label}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="v3-btn-secondary"
                                disabled={!activeMapping}
                                onClick={() => {
                                  setMobileRoleSelection({ column: currentColumn, role: 'link' })
                                  handleUpgradeToObjectLink()
                                }}
                              >
                                确认连线
                              </button>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          className="v3-btn-primary v3-mobile-cta-btn"
                          data-testid="stage1-mobile-next-btn"
                          onClick={handleMobileConfirmAndNext}
                        >
                          <span>标记为{mobileRoleBadgeText}，进入第 2 步</span>
                          <V3Icon name="arrow-right" size={14} />
                        </button>
                      </div>
                    </div>

                    {/* 3 large radio-card options (Desktop) */}
                    <div
                      className="v3-anatomy-inspector v3-desktop-table-wrap"
                      data-testid="stage1-column-inspector"
                    >
                      <div className="v3-inspector-head">
                        <strong>
                          当前选中列：<code>{currentColumn}</code>（{currentColCn}） —
                          它在表里起什么作用？
                        </strong>
                        <span className="v3-mini-pill is-pass">{currentRoleInfo.badgeText}</span>
                      </div>

                      <div
                        className="v3-role-choice-grid"
                        role="radiogroup"
                        aria-label="选择这一列在业务中的真实角色"
                      >
                        <div
                          className={`v3-role-choice-card ${
                            currentRoleInfo.role === 'pk' ? 'is-selected' : ''
                          }`}
                        >
                          <div className="v3-role-choice-head">
                            <strong>
                              1. 唯一身份证{currentRoleInfo.role === 'pk' ? '（已选）' : ''}
                            </strong>
                          </div>
                          <p className="v3-small-copy">
                            当成每张卡片独一无二的编号，用来认准是谁、绝不重名混账。
                          </p>
                          <button
                            type="button"
                            className="v3-btn-secondary"
                            data-testid="stage1-set-pk-btn"
                            disabled={!activeMapping}
                            onClick={handleSetPrimaryKey}
                          >
                            <V3Icon name="key" size={14} />
                            <span>设 {currentColumn} 为唯一身份证</span>
                          </button>
                        </div>

                        <div
                          className={`v3-role-choice-card ${
                            currentRoleInfo.role === 'prop' ? 'is-selected' : ''
                          }`}
                        >
                          <div className="v3-role-choice-head">
                            <strong>
                              2. 自身特征{currentRoleInfo.role === 'prop' ? '（已选）' : ''}
                            </strong>
                          </div>
                          <p className="v3-small-copy">
                            描述事物自己的名称、地区或金额等普通栏位。
                          </p>
                          <div className="v3-stack-xs">
                            <input
                              type="text"
                              className="v3-input"
                              data-testid="stage1-dataprop-name"
                              placeholder="特征英文名 (如 managerName)"
                              value={propNameInput}
                              onChange={(e) => setPropNameInput(e.target.value)}
                            />
                            <input
                              type="text"
                              className="v3-input"
                              placeholder={`中文标签 (默认 ${currentColCn})`}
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
                              标为自身特征
                            </button>
                          </div>
                        </div>

                        <div
                          className={`v3-role-choice-card ${
                            currentRoleInfo.role === 'link' ? 'is-selected' : ''
                          }`}
                        >
                          <div className="v3-role-choice-head">
                            <strong>
                              3. 连向另一件事物的线
                              {currentRoleInfo.role === 'link' ? ' ✓' : ''}
                            </strong>
                          </div>
                          <p className="v3-small-copy">
                            顺着这一列编号，把当前卡片和另一张卡片连起来。
                          </p>
                          <div className="v3-stack-xs">
                            <select
                              className="v3-select"
                              data-testid="stage1-link-target-select"
                              value={effectiveLinkTargetClass}
                              onChange={(e) => setLinkTargetClassLocal(e.target.value)}
                            >
                              {blueprint.classes.map((cls) => (
                                <option key={cls.localName} value={cls.localName}>
                                  连向目标卡片: {cls.label} ({cls.localName})
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              className="v3-input"
                              data-testid="stage1-link-prop-id"
                              placeholder="连线英文名 (如 managedBy / scansBottle)"
                              value={linkPropName}
                              onChange={(e) => setLinkPropName(e.target.value)}
                            />
                            <input
                              type="text"
                              className="v3-input"
                              placeholder="连线中文名称 (如 负责店长)"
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
                                <span>可传递</span>
                              </label>
                              <label className="v3-checkbox-row">
                                <input
                                  type="checkbox"
                                  checked={linkSymmetric}
                                  onChange={(e) => setLinkSymmetric(e.target.checked)}
                                />
                                <span>双向对称</span>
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
                              <span>连成关系线</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="v3-diagnostics-box" data-testid="stage1-hydration-diagnostics">
                      <div className="v3-metrics-strip">
                        <span>
                          已识别卡片：<strong>{entityCount}</strong> 张
                        </span>
                        <span>
                          关系记录：<strong>{hydration.triples.length}</strong> 条
                        </span>
                        <span>
                          重名撞车：<strong>{hydration.identityCollisions.length}</strong> 起
                        </span>
                        <span>
                          缺关联目标：<strong>{hydration.danglingReferences.length}</strong> 条
                        </span>
                      </div>

                      {hydration.identityCollisions.length > 0 ? (
                        <div className="v3-alert is-danger" data-testid="stage1-collision-alert">
                          <strong>
                            重名身份撞车警告！不同记录被误用同编号压扁到同一张卡片里：
                          </strong>
                          {hydration.identityCollisions.map((col) => {
                            const tblName = tableTitleMap.get(col.tableId) ?? col.tableId
                            const colLabel = colLabelMap.get(col.pkColumn) ?? col.pkColumn
                            const conflictLabel =
                              colLabelMap.get(col.conflictingField) ?? col.conflictingField
                            if (isTeaTrack && col.pkValue === '王敏') {
                              return (
                                <div key={col.id}>
                                  {tblName} 误用「{colLabel}」= <code>{col.pkValue}</code>（第{' '}
                                  {col.rowIndices.join('、')} 行）作唯一身份证，导致黑金卡{' '}
                                  <code>M-018</code>（手机尾号 8818）与普通卡 <code>M-209</code>
                                  （手机尾号 4309）的{conflictLabel}（
                                  {col.distinctValues.join(' vs ')}）被压扁到同一张卡片里！
                                </div>
                              )
                            }
                            return (
                              <div key={col.id}>
                                {tblName} 误用「{colLabel}」= <code>{col.pkValue}</code>（第{' '}
                                {col.rowIndices.join('、')} 行）作唯一身份证，导致不同记录的
                                {conflictLabel}（{col.distinctValues.join(' vs ')}
                                ）被错误合并成同一个对象！请换用唯一编号列作身份证。
                              </div>
                            )
                          })}
                        </div>
                      ) : isTeaTrack ? (
                        <div className="v3-alert is-warning">
                          <strong>避坑提醒：为什么不能拿顾客姓名“王敏”当唯一身份证？</strong>
                          <div>
                            会员表里有两位“王敏”：黑金卡 M-018（手机尾号 8818）与普通卡
                            M-209（手机尾号
                            4309）。若用姓名做身份证，两人的订单和投诉会混在一起；用会员编号 M-018
                            才能一清二楚。
                          </div>
                        </div>
                      ) : !examMode ? (
                        <div className="v3-alert is-info">
                          <strong>选编号小贴士：</strong>
                          请优先选用不会重名的编号或流水号列作「唯一身份证」，避免同名记录混单。
                        </div>
                      ) : null}

                      {hydration.danglingReferences.length > 0 ? (
                        <div className="v3-alert is-warning" data-testid="stage1-dangling-alert">
                          <strong>关联目标缺失提示（可在第 2 步用入库体检门禁拦下）：</strong>共{' '}
                          {hydration.danglingReferences.length} 条记录指向尚未录入的目标卡片。
                        </div>
                      ) : null}

                      {hydration.identityCollisions.length === 0 && entityCount > 0 ? (
                        <div className="v3-alert is-success">
                          所有已拆解卡片均保持唯一编号，零重名混账。
                        </div>
                      ) : null}
                    </div>

                    <OntologyGraphCanvas
                      blueprint={blueprint}
                      assertedTriples={hydration.triples}
                      inferredTriples={[]}
                      modeDefault="chain"
                      diagramKind={isTeaTrack ? 'tea-chain' : 'custom-chain'}
                      title={
                        isJsyTrack
                          ? '实时拆解连线预览：按当前表格映射生成的卡片与连线结构'
                          : isTeaTrack
                            ? '关系连线预览：投诉、订单、门店、店长已穿成一条完整链条'
                            : '关系连线预览：当前表格拆解出的卡片与连线结构'
                      }
                    />
                  </div>
                )
              ) : null}
            </section>
          ) : null}

          {showEngineer ? (
            <aside className="v3-step-side-zone v3-stack-md" data-testid="stage1-engineer-pane">
              <section className="v3-concept-card">
                <strong>本步概念秒懂卡（日常大白话 ↔ 本体标准词）</strong>
                <div className="v3-stack-xs">
                  <div className="v3-concept-item">
                    <div className="v3-concept-item-head">
                      <strong>每行独一无二的编号</strong>
                      <span className="v3-mini-pill">主键 Primary Key</span>
                    </div>
                    <span className="v3-muted-text">
                      例：用会员号 M-018 区分两位“王敏”，绝不拿姓名当编号。
                    </span>
                  </div>

                  <div className="v3-concept-item">
                    <div className="v3-concept-item-head">
                      <strong>从宽表拆出的独立事物</strong>
                      <span className="v3-mini-pill">对象类 Object Type</span>
                    </div>
                    <span className="v3-muted-text">
                      例：一张门店表同时有店信息与人信息，拆成「门店」和「店长」。
                    </span>
                  </div>

                  <div className="v3-concept-item">
                    <div className="v3-concept-item-head">
                      <strong>只描述自身的文字或数字</strong>
                      <span className="v3-mini-pill">数据属性 Data Property</span>
                    </div>
                    <span className="v3-muted-text">例：门店名称、所属大区、订单实付金额。</span>
                  </div>

                  <div className="v3-concept-item">
                    <div className="v3-concept-item-head">
                      <strong>连向另一件事物的线</strong>
                      <span className="v3-mini-pill">对象关系 Link</span>
                    </div>
                    <span className="v3-muted-text">
                      例：门店里的「店长工号」连向「店长」档案卡。
                    </span>
                  </div>
                </div>
              </section>

              <details className="v3-archive-details" open={perspective === 'engineer'}>
                <summary data-testid="stage1-archive-toggle">
                  系统自动生成的工程存档（ontology.ttl · 无需手写代码）
                </summary>
                <div className="v3-stack-sm">
                  <p className="v3-small-copy">
                    你只需像整理 Excel
                    一样点选列角色，背后会自动沉淀成研发团队可直接复用的标准档案：
                  </p>

                  <div className="v3-axiom-strip">
                    <strong>关系规则微调（自动补充隐含连线）：</strong>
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
                            可传递
                          </button>
                          <button
                            type="button"
                            className={`v3-mini-toggle ${
                              prop.characteristics.includes('Symmetric') ? 'is-on' : ''
                            }`}
                            onClick={() => handleToggleAxiom(prop.localName, 'Symmetric')}
                          >
                            双向对称
                          </button>
                          {prop.inverseOf ? (
                            <span className="v3-mini-pill">互逆 {prop.inverseOf}</span>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>

                  <textarea
                    className="v3-code-editor is-tall"
                    data-testid="stage1-ttl-editor"
                    value={effectiveTurtle}
                    onChange={(e) => setTurtleDraft(e.target.value)}
                  />

                  <div className="v3-btn-row">
                    <button
                      type="button"
                      className="v3-btn-secondary"
                      data-testid="stage1-apply-ttl-btn"
                      onClick={handleApplyTurtle}
                    >
                      同步档案到模型
                    </button>
                  </div>

                  {turtleFeedback ? (
                    <div
                      className={`v3-alert ${turtleFeedback.ok ? 'is-success' : 'is-danger'}`}
                      data-testid="stage1-ttl-feedback"
                    >
                      {turtleFeedback.text}
                    </div>
                  ) : null}
                </div>
              </details>

              <div className="v3-stage-footer v3-desktop-only-footer">
                <span className="v3-muted-text">{footerSummaryText}</span>
                <button
                  type="button"
                  className="v3-btn-primary"
                  data-testid="stage1-next-btn"
                  onClick={onNextStage}
                >
                  <span>进入第 2 步：拦错漏与自动贴标签</span>
                  <V3Icon name="arrow-right" size={14} />
                </button>
              </div>
            </aside>
          ) : (
            <div className="v3-stage-footer v3-desktop-only-footer">
              <span className="v3-muted-text">{footerSummaryText}</span>
              <button
                type="button"
                className="v3-btn-primary"
                data-testid="stage1-next-btn"
                onClick={onNextStage}
              >
                <span>进入第 2 步：拦错漏与自动贴标签</span>
                <V3Icon name="arrow-right" size={14} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
