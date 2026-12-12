---
schema: nbook.task/v2
taskId: t18-messages-float-window-im
status: done
updated: 2026-12-12
---

# 消息视图浮动成窗口时像 IM：列表栏可拖宽、bot 与会话的切换控件、浮动窗里视图自绘头

## 目标与范围

开发者 2026-11-25 把“消息”视图浮成窗口来看（[t15](../t15-messages-view/README.md) 的成果），指出三处，目标是浮成窗口时像 IM 软件：

1. **列表栏拖宽**：列表栏现在固定 260px、只有收起按钮。改用 nb-layout 的 `Splitter`：拖动改宽度，拖窄过了最小宽度吸成头像列，往回拖展开；宽度由宿主记住。nb-agent-ui 新增对 nb-layout 的依赖。`Splitter` 会裁切面板，窄版的列表是压在聊天区上的抽屉，列表要在两处之间挪动而不重挂；挪不干净时把缺口提给 nb-layout（导出不管面板、只给分隔条的零件）。
2. **bot 与会话的切换控件**：现状是 nb-ui 的下划线 `Tabs`，开发者觉得丑。出静态稿定。
3. **浮动窗里视图自绘头**：现状是工作台的面板头（“消息”一行）加对话头（“星璃”一行）。浮动窗的外框来自 nb-layout（矩形、叠放、缩放手柄），头由工作台的 `WorkbenchPanelHead` 画；已有的“视图接管标题区”（[`workbench/views.md`](../../../../../docs/specs/workbench/views.md) 输出 19）只给标题行里的三格，消息视图宽版交还了它（t15 决定 6）。改成浮动窗里内置视图可以自绘整个头：工作台不画标题行，视图画到顶、标出可拖的区域，框架按钮由工作台叠在右上角并告诉视图留多少位置，键盘移动与右键“移动到”仍归工作台。只对浮动窗，停靠时不变。

合同：[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md)、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md)（消息视图的版式）；[`workbench/views.md`](../../../../../docs/specs/workbench/views.md) 输出 19 与 [`ui/workbench-layout.md`](../../../../../docs/specs/ui/workbench-layout.md) 输出 39（第 3 条要改）。

## 开发者的决定

1. 第 3 条按“浮动窗里自绘整个头、停靠不变”走（2026-11-25 答“同意”）；第 1 条直接做，第 2、3 条出静态稿，定了再写 Spec 与计划。
2. 评审板第 1 轮（开发者 2026-11-25，两题都按推荐）：浮动窗的头用自绘头（列表栏通到顶，对话头那一行就是窗口头，“回到停靠”在右上角、排在“⋯”后面，两栏第一行等高）；bot 与会话的切换用标题式（没有横线，当前页靠字重与颜色区分，未读数跟在“Bot”后面，收起按钮在这一行右端）。
3. 第 3 条的计划（[`plan.md`](plan.md)）三处待确认都按推荐（开发者 2026-11-25 答“都同意”）：框架按钮沿用悬停这块窗才显示；键盘用的标题按钮平时看不见、聚焦时显示在左上角；浮动窗窄于 600 像素（窄版）时也自绘头。
4. 评审板第 2 轮（开发者 2026-11-25，计划草稿 2 的三处取舍）：视图加载中、出错时浮动窗照常画面板头，就绪才自绘（`loading-head = ready`，没按推荐；就绪那一刻内容上移 32 像素，接受）；窄版自绘时标题按钮的 Enter 不开抽屉，抽屉只由头像列顶上的按钮开（`narrow-enter = noop`）；窗里加第二个标签或拿走时内容上边距直接换、不过渡（`second-tab = instant`）。

## 当前状态

- 2026-11-25 经 nbdev 新建。评审板第 1 轮（[`artifacts/review/index.html`](artifacts/review/index.html)）两题已答，见决定 2。草稿在草稿 worktree `.worktree/w00043-t18-drafts`（分支 `w00043-t18/drafts`，不合并），Lab 组件 `MessagesWindow`。
- **第 1、2 条已合入 master（`4606b9c95`）**：
  - 第 1 条 `f637471ae`：`AgentMessages` 的列表栏与聊天区改成 nb-layout `Splitter` 的两块面板；列表栏 200 到 420 像素、聊天区至少 320 像素，拖到 200 以内再过 40 像素收成头像列；宽度由宿主记在内存里（同收起状态，重开窗口回到 260）。
  - nb-layout 的两处改动：`SplitterPanelConfig` 加可选的 `overflow: "visible"`（面板一律裁切溢出，窄版的列表抽屉要从 52 像素的头像列那块面板里伸出去；用 `Teleport` 挪列表会丢焦点与滚动位置）；预览回到手势开始时的样子时补发一次 `gesture-update`（审查第 1 条）。API 报告、`CHANGELOG.md`、应用的 SDK 快照跟着更新。
  - 发布脚本 `eaf3d66ea`、`c88a69f5b`：nb-agent-ui 新增对 nb-layout 的发布依赖，只载源码包的 `release:check` 与 `release:publish` 的闸门原先把 nb-layout 当成不发布的包；`checkReleasePackages` 缺省认已首发的生成包。**下次发版时 nb-layout 要与 nb-agent-ui 一起提版本**（nb-agent-ui 用到了新的 `overflow`）。
  - 第 2 条 `55579e680`：`AgentMessagesList` 的 nb-ui `Tabs` 换成标题式的 `tablist`，收起按钮经插槽 `switch-end` 进这一行；中文标签写“Bot”。
  - 实现审查：Sonnet 9 条（阻断 1、重要 1、建议 7），[处理](evidences/impl-review-1-disposition.md)，修正 `c88a69f5b`。接受取舍、交开发者知悉的两条：头像列与列表在收起那一刻直接换、不随 280ms 的宽度过渡；视图窄、宽度被压着时拖一下，记着的宽度换成压过的值。
  - 验证：nb-layout bun 670 条、vitest 358 条；nb-agent-ui bun 301 条、vitest 225 条；应用 agent、bots、Lab 的 vitest 125 条、agent 与 SDK 的 bun 80 条；发布脚本 vitest 120 条、`packages.test.ts` 13 条；类型检查三个包；`api:check`。e2e：`lab-agent-ui` 的“消息视图的分栏”6 条，`agent-conversation`、`bots-chat` 32 条里 31 条一次过、“按状态换场景”一条（测试自己的请求被对端断开）单独重跑通过。合入前那一轮与两条归为原有或负载的失败见处理表末尾。
  - 变异检查：宽度回写、收起回写、面板不裁切、发布检查的缺省、补发预览（组件测试与 e2e 各一条），都有用例失败。第一版的窄版用例没看住“不裁切”（`click` 会先把行滚进被裁切的面板再点），改成按行中心 `elementFromPoint` 判断。
  - Spec（planned）：`22101b06b`，[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 消息视图一段。
- 第 3 条（浮动窗自绘头）：计划草稿 1 开发者已确认（决定 3）；设计审查（Sonnet）13 条，阻断 2、重要 8、建议 3，[报告](evidences/design-review-1.txt)、[处理](evidences/design-review-1-disposition.md)。按审查改成草稿 2（[`plan.md`](plan.md)），按钮画到窗口零件层、内容上移、拖动区由视图声明，三处取舍经评审板第 2 轮定了（决定 4），计划按它定稿。

- **第 3 条已合入 master（`9036f72d7`）**（分支提交 `21915a5c7`、`8f77e3d99`、`955335994`、`8b0081bf1`，审查修正 `e6a75201a`、`74f09b38c`、`a74fefe06`，两次并 master `ae5697f74`、`f44a5b153`）：
  - 工作台：视图声明 `VIEW_OWN_HEAD {band}`（与 `VIEW_HEAD` 一起读，不进 SDK）；只有一个标签的浮动窗、视图实例就绪时自绘：表面不画面板头、内容顶到窗口顶、圆上角，工作台在内容里盖一条高 band 的头（框架按钮在右上，悬停这块窗才显示；标题按钮透明，只在键盘聚焦时显示），经 `--workbench-own-head-inset-end` 告诉视图右边留多少。视图用 `data-window-drag` 标拖动区：按在区里、中间没有可交互元素时拖整个窗，右键空白开“移动到”。
  - 消息视图：浮动时对话头、头像列顶行、列表的切换行同高 40（`MESSAGES_HEAD_BAND` 一处定义；nb-agent-ui 在 `windowDrag` 时缺省也是 40），都是拖动区；窄版抽屉从头下面开。
  - 偏离计划：头不放窗口零件层，放在内容里（审查第 1 条：零件层里焦点、F6、当前面板都认不出它）；没有加 `WorkbenchSurface` 的 Lab 场景，改由产品 e2e 走真实外壳；浮出与停靠的飞行不跳在 e2e 里量不了（减弱动效），留给真实页面走查。顺带修了第 2 条的字号：标题式标签用的 `--text-base` 不存在，改成 `--text-sm`（13px，就是开发者此前看到的大小）。
  - 实现审查：Sonnet 8 条（重要 3、建议 5），[报告](evidences/impl-review-2.txt)、[处理](evidences/impl-review-2-disposition.md)；接受取舍 1 条：窄版抽屉开着时浮出，Esc 后焦点到 body。
  - 变异检查：拖动区的可交互判定、右边留位变量、单标签判据、圆上角、标题按钮只在键盘聚焦时显示，都有用例失败。最后一条第一版空过（鼠标浮出后焦点其实在 body），改成鼠标操作后由程序聚焦再断言。
  - 验证：e2e `agent-conversation`、`workbench-float`、`workbench-views`、`bots-chat` 83 条全过（最后一处修正后 `agent-conversation` 26 条、`lab-agent-ui` 的“消息视图的分栏”5 条再跑全过）；`lab-agent-ui` 的 714、735 两条单独过，572（角色模型选择器）在 master `94907df91` 的对照 worktree 上同样失败，归原有。
  - `lab-scenes`（临时滤掉 ThemeEditor 的原有 404 才跑得到版面比对）与同一 master 的对照逐条比：新场景多出“头像列顶上按钮的聚焦光晕被裁”（Lab 不给头高、按缺省 32 时按钮离列顶 2px），改成 `windowDrag` 时缺省 40 后消失；其余与 master 相同（切换行的光晕被裁是所有消息场景原有的）。
  - 开发服务上的真实页面（不减弱动效，`--sample`）：浮出与回到停靠的飞行逐帧单调（13、20 帧，没有回跳），按对话头空白拖窗挪了 (-60, +30)，回到停靠后自绘头与拖动标记都去掉，控制台没有报错与警告。

- 2026-12-12 Spec 晋升收口（补测合并提交 `942d3c747`，Spec 提交 `5d2f1e177`；逐句核对见 [`evidences/promotion-check-sonnet.txt`](evidences/promotion-check-sonnet.txt)，补测与变异检查见 [`evidences/promotion-tests-report.txt`](evidences/promotion-tests-report.txt)）：
  - 补测：`layout-drag.dom.test.ts`（`windowDragRegion`）、`layout-present.test.ts`（自绘头窗上边距）、`agent-conversation.e2e.ts` 自绘头用例（聊天头按钮上不起拖、图片上右键、F6、region 名称）、`agent-messages-float.e2e.ts`“顶格”用例（`--workbench-own-head-inset-end` 的写入、聊天头右端不留位）；变异检查五处都有断言挂掉。
  - 去掉标记：`workbench/views.md` 输出 19“自绘头”的总标记（声明、单标签浮动窗就绪才自绘、不画面板头、内容到窗口顶、`ownHead`、顶格、右端不留位、`--workbench-own-head-inset-end`、标题按钮、`data-window-drag`、`slots` 为 null）；`ui/workbench-layout.md` 输出 20 的自绘头前半（不画面板头）、输出 39 整窗移动。两份 Spec 的“验收与 Smoke”补了 views 验收 12、layout 验收 38，“证据”补了测试链接。
  - 保留 planned 并把标记缩到那半句：自绘头窗“按已提交的文档算”；窗里有几个标签、加载中、交付撤回与“直接换、不过渡”（产品里消息视图只允许单标签，到不了多标签）；视图声明的动作画进自绘头与竖直居中；`claim` 写 false 不起作用；layout 输出 20 的“拖到头上是添加到最后”（自绘头版）；输出 20 的“面板头回来、不过渡”。别的 planned 属 t19、t20 的侧轨版式，不动；`conversation.md` 输出 57“头只写标题与动作”属 t19，措辞不清，不动。
  - 输出 51 改成贴实现：原文“视图声明的与贡献的标题动作排在聊天头右端，按聊天头实际宽度预算，放不下进‘⋯’（planned）”，实现是工作台经 `#actions` 把动作盖在自绘头那一条右端、占的宽度经 `--workbench-own-head-inset-end` 让给视图，聊天头不做预算；Spec 改写成这个说法（动作画进自绘头仍无测试，保留 planned）。
  - 证据缺口：F6 修正后未变异的自绘头用例没有留下整条通过的记录，只有变异运行各自挂在目标行。
- 2026-11-30 开发者撤回 `dock-seam`：“这个问题好过时了，现在设计好像和当时不一样了，如果还有问题可以重新开一轮评审稿”。t19、t20 已把停靠时的画法重做，这一题不再实施；以后看到接缝问题另开一轮评审。

## 下一步

无。
