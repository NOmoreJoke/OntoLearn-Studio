import { useState, type JSX } from 'react'
import { V3Icon } from './V3Icon'

export interface ExportArtifactItem {
  id: 'owl' | 'shacl' | 'sparql' | 'osdk' | 'harness'
  filename: string
  standard: string
  content: string
}

interface V3ExportBundleModalProps {
  open: boolean
  onClose: () => void
  artifacts: readonly ExportArtifactItem[]
}

function triggerDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

export function V3ExportBundleModal({
  open,
  onClose,
  artifacts,
}: V3ExportBundleModalProps): JSX.Element | null {
  const [activeId, setActiveId] = useState<ExportArtifactItem['id']>('owl')
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null)

  if (!open) {
    return null
  }

  const current = artifacts.find((a) => a.id === activeId) ?? artifacts[0]

  const handleCopy = (): void => {
    if (!current) {
      return
    }
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(current.content)
      setCopiedMsg(`已复制 ${current.filename}`)
    } else {
      setCopiedMsg(`当前环境不支持剪贴板 API，请直接下载 ${current.filename}`)
    }
  }

  const handleDownloadAllJson = (): void => {
    const bundle = Object.fromEntries(artifacts.map((a) => [a.filename, a.content]))
    triggerDownload('ontolearn-v3-delivery-bundle.json', JSON.stringify(bundle, null, 2))
    setCopiedMsg('已导出 5 件套合集 ontolearn-v3-delivery-bundle.json')
  }

  return (
    <div
      className="v3-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="导出 5 套工业级工程规范"
    >
      <div className="v3-modal-panel" data-testid="v3-export-bundle-modal">
        <div className="v3-modal-header">
          <div>
            <strong>工业标准交付物 5 件套（W3C + Palantir OSDK + Agent Harness）</strong>
            <p className="v3-muted-text">
              每一次表格映射、SHACL 规则、Action 定义或 Harness 调整都会实时生成以下 5
              份可交付代码。
            </p>
          </div>
          <button type="button" className="v3-btn-ghost" onClick={onClose} aria-label="关闭">
            <V3Icon name="close" size={16} />
          </button>
        </div>

        <div className="v3-modal-body v3-stack-md">
          <div className="v3-tab-strip">
            {artifacts.map((art) => (
              <button
                key={art.id}
                type="button"
                data-testid={`export-tab-${art.id}`}
                className={`v3-pill-btn ${art.id === current?.id ? 'is-active' : ''}`}
                onClick={() => {
                  setActiveId(art.id)
                  setCopiedMsg(null)
                }}
              >
                {art.filename}
              </button>
            ))}
          </div>

          {current ? (
            <div className="v3-stack-sm">
              <div className="v3-export-meta">
                <span>规范标准：{current.standard}</span>
                <div className="v3-btn-row">
                  <button type="button" className="v3-btn-secondary" onClick={handleCopy}>
                    复制当前代码
                  </button>
                  <button
                    type="button"
                    className="v3-btn-secondary"
                    data-testid="export-download-single-btn"
                    onClick={() => triggerDownload(current.filename, current.content)}
                  >
                    下载 {current.filename}
                  </button>
                </div>
              </div>
              <pre className="v3-code-preview" data-testid="export-code-preview">
                {current.content}
              </pre>
            </div>
          ) : null}

          {copiedMsg ? <div className="v3-alert is-success">{copiedMsg}</div> : null}
        </div>

        <div className="v3-modal-footer">
          <button type="button" className="v3-btn-secondary" onClick={onClose}>
            关闭
          </button>
          <button
            type="button"
            className="v3-btn-primary"
            data-testid="export-download-all-btn"
            onClick={handleDownloadAllJson}
          >
            打包下载全部 5 件套 (.json)
          </button>
        </div>
      </div>
    </div>
  )
}
