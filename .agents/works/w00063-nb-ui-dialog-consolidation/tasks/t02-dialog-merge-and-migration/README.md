---
schema: nbook.task/v2
taskId: t02-dialog-merge-and-migration
status: active
updated: 2026-12-08
---

# 合并 Dialog 与 FloatingWindow、AlertDialog 改成成品、迁移调用处并加防错

## 目标与范围

按 [t01](../t01-dialog-family-review/README.md) 的决定改 nb-ui 的弹窗组件与 77 处调用：

- 合并 `Dialog` 与 `FloatingWindow`，缺省不挡页面；
- `AlertDialog` 改成能等结果的成品；
- `Drawer` 一律挡页面；
- 默认页脚与“有改动时点外面不关”改成内置行为。

开发者 2026-12-08 要求重点防止今后的 agent 再用错，所以计划除了改接口，还加了类型约束、`governance:check` 机检与开发构建警告，并改规范与组件文档。

计划：[plan.md](plan.md)。合同在各组件同名 `.md` 与 UI 开发规范的“同类零件的分工”，没有 `docs/specs/` 条目要改。

## 决定

| 日期 | 决定 |
|---|---|
| 2026-12-08 | 开发者同意计划草稿里交确认的五点：（1）有改动时关窗的放弃确认，文案“放弃没保存的修改？”，按钮“放弃”“继续编辑”；（2）不给 `confirmLabel` 就不画确认按钮，删掉缺省的“确认”文案；（3）`AlertDialog` 去掉带触发器的非受控用法；（4）nb-ui 升 0.5，插件 SDK 去掉 `FloatingWindow`，按 0.4 写的插件靠 `engines` 范围拒装；（5）77 处调用的迁移按包分批派 Sonnet 编码子代理做，主会话审 diff、跑验证。 |

## 当前状态

计划已经开发者确认。Sonnet 前端设计审查交回 23 条（阻断 4、重要 11、建议 8），见 [evidences/design-review-sonnet.txt](evidences/design-review-sonnet.txt)。还没有建 worktree，没有改代码。

三条要开发者重新定：

- **F4**：`Dialog` 与 `FloatingWindow` 是 w00030 t05 在 0.4 里刻意拆开的（lib-review L12：一个组件两种模式，一半参数只对一种有用，开着时不能切换）。更早书架提案里还把 `DialogWindow` 并进过 `Dialog`。主会话改推荐“保持两个、`Dialog` 改名 `ModalDialog`、不再有叫 `Dialog` 的组件”：没迁移的调用会编译报错，不会无声变成不挡页面。
- **F13**：书架的新建作品、作品信息是开发者 2026-10-11（t77）特意从浮动窗口改成居中模态的，`bookshelf.md` 输出 11 与验收 9 写的也是模态。
- **F1**：`AlertDialog` 的触发器插槽其实有调用方（nb-story 问答页 2 处），开发者同意删它时依据的是主会话错误的说法。

其余各条不需要开发者定，处理完写进计划：

- 清单漏了 dev-panel、nb-story、官方站小说前端的 30 处，以及 Lab 与草稿的 23 处；
- 插件的兼容门是 `PLUGIN_API_SINCE`，不是 `engines`；
- `sm` 尺寸没有状态行，失败原因要写在正文里；
- `run` 的并发与寿命，事件先后，`dirty` 的边界；
- 忘了传 `dirty` 要有开发警告与机检；
- 窗口的 Esc 只在焦点在窗口里时生效；
- 一个对象一个窗口；
- 转成不挡页面的约 29 处有 Spec 条目要改；
- 机检解析模板要保留注释。

## 下一步

1. 开发者确认计划、设计审查处理完以后，建 worktree `.worktree/w00063-nb-ui-dialog-consolidation`（分支 `refactor/w00063-nb-ui-dialog-consolidation`），按切片 S1 开始。
