import { USER_UI_HOST } from '@shared/config/constant'
import { describe, expect, it } from 'vitest'

import { normalizePushList, resolveHomeContentAction } from '../homeContent'

describe('normalizePushList', () => {
  it('keeps API order and reads top_loop content rather than title', () => {
    const result = normalizePushList(
      {
        code: 200,
        data: [
          { id: '1234567890123456789', pushType: 'top_loop', content: 'First' },
          { id: '2', pushType: 'top_loop', content: 'Second' },
          { id: '3', pushType: 'cartoon', title: 'Wrong type' }
        ]
      },
      'top_loop'
    )
    expect(result.map((item) => item.content)).toEqual(['First', 'Second'])
    expect(result[0].id).toBe('1234567890123456789')
  })

  it('ignores malformed or unsuccessful responses', () => {
    expect(normalizePushList({ code: 500, data: [] }, 'cartoon')).toEqual([])
    expect(normalizePushList({ code: 200, data: [{ id: '1', pushType: 'cartoon' }] }, 'cartoon')).toEqual([])
  })
})

describe('resolveHomeContentAction', () => {
  it('accepts known app routes and secure web links', () => {
    expect(resolveHomeContentAction('/tokenPlan')).toEqual({ type: 'route', target: '/tokenPlan' })
    expect(resolveHomeContentAction('https://example.com/offer')).toEqual({
      type: 'url',
      target: 'https://example.com/offer'
    })
  })

  it('rejects untrusted routes and URL schemes', () => {
    expect(resolveHomeContentAction('/settings/secret')).toBeNull()
    expect(resolveHomeContentAction('javascript:alert(1)')).toBeNull()
    expect(resolveHomeContentAction('http://example.com')).toBeNull()
  })

  it('maps official recharge page links to the native recharge action', () => {
    const origin = new URL(USER_UI_HOST).origin
    expect(resolveHomeContentAction(`${origin}/recharge`)).toEqual({ type: 'recharge' })
    expect(resolveHomeContentAction(`${origin}/recharge?source=avatar`)).toEqual({ type: 'recharge' })
    // 登录中转形态（与 utils/oauth providerCharge('aionly') 同源）
    expect(resolveHomeContentAction(`${origin}/login?redirect=/recharge`)).toEqual({ type: 'recharge' })
  })

  it('does not treat lookalike links as recharge', () => {
    const origin = new URL(USER_UI_HOST).origin
    // 路径必须是 /recharge 本身，子路径不算
    expect(resolveHomeContentAction(`${origin}/recharge/records`)).toEqual({
      type: 'url',
      target: `${origin}/recharge/records`
    })
    // redirect 参数指向其它页面
    expect(resolveHomeContentAction(`${origin}/login?redirect=/billManagement`)).toEqual({
      type: 'url',
      target: `${origin}/login?redirect=/billManagement`
    })
    // 非本站域名不做原生识别，仍按普通外链处理
    expect(resolveHomeContentAction('https://evil.example.com/recharge')).toEqual({
      type: 'url',
      target: 'https://evil.example.com/recharge'
    })
  })
})
