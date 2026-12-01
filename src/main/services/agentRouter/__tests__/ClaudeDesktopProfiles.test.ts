import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ClaudeDesktopProfiles } from '../ClaudeDesktopProfiles'
import { ClaudeDesktopService } from '../ClaudeDesktopService'
import { JsonFileStore } from '../JsonFileStore'

vi.mock('../TargetInstallation', () => ({ detectTargetInstallation: vi.fn().mockResolvedValue(true) }))

describe('Claude Desktop account profiles', () => {
  let root: string
  let profiles: ClaudeDesktopProfiles
  let desktop: ClaudeDesktopService
  const request = (name: string) => ({
    name,
    apiKey: 'private-key',
    models: ['claude-sonnet-5'],
    accessMode: 'api' as const,
    credentialName: 'API'
  })
  beforeEach(async () => {
    root = join(process.cwd(), '.tmp', `desktop-profiles-${crypto.randomUUID()}`)
    profiles = new ClaudeDesktopProfiles(root)
    desktop = new ClaudeDesktopService({ configRoot: join(root, 'client'), backupRoot: join(root, 'backups') })
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })
  it('preserves multiple drafts including concurrent saves and isolates accounts', async () => {
    const saved = await Promise.all([profiles.save('a', request('one')), profiles.save('a', request('two'))])
    expect(new Set(saved.map((p) => p.id)).size).toBe(2)
    expect((await new ClaudeDesktopProfiles(root).list('a')).profiles.map((p) => p.name)).toEqual(['one', 'two'])
    expect((await profiles.list('b')).profiles).toEqual([])
    expect(await desktop.inspect()).toMatchObject({ configured: false })
    expect(JSON.stringify(await profiles.list('a'))).not.toContain('private-key')
  })
  it('edits only the selected draft and rejects foreign IDs without applying', async () => {
    const first = await profiles.save('a', request('one'))
    const second = await profiles.save('a', request('two'))
    await profiles.save('a', { ...request('edited'), profileId: first.id })
    expect((await profiles.list('a')).profiles.map((p) => p.name)).toEqual(['edited', 'two'])
    await expect(profiles.save('b', { ...request('stolen'), profileId: second.id })).rejects.toThrow()
    await expect(
      profiles.apply('b', second.id, (await desktop.inspect()).revision, desktop, 'https://example.com')
    ).rejects.toThrow()
  })
  it('applies a selected draft and keeps deleting drafts independent from client files', async () => {
    const first = await profiles.save('a', request('one'))
    const second = await profiles.save('a', { ...request('two'), models: ['claude-opus-5'] })
    const result = await profiles.apply(
      'a',
      second.id,
      (await desktop.inspect()).revision,
      desktop,
      'https://example.com'
    )
    expect(result.models).toEqual(['claude-opus-5'])
    expect(await profiles.list('a')).toMatchObject({ activeProfileId: second.id, appliedRevision: result.revision })
    expect((await profiles.list('b')).activeProfileId).toBeUndefined()
    const before = await readFile(result.configPath, 'utf8')
    await profiles.remove('a', second.id)
    expect((await profiles.list('a')).profiles.map((p) => p.id)).toEqual([first.id])
    expect((await profiles.list('a')).activeProfileId).toBeUndefined()
    expect(await readFile(result.configPath, 'utf8')).toBe(before)
  })
  it('editing an active draft leaves client configuration unchanged until another apply', async () => {
    const draft = await profiles.save('a', request('one'))
    const applied = await profiles.apply(
      'a',
      draft.id,
      (await desktop.inspect()).revision,
      desktop,
      'https://example.com'
    )
    await profiles.save('a', {
      ...request('edited'),
      profileId: draft.id,
      apiKey: 'replacement-key',
      models: ['claude-opus-5']
    })
    expect((await desktop.inspect()).revision).toBe(applied.revision)
    expect((await profiles.list('a')).activeProfileId).toBeUndefined()
    const next = await profiles.apply('a', draft.id, applied.revision, desktop, 'https://example.com')
    expect(JSON.parse(await readFile(next.configPath, 'utf8')).inferenceGatewayApiKey).toBe('replacement-key')
    await expect(profiles.remove('b', draft.id)).rejects.toThrow('PROFILE_NOT_FOUND')
  })

  it('does not mark a failed or stale apply as active', async () => {
    const draft = await profiles.save('a', request('one'))
    await expect(profiles.apply('a', draft.id, 'stale', desktop, 'https://example.com')).rejects.toThrow(
      'REVISION_CONFLICT'
    )
    expect((await profiles.list('a')).activeProfileId).toBeUndefined()
  })

  it('restores client files when saving active profile state fails', async () => {
    const draft = await profiles.save('a', { ...request('one'), sourceCredentialId: 'api-2' })
    expect((await profiles.list('a')).profiles[0].sourceCredentialId).toBe('api-2')
    const before = await desktop.inspect()
    const write = vi.spyOn(JsonFileStore.prototype as any, 'write').mockRejectedValueOnce(new Error('disk full'))
    try {
      await expect(profiles.apply('a', draft.id, before.revision, desktop, 'https://example.com')).rejects.toThrow(
        'disk full'
      )
    } finally {
      write.mockRestore()
    }
    expect((await desktop.inspect()).revision).toBe(before.revision)
    expect((await profiles.list('a')).activeProfileId).toBeUndefined()
  })

  it('reports partial success when an external edit prevents rollback', async () => {
    const draft = await profiles.save('a', request('one'))
    const before = await desktop.inspect()
    const write = vi.spyOn(JsonFileStore.prototype as any, 'write').mockImplementationOnce(async () => {
      const current = await desktop.inspect()
      const { writeFile } = await import('node:fs/promises')
      await writeFile(current.configPath, '{"external":true}')
      throw new Error('disk full')
    })
    try {
      await expect(profiles.apply('a', draft.id, before.revision, desktop, 'https://example.com')).rejects.toThrow(
        'CLAUDE_DESKTOP_PARTIAL_APPLY'
      )
    } finally {
      write.mockRestore()
    }
    expect(JSON.parse(await readFile((await desktop.inspect()).configPath, 'utf8'))).toEqual({ external: true })
  })
})
