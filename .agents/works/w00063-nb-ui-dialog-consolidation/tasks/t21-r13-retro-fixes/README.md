---
schema: nbook.task/v2
taskId: t21-r13-retro-fixes
status: done
updated: 2026-12-09
---

# 第 13 轮组件复盘的修正

## 目标与范围

inline 输入框补宽、出错红边压过聚焦；窗口页脚按量出的实际宽度决定铺满；角上关闭按钮让位跟控件高度；flush 的头尾左右留白开放变量；Switch 文字跟尺寸；ToggleGroup 读 Field 组形态的标签。来源：w00039 t54 第 13 轮 Gemini 报告第 5 节

合同：组件文档 `Input.md`、`Textarea.md`、`ModalDialog.md`、`DialogSurface.md`、`Switch.md`、`ToggleGroup.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，分支 `fix/w00063-t21-r13-retro-fixes` 合入 master。来源是 w00039 t54 第 13 轮 Gemini 报告的组件复盘（本地 `designer/r13.txt` 第 5 节），量到的问题逐条改：

- `inline` 输入框：负外边距只把框往左挪，右边比容器短 9px。宽度补回两侧借出的留白（styles.css 的 `--nb-control-inline-width`），写在元素的行内样式上，调用方的 `w-full` 这类宽度类盖不掉（Lab 的 Input 场景统一加了 `w-full max-w-[360px]`，第一次放在类里就被盖了）。出错时聚焦也是红边红光晕（原来聚焦规则更具体，蓝边盖住红边）。
- 窗口页脚：按外框量到的宽度（`ResizeObserver`）判断平分整行还是靠右；原来看的是宿主给的宽度，1080 宽被窄视口压到 366 时按钮还靠右。
- 没有标题栏时，角上关闭按钮的让位 `--nb-dialog-close-room` 按 `--control-h-sm` 算（原来写死 26px，t11 之后按钮是 28）。
- `flush` 时标题栏与页脚的左右留白读 `--nb-dialog-pad-inline`（缺省 `--panel-p`），正文留得宽时宿主写这个变量，页脚的字与正文对齐。
- `Switch` 的文字跟开关尺寸：`sm` 是 `--text-xs`。
- `ToggleGroup` 放在 `Field` 的组形态里时，`aria-labelledby` 指向字段标签、`aria-describedby` 关联说明。

## 证据

- nb-ui 单测 527 条过（新加 ToggleGroup 在字段里、inline 宽度写在行内样式两条）；nb-ui、应用的后端与前端类型检查都过。
- e2e：`lab-nb-ui` 的“像正文的输入框”加了聚焦时仍是红边，“编辑器型窗口”加了 640 宽的窗口在 400 宽画布里按钮平分整行，两条在负载 13 时过。前两次在第一个场景就等不到 Lab 就绪：当时同时开着两个开发服务，15GB 内存只剩 4GB，停掉多余的开发服务后过了。
- 右边线对齐不在 Lab 里量（Lab 的 Input 场景限宽 360），合入后在草稿的编辑窗口里量标题框右沿与确定度右沿。

## 下一步

无。
