import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  CloseOutlined,
  CodeOutlined,
  ExclamationCircleOutlined,
  InfoCircleOutlined,
  ReloadOutlined,
  WarningOutlined
} from '@ant-design/icons'
import { TopView } from '@renderer/components/TopView'
import { isDev } from '@renderer/config/constant'
import type { MemberPayType, MemberSubmitResult } from '@renderer/hooks/useMembership'
import { planMonthlyPrice, shouldShowPlanTag, useMembership } from '@renderer/hooks/useMembership'
import { useAppSelector } from '@renderer/store'
import { selectUserInfo } from '@renderer/store/user'
import { Checkbox, Spin, Tooltip } from 'antd'
import dayjs from 'dayjs'
import type { FC } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'

import { DisclaimerReader } from './DisclaimerReader'
import {
  ActionButton,
  BenefitCol,
  ConfirmButton,
  EmptyText,
  FooterBar,
  GoldTitle,
  InfoBar,
  MainBox,
  MembershipBody,
  ModelItem,
  ModelList,
  NoticeSheet,
  PayActions,
  PayHint,
  PayItem,
  PayPagePanel,
  PayRow,
  PayStatusBox,
  PayToolbar,
  PayViewBox,
  PayWebviewBox,
  PlanCard,
  PlanCards,
  PlanCol,
  PlanMenu,
  ResultBox,
  StyledMembershipModal,
  WxPayBox
} from './styles'

interface Props {
  resolve: (value: any) => void
}

/** 会员到期日格式化（YYYY-MM-DD，与网站端 formattedDate 一致） */
const formatMemberDate = (value?: string): string => {
  if (!value) return ''
  const d = dayjs(value)
  return d.isValid() ? d.format('YYYY-MM-DD') : String(value)
}

export const PopupContainer: FC<Props> = ({ resolve }) => {
  const { t } = useTranslation()
  const userInfo: any = useAppSelector(selectUserInfo)
  const [open, setOpen] = useState(true)
  const [submitResult, setSubmitResult] = useState<MemberSubmitResult | null>(null)
  // 应用内支付页（zfb 临时表单 / sunrate 收银台 URL），非空时弹窗内嵌 webview 展示
  const [payUrl, setPayUrl] = useState<string | null>(null)
  const [payLoading, setPayLoading] = useState(false)
  const payWebviewRef = useRef<any>(null)
  const payWebviewBoxRef = useRef<HTMLDivElement | null>(null)
  // 免责声明应用内阅读浮层（V4 方案）开关
  const [disclaimerOpen, setDisclaimerOpen] = useState(false)
  // 《温馨提示》（购买须知）全文抽屉：由支付行弱提示打开
  const [noticeOpen, setNoticeOpen] = useState(false)

  const m = useMembership()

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
    m.closeWxFlow()
    m.closePayCheck()
    setPayUrl(null)
    setNoticeOpen(false)
    setOpen(false)
  }, [m])

  const afterClose = useCallback(() => {
    resolve({})
  }, [resolve])

  // ---- 确认充值 ----
  const handleConfirm = useCallback(async () => {
    const result = await m.submit()
    if (!result) return
    if (result.kind === 'wx') {
      await m.startWxFlow(result.orderNum)
    } else {
      if (result.payUrl) {
        setPayUrl(result.payUrl)
        setPayLoading(true)
      }
      setSubmitResult(result)
    }
  }, [m])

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

  // ---- 免责声明浮层：同意回写勾选态，关闭不改变勾选 ----
  const handleDisclaimerAgree = useCallback(() => {
    setDisclaimerOpen(false)
    m.toggleAgreement(true)
  }, [m])

  const handleDisclaimerClose = useCallback(() => {
    setDisclaimerOpen(false)
  }, [])

  /** 支付渠道品牌标识（复刻网站端 iconfont logo：W Pay / Z Pay / SUNRATE） */
  const renderPayLogo = (type: MemberPayType) => {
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
    return <span className="logo sunrate">SUNRATE</span>
  }

  const payLabel: Record<MemberPayType, string> = {
    wx: t('membership.pay.wx'),
    zfb: t('membership.pay.zfb'),
    sunrate: t('membership.pay.sunrate')
  }

  // ================= 顶部用户信息条 =================
  const renderInfoBar = () => {
    const status = String(m.memberStatus)
    const dateText = formatMemberDate(m.memberDate)
    return (
      <InfoBar>
        <div className="avatar">
          {userInfo?.avatarUrl ? (
            <img src={userInfo.avatarUrl} alt="avatar" />
          ) : (
            <span>{String(userInfo?.nickName ?? '').slice(0, 1)}</span>
          )}
        </div>
        <div>
          <div className="name">
            {userInfo?.nickName}
            <span className="num">({userInfo?.phonenumber || userInfo?.email})</span>
          </div>
          <div className="tip">
            {status === '1' ? (
              <Trans
                i18nKey="membership.info.active"
                values={{ date: dateText }}
                components={{ date: <span className="date ok" /> }}
              />
            ) : status === '3' ? (
              <Trans
                i18nKey="membership.info.expired"
                values={{ date: dateText }}
                components={{ date: <span className="date end" /> }}
              />
            ) : (
              t('membership.info.none')
            )}
          </div>
        </div>
      </InfoBar>
    )
  }

  // ================= 左栏：会员权益 =================
  const renderBenefit = () => (
    <BenefitCol>
      <GoldTitle>{t('membership.benefit.title')}</GoldTitle>
      <div className="sub">{t('membership.benefit.sub')}</div>
      <div className="sub2">{t('membership.benefit.models_title')}</div>
      <ModelList>
        {m.modelList.length === 0 ? (
          <EmptyText>{t('membership.benefit.empty')}</EmptyText>
        ) : (
          m.modelList.map((model, index) => (
            <ModelItem key={`${model.modelName}-${index}`}>
              <span className="tick">✓</span>
              <span className="nm" title={model.modelName}>
                {model.modelName}
              </span>
              {String(model.freeFlag) === '1' ? <span className="free">{t('membership.benefit.free')}</span> : null}
            </ModelItem>
          ))
        )}
      </ModelList>
    </BenefitCol>
  )

  // ================= 右栏：会员套餐 =================
  const renderPlan = () => (
    <PlanCol>
      <PlanMenu>
        <GoldTitle>{t('membership.plan.title')}</GoldTitle>
        {m.planList.length === 0 ? (
          <EmptyText>{t('membership.plan.empty')}</EmptyText>
        ) : (
          <PlanCards>
            {m.planList.map((item, index) => {
              const monthly = planMonthlyPrice(item.currentPrice, item.month)
              const showTag = shouldShowPlanTag(item.memberType) && monthly !== null
              return (
                <PlanCard
                  key={item.id ?? index}
                  $checked={m.planAct === index}
                  onClick={() => m.choosePlan(item, index)}>
                  {showTag ? <div className="tag">{t('membership.plan.tag', { price: monthly })}</div> : null}
                  <div className="nm">{item.memberName}</div>
                  <div className="price">
                    ￥<b>{item.currentPrice}</b>
                  </div>
                  <del>￥{item.originalPrice}</del>
                </PlanCard>
              )
            })}
          </PlanCards>
        )}

        {m.showPayment ? (
          <PayRow>
            <span className="lb">{t('membership.pay.label')}</span>
            {(['wx', 'zfb', 'sunrate'] as MemberPayType[]).map(
              (type) =>
                m.showPayType(type) && (
                  <PayItem
                    key={type}
                    $checked={m.payType === type}
                    onClick={() => m.choosePay(type)}
                    aria-label={payLabel[type]}>
                    <div className="inner">{renderPayLogo(type)}</div>
                  </PayItem>
                )
            )}
            <PayHint>
              <WarningOutlined />
              {t('membership.tip.hint')}
              <span className="link" onClick={() => setNoticeOpen(true)}>
                {t('membership.tip.notice_title')}
              </span>
            </PayHint>
          </PayRow>
        ) : null}
      </PlanMenu>

      <FooterBar>
        <div className="cash">
          {t('membership.footer.total')}
          {Number(m.hzRmb) > 0 ? (
            <>
              ￥<b>{m.totalAmount.toFixed(2)}</b>
              {m.showSunrateFeeTip ? <span className="fee">{t('membership.footer.fee_tip')}</span> : null}
            </>
          ) : null}
        </div>
        <div className="r">
          <label className="agree">
            <Checkbox checked={m.checkAgreement} onChange={(e) => m.toggleAgreement(e.target.checked)} />
            <span>
              {t('membership.footer.agree')}
              <span
                className="link"
                onClick={(e) => {
                  // 阻止 label 默认转发点击导致勾选态被切换
                  e.preventDefault()
                  e.stopPropagation()
                  setDisclaimerOpen(true)
                }}>
                {t('membership.footer.agreement')}
              </span>
            </span>
          </label>
          <ConfirmButton disabled={m.isConfirmDisabled || m.submitting} onClick={() => void handleConfirm()}>
            {t('membership.footer.confirm')}
            <small>{t('membership.footer.confirm_sub')}</small>
          </ConfirmButton>
        </div>
      </FooterBar>
    </PlanCol>
  )

  // ================= 《温馨提示》全文抽屉：保留 4 条原文 =================
  const renderNoticeSheet = () => {
    if (!noticeOpen) return null
    return (
      <NoticeSheet onClick={() => setNoticeOpen(false)}>
        <div className="box" onClick={(e) => e.stopPropagation()}>
          <h5>
            <WarningOutlined />
            {t('membership.tip.title')}
            <button
              type="button"
              className="x"
              onClick={() => setNoticeOpen(false)}
              aria-label={t('membership.tip.notice_close')}>
              <CloseOutlined />
            </button>
          </h5>
          <div className="row">
            <InfoCircleOutlined />
            <span>
              <Trans
                i18nKey="membership.tip.item1"
                components={{
                  refresh: <span className="link" onClick={() => void m.refreshMemberStatus()} />
                }}
              />
            </span>
          </div>
          <div className="row warn">
            <ExclamationCircleOutlined />
            <span>{t('membership.tip.item2')}</span>
          </div>
          <div className="row">
            <InfoCircleOutlined />
            <span>{t('membership.tip.item3')}</span>
          </div>
          <div className="row">
            <InfoCircleOutlined />
            <span>{t('membership.tip.item4')}</span>
          </div>
        </div>
      </NoticeSheet>
    )
  }

  // ================= 表单视图 =================
  const renderForm = () => (
    <MainBox>
      {renderBenefit()}
      {renderPlan()}
    </MainBox>
  )

  // ================= 微信扫码支付视图 =================
  const renderWxFlow = () => {
    const { wxFlow } = m
    if (wxFlow.paid) {
      return (
        <PayViewBox>
          <WxPayBox>
            <div className="paid">
              <div className="ok">✓</div>
              <h4>{t('membership.wx.paid_title')}</h4>
              <div className="tip">{t('membership.wx.paid_tip')}</div>
            </div>
          </WxPayBox>
          <PayActions>
            <ActionButton $primary onClick={handleClose}>
              {t('membership.wx.close')}
            </ActionButton>
          </PayActions>
        </PayViewBox>
      )
    }
    return (
      <PayViewBox>
        <WxPayBox>
          <div className="amount-box">
            <div>
              {t('membership.wx.amount')}
              <span className="money">¥{wxFlow.amount || '0.00'}</span>
            </div>
            <div className="scan-tip">{t('membership.wx.scan_tip')}</div>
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
                  <span className="hl">{t('membership.wx.expired')}</span>
                </div>
              ) : (
                <div className="countdown">
                  <div>{t('membership.wx.submit_ok')}</div>
                  <div>
                    {t('membership.wx.countdown_prefix')} <span className="hl">{wxFlow.countdownText}</span>{' '}
                    {t('membership.wx.countdown_suffix')}
                  </div>
                </div>
              )}
              <div className="item">
                {t('membership.wx.order_no')}
                <b>{wxFlow.orderNum}</b>
              </div>
              {wxFlow.createTime ? (
                <div className="item">
                  {t('membership.wx.create_time')}
                  <b>{wxFlow.createTime}</b>
                </div>
              ) : null}
            </div>
          </div>
        </WxPayBox>
        <PayActions>
          {!wxFlow.timeout ? (
            <ActionButton onClick={() => void m.manualCheckWx()}>{t('membership.wx.manual_check')}</ActionButton>
          ) : null}
          <ActionButton $primary onClick={handleClose}>
            {t('membership.wx.close')}
          </ActionButton>
        </PayActions>
      </PayViewBox>
    )
  }

  // ================= 应用内支付页视图（zfb / sunrate） =================
  const renderPayView = () => {
    if (!submitResult) return null
    if (m.payCheck.paid) {
      return (
        <PayViewBox>
          <WxPayBox>
            <div className="paid">
              <div className="ok">✓</div>
              <h4>{t('membership.wx.paid_title')}</h4>
              <div className="tip">{t('membership.external.paid_tip')}</div>
            </div>
          </WxPayBox>
          <ResultBox>
            <div className="item">
              {t('membership.external.order_no')}
              <b>{submitResult.orderNum}</b>
            </div>
          </ResultBox>
          <PayActions>
            <ActionButton $primary onClick={handleClose}>
              {t('membership.external.done')}
            </ActionButton>
          </PayActions>
        </PayViewBox>
      )
    }
    return (
      <PayViewBox>
        {payUrl ? (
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
        ) : (
          <ResultBox>
            <div className="tip">{t('membership.external.tip')}</div>
          </ResultBox>
        )}
        <PayStatusBox className={m.payCheck.polling ? '' : 'idle'}>
          <span className="icon">{m.payCheck.polling ? <Spin size="small" /> : '!'}</span>
          <span className="text">
            {m.payCheck.polling ? t('membership.external.checking') : t('membership.external.check_timeout')}
          </span>
        </PayStatusBox>
        <ResultBox>
          <div className="item">
            {t('membership.external.order_no')}
            <b>{submitResult.orderNum}</b>
          </div>
        </ResultBox>
        <PayActions>
          {payUrl ? (
            <ActionButton onClick={() => void m.manualCheckPay()}>{t('membership.external.manual_check')}</ActionButton>
          ) : null}
        </PayActions>
      </PayViewBox>
    )
  }

  return (
    <StyledMembershipModal
      open={open}
      width="clamp(720px, 92vw, 1120px)"
      centered
      maskClosable={false}
      closable
      title={null}
      footer={null}
      onCancel={handleClose}
      afterClose={afterClose}>
      <MembershipBody>
        {m.initLoading ? (
          <Spin style={{ width: '100%', padding: '80px 0' }} />
        ) : (
          <>
            {renderInfoBar()}
            {m.wxFlow.visible ? renderWxFlow() : submitResult ? renderPayView() : renderForm()}
            {renderNoticeSheet()}
          </>
        )}
      </MembershipBody>
      <DisclaimerReader open={disclaimerOpen} onAgree={handleDisclaimerAgree} onClose={handleDisclaimerClose} />
    </StyledMembershipModal>
  )
}

const TopViewKey = 'MembershipPopup'

export default class MembershipPopup {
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
