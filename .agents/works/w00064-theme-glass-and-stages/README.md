---
schema: nbook.work/v1
workId: w00064-theme-glass-and-stages
issueId: null
status: active
updated: 2026-12-09
---

# 官方版的玻璃材质与主题舞台

## 目标

官方 NeuroBook 支持主题的 glass 材质字段与 workbench.theme-stages 动态舞台，让 danieldexter.winter-glass 这类主题在官方版完整可用

## 来由

开发者 2026-12-09 定（[w00038](../w00038-plugin-distribution/README.md) 的第 23 条）。第三方主题 [`danieldexter.winter-glass`](https://github.com/Danieldexter/nbook-winter-glass) 0.1.0 写给“NeuroBook 个人版”分叉，用到两个官方版没有的接口：

- 主题声明（`workbench.themes`）里的 `glass` 材质字段（卡片、外框、编辑区、纸面、浮层、对话框各自的半透明底色，模糊、描边、光泽与阴影），以及 `activityBar`、`frame`、`loading`；
- `stageProvider` 与贡献点 `workbench.theme-stages`：主题激活或预览时挂载的动态舞台（例子里是飘雪与可扫积雪），切走即卸载。

同一 Work 的 w00038 t07 先做宿主能力声明与主题声明宽容读取；本 Work 让官方版真正支持这两个接口。

## 前置

- 先调研分叉的接口形状（以那个插件的源码为准；分叉本身的源码拿不到时只按插件的用法推），与 nb-ui 现有的主题变量、仓库里玻璃材质的 Lab 实验（提交历史里的 `experiment(lab): make the content surfaces glass too` 等）对照。
- 外观要走设计评审（`.agents/skills/design-review`）。
- 宿主特性（w00038 t07 已合入）：做进官方后，把新贡献点 id 与新字段（`workbench.themes/glass` 这样的写法）加进平台档案的宿主特性表 `HOST_FEATURES`。名字是官方与分叉共用的：只有声明形状与分叉版一致才沿用 `workbench.theme-stages`、`glass` 这些名字，否则另起名，不然分叉版构建的插件会被官方版当成兼容。在那之前，官方版读分叉版的主题时忽略这两个字段（主题宽容读取）。
