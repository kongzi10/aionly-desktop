import i18n from '@renderer/i18n'

/**
 * 从请求异常中提取可展示给用户的错误文案。
 *
 * 请求层（utils/request.ts）的 reject 形态有两种：
 * 1. 业务码非 200：reject 的是 msg 字符串（或带 code/msg 的响应体对象）
 * 2. HTTP 非 2xx / 超时 / 断网：reject 的是 axios 原始 Error，
 *    其 message 为 "Request failed with status code 500" 这类英文技术文案，
 *    而后端真实业务提示在 error.response.data.msg 中（如「合计金额不能小于0」）
 *
 * 直接 toast axios 的 message 会把技术异常暴露给用户，故统一在此提取：
 * 优先后端业务 msg → 其次超时/断网/5xx 的本地化兜底 → 最后调用方传入的 fallback。
 */
export const getApiErrorMessage = (err: unknown, fallback?: string): string => {
  const error = err as any

  // 业务码错误：request.ts 以 reject(data.msg) 或 reject(data) 抛出
  if (typeof error === 'string' && error) return error
  const bizMsg = error?.msg || error?.response?.data?.msg
  if (typeof bizMsg === 'string' && bizMsg) return bizMsg

  const message: string = typeof error?.message === 'string' ? error.message : ''

  // 超时 / 断网：给出本地化提示而非 axios 原文
  if (message.includes('timeout')) return i18n.t('common.errors.request_timeout')
  if (message.includes('Network Error')) return i18n.t('common.errors.network_error')

  // HTTP 5xx 且后端未返回 msg：服务异常兜底
  const status = error?.response?.status
  if (typeof status === 'number' && status >= 500) return i18n.t('common.errors.server_error')

  return fallback || message || i18n.t('common.errors.server_error')
}
