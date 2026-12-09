---
schema: nbook.task/v2
taskId: t70-splitter-motion-end-without-transition
status: done
updated: 2026-12-09
---

# Splitter 不过渡时也发 motion-end

## 目标与范围

宿主翻收起而这一轮不过渡（减少动效）时，`Splitter` 在新尺寸渲染之后也发一次 `motion-end`，等它重量的调用方不用另外处理这一种。

起因：w00039 t54 第 11 轮 Gemini 的组件复盘：原型听 `motion-start` 暂停画布重量、`motion-end` 恢复，减少动效时两个都不发，只好另写一个 `watch` 加 `nextTick` 补跑。开发者 2026-12-09 在评审板 `r11-lib` 选了这一条。

合同：`packages/nb-layout/src/vue/Splitter.md` 的“交互”与事件说明。公开接口的签名不变（`api:check`、应用的 SDK 签名快照都没变）。

## 当前状态

已合入 master。分支 `feat/w00026-t70-splitter-motion-end-without-transition` 一个提交：时长为 0 时，翻收起这一轮尺寸变了的面板在渲染之后发一次 `motion-end`（参数同过渡时），不发 `motion-start`；只改尺寸、容器变化、手势里不发，同原来。`splitter.dom.test.ts` 的减少动效那条改成断言渲染后发一次结束、之后只改尺寸不再发；把发事件那行去掉时它失败。nb-layout 这个文件 93 条、`typecheck`、`api:check`、`readme.test.ts`，应用 `src/sdk/sdk.test.ts` 6 条都过。

## 下一步

1. w00026 下一批交 omp 时与 t66 到 t69 一并审。
