import type { FSWatcher } from 'node:fs'

import { describe, expect, it, vi } from 'vitest'

import { ConfigFileWatcher } from '../ConfigFileWatcher'

describe('ConfigFileWatcher', () => {
  it('recovers a missing-directory watcher on refresh and preserves an active watcher', async () => {
    const changed = vi.fn()
    let listener: ((eventType: string, fileName: string | Buffer | null) => void) | undefined
    const fsWatcher = { close: vi.fn(), once: vi.fn() } as unknown as FSWatcher
    const createWatcher = vi
      .fn((_, nextListener) => {
        listener = nextListener
        return fsWatcher
      })
      .mockImplementationOnce(() => {
        throw Object.assign(new Error('Directory does not exist'), { code: 'ENOENT' })
      })
    const watcher = new ConfigFileWatcher(changed, 10, createWatcher)
    const configPath = 'C:/Users/test/.workbuddy/models.json'
    expect(watcher.watch(configPath)).toBe(false)
    expect(watcher.ensureWatching(configPath)).toBe(true)
    listener?.('change', 'models.json')
    expect(watcher.ensureWatching(configPath)).toBe(true)
    expect(createWatcher).toHaveBeenCalledTimes(2)
    expect(fsWatcher.close).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1))
    watcher.close()
  })

  it('notifies when the configured file changes and ignores sibling files', async () => {
    const changed = vi.fn()
    let listener: ((eventType: string, fileName: string | Buffer | null) => void) | undefined
    const fsWatcher = { close: vi.fn(), once: vi.fn() } as unknown as FSWatcher
    const createWatcher = vi.fn((_, nextListener) => {
      listener = nextListener
      return fsWatcher
    })
    const watcher = new ConfigFileWatcher(changed, 10, createWatcher)
    expect(watcher.watch('C:/Users/test/.workbuddy/models.json')).toBe(true)

    listener?.('change', 'other.json')
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(changed).not.toHaveBeenCalled()

    listener?.('rename', 'models.json')
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1))
    watcher.close()
    expect(fsWatcher.close).toHaveBeenCalled()
  })
})
