import { Modal } from 'antd'
import styled from 'styled-components'

/**
 * 账户充值弹窗样式（V1 · 网站原版复刻）
 * 900px 宽 / 横排标签 / 红色票券 / 灰底支付卡 / 底部结算条 / 亮暗主题
 * 颜色统一取自 assets/styles/color.css 的 CSS 变量，随主题自动切换。
 */
export const StyledRechargeModal = styled(Modal)`
  &&& .ant-modal-content {
    padding: 0;
    border-radius: 12px;
    overflow: hidden;
    background: var(--color-background);
  }
  &&& .ant-modal-content .ant-modal-header {
    padding: 18px 24px 6px;
    margin: 0;
    background: transparent;
    border-bottom: none;
  }
  &&& .ant-modal-content .ant-modal-body {
    padding: 14px 24px 8px;
    max-height: min(78vh, 720px);
    max-width: 100%;
    overflow: auto;
  }
  &&& .ant-modal-content .ant-modal-footer {
    margin: 0;
    padding: 0;
    border-top: none;
  }
  .ant-modal-title {
    font-size: 16px;
    font-weight: 600;
    color: var(--color-text-1);
  }
  .ant-modal-close {
    top: 14px;
    inset-inline-end: 16px;
    color: var(--color-text-3);
  }
`

/** 行：横排标签 + 内容 */
export const Row = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 16px;
  margin-bottom: 22px;
  .label {
    width: 84px;
    flex-shrink: 0;
    font-size: 13px;
    color: var(--color-text-2);
    line-height: 40px;
  }
  .label.plain {
    line-height: normal;
    padding-top: 2px;
  }
  .body {
    flex: 1;
    min-width: 0;
  }
`

/** 充值额度档位 */
export const CoinList = styled.div`
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
`

export const CoinItem = styled.div<{ $checked: boolean }>`
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 22px;
  border-radius: 6px;
  background: ${({ $checked }) =>
    `color-mix(in srgb, var(--color-status-warning) ${$checked ? 24 : 12}%, transparent)`};
  border: 1px solid transparent;
  cursor: pointer;
  user-select: none;
  transition: filter 0.15s;
  &:hover {
    filter: brightness(0.98);
  }
  border-color: ${({ $checked }) =>
    $checked ? 'var(--color-status-warning)' : 'color-mix(in srgb, var(--color-status-warning) 35%, transparent)'};
  .cicon {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--color-status-warning);
    color: #fff;
    font-size: 11px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 700;
  }
  .num {
    color: var(--color-status-warning);
    font-size: 14px;
    font-weight: 600;
  }
  &::after {
    content: '✓';
    position: absolute;
    right: -1px;
    bottom: -1px;
    width: 16px;
    height: 16px;
    border-radius: 6px 0 6px 0;
    background: var(--color-status-warning);
    color: #fff;
    font-size: 10px;
    display: ${({ $checked }) => ($checked ? 'flex' : 'none')};
    align-items: center;
    justify-content: center;
  }
`

/** 自定义额度输入框 */
export const CustomBox = styled.div`
  display: flex;
  align-items: center;
  width: 320px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  overflow: hidden;
  background: var(--color-background);
  &:focus-within {
    border-color: var(--color-primary);
  }
  input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    color: var(--color-text-1);
    font-size: 13px;
    padding: 0 12px;
    height: 38px;
  }
  .suffix {
    width: 56px;
    height: 38px;
    line-height: 38px;
    text-align: center;
    border-left: 1px solid var(--color-border);
    background: var(--color-background-soft);
    color: var(--color-text-2);
    font-size: 13px;
  }
`

export const Divider = styled.div`
  height: 1px;
  background: var(--color-border);
  margin: 2px 0 20px;
`

/** 代金券区 */
export const CouponHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  .tip {
    color: var(--color-error);
    font-size: 13px;
  }
  .link {
    color: var(--color-primary);
    font-size: 12px;
    cursor: pointer;
    &:hover {
      opacity: 0.85;
    }
  }
`

export const CouponList = styled.div`
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  background: var(--color-background-soft);
  border-radius: 8px;
  padding: 14px;
`

export const CouponItem = styled.div<{ $checked: boolean }>`
  position: relative;
  width: 250px;
  height: 76px;
  border-radius: 8px;
  background: linear-gradient(135deg, #ff5b6a, #f0304a);
  display: flex;
  overflow: hidden;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(240, 48, 74, 0.25);
  outline: 2px solid ${({ $checked }) => ($checked ? 'var(--color-primary)' : 'transparent')};
  outline-offset: 2px;
  .left {
    width: 88px;
    flex-shrink: 0;
    background: rgba(255, 255, 255, 0.92);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    position: relative;
    &::before,
    &::after {
      content: '';
      position: absolute;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--color-background-soft);
      right: -5px;
    }
    &::before {
      top: -5px;
    }
    &::after {
      bottom: -5px;
    }
    .cash {
      color: #f0304a;
      font-size: 20px;
      font-weight: 700;
    }
    .thr {
      color: #f0304a;
      font-size: 10px;
      padding: 0 4px;
      text-align: center;
    }
  }
  .right {
    flex: 1;
    padding: 10px 12px;
    color: #fff;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 6px;
    min-width: 0;
    .code {
      font-size: 10px;
      opacity: 0.95;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .date {
      font-size: 10px;
      opacity: 0.85;
    }
  }
  &::after {
    content: '✓';
    position: absolute;
    right: 6px;
    top: 6px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: #fff;
    color: #f0304a;
    font-size: 10px;
    display: ${({ $checked }) => ($checked ? 'flex' : 'none')};
    align-items: center;
    justify-content: center;
    font-weight: 700;
  }
`

/** 支付平台（白卡 + 深色品牌 logo，选中角标在右上） */
export const PayList = styled.div`
  display: flex;
  gap: 24px;
  flex-wrap: wrap;
`

export const PayItem = styled.div<{ $checked: boolean }>`
  cursor: pointer;
  .inner {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    background: ${({ $checked }) =>
      $checked ? 'color-mix(in srgb, var(--color-primary) 14%, var(--color-background))' : 'var(--color-background)'};
    border: 1px solid var(--color-text-3);
    border-radius: 6px;
    width: 140px;
    height: 56px;
    box-sizing: border-box;
    flex-shrink: 0;
    transition: border-color 0.2s, background 0.2s;
    ${({ $checked }) => ($checked ? `border-color: var(--color-primary);` : '')}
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
    background: #101828;
    color: #fff;
    padding: 6px 14px;
    border-radius: 4px;
    font-size: 15px;
    font-weight: 800;
    letter-spacing: 0.5px;
    line-height: 1;
    transition: background 0.2s;
    .mark {
      font-weight: 900;
      margin-right: 5px;
    }
    .pay {
      font-weight: 600;
    }
    &.sunrate {
      font-style: italic;
      letter-spacing: 1px;
      padding: 7px 16px;
    }
    body[theme-mode='dark'] & {
      background: #fff;
      color: #101828;
    }
  }
`

/**
 * 应用内支付页面板（token plan 式）：顶部导航工具条 + 下方 webview 页面区。
 * 面板整体圆角描边，内部 PayWebviewBox 不再单独描边。
 */
export const PayPagePanel = styled.div`
  display: flex;
  flex-direction: column;
  width: 100%;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  overflow: hidden;
  background: var(--color-background);
`

/** 支付页导航工具条（后退 / 前进 / 刷新，样式对齐 token plan ButtonsGroup） */
export const PayToolbar = styled.div`
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 5px;
  padding: 4px 6px;
  background: var(--color-background-mute);
  border-bottom: 1px solid var(--color-border);
  .btn {
    cursor: pointer;
    width: 30px;
    height: 30px;
    border-radius: 5px;
    display: flex;
    justify-content: center;
    align-items: center;
    color: var(--color-text-2);
    transition: all 0.2s ease;
    font-size: 14px;
    &:hover {
      color: var(--color-text-1);
      background: var(--color-background-soft);
    }
  }
`

/** 应用内支付页容器（webview 承载） */
export const PayWebviewBox = styled.div`
  position: relative;
  width: 100%;
  height: 480px;
  overflow: hidden;
  background: var(--color-background);
  webview {
    width: 100%;
    height: 100%;
    display: inline-flex;
    background: var(--color-background);
  }
  .loading-mask {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--color-background);
  }
`

/**
 * 应用内支付页的到账确认状态条。
 * 桌面端不依赖第三方回跳落地页，改由自身轮询订单状态，这里向用户同步确认进度。
 */
export const PayStatusBox = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  padding: 10px 14px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-background-soft);
  font-size: 13px;
  color: var(--color-text-2);
  line-height: 1.6;
  &.idle {
    border-color: var(--color-warning, #faad14);
    color: var(--color-text-2);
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

/** 底部结算条 */
export const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 24px;
  background: var(--color-background-soft);
  border-top: 1px solid var(--color-border);
  /* antd .ant-modal-footer 默认 text-align: right，会使较短行右对齐，这里强制左对齐 */
  text-align: left;
  .line {
    font-size: 13px;
    color: var(--color-text-2);
    line-height: 1.9;
    b {
      color: var(--color-text-1);
      font-size: 15px;
    }
    .money {
      color: var(--color-error);
      font-size: 18px;
      font-weight: 700;
    }
    .fee-tip {
      font-size: 11px;
      color: var(--color-text-3);
    }
  }
`

export const ConfirmButton = styled.button`
  min-width: 132px;
  height: 48px;
  border: none;
  border-radius: 8px;
  background: linear-gradient(135deg, #e3c98f, #c9a063);
  color: #fff;
  font-size: 14px;
  line-height: 1.4;
  cursor: pointer;
  padding: 0 22px;
  small {
    display: block;
    font-size: 10px;
    opacity: 0.9;
  }
  &:hover:not(:disabled) {
    background: linear-gradient(135deg, #d8b878, #b8894a);
  }
  &:disabled {
    background: var(--color-background-mute);
    color: var(--color-text-3);
    border: 1px solid var(--color-border);
    cursor: not-allowed;
  }
`

/** 微信支付弹窗内容 */
export const WxPayBox = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
  padding: 8px 0 4px;
  .amount-box {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    font-size: 14px;
    color: var(--color-text-1);
    .money {
      color: var(--color-error);
      font-size: 32px;
      font-weight: 700;
    }
    .scan-tip {
      font-size: 12px;
      color: var(--color-text-2);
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
    background: var(--color-background-soft);
    border-radius: 8px;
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
    color: var(--color-text-2);
    .countdown {
      line-height: 1.7;
      .hl {
        color: var(--color-error);
        font-weight: 600;
      }
    }
    .item b {
      color: var(--color-text-1);
      font-weight: 500;
    }
  }
  .actions {
    display: flex;
    gap: 12px;
    align-items: center;
  }
  .paid {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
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
      color: var(--color-text-1);
    }
    .tip {
      font-size: 12px;
      color: var(--color-text-3);
    }
  }
`

/** 外部支付/直接充值结果 */
export const ResultBox = styled.div`
  padding: 12px 0 4px;
  .tip {
    font-size: 13px;
    color: var(--color-text-2);
    line-height: 1.8;
    margin-bottom: 12px;
  }
  .item {
    font-size: 13px;
    color: var(--color-text-2);
    line-height: 2;
    b {
      color: var(--color-text-1);
    }
  }
`

export const EmptyText = styled.div`
  padding: 20px;
  text-align: center;
  color: var(--color-text-3);
  font-size: 13px;
`
