import { describe, expect, it } from 'vitest'

import { isMemberOpenForbidden, memberPaymentTypeCode, planMonthlyPrice, shouldShowPlanTag } from '../useMembership'

describe('memberPaymentTypeCode', () => {
  it('支付方式映射后端编码与网站端 submitForm 一致', () => {
    expect(memberPaymentTypeCode('zfb')).toBe('1')
    expect(memberPaymentTypeCode('wx')).toBe('2')
    expect(memberPaymentTypeCode('sunrate')).toBe('16')
  })
})

describe('shouldShowPlanTag', () => {
  it('非月付（memberType !== "1"）展示「低至 X 每月」角标', () => {
    expect(shouldShowPlanTag('2')).toBe(true)
    expect(shouldShowPlanTag('3')).toBe(true)
    expect(shouldShowPlanTag(2)).toBe(true)
  })

  it('月付（memberType === "1"）不展示角标', () => {
    expect(shouldShowPlanTag('1')).toBe(false)
    expect(shouldShowPlanTag(1)).toBe(false)
  })

  it('缺省值按非月付处理（展示角标）', () => {
    expect(shouldShowPlanTag(undefined)).toBe(true)
  })
})

describe('planMonthlyPrice', () => {
  it('每月单价 = currentPrice / month，保留两位小数', () => {
    expect(planMonthlyPrice(39.99, 3)).toBe('13.33')
    expect(planMonthlyPrice(98.99, 12)).toBe('8.25')
    expect(planMonthlyPrice('0.01', '1')).toBe('0.01')
  })

  it('month 为 0 / 非法时返回 null，避免除零得到 Infinity/NaN', () => {
    expect(planMonthlyPrice(99, 0)).toBeNull()
    expect(planMonthlyPrice(99, '')).toBeNull()
    expect(planMonthlyPrice(99, -1)).toBeNull()
  })

  it('price 非法时返回 null', () => {
    expect(planMonthlyPrice('abc', 3)).toBeNull()
    expect(planMonthlyPrice(undefined as any, 3)).toBeNull()
  })
})

describe('isMemberOpenForbidden', () => {
  it('memberOpenStatus 为 "0"/0 时禁止在线充值', () => {
    expect(isMemberOpenForbidden('0')).toBe(true)
    expect(isMemberOpenForbidden(0)).toBe(true)
    expect(isMemberOpenForbidden('  0  ')).toBe(true)
  })

  it('其余状态（含 undefined/null）均允许', () => {
    expect(isMemberOpenForbidden('1')).toBe(false)
    expect(isMemberOpenForbidden(undefined)).toBe(false)
    expect(isMemberOpenForbidden(null)).toBe(false)
    expect(isMemberOpenForbidden('')).toBe(false)
  })
})
