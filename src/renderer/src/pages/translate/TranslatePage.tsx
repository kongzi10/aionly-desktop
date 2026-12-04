import { PlusOutlined, SendOutlined, SwapOutlined, WarningFilled } from '@ant-design/icons'
import { loggerService } from '@logger'
import { Navbar, NavbarCenter } from '@renderer/components/app/Navbar'
import { CopyIcon } from '@renderer/components/Icons'
import LanguageSelect from '@renderer/components/LanguageSelect'
import ModelSelectButton from '@renderer/components/ModelSelectButton'
import { isEmbeddingModel, isRerankModel, isTextToImageModel } from '@renderer/config/models'
import { LanguagesEnum, UNKNOWN } from '@renderer/config/translate'
import { useCodeStyle } from '@renderer/context/CodeStyleProvider'
import db from '@renderer/databases'
import { useFetchAndSetupModels } from '@renderer/hooks/useAiOnlyModels'
import { useDefaultModel } from '@renderer/hooks/useAssistant'
import { useDrag } from '@renderer/hooks/useDrag'
import { useFiles } from '@renderer/hooks/useFiles'
import { useOcr } from '@renderer/hooks/useOcr'
import { useProvider } from '@renderer/hooks/useProvider'
import { useTemporaryValue } from '@renderer/hooks/useTemporaryValue'
import { useTimer } from '@renderer/hooks/useTimer'
import useTranslate from '@renderer/hooks/useTranslate'
import AiOnlyAddModelPopup from '@renderer/pages/settings/ProviderSettings/AiOnlyModel/add/AddModelPopup'
import { estimateTextTokens } from '@renderer/services/TokenService'
import { saveTranslateHistory, translateText } from '@renderer/services/TranslateService'
import { useAppDispatch, useAppSelector } from '@renderer/store'
import { setTranslateAbortKey, setTranslating as setTranslatingAction } from '@renderer/store/runtime'
import { setTranslatedContent as setTranslatedContentAction, setTranslateInput } from '@renderer/store/translate'
import { selectAiOnlyModels } from '@renderer/store/user'
import type { FileMetadata, SupportedOcrFile } from '@renderer/types'
import {
  type AutoDetectionMethod,
  isSupportedOcrFile,
  type Model,
  type TranslateHistory,
  type TranslateLanguage
} from '@renderer/types'
import { getFileExtension, isTextFile, runAsyncFunction, uuid } from '@renderer/utils'
import { abortCompletion } from '@renderer/utils/abortController'
import { formatErrorMessageWithPrefix, isAbortError } from '@renderer/utils/error'
import { getFilesFromDropEvent, getTextFromDropEvent } from '@renderer/utils/input'
import {
  createInputScrollHandler,
  createOutputScrollHandler,
  detectLanguage,
  determineTargetLanguage
} from '@renderer/utils/translate'
import { documentExts } from '@shared/config/constant'
import { imageExts, MB, textExts } from '@shared/config/constant'
import { Button, Flex, Popover, Tooltip } from 'antd'
import type { TextAreaRef } from 'antd/es/input/TextArea'
import TextArea from 'antd/es/input/TextArea'
import { isEmpty, throttle } from 'lodash'
import { Check, FolderClock, Settings2, UploadIcon, X } from 'lucide-react'
import type { FC } from 'react'
import React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSelector } from 'react-redux'
import styled, { css } from 'styled-components'

import TranslateHistoryList from './TranslateHistory'
import TranslateSettings from './TranslateSettings'

const logger = loggerService.withContext('TranslatePage')

// cache variables
let _sourceLanguage: TranslateLanguage | 'auto' = 'auto'
let _targetLanguage = LanguagesEnum.enUS

const ClearIcon = <X size={16} />

const TranslatePage: FC = () => {
  // hooks
  const { t } = useTranslation()
  const { translateModel, setTranslateModel } = useDefaultModel()
  const { prompt, getLanguageByLangcode, settings } = useTranslate()
  const { autoCopy } = settings
  const { shikiMarkdownIt } = useCodeStyle()
  const { onSelectFile, selecting, clearFiles } = useFiles({ extensions: [...imageExts, ...textExts, ...documentExts] })
  const { ocr } = useOcr()
  const { setTimeoutTimer } = useTimer()

  // states
  // const [text, setText] = useState(_text)
  const [renderedMarkdown, setRenderedMarkdown] = useState<string>('')
  const [copied, setCopied] = useTemporaryValue(false, 2000)
  const [historyDrawerVisible, setHistoryDrawerVisible] = useState(false)
  const [isScrollSyncEnabled, setIsScrollSyncEnabled] = useState(false)
  const [isBidirectional, setIsBidirectional] = useState(false)
  const [enableMarkdown, setEnableMarkdown] = useState(false)
  const [bidirectionalPair, setBidirectionalPair] = useState<[TranslateLanguage, TranslateLanguage]>([
    LanguagesEnum.enUS,
    LanguagesEnum.zhCN
  ])
  const [settingsVisible, setSettingsVisible] = useState(false)
  const [detectedLanguage, setDetectedLanguage] = useState<TranslateLanguage | null>(null)
  const [sourceLanguage, setSourceLanguage] = useState<TranslateLanguage | 'auto'>(_sourceLanguage)
  const [targetLanguage, setTargetLanguage] = useState<TranslateLanguage>(_targetLanguage)
  const [autoDetectionMethod, setAutoDetectionMethod] = useState<AutoDetectionMethod>('franc')
  const [isProcessing, setIsProcessing] = useState(false)

  // redux states
  const text = useAppSelector((state) => state.translate.translateInput)
  const translatedContent = useAppSelector((state) => state.translate.translatedContent)
  const translating = useAppSelector((state) => state.runtime.translating)
  const abortKey = useAppSelector((state) => state.runtime.translateAbortKey)

  // ref
  const contentContainerRef = useRef<HTMLDivElement>(null)
  const textAreaRef = useRef<TextAreaRef>(null)
  const outputTextRef = useRef<HTMLDivElement>(null)
  const isProgrammaticScroll = useRef(false)

  const { provider } = useProvider('aionly')

  const dispatch = useAppDispatch()

  _sourceLanguage = sourceLanguage
  _targetLanguage = targetLanguage

  // 获取用户预存的 aiOnly 模型列表（前10条）
  const aiOnlyModels = useSelector(selectAiOnlyModels)
  const setupModels = useFetchAndSetupModels()

  // 开通模型
  const handleOpenModel = async () => {
    const result = await AiOnlyAddModelPopup.show({ provider })
    if (result.success) {
      await setupModels(10)
    }
  }

  // 控制翻译模型切换
  const handleModelChange = (model: Model) => {
    setTranslateModel(model)
    void db.settings.put({ id: 'translate:model', value: model.id })
  }

  // 控制翻译状态
  const setText = useCallback(
    (input: string) => {
      dispatch(setTranslateInput(input))
    },
    [dispatch]
  )

  const setTranslatedContent = useCallback(
    (content: string) => {
      dispatch(setTranslatedContentAction(content))
    },
    [dispatch]
  )

  const setTranslating = useCallback(
    (translating: boolean) => {
      dispatch(setTranslatingAction(translating))
    },
    [dispatch]
  )

  // 控制复制行为
  const copy = useCallback(
    async (text: string) => {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    },
    [setCopied]
  )

  const onCopy = useCallback(async () => {
    try {
      await copy(translatedContent)
    } catch (error) {
      logger.error('Failed to copy text to clipboard:', error as Error)
      window.toast.error(t('common.copy_failed'))
    }
  }, [copy, t, translatedContent])

  /**
   * 翻译文本并保存历史记录，包含完整的异常处理，不会抛出异常
   * @param text - 需要翻译的文本
   * @param actualSourceLanguage - 源语言
   * @param actualTargetLanguage - 目标语言
   */
  const translate = useCallback(
    async (
      text: string,
      actualSourceLanguage: TranslateLanguage,
      actualTargetLanguage: TranslateLanguage
    ): Promise<void> => {
      try {
        if (translating) {
          return
        }

        let translated: string
        const abortKey = uuid()
        dispatch(setTranslateAbortKey(abortKey))

        try {
          translated = await translateText(text, actualTargetLanguage, throttle(setTranslatedContent, 100), abortKey)
        } catch (e) {
          if (isAbortError(e)) {
            window.toast.info(t('translate.info.aborted'))
          } else {
            logger.error('Failed to translate text', e as Error)
            window.toast.error(formatErrorMessageWithPrefix(e, t('translate.error.failed')))
          }
          setTranslating(false)
          return
        }

        window.toast.success(t('translate.complete'))
        if (autoCopy) {
          setTimeoutTimer(
            'auto-copy',
            async () => {
              await copy(translated)
            },
            100
          )
        }

        try {
          await saveTranslateHistory(text, translated, actualSourceLanguage.langCode, actualTargetLanguage.langCode)
        } catch (e) {
          logger.error('Failed to save translate history', e as Error)
          window.toast.error(formatErrorMessageWithPrefix(e, t('translate.history.error.save')))
        }
      } catch (e) {
        logger.error('Failed to translate', e as Error)
        window.toast.error(formatErrorMessageWithPrefix(e, t('translate.error.unknown')))
      }
    },
    [autoCopy, copy, dispatch, setTimeoutTimer, setTranslatedContent, setTranslating, t, translating]
  )

  // 控制翻译按钮是否可用
  const couldTranslate = useMemo(() => {
    return !(
      !text.trim() ||
      (sourceLanguage !== 'auto' && sourceLanguage.langCode === UNKNOWN.langCode) ||
      targetLanguage.langCode === UNKNOWN.langCode ||
      (isBidirectional &&
        (bidirectionalPair[0].langCode === UNKNOWN.langCode || bidirectionalPair[1].langCode === UNKNOWN.langCode)) ||
      isProcessing
    )
  }, [bidirectionalPair, isBidirectional, isProcessing, sourceLanguage, targetLanguage.langCode, text])

  // 控制翻译按钮，翻译前进行校验
  const onTranslate = useCallback(async () => {
    if (!couldTranslate) return
    if (!text.trim()) return
    if (!translateModel) {
      window.toast.error(t('translate.error.not_configured'))
      return
    }

    setTranslating(true)

    try {
      // 确定源语言：如果用户选择了特定语言，使用用户选择的；如果选择'auto'，则自动检测
      let actualSourceLanguage: TranslateLanguage
      if (sourceLanguage === 'auto') {
        actualSourceLanguage = getLanguageByLangcode(await detectLanguage(text))
        setDetectedLanguage(actualSourceLanguage)
      } else {
        actualSourceLanguage = sourceLanguage
      }

      const result = determineTargetLanguage(actualSourceLanguage, targetLanguage, isBidirectional, bidirectionalPair)
      if (!result.success) {
        let errorMessage = ''
        if (result.errorType === 'same_language') {
          errorMessage = t('translate.language.same')
        } else if (result.errorType === 'not_in_pair') {
          errorMessage = t('translate.language.not_pair')
        }

        window.toast.warning(errorMessage)
        return
      }

      const actualTargetLanguage = result.language as TranslateLanguage
      if (isBidirectional) {
        setTargetLanguage(actualTargetLanguage)
      }

      await translate(text, actualSourceLanguage, actualTargetLanguage)
    } catch (error) {
      logger.error('Translation error:', error as Error)
      window.toast.error(formatErrorMessageWithPrefix(error, t('translate.error.failed')))
      return
    } finally {
      setTranslating(false)
    }
  }, [
    bidirectionalPair,
    couldTranslate,
    getLanguageByLangcode,
    isBidirectional,
    setTranslating,
    sourceLanguage,
    t,
    targetLanguage,
    text,
    translate,
    translateModel
  ])

  // 控制停止翻译
  const onAbort = async () => {
    if (!abortKey || !abortKey.trim()) {
      logger.error('Failed to abort. Invalid abortKey.')
      return
    }
    abortCompletion(abortKey)
  }

  // 控制双向翻译切换
  const toggleBidirectional = (value: boolean) => {
    setIsBidirectional(value)
    void db.settings.put({ id: 'translate:bidirectional:enabled', value })
  }

  // 控制历史记录点击
  const onHistoryItemClick = (
    history: TranslateHistory & { _sourceLanguage: TranslateLanguage; _targetLanguage: TranslateLanguage }
  ) => {
    setText(history.sourceText)
    setTranslatedContent(history.targetText)
    if (history._sourceLanguage === UNKNOWN) {
      setSourceLanguage('auto')
    } else {
      setSourceLanguage(history._sourceLanguage)
    }
    setTargetLanguage(history._targetLanguage)
    setHistoryDrawerVisible(false)
  }

  // 控制语言切换按钮
  /** 与自动检测相关的交换条件检查 */
  const couldExchangeAuto = useMemo(
    () =>
      (sourceLanguage === 'auto' && detectedLanguage && detectedLanguage.langCode !== UNKNOWN.langCode) ||
      sourceLanguage !== 'auto',
    [detectedLanguage, sourceLanguage]
  )

  const couldExchange = useMemo(() => couldExchangeAuto && !isBidirectional, [couldExchangeAuto, isBidirectional])

  const handleExchange = useCallback(() => {
    if (sourceLanguage === 'auto' && !couldExchangeAuto) {
      return
    }
    const source = sourceLanguage === 'auto' ? detectedLanguage : sourceLanguage
    if (!source) {
      window.toast.error(t('translate.error.invalid_source'))
      return
    }
    if (source.langCode === UNKNOWN.langCode) {
      window.toast.error(t('translate.error.detect.unknown'))
      return
    }
    const target = targetLanguage
    setSourceLanguage(target)
    setTargetLanguage(source)
    void db.settings.put({ id: 'translate:source:language', value: target.langCode })
    void db.settings.put({ id: 'translate:target:language', value: source.langCode })
  }, [couldExchangeAuto, detectedLanguage, sourceLanguage, t, targetLanguage])

  useEffect(() => {
    isEmpty(text) && setTranslatedContent('')
  }, [setTranslatedContent, text])

  // Render markdown content when result or enableMarkdown changes
  // 控制Markdown渲染
  useEffect(() => {
    if (enableMarkdown && translatedContent) {
      let isMounted = true
      void shikiMarkdownIt(translatedContent).then((rendered) => {
        if (isMounted) {
          setRenderedMarkdown(rendered)
        }
      })
      return () => {
        isMounted = false
      }
    } else {
      setRenderedMarkdown('')
      return undefined
    }
  }, [enableMarkdown, shikiMarkdownIt, translatedContent])

  // 控制设置加载
  useEffect(() => {
    void runAsyncFunction(async () => {
      const targetLang = await db.settings.get({ id: 'translate:target:language' })
      targetLang && setTargetLanguage(getLanguageByLangcode(targetLang.value))

      const sourceLang = await db.settings.get({ id: 'translate:source:language' })
      sourceLang &&
        setSourceLanguage(sourceLang.value === 'auto' ? sourceLang.value : getLanguageByLangcode(sourceLang.value))

      const bidirectionalPairSetting = await db.settings.get({ id: 'translate:bidirectional:pair' })
      if (bidirectionalPairSetting) {
        const langPair = bidirectionalPairSetting.value
        let source: undefined | TranslateLanguage
        let target: undefined | TranslateLanguage

        if (Array.isArray(langPair) && langPair.length === 2 && langPair[0] !== langPair[1]) {
          source = getLanguageByLangcode(langPair[0])
          target = getLanguageByLangcode(langPair[1])
        }

        if (source && target) {
          setBidirectionalPair([source, target])
        } else {
          const defaultPair: [TranslateLanguage, TranslateLanguage] = [LanguagesEnum.enUS, LanguagesEnum.zhCN]
          setBidirectionalPair(defaultPair)
          void db.settings.put({
            id: 'translate:bidirectional:pair',
            value: [defaultPair[0].langCode, defaultPair[1].langCode]
          })
        }
      }

      const bidirectionalSetting = await db.settings.get({ id: 'translate:bidirectional:enabled' })
      setIsBidirectional(bidirectionalSetting ? bidirectionalSetting.value : false)

      const scrollSyncSetting = await db.settings.get({ id: 'translate:scroll:sync' })
      setIsScrollSyncEnabled(scrollSyncSetting ? scrollSyncSetting.value : false)

      const markdownSetting = await db.settings.get({ id: 'translate:markdown:enabled' })
      setEnableMarkdown(markdownSetting ? markdownSetting.value : false)

      const autoDetectionMethodSetting = await db.settings.get({ id: 'translate:detect:method' })

      if (autoDetectionMethodSetting) {
        setAutoDetectionMethod(autoDetectionMethodSetting.value)
      } else {
        setAutoDetectionMethod('franc')
        void db.settings.put({ id: 'translate:detect:method', value: 'franc' })
      }
    })
  }, [getLanguageByLangcode])

  // 控制设置同步
  const updateAutoDetectionMethod = async (method: AutoDetectionMethod) => {
    try {
      await db.settings.put({ id: 'translate:detect:method', value: method })
      setAutoDetectionMethod(method)
    } catch (e) {
      logger.error('Failed to update auto detection method setting.', e as Error)
      window.toast.error(formatErrorMessageWithPrefix(e, t('translate.error.detect.update_setting')))
    }
  }

  // 控制Enter触发翻译
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const isEnterPressed = e.key === 'Enter'
    if (isEnterPressed && !e.nativeEvent.isComposing && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      void onTranslate()
    }
  }

  // 控制双向滚动
  const handleInputScroll = createInputScrollHandler(outputTextRef, isProgrammaticScroll, isScrollSyncEnabled)
  const handleOutputScroll = createOutputScrollHandler(textAreaRef, isProgrammaticScroll, isScrollSyncEnabled)

  // 获取目标语言显示
  const getLanguageDisplay = () => {
    try {
      if (isBidirectional) {
        return (
          <Flex align="center" style={{ minWidth: 160 }}>
            <BidirectionalLanguageDisplay>
              {`${bidirectionalPair[0].label()} ⇆ ${bidirectionalPair[1].label()}`}
            </BidirectionalLanguageDisplay>
          </Flex>
        )
      }
    } catch (error) {
      logger.error('Error getting language display:', error as Error)
      setBidirectionalPair([LanguagesEnum.enUS, LanguagesEnum.zhCN])
    }

    return (
      <LanguageSelect
        variant="filled"
        style={{ width: 190 }}
        value={targetLanguage.langCode}
        onChange={(value) => {
          setTargetLanguage(getLanguageByLangcode(value))
          void db.settings.put({ id: 'translate:target:language', value })
        }}
      />
    )
  }

  // 控制模型选择器
  const modelPredicate = useCallback(
    (m: Model) => !isEmbeddingModel(m) && !isRerankModel(m) && !isTextToImageModel(m),
    []
  )

  // 控制token估计
  const tokenCount = useMemo(() => estimateTextTokens(text + prompt), [prompt, text])

  const readFile = useCallback(
    async (file: FileMetadata) => {
      const _readFile = async () => {
        try {
          const fileExtension = getFileExtension(file.path)

          // Check if file is supported format (text file or document file)
          let isText: boolean
          const isDocument: boolean = documentExts.includes(fileExtension)

          if (!isDocument) {
            try {
              // For non-document files, check if it's a text file
              isText = await isTextFile(file.path)
            } catch (e) {
              logger.error('Failed to check file type.', e as Error)
              window.toast.error(formatErrorMessageWithPrefix(e, t('translate.files.error.check_type')))
              return
            }
          } else {
            isText = false
          }

          if (!isText && !isDocument) {
            window.toast.error(t('common.file.not_supported', { type: fileExtension }))
            logger.error('Unsupported file type.')
            return
          }

          // File size check - document files allowed to be larger
          const maxSize = isDocument ? 20 * MB : 5 * MB
          if (file.size > maxSize) {
            window.toast.error(t('translate.files.error.too_large') + ` (0 ~ ${maxSize / MB} MB)`)
            return
          }

          let result: string
          try {
            if (isDocument) {
              // Use the new document reading API
              result = await window.api.file.readExternal(file.path, true)
            } else {
              // Read text file
              result = await window.api.fs.readText(file.path)
            }
            setText(text + result)
          } catch (e) {
            logger.error('Failed to read file.', e as Error)
            window.toast.error(formatErrorMessageWithPrefix(e, t('translate.files.error.unknown')))
          }
        } catch (e) {
          logger.error('Failed to read file.', e as Error)
          window.toast.error(formatErrorMessageWithPrefix(e, t('translate.files.error.unknown')))
        }
      }
      const promise = _readFile()
      window.toast.loading({ title: t('translate.files.reading'), promise })
    },
    [setText, t, text]
  )

  const ocrFile = useCallback(
    async (file: SupportedOcrFile) => {
      const ocrResult = await ocr(file)
      setText(text + ocrResult.text)
    },
    [ocr, setText, text]
  )

  // 统一的文件处理
  const processFile = useCallback(
    async (file: FileMetadata) => {
      // extensible, only image for now
      const shouldOCR = isSupportedOcrFile(file)

      if (shouldOCR) {
        await ocrFile(file)
      } else {
        await readFile(file)
      }
    },
    [ocrFile, readFile]
  )

  // 点击上传文件按钮
  const handleSelectFile = useCallback(async () => {
    if (selecting) return
    setIsProcessing(true)
    try {
      const [file] = await onSelectFile({ multipleSelections: false })
      if (!file) {
        return
      }
      await processFile(file)
    } catch (e) {
      if ((e as { ocrToastHandled?: boolean })?.ocrToastHandled) return
      logger.error('Unknown error when selecting file.', e as Error)
      window.toast.error(formatErrorMessageWithPrefix(e, t('translate.files.error.unknown')))
    } finally {
      clearFiles()
      setIsProcessing(false)
    }
  }, [clearFiles, onSelectFile, processFile, selecting, t])

  const getSingleFile = useCallback(
    (files: FileMetadata[] | FileList): FileMetadata | File | null => {
      if (files.length === 0) return null
      if (files.length > 1) {
        // 多文件上传时显示提示信息
        window.toast.error(t('translate.files.error.multiple'))
        return null
      }
      return files[0]
    },
    [t]
  )

  // 拖动上传文件
  const {
    isDragging,
    setIsDragging,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
    handleDrop: preventDrop
  } = useDrag<HTMLDivElement>()

  const onDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      setIsProcessing(true)
      setIsDragging(false)
      const process = async () => {
        // const supportedFiles = await filterSupportedFiles(_files, extensions)
        const data = await getTextFromDropEvent(e).catch((err) => {
          logger.error('getTextFromDropEvent', err)
          window.toast.error(t('translate.files.error.unknown'))
          return null
        })
        if (data === null) {
          return
        }
        setText(text + data)

        const droppedFiles = await getFilesFromDropEvent(e).catch((err) => {
          logger.error('handleDrop:', err)
          window.toast.error(t('translate.files.error.unknown'))
          return null
        })

        if (droppedFiles) {
          const file = getSingleFile(droppedFiles) as FileMetadata
          if (!file) return
          void processFile(file)
        }
      }
      await process()
      setIsProcessing(false)
    },
    [getSingleFile, processFile, setIsDragging, setText, t, text]
  )

  const {
    isDragging: isDraggingOnInput,
    handleDragEnter: handleDragEnterInput,
    handleDragLeave: handleDragLeaveInput,
    handleDragOver: handleDragOverInput,
    handleDrop
  } = useDrag<HTMLDivElement>(onDrop)

  // 粘贴上传文件
  const onPaste = useCallback(
    async (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      if (isProcessing) return
      setIsProcessing(true)
      // logger.debug('event', event)
      const clipboardText = event.clipboardData.getData('text')
      if (!isEmpty(clipboardText)) {
        // depend default. this branch is only for preventing files when clipboard contains text
      } else if (event.clipboardData.files && event.clipboardData.files.length > 0) {
        event.preventDefault()
        const files = event.clipboardData.files
        const file = getSingleFile(files) as File
        if (!file) return
        try {
          // 使用新的API获取文件路径
          const filePath = window.api.file.getPathForFile(file)
          let selectedFile: FileMetadata | null

          // 如果没有路径，可能是剪贴板中的图像数据
          if (!filePath) {
            if (file.type.startsWith('image/')) {
              const tempFilePath = await window.api.file.createTempFile(file.name)
              const arrayBuffer = await file.arrayBuffer()
              const uint8Array = new Uint8Array(arrayBuffer)
              await window.api.file.write(tempFilePath, uint8Array)
              selectedFile = await window.api.file.get(tempFilePath)
            } else {
              window.toast.info(t('common.file.not_supported', { type: getFileExtension(filePath) }))
              return
            }
          } else {
            // 有路径的情况
            selectedFile = await window.api.file.get(filePath)
          }

          if (!selectedFile) {
            window.toast.error(t('translate.files.error.unknown'))
            return
          }
          await processFile(selectedFile)
        } catch (error) {
          // OCR 语言不可用的错误已由 useOcr 统一弹 toast，这里不再重复提示
          if (!(error as { ocrToastHandled?: boolean })?.ocrToastHandled) {
            logger.error('onPaste:', error as Error)
            window.toast.error(t('chat.input.file_error'))
          }
        }
      }
      setIsProcessing(false)
    },
    [getSingleFile, isProcessing, processFile, t]
  )
  return (
    <Container
      id="translate-page"
      className="page-container nav-module-layout"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={preventDrop}>
      {/* 不显示页面标题；NavbarCenter 仅作弹性占位，把右侧余额 / 主题 / 窗口按钮推到最右 */}
      <Navbar>
        <NavbarCenter style={{ borderRight: 'none' }} />
      </Navbar>
      <ContentContainer id="content-container" className="nav-module-surface" ref={contentContainerRef}>
        <TranslateHistoryList
          onHistoryItemClick={onHistoryItemClick}
          isOpen={historyDrawerVisible}
          onClose={() => setHistoryDrawerVisible(false)}
        />
        <OperationBar>
          <InnerOperationBar>
            <Tooltip title={t('translate.history.title')} placement="bottom">
              <IconButton
                className="nodrag"
                type="button"
                $active={historyDrawerVisible}
                aria-label={t('translate.history.title')}
                onClick={() => setHistoryDrawerVisible(!historyDrawerVisible)}>
                <FolderClock size={18} />
              </IconButton>
            </Tooltip>
            <LanguageSelect
              showSearch
              variant="filled"
              style={{ width: 190 }}
              value={sourceLanguage !== 'auto' ? sourceLanguage.langCode : 'auto'}
              optionFilterProp="label"
              onChange={(value) => {
                if (value !== 'auto') setSourceLanguage(getLanguageByLangcode(value))
                else setSourceLanguage('auto')
                void db.settings.put({ id: 'translate:source:language', value })
              }}
              extraOptionsBefore={[
                {
                  value: 'auto',
                  label: detectedLanguage
                    ? `${t('translate.detected.language')} (${detectedLanguage.label()})`
                    : t('translate.detected.language')
                }
              ]}
            />
            <Tooltip title={t('translate.exchange.label')} placement="bottom">
              <IconButton
                type="button"
                $compact
                aria-label={t('translate.exchange.label')}
                onClick={handleExchange}
                disabled={!couldExchange}>
                <SwapOutlined />
              </IconButton>
            </Tooltip>
            {getLanguageDisplay()}
            <TranslateButton
              translating={translating}
              onTranslate={onTranslate}
              couldTranslate={couldTranslate}
              onAbort={onAbort}
            />
          </InnerOperationBar>
          <InnerOperationBar style={{ justifyContent: 'flex-end' }}>
            {aiOnlyModels && aiOnlyModels.length > 0 ? (
              <>
                <ModelSelectButton
                  model={translateModel}
                  onSelectModel={handleModelChange}
                  modelFilter={modelPredicate}
                  noTooltip={true}
                />
                <Tooltip title={t('translate.settings.title')} placement="bottom">
                  <IconButton
                    type="button"
                    $compact
                    aria-label={t('translate.settings.title')}
                    onClick={() => setSettingsVisible(true)}>
                    <Settings2 size={18} />
                  </IconButton>
                </Tooltip>
              </>
            ) : (
              <Flex align="center" gap={8}>
                <TipText>
                  <WarningFilled />
                  {t('chat.topics.no_model')}
                </TipText>
                <TranslateAction type="primary" onClick={handleOpenModel}>
                  {t('chat.topics.open_model_text')}
                </TranslateAction>
              </Flex>
            )}
          </InnerOperationBar>
        </OperationBar>
        <AreaContainer>
          <InputContainer
            data-tour="translate-input"
            $dragging={isDraggingOnInput}
            onDragEnter={handleDragEnterInput}
            onDragLeave={handleDragLeaveInput}
            onDragOver={handleDragOverInput}
            onDrop={handleDrop}>
            {(isDragging || isDraggingOnInput) && (
              <DropHint>
                <UploadIcon size={18} />
                {t('translate.files.drag_text')}
              </DropHint>
            )}
            <Textarea
              ref={textAreaRef}
              variant="borderless"
              placeholder={t('translate.input.placeholder')}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              onScroll={handleInputScroll}
              onPaste={onPaste}
              disabled={translating}
              spellCheck={false}
              allowClear={{ clearIcon: <Tooltip title={t('common.clear')}>{ClearIcon}</Tooltip> }}
            />
            <Footer>
              <Tooltip title={t('common.upload_files')} placement="top">
                <IconButton type="button" $compact aria-label={t('common.upload_files')} onClick={handleSelectFile}>
                  <PlusOutlined />
                </IconButton>
              </Tooltip>
              <Popover content={t('chat.input.estimated_tokens.tip')}>
                <TokenText>{tokenCount}</TokenText>
              </Popover>
            </Footer>
          </InputContainer>

          <OutputContainer data-tour="translate-output">
            <CopyButton
              type="button"
              aria-label={t('common.copy')}
              className="copy-button"
              onClick={onCopy}
              disabled={!translatedContent}>
              {copied ? (
                <Check size={16} className="lucide-custom" color="var(--color-primary)" />
              ) : (
                <CopyIcon size={16} />
              )}
            </CopyButton>
            <OutputText ref={outputTextRef} onScroll={handleOutputScroll} className={'selectable'}>
              {!translatedContent ? (
                <OutputPlaceholder>{t('translate.output.placeholder')}</OutputPlaceholder>
              ) : enableMarkdown ? (
                <div className="markdown" dangerouslySetInnerHTML={{ __html: renderedMarkdown }} />
              ) : (
                <div className="plain">{translatedContent}</div>
              )}
            </OutputText>
          </OutputContainer>
        </AreaContainer>
      </ContentContainer>

      <TranslateSettings
        visible={settingsVisible}
        onClose={() => setSettingsVisible(false)}
        isScrollSyncEnabled={isScrollSyncEnabled}
        setIsScrollSyncEnabled={setIsScrollSyncEnabled}
        isBidirectional={isBidirectional}
        setIsBidirectional={toggleBidirectional}
        enableMarkdown={enableMarkdown}
        setEnableMarkdown={setEnableMarkdown}
        bidirectionalPair={bidirectionalPair}
        setBidirectionalPair={setBidirectionalPair}
        translateModel={translateModel}
        autoDetectionMethod={autoDetectionMethod}
        setAutoDetectionMethod={updateAutoDetectionMethod}
      />
    </Container>
  )
}

const Container = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
`

const ContentContainer = styled.div`
  min-height: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
  padding: 12px;
  position: relative;
  [navbar-position='left'] & {
    padding: 12px 16px;
  }
`

const AreaContainer = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  flex: 1;
  min-height: 0;
  gap: 10px;
`

const InputContainer = styled.div<{ $dragging: boolean }>`
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  /* 上、右不留内边距，让清除按钮贴近右上角；底部内边距由 Footer 承担 */
  padding: 8px 0 0 4px;
  border: 1px solid var(--color-border-soft);
  border-radius: 12px;
  background: var(--color-background-soft);
  overflow: hidden;
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease;

  body.light & {
    border-color: rgb(111 115 139 / 10%);
    background: rgb(244 248 255 / 78%);
    backdrop-filter: blur(20px);
    box-shadow: 0 14px 38px rgb(111 115 139 / 7%);
  }

  &:focus-within {
    border-color: var(--color-primary-soft);
    box-shadow: 0 0 0 3px var(--color-primary-mute);
  }

  ${({ $dragging }) =>
    $dragging &&
    css`
      border: 1px dashed var(--color-primary);
      box-shadow: 0 0 0 3px var(--color-primary-mute);
    `}
`

const DropHint = styled.div`
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: rgb(22 119 255 / 4%);
  color: var(--color-text-3);
  font-size: 13px;
  pointer-events: none;
`

const Textarea = styled(TextArea)`
  display: flex;
  flex: 1;
  min-height: 0;
  border-radius: 0;
  .ant-input {
    resize: none;
    /* 右侧预留清除按钮空间，避免文本与图标重叠 */
    padding: 4px 36px 4px 16px;
    font-size: 14px;
    line-height: 1.7;
  }
  .ant-input-suffix {
    /* 方案一：极简幽灵图标
     * 默认隐藏，悬停输入框 / 聚焦时淡入；无边框、无底色 */
    .ant-input-clear-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      top: 2px;
      inset-inline-end: 2px;
      width: 28px;
      height: 28px;
      font-size: 16px;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: var(--color-text-3);
      opacity: 0;
      transition:
        opacity 0.2s ease,
        color 0.2s ease,
        background-color 0.2s ease,
        transform 0.2s ease;
    }
    .ant-input-clear-icon-hidden {
      display: none;
    }
  }
  &:hover .ant-input-clear-icon,
  &:focus-within .ant-input-clear-icon,
  .ant-input-clear-icon:focus-visible {
    opacity: 1;
  }
  .ant-input-clear-icon:hover {
    color: var(--color-text-2);
    background: var(--color-background-mute);
  }
  .ant-input-clear-icon:active {
    color: var(--color-text-1);
    transform: scale(0.92);
  }
`

const Footer = styled.div`
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 2px 8px 4px;
`

const TokenText = styled.span`
  padding: 0 6px;
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 1;
  cursor: default;
`

const OutputContainer = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  position: relative;
  padding: 8px 4px 4px;
  border: 1px solid var(--color-border-soft);
  border-radius: 12px;
  background: var(--color-background);
  overflow: hidden;

  body.light & {
    border-color: rgb(132 172 226 / 16%);
    box-shadow: 0 10px 26px rgb(77 122 190 / 6%);
  }

  & > div > .markdown > pre {
    background-color: var(--color-background-mute) !important;
  }

  &:hover .copy-button {
    opacity: 1;
    visibility: visible;
  }
`

const CopyButton = styled.button`
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--color-border-soft);
  border-radius: 50%;
  background: var(--color-background);
  color: var(--color-text-2);
  cursor: pointer;
  opacity: 0;
  visibility: hidden;
  transition:
    opacity 0.2s ease,
    visibility 0.2s ease,
    color 0.2s ease,
    background-color 0.2s ease;

  &:hover:not(:disabled) {
    color: var(--color-primary);
    background: var(--color-primary-mute);
  }

  &:disabled {
    color: var(--color-text-3);
    cursor: not-allowed;
  }
`

const OutputText = styled.div`
  min-height: 0;
  flex: 1;
  padding: 8px 16px;
  overflow-y: auto;

  .plain {
    white-space: pre-wrap;
    overflow-wrap: break-word;
  }

  .markdown {
    /* for shiki code block overflow */
    .line * {
      white-space: pre-wrap;
      overflow-wrap: break-word;
    }
  }
`

const OutputPlaceholder = styled.div`
  color: var(--color-text-3);
  user-select: none;
`

const TranslateButton = ({
  translating,
  onTranslate,
  couldTranslate,
  onAbort
}: {
  translating: boolean
  onTranslate: () => void
  couldTranslate: boolean
  onAbort: () => void
}) => {
  const { t } = useTranslation()
  return (
    <Tooltip
      mouseEnterDelay={0.5}
      placement="bottom"
      styles={{ body: { fontSize: '12px' } }}
      title={
        <div style={{ textAlign: 'center' }}>
          Enter: {t('translate.button.translate')}
          <br />
          Shift + Enter: {t('translate.tooltip.newline')}
        </div>
      }>
      {!translating && (
        <TranslateAction type="primary" onClick={onTranslate} disabled={!couldTranslate} icon={<SendOutlined />}>
          {t('translate.button.translate')}
        </TranslateAction>
      )}
      {translating && (
        <TranslateAction type="primary" onClick={onAbort} icon={<StopMark aria-hidden="true" />}>
          {t('common.stop')}
        </TranslateAction>
      )}
    </Tooltip>
  )
}

const StopMark = styled.span`
  display: block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background: #fff;
`

const BidirectionalLanguageDisplay = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--color-border-soft);
  border-radius: 9px;
  background: var(--color-background-soft);
  color: var(--color-text-2);
  font-size: 13px;
  white-space: nowrap;
`

const OperationBar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--color-border-soft);
  border-radius: 12px;
  background: var(--color-background-soft);

  body.light & {
    border-color: rgb(132 172 226 / 16%);
    background: rgb(246 249 255 / 72%);
    box-shadow: 0 8px 22px rgb(77 122 190 / 6%);
  }
`

const InnerOperationBar = styled.div`
  display: flex;
  flex-flow: row wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
`

const IconButton = styled.button<{ $active?: boolean; $compact?: boolean }>`
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: ${({ $compact }) => ($compact ? '28px' : '32px')};
  height: ${({ $compact }) => ($compact ? '28px' : '32px')};
  padding: 0;
  border: 1px solid transparent;
  border-radius: 50%;
  background: transparent;
  color: var(--color-text-2);
  cursor: pointer;
  transition:
    color 0.2s ease,
    background-color 0.2s ease,
    border-color 0.2s ease;

  &:hover:not(:disabled) {
    color: var(--color-primary);
    background: var(--color-primary-mute);
  }

  &:disabled {
    color: var(--color-text-3);
    cursor: not-allowed;
  }

  ${({ $active }) =>
    $active &&
    css`
      color: var(--color-primary);
      border-color: var(--color-primary-soft);
      background: var(--color-primary-mute);
    `}
`

const TranslateAction = styled(Button)`
  height: 32px;
  padding: 0 16px;
  border-radius: 999px;
  font-size: 13px;
  box-shadow: 0 6px 16px rgb(22 119 255 / 22%);
  transition:
    transform 0.2s ease,
    box-shadow 0.2s ease;

  &:hover:not(:disabled) {
    transform: translateY(-1px);
    box-shadow: 0 10px 22px rgb(22 119 255 / 28%);
  }

  &:active:not(:disabled) {
    transform: translateY(0);
  }

  &:disabled {
    box-shadow: none;
  }
`

const TipText = styled.div`
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--color-red-600);
  font-size: 13px;
`

export default TranslatePage
