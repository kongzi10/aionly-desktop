import type { VoucherDetail } from '@renderer/api/coupon'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import type * as ReactI18next from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  addDirectRecharge: vi.fn(),
  addRecharge: vi.fn(),
  exchange: vi.fn(),
  queryMoneyConfig: vi.fn(),
  wxRechargeInquiry: vi.fn(),
  wxRechargeWx: vi.fn(),
  getVoucherWebList: vi.fn(),
  getConfigKey: vi.fn(),
  getDictsByType: vi.fn(),
  getCurrentUserData: vi.fn()
}))

vi.mock('@renderer/api/balance', () => ({
  addDirectRecharge: mocks.addDirectRecharge,
  addRecharge: mocks.addRecharge,
  exchange: mocks.exchange,
  queryMoneyConfig: mocks.queryMoneyConfig,
  wxRechargeInquiry: mocks.wxRechargeInquiry,
  wxRechargeWx: mocks.wxRechargeWx
}))
vi.mock('@renderer/api/coupon', () => ({ getVoucherWebList: mocks.getVoucherWebList }))
vi.mock('@renderer/api/system', () => ({
  getConfigKey: mocks.getConfigKey,
  getDictsByType: mocks.getDictsByType
}))
vi.mock('@renderer/api/user', () => ({ getCurrentUserData: mocks.getCurrentUserData }))
// 真实 store 的 selector 语义：useAppSelector(selector) 由 selector 从 state 取值
const reduxState = vi.hoisted(() => ({
  state: {
    user: {
      token: 'token-1',
      userInfo: { userId: 'user-1', userLabel: '1', userSubjectType: '1' }
    }
  }
}))
vi.mock('@renderer/store', () => ({
  useAppSelector: (selector: (s: typeof reduxState.state) => unknown) => selector(reduxState.state)
}))
vi.mock('@renderer/store/user', () => ({
  selectToken: (s: { user: { token: string } }) => s.user.token,
  selectUserInfo: (s: { user: { userInfo: unknown } }) => s.user.userInfo
}))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof ReactI18next>()),
  useTranslation: () => ({ t: (key: string) => key })
}))

import { useRecharge } from '../useRecharge'

/** 面额 10、无门槛的可用券：选 10 元档位时应付金额被抵为 0，走直接充值 */
const voucher: VoucherDetail = {
  id: 'v-1',
  voucherCode: 'VC-1',
  parValue: '10',
  voucherVo: { parValue: '10', useThreshold: '0', useThresholdType: '0', discountOverlay: 0 }
}

const renderRecharge = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const refetchSpy = vi.spyOn(queryClient, 'refetchQueries')
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  const hook = renderHook(() => useRecharge(), { wrapper })
  return { ...hook, queryClient, refetchSpy }
}

/**
 * 走到「全额券抵扣」的待提交状态：
 * 等券列表就绪 → 选 10 元档位（最优券自动抵扣，应付 0）→ 选支付方式 → 等 hook 重渲染。
 * submit 是 useCallback，必须等重渲染后才能拿到含最新 hzGold / hzRmb 的闭包。
 */
const prepareDirect = async (result: { current: ReturnType<typeof useRecharge> }) => {
  await waitFor(() => expect(result.current.couponList).toHaveLength(1))
  act(() => result.current.chooseCoin({ configMoney: 100, rmb: 10 }, 0))
  act(() => result.current.choosePay('zfb'))
  await waitFor(() => {
    expect(result.current.hzRmb).toBe('0.00')
    expect(result.current.payType).toBe('zfb')
    expect(result.current.isConfirmDisabled).toBe(false)
  })
}

describe('useRecharge 代金券全额抵扣（direct）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    Object.assign(window, { toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } })
    mocks.queryMoneyConfig.mockResolvedValue({
      code: 200,
      data: { moneyPayList: [{ configMoney: 100, rmb: 10 }], hzBalance: 0 }
    })
    mocks.getVoucherWebList.mockResolvedValue({ rows: [voucher] })
    // 返回一个匹配当前域名的支付宝渠道，使支付方式可选（否则 isConfirmDisabled 恒为 true）
    mocks.getDictsByType.mockImplementation(async (type: string) =>
      type === 'payment_alipay'
        ? { data: [{ dictType: type, dictLabel: '本地', dictValue: 'localhost' }] }
        : { data: [] }
    )
    mocks.getConfigKey.mockResolvedValue({ data: 'false' })
    mocks.getCurrentUserData.mockResolvedValue({ data: { user: { rechargeStatus: '1' } } })
    mocks.addDirectRecharge.mockResolvedValue({ code: 200, data: { orderNumMy: 'ORDER-1' } })
  })

  it('直接充值成功后立即刷新余额，而不是等 30s 轮询或重新挂载', async () => {
    const { result, refetchSpy } = renderRecharge()

    await prepareDirect(result)

    const submitResult = await act(async () => result.current.submit())

    expect(submitResult).toEqual({ kind: 'direct', orderNumMy: 'ORDER-1' })
    expect(mocks.addDirectRecharge).toHaveBeenCalledOnce()
    expect(mocks.addRecharge).not.toHaveBeenCalled()
    // 顶栏金额依赖 ['balance'] 查询：必须被主动重拉
    expect(refetchSpy).toHaveBeenCalledWith({ queryKey: ['balance'] })
  })

  it('直接充值成功后重拉券列表，已用掉的券从可选项中移除', async () => {
    const { result } = renderRecharge()

    await prepareDirect(result)

    await act(async () => result.current.submit())

    await waitFor(() => expect(mocks.getVoucherWebList).toHaveBeenCalledTimes(2))
  })

  it('直接充值失败时不刷新余额', async () => {
    mocks.addDirectRecharge.mockResolvedValue({ code: 500, msg: '余额不足' })
    const { result, refetchSpy } = renderRecharge()

    await prepareDirect(result)

    const submitResult = await act(async () => result.current.submit())

    expect(submitResult).toBeUndefined()
    expect(refetchSpy).not.toHaveBeenCalled()
    expect(window.toast.error).toHaveBeenCalled()
  })
})
