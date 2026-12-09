---
schema: nbook.task/v2
taskId: t68-splitter-collapse-park
status: active
updated: 2026-12-09
---

# Splitter 收起的面板停放，过渡结束发事件

## 目标与范围

独立 `Splitter` 收起到零的面板照网格的停放处理（内容保持最后的非零尺寸、隐藏、`inert`），收起与展开的过渡开始、结束时发事件，调用方不再盯 `data-animating` 或自己锁内容宽度。

起因：w00039 t54 第 10 轮原型为了侧栏收起时内容不逐帧重排、收着时不能 Tab 进去，在草稿里自己锁侧栏内容宽度、加 `inert`，再用 `MutationObserver` 盯面板的 `data-animating`、加兜底计时，等过渡结束再重算画布。590 竖屏时侧栏收起，里面分区用的 `Splitter` 容器高 0、四个分区仍按 473、347、34、34 排着，截图报溢出。开发者面板的左栏收到 0 时也是自己加 `inert`（`packages/dev-panel/src/web/App.vue` 的 `navHidden`）。开发者 2026-12-09 定：nb-layout 不好用就直接改库。

合同：`packages/nb-layout/src/vue/Splitter.md` 的“布局”（停放）与“交互”（过渡里穿过零的内容、`motion-start`、`motion-end`）。停放照网格的叶（`docs/specs/ui/nested-grid.md` 输出 116）；独立 `Splitter` 没有 Spec 条目。公开接口加两个事件，`api/vue.api.txt` 已更新。

## 当前状态

已合入 master（合并提交 `c28dc87cc`）。分支 `feat/w00026-t68-splitter-collapse-park` 两个提交：

- `21c94c52e`：
  - 面板里加一层内容（绝对定位铺满面板，插槽放在里面）。
  - 停放：面板收到 0 后内容保持最后一个非零的主轴尺寸、`inert`，收起的过渡走完才 `visibility: hidden`。挂载时就是 0、宿主声明了收起的也停放（没有过尺寸，不写死尺寸）；挂载时按声明分到 0 而宿主没说收起的不算。拖动预览不停放、落账才停，从 0 往外拉时预览里就解除（同网格）。
  - 过渡里穿过零的面板：收到 0 的内容保持原尺寸，从 0 长出来的直接取终点尺寸，贴着在动的那条边整块滑进滑出；两头都不是 0 的邻居照常跟着外框排。
  - `motion-start`、`motion-end`：过渡开始、结束（走完、兜底到点、被拖动打断）各发一次，参数是动的面板 id；过渡中又翻收起并进同一次；减少动效与不过渡的情况都不发；卸载时不发。
  - 测试：`splitter.dom.test.ts` 新增 6 条（起止事件与合并；收到零的停放与贴边；从零展开；左边面板贴终点；挂载时声明收起；拖动预览不停放），另在减少动效、兜底、拖动打断三条里补事件断言。
- `900052fdf`：`Splitter.md` 的停放说明改链包内的 `NestedGrid.md`（随包发布的文档不能引 Spec 编号、不能链到包外，`readme.test.ts` 拦下），`api/vue.api.txt` 加两个事件。

验证：

- 五处变异（预览也停放、过渡中就隐藏、从零展开不锁尺寸、拖动打断不发结束、贴边方向写死）各让一条新用例失败，跑完已复原。
- nb-layout `test`（bun 730、vitest 411）、`typecheck`、`api:check` 退出码都是 0（负载约 22）。
- 真实浏览器（并进 t54 草稿分支后，Lab `StoryArrange`，逐帧记侧栏外框宽、内容宽、`inert`、`visibility`，负载约 20）：
  - `r10-sidebar` 点侧栏开关收起：标记在时内容 `inert`、仍可见、宽 320；走完外框 0、内容仍 320 宽、`hidden`。
  - 再点展开：第一帧起 `inert` 解除、可见，内容就是 320 宽；走完外框 320。
  - 页面无报错与警告。
  - `r10-v-single`（590×940）：收着的侧栏内容保持 320 高、`inert`、隐藏，里面分区的 `Splitter` 容器 319、不再溢出。
- 截图报告里剩一条：停放的侧栏外框（高 0）被 Lab 的裁切文字检查算成裁了 320，字其实都隐藏着，是检查的误报，记进 w00022 的 `followups.md`。

## 下一步

1. 已并进 t54 草稿分支；第 11 轮让原型改用 `motion-start`、`motion-end` 与停放，去掉盯 `data-animating`、锁侧栏宽度、自加 `inert` 的写法。
2. w00026 下一批交 omp 时与 t66、t67 一并审。
3. 开发者面板 `App.vue` 左栏自加的 `inert` 现在与停放重复，不冲突；改 dev-panel 时顺手去掉。
