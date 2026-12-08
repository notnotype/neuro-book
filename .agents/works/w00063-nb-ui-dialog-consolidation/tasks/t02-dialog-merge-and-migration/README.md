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
| 2026-12-08 | 设计审查后开发者答“都按推荐走”：（1）不合并 `Dialog` 与 `FloatingWindow`（取代 t01 `merge-window` 选的合并）：保持两个组件，`Dialog` 改名 `ModalDialog`，不再有叫 `Dialog` 的组件，`FloatingWindow` 是缺省选择；没迁移的调用编译报错，不会无声变成不挡页面。依据是 w00030 t05 拆分时的理由（lib-review L12）仍成立。（2）书架的新建作品、作品信息保留居中挡页面（开发者 2026-10-11 在 w00017 t77 定的），写进规则的例外。（3）`AlertDialog` 仍删掉触发器插槽（上一条第 3 点），nb-story 问答页的 2 处改成受控写法；`#description` 插槽保留。 |

## 当前状态

- 计划已按设计审查与开发者的三条改定重写：不合并，`Dialog` 改名 `ModalDialog`。
- 审查报告见 [evidences/design-review-sonnet.txt](evidences/design-review-sonnet.txt)，处理如下：
  - F4 交开发者定，改成改名方案。这个方案同时消掉了 F5（开着时切换模式）、F14（nb-ui 内部靠缺省模态）、F16（缺省翻转的中间状态）。
  - F17 的出口问题，由新增的开发构建警告零件解决。
  - 其余各条都成立，写进了计划的对应小节：
    - F1：删触发器插槽，保留 `#description`；
    - F2：S0 补全清单；
    - F3：`PLUGIN_API_SINCE` 与 CHANGELOG；
    - F6：失败原因写在正文里；
    - F7 到 F9：`run` 与 `dirty` 的边界；
    - F10：开发构建警告与机检规则 2；
    - F11：窗口的 Esc；
    - F12、F23：一个对象一个窗口，`raise`；
    - F13：Spec 对照列；
    - F15：解析模板时保留注释，显式声明 `vue`；
    - F18 到 F22：行为变化、规范条目、验收映射。
- 规范 4.2 已加上书架两处的例外。
- 还没有建 worktree，没有改代码。

## 下一步

1. 建 worktree `.worktree/w00063-nb-ui-dialog-consolidation`（分支 `refactor/w00063-nb-ui-dialog-consolidation`），先派 S0 补全清单，同时开始 S1。
