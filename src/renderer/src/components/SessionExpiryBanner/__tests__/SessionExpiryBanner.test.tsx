import type { TokenExpireInfo } from '@renderer/services/SessionService'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import SessionExpiryBanner, { calcMinutes, SessionExpiryBannerView } from '../index'

vi.mock('@logger', () => ({
  loggerService: { withContext: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }) }
}))

const HOST_ID = 'session-expiry-banner-host'
const MINUTE_MS = 60_000
const NOW = Date.now()

function infoOf(remainingMs: number | null): TokenExpireInfo {
  return { issuedAt: NOW - 60 * MINUTE_MS, expiresAt: NOW + (remainingMs ?? 0), remainingMs, clockSkew: false }
}

/** 剩余时间不足 1 分钟（remainingMs 为 null 表示时钟回拨）的夹具 */
const lessThanMinute: TokenExpireInfo = { issuedAt: NOW, expiresAt: NOW + 1_000, remainingMs: null, clockSkew: true }

/** createRoot().render() 为并发异步渲染，需在 act 中触发并等待提交 */
async function showAndWait(info: TokenExpireInfo): Promise<void> {
  await act(async () => {
    SessionExpiryBanner.show(info)
  })
  await waitFor(() => {
    expect(screen.getByTestId('session-expiry-banner')).toBeTruthy()
  })
}

describe('calcMinutes', () => {
  it('分钟数向上取整', () => {
    expect(calcMinutes(infoOf(5 * MINUTE_MS + 1))).toBe(6)
    expect(calcMinutes(infoOf(30 * MINUTE_MS))).toBe(30)
    expect(calcMinutes(infoOf(29 * MINUTE_MS + 59_000))).toBe(30)
  })

  it('≤ 1 分钟返回 0（表示展示「不足 1 分钟」）', () => {
    expect(calcMinutes(infoOf(60_000))).toBe(0)
    expect(calcMinutes(infoOf(1_000))).toBe(0)
    expect(calcMinutes(infoOf(0))).toBe(0)
  })

  it('remainingMs 缺失时按 0 处理', () => {
    expect(calcMinutes(lessThanMinute)).toBe(0)
  })
})

describe('SessionExpiryBannerView', () => {
  it('渲染临期/过期文案并包含向上取整后的分钟数', () => {
    render(<SessionExpiryBannerView minutes={7} onClose={vi.fn()} />)
    const banner = screen.getByTestId('session-expiry-banner')
    expect(banner.getAttribute('role')).toBe('alert')
    expect(banner.textContent).toContain('7')
  })

  it('不足 1 分钟时展示专门文案（不含分钟数字）', () => {
    render(<SessionExpiryBannerView minutes={0} onClose={vi.fn()} />)
    const text = screen.getByTestId('session-expiry-banner').textContent ?? ''
    expect(text).not.toContain('0 分钟')
    expect(text).not.toContain('0 minutes')
  })

  it('点击关闭：调用 onClose，不清 token、不跳转', () => {
    localStorage.setItem('profile:p:token', 'tok-1')
    const onClose = vi.fn()
    render(<SessionExpiryBannerView minutes={5} onClose={onClose} />)
    fireEvent.click(screen.getByTestId('session-expiry-close'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem('profile:p:token')).toBe('tok-1')
    expect(window.location.hash).toBe('')
  })

  it('点击重新登录：关闭横幅并跳转登录页', () => {
    const onClose = vi.fn()
    render(<SessionExpiryBannerView minutes={5} onClose={onClose} />)
    fireEvent.click(screen.getByTestId('session-expiry-relogin'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(window.location.hash).toBe('#/login')
  })
})

describe('SessionExpiryBanner（命令式 API）', () => {
  beforeEach(() => {
    SessionExpiryBanner.hide()
    document.getElementById(HOST_ID)?.remove()
    window.location.hash = ''
  })

  it('show 渲染到独立宿主节点并返回 true', async () => {
    let result: boolean | undefined
    await act(async () => {
      result = SessionExpiryBanner.show(infoOf(10 * MINUTE_MS))
    })
    expect(result).toBe(true)
    const host = document.getElementById(HOST_ID)
    expect(host?.parentElement).toBe(document.body)
    await waitFor(() => expect(host?.childElementCount).toBe(1))
    expect(document.querySelectorAll('[data-testid="session-expiry-banner"]').length).toBe(1)
  })

  it('未 show 时 hide 为无操作', () => {
    expect(() => SessionExpiryBanner.hide()).not.toThrow()
    expect(document.getElementById(HOST_ID)).toBeNull()
  })

  it('hide 后横幅不再出现', async () => {
    await showAndWait(infoOf(10 * MINUTE_MS))
    await act(async () => {
      SessionExpiryBanner.hide()
    })
    await waitFor(() => expect(document.getElementById(HOST_ID)?.childElementCount ?? 0).toBe(0))
    expect(document.querySelector('[data-testid="session-expiry-banner"]')).toBeNull()
  })

  it('重复 show 复用同一宿主节点，不叠加多条横幅', async () => {
    await showAndWait(infoOf(10 * MINUTE_MS))
    await act(async () => {
      SessionExpiryBanner.show(infoOf(20 * MINUTE_MS))
    })
    expect(document.getElementById(HOST_ID)?.childElementCount).toBe(1)
    expect(document.querySelectorAll('[data-testid="session-expiry-banner"]').length).toBe(1)
  })
})
