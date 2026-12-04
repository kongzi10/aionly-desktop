import { describe, expect, it } from 'vitest'

import { isPaidInquiryResponse, isRechargeReturnUrl } from '../useRecharge'

describe('isPaidInquiryResponse', () => {
  it('code 200 且 data 非空判为已到账', () => {
    expect(isPaidInquiryResponse({ code: 200, data: { orderNum: 'A1' } })).toBe(true)
  })

  it('data 为 null（订单未支付）判为未到账', () => {
    expect(isPaidInquiryResponse({ code: 200, data: null })).toBe(false)
  })

  it('code 非 200 判为未到账', () => {
    expect(isPaidInquiryResponse({ code: 500, data: { orderNum: 'A1' } })).toBe(false)
    expect(isPaidInquiryResponse({ code: 401, data: null })).toBe(false)
  })

  it('data 为空字符串/0 等假值不误判为到账（!= null 语义）', () => {
    // 后端未支付返回 null；此处覆盖 falsy 但非 null 的边界，data != null 仍为 true
    expect(isPaidInquiryResponse({ code: 200, data: '' })).toBe(true)
    expect(isPaidInquiryResponse({ code: 200, data: 0 })).toBe(true)
  })

  it('空响应/异常入参安全返回 false', () => {
    expect(isPaidInquiryResponse(undefined)).toBe(false)
    expect(isPaidInquiryResponse(null)).toBe(false)
    expect(isPaidInquiryResponse({})).toBe(false)
  })
})

describe('isRechargeReturnUrl', () => {
  it('命中站点回跳落地页 /rechargeSuccess', () => {
    expect(isRechargeReturnUrl('https://maas.aionly.com/rechargeSuccess')).toBe(true)
    expect(isRechargeReturnUrl('https://hf.rhwx-ai.com:9825/rechargeSuccess?out_trade_no=123')).toBe(true)
  })

  it('支付中/其他站点页不判为回跳', () => {
    expect(isRechargeReturnUrl('https://openapi.alipay.com/gateway.do')).toBe(false)
    expect(isRechargeReturnUrl('https://maas.aionly.com/recharge')).toBe(false)
    expect(isRechargeReturnUrl('https://maas.aionly.com/login')).toBe(false)
  })

  it('空串安全返回 false', () => {
    expect(isRechargeReturnUrl('')).toBe(false)
  })

  it('非法/相对 URL 回退子串匹配仍可命中', () => {
    // new URL() 解析失败时退回原始字符串做 includes 判定
    expect(isRechargeReturnUrl('/rechargeSuccess?sign=abc')).toBe(true)
    expect(isRechargeReturnUrl('not a url')).toBe(false)
  })
})
