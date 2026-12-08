import { useState, type ChangeEvent, type DragEvent, type JSX } from 'react'
import { parseCsvText } from '../kernel/csv-parser'
import type { CsvTable } from '../kernel/types'
import { readSpreadsheetFile } from './V3FreeStudioView'
import { V3Icon } from './V3Icon'

interface V3CsvImportModalProps {
  open: boolean
  onClose: () => void
  onImportTable: (table: CsvTable, switchToFreeStudio: boolean) => void
}

const SAMPLE_CSV = `shipment_id,sku_code,warehouse_id,dealer_id,batch_no,qty
SHP-1001,SKU-K9,WH-Nanjing,DLR-JS-01,B202612,120
SHP-1002,SKU-K9,WH-Nanjing,DLR-AH-09,B202612,80
SHP-1003,SKU-V3,WH-Huaian,DLR-JS-01,B202611,45`

export function V3CsvImportModal({
  open,
  onClose,
  onImportTable,
}: V3CsvImportModalProps): JSX.Element | null {
  const [tableId, setTableId] = useState('custom_business_table')
  const [title, setTitle] = useState('经销商发货明细表.csv')
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [switchTrack, setSwitchTrack] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [fileLoading, setFileLoading] = useState(false)
  const [fileReadError, setFileReadError] = useState<string | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)

  if (!open) {
    return null
  }

  const loadFile = async (file: File): Promise<void> => {
    setFileLoading(true)
    setFileReadError(null)
    setError(null)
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

  const handleConfirmImport = (): void => {
    const parsed = parseCsvText(csvText, tableId, title, '用户导入业务表格')
    if (!parsed.ok) {
      setError(parsed.error)
      return
    }
    setError(null)
    onImportTable(parsed.table, switchTrack)
    onClose()
  }

  const previewResult = parseCsvText(csvText, tableId, title, '预览')
  const extraRowCount = previewResult.ok ? (previewResult.table.extraCells?.length ?? 0) : 0
  const hasWarnings = previewResult.ok && (previewResult.warnings.length > 0 || extraRowCount > 0)

  return (
    <div className="v3-modal-backdrop" role="dialog" aria-modal="true" aria-label="导入业务表格">
      <div className="v3-modal-panel" data-testid="v3-csv-import-modal">
        <div className="v3-modal-header">
          <div>
            <strong>导入你自己的业务表格（Excel 另存为 CSV 或 TSV 即可）</strong>
            <p className="v3-muted-text">
              支持常见逗号或制表符文件（自动兼容中文编码），导入后可直接拆解字段角色并同步生成 5
              份标准交付文件。
            </p>
          </div>
          <button type="button" className="v3-btn-ghost" onClick={onClose} aria-label="关闭">
            <V3Icon name="close" size={16} />
          </button>
        </div>

        <div className="v3-modal-body v3-stack-md">
          <div
            className={`v3-dropzone ${isDragOver ? 'is-drag-over' : ''}`}
            data-testid="csv-import-dropzone"
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            <span className="v3-small-copy">
              把 .csv / .tsv 文件拖入此处，或使用下方文件选择按钮
            </span>
          </div>

          {fileLoading ? (
            <div className="v3-alert is-info" data-testid="csv-import-loading">
              正在读取表格文件…
            </div>
          ) : null}

          {fileReadError ? (
            <div className="v3-alert is-danger" data-testid="csv-import-file-error">
              {fileReadError}
            </div>
          ) : null}

          <div className="v3-form-grid">
            <label className="v3-field">
              <span>表格英文代号</span>
              <input
                type="text"
                className="v3-input"
                data-testid="csv-import-id"
                value={tableId}
                onChange={(e) => setTableId(e.target.value)}
              />
            </label>
            <label className="v3-field">
              <span>业务显示名称</span>
              <input
                type="text"
                className="v3-input"
                data-testid="csv-import-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className="v3-field">
              <span>从电脑选择 .csv / .tsv 文件</span>
              <input
                type="file"
                accept=".csv,.tsv,.txt"
                className="v3-input"
                data-testid="csv-import-file"
                onChange={handleFileChange}
              />
            </label>
          </div>

          <div className="v3-field">
            <div className="v3-field-header-row">
              <span>表格原始内容（可直接编辑或粘贴）</span>
              <button
                type="button"
                className="v3-btn-ghost"
                disabled={!csvText.trim()}
                onClick={() => {
                  setCsvText('')
                  setError(null)
                  setFileReadError(null)
                }}
              >
                清空重填
              </button>
            </div>
            <textarea
              className="v3-code-editor"
              rows={7}
              data-testid="csv-import-textarea"
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value)
                setError(null)
              }}
            />
          </div>

          {error ? (
            <div className="v3-alert is-danger" data-testid="csv-import-error">
              {error}
            </div>
          ) : !csvText.trim() ? (
            <div className="v3-empty-state">
              <p className="v3-small-copy">请粘贴带表头的表格内容或选择本地文件。</p>
              <button
                type="button"
                className="v3-btn-secondary"
                onClick={() => setCsvText(SAMPLE_CSV)}
              >
                填入示例发货表
              </button>
            </div>
          ) : previewResult.ok ? (
            <div className="v3-stack-xs">
              <div className="v3-alert is-info" data-testid="csv-import-preview">
                表格格式检查通过：识别到 {previewResult.table.columns.length} 个业务列（
                {previewResult.table.columns
                  .map((c) => (c.label && c.label !== c.key ? `${c.label}(${c.key})` : c.key))
                  .join(', ')}
                ），共 {previewResult.table.rows.length} 条记录。
              </div>
              {hasWarnings ? (
                <div className="v3-alert is-warning" data-testid="csv-import-warnings">
                  <strong>表格格式自动整理提醒：</strong>
                  <ul className="v3-warning-list">
                    {previewResult.warnings.map((warn, idx) => (
                      <li key={idx}>{warn}</li>
                    ))}
                    {extraRowCount > 0 ? (
                      <li>共有 {extraRowCount} 行包含超出表头的额外列数据，系统已安全保留。</li>
                    ) : null}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="v3-alert is-warning">{previewResult.error}</div>
          )}

          <label className="v3-checkbox-row">
            <input
              type="checkbox"
              checked={switchTrack}
              onChange={(e) => setSwitchTrack(e.target.checked)}
            />
            <span>导入后切换到“自由建表 · 导入 Excel”路线开始拆解</span>
          </label>
        </div>

        <div className="v3-modal-footer">
          <button type="button" className="v3-btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="v3-btn-primary"
            data-testid="csv-import-confirm-btn"
            onClick={handleConfirmImport}
          >
            确认导入并开始第 1 步
          </button>
        </div>
      </div>
    </div>
  )
}
