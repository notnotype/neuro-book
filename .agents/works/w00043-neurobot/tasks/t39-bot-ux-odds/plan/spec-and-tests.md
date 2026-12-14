# t39 Spec 改动、验收映射与测试

[plan.md](../plan.md) 第 4、6、7 节的展开。Spec 都在主工作区的 master 上改，新增与改动的句子标 planned，晋升前逐句核对后去掉（做法同 t35、t36）。

## 1. Spec 与文档改动清单

| 文件 | 改什么 |
|---|---|
| `docs/specs/harness/runtime.md` | 输出 30（96 行）的“两个发出者先后停同一次运行，以先受理的为准：清空与否、`heldBy`、`runEnded.stoppedBy` 都按它；后到的 `abort` 不改变它们……”改成：`runEnded.stoppedBy` 与留着的话的 `heldBy` 按先受理的；清空按各次受理累加：后到的不带 `keepQueue` 的 `abort` 再把它受理那一刻缓冲区里它能取消的话也清掉（`inputRemoved.by` 是它），先受理的是清空时后到的保留不改变；后到的 `abort` 的 `commandAccepted` 同样写进收口批、交回 `{aborted: true}`（planned）。验收 13 末句“用户随后 `abort{keepQueue}` 同一次运行不改变它”保留；新增验收 27（先保留后清空）。状态与转换下 286 行“记下此刻缓冲区里的条目与停的人”读一遍，必要时补“每次受理各记一份”。提案 `docs/proposals/agent-input-buffer-states.md` 第 69 行“两个发出者先后停，以先受理的为准”是 accepted 提案的正文，不改，在“八、决策记录”末尾追加一条指向输出 30 |
| `docs/specs/agent/conversation.md` | 输出 6（58 行）、47（132）、48（133）、50（135，含表格 137、144 行）、51（148）、子会话行（127）、108、149（“（planned）Ctrl/⌘+回车排队”）与验收 5（314，用的是“排着的话”）、8（317）：叫法按开发者 2026-12-14 的决定（补充说明不变，“排队”改“稍后发送”，“插话”写“补充说明”，合起来叫“待发消息”，列表叫“待发消息列表”；设置三项名同 design.md 的 S2 表）；输出 49：点“停止并清空”的窗口在内核真的清掉用户自己的话时（收到 `inputRemoved{reason: "aborted"}`、被清的话没有发出者），把那条话的文字接进输入框草稿（与“取出来改”同一个换行规则），别的发出者的话直接清掉，先“停止”后“停止并清空”也一样；已知限制三条（清空受理后、收口前切走会话不还；`abort` 结果未知时不还；附件不随文字回来）；输出 59 的“资源管理器据此标出与跟随”补：有归属的当前对话不在“开着的”里，不展开、不滚动；输出 72：“开着的对话”给资源管理器时不含有归属的会话树（与 `agent/sessions.md` 输出 25 同一规则），去掉“它与 `focusedSession` 同一来源，两者不会对不上”，改成 `focusedSession` 仍含有归属的当前对话；验收新增 25（停止并清空时话回到输入框）、26（继续后的用时不含空档）、27（开着的不含主对话）；验收 8 末句补“话回到输入框” |
| `docs/specs/ui/agent-conversation-view.md` | 分轮视图错误与被停止一条（约 264、322 行）：被停止只在末尾写一次，角色行不写标签；角色行一条（约 255 行）的“状态”注明被停止不在其中；“输入框与待处理区”的待发消息列表、头行、占位、停止的第二个选项（349–352、355、356、357 行）与 `interaction.stopClearing`、`composer` 字段的说明（118、129 行）、发送的叫法（327、328、376、450 行）、验收 11（515）、23（527）、38（543）、39（544）、40（545）与验收索引（584 行的“排队区”）改叫法；轮末汇总（约 45、278 行）写明用时口径：这一轮各次运行自己跑的时间之和，运行之间的空档（出错、停止、中断之后到继续之间）不计，仍按消息开始时间近似，状态栏的运行计时是单次运行；被中断的运行在最后一个事件之后的那段时间不计（已知限制）；验收 39 改菜单名，新增验收 54（被停止只写一次）、55（叫法、占位、头行）、56（用时扣除空档） |
| `docs/specs/workbench/files-explorer.md` | 会话视图“范围”一条（213 行）：“开着的”不含有归属的会话树；“跟随当前对话”一条（218 行）：当前对话有归属时不在“开着的”里，不展开、不滚动；验收 41 附近新增验收 44 |
| `docs/specs/agent/sessions.md` | 输出 25 末尾加一句：同一规则也用于资源管理器“开着的” |
| `docs/specs/agent/skills.md` | 24 行“排队中的话”改“待发消息” |
| `docs/specs/bots/schedule.md` | 输出 20（164 行）“排队区与消息流里”改“待发消息列表与消息流里”；225 行引号里的“停止，排队的留着”改成与新菜单一致的写法 |
| 组件文档 | `AgentConversationTurn.md:16、20`（S1）；叫法一栏（S2）的位置清单见 [design.md](design.md) 的 S2 一节：`AgentQueuedMessages.md`（头行、标签、别名保留并加“待发消息”）、`AgentConversationComposer.md`（占位、停止的第二个选项、投递方式）、`AgentConversationView.md`、`vue/README.md`、`AgentNoticeCard.md` |
| `CHANGELOG.md`（[Unreleased]） | neuro-book：停止并清空把待发消息放回输入框、会话视图不列主对话、续跑用时；nb-agent-ui：被停止只写一次、待发消息的叫法、用时口径；nb-harness：先停止后停止并清空时按后者清空 |

不改：`harness/session.md`；`bots/*` 除上面两处叫法（bot 档只是用同一套视图）。

## 2. 新增验收的草稿（写进 Spec 前的要点）

- **runtime 27**：Given 运行中缓冲区里有一条就绪的话，用户 `abort{keepQueue: true}`，停止进行中（工具还在跑）用户再 `abort`（缺省），When 收口，Then 话被清掉（`inputRemoved{reason: "aborted"}`，无 `by`）、缓冲区为空、两个 `abort` 都得 `{aborted: true}`、各有一条 `commandAccepted`、`runEnded.stoppedBy` 是用户；Given 两次之间又排了一条，Then 它也被清掉；第二次之后才排的不在范围里；Given 先缺省后保留，Then 仍是清空；Given 宿主先停自己开的运行（只清自己排的）、用户后到缺省停止，Then 用户能取消的全清。
- **ui 54**：Given 一轮被停止，When 显示，Then 这一轮末尾恰有一处“已停止”，角色行没有同样的标签；出错的一轮仍是角色行“出错”加错误块；整轮收起时末尾那一处仍露出。
- **ui 55**：Given 运行中、允许补充说明与稍后发送，Then 占位、发送键标题、列表标签、停止菜单、暂停头行都用同一套叫法；Given 空闲、有暂停的待发消息、没有中断标记，Then 占位是约定的那一句；Given 暂停清空后，Then 占位回到普通占位。英文版各写一份，头行单数写 `1 pending message paused`。
- **ui 56**：Given 一轮里依次有第一次运行（出错、被停止或被进程重启打断）、一段空档、接着跑的第二次运行，When 显示用时，Then 用时是两次运行各自的时间之和，不含空档；Given 空档之后用户打的是新话（新的一轮），Then 新一轮的用时不扣。
- **conversation 25**：Given 运行中排了补充说明与稍后发送各一条，When 在停止菜单选“停止并清空待发消息”，Then 运行停止、列表清空，两条的文字依次回到输入框草稿（各占一行）；Given 输入框里已有字，Then 接在后面；Given 先点“停止”、停止进行中再点“停止并清空”，Then 同样清空并回到输入框、暂停列表里没有它们；Given 别的窗口发起的清空，Then 本窗口的草稿不动；Given `abort` 没停下运行或失败，Then 草稿不动。
- **conversation 26**：Given 出错、被停止或进程重启（`kill -9`）之后用户点继续，Then 继续那一次运行的回复的用时不含点继续之前的等待；进程重启的情形从崩溃前最后一个事件起算，不从重开时刻起算。
- **conversation 27 与 explorer 44**：Given bot 的主对话在右栏画着，When 看会话视图“开着的”，Then 没有它，也没有它派的子会话；“新对话”照常；普通会话画着时仍在；切到“全部”结果不变；Given 当前对话就是主对话，Then 会话视图没有“当前”那一行、跟随当前对话不展开、不滚动，也不会每次行变化空转，当前对话的状态（`focusedSession`）与消息视图不受影响。

## 3. 验收映射

| 编号 | 测试 | 要点 |
|---|---|---|
| runtime 输出 30、验收 13、27 | `nb-harness/src/kernel/run/buffer.test.ts` 新增（真实内核）：见 design.md S0 的五条用例 | 用例 1 是探针 4 的脚本，实施前先看它在改前失败 |
| ui 54 | `AgentConversationTurn` 的 dom 测试（新增用例）；`agent-conversation.e2e.ts` 的停止那条加计数断言 | 被停止的一轮 `getByText("已停止")` 恰一个；出错的一轮不变 |
| ui 55 | `AgentConversationComposer.dom.test.ts`、`AgentQueuedMessages.dom.test.ts`、`AgentConversationView.dom.test.ts` 改字面量（行号见 design.md S2）并加占位、头行用例；`locales.test.ts` 钉住新词（含现在没钉的几个键、英文头行单复数）并加“两种语言的用户可见目录都不再出现旧叫法”断言；neuro-book `agent/locales.test.ts` 对两份 JSON 同样断言；`agent/shared/settings.test.ts` 三项名；`lab-agent-ui.e2e.ts` 英文场景 390 宽头行仍露出“继续”；`agent-conversation.e2e.ts` 验收 8 改菜单名 | |
| ui 56、conversation 26 | `kernel-transcript.test.ts`（真实内核、可注入时钟：出错后继续、停止后继续、`kill -9` 崩溃后继续、优雅关闭后继续；跟帧与按路径重建一致）；`conversation-turns.test.ts`（合成消息：带 `idleBeforeMs` 的扣除、扣到不小于 0、新话不扣）；`nb-harness` 的 `control.test.ts` “崩溃与恢复”加恢复批时间戳的断言 | 崩溃那条用 `kill -9` 夹具，不用优雅关闭代替 |
| conversation 25、输出 49 | `session-host.test.ts` 新增（真实内核，`world()`）：运行中一条补充说明加一条稍后发送，`composer.stop{clearQueue:true}` 后草稿等于两条文字（换行分隔）；已有草稿时接在后面；先 `input.cancelRun` 再 `composer.stop{clearQueue:true}` 也清空并还、暂停列表为空；提醒类条目（有 `by`）不还；不带 `clearQueue` 的停止不动草稿；`abort` 被拒或返回 `aborted:false` 不动草稿；别的窗口发起的清空（直接在内核上 `abort`、宿主没点）不动草稿。`agent-conversation.e2e.ts` 验收 8 末段：点菜单后输入框里是“要清掉的”，焦点在输入框 | 用真实 `abort` 与真实收口帧 |
| conversation 27、explorer 44 | `conversation-focus.test.ts` 的 `withoutOwnedTrees` 与真实 `SessionHost.ownedTree` 三态；explorer 跟随用例（`testing/world.ts` 加可选 `conversations`）；`bots-chat.e2e.ts` 加一条；`files-explorer-sessions.e2e.ts` 与 `files-explorer.e2e.ts` 的跟随用例回归 | 要用真实的归属读取，不用只返回固定值的替身 |

## 4. 变异检查

每条新断言实施后做一次变异，恢复用 `git show HEAD:<文件> > <文件>`（先提交再变异）：

- S0：去掉“后到的往 `clears` 记一项”，runtime 用例 1 要失败；用后到的发出者替第一次的做权限判断，用例 4 要失败。
- S1：把 `statusLabel` 的 `stopped` 分支改回返回“已停止”，ui 54 的计数用例要失败。
- S3：把 `target.clearing` 的判断去掉（别的窗口的清空也还）、把 `by === undefined` 的过滤去掉（还了提醒的话）、把 `reason === "aborted"` 的判断去掉（“取出来改”之外的取消也还）、把先停止后清空靠 S0 的那条用例的内核改动临时撤掉，各变异一次，`session-host.test.ts` 对应用例要失败。
- S4：去掉扣除、或对“新话”也扣、或把中断取点改回 `runEnded` 的时间，对应用例要失败（崩溃那条要靠取点变异才失败，这是它存在的理由）。
- S5：去掉过滤、或把“未知先显示”改成“未知先隐藏”、或去掉 `followRow` 里 `open` 范围的清除，`withoutOwnedTrees` 单测、explorer 跟随用例与 e2e 要失败。
- 否定断言（“没有主对话”“草稿不动”）先看它在变异下确实会失败，防止空过。

## 5. Lab 与开发服务

- Lab：`composer-host.ts` 的 `composer.stop` 在 `clearQueue` 时还话，已有的“停止的第二个选项”场景够用，不新增场景；英文场景要有一个暂停的待发消息，看头行在 390 宽的样子（单数与复数各一条）。
- 开发服务上点（`nbdev dev start` 用后台方式起，交回前停掉）：运行中排两条、停止并清空、文字回输入框；先 Esc 再点停止并清空；被停止的一轮看“已停止”一处；bot 主对话开着时会话视图的列表。
- 截图用亮色（`--cw light`）。

## 6. 提交与合入

分支 `w00043-t39/ux-odds`；S0–S5 各一提交，Spec 与 CHANGELOG 随对应片；S0 与 S3 合起来交一次快速审查（内核时序，一个 Sonnet `reviewer`），处理完再往后；收口前核对本文第 3 节每一行都有对应用例，再跑受影响测试与上面 4 个 e2e 文件。合入前跑 `governance:check`（测试规则按行匹配，字符串里的 `Bun.sleep` 之类也报）。
