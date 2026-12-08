import type { JSX } from 'react'
import type { EngineHealthDisplayState } from '../hooks/useEngineHealth'
import { V3Icon } from './V3Icon'

export type StudioTrackId = 'tea-bootcamp' | 'jinshiyuan-exam' | 'free-studio'
export type WorkbenchPerspective = 'dual' | 'anatomy' | 'engineer'

interface V3TopBarProps {
  track: StudioTrackId
  isOnboarding: boolean
  onGoOnboarding: () => void
  onSelectTrack: (track: StudioTrackId) => void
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

const TRACK_OPTIONS: { id: StudioTrackId; label: string }[] = [
  { id: 'tea-bootcamp', label: '新手带练 · 知味茶饮' },
  { id: 'jinshiyuan-exam', label: '独立实战 · 今世缘防窜货' },
  { id: 'free-studio', label: '自由建表 · 导入 Excel' },
]

export function V3TopBar({
  track,
  isOnboarding,
  onGoOnboarding,
  onSelectTrack,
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
          <button
            type="button"
            className="v3-brand-home-btn"
            data-testid="v3-brand-home-btn"
            aria-label="返回新手导览首页"
            onClick={onGoOnboarding}
          >
            <span className="v3-brand-monogram" aria-hidden="true">
              知
            </span>
            <span className="v3-brand-copy">
              <strong>知爻本体实训台</strong>
              <span className="v3-muted-text">零基础从业务表格掌握本体建模</span>
            </span>
          </button>
        </div>

        <nav className="v3-track-switcher" aria-label="三条实训路线">
          {TRACK_OPTIONS.map((item) => {
            const active = !isOnboarding && track === item.id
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
              </button>
            )
          })}
        </nav>

        <div className="v3-topbar-actions">
          <span className="v3-progress-pill" data-testid="v3-rubric-summary">
            {rubricSummary}
          </span>

          <button
            type="button"
            className="v3-btn-ghost v3-engine-pill"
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
            <span>{engineHealth.status === 'connected' ? '本地引擎已连接' : '本地内核就绪'}</span>
          </button>

          {!isOnboarding ? (
            <div className="v3-history-compact">
              <button
                type="button"
                className="v3-btn-ghost"
                data-testid="v3-undo-btn"
                disabled={!canUndo}
                title={`撤回上一步 (${undoCount})`}
                onClick={onUndo}
              >
                <V3Icon name="undo" size={14} />
                <span>撤回{undoCount > 0 ? ` (${undoCount})` : ''}</span>
              </button>
              <button
                type="button"
                className="v3-btn-ghost"
                data-testid="v3-reset-track-btn"
                title="恢复当前路线初始状态"
                onClick={onResetTrack}
              >
                <span>重置</span>
              </button>
            </div>
          ) : null}

          <button
            type="button"
            className="v3-btn-ghost v3-topbar-text-btn"
            data-testid="v3-import-csv-btn"
            onClick={onOpenCsvImport}
          >
            <V3Icon name="upload" size={14} />
            <span>导入表格</span>
          </button>

          <button
            type="button"
            className="v3-btn-ghost v3-topbar-text-btn"
            data-testid="v3-export-bundle-btn"
            onClick={onOpenExportModal}
          >
            <V3Icon name="download" size={14} />
            <span>导出交付包</span>
          </button>

          <button
            type="button"
            className={`v3-btn-glossary ${referenceOpen ? 'is-active' : ''}`}
            data-testid="v3-toggle-reference-btn"
            aria-expanded={referenceOpen}
            onClick={onToggleReference}
          >
            <V3Icon name="book" size={14} />
            <span>新手词典</span>
          </button>
        </div>
      </div>
    </header>
  )
}
