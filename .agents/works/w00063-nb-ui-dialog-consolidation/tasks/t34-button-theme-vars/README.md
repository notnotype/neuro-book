---
schema: nbook.task/v2
taskId: t34-button-theme-vars
status: planned
updated: 2026-12-09
---

# Button 读主题的按钮变量

## 目标与范围

主题里赋值的 --button-surface、--button-outline 没有组件读取，次按钮写死 text-main 8% 底；secondary 与 subtle 改读这两个变量，没赋值时回退现有混色。来源：w00053 t11 评审板 v3 的 r2-lib（反馈窗口自由设计对照，对照报告在本地 designer/r2/compare.txt）

合同：组件同名 `Button.md`；没有 Spec 条目。

## 当前状态

2026-12-09 暂缓，没有开工。评审板写“只在主题赋值时变”，但 nbook 与 macos 两个主题都赋了 `--button-surface`、`--button-outline`（nbook：侧栏底色加 13% 文字色细边），tokens.css 的基线也赋了值：secondary 与 subtle 一读这两个变量，默认主题下全应用（Button 非草稿文件 253 个）的次按钮从“8% 淡灰底、无边”变成“侧栏底色加细边”，等于换了一次按钮材质。这正是 w00064 t02（材质对照）要比的事，所以并进那个 Task：t02 定了材质方向以后，再按结论接线或改主题变量。

## 下一步

等 w00064 t02 的材质结论；定了之后在本 Task 接线（secondary、subtle 读主题变量，没赋值时回退现有混色），或按结论改主题变量后关掉本 Task。
