import { CheckCircleFilled, ExclamationCircleFilled, InfoCircleFilled } from '@ant-design/icons'
import type { ClaudeDesktopProfile, ClaudeDesktopStatus, SaveClaudeDesktopProfileRequest } from '@shared/agentRouter'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import styled from 'styled-components'

import type { AgentRouterCredential, RouteModel } from '../hooks/useAgentRouterSources'
import { AgentProfileTable } from './AgentProfileTable'
import { ClaudeDesktopRouteForm } from './ClaudeDesktopRouteForm'
import { ConfirmDialog, RouteFormModal } from './RouteFormModal'
import { Action, ConfigPath, Copy, Notice, StateIcon, StatusBar } from './TargetStatusCard'

interface Props {
  status: ClaudeDesktopStatus | null
  failed: boolean
  busy: boolean
  open: boolean
  apiCredentials: AgentRouterCredential[]
  tokenPlanCredentials: AgentRouterCredential[]
  apiModels: RouteModel[]
  profiles: ClaudeDesktopProfile[]
  activeProfileId?: string
  profile?: ClaudeDesktopProfile
  onSave: (request: SaveClaudeDesktopProfileRequest) => void
  onApply: (profileId: string) => void
  onRemove: (profileId: string) => void
  onRestoreOfficial: () => void
  onRestoreBackup: () => void
  onConfigure: (profileId?: string) => void
  onCancel: () => void
}

export const ClaudeDesktopPanel = ({
  status,
  failed,
  busy,
  open,
  apiCredentials,
  tokenPlanCredentials,
  apiModels,
  profiles,
  activeProfileId,
  profile,
  onSave,
  onRemove,
  onApply,
  onRestoreOfficial,
  onRestoreBackup,
  onConfigure,
  onCancel
}: Props) => {
  const { t } = useTranslation()
  const [pendingApply, setPendingApply] = useState<string>()
  const [restore, setRestore] = useState<'official' | 'backup'>()
  const disabled = busy || !status?.supported || failed
  const invalidConfig = failed || status?.invalidConfig
  const tone = invalidConfig || (status && !status.supported) ? 'warning' : status?.installed ? 'success' : 'neutral'
  const label = invalidConfig
    ? 'agentRouter.configNeedsAttention'
    : !status
      ? 'agentRouter.claudeDesktop.loading'
      : status.installed
        ? 'agentRouter.detected'
        : 'agentRouter.notDetected'

  return (
    <>
      <StatusBar $tone={tone} data-testid="claude-desktop-status-bar">
        <StateIcon $tone={tone} aria-hidden="true">
          {tone === 'success' ? (
            <CheckCircleFilled />
          ) : tone === 'warning' ? (
            <ExclamationCircleFilled />
          ) : (
            <InfoCircleFilled />
          )}
        </StateIcon>
        <Copy>
          <strong>{t(label)}</strong>
          {status?.configured ? <ConfigPath title={status.configPath}>{status.configPath}</ConfigPath> : null}
          {invalidConfig ? <Notice>{t('agentRouter.claudeDesktop.inspectFailed')}</Notice> : null}
          {status && !status.supported ? <Notice>{t('agentRouter.claudeDesktop.unsupported')}</Notice> : null}
        </Copy>
        <RecoveryActions>
          <Action type="button" disabled={disabled || invalidConfig} onClick={() => setRestore('official')}>
            {t('agentRouter.claudeDesktop.restoreOfficial')}
          </Action>
          <Action type="button" disabled={disabled || !status?.backups.length} onClick={() => setRestore('backup')}>
            {t('agentRouter.claudeDesktop.restoreBackup')}
          </Action>
        </RecoveryActions>
      </StatusBar>
      <ListArea data-testid="claude-desktop-panel">
        {status?.configured && !activeProfileId ? (
          <LocalNotice>{t('agentRouter.claudeDesktop.localConfiguration')}</LocalNotice>
        ) : null}
        <AgentProfileTable
          testId="claude-desktop-profiles"
          profiles={profiles}
          credentials={[...apiCredentials, ...tokenPlanCredentials]}
          activeProfileId={activeProfileId}
          busy={disabled || Boolean(invalidConfig)}
          emptyDescription={t('agentRouter.claudeCode.profilesEmpty')}
          removeConfirmationTitle={t('agentRouter.claudeDesktop.confirmRemove')}
          onEdit={onConfigure}
          onToggle={(item) => setPendingApply(item.id)}
          onRemove={(item) => onRemove(item.id)}
        />
      </ListArea>
      {open ? (
        <RouteFormModal
          open
          title={t(profile ? 'agentRouter.codex.editProfile' : 'agentRouter.claudeDesktop.newProfile')}
          width={640}
          centered
          footer={null}
          onCancel={onCancel}>
          <ClaudeDesktopRouteForm
            key={profile?.id ?? 'new'}
            profile={profile}
            busy={busy}
            apiCredentials={apiCredentials}
            tokenPlanCredentials={tokenPlanCredentials}
            apiModels={apiModels}
            onApply={onSave}
            onCancel={onCancel}
          />
        </RouteFormModal>
      ) : null}
      <ConfirmDialog
        open={Boolean(pendingApply)}
        title={t('agentRouter.overwriteWarningTitle')}
        okText={t('common.confirm')}
        cancelText={t('common.cancel')}
        onCancel={() => setPendingApply(undefined)}
        onOk={() => {
          if (pendingApply) onApply(pendingApply)
          setPendingApply(undefined)
        }}>
        {t('agentRouter.overwriteWarning')}
        <p>{t('agentRouter.claudeDesktop.quitBeforeWrite')}</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={Boolean(restore)}
        title={t(
          restore === 'backup' ? 'agentRouter.claudeDesktop.confirmBackup' : 'agentRouter.claudeDesktop.confirmOfficial'
        )}
        okText={t('common.confirm')}
        cancelText={t('common.cancel')}
        onCancel={() => setRestore(undefined)}
        onOk={() => {
          if (restore === 'backup') onRestoreBackup()
          else onRestoreOfficial()
          setRestore(undefined)
        }}>
        {t('agentRouter.claudeDesktop.quitBeforeWrite')}
      </ConfirmDialog>
    </>
  )
}

const ListArea = styled.div`display: flex; flex: 1; flex-direction: column; gap: 10px; min-height: 0; overflow: auto;`
const LocalNotice = styled.span`color: var(--color-text-3); font-size: 12px;`
const RecoveryActions = styled.div`
  display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px;
  button:disabled { cursor: not-allowed; opacity: 0.5; }
`
