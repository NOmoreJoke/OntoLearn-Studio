import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const WORKTREE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ESLINT_BIN = path.join(WORKTREE_ROOT, 'node_modules', '.bin', 'eslint')

function runEslintStdin(stdinFilename: string, source: string) {
  return spawnSync(ESLINT_BIN, ['--stdin', '--stdin-filename', stdinFilename], {
    cwd: WORKTREE_ROOT,
    input: source,
    encoding: 'utf8',
    timeout: 15_000,
  })
}

describe('W10 ESLint bare useEffect guardrail', () => {
  it('passes existing guarded renderer UI files (positive full check)', () => {
    const guardedPass = spawnSync(
      ESLINT_BIN,
      [
        'apps/desktop/src/renderer/src/App.tsx',
        'apps/desktop/src/renderer/src/shell',
        'apps/desktop/src/renderer/src/study-chat',
        'apps/desktop/src/renderer/src/foundation',
        'apps/desktop/src/renderer/src/transfer',
        'apps/desktop/src/renderer/src/ontology/OntologyMainlinePage.tsx',
      ],
      {
        cwd: WORKTREE_ROOT,
        encoding: 'utf8',
        timeout: 30_000,
      },
    )
    expect(guardedPass.status, guardedPass.stdout + guardedPass.stderr).toBe(0)
  }, 30_000)

  it('passes clean stdin components and allowed hooks/ files (positive --stdin check)', () => {
    const cleanComponent = runEslintStdin(
      'apps/desktop/src/renderer/src/shell/CleanView.tsx',
      `export function CleanView({ label }: { label: string }) {\n  return <div>{label}</div>\n}\n`,
    )
    expect(cleanComponent.status, cleanComponent.stdout + cleanComponent.stderr).toBe(0)

    const hookAllowed = runEslintStdin(
      'apps/desktop/src/renderer/src/hooks/useSample.ts',
      `import { useEffect } from 'react'\nexport function useSample(cb: () => void) {\n  useEffect(() => {\n    cb()\n  }, [cb])\n}\n`,
    )
    expect(hookAllowed.status, hookAllowed.stdout + hookAllowed.stderr).toBe(0)
  }, 30_000)

  it('rejects bare useEffect imports and calls across guarded renderer UI paths (negative --stdin check)', () => {
    const bareCases = [
      {
        filename: 'apps/desktop/src/renderer/src/App.tsx',
        source: `import { useEffect } from 'react'\nexport function App() {\n  useEffect(() => {}, [])\n  return null\n}\n`,
      },
      {
        filename: 'apps/desktop/src/renderer/src/shell/BadShell.tsx',
        source: `import * as React from 'react'\nexport function BadShell() {\n  React.useEffect(() => {}, [])\n  return null\n}\n`,
      },
      {
        filename: 'apps/desktop/src/renderer/src/ontology/OntologyMainlinePage.tsx',
        source: `import { useEffect } from 'react'\nexport function OntologyMainlinePage() {\n  useEffect(() => {}, [])\n  return null\n}\n`,
      },
      {
        filename: 'apps/desktop/src/renderer/src/transfer/BadTransfer.tsx',
        source: `import * as React from 'react'\nexport function BadTransfer() {\n  React.useEffect(() => {}, [])\n  return null\n}\n`,
      },
    ]

    for (const item of bareCases) {
      const result = runEslintStdin(item.filename, item.source)
      expect(result.status, `expected eslint rejection for ${item.filename}`).not.toBe(0)
      expect(`${result.stdout}\n${result.stderr}`).toContain('no-restricted-syntax')
    }
  }, 30_000)
})
