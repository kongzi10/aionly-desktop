import { loggerService } from '@logger'
import type {
  ClaudeDesktopProfileLibrary,
  ClaudeDesktopStatus,
  SaveClaudeDesktopProfileRequest
} from '@shared/agentRouter'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

const EMPTY_LIBRARY: ClaudeDesktopProfileLibrary = { version: 1, profiles: [] }

export const useClaudeDesktopRouter = ({
  accountId,
  onError,
  onApplied,
  onSaved
}: {
  accountId: string
  onError: (error: unknown) => void
  onApplied: () => void
  onSaved: () => void
}) => {
  const { t } = useTranslation()
  const ownerRef = useRef({ accountId })
  if (ownerRef.current.accountId !== accountId) ownerRef.current = { accountId }
  const owner = ownerRef.current
  const [data, setData] = useState<{
    owner: typeof owner
    status: ClaudeDesktopStatus
    library: ClaudeDesktopProfileLibrary
  }>()
  const [busyOwner, setBusyOwner] = useState<typeof owner>()
  const [refreshOwner, setRefreshOwner] = useState<typeof owner>()
  const [failedOwner, setFailedOwner] = useState<typeof owner>()
  const lock = useRef<typeof owner | undefined>(undefined)
  const current = data?.owner === owner ? data : undefined

  const refresh = useCallback(async () => {
    if (!accountId || ownerRef.current !== owner) return
    setRefreshOwner(owner)
    try {
      const [status, library] = await Promise.all([
        window.api.agentRouter.inspectClaudeDesktop(),
        window.api.agentRouter.listClaudeDesktopProfiles(accountId)
      ])
      if (ownerRef.current !== owner) return
      setData({ owner, status, library })
      setFailedOwner(undefined)
    } catch (error) {
      if (ownerRef.current !== owner) return
      setFailedOwner(owner)
      setData(undefined)
      loggerService.warn('Claude Desktop configuration inspection failed', { error })
    } finally {
      if (ownerRef.current === owner) setRefreshOwner(undefined)
    }
  }, [accountId, owner])
  useEffect(() => {
    void refresh()
  }, [refresh])

  const mutate = async (operation: () => Promise<unknown>, applied: boolean) => {
    if (!accountId || lock.current === owner || ownerRef.current !== owner) return
    lock.current = owner
    setBusyOwner(owner)
    try {
      await operation()
      if (ownerRef.current !== owner) return
      await refresh()
      if (ownerRef.current !== owner) return
      if (applied) onApplied()
      else onSaved()
    } catch (error) {
      if (ownerRef.current !== owner) return
      await refresh()
      if (ownerRef.current !== owner) return
      onError(
        error instanceof Error && error.message.includes('CLAUDE_DESKTOP_PARTIAL_APPLY')
          ? new Error(t('agentRouter.claudeDesktop.partialApply'))
          : error instanceof Error && error.message.includes('REVISION_CONFLICT')
            ? new Error(t('agentRouter.claudeDesktop.revisionConflict'))
            : error
      )
    } finally {
      if (lock.current === owner) lock.current = undefined
      if (ownerRef.current === owner) setBusyOwner(undefined)
    }
  }

  const status = current?.status ?? null
  const library = current?.library ?? EMPTY_LIBRARY
  return {
    accountId,
    status,
    library,
    activeProfileId:
      status?.mode === 'aionly' && !status.invalidConfig && library.appliedRevision === status.revision
        ? library.activeProfileId
        : undefined,
    busy: busyOwner === owner,
    refreshing: refreshOwner === owner,
    failed: failedOwner === owner,
    refresh,
    saveDraft: (request: SaveClaudeDesktopProfileRequest) =>
      mutate(() => window.api.agentRouter.saveClaudeDesktopProfile(accountId, request), false),
    removeProfile: (profileId: string) =>
      mutate(() => window.api.agentRouter.deleteClaudeDesktopProfile(accountId, profileId), false),
    apply: (profileId: string) =>
      status &&
      mutate(
        () =>
          window.api.agentRouter.applyClaudeDesktop({
            accountId,
            profileId,
            expectedRevision: status.revision
          }),
        true
      ),
    restoreOfficial: () =>
      status && mutate(() => window.api.agentRouter.restoreClaudeDesktopOfficial(status.revision), true),
    restoreBackup: () =>
      status?.backups[0] &&
      mutate(() => window.api.agentRouter.restoreClaudeDesktopBackup(status.backups[0].id, status.revision), true)
  }
}
