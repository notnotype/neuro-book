---
schema: nbook.task/v2
taskId: t05-textarea-autosize-min-rows
status: done
updated: 2026-12-09
---

# Textarea 自动长高加最少行数、留拖拽把手

## 目标与范围

`autosize` 时高度夹在 `minRows` 与 `maxRows` 行之间；带框的留纵向拖拽把手，用户拖出的高度作为下限。

起因：w00039 t54 第 10 轮原型的“描述”用 `Textarea` 的 `autosize`（`rows` 2、`maxRows` 6），内容少时缩到一两行，也没有拖拽把手。开发者 2026-12-09 在评审板上问“描述这里的文本域是不是有点小？不能调整高度吗？这是组件的问题？可以改组件”。原来的 `autosize` 只有上限：`rows` 只是第一次量之前的初始高度，开着时去掉拖拽把手。

合同：`packages/nb-ui/src/components/form/Textarea.md` 的“布局与交互”“数据”。没有 Spec 条目。公开接口加 `minRows`；带框的 `autosize` 从不能拖改为能拖（无外框的照旧不能拖）。

## 当前状态

已合入 master。分支 `feat/w00063-t05-textarea-autosize-min-rows` 两个提交：

- `06c0e34c6`：`minRows`（缺省 1，现有调用不变）作自动长高的下限；带框的开着 `autosize` 也是 `resize-y`。用户拖把手时浏览器直接改行内 `height`：每次重量前看行内高度是不是自己上次写的，不是就记作下限（可以高过 `maxRows`）；拖矮到内容以下的下次重量长回内容。内容比最后的高度多时在里面滚动。`form-controls.contract.test.ts` 新增一条（最少行数、拖高作下限、拖矮长回），原来那条“autosize 去掉拖拽把手”改成“带框的开着 autosize 仍可拖高”。
- `e3c9360ab`：`Textarea.md` 写 `minRows` 与拖高；Lab 加 `autosize-min` 场景（带框、至少 4 行、至多 10 行）。

验证：

- 三处变异（下限不看 `minRows`、不认用户拖过、开着 `autosize` 去掉把手）各让一条用例失败，跑完已复原。
- `form-controls.contract.test.ts` 14 条全过；nb-ui `typecheck`、应用 `vue-tsc -p tsconfig.web.json`、`docs:check` 退出码 0。
- Lab（本 worktree 的开发服务，`Textarea` 的 `autosize-min`，真实键盘与鼠标）：打开 98 像素（4 行 80 加内边距与边框）；回车 6 次长到 178；再 8 次封顶在 10 行 218、在里面滚动；拖右下角往下 150 到 371；再打字保持 371；没有报错与警告。

## 下一步

1. 已并进 w00039 t54 草稿分支；第 11 轮原型的描述用 `minRows` 给够起始高度。
