import type { MemberConfigItem, MemberModelItem } from '@renderer/api/balance'
import {
  addMemberRechargeApi,
  getMemberConfigList,
  getMemBerModelList,
  getMemberStatus,
  wxRechargeInquiry,
  wxRechargeWx
} from '@renderer/api/balance'
import { getUserProfileApi } from '@renderer/api/login'
import type { DictData } from '@renderer/api/system'
import { getConfigKey, getDictsByType } from '@renderer/api/system'
import { getCurrentUserData } from '@renderer/api/user'
import { useAppDispatch, useAppSelector } from '@renderer/store'
import { selectToken, selectUserInfo, setUserInfo } from '@renderer/store/user'
import type { Notification } from '@renderer/types/notification'
import { getApiErrorMessage } from '@renderer/utils/requestError'
import { USER_UI_HOST } from '@shared/config/constant'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { NotificationQueue } from '../queue/NotificationQueue'
import type { PayType } from './useRecharge'
import { calculateTotal, filterPaymentDictByHostname, isPaidInquiryResponse, PAYMENT_TYPE_CODE } from './useRecharge'

/** 会员支持的支付方式（会员弹窗仅展示微信 / 支付宝 / 三方，与网站端 vipDialog 一致） */
export type MemberPayType = Exclude<PayType, 'paypal'>

/** 支付渠道字典类型 → UI payType 映射（与充值模块一致） */
const PAY_DICT_TYPE: Record<MemberPayType, string> = {
  zfb: 'payment_alipay',
  wx: 'payment_wxpay',
  sunrate: 'payment_sunrate'
}

/** 会员状态：'1' 生效 / '2' 未开通 / '3' 已到期 */
export type MemberStatus = '1' | '2' | '3' | string

/** 会员套餐项（后端 getMemberConfigList 返回项） */
export type MemberPlan = MemberConfigItem

/** 会员专享模型项 */
export type MemberModel = MemberModelItem

/** 微信支付子流程状态 */
export interface MemberWxFlowState {
  visible: boolean
  loading: boolean
  qrCode: string
  orderNum: string
  createTime: string
  amount: string
  countdownText: string
  timeout: boolean
  paid: boolean
}

/** 应用内支付页（支付宝 / sunrate）到账确认状态 */
export interface MemberPayCheckState {
  polling: boolean
  paid: boolean
  attempts: number
}

/** 提交成功后驱动组件 UI 的结果 */
export type MemberSubmitResult =
  | { kind: 'wx'; orderNum: string }
  | { kind: 'external'; payType: MemberPayType; orderNum: string; payUrl?: string }

const EMPTY_WX_FLOW: MemberWxFlowState = {
  visible: false,
  loading: false,
  qrCode: '',
  orderNum: '',
  createTime: '',
  amount: '',
  countdownText: '',
  timeout: false,
  paid: false
}

const EMPTY_PAY_CHECK: MemberPayCheckState = {
  polling: false,
  paid: false,
  attempts: 0
}

/** 应用内支付页到账轮询间隔（毫秒） */
const PAY_POLL_INTERVAL = 3000
/** 应用内支付页到账轮询上限（毫秒） */
const PAY_POLL_TIMEOUT = 5 * 60 * 1000

/** payType → 后端 paymentType 编码（复用充值模块映射，便于单测与统一维护） */
export const memberPaymentTypeCode = (payType: MemberPayType): string => PAYMENT_TYPE_CODE[payType]

/**
 * 套餐卡是否展示「低至 X 每月」角标：memberType !== '1'（非月付）时展示（与网站端一致）。
 * 独立成纯函数便于单测。
 */
export const shouldShowPlanTag = (memberType: string | number | undefined): boolean => String(memberType) !== '1'

/**
 * 角标「低至 X 每月」的每月单价：currentPrice / month，保留两位小数。
 * month 非法（0 / 空）时返回 null，避免除零得到 Infinity / NaN。
 */
export const planMonthlyPrice = (currentPrice: number | string, month: number | string): string | null => {
  const price = Number(currentPrice)
  const m = Number(month)
  if (isNaN(price) || isNaN(m) || m <= 0) return null
  return (price / m).toFixed(2)
}

/**
 * memberOpenStatus 拦截判定：仅 '0' / 0 禁止在线充值，其余（含 undefined/null）允许（与网站端 isRechargeStatusForbidden 一致）。
 */
export const isMemberOpenForbidden = (rs: unknown): boolean => {
  if (rs === undefined || rs === null) return false
  return String(rs).trim() === '0'
}

/** 保留两位小数（数字或字符串均安全处理） */
const toFixed2 = (value: number | string): string => {
  const num = typeof value === 'number' ? value : parseFloat(value)
  return isNaN(num) ? '0.00' : num.toFixed(2)
}

const formatCountdown = (ms: number): string => {
  const total = Math.max(0, Math.floor(ms / 1000))
  const minutes = String(Math.floor(total / 60)).padStart(2, '0')
  const seconds = String(total % 60).padStart(2, '0')
  return `${minutes}:${seconds}`
}

/**
 * 开通会员弹窗业务状态机。逻辑与网站端 `components/vipDialog/index.vue` 1:1 对齐：
 * 会员状态三态、专享模型列表、套餐卡选择、支付渠道字典按 hostname 过滤、
 * sunrate 服务费合计、提交前实时 memberOpenStatus 校验、下单分流、
 * 微信轮询与应用内支付页到账确认、支付成功后刷新会员态与用户资料。
 */
export function useMembership() {
  const { t } = useTranslation()
  const dispatch = useAppDispatch()
  const token = useAppSelector(selectToken)
  const userInfo: any = useAppSelector(selectUserInfo)
  const userId = userInfo?.userId

  // ---- 基础数据 ----
  const [memberStatus, setMemberStatus] = useState<MemberStatus>(userInfo?.memberStatus ?? '2')
  const [memberDate, setMemberDate] = useState<string>(userInfo?.memberDate ?? '')
  const [modelList, setModelList] = useState<MemberModel[]>([])
  const [planList, setPlanList] = useState<MemberPlan[]>([])
  const [domainPayDict, setDomainPayDict] = useState<DictData[]>([])
  const [payConfig, setPayConfig] = useState<{ enable: boolean; rate: number }>({ enable: false, rate: 0 })
  const [initLoading, setInitLoading] = useState(false)

  // ---- 选择状态 ----
  const [planAct, setPlanAct] = useState<number>(-1)
  const [memberType, setMemberType] = useState<string>('1')
  const [hzRmb, setHzRmb] = useState<number | string>(0)
  const [payType, setPayType] = useState<MemberPayType>('zfb')
  const [checkAgreement, setCheckAgreement] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  // ---- profile 权限（memberOpenStatus）----
  const [memberOpenStatus, setMemberOpenStatus] = useState<unknown>(undefined)
  const [profileLoaded, setProfileLoaded] = useState(false)

  // ---- 支付子流程 ----
  const [wxFlow, setWxFlow] = useState<MemberWxFlowState>(EMPTY_WX_FLOW)
  const [payCheck, setPayCheck] = useState<MemberPayCheckState>(EMPTY_PAY_CHECK)

  const profileSeqRef = useRef(0)
  const wxCountdownRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const wxPollingRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const payPollingRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const payOrderRef = useRef<string>('')
  const payInflightRef = useRef(false)
  const payDoneRef = useRef(false)

  /** 合计金额（sunrate 且启用服务费时加收，与网站端 rateHzRmb 一致） */
  const totalAmount = useMemo(() => {
    const base = Number(hzRmb) || 0
    if (payConfig.enable && payType === 'sunrate') {
      return calculateTotal(base, payConfig.rate)
    }
    return base
  }, [payConfig, payType, hzRmb])

  const showSunrateFeeTip = payConfig.enable && payType === 'sunrate' && Number(hzRmb) > 0

  /** 支付平台栏是否展示（存在匹配当前域名的渠道字典） */
  const showPayment = domainPayDict.length > 0

  /** 某支付渠道按钮是否展示 */
  const showPayType = useCallback(
    (type: MemberPayType): boolean => domainPayDict.some((item) => item.dictType === PAY_DICT_TYPE[type]),
    [domainPayDict]
  )

  /** 会员开通权限是否被 profile 拦截 */
  const rechargeForbiddenByProfile = isMemberOpenForbidden(memberOpenStatus)

  /** 确认充值按钮是否禁用（与网站端 :disabled 一致） */
  const isConfirmDisabled = !checkAgreement || !profileLoaded || rechargeForbiddenByProfile

  // ---------- 数据加载 ----------
  const loadMemberStatus = useCallback(async () => {
    try {
      const res: any = await getMemberStatus()
      if (res?.code === 200 && res.data) {
        setMemberStatus(res.data.memberStatus)
        setMemberDate(res.data.memberDate ?? '')
      }
    } catch {
      // 状态查询失败保持既有值
    }
  }, [])

  const loadModels = useCallback(async () => {
    try {
      const hostname = new URL(USER_UI_HOST).hostname
      const res: any = await getMemBerModelList(hostname)
      if (res?.code === 200 && Array.isArray(res.data)) setModelList(res.data)
    } catch {
      // 模型列表失败不阻断弹窗
    }
  }, [])

  const loadPlans = useCallback(async () => {
    try {
      const res: any = await getMemberConfigList()
      if (res?.code === 200 && Array.isArray(res.data)) {
        // 后端不过滤 status，前端仅保留启用项
        setPlanList(res.data.filter((item: MemberPlan) => item.status === undefined || String(item.status) === '0'))
      }
    } catch {
      // 套餐加载失败不阻断弹窗
    }
  }, [])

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

  /** 查询会员开通权限（memberOpenStatus，序列号防竞态；与网站端 fetchProfileForRecharge 一致） */
  const loadProfilePermission = useCallback(async () => {
    if (!token) {
      setProfileLoaded(true)
      return
    }
    const seq = ++profileSeqRef.current
    setProfileLoaded(false)
    try {
      const res: any = await getCurrentUserData()
      if (seq !== profileSeqRef.current) return
      setMemberOpenStatus(res?.data?.user?.memberOpenStatus ?? res?.data?.memberOpenStatus)
    } catch {
      if (seq !== profileSeqRef.current) return
      setMemberOpenStatus(undefined)
    } finally {
      if (seq === profileSeqRef.current) setProfileLoaded(true)
    }
  }, [token])

  const init = useCallback(async () => {
    setInitLoading(true)
    try {
      await Promise.all([
        loadProfilePermission(),
        loadMemberStatus(),
        loadModels(),
        loadPlans(),
        loadPayDict(),
        loadPayConfig()
      ])
    } finally {
      setInitLoading(false)
    }
  }, [loadProfilePermission, loadMemberStatus, loadModels, loadPlans, loadPayDict, loadPayConfig])

  useEffect(() => {
    if (token) {
      void init()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, userId])

  // ---------- 交互动作 ----------
  const choosePlan = useCallback((item: MemberPlan, index: number) => {
    setPlanAct(index)
    setHzRmb(item.currentPrice)
    setMemberType(String(item.memberType))
  }, [])

  const choosePay = useCallback((type: MemberPayType) => {
    setPayType(type)
  }, [])

  const toggleAgreement = useCallback((checked: boolean) => {
    setCheckAgreement(checked)
  }, [])

  /** 刷新会员状态（提示区「刷新」链接） */
  const refreshMemberStatus = useCallback(async () => {
    await loadMemberStatus()
    window.toast.success(t('membership.toast.refreshed'))
  }, [loadMemberStatus, t])

  // ---------- 支付宝表单落地（临时 html 文件，返回 file:// URL 供弹窗内 webview 加载） ----------
  const openAlipayForm = useCallback(async (orderInfo: string): Promise<string> => {
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>Alipay</title></head><body>${orderInfo}<script>try{document.forms[0]&&document.forms[0].submit()}catch(e){}</script></body></html>`
    const path = await window.api.file.createTempFile(`alipay-member-${Date.now()}.html`)
    await window.api.file.write(path, html)
    return `file:///${path.replace(/\\/g, '/')}`
  }, [])

  // ---------- 到账成功后的会员态刷新 ----------
  /** 支付成功：刷新会员状态并重拉用户资料（memberFlag/memberStatus/memberDate），驱动 Navbar/模型权限联动 */
  const refreshAfterPaid = useCallback(async () => {
    await loadMemberStatus()
    try {
      const res: any = await getUserProfileApi()
      const userData = res?.data?.user
      if (userData) dispatch(setUserInfo(userData))
    } catch {
      // 用户资料刷新失败不阻断成功提示
    }
  }, [loadMemberStatus, dispatch])

  const notifyPaySuccess = useCallback(() => {
    const notification: Notification = {
      id: `member-paid-${Date.now()}`,
      type: 'success',
      title: t('membership.notify.pay_success_title'),
      message: t('membership.notify.pay_success_body'),
      timestamp: Date.now(),
      source: 'assistant'
    }
    void NotificationQueue.getInstance().add(notification)
  }, [t])

  // ---------- 微信支付轮询子流程 ----------
  const stopWxFlow = useCallback(() => {
    if (wxCountdownRef.current) clearInterval(wxCountdownRef.current)
    if (wxPollingRef.current) clearInterval(wxPollingRef.current)
    wxCountdownRef.current = null
    wxPollingRef.current = null
  }, [])

  /** 启动微信支付流程：拉取二维码 + 2 分钟倒计时 + 每 2s 轮询到账（orderNum 作 wxRechargeWx 的 orderNumMy 入参） */
  const startWxFlow = useCallback(
    async (orderNum: string) => {
      stopWxFlow()
      setWxFlow({ ...EMPTY_WX_FLOW, visible: true, loading: true, orderNum })
      try {
        const res: any = await wxRechargeWx(orderNum)
        if (res?.code !== 200 || !res.data) {
          setWxFlow((prev) => ({ ...prev, loading: false }))
          window.toast.error(res?.msg || t('membership.toast.wx_qr_failed'))
          return
        }
        const createTime = res.data.createTime
        const qrCode = res.data.orderInfo
        const amount = res.data.payment
        setWxFlow((prev) => ({ ...prev, loading: false, qrCode, createTime, amount: toFixed2(amount) }))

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

        const poll = async () => {
          try {
            const inquiry: any = await wxRechargeInquiry(orderNum)
            if (isPaidInquiryResponse(inquiry)) {
              stopWxFlow()
              setWxFlow((prev) => ({ ...prev, paid: true }))
              await refreshAfterPaid()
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
        window.toast.error(getApiErrorMessage(err, t('membership.toast.wx_qr_failed')))
      }
    },
    [stopWxFlow, refreshAfterPaid, notifyPaySuccess, t]
  )

  const closeWxFlow = useCallback(() => {
    stopWxFlow()
    setWxFlow(EMPTY_WX_FLOW)
  }, [stopWxFlow])

  /** 手动刷新（用户点「我已完成支付」）：立即查询一次到账 */
  const manualCheckWx = useCallback(async () => {
    if (!wxFlow.orderNum) return
    try {
      const inquiry: any = await wxRechargeInquiry(wxFlow.orderNum)
      if (isPaidInquiryResponse(inquiry)) {
        stopWxFlow()
        setWxFlow((prev) => ({ ...prev, paid: true }))
        await refreshAfterPaid()
        notifyPaySuccess()
      } else {
        window.toast.info(t('membership.toast.pay_pending'))
      }
    } catch {
      window.toast.error(t('membership.toast.pay_query_failed'))
    }
  }, [wxFlow.orderNum, stopWxFlow, refreshAfterPaid, notifyPaySuccess, t])

  // ---------- 应用内支付页到账确认 ----------
  const stopPayPolling = useCallback(() => {
    if (payPollingRef.current) clearInterval(payPollingRef.current)
    payPollingRef.current = null
  }, [])

  const closePayCheck = useCallback(() => {
    stopPayPolling()
    payOrderRef.current = ''
    payInflightRef.current = false
    payDoneRef.current = false
    setPayCheck(EMPTY_PAY_CHECK)
  }, [stopPayPolling])

  const queryPayResult = useCallback(async (): Promise<boolean> => {
    const orderNum = payOrderRef.current
    if (!orderNum || payDoneRef.current || payInflightRef.current) return false
    payInflightRef.current = true
    try {
      const inquiry: any = await wxRechargeInquiry(orderNum)
      if (isPaidInquiryResponse(inquiry)) {
        payDoneRef.current = true
        stopPayPolling()
        setPayCheck({ polling: false, paid: true, attempts: 0 })
        await refreshAfterPaid()
        notifyPaySuccess()
        return true
      }
      return false
    } finally {
      payInflightRef.current = false
    }
  }, [stopPayPolling, refreshAfterPaid, notifyPaySuccess])

  const startPayPolling = useCallback(
    (orderNum: string) => {
      stopPayPolling()
      payOrderRef.current = orderNum
      payInflightRef.current = false
      payDoneRef.current = false
      setPayCheck({ polling: true, paid: false, attempts: 0 })

      const startedAt = Date.now()
      const tick = async () => {
        try {
          if (await queryPayResult()) return
        } catch {
          // 轮询失败静默重试
        }
        setPayCheck((prev) => (prev.paid ? prev : { ...prev, attempts: prev.attempts + 1 }))
        if (Date.now() - startedAt > PAY_POLL_TIMEOUT) {
          stopPayPolling()
          setPayCheck((prev) => (prev.paid ? prev : { ...prev, polling: false }))
        }
      }
      payPollingRef.current = setInterval(() => void tick(), PAY_POLL_INTERVAL)
    },
    [stopPayPolling, queryPayResult]
  )

  const manualCheckPay = useCallback(async () => {
    if (!payOrderRef.current) return
    try {
      const paid = await queryPayResult()
      if (!paid) window.toast.info(t('membership.toast.pay_pending'))
    } catch {
      window.toast.error(t('membership.toast.pay_query_failed'))
    }
  }, [queryPayResult, t])

  // ---------- 提交下单 ----------
  /**
   * 确认充值（与网站端 submitForm 一致）：
   * 实时 profile memberOpenStatus 校验 → 支付方式 → 套餐金额 → addMemberRechargeApi。
   * 成功返回 MemberSubmitResult 供组件驱动后续 UI（二维码 / 内嵌支付页）。
   */
  const submit = useCallback(async (): Promise<MemberSubmitResult | undefined> => {
    // 提交前实时查询 memberOpenStatus（不使用缓存）
    try {
      const res: any = await getCurrentUserData()
      const rs = res?.data?.user?.memberOpenStatus ?? res?.data?.memberOpenStatus
      setMemberOpenStatus(rs)
      if (isMemberOpenForbidden(rs)) {
        window.toast.warning(t('membership.toast.not_allowed'))
        return
      }
    } catch {
      window.toast.warning(t('membership.toast.profile_failed'))
      return
    }

    if (!payType) {
      window.toast.warning(t('membership.toast.select_pay'))
      return
    }
    if (!(Number(hzRmb) > 0)) {
      window.toast.warning(t('membership.toast.select_plan'))
      return
    }

    const params = {
      paymentType: memberPaymentTypeCode(payType),
      memberType,
      payment: hzRmb
    }

    setSubmitting(true)
    try {
      const response: any = await addMemberRechargeApi(params)
      if (response?.code !== 200 || !response.data) {
        window.toast.error(response?.msg || t('membership.toast.create_failed'))
        return
      }
      // 会员下单返回 BO：orderNum（非 orderNumMy），作为支付/轮询的订单标识
      const orderNum = response.data.orderNum
      window.toast.success(t('membership.toast.order_created'))

      if (payType === 'wx') {
        return { kind: 'wx', orderNum }
      }
      if (payType === 'zfb') {
        const payUrl = await openAlipayForm(response.data.orderInfo)
        startPayPolling(orderNum)
        return { kind: 'external', payType, orderNum, payUrl }
      }
      // sunrate：orderInfo 为三方收银台 URL，交由弹窗内 webview 加载
      const url = response.data.orderInfo
      if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
        startPayPolling(orderNum)
        return { kind: 'external', payType, orderNum, payUrl: url }
      }
      window.toast.warning(t('membership.toast.open_failed'))
      return { kind: 'external', payType, orderNum }
    } catch (err: any) {
      window.toast.error(getApiErrorMessage(err, t('membership.toast.create_failed')))
      return
    } finally {
      setSubmitting(false)
    }
  }, [payType, hzRmb, memberType, openAlipayForm, startPayPolling, t])

  /** 组件卸载时清理定时器 */
  useEffect(() => {
    return () => {
      if (wxCountdownRef.current) clearInterval(wxCountdownRef.current)
      if (wxPollingRef.current) clearInterval(wxPollingRef.current)
      if (payPollingRef.current) clearInterval(payPollingRef.current)
    }
  }, [])

  return {
    // 数据
    initLoading,
    memberStatus,
    memberDate,
    modelList,
    planList,
    showPayment,
    showPayType,
    // 选择状态
    planAct,
    memberType,
    hzRmb,
    payType,
    checkAgreement,
    // 派生
    totalAmount,
    showSunrateFeeTip,
    isConfirmDisabled,
    rechargeForbiddenByProfile,
    submitting,
    // 微信流程
    wxFlow,
    startWxFlow,
    closeWxFlow,
    manualCheckWx,
    // 应用内支付页到账确认
    payCheck,
    startPayPolling,
    closePayCheck,
    manualCheckPay,
    // 动作
    choosePlan,
    choosePay,
    toggleAgreement,
    refreshMemberStatus,
    submit,
    reload: init
  }
}

export default useMembership
