import http from 'node:http'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchIsolatedDesktop } from './isolated-desktop'

test('W10 study chat: offline ready -> DeepSeek single card -> pure chat -> web_search with citations & topic hint -> error retention -> clearKey + responsive', async () => {
  test.setTimeout(180000)

  const receivedPayloads: Array<{ authorization?: string; body: Record<string, unknown> }> = []
  let failNextWith401 = false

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
                    ? '已联网检索：**OWL 函数性**在开放世界下推 `owl:sameAs`，不直接报错；需用 **SHACL** `maxCount=1` 拦截。'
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
    ...(process.env.ONTOLEARN_PACKAGED_EXECUTABLE
      ? { executablePath: process.env.ONTOLEARN_PACKAGED_EXECUTABLE, args: [] }
      : { args: [resolve('apps/desktop')] }),
    cwd: resolve('apps/desktop'),
    env,
  })

  try {
    const page = await application.firstWindow()
    await application.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setSize(1440, 900)
    })
    await page.setViewportSize({ width: 1440, height: 900 })

    // 1. Offline mode ready without any API key
    await expect(page.getByTestId('project-library')).toBeVisible()
    await page.getByTestId('learning-start-example').click()
    await expect(page.getByTestId('project-status-notice')).toContainText('项目已创建并打开')

    await page.getByTestId('rail-tab-agent').click()
    await expect(page.getByTestId('study-chat-panel')).toBeVisible()
    await expect(page.getByTestId('study-chat-offline-card')).toBeVisible()
    await expect(page.getByTestId('study-chat-boundary-strip')).toContainText(
      '仅做协同学习答疑与联网查询 · 零本地项目读写',
    )

    // 2. Navigate to settings -> save DeepSeek key & test connection
    await page.getByTestId('study-chat-open-settings').click()
    await expect(page.locator('#model-settings')).toBeVisible()
    await expect(page.getByTestId('deepseek-config-card')).toBeVisible()
    await page.getByTestId('deepseek-api-key-input').fill('sk-e2e-deepseek-test-token')
    await page.getByTestId('deepseek-save-test-btn').click()
    await expect(page.getByTestId('deepseek-test-status')).toContainText('连通测试通过')
    expect(receivedPayloads[0]?.authorization).toBe('Bearer sk-e2e-deepseek-test-token')
    expect(receivedPayloads[0]?.body.tools).toBeUndefined()

    // 3. Return to workspace and verify pure chat (webSearch toggled off)
    await page.getByRole('button', { name: '返回当前工作台' }).click()
    await expect(page.getByTestId('study-chat-input')).toBeVisible()
    await expect(page.getByTestId('study-chat-topic-toggle')).not.toBeChecked()

    await page.getByTestId('study-chat-web-toggle').click()
    await expect(page.getByTestId('study-chat-web-toggle')).toHaveAttribute('aria-pressed', 'false')
    await page.getByTestId('study-chat-input').fill('什么是三元组？')
    await page.getByTestId('study-chat-send-btn').click()

    await expect(page.getByTestId('study-chat-msg-assistant').first()).toContainText(
      '三元组就是“主语 - 谓语 - 宾语”',
    )
    const pureReq = receivedPayloads.at(-1)!
    expect(pureReq.body.tools).toBeUndefined()
    expect(JSON.stringify(pureReq.body)).not.toContain('当前公开学习主题')

    // 4. Enable web search + opt-in public topic hint -> verify deepseek_web_search + citations + usage
    await page.getByTestId('study-chat-web-toggle').click()
    await expect(page.getByTestId('study-chat-web-toggle')).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('study-chat-topic-toggle').check()
    await page.getByTestId('study-chat-input').fill('为什么 OWL 函数性不直接报错？')
    await page.getByTestId('study-chat-send-btn').click()

    await expect(page.getByTestId('study-chat-msg-assistant').nth(1)).toContainText('SHACL')
    await expect(page.getByTestId('study-chat-citations')).toContainText('联网参考来源 (1)')
    await expect(page.getByTestId('study-chat-usage-line').nth(1)).toContainText(
      'deepseek-flash · 已联网',
    )
    await expect(page.getByTestId('study-chat-usage-line').nth(1)).toContainText('150 tokens')

    const webReq = receivedPayloads.at(-1)!
    expect(webReq.body.model).toBe('deepseek-flash')
    expect(webReq.body.tools).toEqual([
      { type: 'deepseek_web_search', name: 'deepseek_web_search' },
    ])
    const systemMsg = (webReq.body.messages as Array<{ role: string; content: string }>)[0]!
    expect(systemMsg.content).toContain('当前公开学习主题：')

    // 5. Simulate 401 failure -> input retained + error shown without breaking local workspace
    failNextWith401 = true
    await page.getByTestId('study-chat-input').fill('保留我的未发内容')
    await page.getByTestId('study-chat-send-btn').click()
    await expect(page.getByTestId('study-chat-error')).toContainText('401/403')
    await expect(page.getByTestId('study-chat-input')).toHaveValue('保留我的未发内容')

    // 6. Responsive 390px check: StudyChatPanel & DeepSeekConfigCard fit without horizontal overflow
    await application.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setSize(390, 844)
    })
    await page.setViewportSize({ width: 390, height: 844 })
    const chatBox390 = await page.getByTestId('study-chat-panel').boundingBox()
    expect(chatBox390).not.toBeNull()
    expect(chatBox390!.width).toBeLessThanOrEqual(390)
    await expect
      .poll(() =>
        page.getByTestId('study-chat-panel').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      )
      .toBe(true)

    // 7. Navigate to settings, verify DeepSeekConfigCard has zero overflow at 390px, then clear Key
    await application.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setSize(1440, 900)
    })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('link', { name: '模型设置', exact: true }).click()
    await expect(page.getByTestId('deepseek-config-card')).toBeVisible()

    await application.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setSize(390, 844)
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await expect
      .poll(() =>
        page
          .getByTestId('deepseek-config-card')
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      )
      .toBe(true)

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
