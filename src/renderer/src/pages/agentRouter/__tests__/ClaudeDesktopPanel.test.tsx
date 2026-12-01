import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ClaudeDesktopPanel } from '../components/ClaudeDesktopPanel'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../components/AgentCredentialSelect', () => ({
  AgentCredentialSelect: ({ onChange, value }: { onChange: (id: string) => void; value?: string }) => (
    <button type="button" onClick={() => onChange('api-1')}>
      {value ? `selected ${value}` : 'choose credential'}
    </button>
  )
}))
vi.mock('../hooks/useTokenPlanModels', () => ({ useTokenPlanModels: () => ({ models: [], loading: false }) }))
vi.mock('../components/RouteFormModal', () => ({
  RouteFormModal: ({ open, children }: any) => (open ? <div role="dialog">{children}</div> : null),
  ConfirmDialog: ({ open, onOk }: any) =>
    open ? (
      <button type="button" onClick={onOk}>
        confirm recovery
      </button>
    ) : null,
  getModalPopupContainer: () => document.body
}))
vi.mock('antd', () => ({
  Input: (props: any) => <input {...props} />,
  Button: ({ children, onClick, disabled }: any) => (
    <button type="button" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
  Form: {
    Item: ({ label, children }: any) => (
      <div>
        {label}
        {children}
      </div>
    )
  },
  Switch: ({ checked, disabled }: any) => <input type="checkbox" checked={checked} disabled={disabled} readOnly />,
  Select: ({ options, onChange }: any) => (
    <select
      aria-label="models"
      multiple
      onChange={(event) => onChange([...event.target.selectedOptions].map((option) => option.value))}>
      {options.map((option: any) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  )
}))

const props = () => ({
  open: false,
  onConfigure: vi.fn(),
  onCancel: vi.fn(),
  status: {
    supported: true,
    revision: 'rev',
    configPath: '/mock/profile.json',
    mode: 'official' as const,
    models: [],
    backups: []
  },
  busy: false,
  failed: false,
  apiCredentials: [{ id: 'api-1', kind: 'api' as const, label: 'API', value: 'key' }],
  tokenPlanCredentials: [],
  apiModels: [
    { id: 'claude-sonnet-4-5', name: 'Sonnet' },
    { id: 'gpt-5', name: 'GPT' }
  ] as any,
  profiles: [],
  onSave: vi.fn(),
  onRemove: vi.fn(),
  onApply: vi.fn(),
  onRestoreOfficial: vi.fn(),
  onRestoreBackup: vi.fn()
})

describe('ClaudeDesktopPanel', () => {
  it('uses the shared unrecognized status and omits extra helper text', () => {
    render(<ClaudeDesktopPanel {...props()} status={{ ...props().status, configured: false }} open />)
    expect(screen.getByText('agentRouter.notDetected')).toBeInTheDocument()
    expect(screen.getByText('agentRouter.claudeCode.profilesEmpty')).toBeInTheDocument()
    for (const key of ['description', 'restartHint', 'modelsHint']) {
      expect(screen.queryByText(`agentRouter.claudeDesktop.${key}`)).not.toBeInTheDocument()
    }
  })

  it('recognizes an installed client without displaying a nonexistent config path', () => {
    render(<ClaudeDesktopPanel {...props()} status={{ ...props().status, installed: true, configured: false }} />)
    expect(screen.getByText('agentRouter.detected')).toBeInTheDocument()
    expect(screen.queryByText('/mock/profile.json')).not.toBeInTheDocument()
  })

  it('keeps credential editing out of the route list until its modal is opened', () => {
    render(<ClaudeDesktopPanel {...props()} />)
    expect(screen.queryByText('choose credential')).not.toBeInTheDocument()
  })
  it('requires a credential and native Claude model before applying', () => {
    const value = props()
    render(<ClaudeDesktopPanel {...value} open />)
    const apply = screen.getByRole('button', { name: 'common.save' })
    fireEvent.change(screen.getByLabelText('agentRouter.codex.profileName'), { target: { value: 'My route' } })
    expect(apply).toBeDisabled()
    expect(screen.queryByRole('option', { name: 'GPT' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('choose credential'))
    const option = screen.getByRole('option', { name: 'Sonnet' }) as HTMLOptionElement
    option.selected = true
    fireEvent.change(screen.getByLabelText('models'))
    expect(apply).not.toBeDisabled()
    fireEvent.click(apply)
    expect(value.onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'My route', apiKey: 'key', models: ['claude-sonnet-4-5'] })
    )
    expect(value.onApply).not.toHaveBeenCalled()
  })

  it('selects the saved credential by id and does not guess between legacy same-name credentials', () => {
    const value = props()
    value.apiCredentials.push({ id: 'api-2', kind: 'api', label: 'API', value: 'other-key' })
    const profile = {
      id: 'p',
      name: 'Route',
      credentialId: 'snapshot',
      credentialName: 'API',
      accessMode: 'api' as const,
      models: ['claude-sonnet-4-5']
    }
    const view = render(<ClaudeDesktopPanel {...value} open profile={profile} />)
    expect(screen.getByText('choose credential')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'common.save' })).toBeDisabled()
    view.unmount()
    render(<ClaudeDesktopPanel {...value} open profile={{ ...profile, sourceCredentialId: 'api-2' }} />)
    expect(screen.getByText('selected api-2')).toBeInTheDocument()
  })

  it('disables writes when configuration cannot be read', () => {
    render(<ClaudeDesktopPanel {...props()} status={null} failed />)
    expect(screen.getByText('agentRouter.claudeDesktop.inspectFailed')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'agentRouter.claudeDesktop.apply' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'agentRouter.claudeDesktop.restoreOfficial' })).toBeDisabled()
  })

  it('allows backup recovery while malformed configuration blocks normal writes', () => {
    const value = props()
    render(
      <ClaudeDesktopPanel
        {...value}
        status={{ ...value.status, invalidConfig: true, backups: [{ id: 'backup', createdAt: '2026-11-27' }] }}
      />
    )
    expect(screen.getByRole('button', { name: 'agentRouter.claudeDesktop.restoreOfficial' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'agentRouter.claudeDesktop.restoreBackup' })).not.toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'agentRouter.claudeDesktop.restoreBackup' }))
    fireEvent.click(screen.getByText('confirm recovery'))
    expect(value.onRestoreBackup).toHaveBeenCalledOnce()
  })

  it('does not import local machine configuration into an empty account library', () => {
    render(
      <ClaudeDesktopPanel
        {...props()}
        status={{ ...props().status, configured: true, mode: 'aionly', models: ['claude-sonnet-5'] }}
      />
    )
    expect(screen.getByText('agentRouter.claudeCode.profilesEmpty')).toBeInTheDocument()
    expect(screen.getByText('agentRouter.claudeDesktop.localConfiguration')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('uses an editable active row and the shared recovery confirmation', () => {
    const value = props()
    const onConfigure = vi.fn()
    render(
      <ClaudeDesktopPanel
        {...value}
        profiles={[
          {
            id: 'p1',
            name: 'AiOnly',
            credentialId: 'c1',
            credentialName: 'API',
            accessMode: 'api',
            models: ['claude-sonnet-4-5']
          }
        ]}
        activeProfileId="p1"
        onConfigure={onConfigure}
        status={{ ...value.status, mode: 'aionly', models: ['claude-sonnet-4-5'] }}
      />
    )
    expect(screen.getByRole('checkbox')).toBeChecked()
    expect(screen.getByRole('checkbox')).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'agentRouter.edit AiOnly' }))
    expect(onConfigure).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'agentRouter.claudeDesktop.restoreOfficial' }))
    expect(value.onRestoreOfficial).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('confirm recovery'))
    expect(value.onRestoreOfficial).toHaveBeenCalledOnce()
  })
})
