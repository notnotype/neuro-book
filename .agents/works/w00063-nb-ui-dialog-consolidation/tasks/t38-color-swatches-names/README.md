---
schema: nbook.task/v2
taskId: t38-color-swatches-names
status: done
updated: 2026-12-10
---

# ColorSwatches 色块可以带名字

## 目标与范围

色板的颜色可以带名字（青黛、松绿……），读屏念名字、悬停显示名字，不再念 oklch 原串。来源 w00039 t54 第 16 轮 `r16-lib`（开发者 2026-12-10 选了这条）。

合同：组件文档 `ColorSwatches.md`；没有 Spec 条目。

## 当前状态

2026-12-10 完成，分支 `feat/w00063-t37-t39-r16-lib` 合入 master（`3b94d264d`；`b9334b83d`、Lab 场景 `55e088bb7`）。

- `colors` 的项可以是颜色字符串，也可以是 `{color, label}`（导出类型 `ColorSwatchesColor`）。带名字的色块读屏名是名字、悬停显示名字；没名字的读屏名是小写颜色值、悬停不显示提示。发出的值、选中判定与 `data-color-swatch` 只看颜色。
- Lab 加 `ColorSwatches` 的 `named` 场景。

## 证据

- 真实浏览器：带名字的色块读屏名是“青黛”“松绿”“赭石”，没名字的是 `#b8423a`；悬停带名字的色块提示“青黛”，没名字的不出提示。
- 新加用例 `ColorSwatches.test.ts` 一条；读屏名改回颜色值时失败，已恢复。
- nb-ui 对话框与表单两个目录 20 个文件 228 条、组件总测（components、default-text、token-consumption）3 个文件 210 条过；nb-ui 与应用 web、browser-test 的类型检查过。
- e2e：`lab-nb-ui.e2e.ts -g 窗口` 4 条过（含新加的对象窗口一条）。`lab-scenes` 挂在原有失败上（ThemeEditor 四条 404、BotAvatar 404、HomepageSanctum 换幕），版面比对没跑到；改过与新加的场景（FloatingWindow 的 object、object-narrow、flush，ColorSwatches 的 named、book、row-small，ProjectInfoDialog 的 create、create-filled、edit 与 390 宽）用 `nbdev shot` 的测量代替，problems 都为 0。

## 下一步

无。w00039 t54 草稿里对应的绕法在合入后去掉。
