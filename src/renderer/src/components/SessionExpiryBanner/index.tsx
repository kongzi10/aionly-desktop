import { CloseOutlined, WarningOutlined } from '@ant-design/icons'
import { loggerService } from '@logger'
import i18n from '@renderer/i18n'
import { type TokenExpireInfo } from '@renderer/services/SessionService'
import { Button } from 'antd'
import React, { memo } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import styled from 'styled-components'

const logger = loggerService.withContext('SessionExpiryBanner')

/** 宿主节点 id */
const HOST_ID = 'session-expiry-banner-host'

/** 分钟数向上取整；≤ 1 分钟返回 0（横幅改显示「不足 1 分钟」） */
export function calcMinutes(info: TokenExpireInfo): number {
  const remainingMs = info.remainingMs ?? 0
  if (remainingMs <= 60_000) return 0
  return Math.ceil(remainingMs / 60_000)
}

interface BannerProps {
  minutes: number
  onClose: () => void
}

/**
 * 顶部非模态提醒横幅：文案 + 「重新登录」+ 关闭。
 * 固定在顶部、不覆盖全屏、不拦截输入（与 TopView 的全屏点击遮罩不同，避免打断长文本输入）。
 */
export const SessionExpiryBannerView: React.FC<BannerProps> = memo(({ minutes, onClose }) => {
  const text =
    minutes <= 1
      ? i18n.t('session.expiringLessThanMinute')
      : i18n.t('session.expiringSoon', { minutes: String(minutes) })

  const handleRelogin = () => {
    onClose()
    // 不在此清 token：真正过期时由巡检 / 401 兜底
    window.location.hash = '/login'
  }

  return (
    <Container role="alert" data-testid="session-expiry-banner">
      <WarningOutlined />
      <Text>{text}</Text>
      <Button type="link" size="small" onClick={handleRelogin} data-testid="session-expiry-relogin">
        {i18n.t('session.reloginNow')}
      </Button>
      <Button
        type="text"
        size="small"
        aria-label={i18n.t('common.close')}
        onClick={onClose}
        icon={<CloseOutlined />}
        data-testid="session-expiry-close"
      />
    </Container>
  )
})
SessionExpiryBannerView.displayName = 'SessionExpiryBannerView'

/** 固定在窗口顶部（标题栏下方），仅横幅条自身占位，不阻挡下方交互 */
const Container = styled.div`
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  font-size: 13px;
  color: var(--color-warning, #d97706);
  background: color-mix(in srgb, var(--color-warning, #d97706) 12%, var(--color-background, #fff));
  border-bottom: 1px solid color-mix(in srgb, var(--color-warning, #d97706) 35%, transparent);
`

const Text = styled.span`
  flex: 1;
  min-width: 0;
`

let root: Root | null = null

function ensureHost(): HTMLElement {
  let host = document.getElementById(HOST_ID)
  if (!host) {
    // 宿主节点被外部移除（如测试清理）：旧 root 已绑定在脱离文档的节点上，必须一并丢弃。
    // 延迟到微任务卸载，避免在另一棵 React 树的渲染过程中同步卸载（React 会告警且存在竞态）。
    if (root) {
      const staleRoot = root
      root = null
      void Promise.resolve().then(() => staleRoot.unmount())
    }
    host = document.createElement('div')
    host.id = HOST_ID
    document.body.appendChild(host)
  }
  return host
}

export default class SessionExpiryBanner {
  /**
   * 关闭横幅。保留 React 根、仅清空内容：
   * 本方法常在另一棵 React 树的 effect 内被调用，此时同步 root.unmount() 会触发
   * "unmount a root while React was already rendering" 警告并存在竞态。
   */
  static hide() {
    if (root) root.render(null)
  }

  /**
   * 展示一次到期提醒。
   * @returns 是否实际展示（始终为 true，由调用方维护"本次会话仅提醒一次"）
   */
  static show(info: TokenExpireInfo): boolean {
    const host = ensureHost()
    if (!root) root = createRoot(host)
    root.render(<SessionExpiryBannerView minutes={calcMinutes(info)} onClose={() => SessionExpiryBanner.hide()} />)
    logger.info('token expiry warning shown', { remainingMs: info.remainingMs })
    return true
  }
}
