# t17 计划：只有会话头的日志、损坏会话上的扩展与撤回（第 6、7 条）

## Context

t17 的第 1–5、8 条已合入 master（`3eb42453a`），Spec 字面随后改好（`fb66d68b5`）。剩下两条都是两三轮审查每轮都找出新路径的结构问题，第一段交回了整体方案（[stage1-report.txt](evidences/stage1-report.txt) 末尾两节），开发者 2026-11-30 选“两条都按推荐”：

- 第 6 条：存储端口的 `create` 一次写下会话头与第一批（临时文件加改名），改端口签名；存量只有会话头的日志打开时交 `session-incomplete`、不自动补；fork 同一 `commandId` 而起点不同得 `command-id-conflict`。
- 第 7 条：日志坏了就经一处闸门让所有扩展失效，撤回直接摘下、不等运行退出；坏会话上的预览照跑但不带扩展；撤回不等正在执行的扩展调用返回；坏了之后宿主自动关闭会话另立，不在这里。

依据（都是 planned 条目，已写进 master）：[`harness/session.md`](../../../../../docs/specs/harness/session.md) 输出 1、17 的 planned 句子、29–31，接口一节的 `create`，已知限制，失败表的 `session-incomplete`，验收 7、8；[`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md) 输出 37 的 planned 句子、128–130，时序的 planned 条目，失败表的 `session-busy`，验收 21、22；[`harness/extensions.md`](../../../../../docs/specs/harness/extensions.md) 输出 34 与状态表；[`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 输出 32、验收 8；[`bots/main-conversation.md`](../../../../../docs/specs/bots/main-conversation.md) 输出 9、验收 6。设计输入是 t16 两轮审查对两种改法的全部发现（[第一轮](../t16-kernel-narrow-window-defects/evidences/design-review-omp.txt)、[第二轮](../t16-kernel-narrow-window-defects/evidences/design-review-r2-omp.txt)）与 t17 实现审查第一到三轮关于撤回的发现。

## 技术选型

不引入新依赖：临时文件加改名、目录同步沿用 `kernel/log/files.ts` 的 `writeAtomic`；锁沿用现有的 flock。

## 关键设计

### 1. 存储一次写下会话头与第一批（`kernel/api/storage.ts`、`kernel/log/jsonl-store.ts`、`kernel/api/codes.ts`）

- 端口改为 `create(header, firstBatch, options?: {replaces?: SessionHeader})`。JSONL 实现：建目录 → 日志已在时按下面“已有日志”处理 → 取锁 → 再查一次 → 写 owner → 先写并同步第一批引用的大块内容 → 会话头一行加第一批各行经 `writeAtomic(…, {sync: true})` 写成 `session.jsonl`（临时文件、同步、改名、同步目录）→ 开追加句柄 → 写索引。交回的句柄 `events` 就是第一批，归约状态与打开后一致。
- 改名之后同步目录失败：交 `log-broken`、放锁、文件留着（Spec 记为已知限制）。改名之前的任何失败：交 `storage-failed`，日志不在。今天的 `writeAtomic`（`kernel/log/files.ts`）两种失败抛同一种错误，且只在改名失败时删临时文件、写临时文件失败时留着它：要让改名之后的失败可辨认（单独的错误类型），写失败时也删临时文件（删不掉一起报，同改名失败）。`FilePort` 的测试替身跟着改。
- 已有日志：读一次（复用 `readLog` 的解析，不截尾、不写）。有完整的第一批得 `session-exists`；只有会话头（或第一批没写完）且没带 `replaces` 得 `session-incomplete`，`detail.header` 是已有的会话头；带了 `replaces` 时取锁后再读一次，仍只有会话头且会话头与 `replaces` 逐字段相等才整个替换（同上一次写下），否则按那时的情况得 `session-exists` 或 `session-incomplete`；锁被占得 `session-busy`。
- `open`：解析之后、写 owner、截尾、重建索引之前判断：没有完整的批就放锁、交 `session-incomplete`，文件一个字节都不改。`header(id)` 不变。
- `storageErrors` 加 `session-incomplete`；内存存储就是 JSONL 实现跑在内存文件上，跟着改。

### 2. 内核建会话与 fork（`kernel/session/session.ts`、`kernel/dispatch/core.ts`、`kernel/api/codes.ts`）

- `createSession`：今天是先 `store.create(header)` 拿句柄、再建 `SessionCore`、再写初始批。改成 `SessionCore` 能在还没有句柄时编号第一批（`#stage` 同一条路），第一次写入交给 `store.create(header, events)` 而不是 `append`；`create` 失败按它的码交回（不是 `log-broken`，也不让核心进损坏状态）。写下之后照常归约、推帧、派发建会话那一批的反应，再装上扩展。`Owned` 与 `abandon` 跟着改：拿到句柄之前失败没有要放的锁。
- `createSession` 得 `session-incomplete`：已有会话头除 `createdAt` 外与这次的相同就带 `replaces` 重试一次，否则交回 `session-incomplete`。不比 `initial`（不在会话头里）：补的是调用方这次给的 `initial`，所以只有带原参数重建的调用方才会补（审查第二轮第 3、12 条）。
- `forkSession`：复制批直接作为第一批交给 `store.create`。得 `session-exists` 时用 `store.header(id)` 读目标的会话头（不打开、不取锁）：`origin.session` 与 `origin.entry` 都相同交回成功，否则 `command-id-conflict`；得 `session-incomplete` 时同样比 `origin`，对上带 `replaces` 重试一次，对不上 `command-id-conflict`；得 `session-busy` 交回 `session-busy`。去掉今天“打开目标、按有没有事件判断补不补”的分支（审查第二轮第 1、2、16 条）。会话头不加字段：fork 的 id 由来源与 `commandId` 定，`origin` 已有来源与起点，够判断。
- `commandErrors.fork` 加 `session-busy`。

### 3. 应用一侧（`neuro-book/src/plugins/agent/backend/agent.ts`、`agent/shared/remote.ts`、`bots/backend/main.ts`、`bots/shared/contracts.ts`）

- 远程的打开码由 `storageErrors` 派生（`OPEN_CODES`），加码后自动带上；`fork` 的码表同样跟内核走。要核对的是远程通道在客户端是否按声明的码校验失败值：校验时，旧窗口收到新码会怎样，需不需要升远程合同版本（已有“版本 2 拒绝旧窗口”的先例）。
- `startTask`：`createSession` 得 `session-exists` 时先 `header(id)` 比 Profile、项目、`background`，不同得 `task-conflict`，不打开（审查第二轮第 9、10 条）；得 `session-incomplete`（会话头对不上，内核没补）交 `task-conflict`。会话头对上的只有会话头的会话由内核的 `createSession` 补上，补的路径仍经 agent 的 `createSession`，初始审批设置照常写（第二轮第 12 条）。
- bots `ensureMain`：持有得 `session-incomplete` 时照第 3 步建一次（`agent.create` 带 bot 记录的参数），成功再持有；建的结果仍是 `session-incomplete` 或别的失败，交回那个码，不回到第 2 步（免得循环）。`MAIN_CODES` 加 `session-incomplete`；后台持有照旧把码记进 `failed`。

### 4. 损坏之后的闸门（`kernel/dispatch/core.ts`、`kernel/dispatch/mount.ts`、`kernel/session/preview.ts`、`kernel/run/loop.ts`、`kernel/compaction/compact.ts`、`kernel/api/host.ts`）

- `SessionCore.inactive(id)` 在 `broken` 时对所有扩展（含 Profile 那一项）为真：反应（`reactions.ts`）、拦截链（`chain.ts`）、预览的拦截已经只经它。
- 方案原以为“槽也只经这个闸门”，核对代码不成立：视图拼槽的过滤在 `preview.ts:127`、`loop.ts:315`、`compact.ts:181` 传的是 `core.revoked.has`，失败（`mount` 失败）的扩展的槽今天照拼。不改失败扩展的这一行为，另给核心一个“视图排除”的判断（`broken` 或已撤回），三处改用它。
- `onBroken` 时同步触发全部 `mount` 的信号（`Mounts` 加 `abortAll`）：`ctx.callback` 已按信号挡住，外部写入走已有的 `late-result-dropped` 诊断。
- 预览：`skipped` 的原因加 `"broken"`（公开类型只加不改），坏了时列出全部扩展。Profile 的模板（`system`、`prompt`、`turn`、`commit`、`render`）不经闸门，照用。

### 5. 坏会话上的撤回（`kernel/dispatch/mount.ts`、`kernel/session/session.ts`）

- `Mounts.detach(ids)`：对每个已装上的触发信号、调清理并等待（各自 `MOUNT_TIMEOUT_MS`），从 `#mounted` 拿掉，之后 `unmountAll` 不再调；正在装（`mount` 还没返回）的记进“已摘下”，它返回后立刻调它交回的清理、不登记。关闭会话等在途的 `detach` 做完再 `unmountAll`。
- 入口：`notifyAssemblyChanged` 看到 `core.broken` 时，`removed` 交给 `detach`，完成后放行这次的等待者，`added`、`profile` 不做；`scheduleReassembly` 开头与 `reassembleOnce` 进队列项之后、以及 `reassembleNow` 接到 `LogBrokenError` 时同样转过去（排队期间、做到一半才坏的，审查第三轮第 1 条、第一轮第 15 条）。`onBroken` 自己把 `pendingReassembly` 里攒着的、挂在 `control.onIdle` 上等运行收口的、以及正在做的那次重新装配要摘的扩展交给 `detach`，不等运行退出（第三轮第 6 条：运行等已退役工具的释放、永不退出）。
- `settledWaiters` 在 `detach` 做完后放行；坏会话上 `pendingReassembly` 清空，不再排重新装配。
- 不变量：坏了之后不再开始调用任何扩展代码（已在执行的那一次除外，不等它）；坏会话上的撤回什么时候完成只取决于这个扩展的清理（有时限），不取决于运行循环、队列与 Profile 解析；每个清理函数至多调一次。

## Spec 与文档改动

planned 条目已写进 master（见 Context 的依据）。实现后：去掉 planned 标记、已知限制与输出 17 那一句按“（已删除）”处理；session.md 接口一节的代码块换成新签名；runtime 输出 55 的“没参与的扩展”补上 `broken`；证据一节补实现入口与合同测试；`kernel/api/storage.ts` 的注释与 `packages/nb-harness` 的文档里提到 `create(header)` 的地方一起改。

## 切片

每片单独提交，测试先写、先看它失败。

1. **存储一次写下**（关键设计 1，第 2 节里 `createSession`、`forkSession` 改成交第一批的最小改动，否则类型检查不过）：`kernel/log/store.test.ts`（注入会失败的文件：写临时文件中途、改名之前、改名之后同步目录；只有会话头与第一批写了一半的两份夹具；`replaces` 相等、不等、锁被占）、`kernel/session/session.test.ts`（建会话交回时日志已有建会话的那一批）。测试与夹具里 `create(header)` 的调用点（`log/store.test.ts`、`run/buffer.test.ts`、`session/session.test.ts`、`tests/kernel/synthetic-log.ts`、`tests/kernel/measure-store.ts`）一起改。**高风险：日志格式与跨进程写入**。
2. **补与 fork 的判断**（关键设计 2 余下部分）：`session/session.test.ts`、`run/tree.test.ts`（fork）、`log/store.test.ts`（`replaces`）：同参数重建补完整、会话头不同得 `session-incomplete`；fork 同键同起点交回同一个、起点不同 `command-id-conflict`、目标只有会话头时补、目标被另一个进程持锁得 `session-busy`（真实子进程持锁，沿用 `tests/kernel/fixtures/hold-session.ts`）。**高风险：跨进程**。
3. **应用一侧**（关键设计 3）：`agent/tasks.test.ts`、`agent/sessions.test.ts`、`bots/backend/main.test.ts`、`bots/bots.test.ts`；先核对远程合同对新码的处理，要升版本时在这一片做。
4. **闸门**（关键设计 4）：`extension/extension.test.ts`（反应、拦截、槽、信号）、`session/host.test.ts`（预览）：运行中让一次写入失败，之后的事件不调处理函数与拦截，信号已触发、回调不再调；预览前后请求相同、`skipped` 全是 `broken`；失败扩展的槽照旧拼（回归）。**高风险：内核时序**。
5. **坏会话上的撤回**（关键设计 5）：`session/host.test.ts`（插件宿主的 `revoke`）：空闲时坏、运行中坏（运行停在不退出的工具里）、排着重新装配时坏、重新装配做到一半坏，`revoke` 都在清理跑完后完成；清理只调一次、关闭不再调；`mount` 未返回时撤回不等它、返回后清理立刻被调。**高风险：内核时序与单写者队列**。

第 1、2 片做完、第 4、5 片做完各开一次快速审查（Opus `reviewer` 先审，omp `--model @review` 后台审同一范围）；第 3 片普通审查（Sonnet）。

## 验收映射

| 编号 | 覆盖 |
|---|---|
| session.md 输出 29、已知限制、验收 7 | 切片 1：`store.test.ts` 三个注入点各一例（日志不在且同 id 能再建；改名后同步失败交 `log-broken`、文件可打开）；`session.test.ts` 建会话之后第一次读文件就有建会话的那一批 |
| session.md 输出 30、输出 1 的 planned 句子、接口一节、失败表 `session-incomplete`、验收 8 | 切片 1：`open` 两份夹具得 `session-incomplete`，前后文件字节相同、锁已放（同进程能再开、另一进程能取锁）；切片 2：同参数重建补完整、重开看得到 `sessionCreated`；会话头不同得 `session-incomplete`、文件不变 |
| session.md 输出 31、输出 17 的 planned 删除句、runtime 输出 37 的 planned 句子、runtime 失败表 `session-busy` | 切片 2：fork 四例（同键同起点、同键不同起点、目标只有会话头、目标被子进程持锁）；不再有“打开目标看有没有事件”的路径（变异：恢复旧分支，起点不同那例要失败） |
| agent/sessions.md 输出 32、验收 8 | 切片 3：`tasks.test.ts` 只有会话头的 `task-<id>` 同参数补上并开始运行、重发同一个结果，换 Profile 得 `task-conflict`、文件不变、没有打开过（会话表里没有它）；`sessions.test.ts` 远程订阅、查询、指令都得 `session-incomplete` |
| bots/main-conversation.md 输出 9、验收 6 | 切片 3：后台持有记 `failed{session-incomplete}`；`ensureMain` 补上并 `held`；Profile 不同只建一次（数 `create` 调用）、交 `session-incomplete`、文件不变 |
| runtime.md 输出 128、130、时序的 planned 条目、验收 21；extensions.md 输出 34 | 切片 4 |
| runtime.md 输出 129、验收 22；extensions.md 状态表的两行 | 切片 5 |

## 验证

- 每片：`bun run --cwd packages/nb-harness test` 里受影响的文件、`bun run --cwd packages/nb-harness typecheck`；第 3 片加 `packages/neuro-book` 的 agent、bots 测试与它的 typecheck。
- 合入前：`bun run test:affected --since master`、`bun run docs:check`。e2e 不跑：改动在内核与服务端，没有界面变化。
- 变异检查（先提交再变异，恢复用 `git show HEAD:<文件> > <文件>`）：`create` 改回先写会话头再追加；`open` 判断挪到截尾之后；`replaces` 不比较直接替换；fork 不比 `entry`；fork 忙时交 `log-broken`；bots 不限次数重试；`inactive` 不看 `broken`；视图过滤改回 `revoked.has`；`onBroken` 不触发信号；坏会话上撤回走回重新装配；`detach` 之后 `unmountAll` 不跳过；`mount` 未返回时撤回改成等它。对应测试都要失败。

## 测试分工

全部由实现者写：测试本身定合同（存储的崩溃点、跨进程锁、内核时序），没有 e2e，不拆给子代理。

## 不做与风险

- 不做：坏了之后宿主自动关闭会话（另立）；存量只有会话头的日志的批量扫描或自动修复；fork 的会话头加字段。
- 风险：切片 1 改 `createSession` 的写入路径，建会话那一批的反应（`opening()` 等）挪到 `create` 之后派发。w00043 t22 在改开场（`opening`）相关的行为，两边都碰 `createSession` 附近，先合入的一方要通知另一方变基；本 Task 不改开场的语义。
- 风险：旧的只有会话头的日志可能有 `index.json`，`list` 照列；打开得 `session-incomplete`。由调用方（agent、bots）按码处理，不在列表里过滤。
- 风险：`createSession` 补的是这次调用方给的 `initial`，同会话头不同 `initial` 的调用方也能补；内核不知道原来的 `initial`，Spec 写明“调用方带原来的参数”。
- 风险：远程合同对新码的处理没核对完，可能要升远程合同版本（切片 3 第一步）。

## 待确认

1. 损坏之后闸门是否包括 Profile 自己的处理函数、拦截与槽（`contribute`）。推荐包括：Profile 在拦截链里就是一个扩展，只放过它会留下“坏了之后还在执行扩展代码”的例外；它的模板（系统、提示、`turn`、`commit`、`render`）照用，所以预览仍有完整的提示词骨架。Spec 已按推荐写（runtime 输出 128、extensions 输出 34），不同意时改这两条。
