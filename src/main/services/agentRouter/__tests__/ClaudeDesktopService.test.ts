import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CLAUDE_DESKTOP_PROFILE_ID, ClaudeDesktopService } from '../ClaudeDesktopService'

vi.mock('../TargetInstallation', () => ({ detectTargetInstallation: vi.fn().mockResolvedValue(true) }))

describe('ClaudeDesktopService', () => {
  let root: string
  let service: ClaudeDesktopService
  let paths: string[]
  beforeEach(async () => {
    root = join(process.cwd(), '.tmp', `claude-desktop-${crypto.randomUUID()}`)
    service = new ClaudeDesktopService({ configRoot: root, backupRoot: join(root, 'backups') })
    paths = [
      join(root, 'Claude', 'claude_desktop_config.json'),
      join(root, 'Claude-3p', 'claude_desktop_config.json'),
      join(root, 'Claude-3p', 'configLibrary', `${CLAUDE_DESKTOP_PROFILE_ID}.json`),
      join(root, 'Claude-3p', 'configLibrary', '_meta.json')
    ]
  })
  afterEach(async () => rm(root, { recursive: true, force: true }))
  const request = (expectedRevision: string) => ({
    expectedRevision,
    apiKey: 'private-api-key',
    models: ['claude-sonnet-4-5']
  })
  const apply = async () => service.apply(request((await service.inspect()).revision), 'https://gateway.example')

  it('reports installation independently of missing configuration', async () => {
    expect(await service.inspect()).toMatchObject({ installed: true, configured: false })
  })

  it('creates a direct gateway profile and activates it without exposing the key in status', async () => {
    const result = await apply()
    expect(JSON.parse(await readFile(paths[0], 'utf8')).deploymentMode).toBe('3p')
    expect(JSON.parse(await readFile(paths[1], 'utf8')).deploymentMode).toBe('3p')
    expect(JSON.parse(await readFile(paths[2], 'utf8'))).toMatchObject({
      inferenceProvider: 'gateway',
      inferenceGatewayBaseUrl: 'https://gateway.example',
      inferenceGatewayApiKey: 'private-api-key',
      inferenceGatewayAuthScheme: 'bearer',
      inferenceModels: ['claude-sonnet-4-5']
    })
    expect(JSON.parse(await readFile(paths[3], 'utf8'))).toMatchObject({
      appliedId: CLAUDE_DESKTOP_PROFILE_ID,
      entries: [{ id: CLAUDE_DESKTOP_PROFILE_ID, name: 'AiOnly' }]
    })
    expect(result.mode).toBe('aionly')
    expect(result.backups).toHaveLength(1)
    expect(JSON.stringify(result)).not.toContain('private-api-key')
  })

  it('preserves other profiles and unrelated settings when applying and restoring official mode', async () => {
    await mkdir(join(root, 'Claude-3p', 'configLibrary'), { recursive: true })
    await mkdir(join(root, 'Claude'), { recursive: true })
    await writeFile(paths[0], JSON.stringify({ mcpServers: { demo: {} }, deploymentMode: '1p' }))
    await writeFile(paths[2], JSON.stringify({ toolSearchEnabled: true }))
    await writeFile(
      paths[3],
      JSON.stringify({ entries: [{ id: 'other', name: 'Other' }], appliedId: 'other', extra: true })
    )
    const status = await apply()
    const official = await service.restoreOfficial(status.revision)
    expect(official.mode).toBe('official')
    expect(JSON.parse(await readFile(paths[0], 'utf8'))).toEqual({ mcpServers: { demo: {} }, deploymentMode: '1p' })
    expect(JSON.parse(await readFile(paths[2], 'utf8'))).toEqual({ toolSearchEnabled: true })
    expect(JSON.parse(await readFile(paths[3], 'utf8'))).toEqual({
      entries: [{ id: 'other', name: 'Other' }],
      appliedId: 'other',
      extra: true
    })
  })

  it('restores original bytes and missing files from a backup', async () => {
    await mkdir(join(root, 'Claude'), { recursive: true })
    const original = '{ "deploymentMode" : "1p", "custom": true }\n'
    await writeFile(paths[0], original)
    const status = await apply()
    await service.restoreBackup(status.backups[0].id, status.revision)
    expect(await readFile(paths[0], 'utf8')).toBe(original)
    for (const path of paths.slice(1)) await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('keeps backup restoration available when a configuration is malformed', async () => {
    await apply()
    await writeFile(paths[2], '{"inferenceGatewayApiKey":private-api-key}')
    const status = await service.inspect()
    expect(status.invalidConfig).toBe(true)
    expect(JSON.stringify(status)).not.toContain('private-api-key')
    await expect(service.apply(request(status.revision), 'https://gateway.example')).rejects.toThrow('INVALID_CONFIG')
    expect((await service.restoreBackup(status.backups[0].id, status.revision)).mode).toBe('official')
  })

  it('refuses malformed shared configuration and stale revisions without overwriting it', async () => {
    const status = await service.inspect()
    await mkdir(join(root, 'Claude'), { recursive: true })
    await writeFile(paths[0], '{broken')
    await expect(service.apply(request(status.revision), 'https://gateway.example')).rejects.toThrow()
    expect(await readFile(paths[0], 'utf8')).toBe('{broken')
    await writeFile(paths[0], '{}')
    await expect(service.apply(request(status.revision), 'https://gateway.example')).rejects.toThrow(
      'REVISION_CONFLICT'
    )
  })

  it.each([[], ['gpt-5'], ['claude-sonnet-'], ['claude-3-5-sonnet']].map((models) => ({ models })))(
    'rejects unsupported model lists $models',
    async ({ models }) => {
      await expect(
        service.apply({ ...request((await service.inspect()).revision), models }, 'https://gateway.example')
      ).rejects.toThrow('INVALID_REQUEST')
      await expect(readFile(paths[0])).rejects.toMatchObject({ code: 'ENOENT' })
    }
  )

  it('rejects invalid metadata and backup traversal', async () => {
    await mkdir(join(root, 'Claude-3p', 'configLibrary'), { recursive: true })
    await writeFile(paths[3], '{"entries":{}}')
    await expect(apply()).rejects.toThrow()
    await expect(service.restoreBackup('../outside.json', 'revision')).rejects.toThrow()
  })

  it('rolls back a partial write and leaves no partially enabled route', async () => {
    let replacements = 0
    const failingRename = vi.fn(async (...args: Parameters<typeof rename>) => {
      if (args[1] === paths[1] && ++replacements === 1) throw new Error('disk full')
      return rename(...args)
    })
    service = new ClaudeDesktopService({ configRoot: root, backupRoot: join(root, 'backups'), rename: failingRename })
    await expect(apply()).rejects.toThrow('disk full')
    for (const path of paths) await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' })
    expect((await service.inspect()).mode).toBe('official')
  })

  it('preserves an external edit made between target replacements', async () => {
    const external = '{"deploymentMode":"1p","external":true}'
    const concurrentRename = vi.fn(async (...args: Parameters<typeof rename>) => {
      await rename(...args)
      if (args[1] === paths[0]) {
        await mkdir(join(root, 'Claude-3p'), { recursive: true })
        await writeFile(paths[1], external)
      }
    })
    service = new ClaudeDesktopService({
      configRoot: root,
      backupRoot: join(root, 'backups'),
      rename: concurrentRename
    })
    await expect(apply()).rejects.toThrow('RECOVERY_CONFLICT')
    expect(await readFile(paths[1], 'utf8')).toBe(external)
    await expect(readFile(paths[0])).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('recovers an interrupted operation when the service restarts', async () => {
    await apply()
    const after = await Promise.all(paths.map((path) => readFile(path, 'utf8')))
    await writeFile(
      join(root, 'backups', 'pending.json'),
      JSON.stringify({ version: 1, targets: paths, before: [null, null, null, null], after })
    )
    const restarted = new ClaudeDesktopService({ configRoot: root, backupRoot: join(root, 'backups') })
    expect((await restarted.inspect()).mode).toBe('official')
    for (const path of paths) await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('does not overwrite an external edit during crash recovery', async () => {
    await apply()
    const after = await Promise.all(paths.map((path) => readFile(path, 'utf8')))
    await writeFile(
      join(root, 'backups', 'pending.json'),
      JSON.stringify({ version: 1, targets: paths, before: [null, null, null, null], after })
    )
    const external = '{"deploymentMode":"1p","external":true}'
    await writeFile(paths[0], external)
    await expect(service.inspect()).rejects.toThrow('RECOVERY_CONFLICT')
    expect(await readFile(paths[0], 'utf8')).toBe(external)
    // A conflict preserves the external edit, but must not lock out every future action.
    const status = await service.inspect()
    expect(status.mode).toBe('official')
    await service.restoreBackup(status.backups[0].id, status.revision)
  })

  it('finds existing Windows Claude variant directories', async () => {
    if (process.platform !== 'win32') return
    await mkdir(join(root, 'ClaudePreview'), { recursive: true })
    await mkdir(join(root, 'ClaudePreview-3p'), { recursive: true })
    const status = await service.inspect()
    expect(status.configPath).toContain('ClaudePreview-3p')
    await service.apply(request(status.revision), 'https://gateway.example')
    expect(
      JSON.parse(await readFile(join(root, 'ClaudePreview', 'claude_desktop_config.json'), 'utf8')).deploymentMode
    ).toBe('3p')
  })

  it('retains only ten backups and serializes conflicting mutations', async () => {
    for (let index = 0; index < 11; index++) await apply()
    const status = await service.inspect()
    expect(status.backups).toHaveLength(10)
    const operations = await Promise.allSettled([
      service.restoreOfficial(status.revision),
      service.restoreOfficial(status.revision)
    ])
    expect(operations.map(({ status }) => status)).toEqual(['fulfilled', 'rejected'])
  })
})
