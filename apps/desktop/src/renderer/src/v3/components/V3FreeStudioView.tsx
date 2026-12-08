import { useMemo, useState, type ChangeEvent, type DragEvent, type JSX } from 'react'
import { parseCsvText, serializeTableToCsv } from '../kernel/csv-parser'
import type { CsvTable } from '../kernel/types'
import type { ExportArtifactItem } from './V3ExportBundleModal'
import type { StudioStageId } from './V3StageStepper'

interface V3FreeStudioViewProps {
  tables: readonly CsvTable[]
  artifacts: readonly ExportArtifactItem[]
  onImportAndStart: (table: CsvTable) => void
  onJumpToStage: (stageId: StudioStageId) => void
}

const DEFAULT_SAMPLE_CSV = `shipment_id,sku_code,warehouse_id,dealer_id,batch_no,qty
SHP-1001,SKU-K9,WH-Nanjing,DLR-JS-01,B202612,120
SHP-1002,SKU-K9,WH-Nanjing,DLR-AH-09,B202612,80
SHP-1003,SKU-V3,WH-Huaian,DLR-JS-01,B202611,45`

const ARTIFACT_COPY: Record<ExportArtifactItem['id'], { roleTag: string; desc: string }> = {
  owl: {
    roleTag: '事物与关系总蓝图',
    desc: '写明业务里有哪些对象、各自的唯一身份证、自身特征以及连向谁的关系线。',
  },
  shacl: {
    roleTag: '入库体检红线清单',
    desc: '把实付金额不能为负、门店不能漏填、店长必须存在等拦截条件保存为可运行门禁。',
  },
  sparql: {
    roleTag: '顺藤摸瓜查数模板',
    desc: '沉淀好日常高频的跨表追查问题，点击一次就能沿着连线直达最终责任店长。',
  },
  osdk: {
    roleTag: '受控业务动作说明书',
    desc: '写清发安抚券动作的前置条件、30 元人工审批线以及更新台账状态的写回规则。',
  },
  harness: {
    roleTag: 'AI 四道安检门配置',
    desc: '把允许使用的业务词典、不可逾越的红线、核身顺序与接口白名单打包上线。',
  },
}

const STEP_SHORTCUTS: { id: StudioStageId; label: string }[] = [
  { id: 'stage-1-anatomy', label: '第 1 步 · 认清事物与连线' },
  { id: 'stage-2-rules-shacl', label: '第 2 步 · 拦错漏与贴标签' },
  { id: 'stage-3-sparql', label: '第 3 步 · 顺藤摸瓜查真相' },
  { id: 'stage-4-action', label: '第 4 步 · 先试算再办事' },
  { id: 'stage-5-harness', label: '第 5 步 · AI 四道安检门' },
]

export async function readSpreadsheetFile(file: File): Promise<{
  tableId: string
  title: string
  text: string
}> {
  const cleanId = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_') || 'custom_table'
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder('gb18030').decode(bytes)
  }
  return {
    tableId: cleanId,
    title: file.name,
    text,
  }
}

function triggerFileDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

export function V3FreeStudioView({
  tables,
  artifacts,
  onImportAndStart,
  onJumpToStage,
}: V3FreeStudioViewProps): JSX.Element {
  const initialTable = tables[0]
  const [tableId, setTableId] = useState<string>(initialTable?.id ?? 'custom_business_table')
  const [title, setTitle] = useState<string>(initialTable?.title ?? '经销商发货明细表.csv')
  const [csvText, setCsvText] = useState<string>(() =>
    initialTable ? serializeTableToCsv(initialTable) : DEFAULT_SAMPLE_CSV,
  )
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [fileLoading, setFileLoading] = useState<boolean>(false)
  const [fileReadError, setFileReadError] = useState<string | null>(null)
  const [isDragOver, setIsDragOver] = useState<boolean>(false)
  const [previewArtifactId, setPreviewArtifactId] = useState<ExportArtifactItem['id'] | null>(null)
  const [bundleNotice, setBundleNotice] = useState<string | null>(null)

  const parsedPreview = useMemo(
    () =>
      parseCsvText(
        csvText,
        tableId.trim() || 'custom_business_table',
        title.trim() || '自定义业务明细表',
        '自由建表导入',
      ),
    [csvText, tableId, title],
  )

  const loadFile = async (file: File): Promise<void> => {
    setFileLoading(true)
    setFileReadError(null)
    setSubmitError(null)
    try {
      const result = await readSpreadsheetFile(file)
      setTableId(result.tableId)
      setTitle(result.title)
      setCsvText(result.text)
    } catch {
      setFileReadError('文件读取失败，请检查文件权限或重新选择')
    } finally {
      setFileLoading(false)
    }
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    if (!file) {
      return
    }
    void loadFile(file)
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    if (!isDragOver) {
      setIsDragOver(true)
    }
  }

  const handleDragLeave = (): void => {
    setIsDragOver(false)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    setIsDragOver(false)
    const file = event.dataTransfer.files?.[0]
    if (file) {
      void loadFile(file)
    }
  }

  const handleConfirmStart = (): void => {
    if (!parsedPreview.ok) {
      setSubmitError(parsedPreview.error)
      return
    }
    setSubmitError(null)
    onImportAndStart(parsedPreview.table)
  }

  const handleDownloadAllBundle = (): void => {
    if (artifacts.length === 0) {
      return
    }
    const bundle = Object.fromEntries(artifacts.map((art) => [art.filename, art.content]))
    triggerFileDownload('ontolearn-v3-delivery-bundle.json', JSON.stringify(bundle, null, 2))
    setBundleNotice('已打包下载 ontolearn-v3-delivery-bundle.json（包含全部 5 份交付文件）')
  }

  const hasText = csvText.trim().length > 0
  const extraRowCount = parsedPreview.ok ? (parsedPreview.table.extraCells?.length ?? 0) : 0
  const hasWarnings = parsedPreview.ok && (parsedPreview.warnings.length > 0 || extraRowCount > 0)

  return (
    <div className="v3-free-studio" data-testid="v3-free-studio-view">
      <section className="v3-panel v3-free-card">
        <div className="v3-panel-header">
          <div>
            <h2>导入你自己的业务表格（Excel 另存为 CSV 或 TSV 即可）</h2>
            <p className="v3-small-copy">
              支持常见逗号或制表符文件（自动兼容中文编码），上传后自动检查列名并预览前几条记录。
            </p>
          </div>
          <label className="v3-btn-secondary v3-file-picker-label">
            <span>从电脑选择表格文件...</span>
            <input
              type="file"
              accept=".csv,.tsv,.txt"
              className="v3-sr-only-input"
              data-testid="free-csv-file-input"
              onChange={handleFileChange}
            />
          </label>
        </div>

        <div
          className={`v3-dropzone ${isDragOver ? 'is-drag-over' : ''}`}
          data-testid="free-csv-dropzone"
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <span className="v3-small-copy">
            把 Excel 导出的 .csv 或 .tsv 文件直接拖到这里，或在下方粘贴表格内容
          </span>
        </div>

        {fileLoading ? (
          <div className="v3-alert is-info" data-testid="free-csv-loading">
            正在读取表格文件…
          </div>
        ) : null}

        {fileReadError ? (
          <div className="v3-alert is-danger" data-testid="free-csv-file-error">
            {fileReadError}
          </div>
        ) : null}

        <div className="v3-free-fields">
          <label className="v3-field">
            <span>表格英文代号</span>
            <input
              type="text"
              className="v3-input"
              data-testid="free-table-id-input"
              value={tableId}
              onChange={(e) => setTableId(e.target.value)}
            />
          </label>
          <label className="v3-field">
            <span>业务显示名称</span>
            <input
              type="text"
              className="v3-input"
              data-testid="free-table-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
        </div>

        <div className="v3-field">
          <div className="v3-field-header-row">
            <span>表格文本内容（可直接粘贴或修改）</span>
            <button
              type="button"
              className="v3-btn-ghost"
              data-testid="free-clear-csv-btn"
              disabled={!hasText}
              onClick={() => {
                setCsvText('')
                setSubmitError(null)
                setFileReadError(null)
              }}
            >
              清空重填
            </button>
          </div>
          <textarea
            className="v3-code-editor"
            rows={5}
            data-testid="free-csv-input"
            placeholder="请粘贴带表头的 CSV 或 TSV 数据，例如：order_id,customer_id,amount"
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value)
              setSubmitError(null)
            }}
          />
        </div>

        {!hasText ? (
          <div className="v3-empty-state" data-testid="free-csv-empty">
            <p className="v3-small-copy">
              还没有检测到表格内容。你可以把本地 .csv / .tsv
              文件拖入上方区域，或点击下方一键填入样例发货表开始体验。
            </p>
            <button
              type="button"
              className="v3-btn-secondary"
              data-testid="free-fill-sample-btn"
              onClick={() => setCsvText(DEFAULT_SAMPLE_CSV)}
            >
              填入示例发货表
            </button>
          </div>
        ) : !parsedPreview.ok ? (
          <div className="v3-alert is-danger" data-testid="free-csv-error">
            {submitError ?? parsedPreview.error}
          </div>
        ) : (
          <div className="v3-stack-sm">
            {hasWarnings ? (
              <div className="v3-alert is-warning" data-testid="free-csv-warnings">
                <strong>表格格式自动整理提醒：</strong>
                <ul className="v3-warning-list">
                  {parsedPreview.warnings.map((warn, idx) => (
                    <li key={idx}>{warn}</li>
                  ))}
                  {extraRowCount > 0 ? (
                    <li>共有 {extraRowCount} 行包含超出表头的额外列数据，系统已安全保留。</li>
                  ) : null}
                </ul>
              </div>
            ) : null}

            <div className="v3-csv-scroll" data-testid="free-csv-preview">
              <table className="v3-csv-table">
                <thead>
                  <tr>
                    {parsedPreview.table.columns.map((col) => (
                      <th key={col.key}>
                        <div className="v3-col-header-static">{col.label}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parsedPreview.table.rows.slice(0, 5).map((row, idx) => (
                    <tr key={idx}>
                      {parsedPreview.table.columns.map((col) => (
                        <td key={col.key}>{row[col.key] ?? ''}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="v3-free-valid-bar">
              <span>
                表格格式检查通过：已识别 {parsedPreview.table.columns.length} 个业务列、
                {parsedPreview.table.rows.length} 条样例记录，随时可开始拆解。
              </span>
              <button
                type="button"
                className="v3-btn-secondary"
                data-testid="free-import-start-btn"
                onClick={handleConfirmStart}
              >
                确认导入并开始第 1 步
              </button>
            </div>
          </div>
        )}

        <div className="v3-free-step-shortcuts" aria-label="直接进入分步实操">
          <span className="v3-muted-text">或直接打开现有自由表格的任意一步继续练习：</span>
          <div className="v3-table-tabs">
            {STEP_SHORTCUTS.map((step) => (
              <button
                key={step.id}
                type="button"
                className="v3-pill-btn"
                data-testid={`free-jump-${step.id}`}
                onClick={() => onJumpToStage(step.id)}
              >
                {step.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="v3-panel v3-free-card" data-testid="free-bundle-section">
        <div className="v3-panel-header">
          <div>
            <h2>成果交付包：系统自动生成的 5 份标准文件</h2>
            <p className="v3-small-copy">
              你在界面里完成的每一步点选，都会实时生成以下 5 份可直接移交研发团队的标准文件。
            </p>
          </div>
          <span className="v3-mini-pill is-pass">5 份全部已实时同步</span>
        </div>

        {artifacts.length === 0 ? (
          <div className="v3-empty-state">
            <p className="v3-small-copy">请先导入至少一张业务表格，即可实时生成 5 份交付文件。</p>
          </div>
        ) : (
          <div className="v3-stack-sm">
            {artifacts.map((art) => {
              const meta = ARTIFACT_COPY[art.id]
              const isPreviewOpen = previewArtifactId === art.id
              return (
                <div
                  key={art.id}
                  className="v3-free-artifact-item"
                  data-testid={`free-artifact-card-${art.id}`}
                >
                  <div className="v3-free-artifact-row">
                    <div className="v3-free-artifact-info">
                      <div className="v3-free-artifact-title">
                        <code>{art.filename}</code>
                        <strong>{meta.roleTag}</strong>
                      </div>
                      <p className="v3-small-copy">{meta.desc}</p>
                    </div>
                    <div className="v3-btn-row">
                      <button
                        type="button"
                        className="v3-btn-secondary"
                        data-testid={`free-artifact-preview-btn-${art.id}`}
                        onClick={() =>
                          setPreviewArtifactId((curr) => (curr === art.id ? null : art.id))
                        }
                      >
                        {isPreviewOpen ? '收起预览' : '预览'}
                      </button>
                      <button
                        type="button"
                        className="v3-btn-secondary"
                        data-testid={`free-artifact-download-btn-${art.id}`}
                        onClick={() => triggerFileDownload(art.filename, art.content)}
                      >
                        单独下载
                      </button>
                    </div>
                  </div>
                  {isPreviewOpen ? (
                    <pre
                      className="v3-code-preview"
                      data-testid={`free-artifact-code-preview-${art.id}`}
                    >
                      {art.content}
                    </pre>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}

        {bundleNotice ? <div className="v3-alert is-success">{bundleNotice}</div> : null}

        <div className="v3-free-bundle-footer">
          <span className="v3-muted-text">
            打包文件：ontolearn-v3-delivery-bundle.json（可一键发给技术同事）
          </span>
          <button
            type="button"
            className="v3-btn-primary"
            data-testid="free-export-bundle-btn"
            disabled={artifacts.length === 0}
            onClick={handleDownloadAllBundle}
          >
            打包下载全部 5 份交付文件
          </button>
        </div>
      </section>
    </div>
  )
}
