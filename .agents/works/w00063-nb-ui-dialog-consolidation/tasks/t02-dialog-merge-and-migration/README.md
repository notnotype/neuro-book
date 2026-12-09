---
schema: nbook.task/v2
taskId: t02-dialog-merge-and-migration
status: done
updated: 2026-12-09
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
  - e2e：nb-ui `dialog-surfaces.spec.ts` 7 条、nb-story `qa.e2e.ts` 14 条通过（含问答页删除对话的确认）。neuro-book 的 `settings`、`bookshelf`、`models` 三个文件 65 条通过、1 条失败：`settings.e2e.ts:371` 在第一条断言期望活动栏底部 2 个按钮，实际 3 个（w00053 t09 给统计插件加了图标，用例没跟着改），分支起点之前就有，与弹窗无关；这条后面开设置窗口的步骤没跑到。
- S3 `2ab324c6f`：
  - 新机检 `scripts/ci/ui-conventions.ts`，用报告模式接入 `governance:check`：三条规则（挡页面要写理由、有输入要绑 `dirty`、挡页面的框里不开窗口），按导入认组件（含 `as` 别名、nb-ui 内部的相对路径默认导入），跳过旧应用、Lab、草稿与测试。解析模板传 `comments: true`，测试用 `NODE_ENV=production` 的子进程验证注释照样保留。
  - 根 `package.json` 的 devDependencies 显式声明 `vue`（锁文件只多一行，没有新下载）。
  - 规范 4.2 补上注释的确切写法、机检与 `dirty`，并改掉 `Drawer` 还写着 `modal` 的旧句子。
  - 10 条测试；变异检查 8 项都被抓到，第一轮“理由可空”活下来，补了“逗号后面空着”的用例。
  - 现在仓库里报 119 条：`modal-reason` 77、`dirty` 42，没有“框里开窗口”。按包：neuro-book 72、官方站小说前端 16、官方站 14、dev-panel 6、nb-story 5、nb-agent-ui 4、nb-ui 2。全表存在本地 `ui-conventions-findings-s3.json`（与 t01 的清单放在一起），是 S4、S5 迁移的核对表。

- S4、S5 的做法：六批，每批一个 Sonnet 编码子代理、一个 worktree（`.worktree/w00063-t02-<批>`，从 Work 分支开），共同说明与各批说明在本地 `/tmp/claude-w63/s4/`。主会话审 diff、合入 Work 分支、补修，Spec 在 master 上按各批报告改。六批：canon；plot、agent、bots；models、plugins、feedback、settings、telemetry、stats、stickers；projects、desktop、editor、explorer、workbench 与 `src/web`；官方站两个前端；dev-panel、nb-story、nb-agent-ui、nb-ui。拿不准的几处按规则 4.2 定：“检测全部模型”用 `Popover`；选目录、裁头像、保存撞上别人的改动算“阻断”；新建表情包、新建 Profile 用窗口；dev-panel、nb-story 是工具应用，不算网页表单例外；官方站两个前端的表单全按“网页表单”例外。
- S4 已合入两批：
  - plot、agent、bots（3 个提交）：表单改窗口并绑 `dirty`，添加前史与会话改名改 `Popover`，删除目标在框里等结果；剧情工坊“新建剧情线”多出的确认与裸 `<textarea>` 一并修了（保存按钮丢了主样式，合入后补回）。删除 Profile、删除 Bot 的确认没改 `run`：失败走宿主通知与页面模型，改要先动返回值与 Spec。
  - canon（2 个提交）：条目属性、新建条目、元素对话框改窗口；删除条目、去掉模块、去掉元素、恢复默认版式、强行解除独占改 `AlertDialog` 加 `run`；还原与文字冲突保留 `ModalDialog`（还原要按阶段换内容，`AlertDialog` 装不下）；人物改名改 `Popover`。
- 迁移中补到 nb-ui 的两处缺口：
  - `FloatingWindow.confirmDiscard()`：只用一个窗口编辑几个对象的宿主，换对象前先问；没改动直接答可以。目标分页、权限规则页、canon 的元素窗口改用它，canon 原先为此自搭的确认框与四个文案键删了。
  - `DropdownMenu` 收起时不再把焦点从选中项打开的窗口、浮层里抢回触发器（Reka 缺省延后一拍、不看焦点在哪就还）：从“更多”菜单打开的条目属性窗口原先焦点落在窗口外、Esc 不生效；canon 为此在测试里手动聚焦的绕法改回了自然流程。会话改名浮层多半也是这个原因，开发服务上再点一遍确认。
  - 两处都有测试与变异检查（各 3 项都被抓到）。
- Spec：plot、agent、bots 与 canon 两批的措辞已在 master 改（`aaab46997`、`d9dc36dff`）。`canon/author-ui.md:277` 一处迁移前就与实现不符（元素列表的整段文字），不属本 Task，留着。
- S4 又合入两批：
  - models、plugins、feedback、settings、telemetry、stats、stickers（5 个提交）：模型编辑、管理模型、添加服务商、问卷、表情包名字改窗口并绑 `dirty`（问卷自带的丢弃确认与四个文案键删了）；“检测全部模型”改 `Popover`；插件的安装、重启、卸载与清除统计、删除表情改 `AlertDialog` 加 `run`。三处单窗口宿主合入后接上 `confirmDiscard`（模型用例改成“先问再换”）。接受的取舍：导入冲突框有两个要等结果的出口，保留 `ModalDialog`；设置窗口 `dirty` 写 `false`（设置模型自己先问一次，免得问两次）；删除服务商不改 `run`；插件降级用危险色调、安装与升级用中性；表情包删除失败时框里与通知栏各一份（模型对每次写入失败都发通知，只为删除改要连 Spec 一起动，收益小）。
  - projects、desktop、editor、explorer、workbench 与 `src/web`（7 个提交）：书架新建与作品信息按例外保留居中模态、绑 `dirty`；选目录、粘贴撞名按“阻断”；关闭询问、编辑器的关标签与关窗询问、资源管理器的删除与“复制未保存的文件”改 `AlertDialog`（后两者带第三个出口）；展示名改 `Popover`；主题编辑器 `dirty` 写 `false`（改动随改随写）。编辑器“全部保存后仍有失败”只有一颗“知道了”，`AlertDialog` 装不下，保留 `ModalDialog`。
  - 这批暴露出 S2 的一处设计问题：`AlertDialog` 按 Esc 只发 `update:open(false)`、不发 `cancel`（照搬了 Reka 的旧行为），三处宿主各自在微任务里把 Esc 补成取消。改上游：Esc 等于取消，先关再发 `cancel`；三处补丁删了，原有的 Esc 用例照样通过，变异检查 nb-ui 1 条、宿主 5 条失败。还在跑的官方站一批已告知并允许并入这次修复。
- Spec：models、feedback、stats、stickers、插件安装（`159915052`）与书架、资源管理器（`26621e28d`）的措辞已在 master 改。
- S5 两批合入：
  - 官方站两个前端（4 个提交，期间按主会话的许可并进了 Work 分支一次）：表单按“网页表单”例外保留 `ModalDialog`、绑 `dirty`；管理后台的通用确认 `AdminConfirmDialog` 改成 `AlertDialog` 上的薄壳（12 处调用不动），账号页撤销、停用与创作台的删除改 `run`；轮换密钥、重置密码、签发注册码这类成功后同框换内容的保留 `ModalDialog` 写“确认”；创作台四个表单补上了缺的取消按钮。计划点名的“注册码第二步点外面就丢码”前提不成立：码在列表里一直可见，没有锁结果步。接受的取舍：限流（`rate_limited`）后确认框不再倒数，只写一句“稍后再试”（`AlertDialog` 没有倒数，服务端照样限）；评论列表的删除、隐藏结果走页面事件，不改 `run`。
  - dev-panel、nb-story、nb-agent-ui、nb-ui（4 个提交）：dev-panel 的消息窗口、nb-story 的服务商与修订表单、对话视图的上下文检查器与分支树、模型目录改窗口；dev-panel 用 `Dialog` 搭的四个确认改 `AlertDialog`；nb-ui 自己的 `DetailDialog`、`ImagePreviewDialog` 补“只看”注释。nb-story 的模式提示要确认键倒数 3 秒，`AlertDialog` 做不到，保留 `ModalDialog`。
  - 合入后全仓库机检为零。
- Spec：对话视图与 nb-story 修订表单（`41e1928aa`）已在 master 改；官方站的 Spec 只写接口，不用改。
- 收口验证（合入全部六批之后）：7 个包的类型检查、`governance:check`、`docs:check` 通过；nb-ui、nb-agent-ui、nb-story、dev-panel、官方站两个前端与 scripts 的测试全过；neuro-book 改过的 19 个目录 bun test 4081 条全过、vitest 1246 条有 1 条失败：`ProvidersPage.dom.test.ts` 的协议检测“焦点留在按钮上”，单独连跑 10 次全过，这次改的焦点逻辑（`focusCheckButton`）只在“检测全部”的确认里调用、走不到这条，归为 19 个目录一起跑时的偶发。
- S6 `d860d0322`：机检改成失败（临时删掉一处注释，`governance:check` 以 1 退出并报出位置）；`migration-0.5.md`、nb-ui 与 SDK README 的链接；应用 CHANGELOG 的“不兼容的改动”与“改动”。与计划不同的两处，都照仓库已有的做法：
  - `PLUGIN_API_SINCE` 不在分支上改：发布手册“发版”第 2 步规定有不兼容改动时在发版那一步改成当次版本，CHANGELOG 的“不兼容的改动”就是给发版人的信号。
  - nb-ui 版本号不在分支上升到 0.5.0：0.4 那次也是发版时才改，因为要连带改主题的 `hostVersion`、`NB_UI_VERSION` 与依赖它的包；写进了 `migration-0.5.md` 末尾的“发版时一起改”。
- 已知、不在本 Task 修：canon 条目页在写入被挡或条目被删时直接关掉条目属性窗口（不经关闭请求），已填的内容不提示就丢；plot 的待定、伏笔等表单里还有裸 `<textarea>`。
- S7 第一轮 e2e（`d860d0322`）：nb-ui、nb-story 四个文件通过；官方站假接口一组 144 过 7 挂，都在 `legal.e2e.ts`（条款版本日期写死，原有）；neuro-book 31 个文件 404 过、12 挂、10 没跑到。逐条归类：
  - 原有 5 条：`settings.e2e.ts:371`、`files-explorer.e2e.ts:758`（已有记录）；`canon-character.e2e.ts:90`、`canon-modules.e2e.ts:322`、`canon-layout-edit.e2e.ts:162`：基线提交 `e4381b88b` 给人物加了五个分页、把“编辑版式”挪进“…”菜单，三个用例没跟着改。
  - 这次带来的 6 条，都已修：
    - `agent-conversation.e2e.ts:581`：设置窗口里点“上移”后列表重排，焦点所在的按钮被移走、焦点掉到 body，窗口不再认 Esc（与审查第 1 条同类）；
    - `files-explorer.e2e.ts:507`：右键菜单选“修改展示名”后，宿主把焦点还给树，展示名浮层以为焦点出去而关掉；
    - `desktop-close.e2e.ts:93`：关窗询问框退场时失败说明已经进场，两个框带同一个标记，用例改按文字认；
    - `lab-explorer.e2e.ts:51`、`lab-scenes.e2e.ts:41`：`DialogSurface.md` 的验证入口还指向 `Dialog`；`AlertDialog` 的说明自己起 id，与 Reka 分配的描述 id 对不上，开发构建报“缺描述”；7 个 Lab 草稿的模态框有输入却没传 `dirty`。
  - `page-agent-guide.e2e.ts:318`（弹层一项的背景色）第二轮通过，归为偶发。
- 实现审查（Sonnet，报告见 [evidences/impl-review-sonnet.txt](evidences/impl-review-sonnet.txt)）：0 阻断、2 重要、8 建议。处理：
  - 第 1、2 条（换对象选“放弃”后焦点丢在 body；几个窗口同时开着时 Esc 只给最后打开的那个，焦点在较早的窗口里按 Esc 没反应）：在 nb-ui 一处改。Esc 归焦点所在的窗口；焦点在 body 上时归最后用过的窗口，指针按在窗口以外或焦点进了页面别处之后不再算。放弃确认收起后，框还开着就把焦点放回框里，原来的元素不在了就给外框。`88ed059f3`。
  - 第 5 条（保存进行中 `confirmDiscard` 照样弹确认）：进行中答“不换”，不管有没有改动，与进行中不能关一致。`88ed059f3`。
  - 第 3 条（`CloseLayer` 的旧注释）、第 7 条（“检测全部”浮层没有退场）、第 8 条（失败原因没有过渡）、第 10 条（两个组件互相导入的约束写进注释）：改了，`dd99bd829`、`2e3411a3c`。
  - 第 4 条（机检用正则读导入）：改成语法树，只认 nb-ui 与插件 SDK 的组件入口，认整包导入；开关、勾选、单选、滑块也算输入，全仓库因此多报的一处（首次启动向导，开关当场生效、框关不掉）写 `:dirty="false"`；规范 4.2 写明 `v-if`、`v-else` 各画一个框时每个分支前各写一行。`d7092afe4`。
  - 第 6 条（确认框退场动画里，按钮名字与色调随宿主状态翻转）：记为已知限制。只出现在关闭的那一下退场里，要改得每个宿主把显示用的数据留到 `closed`，或让 `AlertDialog` 在关的那一刻快照全部属性，收益小于改动面。
  - 第 9 条（“换对象前先问”在各宿主里各写一遍）：不改。进行中不换已经收进 nb-ui，宿主剩下的只是 `raise` 与“是不是同一个对象”，各宿主判断同一对象、换内容的方式不同，收成组合函数要多一个公开接口。
- 修 e2e 时多出的一处 nb-ui 改动：`ModalDialog` 加 `description` 插槽（Reka 的 `DialogDescription`，`aria-describedby` 由 Reka 指过去），`AlertDialog` 的说明经它画。
- 修完的验证：nb-ui、neuro-book 的类型检查与 `governance:check` 通过；新测试的变异检查弹窗 5 项、机检 4 项都被抓到。`test:affected` 因根 `package.json` 动过跑了全部包，4 条失败都在分支没碰过的代码里：nb-site-identity 的两条架构测试（`index.ts` 被认成写会话与令牌的文件）与 `watch.test.ts`（监视列表多了 `nb-markdown-core`）单独跑也稳定失败，基线上就有；`browse.test.ts` 的“展开的目录改名”单独连跑 3 次全过，是全量并发下的偶发。
- S7 第二轮 e2e（`29f765d93`）：nb-ui 42 条通过；neuro-book 8 个文件（第一轮挂的 6 个，加改过的 `models`、`lab-nb-ui`）115 过、2 挂：`files-explorer.e2e.ts:758` 原有；`lab-scenes.e2e.ts:41` 剩下的都与弹窗无关、代码分支没碰过：ThemeEditor 的 404（已有记录）、BotAvatar 的 404、HomepageSanctum 换幕时“工作台不在”，第一轮里也有，判为原有（推断，没在 master 上对照）。
- 开发服务走查（Sonnet 子代理，开发构建、亮色，10 个场景，报告在本地 `/tmp/claude-w63/walk/report.txt`）：从菜单打开窗口后的 Esc、放弃确认、两个窗口的 Esc、焦点被移走后的 Esc、确认框的第三个出口、等结果与失败的过渡、设置窗口里的确认、右键菜单打开的浮层、条目属性窗口在 390 宽都通过。3 条产品问题，都已修、在开发服务上复跑通过：
  - 会话改名浮层贴在整个列表的底边、超出视口，关闭后焦点落在 body：宿主按 `data-session` 找行，行上没有这个属性。会话面板的行按钮加 `data-session`（`nb-agent-ui` 的合同写明）；改名后列表重排时把焦点还给这一行；补 e2e。
  - 设置窗口里选完下拉，焦点落在 body，Esc 关不掉窗口：nb-ui `Select` 原来整个拦下 Reka 的还焦点（为了不让焦点环闪一下），键盘用户选完就丢了位置。改成与 `DropdownMenu` 一样，等一个宏任务、焦点还丢着才还给触发器；nb-ui e2e 补鼠标、键盘、Escape 三种收起。
  - 确认框三个长英文出口在 390 宽溢出 19px：按钮放不下时折到下一行并铺满，放得下时照旧等宽一行；nb-ui 验收页加窄屏场景与 e2e。
  - 顺带改的上游一处：nb-ui `Popover` 原来只在 Escape 关时把焦点还给锚点，宿主提交后改 `open` 关掉、没给锚点的触发器模式都落在 body，违反规范第 5 节第 5 条（关浮层后焦点回触发器，点外面关的除外）。改成点外面以外都还。
  - 变异检查：`Select` 1 项、确认框折行 1 项、`Popover` 2 项，都被抓到。
  - 两条没算问题：改名后右栏另一份列表隔一会儿才变成新名字（会话列表原有的 15 秒轮询）；取消关标签时控制台的 `refusal.closeCancelled` 警告（编辑器命令返回“不可用”时原有的日志）。走查在 git 忽略的 `.dev-sample`、`.dev-state` 里留了样例改动（一章加了字、一个内容文件夹、一个服务商、状态栏顺序）。

- S7 第三轮（走查修正之后，`610e561de` 记的几处改动都在内）：nb-ui、nb-agent-ui、neuro-book 的类型检查与单测，nb-ui、nb-story 四个文件的 e2e 全过；neuro-book 31 个文件 406 过、9 挂、12 没跑到。9 条都与这次改动无关：
  - 原有 7 条：`canon-character.e2e.ts:90`、`canon-modules.e2e.ts:322`、`canon-layout-edit.e2e.ts:162`（见第一轮）；`canon-modules.e2e.ts:188`：基线之前的 `0129c934f` 给关系加了“起因”引用字段，“添加关系”窗口里有两个条目选择框，用例按 `getByRole('combobox')` 取一个，写在那之前（第一轮也挂在这里，当时漏了归类）；`canon-author.e2e.ts:688`、`settings.e2e.ts:371`、`files-explorer.e2e.ts:758`（已有记录）。
  - `lab-scenes.e2e.ts:41`：只剩 ThemeEditor 与 BotAvatar 的 404、HomepageSanctum 换幕，同第二轮。
  - `bot-settings.e2e.ts:471`（名字清空后失去焦点，框里回到改名之前的旧名）：分支没碰 `BotIdentity` 与 nb-ui 的输入控件，第一轮通过，单独连跑 6 次全过，归为连跑 31 个文件时的偶发。
- 规范与迁移说明（`e8bd7f2c8`）：`ui-development-spec` 4.4 加“其余浮层收起后的焦点”（不整个拦下原语的还焦点，等一个宏任务、焦点还丢着才还），自检清单加“浮层收起后焦点不落在 body”；`migration-0.5.md` 的“行为变了的”写 `Select`、`Popover` 的新焦点去向。
- 合入前并进 master（`76a23e23a` 之后的 64 个提交，没有冲突）：master 新带进的 w00038 t03 插件页草稿 6 个文件还用 `Dialog`，迁到 `ModalDialog`（草稿不受机检，照分支上迁过的草稿写 `:dirty="false"`）；另改了分支自己漏的旧名：nb-ui README 的导入示例、首次启动向导的说明（`21d02110b`）。master 那 64 个提交在草稿之外只改了插件 SDK、命令行与服务端启动，不碰界面，前三轮的 e2e 结论不受影响。并进后 neuro-book 类型检查、`governance:check` 通过；`lab-scenes.e2e.ts` 重跑，所有场景都挂上，新迁的草稿没有报错与警告，失败的仍只有上面三类原有问题（挂在第 151 行，后面的版面比对没跑到，master 上同样）。

## 下一步

1. 已合入 master（开发者 2026-12-09 同意），合并提交 `2ab175415`；合入前试算无冲突，并进分支之后 master 只多了 4 个 Task 记录的提交，Spec 没变。
2. 已知、不在本 Task 修的照旧：canon 条目页写入被挡或条目被删时直接关掉属性窗口；plot 表单里的裸 `<textarea>`；上面四条 canon 原有失败与 `bot-settings:471` 的偶发。
