---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: agent.sessions
owners:
  - nbook.agent
---

# Agent 的会话服务

## 目标与非目标

`nbook.agent` 在服务端持有 Agent 会话：会话放在状态根、跨项目；窗口经远程服务建会话、发指令、读日志、订阅运行，关掉窗口运行照常，再打开时补齐；别的插件经 `agent.startTask` 以某个 Profile 发起一次任务。

不承诺：

- 会话的远程方法只有浏览器能调用；项目实例要用时另加按项目绑定的校验。命令行以 `tui` 调用方经 `nbook.agent/external` 调用外部会话的五个方法，这是另一份合同，不能调本 Spec 的会话方法（见 [`agent.external`](external.md)）。
- 不做“积压过多就断开”：远程通道没有发送背压（[`runtime/plugin-channel.md`](../runtime/plugin-channel.md)），只把流式增量合并压低帧数。
- 资源方案只有 `session://`；其余由资源能力定义。
- 审批只有按模式的最小规则（输出 4），没有按工具的规则表。
- 没有出站过滤；压缩方法见 [`compaction.md`](compaction.md)。
- 旧格式的会话不在读取时转换。

## 术语与参与者

- **句柄表**：服务端里每个会话一条记录，管打开、复用与关闭。
- **引用**：正在用一个打开着的会话的东西（执行中的指令与查询、订阅、等运行结果）。
- **视图**：交给调用方的 `SessionApi`；它本身不持引用，每次调用时向句柄表取会话。
- **任务**：经 `startTask` 发起的会话与它的第一次运行。

会话、指令、查询、帧见 [`harness/runtime.md`](../harness/runtime.md) 与 [`harness/session.md`](../harness/session.md)。

## 输入与前置条件

- 会话目录：`<状态根>/agent/sessions/<会话 id>/`（日志格式见 [`harness/session.md`](../harness/session.md)）；`session://` 是其中的 `home/`。
- 远程服务 `nbook.agent/sessions`，版本 1，服务端提供，调用方 `browser`：

| 方法 | 读写 | 作用 |
|---|---|---|
| `list({project?, archived?, background?})` | 读 | 会话列表（缺省不列后台会话） |
| `page({project?, query?, cursor?, limit?, ids?})` | 读 | 按批取顶层会话，或按 id 取摘要（输出 34） |
| `create({profile, initial?, project?})` | 写 | 建会话 |
| `send`、`enqueue`、`edit`、`remove`、`resolve`、`start`、`abort`、`rewind`、`switchBranch`、`fork`、`compact`、`changeSettings`、`changeProfile`、`setTitle`、`archive`、`resume`、`release` | 写 | 内核的指令，各带 `sessionId` 与 `commandId` |
| `snapshot`、`log`、`rewindTargets`、`path`、`pathPage`、`treeNodes`、`branchPoints`、`siblings`、`runResult`、`preview`、`diagnostics` | 读 | 内核的查询，各带 `sessionId` |
| `eventChunk({sessionId, seq, index})`、`previewChunk({token, index})` | 读 | 分段读回大的事件与预览 |
| `profiles()` | 读 | Profile 目录（[`agent/contributions.md`](contributions.md) 输出 7） |
| `toolCatalog()` | 读 | 工具目录（同上输出 17） |
| `createUserProfile({name, description, system})`、`deleteUserProfile({key})` | 写 | 新建、删除用户级 Profile（同上输出 18） |
| `startTask({taskId, profile, initial?, input, project?, background?})` | 写 | 发起任务 |

- 事件 `frames`，过滤 `{sessionId}`：内核的帧（`log`、`delta`、`status`、`diagnostic`、`progress`）。
- 服务键 `agentKey`（服务端同进程）：`create(options)` → 视图或失败码；`session(id, options?)` → 按调用方盖章的视图（输出 21）；`list(filter?)`；`profiles()`；`running()` → 正在运行的会话 id（不含后台会话）；`hold(sessionId)` → 持有或失败码（输出 24）；`header(sessionId)` → 会话头或失败码（输出 28）；`onProfilesChanged(listener)` → 退订函数（输出 33）；`startTask(...)` → `{sessionId, runId, result: Promise<RunResult>}`。服务停止后调用抛出码为 `unavailable` 的错误。
- 依赖：设置与状态根是必需的；模型服务可选。

## 输出与可观察行为

1. **存放与列表。** 会话存放在状态根，记关联的项目；`list` 缺省列出所有不归档、不是后台的会话，可按项目、归档、后台筛。
2. **调用方身份。** 经远程服务的指令与查询都以用户的身份进内核；会话之间的身份（父会话应答子会话的提问）只经同进程的 `agentKey`。
3. **校验与失败码。** 从浏览器来的输入按结构校验（用户的话、附件、提问的回答、设置补丁；只有 Profile 定义的 `payload`、`data` 是自由 JSON），不合的得通道的 `invalid-input`、不进日志。每个方法交回它在内核里会得到的业务失败码，详情按码的 schema（内核没有详情的码不带详情，打开会话的码带可选的对象）；通道自己的失败（`unavailable`、`timeout`、`unknown-outcome` 等）照通道合同，不与业务码混用。
4. **审批。** 只读的工具放行；会话处在只读模式时其余都问（只读模式优先于审批模式）；`yolo` 全放行；`allow-writes` 放行写入；其余停下等用户（`ask`）。
5. **句柄的复用。** 同一会话同时到达的打开得到同一个打开的会话，不会第二次碰会话锁；建会话完成后直接是打开的。
6. **句柄的关闭。** 没有引用、没有运行、30 秒内没有调用时关闭；关闭中到达的调用等关闭完成后重新打开。视图不挡关闭，调用方可以长期拿着它，下次调用时重新打开。
7. **订阅。** 每个 `frames` 订阅持有一个内核订阅，订阅结束时一起取消；会话打不开时订阅以失败结束（调用方的 `onEnd` 看得到），不会“订阅成功却没有帧”。流式增量在订阅内合并：同一请求、同一部分、同一工具调用的连续增量拼成一帧，100 毫秒最多推一次；任何别的帧到达前先推出攒着的增量；合并后的增量按本订阅从 1 重新编号；合并后超过 64 KiB 就切开。多个窗口订阅同一会话，各自合并、互不影响。
8. **补齐。** 调用方先订阅、再用 `log({afterSeq})` 补到 `through`，丢掉 seq 不大于它的帧；通道重连后（`onResync`）按最后收到的 seq 再补一次。补齐只看日志的 seq，不补增量。服务端换了进程时订阅以 `server-restarted` 结束，调用方重新开始。
9. **大小。** 远程结果与帧都不超过通道的单条消息上限：
   - `log` 的条目是 `{kind: "event", event}` 或 `{kind: "oversized", seq, type, bytes}`；一条事件编码后超过 256 KiB 时是后者，`frames` 里的日志帧同样；每页按条数与编码后不超过 512 KiB 两者取小，`more` 照实给；
   - `eventChunk` 把整条事件按 JSON 编码后按 256 KiB 切段，`{text, last}`，调用方按序拼起来再解析；
   - `preview` 的结果是 `{kind: "inline", preview}` 或 `{kind: "oversized", token, bytes}`，大的经 `previewChunk` 同样分段读，令牌 5 分钟有效；两种都是 JSON 编码后的样子，工具声明里按参数算的 `effect`（函数）不在里面；
   - `path` 按页读（`from` 是从根数起的下标，交回 `next`）；`pathPage` 从 `leaf`（缺省当前叶子）往根读一页，条目仍按路径正序，`limit` 缺省 128、至多 2,000 条，另按编码后的大小封顶（从最近的事件算起），`next` 是下一页的 `leaf`，null 表示到根，`leaf` 不是这个会话的路径节点时得 `unknown-node`；读一页只走这一页的事件，不重走整条路径；
   - `diagnostics` 按页读（`after` 是上一页最后一条诊断的 id，交回 `next`），按 `afterSeq`、`extension`、`level` 筛；诊断里的长文字截到 4 KiB；
   - 快照、运行结果、回退目标、兄弟节点不分页，编码后超过 512 KiB 时得 `result-too-large`。
10. **发起任务。** `startTask` 用 `task-<taskId>` 作会话 id 建会话，再以 `taskId` 作 `commandId` 发一次 `send`（空闲时同时开始运行；发出者是调用方，经远程是用户，经 `agentKey` 按调用方盖章（输出 21）），返回 `{sessionId, runId}`，不等运行结束；结果从 `runResult` 取，运行结束时 `frames` 里有 `runEnded`。`taskId` 是调用方生成的 UUID。
11. **任务的幂等。** 同一个 `taskId` 重发得到同一个 `{sessionId, runId}`，服务端重启后也一样；会话已建、`send` 前失败的，重发补上 `send`。会话已存在但 Profile、项目或 `background` 与这次的参数不同，或同一个 `commandId` 带了不同的输入，得 `task-conflict`。
12. **后台。** `background: true` 写进会话头，`list` 缺省不列；从它 fork 的会话是前台。
13. **模型服务不在。** 会话照常打开、能读；发出模型请求时以 `no-model` 失败。
14. **停止。** `nbook.agent` 停止时：先拒绝新的调用（远程与 `agentKey` 都得 `unavailable`，新订阅以同样的原因结束）；停 Profile 的监听，等进行中的打包结束、丢掉结果；等已接纳的打开、建会话与指令登记完，把所有打开着的会话按 `interrupted` 关闭（运行写 `interrupted`，重新打开后显示“上次运行被中断”，不自动续跑）。某个会话关闭失败写诊断，其余照常关闭。

15. 远程 `activity` 与事件 `activityChanged`：快照与事件，列出运行中与等用户的前台会话（`{id, state: "running" | "waiting"}`），只看打开着的句柄；先订阅后取快照，`onResync` 重取。异步提问不在内。空闲的前台会话里有只有用户能放行的留着的话（`heldBy` 是用户，或用户自己的话留着，[`harness/runtime.md`](../harness/runtime.md) 输出 105）时也列出，`state: "held"`。
16. 远程 `approvalPreview`，见 [`builtin-tools.md`](builtin-tools.md)。
17. 事件 `profileCatalogChanged`，没有过滤、没有载荷：只说目录变了（[`contributions.md`](contributions.md) 输出 16）。先订阅后取 `profiles`、`toolCatalog`，`onResync` 重取。
15. **附件。** 存在 `sessions://<会话 id>/home/attachments/<SHA-256>.<扩展名>`，写全局地址：`fork` 只复制日志，不用复制文件；原会话被删后按缺失处理。扩展名按 MIME 白名单定，图片按文件头认，声明是图片、文件头不是的（包括 SVG）按普通文件存。上传 `POST /api/nbook.agent/sessions/<id>/attachments`，体是文件字节，原名按百分号编码放 `X-Attachment-Name`；别的网页发起的拒绝；会话不存在 404；单个 25 MB，边读边数，超了 413，不信 `Content-Length`；同一内容已有算成功；交回 `{uri, kind, name, mime, bytes, width?, height?}`。读取 `GET`、`HEAD` 同前缀加文件名，文件名只接受哈希加扩展名；别的网页发起的拒绝；会话不存在 404（归档的还读得到）；所有响应带 `Content-Security-Policy: sandbox` 与 `nosniff`，位图内联，别的下载，`ETag` 用哈希。不做缩略图。发给模型前由内核的读取端口缩放（最长边 1,568，目标 500 KB，同 `read` 工具），原图不动；解不了的（损坏、格式不支持、像素超限）换一行字，不发原图。

18. 列表带父会话：`list` 的条目有 `parent?`，是会话头 `caller` 的会话 id（只在调用方是会话时）（[`harness/session.md`](../harness/session.md) 输出 22）；没有调用方的会话没有这一项。
19. 子代理与任务的远程：查询 `tree({sessionId})` 与事件 `treeChanged`（[`subagents.md`](subagents.md) 输出 21、22）、`ancestors({sessionId})`（同上输出 25）；`activity` 的条目加 `root`（根会话 id）；查询 `jobs({sessionId})`、`jobTail({sessionId, jobId, lines?})`、`jobStatuses({sessionId, jobIds})`、事件 `jobsChanged`、指令 `killJob({sessionId, jobId})`（[`jobs.md`](jobs.md) 输出 9–11）。都以用户的身份；这几项不为取数打开会话（读关系表、会话索引与任务中心），不存在的会话交回空（`tree`、`ancestors`、`jobs` 是空列表，`jobStatuses` 全是 null，`jobTail`、`killJob` 得 `job-unknown`）。`activity` 的 `waiting` 只算停在等用户的事项上（审批、交给用户的提问、模式切换请求，同 [`subagents.md`](subagents.md) 输出 21 的 `waiting`）；子会话停在交给派它的 Agent 的提问上算 `running`。
20. （planned）在跑的工作：`nbook.agent` 向宿主的 `runningWorkKey` 登记（[`runtime.server-host`](../runtime/server-host.md) 的“在跑的工作”），报出停止服务会中断的：有运行在跑或在等用户的会话，后台会话（`background: true`）也算，每个根会话一项“Agent 会话「<标题>」正在运行”或“…在等你处理”；任务中心里在跑的后台命令与插件在工具里登记的任务（[`jobs.md`](jobs.md)，含会话已空闲时还在跑的），每件一项，后台命令写命令，插件登记的写它的种类名与摘要；子代理的任务不另报，它的子会话在跑、已经归在根会话那一项里。
21. **按调用方盖章。** `agentKey` 按调用方门面提供（[`runtime/services.md`](../runtime/services.md) 输出 12）：插件拿到的会话视图（`session(id, options?)` 与 `create` 交回的）缺省的发出者是宿主 `{kind: "host", source: {plugin: 调用方插件, label, ref?, at?}}`，`plugin` 由门面填，`label`、`ref`、`at` 由调用方给，门面不接受调用方自填的插件身份；插件可以明说代替用户发（`{asUser: true}`），这时发出者是用户。门面随调用方停止或 `nbook.agent` 的服务实例释放而作废，之后的访问抛 `ServiceRevokedError`（[`runtime/services.md`](../runtime/services.md) 输出 12）；（planned）门面还在、服务正在停止时得 `unavailable`（输出 14）。会话的身份只给 `nbook.agent` 自己（子代理在内部按会话身份取句柄，不经 `agentKey`）：插件拿到的视图上 `as(issuer)` 同样经门面盖章，换成用户照准，换成宿主时 `plugin` 仍是调用方，换成会话身份抛错；插件建会话时给 `caller` 是会话的得 `not-allowed`。（planned）`label`、`ref`、`at` 之外，调用方还可给 `zone` 与 `userAuthored`（[`harness/runtime.md`](../harness/runtime.md) 输出 121），门面照传；字段不合时内核的 `as` 抛 `TypeError`，门面原样抛给调用方。`userAuthored` 不扩大插件的权限：插件本来就能以用户的身份发话（`asUser`）。经远程合同来的都是用户。内核按发出者定权限（[`harness/runtime.md`](../harness/runtime.md) 输出 108），以这条为前提。
22. **缓冲区条目。** 快照与远程合同里缓冲区的每条带 `state`（`ready`、`held`），不是用户发的带 `by`（用户的不带），留着的带 `cause`、因停止留着的另带 `heldBy`，以及 `edits` 与完整的输入（含附件），按 [`harness/runtime.md`](../harness/runtime.md) 输出 103；`send` 的成功值带去向 `placement`（同上输出 110），`send` 的 `replaces` 与 `release` 选项、`resume`、`release` 照内核原样暴露，失败码 `not-allowed`、`nothing-to-resume`、`held-by-user`、`nothing-to-release`、`input-stale` 照输出 3 交回。
23. **归属。** `agentKey` 的 `create` 收可选的 `owner: {id}`，会话头的 `owner` 写成 `{plugin: 调用方插件, id}`（[`harness/session.md`](../harness/session.md) 输出 25）：`plugin` 由门面按调用方盖章，调用方只给 `id`，所以一个插件建不出归属别的插件的会话。`owner.id` 照会话头的规则校验，不合得 `invalid-owner`、不建会话。远程的 `create` 不收 `owner`（多出的字段得 `invalid-input`）。`fork` 出来的会话与子会话没有归属。门面盖章的发出者与交出的会话头是不能改的值，改了也不影响会话。`nbook.agent` 自己建的外部会话归属 `nbook.agent`：`owner` 是 `{plugin: "nbook.agent", id: <会话 id>}`，会话 id 以 `external-` 开头；它不出现在会话列表里，归档、换 Profile、回退、切分支都得 `owned-session`（[`agent.external`](external.md) 输出 2）。
24. **持有。** `hold(sessionId)` 打开会话并持有一份引用，交回 `{ok: true, value: {release(), opened}}`，`opened` 是这次实际打开会话时的打开耗时（毫秒），复用已开的会话时为 null；打开失败时交回打开的码（`session-not-found`、`session-busy`、`log-broken`、`log-corrupt`、`needs-migration`、`storage-failed`、`open-failed`），调用方据此重试或报告，不只写诊断。持有期间会话不因空闲关闭（输出 6），`release()` 之后照常；同一个调用方可以持有几次，各自释放。门面作废时（调用方停止，输出 21）它的持有一并放掉，经它取得的会话视图（含 `as` 派生的）之后的调用抛 `ServiceRevokedError`，经这些视图建立的订阅一并取消；作废之后才交回的持有与订阅立即放掉。`nbook.agent` 停止时会话照输出 14 关闭，之后 `release()` 什么都不做。Profile 解析不到时会话以只读打开，持有照样成功（快照里看得到只读）。持有中日志写失败（`log-broken`）的会话，要等全部引用放掉、重新打开才能恢复（已知限制）。
25. **列表不列有归属的。** `list` 的结果不含有归属的会话，也不含它们的后代（按会话索引里的 `caller` 链，子会话、孙会话都算），远程与 `agentKey` 一样；有归属的根与父链取自同一次读到的全部会话索引（含后台与归档的），不受这次列表的筛选条件影响。中间的祖先没有索引时，断开处以下的会话照常列出（已知限制）。在跑的工作（输出 20）、活动（输出 15）与 `running()` 照样算它们。按 id 仍然读得到。同一规则也用于资源管理器的“开着的对话”（[`conversation.md`](conversation.md) 输出 72）：有归属的会话树不进“开着的”。
26. **有归属的会话不改写历史。**（planned：建会话时声明了可以改写历史的除外，见输出 36）对有归属的会话，`rewind`（含编辑重发、重试与 swipe）、`switchBranch`、`archive` 得 `owned-session`，不进内核、不写日志，没打开的会话也不先打开（按会话头判断）；读会话头失败时交回那个码，不打开、不执行；远程与 `agentKey` 的视图（含归属插件自己的）都一样。子会话不受这条限制。`changeProfile` 同样得 `owned-session`，判断方式同上：有归属的会话用哪个 Profile 由归属插件定，只有它能换（输出 40，[`bots/main-conversation.md`](../bots/main-conversation.md) 输出 11）。`changeProfile` 的失败码因此多了一个，远程合同 `nbook.agent/sessions` 升一版：按旧合同调用的窗口连上得 `version-changed`，不会把这个码报成 `provider-error`。
27. **发话一并结算。** 远程与 `agentKey` 视图的 `send` 收 `settlePending: "deny"`，照内核原样（[`harness/runtime.md`](../harness/runtime.md) 输出 111）。
28. **读会话头。** `agentKey` 的 `header(sessionId)` 只读会话头、不打开会话（[`harness/session.md`](../harness/session.md) 输出 26）：会话不在得 `session-not-found`，读不懂得 `log-corrupt` 或 `needs-migration`。远程合同同样有只读方法 `header({sessionId})`，码相同（浏览器打开会话之前据此看归属，[`conversation.md`](conversation.md) 输出 53）。
29. **提醒与门。** 远程合同 `nbook.agent/sessions` 升到版本 2（旧版本的窗口连上得 `version-changed`）：快照带待发提醒的摘要 `notices: [{id, by, key?, wake, senderOnly?, queuedAt, summary, bytes}]`（`summary` 是正文的开头、至多 200 个字符，`bytes` 是正文的 UTF-8 字节数；全文在取走之后经日志读；只有发送方能撤回的带 `senderOnly: true`，[`harness/runtime.md`](../harness/runtime.md) 输出 112）与门 `wakeGate`；写方法 `removeNotice({sessionId, noticeId})` 以用户的身份取消一条；发提醒的 `notice` 不在远程合同里。插件经 `agentKey` 拿到的会话视图有 `notice` 与 `removeNotice`，发出者照输出 21 按调用方盖章（行为见 [`harness/runtime.md`](../harness/runtime.md) 输出 112–118）。
30. **会话的行。** `nbook.agent` 作为后台任务清单的提供方（[`jobs.md`](jobs.md) 输出 20）也交出会话的行，都是前台的行（[`workbench/background-tasks.md`](../workbench/background-tasks.md) 输出 27 不数），行按会话与运行定址，换了一次运行就是另一行：
    - 在跑、等你处理或有留着的话的根会话一行，画成它那一块的组头，开始时刻是这次运行开始的时刻；有留着的话的那一行没有在跑的运行，开始时刻取看到留着的话的时刻（打开时就有的取打开的时刻）；进展写此刻在做什么：等审批写“等你批准”，等提问写“等你回答”，有留着的话写“有暂停的待发消息等你放行”，其余写“正在回复”。
    - 在跑或等你处理、却没有一个在跑的子代理任务跟着它此刻这次运行（任务的子会话与运行都相同）的子会话一行，种类“子会话”，归属它的根会话；子会话有留着的话时同样一行（例如从清单停了它之后）。
    - 有留着的话的行每进入一次这个状态是新的一行（同一次登记里不复用消失过的行，[`workbench/background-tasks.md`](../workbench/background-tasks.md) 输出 19）。只列句柄打开着的会话：留着话的会话空闲关闭（30 秒）之后这一行不再列，下次打开时再出现、开始时刻取那时（已知限制，同输出 15）。
    - 有归属的会话树（根带 `owner`，调用方不是会话的也算根：bot 的主对话与它派的子会话、Workflow 起的会话，输出 23、25）与程序自己开的会话（起标题与说明，含重启或空闲关闭后接着用的那个）不出这两种行；它们起的后台任务照常出行。
    - 停一行：以用户身份 `abort({keepQueue: true, runId})`，`runId` 是这一行的运行；缓冲区里排着的话改为你留着的话，要你在对话里放行（[`harness/runtime.md`](../harness/runtime.md) 输出 30、120），这一行随之变成“有暂停的待发消息等你放行”，不可停。那次运行已经收口时交回被拒（“已经结束”），不停下一次运行。回退到运行中途、同一次运行接着跑时，旧行的停止停的是接着跑的那次（已知限制）。
    - 打开走 `nbook.agent.focus-session`。
31. （planned）**等用户的期限。** 期限是会话的核心设置 `pendingTimeoutMs`（[`harness/runtime.md`](../harness/runtime.md) 输出 123）：远程与 `agentKey` 的 `changeSettings` 都收 `{core: {pendingTimeoutMs}}`，值是 null 或 60000 到 604800000 的整数，浏览器来的不合得 `invalid-input`；快照的核心设置里有它，读写同一份。普通会话缺省不设；bot 的主对话缺省 30 分钟（[`bots/main-conversation.md`](../bots/main-conversation.md) 输出 8）；子会话建时取父会话的（[`subagents.md`](subagents.md) 输出 3）。`agentKey` 视图的 `send`、`enqueue` 收 `pendingTimeoutMs`，照内核原样；远程合同不收它（用户的话不带消息期限）。设置界面里改期限不在这里（bot 的设置页另定）。
32. **只有会话头的会话。** 打开得 `session-incomplete` 的会话（上次建到一半留下的旧日志，[`harness/session.md`](../harness/session.md) 输出 30）：`hold`、指令、查询与进程内的订阅都交回这个码，远程订阅以 `provider-error` 失败（事件订阅没有业务失败码），与别的打开失败一样（输出 24 的码加上它，远程合同的打开码同样加上），不改动文件。`agentKey` 的 `create` 与 `startTask` 用同一个 id 再建、参数与会话头对上时补成完整的会话，之后照新建的会话处理（建会话时的初始审批设置照常写下）；会话头对不上时 `create` 得 `session-incomplete`，`startTask` 得 `task-conflict`。`startTask` 撞到已有的完整会话时先读会话头比 Profile、项目与 `background`，不同得 `task-conflict`，不打开会话。
33. **服务端的目录通知。** `agentKey` 的 `onProfilesChanged(listener)` 在 Profile 目录变了的每个时刻调 `listener()`（时刻同远程事件 `profileCatalogChanged`，[`contributions.md`](contributions.md) 输出 16），没有参数；调用时 `profiles()` 已是变化之后的目录。交回退订函数，退订之后不再调：同一次通知里被前面的监听者退订的，这一轮也不再调。门面作废时（调用方停止，输出 21）它的监听一并取消。监听者抛错不影响别的监听者与目录的变化。
34. **按批取会话。** `page` 交回 `{items, nextCursor, total}`。不给 `ids` 时列顶层会话：范围与会话列表缺省相同（不含归档、后台与有归属的会话树；给了 `project` 时只列它的），子会话不单独列；按自己与各级子会话里最近的活动时间倒序、同一时刻按 id 倒序。`query` 匹配标题与说明的子串、不分大小写（只看列出的会话自己），`limit` 缺省 20、至多 50，`total` 是当前范围与查询下的命中数、每次重算。`nextCursor` 是下一批的起点，到底为 null；它对调用方不透明，解不开得 `invalid-cursor`。两批之间排到游标之前的会话不会在下一批里再给。给 `ids`（至多 50 个）时按这个顺序交回它们的摘要，不受上述范围限制，没有的略过。给 `tree`（一个会话 id）时交回它所在的会话树：沿父会话往上到根，父会话归档、后台或不在了就在那里断开；根排第一，其余是根的各级后代，不含归档、后台的与它们以下的，按 `updatedAt` 倒序；除根以外每个条目的 `parent` 都在结果里。一棵树至多 200 个：先留根、请求的会话与它的祖先，再按各自的最近活动补，补一个连同它缺的祖先一起，放不下的跳过；没有这个会话时 `items` 为空。`ids`、`tree` 都给时按 `ids`。条目是 `list` 的摘要加 `updatedAt`（上述排序时间）与 `hasTemps`（有临时目录）。取出的是服务端此刻写下的索引。
35. **会话变化通知。** 事件 `sessionsChanged`（无载荷）在有会话新增、改标题或说明、归档、后台状态或活动时间变化后推出，两次之间至少隔 1 秒。订阅方先订阅再取，`onResync` 时重取。
36. **归属插件读自己会话的索引。** `agentKey` 的 `entry(sessionId)` 交回一个会话的索引条目（含 `runs`，[`harness/session.md`](../harness/session.md) 输出 22），不打开会话。只给归属调用方插件的会话（会话头的 `owner.plugin` 是它）：别的会话（没有归属、归属别的插件、子会话）得 `not-owner`，不在的得 `session-not-found`。`list` 照旧不列它们（输出 25）。
37. **归属插件跟着自己的会话变。** `agentKey` 另有三个监听，都只说归属调用方插件的会话（活动另含它们的后代），交回退订函数；门面作废时一并取消，监听者抛错只写诊断、不影响别的监听者：
    - `onSessionsChanged(listener)`：这些会话的索引写过之后调 `listener(ids)`，`ids` 是上一次通知以来写过的会话 id；调用时 `entry` 已读得到新的条目。两次通知之间至少隔 1 秒，中间的合并到下一次，不丢。
    - `onActivityChanged(listener)` 与同步的 `activity()`：在跑与等用户的条目 `{id, state, root, owner}`（`state` 同输出 15，`root` 是根会话，`owner` 是根的归属），后台会话也算；内容没变不调。
    - `onSessionOpened(listener)`：一个会话每次实际打开之后调 `listener({sessionId, openMs, events})`（打开耗时毫秒、日志的事件数），复用已打开的不算，新建的不算。监听者在回调里同步发给这个会话的指令，排在引起这次打开的那条之前：先发一条提醒，随后那句话开的运行第一次请求就带上它。载荷里的 `profile` 是打开后用着的 Profile 的 key，换过之后与会话头里的不同。载荷另有 `notices`，是这个会话打开时还没取走的、调用方自己发的提醒 `{key?, text}`。
    - 同步的 `isOpen(sessionId)`：归属调用方插件的会话此刻是不是打开着；别的会话恒为 false。用来判断要不要给它发东西，不为此打开它。
38. **归属插件让自己的会话退役。** 只给归属调用方插件的根会话，别的会话得 `not-owner`、不在的得 `session-not-found`，都不改动：
    - `retire(sessionId)` 以用户的身份让会话退役（[`harness/runtime.md`](../harness/runtime.md) 输出 145），会话没打开时先打开；交回时它没有在跑的运行，之后不再被任何一方唤起。重复调用照样成功、不再写日志。会话打不开时交回那个码。
    - `stopDescendants(sessionId)` 以用户的身份停下这个会话名下还在跑的工作：各级后代在跑的运行、它们与这个会话启动的后台任务。交回 `{stopped, left}`，`left` 是停不下的后台任务与子会话的 id。停下途中新开出来的（例如正在派的子代理）一并停下；不让后代退役，用户之后照样能在里面发话。要它们之后不再唤起这个会话，先 `retire`。

    远程合同没有这两个方法；快照的 `readOnly` 与各指令的失败码多了 `session-retired`，远程合同 `nbook.agent/sessions` 随之升到版本 5。
39. （planned）**归属插件声明可以改写历史的会话。** `agentKey` 的 `create` 给了 `owner` 时可以另带 `rewritable: true`，写进会话头（[`harness/session.md`](../harness/session.md) 输出 34），建后不变；没给 `owner` 而带它得 `invalid-owner`、不建会话；远程的 `create` 不收它（`invalid-input`）。对声明了的会话，输出 26 只放宽两条：
    - `rewind`（含编辑重发、重试与 swipe）与 `switchBranch` 照没有归属的会话执行；`archive`、`changeProfile` 仍得 `owned-session`。
    - 只放给用户与归属插件自己；别的插件以自己的身份经 `agentKey` 的视图发出这两条，仍得 `owned-session`。以用户身份发的（输出 21）按用户算，这里分不出来。

    没有声明的会话（`nbook.bots` 的主对话、外部会话、以前建的全部会话）照输出 26 拒绝，没有补上或改掉声明的方法。判断方式同输出 26：只读会话头，读不到时交回那个码、不执行。`fork` 出来的会话没有归属，也没有这一项。列表、持有、在跑的工作等别的归属规则不变。
40. **归属插件换自己会话的 Profile。** `agentKey` 的 `changeProfile(sessionId, profile)` 以用户的身份换，没打开的先打开，交回 `{changed}`（与现在用的是同一个装配时为假）。只给归属调用方插件的根会话，别的会话得 `not-owner`、不在的得 `session-not-found`，都不改动；内核不让换时（正在跑、Profile 没有或装不起来等）交回内核的码。远程与会话视图上的 `changeProfile` 照旧得 `owned-session`（输出 26）。在 `onSessionOpened` 的监听者里同步调时，排在引起这次打开的那条指令之前（输出 37），那条指令用的已是新的 Profile。

## 状态与转换

句柄表的一条记录：

| 状态 | 事件 | 下一状态 |
|---|---|---|
| 无 | 调用到达 | 打开中 |
| 打开中 | 打开成功 | 已打开 |
| 打开中 | 打开失败 | 无（这次调用得失败码） |
| 已打开 | 引用归零、没有运行 | 已打开，开始 30 秒计时 |
| 已打开 | 计时到、复查仍无引用与运行 | 关闭中 |
| 关闭中 | 关闭完成 | 无（等着的调用重新打开） |

时序与寿命：

- 订阅从建立起收到之后写下的帧；建立之前的用 `log` 补（输出 8）。
- 指令、查询在执行期间，订阅在取消之前，`waitRun` 与 `startTask` 的 `result` 在完成之前持有引用。
- `startTask` 返回时运行已开始（或已排在缓冲区里）；返回之后会话可能因空闲被关闭，结果仍能从 `runResult` 取到。
- 停止开始后到达的调用都得 `unavailable`，不会再打开会话。

## 副作用与数据

- 会话日志与 `home/` 在 `<状态根>/agent/sessions/<会话 id>/`；删除会话不在本 Spec。
- 预览的令牌只在内存里，5 分钟后或服务停止时丢弃。普通预览与审批预览共用 32 MiB 文本预算（每个 UTF-16 码元计两个字节），最多同时保留 128 项。新预览放不下时返回 `result-too-large`，已经签发的令牌在原有效期内可继续读取。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `task-conflict` | `taskId` 对应的会话参数不同，或输入不同 | 换一个 `taskId` |
| `session-incomplete` | 会话只有会话头，打不开（输出 32） | 用原来的参数以同一个 id 再建来补；补不上时告诉用户，文件原样保留 |
| `result-too-large` | 不分页的结果放不进一条消息，或新预览放不进缓存 | 查询改用 `log`、`path` 分页读取。预览较小时可在其它令牌到期后重试 |
| `owned-session` | 会话有归属，不能改写历史或归档（输出 26；planned：声明了的会话能改写历史，输出 39）；也不能换 Profile | 不做；有归属的会话只能往后写，Profile 由归属插件定（输出 40） |
| `invalid-owner` | 建会话时 `owner.id` 不合（输出 23；planned：或没给 `owner` 而带了 `rewritable`，输出 39） | 改正后再建 |
| `session-not-found`、`session-busy`、`log-broken`、`read-only` 等 | 内核与存储的码，见 [`harness/session.md`](../harness/session.md)、[`harness/runtime.md`](../harness/runtime.md) | 按各自的说明 |
| `unavailable`（通道） | 服务正在停止或没激活 | 稍后重试；写操作带同一个 `commandId` 或 `taskId` 重发 |
| `unknown-outcome`（通道） | 写请求发出后断线 | 带同一个 `commandId` 或 `taskId` 重发，得到同一个结果 |

## 边界与兼容

- 公开接口：远程合同 `nbook.agent/sessions` 版本 1、服务键 `agentKey`、会话目录的位置。
- 远程合同的输入输出与内核的类型一一对应（大小一节的投影除外），内核类型改了合同跟着改版本。
- 信任边界：浏览器是用户本人；同进程的插件经 `agentKey` 缺省以自己插件的宿主身份发话，可以明说代替用户，门面不接受自填的插件或会话身份（输出 21）。

## 验收与 Smoke

1. 窗口 A 建会话、发一条消息、在流式输出中途关掉；窗口 B 订阅并用 `log` 补齐，看到完整的回复；断开 B 的连接再连上，`onResync` 后补齐不漏不重。
2. 两个窗口同时首次打开同一个会话、同时发指令：都成功，只打开一次；都退订后 30 秒会话关闭，再来一条指令时重新打开。
3. `startTask` 写请求发出后断线得 `unknown-outcome`，带同一个 `taskId` 重发得到同一个 `{sessionId, runId}`；运行结束后 `runResult` 给出收尾工具的参数。
4. 一个工具结果超过 1 MiB：`log` 与帧里是占位，经 `eventChunk` 读回完整的事件。
5. 停止 `nbook.agent` 时一个运行在跑、一个会话正在打开：两者都按 `interrupted` 关闭，之后的调用得 `unavailable`。
6. 一个插件建有归属的会话并持有：`list` 不列它和它派的子会话，空闲 30 秒后它仍开着；远程的 `rewind`、`archive` 与归属插件自己视图上的 `switchBranch` 都得 `owned-session`、日志不变（远程与归属插件自己视图上的 `changeProfile` 同样；按升版之前的合同连上的远程调用方得 `version-changed`）；插件停止后会话照常空闲关闭；远程 `create` 带 `owner` 得 `invalid-input`。
7. （planned）远程 `changeSettings` 把 `pendingTimeoutMs` 设成 120000，快照里读到它；设成 30000 得 `invalid-input`、设置不变；插件经 `agentKey` 以宿主身份带 `{label: "每周简报", zone: "Europe/London", userAuthored: true}` 与 `pendingTimeoutMs` 发话，日志里的 `by.source.plugin` 是调用方插件、其余字段照写；带换行的 `label` 抛 `TypeError`、日志不变。
8. 状态根里预先放一个只有会话头的 `task-<taskId>` 会话：同参数 `startTask` 补成完整的会话并开始运行，重发得到同一个 `{sessionId, runId}`；换一个 Profile 重发得 `task-conflict`、文件不变。远程打开一个只有会话头的会话：查询与发指令得 `session-incomplete`，订阅以 `provider-error` 失败（事件订阅没有业务失败码），文件字节不变。

Smoke：`packages/neuro-book/src/plugins/agent/` 的插件测试与 `agent.llm.test.ts`。

## 实现合同

- **公开入口**：`nbook/plugins/agent/shared/contracts`（服务键 `agentKey`、`AgentService`、`StartTaskOptions`、`taskSessionId`）、`nbook/plugins/agent/shared/remote`（远程合同 `agentSessionsContract` 与 `LogItem`、`PreviewItem`、`RemoteFrame` 投影）。
- **owner 与依赖方向**：`nbook.agent` 的服务端入口持有句柄表、远程提供方与 `agentKey`；句柄表的实现是 nb-harness 宿主套件的 `SessionTable`（`@notnotype/nb-harness/kit/sessions`），实例与计时口由 `nbook.agent` 给，“等用户”里总要用户答的提问（模式切换请求，输出 19）经它的 `userOnly` 给；会话日志由内核的 JSONL 存储写在 `<状态根>/agent/sessions/`。浏览器经远程合同调用，同进程的插件经 `agentKey`。
- **关键不变量**：
  - 句柄表是会话打开、关闭与引用的唯一所有者：同时到达的打开共用一次，交出的视图不持引用、每次调用时取会话，空闲关闭在同一个同步段里复查（输出 5、6，`agent.test.ts`“会话”，nb-harness 的 `kit/sessions/table.test.ts`）。
  - 停止先关门（服务的每个入口），再停用户 Profile 的打包、等在建的会话登记完，最后按 `interrupted` 关闭（输出 14，`agent.test.ts`“停止时还在建的会话”“停止时运行中的会话”）。
  - 远程结果与帧不超过一条消息：分页的按字节截断并给游标，大事件与大预览分段读，不分页的超限得 `result-too-large`（输出 9，`sessions.test.ts`、`backend/frames.test.ts`）。
  - 每个远程订阅自己的内核订阅与合并缓冲，会话打不开时订阅失败（输出 7、8，`sessions.test.ts`）。
  - 任务的幂等记录就是会话日志：会话 id 由 `taskId` 定，`send` 的 `commandId` 就是 `taskId`（输出 10、11，`tasks.test.ts`）。

## 证据

- 批准依据：w00032 t10 决定 1–8 与实施阶段的决定 9–15（[Task README](../../../.agents/works/w00032-agent-integration/tasks/t10-agent-plugin/README.md)）；t03 决定 4、5，t07 决定 7；开发者 2026-11-01 批准晋升为 `implemented`；缓冲区条目的就绪与留着、放行、继续与停止的两个选项（本 Task 加的条目）依据 [提案：输入缓冲区](../../proposals/agent-input-buffer-states.md)（2026-11-18 接受）与 [w00043 t14](../../../.agents/works/w00043-neurobot/tasks/t14-input-buffer-states/README.md)，逐句核对后晋升（[核对处理](../../../.agents/works/w00043-neurobot/tasks/t14-input-buffer-states/evidences/promotion-check-disposition.md)）。归属、持有、列表、拒绝改写历史、发话一并结算与读会话头（输出 23–28）依据 [提案：NeuroBook 的 bot](../../proposals/neurobot.md)（2026-11-18 接受）与 [w00043 t06](../../../.agents/works/w00043-neurobot/tasks/t06-main-conversation/README.md)，逐句核对后去掉 `planned`（[核对处理](../../../.agents/works/w00043-neurobot/tasks/t06-main-conversation/evidences/promotion-check-disposition.md)）。；输出 21 的来源字段与输出 31 的期限（planned）见 [提案：NeuroBook 的 bot](../../proposals/neurobot.md) 第四节第 6、7 小节、2026-11-30 的决策记录与 [w00043 t10](../../../.agents/works/w00043-neurobot/tasks/t10-schedule/README.md)；只有会话头的会话（输出 32）依据 [w00043 t17](../../../.agents/works/w00043-neurobot/tasks/t17-kernel-review-followups/README.md) 第 6 条的方案，开发者 2026-11-30 选推荐，2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。有归属的会话不换 Profile（输出 26 的相关句、失败表 `owned-session` 一行、验收 6 的括号）与服务端的目录通知（输出 33）依据开发者 2026-12-01 定的“bot 必须绑定一个 Profile”（[w00043 t09](../../../.agents/works/w00043-neurobot/tasks/t09-bot-memory/README.md) 的“决定”），开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。
- 批准依据：输出 23 末句（外部会话的归属）与不承诺第 1 条依据开发者 2026-12-15 的决定（[w00035 Work 决定 7 到 9](../../../.agents/works/w00035-nbook-cli/README.md)、[t01 决定 1 到 6](../../../.agents/works/w00035-nbook-cli/tasks/t01-design/README.md)）与已接受的 [t01 计划](../../../.agents/works/w00035-nbook-cli/tasks/t01-design/plan.md)。
- 批准依据：输出 39（planned）依据[提案：RP 模式一期](../../proposals/rp-mode.md)（开发者 2026-12-20 接受）、[ADR 0075](../../adr/0075-roleplay-game-is-a-line-plus-a-rewritable-session.md)。
- 实现入口：nb-harness 的 [`kit/sessions/table.ts`](../../../packages/nb-harness/src/kit/sessions/table.ts)（句柄表）、[`backend/agent.ts`](../../../packages/neuro-book/src/plugins/agent/backend/agent.ts)（装配、`agentKey`、`startTask`）、[`backend/remote.ts`](../../../packages/neuro-book/src/plugins/agent/backend/remote.ts)、[`backend/frames.ts`](../../../packages/neuro-book/src/plugins/agent/backend/frames.ts)、[`backend/owned-sessions.ts`](../../../packages/neuro-book/src/plugins/agent/backend/owned-sessions.ts)（归属与它的监听）、[`shared/remote.ts`](../../../packages/neuro-book/src/plugins/agent/shared/remote.ts)；外部会话的归属与外部合同：[`backend/external/sessions.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external/sessions.ts)、[`shared/external.ts`](../../../packages/neuro-book/src/plugins/agent/shared/external.ts)
- 合同测试：[`sessions.test.ts`](../../../packages/neuro-book/src/plugins/agent/sessions.test.ts)（真实远程链路、断线重连）、[`tasks.test.ts`](../../../packages/neuro-book/src/plugins/agent/tasks.test.ts)（`startTask` 与 `unknown-outcome` 重发）、[`agent.test.ts`](../../../packages/neuro-book/src/plugins/agent/agent.test.ts)（句柄表与停止）、nb-harness 的 [`kit/sessions/table.test.ts`](../../../packages/nb-harness/src/kit/sessions/table.test.ts)（空闲关闭的时序）、[`backend/frames.test.ts`](../../../packages/neuro-book/src/plugins/agent/backend/frames.test.ts)；输出 36、37：`sessions.test.ts`（“输出 36”与三条“输出 37”），打开回调里先发的提醒另见 nb-harness 的 `kit/sessions/table.test.ts`；输出 15、21、22：`sessions.test.ts`（“缓冲区条目经远程”）、`tasks.test.ts`（“按调用方盖章”）；输出 23–28 与验收 6：`tasks.test.ts`（输出 23）、`sessions.test.ts`（“有归属的会话”，含远程 `header` 与 `settlePending`）、`agent.test.ts`（`hold` 与 `header`）、nb-harness 的 `kit/sessions/table.test.ts`（`hold`、`header`、拒绝改写）；输出 32 与验收 8：`tasks.test.ts`（只有会话头的 task 会话补完、`task-conflict`）、`sessions.test.ts`（只有会话头的会话经远程）；输出 26 的 `changeProfile` 与验收 6 的括号：`sessions.test.ts`（远程与归属插件视图得 `owned-session`、日志不变，旧版合同得 `version-changed`）、nb-harness 的 `kit/sessions/table.test.ts`（`changeProfile` 不进内核、不打开）；输出 33：`agent.test.ts`（目录通知：调用时 `profiles()` 已是新目录、退订、门面作废、监听抛错）；输出 36–38（归属插件读自己会话的索引与变化、让它退役、停下它名下的工作）：`sessions.test.ts`；外部会话不出现在会话列表、`owned-session`（输出 23）：[`external.test.ts`](../../../packages/neuro-book/src/plugins/agent/external.test.ts)
- Smoke：[`agent.llm.test.ts`](../../../packages/neuro-book/src/plugins/agent/agent.llm.test.ts)（`test:llm`，DeepSeek 经远程合同跑一轮）
