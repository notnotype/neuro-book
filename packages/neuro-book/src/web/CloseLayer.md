---
标签: [state:inject]
---

# CloseLayer

桌面壳关窗时的“正在关闭”层与宿主自己的询问。行为合同见 [`runtime.browser-host`](../../../../docs/specs/runtime/browser-host.md) 输出 10；询问的先后在 `host/close-query.ts`，层与询问的状态、挡输入的做法在 `host/close-ui.ts`。它是一个独立的 Vue 根：`boot.ts` 在窗口启动之前把它挂到 `body` 下的 `[data-close-root]` 上，不随宿主页与工作台切换卸载，加载页阶段也能显示。普通浏览器里不会有壳的询问，它什么也不画。

## 数据

```ts
type Props = {
    /** 关闭前询问的界面状态（close-ui.ts 的 CloseUi）：层开没开、当前的询问；用户的选择经 `ui.answer` 交回。 */
    ui: CloseUi;
};
```

无 emits、无 slots、无 expose。

## 布局与状态

- **层**：一个模态对话框 `[data-close-layer]`，标题“正在关闭…”，没有按钮，Escape 与点遮罩都不关它。它关完（`closed`）之后把焦点还给盖层之前的位置。
- **询问**：叠在层上的第二个模态对话框 `[data-close-prompt]`（nb-ui 的 `AlertDialog`，角色 `alertdialog`），四种：
  - 关闭前的检查出错：诊断原文收在“详情”（`[data-close-detail]`）里，展开后在 `[data-close-reason]`；
  - 宿主页上未保存的正文会丢失：文件路径列在 `[data-close-items]`；
  - 当前连接的是外部启动的命令行服务（关最后一个桌面窗口时，`tone="neutral"`）：提供“取消”、“一并停止服务”（`alternateLabel`，发 `stop-server`）与“仅关闭窗口”（`confirmLabel`，发 `close`）；
  - 在跑的工作会被中断：各项按窗口语言显示在 `[data-close-items]`，取不到时多一行 `[data-close-uncertain]`。
- 前三种危险确认的按钮是“取消”`[data-alert-cancel]`（打开时的焦点）与“仍然关闭”`[data-alert-confirm]`；外部服务询问是三按钮平分（“取消”、“一并停止服务”、“仅关闭窗口”）。Escape 等于取消（`AlertDialog` 发 `cancel`），点遮罩不关。
- 参与方（例如编辑器）自己的对话框在询问期间打开，同样叠在层上面。
- 桌面窗口的外框（[`DesktopFrame`](DesktopFrame.md)）是例外：询问期间窗口照样能最小化、最大化，再点关闭交给壳。盖层时不给它的根设 `inert`。拖动不行：层的遮罩盖满窗口，浮层都不是拖动区域。

## 隐藏通道理由

- `state:inject`：经 `useText()` 取宿主注入的翻译端口，翻译宿主目录 `nbook.host` 的 `close.*` 与插件交来的工作项文字。
