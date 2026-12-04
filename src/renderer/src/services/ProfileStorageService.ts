export const ACTIVE_PROFILE_STORAGE_KEY = 'aionly:active-profile-id'

/** token 有效期元信息键（与 token 同命名空间，随 token 一并清理） */
export const AUTH_TOKEN_META_KEY = 'tokenMeta'

const PROFILE_ID_PATTERN = /^[a-f0-9]{32}$/

export function getActiveProfileId(storage: Storage = localStorage): string | null {
  const profileId = storage.getItem(ACTIVE_PROFILE_STORAGE_KEY)
  return profileId && PROFILE_ID_PATTERN.test(profileId) ? profileId : null
}

function requireActiveProfileId(storage?: Storage): string {
  const profileId = getActiveProfileId(storage)
  if (!profileId) throw new Error('Profile is not active')
  return profileId
}

export function getProfileStorageKey(key: string, storage?: Storage): string {
  return `profile:${requireActiveProfileId(storage)}:${key}`
}

export function getReduxPersistKey(storage?: Storage): string {
  return `aionly:${requireActiveProfileId(storage)}`
}

export function getDexieDatabaseName(storage?: Storage): string {
  return `AiOnly-${requireActiveProfileId(storage)}`
}

export function getProfileWebviewPartition(storage?: Storage): string {
  return `persist:webview-${getActiveProfileId(storage) ?? 'login'}`
}

export const profileStorage = {
  getItem(key: string): string | null {
    const profileId = getActiveProfileId()
    return profileId ? localStorage.getItem(`profile:${profileId}:${key}`) : null
  },
  setItem(key: string, value: string): void {
    const profileId = getActiveProfileId()
    if (profileId) localStorage.setItem(`profile:${profileId}:${key}`, value)
  },
  removeItem(key: string): void {
    const profileId = getActiveProfileId()
    if (profileId) localStorage.removeItem(`profile:${profileId}:${key}`)
  }
}

export const authStorage = {
  getItem(key: string): string | null {
    if (key === 'token') {
      const pendingLoginToken = localStorage.getItem(key)
      if (pendingLoginToken) return pendingLoginToken
    }
    const profileId = getActiveProfileId()
    return localStorage.getItem(profileId ? `profile:${profileId}:${key}` : key)
  },
  setItem(key: string, value: string): void {
    const profileId = getActiveProfileId()
    localStorage.setItem(profileId ? `profile:${profileId}:${key}` : key, value)
    if (key === 'token' && profileId) localStorage.removeItem(key)
  },
  removeItem(key: string): void {
    if (key === 'token' && localStorage.getItem(key) !== null) {
      localStorage.removeItem(key)
      removeTokenMeta()
      return
    }
    const profileId = getActiveProfileId()
    localStorage.removeItem(profileId ? `profile:${profileId}:${key}` : key)
    // token 与 tokenMeta 生命周期绑定：任何路径清 token 时同步清理有效期元信息
    if (key === 'token') removeTokenMeta()
  }
}

/** tokenMeta 与 token 同命名空间；登出态（无激活 Profile）时直接清平铺 key */
function removeTokenMeta(): void {
  const profileId = getActiveProfileId()
  localStorage.removeItem(profileId ? `profile:${profileId}:${AUTH_TOKEN_META_KEY}` : AUTH_TOKEN_META_KEY)
}

export function clearAuthTokenIfCurrent(expectedToken: string | null | undefined): boolean {
  if (!expectedToken || authStorage.getItem('token') !== expectedToken) return false
  authStorage.removeItem('token')
  authStorage.removeItem(AUTH_TOKEN_META_KEY)
  return true
}
