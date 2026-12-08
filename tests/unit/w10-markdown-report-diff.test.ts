import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { IpcMainInvokeEvent } from 'electron'
import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'
import { renderPreparedMarkdownReport, type MarkdownReportProjection } from '@ontolearn/contracts'
import {
  registerDesktopIpc,
  type DesktopIpcDependencies,
} from '../../apps/desktop/src/main/desktop-ipc'
import { PreparedMarkdownReportFile } from '../../apps/desktop/src/main/project-transfer/prepared-report-file'

const WORKTREE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const VENV_PYTHON_POSIX = path.join(WORKTREE_ROOT, '.venv', 'bin', 'python')
const VENV_PYTHON_WIN = path.join(WORKTREE_ROOT, '.venv', 'Scripts', 'python.exe')
const PYTHON_BIN = existsSync(VENV_PYTHON_POSIX)
  ? VENV_PYTHON_POSIX
  : existsSync(VENV_PYTHON_WIN)
    ? VENV_PYTHON_WIN
    : 'python3'
const ENGINE_SRC = path.join(WORKTREE_ROOT, 'packages', 'engine', 'src')

const safeTextArb = fc
  .array(
    fc.oneof(
      fc.constantFrom('a', '中', '|', '\\', '\n', '\r\n', '<', '>', '`', '[', ']', ' ', '·'),
      fc.string({ minLength: 1, maxLength: 1 }),
    ),
    { minLength: 0, maxLength: 40 },
  )
  .map((parts) => parts.join(''))

const resultArb = fc.record({
  resultId: fc
    .array(fc.constantFrom('a', 'b', '-', '0', '1', '|'), {
      minLength: 1,
      maxLength: 16,
    })
    .map((parts) => parts.join('')),
  inputRevision: fc.integer({ min: 0, max: 20 }),
  semanticsVersion: fc.constantFrom('changeset-v1', 'behavior-v1', 'scenario-v1'),
  scope: safeTextArb,
  status: fc.constantFrom('current', 'stale', 'historical', 'failed', 'cancelled'),
  statusNote: safeTextArb.filter((s) => s.length > 0),
  summary: safeTextArb,
})

const attemptArb = fc.record({
  taskId: fc
    .array(fc.constantFrom('T', '0', '1', '-', '|'), {
      minLength: 1,
      maxLength: 12,
    })
    .map((parts) => parts.join('')),
  attemptId: fc
    .array(fc.constantFrom('a', '1', '\n'), { minLength: 1, maxLength: 12 })
    .map((parts) => parts.join('')),
  transferTask: fc.boolean(),
  operationCompleted: fc.boolean(),
  hint: fc.constantFrom('none', 'concept', 'operation', 'partial', 'full'),
  agentAssistance: fc.constantFrom('none', 'partial', 'full'),
  check: fc.record({
    status: fc.constantFrom('not-run', 'passed', 'failed', 'error'),
    evidenceRef: fc.option(fc.constant('ev-1|x'), { nil: null }),
    summary: safeTextArb,
  }),
  stageOutcomes: fc.array(safeTextArb, { maxLength: 2 }),
  independentTransferSuccess: fc.boolean(),
})

const projectionArb: fc.Arbitrary<MarkdownReportProjection> = fc.record({
  projectionVersion: fc.constant('ontolearn-report-v1' as const),
  projectId: fc.constantFrom('proj-1', 'proj|2'),
  title: safeTextArb.filter((s) => s.trim().length > 0),
  generatedAt: fc.constant('2026-12-03T12:00:00Z'),
  projectRevision: fc.integer({ min: 0, max: 30 }),
  goals: fc.array(safeTextArb, { maxLength: 3 }),
  competencyQuestions: fc.array(safeTextArb, { maxLength: 3 }),
  learning: fc.array(attemptArb, { maxLength: 3 }),
  ontologySummary: fc.array(safeTextArb, { maxLength: 3 }),
  dataSummary: fc.array(safeTextArb, { maxLength: 3 }),
  queryResults: fc.array(resultArb, { maxLength: 2 }),
  validationResults: fc.array(resultArb, { maxLength: 2 }),
  behaviorResults: fc.array(resultArb, { maxLength: 2 }),
  scenarioComparisons: fc.array(resultArb, { maxLength: 2 }),
  assumptions: fc.array(safeTextArb, { maxLength: 2 }),
  unresolved: fc.array(safeTextArb, { maxLength: 2 }),
})

describe('W10-2 cross-language Markdown report differential & atomic .md publication', () => {
  it('matches Python ontolearn_engine.transfer.report.render_markdown byte-for-byte across 30 generated projections', () => {
    const samples = fc.sample(projectionArb, { numRuns: 30, seed: 20261204 })
    const pyScript = [
      'import json, sys',
      'from ontolearn_engine.transfer.report import render_markdown',
      'items = json.loads(sys.stdin.read())',
      'sys.stdout.write(json.dumps([render_markdown(item) for item in items]))',
    ].join('\n')

    const run = spawnSync(PYTHON_BIN, ['-c', pyScript], {
      cwd: WORKTREE_ROOT,
      env: { ...process.env, PYTHONPATH: ENGINE_SRC },
      input: JSON.stringify(samples),
      encoding: 'utf8',
      timeout: 30_000,
    })
    expect(run.status, run.stderr).toBe(0)
    const pythonOutputs = JSON.parse(run.stdout) as string[]
    expect(pythonOutputs).toHaveLength(samples.length)

    for (let i = 0; i < samples.length; i++) {
      const tsOutput = renderPreparedMarkdownReport(samples[i]!)
      expect(tsOutput).toBe(pythonOutputs[i])
      expect(Buffer.from(tsOutput, 'utf8')).toEqual(Buffer.from(pythonOutputs[i]!, 'utf8'))
    }
  })

  it('publishes .md atomically without overwrite and rejects invalid extensions or existing targets', async () => {
    const sample = fc.sample(projectionArb, { numRuns: 1, seed: 42 })[0]!
    const root = await fs.mkdtemp(path.join(tmpdir(), 'ontolearn-md-test-'))
    const realRoot = await fs.realpath(root)
    try {
      const target = path.join(realRoot, 'a.md')
      const file = new PreparedMarkdownReportFile(sample)
      const first = await file.save(async () => ({ directory: realRoot, filename: 'a.md' }))
      expect(first.state).toBe('published')
      expect(first.cleanup).toBe('complete')
      const disk = await fs.readFile(target, 'utf8')
      expect(disk).toBe(renderPreparedMarkdownReport(sample))

      const duplicate = new PreparedMarkdownReportFile({ ...sample, title: 'Overwritten Title' })
      const second = await duplicate.save(async () => ({ directory: realRoot, filename: 'a.md' }))
      expect(second).toEqual({
        state: 'failed',
        code: 'REPORT_TARGET_EXISTS',
        cleanup: 'complete',
      })
      expect(await fs.readFile(target, 'utf8')).toBe(disk)

      const badExt = new PreparedMarkdownReportFile(sample)
      const third = await badExt.save(async () => ({ directory: realRoot, filename: 'bad.txt' }))
      expect(third).toEqual({
        state: 'failed',
        code: 'REPORT_DESTINATION_INVALID',
        cleanup: 'complete',
      })
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  })

  it('registers project:exportMarkdownReport with full IPC trust and mutation fences', async () => {
    type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>
    const trusted = {} as IpcMainInvokeEvent
    const foreign = {} as IpcMainInvokeEvent
    const denied = { ok: false, error: { code: 'PERMISSION_DENIED' } }
    const exportProjectMarkdownReport = vi.fn(async (args: unknown) => ({ ok: true, data: args }))
    const receive = vi.fn(async (work: () => Promise<unknown>) => ({
      value: await work(),
      receipt: {},
    }))
    const makeHandlers = (extra: Partial<DesktopIpcDependencies> = {}) => {
      const handlers = new Map<string, Handler>()
      registerDesktopIpc({
        ipcMain: { handle: (channel: string, fn: Handler) => handlers.set(channel, fn) },
        trusted: (event) => event === trusted,
        tasks: {} as DesktopIpcDependencies['tasks'],
        supervisor: {} as DesktopIpcDependencies['supervisor'],
        replies: {
          receive,
          binding: () => ({ engineSessionId: 'test' }),
        } as unknown as DesktopIpcDependencies['replies'],
        projects: {
          exportProjectMarkdownReport,
        } as unknown as DesktopIpcDependencies['projects'],
        ...extra,
      })
      return handlers
    }

    const normal = makeHandlers()
    const handler = normal.get('project:exportMarkdownReport')!
    expect(handler).toBeTypeOf('function')

    await expect(handler(foreign, { baseRevision: 0, operationId: 'op-1' })).resolves.toMatchObject(
      denied,
    )
    expect(exportProjectMarkdownReport).not.toHaveBeenCalled()

    for (const blocked of ['managementBlocked', 'restoreBlocked'] as const) {
      const blockedHandlers = makeHandlers({
        projects: {
          exportProjectMarkdownReport,
          [blocked]: true,
        } as unknown as DesktopIpcDependencies['projects'],
      })
      await expect(
        blockedHandlers.get('project:exportMarkdownReport')!(trusted, {
          baseRevision: 0,
          operationId: 'op-2',
        }),
      ).resolves.toMatchObject(denied)
    }

    const switchingHandlers = makeHandlers({
      library: { switching: true } as DesktopIpcDependencies['library'],
    })
    await expect(
      switchingHandlers.get('project:exportMarkdownReport')!(trusted, {
        baseRevision: 0,
        operationId: 'op-3',
      }),
    ).resolves.toMatchObject(denied)

    await expect(
      handler(trusted, { baseRevision: 0, operationId: 'op-4' }, { extra: true }),
    ).resolves.toMatchObject({
      deliveryVersion: 1,
      payload: { ok: false, error: { code: 'INVALID_REQUEST' } },
    })
    expect(exportProjectMarkdownReport).not.toHaveBeenCalled()

    await expect(handler(trusted, { baseRevision: 2, operationId: 'op-5' })).resolves.toMatchObject(
      {
        deliveryVersion: 1,
        payload: { ok: true, data: { baseRevision: 2, operationId: 'op-5' } },
      },
    )
    expect(exportProjectMarkdownReport).toHaveBeenCalledWith({
      baseRevision: 2,
      operationId: 'op-5',
    })
  })
})
