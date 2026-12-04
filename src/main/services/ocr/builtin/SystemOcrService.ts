import { loggerService } from '@logger'
import { isLinux, isWin } from '@main/constant'
import { loadOcrImage } from '@main/utils/ocr'
import { OcrAccuracy, recognize } from '@napi-rs/system-ocr'
import type { ImageFileMetadata, OcrResult, OcrSystemConfig, SupportedOcrFile } from '@types'
import { isImageFileMetadata } from '@types'

import { OcrBaseService } from './OcrBaseService'

const logger = loggerService.withContext('SystemOcrService')

/**
 * @napi-rs/system-ocr 在 Windows 上创建 OcrEngine 失败(所选语言的 OCR 组件未安装,
 * WinRT TryCreateFromLanguage 返回 null)时, 会把 null 包装成 HRESULT=0 的伪错误,
 * 其 message 为 FormatMessage(0) 的本地化文案, 例如:
 * "Windows error 操作成功完成。 (0x00000000)" / "Windows error The operation completed successfully. (0x00000000)"
 */
export const WIN_OCR_ENGINE_UNAVAILABLE_REGEX = /Windows error .*\(\s*0x00000000\s*\)/

export class SystemOcrLanguageUnavailableError extends Error {
  readonly code = 'OCR_LANGUAGE_UNAVAILABLE' as const

  constructor(
    readonly langs: string[],
    cause?: unknown
  ) {
    super(`System OCR engine unavailable for languages: ${langs.join(', ') || '(user profile)'}`)
    this.name = 'SystemOcrLanguageUnavailableError'
    this.cause = cause
  }
}

export class SystemOcrService extends OcrBaseService {
  constructor() {
    super()
  }

  private isEngineUnavailableError(e: unknown): boolean {
    return e instanceof Error && WIN_OCR_ENGINE_UNAVAILABLE_REGEX.test(e.message)
  }

  /**
   * Windows OcrEngine 仅使用语言列表的第一个语言; 首语言 OCR 组件缺失时原生层抛 0x00000000 伪错误。
   * 按配置顺序逐语言降级, 最后回退 undefined(系统用户配置文件语言)。
   * 非伪错误原样抛出, 不做降级。
   */
  private async recognizeWithFallback(buffer: Buffer, langs?: string[]): Promise<OcrResult> {
    const candidates: (string[] | undefined)[] = []
    if (langs?.length) {
      for (let i = 0; i < langs.length; i++) {
        candidates.push(langs.slice(i))
      }
    }
    candidates.push(undefined)

    let lastError: unknown
    for (const candidate of candidates) {
      try {
        const result = await recognize(buffer, OcrAccuracy.Accurate, candidate)
        return { text: result.text }
      } catch (e) {
        if (!this.isEngineUnavailableError(e)) {
          throw e
        }
        logger.warn(`System OCR engine unavailable for langs=${JSON.stringify(candidate)}, falling back.`, e as Error)
        lastError = e
      }
    }
    throw new SystemOcrLanguageUnavailableError(langs ?? [], lastError)
  }

  private async ocrImage(file: ImageFileMetadata, options?: OcrSystemConfig): Promise<OcrResult> {
    if (isLinux) {
      return { text: '' }
    }
    const buffer = await loadOcrImage(file)
    const langs = isWin ? options?.langs : undefined
    return this.recognizeWithFallback(buffer, langs)
  }

  public ocr = async (file: SupportedOcrFile, options?: OcrSystemConfig): Promise<OcrResult> => {
    if (isImageFileMetadata(file)) {
      return this.ocrImage(file, options)
    } else {
      throw new Error('Unsupported file type, currently only image files are supported')
    }
  }
}

export const systemOcrService = new SystemOcrService()
