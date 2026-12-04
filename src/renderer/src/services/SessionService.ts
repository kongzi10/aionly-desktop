/**
 * 会话生命周期服务（docs/客户端token时效管理接入/客户端token时效管理接入开发文档.md §3）。
 *
 * 职责：记录登录有效期 → 巡检到期 → 活跃保活 → 统一失效处理（去重、清理、跳转）。
 * `request.ts` 只负责"识别 401 → 调用 handleAuthFailure()"。
 *
 * 单位约定：后端 `expire_in` / 管理端 `sys_client.timeout` 均为**秒**；
 * 本文件内所有常量按秒定义，运行时统一 `* 1000` 换算为毫秒与 `Date.now()` 比较。
 * 服务端校验才是权威，本地推算仅用于"提前提醒 + 主动登出"，不作为安全边界。
 */

import { loggerService } from '@logger'
import { FEATURE_TOKEN_SESSION_MANAGE } from '@renderer/config/featureFlags'
import i18n from '@renderer/i18n'
import { AUTH_TOKEN_META_KEY, authStorage, clearAuthTokenIfCurrent } from '@renderer/services/ProfileStorageService'
import { message } from 'antd'

const logger = loggerService.withContext('SessionService')

/** tokenMeta 存储键（authStorage，按 Profile 隔离），与 ProfileStorageService 保持同一常量 */
export const TOKEN_META_KEY = AUTH_TOKEN_META_KEY

/** 剩余低于此值展示到期提醒横幅（秒） */
export const EXPIRY_WARN_THRESHOLD_S = 30 * 60
/** 到期巡检频率（秒） */
export const EXPIRY_CHECK_INTERVAL_S = 60
/** 保活间隔（秒）：activeTimeout 1800 秒的 1/3 */
export const KEEPALIVE_INTERVAL_S = 10 * 60
/** 超过此时长无交互则不保活（秒） */
export const KEEPALIVE_IDLE_S = 5 * 60
/** 交互事件节流（秒） */
export const ACTIVITY_THROTTLE_S = 1
/** 处理失效的保护期（秒，对齐 qt） */
export const AUTH_FAILURE_GUARD_S = 2

const MS_PER_SECOND = 1000

export type AuthFailureReason = 'http-401' | 'biz-401' | 'expiry-check' | 'bootstrap'

/** 登录态失效时派发的 window 事件名（供 WebviewContainer 等模块联动，如向 webview 广播 session-expired） */
export const SESSION_EXPIRED_EVENT = 'aionly:session-expired'
/** 登录成功（token 更新）时派发的 window 事件名（供 WebviewContainer 重发 app-config） */
export const SESSION_TOKEN_CHANGED_EVENT = 'aionly:session-token-changed'

export interface TokenMeta {
  /** 签发时间（毫秒时间戳） */
  issuedAt: number
  /** 绝对到期时间（毫秒时间戳，由 expire_in 秒换算） */
  expiresAt: number
  clientId?: string
}

export interface TokenExpireInfo {
  issuedAt: number
  expiresAt: number
  /** 剩余毫秒；本地时钟早于签发时间（时间回拨）时为 null */
  remainingMs: number | null
  /** 本地时钟早于签发时间，本轮巡检应跳过 */
  clockSkew: boolean
}

export interface LoginRecordSource {
  access_token?: string
  expire_in?: number | string
  client_id?: string
  [key: string]: unknown
}

/** 已确认含 access_token 的登录响应（调用方已做 data && data.access_token 守卫） */
export type LoginRecordWithToken = LoginRecordSource & { access_token: string }

export interface HandleAuthFailureOptions {
  url?: string
  reason: AuthFailureReason
  /** 切换身份等场景由调用方自行提示，不弹全局 toast */
  silent?: boolean
  /** 发起请求时携带的 token；提供时用于防止旧响应误删新登录的 token */
  authToken?: string | null
  /** 为 true 时即使总开关关闭也执行（供回滚路径复用同一清理逻辑） */
  force?: boolean
}

/** 失效处理进行中（互斥） */
let handling = false
/** 保护期截止时间（毫秒） */
let guardUntil = 0
/** 最近一次真实用户交互时间（毫秒） */
let lastActiveAt = 0
/** 上次保活请求发出时间（毫秒） */
let lastKeepAliveAt = 0
/** 由 request.ts 注册：失效时取消全部在途请求（避免 services → utils 循环依赖） */
let pendingCanceller: (() => void) | null = null

function readMeta(): TokenMeta | null {
  const raw = authStorage.getItem(TOKEN_META_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && typeof parsed.expiresAt === 'number') {
      return parsed as TokenMeta
    }
  } catch {
    // 损坏的 tokenMeta 视为缺失：不推算、不提醒，仅依赖 401 兜底
  }
  return null
}

/**
 * 登录成功后记录 token 元信息。
 * `expire_in`（秒）缺失或非正数时不写入、不抛错，巡检侧按"无 tokenMeta 则不提醒"处理。
 *
 * 写入裸键 `tokenMeta`（与登录入口 `localStorage.setItem('token')` 同命名空间）：
 * 登录时 Profile 尚未激活，且旧身份可能仍是 active（如 loginOther 不 deactivate），
 * 走 authStorage 会污染旧 Profile 的有效期；激活后由 applyRendererProfileStorage 搬入 Profile 命名空间。
 */
export function recordLogin(loginVo: LoginRecordSource | null | undefined): void {
  const expireIn = Number(loginVo?.expire_in)
  if (!loginVo || !Number.isFinite(expireIn) || expireIn <= 0) {
    // 老版本残留的 meta 可能与本次签发的 token 不匹配，清掉避免误提醒/误登出
    localStorage.removeItem(TOKEN_META_KEY)
    window.dispatchEvent(new CustomEvent(SESSION_TOKEN_CHANGED_EVENT))
    return
  }
  const issuedAt = Date.now()
  const meta: TokenMeta = { issuedAt, expiresAt: issuedAt + expireIn * MS_PER_SECOND }
  const clientId = loginVo.client_id
  if (typeof clientId === 'string' && clientId) meta.clientId = clientId
  localStorage.setItem(TOKEN_META_KEY, JSON.stringify(meta))
  lastActiveAt = issuedAt
  lastKeepAliveAt = 0
  // 通知 webview 等模块重发 app-config（重新登录后不再持有旧 token）
  window.dispatchEvent(new CustomEvent(SESSION_TOKEN_CHANGED_EVENT))
  logger.info('session token meta recorded', { expireIn, clientId: meta.clientId ?? null })
}

/** 读取有效期信息；tokenMeta 缺失（老版本升级 / 后端未返回 expire_in）返回 null */
export function getTokenExpireInfo(now: number = Date.now()): TokenExpireInfo | null {
  const meta = readMeta()
  if (!meta) return null
  const clockSkew = now < meta.issuedAt
  return {
    issuedAt: meta.issuedAt,
    expiresAt: meta.expiresAt,
    remainingMs: clockSkew ? null : meta.expiresAt - now,
    clockSkew
  }
}

/** 记录用户交互 / 业务请求成功（节流），供保活判断"近期是否活跃" */
export function touchActivity(now: number = Date.now()): void {
  if (now - lastActiveAt < ACTIVITY_THROTTLE_S * MS_PER_SECOND) return
  lastActiveAt = now
}

/** 距最近一次活跃的毫秒数；从未活跃返回 null */
export function getIdleMs(now: number = Date.now()): number | null {
  if (!lastActiveAt) return null
  return now - lastActiveAt
}

/** 距上次保活是否已满 KEEPALIVE_INTERVAL_S 且近期有交互 */
export function isKeepAliveDue(now: number = Date.now()): boolean {
  if (!authStorage.getItem('token')) return false
  const idleMs = getIdleMs(now)
  if (idleMs === null || idleMs > KEEPALIVE_IDLE_S * MS_PER_SECOND) return false
  return now - lastKeepAliveAt >= KEEPALIVE_INTERVAL_S
}

/** 记录一次保活请求已发出 */
export function markKeepAlive(now: number = Date.now()): void {
  lastKeepAliveAt = now
}

/**
 * 本地到期巡检。
 * - 'unknown'：无 tokenMeta，不推算、不提醒、不本地登出（仅依赖 401 兜底）
 * - 'ok'：未到阈值，或时钟回拨（跳过本轮，以服务端 401 为最终裁决）
 * - 'warning'：剩余 ≤ 阈值，展示一次提醒横幅
 * - 'expired'：已过期，主动登出
 */
export function checkExpiry(now: number = Date.now()): 'ok' | 'warning' | 'expired' | 'unknown' {
  const info = getTokenExpireInfo(now)
  if (!info) return 'unknown'
  if (info.clockSkew) {
    logger.warn('token expiry check skipped (clock skew)', { issuedAt: info.issuedAt, now })
    return 'ok'
  }
  const remainingMs = info.remainingMs as number
  if (remainingMs <= 0) return 'expired'
  if (remainingMs <= EXPIRY_WARN_THRESHOLD_S * MS_PER_SECOND) return 'warning'
  return 'ok'
}

/** 主动登出 / 切换身份时清理当前 Profile 的 tokenMeta */
export function clearTokenMeta(): void {
  authStorage.removeItem(TOKEN_META_KEY)
}

/**
 * 身份切换后重置模块级会话状态（由 ProfileRendererRuntime.switchRendererProfile 调用）。
 * lastActiveAt / lastKeepAliveAt / guardUntil 均为进程级单例，不随 Profile 隔离：
 * - lastActiveAt 残留会导致新身份沿用旧身份的活跃时间，保活时机提前或延后
 * - guardUntil 残留会在切换后 2s 内吞掉新身份的失效处理（如切换后首个请求即 401）
 * 不清 pendingCanceller：request.ts 注册的取消器与身份无关，需继续生效。
 */
export function resetSessionForSwitch(): void {
  lastActiveAt = 0
  lastKeepAliveAt = 0
  guardUntil = 0
  handling = false
}

/** 清理当前 Profile 的 token 与 tokenMeta（供主动退出登录复用） */
export function clearSessionToken(): void {
  authStorage.removeItem('token')
  authStorage.removeItem(TOKEN_META_KEY)
}

/** 供 request.ts 注册：失效时取消全部在途请求，避免后续请求继续 401 刷屏 */
export function registerPendingRequestCanceller(fn: () => void): void {
  pendingCanceller = fn
}

/**
 * 统一登录态失效处理（HTTP 401 / 业务码 401 / 本地到期巡检 / 启动校验共用）。
 *
 * 顺序：总开关 → token 已空（幂等）→ 保护期/互斥 → 旧响应 token 已被覆盖（不清理）
 * → 清 token + tokenMeta → 取消在途请求 → 提示 → 跳转 → 保护期。
 * @returns 是否实际执行了失效处理
 */
export function handleAuthFailure(options: HandleAuthFailureOptions): boolean {
  const { url, reason, silent, authToken, force } = options
  const hasToken = !!authStorage.getItem('token')
  logger.warn('session auth failure', { url, reason, hasToken })

  // 总开关关闭 = 回滚到改造前：仅业务码 401 沿用原流程（清 token → 提示 → 跳转），HTTP 401 / 到期巡检不处理
  if (!FEATURE_TOKEN_SESSION_MANAGE && !force && reason !== 'biz-401') return false

  if (!hasToken) return false
  if (handling || Date.now() < guardUntil) {
    logger.info('session auth failure ignored (guard)', { url, reason })
    return false
  }

  // 旧 Profile / 旧 token 的响应晚到：不得清掉新登录的 token
  if (authToken !== undefined && !clearAuthTokenIfCurrent(authToken)) {
    logger.info('Ignored stale auth failure after authentication token changed', { url, reason })
    return false
  }

  handling = true
  try {
    if (authToken === undefined) authStorage.removeItem('token')
    authStorage.removeItem(TOKEN_META_KEY)
    pendingCanceller?.()
    // 回滚模式下沿用改造前文案，保证开关关闭时行为与改造前一致
    const rollback = !FEATURE_TOKEN_SESSION_MANAGE && !force
    if (!silent) message.warning(rollback ? '登录过期请重新登录！' : i18n.t('session.expired'))
    window.location.hash = '/login'
    guardUntil = Date.now() + AUTH_FAILURE_GUARD_S * MS_PER_SECOND
    // 通知 webview 等模块：登录态已失效，停止携带旧 token 重试
    window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT))
    logger.info('session auth failure handled', { url, reason })
    return true
  } finally {
    handling = false
  }
}

/** 测试用：重置模块内部状态 */
export function __resetSessionStateForTests(): void {
  resetSessionForSwitch()
  pendingCanceller = null
}
