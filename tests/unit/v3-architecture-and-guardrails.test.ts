import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  JINSHIYUAN_DERIVATION_RULES,
  JINSHIYUAN_HARNESS_SPEC,
  JINSHIYUAN_INITIAL_BLUEPRINT,
  JINSHIYUAN_INITIAL_MAPPINGS,
  JINSHIYUAN_REFERENCE_MAPPINGS,
  JINSHIYUAN_SHACL_SHAPES,
  evaluateJinshiyuanRubric,
} from '../../apps/desktop/src/renderer/src/v3/curricula/jinshiyuan-exam'
import {
  TEA_SCENARIO_PACK,
  evaluateTeaCheck,
} from '../../apps/desktop/src/renderer/src/v3/curricula/tea-bootcamp'

const ROOT = path.resolve(__dirname, '../..')

function runNodeScript(scriptRelPath: string, args: string[] = [], input?: string) {
  return spawnSync('node', [path.join(ROOT, scriptRelPath), ...args], {
    cwd: ROOT,
    input,
    encoding: 'utf8',
  })
}

describe('V3 guardrails and curriculum rubrics', () => {
  it('passes full positive scan on check-v3-guardrails and check-design-harness', () => {
    const v3Guard = runNodeScript('scripts/check-v3-guardrails.mjs')
    expect(v3Guard.status, v3Guard.stderr).toBe(0)

    const designGuard = runNodeScript('scripts/check-design-harness.mjs')
    expect(designGuard.status, designGuard.stderr).toBe(0)
  })

  it('rejects negative --stdin guardrail violations deterministically (anti-false-green)', () => {
    const bareEffect = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'stages/BadStage.tsx'],
      'import { useEffect } from "react"\nuseEffect(() => {}, [])',
    )
    expect(bareEffect.status).toBe(1)
    expect(bareEffect.stderr).toContain('no-bare-use-effect')

    const timerCall = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'V3StudioApp.tsx'],
      'const t = setTimeout(() => {}, 100)',
    )
    expect(timerCall.status).toBe(1)
    expect(timerCall.stderr).toContain('no-imperative-timers')

    const tsIgnore = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'kernel/types.ts'],
      '// @ts-ignore\nexport const x = 1',
    )
    expect(tsIgnore.status).toBe(1)
    expect(tsIgnore.stderr).toContain('no-ts-ignore')

    const impureKernel = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'kernel/csv-parser.ts'],
      'export function bad() { return document.body.innerHTML }',
    )
    expect(impureKernel.status).toBe(1)
    expect(impureKernel.stderr).toContain('pure-kernel-curricula-isolation')

    const rawHex = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'v3-studio.css'],
      '.bad { color: #123456; }',
    )
    expect(rawHex.status).toBe(1)
    expect(rawHex.stderr).toContain('no-raw-hex-in-css')
  })

  it('validates Tea Bootcamp initial vs reference curriculum checks', () => {
    const initialRes = evaluateTeaCheck({
      blueprint: TEA_SCENARIO_PACK.initialBlueprint,
      mappings: TEA_SCENARIO_PACK.initialMappings,
      shaclShapes: TEA_SCENARIO_PACK.shaclShapes,
      derivationRules: TEA_SCENARIO_PACK.derivationRules,
      harnessSpec: TEA_SCENARIO_PACK.harnessSpec,
    })
    expect(initialRes.allPassed).toBe(false)

    const refRes = evaluateTeaCheck({
      blueprint: TEA_SCENARIO_PACK.referenceBlueprint,
      mappings: TEA_SCENARIO_PACK.referenceMappings,
      shaclShapes: TEA_SCENARIO_PACK.shaclShapes,
      derivationRules: TEA_SCENARIO_PACK.derivationRules,
      harnessSpec: TEA_SCENARIO_PACK.harnessSpec,
    })
    expect(refRes.allPassed).toBe(true)
    expect(refRes.passedCount).toBe(4)
  })

  it('distinguishes incomplete Jinshiyuan initial exam state from complete reference solution', () => {
    const initialReport = evaluateJinshiyuanRubric({
      blueprint: JINSHIYUAN_INITIAL_BLUEPRINT,
      mappings: JINSHIYUAN_INITIAL_MAPPINGS,
      shaclShapes: JINSHIYUAN_SHACL_SHAPES,
      derivationRules: JINSHIYUAN_DERIVATION_RULES,
      harnessSpec: JINSHIYUAN_HARNESS_SPEC,
    })
    expect(initialReport.allPassed).toBe(false)

    const refReport = evaluateJinshiyuanRubric({
      blueprint: JINSHIYUAN_INITIAL_BLUEPRINT,
      mappings: JINSHIYUAN_REFERENCE_MAPPINGS,
      shaclShapes: JINSHIYUAN_SHACL_SHAPES,
      derivationRules: JINSHIYUAN_DERIVATION_RULES,
      harnessSpec: JINSHIYUAN_HARNESS_SPEC,
    })
    expect(refReport.allPassed).toBe(true)
    expect(refReport.passedCount).toBe(4)
  })
})
