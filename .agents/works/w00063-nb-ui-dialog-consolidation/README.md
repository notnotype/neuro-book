---
schema: nbook.work/v1
workId: w00063-nb-ui-dialog-consolidation
issueId: null
status: active
updated: 2026-12-09
---

# nb-ui 弹窗组件收敛

## 目标

nb-ui 的弹窗类组件偏多且有重复：AlertDialog 另起一套外框、点确认就关、不能等结果，几处调用方绕开它拿 Dialog 重搭；Dialog 与 FloatingWindow 共用外框却分成两个组件，缺省又是挡页面的那个。按 UI 规范“同类零件的分工”（缺省不挡页面），收敛组件与缺省值，并把现有调用处逐个归到挡页面、浮动窗口、小浮层。

## 后续

- （2026-12-09 t08 已改）`FloatingWindow` 给了数字 `width` 时，页脚按钮平分整行还是靠右仍按 `size` 判（`dialog-frame.ts` 的 `footerFillsRow`），宽窗口要同时传 `size="xl"`，`FloatingWindow.md` 没写。w00039 t54 第 10 轮原型碰到的，没排期。

- （2026-12-10）行内文字链接组件 `Link`（无内边距、继承字号，现在各页面各写一份 `text-decoration` 与 3px 焦点环）：t20 核对时发现，没排期。

- （2026-12-10，w00062 t05 写作台实现时绕开的库缺口，没排期；现象与绕法见 w00062 t05 的 README 与 `plan.md`）
  - nb-ui：Input、Select、Textarea、ColorSwatches、SegmentedControl 没有 44px 触控档；Drawer 关闭按钮只有 28px，标题与 `#header` 同用会告警；SuggestionMenu 与 AnchoredPopover 没有 `collisionBoundary`，SuggestionMenu 不转发 attrs；Select 的 `w-full` 只有原子宽度类能盖掉；Popover 或 DropdownMenu 的触发器里放 Tooltip 要多包一层 span；`onlyColor` 不收 token。
  - nb-markdown：编辑器扩展不能单独关掉图片粘贴与贴纸；链接协议白名单没有配置口，站点另写了 `siteLinkGuard`；选区锚点（浮层跟着选区走）没有现成辅助函数，站点自己写了一份。

## 待确认

自主推进时记的决定：[pending-confirmations.md](pending-confirmations.md)。
