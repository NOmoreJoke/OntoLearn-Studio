import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { launchIsolatedDesktop } from './isolated-desktop'

async function maybeShot(
  page: Page,
  name: string,
  options?: { keepScroll?: boolean },
): Promise<void> {
  const outDir = process.env.ONTOLEARN_W9_SCREENSHOT_DIR
  if (!outDir) return
  mkdirSync(outDir, { recursive: true })
  if (!options?.keepScroll) {
    await page.evaluate(() => window.scrollTo(0, 0))
  }
  await page.screenshot({ path: join(outDir, name), fullPage: false })
}

async function waitForMobileSidebarClosed(page: Page): Promise<void> {
  await expect(page.locator('aside.sidebar')).toHaveAttribute('data-mobile-open', 'false')
  await expect
    .poll(async () => Math.round((await page.locator('aside.sidebar').boundingBox())?.x ?? 0))
    .toBeLessThanOrEqual(-240)
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  await expect
    .poll(async () =>
      page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    )
    .toBe(true)
}

test('W9 learning experience: 4-stage portal, Lab 1-6 micro-labs, 04 primer/pill/rail synergy, Architect wizard, and 1440/390 responsive audit', async () => {
  test.setTimeout(240000)
  const env = { ...process.env }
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

    // 1. 4-stage Learning Portal (Map | Lab | Studio | Architect) + FourQuadrantsOverview + Single-track switch
    await page.getByTestId('nav-learning-center').click()
    await expect(page.getByTestId('learning-center')).toBeVisible()
    await expect(page.getByTestId('w9-stage-nav')).toBeVisible()
    await expect(page.getByTestId('four-quadrants-overview')).toBeVisible()
    await expect(page.getByTestId('learning-path-task')).toHaveCount(9)
    await expect(page.getByTestId('learning-start-retail')).toBeVisible()

    // Scenario switch on FourQuadrantsOverview
    await page.getByTestId('quadrant-scenario-equipment-alarm').click()
    await expect(page.getByTestId('quadrant-scenario-banner')).toContainText('智能工厂高危告警')
    await page.getByTestId('quadrant-scenario-retail-complaint').click()
    await expect(page.getByTestId('quadrant-scenario-banner')).toContainText('知味茶饮超时客诉')
    await assertNoHorizontalOverflow(page)
    await maybeShot(page, 'w9-1440-stage1-map.png')

    // Strict single-track switch to Lv.2 equipment
    await page.getByTestId('learning-track-equipment').click()
    await expect(page.getByTestId('w9-equipment-track-banner')).toBeVisible()
    await expect(page.getByTestId('w7-foundation-steps-panel')).toHaveCount(0)
    await page.getByTestId('learning-track-retail').click()
    await expect(page.getByTestId('w7-foundation-steps-panel')).toBeVisible()

    // 2. Lab 2 progress persistence across navigation + Lab 3 OWL FunctionalProperty OWA vs SHACL
    await page.getByTestId('w7-foundation-step-card').nth(1).click()
    await expect(page.getByTestId('foundation-sandbox-page')).toBeVisible()
    await page.getByTestId('sandbox-pick-M-018').click()
    await page.getByTestId('sandbox-add-triple').click()
    await expect(page.getByTestId('foundation-progress-pill')).toContainText('已练通 1 / 6 步')

    // Jump to Lab 3 (OWL 10-item micro-lab)
    await page.getByTestId('concept-lab-tab-lab-03-owl-semantics').click()
    await expect(page.getByTestId('owl-semantics-lab')).toBeVisible()
    await expect(page.getByTestId('lab-engine-boundary-banner')).toContainText(
      'RDFS 闭包 + 一阶段受控规则 + pySHACL',
    )

    // FunctionalProperty: POE strict gate before reveal, OWA emits owl:sameAs bridge without conflict, SHACL maxCount=1 keeps bridge AND triggers red conflict
    await page.getByTestId('owl-item-functional').click()
    await expect(page.getByTestId('owl-toggle-enable')).toBeDisabled()
    await expect(page.getByTestId('owl-explain-locked')).toBeVisible()
    await expect(page.getByTestId('owl-step-explain')).not.toContainText('同一人只是有两个别名')

    await page.getByTestId('owl-predict-option').nth(1).click()
    await page.getByTestId('owl-submit-prediction').click()
    await expect(page.getByTestId('owl-predict-verdict')).toContainText('预测准确')
    await expect(page.getByTestId('owl-toggle-enable')).toBeEnabled()

    await page.getByTestId('owl-toggle-enable').click()
    await expect(page.getByTestId('owl-explain-unlocked')).toContainText('同一人只是有两个别名')
    await expect(page.getByTestId('graph-sameas-bridge')).toHaveCount(1)
    await expect(page.getByTestId('graph-conflict-alert')).toHaveCount(0)
    await maybeShot(page, 'w9-1440-lab3-owl-sameas.png')

    await page.getByTestId('owl-toggle-shacl-max1').click()
    await expect(page.getByTestId('graph-sameas-bridge')).toHaveCount(1)
    await expect(page.getByTestId('graph-conflict-alert')).toContainText('CONFLICT_SHACL_MAX_COUNT')

    // 3. Lab 4 POE gate + Lab 5 parallel (single primary CTA + breaker) + Lab 6 aviation MC-001234 BLOCK
    await page.getByTestId('concept-lab-tab-lab-04-owa-shacl-drift').click()
    await expect(page.getByTestId('owa-shacl-drift-lab')).toBeVisible()
    await expect(page.getByTestId('lab4-toggle-shacl')).toBeDisabled()
    await expect(page.getByTestId('lab4-owa-locked')).toBeVisible()
    await page.getByTestId('lab4-predict-infer').click()
    await expect(page.getByTestId('lab4-owa-pass')).toBeVisible()
    await page.getByTestId('lab4-toggle-shacl').click()
    await expect(page.getByTestId('lab4-shacl-violation')).toBeVisible()
    await page.getByTestId('lab4-toggle-parallel-lab5').click()
    await expect(page.getByTestId('decision-loop-lab')).toBeVisible()
    await expect(page.getByTestId('lab-engine-boundary-banner')).toHaveCount(1)
    await expect(page.getByTestId('lab5-engine-boundary-banner')).toHaveCount(1)
    await expect(page.getByTestId('lab5-engine-boundary-banner')).toContainText('受控本地沙盘推演')
    await expect(page.getByTestId('lab5-submit-eb01')).toHaveClass(/sandbox-secondary-btn/)
    await page.getByTestId('lab5-cascade-depth-4').click()
    await expect(page.getByTestId('lab5-circuit-breaker-status')).toContainText(
      'CIRCUIT_BREAKER_TRIPPED',
    )
    await maybeShot(page, 'w9-1440-lab4-lab5.png')

    await page.getByTestId('concept-lab-tab-lab-06-agent-harness').click()
    await expect(page.getByTestId('agent-harness-lab')).toBeVisible()
    await expect(page.getByTestId('lab-engine-boundary-banner')).toContainText('四层护栏模拟')
    await expect(page.getByTestId('lab6-payload')).toContainText('MC-001234')
    await page.getByTestId('lab6-step-run').click()
    await expect(page.getByTestId('lab6-layer-results')).toBeVisible()
    await page.getByTestId('lab6-sample-aviation-skip').click()
    await expect(page.getByTestId('lab6-layer-results')).toContainText('BLOCK')

    // Navigate back to learning center and re-enter Lab 2 -> verify progress persisted
    await page.getByTestId('nav-learning-center').click()
    await page.getByTestId('w7-foundation-step-card').first().click()
    await expect(page.getByTestId('foundation-progress-pill')).toContainText('已练通 1 / 6 步')

    // 4. Stage 4 Architect: 3-step QuadrantSelectorWizard & 39-term CrossParadigmGlossary
    await page.getByTestId('nav-learning-center').click()
    await page.getByTestId('w9-stage-architect').click()
    await expect(page.getByTestId('quadrant-selector-wizard')).toBeVisible()
    await page.getByTestId('wizard-step1-dynamic').click()
    await page.getByTestId('wizard-step2-agent').click()
    await expect(page.getByTestId('wizard-recommendation')).toContainText('Agent 约束本体')

    await expect(page.getByTestId('w9-glossary-count')).toContainText('39 词完整术语库')
    await page.getByTestId('glossary-mode-translator').click()
    await expect(page.getByTestId('w9-translator-table')).toBeVisible()
    await expect(page.getByTestId('w9-translator-table')).toContainText('owl:ObjectProperty')
    await maybeShot(page, 'w9-1440-architect.png')

    // 5. Real Equipment Case -> 04 Quality & Derivation synergy (StageQuadrantPill, TaskPrimerCard, Agent Harness bar, rail toggle text)
    await page.getByTestId('w9-stage-map').click()
    await page.getByTestId('learning-start-example').click()
    await expect(page.getByTestId('mentor-panel')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('mentor-panel-toggle')).toHaveText('收起右侧栏')

    await page.getByTestId('nav-step-04').click()
    await expect(page.getByTestId('stage-quadrant-pill')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('stage-quadrant-pill')).toContainText('04 质量与推导')
    await expect(page.getByTestId('task-primer-card')).toBeVisible()

    // Expand primer card -> verify reading-opened gate, then open & verify non-spoilered Q1/Q2 -> answer Q1
    await page.getByTestId('task-primer-toggle').click()
    await expect(page.getByTestId('task-primer-reading-owa-cwa-and-tbox-abox')).toBeVisible()
    await expect(page.getByTestId('task-primer-locked-owa-cwa-and-tbox-abox')).toBeVisible()
    await page.getByTestId('task-primer-open-owa-cwa-and-tbox-abox').click()
    await expect(page.getByTestId('task-primer-card')).toContainText('已读 1 / 1 份概念材料', {
      timeout: 30000,
    })
    await expect(page.getByTestId('task-primer-outcome-owa-cwa-and-tbox-abox-0')).toHaveCount(0)
    await expect(page.getByTestId('task-primer-outcome-owa-cwa-and-tbox-abox-1')).toHaveCount(0)
    await expect(page.getByTestId('task-primer-card')).not.toContainText(
      'RDFS 推导在开放世界下不因漏填报错',
    )
    await page.getByTestId('task-primer-option-owa-cwa-and-tbox-abox-0-b').click()
    await expect(page.getByTestId('task-primer-outcome-owa-cwa-and-tbox-abox-0')).toContainText(
      '回答正确。',
      { timeout: 30000 },
    )

    // Switch right rail to AI 助手 -> verify Agent Harness guardrail bar, then collapse rail -> verify 展开右侧栏
    await page.getByTestId('rail-tab-agent').click()
    await page.getByTestId('legacy-agent-panel-summary').click()
    await expect(page.getByTestId('agent-harness-rail-bar')).toBeVisible()
    await maybeShot(page, 'w9-1440-studio-04.png')

    await page.getByTestId('mentor-panel-toggle').click()
    await expect(page.getByTestId('mentor-panel-toggle')).toHaveText('展开右侧栏')

    // 6. Mobile 390x844 responsive check across 04 Studio, Lab 3, and Architect portal
    await application.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setSize(390, 844)
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await waitForMobileSidebarClosed(page)
    await assertNoHorizontalOverflow(page)
    await maybeShot(page, 'w9-390-studio-04.png')

    await page.getByTestId('mobile-nav-toggle').first().click()
    await page.getByTestId('nav-step-00').click()
    await expect(page.getByTestId('foundation-sandbox-page')).toBeVisible()
    for (const labTab of [
      'concept-lab-tab-lab-03-owl-semantics',
      'concept-lab-tab-lab-04-owa-shacl-drift',
      'concept-lab-tab-lab-05-decision-loop',
      'concept-lab-tab-lab-06-agent-harness',
    ] as const) {
      await page.getByTestId(labTab).click()
      await waitForMobileSidebarClosed(page)
      await assertNoHorizontalOverflow(page)
      if (labTab === 'concept-lab-tab-lab-03-owl-semantics') {
        await maybeShot(page, 'w9-390-lab3.png')
      }
    }

    await page.getByTestId('mobile-nav-toggle').first().click()
    await page.getByTestId('nav-learning-center').click()
    await expect(page.getByTestId('learning-center')).toBeVisible()
    await waitForMobileSidebarClosed(page)
    await assertNoHorizontalOverflow(page)
    await page.getByTestId('w9-stage-map').click()
    await assertNoHorizontalOverflow(page)
    await page.getByTestId('w9-stage-studio').click()
    await assertNoHorizontalOverflow(page)
    await page.getByTestId('w9-stage-architect').click()
    await assertNoHorizontalOverflow(page)
    await maybeShot(page, 'w9-390-architect.png')
  } finally {
    await application.close()
  }
})
