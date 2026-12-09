---
schema: nbook.task/v2
taskId: t06-corner-badge
status: done
updated: 2026-12-09
---

# CornerBadge：叠在按钮角上、不占位的角标

## 目标与范围

nb-ui 提供把计数或圆点叠在任意按钮右上角的包裹组件：角标不占位、不挡点击，出现与消失有过渡。

起因：w00039 t54 第 10 轮原型的侧栏开关把倒因数量（红三角加数字）排在按钮文字后面，开发者 2026-12-09 在评审板上指出“有红三角和无红三角导致这个侧栏按钮的宽度发生了变化”，违反 UI 规范（随状态出现的东西不插进文档流）。nb-ui 的 `Badge` 只能放在行内；产品里工作台的入口条（`WorkbenchToolStrip.vue`）与书房的看板娘（`DeskCompanion.vue`）各自用单格网格叠一个 `Badge` 拼出角标，t54 是第三处。

合同：`packages/nb-ui/src/components/display/CornerBadge.md`。没有 Spec 条目。nb-ui 与插件 SDK 的组件入口各加一项 `CornerBadge`。

## 当前状态

已合入 master。分支 `feat/w00063-t06-corner-badge` 两个提交：

- `3e68a5270`：`display/CornerBadge.vue` 与同名 `.md`、测试；单格网格叠放（不用绝对定位，见设计语言踩过的坑第 71 条），角标是 `Badge` 的 `sm` 实心样式、最矮为正圆，中心向外移出四成，不接指针、对读屏隐藏；`count` 超过 `max`（缺省 99）写“99+”，`dot` 只画圆点；出现与消失淡入加缩放。nb-ui 入口、README 组件表、Lab 展示类场景（`count`、`none`、`overflow`、`dot`）。
- `76e984b30`：插件 SDK 的组件名单加 `CornerBadge`（`sdk.test.ts` 逐个对照 nb-ui 入口）；同时重写 `src/sdk/nb-layout-surface.txt`：w00026 t68 给 `Splitter` 加了 `motion-start`、`motion-end`，nb-layout 的 `api:check` 过了，应用这份签名快照漏改，master 上 `sdk.test.ts` 这条是红的。两个事件是兼容的新增，不提 `PLUGIN_API_SINCE`。

- `cea21793c`：第 11 轮原型的组件复盘（Gemini 量的）：44px 高的顶栏里 28px 的按钮上方只留 7.5px，角标向外移四成时上沿正好贴到顶栏边。偏移收到三成，计数角标向外约 6 像素。

验证：

- `CornerBadge.test.ts` 3 条；nb-ui 与应用 `vue-tsc` 退出码 0；`docs:check` 通过；`src/sdk/sdk.test.ts` 6 条全过。
- `plugin-sdk/pack.test.ts`：负载 27 到 40 时 2 条（仓库外作者项目的类型检查）60 秒超时；负载降到 3.5 后在 master 上加重任务锁重跑，14 条全过。
- Lab（本 worktree 的开发服务，`CornerBadge` 四个场景）：外层与按钮的尺寸、位置在有无角标、一位与三位数时都相同（外层 96×60、按钮 64×28，含场景给的 16px 内边距）；计数角标 21×19、圆点 8×8，从按钮右上角向外移出约 8 像素，`pointer-events: none`；没有报错与警告；亮色截图 problems 为空。

## 下一步

1. 已并进 w00039 t54 草稿分支，第 11 轮原型的侧栏开关已改用它。
2. 入口条与看板娘改用 `CornerBadge`：要动工作台与 agent 插件的 e2e 定位（`data-tool-count`、`data-desk-badge`），另排。
