import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test, type ElectronApplication } from '@playwright/test'
import { launchIsolatedDesktop } from './isolated-desktop'

test('W10-2 exports same-source Markdown report (.md) and rejects overwrite atomically', async () => {
  test.setTimeout(90_000)
  const workDir = await realpath(await mkdtemp(join(tmpdir(), 'ontolearn-w10-md-')))
  await mkdir(workDir, { recursive: true })
  const mdPath = join(workDir, 'study-report.md')
  const existingMdPath = join(workDir, 'already-exists.md')
  await writeFile(existingMdPath, 'DO_NOT_OVERWRITE', 'utf8')

  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  )
  for (const name of ['ELECTRON_RUN_AS_NODE', 'ELECTRON_RENDERER_URL', 'I04_TEST_FIXTURE']) {
    delete env[name]
  }
  env.ONTOLEARN_E2E_W4_PICKERS = JSON.stringify([
    { purpose: 'report-markdown', filePath: mdPath },
    { purpose: 'report-markdown', filePath: existingMdPath },
  ])

  const options = {
    ...(env.ONTOLEARN_PACKAGED_EXECUTABLE
      ? { executablePath: env.ONTOLEARN_PACKAGED_EXECUTABLE, args: [] as string[] }
      : { args: [resolve('apps/desktop')] }),
    cwd: resolve('apps/desktop'),
    env,
  }

  let app: ElectronApplication | undefined
  let userData: string | undefined
  try {
    app = await launchIsolatedDesktop(options)
    const page = await app.firstWindow()
    userData = await app.evaluate(({ app }) => app.getPath('userData'))
    await expect(page.getByTestId('learning-start-example')).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('learning-start-example').click()
    await expect(page.getByTestId('project-status-notice')).toContainText('项目已创建并打开', {
      timeout: 20_000,
    })

    await page.locator('a[href="#transfer-workspace"]').click()
    const transfer = page.locator('#transfer-workspace')
    await expect(transfer.getByTestId('transfer-export-markdown-report')).toBeVisible()

    await transfer.getByTestId('transfer-export-markdown-report').click()
    await expect(transfer.getByText('已发布 · 持久性已确认')).toBeVisible({ timeout: 15_000 })

    const exportedContent = await readFile(mdPath, 'utf8')
    expect(exportedContent).toContain('# ')
    expect(exportedContent).toContain('## 目标')
    expect(exportedContent).toContain('## 学习')
    expect(exportedContent).toContain('## 本体')
    expect(exportedContent).not.toContain('sk-')
    expect(exportedContent).not.toContain(workDir)

    await transfer.getByTestId('transfer-export-markdown-report').click()
    await expect(transfer.getByText('target-exists')).toBeVisible({ timeout: 15_000 })
    expect(await readFile(existingMdPath, 'utf8')).toBe('DO_NOT_OVERWRITE')
  } finally {
    await app?.close().catch(() => {})
    if (userData) await rm(userData, { recursive: true, force: true }).catch(() => {})
    await rm(workDir, { recursive: true, force: true }).catch(() => {})
  }
})
