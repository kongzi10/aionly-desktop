export interface ClaudeDesktopApplyRequest {
  expectedRevision: string
  apiKey: string
  models: string[]
}

export interface ClaudeDesktopStatus {
  installed?: boolean
  supported: boolean
  revision: string
  configPath: string
  mode: 'official' | 'aionly' | 'other'
  invalidConfig?: boolean
  configured?: boolean
  models: string[]
  backups: { id: string; createdAt: string }[]
}

// Desktop's direct provider accepts role-based Claude IDs; other models need a mapping proxy.
export const isClaudeDesktopModel = (id: string): boolean =>
  /^(?:anthropic\/)?claude-(?:sonnet|opus|haiku|fable)-[a-z0-9][a-z0-9.-]*$/i.test(id)

export interface ClaudeDesktopProfile {
  id: string
  name: string
  credentialId: string
  credentialName: string
  sourceCredentialId?: string
  accessMode: 'api' | 'tokenPlan'
  tokenPlanId?: string
  models: string[]
}

export interface ClaudeDesktopProfileLibrary {
  version: 1
  profiles: ClaudeDesktopProfile[]
  activeProfileId?: string
  appliedRevision?: string
}

export interface SaveClaudeDesktopProfileRequest {
  profileId?: string
  name: string
  credentialName: string
  sourceCredentialId?: string
  accessMode: 'api' | 'tokenPlan'
  tokenPlanId?: string
  apiKey: string
  models: string[]
}

export interface ApplyClaudeDesktopProfileRequest {
  accountId: string
  profileId: string
  expectedRevision: string
}
