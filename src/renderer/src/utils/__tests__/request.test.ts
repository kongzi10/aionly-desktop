import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const interceptors = {
    request: { use: vi.fn() },
    response: { use: vi.fn() }
  }
  return {
    interceptors,
    messageWarning: vi.fn(),
    messageError: vi.fn(),
    t: vi.fn((key: string) => `t:${key}`),
    sessionManage: { value: true },
    handleAuthFailure: vi.fn(() => true),
    touchActivity: vi.fn(),
    registerPendingRequestCanceller: vi.fn(),
    assertCurrent: vi.fn(),
    isCurrent: vi.fn(() => true),
    capture: vi.fn(() => 1),
    removeAllPending: vi.fn(),
    checkStatus: vi.fn()
  }
})

vi.mock('axios', () => ({
  default: {
    create: vi.fn(() => ({
      interceptors: mocks.interceptors,
      get: vi.fn(),
      post: vi.fn(),
      put: vi.fn(),
      delete: vi.fn()
    }))
  }
}))
vi.mock('antd', () => ({ message: { warning: mocks.messageWarning, error: mocks.messageError } }))
vi.mock('@renderer/i18n', () => ({ default: { t: mocks.t } }))
vi.mock('@renderer/services/SessionService', () => ({
  handleAuthFailure: mocks.handleAuthFailure,
  touchActivity: mocks.touchActivity,
  registerPendingRequestCanceller: mocks.registerPendingRequestCanceller
}))
vi.mock('@renderer/services/ProfileRendererRuntime', () => ({
  profileGeneration: {
    assertCurrent: mocks.assertCurrent,
    isCurrent: mocks.isCurrent,
    capture: mocks.capture
  }
}))
vi.mock('@renderer/services/ProfileStorageService', async () => {
  const actual = await vi.importActual<any>('@renderer/services/ProfileStorageService')
  return { ...actual }
})
vi.mock('@renderer/utils/helper/axiosCancel', () => ({
  AxiosCanceler: class {
    addPending() {}
    removePending() {}
    removeAllPending = mocks.removeAllPending
  }
}))
vi.mock('@renderer/utils/helper/checkStatus', () => ({ checkStatus: mocks.checkStatus }))
vi.mock('@logger', () => ({
  loggerService: { withContext: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }) }
}))

import { authStorage } from '@renderer/services/ProfileStorageService'

import request from '../request'

/** 取出响应拦截器（成功 / 失败） */
function getResponseInterceptors() {
  const calls = mocks.interceptors.response.use.mock.calls
  return calls[calls.length - 1] as [onFulfilled: any, onRejected: any]
}

function makeAxiosError(status?: number, config: any = {}, msg?: string) {
  // 真实 axios 对有响应的错误 message 为 "Request failed with status code N"，与网络错误区分
  const err: any = new Error(
    msg ?? (status !== undefined ? `Request failed with status code ${status}` : 'Network Error')
  )
  err.config = config
  err.response = status !== undefined ? { status, data: { msg: 'err' } } : undefined
  return err
}

describe('request 响应拦截器（登录态失效处理）', () => {
  let onFulfilled: any
  let onRejected: any

  beforeEach(() => {
    localStorage.clear()
    mocks.messageWarning.mockReset()
    mocks.messageError.mockReset()
    mocks.sessionManage.value = true
    mocks.handleAuthFailure.mockReset()
    mocks.handleAuthFailure.mockReturnValue(true)
    mocks.touchActivity.mockReset()
    mocks.assertCurrent.mockReset()
    mocks.isCurrent.mockReset().mockReturnValue(true)
    mocks.checkStatus.mockReset()
    mocks.removeAllPending.mockReset()
    ;[onFulfilled, onRejected] = getResponseInterceptors()
  })

  describe('成功分支（HTTP 200）', () => {
    it('业务码 401 + isToken:false → reject，不触发失效流程', async () => {
      const data = { code: '401', msg: 'x' }
      await expect(onFulfilled({ data, config: { url: '/pub', headers: { isToken: false } } })).rejects.toEqual(data)
      expect(mocks.handleAuthFailure).not.toHaveBeenCalled()
    })

    it('业务码 401（鉴权接口）→ 调用 handleAuthFailure(biz-401)，已处理则 resolve(undefined)', async () => {
      const data = { code: '401', msg: 'x' }
      const config = { url: '/api', __authToken: 'tok', headers: {} }
      await expect(onFulfilled({ data, config })).resolves.toBeUndefined()
      expect(mocks.handleAuthFailure).toHaveBeenCalledWith(
        expect.objectContaining({ url: '/api', reason: 'biz-401', authToken: 'tok' })
      )
    })

    it('业务码 401 未被处理（旧响应 / 已处理）→ reject 交调用方', async () => {
      mocks.handleAuthFailure.mockReturnValue(false)
      const data = { code: '401', msg: 'x' }
      await expect(onFulfilled({ data, config: { url: '/api', __authToken: 'tok' } })).rejects.toEqual(data)
    })

    it('成功响应调用 touchActivity（复用自然请求保活）', async () => {
      const data = { code: 200, data: 1 }
      expect(onFulfilled({ data, config: { url: '/api' } })).toBe(data)
      expect(mocks.touchActivity).toHaveBeenCalledTimes(1)
    })

    it('业务错误（code!=200）不触发失效流程、不调用 touchActivity', async () => {
      const data = { code: 500, msg: 'boom' }
      await expect(onFulfilled({ data, config: { url: '/api' } })).rejects.toBe('boom')
      expect(mocks.handleAuthFailure).not.toHaveBeenCalled()
      expect(mocks.touchActivity).not.toHaveBeenCalled()
    })
  })

  describe('错误分支', () => {
    it('HTTP 401 且请求携带了 Authorization → handleAuthFailure(http-401)，不走 checkStatus', async () => {
      const config = { url: '/api', __authToken: 'tok', __authHeaderSent: true, showError: true }
      const err = makeAxiosError(401, config)
      await expect(onRejected(err)).rejects.toBe(err)
      expect(mocks.handleAuthFailure).toHaveBeenCalledWith(
        expect.objectContaining({ url: '/api', reason: 'http-401', authToken: 'tok' })
      )
      expect(mocks.checkStatus).not.toHaveBeenCalled()
      expect(mocks.messageError).not.toHaveBeenCalled()
    })

    it('HTTP 401 但未携带 Authorization（匿名接口被网关拦截）→ 不触发失效，提示 clientDisabled', async () => {
      const config = { url: '/pub/login', __authToken: null, __authHeaderSent: false, showError: true }
      const err = makeAxiosError(401, config)
      await expect(onRejected(err)).rejects.toBe(err)
      expect(mocks.handleAuthFailure).not.toHaveBeenCalled()
      expect(mocks.messageError).toHaveBeenCalledWith('t:session.clientDisabled')
    })

    it('HTTP 401 未携带 Authorization 且 showError=false → 不提示、不触发失效', async () => {
      const config = { url: '/pub', __authHeaderSent: false, showError: false }
      const err = makeAxiosError(401, config)
      await expect(onRejected(err)).rejects.toBe(err)
      expect(mocks.handleAuthFailure).not.toHaveBeenCalled()
      expect(mocks.messageError).not.toHaveBeenCalled()
    })

    it('HTTP 403 维持现状：交给 checkStatus 处理', async () => {
      const config = { url: '/api', __authHeaderSent: true, showError: true }
      const err = makeAxiosError(403, config)
      await expect(onRejected(err)).rejects.toBe(err)
      expect(mocks.handleAuthFailure).not.toHaveBeenCalled()
      expect(mocks.checkStatus).toHaveBeenCalledWith(403, 'err', true)
    })

    it('网络错误 / 超时（无 response）不触发失效流程', async () => {
      const err = makeAxiosError(undefined, { showError: true })
      await expect(onRejected(err)).rejects.toBe(err)
      expect(mocks.handleAuthFailure).not.toHaveBeenCalled()
      expect(mocks.messageError).toHaveBeenCalledWith('网络错误！请您稍后重试')
    })

    it('旧 Profile 的请求在身份切换后晚到 401 → 直接丢弃，不清理新 Profile 登录态', async () => {
      mocks.isCurrent.mockReturnValue(false)
      const config = { url: '/api', __authToken: 'old', __authHeaderSent: true, __profileGeneration: 0 }
      const err = makeAxiosError(401, config)
      await expect(onRejected(err)).rejects.toBe(err)
      expect(mocks.handleAuthFailure).not.toHaveBeenCalled()
      expect(mocks.checkStatus).not.toHaveBeenCalled()
      expect(mocks.messageError).not.toHaveBeenCalled()
    })

    it('请求未携带 token 时 __authHeaderSent=false（isToken:false）', () => {
      localStorage.setItem('token', 'tok')
      const [onRequest] = mocks.interceptors.request.use.mock.calls.at(-1) as [any, any]
      const cfg: any = { headers: { isToken: false }, method: 'get', url: '/pub' }
      onRequest(cfg)
      expect(cfg.__authHeaderSent).toBe(false)
      expect(cfg.headers.Authorization).toBeUndefined()
    })

    it('请求携带 token 时 __authHeaderSent=true 并附加 Authorization', () => {
      localStorage.setItem('token', 'tok')
      const [onRequest] = mocks.interceptors.request.use.mock.calls.at(-1) as [any, any]
      const cfg: any = { headers: {}, method: 'get', url: '/api' }
      onRequest(cfg)
      expect(cfg.__authHeaderSent).toBe(true)
      expect(cfg.headers.Authorization).toBe('Bearer tok')
      expect(cfg.__authToken).toBe('tok')
    })

    it('模块加载时向 SessionService 注册在途请求取消器', () => {
      expect(mocks.registerPendingRequestCanceller).toHaveBeenCalledTimes(1)
      mocks.registerPendingRequestCanceller.mock.calls[0][0]()
      expect(mocks.removeAllPending).toHaveBeenCalledTimes(1)
    })
  })

  it('authStorage 基线：无 token 时读不到', () => {
    expect(authStorage.getItem('token')).toBeNull()
    void request
  })
})
