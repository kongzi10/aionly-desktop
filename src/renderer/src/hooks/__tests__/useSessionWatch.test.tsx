import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getUserProfileApi: vi.fn(),
  keepAlive: { value: true },
  sessionManage: { value: true }
}))

vi.mock('@renderer/api/login', () => ({ getUserProfileApi: mocks.getUserProfileApi }))
vi.mock('@renderer/config/featureFlags', () => ({
  get FEATURE_TOKEN_KEEPALIVE() {
    return mocks.keepAlive.value
  },
  get FEATURE_TOKEN_SESSION_MANAGE() {
    return mocks.sessionManage.value
  }
}))
vi.mock('@logger', () => ({
  loggerService: { withContext: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }) }
}))

import { ACTIVE_PROFILE_STORAGE_KEY, AUTH_TOKEN_META_KEY, authStorage } from '@renderer/services/ProfileStorageService'
import {
  __resetSessionStateForTests,
  EXPIRY_CHECK_INTERVAL_S,
  EXPIRY_WARN_THRESHOLD_S,
  SESSION_EXPIRED_EVENT
} from '@renderer/services/SessionService'

import { useSessionWatch } from '../useSessionWatch'

const PROFILE_ID = '0123456789abcdef0123456789abcdef'
const BASE_TS = 1_700_000_000_000
const INTERVAL_MS = EXPIRY_CHECK_INTERVAL_S * 1000

function setLoggedIn(expiresInSeconds?: number): void {
  localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, PROFILE_ID)
  localStorage.setItem(`profile:${PROFILE_ID}:token`, 'tok-1')
  if (expiresInSeconds !== undefined) {
    authStorage.setItem(
      AUTH_TOKEN_META_KEY,
      JSON.stringify({ issuedAt: BASE_TS, expiresAt: BASE_TS + expiresInSeconds * 1000, clientId: 'cid' })
    )
  }
}

function getBannerHost() {
  return document.getElementById('session-expiry-banner-host')
}

function mockVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

/**
 * 保活请求次数 = 总调用数 - 启动校验次数。
 * 启动校验在挂载时同步发出一次（登录态 + 可见 + 在线），参数与保活相同，故按调用顺序区分：
 * 首次调用为启动校验，其后为保活。
 */
function keepAliveCalls() {
  return mocks.getUserProfileApi.mock.calls.slice(1)
}

describe('useSessionWatch', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE_TS)
    localStorage.clear()
    // jsdom 不会随 localStorage 清空复位 hash，需手动恢复，避免用例间泄漏
    window.location.hash = ''
    getBannerHost()?.remove()
    mocks.getUserProfileApi.mockReset().mockResolvedValue({ code: 200, data: {} })
    mocks.keepAlive.value = true
    mocks.sessionManage.value = true
    __resetSessionStateForTests()
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('tokenMeta 缺失：不展示横幅、不登出，即使经过多个巡检周期', () => {
    setLoggedIn(undefined)
    const { unmount } = renderHook(() => useSessionWatch())
    void act(() => vi.advanceTimersByTime(INTERVAL_MS * 3))
    expect(getBannerHost()?.childElementCount ?? 0).toBe(0)
    expect(authStorage.getItem('token')).toBe('tok-1')
    unmount()
  })

  it('未到阈值：不展示横幅', () => {
    setLoggedIn(EXPIRY_WARN_THRESHOLD_S * 4)
    const { unmount } = renderHook(() => useSessionWatch())
    void act(() => vi.advanceTimersByTime(INTERVAL_MS * 2))
    expect(getBannerHost()?.childElementCount ?? 0).toBe(0)
    unmount()
  })

  it('到阈值：仅展示一次横幅，后续巡检不重复弹出', () => {
    setLoggedIn(EXPIRY_WARN_THRESHOLD_S - 10)
    const { unmount } = renderHook(() => useSessionWatch())
    expect(getBannerHost()).not.toBeNull()
    expect(getBannerHost()?.childElementCount).toBe(1)

    void act(() => vi.advanceTimersByTime(INTERVAL_MS))
    void act(() => vi.advanceTimersByTime(INTERVAL_MS))
    expect(getBannerHost()?.childElementCount).toBe(1)
    expect(document.querySelectorAll('[data-testid="session-expiry-banner"]').length).toBe(1)
    unmount()
  })

  it('已过期：走统一失效流程（派发失效事件、清 token、跳登录页）并停止巡检', () => {
    setLoggedIn(60)
    vi.setSystemTime(BASE_TS + 61_000)
    const listener = vi.fn()
    window.addEventListener(SESSION_EXPIRED_EVENT, listener)

    const { unmount } = renderHook(() => useSessionWatch())
    expect(listener).toHaveBeenCalledTimes(1)
    expect(authStorage.getItem('token')).toBeNull()
    expect(window.location.hash).toBe('#/login')

    // token 已空：继续推进时间不再重复触发
    void act(() => vi.advanceTimersByTime(INTERVAL_MS * 3))
    expect(listener).toHaveBeenCalledTimes(1)
    window.removeEventListener(SESSION_EXPIRED_EVENT, listener)
    unmount()
  })

  it('visibilitychange=hidden 暂停巡检；visible 后立即巡检一次并恢复', () => {
    setLoggedIn(EXPIRY_WARN_THRESHOLD_S * 4)
    const { unmount } = renderHook(() => useSessionWatch())

    act(() => mockVisibility('hidden'))
    // 推进到已过期：因巡检暂停不应登出
    vi.setSystemTime(BASE_TS + EXPIRY_WARN_THRESHOLD_S * 4000 + 1000)
    void act(() => vi.advanceTimersByTime(INTERVAL_MS * 2))
    expect(authStorage.getItem('token')).toBe('tok-1')

    // 恢复可见：立即巡检一次 → 登出
    act(() => mockVisibility('visible'))
    expect(authStorage.getItem('token')).toBeNull()
    unmount()
  })

  it('offline 暂停巡检；online 后恢复并立即巡检一次', () => {
    setLoggedIn(60)
    const { unmount } = renderHook(() => useSessionWatch())

    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
    void act(() => window.dispatchEvent(new Event('offline')))
    vi.setSystemTime(BASE_TS + 61_000)
    void act(() => vi.advanceTimersByTime(INTERVAL_MS * 2))
    expect(authStorage.getItem('token')).toBe('tok-1')

    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true })
    void act(() => window.dispatchEvent(new Event('online')))
    expect(authStorage.getItem('token')).toBeNull()
    unmount()
  })

  it('总开关关闭：不注册任何巡检 / 保活逻辑', () => {
    mocks.sessionManage.value = false
    setLoggedIn(60)
    vi.setSystemTime(BASE_TS + 61_000)
    const { unmount } = renderHook(() => useSessionWatch())
    void act(() => vi.advanceTimersByTime(INTERVAL_MS * 3))
    void act(() => window.dispatchEvent(new Event('pointerdown')))
    void act(() => vi.advanceTimersByTime(INTERVAL_MS * 5))
    expect(authStorage.getItem('token')).toBe('tok-1')
    expect(mocks.getUserProfileApi).not.toHaveBeenCalled()
    unmount()
  })

  describe('活跃保活', () => {
    it('窗口可见 + 在线 + 近 5 分钟内有交互 + 距上次保活满间隔 → 发保活请求', async () => {
      setLoggedIn(undefined)
      const { unmount } = renderHook(() => useSessionWatch())
      void act(() => window.dispatchEvent(new Event('pointerdown')))
      void act(() => vi.advanceTimersByTime(10 * 60 * 1000 + 30 * 1000))
      expect(keepAliveCalls()).toHaveLength(1)
      expect(keepAliveCalls()[0][0]).toEqual({ showError: false })
      unmount()
    })

    it('无交互时不发保活请求', () => {
      setLoggedIn(undefined)
      const { unmount } = renderHook(() => useSessionWatch())
      void act(() => vi.advanceTimersByTime(10 * 60 * 1000 + 30 * 1000))
      expect(keepAliveCalls()).toHaveLength(0)
      unmount()
    })

    it('距上次保活不足间隔时不重发', () => {
      setLoggedIn(undefined)
      const { unmount } = renderHook(() => useSessionWatch())
      void act(() => window.dispatchEvent(new Event('pointerdown')))
      void act(() => vi.advanceTimersByTime(10 * 60 * 1000 + 30 * 1000))
      expect(keepAliveCalls()).toHaveLength(1)

      // 持续交互但距上次保活仅 5 分钟
      void act(() => window.dispatchEvent(new Event('pointerdown')))
      void act(() => vi.advanceTimersByTime(5 * 60 * 1000))
      void act(() => window.dispatchEvent(new Event('pointerdown')))
      expect(keepAliveCalls()).toHaveLength(1)
      unmount()
    })

    it('窗口隐藏时不发保活请求', () => {
      setLoggedIn(undefined)
      const { unmount } = renderHook(() => useSessionWatch())
      void act(() => window.dispatchEvent(new Event('pointerdown')))
      act(() => mockVisibility('hidden'))
      void act(() => vi.advanceTimersByTime(10 * 60 * 1000 + 30 * 1000))
      expect(keepAliveCalls()).toHaveLength(0)
      unmount()
    })

    it('FEATURE_TOKEN_KEEPALIVE=false：仅保活停止，巡检不受影响', () => {
      mocks.keepAlive.value = false
      setLoggedIn(undefined)
      const { unmount } = renderHook(() => useSessionWatch())
      void act(() => window.dispatchEvent(new Event('pointerdown')))
      void act(() => vi.advanceTimersByTime(10 * 60 * 1000 + 30 * 1000))
      expect(keepAliveCalls()).toHaveLength(0)
      unmount()
    })

    it('保活失败（非 401）只记日志不抛出，不影响后续巡检', async () => {
      mocks.getUserProfileApi.mockRejectedValue(new Error('boom'))
      setLoggedIn(undefined)
      const { unmount } = renderHook(() => useSessionWatch())
      void act(() => window.dispatchEvent(new Event('pointerdown')))
      await act(async () => {
        vi.advanceTimersByTime(10 * 60 * 1000 + 30 * 1000)
      })
      expect(authStorage.getItem('token')).toBe('tok-1')
      unmount()
    })
  })

  it('卸载时清理定时器、事件监听与横幅', () => {
    setLoggedIn(EXPIRY_WARN_THRESHOLD_S - 10)
    const { unmount } = renderHook(() => useSessionWatch())
    expect(getBannerHost()?.childElementCount).toBe(1)
    unmount()
    expect(getBannerHost()?.childElementCount ?? 0).toBe(0)

    // 卸载后事件不再触发任何副作用
    vi.setSystemTime(BASE_TS + EXPIRY_WARN_THRESHOLD_S * 4000)
    const callsBefore = mocks.getUserProfileApi.mock.calls.length
    void act(() => window.dispatchEvent(new Event('online')))
    expect(mocks.getUserProfileApi.mock.calls.length).toBe(callsBefore)
    expect(authStorage.getItem('token')).toBe('tok-1')
  })

  it('重新登录（token 变化）后重置提醒状态：旧横幅消失，不再重复提醒', () => {
    setLoggedIn(EXPIRY_WARN_THRESHOLD_S - 10)
    const { unmount } = renderHook(() => useSessionWatch())
    expect(getBannerHost()?.childElementCount).toBe(1)

    // 新 token + 新的 tokenMeta（远离到期）
    localStorage.setItem(`profile:${PROFILE_ID}:token`, 'tok-2')
    authStorage.setItem(
      AUTH_TOKEN_META_KEY,
      JSON.stringify({ issuedAt: BASE_TS, expiresAt: BASE_TS + EXPIRY_WARN_THRESHOLD_S * 4000, clientId: 'cid' })
    )
    void act(() => vi.advanceTimersByTime(INTERVAL_MS))
    expect(getBannerHost()?.childElementCount ?? 0).toBe(0)
    unmount()
  })

  describe('启动校验', () => {
    it('登录态 + 在线：挂载后发一次校验请求，后续巡检不重复', async () => {
      setLoggedIn(undefined)
      const { unmount } = renderHook(() => useSessionWatch())
      expect(mocks.getUserProfileApi).toHaveBeenCalledTimes(1)
      expect(mocks.getUserProfileApi).toHaveBeenCalledWith({ showError: false })

      await act(async () => {
        vi.advanceTimersByTime(INTERVAL_MS * 3)
      })
      expect(mocks.getUserProfileApi).toHaveBeenCalledTimes(1)
      expect(authStorage.getItem('token')).toBe('tok-1')
      unmount()
    })

    it('无 token：不发校验请求', () => {
      const { unmount } = renderHook(() => useSessionWatch())
      expect(mocks.getUserProfileApi).not.toHaveBeenCalled()
      unmount()
    })

    it('离线启动：不发校验；online 后补做一次', async () => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
      setLoggedIn(undefined)
      const { unmount } = renderHook(() => useSessionWatch())
      expect(mocks.getUserProfileApi).not.toHaveBeenCalled()

      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true })
      await act(async () => {
        window.dispatchEvent(new Event('online'))
      })
      expect(mocks.getUserProfileApi).toHaveBeenCalledTimes(1)
      unmount()
    })

    it('后台启动：不发校验；visible 后补做一次', async () => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      setLoggedIn(undefined)
      const { unmount } = renderHook(() => useSessionWatch())
      expect(mocks.getUserProfileApi).not.toHaveBeenCalled()

      await act(async () => {
        mockVisibility('visible')
      })
      expect(mocks.getUserProfileApi).toHaveBeenCalledTimes(1)
      unmount()
    })

    it('校验遇 HTTP 401 且 request.ts 未处理（被保护期吞掉）：兜底走统一失效流程', async () => {
      setLoggedIn(undefined)
      mocks.getUserProfileApi.mockRejectedValueOnce(Object.assign(new Error('401'), { response: { status: 401 } }))
      const listener = vi.fn()
      window.addEventListener(SESSION_EXPIRED_EVENT, listener)
      const { unmount } = renderHook(() => useSessionWatch())

      await act(async () => {
        vi.advanceTimersByTime(0)
      })
      expect(listener).toHaveBeenCalledTimes(1)
      expect(authStorage.getItem('token')).toBeNull()
      expect(window.location.hash).toBe('#/login')
      window.removeEventListener(SESSION_EXPIRED_EVENT, listener)
      unmount()
    })

    it('校验遇 401 但 token 已被清除（request.ts 已处理）：不重复触发失效流程', async () => {
      setLoggedIn(undefined)
      mocks.getUserProfileApi.mockImplementationOnce(async () => {
        // 模拟 request.ts 拦截器已先行清理 token
        localStorage.removeItem(`profile:${PROFILE_ID}:token`)
        throw Object.assign(new Error('401'), { response: { status: 401 } })
      })
      const listener = vi.fn()
      window.addEventListener(SESSION_EXPIRED_EVENT, listener)
      const { unmount } = renderHook(() => useSessionWatch())

      await act(async () => {
        vi.advanceTimersByTime(0)
      })
      expect(listener).not.toHaveBeenCalled()
      window.removeEventListener(SESSION_EXPIRED_EVENT, listener)
      unmount()
    })

    it('校验失败（网络错误 / 非 401）：不登出，仅记日志', async () => {
      mocks.getUserProfileApi.mockRejectedValueOnce(new Error('Network Error'))
      setLoggedIn(undefined)
      const { unmount } = renderHook(() => useSessionWatch())

      await act(async () => {
        vi.advanceTimersByTime(0)
      })
      expect(authStorage.getItem('token')).toBe('tok-1')
      expect(window.location.hash).not.toBe('#/login')
      unmount()
    })

    it('总开关关闭：不发校验请求', () => {
      mocks.sessionManage.value = false
      setLoggedIn(undefined)
      const { unmount } = renderHook(() => useSessionWatch())
      expect(mocks.getUserProfileApi).not.toHaveBeenCalled()
      unmount()
    })
  })
})
