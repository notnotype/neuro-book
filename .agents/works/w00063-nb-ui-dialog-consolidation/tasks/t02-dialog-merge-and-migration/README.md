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
- S0（Sonnet 只读整理，2026-12-08）：
  - 全仓库共 139 处弹窗调用。旧清单 77 处；补漏 62 处，其中 56 处要迁移或登记，llmlint 的 6 处用的是它自己的 `components/common/Dialog.vue`，不在范围内。要处理的合计 133 处。
  - 补漏的分布：dev-panel 6、官方站小说前端 18、nb-story 6、nb-ui 自身 2、playground 1、Lab 与草稿 23。
  - `AlertDialog` 用 `#trigger` 的只有 nb-story 问答页 1 处（另有 nb-ui 测试 2 个用例）；用 `#description` 的 2 处；没人传 `defaultOpen`。
  - Spec 对照：
    - 18 条要改，落在 8 个文件：`models/settings-pages.md`、`feedback/surveys.md`、`plot/author-ui.md`、`canon/author-ui.md`、`bots/bots.md`、`agent/profile-settings.md`、`ui/agent-conversation-view.md`、`workbench/files-explorer.md`；
    - 12 条要看最后的归类；
    - 另有两处迁移前就与实现不符：`plot/author-ui.md:127`、`:141` 写的是锚定浮层，实现是居中模态；`canon/author-ui.md:277` 待核。
  - 全文在本地 `inventory-extra.txt`、`inventory-specs.txt`（与 t01 的清单放在一起）。
  - 主会话按规则定：dev-panel、nb-story 是工具应用，不是给访客看的网页，按分工规则走，不算网页表单的例外；官方站小说前端算官方站，按例外处理。开发者有异议再改。
- 改名脚本在本地 `/tmp/claude-w63/rename_dialog.py`：只改从 nb-ui 导入的 `Dialog`，跳过旧应用与 llmlint。dry run 命中 81 个文件、190 处标签。
- worktree `.worktree/w00063-t02-nb-ui-dialog-consolidation` 已建，依赖已装。
- S1a `a02dc1859`：全仓库 `Dialog` 改名 `ModalDialog`，行为不变。共 141 个文件：组件、测试、Lab、草稿、e2e 里的 `c=Dialog`、SDK 转出，以及各组件同名 `.md`。
  - 7 个包的类型检查都通过：nb-ui、nb-agent-ui、nb-story、dev-panel、官方站、官方站小说、neuro-book。
  - nb-ui 628 条测试通过；`docs:check` 通过。
  - 改名脚本漏了两种写法，靠类型检查与测试抓到后已改：`typeof Dialog`；测试里期望的英文缺省名 "Dialog"。
- 读 Reka 源码确认：`DismissableLayer` 的 Esc 用 vueuse `onKeyStroke` 挂在 window 的冒泡阶段。窗口的 Esc 只在焦点在窗口里时处理；焦点在外面时不处理、不阻止默认行为，页面自己的 Esc 照常工作。
- S1b `61b53e9c0`：
  - `ModalDialog`、`FloatingWindow` 加 `dirty`：关闭请求先问“放弃没保存的修改？”，选“继续编辑”时焦点归还；`closeOnRequest=false` 时以宿主为准。
  - 框里有输入、却没声明 `dirty` 时，开发构建提醒一次（新增内部零件 `src/dev-warn.ts`，测试经注入接住）。
  - 默认页脚只在给了 `confirmLabel` 时画确认按钮，删掉 `dialog.confirm` 文案键，加放弃确认的三个文案键。
  - `FloatingWindow` 的 Esc 只在焦点在窗口里时处理，并外露 `raise()`。
  - `Drawer` 删 `modal`，Lab 删掉“左侧、非模态”场景。
  - 组件文档同步改了。
  - 新测试 `dialog-guard.test.ts` 25 条；nb-ui 弹窗相关的 208 条测试通过；nb-ui 与 neuro-book 网页部分的类型检查通过。
  - 变异检查 6 项都被抓到：dirty 分支、窗口 Esc 看焦点、确认按钮要名字、开发构建提醒、`raise` 外露、继续编辑后焦点归还。
- S2 `c0a944319`：
  - `AlertDialog` 改建在 `ModalDialog` 上：固定 `alertdialog` 角色、点遮罩不关、打开时焦点在取消、`default` 尺寸。标题与确认按钮的名字改成必填，删掉文案键 `alertDialog.title`、`alertDialog.confirm`，加 `alertDialog.failed`。
  - 新增 `run`：进行中按钮停用、Esc 不关、不重复执行；resolve `null` 关闭；resolve 字符串留着，写进正文的失败段落；reject 写通用失败文字；进行中关掉或卸载时结果作废。新增 `alternateLabel`。保留 `#description`，删掉触发器插槽与 `defaultOpen`。
  - 偏离计划一处：reject 的错误不“再抛”，交给新的内部零件 `src/report-error.ts`（浏览器的 `reportError`，没有时 `console.error`）。理由：再抛会变成没人接的 Promise 拒绝，测试里没法断言；`reportError` 同样不吞，全局错误处理看得到，与 nb-layout `useGridLayout` 落账后通知的做法一致。测试经注入接住。
  - 循环引用：`ModalDialog` 的放弃确认就是 `AlertDialog`，`AlertDialog` 又建在 `ModalDialog` 上。放弃确认改成第一次要用时才挂上，否则一层套一层挂不完。
  - `role="alertdialog"` 盖得过 Reka 给的 `dialog`（测试验证），`DialogSurface` 不用加角色参数。
  - 先钉后换：7 条现有行为的用例先在旧实现上通过（含 `update:open(false)` 先于 `confirm`），换实现后照样通过。`lab-command-scene.ts` 里说反了先后的注释已改正。
  - nb-story 问答页改成受控写法。Lab 换成自己的夹具，场景有危险、普通、第三个出口、等结果、失败留着、长英文；playground 夹具补上 `confirmLabel`。
  - 文档：`AlertDialog.md` 重写；`ModalDialog.md`、规范的 4.2 与“打开态”“事件”两条、自检清单里事件先后那条改成新行为。
  - 补上 S1b 漏改的一个用例（`components.test.ts` 期望默认页脚两颗按钮）：S1b 只跑了弹窗相关的测试，没跑 nb-ui 全量。
  - 验证：nb-ui 全量 664 条通过；7 个包的类型检查通过；`governance:check`、`docs:check` 通过，没有新增警告。变异检查 11 项都被抓到；第一轮有 2 项活下来（焦点在取消、晚到的结果），补强了这两条用例。
  - e2e 待跑：当时负载 23。等降下来跑 nb-ui `dialog-surfaces.spec.ts`、nb-story `qa.e2e.ts`，以及 neuro-book 里几处代表（设置窗口里的确认、文件删除、书架）。

## 下一步

1. 跑完 S2 的 e2e。
2. S3 机检 `scripts/ci/ui-conventions.ts`，报告模式接入 `governance:check`。
3. S4、S5 按清单派 Sonnet 编码子代理分批迁移。
