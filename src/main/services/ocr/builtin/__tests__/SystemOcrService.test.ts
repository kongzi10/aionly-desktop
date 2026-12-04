import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@main/constant', () => ({
  isLinux: false,
  isWin: true
}))

vi.mock('@main/utils/ocr', () => ({
  loadOcrImage: vi.fn(async () => Buffer.from('mock-image'))
}))

vi.mock('@napi-rs/system-ocr', () => ({
  OcrAccuracy: { Accurate: 1 },
  recognize: vi.fn()
}))

import { isWin } from '@main/constant'
import { loadOcrImage } from '@main/utils/ocr'
import { OcrAccuracy, recognize } from '@napi-rs/system-ocr'
import type { ImageFileMetadata } from '@types'
import { FILE_TYPE } from '@types'

import {
  SystemOcrLanguageUnavailableError,
  systemOcrService,
  WIN_OCR_ENGINE_UNAVAILABLE_REGEX
} from '../SystemOcrService'

const mockRecognize = vi.mocked(recognize)
const mockLoadOcrImage = vi.mocked(loadOcrImage)

/** 构造原生层在 WinRT OcrEngine 创建失败时抛出的 HRESULT=0 伪错误 */
const pseudoEngineError = (message = 'Windows error 操作成功完成。 (0x00000000)') => new Error(message)

const imageFile: ImageFileMetadata = {
  id: 'img-1',
  name: 'test.png',
  origin_name: 'test.png',
  path: '/mock/test.png',
  size: 1024,
  ext: '.png',
  type: FILE_TYPE.IMAGE,
  created_at: new Date().toISOString(),
  count: 1
}

const okResult = (text: string) => ({ text, confidence: 1 })

describe('SystemOcrService language fallback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    expect(isWin).toBe(true)
    mockLoadOcrImage.mockResolvedValue(Buffer.from('mock-image'))
  })

  it('falls back to the next language when the first one lacks an OCR component', async () => {
    mockRecognize.mockRejectedValueOnce(pseudoEngineError()).mockResolvedValueOnce(okResult('hello world'))

    const result = await systemOcrService.ocr(imageFile, { langs: ['fr-fr', 'en-us'] })

    expect(result.text).toBe('hello world')
    expect(mockRecognize).toHaveBeenCalledTimes(2)
    expect(mockRecognize).toHaveBeenNthCalledWith(1, expect.any(Buffer), OcrAccuracy.Accurate, ['fr-fr', 'en-us'])
    expect(mockRecognize).toHaveBeenNthCalledWith(2, expect.any(Buffer), OcrAccuracy.Accurate, ['en-us'])
  })

  it('finally falls back to the system user profile language (undefined)', async () => {
    mockRecognize
      .mockRejectedValueOnce(pseudoEngineError())
      .mockRejectedValueOnce(pseudoEngineError())
      .mockResolvedValueOnce(okResult('system language text'))

    const result = await systemOcrService.ocr(imageFile, { langs: ['fr-fr', 'ja-jp'] })

    expect(result.text).toBe('system language text')
    expect(mockRecognize).toHaveBeenCalledTimes(3)
    expect(mockRecognize).toHaveBeenNthCalledWith(1, expect.any(Buffer), OcrAccuracy.Accurate, ['fr-fr', 'ja-jp'])
    expect(mockRecognize).toHaveBeenNthCalledWith(2, expect.any(Buffer), OcrAccuracy.Accurate, ['ja-jp'])
    expect(mockRecognize).toHaveBeenLastCalledWith(expect.any(Buffer), OcrAccuracy.Accurate, undefined)
  })

  it('throws a structured error when every candidate language is unavailable', async () => {
    const lastError = pseudoEngineError()
    mockRecognize.mockRejectedValue(lastError)

    const promise = systemOcrService.ocr(imageFile, { langs: ['fr-fr', 'ja-jp'] })

    await expect(promise).rejects.toBeInstanceOf(SystemOcrLanguageUnavailableError)
    await expect(promise).rejects.toMatchObject({
      code: 'OCR_LANGUAGE_UNAVAILABLE',
      langs: ['fr-fr', 'ja-jp']
    })
    expect(mockRecognize).toHaveBeenCalledTimes(3)
    expect(mockRecognize).toHaveBeenLastCalledWith(expect.any(Buffer), OcrAccuracy.Accurate, undefined)
  })

  it('rethrows non-pseudo errors as-is without falling back', async () => {
    const realError = new Error('Windows error 拒绝访问。 (0x80070005)')
    mockRecognize.mockRejectedValueOnce(realError)

    await expect(systemOcrService.ocr(imageFile, { langs: ['fr-fr', 'en-us'] })).rejects.toThrow(realError)
    expect(mockRecognize).toHaveBeenCalledTimes(1)
    expect(mockRecognize).toHaveBeenNthCalledWith(1, expect.any(Buffer), OcrAccuracy.Accurate, ['fr-fr', 'en-us'])
  })

  it('calls recognize once with undefined langs when no language is configured', async () => {
    mockRecognize.mockResolvedValueOnce(okResult('auto'))

    const result = await systemOcrService.ocr(imageFile, { langs: [] })

    expect(result.text).toBe('auto')
    expect(mockRecognize).toHaveBeenCalledTimes(1)
    expect(mockRecognize).toHaveBeenNthCalledWith(1, expect.any(Buffer), OcrAccuracy.Accurate, undefined)
  })

  it('still tries the system language when langs is omitted entirely', async () => {
    mockRecognize.mockResolvedValueOnce(okResult('auto'))

    const result = await systemOcrService.ocr(imageFile)

    expect(result.text).toBe('auto')
    expect(mockRecognize).toHaveBeenCalledTimes(1)
    expect(mockRecognize).toHaveBeenNthCalledWith(1, expect.any(Buffer), OcrAccuracy.Accurate, undefined)
  })

  it('rejects unsupported file types', async () => {
    const docFile = { ...imageFile, type: FILE_TYPE.DOCUMENT, ext: '.pdf' }
    await expect(systemOcrService.ocr(docFile as never)).rejects.toThrow('Unsupported file type')
    expect(mockRecognize).not.toHaveBeenCalled()
  })
})

describe('WIN_OCR_ENGINE_UNAVAILABLE_REGEX', () => {
  it('matches localized HRESULT=0 pseudo errors', () => {
    expect(WIN_OCR_ENGINE_UNAVAILABLE_REGEX.test('Windows error 操作成功完成。 (0x00000000)')).toBe(true)
    expect(
      WIN_OCR_ENGINE_UNAVAILABLE_REGEX.test('Windows error The operation completed successfully. (0x00000000)')
    ).toBe(true)
    expect(WIN_OCR_ENGINE_UNAVAILABLE_REGEX.test('Error invoking remote method: Windows error 成功 (0x00000000)')).toBe(
      true
    )
  })

  it('does not match genuine Windows errors', () => {
    expect(WIN_OCR_ENGINE_UNAVAILABLE_REGEX.test('Windows error 拒绝访问。 (0x80070005)')).toBe(false)
    expect(WIN_OCR_ENGINE_UNAVAILABLE_REGEX.test('read ECONNRESET')).toBe(false)
  })
})
