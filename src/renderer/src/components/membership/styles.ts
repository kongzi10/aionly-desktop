import { Modal } from 'antd'
import styled from 'styled-components'

/**
 * 开通会员弹窗样式（V1 · 网站原版复刻）
 * 视觉规格来源：docs/桌面端开通会员模块改造/样式方案V1-网站原版复刻.html
 * 金棕渐变弹窗 + 顶部用户信息条 + 左右双栏（权益 / 套餐）+ 底部结算条。
 * 「温馨提示」以底部抽屉承载（由支付行的《购买须知》链接打开），保留 4 条原文。
 * 亮色为 V1 原稿调色板；暗色经 `body[theme-mode='dark']` 局部覆盖，局部变量统一 `--mb-` 前缀。
 */

/** 弹窗主体：金棕渐变背景容器，定义局部主题变量（明暗两套） */
export const StyledMembershipModal = styled(Modal)`
  &&& .ant-modal-content {
    padding: 0;
    border-radius: 18px;
    overflow: hidden;
    background: linear-gradient(160deg, #f6d9a8 0%, #f3e3c4 30%, #f8ecd7 55%, #fdf8ef 100%);
  }
  &&& .ant-modal-content .ant-modal-header {
    padding: 0;
    margin: 0;
    background: transparent;
    border-bottom: none;
  }
  &&& .ant-modal-content .ant-modal-body {
    padding: 0;
  }
  &&& .ant-modal-content .ant-modal-footer {
    margin: 0;
    padding: 0;
    border-top: none;
  }
  .ant-modal-close {
    top: 14px;
    inset-inline-end: 16px;
    color: rgba(113, 56, 20, 0.6);
    &:hover {
      color: rgba(113, 56, 20, 0.9);
      background: rgba(113, 56, 20, 0.08);
    }
  }

  /* 深色覆盖：浅色规则用 &&& 叠加到 (0,4,0)，这里必须同等叠加 + body 属性选择器才能胜出 (0,5,0)。
     &&& 必须写在属性选择器之后、嵌套块之外；写成 body[...] & { &&& ... } 会把 & 展开成完整父选择器串，生成无法匹配的选择器 */
  body[theme-mode='dark'] &&& .ant-modal-content {
    background: linear-gradient(160deg, #3a2c17 0%, #33291a 40%, #2a2320 100%);
  }

  body[theme-mode='dark'] &&& .ant-modal-close {
    color: rgba(232, 201, 160, 0.6);
    &:hover {
      color: rgba(232, 201, 160, 0.9);
      background: rgba(232, 201, 160, 0.08);
    }
  }
`

/** 弹窗内容根容器：定义局部变量，纵向布局；整体滚动容器 */
export const MembershipBody = styled.div`
  --mb-panel: #ffffff;
  --mb-text: #1f2329;
  --mb-text-2: #646a73;
  --mb-text-3: #8f959e;
  --mb-border: #e5e6eb;
  --mb-gold-1: #f8ecd7;
  --mb-gold-text: #713814;
  --mb-gold-text-2: rgba(113, 56, 20, 0.6);
  --mb-gold-line: #d6ab88;
  --mb-model-text: #8f6547;
  --mb-pink: #ff3466;
  --mb-orange: #f77a1d;
  --mb-orange-h: #e26b13;
  --mb-red: #ec3a41;
  --mb-hover: #f2f3f5;
  --mb-card-from: #fdf6e8;
  --mb-card-to: #f8ecd7;
  --mb-card-brd: rgba(172, 92, 34, 0.25);
  --mb-card-on-from: #ffe9c2;
  --mb-card-on-to: #fbd9a0;
  --mb-card-on-brd: #ac5c22;
  --mb-title-1: #603213;
  --mb-title-2: #ac5c22;
  --mb-info-tip: rgba(0, 0, 0, 0.7);

  body[theme-mode='dark'] & {
    --mb-panel: #232429;
    --mb-text: #e8eaee;
    --mb-text-2: #a6aab4;
    --mb-text-3: #7c8089;
    --mb-border: #33353b;
    --mb-gold-1: #33291a;
    --mb-gold-text: #e8c9a0;
    --mb-gold-text-2: rgba(232, 201, 160, 0.6);
    --mb-gold-line: #8a6f4a;
    --mb-model-text: rgba(232, 201, 160, 0.6);
    --mb-pink: #ff5c82;
    --mb-orange: #ff8b33;
    --mb-orange-h: #ff9c4d;
    --mb-red: #ff6b74;
    --mb-hover: #2a2b32;
    --mb-card-from: #3a2f1d;
    --mb-card-to: #33291a;
    --mb-card-brd: rgba(232, 201, 160, 0.25);
    --mb-card-on-from: #5a4526;
    --mb-card-on-to: #4a3a20;
    --mb-card-on-brd: #f7b45c;
    --mb-title-1: #e8c9a0;
    --mb-title-2: #f7b45c;
    --mb-info-tip: #a6aab4;
  }

  /* 缩放基准：随视口宽度等比变化（1200px 视口 = 1 基准），所有字号/间距/卡片尺寸以此为单位，
     保证窗口缩小时文字与布局同步缩小，而不是只有弹窗变小、内容不变。
     必须是「纯数」：calc() 不支持 长度÷长度，因此用 tan(atan2()) 技巧让 100vw 与 1200px 单位相消，
     得到无量纲比值；再用 clamp 限制在 [0.72, 1] 保证极小窗口下可读 */
  --mb-u: clamp(0.72, tan(atan2(100vw, 1200px)), 1);

  position: relative;
  padding: calc(28px * var(--mb-u)) calc(36px * var(--mb-u)) calc(32px * var(--mb-u));
  display: flex;
  flex-direction: column;
  color: var(--mb-text);
  /* 高度由内容撑开，上限跟随窗口比例，避免撑破 antd wrap 层产生第二滚动条。
     本层只做高度容器，滚动交给内部各栏（PlanMenu / ModelList） */
  max-height: min(88vh, 820px);
  overflow: hidden;

  /* 右上角金色皇冠装饰（V1 稿 .deco）：纯视觉、不拦截交互，绘制于内容之上但仅占据信息条右侧留白 */
  &::after {
    content: '';
    position: absolute;
    right: 60px;
    top: -30px;
    width: 150px;
    height: 120px;
    opacity: 0.9;
    pointer-events: none;
    background: radial-gradient(circle at 60% 40%, #ffd9a0 0 18%, transparent 19%),
      conic-gradient(from 200deg at 50% 60%, #f7b45c, #e8890c, #ffd9a0, #f7b45c);
    clip-path: polygon(50% 0, 78% 22%, 100% 40%, 82% 62%, 64% 100%, 50% 78%, 36% 100%, 18% 62%, 0 40%, 22% 22%);
    filter: blur(0.3px);
  }
`

/** 顶部用户信息条 */
export const InfoBar = styled.div`
  display: flex;
  align-items: center;
  gap: calc(18px * var(--mb-u));
  margin-bottom: calc(20px * var(--mb-u));
  flex-shrink: 0;
  .avatar {
    width: calc(58px * var(--mb-u));
    height: calc(58px * var(--mb-u));
    border-radius: 50%;
    background: var(--color-primary);
    border: 2px solid #fff;
    color: #fff;
    font-size: calc(20px * var(--mb-u));
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    flex-shrink: 0;
    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }
  .name {
    font-size: calc(18px * var(--mb-u));
    font-weight: 600;
    /* 信息条位于弹窗顶部最浅的金色渐变区，--mb-gold-text 对比度不足，局部加深 */
    color: #4a2410;
    margin-bottom: calc(8px * var(--mb-u));
    .num {
      font-size: calc(14px * var(--mb-u));
      font-weight: 400;
      color: rgba(74, 36, 16, 0.7);
      margin-left: calc(6px * var(--mb-u));
    }
  }
  body[theme-mode='dark'] & .name {
    color: var(--mb-gold-text);
    .num {
      color: var(--mb-gold-text-2);
    }
  }
  .tip {
    font-size: calc(13px * var(--mb-u));
    color: var(--mb-info-tip);
    .date {
      margin: 0 calc(6px * var(--mb-u));
      font-weight: 600;
      &.ok {
        color: var(--mb-orange);
      }
      &.end {
        color: var(--mb-red);
      }
    }
  }
`

/** 主体双栏容器 */
export const MainBox = styled.div`
  display: flex;
  gap: calc(16px * var(--mb-u));
  flex: 1;
  min-height: 0;
`

/** 左右两栏共用的卡片外观（金→白渐变 + 阴影） */
export const ColumnCard = styled.div`
  background: linear-gradient(180deg, var(--mb-gold-1) 0%, var(--mb-panel) 22%);
  border-radius: calc(12px * var(--mb-u));
  box-shadow: 0 0 12px rgba(42, 20, 6, 0.1);
  body[theme-mode='dark'] & {
    box-shadow: 0 0 12px rgba(0, 0, 0, 0.4);
  }
`

/** 金色渐变标题 */
export const GoldTitle = styled.div`
  width: fit-content;
  font-size: calc(19px * var(--mb-u));
  font-weight: 600;
  background: linear-gradient(90deg, var(--mb-title-1), var(--mb-title-2));
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
`

/** 左栏：会员权益 */
export const BenefitCol = styled(ColumnCard)`
  width: clamp(220px, 28%, 300px);
  flex-shrink: 0;
  padding: calc(20px * var(--mb-u)) 0 calc(20px * var(--mb-u)) calc(26px * var(--mb-u));
  display: flex;
  flex-direction: column;
  .sub {
    margin: calc(10px * var(--mb-u)) 0 calc(18px * var(--mb-u));
    font-size: calc(13px * var(--mb-u));
    color: var(--mb-gold-text-2);
    padding-right: calc(26px * var(--mb-u));
  }
  .sub2 {
    margin-bottom: calc(16px * var(--mb-u));
    font-size: calc(15px * var(--mb-u));
    font-weight: 600;
    color: var(--mb-gold-text);
    padding-right: calc(26px * var(--mb-u));
  }
`

/** 会员专享模型列表（可滚动） */
export const ModelList = styled.div`
  margin-right: calc(10px * var(--mb-u));
  padding-right: calc(14px * var(--mb-u));
  overflow-y: auto;
  flex: 1;
  min-height: 0;
  scrollbar-width: thin;
  &::-webkit-scrollbar {
    width: 8px;
  }
  &::-webkit-scrollbar-thumb {
    background: rgba(113, 56, 20, 0.15);
    border-radius: 4px;
  }
`

export const ModelItem = styled.div`
  display: flex;
  align-items: center;
  gap: calc(10px * var(--mb-u));
  margin-bottom: calc(15px * var(--mb-u));
  font-size: calc(13px * var(--mb-u));
  color: var(--mb-model-text);
  &:last-child {
    margin-bottom: 0;
  }
  .tick {
    color: var(--mb-gold-line);
    font-size: calc(12px * var(--mb-u));
    flex-shrink: 0;
  }
  .nm {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: calc(150px * var(--mb-u));
  }
  .free {
    margin-left: calc(4px * var(--mb-u));
    flex-shrink: 0;
    min-width: calc(40px * var(--mb-u));
    height: calc(20px * var(--mb-u));
    padding: 0 calc(4px * var(--mb-u));
    border-radius: 4px;
    background: linear-gradient(90deg, #3ef393, #00e8e8);
    color: #003;
    font-size: calc(11px * var(--mb-u));
    display: flex;
    align-items: center;
    justify-content: center;
  }
`

/** 右栏：会员套餐 */
export const PlanCol = styled(ColumnCard)`
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
`

export const PlanMenu = styled.div`
  padding: calc(20px * var(--mb-u)) calc(28px * var(--mb-u));
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
`

/** 套餐卡列表 */
export const PlanCards = styled.div`
  display: flex;
  gap: clamp(12px, 2.4vw, 28px);
  justify-content: center;
  margin: calc(26px * var(--mb-u)) 0 calc(20px * var(--mb-u));
`

export const PlanCard = styled.div<{ $checked: boolean }>`
  position: relative;
  width: clamp(140px, 15vw, 180px);
  height: calc(150px * var(--mb-u));
  border-radius: 8px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: calc(8px * var(--mb-u));
  color: var(--mb-gold-text);
  background: linear-gradient(180deg, var(--mb-card-from), var(--mb-card-to));
  border: 1px solid var(--mb-card-brd);
  transition: all 0.2s;
  user-select: none;
  &:hover {
    transform: translateY(-2px);
  }
  ${({ $checked }) =>
    $checked
      ? `background: linear-gradient(180deg, var(--mb-card-on-from), var(--mb-card-on-to)); border-color: var(--mb-card-on-brd); box-shadow: 0 0 6px rgba(57, 26, 6, 0.18);`
      : ''}
  .tag {
    position: absolute;
    left: 0;
    top: calc(-12px * var(--mb-u));
    padding: 0 calc(12px * var(--mb-u));
    height: calc(24px * var(--mb-u));
    line-height: calc(24px * var(--mb-u));
    border-radius: 12px 0 12px 0;
    background: var(--mb-pink);
    color: #fff;
    font-size: calc(12px * var(--mb-u));
    white-space: nowrap;
  }
  .nm {
    font-size: calc(21px * var(--mb-u));
    font-weight: 600;
  }
  .price {
    font-size: calc(14px * var(--mb-u));
    font-weight: 700;
    b {
      font-size: calc(26px * var(--mb-u));
    }
  }
  del {
    font-size: calc(15px * var(--mb-u));
    color: var(--mb-gold-text-2);
  }
`

/**
 * 支付平台行右侧的弱提示：一行灰字 + 《购买须知》入口（与《免责协议》同为主题蓝链接），
 * 点击从弹窗底部滑出「温馨提示」全文抽屉，不占主流程空间。
 */
export const PayHint = styled.div`
  display: inline-flex;
  align-items: center;
  gap: calc(5px * var(--mb-u));
  font-size: calc(11.5px * var(--mb-u));
  color: var(--mb-text-3);
  white-space: nowrap;
  .anticon {
    opacity: 0.75;
    flex-shrink: 0;
  }
  span.link {
    color: var(--color-primary);
    cursor: pointer;
    &:hover {
      opacity: 0.85;
    }
  }
`

/**
 * 《温馨提示》全文抽屉：从会员弹窗底部滑出，遮罩覆盖弹窗内容。
 * 完整保留 4 条原文（含可点击的「刷新」），「不退款」条款红字。
 */
export const NoticeSheet = styled.div`
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: flex-end;
  background: rgba(15, 23, 42, 0.45);
  border-radius: 18px;
  animation: mb-ns-fade 0.18s ease;
  @keyframes mb-ns-fade {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
  .box {
    width: 100%;
    max-height: 85%;
    overflow-y: auto;
    padding: calc(20px * var(--mb-u)) calc(28px * var(--mb-u)) calc(22px * var(--mb-u));
    background: var(--mb-panel);
    border-top: 1px solid var(--mb-border);
    border-radius: 0 0 18px 18px;
    animation: mb-ns-up 0.22s ease;
    @keyframes mb-ns-up {
      from {
        transform: translateY(16px);
        opacity: 0;
      }
      to {
        transform: none;
        opacity: 1;
      }
    }
  }
  h5 {
    display: flex;
    align-items: center;
    gap: calc(8px * var(--mb-u));
    margin: 0 0 calc(12px * var(--mb-u));
    font-size: calc(14px * var(--mb-u));
    font-weight: 600;
    color: var(--mb-text);
    .anticon {
      color: var(--color-primary);
    }
    .x {
      margin-left: auto;
      width: 26px;
      height: 26px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--mb-text-3);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      &:hover {
        background: var(--mb-hover);
        color: var(--mb-text);
      }
    }
  }
  .row {
    display: flex;
    gap: calc(10px * var(--mb-u));
    padding: calc(8px * var(--mb-u)) 0;
    font-size: calc(12.5px * var(--mb-u));
    line-height: 1.8;
    color: var(--mb-text-2);
    border-top: 1px solid var(--mb-border);
    h5 + & {
      border-top: none;
    }
    .anticon {
      margin-top: calc(4px * var(--mb-u));
      color: var(--mb-gold-line);
      flex-shrink: 0;
    }
    b {
      color: var(--mb-text);
      font-weight: 600;
    }
    &.warn b,
    &.warn strong {
      color: var(--mb-red);
    }
    span.link {
      color: var(--color-primary);
      cursor: pointer;
      &:hover {
        opacity: 0.85;
      }
    }
  }
`

/** 支付平台行 */
export const PayRow = styled.div`
  margin-top: calc(22px * var(--mb-u));
  display: flex;
  align-items: center;
  gap: calc(20px * var(--mb-u));
  flex-wrap: wrap;
  .lb {
    font-size: calc(14px * var(--mb-u));
    color: var(--mb-text-2);
  }
`

/** 支付平台（白卡 + 深色品牌 logo，选中角标在右上，与充值模块一致） */
export const PayItem = styled.div<{ $checked: boolean }>`
  position: relative;
  cursor: pointer;
  user-select: none;
  .inner {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: calc(130px * var(--mb-u));
    height: calc(56px * var(--mb-u));
    box-sizing: border-box;
    flex-shrink: 0;
    background: var(--mb-panel);
    border: 1px solid var(--mb-border);
    border-radius: 6px;
    transition: border-color 0.2s;
    ${({ $checked }) => ($checked ? 'border-color: var(--color-primary);' : '')}
    &::after {
      content: '✓';
      position: absolute;
      right: -1px;
      top: -1px;
      width: 16px;
      height: 16px;
      border-radius: 0 6px 0 6px;
      background: var(--color-primary);
      color: #fff;
      font-size: 10px;
      display: ${({ $checked }) => ($checked ? 'flex' : 'none')};
      align-items: center;
      justify-content: center;
    }
  }
  .logo {
    display: inline-flex;
    align-items: center;
    padding: calc(6px * var(--mb-u)) calc(14px * var(--mb-u));
    border-radius: 4px;
    background: ${({ $checked }) => ($checked ? 'var(--color-primary)' : '#101828')};
    color: #fff;
    font-size: calc(15px * var(--mb-u));
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.5px;
    transition: background 0.2s;
    .mark {
      font-weight: 900;
      margin-right: calc(5px * var(--mb-u));
    }
    .pay {
      font-weight: 600;
    }
    &.sunrate {
      font-style: italic;
      letter-spacing: 1px;
      padding: calc(7px * var(--mb-u)) calc(16px * var(--mb-u));
    }
  }
`

/** 底部结算条 */
export const FooterBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 calc(28px * var(--mb-u));
  height: calc(74px * var(--mb-u));
  flex-shrink: 0;
  box-shadow: 0 -2px 2px rgba(16, 23, 61, 0.06);
  background: var(--mb-panel);
  border-radius: 0 0 calc(12px * var(--mb-u)) calc(12px * var(--mb-u));
  .cash {
    font-size: calc(15px * var(--mb-u));
    color: var(--mb-text);
    b {
      font-size: calc(26px * var(--mb-u));
      color: var(--mb-pink);
      font-weight: 700;
    }
    .fee {
      font-size: calc(12px * var(--mb-u));
      color: var(--mb-text-3);
      margin-left: calc(6px * var(--mb-u));
    }
  }
  .r {
    display: flex;
    align-items: center;
    gap: calc(14px * var(--mb-u));
  }
  .agree {
    display: flex;
    align-items: center;
    gap: calc(6px * var(--mb-u));
    font-size: calc(13px * var(--mb-u));
    color: var(--mb-text-2);
    cursor: pointer;
    user-select: none;
    a,
    span.link {
      color: var(--color-primary);
      cursor: pointer;
    }
  }
`

export const ConfirmButton = styled.button`
  width: calc(150px * var(--mb-u));
  height: calc(52px * var(--mb-u));
  border: none;
  border-radius: 8px;
  background: var(--mb-orange);
  color: #fff;
  font-size: calc(15px * var(--mb-u));
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: calc(3px * var(--mb-u));
  small {
    font-size: calc(11px * var(--mb-u));
    opacity: 0.9;
  }
  &:hover:not(:disabled) {
    background: var(--mb-orange-h);
  }
  &:disabled {
    background: #ccd0d6;
    cursor: not-allowed;
    body[theme-mode='dark'] & {
      background: #3a3b41;
      color: #7c8089;
    }
  }
`

/** 等待支付 / 微信扫码 / 应用内支付页视图容器 */
export const PayViewBox = styled.div`
  padding: 14px 16px 16px;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  /* 极端矮窗口下的兜底：视图内部滚动，而不是把按钮挤出弹窗 */
  overflow-y: auto;
  color: var(--mb-gold-text);
`

/** 微信扫码支付视图 */
export const WxPayBox = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  width: 100%;
  flex: 1;
  min-height: 0;
  .amount-box {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    font-size: 14px;
    color: var(--mb-gold-text);
    .money {
      color: var(--mb-red);
      font-size: 30px;
      font-weight: 700;
    }
    .scan-tip {
      font-size: 12px;
      color: var(--mb-gold-text-2);
    }
  }
  .pay-info {
    display: flex;
    gap: 24px;
    align-items: flex-start;
  }
  .qrcode-box {
    position: relative;
    width: 200px;
    height: 200px;
    padding: 10px;
    background: #fff;
    border-radius: 8px;
    flex-shrink: 0;
    img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    &.expired::after {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: 8px;
      background: rgba(0, 0, 0, 0.7);
    }
  }
  .right {
    display: flex;
    flex-direction: column;
    gap: 10px;
    font-size: 13px;
    color: var(--mb-gold-text-2);
    .countdown {
      line-height: 1.7;
      .hl {
        color: var(--mb-red);
        font-weight: 600;
      }
    }
    .item b {
      color: var(--mb-gold-text);
      font-weight: 500;
    }
  }
  .paid {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    flex: 1;
    .ok {
      width: 52px;
      height: 52px;
      border-radius: 50%;
      background: var(--color-status-success);
      color: #fff;
      font-size: 26px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    h4 {
      font-size: 16px;
      color: var(--mb-gold-text);
    }
    .tip {
      font-size: 12px;
      color: var(--mb-gold-text-2);
    }
  }
`

/**
 * 应用内支付页面板（token plan 式）：顶部导航工具条 + 下方 webview 页面区。
 * 弹性高度：优先占满弹窗余量，矮窗口下压缩自身而不是把底部按钮挤出弹窗。
 */
export const PayPagePanel = styled.div`
  display: flex;
  flex-direction: column;
  width: 100%;
  flex: 1 1 auto;
  min-height: 320px;
  max-height: 560px;
  border: 1px solid var(--mb-border);
  border-radius: 8px;
  overflow: hidden;
  background: #fff;
`

/** 支付页导航工具条（后退 / 前进 / 刷新，样式对齐 token plan ButtonsGroup，取会员金色主题变量） */
export const PayToolbar = styled.div`
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
  padding: 4px 6px;
  background: var(--mb-gold-1);
  border-bottom: 1px solid var(--mb-border);
  .btn {
    cursor: pointer;
    width: 30px;
    height: 30px;
    border-radius: 5px;
    display: flex;
    justify-content: center;
    align-items: center;
    color: var(--mb-gold-text-2);
    transition: all 0.2s ease;
    font-size: 14px;
    &:hover {
      color: var(--mb-gold-text);
      background: var(--mb-panel);
    }
  }
`

/** 应用内支付页容器（webview 承载 zfb 表单 / sunrate 收银台），置于 PayPagePanel 内 */
export const PayWebviewBox = styled.div`
  position: relative;
  width: 100%;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
  background: #fff;
  webview {
    width: 100%;
    height: 100%;
    display: inline-flex;
    background: #fff;
  }
  .loading-mask {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(255, 255, 255, 0.9);
  }
`

/** 应用内支付页的到账确认状态条 */
export const PayStatusBox = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
  padding: 8px 14px;
  border: 1px solid var(--mb-border);
  border-radius: 8px;
  background: var(--mb-panel);
  font-size: 13px;
  color: var(--mb-text-2);
  line-height: 1.6;
  width: 100%;
  flex-shrink: 0;
  &.idle {
    border-color: var(--mb-orange);
  }
  .icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    font-size: 14px;
    font-weight: 700;
  }
  .text {
    flex: 1;
    min-width: 0;
  }
`

/** 等待支付 / 支付结果视图底部按钮行：常驻弹窗底部，不被内容挤压 */
export const PayActions = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 12px;
  width: 100%;
  flex-shrink: 0;
  margin-top: auto;
  padding-top: 4px;
`

export const ActionButton = styled.button<{ $primary?: boolean }>`
  min-width: 148px;
  height: 40px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  padding: 0 22px;
  border: 1px solid var(--mb-gold-line);
  background: var(--mb-panel);
  color: var(--mb-gold-text);
  box-shadow: 0 2px 8px rgba(42, 20, 6, 0.08);
  transition:
    background 0.2s,
    border-color 0.2s,
    box-shadow 0.2s,
    transform 0.1s;
  &:hover {
    background: var(--mb-gold-1);
    border-color: var(--mb-gold-line);
  }
  &:active {
    transform: translateY(1px);
  }
  body[theme-mode='dark'] & {
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
  }
  ${({ $primary }) =>
    $primary
      ? `background: linear-gradient(135deg, var(--mb-orange), var(--mb-orange-h)); border-color: transparent; color: #fff; box-shadow: 0 4px 12px rgba(247, 122, 29, 0.35); &:hover { filter: brightness(1.06); background: linear-gradient(135deg, var(--mb-orange), var(--mb-orange-h)); }`
      : ''}
`

/** 订单号信息行 */
export const ResultBox = styled.div`
  width: 100%;
  padding: 2px 0;
  flex-shrink: 0;
  .item {
    font-size: 13px;
    color: var(--mb-gold-text-2);
    line-height: 1.9;
    text-align: center;
    b {
      color: var(--mb-gold-text);
      font-weight: 600;
      letter-spacing: 0.2px;
    }
  }
  .tip {
    font-size: 13px;
    color: var(--mb-gold-text-2);
    text-align: center;
    line-height: 1.8;
  }
`

export const EmptyText = styled.div`
  padding: 20px;
  text-align: center;
  color: var(--mb-gold-text-2);
  font-size: 13px;
`

/**
 * 免责声明沉浸阅读浮层（V4 方案）
 * 视觉规格来源：docs/桌面端免责声明展示改造/样式方案V4-沉浸阅读浮层.html
 * 全屏毛玻璃遮罩 + 纸张质感阅读卡；亮色纸白、暗色深棕，变量沿用 --mb- 前缀。
 */

/** 全屏遮罩：毛玻璃 + 居中定位 */
export const DisclaimerOverlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 1100;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(31, 35, 41, 0.45);
  backdrop-filter: blur(6px);
  animation: mb-dr-fade 0.2s ease;
  @keyframes mb-dr-fade {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
  body[theme-mode='dark'] & {
    background: rgba(0, 0, 0, 0.6);
  }
`

/** 阅读卡片：纸张质感容器 */
export const DisclaimerCard = styled.div`
  --dr-bg: #fbfaf7;
  --dr-brd: #eee6d8;
  --dr-text: #1f2329;
  --dr-text-2: #646a73;
  --dr-text-3: #8f959e;
  --dr-gold: #d98b3f;
  --dr-gold-2: #e2a35b;
  display: flex;
  flex-direction: column;
  width: 720px;
  max-width: calc(100% - 48px);
  height: min(82vh, 720px);
  background: var(--dr-bg);
  border: 1px solid var(--dr-brd);
  border-radius: 16px;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.28);
  overflow: hidden;
  color: var(--dr-text);
  animation: mb-dr-rise 0.24s ease;
  @keyframes mb-dr-rise {
    from {
      transform: translateY(14px);
      opacity: 0;
    }
    to {
      transform: translateY(0);
      opacity: 1;
    }
  }
  body[theme-mode='dark'] & {
    --dr-bg: #26221b;
    --dr-brd: #3a332a;
    --dr-text: #e8eaee;
    --dr-text-2: #9aa4b2;
    --dr-text-3: #6b7280;
  }
`

/** 卡片头部：居中书卷式标题 + 金色分隔线 + 关闭按钮 */
export const DisclaimerHeader = styled.div`
  position: relative;
  flex-shrink: 0;
  text-align: center;
  padding: 26px 60px 18px;
  border-bottom: 1px solid var(--dr-brd);
  .kicker {
    font-size: 11px;
    letter-spacing: 3px;
    color: var(--dr-text-3);
    margin-bottom: 6px;
  }
  h2 {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 2px;
    color: var(--dr-text);
    margin: 0;
  }
  .rule {
    width: 44px;
    height: 3px;
    border-radius: 2px;
    background: linear-gradient(90deg, var(--dr-gold-2), var(--dr-gold));
    margin: 12px auto 0;
  }
  .x {
    position: absolute;
    top: 14px;
    right: 14px;
    width: 30px;
    height: 30px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--dr-text-3);
    font-size: 17px;
    line-height: 1;
    cursor: pointer;
    &:hover {
      background: rgba(127, 127, 127, 0.12);
      color: var(--dr-text);
    }
  }
`

/** 卡片正文：可滚动阅读区，内嵌 .ql-editor 富文本排版 */
export const DisclaimerBody = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 26px 56px 34px;
  &::-webkit-scrollbar {
    width: 6px;
  }
  &::-webkit-scrollbar-thumb {
    background: rgba(127, 127, 127, 0.3);
    border-radius: 3px;
  }

  /* 服务端 Quill 富文本等价排版（网站端 agreement.vue 的 .ql-editor 规格） */
  .ql-editor {
    font-size: 14.5px;
    line-height: 2;
    color: var(--dr-text);
    h1,
    h2,
    h3,
    h4,
    h5,
    h6 {
      font-weight: 700;
      color: var(--dr-text);
      margin: 26px 0 10px;
      letter-spacing: 1px;
    }
    h1 {
      font-size: 18px;
    }
    h2 {
      font-size: 16px;
    }
    h3,
    h4,
    h5,
    h6 {
      font-size: 15px;
    }
    h1:first-child,
    h2:first-child,
    h3:first-child {
      margin-top: 0;
    }
    h2::before {
      content: '';
      display: inline-block;
      width: 4px;
      height: 14px;
      border-radius: 2px;
      background: linear-gradient(180deg, var(--dr-gold-2), var(--dr-gold));
      margin-right: 8px;
      vertical-align: -1px;
    }
    p {
      margin: 0 0 12px;
      text-align: justify;
    }
    ol,
    ul {
      padding-left: 24px;
      margin: 0 0 12px;
    }
    li {
      margin-bottom: 7px;
    }
    strong,
    b {
      color: #b06a24;
      font-weight: 600;
    }
    a {
      color: #2b6de8;
      text-decoration: none;
      cursor: pointer;
      &:hover {
        text-decoration: underline;
      }
    }
    blockquote {
      border-left: 3px solid #d9b98a;
      padding: 8px 16px;
      margin: 0 0 14px;
      color: var(--dr-text-2);
      background: rgba(217, 139, 63, 0.07);
      border-radius: 0 8px 8px 0;
    }
  }
  body[theme-mode='dark'] & .ql-editor {
    strong,
    b {
      color: var(--dr-gold-2);
    }
    a {
      color: #6ba1ff;
    }
  }
`

/** 加载 / 失败状态区 */
export const DisclaimerState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 60px 0;
  color: var(--dr-text-3);
  font-size: 13px;
  .spin {
    width: 26px;
    height: 26px;
    border: 3px solid var(--dr-brd);
    border-top-color: var(--dr-gold);
    border-radius: 50%;
    animation: mb-dr-rot 0.8s linear infinite;
  }
  @keyframes mb-dr-rot {
    to {
      transform: rotate(360deg);
    }
  }
  .warn {
    font-size: 26px;
  }
  .retry {
    margin-top: 6px;
    border: 1px solid var(--dr-brd);
    background: transparent;
    color: var(--dr-text-2);
    font-size: 12px;
    border-radius: 8px;
    padding: 6px 16px;
    cursor: pointer;
    &:hover {
      color: var(--dr-text);
      border-color: var(--dr-text-3);
    }
  }
`

/** 卡片底部操作条 */
export const DisclaimerFooter = styled.div`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 24px;
  border-top: 1px solid var(--dr-brd);
  background: var(--dr-bg);
  .step {
    font-size: 11px;
    color: var(--dr-text-3);
  }
  .sp {
    margin-left: auto;
  }
`

/** 「我已阅读并同意」金色主按钮 */
export const DisclaimerAgreeButton = styled.button`
  border: none;
  border-radius: 8px;
  padding: 9px 24px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  background: linear-gradient(135deg, #f0b269, #d98b3f);
  color: #fff;
  &:hover:not(:disabled) {
    filter: brightness(1.06);
  }
  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`
