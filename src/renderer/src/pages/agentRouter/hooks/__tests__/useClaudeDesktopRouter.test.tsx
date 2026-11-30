import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useClaudeDesktopRouter } from '../useClaudeDesktopRouter'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@logger', () => ({ loggerService: { warn: vi.fn() } }))
const status = {
  supported: true,
  revision: 'r1',
  mode: 'aionly',
  configPath: '/mock/profile.json',
  models: [],
  backups: []
}
const draft = {
  id: 'p1',
  name: 'One',
  credentialId: 'c1',
  credentialName: 'API',
  accessMode: 'api',
  models: ['claude-sonnet-5']
}
const library = { version: 1, profiles: [draft], activeProfileId: 'p1', appliedRevision: 'r1' }
const callbacks = () => ({ onApplied: vi.fn(), onSaved: vi.fn(), onError: vi.fn() })

describe('useClaudeDesktopRouter', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        agentRouter: {
          inspectClaudeDesktop: vi.fn().mockResolvedValue(status),
          listClaudeDesktopProfiles: vi.fn().mockResolvedValue(library),
          saveClaudeDesktopProfile: vi.fn().mockResolvedValue(draft),
          deleteClaudeDesktopProfile: vi.fn().mockResolvedValue(undefined),
          applyClaudeDesktop: vi.fn().mockResolvedValue(status),
          restoreClaudeDesktopOfficial: vi.fn().mockResolvedValue(status),
          restoreClaudeDesktopBackup: vi.fn().mockResolvedValue(status)
        }
      }
    })
  })
  it('saves without applying and applies by account and profile ID only', async () => {
    const cb = callbacks()
    const { result } = renderHook(() => useClaudeDesktopRouter({ accountId: 'a', ...cb }))
    await waitFor(() => expect(result.current.activeProfileId).toBe('p1'))
    const request = {
      name: 'New',
      credentialName: 'API',
      accessMode: 'api' as const,
      apiKey: 'secret',
      models: ['claude-sonnet-5']
    }
    await act(async () => {
      await result.current.saveDraft(request)
    })
    expect(window.api.agentRouter.saveClaudeDesktopProfile).toHaveBeenCalledWith('a', request)
    expect(window.api.agentRouter.applyClaudeDesktop).not.toHaveBeenCalled()
    expect(cb.onSaved).toHaveBeenCalledOnce()
    await act(async () => {
      await result.current.apply('p1')
    })
    expect(window.api.agentRouter.applyClaudeDesktop).toHaveBeenCalledWith({
      accountId: 'a',
      profileId: 'p1',
      expectedRevision: 'r1'
    })
    expect(cb.onApplied).toHaveBeenCalledOnce()
  })
  it('hides old account data immediately and discards its late refresh', async () => {
    const { result, rerender } = renderHook(({ accountId }) => useClaudeDesktopRouter({ accountId, ...callbacks() }), {
      initialProps: { accountId: 'a' }
    })
    await waitFor(() => expect(result.current.library.profiles).toHaveLength(1))
    let resolveOld!: (value: any) => void
    let resolveNew!: (value: any) => void
    vi.mocked(window.api.agentRouter.listClaudeDesktopProfiles)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveNew = resolve
          })
      )
    let pending!: Promise<void>
    act(() => {
      pending = result.current.refresh()
    })
    rerender({ accountId: 'b' })
    expect(result.current.library.profiles).toEqual([])
    expect(result.current.activeProfileId).toBeUndefined()
    await act(async () => {
      resolveNew({ version: 1, profiles: [] })
    })
    await act(async () => {
      resolveOld(library)
      await pending
    })
    expect(result.current.library.profiles).toEqual([])
  })
  it('does not call old account callbacks after an in-flight save completes', async () => {
    const cb = callbacks()
    const { result, rerender } = renderHook(({ accountId }) => useClaudeDesktopRouter({ accountId, ...cb }), {
      initialProps: { accountId: 'a' }
    })
    await waitFor(() => expect(result.current.library.profiles).toHaveLength(1))
    let finish!: (value: any) => void
    vi.mocked(window.api.agentRouter.saveClaudeDesktopProfile).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    let pending: any
    act(() => {
      pending = result.current.saveDraft({
        name: 'New',
        credentialName: 'API',
        accessMode: 'api',
        apiKey: 'secret',
        models: ['claude-sonnet-5']
      })
    })
    rerender({ accountId: 'b' })
    await act(async () => {
      finish(draft)
      await pending
    })
    expect(cb.onSaved).not.toHaveBeenCalled()
    expect(cb.onError).not.toHaveBeenCalled()
  })
  it('does not claim a local configuration changed by another account as active', async () => {
    vi.mocked(window.api.agentRouter.inspectClaudeDesktop).mockResolvedValue({ ...status, revision: 'external' } as any)
    const { result } = renderHook(() => useClaudeDesktopRouter({ accountId: 'a', ...callbacks() }))
    await waitFor(() => expect(result.current.status?.revision).toBe('external'))
    expect(result.current.activeProfileId).toBeUndefined()
  })
  it('refreshes on conflict without automatically overwriting or claiming success', async () => {
    const cb = callbacks()
    const { result } = renderHook(() => useClaudeDesktopRouter({ accountId: 'a', ...cb }))
    await waitFor(() => expect(result.current.status?.revision).toBe('r1'))
    vi.mocked(window.api.agentRouter.applyClaudeDesktop).mockRejectedValueOnce(new Error('REVISION_CONFLICT'))
    await act(async () => {
      await result.current.apply('p1')
    })
    expect(cb.onError).toHaveBeenCalledWith(new Error('agentRouter.claudeDesktop.revisionConflict'))
    expect(cb.onApplied).not.toHaveBeenCalled()
    expect(window.api.agentRouter.applyClaudeDesktop).toHaveBeenCalledTimes(1)
  })
})
