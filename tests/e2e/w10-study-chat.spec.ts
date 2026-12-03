import http from 'node:http'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchIsolatedDesktop } from './isolated-desktop'

test('W10 study chat: strict UI isolation, DeepSeek platform guide, loading/cancel/clear, honest evidence, and 3-viewport zero overflow', async () => {
  test.skip(
    Boolean(process.env.ONTOLEARN_PACKAGED_EXECUTABLE),
    'Packaged build locks endpoint to https://api.deepseek.com and intentionally ignores loopback test override.',
  )
  test.setTimeout(180000)

  const receivedPayloads: Array<{ authorization?: string; body: Record<string, unknown> }> = []
  let failNextWith401 = false
  let delayNextMs = 0

  const mockServer = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk) => chunks.push(chunk as Buffer))
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
      receivedPayloads.push({
        authorization:
          typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
        body,
      })

      const delay = delayNextMs
      delayNextMs = 0

      const respond = () => {
        if (res.destroyed || req.aborted) return
        if (failNextWith401) {
          failNextWith401 = false
          res.writeHead(401, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: { message: 'invalid api key' } }))
          return
        }

        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            model: body.model,
            choices: [
              {
                message: {
                  content:
                    Array.isArray(body.tools) && body.tools.length > 0
                      ? '## 检索结论\n\n已联网检索：**OWL 函数性**在开放世界下推 `owl:sameAs`，不直接报错；需用 **SHACL** `maxCount=1` 拦截。\n\n[W3C OWL 2](https://www.w3.org/TR/owl2-primer/) · [不安全明文](http://insecure.example.com/x)'
                      : '在纯对话模式下为您通俗解答：三元组就是“主语 - 谓语 - 宾语”。',
                  citations:
                    Array.isArray(body.tools) && body.tools.length > 0
                      ? [
                          {
                            title: 'W3C OWL 2 Primer',
                            url: 'https://www.w3.org/TR/owl2-primer/',
                          },
                          {
                            title: 'Blocked Local Link',
                            url: 'file:///etc/passwd',
                          },
                        ]
                      : [],
                },
              },
            ],
            usage: { prompt_tokens: 50, completion_tokens: 100, total_tokens: 150 },
          }),
        )
      }

      if (delay > 0) {
        setTimeout(respond, delay)
      } else {
        respond()
      }
    })
  })

  await new Promise<void>((resolveListen) => {
    mockServer.listen(0, '127.0.0.1', () => resolveListen())
  })
  const port = (mockServer.address() as { port: number }).port

  const env: Record<string, string | undefined> = {
    ...process.env,
    ONTOLEARN_STUDY_CHAT_TEST_ENDPOINT: `http://127.0.0.1:${port}/chat/completions`,
  }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.I04_TEST_FIXTURE

  const application = await launchIsolatedDesktop({
    args: [resolve('apps/desktop')],
    cwd: resolve('apps/desktop'),
    env,
  })

  try {
    const page = await application.firstWindow()
    await application.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setSize(1440, 900)
    })
    await page.setViewportSize({ width: 1440, height: 900 })

    // 1. Offline mode ready without any API key, and legacy Agent panel stays collapsed by default
    await expect(page.getByTestId('project-library')).toBeVisible()
    await page.getByTestId('learning-start-example').click()
    await expect(page.getByTestId('project-status-notice')).toContainText('项目已创建并打开')

    await page.getByTestId('rail-tab-agent').click()
    await expect(page.getByTestId('study-chat-panel')).toBeVisible()
    await expect(page.getByTestId('study-chat-offline-card')).toBeVisible()
    await expect(page.getByTestId('legacy-agent-panel-disclosure')).toHaveJSProperty('open', false)
    await expect(page.getByTestId('agent-panel')).toBeHidden()
    await expect(page.getByTestId('study-chat-boundary-strip')).toContainText(
      '仅做协同学习答疑与联网查询 · 零本地项目读写',
    )

    // 2. Settings: DeepSeek platform guide link visible + legacy ModelPanel collapsed by default
    await page.getByTestId('study-chat-open-settings').click()
    await expect(page.locator('#model-settings')).toBeVisible()
    await expect(page.getByTestId('deepseek-config-card')).toBeVisible()
    await expect(page.getByTestId('deepseek-platform-link')).toBeVisible()
    await expect(page.getByTestId('legacy-model-panel-disclosure')).toHaveJSProperty('open', false)
    await expect(page.getByTestId('agent-model-panel')).toBeHidden()

    await page.getByTestId('deepseek-api-key-input').fill('sk-e2e-deepseek-test-token')
    await page.getByTestId('deepseek-save-test-btn').click()
    await expect(page.getByTestId('deepseek-test-status')).toContainText('连通测试通过')
    expect(receivedPayloads[0]?.authorization).toBe('Bearer sk-e2e-deepseek-test-token')
    expect(receivedPayloads[0]?.body.tools).toBeUndefined()

    // 3. Return to workspace: webSearch defaults to false, publicTopic defaults to false
    await page.getByRole('button', { name: '返回当前工作台' }).click()
    await expect(page.getByTestId('study-chat-input')).toBeVisible()
    await expect(page.getByTestId('study-chat-web-toggle')).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByTestId('study-chat-topic-toggle')).not.toBeChecked()

    await page.getByTestId('study-chat-input').fill('什么是三元组？')
    await page.getByTestId('study-chat-send-btn').click()

    await expect(page.getByTestId('study-chat-msg-assistant').first()).toContainText(
      '三元组就是“主语 - 谓语 - 宾语”',
    )
    await expect(page.getByTestId('study-chat-usage-line').first()).toContainText('纯对话')
    const pureReq = receivedPayloads.at(-1)!
    expect(pureReq.body.tools).toBeUndefined()
    expect(JSON.stringify(pureReq.body)).not.toContain('当前公开学习主题')

    // 4. Enable web search + opt-in public topic -> verify Loading indicator, deepseek_web_search, citations, safe link gating
    await page.getByTestId('study-chat-web-toggle').click()
    await expect(page.getByTestId('study-chat-web-toggle')).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('study-chat-topic-toggle').check()

    delayNextMs = 350
    await page.getByTestId('study-chat-input').fill('为什么 OWL 函数性不直接报错？')
    await page.getByTestId('study-chat-send-btn').click()

    await expect(page.getByTestId('study-chat-pending-user')).toContainText(
      '为什么 OWL 函数性不直接报错？',
    )
    await expect(page.getByTestId('study-chat-loading')).toContainText(
      'DeepSeek 正在联网检索并整理…',
    )

    await expect(page.getByTestId('study-chat-msg-assistant').nth(1)).toContainText('SHACL')
    await expect(page.getByTestId('study-chat-citations')).toContainText('联网参考来源 (1)')
    await expect(page.getByTestId('study-chat-usage-line').nth(1)).toContainText(
      'deepseek-flash · 已联网检索',
    )
    await expect(page.getByTestId('study-chat-usage-line').nth(1)).toContainText('150 tokens')
    // Only https:// link renders as inline link button; http:// stays plain text
    await expect(
      page.getByTestId('study-chat-msg-assistant').nth(1).locator('button.study-chat-inline-link'),
    ).toHaveCount(1)

    const webReq = receivedPayloads.at(-1)!
    expect(webReq.body.model).toBe('deepseek-flash')
    expect(webReq.body.tools).toEqual([
      { type: 'deepseek_web_search', name: 'deepseek_web_search' },
    ])
    const systemMsg = (webReq.body.messages as Array<{ role: string; content: string }>)[0]!
    expect(systemMsg.content).toContain('当前公开学习主题：')

    // 5. Stop / Cancel in-flight request -> keeps user draft and shows CANCELLED hint
    delayNextMs = 2500
    await page.getByTestId('study-chat-input').fill('中断我的当前请求')
    await page.getByTestId('study-chat-send-btn').click()
    await expect(page.getByTestId('study-chat-cancel-btn')).toBeVisible()
    await page.getByTestId('study-chat-cancel-btn').click()
    await expect(page.getByTestId('study-chat-error')).toContainText('已停止本次回答')
    await expect(page.getByTestId('study-chat-input')).toHaveValue('中断我的当前请求')

    // 6. Simulate 401 failure -> input retained + error shown without corrupting config test status
    failNextWith401 = true
    await page.getByTestId('study-chat-input').fill('保留我的未发内容')
    await page.getByTestId('study-chat-send-btn').click()
    await expect(page.getByTestId('study-chat-error')).toContainText('401/403')
    await expect(page.getByTestId('study-chat-input')).toHaveValue('保留我的未发内容')

    // 7. Clear conversation messages
    await page.getByTestId('study-chat-clear-btn').click()
    await expect(page.getByTestId('study-chat-msg-assistant')).toHaveCount(0)

    // 8. Multi-viewport checks (1100x720 + 390x844) on StudyChatPanel & DeepSeekConfigCard
    for (const [width, height] of [
      [1100, 720],
      [390, 844],
    ] as const) {
      await application.evaluate(
        ({ BrowserWindow }, size) => {
          BrowserWindow.getAllWindows()[0].setSize(size[0], size[1])
        },
        [width, height],
      )
      await page.setViewportSize({ width, height })
      await expect
        .poll(() =>
          page
            .getByTestId('study-chat-panel')
            .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        )
        .toBe(true)
    }

    // Navigate to settings at 1440x900 -> check chat 401 did NOT alter "连通测试通过", check 390x844 overflow, then clear key
    await application.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setSize(1440, 900)
    })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('link', { name: '模型设置', exact: true }).click()
    await expect(page.getByTestId('deepseek-config-card')).toBeVisible()
    await expect(page.getByTestId('deepseek-test-status')).toContainText('连通测试通过')

    for (const [width, height] of [
      [1100, 720],
      [390, 844],
    ] as const) {
      await application.evaluate(
        ({ BrowserWindow }, size) => {
          BrowserWindow.getAllWindows()[0].setSize(size[0], size[1])
        },
        [width, height],
      )
      await page.setViewportSize({ width, height })
      await expect
        .poll(() =>
          page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
        )
        .toBe(true)
      await expect
        .poll(() =>
          page
            .getByTestId('deepseek-config-card')
            .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        )
        .toBe(true)
    }

    await application.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setSize(1440, 900)
    })
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByTestId('deepseek-clear-key-btn').click()
    await expect(page.getByTestId('deepseek-test-status')).toContainText('尚未配置 API Key')
    await page.getByRole('button', { name: '返回当前工作台' }).click()
    await expect(page.getByTestId('study-chat-offline-card')).toBeVisible()
  } finally {
    await application.close()
    await new Promise<void>((resolveClose) => mockServer.close(() => resolveClose()))
  }
})
