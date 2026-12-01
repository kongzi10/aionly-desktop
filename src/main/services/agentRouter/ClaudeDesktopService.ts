import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

import { type ClaudeDesktopApplyRequest, type ClaudeDesktopStatus, isClaudeDesktopModel } from '@shared/agentRouter'

import { detectTargetInstallation } from './TargetInstallation'

export const CLAUDE_DESKTOP_PROFILE_ID = 'fa807aca-8ea7-4ba9-a100-000000000001'
const PROFILE_KEYS = [
  'inferenceProvider',
  'inferenceGatewayBaseUrl',
  'inferenceGatewayApiKey',
  'inferenceGatewayAuthScheme',
  'inferenceModels'
]
type Snapshot = (string | null)[]
interface Backup {
  version: 1
  targets: string[]
  before: Snapshot
  after: Snapshot
}

export function claudeDesktopConfigRoot(): string {
  if (process.platform === 'win32') return process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support')
  return process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
}

const revisionOf = (snapshot: Snapshot): string => createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')
const serialize = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`
const parse = (content: string | null): Record<string, unknown> => {
  if (content === null) return {}
  let value: unknown
  try {
    value = JSON.parse(content)
  } catch {
    throw new Error('INVALID_CONFIG')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_CONFIG')
  return value as Record<string, unknown>
}
const read = async (path: string): Promise<string | null> => {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export class ClaudeDesktopService {
  private paths: string[]
  private readonly configRoot: string
  private initialized = false
  private readonly backupRoot: string
  private readonly renameFile: typeof rename
  private queue: Promise<unknown> = Promise.resolve()

  constructor(options: { configRoot: string; backupRoot: string; rename?: typeof rename }) {
    this.configRoot = options.configRoot
    const library = join(options.configRoot, 'Claude-3p', 'configLibrary')
    this.paths = [
      join(options.configRoot, 'Claude', 'claude_desktop_config.json'),
      join(options.configRoot, 'Claude-3p', 'claude_desktop_config.json'),
      join(library, `${CLAUDE_DESKTOP_PROFILE_ID}.json`),
      join(library, '_meta.json')
    ]
    this.backupRoot = options.backupRoot
    this.renameFile = options.rename ?? rename
  }

  private async resolvePaths(): Promise<void> {
    if (this.initialized) return
    if (process.platform === 'win32') {
      const entries = await readdir(this.configRoot, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return []
        throw error
      })
      const names = entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
      const pick = (thirdParty: boolean) => {
        const standard = thirdParty ? 'Claude-3p' : 'Claude'
        return names.includes(standard)
          ? standard
          : (names.find((name) => name.startsWith('Claude') && name.includes('-3p') === thirdParty) ?? standard)
      }
      const library = join(this.configRoot, pick(true), 'configLibrary')
      this.paths = [
        join(this.configRoot, pick(false), 'claude_desktop_config.json'),
        join(this.configRoot, pick(true), 'claude_desktop_config.json'),
        join(library, `${CLAUDE_DESKTOP_PROFILE_ID}.json`),
        join(library, '_meta.json')
      ]
    }
    this.initialized = true
  }

  inspect(): Promise<ClaudeDesktopStatus> {
    return this.enqueue(() => this.status())
  }

  async apply(request: ClaudeDesktopApplyRequest, apiUrl: string): Promise<ClaudeDesktopStatus> {
    return (await this.applyWithBackup(request, apiUrl)).status
  }

  applyWithBackup(
    request: ClaudeDesktopApplyRequest,
    apiUrl: string
  ): Promise<{ status: ClaudeDesktopStatus; backupId: string }> {
    return this.enqueue(async () => {
      if (
        !request ||
        typeof request.apiKey !== 'string' ||
        !request.apiKey.trim() ||
        !Array.isArray(request.models) ||
        request.models.length === 0 ||
        request.models.length > 200 ||
        request.models.some((id) => typeof id !== 'string' || !isClaudeDesktopModel(id))
      )
        throw new Error('INVALID_REQUEST')
      const url = new URL(apiUrl)
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
        throw new Error('INVALID_REQUEST')
      const before = await this.snapshot()
      this.checkRevision(before, request.expectedRevision)
      const [normal, thirdParty, profile, meta] = before.map(parse)
      const entries = this.entries(meta)
      const entry = entries.find((entry) => entry.id === CLAUDE_DESKTOP_PROFILE_ID)
      if (entry) entry.name = 'AiOnly'
      else entries.push({ id: CLAUDE_DESKTOP_PROFILE_ID, name: 'AiOnly' })
      meta.entries = entries
      meta.appliedId = CLAUDE_DESKTOP_PROFILE_ID
      normal.deploymentMode = thirdParty.deploymentMode = '3p'
      Object.assign(profile, {
        inferenceProvider: 'gateway',
        inferenceGatewayBaseUrl: apiUrl.replace(/\/$/, ''),
        inferenceGatewayApiKey: request.apiKey,
        inferenceGatewayAuthScheme: 'bearer',
        inferenceModels: [...new Set(request.models)]
      })
      const backupId = await this.commit(before, [normal, thirdParty, profile, meta].map(serialize))
      return { status: await this.status(), backupId }
    })
  }

  restoreOfficial(expectedRevision: string): Promise<ClaudeDesktopStatus> {
    return this.enqueue(async () => {
      const before = await this.snapshot()
      this.checkRevision(before, expectedRevision)
      const [normal, thirdParty, profile, meta] = before.map(parse)
      const remaining = this.entries(meta).filter((entry) => entry.id !== CLAUDE_DESKTOP_PROFILE_ID)
      if (meta.entries !== undefined) meta.entries = remaining
      if (meta.appliedId === CLAUDE_DESKTOP_PROFILE_ID) {
        if (remaining.length) meta.appliedId = remaining[0].id
        else delete meta.appliedId
      }
      normal.deploymentMode = thirdParty.deploymentMode = '1p'
      for (const key of PROFILE_KEYS) delete profile[key]
      await this.commit(before, [
        serialize(normal),
        serialize(thirdParty),
        before[2] === null ? null : serialize(profile),
        before[3] === null ? null : serialize(meta)
      ])
      return this.status()
    })
  }

  restoreBackup(id: string, expectedRevision: string): Promise<ClaudeDesktopStatus> {
    return this.enqueue(async () => {
      if (typeof id !== 'string' || !/^\d+-[a-f0-9-]+\.json$/.test(id)) throw new Error('INVALID_REQUEST')
      const before = await this.snapshot()
      this.checkRevision(before, expectedRevision)
      const backup = this.parseBackup(await readFile(join(this.backupRoot, id), 'utf8'))
      await this.commit(before, backup.before)
      return this.status()
    })
  }

  private snapshot(): Promise<Snapshot> {
    return Promise.all(this.paths.map(read))
  }

  private checkRevision(snapshot: Snapshot, expected: string): void {
    if (typeof expected !== 'string' || revisionOf(snapshot) !== expected) throw new Error('REVISION_CONFLICT')
  }

  private entries(meta: Record<string, unknown>): Record<string, unknown>[] {
    if (meta.entries === undefined) return []
    if (
      !Array.isArray(meta.entries) ||
      meta.entries.some(
        (entry) => !entry || typeof entry !== 'object' || Array.isArray(entry) || typeof entry.id !== 'string'
      )
    )
      throw new Error('INVALID_CONFIG')
    return meta.entries as Record<string, unknown>[]
  }

  private async status(): Promise<ClaudeDesktopStatus> {
    const snapshot = await this.snapshot()
    let documents: Record<string, unknown>[] = [{}, {}, {}, {}]
    let invalidConfig = false
    try {
      documents = snapshot.map(parse)
      this.entries(documents[3])
    } catch {
      invalidConfig = true
    }
    const [normal, thirdParty, profile, meta] = documents
    const mode = invalidConfig
      ? 'other'
      : normal.deploymentMode === '3p' || thirdParty.deploymentMode === '3p'
        ? meta.appliedId === CLAUDE_DESKTOP_PROFILE_ID
          ? 'aionly'
          : 'other'
        : 'official'
    const names = await readdir(this.backupRoot).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    const backups = names
      .filter((id) => /^\d+-[a-f0-9-]+\.json$/.test(id))
      .sort()
      .reverse()
      .map((id) => ({ id, createdAt: new Date(Number(id.split('-')[0])).toISOString() }))
    return {
      installed: await detectTargetInstallation('claude-desktop'),
      supported: ['win32', 'darwin', 'linux'].includes(process.platform),
      revision: revisionOf(snapshot),
      configPath: this.paths[2],
      mode,
      invalidConfig,
      configured: snapshot.some((content) => content !== null),
      models:
        mode === 'aionly' && Array.isArray(profile.inferenceModels)
          ? profile.inferenceModels.filter((id): id is string => typeof id === 'string')
          : [],
      backups
    }
  }

  private async replace(path: string, content: string | null): Promise<void> {
    if (content === null) {
      await rm(path, { force: true })
      return
    }
    await mkdir(dirname(path), { recursive: true })
    const temp = `${path}.${randomUUID()}.tmp`
    try {
      await writeFile(temp, content, { encoding: 'utf8', mode: 0o600 })
      await this.renameFile(temp, path)
    } finally {
      await rm(temp, { force: true })
    }
  }

  private parseBackup(content: string): Backup {
    let backup: Backup
    try {
      backup = JSON.parse(content) as Backup
    } catch {
      throw new Error('INVALID_BACKUP')
    }
    if (!backup || typeof backup !== 'object') throw new Error('INVALID_BACKUP')
    if (
      backup.version !== 1 ||
      !Array.isArray(backup.targets) ||
      backup.targets.length !== this.paths.length ||
      backup.targets.some((path, index) => path !== this.paths[index]) ||
      ![backup.before, backup.after].every(
        (snapshot) =>
          Array.isArray(snapshot) &&
          snapshot.length === this.paths.length &&
          snapshot.every((value) => value === null || typeof value === 'string')
      )
    )
      throw new Error('INVALID_BACKUP')
    return backup
  }

  private async recover(): Promise<void> {
    const journal = join(this.backupRoot, 'pending.json')
    const content = await read(journal)
    if (content === null) return
    const backup = this.parseBackup(content)
    const current = await this.snapshot()
    // Never undo an external edit made after an interrupted operation.
    const conflict = current.some((value, index) => value !== backup.before[index] && value !== backup.after[index])
    for (let index = 0; index < this.paths.length; index++) {
      if (current[index] !== backup.before[index] && current[index] === backup.after[index])
        await this.replace(this.paths[index], backup.before[index])
    }
    await rm(journal)
    if (conflict) throw new Error('RECOVERY_CONFLICT')
  }

  private async commit(before: Snapshot, after: Snapshot): Promise<string> {
    if (!['win32', 'darwin', 'linux'].includes(process.platform)) throw new Error('UNSUPPORTED_PLATFORM')
    const payload = serialize({ version: 1, targets: this.paths, before, after } satisfies Backup)
    const id = `${Date.now()}-${randomUUID()}.json`
    await this.replace(join(this.backupRoot, id), payload)
    const journal = join(this.backupRoot, 'pending.json')
    await this.replace(journal, payload)
    try {
      this.checkRevision(await this.snapshot(), revisionOf(before))
      for (let index = 0; index < this.paths.length; index++) {
        if (before[index] !== after[index]) {
          if ((await read(this.paths[index])) !== before[index]) throw new Error('REVISION_CONFLICT')
          await this.replace(this.paths[index], after[index])
        }
      }
      if (revisionOf(await this.snapshot()) !== revisionOf(after)) throw new Error('VERIFY_FAILED')
      await rm(journal)
    } catch (error) {
      await this.recover()
      throw error
    }
    const status = await this.status()
    await Promise.all(
      status.backups
        .filter((backup) => backup.id !== id)
        .slice(9)
        .map((backup) => rm(join(this.backupRoot, backup.id)))
    )
    return id
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(async () => {
      await this.resolvePaths()
      await this.recover()
      return operation()
    })
    this.queue = result.catch(() => undefined)
    return result
  }
}
