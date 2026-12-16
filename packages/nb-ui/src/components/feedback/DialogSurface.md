---
标签: [state:local]
验证入口: ModalDialog
---

# DialogSurface（内部零件）

`ModalDialog` 与 `FloatingWindow` 共用的外框：面、标题栏、可滚动正文、页脚、状态行、关闭按钮，以及正文真的滚动起来时才出现的头尾分隔线。不从 `./components` 导出。布局与外观规则写在 [`ModalDialog.md`](ModalDialog.md) 的“布局”一节。

它只画外框，不管定位、叠放、焦点与关闭判定：

- 位置、尺寸与层级由宿主经 `style` 给（宿主用 `dialog-frame.ts` 的尺寸预设算）。
- 关闭按钮与取消按钮只发 `request-close("close-button" | "cancel")`，确认按钮只发 `confirm`；判定、`busy` 拦截与 `update:open` 由宿主做。
- 默认页脚的确认按钮只在宿主给了 `confirmText` 时画；`footer` 插槽、取消按钮与确认按钮都没有时不画页脚。
- 二级的面由宿主传 `nested`（宿主从 `useOverlayLayer` 拿到）。外框自己不读嵌套层数的注入：它读到的是宿主刚提供的值，每一层都会判成二级。
- 窗口的缩放手柄从 `edges` 插槽放进来；`window` 为真时标题栏标为拖动区域、外框带窗口的圆角。
- `flush` 时宿主把面板上的留白换成零（`dialog-frame.ts` 的 `dialogSurfaceStyle`），外框把留白挪到标题栏与页脚上（左右读 `--nb-dialog-pad-inline`，缺省 `--panel-p`），正文不再留给光环的那一圈。
- 页脚按钮平分整行还是靠右：宿主给了 `footerFill` 就照它（`ModalDialog` 转发；`FloatingWindow` 不给，按下面的判据）；没给时看外框量到的宽度（`ResizeObserver`），还没量到时看宿主给的 `widthPx`，都没有时看档位。
- `confirmDisabled` 只禁用默认页脚的确认按钮。
- `kind` 非空时标题栏换成 [`ObjectHeader`](ObjectHeader.md)（拖动条、`heading`、`subheading`，规则见 [`FloatingWindow.md`](FloatingWindow.md) 的“对象窗口的抬头”）；`flush` 时传 `inset`，抬头自己留左右白；读屏标题 `DialogTitle` 仍在外框里；与 `flush` 同用时外框带 `nb-dialog--object`（窄框再带 `nb-dialog--object-narrow`），给 `--nb-dialog-pad-inline` 缺省值。
- 状态行：宽的框里常驻在按钮左边；窄的框（页脚按钮平分整行）里只在 `status` 非空时画，是按钮行上方整行宽的一块（网格行 0fr 到 1fr 的高度过渡 `--motion-base`、透明度 `--motion-fast`，缓动 `--ease-layout`，减弱动效时只留透明度；离开过程中又出现新错误时旧行立即移除、新行从 0 重新长，不可折返，已知限制；包在先于错误挂载的 `aria-live` 区域里，最多两行）。`statusAction` 给了名字就在错误旁画一颗强调色的 xs 文字按钮，点击发 `status-action`。
- `footer-leading` 插槽在页脚最左（窄框里在错误行之后、按钮行最左），带 `fillsRow` 参数；只给这个插槽也画页脚。

## 合同

单根 `<section>`：宿主与 reka `DialogContent as-child` 给的 class、style、`data-*`、ARIA 属性与 `@pointerdown`（窗口拖动）都落在它上面。下面这些属性与类名是测试与宿主样式在读的合同，不要改名：

- `data-dialog-surface`、`data-dialog-window`（窗口时）、`data-dialog-drag`（标题栏，窗口时）、`data-dialog-object-header`、`data-dialog-kind`、`data-dialog-heading`、`data-dialog-subheading`（对象窗口的抬头）、`data-dialog-body`、`data-dialog-status`、`data-dialog-status-error`、`data-dialog-status-action`；
- `.nb-dialog`、`.nb-dialog__header`、`.nb-dialog__body`、`.nb-dialog__corner-close`、`.nb-ui-dialog-surface--window`、`.nb-ui-dialog-surface--nested`；
- CSS 变量 `--nb-dialog-close-room`（没有标题栏时角上关闭按钮占的见方，宿主的正文按它让位）；宿主可写的 `--nb-dialog-pad-inline`（`flush` 时标题栏与页脚的左右留白）；
- CSS 变量 `--nb-dialog-from-x`、`--nb-dialog-from-y`、`--nb-dialog-from-scale`、`--nb-dialog-enter-duration`、`--nb-dialog-enter-ease`、`--nb-dialog-leave-duration`：入场与关闭动画的起点，由宿主经 `style` 写进来（见下一节），没写就是原地缩放淡入。

文字选择：标题不可选；页脚状态行可选（出错时是服务端给的原文）；正文能否选由里面的内容自己声明（见 nb-ui 开发规范的“文字能否选中”）。

## 入场与关闭

用关键帧而不是过渡：reka 关闭时等的是 `animationend`，过渡来不及播就被卸掉了。起点读上面那几个变量：有来处时（用户点按钮、菜单项打开）从来处长出来（起始缩放 0.3，入场 `--motion-dialog`、退场 `--motion-dialog-leave`），没有来处时（快捷键、命令面板、程序打开）原地缩放（0.96，入场 `--motion-base`、退场 `--motion-fast`）。关闭沿用同一组起点变量，收回去；退场中的面不接指针，点在它上面就是点到下面。系统要求减少动态效果时不从来处长出来、不缩放，原地淡入（`--motion-base`）淡出（`--motion-fast`）（[设计语言](../../../docs/design-language.md)“六、无障碍”）。变量怎么算见 [`ModalDialog.md`](ModalDialog.md) 的“从触发点展开”。

`defineExpose({panel})`：外框元素，宿主用它做初始焦点、窗口拖动与“遮罩下是不是最上层”的判断。

插槽：`default`（正文）、`header`、`header-extra`、`heading`、`subheading`（后两个只在 `kind` 非空时画）、`status`、`footer-leading`（参数 `{fillsRow}`）、`footer`（参数 `{confirm, cancel, fillsRow}`）、`edges`。

## 隐藏通道理由

- `state:local`：正文是否滚离顶部、下方是否还有内容（决定两条分隔线），由正文的滚动事件与外框的尺寸变化（`ResizeObserver`）更新，卸载时断开。
