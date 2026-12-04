import http from '@renderer/utils/request'

export interface NewcomerGiftVoucher {
  code: string
  voucherName: string
  parValue: string
  useThresholdType: string
  useThreshold: string
}

export const getNewcomerGift = () =>
  http.get('/bus/voucher/getNewcomerGift', null, { cancel: false, loading: false, showError: false }) as Promise<{
    data: NewcomerGiftVoucher | null
  }>

export const updateSelectStatus = (voucher: NewcomerGiftVoucher) =>
  http.post('/bus/voucher/updateSelectStatus', voucher, { cancel: false, loading: false })

/** 代金券明细（充值页使用）：面额、门槛、活动码、叠加标识等 */
export interface VoucherDetail {
  id: string | number
  voucherCode: string
  code?: string
  parValue: string | number
  receiveTime?: string
  useScene?: string
  discountOverlay?: number
  voucherVo?: {
    parValue: string | number
    useThreshold: string | number
    useThresholdType: string
    discountOverlay?: number
    validateType?: string
    validateStartTime?: string
    validateEndTime?: string
  }
  [key: string]: any
}

/** 查询可用代金券列表（充值页）：{ userId, status:'0', effectiveStatus:1, useScene:1 }，返回 rows[] */
export const getVoucherWebList = (params) =>
  http.get('/bus/voucherDetail/getWebList', params, { cancel: false, loading: false }) as Promise<{
    rows: VoucherDetail[]
    total?: number
  }>
