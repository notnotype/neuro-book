# w00043 t39 实施计划（草稿 2）：bot 体验的零碎

状态：草稿 2，2026-12-14 按开发者对草稿 1 两项待确认的决定改（见下面 Context 的“开发者的决定”），未审查，未实施，没有改产品代码。草稿 1 是 2026-12-13 Sonnet 写的（`ad6c31473`）。代码与 Spec 读的是 master 当日的版本；停止与缓冲区的时序用真实内核跑了探针（[evidences/stop-probe.txt](evidences/stop-probe.txt)）。

细节拆在 `plan/`：[design.md](plan/design.md)（五片的设计与读代码得到的事实）、[spec-and-tests.md](plan/spec-and-tests.md)（Spec 改动清单、验收映射、测试与变异）。派实施子代理时给本文件与它那一片。

## 1. Context

来源：[user.txt](../../research/2026-12-12-bot-experience/user.txt) 条目 14；[daily.txt](../../research/2026-12-12-bot-experience/daily.txt) 发现 3（停止与继续）、发现 5 第 2 条（续跑耗时）、发现 6（会话列表里的主对话）。Work README 2026-12-12 一行：开发者“同意，就这么走”，按主题建 t35 到 t39，t39 是体验里零碎的一束。t38（新用户上手）另有会话在写，不在这里。

这些问题都不改产品的主流程，改的是几处文字、一个丢话的口子、一个计时口径和一个列表的范围。bot 的主对话与普通会话用同一个对话视图与同一套停止与缓冲区，所以改动对两者同时生效。

开发者的决定（2026-12-14，对草稿 1 的两项待确认；原文在 Task README 的“当前状态”）：

1. **叫法**：补充说明不变；Ctrl/⌘+回车发的、等这一轮结束才发的改叫“稍后发送”（原“排队”）；两种合起来叫“待发消息”（例如“已暂停 2 条待发消息”）。只改文案。
2. **“开着的”**：资源管理器会话视图的“开着的”不列有归属的会话树（bot 的主对话与它派的子会话），与“全部”一致。主对话有自己的入口，只在来源上过滤，可逆。

名词（全文用这几个，不另造；中文是界面上的词，英文是 en-US 目录里的词）：

| 叫法 | 英文 | 含义 |
|---|---|---|
| **补充说明**（内核的 steer） | Add note（发送键）、Note（列表标签） | 运行中发的话，在这一轮的下一步之前插进去，模型马上看到。运行中回车发的就是它。叫法不变 |
| **稍后发送**（内核的 followup；原叫“排队”） | Send later（发送键与列表标签都用） | 运行中发的话，等这一轮结束才发。运行中 Ctrl/⌘+回车发的就是它 |
| **待发消息**（原“排队中的消息”“排队区里的话”） | pending messages | 用户发出、还没交给模型的话，补充说明与稍后发送两种都算，包括被暂停的；显示在输入框上方的列表里。代码里叫缓冲区，组件叫 `AgentQueuedMessages`，都不改名 |
| **暂停** | paused | 待发消息因为这一轮被停止、出错或中断而留着，不自动发，要点“继续”或在输入框回车 |
| **主对话** | main conversation | bot 常驻的那条对话，会话头带归属（`owner`）；右栏的星璃就是它 |
| **开着的** | Open | 资源管理器“会话”视图的缺省范围，列此刻在界面三个位置里画着的对话，不含有归属的会话树 |

只改界面上用户读得到的词、Spec 里对界面的叙述、组件同名 `.md` 与测试里的字面量；代码标识符（`delivery: "steer" | "followup"`、`composer.stop{clearQueue}`、`interaction.canQueue`、`data-queued`）与代码注释里的“排队区”“留着的话”不动（不是用户看到的词，改了只会让历史对不上）。“暂停的话”仍写作暂停，用户可见处写“待发消息”。

### 问题清单

| 编号 | 问题 | 现状（读代码核实） | 已被前面的 Task 解决？ | 处理 |
|---|---|---|---|---|
| P1 | “停止并清空排队”没有确认、没有撤销，被清掉的话不回输入框，长插话就丢了 | 菜单项发 `composer.stop{clearQueue: true}`（`AgentConversationComposer.vue:241-253`），宿主不带 `keepQueue` 调 `abort`（`web/session-host.ts:2269`）；内核在收口批里给每条写 `inputRemoved{reason:"aborted"}`（`nb-harness/src/kernel/run/settle.ts:122-131`），文字没有去处 | 否（t14 做的菜单，决定了“不留”） | S3：清空成功后，用户自己的待发消息文字放回输入框 |
| P2 | 被停止的一轮“已停止”出现两次 | 角色行的状态标签（`AgentConversationTurn.vue:141-149、280`）与末尾一行（`:342-344`）各写一次；出错时标签写“出错”、末尾是错误块，两处内容不同，被停止时两处内容相同 | 否 | S1：被停止时角色行不写标签，留末尾那一行 |
| P3 | 同一个东西，输入框叫“补充说明”，停止菜单叫“排队”，Enter 与 Ctrl+Enter 的区别只有占位字 | 停止菜单“停止并清空排队（N 条）”的 N 是补充说明加排队的全部条数（`session-host.ts:1417-1421`）；列表标签、占位、按钮标题里“排队”又专指第二种（`locales/zh-CN.ts:120、175-177、187、198-199、262-264`） | 否 | S2：统一叫法（开发者 2026-12-14 定：补充说明、稍后发送、待发消息） |
| P4 | 停止之后占位仍是“按回车继续排队的话，或输入新消息一起发”，读不懂 | 空闲且有暂停的话、没有中断标记时用 `composer.placeholderHeld`（`AgentConversationComposer.vue:297`、`zh-CN.ts:180`）；被停止的一轮没有继续态，探针里 `continuable()` 为 null。报告里“继续完成之后占位还是旧的”没有复现：探针里继续后待发消息为空、占位回到普通占位 | t35 加了出错档的占位，没动这一句 | S2：只改这一句的词；“继续之后仍是旧占位”在 S2 里先用组件测试复核，复现了再追根因 |
| P5 | “已暂停 1 条”没说是什么 | 头行 `composer.queued.held`（`zh-CN.ts:275`、`AgentQueuedMessages.vue:46`） | 否 | S2：写成“已暂停 N 条待发消息” |
| P6 | 继续之后那条回复的用时从被中断的那次起算，看起来像模型想了很久 | 轮用时是这一轮最后一条消息的时间减第一条的（`nb-agent-ui/src/conversation-turns.ts:760-765`）；继续是同一轮里新开一次运行（`nb-harness/src/kernel/run/commands.ts:328`），停止、出错、等你点继续的空档都算进了用时；重启的情形按代码是重开会话时才补写中断收口（`recover.ts:84-87`），时间戳在重开那一刻，待探针确认 | 否（t35 只让出错可以继续，没碰计时） | S4：用时只算各次运行自己跑的时间 |
| P7 | 左侧“会话”视图的“开着的”里出现星璃的主对话，标题先是“未命名对话”再变成她说的第一句话 | “开着的”来自 `openSessions`（`agent/web/plugin.ts:459、1166`），没有按归属过滤；“全部”按 `agent/sessions.md` 输出 25 不列有归属的。Spec 对“开着的”没有写归属 | 否 | S5：“开着的”也不列有归属的会话树（开发者 2026-12-14 定） |
| P8 | 运行中发的补充说明，这一轮收起后主消息流里看不到，只在“过程”里 | 补充说明在最终回复之前，落在整轮收起的过程里（`conversation-turns.ts` 的 `outcomeStart`）；展开一点就看到 | 否 | 不做：话没丢，是整轮收起的既有规则；停止后继续合并的那条本来就显示成“YOU”。若开发者想要，另开题 |

另看到、不在本题的：同一句话重复发会被模型当成说了两遍（daily 发现 9）、服务端重启后整页白底（发现 5 第 1 条）、插话与审批的细节（发现 7，t36 已做）。都不做。

依据的 Spec：[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md)（输出 47–50、72）、[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md)（“输入框与待处理区”、分轮视图的错误与停止）、[`workbench/files-explorer.md`](../../../../../docs/specs/workbench/files-explorer.md)（会话视图的范围）、[`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md)（输出 25）；实现的缓冲区合同在 [`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md)（不改）。

## 2. 技术选型

无新依赖。恢复文字走已有的 `setDraft`（`session-host.ts:602`）与“取出来改”的先例（`queued.edit`，同文件 2293-2302）；计时沿用转录器已有的事件时间；列表过滤沿用 `ownedTree`（`agent/web/plugin.ts:503-511`）。不另建共用包，不动 nb-harness 的公开接口（P1 的话从界面侧的缓冲区读，见 design.md 第 S3 节的取舍）。

## 3. 关键设计

细节与代码位置见 [plan/design.md](plan/design.md)，这里只写结论与要守的不变量。

**S1 已停止只写一次**（nb-agent-ui）。被停止的一轮角色行不画状态标签，末尾那一行（方块图标加“已停止”）保留。理由：末尾那一行在停下的位置、整轮收起时也露出；标签对出错、等你处理仍要，它们没有第二处写同一句话。纯照现有组件改，不出稿。

**S2 叫法统一**（nb-agent-ui 与 neuro-book 的 agent 插件的文案）。词按 Context 的决定：补充说明不变、稍后发送（原“排队”）、待发消息（总称）；英文 Add note、Send later、pending messages。改的是文案键与它们的 Spec、组件文档、测试里的字面量，不改 action 与字段名。界面不加解释文字：区别靠两个词本身与占位里的两个动作。P4 的占位改成“按回车发出暂停的待发消息，或输入新消息一起发”，P5 的头行写“已暂停 N 条待发消息”。设置里“继续时怎么发留着的话”的标题、说明与两个选项同步改词。文案键的中英文对照与全部要改的位置（文件:行）在 [plan/design.md](plan/design.md) 的 S2 一节。

**S3 停止并清空把话还回来**（neuro-book 宿主）。点“停止并清空”时先记下缓冲区里用户自己的话（`by` 为空的，按缓冲区顺序，含就绪与暂停），`abort` 返回 `aborted: true` 后把这些文字接进输入框草稿；`abort` 失败或没有运行时不动草稿。别的发出者排的话（提醒、父 Agent 的话）照旧清掉，不还。不加确认框：这一步丢的东西已经找得回来，确认框防的是找不回的损失（设计语言“确认与通知”）。不变量与取舍见 design.md：内核的清空发生在收口批、不在点下去那一刻；探针证明 `abort` 的结果到达时转录器里的待发消息已空，所以“结果为 ok 再还话”不会先于清空。

**S4 用时只算运行自己跑的时间**（nb-agent-ui）。转录器在一次运行开始时，若上一次运行没有正常结束，量出两次运行之间的空档，挂在这次运行开出的第一条消息上；`computeMetrics` 把这一轮里各条消息的空档加起来从用时里扣掉。被进程退出打断的运行，它的收口是重开会话时补写的，不当作它的结束，空档从它最后一条事件的时间算起。用时仍是“按消息开始时间的近似”（Spec 已有的说法）。运行中的用时同样扣。

**S5 “开着的”不列有归属的会话树**（neuro-book 的 agent 插件；开发者 2026-12-14 定，不列）。给资源管理器的来源在 `open` 上过滤掉有归属的会话和它们的子会话；不改 `openSessions` 本身，所以当前对话的状态（`focusedSession`）与别处读它的人不受影响。归属表现在是普通 Map，要改成能被计算属性追踪的，未知时先显示、读到归属再收起（普通会话不被拖慢）。

## 4. Spec 与文档改动

按 [writing-specs](../../../../../.agents/skills/writing-specs/SKILL.md) 先改 Spec 再实施，新增条目标 planned，晋升时去掉。清单与草稿要点在 [plan/spec-and-tests.md](plan/spec-and-tests.md)；概括：

- `agent/conversation.md`：输出 6、47、48、49、50、51 与表格、验收 5、8 的叫法（补充说明、稍后发送、待发消息；具体行见 spec-and-tests.md）；输出 49 加“清空成功后用户自己的话回到输入框”；输出 72 加“有归属的会话树不进开着的”；新增验收。
- `ui/agent-conversation-view.md`：停止显示一处、占位、头行、停止菜单、待发消息列表标签的叫法；用时的口径；新增验收。组件文档 `AgentConversationTurn.md`、`AgentQueuedMessages.md`、`AgentConversationComposer.md` 同步。
- `workbench/files-explorer.md` 的“范围”一条与验收 41 附近：“开着的”不含有归属的。
- `agent/sessions.md` 输出 25 加一句指向“开着的”的同一规则。
- `bots/schedule.md` 输出 20 的“排队区”改叫“待发消息列表”。
- CHANGELOG：neuro-book 与 nb-agent-ui 各一条（用户可见）。

## 5. 切片

五片，顺序按风险从小到大；S1、S2、S4 都在 nb-agent-ui，同一个 worktree 顺序做，每片一个提交；S3、S5 在 neuro-book。分支 `w00043-t39/ux-odds`，Spec 先在 master 上改并标 planned（Task 记录与 Spec 只改主工作区）。

| 片 | 内容 | 自跑验证 |
|---|---|---|
| S1 | P2：`AgentConversationTurn.vue` 去掉被停止时的标签；组件文档与 Spec | `bun test`、`vitest run` 在 `packages/nb-agent-ui`；dom 测试 |
| S2 | P3、P4、P5：叫法与文案键（zh-CN、en-US、agent 插件的 zh-CN、en-US）；Spec、组件文档、测试字面量、e2e 里的菜单名 | 同上，加 `locales.test.ts`；`bun run typecheck`（nb-agent-ui） |
| S3 | P1：宿主在清空成功后还话；Lab 夹具 `composer-host.ts` 同样还话 | `session-host.test.ts`；`lab-agent-ui.e2e.ts` 的停止第二个选项那条 |
| S4 | P6：转录器量空档，`computeMetrics` 扣除 | `kernel-transcript.test.ts`（真实内核）、`conversation-turns.test.ts` |
| S5 | P7：来源过滤、归属表可追踪；新增来源单测 | 新的 `explorer-conversations.test.ts`、`bots-chat.e2e.ts` 里的一条 |

收尾：`bun run test:affected`，`governance:check`，类型检查（nb-agent-ui 一条、neuro-book 三段，vue-tsc 加 `NODE_OPTIONS=--max-old-space-size=6144`）。

## 6. 验收映射

编号是 Spec 里要新增的条目（实施前先写进 Spec，数字取各文件当前最后一条的下一个，下表按 master 当日的末尾编号写：`agent/conversation.md` 验收 24、`ui/agent-conversation-view.md` 验收 53、`workbench/files-explorer.md` 验收 43）。逐条覆盖见 [plan/spec-and-tests.md](plan/spec-and-tests.md)。

| 编号 | 覆盖 |
|---|---|
| `ui/agent-conversation-view` 验收 54（被停止只写一次） | S1 dom 测试；`agent-conversation.e2e.ts` 停止那条 |
| 同上 验收 55（叫法、占位、头行） | S2 dom 测试与 `locales.test.ts`；`agent-conversation.e2e.ts` 验收 8 |
| `ui/agent-conversation-view` 验收 56（用时扣除空档） | S4 `conversation-turns.test.ts` |
| `agent/conversation` 输出 49 与验收 25（清空后话回到输入框） | S3 `session-host.test.ts`；`agent-conversation.e2e.ts` 验收 8 |
| `agent/conversation` 验收 26（继续后用时） | S4 `kernel-transcript.test.ts` |
| `workbench/files-explorer` 验收 44、`agent/conversation` 验收 27（开着的不含主对话） | S5 单测与 `bots-chat.e2e.ts`（含“当前对话是主对话时会话视图跟随当前对话不出错”） |

## 7. 验证

合入前跑一次（共 4 个 e2e 文件，不超过 8）：`agent-conversation.e2e.ts`（验收 8 停止并清空、被停止的一轮）、`lab-agent-ui.e2e.ts`（停止的第二个选项、占位、头行）、`bots-chat.e2e.ts`（主对话开着时会话视图）、`files-explorer-sessions.e2e.ts`（“开着的”回归）。实施中只重跑覆盖改动的文件与失败项。e2e 前先看负载（`cat /proc/loadavg`）；失败先区分产品、用例与环境；t35、t36 记录里已归类的原有失败先对行号，不凭一次重跑下结论。

开发服务上点一遍（浏览器不减弱动效）：运行中排两条、点停止并清空，两条行离开、文字回到输入框；停止一轮看“已停止”只一处；列表里没有主对话。界面状态变化的过渡沿用已有的（待发消息行进出、输入框文字变化不加新动效；S1 去掉标签不需要过渡）。

留下的未验证：重启后补写的中断收口时间是否真是重开那一刻，S4 实施第一步用可注入时钟的真实内核探针确认；P4 里“继续之后占位仍旧”没复现，S2 的组件测试若也复现不了就在 Task 记录里写“未复现”。

## 8. 测试分工

任务小、五片都在主会话的范围内，不派子代理写 e2e；e2e 只有改字面量与加断言，由主会话跟着每片改。没有新增 `data-*` 属性：S3 用现有的 `li[data-queued]`、`[data-composer-action='stop-more']`、输入框；S5 用现有的 `data-explorer-row`、`data-explorer-open`。

## 9. 不做与风险

不做：补充说明在整轮收起后露出（P8）；改已接受的提案（`docs/proposals/agent-input-buffer-states.md`、`neurobot.md` 里的“停止并清空排队”“保留原插话与排队”等旧叫法是当时的决策原文，不动，新叫法以 Spec 为准）；清空前加确认框；撤销条；改内核 `abort` 的返回值；把非用户发出者的话还给用户；附件随话还回（现有“取出来改”也只还文字，已知限制沿用）；改 `harness.ts`（旧适配器）里的用时。

风险：

- 还话的两个窗口：点击到内核登记停止之间有毫秒级的窗口，期间被取走的话会既在对话里又回到输入框，期间新排的话会被清掉却不还。由真实内核的顺序探针说明窗口只在这一瞬；用户看到重复时删掉即可。风险兜底的测试要用真实的 `abort` 与缓冲区（`session-host.test.ts` 已用真实内核），不用替身。
- 用时口径变了：以前把空档算进去的旧会话，刷新后显示的用时变小。属于修正，不迁移。
- 叫法改动面广：测试与 e2e 里有字面量。具体位置已在 design.md 的 S2 一节按文件:行列出，实施前再全仓搜一遍（`排队`、`停止并清空`、`已暂停`、`Queue`、`paused`）核对没有新增；防遗漏的办法是 `locales.test.ts` 把本次改的键（含现在没钉的 `stopClearing`、`queued.held`、`placeholderHeld`、两句 `placeholderResumeHeld*`）都钉上，两种语言各一份，再加“用户可见目录里不再出现‘排队’”的断言。
- 把主对话从“开着的”拿掉后，当前对话是主对话时会话视图里没有“当前”那一行：这是预期，`focusedSession` 不变，资源管理器里依赖当前对话的功能（跟随当前对话、Agent 设定树）不受影响，S5 要用测试看住。

## 待确认

无。草稿 1 的两项待确认已由开发者在 2026-12-14 定下，决定写在 Context 开头，落到 S2 与 S5。

### 我自己定了的（有异议再改）

- 被停止只写一次：留末尾那一行，去掉角色行标签；两处都写“已停止”的旧 Spec 句子同步改。
- “停止并清空”不加确认框，改成把用户自己的话放回输入框（接在已有草稿后面，先后顺序同列表）；别的发出者的话直接清掉。依据：t14 已有“取出来改”先例，且 daily 的期望写的就是“放回输入框或给一次撤销”。
- 用时扣掉运行之间的空档，不是墙钟时间。
- P4“继续之后占位仍旧”没复现，先不当 bug 修。
- 补充说明在整轮收起后不另外露出（P8）。
