import {
  addDirectRecharge,
  addRecharge,
  exchange,
  queryMoneyConfig,
  wxRechargeInquiry,
  wxRechargeWx
} from '@renderer/api/balance'
import type { VoucherDetail } from '@renderer/api/coupon'
import { getVoucherWebList } from '@renderer/api/coupon'
import type { DictData } from '@renderer/api/system'
import { getConfigKey, getDictsByType } from '@renderer/api/system'
import { getCurrentUserData } from '@renderer/api/user'
import { useAppSelector } from '@renderer/store'
import { selectToken, selectUserInfo } from '@renderer/store/user'
import type { Notification } from '@renderer/types/notification'
import { getApiErrorMessage } from '@renderer/utils/requestError'
import { USER_UI_HOST } from '@shared/config/constant'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { NotificationQueue } from '../queue/NotificationQueue'

/** 支付方式（UI 侧标识），与网站端 payType 保持一致 */
export type PayType = 'zfb' | 'wx' | 'paypal' | 'sunrate'

/** 支付渠道字典类型 → UI payType 映射（与网站端 showPayType 判定一致） */
const PAY_DICT_TYPE: Record<Exclude<PayType, 'paypal'>, string> = {
  zfb: 'payment_alipay',
  wx: 'payment_wxpay',
  sunrate: 'payment_sunrate'
}

/** payType → 后端 paymentType 编码（与网站端 submitForm 一致） */
export const PAYMENT_TYPE_CODE: Record<PayType, string> = {
  zfb: '1',
  wx: '2',
  paypal: '15',
  sunrate: '16'
}

/** 档位配置（queryMoneyConfig.moneyPayList 项） */
export interface CoinItem {
  configMoney: number | string
  rmb: number | string
  [key: string]: any
}

/** 微信支付子流程状态 */
export interface WxFlowState {
  visible: boolean
  loading: boolean
  qrCode: string
  orderNumMy: string
  createTime: string
  amount: string
  countdownText: string
  timeout: boolean
  paid: boolean
}

/**
 * 应用内支付页（支付宝 / PayPal / Sunrate，弹窗内嵌 webview 打开）到账确认状态。
 *
 * 桌面端不依赖支付宝回跳站点 `/rechargeSuccess`：webview 中该落地页没有桌面端登录态，
 * 无法把支付结果回传给应用。因此由桌面端主动轮询
 * `wxRechargeInquiry` 确认到账（后端仅返回 paymentStatus = 已支付 的订单）。
 */
export interface PayCheckState {
  /** 是否正在轮询到账 */
  polling: boolean
  /** 是否已确认到账 */
  paid: boolean
  /** 已轮询次数（仅用于日志与调试） */
  attempts: number
}

/** submit 成功后返回给组件驱动 UI 的结果 */
export type SubmitResult =
  | { kind: 'direct'; orderNumMy: string }
  | { kind: 'external'; payType: PayType; orderNumMy: string; payUrl?: string }
  | { kind: 'wx'; orderNumMy: string }

const EMPTY_WX_FLOW: WxFlowState = {
  visible: false,
  loading: false,
  qrCode: '',
  orderNumMy: '',
  createTime: '',
  amount: '',
  countdownText: '',
  timeout: false,
  paid: false
}

const EMPTY_PAY_CHECK: PayCheckState = {
  polling: false,
  paid: false,
  attempts: 0
}

/** 外部支付页到账轮询间隔（毫秒） */
const PAY_POLL_INTERVAL = 3000

/**
 * 外部支付页到账轮询上限（毫秒）。
 * 支付宝异步通知通常数秒内到账，给足冗余后停止轮询，由用户手动「我已完成付款」触发查询。
 */
const PAY_POLL_TIMEOUT = 5 * 60 * 1000

/** 支付页回跳落地页路径（命中即代表付款流程已走完，可立即确认到账） */
const PAY_RETURN_PATH = '/rechargeSuccess'

/** 保留两位小数（数字或字符串均安全处理） */
const toFixed2 = (value: number | string): string => {
  const num = typeof value === 'number' ? value : parseFloat(value)
  return isNaN(num) ? '0.00' : num.toFixed(2)
}

/**
 * 精准计算含服务费总额：总额 = 本金 + 本金 * 费率（与网站端 useConfigOfPay.calculateTotal 一致）
 * 使用 1e6 缩放因子平衡精度与安全性
 */
export const calculateTotal = (principal: number | string = 0, rate: number | string = 0): number => {
  const p = Number(principal)
  const r = Number(rate)
  if (isNaN(p) || isNaN(r)) return 0
  if (p <= 0 || r < 0) return Math.round(p * 100) / 100
  const scale = 1e6
  const scaledPrincipal = Math.round(p * scale)
  const scaledRate = Math.round(r * scale)
  const fee = Math.round((scaledPrincipal * scaledRate) / scale) / scale
  return Math.round((p + fee) * 100) / 100
}

/**
 * 按当前用户域名过滤支付渠道字典（与网站端 filterPaymentDictListMatchCurDomain 一致）
 * 「本地」标签额外匹配 localhost，便于开发环境
 */
export const filterPaymentDictByHostname = (list: DictData[], hostname: string): DictData[] =>
  list.filter((item) => {
    const isLocal = item.dictLabel === '本地'
    const hostNames = isLocal ? ['localhost', item.dictValue] : [item.dictValue]
    return hostNames.some((x) => x && hostname.includes(x))
  })

/**
 * 自动选取最优代金券（与网站端 chooseCoin / handleBlur 内联逻辑一致）：
 * 1. 过滤：门槛 ≤ 输入金额 且 面额 ≤ 输入金额
 * 2. 按 parValue 分组，每组保留 receiveTime 最早的一张
 * 3. 面额最大者为最优
 */
export const pickBestVoucher = (list: VoucherDetail[], inputAmount: number): VoucherDetail | null => {
  const availableList = list.filter((c) => {
    const threshold = Number(c.voucherVo?.useThreshold || 0)
    const parValue = Number(c.parValue || 0)
    return threshold <= inputAmount && parValue <= inputAmount
  })
  const map = new Map<string | number, VoucherDetail>()
  availableList.forEach((a) => {
    const key = a.parValue
    const exist = map.get(key)
    if (!exist || String(a.receiveTime ?? '') < String(exist.receiveTime ?? '')) {
      map.set(key, a)
    }
  })
  const filteredList = Array.from(map.values()).sort((a, b) => Number(b.parValue) - Number(a.parValue))
  return filteredList[0] ?? null
}

/**
 * 判定到账查询响应是否代表「已支付入账」。
 *
 * 后端 `wxRechargeInquiry` 底层 `queryByOrderNumMy` 只返回 `paymentStatus = 已支付` 的订单，
 * 因此 `code === 200 && data != null` 即为到账信号；未支付时 `data` 为 null。
 * 独立成纯函数便于单测，也与微信流程 `manualCheckWx` 的判定保持一致。
 */
export const isPaidInquiryResponse = (res: any): boolean => res?.code === 200 && res?.data != null

/**
 * 判定给定 URL 是否为第三方支付的回跳落地页（站点 `/rechargeSuccess`）。
 *
 * 支付宝/PayPal/Sunrate 付完后回跳到该路由。支付页在弹窗内嵌 webview 中打开，
 * 到账确认统一由轮询 `wxRechargeInquiry` 完成；此判定保留作回跳 URL
 * 的识别工具。解析失败时回退为子串匹配。
 */
export const isRechargeReturnUrl = (url: string): boolean => {
  if (!url) return false
  let pathname = url
  try {
    pathname = new URL(url).pathname
  } catch {
    // 非法/相对 URL：退回原始字符串做子串匹配
  }
  return pathname.includes(PAY_RETURN_PATH)
}

/**
 * 账户充值业务状态机。逻辑与网站端 `views/finance/recharge/index.vue` 1:1 对齐：
 * 档位/自定义互斥、800ms 防抖换算、自动最优券与手动勾选校验、
 * 支付渠道字典按 USER_UI_HOST hostname 过滤、sunrate 服务费、下单分流、
 * 支付跳转、微信轮询与余额刷新。
 */
export function useRecharge() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const token = useAppSelector(selectToken)
  const userInfo: any = useAppSelector(selectUserInfo)
  const userId = userInfo?.userId

  // ---- 基础数据 ----
  const [coinList, setCoinList] = useState<CoinItem[]>([])
  const [customizeFlag, setCustomizeFlag] = useState<string>('N')
  const [hzBalance, setHzBalance] = useState<number>(0)
  const [couponList, setCouponList] = useState<VoucherDetail[]>([])
  const [domainPayDict, setDomainPayDict] = useState<DictData[]>([])
  const [payConfig, setPayConfig] = useState<{ enable: boolean; rate: number }>({ enable: false, rate: 0 })
  const [rechargeAllowedByProfile, setRechargeAllowedByProfile] = useState<boolean | null>(null)
  const [initLoading, setInitLoading] = useState(false)

  // ---- 选择状态 ----
  const [coinAct, setCoinAct] = useState<number>(-1)
  const [customCount, setCustomCount] = useState<string>('')
  const [hzGold, setHzGold] = useState<number | string>(0)
  const [hzRmb, setHzRmb] = useState<number | string>(0)
  const [couponAct, setCouponAct] = useState<number[]>([])
  const [chosenVouchers, setChosenVouchers] = useState<VoucherDetail[]>([])
  const [payType, setPayType] = useState<PayType | ''>('')
  const [showExpand, setShowExpand] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  // ---- 微信支付子流程 ----
  const [wxFlow, setWxFlow] = useState<WxFlowState>(EMPTY_WX_FLOW)

  // ---- 外部支付页到账确认 ----
  const [payCheck, setPayCheck] = useState<PayCheckState>(EMPTY_PAY_CHECK)

  // 竞态防护序列号
  const profileSeqRef = useRef(0)
  const exchangeSeqRef = useRef(0)
  const customTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const wxCountdownRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const wxPollingRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const payPollingRef = useRef<ReturnType<typeof setInterval> | null>(null)
  /** 当前正在确认到账的订单号；轮询回调借此读取最新值，避免闭包过期 */
  const payOrderRef = useRef<string>('')
  /** 到账查询在途标记：防止轮询周期与导航回调并发触发重复的成功提示 */
  const payInflightRef = useRef(false)
  /** 已确认到账标记：到账后短路后续查询（导航回调可能在轮询停止后仍触发） */
  const payDoneRef = useRef(false)

  const chooseVoucherCodes = useMemo(() => chosenVouchers.map((v) => v.voucherCode), [chosenVouchers])

  /** 合计金额（sunrate 且启用服务费时加收，与网站端 rateHzRmb 一致） */
  const totalAmount = useMemo(() => {
    if (payConfig.enable && payType === 'sunrate') {
      return calculateTotal(hzRmb, payConfig.rate)
    }
    return Number(hzRmb) || 0
  }, [payConfig, payType, hzRmb])

  const showSunrateFeeTip = payConfig.enable && payType === 'sunrate'

  /** 支付平台栏是否展示（存在匹配当前域名的渠道字典） */
  const showPayment = domainPayDict.length > 0

  /** 某支付渠道按钮是否展示 */
  const showPayType = useCallback(
    (type: PayType): boolean => {
      if (type === 'paypal') return false
      return domainPayDict.some((item) => item.dictType === PAY_DICT_TYPE[type])
    },
    [domainPayDict]
  )

  /** 确认充值按钮是否禁用（与网站端 isConfirmRechargeDisabled 一致） */
  const isConfirmDisabled = !(Number(hzGold) > 0) || rechargeAllowedByProfile !== true || !payType

  // ---------- 数据加载 ----------
  const loadMoneyConfig = useCallback(async () => {
    try {
      const res: any = await queryMoneyConfig()
      if (res?.code === 200) {
        setCoinList(res.data?.moneyPayList || [])
        setCustomizeFlag(res.data?.customizeFlag || 'N')
        setHzBalance(Number(res.data?.hzBalance) || 0)
      }
    } catch (err: any) {
      // 档位配置加载失败时弹窗无可选金额，给出本地化提示而非静默
      window.toast.error(getApiErrorMessage(err, t('recharge.toast.load_failed')))
    }
  }, [t])

  const loadCoupons = useCallback(async () => {
    if (!userId) return
    const res = await getVoucherWebList({ userId, status: '0', effectiveStatus: 1, useScene: 1 })
    // 充值页不展示、不可使用 Tokenplan 代金券（useScene === '3'）
    setCouponList((res?.rows || []).filter((item) => item.useScene !== '3'))
  }, [userId])

  const loadPayDict = useCallback(async () => {
    const hostname = new URL(USER_UI_HOST).hostname
    const types = ['payment_alipay', 'payment_wxpay', 'payment_sunrate']
    const merged: DictData[] = []
    for (const type of types) {
      try {
        const res = await getDictsByType(type)
        if (res?.data && Array.isArray(res.data)) merged.push(...res.data)
      } catch {
        // 单个字典失败不阻断其余渠道
      }
    }
    setDomainPayDict(filterPaymentDictByHostname(merged, hostname))
  }, [])

  const loadPayConfig = useCallback(async () => {
    try {
      const [enableRes, rateRes] = await Promise.all([
        getConfigKey('racore.pay.enable'),
        getConfigKey('racore.pay.rate')
      ])
      setPayConfig({
        enable: String(enableRes?.data ?? '').toLowerCase() === 'true',
        rate: Number(rateRes?.data ?? 0) || 0
      })
    } catch {
      setPayConfig({ enable: false, rate: 0 })
    }
  }, [])

  /** 查询充值权限（rechargeStatus，序列号防竞态；与网站端 fetchRechargeProfilePermission 一致） */
  const loadProfilePermission = useCallback(async () => {
    if (!token) {
      setRechargeAllowedByProfile(false)
      return
    }
    const seq = ++profileSeqRef.current
    try {
      const res: any = await getCurrentUserData()
      if (seq !== profileSeqRef.current) return
      const rs = res?.data?.user?.rechargeStatus
      setRechargeAllowedByProfile(rs === undefined ? true : String(rs).trim() !== '0')
    } catch {
      if (seq !== profileSeqRef.current) return
      // 查询失败时保持可用（与网站端一致，避免因权限接口抖动阻断充值）
      setRechargeAllowedByProfile(true)
    }
  }, [token])

  const init = useCallback(async () => {
    setInitLoading(true)
    try {
      await Promise.all([loadMoneyConfig(), loadCoupons(), loadPayDict(), loadPayConfig(), loadProfilePermission()])
    } finally {
      setInitLoading(false)
    }
  }, [loadMoneyConfig, loadCoupons, loadPayDict, loadPayConfig, loadProfilePermission])

  useEffect(() => {
    if (token && userId) {
      void init()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, userId])

  // ---------- 内部工具 ----------
  /** 依据基准金额自动选取最优券，返回新的选择状态（不直接 setState，供批量更新使用） */
  const autoSelectBest = useCallback(
    (baseRmb: number | string) => {
      const inputAmount = Number(baseRmb) || 0
      const best = pickBestVoucher(couponList, inputAmount)
      if (!best) {
        return {
          couponAct: [] as number[],
          chosenVouchers: [] as VoucherDetail[],
          hzRmb: toFixed2(inputAmount),
          picked: false
        }
      }
      const idx = couponList.indexOf(best)
      const par = Number(best.voucherVo?.parValue ?? best.parValue) || 0
      const nextRmb = inputAmount >= par ? inputAmount - par : 0
      return { couponAct: [idx], chosenVouchers: [best], hzRmb: toFixed2(nextRmb), picked: true }
    },
    [couponList]
  )

  // ---------- 交互动作 ----------
  /** 选择档位（与网站端 chooseCoin 一致：清空自定义、重置券、自动选最优券） */
  const chooseCoin = useCallback(
    (item: CoinItem, index: number) => {
      setCustomCount('')
      setCoinAct(index)
      setHzGold(item.configMoney)
      const result = autoSelectBest(item.rmb)
      setCouponAct(result.couponAct)
      setChosenVouchers(result.chosenVouchers)
      setHzRmb(result.hzRmb)
      if (result.picked) window.toast.success(t('recharge.toast.auto_best'))
    },
    [autoSelectBest, t]
  )

  /** 输入自定义额度（实时净化，与网站端 validateCustomCount 一致） */
  const sanitizeCustom = useCallback((raw: string): string => {
    let value = raw.replace(/[^0-9.]/g, '')
    if (/^0+[1-9]/.test(value)) value = value.replace(/^0+/, '')
    const parts = value.split('.')
    if (parts.length > 2) value = parts[0] + '.' + parts.slice(1).join('')
    if (value.includes('.')) {
      const seg = value.split('.')
      value = seg[0] + '.' + seg[1].slice(0, 2)
    }
    return value
  }, [])

  /** 依据自定义额度换算金币→RMB（与网站端 handleBlur 一致，含自动选券） */
  const runExchange = useCallback(
    async (amountStr: string) => {
      const amount = parseFloat(amountStr)
      if (isNaN(amount) || amount < 0) {
        setHzGold(0)
        setHzRmb(0)
        setCouponAct([])
        setChosenVouchers([])
        window.toast.warning(t('recharge.toast.invalid_amount'))
        return
      }
      setHzGold(amountStr === '' ? 0 : amountStr)
      if (amount > 0) {
        const seq = ++exchangeSeqRef.current
        try {
          const res: any = await exchange({ amount: amountStr })
          if (seq !== exchangeSeqRef.current) return
          if (res?.code === 200) {
            const result = autoSelectBest(toFixed2(res.data))
            setCouponAct(result.couponAct)
            setChosenVouchers(result.chosenVouchers)
            setHzRmb(result.hzRmb)
            if (result.picked) window.toast.success(t('recharge.toast.auto_best'))
          } else {
            window.toast.error(res?.msg || t('recharge.toast.exchange_failed'))
          }
        } catch (err: any) {
          if (seq !== exchangeSeqRef.current) return
          window.toast.error(getApiErrorMessage(err, t('recharge.toast.exchange_failed')))
        }
      } else {
        setHzRmb(0)
        setCouponAct([])
        setChosenVouchers([])
      }
    },
    [autoSelectBest, t]
  )

  /** 自定义额度输入变化（800ms 防抖后换算） */
  const onCustomChange = useCallback(
    (raw: string) => {
      const value = sanitizeCustom(raw)
      setCustomCount(value)
      setCoinAct(-1)
      if (customTimerRef.current) clearTimeout(customTimerRef.current)
      customTimerRef.current = setTimeout(() => {
        void runExchange(value)
      }, 800)
    },
    [sanitizeCustom, runExchange]
  )

  /** 勾选/取消代金券（与网站端 chooseCoupon 的 6 条校验顺序一致） */
  const toggleCoupon = useCallback(
    (item: VoucherDetail, index: number) => {
      // 取消勾选
      if (couponAct.includes(index)) {
        setCouponAct((prev) => prev.filter((i) => i !== index))
        setChosenVouchers((prev) => prev.filter((it) => it.id !== item.id))
        setHzRmb((prev) => toFixed2(Number(prev) + Number(item.voucherVo?.parValue || 0)))
        return
      }

      const gold = Number(hzGold) || 0
      const rmb = Number(hzRmb) || 0
      const parValue = Number(item.voucherVo?.parValue || 0)
      const chosenSum = chosenVouchers.reduce((sum, v) => sum + (Number(v.voucherVo?.parValue) || 0), 0)

      if (gold <= 0) {
        window.toast.warning(t('recharge.toast.need_amount'))
        return
      }
      if (rmb <= 0) {
        window.toast.warning(t('recharge.toast.zero_amount'))
        return
      }
      if (gold < chosenSum + parValue) {
        window.toast.warning(t('recharge.toast.below_par'))
        return
      }
      if (Number(item.voucherVo?.useThreshold || 0) > rmb) {
        window.toast.warning(t('recharge.toast.threshold'))
        return
      }
      const overlay = Number(item.voucherVo?.discountOverlay ?? item.discountOverlay)
      if (overlay === 0 && chosenVouchers.length > 0) {
        window.toast.warning(t('recharge.toast.no_overlay'))
        return
      }
      if (overlay === 1 && chosenVouchers.length > 0) {
        const hasDifferentCode = chosenVouchers.some((v) => v.code !== item.code)
        if (hasDifferentCode) {
          window.toast.warning(t('recharge.toast.diff_activity'))
          return
        }
      }

      setCouponAct((prev) => [...prev, index])
      setChosenVouchers((prev) => [...prev, item])
      setHzRmb((prev) => {
        const cur = Number(prev) || 0
        return cur >= parValue ? toFixed2(cur - parValue) : '0.00'
      })
    },
    [couponAct, chosenVouchers, hzGold, hzRmb, t]
  )

  /** 选择支付方式（与网站端 choosePayType 一致） */
  const choosePay = useCallback((type: PayType) => {
    setPayType(type)
  }, [])

  const toggleExpand = useCallback(() => setShowExpand((prev) => !prev), [])

  // ---------- 支付宝表单落地（临时 html 文件，返回 file:// URL 供弹窗内 webview 加载） ----------
  const openAlipayForm = useCallback(async (orderInfo: string): Promise<string> => {
    // orderInfo 为支付宝返回的表单 HTML；包裹自动提交脚本，等价网站端 document.write + forms[0].submit()
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>Alipay</title></head><body>${orderInfo}<script>try{document.forms[0]&&document.forms[0].submit()}catch(e){}</script></body></html>`
    const path = await window.api.file.createTempFile(`alipay-${Date.now()}.html`)
    await window.api.file.write(path, html)
    return `file:///${path.replace(/\\/g, '/')}`
  }, [])

  // ---------- 微信支付轮询子流程 ----------
  const stopWxFlow = useCallback(() => {
    if (wxCountdownRef.current) clearInterval(wxCountdownRef.current)
    if (wxPollingRef.current) clearInterval(wxPollingRef.current)
    wxCountdownRef.current = null
    wxPollingRef.current = null
  }, [])

  /**
   * 刷新余额（到账后调用）。
   *
   * 使用 refetchQueries 而非 invalidateQueries：后者只标记缓存过期，Navbar 要等下一次
   * 30s 定时轮询或重新挂载才会重拉，用户感知为「付款后金额没变化」。这里立即主动重拉，
   * 同时刷新弹窗内展示的 hzBalance。
   */
  const refreshBalance = useCallback(() => {
    void queryClient.refetchQueries({ queryKey: ['balance'] })
    void loadMoneyConfig()
  }, [queryClient, loadMoneyConfig])

  /**
   * 到账成功提醒。
   *
   * 支付过程中用户视线常在手机/第三方支付页上，仅靠应用内 toast 感知太弱。
   * 走 NotificationQueue：窗口聚焦时展示应用内通知卡片，失焦/最小化时
   * 由 NotificationProvider 转交主进程弹出 OS 系统通知，保证到账有明确感知。
   */
  const notifyPaySuccess = useCallback(() => {
    const notification: Notification = {
      id: `recharge-paid-${Date.now()}`,
      type: 'success',
      title: t('recharge.notify.pay_success_title'),
      message: t('recharge.notify.pay_success_body'),
      timestamp: Date.now(),
      source: 'assistant'
    }
    void NotificationQueue.getInstance().add(notification)
  }, [t])

  const formatCountdown = (ms: number): string => {
    const total = Math.max(0, Math.floor(ms / 1000))
    const minutes = String(Math.floor(total / 60)).padStart(2, '0')
    const seconds = String(total % 60).padStart(2, '0')
    return `${minutes}:${seconds}`
  }

  /** 启动微信支付流程：拉取二维码 + 2 分钟倒计时 + 每 2s 轮询到账（与网站端 payResult.vue 一致） */
  const startWxFlow = useCallback(
    async (orderNumMy: string) => {
      stopWxFlow()
      setWxFlow({ ...EMPTY_WX_FLOW, visible: true, loading: true, orderNumMy })
      try {
        const res: any = await wxRechargeWx(orderNumMy)
        if (res?.code !== 200 || !res.data) {
          setWxFlow((prev) => ({ ...prev, loading: false }))
          window.toast.error(res?.msg || t('recharge.toast.wx_qr_failed'))
          return
        }
        const createTime = res.data.createTime
        const qrCode = res.data.orderInfo
        const amount = res.data.payment
        setWxFlow((prev) => ({ ...prev, loading: false, qrCode, createTime, amount: toFixed2(amount) }))

        // 倒计时（订单创建时间 + 2 分钟）
        const start = new Date(createTime).getTime() || Date.now()
        const end = start + 2 * 60 * 1000
        const tick = () => {
          const diff = end - Date.now()
          if (diff <= 0) {
            setWxFlow((prev) => ({ ...prev, countdownText: '00:00', timeout: true }))
            stopWxFlow()
          } else {
            setWxFlow((prev) => ({ ...prev, countdownText: formatCountdown(diff) }))
          }
        }
        tick()
        wxCountdownRef.current = setInterval(tick, 1000)

        // 到账轮询
        const poll = async () => {
          try {
            const inquiry: any = await wxRechargeInquiry(orderNumMy)
            if (inquiry?.code === 200 && inquiry.data != null) {
              stopWxFlow()
              setWxFlow((prev) => ({ ...prev, paid: true }))
              refreshBalance()
              notifyPaySuccess()
            }
          } catch {
            // 轮询失败静默重试
          }
        }
        void poll()
        wxPollingRef.current = setInterval(() => void poll(), 2000)
      } catch (err: any) {
        setWxFlow((prev) => ({ ...prev, loading: false }))
        window.toast.error(getApiErrorMessage(err, t('recharge.toast.wx_qr_failed')))
      }
    },

    [stopWxFlow, refreshBalance, notifyPaySuccess, t]
  )

  const closeWxFlow = useCallback(() => {
    stopWxFlow()
    setWxFlow(EMPTY_WX_FLOW)
  }, [stopWxFlow])

  /** 手动刷新（用户点「我已完成支付」）：立即查询一次到账 */
  const manualCheckWx = useCallback(async () => {
    if (!wxFlow.orderNumMy) return
    try {
      const inquiry: any = await wxRechargeInquiry(wxFlow.orderNumMy)
      if (inquiry?.code === 200 && inquiry.data != null) {
        stopWxFlow()
        setWxFlow((prev) => ({ ...prev, paid: true }))
        refreshBalance()
        notifyPaySuccess()
      } else {
        window.toast.info(t('recharge.toast.pay_pending'))
      }
    } catch {
      window.toast.error(t('recharge.toast.pay_query_failed'))
    }
  }, [wxFlow.orderNumMy, stopWxFlow, refreshBalance, notifyPaySuccess, t])

  // ---------- 外部支付页到账确认 ----------
  /** 停止到账轮询（不清空 payOrderRef，便于手动复查时继续复用订单号） */
  const stopPayPolling = useCallback(() => {
    if (payPollingRef.current) clearInterval(payPollingRef.current)
    payPollingRef.current = null
  }, [])

  /** 关闭外部支付页确认流程，复位状态 */
  const closePayCheck = useCallback(() => {
    stopPayPolling()
    payOrderRef.current = ''
    payInflightRef.current = false
    payDoneRef.current = false
    setPayCheck(EMPTY_PAY_CHECK)
  }, [stopPayPolling])

  /**
   * 查询一次到账状态。
   * @returns true 表示已到账（余额已刷新），false 表示尚未到账
   */
  const queryPayResult = useCallback(async (): Promise<boolean> => {
    const orderNumMy = payOrderRef.current
    // 无订单号、已确认到账、或已有查询在途时直接短路，避免并发重复提示
    if (!orderNumMy || payDoneRef.current || payInflightRef.current) return false
    payInflightRef.current = true
    try {
      const inquiry: any = await wxRechargeInquiry(orderNumMy)
      if (isPaidInquiryResponse(inquiry)) {
        payDoneRef.current = true
        stopPayPolling()
        setPayCheck({ polling: false, paid: true, attempts: 0 })
        refreshBalance()
        notifyPaySuccess()
        return true
      }
      return false
    } finally {
      payInflightRef.current = false
    }
  }, [stopPayPolling, refreshBalance, notifyPaySuccess])

  /**
   * 启动应用内支付页的到账轮询。
   *
   * 支付页在弹窗内嵌 webview 中打开，回跳落地页没有桌面端登录态，
   * 因此不依赖回跳页，而是直接轮询后端订单状态。
   * 超过 `PAY_POLL_TIMEOUT` 仍未到账则停止轮询，避免无意义的长期请求。
   */
  const startPayPolling = useCallback(
    (orderNumMy: string) => {
      stopPayPolling()
      payOrderRef.current = orderNumMy
      payInflightRef.current = false
      payDoneRef.current = false
      setPayCheck({ polling: true, paid: false, attempts: 0 })

      const startedAt = Date.now()
      const tick = async () => {
        try {
          if (await queryPayResult()) return
        } catch {
          // 轮询失败静默重试，不打断用户支付流程
        }
        setPayCheck((prev) => (prev.paid ? prev : { ...prev, attempts: prev.attempts + 1 }))
        if (Date.now() - startedAt > PAY_POLL_TIMEOUT) {
          stopPayPolling()
          setPayCheck((prev) => (prev.paid ? prev : { ...prev, polling: false }))
        }
      }

      // 首轮延迟一个间隔：给第三方渠道与异步通知留出处理时间
      payPollingRef.current = setInterval(() => void tick(), PAY_POLL_INTERVAL)
    },
    [stopPayPolling, queryPayResult]
  )

  /**
   * 手动复查到账（用户点「我已完成付款」）。
   * 立即查询一次，未到账则给出提示，与微信流程 `manualCheckWx` 行为一致。
   */
  const manualCheckPay = useCallback(async () => {
    if (!payOrderRef.current) return
    try {
      const paid = await queryPayResult()
      if (!paid) {
        window.toast.info(t('recharge.toast.pay_pending'))
      }
    } catch {
      window.toast.error(t('recharge.toast.pay_query_failed'))
    }
  }, [queryPayResult, t])

  // ---------- 提交下单 ----------
  /**
   * 确认充值（与网站端 submitForm 一致）：
   * 校验权限/后付/支付方式/金额 → hzRmb>0 走 addRecharge，否则 addDirectRecharge。
   * 成功返回 SubmitResult 供组件驱动后续 UI（跳转/二维码/结果弹窗）。
   */
  const submit = useCallback(async (): Promise<SubmitResult | undefined> => {
    if (rechargeAllowedByProfile !== true) {
      window.toast.warning(t('recharge.toast.not_allowed'))
      return
    }
    if (userInfo?.userLabel == '3') {
      window.modal.warning({
        title: t('recharge.result.tip_title'),
        content: t('recharge.toast.pay_later_user')
      })
      return
    }
    if (!payType) {
      window.toast.warning(t('recharge.toast.select_pay'))
      return
    }
    if (!(Number(hzGold) > 0)) {
      window.toast.warning(t('recharge.toast.select_amount'))
      return
    }

    const params = {
      paymentType: PAYMENT_TYPE_CODE[payType],
      tradingCoins: hzGold,
      amount: hzRmb,
      chooseVoucherCodes
    }

    setSubmitting(true)
    try {
      if (Number(hzRmb) > 0) {
        const response: any = await addRecharge(params)
        if (response?.code !== 200 || !response.data) {
          window.toast.error(t('recharge.toast.create_failed'))
          return
        }
        const orderNumMy = response.data.orderNumMy
        window.toast.success(t('recharge.toast.order_created'))

        if (payType === 'zfb') {
          const payUrl = await openAlipayForm(response.data.orderInfo)
          // 支付页由弹窗内嵌 webview 加载，桌面端主动轮询到账，不依赖回跳落地页
          startPayPolling(orderNumMy)
          return { kind: 'external', payType, orderNumMy, payUrl }
        }
        if (payType === 'wx') {
          return { kind: 'wx', orderNumMy }
        }
        // paypal / sunrate：orderInfo 为支付页 URL，交由弹窗内嵌 webview 加载
        if (payType === 'paypal' || payType === 'sunrate') {
          const url = response.data.orderInfo
          if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
            startPayPolling(orderNumMy)
            return { kind: 'external', payType, orderNumMy, payUrl: url }
          }
          window.toast.warning(t('recharge.toast.open_failed'))
          return { kind: 'external', payType, orderNumMy }
        }
        return { kind: 'external', payType, orderNumMy }
      }

      // 全额被代金券抵扣：直接充值
      const response: any = await addDirectRecharge(params)
      if (response?.code !== 200 || !response.data) {
        window.toast.error(t('recharge.toast.create_failed'))
        return
      }
      // 直接充值无支付环节，接口返回即入账：立即刷新余额（顶栏金额即时更新）并重拉券列表
      refreshBalance()
      void loadCoupons()
      return { kind: 'direct', orderNumMy: response.data.orderNumMy }
    } catch (err: any) {
      window.toast.error(getApiErrorMessage(err, t('recharge.toast.create_failed')))
      return
    } finally {
      setSubmitting(false)
    }
  }, [
    rechargeAllowedByProfile,
    userInfo?.userLabel,
    payType,
    hzGold,
    hzRmb,
    chooseVoucherCodes,
    openAlipayForm,
    startPayPolling,
    refreshBalance,
    loadCoupons,
    t
  ])

  /** 组件卸载时清理定时器 */
  useEffect(() => {
    return () => {
      if (customTimerRef.current) clearTimeout(customTimerRef.current)
      if (wxCountdownRef.current) clearInterval(wxCountdownRef.current)
      if (wxPollingRef.current) clearInterval(wxPollingRef.current)
      if (payPollingRef.current) clearInterval(payPollingRef.current)
    }
  }, [])

  // 默认展示的代金券（>4 张时可展开）
  const visibleCoupons = useMemo(() => (showExpand ? couponList : couponList.slice(0, 4)), [showExpand, couponList])

  return {
    // 数据
    initLoading,
    coinList,
    customizeFlag,
    hzBalance,
    couponList,
    visibleCoupons,
    showExpand,
    showPayment,
    showPayType,
    // 选择状态
    coinAct,
    customCount,
    hzGold,
    hzRmb,
    couponAct,
    chosenVouchers,
    payType,
    // 派生
    totalAmount,
    showSunrateFeeTip,
    isConfirmDisabled,
    submitting,
    // 微信流程
    wxFlow,
    startWxFlow,
    closeWxFlow,
    manualCheckWx,
    // 外部支付页到账确认
    payCheck,
    startPayPolling,
    closePayCheck,
    manualCheckPay,
    // 动作
    chooseCoin,
    onCustomChange,
    toggleCoupon,
    choosePay,
    toggleExpand,
    submit,
    refreshBalance,
    reload: init
  }
}

export default useRecharge
