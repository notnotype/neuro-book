# w00043 t39 实施计划（草稿 3）：bot 体验的零碎

状态：草稿 3，2026-12-14 按设计审查（[evidences/design-review.txt](evidences/design-review.txt) 十条）与主会话的处理意见（[evidences/design-review-disposition.txt](evidences/design-review-disposition.txt)）改，不再交第二轮设计审查，实现审查时一并核对；未实施，没有改产品代码。草稿 1 是 2026-12-13 Sonnet 写的（`ad6c31473`），草稿 2 按开发者对两项待确认的决定改。代码与 Spec 读的是 master 当日的版本；停止与缓冲区的时序、崩溃恢复的时间戳用真实内核跑了探针（[evidences/stop-probe.txt](evidences/stop-probe.txt)、[evidences/draft3-probes.txt](evidences/draft3-probes.txt)）。

细节拆在 `plan/`：[design.md](plan/design.md)（六片的设计与读代码得到的事实）、[spec-and-tests.md](plan/spec-and-tests.md)（Spec 改动清单、验收映射、测试与变异）。派实施子代理时给本文件与它那一片。

## 0. 草稿 3 相对草稿 2 改了什么

| 审查条 | 草稿 2 | 草稿 3 |
|---|---|---|
| F1 重要 | “停止并清空”点下去时拍缓冲区快照，凭 `abort` 返回 `aborted: true` 还话 | 还话只看转录器在应用 `inputRemoved{reason:"aborted"}` 之前队列里的那一条，且只还没有 `by` 的（用户自己的）、且是本窗口发起了清空的。另加 S0：内核 `recordStop` 在已有停止记录时，后到的不保留的停止升级成清空（改 Spec `harness/runtime.md` 输出 30，实现审查用快速审查） |
| F2、F3 | 风险里写“两个毫秒窗口”，并把“帧先于结果”当证明 | 窗口消失，风险条删掉；“帧先于结果”降为进程内观察，不依赖它 |
| F4 | 还话与“取出来改”各写一套拼接 | 同一个函数、单个换行；`abort` 结果未知时不还，写进已知限制 |
| F5 重要 | 中断收口取“这次运行最后一个事件”的时间；重启用例用优雅关闭 | 取“路径上时间戳严格早于 `runEnded` 的最后一个事件”；崩溃用例用 nb-harness 现成的 `kill -9` 夹具造，探针已确认恢复批整批同一时间戳 |
| F6 重要 | 只把英文 `held` 拆成 `_one`、`_other` | 中文同步写成 `held_other`；`stopClearing` 不拆 |
| F7 | 叫法清单漏几处 | 补全；防遗漏的断言也覆盖 neuro-book 插件的两份 locale JSON |
| F8 重要 | 只说“跟随不抛错” | 改 `files-explorer.md` 的“跟随当前对话”与 `agent/conversation.md` 输出 59 的句子；`followRow` 在“开着的”里找不到行时清掉 `followPending`；补用例 |
| F9 | 另建异步归属表，未知先显示 | 用宿主已有的 `owner` 与载入时的 `ancestors` 同步算；判不出归属当作没有归属显示、不缓存成终值 |
| F10 | 记录 | 不改 |

## 1. Context

来源：[user.txt](../../research/2026-12-12-bot-experience/user.txt) 条目 14；[daily.txt](../../research/2026-12-12-bot-experience/daily.txt) 发现 3（停止与继续）、发现 5 第 2 条（续跑耗时）、发现 6（会话列表里的主对话）。Work README 2026-12-12 一行：开发者“同意，就这么走”，按主题建 t35 到 t39，t39 是体验里零碎的一束。t38（新用户上手）另有会话在写，不在这里。

这些问题都不改产品的主流程，改的是几处文字、一个丢话的口子（含内核里第二次停止被并掉的一条规则）、一个计时口径和一个列表的范围。bot 的主对话与普通会话用同一个对话视图与同一套停止与缓冲区，所以改动对两者同时生效。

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
| P1 | “停止并清空排队”没有确认、没有撤销，被清掉的话不回输入框，长插话就丢了 | 菜单项发 `composer.stop{clearQueue: true}`（`AgentConversationComposer.vue:241-253`），宿主不带 `keepQueue` 调 `abort`（`web/session-host.ts:2269`）；内核在收口批里给每条写 `inputRemoved{reason:"aborted"}`（`nb-harness/src/kernel/run/settle.ts:122-131`），文字没有去处。另：先“停止”（保留）、停止进行中再“停止并清空”时，后一次并入前一次、一条都不清（`run/control.ts:119-123`，真实内核探针见 draft3-probes.txt 探针 4） | 否（t14 做的菜单，决定了“不留”） | S0：后到的不保留的停止升级成清空；S3：清空发生时，用户自己的待发消息文字放回输入框 |
| P2 | 被停止的一轮“已停止”出现两次 | 角色行的状态标签（`AgentConversationTurn.vue:141-149、280`）与末尾一行（`:342-344`）各写一次；出错时标签写“出错”、末尾是错误块，两处内容不同，被停止时两处内容相同 | 否 | S1：被停止时角色行不写标签，留末尾那一行 |
| P3 | 同一个东西，输入框叫“补充说明”，停止菜单叫“排队”，Enter 与 Ctrl+Enter 的区别只有占位字 | 停止菜单“停止并清空排队（N 条）”的 N 是补充说明加排队的全部条数（`session-host.ts:1417-1421`）；列表标签、占位、按钮标题里“排队”又专指第二种（`locales/zh-CN.ts:120、175-177、187、198-199、262-264`） | 否 | S2：统一叫法（开发者 2026-12-14 定：补充说明、稍后发送、待发消息） |
| P4 | 停止之后占位仍是“按回车继续排队的话，或输入新消息一起发”，读不懂 | 空闲且有暂停的话、没有中断标记时用 `composer.placeholderHeld`（`AgentConversationComposer.vue:297`、`zh-CN.ts:180`）；被停止的一轮没有继续态，探针里 `continuable()` 为 null。报告里“继续完成之后占位还是旧的”没有复现：探针里继续后待发消息为空、占位回到普通占位 | t35 加了出错档的占位，没动这一句 | S2：只改这一句的词；“继续之后仍是旧占位”在 S2 里先用组件测试复核，复现了再追根因 |
| P5 | “已暂停 1 条”没说是什么 | 头行 `composer.queued.held`（`zh-CN.ts:275`、`AgentQueuedMessages.vue:46`） | 否 | S2：写成“已暂停 N 条待发消息” |
| P6 | 继续之后那条回复的用时从被中断的那次起算，看起来像模型想了很久 | 轮用时是这一轮最后一条消息的时间减第一条的（`nb-agent-ui/src/conversation-turns.ts:760-765`）；继续是同一轮里新开一次运行（`nb-harness/src/kernel/run/commands.ts:328`），停止、出错、等你点继续的空档都算进了用时；重启的情形是重开会话时才补写中断收口（`recover.ts:84-87`），整批事件的时间戳都是重开那一刻（探针 5 已确认） | 否（t35 只让出错可以继续，没碰计时） | S4：用时只算各次运行自己跑的时间 |
| P7 | 左侧“会话”视图的“开着的”里出现星璃的主对话，标题先是“未命名对话”再变成她说的第一句话 | “开着的”来自 `openSessions`（`agent/web/plugin.ts:459、1166`），没有按归属过滤；“全部”按 `agent/sessions.md` 输出 25 不列有归属的。Spec 对“开着的”没有写归属 | 否 | S5：“开着的”也不列有归属的会话树（开发者 2026-12-14 定）；顺带改“跟随当前对话”的句子与行为 |
| P8 | 运行中发的补充说明，这一轮收起后主消息流里看不到，只在“过程”里 | 补充说明在最终回复之前，落在整轮收起的过程里（`conversation-turns.ts` 的 `outcomeStart`）；展开一点就看到 | 否 | 不做：话没丢，是整轮收起的既有规则；停止后继续合并的那条本来就显示成“YOU”。若开发者想要，另开题 |

另看到、不在本题的：同一句话重复发会被模型当成说了两遍（daily 发现 9）、服务端重启后整页白底（发现 5 第 1 条）、插话与审批的细节（发现 7，t36 已做）。都不做。

依据的 Spec：[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md)（输出 47–50、72）、[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md)（“输入框与待处理区”、分轮视图的错误与停止）、[`workbench/files-explorer.md`](../../../../../docs/specs/workbench/files-explorer.md)（会话视图的范围）、[`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md)（输出 25）；停止的合同在 [`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md) 输出 30，S0 要改它。

## 2. 技术选型

无新依赖。还话走已有的 `setDraft`（`session-host.ts:602`），拼接与“取出来改”（`queued.edit`，同文件 2293-2302）共用一个函数；还话的依据是宿主已在处理的日志帧（`processFrame`，`:679-689`），不改 nb-agent-ui 转录器的接口；计时沿用转录器已有的事件时间；归属沿用宿主已有的 `owner` 与载入时取的 `ancestors`（`:368、:1280-1290`），不另建缓存表。不另建共用包；nb-harness 的公开接口不动，只改内核内部对第二次停止的处理（S0）。

## 3. 关键设计

细节与代码位置见 [plan/design.md](plan/design.md)，这里只写结论与要守的不变量。

**S0 后到的停止升级成清空**（nb-harness 内核）。现状：`recordStop`（`run/control.ts:119-123`）在已有停止记录时只把新指令挂进 `commands`，清空与否、范围都按第一次；先“停止”（保留）、停止进行中再“停止并清空”时，第二次也得 `aborted: true`，话却一条都没清（探针 4 在当前 master 上复现）。改法：`StopRecord` 的 `keep` 换成一张清空表 `clears: {by, scope}[]`；不保留的停止（第一次或后到的）各往表里记一项（它的发出者与它受理那一刻的缓冲区条目），收口批里每条话被表里任一项覆盖、且那一项的发出者能取消它时清掉（`inputRemoved.by` 是那一项的发出者）。保留的停止不往表里记，所以清空永远优先，后到的保留不撤销已有的清空。不变：`runEnded.stoppedBy` 与留着的话的 `heldBy` 仍按先受理的；每个 `abort` 的 `commandAccepted` 仍都写进收口批、交回 `{aborted: true}`；收口批已开始组之后到的 `abort` 仍得 `{aborted: false}`。要改的 Spec：`harness/runtime.md` 输出 30 里“两个发出者先后停同一次运行，以先受理的为准”那一句，另加验收；测试用真实内核。依据：这条规则在内核，界面拦不全（停止菜单只在状态帧已到时置灰，多窗口、Esc 之后立刻点菜单都能走到）。内核时序改动，实现审查用快速审查。

**S1 已停止只写一次**（nb-agent-ui）。被停止的一轮角色行不画状态标签，末尾那一行（方块图标加“已停止”）保留。理由：末尾那一行在停下的位置、整轮收起时也露出；标签对出错、等你处理仍要，它们没有第二处写同一句话。纯照现有组件改，不出稿。

**S2 叫法统一**（nb-agent-ui 与 neuro-book 的 agent 插件的文案）。词按 Context 的决定：补充说明不变、稍后发送（原“排队”）、待发消息（总称）；英文 Add note、Send later、pending messages。改的是文案键与它们的 Spec、组件文档、测试里的字面量，不改 action 与字段名。界面不加解释文字：区别靠两个词本身与占位里的两个动作。P4 的占位改成“按回车发出暂停的待发消息，或输入新消息一起发”，P5 的头行写“已暂停 N 条待发消息”，英文头行拆单复数（中文同步写成 `held_other`，满足 `locales.test.ts` 的对齐检查与 `zh-CN.ts` 文件头的约定）。设置里“继续时怎么发留着的话”的标题、说明与两个选项同步改词。文案键的中英文对照与全部要改的位置（文件:行）在 [plan/design.md](plan/design.md) 的 S2 一节；防遗漏的断言覆盖 nb-agent-ui 的目录与 neuro-book agent 插件的两份 locale JSON。

**S3 停止并清空把话还回来**（neuro-book 宿主）。还话以日志帧为准：宿主处理 `inputRemoved{reason:"aborted"}` 这一帧时，在应用它之前先从转录器的队列里取出被清的那条；它没有 `by`（用户自己排的）、且本窗口在这次运行上发起过“停止并清空”时，文字用“取出来改”同一个函数接进输入框草稿。内核的清空发生在收口批里，那一批的 `inputRemoved` 逐条按缓冲区顺序到达、都在同批 `commandAccepted` 之前（探针 3），所以还的恰好是内核真清掉的话：没有点击与登记停止之间的窗口，先“停止”后“停止并清空”靠 S0 也会清掉并还；别的窗口发起的清空不会在本窗口重复还。`abort` 的结果只用来判这次点击有没有停下运行：没停下（`aborted: false`）或失败就清掉“发起过清空”的标记，不还；结果未知（连接断开）时不还，话仍在缓冲区时用户看得到，真被清掉了则丢（已知限制，见第 9 节）。不加确认框：这一步丢的东西找得回来，确认框防的是找不回的损失（设计语言“确认与通知”）。

**S4 用时只算运行自己跑的时间**（nb-agent-ui）。转录器在一次运行开始时，若上一次运行没有正常结束，量出两次运行之间的空档，挂在这次运行开出的第一条消息上；`computeMetrics` 把这一轮里各条消息的空档加起来从用时里扣掉。上一次运行的“结束时刻”：出错、被停止取 `runEnded` 的时间；被打断（`interrupted`）取这次运行里**时间戳严格早于 `runEnded` 的最后一个路径事件**的时间。原因：崩溃重开时补写的整个收口批（未配对的工具结果、`turnEnded`、`runEnded`）共用重开那一刻的时间戳（探针 5），按“最后一个事件”取到的还是重开时刻、空档扣不掉；优雅关闭的 `runEnded` 是关闭那一刻、日志里与崩溃分不出来，统一按同一条规则，被中断的运行在最后一个事件之后的那段时间不计入用时（已知限制）。只看路径事件、不看 session 级事件：重开时还会写一条 session 级 `profileChanged`（同样是重开时刻），且路径重建拿不到 session 级事件，跟帧与重建两路才一致。用时仍是“按消息开始时间的近似”（Spec 已有的说法）。运行中的用时同样扣。

**S5 “开着的”不列有归属的会话树**（neuro-book 的 agent 插件；开发者 2026-12-14 定，不列）。宿主新增只读的 `ownedTree`（`SessionHost`，由已有的 `owner` 与载入时取的 `ancestors` 同步算出：自己有归属或祖先链的根有归属为真；两者都读到且没有归属为假；归属或祖先还没读到、读失败为 `undefined`）。给资源管理器的 `open` 在插件里包一层，过滤掉画着它的宿主报 `ownedTree === true` 的会话；`undefined` 当没有归属、先显示，不记成终值（宿主每次载入重算，一次瞬时读失败不会让主对话永远留在列表里）。不改 `openSessions` 本身，所以当前对话的状态（`focusedSession`）与别处读它的人不受影响；`plugin.ts:455` 那句“两处不会对不上”的注释与 `agent/conversation.md` 输出 72 的同句一并改。跟随当前对话：当前对话有归属时不在“开着的”里，不展开、不滚动；`followRow`（`explorer/web/controller.ts:880`）在“开着的”里找不到行时清掉 `followPending`（“开着的”的行与当前对话同一刻来自同一个来源，找不到就是被过滤了，不会稍后才出现），不再每次行变化空转；改 `files-explorer.md` 的“跟随当前对话”与 `agent/conversation.md` 输出 59 的句子。

## 4. Spec 与文档改动

按 [writing-specs](../../../../../.agents/skills/writing-specs/SKILL.md) 先改 Spec 再实施，新增条目标 planned，晋升时去掉。清单与草稿要点在 [plan/spec-and-tests.md](plan/spec-and-tests.md)；概括：

- `harness/runtime.md`：输出 30 的“两个发出者先后停”一句改成清空累加、停止的 `stoppedBy` 与 `heldBy` 仍按先受理的；验收 13 末句补一句、新增验收 27（先保留后清空）。提案 `agent-input-buffer-states.md` 第 69 行写了“以先受理的为准”：accepted 提案不改正文，在它的决策记录末尾追加一条指向输出 30。
- `agent/conversation.md`：输出 6、47、48、49、50、51 与表格、验收 5、8 的叫法（补充说明、稍后发送、待发消息；具体行见 spec-and-tests.md，含审查补出的 108、149 行）；输出 49 加“清空时用户自己的话回到输入框”；输出 59 的“资源管理器据此标出与跟随”补“有归属的当前对话不在‘开着的’里、不跟随”；输出 72 加“有归属的会话树不进开着的”并去掉“两者不会对不上”；新增验收。
- `ui/agent-conversation-view.md`：停止显示一处、占位、头行、停止菜单、待发消息列表标签的叫法（含 328、584 行）；用时的口径；新增验收。组件文档 `AgentConversationTurn.md`、`AgentQueuedMessages.md`、`AgentConversationComposer.md` 同步。
- `workbench/files-explorer.md`：“范围”一条与“跟随当前对话”一条（213、218 行）、验收 41 附近新增验收。
- `agent/sessions.md` 输出 25 加一句指向“开着的”的同一规则；`agent/skills.md` 24 行、`bots/schedule.md` 164、225 行改叫法。
- CHANGELOG：neuro-book 与 nb-agent-ui 各一条（用户可见）；nb-harness 一条（第二次停止的清空语义）。

## 5. 切片

六片，S0 先做（S3 的“先停止后清空”靠它）。S1、S2、S4 都在 nb-agent-ui，同一个 worktree 顺序做，每片一个提交；S0 在 nb-harness，S3、S5 在 neuro-book。分支 `w00043-t39/ux-odds`，Spec 先在 master 上改并标 planned（Task 记录与 Spec 只改主工作区）。

| 片 | 内容 | 自跑验证 |
|---|---|---|
| S0 | 内核：`recordStop` 记清空表、收口批按表清空；Spec 输出 30 与验收 | `packages/nb-harness` 的 `bun test src/kernel/run/control.test.ts src/kernel/run/buffer.test.ts`，类型检查 |
| S1 | P2：`AgentConversationTurn.vue` 去掉被停止时的标签；组件文档与 Spec | `bun test`、`vitest run` 在 `packages/nb-agent-ui`；dom 测试 |
| S2 | P3、P4、P5：叫法与文案键（zh-CN、en-US、agent 插件的 zh-CN、en-US 两份 JSON）；Spec、组件文档、测试字面量、e2e 里的菜单名 | 同上，加 `locales.test.ts` 与插件的 `locales.test.ts`；`bun run typecheck`（nb-agent-ui） |
| S3 | P1：宿主按 `inputRemoved` 帧还话；Lab 夹具 `composer-host.ts` 同样还话 | `session-host.test.ts`；`lab-agent-ui.e2e.ts` 的停止第二个选项那条 |
| S4 | P6：转录器量空档，`computeMetrics` 扣除 | `kernel-transcript.test.ts`（真实内核，含崩溃夹具）、`conversation-turns.test.ts` |
| S5 | P7：宿主 `ownedTree`、来源过滤、跟随的修正 | `conversation-focus.test.ts` 新增过滤用例、explorer 跟随用例、`bots-chat.e2e.ts` 里的一条 |

收尾：`bun run test:affected`，`governance:check`，类型检查（nb-harness 与 nb-agent-ui 各一条、neuro-book 三段，vue-tsc 加 `NODE_OPTIONS=--max-old-space-size=6144`）。S0 是内核时序改动，S0 与 S3 合起来交一次快速审查（一个 Sonnet `reviewer`），处理完再开后面的；S1、S2、S4、S5 随收口审查。

## 6. 验收映射

编号是 Spec 里要新增的条目（实施前先写进 Spec，数字取各文件当前最后一条的下一个，下表按 master 当日的末尾编号写：`harness/runtime.md` 验收 26、`agent/conversation.md` 验收 24、`ui/agent-conversation-view.md` 验收 53、`workbench/files-explorer.md` 验收 43）。逐条覆盖见 [plan/spec-and-tests.md](plan/spec-and-tests.md)。

| 编号 | 覆盖 |
|---|---|
| `harness/runtime` 输出 30、验收 13 末句与验收 27（先保留后清空） | S0 真实内核用例（`buffer.test.ts`） |
| `ui/agent-conversation-view` 验收 54（被停止只写一次） | S1 dom 测试；`agent-conversation.e2e.ts` 停止那条 |
| 同上 验收 55（叫法、占位、头行） | S2 dom 测试与两处 `locales.test.ts`；`agent-conversation.e2e.ts` 验收 8 |
| 同上 验收 56（用时扣除空档） | S4 `conversation-turns.test.ts` |
| `agent/conversation` 输出 49 与验收 25（清空时话回到输入框） | S3 `session-host.test.ts`；`agent-conversation.e2e.ts` 验收 8 |
| `agent/conversation` 验收 26（继续后用时，含崩溃重启） | S4 `kernel-transcript.test.ts` |
| `workbench/files-explorer` 验收 44、`agent/conversation` 验收 27（开着的不含主对话；有归属的当前对话不跟随） | S5 单测、explorer 跟随用例与 `bots-chat.e2e.ts` |

## 7. 验证

合入前跑一次（共 4 个 e2e 文件，不超过 8）：`agent-conversation.e2e.ts`（验收 8 停止并清空、被停止的一轮）、`lab-agent-ui.e2e.ts`（停止的第二个选项、占位、头行）、`bots-chat.e2e.ts`（主对话开着时会话视图）、`files-explorer-sessions.e2e.ts`（“开着的”回归）。实施中只重跑覆盖改动的文件与失败项。e2e 前先看负载（`cat /proc/loadavg`）；失败先区分产品、用例与环境；t35、t36 记录里已归类的原有失败先对行号，不凭一次重跑下结论。开工前把这 4 个文件与 S0 要跑的两个内核测试文件在起点上各跑一遍记基线。

开发服务上点一遍（浏览器不减弱动效）：运行中排两条、点停止并清空，两条行离开、文字回到输入框；先 Esc 停止、停止进行中再点“停止并清空”，两条都回输入框（不再留在暂停列表里）；停止一轮看“已停止”只一处；列表里没有主对话，新开 bot 对话时那一行不闪。界面状态变化的过渡沿用已有的（待发消息行进出、输入框文字变化不加新动效；S1 去掉标签不需要过渡）。

留下的未验证：P4 里“继续之后占位仍旧”没复现，S2 的组件测试若也复现不了就在 Task 记录里写“未复现”。

## 8. 测试分工

任务小、六片都在主会话的范围内，不派子代理写 e2e；e2e 只有改字面量与加断言，由主会话跟着每片改。没有新增 `data-*` 属性：S3 用现有的 `li[data-queued]`、`[data-composer-action='stop-more']`、输入框；S5 用现有的 `data-explorer-row`、`data-explorer-open`。

## 9. 不做与风险

不做：补充说明在整轮收起后露出（P8）；改已接受的提案正文（`docs/proposals/agent-input-buffer-states.md`、`neurobot.md` 里的“停止并清空排队”“保留原插话与排队”等旧叫法是当时的决策原文，不动，新叫法以 Spec 为准；`agent-input-buffer-states.md` 只在决策记录末尾追加 S0 的一条）；清空前加确认框；撤销条；改内核 `abort` 的返回值；把非用户发出者的话还给用户；附件随话还回（现有“取出来改”也只还文字，已知限制沿用）；改 `harness.ts`（旧适配器）里的用时。

风险与已知限制：

- 还话只在发起清空的那个窗口、且这个窗口一直看着这个会话时发生：点了“停止并清空”后，在收口之前（工具可能还在跑几秒）切到别的会话，窗口不再收这个会话的帧，话被清掉而不还。依据是 `processFrame` 对已不是当前会话的帧直接返回（`session-host.ts:685`）。窗口很窄（等工具收口的几秒内又切走），按已知限制写进 Spec，不加机制。
- `abort` 结果未知（连接断开）而清空其实已发生时，重连按快照重建、没有 `inputRemoved` 帧，话不还。同上，写进已知限制；结果未知时话多半还在列表里，用户看得到。
- 被中断的运行在最后一个事件之后的那段时间不计入用时（优雅关闭与崩溃在日志里分不出来）：偏小，不偏大。
- 用时口径变了：以前把空档算进去的旧会话，刷新后显示的用时变小。属于修正，不迁移。
- 叫法改动面广：测试与 e2e 里有字面量。具体位置已在 design.md 的 S2 一节按文件:行列出，实施前再全仓搜一遍（`排队`、`排着`、`留着的话`、`停止并清空`、`已暂停`、`Queue`、`paused`）核对没有新增；防遗漏的办法是 `locales.test.ts` 把本次改的键（含现在没钉的 `stopClearing`、`queued.held`、`placeholderHeld`、两句 `placeholderResumeHeld*`）都钉上，两种语言各一份，再加“用户可见目录里不再出现‘排队’”的断言；neuro-book 插件的 `locales.test.ts` 对两份 JSON 做同样的断言。
- 把主对话从“开着的”拿掉后，当前对话是主对话时会话视图里没有“当前”那一行：这是预期，`focusedSession` 不变，资源管理器里依赖当前对话的功能（跟随当前对话、Agent 设定树）不受影响，S5 要用测试看住。
- 风险兜底的测试要用真实对象：S0 用真实内核；S3 的 `session-host.test.ts` 已用真实内核，还话用例要真发 `abort`、真等收口帧；S4 的崩溃用例用 nb-harness 的 `kill -9` 夹具，不用测试自造的事件序列代替；S5 的归属读真实的 `SessionHost.owner`。

## 待确认

无。草稿 1 的两项待确认已由开发者在 2026-12-14 定下，决定写在 Context 开头；设计审查的十条按主会话的处理意见改，不在这里再问。

### 我自己定了的（有异议再改）

- 被停止只写一次：留末尾那一行，去掉角色行标签；两处都写“已停止”的旧 Spec 句子同步改。
- “停止并清空”不加确认框，改成把用户自己的话放回输入框（接在已有草稿后面，单个换行，与“取出来改”同一个函数）；别的发出者的话直接清掉。依据：t14 已有“取出来改”先例，且 daily 的期望写的就是“放回输入框或给一次撤销”。
- 先“停止”后“停止并清空”时清空优先：内核改成后到的清空累加（S0），不是界面拦截。
- 用时扣掉运行之间的空档，不是墙钟时间。
- P4“继续之后占位仍旧”没复现，先不当 bug 修。
- 补充说明在整轮收起后不另外露出（P8）。
