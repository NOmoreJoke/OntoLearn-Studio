import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { launchIsolatedDesktop } from './isolated-desktop'

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'test-results', 'v3-screenshots')

async function saveShot(page: Page, filename: string): Promise<void> {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage: false })
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )
  expect(overflow).toBeLessThanOrEqual(2)
}

test('V3 first-principles studio: Tea Bootcamp, Jinshiyuan 6-table exam, Free CSV export & responsive audit', async () => {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const application = await launchIsolatedDesktop({
    args: [path.resolve('apps/desktop')],
    cwd: path.resolve('apps/desktop'),
    env,
  })

  try {
    const page = await application.firstWindow()
    await application.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(1440, 900)
    })
    await page.setViewportSize({ width: 1440, height: 900 })

    // Security boundary check: Electron WebPreferences & preload isolation
    const preferences = await application.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.webContents.getLastWebPreferences(),
    )
    expect(preferences.contextIsolation).toBe(true)
    expect(preferences.sandbox).toBe(true)
    expect(preferences.nodeIntegration).toBe(false)
    const securityBoundary = await page.evaluate(() => ({
      hasRequire: typeof (globalThis as Record<string, unknown>).require !== 'undefined',
      hasOntoLearnBridge:
        typeof (window as unknown as { ontolearn?: unknown }).ontolearn === 'object',
    }))
    expect(securityBoundary.hasRequire).toBe(false)
    expect(securityBoundary.hasOntoLearnBridge).toBe(true)

    await expect(page.getByTestId('v3-studio-app')).toBeVisible()
    await assertNoHorizontalOverflow(page)

    // === TRACK 1: 知味茶饮训练营 ===
    // Stage 1: Break PK collision -> restore -> split Staff from stores_staff -> managedBy Link
    await page.getByTestId('stage1-break-pk-btn').click()
    await expect(page.getByTestId('stage1-collision-alert')).toContainText('王敏')
    await page.getByTestId('stage1-restore-pk-btn').click()
    await expect(page.getByTestId('stage1-collision-alert')).toHaveCount(0)

    await page.getByTestId('csv-tab-stores_staff').click()
    await page.getByTestId('stage1-split-class-select').selectOption('Staff')
    await page.getByTestId('stage1-split-mapping-btn').click()
    await page.getByTestId('col-header-manager_id').click()
    await page.getByTestId('stage1-set-pk-btn').click()
    await page.getByTestId('col-header-manager_name').click()
    await page.getByTestId('stage1-dataprop-name').fill('managerName')
    await page.getByTestId('stage1-add-dataprop-btn').click()

    await page.getByTestId('mapping-tab-map-store').click()
    await page.getByTestId('col-header-manager_id').click()
    await page.getByTestId('stage1-link-target-select').selectOption('Staff')
    await page.getByTestId('stage1-link-prop-id').fill('managedBy')
    await page.getByTestId('stage1-upgrade-link-btn').click()
    await saveShot(page, 'v3-1440-stage1-tea.png')

    // Stage 2: 32-row dirty data, OWA proof chain, SHACL violations, Schema drift simulation + repair
    await page.getByTestId('stage1-next-btn').click()
    await expect(page.getByTestId('stage-2-rules-shacl')).toBeVisible()
    await page.getByTestId('stage2-toggle-stress-btn').click()
    await expect(page.getByTestId('stage2-proof-list')).toContainText('ChurnRiskMember')
    await expect(page.getByTestId('stage2-violation-list')).toContainText('SO-107')
    await page.getByTestId('stage2-toggle-drift-btn').click()
    await expect(page.getByTestId('stage2-drift-alert')).toContainText('store_id')
    await page.getByTestId('stage2-fix-drift-btn').click()
    await expect(page.getByTestId('stage2-drift-alert')).toHaveCount(0)
    await page.getByTestId('stage2-toggle-drift-btn').click()
    await saveShot(page, 'v3-1440-stage2-shacl.png')

    // Stage 3: Read-only SPARQL + Asserted vs With-Inferred + INSERT mutation guard
    await page.getByTestId('stage2-next-btn').click()
    await expect(page.getByTestId('stage-3-sparql')).toBeVisible()
    await page.getByTestId('sparql-question-Q-TEA-01').click()
    await expect(page.getByTestId('stage3-result-table')).toBeVisible()
    await page.getByTestId('stage3-scope-toggle-btn').click()
    await page.getByTestId('stage3-scope-toggle-btn').click()
    await page
      .getByTestId('stage3-sparql-editor')
      .fill('PREFIX tea: <urn:ontolearn:v3:tea#> INSERT DATA { tea:x tea:y tea:z }')
    await page.getByTestId('stage3-run-sparql-btn').click()
    await expect(page.getByTestId('stage3-query-error')).toContainText('写操作拦截')
    await page.getByTestId('sparql-question-Q-TEA-02').click()
    await expect(page.getByTestId('stage3-result-table')).toBeVisible()
    await saveShot(page, 'v3-1440-stage3-sparql.png')

    // Stage 4: Action & Scenario Option A vs B comparison + Writeback ledger
    await page.getByTestId('stage3-next-btn').click()
    await expect(page.getByTestId('stage-4-action')).toBeVisible()
    await expect(page.getByTestId('stage4-osdk-preview')).toContainText('Action')
    await page.getByTestId('stage4-select-option-b').click()
    await page.getByTestId('stage4-commit-writeback-btn').click()
    await expect(page.getByTestId('stage4-writeback-ledger')).toBeVisible()

    // Stage 5: 4-Layer Agent Harness & 4/4 Tea Bootcamp Rubric pass
    await page.getByTestId('stage4-next-btn').click()
    await expect(page.getByTestId('stage-5-harness')).toBeVisible()
    await expect(page.getByTestId('v3-rubric-summary')).toContainText('达标 4/4 (全部通过)')
    await page.getByTestId('proposal-preset-P-TEA-1').click()
    await expect(page.getByTestId('stage5-trace-result')).toContainText('[ALLOW]')
    await page.getByTestId('proposal-preset-P-TEA-3').click()
    await expect(page.getByTestId('stage5-trace-result')).toContainText('[BLOCK]')
    await saveShot(page, 'v3-1440-stage5-harness.png')

    // === TRACK 2: 今世缘 6 表毕业考核（无捷径，真实解剖达成 4/4）===
    await page.getByTestId('track-jinshiyuan-exam').click()
    await expect(page.getByTestId('v3-rubric-summary')).toContainText('进行中')

    // Wire fact_bottle_scan -> BottleUnit (scansBottle) & Dealer (scanAtDealer)
    await page.getByTestId('csv-tab-fact_bottle_scan').click()
    await page.getByTestId('col-header-bottle_code').click()
    await page.getByTestId('stage1-link-target-select').selectOption('BottleUnit')
    await page.getByTestId('stage1-link-prop-id').fill('scansBottle')
    await page.getByTestId('stage1-upgrade-link-btn').click()

    await page.getByTestId('col-header-dealer_code').click()
    await page.getByTestId('stage1-link-target-select').selectOption('Dealer')
    await page.getByTestId('stage1-link-prop-id').fill('scanAtDealer')
    await page.getByTestId('stage1-upgrade-link-btn').click()

    // Bind act_risk_case -> RiskCase (PK: case_id, props + links)
    await page.getByTestId('csv-tab-act_risk_case').click()
    await page.getByTestId('stage1-table-class-select').selectOption('RiskCase')
    await page.getByTestId('col-header-case_id').click()
    await page.getByTestId('stage1-set-pk-btn').click()
    await page.getByTestId('col-header-case_status').click()
    await page.getByTestId('stage1-dataprop-name').fill('caseStatus')
    await page.getByTestId('stage1-add-dataprop-btn').click()
    await page.getByTestId('col-header-clawback_points').click()
    await page.getByTestId('stage1-dataprop-name').fill('clawbackPoints')
    await page.getByTestId('stage1-add-dataprop-btn').click()
    await page.getByTestId('col-header-member_id').click()
    await page.getByTestId('stage1-link-target-select').selectOption('Member')
    await page.getByTestId('stage1-link-prop-id').fill('caseForMember')
    await page.getByTestId('stage1-upgrade-link-btn').click()
    await page.getByTestId('col-header-dealer_code').click()
    await page.getByTestId('stage1-link-target-select').selectOption('Dealer')
    await page.getByTestId('stage1-link-prop-id').fill('caseForDealer')
    await page.getByTestId('stage1-upgrade-link-btn').click()

    await expect(page.getByTestId('v3-rubric-summary')).toContainText('达标 4/4 (全部通过)')
    await saveShot(page, 'v3-1440-jinshiyuan-pass.png')

    // === TRACK 3: Free CSV Import & 5-Artifact Bundle Export ===
    await page.getByTestId('v3-import-csv-btn').click()
    await expect(page.getByTestId('v3-csv-import-modal')).toBeVisible()
    await page.getByTestId('csv-import-confirm-btn').click()
    await expect(page.getByTestId('csv-tab-custom_business_table')).toBeVisible()

    await page.getByTestId('v3-export-bundle-btn').click()
    await expect(page.getByTestId('v3-export-bundle-modal')).toBeVisible()
    for (const tabId of [
      'export-tab-owl',
      'export-tab-shacl',
      'export-tab-sparql',
      'export-tab-osdk',
      'export-tab-harness',
    ] as const) {
      await page.getByTestId(tabId).click()
      const text = await page.getByTestId('export-code-preview').textContent()
      expect((text ?? '').trim().length).toBeGreaterThan(20)
    }
    await page
      .getByTestId('v3-export-bundle-modal')
      .getByRole('button', { name: '关闭' })
      .first()
      .click()

    // === RESPONSIVE 390x844 CHECK + REFERENCE DRAWER ===
    await application.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(390, 844)
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await assertNoHorizontalOverflow(page)
    await saveShot(page, 'v3-390-mobile.png')

    await page.getByTestId('v3-toggle-reference-btn').click()
    await expect(page.getByTestId('v3-reference-rail')).toBeVisible()
    await saveShot(page, 'v3-390-drawer.png')
    await page.getByTestId('v3-rail-close-btn').click()
    await expect(page.getByTestId('v3-reference-rail')).toBeHidden()
    await assertNoHorizontalOverflow(page)
  } finally {
    await application.close()
  }
})
