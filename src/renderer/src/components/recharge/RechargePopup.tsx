import { ArrowLeftOutlined, ArrowRightOutlined, CodeOutlined, ReloadOutlined } from '@ant-design/icons'
import type { VoucherDetail } from '@renderer/api/coupon'
import { TopView } from '@renderer/components/TopView'
import { isDev } from '@renderer/config/constant'
import type { PayType, SubmitResult } from '@renderer/hooks/useRecharge'
import { useRecharge } from '@renderer/hooks/useRecharge'
import { Button, Spin, Tooltip } from 'antd'
import type { FC } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  CoinItem,
  CoinList,
  ConfirmButton,
  CouponHead,
  CouponItem,
  CouponList,
  CustomBox,
  Divider,
  Footer,
  PayItem,
  PayList,
  PayPagePanel,
  PayStatusBox,
  PayToolbar,
  PayWebviewBox,
  ResultBox,
  Row,
  StyledRechargeModal,
  WxPayBox
} from './styles'

interface Props {
  resolve: (value: any) => void
}

/** 券日期格式化（YYYY-MM-DD，与网站端 formatDate 一致） */
const formatDate = (value?: string): string => {
  if (!value) return ''
  const date = new Date(value)
  if (isNaN(date.getTime())) return String(value)
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

const PopupContainer: FC<Props> = ({ resolve }) => {
  const { t } = useTranslation()
  const [open, setOpen] = useState(true)
  const [submitResult, setSubmitResult] = useState<SubmitResult | null>(null)
  // 应用内支付页（zfb 临时表单 file:// URL / sunrate、paypal 支付页 URL），非空时弹窗内嵌 webview 展示
  const [payUrl, setPayUrl] = useState<string | null>(null)
  const [payLoading, setPayLoading] = useState(false)
  const payWebviewRef = useRef<any>(null)
  const payWebviewBoxRef = useRef<HTMLDivElement | null>(null)

  const r = useRecharge()

  // webview 加载完成后隐藏 loading 遮罩
  useEffect(() => {
    const el = payWebviewRef.current
    if (!el || !payUrl) return
    const onLoaded = () => setPayLoading(false)
    el.addEventListener('did-finish-load', onLoaded)
    el.addEventListener('did-fail-load', onLoaded)
    return () => {
      el.removeEventListener('did-finish-load', onLoaded)
      el.removeEventListener('did-fail-load', onLoaded)
    }
  }, [payUrl])

  // webview guest 视口不会自动跟随元素尺寸变化：容器尺寸稳定后把实际像素尺寸
  // 写回 webview 内联样式，强制 guest 按新视口重排，避免「上半有内容、下半空白」
  useEffect(() => {
    const box = payWebviewBoxRef.current
    const el = payWebviewRef.current
    if (!box || !el || !payUrl) return
    let w = 0
    let h = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const apply = () => {
      el.style.width = `${w}px`
      el.style.height = `${h}px`
    }
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (!rect) return
      w = Math.round(rect.width)
      h = Math.round(rect.height)
      if (timer) clearTimeout(timer)
      // 等弹窗高度动画/弹性布局稳定后再写尺寸，避免逐帧抖动
      timer = setTimeout(apply, 120)
    })
    ro.observe(box)
    return () => {
      ro.disconnect()
      if (timer) clearTimeout(timer)
    }
  }, [payUrl])

  // ---- 弹窗关闭 ----
  const handleClose = useCallback(() => {
    r.closeWxFlow()
    r.closePayCheck()
    setPayUrl(null)
    setOpen(false)
  }, [r])

  const afterClose = useCallback(() => {
    resolve({})
  }, [resolve])

  // ---- 确认充值 ----
  const handleConfirm = useCallback(async () => {
    const result = await r.submit()
    if (!result) return
    if (result.kind === 'wx') {
      await r.startWxFlow(result.orderNumMy)
    } else {
      if (result.kind === 'external' && result.payUrl) {
        setPayUrl(result.payUrl)
        setPayLoading(true)
      }
      setSubmitResult(result)
    }
  }, [r])

  // ---- 支付页导航（token plan 式工具条） ----
  const handlePayGoBack = useCallback(() => {
    const el = payWebviewRef.current
    if (el?.canGoBack?.()) el.goBack()
  }, [])

  const handlePayGoForward = useCallback(() => {
    const el = payWebviewRef.current
    if (el?.canGoForward?.()) el.goForward()
  }, [])

  /**
   * 刷新支付页。支付宝临时表单页刷新会重复提交下单表单，
   * 因此仅刷新当前已跳转到的页面（getURL），而非重新加载原始表单 URL。
   */
  const handlePayReload = useCallback(() => {
    const el = payWebviewRef.current
    if (!el) return
    const current = el.getURL?.()
    if (current && current !== payUrl) {
      el.src = current
    } else {
      el.reload()
    }
  }, [payUrl])

  const handlePayDevTools = useCallback(() => {
    payWebviewRef.current?.openDevTools?.()
  }, [])

  // ---- 券文案 ----
  const couponThresholdText = (item: VoucherDetail): string => {
    const vo = item.voucherVo
    if (!vo) return ''
    if (String(vo.useThresholdType) === '0') return t('recharge.coupon.no_threshold')
    return t('recharge.coupon.threshold', { threshold: vo.useThreshold, par: vo.parValue })
  }

  const couponDateText = (item: VoucherDetail): string => {
    const vo = item.voucherVo
    if (vo?.validateType === '1') {
      return t('recharge.coupon.range', {
        start: formatDate(vo.validateStartTime),
        end: formatDate(vo.validateEndTime)
      })
    }
    if (vo?.validateType === '2') {
      return t('recharge.coupon.after_receive', { start: formatDate(item.receiveTime) })
    }
    return t('recharge.coupon.permanent')
  }

  /** 渠道名称（用于无障碍标签与未定义品牌标识的渠道回退） */
  const payLogo: Record<PayType, string> = {
    wx: t('recharge.pay.wx'),
    zfb: t('recharge.pay.zfb'),
    sunrate: t('recharge.pay.sunrate'),
    paypal: t('recharge.pay.paypal')
  }

  /** 支付渠道品牌标识（复刻网站端 iconfont logo：W Pay / Z Pay / SUNRATE） */
  const renderPayLogo = (type: PayType) => {
    if (type === 'wx')
      return (
        <span className="logo">
          <span className="mark">W</span>
          <span className="pay">Pay</span>
        </span>
      )
    if (type === 'zfb')
      return (
        <span className="logo">
          <span className="mark">Z</span>
          <span className="pay">Pay</span>
        </span>
      )
    if (type === 'sunrate') return <span className="logo sunrate">SUNRATE</span>
    return <span className="logo">{payLogo[type]}</span>
  }

  // ---- 标题随视图切换 ----
  const title = r.wxFlow.visible
    ? t('recharge.wx.title')
    : submitResult
      ? submitResult.kind === 'direct'
        ? t('recharge.direct.title')
        : t('recharge.external.title')
      : t('recharge.title')

  // ================= 微信支付视图 =================
  const renderWxFlow = () => {
    const { wxFlow } = r
    if (wxFlow.paid) {
      return (
        <WxPayBox>
          <div className="paid">
            <div className="ok">✓</div>
            <h4>{t('recharge.wx.paid_title')}</h4>
            <div className="tip">{t('recharge.wx.paid_tip')}</div>
          </div>
        </WxPayBox>
      )
    }
    return (
      <WxPayBox>
        <div className="amount-box">
          <div>
            {t('recharge.wx.amount')}
            <span className="money">¥{wxFlow.amount || '0.00'}</span>
          </div>
          <div className="scan-tip">{t('recharge.wx.scan_tip')}</div>
        </div>
        <div className="pay-info">
          <div className={`qrcode-box${wxFlow.timeout ? 'expired' : ''}`}>
            {wxFlow.loading ? (
              <Spin
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              />
            ) : wxFlow.qrCode ? (
              <img src={wxFlow.qrCode} alt="qrcode" />
            ) : null}
          </div>
          <div className="right">
            {wxFlow.timeout ? (
              <div className="countdown">
                <span className="hl">{t('recharge.wx.expired')}</span>
              </div>
            ) : (
              <div className="countdown">
                <div>{t('recharge.wx.submit_ok')}</div>
                <div>
                  {t('recharge.wx.countdown_prefix')} <span className="hl">{wxFlow.countdownText}</span>{' '}
                  {t('recharge.wx.countdown_suffix')}
                </div>
              </div>
            )}
            <div className="item">
              {t('recharge.wx.order_no')}
              <b>{wxFlow.orderNumMy}</b>
            </div>
            {wxFlow.createTime ? (
              <div className="item">
                {t('recharge.wx.create_time')}
                <b>{wxFlow.createTime}</b>
              </div>
            ) : null}
          </div>
        </div>
      </WxPayBox>
    )
  }

  // ================= 支付结果视图（direct / external） =================
  const renderResult = () => {
    if (!submitResult) return null
    const isDirect = submitResult.kind === 'direct'
    // 应用内支付页：弹窗内嵌 webview 展示第三方支付页，同时轮询到账
    if (payUrl) {
      // 已确认到账：收起支付页，展示成功结果（余额已刷新）
      if (r.payCheck.paid) {
        return (
          <>
            <WxPayBox>
              <div className="paid">
                <div className="ok">✓</div>
                <h4>{t('recharge.wx.paid_title')}</h4>
                <div className="tip">{t('recharge.external.paid_tip')}</div>
              </div>
            </WxPayBox>
            <ResultBox>
              <div className="item">
                {t('recharge.external.order_no')}
                <b>{submitResult.orderNumMy}</b>
              </div>
            </ResultBox>
          </>
        )
      }
      return (
        <>
          <PayPagePanel>
            <PayToolbar>
              <Tooltip title={t('minapp.popup.goBack')} mouseEnterDelay={0.8} placement="bottom">
                <div className="btn" onClick={handlePayGoBack}>
                  <ArrowLeftOutlined />
                </div>
              </Tooltip>
              <Tooltip title={t('minapp.popup.goForward')} mouseEnterDelay={0.8} placement="bottom">
                <div className="btn" onClick={handlePayGoForward}>
                  <ArrowRightOutlined />
                </div>
              </Tooltip>
              <Tooltip title={t('minapp.popup.refresh')} mouseEnterDelay={0.8} placement="bottom">
                <div className="btn" onClick={handlePayReload}>
                  <ReloadOutlined />
                </div>
              </Tooltip>
              {isDev && (
                <Tooltip title={t('minapp.popup.devtools')} mouseEnterDelay={0.8} placement="bottom">
                  <div className="btn" onClick={handlePayDevTools}>
                    <CodeOutlined />
                  </div>
                </Tooltip>
              )}
            </PayToolbar>
            <PayWebviewBox ref={payWebviewBoxRef}>
              <webview ref={payWebviewRef} src={payUrl} allowpopups={'true' as any} />
              {payLoading ? (
                <div className="loading-mask">
                  <Spin />
                </div>
              ) : null}
            </PayWebviewBox>
          </PayPagePanel>
          <PayStatusBox className={r.payCheck.polling ? '' : 'idle'}>
            <span className="icon">{r.payCheck.polling ? <Spin size="small" /> : '!'}</span>
            <span className="text">
              {r.payCheck.polling ? t('recharge.external.checking') : t('recharge.external.check_timeout')}
            </span>
          </PayStatusBox>
          <ResultBox style={{ marginTop: 12 }}>
            <div className="item">
              {t('recharge.external.order_no')}
              <b>{submitResult.orderNumMy}</b>
            </div>
          </ResultBox>
        </>
      )
    }
    return (
      <ResultBox>
        <div className="tip">{isDirect ? t('recharge.direct.content') : t('recharge.external.tip')}</div>
        <div className="item">
          {isDirect ? t('recharge.direct.order_no') : t('recharge.external.order_no')}
          <b>{submitResult.orderNumMy}</b>
        </div>
      </ResultBox>
    )
  }

  // ================= 充值表单视图 =================
  const renderForm = () => (
    <>
      <Row>
        <div className="label">{t('recharge.label.amount')}</div>
        <div className="body">
          <CoinList>
            {r.coinList.map((item, index) => (
              <CoinItem key={index} $checked={r.coinAct === index} onClick={() => r.chooseCoin(item, index)}>
                <span className="cicon">A</span>
                <span className="num">
                  {item.configMoney} {t('recharge.coin_unit')}
                </span>
              </CoinItem>
            ))}
          </CoinList>
        </div>
      </Row>

      {r.customizeFlag === 'Y' ? (
        <Row>
          <div className="label">{t('recharge.label.custom')}</div>
          <div className="body">
            <CustomBox>
              <input
                value={r.customCount}
                placeholder={t('recharge.custom_placeholder')}
                onChange={(e) => r.onCustomChange(e.target.value)}
              />
              <span className="suffix">{t('recharge.custom_suffix')}</span>
            </CustomBox>
          </div>
        </Row>
      ) : null}

      <Divider />

      {r.couponList.length > 0 ? (
        <Row style={{ marginBottom: 16 }}>
          <div className="label plain">{t('recharge.label.coupon')}</div>
          <div className="body">
            <CouponHead>
              <span className="tip">{t('recharge.coupon.tip')}</span>
              {r.couponList.length > 4 ? (
                <span className="link" onClick={r.toggleExpand}>
                  {r.showExpand ? t('recharge.coupon.collapse') : t('recharge.coupon.expand')}
                </span>
              ) : null}
            </CouponHead>
            <CouponList>
              {r.visibleCoupons.map((item, index) => (
                <CouponItem
                  key={item.id ?? index}
                  $checked={r.couponAct.includes(index)}
                  onClick={() => r.toggleCoupon(item, index)}>
                  <div className="left">
                    <div className="cash">{item.voucherVo?.parValue ?? item.parValue}</div>
                    <div className="thr">{couponThresholdText(item)}</div>
                  </div>
                  <div className="right">
                    <div className="code">
                      {t('recharge.coupon.code_prefix')}
                      {item.voucherCode}
                    </div>
                    <div className="date">{couponDateText(item)}</div>
                  </div>
                </CouponItem>
              ))}
            </CouponList>
          </div>
        </Row>
      ) : null}

      {r.showPayment ? (
        <Row style={{ marginBottom: 8 }}>
          <div className="label plain">{t('recharge.label.pay')}</div>
          <div className="body">
            <PayList>
              {(['wx', 'zfb', 'sunrate'] as PayType[]).map(
                (type) =>
                  r.showPayType(type) && (
                    <PayItem
                      key={type}
                      $checked={r.payType === type}
                      onClick={() => r.choosePay(type)}
                      aria-label={payLogo[type]}>
                      <div className="inner">{renderPayLogo(type)}</div>
                    </PayItem>
                  )
              )}
            </PayList>
          </div>
        </Row>
      ) : null}
    </>
  )

  // ================= 底部结算条（仅表单视图） =================
  const footer =
    !r.wxFlow.visible && !submitResult ? (
      <Footer>
        <div>
          <div className="line">
            {t('recharge.footer.gold')}
            <b>{r.hzGold || 0}</b>
          </div>
          <div className="line">
            {t('recharge.footer.total')}
            <span className="money">¥{r.totalAmount.toFixed(2)}</span>{' '}
            {r.showSunrateFeeTip ? <span className="fee-tip">{t('recharge.footer.fee_tip')}</span> : null}
          </div>
        </div>
        <ConfirmButton disabled={r.isConfirmDisabled || r.submitting} onClick={() => void handleConfirm()}>
          {t('recharge.footer.confirm')}
          <small>{t('recharge.footer.confirm_sub')}</small>
        </ConfirmButton>
      </Footer>
    ) : null

  // 结果视图 / 微信支付视图底部按钮：订单已提交，完成/关闭均直接关闭弹窗
  const renderSecondaryFooter = () => {
    // 微信支付视图
    if (r.wxFlow.visible) {
      return (
        <Footer style={{ justifyContent: 'flex-end', gap: 12 }}>
          {!r.wxFlow.paid && !r.wxFlow.timeout ? (
            <Button onClick={() => void r.manualCheckWx()}>{t('recharge.wx.manual_check')}</Button>
          ) : null}
          <Button type="primary" onClick={handleClose}>
            {t('recharge.wx.close')}
          </Button>
        </Footer>
      )
    }
    if (!submitResult) return null
    // 全额券抵扣（direct）
    if (submitResult.kind === 'direct') {
      return (
        <Footer style={{ justifyContent: 'flex-end' }}>
          <Button type="primary" onClick={handleClose}>
            {t('recharge.direct.confirm')}
          </Button>
        </Footer>
      )
    }
    // 外部支付（zfb / paypal / sunrate；支付页在弹窗内嵌 webview 中打开）
    return (
      <Footer style={{ justifyContent: 'flex-end', gap: 12 }}>
        {payUrl && !r.payCheck.paid ? (
          <Button onClick={() => void r.manualCheckPay()}>{t('recharge.external.manual_check')}</Button>
        ) : null}
        <Button
          type="primary"
          onClick={() => {
            // 未到账也直接关闭：余额已刷新，不再回到表单
            r.refreshBalance()
            handleClose()
          }}>
          {r.payCheck.paid ? t('recharge.external.done') : t('recharge.external.close')}
        </Button>
      </Footer>
    )
  }

  return (
    <StyledRechargeModal
      title={title}
      open={open}
      width="clamp(640px, 88vw, 900px)"
      centered
      maskClosable={false}
      onCancel={handleClose}
      afterClose={afterClose}
      footer={footer ?? renderSecondaryFooter()}>
      {r.initLoading ? (
        <Spin style={{ width: '100%', padding: '60px 0' }} />
      ) : r.wxFlow.visible ? (
        renderWxFlow()
      ) : submitResult ? (
        renderResult()
      ) : (
        renderForm()
      )}
    </StyledRechargeModal>
  )
}

const TopViewKey = 'RechargePopup'

export default class RechargePopup {
  static hide() {
    TopView.hide(TopViewKey)
  }

  static show() {
    return new Promise<any>((resolve) => {
      TopView.show(
        <PopupContainer
          resolve={(v) => {
            resolve(v)
            TopView.hide(TopViewKey)
          }}
        />,
        TopViewKey
      )
    })
  }
}
