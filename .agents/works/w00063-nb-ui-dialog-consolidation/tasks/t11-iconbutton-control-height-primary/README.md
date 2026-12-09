---
schema: nbook.task/v2
taskId: t11-iconbutton-control-height-primary
status: done
updated: 2026-12-09
---

# IconButton 的 sm、md 跟控件高度走，加主色变体

## 目标与范围

IconButton 的 sm、md 边长取主题的 --control-h-sm、--control-h-md，与同档的 Button、Select 同高；加 primary 变体；2xs、xs、lg 保持定值

合同：组件文档 `packages/nb-ui/src/components/controls/IconButton.md`（布局与变体两节）；没有 Spec 条目。

## 当前状态

2026-12-09 完成，分支 `feat/w00063-t11-iconbutton-control-height-primary`（`07135648f`、`bd7c7679b`）合入 master。

- `IconButton` 的 `sm`、`md` 边长取 `--control-h-sm`、`--control-h-md`；`2xs`、`xs`、`lg` 仍是定值。加 `primary` 变体，样式同 `Button` 的主按钮。禁用时的悬停底色改成各变体自己写：原来基础类里一律 `disabled:hover:bg-transparent`，常态有底的 `secondary`（和新加的 `primary`）禁用后一悬停底色就没了。
- 调用方：工作台标题栏的标志框原来写死 26px 去对齐 `IconButton` 的 sm，改取 `--control-h-sm`；Markdown 工具栏按 26px 的控件算哪些按钮放得下（`BUTTON` 等定值），根上把 `--control-h-sm` 定成 26px，主题把控件改高时工具栏不跟。搜过其余按像素对齐图标按钮的常量（工作台外壳的 26px 是 `xs` 加间距），没有别的要改。
- Lab：`IconButton` 加主色、主色禁用两个场景。

## 证据

- 单测：nb-ui `components.test.ts`、`token-consumption.test.ts` 123 条过（新加同档高度与主色禁用悬停两条）；Markdown 工具栏与工作台 web 的 dom 测试 17 个文件 126 条过；`vue-tsc -p tsconfig.web.json` 过。
- 真实浏览器（开发服务上的 Lab 探针，nbook 亮色）：`IconButton` sm 28×28、md 34×34，`Button` sm 高 28、md 高 34；标题栏布局按钮、标志框、项目按钮都是 28，搜索框仍是 26（它自己的取值，没动）；无页面错误。
- e2e：`workbench-titlebar`、`markdown-editing`、`lab-nb-ui` 三个文件 72 条全过（负载 12 时跑）。

## 下一步

无。同档控件同高的真实浏览器用例随 t12（`SegmentedControl`）一起加。
