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

  it('rejects Round-2 jargon leaks in UI copy via --stdin while allowing kernel/comments/word-boundaries', () => {
    const jsxTextLeak = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'stages/BadJargonStage.tsx'],
      'export const Bad = () => <div>进入 Stage 1：TBox 水合（RDFLib）</div>',
    )
    expect(jsxTextLeak.status).toBe(1)
    expect(jsxTextLeak.stderr).toContain('no-v3-jargon-leak')

    const jsxInterpLeak = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'components/BadBanner.tsx'],
      'export const Banner = ({ a, b }: { a: string; b: string }) => <span>{a} Stage 1 {b}</span>',
    )
    expect(jsxInterpLeak.status).toBe(1)
    expect(jsxInterpLeak.stderr).toContain('no-v3-jargon-leak')

    const plainConstNameLeak = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'stages/ConstNameLeak.tsx'],
      'const name = "Stage 1"; export const X = () => <div>{name}</div>',
    )
    expect(plainConstNameLeak.status).toBe(1)
    expect(plainConstNameLeak.stderr).toContain('no-v3-jargon-leak')

    const regexBeforeLeak = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'stages/RegexLeak.tsx'],
      'const re = /foo\\/bar/g; export const label = "TBox 概念模型";',
    )
    expect(regexBeforeLeak.status).toBe(1)
    expect(regexBeforeLeak.stderr).toContain('no-v3-jargon-leak')

    const uiStringLeak = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'V3StudioApp.tsx'],
      'export const label = "左侧：Break / Build / Prove 双视角"',
    )
    expect(uiStringLeak.status).toBe(1)
    expect(uiStringLeak.stderr).toContain('no-v3-jargon-leak')

    const internalCodeLeakInUi = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'stages/BadStatus.tsx'],
      'export const S = () => <span>状态：AUTO_EXECUTED (isExam)</span>',
    )
    expect(internalCodeLeakInUi.status).toBe(1)
    expect(internalCodeLeakInUi.stderr).toContain('no-v3-jargon-leak')

    const hookLeak = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'hooks/BadHook.ts'],
      'export const msg = "Python RDFLib/pySHACL 内核就绪"',
    )
    expect(hookLeak.status).toBe(1)
    expect(hookLeak.stderr).toContain('no-v3-jargon-leak')

    const titleAttrLeak = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'stages/AttrLeak.tsx'],
      'export const A = () => <button title="Stage 1">确定</button>',
    )
    expect(titleAttrLeak.status).toBe(1)
    expect(titleAttrLeak.stderr).toContain('no-v3-jargon-leak')

    const allowedCommentEnumAndWords = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'stages/CleanStage.tsx'],
      [
        '// Archive note: Stage 1 TBox RDFLib pySHACL',
        'export const Clean = ({ code }: { code: string }) => {',
        '  const isBlocked = code === "FORBIDDEN_OPERATION"',
        '  return <div className="v3-break-banner" data-testid="stage1-break-pk-btn" name="ok">{isBlocked ? "Breakdown Builder Proven" : "正常"}</div>',
        '}',
      ].join('\n'),
    )
    expect(allowedCommentEnumAndWords.status, allowedCommentEnumAndWords.stderr).toBe(0)

    const allowedKernelIdentifiers = runNodeScript(
      'scripts/check-v3-guardrails.mjs',
      ['--stdin', 'kernel/internal.ts'],
      'export const NOTE = "Stage 1 TBox ABox RDFLib pySHACL FORBIDDEN_OPERATION"',
    )
    expect(allowedKernelIdentifiers.status, allowedKernelIdentifiers.stderr).toBe(0)
  })

  it('validates Tea Bootcamp initial vs reference vs fake/empty mappings', () => {
    const initialRes = evaluateTeaCheck({
      blueprint: TEA_SCENARIO_PACK.initialBlueprint,
      mappings: TEA_SCENARIO_PACK.initialMappings,
      shaclShapes: TEA_SCENARIO_PACK.shaclShapes,
      derivationRules: TEA_SCENARIO_PACK.derivationRules,
      harnessSpec: TEA_SCENARIO_PACK.harnessSpec,
    })
    expect(initialRes.allPassed).toBe(false)

    const emptyMappingsRes = evaluateTeaCheck({
      blueprint: TEA_SCENARIO_PACK.referenceBlueprint,
      mappings: [],
      shaclShapes: TEA_SCENARIO_PACK.shaclShapes,
      derivationRules: TEA_SCENARIO_PACK.derivationRules,
      harnessSpec: TEA_SCENARIO_PACK.harnessSpec,
    })
    expect(emptyMappingsRes.allPassed).toBe(false)

    const fakeDummyShapeRes = evaluateTeaCheck({
      blueprint: TEA_SCENARIO_PACK.referenceBlueprint,
      mappings: TEA_SCENARIO_PACK.referenceMappings,
      shaclShapes: [
        {
          id: 'DummyShape',
          targetClassLocal: 'Member',
          label: 'Dummy',
          constraints: [{ id: 'd1', pathLocal: 'nonExistent', minCount: 1, message: 'dummy' }],
        },
      ],
      derivationRules: TEA_SCENARIO_PACK.derivationRules,
      harnessSpec: TEA_SCENARIO_PACK.harnessSpec,
    })
    expect(fakeDummyShapeRes.allPassed).toBe(false)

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

  it('distinguishes incomplete/fake Jinshiyuan exam mappings from complete reference solution', () => {
    const initialReport = evaluateJinshiyuanRubric({
      blueprint: JINSHIYUAN_INITIAL_BLUEPRINT,
      mappings: JINSHIYUAN_INITIAL_MAPPINGS,
      shaclShapes: JINSHIYUAN_SHACL_SHAPES,
      derivationRules: JINSHIYUAN_DERIVATION_RULES,
      harnessSpec: JINSHIYUAN_HARNESS_SPEC,
    })
    expect(initialReport.allPassed).toBe(false)

    const emptyReport = evaluateJinshiyuanRubric({
      blueprint: JINSHIYUAN_INITIAL_BLUEPRINT,
      mappings: [],
      shaclShapes: JINSHIYUAN_SHACL_SHAPES,
      derivationRules: JINSHIYUAN_DERIVATION_RULES,
      harnessSpec: JINSHIYUAN_HARNESS_SPEC,
    })
    expect(emptyReport.allPassed).toBe(false)

    // Binding member_nickname as PK on obj_member (even with 0 propertyBindings) MUST fail rubric
    const nicknameCollisionMappings = JINSHIYUAN_REFERENCE_MAPPINGS.map((m) =>
      m.sourceTableId === 'obj_member'
        ? {
            ...m,
            primaryKeyColumn: 'member_nickname',
            propertyBindings: [],
            linkBindings: [],
          }
        : m,
    )
    const nicknameReport = evaluateJinshiyuanRubric({
      blueprint: JINSHIYUAN_INITIAL_BLUEPRINT,
      mappings: nicknameCollisionMappings,
      shaclShapes: JINSHIYUAN_SHACL_SHAPES,
      derivationRules: JINSHIYUAN_DERIVATION_RULES,
      harnessSpec: JINSHIYUAN_HARNESS_SPEC,
    })
    expect(nicknameReport.allPassed).toBe(false)

    // Reference mappings WITHOUT stage2/query/harness verification flags MUST NOT pass (cheat-proof)
    const unverifiedRefReport = evaluateJinshiyuanRubric({
      blueprint: JINSHIYUAN_INITIAL_BLUEPRINT,
      mappings: JINSHIYUAN_REFERENCE_MAPPINGS,
      shaclShapes: JINSHIYUAN_SHACL_SHAPES,
      derivationRules: JINSHIYUAN_DERIVATION_RULES,
      harnessSpec: JINSHIYUAN_HARNESS_SPEC,
    })
    expect(unverifiedRefReport.allPassed).toBe(false)
    expect(unverifiedRefReport.passedCount).toBe(1)

    const refReport = evaluateJinshiyuanRubric({
      blueprint: JINSHIYUAN_INITIAL_BLUEPRINT,
      mappings: JINSHIYUAN_REFERENCE_MAPPINGS,
      shaclShapes: JINSHIYUAN_SHACL_SHAPES,
      derivationRules: JINSHIYUAN_DERIVATION_RULES,
      harnessSpec: JINSHIYUAN_HARNESS_SPEC,
      stage2Verified: true,
      queryVerified: true,
      harnessVerified: true,
    })
    expect(refReport.allPassed).toBe(true)
    expect(refReport.passedCount).toBe(4)
  })
})
