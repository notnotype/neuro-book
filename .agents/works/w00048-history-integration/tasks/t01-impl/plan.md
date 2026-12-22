# t01 计划：第一片——AI 的一次改动能整个还原

第二稿（2026-12-22）：按设计审查（主审查 17 条、拉远看 8 条，报告存档于 `.local/agent/works/w00048/tasks/t01-impl/review-design-1/`）改写；处理结果见文末。

## Context

**要解决的问题**：AI（应用内 Agent、经 MCP 的外部 Agent）改了稿子以后，作者要能把这一轮改动整个撤回，而且不丢字：文件开着、编辑器里有没保存的修改、撤回前稿子又被改过，这几种情形都不能把作者的字抹掉。

**谁在等**：“学一遍”（[w00066 t15](../../../w00066-workbench-redesign/tasks/t15-ide-finish/README.md) 的 nomodel 稿；实现在 `w66-nomodel-impl`，`agent/web/lesson.ts` 已留 `LessonUndoPort`，等本 Work 给“撤回刚才那次改动”）；外部 Agent 经 MCP 改稿（`agent.external` 已知限制写着正文改动不能还原）。

**依据**：[w00032 t13](../../../w00032-agent-integration/tasks/t13-history/README.md) 的“定稿”（第 14 条被取代）；[文件访问与改动记账](../../../../../docs/proposals/file-access-and-history.md)（accepted，下称“提案”），本计划是其第 3 阶段的第一片；ADR 0040；Spec：`workspace/resources.md`（写入接口、操作分组、记账槽）、`workbench/editor.md`（输出 14–16、文档协调服务）、`agent/resources.md` 输出 10、`agent/builtin-tools.md` 输出 3。

**现状**（2026-12-22 核对）：提案第 1 阶段已实现：写入接口、操作分组、记账槽（`plugins/files/shared/ledger.ts`、`backend/ledger-slot.ts`），保存与暂存提交在锁里调记账槽；Agent 写入的来源 `{kind: "agent", session, entry: callId}`，一次工具调用一组。第 2 阶段（监视常驻、对账、首次基线、shell 推断）没做。`nb-history` 没接进新应用，用 libsql、自己读写盘。

**工作方式**：协调者派的任务；计划过独立审查后实现后端与浏览器侧的撤回操作（不做界面外观）；都在 `notnotype/w48-history` 分支，合入要开发者点头，不推送；只用样例作品。

## 决定与现状的出入

| # | 原决定 | 现在 | 本计划 |
|---|---|---|---|
| 1 | t13 第 2 条：nb-history 加 `plugin` 来源 | 提案与 Files 用 `system{plugin}` | 照提案 |
| 2 | t13 第 13 条：超过 5 MB 不存快照 | 提案 32 MB 内全量（含二进制）；nb-history 缺省 2 MB、二进制不存 | 照提案 32 MB（待确认 1） |
| 3 | t13 第 14 条：只记 `project://` | 11-02 已取代：`user://` 也记 | 本片只接 `project://` |
| 4 | t13 第 15 条：nb-history 已发布、改类型要发版 | `private: true`，只有旧应用依赖（不检查） | 直接改 |
| 5 | 提案：nb-history 的 `revert`、`restore` 写盘路径去掉 | 还在 | 本片新增只算内容的撤回；旧写盘方法随收件箱片删 |
| 6 | 提案：还原记为 `user` 带 `restore: true` | Files 记项目实例插件为 `system{plugin}` | 本片改 Files：来源加还原标记（见下） |
| 7 | 提案：文件操作也交记账槽；记账槽源码写“形状在接入 History 时还会改” | 只收写入与保存 | 本片加单个文件的删除；改名、移动、目录删除留到收件箱片之前 |
| 8 | t13 第 3 条：收件箱按文件与接受位点 | 本片按轮撤回 | 收件箱片统一：已撤回的条目不再列为待审 |
| 9 | 提案：账本是新增数据，没有旧格式 | 旧应用账本同在 `.nbook/history.sqlite`，无版本、少列 | nb-history 对自家库做只加列的升级（待确认 3） |
| 10 | 提案：第 2 阶段（可靠观察）先于第 3 阶段 | 第 2 阶段没做 | 先做第 3 阶段的一片：只能撤回记到账上的改动；外部改动只在下一次经接口的写入时由改前内容补记 |
| 11 | `agent/resources.md` 输出 10：来源带“这次调用的条目 id” | 实际是 `callId`，只在同一条回复里唯一 | 改带 `invocation`（跨回复唯一） |

## 技术选型

| 问题 | 选用 | 理由；否决 |
|---|---|---|
| 撤回前又被改过时的合并 | `node-diff3` 4.0.0（MIT、零依赖、带类型、Bun 入口直出 TS） | 撤回即 `git revert` 的三方合并（基准=AI 改后、我方=现在、对方=AI 改前）。探针：改远处的段干净合并，改同段、相邻段、紧邻插入判冲突。否决 `diff` 的 `applyPatch`（按上下文找位置，不是三方合并） |
| 账本的 SQLite 驱动 | `bun:sqlite` | 应用已统一用它；libsql 是原生包；提案第 6 项已定 |
| 快照压缩 | `Bun.zstdCompressSync` | 提案第 2 项；Bun 自带 |
| 两实例同开一本书 | `@notnotype/nb-flock` 的 `tryLock` | 进程退出即放，仓库已有 |
| 行切分与解码 | `split(/(?<=\n)/u)`；`TextDecoder("utf-8", {fatal: true, ignoreBOM: true})` | 保留换行符与 BOM，逐字节拼回 |

## 关键设计

### 撤回的单位与选择

作者眼里的“一次改动”是一轮（一次发送到运行结束，可能含多次 `write`、`edit`）。本片的选择方式：

- `{session, entries}`：会话与本轮工具调用的 `invocation` 列表（对话宿主知道本轮的调用）。外部会话同样按调用（`invocation` 为 `<外部会话>:<callId>`，`external/call.ts`）。
- `{groups}`：操作分组 id（撤回本身也是一组，可以再撤回 = 重做）。
- 不开整个 `{session}` 的撤回（外部会话 id 固定，等于这个客户端的全部改动）；`changes` 可以按 `{session}` 列出，供以后的收件箱。

撤回由内容决定：已被一次仍然生效的撤回覆盖的条目不再参加；撤回组本身被撤回后，原条目重新生效。“已撤回”只作显示，不当门禁。

### Files（`packages/neuro-book/src/plugins/files/`）

1. **分组 id 交给写入方**：`group(info, run: (scoped, group: ChangeGroup) => Promise<T>)`，第二个参数可忽略，旧调用不变（`shared/workspace-files.ts`、`backend/workspace-files.ts`、Agent 的 `SessionCalls.group` 同改）。
2. **还原标记**：`ChangeSource` 的 `user` 加可选 `restore: true`；写方法的 `CallOptions.as` 另收 `{restore: true}`，只认项目实例与服务端的 `nbook.history`（别的调用方 `invalid-input`），来源记为 `{kind: "user", plugin: "nbook.history", restore: true}`；变更事件与记账同一个来源（ADR 0040 决策 2）。经 `projects://` 转发时照旧带 `as`。
3. **记账槽收单个文件的删除**：`LedgerEntry.op` 加 `"deleted"`（`after` 为 null）。`commit.ts` 的删除分支：目标是文件且记账者活跃时，删前在锁里读出内容（32 MB 内带字节），删成功后记账；目录删除、改名、移动本片不记（写进 resources.md 的记账槽一节）。
4. 合同版本：照 `remote` 的版本规则给项目文件合同与浏览器合同升版（实现时按 `nb-runtime/remote` 的规则核对）。

### Agent（`plugins/agent/`）

`ToolCall` 加 `invocation`（`ToolContext` 已有），资源视图的来源 `entry` 改为 `invocation`；三处手写 `{callId, signal}` 的调用改为传上下文或补上 `invocation`（`projects/backend/agent-tools.ts`、`permissions/modes.ts`、SDK 示例 `proofreader`）。SDK 公开面快照随之更新。

### `packages/nb-history`

1. **驱动与格式**：`db.ts` 换 `bun:sqlite`，小适配层保留现有 `Sql` 形状；建表与 `PRAGMA user_version = 1` 在同一事务。版本 0 且已有 `operation_log`（旧应用的库）时只加列升到 1；版本高于 1 时 `open` 抛 `HistoryFormatError`。`close()` 并回预写日志。去掉 `@libsql/client`，加 `node-diff3`。
2. **列**：`operation_log` 加 `actor_entry_id`、`actor_restore`、`group_id`、`group_title`、`group_note`、`ledger_seq`；新表 `revert_link(revert_group_id, reverted_entry_id)`；`file_snapshot` 加 `encoding`（NULL = 原文，`zstd`）。快照 32 MB 内文本与二进制都存（宿主传 `maxSnapshotBytes`），判二进制只用于 diff 显示。
3. **记账** `record({actor, path, op, before, after, group?, seq?})`：哈希由调用方给，不读盘。账面上这个路径**没有任何记录**时不补 `external`（只存改前快照作基准）；有末态且与改前不一致时才先补一条 `external`。`op: "deleted"` 记 `file.delete`。
4. **撤回登记** `linkRevert(revertGroupId, entryIds)`：撤回开始前写下这组要撤哪些条目。
5. **查询** `changes(selector)`：命中条目（按 id 升序）与分组信息，每条带 `reverted`（被一次未被撤回的撤回组覆盖，递归判断）。
6. **只算内容** `planRevert(entries, current)`：纯计算。只用未被撤回的条目，逐路径从最新往前三方合并；规则：
   - 现在的哈希等于该路径最新条目的改后：直接取最早条目的改前字节（不经解码）；
   - 否则逐条 `merge(我方=现在, 基准=改后, 对方=改前)`，任一步有冲突为 `conflict`；
   - 最早条目是新建：合并到新建之后为止，结果与新建条目的改后逐字节相等才 `delete`，否则 `conflict`（用户在 AI 新建的文件里写过字）；
   - 最晚条目是删除：目标为改前内容，现在不存在才 `restore`；
   - 现在不存在而目标存在：`missing`（多半是改名或删了）；现在与目标都不存在：`unchanged`；
   - 快照缺失、需要合并而任一版不是 UTF-8：`unavailable`。

### `nbook.history`（`packages/neuro-book/src/plugins/history/`，新插件）

- `plugin.ts`：位置 `project`、`browser`；登进产品清单、项目宿主与浏览器的定义表。
- `shared/contracts.ts`：远程合同 `nbook.history/project`（provider `project`，callers 只 `browser`）：
  - `changes({selector})` → `{available, groups: [{id, title, source, reverted, entries: [{id, path, op, reverted}]}]}`；
  - `revert({entries: number[]})`（`changes` 交回的条目 id，不再按选择方式展开）→ `{status: "reverted" | "nothing" | "blocked" | "partial", group?: string, files: [{path, result, code?}]}`，`result` 为 `reverted | deleted | unchanged | conflict | missing | unavailable | failed`。`available: false` 与失败码 `history-unavailable`：本实例没接管账本（另一个实例持锁、账本版本过高、打开失败），与“没有改动”分开。
  - 浏览器服务键 `historyRevertKey`。
- `backend/plugin.ts`：项目入口 `onStartup`，依赖诊断、当前项目、写入接口。`.nbook/history.lock` 拿到才打开 `.nbook/history.sqlite`（上限 32 MB）、调一次 `prune()`（缺省保留策略），向 `files.ledger` 贡献记账者。停止时先等在途撤回，再关账本、放锁。
- `backend/ledger.ts`：`LedgerEntry` → `record`：`agent` → `{agent, sessionId, entryId}`；`user` → `{user, userId: "local", restore?}`；`system{plugin}` → `{system, source: plugin}`；`external` 原样。只排一次账本写入，不取别的锁。
- `backend/revert.ts`：`revertEntries(files: WorkspaceFiles, history, ids, actor)`，写入接口由调用方传入（测试可包一层真门面）。一个实例里的撤回排队串行。
  1. 取条目；全部已撤回或为空 → `nothing`。
  2. 每个路径 `read("project://<路径>")`；不存在记 null；`too-large`、`not-a-file` 等读失败记 `failed`。
  3. `planRevert`；任一路径不是 `restore`、`delete`、`unchanged` → `blocked`，一个字都不写。
  4. `files.group({title: "撤回：…"}, (g, group) => …)`：先 `linkRevert(group.id, ids)`，再逐个提交，带 `as: {restore: true}`：`restore` 用 `write(地址, 内容, {expect: 读到的基线 | "absent"})`；`delete` 用 `identify` 取令牌、复核内容后 `delete([{address, expected}])`，看 `items[0]` 的结果。
  5. 提交得 `conflict`：这个路径回到第 2 步，至多 3 次；仍不行或别的失败记下，已提交的不回滚，`status: "partial"`。“全有或全无”只对第 3 步的预检成立。
- `web/plugin.ts`、`web/revert.ts`：`historyRevertKey.revert(selector)`：
  1. `changes` 得到条目与地址；
  2. 有编辑器（`documentCoordinatorKey` 可选依赖）时：`save` 这些地址里 dirty 的文档；`begin` 租约；`affected()` 复查仍有 dirty（save 与 begin 之间又打了字）就 `end` 后重来，至多 3 次，否则 `blocked`；保存失败、租约 `blocked` 同样交 `blocked`，不调撤回；
  3. 远程 `revert({entries})`；`finally` 里 `lease.end({kind: "done"})`（远程失败、断线也放租约）。

## Spec 与文档改动（主工作区 master）

- 新建 `docs/specs/workspace/history.md`（planned，capability `workspace.history`）：记账、撤回的单位与选择、逐文件结果、预检、三方合并与冲突、新建与删除的撤回、重做、不接管的情形、浏览器发起的撤回先结算编辑器；已知限制：只能撤回记到账上的改动（记账超时、崩溃、另一实例、shell 与外部工具的改动）、改名移动后为 `missing`、链接路径打开的文档不经结算、撤回那一刻还在打的字要在“重新载入/覆盖”里选、新建文件撤回时就地改写的窗口；非目标：收件箱、每轮改动条、Agent 通知、时间线、保留设置、合并保存、`user://`。登进 Spec 注册表。
- `workspace/resources.md`：写入来源的还原标记、分组 id 交给写入方、记账槽收单个文件删除、项目根的记账者是 `nbook.history`（planned 标注，实现后晋升）。
- `agent/resources.md` 输出 10：条目 id 改为 `invocation`。
- 提案追加决策记录（出入第 6、7、9、10 条）；`packages/nb-history/README.md` 更新。

## 切片

| 片 | 内容 | 提交 | 自跑验证 |
|---|---|---|---|
| 0 | 新 Spec 与上面的文档改动 | master 一个提交 | `governance:check`、`docs:check` |
| 1 | nb-history | 分支一个提交 | 包内 `bun test`、typecheck |
| 2 | Files（分组 id、还原标记、删除记账）与 Agent 的 `invocation` | 一个提交 | files、agent 受影响测试；SDK 快照 |
| 3 | `nbook.history` 项目入口与撤回编排 | 一个提交 | 插件测试、`architecture.test.ts` |
| 4 | 浏览器入口与编辑器结算 | 一个提交 | 窗口测试、typecheck |
| 5 | e2e（开着、dirty 时撤回） | 一个提交 | 新 e2e 文件 |

## 验收映射（编号在片 0 定）

| 场景 | 测试 |
|---|---|
| A1 Agent 一次 `edit` 改两个文件，按 `{session, entries}` 撤回后字节等于改前；第二次撤回 `nothing` | 片 3：服务端宿主 + 真实项目子进程，测试插件以 `nbook.agent` 身份经 `projects://` 带 `as` 写 |
| A2 撤回组再撤回（重做）后内容回到 AI 版，原条目不再标已撤回 | 片 1 + 片 3 |
| A3 AI 改后用户改了远处的段：撤回保留用户的改动 | 片 1 + 片 3 |
| A4 用户改了同段或相邻段：`blocked`，所有文件不动 | 片 1 + 片 3 |
| A5 多文件一组里一个冲突：一个都不写 | 片 3 |
| A6 AI 新建：撤回即删除；新建后用户写字、AI 再改：冲突不删 | 片 1 + 片 3 |
| A7 读完到提交之间被改：重做合并不覆盖；重试用尽为 `partial` | 片 3：包一层真实门面，在读与写之间插一次写 |
| A8 既有文件第一次记账只有一条；外部改动夹在中间由下一次写入补 `external`，撤回按现在的内容合并 | 片 1 + 片 3 |
| A9 另一实例持锁、版本过高：`available: false`，写入照常；旧版库只加列升级后可用 | 片 1 + 片 3 |
| A10 记账的来源（会话、`invocation`、组、还原标记）与实际一致；变更事件同来源 | 片 2 + 片 3 |
| A11 文件开着且 dirty：先保存再撤回，用户不重叠的字留下；保存不了时 `blocked` 且租约放掉 | 片 4：真实编辑器文档协调服务 + 真实 Files 场地 |
| A12 文件开着不 dirty：撤回后编辑器显示改前正文 | 片 5 e2e |
| A13 二进制（32 MB 内）没被改过时整份换回；BOM、CRLF、末行无换行字节保真 | 片 1 |

变异检查：A1、A4、A6、A7、A11 各改坏一处实现确认对应测试失败。

## 验证

- 每片自跑；收口 `bun run test:affected`、`bun run typecheck`，经 `scripts/cli/heavy.ts --slots 1`，跑前看负载。
- e2e：只跑新增的一个文件，加编辑器外部修改用例所在文件作回归（开工前在起点跑一遍记基线）；AI 的写入走真实会话还是场景插件，片 5 开工时按 e2e 场地选定写回本计划。
- 不验：Windows、macOS；32 MB 附近的性能；服务端发起的撤回（本片没有入口）。

## 不做与风险

- 不做：收件箱与接受、每轮改动条与 `file.openDiff` 数据源、Agent 收到“被还原”的通知、`history://` 与工具、保留设置、30 秒合并保存、`user://` 记账、第 2 阶段、改名与目录操作记账、删 nb-history 旧写盘方法、任何界面外观（收件箱另出评审稿）。
- 风险（写进 Spec 已知限制）：撤回那一刻还在打字的文档要在“重新载入/覆盖”里二选一；另一窗口开着同一文件只按输出 16 标“磁盘已变化”；相邻段的修改也判冲突，比作者预期保守；账本只增不减到收件箱片做合并保存前，用户每次保存都记一条。

## 待开发者确认

1. 快照上限照提案 32 MB（t13 写 5 MB）。
2. 撤回单位是一轮（会话 + 本轮调用）或一组；三方合并按行，相邻段也算冲突；预检有任一文件不能撤回时一个字都不写。
3. 旧应用留下的 `.nbook/history.sqlite`：nb-history 对自家库做只加列的升级后接着用（不是插件里的搬迁）。另一个做法是新账本换文件名、旧库不动，要另写 ADR 部分取代 ADR 0040 第 5 条。
4. Files 合同改动：来源加还原标记、`group` 交出分组 id、记账槽收单个文件删除；Agent 来源的条目 id 改为 `invocation`，SDK 的 `ToolCall` 多一个必填字段（第三方手写 `{callId, signal}` 的要补）。

## 审查处理

主审查：1、2、3、4、5、6、7、8（复查 dirty 重来；远程期间的输入写进已知限制）、10、11、13、14、15、16、17 按建议改；9、12 写进已知限制，不在本片收口。拉远看：1（单位为轮，删整会话撤回）、2（Spec 写明只撤回记到账的改动，`available` 区分没记上）、3（改 Files，交开发者确认）、4（只加列升级，交开发者确认）、5（压缩、编码列、prune 本片做）、6（内容决定，可重做）、7（callers 只 browser）照改。
