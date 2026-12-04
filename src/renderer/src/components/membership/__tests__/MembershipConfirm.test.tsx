import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import type * as reactI18next from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { PopupContainer } from '../MembershipPopup'

const { mockMembership } = vi.hoisted(() => ({ mockMembership: vi.fn() }))

vi.mock('@renderer/hooks/useMembership', () => ({
  useMembership: () => mockMembership(),
  planMonthlyPrice: () => null,
  shouldShowPlanTag: () => false
}))
vi.mock('@renderer/components/TopView', () => ({ TopView: { show: vi.fn(), hide: vi.fn() } }))
vi.mock('@renderer/store', () => ({ useAppSelector: () => ({ nickName: 'Tester' }) }))
vi.mock('@renderer/store/user', () => ({ selectUserInfo: () => ({}) }))
vi.mock('./DisclaimerReader', () => ({ DisclaimerReader: () => null }))

vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof reactI18next>()
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
    // 只输出 key；若传入 components，则把具名组件占位渲染出来以便断言其交互
    Trans: ({ i18nKey, components }: { i18nKey: string; components?: Record<string, ReactNode> }) => (
      <>
        {i18nKey}
        {components?.refresh}
      </>
    )
  }
})

vi.mock('antd', () => ({
  Modal: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? children : null),
  Checkbox: (props: { checked?: boolean; onChange?: (e: { target: { checked: boolean } }) => void }) => (
    <input
      type="checkbox"
      checked={!!props.checked}
      onChange={(e) => props.onChange?.({ target: { checked: e.target.checked } })}
    />
  ),
  Spin: () => <span data-testid="spin" />,
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>
}))

const PLAN = { id: 1, memberName: '月度会员', currentPrice: 30, originalPrice: 60, month: 1, memberType: '1' }

const buildMembership = (overrides: Record<string, unknown> = {}) => ({
  initLoading: false,
  memberStatus: '2',
  memberDate: '',
  modelList: [],
  planList: [PLAN],
  showPayment: true,
  showPayType: () => true,
  planAct: 0,
  payType: 'zfb',
  hzRmb: 30,
  totalAmount: 30,
  showSunrateFeeTip: false,
  checkAgreement: true,
  isConfirmDisabled: false,
  submitting: false,
  wxFlow: { visible: false },
  payCheck: { polling: false, paid: false },
  choosePlan: vi.fn(),
  choosePay: vi.fn(),
  toggleAgreement: vi.fn(),
  refreshMemberStatus: vi.fn().mockResolvedValue(undefined),
  submit: vi.fn().mockResolvedValue(undefined),
  startWxFlow: vi.fn(),
  closeWxFlow: vi.fn(),
  closePayCheck: vi.fn(),
  manualCheckWx: vi.fn(),
  manualCheckPay: vi.fn(),
  ...overrides
})

let m: ReturnType<typeof buildMembership>

const setup = () => render(<PopupContainer resolve={vi.fn()} />)

const openNotice = async () => {
  fireEvent.click(screen.getByText('membership.tip.notice_title'))
  await screen.findByText('membership.tip.title')
}

beforeEach(() => {
  vi.clearAllMocks()
  m = buildMembership()
  mockMembership.mockImplementation(() => m)
})

describe('MembershipPopup 温馨提示抽屉', () => {
  it('默认不渲染抽屉，支付行展示弱提示与《购买须知》入口', () => {
    setup()
    expect(screen.getByText('membership.tip.hint')).toBeInTheDocument()
    expect(screen.getByText('membership.tip.notice_title')).toBeInTheDocument()
    expect(screen.queryByText('membership.tip.title')).toBeNull()
    // 4 条原文默认不直接暴露在表单里，只在抽屉中展示
    expect(screen.queryByText('membership.tip.item3')).toBeNull()
  })

  it('点「确认充值」直接下单，不再弹二次确认层', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: /membership\.footer\.confirm/ }))
    await waitFor(() => expect(m.submit).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('membership.tip.title')).toBeNull()
  })

  it('确认充值按钮禁用时不会下单', () => {
    m = buildMembership({ isConfirmDisabled: true })
    setup()
    const btn = screen.getByRole('button', { name: /membership\.footer\.confirm/ }) as HTMLButtonElement
    expect(btn.disabled).toBe(true)
    fireEvent.click(btn)
    expect(m.submit).not.toHaveBeenCalled()
  })

  it('点《购买须知》直接打开「温馨提示」抽屉：保留 4 条原文，且不下单', async () => {
    setup()
    await openNotice()

    expect(m.submit).not.toHaveBeenCalled()
    expect(screen.getByText('membership.tip.item1')).toBeInTheDocument()
    expect(screen.getByText('membership.tip.item2')).toBeInTheDocument()
    expect(screen.getByText('membership.tip.item3')).toBeInTheDocument()
    expect(screen.getByText('membership.tip.item4')).toBeInTheDocument()

    // item2「不退款」整条红字
    const warnRow = screen.getByText('membership.tip.item2').closest('.row')
    expect(warnRow).toHaveClass('warn')
  })

  it('抽屉内「刷新」链接调用 refreshMemberStatus', async () => {
    setup()
    await openNotice()
    const refreshLink = screen.getByText('membership.tip.item1').querySelector('.link')
    expect(refreshLink).not.toBeNull()
    fireEvent.click(refreshLink!)
    await waitFor(() => expect(m.refreshMemberStatus).toHaveBeenCalledTimes(1))
    // 刷新不关闭抽屉
    expect(screen.getByText('membership.tip.title')).toBeInTheDocument()
  })

  it('关闭按钮与遮罩点击均关闭抽屉', async () => {
    setup()
    await openNotice()
    fireEvent.click(screen.getByRole('button', { name: 'membership.tip.notice_close' }))
    expect(screen.queryByText('membership.tip.title')).toBeNull()

    await openNotice()
    // 点抽屉遮罩本身（而非内容区）：内容区是遮罩的子元素
    const box = screen.getByText('membership.tip.title').closest('h5')!.parentElement!
    fireEvent.click(box.parentElement!)
    expect(screen.queryByText('membership.tip.title')).toBeNull()
    expect(m.submit).not.toHaveBeenCalled()
  })
})
