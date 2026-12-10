---
schema: nbook.task/v2
taskId: t40-dropdown-radio-group-required
status: done
updated: 2026-12-10
---

# DropdownMenu 单选项的 group 在类型上必填

## 目标与范围

DropdownMenu（及共用条目类型的菜单）的 radio 项在类型上必须写 group，漏写时类型检查就报，不再等到运行时警告。来源 w00039 t54 第 17 轮 r17-lib（开发者 2026-12-10 选了这条）。

合同：组件文档 `packages/nb-ui/src/components/popup/DropdownMenu.md`；没有 Spec 条目。范围只是 `DropdownMenu`，`ContextMenu` 的条目没有 group，不在内。

## 当前状态

2026-12-10 完成，分支 `feat/w00063-t40-dropdown-radio-group` 合入 master（`b97818afd`；`3d488c5c3`）。

- `DropdownMenuItemData` 改成两种项的联合：`type: "radio"` 的项 `group` 必填，其余项可选。`type` 是 `"radio" | "item"` 这种联合值的对象字面量照样能赋给它。
- 运行时的缺 group 诊断保留，给绕过类型的调用方。
- 现有调用方都写了 group，不用改。

## 证据

- `DropdownMenu.test.ts` 把缺 group 的 radio 写成带 `@ts-expect-error` 的常量，同时给运行时诊断那条用例用；把 group 改回可选时类型检查报“Unused '@ts-expect-error'”，已恢复。
- nb-ui 弹出类测试 6 个文件 47 条过；nb-ui 类型检查过。
- 用到 DropdownMenu 的包类型检查都过：nb-agent-ui、nb-markdown、nb-story、nb-site-shell、dev-panel、neuro-book（tsc 与 web、browser-test 两份 vue-tsc）。

## 下一步

无。w00039 t54 草稿里对应的写法在下一轮原型里去掉。
