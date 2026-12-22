# t01 计划：第一片——AI 的一次改动能整个还原

## Context

**要解决的问题**：AI（应用内 Agent、经 MCP 的外部 Agent）改了稿子以后，作者要能把这一次改动整个撤回，而且不丢字：文件开着、编辑器里有没保存的修改、撤回前稿子又被改过，这几种情形都不能把作者的字抹掉。

**谁在等**：没有模型时的新手教学（[w00066 t15](../../../w00066-workbench-redesign/tasks/t15-ide-finish/README.md) 的 nomodel 稿：“改吧”→“改好了”→“撤回”→“撤回了，和原来一样”）；外部 Agent 经 MCP 改稿（`w72-mcp-server` worktree，`agent.external` 已知限制写着“正文等文件的写入目前在应用里不能还原”）。

**依据**：

- 决定原文：[w00032 t13](../../../w00032-agent-integration/tasks/t13-history/README.md) 的“定稿”；其第 14 条被 [文件访问与改动记账](../../../../../docs/proposals/file-access-and-history.md)（accepted，下称“提案”）取代，本计划是提案的第 3 阶段的第一片。
- 合同：[`workspace/resources.md`](../../../../../docs/specs/workspace/resources.md) 的“写入接口”“操作分组”“记账槽”；[`workbench/editor.md`](../../../../../docs/specs/workbench/editor.md) 输出 14–16 与文档协调服务；[`agent/resources.md`](../../../../../docs/specs/agent/resources.md) 输出 10（每次工具调用一组、来源带条目 id）；[`agent/builtin-tools.md`](../../../../../docs/specs/agent/builtin-tools.md) 输出 3；ADR 0040。
- 现状（2026-12-22 核对）：提案第 1 阶段已实现——写入接口、操作分组、记账槽（`plugins/files/shared/ledger.ts`、`backend/ledger-slot.ts`），浏览器保存与暂存提交都在锁里调记账槽；Agent 的 `write`、`edit` 来源是 `{kind: "agent", session, entry}`，一次调用一组（`plugins/agent/backend/resources.ts`）；外部 Agent 的来源同形（`agent.external` 输出 8）。第 2 阶段（监视常驻、对账、shell 推断）没做。`nb-history` 没接进新应用，仍用 libsql、自己读写盘。

**工作方式**：协调者派的任务；计划过独立审查后实现后端与浏览器侧的还原操作（不做界面外观）；都在 `notnotype/w48-history` 分支上，合入要开发者点头；不推送。只用样例作品。

## 决定与现状的出入（核对结果）

| # | 原决定 | 现在 | 本计划怎么办 |
|---|---|---|---|
| 1 | t13 第 2 条：nb-history 加 `plugin` 来源 | 提案“操作者”表与 Files 的 `ChangeSource` 用 `system{plugin}` 表示插件 | 照提案，不加 `plugin` |
| 2 | t13 第 13 条：超过 5 MB 不存快照 | 提案：32 MB 内全量（文本与二进制）；nb-history 缺省 2 MB；记账槽 32 MB 内带字节 | 照提案 32 MB（交开发者追认） |
| 3 | t13 第 14 条：只记 `project://` | 已被 11-02 取代：`user://` 也记 | 本片只接 `project://`；`user://` 随后续片 |
| 4 | t13 第 15 条：nb-history 是已发布的包，改类型要发版 | `private: true`、0.1.0，只有旧应用依赖（旧应用不检查） | 直接改，不发版 |
| 5 | 提案：nb-history 的 `revert`、`restore` 直接写盘的路径去掉 | 还在 | 本片新增“只算内容”的还原；旧的写盘路径随收件箱片删 |
| 6 | 提案：恢复与还原记为 `user`（带 `restore: true`） | Files 给项目实例里插件的写入记 `system{plugin}`，`as` 只认 `nbook.agent` | 不改 Files 合同：History 认出自己发起的写入，在账本里记成“用户还原”（见关键设计） |
| 7 | 提案：文件操作也交记账槽 | 记账槽只收写入与保存；`edit` 拒绝删除、移动 | 本片不需要（AI 工具只有 `write`、`edit`）；撤回“新建”时的删除由 History 自己记账 |
| 8 | t13 第 3 条：收件箱按文件、按接受位点 | nb-history 的收件箱按（用户, 路径）的接受位点；本片按“一次调用/一组”还原 | 收件箱片再统一两种粒度，本片不碰接受位点 |
| 9 | 旧应用账本也在 `.nbook/history.sqlite` | 旧格式无版本号、少列 | 新账本写格式版本；遇到旧格式不接管、写诊断（不在业务代码里迁移，交统一迁移机制；交开发者确认） |

## 技术选型

| 问题 | 选用 | 理由；否决 |
|---|---|---|
| 撤回后又被改过时的合并 | `node-diff3` 4.0.0（MIT，零依赖，带类型，Bun 入口直出 TS） | 撤回就是 `git revert` 的三方合并（基准=AI 改后，我方=现在，对方=AI 改前）；2026-12-22 探针：改了远处的段干净合并，改了同一段或相邻段判冲突。否决 `diff` 的 `applyPatch`（按上下文找位置的补丁，不是三方合并，相邻改动可能错位应用） |
| 账本的 SQLite 驱动 | `bun:sqlite` | 应用已统一用它（storage、nb-memory）；libsql 是原生包，带进应用增加打包负担；提案第 6 项也定了换。nb-history 只在 Bun 下跑 |
| 两个实例同开一本书时的账本写锁 | `@notnotype/nb-flock` 的 `tryLock` | 进程退出即放，不判旧；仓库已有 |
| 行切分 | 自写一行 `split(/(?<=\n)/u)` | 保留每行的换行符（含 CRLF 与末行有无换行），合并结果逐字节拼回 |

## 关键设计

### `packages/nb-history`

1. **驱动**：`db.ts` 换成 `bun:sqlite`，用一个小适配层保留现有 `Sql`（`execute({sql, args}) → {rows}`）与事务的形状，`views.ts`、`prune.ts`、`path-purge.ts` 不改查询；写连接 WAL；`PRAGMA user_version = 1` 作格式版本：库里已有 `operation_log` 而版本不是 1 时 `open` 抛 `HistoryFormatError`（不改旧库）。依赖去掉 `@libsql/client`、加 `node-diff3`。`close()` 里 `PRAGMA wal_checkpoint(TRUNCATE)`（提案“关闭时并回预写日志”）。
2. **操作者与分组**：`OperationActor` 的 `agent` 加可选 `entryId`；条目信封加可选 `group: {id, title, note?}`。`operation_log` 加列 `actor_entry_id`、`group_id`、`group_title`、`group_note`，索引 `(group_id)`、`(actor_session_id, actor_entry_id)`。`rows.ts` 读回时照旧校验非法组合。
3. **记账入口** `record(input)`：`{actor, path, before: {hash, bytes | null} | null, after: {hash, bytes | null}, group?}`。哈希由调用方给（Files 在锁里算的），不再自己读盘；`bytes` 为 null 或超过 `maxSnapshotBytes` 时只记哈希行。前面照旧走 `implicitReconcile(path, before?.hash ?? null)`：账面末态与真实改前不一致时先补一条 `external`（这是“还原前被外部改过”在账面上的样子）。
4. **查询**：`changes(selector)`，`selector` 为 `{groupIds}` 或 `{sessionId, entryIds?}`，交回命中的条目（按 id 升序）与每个分组是否已被撤回（有 `file.revert` 的 `revertedEntryIds` 覆盖了它的全部条目）。
5. **只算内容的撤回** `planRevert(entries, current)`：纯计算，不写盘不写账。`entries` 是要撤回的条目，`current` 是每个路径现在的内容（`Uint8Array | null`）。逐路径从最新一条往前做三方合并：`merge(我方=现在, 基准=该条改后, 对方=该条改前)`。每个路径的结果：
   - `restore`：合并干净，给出新内容（与现在相同时为 `unchanged`）；
   - `delete`：该路径最早的那条是新建（改前不存在），且现在的内容等于它最后的改后；
   - `conflict`：合并有冲突；或新建的文件之后又被改过；或文件现在不在了而改前存在；
   - `unavailable`：需要的快照没存（超上限）或任一版不是 UTF-8 文本而现在的内容不等于改后（二进制只支持“之后没人改过”的整份换回）。
6. **撤回记账** `recordRevert({actor, path, before, after, revertedEntryIds, group?})`：宿主提交成功后调，记一条 `file.revert`（`after` 为 null 表示删除）。

### `packages/neuro-book/src/plugins/history/`（新插件 `nbook.history`）

- `plugin.ts`：描述，位置 `project`、`browser`。加进产品清单 `src/manifest.ts`、项目宿主与浏览器的定义表（照 canon 的登记方式）。
- `shared/contracts.ts`：远程合同 `historyProjectContract`（id `nbook.history/project`，provider `project`，callers `browser`、`server`）：
  - `changes({selector})` → `{groups: [{id, title, note?, source, at, reverted, files: [{path, op: "created" | "edited", restorable}]}]}`；
  - `revert({selector})` → `{status: "reverted" | "nothing" | "blocked", files: [{path, result: "reverted" | "deleted" | "unchanged" | "conflict" | "unavailable" | "failed", code?}]}`。
  `selector` 是 `{session, entries?}` 或 `{groups}`；失败码进码表（`history-unavailable`：本实例没有接管账本）。浏览器服务键 `historyRevertKey` 也在这里定义。
- `backend/plugin.ts`：项目入口，`onStartup`，依赖 `diagnosticsKey`、`currentProjectKey`、`workspaceFilesKey`。激活时在 `<项目>/.nbook/` 下 `tryLock("history.lock")`，拿到才打开 `history.sqlite` 并向 `files.ledger` 贡献记账者（贡献 id `nbook.history`）；拿不到锁或旧格式时不贡献、写一条诊断，远程方法交 `history-unavailable`。停止时关账本、放锁。
- `backend/ledger.ts`：记账者。把 Files 的 `LedgerEntry` 映射成 `record` 的输入：`agent` → `{kind: "agent", sessionId, entryId}`；`user` → `{kind: "user", userId: "local"}`；`system{plugin}` → `{kind: "system", source: plugin ?? "nbook"}`；`external` 原样。**认出自己的还原写入**：撤回提交前登记一条意图（路径、新内容的哈希、被撤回的条目 id、发起者），记账者收到 `source = system{plugin: "nbook.history"}`、路径与哈希都对上的一条时改记 `recordRevert`、操作者为发起者（浏览器发起为 `user`），用后删掉意图。记账者只做一次账本写入，不等别的锁。
- `backend/revert.ts`：撤回编排。
  1. 用 `changes` 找条目；空 → `nothing`。
  2. 对每个路径 `read("project://<路径>")` 取现在的字节与基线（不存在记 null）。
  3. `planRevert`；任一路径 `conflict` 或 `unavailable` → `blocked`，一个字都不写，逐文件交回原因。
  4. 否则在 `files.group({title: "撤回：<原组标题>"})` 里逐个提交：`restore` 用 `write(地址, 新内容, {expect: 读到的基线})`；`delete` 先 `identify` 再核对内容、`delete([{address, expected: 令牌}])`，成功后 `recordRevert`（删除不经记账槽）。
  5. 某个提交得 `conflict`（读完到提交之间又被改了）：这个路径从第 2 步重做，至多 3 次，仍冲突记 `conflict`；已提交的不回滚（与操作分组的语义一致）。
  **不变量**：撤回从不持有 nb-history 的写队列去等 Files 的写入——记账者在 Files 的锁里要用这个队列，持着就是互等到 2 秒超时。
- `web/plugin.ts`、`web/revert.ts`：浏览器入口提供 `historyRevertKey`：`revert(selector)`：
  1. 调 `changes` 得到涉及的地址；
  2. 经 `documentCoordinatorKey`（可选依赖，编辑器不在就跳过）`save` 这些地址里 dirty 的文档，再 `begin` 租约；保存失败或租约 `blocked`（未裁决输入、磁盘冲突、写不出）→ 交回 `blocked`，不调撤回；
  3. 调远程 `revert`，结束后 `lease.end({kind: "done"})`。
  这样编辑器里没保存的字先落盘、成为“现在”的一部分参加合并：不重叠的照样保留，重叠的判冲突不写。开着且不 dirty 的文档由编辑器输出 16 读回撤回后的正文。

## Spec 与文档改动

- 新建 `docs/specs/workspace/history.md`（`status: planned`，capability `workspace.history`）：本片的记账、撤回的选择方式、逐文件结果、全有或全无的预检、三方合并与冲突、新建文件的撤回、两实例与旧格式时不接管、浏览器发起的撤回先结算编辑器文档；登进 `docs/specs/README.md` 的待实现表。收件箱、每轮改动条、Agent 的通知、保留与合并保存留在“非目标”里写明归后续片。
- `workspace/resources.md`：“记账槽”一句补“项目根的贡献者是 `nbook.history`”；不改合同。
- 提案只追加决策记录：本片的出入第 1、2、6 条。
- `packages/nb-history/README.md` 更新 API 与驱动；`CHANGELOG`：nb-history 私有不发版，应用包的 `[Unreleased]` 等界面接上时再写（本片没有用户可见改动）。

## 切片

| 片 | 内容 | 提交边界 | 自跑验证 |
|---|---|---|---|
| 0 | 新 Spec、提案决策记录、Task 记录（主工作区 master） | 文档一个提交 | `bun run governance:check` |
| 1 | nb-history：驱动、格式版本、操作者与分组、`record`、`changes`、`planRevert`、`recordRevert` | 一个提交 | `bun test`（包内）、包的 typecheck |
| 2 | `nbook.history` 项目入口：账本、锁、记账者、远程合同、撤回编排 | 一个提交 | 插件测试、`bun test src/architecture.test.ts`、项目宿主相关测试 |
| 3 | 浏览器入口 `historyRevertKey` 与编辑器结算 | 一个提交 | 插件 dom/窗口测试、typecheck |
| 4 | 端到端：真实浏览器里开着文件、有未保存修改时撤回 | 一个提交 | 新 e2e 文件 |

## 验收映射（`workspace.history` 新 Spec 的验收编号在片 0 定，这里按场景列）

| 场景 | 测试 |
|---|---|
| A1 Agent 一次 `edit` 改两处，撤回后磁盘字节等于改前 | 片 2 插件测试（真实 Files 项目入口、经写入接口按 Agent 来源写） |
| A2 撤回后又撤回：`nothing`，磁盘不变；`changes` 标已撤回 | 片 2 |
| A3 AI 改后用户改了远处的段，撤回保留用户的改动 | 片 1 单测 + 片 2 |
| A4 用户改了同一段或相邻段：`blocked`，所有文件都不动 | 片 1 + 片 2 |
| A5 多文件的一组里一个冲突：一个都不写 | 片 2 |
| A6 AI 新建的文件：撤回即删除；之后被改过：冲突、不删 | 片 2 |
| A7 读完到提交之间被改：重做合并、不覆盖 | 片 2（在记账者里卡住一次提交制造并发写） |
| A8 外部改动夹在 AI 改动与撤回之间（未经 Files）：账面补 `external`，撤回仍按现在的内容合并 | 片 1 + 片 2 |
| A9 第二个实例拿不到锁、旧格式账本：不接管、有诊断、写入照常 | 片 2 |
| A10 记账：来源、条目 id、组与改前改后与实际一致；还原记为用户还原 | 片 1 + 片 2 |
| A11 文件开着且 dirty：先保存再撤回，未保存的字留下；保存不了时 `blocked` | 片 3（真实编辑器协调服务的合同替身）+ 片 4 e2e |
| A12 文件开着不 dirty：撤回后编辑器显示改前正文 | 片 4 e2e |

## 验证

- 每片：上表“自跑验证”；收口 `bun run test:affected`、`bun run typecheck`（重任务用 `scripts/cli/heavy.ts --slots 1`，跑前看负载）。
- 合入前 e2e：只跑片 4 新增的一个文件，加上编辑器的外部修改用例所在文件作回归（开工前在起点跑一遍记基线）。AI 的写入在 e2e 里由场景插件经写入接口以 Agent 来源写入还是走真实会话，片 4 开工时按现有 e2e 场地选（只读核对后写进本计划）。
- 不验：Windows、macOS；32 MB 附近的大文件性能；服务端发起的撤回（Agent 工具、MCP）——它们不经编辑器结算，本片没有入口。

## 不做与风险

- 不做：收件箱与接受（三种接受方式）、每轮改动文件条、`file.openDiff` 的数据源、Agent 收到“被还原”的通知、`history://` 与 `builtin.history` 工具、保留策略的接线与设置、30 秒合并保存、`user://` 记账、监视常驻与对账（提案第 2 阶段）、shell 推断归属、删除 nb-history 旧的写盘方法；界面外观（收件箱另出评审稿）。
- 风险：撤回的那一刻用户还在打字：租约期间编辑器的新保存排队，撤回后那份文档“磁盘已变化”、下一次保存得冲突（字在编辑器里，不丢，但要用户在“重新载入/覆盖”里选）。按编辑器输出 15–16 处理，写进 Spec 的已知限制。
- 风险：同一本书在另一个窗口里也开着且 dirty：只结算本窗口的文档；另一窗口按输出 16 标“磁盘已变化”。
- 风险：相邻段落的修改也判冲突，会比作者预期的保守；冲突时不写、逐文件说明，由后续界面给“仍要撤回（会丢掉之后的修改，旧版在历史里）”之类的选择。
- 风险：项目子进程崩溃于提交后、记账前：账面缺这一条，下次同一路径的 `record` 由 `implicitReconcile` 补成 `external`（撤回仍按现在内容合并，不丢字，只丢归属）。

## 待开发者确认

1. 快照上限照提案 32 MB（t13 写的是 5 MB）。
2. 撤回粒度与冲突策略：按“一次工具调用的分组”或“会话 + 条目”选择；三方合并按行（段），相邻段也算冲突；有任一文件冲突时整组一个字都不写。
3. 旧应用留下的旧格式 `.nbook/history.sqlite`：新应用不接管、写诊断，迁移交统一迁移机制（不在插件里迁）。
4. 还原在账本里记为“用户还原”，靠 History 认出自己的写入，不给 Files 的 `as` 加 `restore`。
