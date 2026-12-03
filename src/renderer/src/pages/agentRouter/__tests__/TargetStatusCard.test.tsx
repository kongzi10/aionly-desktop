import type { TargetSnapshot } from '@shared/agentRouter'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { TargetStatusCard } from '../components/TargetStatusCard'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) =>
      key === 'agentRouter.managedCount' ? `managed ${options?.count ?? 0}` : key
  })
}))

describe('TargetStatusCard', () => {
  it('explains that a missing writable WorkBuddy config will be created', () => {
    render(
      <TargetStatusCard
        target={{
          targetId: 'workbuddy',
          installed: true,
          configPath: '/home/test/.workbuddy/models.json',
          exists: false,
          readable: false,
          writable: true,
          detectionState: 'notFound',
          revision: 'sha256:missing',
          managedEntryCount: 0,
          externalEntryCount: 0,
          issues: []
        }}
        onSelect={vi.fn()}
        missingConfigWillBeCreated
      />
    )
    expect(screen.getByText('agentRouter.configNotFoundDescription')).toBeInTheDocument()
    expect(screen.queryByText('agentRouter.configNeedsAttention')).not.toBeInTheDocument()
  })

  it('does not render the local WorkBuddy configuration path', () => {
    const target: TargetSnapshot = {
      targetId: 'workbuddy',
      configPath: 'C:\\Users\\kongz\\.workbuddy\\models.json',
      exists: true,
      readable: true,
      writable: true,
      detectionState: 'detected',
      formatVersion: 'workbuddy-models-v1',
      revision: 'sha256:test',
      managedEntryCount: 0,
      externalEntryCount: 0,
      issues: []
    }

    render(<TargetStatusCard target={target} onSelect={vi.fn()} />)

    expect(screen.queryByText(target.configPath)).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('C:\\Users\\kongz')
  })

  it('can hide managed and external entry counts for profile-based targets', () => {
    const target: TargetSnapshot = {
      targetId: 'claude-code',
      configPath: 'C:\\Users\\kongz\\.claude\\settings.json',
      exists: true,
      readable: true,
      writable: true,
      detectionState: 'detected',
      managedEntryCount: 3,
      externalEntryCount: 2,
      issues: []
    }

    render(<TargetStatusCard target={target} onSelect={vi.fn()} showEntryCounts={false} />)

    expect(screen.queryByText('agentRouter.managedEntries')).not.toBeInTheDocument()
    expect(screen.queryByText('agentRouter.externalEntries')).not.toBeInTheDocument()
  })

  it('shows the profile config path and explains preconfiguration when no installation was found', () => {
    const target: TargetSnapshot = {
      targetId: 'codex',
      installed: false,
      configPath: '/custom/codex/config.toml',
      exists: true,
      readable: true,
      writable: true,
      detectionState: 'detected',
      managedEntryCount: 0,
      externalEntryCount: 0,
      issues: []
    }
    render(<TargetStatusCard target={target} onSelect={vi.fn()} showEntryCounts={false} />)
    expect(screen.getByText(target.configPath)).toBeInTheDocument()
    expect(screen.getByText('agentRouter.installationNotDetectedDescription')).toBeInTheDocument()
    expect(screen.getByText('agentRouter.configReady')).toBeInTheDocument()
  })

  it('does not show malformed configuration as ready', () => {
    const target: TargetSnapshot = {
      targetId: 'codex',
      installed: true,
      configPath: '/custom/codex/config.toml',
      exists: true,
      readable: true,
      writable: true,
      detectionState: 'needsAttention',
      managedEntryCount: 0,
      externalEntryCount: 0,
      issues: ['unsupportedFormat']
    }
    render(<TargetStatusCard target={target} onSelect={vi.fn()} showEntryCounts={false} />)
    expect(screen.getByText('agentRouter.configNeedsAttention')).toBeInTheDocument()
    expect(screen.queryByText('agentRouter.configReady')).not.toBeInTheDocument()
    expect(screen.queryByText('agentRouter.installationNotDetectedDescription')).not.toBeInTheDocument()
  })
})
