import type { JSX } from 'react'
import type { EngineHealthDisplayState } from '../hooks/useEngineHealth'
import { V3Icon } from './V3Icon'

export type StudioTrackId = 'tea-bootcamp' | 'jinshiyuan-exam' | 'free-studio'
export type WorkbenchPerspective = 'dual' | 'anatomy' | 'engineer'

interface V3TopBarProps {
  track: StudioTrackId
  onSelectTrack: (track: StudioTrackId) => void
  perspective: WorkbenchPerspective
  onSelectPerspective: (perspective: WorkbenchPerspective) => void
  canUndo: boolean
  undoCount: number
  onUndo: () => void
  onResetTrack: () => void
  onOpenCsvImport: () => void
  onOpenExportModal: () => void
  referenceOpen: boolean
  onToggleReference: () => void
  engineHealth: EngineHealthDisplayState
  rubricSummary: string
}

const TRACK_OPTIONS: { id: StudioTrackId; label: string; badge: string }[] = [
  { id: 'tea-bootcamp', label: '训练营 · 知味茶饮', badge: '4表启蒙' },
  { id: 'jinshiyuan-exam', label: '毕业考核 · 今世缘防窜货', badge: '6表实战' },
  { id: 'free-studio', label: '自由建表 · CSV Studio', badge: '自定义' },
]

const PERSPECTIVE_OPTIONS: { id: WorkbenchPerspective; label: string }[] = [
  { id: 'dual', label: '双视角同屏' },
  { id: 'anatomy', label: '业务直观解剖' },
  { id: 'engineer', label: '工程师规范码' },
]

export function V3TopBar({
  track,
  onSelectTrack,
  perspective,
  onSelectPerspective,
  canUndo,
  undoCount,
  onUndo,
  onResetTrack,
  onOpenCsvImport,
  onOpenExportModal,
  referenceOpen,
  onToggleReference,
  engineHealth,
  rubricSummary,
}: V3TopBarProps): JSX.Element {
  return (
    <header className="v3-topbar" data-testid="v3-topbar">
      <div className="v3-topbar-row">
        <div className="v3-brand-block">
          <div className="v3-brand-badge">
            <V3Icon name="graph" size={16} />
            <span>OntoLearn V3</span>
          </div>
          <div className="v3-brand-copy">
            <strong>第一性原理 · 本体建模双模态工作室</strong>
            <span className="v3-muted-text" data-testid="v3-rubric-summary">
              {rubricSummary}
            </span>
          </div>
        </div>

        <nav className="v3-track-switcher" aria-label="学习轨道与实战模式">
          {TRACK_OPTIONS.map((item) => {
            const active = track === item.id
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`track-${item.id}`}
                aria-pressed={active}
                className={`v3-seg-btn ${active ? 'is-active' : ''}`}
                onClick={() => onSelectTrack(item.id)}
              >
                <span>{item.label}</span>
                <span className="v3-mini-pill">{item.badge}</span>
              </button>
            )
          })}
        </nav>

        <div className="v3-topbar-actions">
          <button
            type="button"
            className="v3-btn-ghost"
            data-testid="v3-health-badge"
            title={engineHealth.detail}
            onClick={engineHealth.refresh}
          >
            <span
              className={`v3-status-dot ${
                engineHealth.status === 'connected'
                  ? 'is-ok'
                  : engineHealth.status === 'checking'
                    ? 'is-warn'
                    : 'is-muted'
              }`}
            />
            <span>
              {engineHealth.status === 'connected'
                ? `RDFLib ${engineHealth.engineVersion ?? ''}`
                : 'TS 语义内核'}
            </span>
          </button>

          <button
            type="button"
            className="v3-btn-secondary"
            data-testid="v3-import-csv-btn"
            onClick={onOpenCsvImport}
          >
            <V3Icon name="upload" size={14} />
            <span>导入 CSV</span>
          </button>

          <button
            type="button"
            className="v3-btn-secondary"
            data-testid="v3-export-bundle-btn"
            onClick={onOpenExportModal}
          >
            <V3Icon name="download" size={14} />
            <span>导出 5 件套</span>
          </button>

          <button
            type="button"
            className={`v3-btn-secondary ${referenceOpen ? 'is-active' : ''}`}
            data-testid="v3-toggle-reference-btn"
            aria-expanded={referenceOpen}
            onClick={onToggleReference}
          >
            <V3Icon name="book" size={14} />
            <span>参考手册</span>
          </button>
        </div>
      </div>

      <div className="v3-subbar-row">
        <div className="v3-perspective-group" role="group" aria-label="双视角切换">
          <span className="v3-field-label">表达视角:</span>
          {PERSPECTIVE_OPTIONS.map((item) => {
            const active = perspective === item.id
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`perspective-${item.id}`}
                aria-pressed={active}
                className={`v3-pill-btn ${active ? 'is-active' : ''}`}
                onClick={() => onSelectPerspective(item.id)}
              >
                {item.label}
              </button>
            )
          })}
        </div>

        <div className="v3-history-controls">
          <button
            type="button"
            className="v3-btn-ghost"
            data-testid="v3-undo-btn"
            disabled={!canUndo}
            onClick={onUndo}
          >
            <V3Icon name="undo" size={14} />
            <span>撤回上一步 ({undoCount})</span>
          </button>
          <button
            type="button"
            className="v3-btn-ghost"
            data-testid="v3-reset-track-btn"
            onClick={onResetTrack}
          >
            重置当前轨道
          </button>
        </div>
      </div>
    </header>
  )
}
