import { USER_UI_HOST } from '@shared/config/constant'

export type PushType = 'top_loop' | 'cartoon' | 'avatar_overlay'

export type HomePushItem = {
  id: string
  pushType: PushType
  content?: string
  title?: string
  description?: string
  buttonText?: string
  buttonUrl?: string
}

// 充值页链接识别：官网充值页 `${USER_UI_HOST}/recharge`，或登录中转形态
// `${USER_UI_HOST}/login?redirect=/recharge`（与 utils/oauth providerCharge('aionly') 同源）
const RECHARGE_PATH = '/recharge'
const RECHARGE_REDIRECT_PARAM = 'redirect'
// 官网站点 origin（协议 + 域名 + 端口），充值页链接只认本站
const RECHARGE_ORIGIN = new URL(USER_UI_HOST).origin

export type HomeContentAction = { type: 'route' | 'url'; target: string } | { type: 'recharge' }

const INTERNAL_ROUTES = new Set([
  '/chat',
  '/tokenPlan',
  '/settings/model',
  '/settings/provider',
  '/roundtable',
  '/agent-router'
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function resolveHomeContentAction(buttonUrl: unknown): HomeContentAction | null {
  if (typeof buttonUrl !== 'string') return null
  const target = buttonUrl.trim()
  if (INTERNAL_ROUTES.has(target)) return { type: 'route', target }
  try {
    const url = new URL(target)
    if (url.protocol !== 'https:') return null
    // 充值页链接 → 桌面端原生充值弹窗（不再用系统浏览器打开网站）；
    // 仅识别本站（USER_UI_HOST 同源）地址，避免第三方站点的同名路径被误拦截
    if (url.origin === RECHARGE_ORIGIN) {
      if (url.pathname === RECHARGE_PATH || url.searchParams.get(RECHARGE_REDIRECT_PARAM) === RECHARGE_PATH) {
        return { type: 'recharge' }
      }
    }
    return { type: 'url', target: url.href }
  } catch {
    return null
  }
}

export function normalizePushList(response: unknown, pushType: PushType): HomePushItem[] {
  if (!isRecord(response) || Number(response.code) !== 200 || !Array.isArray(response.data)) return []

  return response.data.flatMap((value): HomePushItem[] => {
    if (!isRecord(value) || value.pushType !== pushType) return []
    if (typeof value.id !== 'string' && typeof value.id !== 'number') return []
    const id = String(value.id)
    const content = typeof value.content === 'string' ? value.content.trim() : ''
    const title = typeof value.title === 'string' ? value.title.trim() : ''
    if (pushType === 'top_loop' ? !content : !title) return []

    return [
      {
        id,
        pushType,
        ...(content && { content }),
        ...(title && { title }),
        ...(typeof value.description === 'string' && { description: value.description.trim() }),
        ...(typeof value.buttonText === 'string' && { buttonText: value.buttonText.trim() }),
        ...(typeof value.buttonUrl === 'string' && { buttonUrl: value.buttonUrl.trim() })
      }
    ]
  })
}
