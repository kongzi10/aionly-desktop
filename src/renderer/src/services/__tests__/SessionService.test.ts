import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ACTIVE_PROFILE_STORAGE_KEY, AUTH_TOKEN_META_KEY, authStorage } from '../ProfileStorageService'

const mocks = vi.hoisted(() => ({
  messageWarning: vi.fn(),
  messageError: vi.fn(),
  t: vi.fn((key: string) => `t:${key}`),
  sessionManage: { value: true }
}))

vi.mock('antd', () => ({ message: { warning: mocks.messageWarning, error: mocks.messageError } }))
vi.mock('@renderer/i18n', () => ({ default: { t: mocks.t } }))
vi.mock('@renderer/config/featureFlags', () => ({
  get FEATURE_TOKEN_SESSION_MANAGE() {
    return mocks.sessionManage.value
  },
  FEATURE_TOKEN_KEEPALIVE: true
}))
vi.mock('@logger', () => ({
  loggerService: {
    withContext: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() })
  }
}))

import {
  __resetSessionStateForTests,
  AUTH_FAILURE_GUARD_S,
  checkExpiry,
  clearSessionToken,
  EXPIRY_WARN_THRESHOLD_S,
  getIdleMs,
  getTokenExpireInfo,
  handleAuthFailure,
  isKeepAliveDue,
  KEEPALIVE_IDLE_S,
  markKeepAlive,
  recordLogin,
  registerPendingRequestCanceller,
  resetSessionForSwitch,
  SESSION_EXPIRED_EVENT,
  SESSION_TOKEN_CHANGED_EVENT,
  touchActivity
} from '../SessionService'

const PROFILE_ID = '0123456789abcdef0123456789abcdef'
const BASE_TS = 1_700_000_000_000

/**
 * 写入"已登录且有 tokenMeta"的基线状态。
 * 模拟真实链路：recordLogin 写裸键（登录时 Profile 尚未激活）→ 激活后 applyRendererProfileStorage 搬入 profile 命名空间
 */
function loginWithExpire(seconds: number): void {
  localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, PROFILE_ID)
  localStorage.setItem(`profile:${PROFILE_ID}:token`, 'tok-1')
  recordLogin({ access_token: 'tok-1', expire_in: seconds, client_id: 'cid' })
  localStorage.setItem(`profile:${PROFILE_ID}:${AUTH_TOKEN_META_KEY}`, localStorage.getItem(AUTH_TOKEN_META_KEY) ?? '')
  localStorage.removeItem(AUTH_TOKEN_META_KEY)
}

/** 仅写入 token（无 tokenMeta），用于保活/幂等相关断言 */
function loginWithoutMeta(): void {
  localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, PROFILE_ID)
  localStorage.setItem(`profile:${PROFILE_ID}:token`, 'tok-1')
}

function resetAll(): void {
  localStorage.clear()
  // jsdom 不会随 localStorage 清空复位 hash，需手动恢复，避免用例间泄漏
  window.location.hash = ''
  mocks.messageWarning.mockReset()
  mocks.messageError.mockReset()
  mocks.sessionManage.value = true
  __resetSessionStateForTests()
}

describe('SessionService.recordLogin', () => {
  beforeEach(() => {
    resetAll()
    vi.useRealTimers()
  })

  it('把 expire_in（秒）换算为毫秒 expiresAt，并记录 clientId', () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE_TS)
    loginWithExpire(60480000)

    const meta = JSON.parse(authStorage.getItem(AUTH_TOKEN_META_KEY) ?? '{}')
    expect(meta.issuedAt).toBe(BASE_TS)
    expect(meta.expiresAt).toBe(BASE_TS + 60480000 * 1000)
    expect(meta.clientId).toBe('cid')
    expect(localStorage.getItem(`profile:${PROFILE_ID}:${AUTH_TOKEN_META_KEY}`)).not.toBeNull()
  })

  it('expire_in 缺失或非正数时不写入 tokenMeta 且不抛错，并清掉裸键旧 meta', () => {
    // 登录态：tokenMeta 在裸键（Profile 尚未激活），与登录入口的 token 同命名空间
    localStorage.setItem(AUTH_TOKEN_META_KEY, '{"issuedAt":1,"expiresAt":2}')

    expect(() => recordLogin(null)).not.toThrow()
    expect(localStorage.getItem(AUTH_TOKEN_META_KEY)).toBeNull()

    localStorage.setItem(AUTH_TOKEN_META_KEY, '{"issuedAt":1,"expiresAt":2}')
    expect(() => recordLogin({ access_token: 'x', expire_in: 0 })).not.toThrow()
    expect(localStorage.getItem(AUTH_TOKEN_META_KEY)).toBeNull()

    localStorage.setItem(AUTH_TOKEN_META_KEY, '{"issuedAt":1,"expiresAt":2}')
    expect(() => recordLogin({ access_token: 'x', expire_in: -5 })).not.toThrow()
    expect(localStorage.getItem(AUTH_TOKEN_META_KEY)).toBeNull()

    localStorage.setItem(AUTH_TOKEN_META_KEY, '{"issuedAt":1,"expiresAt":2}')
    expect(() => recordLogin({ access_token: 'x', expire_in: 'abc' })).not.toThrow()
    expect(localStorage.getItem(AUTH_TOKEN_META_KEY)).toBeNull()
  })

  it('兼容字符串形式的 expire_in', () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE_TS)
    recordLogin({ access_token: 'x', expire_in: '7200' })
    expect(getTokenExpireInfo()?.expiresAt).toBe(BASE_TS + 7200 * 1000)
  })

  it('登录成功派发 token 变化事件（供 webview 重发 app-config）', () => {
    loginWithExpire(3600)
    const listener = vi.fn()
    window.addEventListener(SESSION_TOKEN_CHANGED_EVENT, listener)
    recordLogin({ access_token: 'x', expire_in: 60 })
    expect(listener).toHaveBeenCalledTimes(1)
    window.removeEventListener(SESSION_TOKEN_CHANGED_EVENT, listener)
  })

  it('写入裸键 tokenMeta（与登录入口 localStorage.setItem(token) 同命名空间），不污染旧 Profile', () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE_TS)
    // 模拟旧身份仍为 active（如 loginOther 路径不 deactivate）
    localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, 'old-profile')
    localStorage.setItem('profile:old-profile:tokenMeta', '{"issuedAt":1,"expiresAt":2}')

    recordLogin({ access_token: 'x', expire_in: 3600 })

    expect(localStorage.getItem(AUTH_TOKEN_META_KEY)).not.toBeNull()
    // 旧 Profile 的 tokenMeta 不被覆盖
    expect(localStorage.getItem('profile:old-profile:tokenMeta')).toBe('{"issuedAt":1,"expiresAt":2}')
  })

  it('expire_in 缺失时清裸键 tokenMeta，避免沿用旧 token 的有效期', () => {
    localStorage.setItem(AUTH_TOKEN_META_KEY, '{"issuedAt":1,"expiresAt":2}')
    recordLogin({ access_token: 'x' })
    expect(localStorage.getItem(AUTH_TOKEN_META_KEY)).toBeNull()
  })
})

describe('SessionService.resetSessionForSwitch', () => {
  beforeEach(() => {
    resetAll()
    vi.useRealTimers()
  })

  it('重置活跃 / 保活时间戳与失效保护期', () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE_TS)
    loginWithExpire(3600)
    touchActivity()
    markKeepAlive()

    // 制造保护期：触发一次失效处理后 guardUntil 被置为 now + 2s
    handleAuthFailure({ reason: 'biz-401' })
    expect(getIdleMs()).not.toBeNull()

    resetSessionForSwitch()

    expect(getIdleMs()).toBeNull()
    // 保活：无活跃记录 → 不到期
    expect(isKeepAliveDue()).toBe(false)
    // 保护期已清：重新登录后再次失效可立即处理
    localStorage.setItem(`profile:${PROFILE_ID}:token`, 'tok-2')
    expect(handleAuthFailure({ reason: 'biz-401' })).toBe(true)
  })
})

describe('SessionService.getTokenExpireInfo / checkExpiry', () => {
  beforeEach(() => {
    resetAll()
    vi.useRealTimers()
  })

  it('tokenMeta 缺失时返回 null / unknown，不推算不提醒', () => {
    loginWithoutMeta()
    expect(getTokenExpireInfo()).toBeNull()
    expect(checkExpiry()).toBe('unknown')
  })

  it('损坏的 tokenMeta 视为缺失', () => {
    loginWithoutMeta()
    authStorage.setItem(AUTH_TOKEN_META_KEY, '{not json')
    expect(getTokenExpireInfo()).toBeNull()
    expect(checkExpiry()).toBe('unknown')
  })

  it('过期时 remainingMs <= 0 且 checkExpiry 返回 expired', () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE_TS)
    loginWithExpire(60)
    vi.setSystemTime(BASE_TS + 61_000)

    expect(getTokenExpireInfo()?.remainingMs).toBeLessThanOrEqual(0)
    expect(checkExpiry()).toBe('expired')
  })

  it('到阈值时返回 warning', () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE_TS)
    loginWithExpire(EXPIRY_WARN_THRESHOLD_S - 10)
    expect(checkExpiry()).toBe('warning')
  })

  it('未到阈值为 ok；时钟回拨（now < issuedAt）跳过本轮不登出', () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE_TS)
    loginWithExpire(7 * 24 * 3600)
    expect(checkExpiry()).toBe('ok')

    // 时间倒流 1 小时：视为异常，不登出，以服务端 401 为最终裁决
    vi.setSystemTime(BASE_TS - 3600_000)
    expect(getTokenExpireInfo()?.clockSkew).toBe(true)
    expect(getTokenExpireInfo()?.remainingMs).toBeNull()
    expect(checkExpiry()).toBe('ok')
  })

  it('clearSessionToken 同时清理 token 与 tokenMeta', () => {
    loginWithExpire(3600)
    clearSessionToken()
    expect(authStorage.getItem('token')).toBeNull()
    expect(authStorage.getItem(AUTH_TOKEN_META_KEY)).toBeNull()
  })
})

describe('SessionService.handleAuthFailure', () => {
  beforeEach(() => {
    resetAll()
    vi.useRealTimers()
  })

  it('token 已空时直接返回 false（幂等），不提示不跳转', () => {
    expect(handleAuthFailure({ reason: 'http-401' })).toBe(false)
    expect(mocks.messageWarning).not.toHaveBeenCalled()
    expect(window.location.hash).not.toBe('#/login')
  })

  it('正常执行：清 token 与 tokenMeta、提示、跳转、取消在途请求并派发失效事件', () => {
    loginWithExpire(3600)
    const canceller = vi.fn()
    registerPendingRequestCanceller(canceller)
    const listener = vi.fn()
    window.addEventListener(SESSION_EXPIRED_EVENT, listener)

    expect(handleAuthFailure({ url: '/a', reason: 'http-401' })).toBe(true)

    expect(authStorage.getItem('token')).toBeNull()
    expect(authStorage.getItem(AUTH_TOKEN_META_KEY)).toBeNull()
    expect(canceller).toHaveBeenCalledTimes(1)
    expect(mocks.messageWarning).toHaveBeenCalledTimes(1)
    expect(mocks.messageWarning).toHaveBeenCalledWith('t:session.expired')
    expect(window.location.hash).toBe('#/login')
    expect(listener).toHaveBeenCalledTimes(1)
    window.removeEventListener(SESSION_EXPIRED_EVENT, listener)
  })

  it('authToken 已被新登录覆盖时不清 token、不跳转', () => {
    loginWithExpire(3600)
    localStorage.setItem('token', 'new-login-token')

    expect(handleAuthFailure({ reason: 'http-401', authToken: 'tok-1' })).toBe(false)
    expect(authStorage.getItem('token')).toBe('new-login-token')
    expect(window.location.hash).not.toBe('#/login')
    expect(mocks.messageWarning).not.toHaveBeenCalled()
  })

  it('silent 时不弹 toast，但仍清理并跳转', () => {
    loginWithExpire(3600)
    expect(handleAuthFailure({ reason: 'bootstrap', silent: true })).toBe(true)
    expect(mocks.messageWarning).not.toHaveBeenCalled()
    expect(authStorage.getItem('token')).toBeNull()
    expect(window.location.hash).toBe('#/login')
  })

  it('保护期内重复调用只处理一次（并发 401 只提示一次、只跳转一次）', () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE_TS)
    loginWithExpire(3600)
    registerPendingRequestCanceller(vi.fn())

    expect(handleAuthFailure({ reason: 'http-401' })).toBe(true)
    // 模拟极端情况：保护期内 token 又被写回（如自动重登），再次 401 也应被保护期拦截
    localStorage.setItem(`profile:${PROFILE_ID}:token`, 'tok-2')
    expect(handleAuthFailure({ reason: 'http-401' })).toBe(false)
    expect(mocks.messageWarning).toHaveBeenCalledTimes(1)

    vi.setSystemTime(BASE_TS + AUTH_FAILURE_GUARD_S * 1000 + 1)
    expect(handleAuthFailure({ reason: 'http-401' })).toBe(true)
    expect(mocks.messageWarning).toHaveBeenCalledTimes(2)
  })

  it('总开关关闭（回滚）：HTTP 401 / 到期巡检不处理，业务码 401 沿用改造前流程与文案', () => {
    mocks.sessionManage.value = false
    loginWithExpire(3600)
    expect(handleAuthFailure({ reason: 'http-401' })).toBe(false)
    expect(handleAuthFailure({ reason: 'expiry-check' })).toBe(false)
    expect(authStorage.getItem('token')).toBe('tok-1')
    expect(mocks.messageWarning).not.toHaveBeenCalled()

    expect(handleAuthFailure({ reason: 'biz-401' })).toBe(true)
    expect(mocks.messageWarning).toHaveBeenCalledWith('登录过期请重新登录！')
    expect(authStorage.getItem('token')).toBeNull()
    expect(window.location.hash).toBe('#/login')
  })

  it('总开关关闭但 force=true 时仍执行（供测试/显式清理复用）', () => {
    mocks.sessionManage.value = false
    loginWithExpire(3600)
    expect(handleAuthFailure({ reason: 'expiry-check', force: true })).toBe(true)
    expect(authStorage.getItem('token')).toBeNull()
  })
})

describe('SessionService.keepAlive', () => {
  beforeEach(() => {
    resetAll()
    vi.useFakeTimers()
    vi.setSystemTime(BASE_TS)
  })

  it('无 token 时不保活', () => {
    touchActivity(BASE_TS)
    expect(isKeepAliveDue(BASE_TS)).toBe(false)
  })

  it('无交互（从未 touchActivity）时不保活', () => {
    loginWithoutMeta()
    expect(isKeepAliveDue(BASE_TS)).toBe(false)
  })

  it('距上次活跃超过 KEEPALIVE_IDLE_S 时不保活', () => {
    loginWithoutMeta()
    touchActivity(BASE_TS)
    expect(isKeepAliveDue(BASE_TS + KEEPALIVE_IDLE_S * 1000 + 1)).toBe(false)
  })

  it('近 5 分钟内有交互且距上次保活满间隔时到期；markKeepAlive 后不再到期', () => {
    loginWithoutMeta()
    touchActivity(BASE_TS + 600_000)
    expect(isKeepAliveDue(BASE_TS + 600_000)).toBe(true)

    markKeepAlive(BASE_TS + 600_000)
    expect(isKeepAliveDue(BASE_TS + 600_000 + 599_000)).toBe(false)
    expect(isKeepAliveDue(BASE_TS + 600_000 + 601_000)).toBe(false) // 距活跃已超 5 分钟
  })

  it('touchActivity 节流：1 秒内多次调用不更新 lastActiveAt', () => {
    touchActivity(BASE_TS)
    touchActivity(BASE_TS + 500)
    expect(getIdleMs(BASE_TS + 500)).toBe(500)
    touchActivity(BASE_TS + 1_500)
    expect(getIdleMs(BASE_TS + 1_500)).toBe(0)
  })
})
