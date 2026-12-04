import {
  type ClaudeDesktopProfile,
  isClaudeDesktopModel,
  type SaveClaudeDesktopProfileRequest
} from '@shared/agentRouter'
import { Button, Form, Input, Select, Tooltip } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import styled from 'styled-components'

import type { AgentRouterCredential, RouteModel } from '../hooks/useAgentRouterSources'
import { useTokenPlanModels } from '../hooks/useTokenPlanModels'
import { AgentCredentialSelect } from './AgentCredentialSelect'
import { getModalPopupContainer } from './RouteFormModal'

interface Props {
  profile?: ClaudeDesktopProfile
  busy: boolean
  apiCredentials: AgentRouterCredential[]
  tokenPlanCredentials: AgentRouterCredential[]
  apiModels: RouteModel[]
  onApply: (request: SaveClaudeDesktopProfileRequest) => void
  onCancel: () => void
}

export const ClaudeDesktopRouteForm = ({
  profile,
  busy,
  apiCredentials,
  tokenPlanCredentials,
  apiModels,
  onApply,
  onCancel
}: Props) => {
  const { t } = useTranslation()
  const [name, setName] = useState(profile?.name ?? '')
  const [credentialId, setCredentialId] = useState<string>()
  const [selectedModels, setSelectedModels] = useState<string[]>(profile?.models ?? [])
  const credentials = useMemo(
    () => [...apiCredentials, ...tokenPlanCredentials],
    [apiCredentials, tokenPlanCredentials]
  )
  const credential = credentials.find(({ id }) => id === credentialId)
  useEffect(() => {
    if (!profile || credentialId) return
    const matches = credentials.filter((item) =>
      profile.sourceCredentialId
        ? item.kind === profile.accessMode && item.id === profile.sourceCredentialId
        : item.kind === profile.accessMode && item.label === profile.credentialName
    )
    if (matches.length === 1) setCredentialId(matches[0].id)
  }, [profile, credentials, credentialId])
  const tokenPlan = useTokenPlanModels(credential?.kind === 'tokenPlan' ? credential : undefined)
  const availableModels = (credential?.kind === 'tokenPlan' ? tokenPlan.models : apiModels).filter(({ id }) =>
    isClaudeDesktopModel(id)
  )
  const models = selectedModels.filter((id) => availableModels.some((model) => model.id === id))
  const disabled = busy

  return (
    <Panel data-testid="claude-desktop-route-form">
      <Field label={t('agentRouter.codex.profileName')}>
        <Input
          aria-label={t('agentRouter.codex.profileName')}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field label={t('agentRouter.claudeCode.credential')}>
        <AgentCredentialSelect
          value={credentialId}
          credentials={credentials}
          placeholder={t('agentRouter.claudeDesktop.selectCredential')}
          onChange={(id) => {
            setCredentialId(id)
            setSelectedModels([])
          }}
        />
      </Field>
      <Field label={t('agentRouter.claudeDesktop.models')}>
        <Select
          mode="multiple"
          maxTagCount="responsive"
          maxTagPlaceholder={(omittedValues) => (
            <Tooltip
              title={omittedValues.map(({ value, label }) => <div key={value}>{label}</div>)}
              getPopupContainer={getModalPopupContainer}>
              <span>+{omittedValues.length}</span>
            </Tooltip>
          )}
          aria-label={t('agentRouter.claudeDesktop.models')}
          value={models}
          onChange={setSelectedModels}
          getPopupContainer={getModalPopupContainer}
          loading={tokenPlan.loading}
          disabled={disabled || !credential}
          options={availableModels.map(({ id, name }) => ({ value: id, label: name || id }))}
          placeholder={t('agentRouter.claudeDesktop.selectModels')}
        />
      </Field>
      <Actions>
        <Button disabled={busy} onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button
          type="primary"
          loading={busy}
          disabled={disabled || !name.trim() || !credential || !models.length || tokenPlan.loading}
          onClick={() =>
            credential &&
            onApply({
              profileId: profile?.id,
              name,
              credentialName: credential.label,
              sourceCredentialId: credential.id,
              accessMode: credential.kind,
              tokenPlanId: credential.planId,
              apiKey: credential.value,
              models
            })
          }>
          {t('common.save')}
        </Button>
      </Actions>
    </Panel>
  )
}

const Panel = styled.div`
  display: flex; flex-direction: column; gap: 10px;
  .ant-select { width: 100%; min-height: 32px; }
`
const Field = styled(Form.Item)`
  margin-bottom: 0;
  .ant-form-item-label { flex: 0 0 92px; padding: 0; }
  .ant-form-item-label > label { height: 32px; color: var(--color-text-2); font-size: 12.5px; font-weight: 600; }
`
const Actions = styled.div`
  display: flex; justify-content: flex-end; gap: 8px; margin-top: 2px; padding-top: 12px; border-top: 1px solid var(--color-border-soft);
`
