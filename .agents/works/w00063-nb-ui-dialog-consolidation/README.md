---
schema: nbook.work/v1
workId: w00063-nb-ui-dialog-consolidation
issueId: null
status: active
updated: 2026-12-15
---

# nb-ui 弹窗组件收敛

## 目标

nb-ui 的弹窗类组件偏多且有重复：AlertDialog 另起一套外框、点确认就关、不能等结果，几处调用方绕开它拿 Dialog 重搭；Dialog 与 FloatingWindow 共用外框却分成两个组件，缺省又是挡页面的那个。按 UI 规范“同类零件的分工”（缺省不挡页面），收敛组件与缺省值，并把现有调用处逐个归到挡页面、浮动窗口、小浮层。

## 后续

- （2026-12-09 t08 已改）`FloatingWindow` 给了数字 `width` 时，页脚按钮平分整行还是靠右仍按 `size` 判（`dialog-frame.ts` 的 `footerFillsRow`），宽窗口要同时传 `size="xl"`，`FloatingWindow.md` 没写。w00039 t54 第 10 轮原型碰到的，没排期。

- 2026-12-11 t43 已做：`Link`、触控档、Drawer、`collisionBoundary`、`Select` 宽度、触发器里放 Tooltip、编辑器扩展开关、链接协议白名单、选区锚点（见 [t43](tasks/t43-site-driven-library-gaps/README.md)）。
- 仍没做：账号站的行内链接没换 `Link`（入口体积只剩约 60 字节余量）；`onlyColor` 不收 token（放宽颜色白名单要改方言合同）。
- 2026-12-15 新建 t45：w00039 t54 第 25 轮表单自由设计对出、开发者选中的九处库改动，加第十一段交回后报的两项（`Select` 空值、`Popover` 里嵌菜单的 Esc），共十一项（见 [t45](tasks/t45-form-free-design-library-gaps/README.md)），2026-12-16 合入 master（合并提交 `2726dcfa2`；第 11 项改成升级 reka-ui 到 2.12.0）。业务里自己绕空值的 `"__none__"`（plot 插件九个文件、`nb-site-novels-web` 的 `ImportDialog.vue`，`RolesPage.vue` 用 `__follow__`）在 `Select` 支持空值后可迁，没排期。

## 待确认

自主推进时记的决定：[pending-confirmations.md](pending-confirmations.md)。
