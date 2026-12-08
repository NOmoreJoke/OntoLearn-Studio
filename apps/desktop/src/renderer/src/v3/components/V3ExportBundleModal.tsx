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

const ARTIFACT_PLAIN_ROLE: Record<ExportArtifactItem['id'], string> = {
  owl: '事物与关系总蓝图',
  shacl: '入库体检红线清单',
  sparql: '顺藤摸瓜查数模板',
  osdk: '受控业务动作说明书',
  harness: 'AI 四道安检门配置',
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
      setCopiedMsg(`当前环境不支持剪贴板，请直接下载 ${current.filename}`)
    }
  }

  const handleDownloadAllJson = (): void => {
    const bundle = Object.fromEntries(artifacts.map((a) => [a.filename, a.content]))
    triggerDownload('ontolearn-v3-delivery-bundle.json', JSON.stringify(bundle, null, 2))
    setCopiedMsg('已打包下载 ontolearn-v3-delivery-bundle.json（共 5 份交付文件）')
  }

  return (
    <div
      className="v3-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="导出 5 份标准交付文件"
    >
      <div className="v3-modal-panel" data-testid="v3-export-bundle-modal">
        <div className="v3-modal-header">
          <div>
            <strong>成果交付包：系统自动生成的 5 份标准文件</strong>
            <p className="v3-muted-text">
              你在界面里完成的每一步点选，都会实时同步为以下 5 份可直接移交研发团队的标准文件。
            </p>
          </div>
          <button type="button" className="v3-btn-ghost" onClick={onClose} aria-label="关闭">
            <V3Icon name="close" size={16} />
          </button>
        </div>

        <div className="v3-modal-body v3-stack-md">
          {artifacts.length === 0 ? (
            <div className="v3-empty-state">
              <p className="v3-small-copy">暂无可导出的交付文件，请先导入或选择一条实训路线。</p>
            </div>
          ) : (
            <>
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
                    <span>
                      业务角色：{ARTIFACT_PLAIN_ROLE[current.id]} · 技术标准：{current.standard}
                    </span>
                    <div className="v3-btn-row">
                      <button type="button" className="v3-btn-secondary" onClick={handleCopy}>
                        复制文件内容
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
            </>
          )}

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
            disabled={artifacts.length === 0}
            onClick={handleDownloadAllJson}
          >
            打包下载全部 5 份交付文件 (.json)
          </button>
        </div>
      </div>
    </div>
  )
}
