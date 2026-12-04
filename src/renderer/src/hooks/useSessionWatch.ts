import { loggerService } from '@logger'
import { getUserProfileApi } from '@renderer/api/login'
import SessionExpiryBanner from '@renderer/components/SessionExpiryBanner'
import { FEATURE_TOKEN_KEEPALIVE, FEATURE_TOKEN_SESSION_MANAGE } from '@renderer/config/featureFlags'
import { authStorage } from '@renderer/services/ProfileStorageService'
import {
  checkExpiry,
  EXPIRY_CHECK_INTERVAL_S,
  getTokenExpireInfo,
  handleAuthFailure,
  isKeepAliveDue,
  markKeepAlive,
  touchActivity
} from '@renderer/services/SessionService'
import { useEffect } from 'react'

const logger = loggerService.withContext('useSessionWatch')

const MS_PER_SECOND = 1000
/** 保活检查频率：远小于 KEEPALIVE_INTERVAL_S，保证"距上次保活满 10 分钟"能被及时发现 */
const KEEPALIVE_TICK_S = 30

/**
 * 会话巡检 Hook（挂载于 useAppInit，全局仅一次）。
 *
 * - 到期巡检：token 存在且 tokenMeta 存在时每 EXPIRY_CHECK_INTERVAL_S 检查一次；
 *   到阈值展示一次顶部横幅，已过期则走统一失效流程（reason: 'expiry-check'）
 * - 活跃保活：窗口可见 + 在线 + 近 KEEPALIVE_IDLE_S 内有交互时，每满 KEEPALIVE_INTERVAL_S 发一次轻量请求
 * - 暂停/恢复：visibilitychange=hidden / offline 暂停并清定时器；visible / online 立即巡检一次后恢复
 * - 启动校验：登录态下挂载后主动请求一次用户信息，服务端 401 即走统一失效流程（reason: 'bootstrap'），
 *   覆盖"重启后 token 已失效"场景；离线/后台启动时延后到 visible / online 后补做
 * - 总开关关闭时整段逻辑不注册（回滚到改造前：不巡检、不保活、不校验）
 */
export function useSessionWatch(): void {
  useEffect(() => {
    if (!FEATURE_TOKEN_SESSION_MANAGE) return

    let expiryTimer: ReturnType<typeof setInterval> | null = null
    let keepAliveTimer: ReturnType<typeof setInterval> | null = null
    let keepAliveInFlight = false
    /** 当前 token 是否已展示过到期提醒，防止重复弹出 */
    let warned = false
    let watchedToken: string | null = null
    /** 启动校验是否已完成（成功或已确认失效），防止重复请求 */
    let startupVerified = false

    const stopTimers = () => {
      if (expiryTimer) clearInterval(expiryTimer)
      if (keepAliveTimer) clearInterval(keepAliveTimer)
      expiryTimer = null
      keepAliveTimer = null
    }

    const startTimers = () => {
      if (!expiryTimer) expiryTimer = setInterval(runCheck, EXPIRY_CHECK_INTERVAL_S * MS_PER_SECOND)
      if (FEATURE_TOKEN_KEEPALIVE && !keepAliveTimer) {
        keepAliveTimer = setInterval(() => void sendKeepAlive(), KEEPALIVE_TICK_S * MS_PER_SECOND)
      }
    }

    /** 发送一次保活请求；失败（非 401）只记日志不提示 */
    const sendKeepAlive = async () => {
      if (keepAliveInFlight || !isKeepAliveDue()) return
      if (document.visibilityState !== 'visible' || !navigator.onLine) return
      keepAliveInFlight = true
      markKeepAlive()
      try {
        // showError=false：保活失败（非 401）不弹全局 toast；401 仍由 request.ts 走统一失效流程
        await getUserProfileApi({ showError: false })
        logger.info('keepalive ok')
      } catch (e) {
        // 401 已由 request.ts 走统一失效流程；其他失败不提示
        logger.warn('keepalive failed', { message: (e as Error)?.message ?? String(e) })
      } finally {
        keepAliveInFlight = false
      }
    }

    /**
     * 启动校验：登录态下主动请求一次用户信息，覆盖"重启后 token 已在服务端失效"的场景
     * （本地 tokenMeta 缺失或未到期时，仅靠巡检无法识别）。
     * - 成功：标记完成，不再重复
     * - 401：request.ts 已走统一失效流程；若被保护期吞掉且 token 未变，这里兜底再触发一次
     * - 其他失败（网络 / 5xx）：不登出，仅记日志，交由后续 401 兜底
     * 离线 / 后台时不发起，由 runCheck 在 visible / online 后再次调用补做。
     */
    const verifySessionOnStartup = async (): Promise<void> => {
      if (startupVerified) return
      const tokenAtStart = authStorage.getItem('token')
      if (!tokenAtStart) return
      if (document.visibilityState !== 'visible' || !navigator.onLine) return
      startupVerified = true
      try {
        // showError=false：校验失败（非 401）不弹全局 toast；401 仍由 request.ts 走统一失效流程
        await getUserProfileApi({ showError: false })
        logger.info('startup session verified')
      } catch (e) {
        const status = (e as { response?: { status?: number } })?.response?.status
        if (status !== 401) {
          logger.warn('startup session verify failed (non-401)', { message: (e as Error)?.message ?? String(e) })
          return
        }
        // HTTP 401：request.ts 已调用 handleAuthFailure；被保护期 / 互斥吞掉时在此兜底
        if (authStorage.getItem('token') === tokenAtStart) {
          handleAuthFailure({ url: '/bus/userProfile/profile', reason: 'bootstrap', authToken: tokenAtStart })
        }
      }
    }

    /** 单次巡检 */
    const runCheck = (): void => {
      const token = authStorage.getItem('token')
      if (!token) {
        // token 被清空（登出 / 失效 / 切换身份）：停止巡检并重置提醒状态
        stopTimers()
        SessionExpiryBanner.hide()
        warned = false
        watchedToken = null
        return
      }
      if (token !== watchedToken) {
        // 重新登录：重置提醒状态，旧横幅消失
        warned = false
        watchedToken = token
        SessionExpiryBanner.hide()
      }
      // 启动校验（含离线启动后联网补做）：登录态下仅执行一次
      void verifySessionOnStartup()
      const info = getTokenExpireInfo()
      if (!info) {
        // tokenMeta 缺失：不推算、不提醒、不本地登出，仅依赖 401 兜底；保活仍可进行
        startTimers()
        return
      }
      const state = checkExpiry()
      if (state === 'expired') {
        handleAuthFailure({ reason: 'expiry-check' })
        return
      }
      if (state === 'warning' && !warned) {
        warned = SessionExpiryBanner.show(info)
      }
      startTimers()
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        runCheck()
      } else {
        stopTimers()
      }
    }
    const handleOnline = () => runCheck()
    const handleOffline = () => stopTimers()
    const handleActivity = () => touchActivity()

    runCheck()

    // visibilitychange 的规范目标是 document，故监听在 document 上
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    if (FEATURE_TOKEN_KEEPALIVE) {
      window.addEventListener('pointerdown', handleActivity)
      window.addEventListener('keydown', handleActivity)
      window.addEventListener('wheel', handleActivity, { passive: true })
    }

    return () => {
      stopTimers()
      SessionExpiryBanner.hide()
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      if (FEATURE_TOKEN_KEEPALIVE) {
        window.removeEventListener('pointerdown', handleActivity)
        window.removeEventListener('keydown', handleActivity)
        window.removeEventListener('wheel', handleActivity)
      }
    }
  }, [])
}
