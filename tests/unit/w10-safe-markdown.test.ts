import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SafeMarkdownText } from '../../apps/desktop/src/renderer/src/study-chat/SafeMarkdownText'

describe('W10 SafeMarkdownText behavioral security & resilience', () => {
  it('escapes raw HTML tags and scripts instead of injecting markup', () => {
    const html = renderToStaticMarkup(
      createElement(SafeMarkdownText, {
        text: '测试 <script>alert(1)</script> 和 <img src=x onerror=alert(2)> 正文',
      }),
    )
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img ')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('&lt;img src=x onerror=alert(2)&gt;')
  })

  it('renders https links as safe buttons while degrading http/javascript links to plain text', () => {
    const html = renderToStaticMarkup(
      createElement(SafeMarkdownText, {
        text: [
          '- [安全规范](https://www.w3.org/TR/shacl/)',
          '- [明文链接](http://insecure.example.com/a)',
          '- [脚本链接](javascript:alert(1))',
          '- [带凭据](https://user:pass@evil.example.com/x)',
        ].join('\n'),
        onOpenLink: () => {},
      }),
    )
    expect(html).toContain('class="study-chat-inline-link"')
    expect(html).toContain('安全规范')
    expect(html).not.toContain('href=')
    expect(html).toContain('明文链接 (http://insecure.example.com/a)')
    expect(html).toContain('脚本链接 (javascript:alert(1))')
    expect(html).toContain('带凭据 (https://user:pass@evil.example.com/x)')
    // Exactly one clickable button (only the clean https:// link)
    expect(html.match(/study-chat-inline-link/g)?.length).toBe(1)
  })

  it('renders semantic headings and survives empty or malformed markdown without crashing', () => {
    const malformed = [
      '',
      '# 一级总结',
      '## 二级对比',
      '### 三级说明',
      '未闭合 [链接文本](https://example.com',
      '```turtle',
      ':a a :Class .',
    ].join('\n')
    const html = renderToStaticMarkup(createElement(SafeMarkdownText, { text: malformed }))
    expect(html).toContain('<h3 class="study-chat-heading">一级总结</h3>')
    expect(html).toContain('<h4 class="study-chat-heading">二级对比</h4>')
    expect(html).toContain('<h5 class="study-chat-heading">三级说明</h5>')
    expect(html).toContain('<pre class="study-chat-codeblock"><code>:a a :Class .</code></pre>')
    expect(renderToStaticMarkup(createElement(SafeMarkdownText, { text: '' }))).toContain(
      'class="study-chat-markdown"',
    )
  })
})
