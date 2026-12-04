import { loggerService } from '@logger'
import { getAppAgreementApi } from '@renderer/api/balance'
import DOMPurify from 'dompurify'
import type { FC } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import {
  DisclaimerAgreeButton,
  DisclaimerBody,
  DisclaimerCard,
  DisclaimerFooter,
  DisclaimerHeader,
  DisclaimerOverlay,
  DisclaimerState
} from './styles'

const logger = loggerService.withContext('DisclaimerReader')

/** 免责声明 appKey（与网站端 config.agreements[4].code 一致） */
export const DISCLAIMER_APP_KEY = 'agreenment_disclaimer'

/** 会话内缓存：同一 appKey 只请求一次 */
const contentCache = new Map<string, string>()

/** 仅供单测重置会话缓存，生产代码路径不调用 */
export const __clearDisclaimerCache = (): void => {
  contentCache.clear()
}

/**
 * 服务端富文本净化白名单：仅保留协议排版所需的文本类标签。
 * 与 utils/export.ts 的 sanitize 思路一致，但更收紧（不含 code/pre/表格等）。
 */
const SANITIZE_OPTIONS = {
  ALLOWED_TAGS: [
    'p',
    'div',
    'span',
    'br',
    'strong',
    'b',
    'em',
    'i',
    'u',
    's',
    'del',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'blockquote',
    'ul',
    'ol',
    'li',
    'a'
  ],
  ALLOWED_ATTR: ['href', 'target', 'rel']
}

interface Props {
  open: boolean
  /** 点击「我已阅读并同意」：关闭浮层并由调用方回写勾选态 */
  onAgree: () => void
  /** 关闭浮层（不改变勾选态） */
  onClose: () => void
}

type LoadState = 'loading' | 'error' | 'ready'

/**
 * 免责声明沉浸阅读浮层（V4 方案）
 * 全屏毛玻璃遮罩 + 纸张质感阅读卡；内容来自 GET /base/agreementManage/getAppAgreement，
 * 经 DOMPurify 净化后渲染；富文本内链接点击拦截走系统浏览器；无「在浏览器打开」按钮。
 */
export const DisclaimerReader: FC<Props> = ({ open, onAgree, onClose }) => {
  const { t } = useTranslation()
  const [state, setState] = useState<LoadState>('loading')
  const [html, setHtml] = useState('')
  const bodyRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    setState('loading')
    const cached = contentCache.get(DISCLAIMER_APP_KEY)
    if (cached) {
      setHtml(cached)
      setState('ready')
      return
    }
    try {
      const res: any = await getAppAgreementApi(DISCLAIMER_APP_KEY)
      const content = typeof res?.data === 'string' ? res.data : ''
      if (res?.code === 200 && content) {
        const safe = DOMPurify.sanitize(content, SANITIZE_OPTIONS)
        contentCache.set(DISCLAIMER_APP_KEY, safe)
        setHtml(safe)
        setState('ready')
      } else {
        logger.warn('getAppAgreement invalid response', { code: res?.code })
        setState('error')
      }
    } catch (error) {
      logger.error('getAppAgreement failed', error as Error)
      setState('error')
    }
  }, [])

  useEffect(() => {
    if (open) void load()
  }, [open, load])

  // 打开时重置滚动位置
  useEffect(() => {
    if (open && bodyRef.current) bodyRef.current.scrollTop = 0
  }, [open, state])

  // Esc 关闭
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  /** 富文本内链接拦截：禁止容器内导航，http(s) 链接走系统浏览器 */
  const handleContentClick = useCallback((e: React.MouseEvent) => {
    const anchor = (e.target as HTMLElement).closest('a')
    if (!anchor) return
    e.preventDefault()
    e.stopPropagation()
    const href = anchor.getAttribute('href')
    if (href && /^https?:\/\//i.test(href)) {
      void window.api.shell.openExternal(href)
    }
  }, [])

  if (!open) return null

  return createPortal(
    <DisclaimerOverlay
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}>
      <DisclaimerCard role="dialog" aria-modal="true" aria-label={t('membership.disclaimer.title')}>
        <DisclaimerHeader>
          <div className="kicker">{t('membership.disclaimer.kicker')}</div>
          <h2>{t('membership.disclaimer.title')}</h2>
          <div className="rule" />
          <button type="button" className="x" onClick={onClose} title={t('common.close')}>
            ×
          </button>
        </DisclaimerHeader>
        <DisclaimerBody ref={bodyRef} onClick={handleContentClick}>
          {state === 'loading' ? (
            <DisclaimerState>
              <div className="spin" />
              <span>{t('membership.disclaimer.loading')}</span>
            </DisclaimerState>
          ) : state === 'error' ? (
            <DisclaimerState>
              <span className="warn">⚠</span>
              <span>{t('membership.disclaimer.error')}</span>
              <button type="button" className="retry" onClick={() => void load()}>
                {t('membership.disclaimer.retry')}
              </button>
            </DisclaimerState>
          ) : (
            <div className="ql-editor" dangerouslySetInnerHTML={{ __html: html }} />
          )}
        </DisclaimerBody>
        <DisclaimerFooter>
          <span className="step">{t('membership.disclaimer.step')}</span>
          <span className="sp" />
          <DisclaimerAgreeButton onClick={onAgree} disabled={state !== 'ready'}>
            {t('membership.disclaimer.agree')}
          </DisclaimerAgreeButton>
        </DisclaimerFooter>
      </DisclaimerCard>
    </DisclaimerOverlay>,
    document.body
  )
}

export default DisclaimerReader
