import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { safeError, type BridgeResult } from '@ontolearn/contracts'
import {
  useProjectLifecycle,
  type ProjectLifecycleState,
} from '../../apps/desktop/src/renderer/src/hooks/useProjectLifecycle'
import { useWorkspaceRouting } from '../../apps/desktop/src/renderer/src/hooks/useWorkspaceRouting'

const project = { projectId: 'new-project', projectRevision: 1, inputSnapshotId: 'initial' }
const ok = <T>(data: T): BridgeResult<T> => ({ ok: true, data })

// Capture the real hook's actions. Server rendering runs no effects, so initialize
// the controller explicitly and exclude its startup request from creation counts.
async function setup(managed: boolean) {
  const bridge = {
    createBlankProject: vi.fn(async () => ok(project)),
    createExampleProject: vi.fn(async () => ok(project)),
    openProject: vi.fn(async () => ok(project)),
    getProjectCatalog: vi.fn(async () => ok({ items: [project] })),
    getPendingProjectManagementOperations: async () => ok([]),
    getProjectManagementCatalog: vi.fn(async () => ok({ items: [project] })),
    getProjectManagementState: vi.fn(async () => ok(project)),
    restoreTasks: vi.fn(async () => ok({ project, generation: 1, jobs: [] })),
    onTaskUpdate: () => () => {},
  }
  vi.stubGlobal('window', {
    ontolearn: managed ? bridge : { ...bridge, getProjectManagementState: undefined },
  })
  const capture = vi.fn<(state: ProjectLifecycleState) => void>()
  function Harness() {
    capture(useProjectLifecycle({ routing: useWorkspaceRouting() }))
    return null
  }
  renderToStaticMarkup(createElement(Harness))
  const [state] = capture.mock.calls[0]
  await state.management?.initialize()
  bridge.getProjectManagementCatalog.mockClear()
  return { bridge, state }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('project creation refreshes the visible catalog', () => {
  it.each([false, true])('uses only management when available (example=%s)', async (example) => {
    const { bridge, state } = await setup(true)
    bridge.getProjectCatalog.mockRejectedValueOnce(new Error('unused legacy route'))
    await expect(state.createProject(example, { name: 'local' })).resolves.toBe(project.projectId)
    expect(bridge.createBlankProject).toHaveBeenCalledTimes(example ? 0 : 1)
    expect(bridge.createExampleProject).toHaveBeenCalledTimes(example ? 1 : 0)
    expect(bridge.getProjectCatalog).not.toHaveBeenCalled()
    expect(bridge.getProjectManagementCatalog).toHaveBeenCalledExactlyOnceWith({
      state: 'active',
      pageSize: 50,
      cursor: null,
    })
    expect(bridge.getProjectManagementState).toHaveBeenCalledTimes(1)
    expect(bridge.restoreTasks).toHaveBeenCalledTimes(1)
    expect(state.hasProjectReadyForDraft()).toBe(true)
  })

  it.each([false, true])(
    'keeps the legacy first page without management (example=%s)',
    async (example) => {
      const { bridge, state } = await setup(false)
      await expect(state.createProject(example, { name: 'local' })).resolves.toBe(project.projectId)
      expect(bridge.getProjectCatalog).toHaveBeenCalledExactlyOnceWith({
        pageSize: 64,
        cursor: null,
      })
      expect(bridge.getProjectManagementCatalog).not.toHaveBeenCalled()
      expect(bridge.restoreTasks).toHaveBeenCalledTimes(1)
    },
  )

  it.each([false, true])(
    'refreshes after refused open without selecting or restoring (managed=%s)',
    async (managed) => {
      const { bridge, state } = await setup(managed)
      bridge.openProject.mockResolvedValueOnce({ ok: false, error: safeError(undefined) })
      await expect(state.createProject(true)).resolves.toBeUndefined()
      expect(bridge.getProjectCatalog).toHaveBeenCalledTimes(managed ? 0 : 1)
      expect(bridge.getProjectManagementCatalog).toHaveBeenCalledTimes(managed ? 1 : 0)
      expect(bridge.getProjectManagementState).not.toHaveBeenCalled()
      expect(bridge.restoreTasks).not.toHaveBeenCalled()
      expect(state.hasProjectReadyForDraft()).toBe(false)
    },
  )

  it('retains management errors without falling back to the hidden catalog', async () => {
    const { bridge, state } = await setup(true)
    bridge.getProjectManagementCatalog.mockRejectedValueOnce(new Error('interrupted'))
    await expect(state.createProject(true)).resolves.toBe(project.projectId)
    expect(state.management?.getSnapshot().error).toEqual(safeError(undefined))
    expect(state.management?.getSnapshot().selected).toEqual(project)
    expect(bridge.getProjectCatalog).not.toHaveBeenCalled()
    expect(bridge.restoreTasks).toHaveBeenCalledTimes(1)
  })

  it('keeps a rejected legacy request on the original failure path', async () => {
    const { bridge, state } = await setup(false)
    bridge.getProjectCatalog.mockRejectedValueOnce(new Error('interrupted'))
    await expect(state.createProject(true)).resolves.toBeUndefined()
    expect(bridge.getProjectCatalog).toHaveBeenCalledTimes(1)
    expect(bridge.restoreTasks).not.toHaveBeenCalled()
    expect(state.reportWorkspace().unresolved).toBe(false)
  })
})
