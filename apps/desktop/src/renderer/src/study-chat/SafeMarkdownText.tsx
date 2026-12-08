import type { ReactNode } from 'react'

function isSafeHttpsLink(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

function renderInline(text: string, onOpenLink?: (url: string) => void): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(([^)\s]+)\))/g
  let lastIndex = 0
  let match: RegExpExecArray | null = pattern.exec(text)
  let tokenIndex = 0

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }
    const token = match[0]
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(<strong key={`b-${tokenIndex}`}>{token.slice(2, -2)}</strong>)
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(<code key={`c-${tokenIndex}`}>{token.slice(1, -1)}</code>)
    } else if (token.startsWith('[')) {
      const labelEnd = token.indexOf('](')
      const label = token.slice(1, labelEnd)
      const url = match[2] ?? ''
      if (isSafeHttpsLink(url) && onOpenLink) {
        nodes.push(
          <button
            key={`l-${tokenIndex}`}
            type="button"
            className="study-chat-inline-link"
            onClick={() => onOpenLink(url)}
          >
            {label}
          </button>,
        )
      } else {
        nodes.push(`${label} (${url})`)
      }
    }
    lastIndex = match.index + token.length
    tokenIndex += 1
    match = pattern.exec(text)
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }
  return nodes
}

/**
 * Pure React Markdown subset renderer with zero raw-HTML injection.
 * Only permits safe https:// links routed through the main-process allowlist.
 */
export function SafeMarkdownText({
  text,
  onOpenLink,
}: {
  text: string
  onOpenLink?: (url: string) => void
}) {
  const blocks: ReactNode[] = []
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  let idx = 0

  while (idx < lines.length) {
    const line = lines[idx] ?? ''
    if (line.trim().startsWith('```')) {
      const codeLines: string[] = []
      idx += 1
      while (idx < lines.length && !(lines[idx] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[idx] ?? '')
        idx += 1
      }
      blocks.push(
        <pre key={`pre-${idx}`} className="study-chat-codeblock">
          <code>{codeLines.join('\n')}</code>
        </pre>,
      )
      idx += 1
      continue
    }

    if (/^[-*]\s+/.test(line.trim())) {
      const items: string[] = []
      while (idx < lines.length && /^[-*]\s+/.test((lines[idx] ?? '').trim())) {
        items.push((lines[idx] ?? '').trim().replace(/^[-*]\s+/, ''))
        idx += 1
      }
      blocks.push(
        <ul key={`ul-${idx}`} className="study-chat-list">
          {items.map((item, itemIdx) => (
            <li key={`li-${itemIdx}`}>{renderInline(item, onOpenLink)}</li>
          ))}
        </ul>,
      )
      continue
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line.trim())
    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 1
      const heading = headingMatch[2] ?? ''
      if (level === 1) {
        blocks.push(
          <h3 key={`h-${idx}`} className="study-chat-heading">
            {renderInline(heading, onOpenLink)}
          </h3>,
        )
      } else if (level === 2) {
        blocks.push(
          <h4 key={`h-${idx}`} className="study-chat-heading">
            {renderInline(heading, onOpenLink)}
          </h4>,
        )
      } else {
        blocks.push(
          <h5 key={`h-${idx}`} className="study-chat-heading">
            {renderInline(heading, onOpenLink)}
          </h5>,
        )
      }
      idx += 1
      continue
    }

    if (line.trim().length === 0) {
      idx += 1
      continue
    }

    blocks.push(
      <p key={`p-${idx}`} className="study-chat-paragraph">
        {renderInline(line, onOpenLink)}
      </p>,
    )
    idx += 1
  }

  return <div className="study-chat-markdown">{blocks}</div>
}
