import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(import.meta.dirname, '../..')
const SCRIPT = path.join(ROOT, 'scripts/check-design-harness.mjs')

function runCheck(args: string[], input?: string) {
  try {
    const stdout = execFileSync(process.execPath, [SCRIPT, ...args], {
      cwd: ROOT,
      input,
      encoding: 'utf8',
    })
    return { status: 0, stdout, stderr: '' }
  } catch (error) {
    const e = error as { status?: number; stdout?: string; stderr?: string }
    return { status: e.status ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' }
  }
}

describe('W6 design harness deterministic guardrails (positive + negative --stdin)', () => {
  it('passes full repository scan with zero violations', () => {
    const res = runCheck([])
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('Design harness checks passed.')
  })

  it('rejects raw hex colors outside tokens.css via --stdin', () => {
    const res = runCheck(
      ['--stdin', 'apps/desktop/src/renderer/src/style.css'],
      '.bad-card { color: #0369a1; background: var(--paper-surface); }\n',
    )
    expect(res.status).toBe(1)
    expect(res.stderr).toContain('no-raw-hex-css')
    expect(res.stderr).toContain('#0369a1')
  })

  it('rejects stale waterfall placeholders in renderer TSX via --stdin', () => {
    const res = runCheck(
      ['--stdin', 'apps/desktop/src/renderer/src/App.tsx'],
      'export function Demo() { return <span>需求规划 · 待实现</span> }\n',
    )
    expect(res.status).toBe(1)
    expect(res.stderr).toContain('no-stale-placeholders')
  })

  it('rejects bare useEffect, setTimeout, and @ts-ignore inside shell/ via --stdin', () => {
    const res = runCheck(
      ['--stdin', 'apps/desktop/src/renderer/src/shell/BadShell.tsx'],
      [
        '// @ts-ignore',
        'export function BadShell() {',
        '  useEffect(() => {}, [])',
        '  setTimeout(() => {}, 10)',
        '  return null',
        '}',
      ].join('\n'),
    )
    expect(res.status).toBe(1)
    expect(res.stderr).toContain('shell-no-effect-or-timer')
    expect(res.stderr).toContain('shell-no-ts-suppress')
  })

  it('rejects raw hex in foundation.css, timers/@ts-ignore in foundation/, and unwrapped raw diff <pre> via --stdin', () => {
    const cssRes = runCheck(
      ['--stdin', 'apps/desktop/src/renderer/src/foundation/foundation.css'],
      '.bad-node { fill: #0f766e; }\n',
    )
    expect(cssRes.status).toBe(1)
    expect(cssRes.stderr).toContain('no-raw-hex-css')

    const foundationRes = runCheck(
      ['--stdin', 'apps/desktop/src/renderer/src/foundation/BadFoundation.tsx'],
      '// @ts-nocheck\nexport function BadFoundation() { setTimeout(() => {}, 5); return null }\n',
    )
    expect(foundationRes.status).toBe(1)
    expect(foundationRes.stderr).toContain('foundation-no-timer')
    expect(foundationRes.stderr).toContain('foundation-no-ts-suppress')

    const ontologyRes = runCheck(
      ['--stdin', 'apps/desktop/src/renderer/src/ontology/OntologyMainlinePage.tsx'],
      'export function OntologyMainlinePage() { return <pre>{JSON.stringify(state.prepared.rows, null, 2)}</pre> }\n',
    )
    expect(ontologyRes.status).toBe(1)
    expect(ontologyRes.stderr).toContain('ontology-readable-diff-required')
    expect(ontologyRes.stderr).toContain('ontology-no-raw-diff-pre')
  })

  it('rejects raw hex, bare useEffect, timers, and @ts-ignore inside learning/purple-book/ and foundation/labs/ via --stdin', () => {
    const pbCss = runCheck(
      ['--stdin', 'apps/desktop/src/renderer/src/learning/purple-book/learning-architecture.css'],
      '.bad-pill { color: #6d28d9; }\n',
    )
    expect(pbCss.status).toBe(1)
    expect(pbCss.stderr).toContain('no-raw-hex-css')

    const pbTsx = runCheck(
      ['--stdin', 'apps/desktop/src/renderer/src/learning/purple-book/BadPurpleBook.tsx'],
      '// @ts-ignore\nexport function BadPurpleBook() { useEffect(() => {}, []); setTimeout(() => {}, 10); return null }\n',
    )
    expect(pbTsx.status).toBe(1)
    expect(pbTsx.stderr).toContain('purple-book-no-effect-or-timer')
    expect(pbTsx.stderr).toContain('purple-book-no-ts-suppress')

    const labTsx = runCheck(
      ['--stdin', 'apps/desktop/src/renderer/src/foundation/labs/BadLab.tsx'],
      '// @ts-nocheck\nexport function BadLab() { useEffect(() => {}, []); setInterval(() => {}, 10); return null }\n',
    )
    expect(labTsx.status).toBe(1)
    expect(labTsx.stderr).toContain('foundation-labs-no-effect-or-timer')
    expect(labTsx.stderr).toContain('foundation-no-timer')
    expect(labTsx.stderr).toContain('foundation-no-ts-suppress')

    const scCss = runCheck(
      ['--stdin', 'apps/desktop/src/renderer/src/study-chat/study-chat.css'],
      '.bad-chat { color: #0f766e; }\n',
    )
    expect(scCss.status).toBe(1)
    expect(scCss.stderr).toContain('no-raw-hex-css')

    const scTsx = runCheck(
      ['--stdin', 'apps/desktop/src/renderer/src/study-chat/BadStudyChat.tsx'],
      '// @ts-ignore\nexport function BadStudyChat() { useEffect(() => {}, []); return <div dangerouslySetInnerHTML={{ __html: "x" }} /> }\n',
    )
    expect(scTsx.status).toBe(1)
    expect(scTsx.stderr).toContain('study-chat-no-effect-or-timer')
    expect(scTsx.stderr).toContain('study-chat-no-ts-suppress')
    expect(scTsx.stderr).toContain('study-chat-no-raw-html')

    const validScCss = runCheck(
      ['--stdin', 'apps/desktop/src/renderer/src/study-chat/GoodChat.css'],
      '.good-chat { color: var(--ink-primary); background: var(--paper-surface); }\n',
    )
    expect(validScCss.status).toBe(0)

    const validScTsx = runCheck(
      ['--stdin', 'apps/desktop/src/renderer/src/study-chat/GoodChat.tsx'],
      'export function GoodChat() { return <div className="good-chat">ok</div> }\n',
    )
    expect(validScTsx.status).toBe(0)
  })
})
