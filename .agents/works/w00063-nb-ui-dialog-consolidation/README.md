---
schema: nbook.work/v1
workId: w00063-nb-ui-dialog-consolidation
issueId: null
status: active
updated: 2026-12-08
---

# nb-ui 弹窗组件收敛

## 目标

nb-ui 的弹窗类组件偏多且有重复：AlertDialog 另起一套外框、点确认就关、不能等结果，几处调用方绕开它拿 Dialog 重搭；Dialog 与 FloatingWindow 共用外框却分成两个组件，缺省又是挡页面的那个。按 UI 规范“同类零件的分工”（缺省不挡页面），收敛组件与缺省值，并把现有调用处逐个归到挡页面、浮动窗口、小浮层。
