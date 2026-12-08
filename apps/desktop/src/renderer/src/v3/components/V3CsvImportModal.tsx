import { useState, type ChangeEvent, type JSX } from 'react'
import { parseCsvText } from '../kernel/csv-parser'
import type { CsvTable } from '../kernel/types'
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
  const [title, setTitle] = useState('自定义业务明细表')
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [switchTrack, setSwitchTrack] = useState(true)
  const [error, setError] = useState<string | null>(null)

  if (!open) {
    return null
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    if (!file) {
      return
    }
    const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_') || 'imported'
    setTableId(cleanName)
    setTitle(file.name)
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result)
        setError(null)
      }
    }
    reader.readAsText(file, 'utf-8')
  }

  const handleConfirmImport = (): void => {
    const parsed = parseCsvText(csvText, tableId, title, '用户导入业务 CSV')
    if (!parsed.ok) {
      setError(parsed.error)
      return
    }
    setError(null)
    onImportTable(parsed.table, switchTrack)
    onClose()
  }

  const previewResult = parseCsvText(csvText, tableId, title, '预览')

  return (
    <div
      className="v3-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="导入真实 CSV 业务表"
    >
      <div className="v3-modal-panel" data-testid="v3-csv-import-modal">
        <div className="v3-modal-header">
          <div>
            <strong>导入真实 CSV / TSV 业务表（进入自由建模或当前工作区）</strong>
            <p className="v3-muted-text">
              支持 RFC-4180 CSV（逗号或 Tab 分隔），导入后可直接完成字段级解剖并生成 5
              套标准交付代码。
            </p>
          </div>
          <button type="button" className="v3-btn-ghost" onClick={onClose} aria-label="关闭">
            <V3Icon name="close" size={16} />
          </button>
        </div>

        <div className="v3-modal-body v3-stack-md">
          <div className="v3-form-grid">
            <label className="v3-field">
              <span>表标识 (Table ID)</span>
              <input
                type="text"
                className="v3-input"
                data-testid="csv-import-id"
                value={tableId}
                onChange={(e) => setTableId(e.target.value)}
              />
            </label>
            <label className="v3-field">
              <span>业务显示名</span>
              <input
                type="text"
                className="v3-input"
                data-testid="csv-import-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className="v3-field">
              <span>从本地选择 .csv / .tsv 文件</span>
              <input
                type="file"
                accept=".csv,.tsv,.txt"
                className="v3-input"
                data-testid="csv-import-file"
                onChange={handleFileChange}
              />
            </label>
          </div>

          <label className="v3-field">
            <span>CSV 原始内容（可直接编辑）</span>
            <textarea
              className="v3-code-editor"
              rows={7}
              data-testid="csv-import-textarea"
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
            />
          </label>

          {error ? (
            <div className="v3-alert is-danger" data-testid="csv-import-error">
              {error}
            </div>
          ) : previewResult.ok ? (
            <div className="v3-alert is-info" data-testid="csv-import-preview">
              解析预览通过：识别到 {previewResult.table.columns.length} 列（
              {previewResult.table.columns.map((c) => c.key).join(', ')}），共{' '}
              {previewResult.table.rows.length} 行记录。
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
            <span>导入后切换到“自由建表 · CSV Studio”独立建模</span>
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
            确认导入并开始解剖
          </button>
        </div>
      </div>
    </div>
  )
}
