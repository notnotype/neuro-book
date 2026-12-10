---
schema: nbook.task/v2
taskId: t39-color-swatches-field-baseline
status: done
updated: 2026-12-10
---

# ColorSwatches 在 Field 横排里与标签对齐

## 目标与范围

Field 横排按第一条基线对齐，色块没有文字时标签比色块中线低；由色板自己在第一行中线给出基线，调用方不再写样式把标签挪正。来源 w00039 t54 第 16 轮 `r16-lib`（开发者 2026-12-10 选了这条）。

合同：组件文档 `ColorSwatches.md`、`Field.md`；没有 Spec 条目。

## 当前状态

2026-12-10 完成，分支 `feat/w00063-t37-t39-r16-lib` 合入 master（`3b94d264d`；`9face7a15`）。

- 改在控件一侧而不是 `Field`：横排按基线对齐是对的（单行控件里字对字、会折行的控件标签停在第一行），问题是没有文字的控件没有基线，浏览器合成在底边。`ColorSwatches` 最前面放一个零宽、行高等于色块的字（替代文字写空，读屏不念），第一条基线落在第一行色块的中线上。
- `Field.md` 写明：没有文字的控件要自己给出基线，别的没有文字的控件放进横排前先量。`Switch`、`Checkbox` 不带文字时放进横排的情况这次没量。

## 证据

- 真实浏览器：横排里标签字形中线与第一个色块中线差 0 像素；把撑子临时去掉（注入 `display:none`）差 4 像素（`sm` 色块）。e2e 的对象窗口那条断言这个差为 0。
- nb-ui 对话框与表单两个目录 20 个文件 228 条、组件总测（components、default-text、token-consumption）3 个文件 210 条过；nb-ui 与应用 web、browser-test 的类型检查过。
- e2e：`lab-nb-ui.e2e.ts -g 窗口` 4 条过（含新加的对象窗口一条）。`lab-scenes` 挂在原有失败上（ThemeEditor 四条 404、BotAvatar 404、HomepageSanctum 换幕），版面比对没跑到；改过与新加的场景（FloatingWindow 的 object、object-narrow、flush，ColorSwatches 的 named、book、row-small，ProjectInfoDialog 的 create、create-filled、edit 与 390 宽）用 `nbdev shot` 的测量代替，problems 都为 0。

## 下一步

无。w00039 t54 草稿里对应的绕法在合入后去掉。
