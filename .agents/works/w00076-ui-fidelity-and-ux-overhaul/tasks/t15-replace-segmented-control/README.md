---
schema: nbook.task/v2
taskId: t15-replace-segmented-control
status: planned
updated: 2026-12-28
---

# 全站停用分段切换条

## 目标与范围

开发者要求不再使用分段切换条：先按用途设计替代写法，点头后分批替换，最后删掉共用组件

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

来由见 t05 `right-review` 的答复：“以后都不要用这个组件了，这个组件太丑了……把这个组件删掉算了吧。”

清点见 [inventory.md](inventory.md)：不算 Cosmos，108 个文件、160 处，其中换页 23、换看法 49、筛选 27、表单里定值 64（含 Cosmos 3 处）。三套替代写法与取舍见 [notes.md](notes.md)，原稿在分支 `notnotype/w76-t15-switch-options`。

## 下一步

2026-12-28 上评审板 `switch-review`，题号 `sw-page`、`sw-view`、`sw-filter`、`sw-form`、`sw-level`，按用途各挑一种。选定后写替换清单，按用途分批换，每批给前后对比；`packages/cosmos` 也用这个组件，删组件前要和那边商量。
