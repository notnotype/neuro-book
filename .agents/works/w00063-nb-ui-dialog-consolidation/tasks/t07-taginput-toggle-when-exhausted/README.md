---
schema: nbook.task/v2
taskId: t07-taginput-toggle-when-exhausted
status: done
updated: 2026-12-09
---

# TagInput 候选用尽时不显示下拉箭头

## 目标与范围

候选都已加进去时，`TagInput` 末尾的下拉箭头不显示，不留一个点了没反应的按钮。

起因：w00039 t54 第 11 轮 Gemini 的组件复盘（开发者 2026-12-09 定每轮 UI 稿都做）：参与者把候选全选完后，箭头还在，点了列表不打开，像是坏了。

合同：`packages/nb-ui/src/components/form/TagInput.md` 的“布局”。

## 当前状态

已合入 master。分支 `fix/w00063-t07-taginput-toggle-when-exhausted` 一个提交 `2b81bf043`：拆出“还能加的候选”（去空白、去重、去掉已加的），箭头只在它不空时显示；列表仍在它里面按打的字过滤。`TagInput.test.ts` 加一条（全加了没有箭头，删一项回来），把显示条件改回原样时这条失败。`TagInput.test.ts` 12 条全过，nb-ui `vue-tsc` 退出码 0。
