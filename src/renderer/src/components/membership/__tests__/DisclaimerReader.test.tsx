import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { __clearDisclaimerCache, DisclaimerReader } from '../DisclaimerReader'

const mockGetAppAgreementApi = vi.fn()
vi.mock('@renderer/api/balance', () => ({
  getAppAgreementApi: (...args: any[]) => mockGetAppAgreementApi(...args)
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key
  })
}))

const MOCK_HTML =
  '<h2>一、总则</h2><p>条款正文 <strong>加粗</strong></p>' +
  '<p><a href="https://example.com/terms">外链</a><a href="javascript:void(0)">空链接</a></p>' +
  '<script>window.__pwned = true</script><img src=x onerror="window.__pwned = true">'

const openExternalMock = vi.fn().mockResolvedValue(undefined)

const setup = (props: Partial<ComponentProps<typeof DisclaimerReader>> = {}) => {
  const onAgree = vi.fn()
  const onClose = vi.fn()
  const utils = render(<DisclaimerReader open onAgree={onAgree} onClose={onClose} {...props} />)
  return { ...utils, onAgree, onClose }
}

beforeEach(() => {
  vi.clearAllMocks()
  __clearDisclaimerCache()
  // 默认接口成功；失败态用例用 mockRejectedValueOnce 覆盖
  mockGetAppAgreementApi.mockResolvedValue({ code: 200, data: MOCK_HTML })
  ;(window as any).api = { shell: { openExternal: openExternalMock } }
  ;(window as any).__pwned = undefined
})

describe('DisclaimerReader', () => {
  it('open=false 时不渲染任何内容', () => {
    render(<DisclaimerReader open={false} onAgree={vi.fn()} onClose={vi.fn()} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('加载失败展示错误态与重试，同意后按钮禁用', async () => {
    mockGetAppAgreementApi.mockRejectedValueOnce(new Error('network'))
    const { onClose } = setup()

    expect(screen.getByText('membership.disclaimer.loading')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('membership.disclaimer.error')).toBeInTheDocument())

    const agree = screen.getByText('membership.disclaimer.agree').closest('button') as HTMLButtonElement
    expect(agree.disabled).toBe(true)

    // 重试后成功（本次成功会写入会话缓存，供后续用例复用）
    mockGetAppAgreementApi.mockResolvedValueOnce({ code: 200, data: MOCK_HTML })
    fireEvent.click(screen.getByText('membership.disclaimer.retry'))
    await waitFor(() => expect(screen.getByText('一、总则')).toBeInTheDocument())
    expect(agree.disabled).toBe(false)

    // 关闭按钮可用
    fireEvent.click(screen.getByTitle('common.close'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('服务端富文本经净化：保留排版标签、移除 script/事件属性', async () => {
    setup()
    await waitFor(() => expect(screen.getByText('一、总则')).toBeInTheDocument())

    const dialog = screen.getByRole('dialog')
    expect(dialog.querySelector('h2')).not.toBeNull()
    expect(dialog.querySelector('strong')).not.toBeNull()
    expect(dialog.querySelector('script')).toBeNull()
    expect(dialog.querySelector('img')).toBeNull()
    expect((window as any).__pwned).toBeUndefined()
  })

  it('会话缓存：再次打开不重复请求接口', async () => {
    // 本用例自足：先成功加载一次写入缓存
    mockGetAppAgreementApi.mockResolvedValue({ code: 200, data: MOCK_HTML })
    const first = setup()
    await waitFor(() => expect(screen.getByText('一、总则')).toBeInTheDocument())
    expect(mockGetAppAgreementApi.mock.calls.length).toBe(1)
    first.unmount()

    // 再次打开：命中缓存，不再请求
    setup()
    await waitFor(() => expect(screen.getByText('一、总则')).toBeInTheDocument())
    expect(mockGetAppAgreementApi.mock.calls.length).toBe(1)
  })

  it('点击同意回调 onAgree', async () => {
    const { onAgree } = setup()
    await waitFor(() => expect(screen.getByText('一、总则')).toBeInTheDocument())
    fireEvent.click(screen.getByText('membership.disclaimer.agree'))
    expect(onAgree).toHaveBeenCalledTimes(1)
  })

  it('Esc 与遮罩点击触发 onClose，且不触发 onAgree', async () => {
    const { onClose, onAgree } = setup()
    await waitFor(() => expect(screen.getByText('一、总则')).toBeInTheDocument())

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    const overlay = screen.getByRole('dialog').parentElement as HTMLElement
    fireEvent.click(overlay)
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(onAgree).not.toHaveBeenCalled()
  })

  it('富文本链接拦截：http(s) 走系统浏览器，javascript: 不打开', async () => {
    setup()
    await waitFor(() => expect(screen.getByText('一、总则')).toBeInTheDocument())

    const ext = screen.getByText('外链')
    // 组件内 preventDefault，fireEvent 返回 false 证明容器内导航被阻止
    expect(fireEvent.click(ext)).toBe(false)
    expect(openExternalMock).toHaveBeenCalledWith('https://example.com/terms')

    fireEvent.click(screen.getByText('空链接'))
    expect(openExternalMock).toHaveBeenCalledTimes(1)
  })

  it('V4 方案不含「在浏览器打开」按钮', async () => {
    setup()
    await waitFor(() => expect(screen.getByText('一、总则')).toBeInTheDocument())
    expect(screen.queryByText(/在浏览器打开|Open in browser/i)).toBeNull()
    // 浮层内仅关闭 + 同意两个按钮
    expect(screen.getAllByRole('button').length).toBe(2)
  })
})
