# t39 Spec 改动、验收映射与测试

[plan.md](../plan.md) 第 4、6、7 节的展开。Spec 都在主工作区的 master 上改，新增与改动的句子标 planned，晋升前逐句核对后去掉（做法同 t35、t36）。

## 1. Spec 与文档改动清单

| 文件 | 改什么 |
|---|---|
| `docs/specs/agent/conversation.md` | 输出 6（58 行）、47（132）、48（133）、50（135，含表格 137、144 行）、51（148）、子会话行（127）与验收 5（314）、8（317）：叫法按开发者 2026-12-14 的决定（补充说明不变，“排队”改“稍后发送”，“插话”写“补充说明”，合起来叫“待发消息”，列表叫“待发消息列表”；设置三项名同 design.md 的 S2 表）；输出 49：清空成功（`abort` 返回 `aborted: true`）后，点下去那一刻缓冲区里用户自己的话（就绪与暂停，按缓冲区顺序）接进输入框草稿，别的发出者的话直接清掉；已知限制两条（点击与登记停止之间的毫秒窗口、附件不随文字回来）；输出 72：“开着的对话”不含有归属的会话树，与 `agent/sessions.md` 输出 25 同一规则；验收新增 25（停止并清空后话回到输入框）、26（继续后的用时不含空档）、27（开着的不含主对话）；验收 8 末句补“话回到输入框” |
| `docs/specs/ui/agent-conversation-view.md` | 分轮视图错误与被停止一条（约 264、322 行）：被停止只在末尾写一次，角色行不写标签；角色行一条（约 255 行）的“状态”注明被停止不在其中；“输入框与待处理区”的待发消息列表、头行、占位、停止的第二个选项（349–352、355、356、357 行）与 `interaction.stopClearing`、`composer` 字段的说明（118、129 行）、发送的叫法（327、376、450 行）、验收 11（515）、23（527）、38（543）、39（544）、40（545）改叫法；轮末汇总（约 45、278 行）写明用时口径：这一轮各次运行自己跑的时间之和，运行之间的空档（出错、停止、中断之后到继续之间）不计，仍按消息开始时间近似；验收 39 改菜单名，新增验收 54（被停止只写一次）、55（叫法、占位、头行）、56（用时扣除空档） |
| `docs/specs/workbench/files-explorer.md` | 会话视图“范围”一条（约 213 行）：“开着的”不含有归属的会话树；验收 41 附近新增验收 44 |
| `docs/specs/agent/sessions.md` | 输出 25 末尾加一句：同一规则也用于资源管理器“开着的” |
| `docs/specs/bots/schedule.md` | 输出 20（164 行）“排队区与消息流里”改“待发消息列表与消息流里” |
| 组件文档 | `AgentConversationTurn.md:16、20`（S1）；叫法一栏（S2）的位置清单见 [design.md](design.md) 的 S2 一节：`AgentQueuedMessages.md`（头行、标签、别名保留并加“待发消息”）、`AgentConversationComposer.md`（占位、停止的第二个选项、投递方式）、`AgentConversationView.md`、`vue/README.md`、`AgentNoticeCard.md` |
| `CHANGELOG.md`（[Unreleased]） | neuro-book：停止并清空把待发消息放回输入框、会话视图不列主对话、续跑用时；nb-agent-ui：被停止只写一次、待发消息的叫法、用时口径 |

不改：`harness/runtime.md`、`harness/session.md`（内核合同不动）；`bots/*`（bot 档只是用同一套视图）。

## 2. 新增验收的草稿（写进 Spec 前的要点）

- **ui 54**：Given 一轮被停止，When 显示，Then 这一轮末尾恰有一处“已停止”，角色行没有同样的标签；出错的一轮仍是角色行“出错”加错误块；整轮收起时末尾那一处仍露出。
- **ui 55**：Given 运行中、允许补充说明与稍后发送，Then 占位、发送键标题、列表标签、停止菜单、暂停头行都用同一套叫法；Given 空闲、有暂停的待发消息、没有中断标记，Then 占位是约定的那一句；Given 暂停清空后，Then 占位回到普通占位。英文版各写一份。
- **ui 56**：Given 一轮里依次有第一次运行（出错或被停止）、一段空档、接着跑的第二次运行，When 显示用时，Then 用时是两次运行各自的时间之和，不含空档；Given 空档之后用户打的是新话（新的一轮），Then 新一轮的用时不扣。
- **conversation 25**：Given 运行中排了补充说明与稍后发送各一条，When 在停止菜单选“停止并清空待发消息”，Then 运行停止、列表清空，两条的文字依次回到输入框草稿；Given 输入框里已有字，Then 接在后面；Given 菜单项选中时 `abort` 失败，Then 草稿不动。
- **conversation 26**：Given 出错或被停止或进程重启之后用户点继续，Then 继续那一次运行的回复的用时不含点继续之前的等待。
- **conversation 27 与 explorer 44**：Given bot 的主对话在右栏画着，When 看会话视图“开着的”，Then 没有它，也没有它派的子会话；“新对话”照常；普通会话画着时仍在；切到“全部”结果不变；Given 当前对话就是主对话，Then 会话视图没有“当前”那一行、跟随当前对话不滚动也不报错，当前对话的状态（`focusedSession`）与消息视图不受影响。

## 3. 验收映射

| 编号 | 测试 | 要点 |
|---|---|---|
| ui 54 | `AgentConversationTurn` 的 dom 测试（新增用例）；`agent-conversation.e2e.ts` 的停止那条加计数断言 | 被停止的一轮 `getByText("已停止")` 恰一个；出错的一轮不变 |
| ui 55 | `AgentConversationComposer.dom.test.ts`、`AgentQueuedMessages.dom.test.ts`、`AgentConversationView.dom.test.ts` 改字面量（行号见 design.md S2）并加占位、头行用例；`locales.test.ts` 钉住新词（含现在没钉的几个键）并加“两种语言的用户可见目录都不再出现旧叫法”断言；`agent/shared/settings.test.ts` 三项名；`lab-agent-ui.e2e.ts` 英文场景 390 宽头行仍露出“继续”；`agent-conversation.e2e.ts` 验收 8 改菜单名 | |
| ui 56、conversation 26 | `kernel-transcript.test.ts`（真实内核、可注入时钟，三条路径：出错后继续、停止后继续、重启后继续；跟帧与按路径重建一致）；`conversation-turns.test.ts`（合成消息：带 `idleBeforeMs` 的扣除、扣到不小于 0、新话不扣） | 重启那条要真实地关会话再开 |
| conversation 25、输出 49 | `session-host.test.ts` 新增（真实内核，`world()`）：运行中一条补充说明加一条稍后发送，`composer.stop{clearQueue:true}` 后草稿等于两条文字；已有草稿时接在后面；提醒类条目不还；不带 `clearQueue` 的停止不动草稿；清空失败（`abort` 被拒）不动草稿；用户已切会话时写进那个会话的存着的草稿。`agent-conversation.e2e.ts` 验收 8 末段：点菜单后输入框里是“要清掉的”，焦点在输入框 | |
| conversation 27、explorer 44 | 新增 `explorer-conversations.test.ts` 测 `withoutOwned`（有归属、归属的子会话、未知先显示、读到后收起、读不到头当没有、当前对话是主对话时来源仍给出其余项且不抛错）；`bots-chat.e2e.ts` 加一条：主对话开着时会话视图“开着的”里没有它、普通会话仍在；`files-explorer-sessions.e2e.ts` 回归 | 要用真实的归属表读取，不用只返回固定值的替身 |

## 4. 变异检查

每条新断言实施后做一次变异，恢复用 `git show HEAD:<文件> > <文件>`（先提交再变异）：

- S1：把 `statusLabel` 的 `stopped` 分支改回返回“已停止”，ui 54 的计数用例要失败。
- S3：把 `result.ok && result.value.aborted` 的判断去掉（`abort` 失败也还话）、把 `by === undefined` 的过滤去掉（还了提醒的话）、把还话挪到 `abort` 之前，三处各变异一次，`session-host.test.ts` 对应用例要失败。
- S4：去掉扣除、或对“新话”也扣、或把中断收口的取点改回重开时刻，对应用例要失败。
- S5：去掉过滤、或把“未知先显示”改成“未知先隐藏”，`withoutOwned` 单测与 e2e 要失败。
- 否定断言（“没有主对话”“草稿不动”）先看它在变异下确实会失败，防止空过。

## 5. Lab 与开发服务

- Lab：`composer-host.ts` 的 `composer.stop` 在 `clearQueue` 时还话，已有的“停止的第二个选项”场景够用，不新增场景；英文场景要有一个暂停的待发消息，看头行在 390 宽的样子。
- 开发服务上点（`nbdev dev start` 用后台方式起，交回前停掉）：运行中排两条、停止并清空、文字回输入框；被停止的一轮看“已停止”一处；bot 主对话开着时会话视图的列表。
- 截图用亮色（`--cw light`）。

## 6. 提交与合入

分支 `w00043-t39/ux-odds`；S1–S5 各一提交，Spec 与 CHANGELOG 随对应片；收口前核对本文第 3 节每一行都有对应用例，再跑受影响测试与上面 4 个 e2e 文件。合入前跑 `governance:check`（测试规则按行匹配，字符串里的 `Bun.sleep` 之类也报）。
