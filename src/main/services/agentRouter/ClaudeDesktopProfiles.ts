import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'

import {
  type ClaudeDesktopProfile,
  type ClaudeDesktopProfileLibrary,
  isClaudeDesktopModel,
  type SaveClaudeDesktopProfileRequest
} from '@shared/agentRouter'

import { AgentCredentialSnapshotStore } from './AgentCredentialSnapshotStore'
import type { ClaudeDesktopService } from './ClaudeDesktopService'
import { JsonFileStore } from './JsonFileStore'

class LibraryStore extends JsonFileStore<ClaudeDesktopProfileLibrary> {
  constructor(path: string) {
    super(path)
  }
  get() {
    return this.read({ version: 1, profiles: [] })
  }
  save(library: ClaudeDesktopProfileLibrary) {
    return this.write(library)
  }
}

export class ClaudeDesktopProfiles {
  private readonly credentials: AgentCredentialSnapshotStore
  private readonly queues = new Map<string, Promise<unknown>>()
  constructor(private readonly root: string) {
    this.credentials = new AgentCredentialSnapshotStore(root)
  }

  private store(accountId: string) {
    if (!accountId?.trim()) throw new Error('INVALID_ACCOUNT')
    return new LibraryStore(
      join(this.root, 'routes', createHash('sha256').update(accountId).digest('hex'), 'claude-desktop.json')
    )
  }

  list(accountId: string) {
    return this.store(accountId).get()
  }

  private enqueue<T>(accountId: string, operation: (store: LibraryStore) => Promise<T>): Promise<T> {
    const store = this.store(accountId)
    const result = (this.queues.get(accountId) ?? Promise.resolve()).then(() => operation(store))
    this.queues.set(
      accountId,
      result.catch(() => undefined)
    )
    return result
  }

  save(accountId: string, request: SaveClaudeDesktopProfileRequest): Promise<ClaudeDesktopProfile> {
    return this.enqueue(accountId, async (store) => {
      if (
        !request.name?.trim() ||
        !request.apiKey?.trim() ||
        !request.credentialName?.trim() ||
        !['api', 'tokenPlan'].includes(request.accessMode) ||
        (request.accessMode === 'tokenPlan') !== Boolean(request.tokenPlanId) ||
        !Array.isArray(request.models) ||
        !request.models.length ||
        request.models.length > 200 ||
        request.models.some((id) => typeof id !== 'string' || !isClaudeDesktopModel(id))
      )
        throw new Error('INVALID_REQUEST')
      const library = await store.get()
      const previous = request.profileId ? library.profiles.find((p) => p.id === request.profileId) : undefined
      if (request.profileId && !previous) throw new Error('PROFILE_NOT_FOUND')
      const credentialId = await this.credentials.create(accountId, 'claude-desktop', request.apiKey)
      const profile: ClaudeDesktopProfile = {
        id: previous?.id ?? randomUUID(),
        name: request.name.trim(),
        credentialId,
        credentialName: request.credentialName,
        sourceCredentialId: request.sourceCredentialId,
        accessMode: request.accessMode,
        tokenPlanId: request.tokenPlanId,
        models: [...new Set(request.models)]
      }
      try {
        await store.save({
          ...library,
          profiles: previous
            ? library.profiles.map((p) => (p.id === profile.id ? profile : p))
            : [...library.profiles, profile],
          ...(library.activeProfileId === profile.id ? { activeProfileId: undefined, appliedRevision: undefined } : {})
        })
      } catch (error) {
        await this.credentials.remove(accountId, 'claude-desktop', credentialId)
        throw error
      }
      if (previous) await this.credentials.remove(accountId, 'claude-desktop', previous.credentialId)
      return profile
    })
  }

  remove(accountId: string, profileId: string) {
    return this.enqueue(accountId, async (store) => {
      const library = await store.get()
      const profile = library.profiles.find((p) => p.id === profileId)
      if (!profile) throw new Error('PROFILE_NOT_FOUND')
      await store.save({
        ...library,
        profiles: library.profiles.filter((p) => p.id !== profileId),
        ...(library.activeProfileId === profileId ? { activeProfileId: undefined, appliedRevision: undefined } : {})
      })
      await this.credentials.remove(accountId, 'claude-desktop', profile.credentialId)
    })
  }

  apply(accountId: string, profileId: string, expectedRevision: string, desktop: ClaudeDesktopService, apiUrl: string) {
    return this.enqueue(accountId, async (store) => {
      const library = await store.get()
      const profile = library.profiles.find((p) => p.id === profileId)
      if (!profile) throw new Error('PROFILE_NOT_FOUND')
      const apiKey = await this.credentials.resolve(accountId, 'claude-desktop', profile.credentialId)
      const { status, backupId } = await desktop.applyWithBackup(
        { expectedRevision, apiKey, models: profile.models },
        apiUrl
      )
      try {
        await store.save({ ...library, activeProfileId: profile.id, appliedRevision: status.revision })
      } catch (error) {
        try {
          await desktop.restoreBackup(backupId, status.revision)
        } catch (rollbackError) {
          throw new Error('CLAUDE_DESKTOP_PARTIAL_APPLY', { cause: rollbackError })
        }
        throw error
      }
      return status
    })
  }
}
