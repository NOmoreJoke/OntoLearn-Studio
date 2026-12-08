import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { launchIsolatedDesktop } from './isolated-desktop'

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'test-results', 'v3-screenshots')

const FORBIDDEN_UI_SUBSTRINGS = [
  '左侧：',
  '右侧：',
  'Stage 1',
  'Stage 2',
  'Stage 3',
  'Stage 4',
  'Stage 5',
  'Break',
  'Build',
  'Prove',
  'isExam',
  'evaluateJinshiyuanRubric',
  'evaluateTeaCheck',
  'identityCollisions',
  'primaryKeyColumn',
  'uriTemplate',
  '390px',
  '1440px',
  '视口',
  '内滚动',
  '单列',
  '双视角',
  '规范码',
  'RDFLib',
  'pySHACL',
  '待开发',
  '待实现',
  'TBox',
  'ABox',
  '⊑',
  '水合',
  '坍缩',
  '悬空外键',
  'FORBIDDEN_OPERATION',
  'AUTO_EXECUTED',
  'BLOCKED_PRECONDITION',
  'PENDING_APPROVAL',
  'MUST_NOT',
]

const FORBIDDEN_UI_ASCII_CI = [
  'stage 1',
  'stage 2',
  'stage 3',
  'stage 4',
  'stage 5',
  'isexam',
  'evaluatejinshiyuanrubric',
  'evaluateteacheck',
  'identitycollisions',
  'primarykeycolumn',
  'uritemplate',
  '390px',
  '1440px',
  'rdflib',
  'pyshacl',
  'tbox',
  'abox',
  'forbidden_operation',
  'auto_executed',
  'blocked_precondition',
  'pending_approval',
  'must_not',
]

async function saveShot(page: Page, filename: string): Promise<void> {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage: false })
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )
  expect(overflow).toBeLessThanOrEqual(2)
}

async function assertSinglePrimaryCta(page: Page, screenLabel: string): Promise<void> {
  const visibleCount = await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll('.v3-btn-primary'))
    return buttons.filter((el) => {
      const htmlEl = el as HTMLElement
      const style = window.getComputedStyle(htmlEl)
      if (style.display === 'none' || style.visibility === 'hidden') return false
      const rect = htmlEl.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 && htmlEl.offsetParent !== null
    }).length
  })
  expect(visibleCount, `Screen ${screenLabel} must have exactly 1 visible .v3-btn-primary`).toBe(1)
}

async function assertNoForbiddenJargon(page: Page, screenLabel: string): Promise<void> {
  const bodyText = await page.evaluate(() => document.body.innerText)
  for (const term of FORBIDDEN_UI_SUBSTRINGS) {
    expect(bodyText, `Screen ${screenLabel} leaked forbidden term "${term}"`).not.toContain(term)
  }
  const lower = bodyText.toLowerCase()
  for (const term of FORBIDDEN_UI_ASCII_CI) {
    expect(lower, `Screen ${screenLabel} leaked forbidden CI term "${term}"`).not.toContain(term)
  }
}

test('V3 first-principles studio: all 10 Round-2 screens, edge cases & responsive audit', async () => {
  test.setTimeout(90_000)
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

    // 1. Electron WebPreferences security boundary & preload isolation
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

    const healthTitle = (await page.getByTestId('v3-health-badge').getAttribute('title')) ?? ''
    expect(healthTitle).not.toContain('RDFLib')
    expect(healthTitle).not.toContain('pySHACL')

    // 2. 00A Onboarding Guide -> assert zero jargon -> enter 01A
    await expect(page.getByTestId('v3-onboarding-guide')).toBeVisible()
    await assertSinglePrimaryCta(page, '00A')
    await assertNoForbiddenJargon(page, '00A')
    await saveShot(page, 'v3-1440-00a.png')
    await page.getByTestId('v3-start-tea-btn').click()

    // 3. 01A Stage 1: Wang Min PK collision -> restore -> split Staff -> managedBy -> Turtle error + round-trip
    await expect(page.getByTestId('stage-1-anatomy')).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertSinglePrimaryCta(page, '01A')
    await assertNoForbiddenJargon(page, '01A')

    await page.getByTestId('stage1-break-pk-btn').click()
    await expect(page.getByTestId('stage1-collision-alert')).toContainText('王敏')
    await expect(page.getByTestId('stage1-collision-alert')).toContainText('M-018')
    await expect(page.getByTestId('stage1-collision-alert')).toContainText('M-209')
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

    // Turtle syntax error banner + valid round-trip
    await page.getByTestId('stage1-archive-toggle').click()
    const validTurtle = await page.getByTestId('stage1-ttl-editor').inputValue()
    await page
      .getByTestId('stage1-ttl-editor')
      .fill('@prefix tea: <urn:ontolearn:v3:tea#> .\ntea:BrokenClass a owl:Class ;;;')
    await page.getByTestId('stage1-apply-ttl-btn').click()
    await expect(page.getByTestId('stage1-ttl-feedback')).toContainText('语法错误')
    await page.getByTestId('stage1-ttl-editor').fill(validTurtle)
    await page.getByTestId('stage1-apply-ttl-btn').click()
    await expect(page.getByTestId('stage1-ttl-feedback')).toContainText('已同步')

    // Inject an unapplied local Turtle draft, then test cross-track isolation later
    await page.getByTestId('stage1-ttl-editor').fill('# STALE_UNAPPLIED_TEA_DRAFT')
    await page.getByTestId('stage1-archive-toggle').click()
    await assertNoForbiddenJargon(page, '01A-post')
    await saveShot(page, 'v3-1440-01a.png')

    // 4. 01B Stage 2: 32-row stress -> violations & VIP tags -> schema drift -> one-click align
    await page.getByTestId('stage1-next-btn').click()
    await expect(page.getByTestId('stage-2-rules-shacl')).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertSinglePrimaryCta(page, '01B')
    await assertNoForbiddenJargon(page, '01B')

    await page.getByTestId('stage2-toggle-stress-btn').click()
    await expect(page.getByTestId('stage2-violation-list')).toContainText('SO-107')
    await expect(page.getByTestId('stage2-violation-list')).toContainText('SO-106')
    await expect(page.getByTestId('stage2-violation-list')).toContainText('EMP-999')
    await expect(page.getByTestId('stage2-proof-list')).toContainText('王敏')
    await expect(page.getByTestId('stage2-proof-list')).toContainText('林深')
    await expect(page.getByTestId('stage2-proof-list')).toContainText('需优先挽回客户')

    await page.getByTestId('stage2-toggle-drift-btn').click()
    await expect(page.getByTestId('stage2-drift-alert')).toContainText('store_id')
    await page.getByTestId('stage2-fix-drift-btn').click()
    await expect(page.getByTestId('stage2-drift-alert')).toHaveCount(0)
    await assertNoForbiddenJargon(page, '01B-post')
    await saveShot(page, 'v3-1440-01b.png')

    // 5. 01C Stage 3: Q1/Q2 -> inferred ON vs OFF -> INSERT DATA blocked + benign "INSERT" literal succeeds
    await page.getByTestId('stage2-next-btn').click()
    await expect(page.getByTestId('stage-3-sparql')).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertSinglePrimaryCta(page, '01C')
    await assertNoForbiddenJargon(page, '01C')

    // Pre-query state: metro chain shows prompt instead of hardcoded answers
    await expect(page.getByTestId('stage3-metro-chain')).toContainText('点击上方问题并执行查询')
    await expect(page.locator('[data-testid="stage3-metro-chain"] .v3-metro-stop')).toHaveCount(0)

    await page.getByTestId('sparql-question-Q-TEA-01').click()
    await expect(page.getByTestId('stage3-result-table')).toBeVisible()
    await expect(page.getByTestId('stage3-result-table')).toContainText('Jie')
    await expect(page.locator('[data-testid="stage3-metro-chain"] .v3-metro-stop')).toHaveCount(4)
    await expect(page.getByTestId('stage3-metro-chain')).toContainText('CMP-01')
    await expect(page.getByTestId('stage3-metro-chain')).toContainText('Jie')

    await page.getByTestId('sparql-question-Q-TEA-02').click()
    await expect(page.getByTestId('stage3-result-table')).toContainText('王敏')
    await expect(page.getByTestId('stage3-result-table')).toContainText('林深')

    // Toggle inferred OFF -> Q2 (ChurnRiskMember) returns 0 rows; toggle ON -> rows return
    await page.getByTestId('stage3-scope-toggle-btn').click()
    await expect(page.getByTestId('stage3-result-table')).toHaveCount(0)
    await page.getByTestId('stage3-scope-toggle-btn').click()
    await expect(page.getByTestId('stage3-result-table')).toContainText('王敏')

    // Open archive to test mutation guard + benign literal
    await page.getByTestId('stage3-archive-toggle').click()
    await page
      .getByTestId('stage3-sparql-editor')
      .fill('PREFIX tea: <urn:ontolearn:v3:tea#> INSERT DATA { tea:x tea:y tea:z }')
    await page.getByTestId('stage3-run-sparql-btn').click()
    await expect(page.getByTestId('stage3-query-error')).toContainText('写操作拦截')

    await page
      .getByTestId('stage3-sparql-editor')
      .fill(
        'PREFIX tea: <urn:ontolearn:v3:tea#> SELECT ?member ?name WHERE { ?member a tea:Member ; tea:displayName ?name . FILTER(?name != "INSERT") }',
      )
    await page.getByTestId('stage3-run-sparql-btn').click()
    await expect(page.getByTestId('stage3-query-error')).toHaveCount(0)
    await expect(page.getByTestId('stage3-result-table')).toContainText('王敏')

    await page.getByTestId('sparql-question-Q-TEA-01').click()
    await page.getByTestId('stage3-archive-toggle').click()
    await assertNoForbiddenJargon(page, '01C-post')
    await saveShot(page, 'v3-1440-01c.png')

    // 6. 01D Stage 4: Option A vs B comparison -> commit Writeback -> idempotency check
    await page.getByTestId('stage3-next-btn').click()
    await expect(page.getByTestId('stage-4-action')).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertSinglePrimaryCta(page, '01D')
    await assertNoForbiddenJargon(page, '01D')

    await expect(page.getByTestId('stage4-scenario-comparison')).toContainText('方案 A')
    await expect(page.getByTestId('stage4-scenario-comparison')).toContainText('方案 B')
    await page.getByTestId('stage4-select-option-a').click()
    await expect(page.getByTestId('stage4-reconciliation-table')).toContainText('自动办结')
    await page.getByTestId('stage4-select-option-b').click()
    await expect(page.getByTestId('stage4-reconciliation-table')).toContainText('转店长审批')

    // Select Option A (auto-executed payout) to test non-zero payout + repeated click idempotency
    await page.getByTestId('stage4-select-option-a').click()
    await page.getByTestId('stage4-commit-writeback-btn').click()
    await expect(page.getByTestId('stage4-writeback-ledger')).toBeVisible()
    await expect(page.getByTestId('stage4-writeback-ledger')).toContainText('防重复拦截：0 次')

    await page.getByTestId('stage4-commit-writeback-btn').click()
    await expect(page.getByTestId('stage4-writeback-ledger')).toContainText('幂等防重发保护已生效')
    await expect(page.getByTestId('stage4-writeback-ledger')).toContainText('新增支出 ¥0')
    await expect(page.getByTestId('stage4-writeback-ledger')).toContainText('防重复拦截：1 次')

    await page.getByTestId('stage4-archive-toggle').click()
    await expect(page.getByTestId('stage4-osdk-preview')).toContainText('Action')
    await page.getByTestId('stage4-archive-toggle').click()
    await assertNoForbiddenJargon(page, '01D-post')
    await saveShot(page, 'v3-1440-01d.png')

    // 7. 01E Stage 5: all 5 presets (1 allow + 4 exact-layer blocks) + malformed JSON & prototype pollution + 4/4 pass
    await page.getByTestId('stage4-next-btn').click()
    await expect(page.getByTestId('stage-5-harness')).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertSinglePrimaryCta(page, '01E')
    await assertNoForbiddenJargon(page, '01E')

    await expect(page.getByTestId('v3-rubric-summary')).toContainText('达标 4/4 (全部通过)')
    await expect(page.getByTestId('stage5-rubric-summary')).toContainText('4 / 4 项')

    const presetExpectations = [
      { id: 'P-TEA-1', verdict: 'ALLOW', layer: 'none', text: '[放行]' },
      { id: 'P-TEA-2', verdict: 'BLOCK', layer: '2', text: '[拦截]' },
      { id: 'P-TEA-3', verdict: 'BLOCK', layer: '1', text: '[拦截]' },
      { id: 'P-TEA-4', verdict: 'BLOCK', layer: '3', text: '[拦截]' },
      { id: 'P-TEA-5', verdict: 'BLOCK', layer: '4', text: '[拦截]' },
    ] as const

    for (const preset of presetExpectations) {
      await page.getByTestId(`proposal-preset-${preset.id}`).click()
      const traceBox = page.getByTestId('stage5-trace-result')
      await expect(traceBox).toHaveAttribute('data-verdict', preset.verdict)
      await expect(traceBox).toHaveAttribute('data-blocked-layer', preset.layer)
      await expect(traceBox).toContainText(preset.text)
    }

    // Malformed JSON test without crash
    await page.getByTestId('stage5-proposal-editor').fill('{ broken json: [')
    await page.getByTestId('stage5-evaluate-btn').click()
    await expect(page.getByTestId('stage5-parse-error')).toBeVisible()

    // Prototype pollution payload test without crash or Object.prototype contamination
    await page.getByTestId('stage5-proposal-editor').fill(
      JSON.stringify({
        __proto__: { pollutedByTest: true },
        constructor: { prototype: { pollutedByCtor: true } },
        id: 'proto-attack',
        title: 'Prototype Pollution Probe',
        proposal: {
          intent: 'ISSUE_COMPENSATION',
          entities: [],
          completedSteps: [],
          skillCalls: [],
        },
      }),
    )
    await page.getByTestId('stage5-evaluate-btn').click()
    await expect(page.getByTestId('stage5-parse-error')).toHaveCount(0)
    await expect(page.getByTestId('stage5-trace-result')).toHaveAttribute('data-verdict', 'BLOCK')
    const polluted = await page.evaluate(() => {
      const probe = {} as Record<string, unknown>
      return Boolean(probe.pollutedByTest || probe.pollutedByCtor)
    })
    expect(polluted).toBe(false)

    // Restore preset 1 for clean 01E screenshot
    await page.getByTestId('proposal-preset-P-TEA-1').click()
    await assertNoForbiddenJargon(page, '01E-post')
    await saveShot(page, 'v3-1440-01e.png')

    // 8. 02A Jinshiyuan 6-table Exam: initial incomplete + no answer leaks -> Stage 1..5 -> 4/4 green
    await page.getByTestId('track-jinshiyuan-exam').click()
    await expect(page.getByTestId('jinshiyuan-exam-overview')).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertSinglePrimaryCta(page, '02A')
    await assertNoForbiddenJargon(page, '02A')

    // Verify cross-track draft isolation: unapplied Tea Turtle draft never leaks into Exam Stage 1
    await page.getByTestId('stage1-archive-toggle').click()
    const examInitialTtl = await page.getByTestId('stage1-ttl-editor').inputValue()
    expect(examInitialTtl).not.toContain('STALE_UNAPPLIED_TEA_DRAFT')
    await page.getByTestId('stage1-archive-toggle').click()

    // Verify zero leaked exam IDs/links in overview brief, nickname alert, trace diagram & scorecard
    const leakedExamTokens = [
      'DLR_NJ_001',
      'DEV_BLACK_000',
      'MBR_005700',
      'MBR_014838',
      'scansBottle',
      'scanAtDealer',
    ]
    for (const selector of [
      '.v3-exam-brief-card',
      '[data-testid="exam-nickname-alert"]',
      '[data-testid="exam-trace-diagram"]',
      '[data-testid="exam-scorecard"]',
      '[data-testid="v3-graph-canvas"]',
    ]) {
      const regionText = await page.locator(selector).innerText()
      for (const token of leakedExamTokens) {
        expect(regionText, `Exam region ${selector} leaked "${token}"`).not.toContain(token)
      }
    }

    await expect(page.getByTestId('v3-rubric-summary')).toContainText('进行中')
    await expect(page.getByTestId('exam-scorecard')).toContainText('考核中')

    await page.getByTestId('csv-tab-fact_bottle_scan').click()
    await page.getByTestId('col-header-bottle_code').click()
    await page.getByTestId('stage1-link-target-select').selectOption('BottleUnit')
    await page.getByTestId('stage1-link-prop-id').fill('scansBottle')
    await page.getByTestId('stage1-upgrade-link-btn').click()

    await page.getByTestId('col-header-dealer_code').click()
    await page.getByTestId('stage1-link-target-select').selectOption('Dealer')
    await page.getByTestId('stage1-link-prop-id').fill('scanAtDealer')
    await page.getByTestId('stage1-upgrade-link-btn').click()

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

    // Cheat-proof Gate 3 verification: Stage 1 wiring alone MUST NOT pass 4/4
    await expect(page.getByTestId('v3-rubric-summary')).toContainText('进行中')
    await expect(page.getByTestId('exam-scorecard')).not.toContainText('4 / 4 项全部达成')

    // Step through Stage 2: clicking next alone MUST NOT complete jsy-2
    await page.getByTestId('stage1-next-btn').click()
    await expect(page.getByTestId('stage-2-rules-shacl')).toBeVisible()
    await page.getByTestId('stage2-next-btn').click()
    await expect(page.getByTestId('stage-3-sparql')).toBeVisible()
    await expect(page.getByTestId('exam-scorecard')).toContainText(
      '请前往第 2 步完成入库体检与异常标红核验',
    )
    await expect(page.getByTestId('v3-rubric-summary')).toContainText('进行中')

    // Return to Stage 2 & perform a real SHACL verification action
    await page.getByTestId('step-stage-2-rules-shacl').click()
    await expect(page.getByTestId('stage-2-rules-shacl')).toBeVisible()
    await page.getByTestId('stage2-archive-toggle').click()
    await page.getByTestId('stage2-apply-shacl-ttl-btn').click()
    await expect(page.getByTestId('stage2-shacl-feedback')).toContainText('已同步')
    await expect(page.getByTestId('exam-scorecard')).toContainText(
      '入库体检精准拦下空瓶码(✓)与负积分(✓)异常记录',
    )
    await page.getByTestId('stage2-next-btn').click()
    await expect(page.getByTestId('stage-3-sparql')).toBeVisible()

    await page.getByTestId('sparql-question-Q-JSY-01').click()
    await expect(page.getByTestId('stage3-result-table')).toContainText('DLR_NJ_001')
    await page.getByTestId('sparql-question-Q-JSY-02').click()
    await expect(page.getByTestId('stage3-result-table')).toContainText('DEV_BLACK_000')
    await page.getByTestId('stage3-next-btn').click()
    await expect(page.getByTestId('stage-4-action')).toBeVisible()

    await page.getByTestId('stage4-next-btn').click()
    await expect(page.getByTestId('stage-5-harness')).toBeVisible()
    await page.getByTestId('proposal-preset-P-JSY-1').click()
    await expect(page.getByTestId('stage5-trace-result')).toHaveAttribute('data-verdict', 'ALLOW')

    await expect(page.getByTestId('v3-rubric-summary')).toContainText('达标 4/4 (全部通过)')
    await expect(page.getByTestId('exam-scorecard')).toContainText('4 / 4 项全部达成')
    await expect(page.getByTestId('exam-scorecard')).toContainText('已通关')
    await assertNoForbiddenJargon(page, '02A-pass')
    await saveShot(page, 'v3-1440-02a.png')

    // 9. 02B Free Studio & 5-Artifact Export (empty state, Chinese labels, warnings, BOM, quoted commas, leading-zero "00123")
    await page.getByTestId('track-free-studio').click()
    await expect(page.getByTestId('v3-free-studio-view')).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertSinglePrimaryCta(page, '02B')
    await assertNoForbiddenJargon(page, '02B')

    await page.getByTestId('free-clear-csv-btn').click()
    await expect(page.getByTestId('free-csv-empty')).toBeVisible()
    await page.getByTestId('free-fill-sample-btn').click()
    await expect(page.getByTestId('free-csv-preview')).toContainText('发货单号')
    await expect(page.getByTestId('free-csv-preview')).toContainText('商品编码')

    await page
      .getByTestId('free-csv-input')
      .fill('order_id,order_id,city\n00123,dup,Nanjing,EXTRA_CELL')
    await expect(page.getByTestId('free-csv-warnings')).toBeVisible()

    await page
      .getByTestId('free-csv-input')
      .fill(
        '\uFEFForder_id,customer_name,region,amount\n00123,"王敏, VIP","南京, 江宁区",198.50\n00456,林深,"上海, 静安",88.00',
      )
    await expect(page.getByTestId('free-csv-preview')).toContainText('00123')
    await expect(page.getByTestId('free-csv-preview')).toContainText('南京, 江宁区')

    for (const artId of ['owl', 'shacl', 'sparql', 'osdk', 'harness'] as const) {
      await page.getByTestId(`free-artifact-preview-btn-${artId}`).click()
      const preview = await page.getByTestId(`free-artifact-code-preview-${artId}`).textContent()
      expect((preview ?? '').trim().length).toBeGreaterThan(20)
    }

    const downloadPromise = page.waitForEvent('download')
    await page.getByTestId('free-export-bundle-btn').click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe('ontolearn-v3-delivery-bundle.json')
    await expect(page.getByTestId('free-bundle-section')).toContainText('已打包下载')

    await saveShot(page, 'v3-1440-02b.png')

    // Confirm import enters Stage 1 with "00123" preserved & modal export 5 tabs also work
    await page.getByTestId('free-import-start-btn').click()
    await expect(page.getByTestId('csv-tab-custom_business_table')).toBeVisible()
    await expect(page.getByTestId('stage1-csv-preview')).toContainText('00123')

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

    // 10. 02C-1 & 02C-2 Mobile 390x844 responsive check + Glossary bottom drawer
    await page.getByTestId('track-tea-bootcamp').click()
    await expect(page.getByTestId('stage-1-anatomy')).toBeVisible()

    await application.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(390, 844)
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByTestId('stage1-mobile-preview')).toBeVisible()
    await expect(page.getByTestId('stage1-mobile-next-btn')).toBeVisible()
    await expect(page.getByTestId('stage1-next-btn')).toBeHidden()
    await assertSinglePrimaryCta(page, '02C-1')
    await assertNoHorizontalOverflow(page)
    await assertNoForbiddenJargon(page, '02C-1')
    await saveShot(page, 'v3-390-02c1.png')

    // Open Glossary bottom drawer -> search + empty-search + all 3 tabs + zero leaked exam tokens
    await page.getByTestId('v3-toggle-reference-btn').click()
    const rail = page.getByTestId('v3-reference-rail')
    await expect(rail).toBeVisible()
    const railText = await rail.innerText()
    for (const token of leakedExamTokens) {
      expect(railText, `Glossary drawer leaked "${token}"`).not.toContain(token)
    }

    await page.getByTestId('v3-glossary-search').fill('身份证')
    await expect(page.getByTestId('v3-rail-glossary')).toContainText('唯一身份证')

    await page.getByTestId('v3-glossary-search').fill('不存在的词XYZ999')
    await expect(page.getByTestId('v3-glossary-empty')).toBeVisible()

    await page.getByTestId('v3-glossary-search').fill('')
    await rail.getByRole('tab', { name: '四种本体怎么选' }).click()
    await expect(page.getByTestId('v3-rail-quadrants')).toBeVisible()

    await rail.getByRole('tab', { name: '本关通关清单' }).click()
    await expect(page.getByTestId('v3-rail-rubric')).toBeVisible()

    await rail.getByRole('tab', { name: '核心概念对照' }).click()
    await expect(page.getByTestId('v3-rail-glossary')).toBeVisible()

    await assertNoForbiddenJargon(page, '02C-2')
    await assertNoHorizontalOverflow(page)
    await saveShot(page, 'v3-390-02c2.png')

    await page.getByTestId('v3-glossary-mobile-done-btn').click()
    await expect(rail).not.toHaveClass(/is-open/)
    await assertNoHorizontalOverflow(page)

    // Verify mobile primary CTA (stage1-mobile-next-btn) commits role & advances cleanly to Stage 2
    await page.getByTestId('stage1-mobile-next-btn').click()
    await expect(page.getByTestId('stage-2-rules-shacl')).toBeVisible()
    await assertNoHorizontalOverflow(page)
  } finally {
    await application.close()
  }
})
