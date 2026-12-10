---
schema: nbook.task/v2
taskId: t42-popover-focus-return-opened-anchor
status: done
updated: 2026-12-10
---

# Popover 关掉后把焦点还给打开时的锚点

## 目标与范围

调用方关浮层时把 `anchor` 一起清空（`open` 写成“记下的锚点不为空”），焦点也能回到打开时的锚点。来源：w00039 t54 第 18 轮走查，因果网草稿“加前因”回车接上后焦点掉到 body，接着 Ctrl+Z 撤销不了。按“库做不到就改库”直接改，评审板上列为组件复盘的直接改库一条。

合同：组件文档 `packages/nb-ui/src/components/feedback/Popover.md` 的“锚在外部元素上”；没有 Spec 条目。

## 当前状态

2026-12-10 完成，分支 `fix/w00063-t42-popover-focus-return` 合入 master（`a2be4a396`；`98b3fe44e`）。

- 原因：关掉后还焦点读的是那一刻的 `props.anchor`，调用方已经清空，没给触发器时就没有可还的对象。
- 改法：打开期间记下最后拿到的锚点；还焦点时先看调用方还给不给 `anchor`，不给再用记下的，都没有才回触发器。还焦点的其余规则不变（点外面关的不还；等一个宏任务、焦点还丢着才还）。
- 应用里同样写法的有角色改名、条目里的标签浮层、条目富文本的编辑浮层等；`packages/neuro-book/CHANGELOG.md` 的 `[Unreleased]` 修复一节补了一条。

## 证据

- `Popover.test.ts` 新用例“调用方关掉时把 anchor 一起清空，焦点仍回到打开时的锚点”：改之前失败，改之后过。
- nb-ui 类型检查过；nb-ui 弹出与反馈类测试 18 个文件 185 条过。
- 应用里用 anchor 写法的组件测试：`EntryText`、`ViewPointPicker`、`EntryRichInput`、`entry-page` 四个 dom 测试文件 170 条过。
- 没改类型与导出，下游包的类型检查没跑。

## 下一步

无。w00039 t54 的草稿并进 master 后不用改。
