import http from '@renderer/utils/request'

export const addRecharge = (params) => {
  // showError:false — 下单失败由 useRecharge 提取后端 msg 统一 toast，避免请求层重复弹原始错误
  return http.post(`/money/recharge/addRecharge`, params, {
    cancel: false,
    headers: { isEncrypt: true },
    showError: false
  })
}

//直接充值
export const addDirectRecharge = (params) => {
  return http.post(`/money/recharge/addDirectRecharge`, params, {
    cancel: false,
    headers: { isEncrypt: true },
    showError: false
  })
}

export const returnUrl = (params) => {
  return http.post(`/money/recharge/returnUrl`, params, { cancel: false })
}

export const queryMoneyConfig = (params = {}) => {
  return http.post(`/money/recharge/queryMoneyConfig`, params, { cancel: false, showError: false })
}

export const tradeQuery = (params) => {
  return http.get(`/money/recharge/tradeQuery`, params, { cancel: false })
}

export const exchange = (params) => {
  return http.get(`/money/recharge/exchange`, params, { cancel: false, showError: false })
}

export const getMoneyRechargeList = (params) => {
  return http.get(`/money/recharge/getMoneyRechargeList`, params, { cancel: false })
}

export const addMoneyConsumption = (params) => {
  return http.post(`/money/moneyConsumption/addMoneyConsumption`, params, {
    cancel: false,
    headers: { isEncrypt: true }
  })
}
export const addModelPayLater = (params) => {
  return http.post(`/money/moneyConsumption/addModelPayLater`, params, { cancel: false, headers: { isEncrypt: true } })
}

/** 一键批量开通先用后付模型，请求体加密，传参 { modelIds, autoOpenNewModel }；options 可覆盖请求配置（如 showError: false 由调用方自行处理业务错误） */
export const batchAddModelPayLaterApi = (params, options: Record<string, any> = {}) => {
  return http.post(`/money/moneyConsumption/batchAddModelPayLater`, params, {
    cancel: false,
    headers: { isEncrypt: true },
    ...options
  })
}

export const totalAmount = (params) => {
  return http.get(`/money/recharge/totalAmount`, params, { cancel: false })
}

export const paymentCodechaApi = (params) => {
  return http.get(`/money/moneyConsumption/paymentCode`, params, { loading: false }) // 正常 post json 请求  ==>  application/json
}

export const validatePaymentCode = (params) => {
  return http.post(`/money/moneyConsumption/validatePaymentCode`, params, {
    loading: false,
    headers: { isToken: true, isEncrypt: true }
  })
}

export const validatePaymentEmailCode = (params) => {
  return http.post(`/money/moneyConsumption/validatePaymentEmailCode`, params, {
    loading: false,
    headers: { isToken: true, isEncrypt: true }
  })
}

export const payment = (params) => {
  return http.post(`/money/moneyConsumption/payment`, params, { cancel: false, headers: { isEncrypt: true } })
}

export const paycancel = (params) => {
  return http.post(`/money/moneyConsumption/paycancel`, params, { cancel: false })
}

export const queryListModelId = (modelId) => {
  return http.get(`/ai/modelChargePackage/queryListModelId/${modelId}`, {}, { cancel: false })
}

export const listByModelId = (modelId) => {
  return http.get(`/money/moneyConsumption/listByModelId/${modelId}`, {}, { cancel: false })
}

export const getMoneyConsumptionlist = (params) => {
  return http.get(`/money/moneyConsumption/getMoneyConsumptionlist`, params, { cancel: false })
}

export const deletConsumption = (id) => {
  return http.get(`/money/moneyConsumption/deletConsumption/${id}`, {}, { cancel: false })
}

export const listByOrderNum = (orderNum) => {
  return http.get(`/bus/userVideoPackage/listByOrderNum/${orderNum}`, {}, { cancel: false })
}

export const getGoldDown = (params) => {
  return http.get(`/bus/downloadRecord/getGoldDown`, params, { cancel: false, loading: false })
}
export const getFinanceInfo = (params = {}) => {
  return http.get(`/money/userBalance/getFinanceInfo`, params, { cancel: false, loading: false })
}
//获取用户购买的音色列表
export const getUserTimbreList = (modelId) => {
  return http.get(`/bus/userVideoPackage/getUserTimbreList?modelId=` + modelId, {}, { cancel: false, loading: false })
}

export const listVoiceByModelId = (params) => {
  return http.get(`/money/moneyConsumption/listVoiceByModelId`, params, { cancel: false })
}

export const savePendingPaymentOrder = (id, cancelType) => {
  return http.get(
    `/money/moneyConsumption/savePendingPaymentOrder?id=${id}&cancelType=${cancelType}`,
    {},
    {
      cancel: false
    }
  )
}

export const wxRechargeInquiry = (orderNumMy) => {
  // 轮询接口：失败静默重试，不弹全局错误。
  // 配置必须走第三个参数（_object），否则会被 get(url, params, _object) 当成 params，
  // 导致 cancel:false 失效——轮询请求进入 axiosCanceler，同 key 请求在慢网络下会被互相 abort。
  return http.get(`/money/recharge/wxRechargeInquiry?orderNumMy=${orderNumMy}`, {}, { cancel: false, showError: false })
}
export const wxRechargeWx = (orderNumMy) => {
  return http.get(`/money/moneyWxpay/wxRechargeWx?orderNumMy=${orderNumMy}`, {}, { cancel: false, showError: false })
}

export const wxRechargeComsumption = (orderNumMy) => {
  return http.get(`/money/moneyWxpay/wxRechargeComsumption?orderNumMy=${orderNumMy}`, { cancel: false })
}

//订单支付
export const addOrderRechargeApi = (params) => {
  return http.post(`/money/recharge/addOrderRecharge`, params, { cancel: false, headers: { isEncrypt: true } })
}

//返回订单
export const returnOrderUrlApi = (params) => {
  return http.post(`/money/recharge/returnOrderUrl`, params, { cancel: false })
}

//查询是否使用过首冲价
export const getUseFirstPrice = () => {
  return http.get(`/money/moneyConsumption/getUseFirstPrice`, {}, { cancel: false })
}

export const capture = (token, PayerID) => {
  return http.get(`/money/recharge/paypalCapture?token=${token}&PayerID=${PayerID}`, {}, { cancel: false })
}
export const paypalStatus = (token) => {
  return http.get(`/money/recharge/paypalStatus?token=${token}`, {}, { cancel: false })
}
export const paypalCancel = (token) => {
  return http.get(`/money/recharge/paypalCancel?token=${token}`, {}, { cancel: false })
}
export const currency = (cny) => {
  return http.get(`/money/recharge/currency?cny=${cny}`, {}, { cancel: false })
}

export const checkModelUserDisable = (modelId) => {
  return http.get(`ai/modelUserDisable/checkModelUserDisable/${modelId}`, {}, { cancel: false })
}

//获取会员状态
export const getMemberStatus = () => {
  return http.get(`bus/userInfo/getMemberStatus`, {}, { cancel: false })
}

/** 会员专享模型项（getMemBerModelList 返回 data[] 元素） */
export interface MemberModelItem {
  modelName: string
  /** '1' 免费模型 */
  freeFlag?: string
  [key: string]: any
}

/** 会员套餐配置项（getMemberConfigList 返回 data[] 元素） */
export interface MemberConfigItem {
  id?: string | number
  /** '1' 月付 / '2' 季付 / '3' 年付 */
  memberType: string
  memberName: string
  currentPrice: number | string
  originalPrice: number | string
  month: number | string
  /** '0' 启用（后端不过滤，前端需自行过滤） */
  status?: string
  [key: string]: any
}

/** 获取会员专享模型列表（domain 传当前站点 hostname，与网站端一致） */
export const getMemBerModelList = (domain?: string): Promise<{ code?: number; data?: MemberModelItem[] }> => {
  const query = domain ? `?domain=${encodeURIComponent(domain)}` : ''
  return http.get(`/ai/model/getMemBerModelList${query}`, {}, { cancel: false })
}

/** 获取会员套餐配置列表（后端无 status 过滤，调用方需过滤 status === '0'） */
export const getMemberConfigList = (): Promise<{ code?: number; data?: MemberConfigItem[] }> => {
  return http.get(`/ai/modelMemberConfig/list`, {}, { cancel: false })
}

//获取会员订单列表

export const getMemberOrderListApi = (params) => {
  return http.get(`/money/memberOrder/getMemberOrderList`, params, { cancel: false })
}

//会员充值
export const addMemberRechargeApi = (params) => {
  // showError:false — 下单失败由 useMembership 提取后端 msg 统一 toast，避免请求层重复弹原始错误
  return http.post(`/money/memberOrder/addRecharge`, params, {
    cancel: false,
    headers: { isEncrypt: true },
    showError: false
  })
}

//主动取消（cancelType: '0' 主动取消 / '1' 超时取消，后端两参均必填）
export const saveMemberPendingPaymentOrderlApi = (id, cancelType: '0' | '1' = '0') => {
  return http.get(`/money/memberOrder/savePendingPaymentOrder?id=${id}&cancelType=${cancelType}`, { cancel: false })
}

//继续支付
export const addResumeApi = (params) => {
  return http.post(`/money/memberOrder/resume`, params, { cancel: false, headers: { isEncrypt: true } })
}

// 保存余额预警阈值配置
export const saveBalanceThresholdConfig = (params) => {
  return http.post(`/money/balanceThresholdConfig/add`, params, {
    cancel: false,
    headers: {
      isEncrypt: false
    }
  })
}

// 获取余额预警阈值配置（根据用户ID查询）
export const getBalanceThresholdConfig = (userId) => {
  return http.get(`/money/balanceThresholdConfig/getByUserId`, { userId }, { cancel: false })
}

// 更新余额预警阈值配置
export const updateBalanceThresholdConfig = (params) => {
  return http.post(`/money/balanceThresholdConfig/update`, params, {
    cancel: false,
    headers: {
      isEncrypt: false
    }
  })
}

// 禁用余额预警配置（将状态置为终止）
export const disableBalanceThresholdConfig = (params) => {
  return http.get(`/money/balanceThresholdConfig/disable`, params, {
    cancel: false
  })
}

// ---------- 余额阈值通知接收人 ----------
const notifyReceiverBase = '/money/balanceThresholdNotifyReceiver'

/** 根据阈值配置ID获取通知接收人列表 */
export const listNotifyReceiverByConfigId = (configId) => {
  return http.get(`${notifyReceiverBase}/list`, { configId }, { cancel: false })
}

/** 获取通知接收人详情 */
export const getNotifyReceiverInfo = (id) => {
  return http.get(`${notifyReceiverBase}/${id}`, {}, { cancel: false })
}

/** 新增通知接收人 */
export const addNotifyReceiver = (data) => {
  return http.post(notifyReceiverBase, data, { cancel: false })
}

/** 修改通知接收人 */
export const updateNotifyReceiver = (data) => {
  return http.put(notifyReceiverBase, data, { cancel: false })
}

/** 删除通知接收人 */
export const removeNotifyReceiver = (ids) => {
  return http.delete(`${notifyReceiverBase}/${ids}`, {}, { cancel: false })
}

export const getChildLimit = () => {
  return http.get(`/money/recharge/getChildLimit`, {}, { cancel: false, loading: false })
}

//获取token plan订单列表
export const getTokenPlanOrderListApi = (params) => {
  return http.get(`/ai/tokenPlanSubscribe/list`, params, { cancel: false })
}

export const getIndexTokenPlanPageListApi = (params) => {
  return http.get(`/ai/tokenPlanSubscribe/queryIndexPageList`, params, { cancel: false })
}

export const queryIndexDetail = (params: any) => {
  return http.get(`/ai/tokenPlanSubscribe/queryIndexDetail`, params, { cancel: false })
}

export const getRacorePayReslut = (id) => {
  return http.get(`/money/recharge/getRacorePayReslut/${id}`, {}, { cancel: false })
}

/**
 * 获取应用协议富文本（与网站端 agreement.vue 同源接口）
 * 返回 { code, data }，data 为 Quill 编辑器产出的富文本 HTML 字符串
 * @param appKey 协议标识，如 agreenment_disclaimer（免责声明）
 */
export const getAppAgreementApi = (appKey: string) => {
  return http.get(`/base/agreementManage/getAppAgreement`, { appKey }, { cancel: false, loading: false })
}
