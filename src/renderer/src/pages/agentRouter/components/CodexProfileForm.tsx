import { DownOutlined, ExclamationCircleOutlined } from '@ant-design/icons'
import type { AgentRouteAccessMode, CodexRouteProfile } from '@shared/agentRouter'
import { Button, Form, Input, Radio, Select, Spin, Tooltip } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import styled from 'styled-components'

import type { AgentRouterCredential, RouteModel } from '../hooks/useAgentRouterSources'
import { useTokenPlanModels } from '../hooks/useTokenPlanModels'
import { AgentCredentialSelect } from './AgentCredentialSelect'
import { getModalPopupContainer } from './RouteFormModal'

export interface CodexFormValue {
  profileId?: string
  name: string
  credential: AgentRouterCredential
  model: string
  models: string[]
}

interface Props {
  apiCredentials: AgentRouterCredential[]
  tokenPlanCredentials: AgentRouterCredential[]
  apiModels: RouteModel[]
  profile?: CodexRouteProfile
  busy: boolean
  onSave: (value: CodexFormValue) => void
  onRemove: () => void
  onCancel: () => void
}

export const CodexProfileForm = ({
  apiCredentials,
  tokenPlanCredentials,
  apiModels,
  profile,
  busy,
  onSave,
  onRemove,
  onCancel
}: Props) => {
  const { t } = useTranslation()
  const [name, setName] = useState(profile?.name ?? '')
  const [accessMode, setAccessMode] = useState<AgentRouteAccessMode>(profile?.accessMode ?? 'api')
  const [credentialId, setCredentialId] = useState<string>()
  const [model, setModel] = useState(profile?.model)
  const [selectedModels, setSelectedModels] = useState<string[]>(
    profile?.models ?? (profile?.model ? [profile.model] : [])
  )
  const credentials = accessMode === 'api' ? apiCredentials : tokenPlanCredentials
  const credential = credentials.find((item) => item.id === credentialId)
  const tokenPlan = useTokenPlanModels(accessMode === 'tokenPlan' ? credential : undefined)
  const models = accessMode === 'api' ? apiModels : tokenPlan.models

  useEffect(() => {
    setName(profile?.name ?? '')
    setAccessMode(profile?.accessMode ?? 'api')
    setCredentialId(undefined)
    setModel(profile?.model)
    setSelectedModels(profile?.models ?? (profile?.model ? [profile.model] : []))
  }, [profile])

  useEffect(() => {
    if (!profile || credentialId) return
    const savedCredential = credentials.find(
      (item) => item.kind === profile.accessMode && item.label === profile.credentialName
    )
    if (savedCredential) setCredentialId(savedCredential.id)
  }, [credentials, credentialId, profile])

  const modelOptions = useMemo(() => models.map((item) => ({ label: item.id, value: item.id })), [models])
  const complete = Boolean(name.trim() && credential && model && selectedModels.includes(model))
  const modelsUnavailable = accessMode === 'tokenPlan' && (tokenPlan.loading || tokenPlan.error)
  const clearRoute = () => {
    setCredentialId(undefined)
    setModel(undefined)
    setSelectedModels([])
  }

  return (
    <Panel data-testid="codex-profile-form">
      <Field label={t('agentRouter.codex.profileName')}>
        <Input
          aria-label={t('agentRouter.codex.profileName')}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field label={t('agentRouter.accessMode')}>
        <Radio.Group
          value={accessMode}
          options={[
            { label: 'API', value: 'api' },
            { label: 'TokenPlan', value: 'tokenPlan' }
          ]}
          onChange={(event) => {
            setAccessMode(event.target.value)
            clearRoute()
          }}
        />
      </Field>
      <Field label={t('agentRouter.apiKey')}>
        <AgentCredentialSelect
          key={accessMode}
          value={credentialId}
          credentials={credentials}
          onChange={(value) => {
            setCredentialId(value)
            if (accessMode === 'tokenPlan') {
              setModel(undefined)
              setSelectedModels([])
            }
          }}
          placeholder={profile?.credentialName || t('agentRouter.codex.selectCredential')}
        />
      </Field>
      <Field label={t('agentRouter.modelId')}>
        <Select
          mode="multiple"
          maxTagCount="responsive"
          maxTagPlaceholder={(omittedValues) => (
            <Tooltip
              title={omittedValues.map(({ value }) => <div key={value}>{value}</div>)}
              getPopupContainer={getModalPopupContainer}>
              <span>+{omittedValues.length}</span>
            </Tooltip>
          )}
          aria-label={t('agentRouter.modelId')}
          value={selectedModels}
          options={modelOptions}
          getPopupContainer={getModalPopupContainer}
          onChange={(ids: string[]) => {
            setSelectedModels(ids)
            if (!model || !ids.includes(model)) setModel(ids[0])
          }}
          disabled={!credential || modelsUnavailable}
          showSearch
          suffixIcon={
            <SelectSuffix>
              <Tooltip title={t('agentRouter.codex.responsesOnlyHint')} getPopupContainer={getModalPopupContainer}>
                <ExclamationCircleOutlined aria-label={t('agentRouter.codex.responsesOnlyHint')} />
              </Tooltip>
              <DownOutlined aria-hidden="true" />
            </SelectSuffix>
          }
        />
      </Field>
      <Field label={t('agentRouter.codex.defaultModel')}>
        <Select
          aria-label={t('agentRouter.codex.defaultModel')}
          value={model}
          options={selectedModels.map((id) => ({ value: id, label: id }))}
          getPopupContainer={getModalPopupContainer}
          onChange={setModel}
          disabled={!selectedModels.length || busy}
        />
      </Field>
      {tokenPlan.loading ? <Spin size="small" /> : null}
      {tokenPlan.error ? <Hint>{t('agentRouter.codex.modelLoadFailed')}</Hint> : null}
      <Actions>
        <Button disabled={busy} onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        {profile ? (
          <Button danger disabled={busy} onClick={onRemove}>
            {t('agentRouter.remove')}
          </Button>
        ) : null}
        <Button
          type="primary"
          disabled={busy || !complete || modelsUnavailable}
          onClick={() =>
            credential &&
            model &&
            onSave({
              profileId: profile?.id,
              name: name.trim(),
              credential,
              model,
              models: selectedModels
            })
          }>
          {t('agentRouter.codex.save')}
        </Button>
      </Actions>
    </Panel>
  )
}

const Panel = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;

  .ant-select {
    width: 100%;
    min-height: 32px;
  }

  .ant-select-single {
    height: 32px;
  }
`
const Field = styled(Form.Item)`
  margin-bottom: 0;

  .ant-form-item-label {
    flex: 0 0 92px;
    padding: 0;
  }

  .ant-form-item-label > label {
    height: 32px;
    color: var(--color-text-2);
    font-size: 12.5px;
    font-weight: 600;
  }
`
const Hint = styled.div`
  color: var(--color-error);
  font-size: 11.5px;
`
const SelectSuffix = styled.span`
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--color-text-3);

  > .anticon:first-child {
    color: var(--color-error, #ff4d4f);
    pointer-events: auto;
  }
`
const Actions = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 2px;
  padding-top: 12px;
  border-top: 1px solid var(--color-border-soft);
`
