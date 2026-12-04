import http from '@renderer/utils/request'

/** 字典数据项（与网站端 getDicts 返回结构一致） */
export interface DictData {
  dictLabel: string
  dictValue: string
  dictType: string
  [key: string]: any
}

/** 根据字典类型查询字典数据：GET /system/dict/data/type/{dictType} */
export const getDictsByType = (dictType: string) =>
  http.get(`/system/dict/data/type/${dictType}`, {}, { cancel: false, loading: false }) as Promise<{
    code: number
    data: DictData[]
  }>

/** 根据参数键获取系统配置值：GET /system/config/configKey/{configKey} */
export const getConfigKey = (configKey: string) =>
  http.get(`/system/config/configKey/${configKey}`, {}, { cancel: false, loading: false }) as Promise<{
    code: number
    data: string
  }>
