# t27 实施计划：状态根数据的统一迁移（初稿）

起草基于 master `87617f897`（2026-12-03）。本稿是推荐方案初稿，要开发者拍板的写成“待定（见问题 N）”，问题清单在 `/tmp/w00043-t27/questions.txt`（定了之后搬进 Task 目录的 `questions.txt`）。没有按 implementation-planning 的“独立设计”另请一个子代理出一版，定稿前由主会话决定要不要补。

## Context

开发者 2026-12-01 定下：兼容旧设计的迁移不写进业务代码，要么直接不兼容，要么统一做迁移脚本；选统一的迁移脚本（[README](README.md)“来源”）。本 Task 设计这套机制，并带上已知要进来的两条迁移：

1. **bot 目录搬出 `user://`**：t09 决定 1（[t09 README](../t09-bot-memory/README.md) 第 27、28 行），v0.15.0 到 v0.19.2 都把 bot 目录放在 `<状态根>/user/bots/`（`git show v0.19.2:packages/neuro-book/src/plugins/bots/backend/plugin.ts` 第 96 行），同一批文件有 `user://bots/…`、`bots://…` 两个地址（`docs/specs/bots/memory.md:25`）。t30（未发布，`d775e428f` 不在任何 tag 里）起容器下还有墓碑 `.removed-<id>/` 与删除标记 `.removed.json`（`docs/specs/bots/bots.md:36-37,203`）。t21 留下的 `avatar-user.*` 目录残留要给出路（`bots.md:24`，t09 计划第 311 行）。
2. **岗位 key `nbook.bots.companion` 换成 `nbook.bots.lyra`**：t31 决定 3（[t31 README](../t31-lyra-profile/README.md)），清单在 [t31 计划](../t31-lyra-profile/plan.md)“已有 bot 与主对话：交 t27 的迁移”一节（7 处数据）。

依据与约束：

- `docs/standards/code/common.md:9`：迁移定义成功、失败、清理与重试的所有权；迁移完整切换消费者并删除旧入口。
- `docs/specs/storage/boundaries.md:56`：改变归属要评估旧记录的迁移与保留。
- `docs/specs/runtime/server-host.md:47`：进程读完启动参数后、写状态根之前先认领状态根；一个状态根同一时间只有一个服务端。
- `docs/specs/harness/session.md:140,194`：会话头 `format` 不认识得 `needs-migration`，处理是“先跑迁移脚本”。不在本 Task 改各存储自己的格式版本（README“不做”）。
- `docs/specs/storage/persistence.md:19,24`：存储本身不做记录格式的迁移函数；旧应用的数据不迁。
- 仓库里已有的参照：官方站的迁移运行器 `packages/nb-site-server/src/db/migrate.ts`（每库一张账本、按 id 记已执行的、发现更新版本留下的 id 照常运行并报出、每条迁移单独提交）；旧应用的 Application State 迁移（`packages/neuro-book-legacy/docs/migrations/README.md`：sentinel、journal、备份、plan/apply/rollback 命令）。本方案取前者的“账本按 id 记”，不取后者的 journal 与回滚命令（理由见“技术选型”）。

工作方式：碰日志与数据格式、跨进程（会话锁、设置文件锁），审查按高风险走（Opus 先审，omp `@review` 后台）。Spec 先写 planned 再实现。

## 技术选型

| 问题 | 选用 | 理由；否决 |
|---|---|---|
| 已跑迁移怎样记 | 状态根里一份账本，按迁移 id 记 | 并行的几个 Work 各加迁移时，按 id 的清单在合并时显出冲突；单个格式版本号会被两边各加一撞号。否决“单个版本号” |
| 迁移的写法 | TypeScript 函数，每条一个文件 | 要改的是目录、JSONC、SQLite 记录、JSONL 日志，不是 SQL；没有现成的通用文件迁移库合用（umzug 之类是给数据库与“up/down”成对写的，本方案不做 down）。否决引库 |
| 设置文件的改写 | 复用 `plugins/settings/shared/layer-text.ts` 的 `editLayerText` 与 `plugins/settings/backend/layer-file.ts` 的 `writeLayerFile` | 保留注释与原文、走设置文件旁的写入锁（`docs/specs/settings/configuration.md:140,204`）；否决自己写 JSON |
| SQLite 记录的改写 | 迁移里直接写 SQL，先核对 `meta.format = 1` | 迁移要钉住它写下时的格式；用 `partition.ts` 的话以后分区格式升版时旧迁移会跟着变。`revision` 按 `partition.ts:140-153` 的同一规则取 `meta.next_revision` |
| 会话日志的改写 | 迁移里逐行处理，只重写要改的行，其余字节不动；会话锁用内核同一把（`session.lock`，`docs/specs/harness/session.md:50`） | 否决经内核打开再改：打开会解析 Profile、写 `profileChanged`，正是要避免的 |
| 回滚 | 不做 down 迁移、不做回滚命令；改写前备份（待定，见问题 3） | 旧应用的 journal 与回滚是一整套，现在的迁移规模用不上；备份让人手能还原 |

## 关键设计

### 迁移放在哪：`packages/neuro-book/src/server/state-migrations/`

- 放在应用包的服务端目录：迁移懂的是本应用的状态根布局与各插件的数据形状，别的宿主用不上。`src/server/` 不属于任何插件，引用插件后端的工具（设置的 `layer-text`、`layer-file`）不违反“跨插件只引 `shared/contracts.ts`”（`src/architecture.test.ts` 第 3 行与 `violationsOf` 里的 `pluginOf` 判断）；按 `isBackend` 归后端，不能引前端。新公开导出 0、新包 0。候选“放进 nb-host 做成通用运行器”只有一个使用者，不做。
- 文件：
  - `runner.ts`：`migrateStateRoot({stateRoot, version, report})`，交回 `{ok: true, applied: string[], notes} | {ok: false, code, detail, migration?}`。
  - `ledger.ts`：账本的读写。
  - `migrations.ts`：有序清单 `STATE_MIGRATIONS: readonly StateMigration[]`。只在末尾追加；发布过的 id 与顺序不改。
  - `0001-bots-out-of-user.ts`、`0002-lyra-profile-key.ts`：每条一个文件，各配一份同名 `.test.ts`。
- 每条迁移的形状：

  ```ts
  interface StateMigration {
      /** `NNNN-<小写短横线名>`，写进账本，发布后不能改。 */
      readonly id: string;
      run(context: MigrationContext): Promise<void>;   // 失败抛 MigrationError(code, detail)
  }
  interface MigrationContext {
      readonly stateRoot: string;
      /** 留下了没处理的数据（读不懂、两边都在）时记一条，迁移照样算完成。 */
      note(event: string, fields: Record<string, unknown>): void;
      /** 原地改写之前把原件存进备份（待定，见问题 3）。 */
      backup(relativePath: string, bytes: Uint8Array): Promise<void>;
  }
  ```

- 迁移要守的规则（写进模块头与 Spec）：
  1. **幂等、可重跑**：任何一步之后被杀，再跑一遍收敛到同一结果；跑完再跑一遍不改一个字节。
  2. **只改等于旧值的地方**：值不是旧值、形状认不出的，不碰。
  3. **读不懂的数据留着、记一条**：业务代码对读不懂的数据已有定义好的行为（`bots.record-unreadable`、`log-corrupt`、`needs-migration`、设置层 `invalid`），迁移不替它修，`note` 记下后照样算完成。只有让这条迁移做不完的情况才失败：读写出错、新旧两处都有真实数据、要改的会话正被别的进程持锁。
  4. **单个文件原子替换**：写同目录临时文件、同步、改名、同步目录。目录搬迁是一次 `rename`。几步的迁移排成每个中间状态都能重跑的顺序（先写新再删旧）。
  5. **钉住旧格式**：不引用以后会变的业务常量与 schema（例如 `BOTS_RECORD`、`COMPANION_PROFILE`），旧值、新值、旧格式在迁移文件里写死。只引用不随业务格式变的底层工具（`layer-text`、`layer-file`、`@notnotype/nb-flock` 或内核的会话锁）。
  6. 不执行插件代码、不联网、不调模型。

### 谁在什么时候跑：认领之后、插件准备之前

- `src/server/process.ts` 的 `runServerProcess`：拿到认领之后（`:138-146`，自己认领或 `nbook start` 交来的），在 `prepareInstalledPlugins`（`:148-155`）之前调 `migrateStateRoot`。产品入口 `server/main.ts`、开发入口 `server/development-main.ts`、`nbook start`（`cli/start.ts:145`）、桌面壳拉起的服务端（`desktop/owned-server.ts` 起的是产品入口）都经这里，不另加入口。
- `src/server/testing/fixture-entry.ts` 同样在认领之后（`:75-80`）、插件准备之前调：e2e 与宿主合同测试走的是它，启动顺序与产品一致，e2e 也能预置旧布局。进程内的 `testing/claimed-server.ts` 不调（单测各自直接调迁移）。
- 为什么在插件准备之前：`prepareInstalledPlugins` 会写状态根（处理待生效变化，`server-host.md:47`），以后某条迁移可能要改 `plugins/` 的登记表；放在它之后就改不了。也因此在建诊断存储之前（诊断存储在 `startServer` 第 1 步建，`server-host.md` 启动序列 1）。
- 诊断：运行器的结果先按现有做法写标准错误的一行 JSON（同 `process.ts` 的 `fatal`、`claimReport`；桌面壳收进 `logs/desktop/server-output.log`，开发服务进 nbdev 的日志）。成功时把“已执行的迁移”和 `note` 交给 `startServer`，诊断存储建好后补记成 `runtime.state-migration.applied`（info）与 `runtime.state-migration.left-data`（warn）。实施时先核对 `startServer` 的选项能不能带这份结果（推断：要加一个选项）。
- 迁移期间认领应答的 `status` 是 `starting`：`nbook start` 照常等（`cli/start.ts:39` 的 60 秒），桌面壳照常显示启动页。迁移期间不接停止通道（通道在 `startServer` 里挂），桌面壳要停就等到 90 秒截止后强制结束（`docs/specs/runtime/desktop-shell.md:128`）；迁移可被杀，所以不为它加协作停止。前两条迁移是几次改名与几个小文件的改写，预计远小于这个截止（推断，S2、S4 量一次实际耗时写进报告）。
- 命令行手动跑：待定（见问题 4），推荐第一版不做。

### 账本：`<状态根>/state-migrations.json`

```json
{"schema": 1, "applied": [{"id": "0001-bots-out-of-user", "at": "2026-12-05T10:00:00.000Z", "version": "0.20.0"}]}
```

- 每做完一条就追加一项并原子替换整个文件（临时文件、同步、改名、同步目录）。迁移做完、账本还没写下时被杀：下次重跑这一条（规则 1 保证安全）。
- 没有账本：v0.19.2 及更早的状态根、全新的状态根都是这样，按清单从头跑；每条迁移看数据决定做不做，全新的状态根上全部什么都不做，然后写下账本。
- 读账本：`schema` 不是 1、读不懂（不是 JSON、形状不对）时不启动，致命诊断 `runtime.state-migration.ledger-unreadable` 带路径。不当作“没有账本”重跑全部：早就跑过的迁移在后来的数据上重跑不保证安全（例如以后某个版本又用到 `user/bots` 这个名字）。
- 账本里有本版本清单里没有的 id（装回了旧版本）：待定（见问题 2），推荐不启动，致命诊断 `runtime.state-migration.newer` 带那些 id 与写下它们的版本。只认得出今后带运行器的版本；v0.19.2 及更早的版本不读账本，装回它们的后果见“不做与风险”。
- 多出来的字段照留：以后的版本可以加字段，本版本读的时候忽略、写的时候原样带上。
- 清单里一条失败：不再往下跑，失败的这条不写进账本，已成功的保留；不启动（待定，见问题 1），致命诊断 `runtime.state-migration.failed` 带 id、码与详情，放下认领、以 1 退出。

### 失败时用户看到什么：`src/desktop/owned-server.ts`、`src/cli/start.ts`

- 桌面壳：现在服务端就绪前退出只说“服务端在就绪前退出”（`owned-server.ts:138`），端口被占另有专门的说明（`:137`）。照端口那条的做法，从服务端输出里认出 `runtime.state-migration.*` 的致命行，弹框写“升级时整理数据没有完成：<原因>”，按钮仍是“重试”“打开日志”“退出”（`shell.ts:531`）。文案实施时按界面文案规范定。
- `nbook start`：`onStartupFailed`（`process.ts` 的 `StartupFailureReport`）之前就已退出，改成迁移失败也经它报，命令行写一句原因与日志位置。
- 开发入口：标准错误那一行已经够，不另做。

### 多进程与别的写者

- 服务端之间：认领保证同一时刻只有一个服务端在这个状态根上，迁移在认领之后、只在这一个进程里跑，不另加锁。
- 不认领状态根的写者：`nbook plugin …` 只写 `plugins/` 且有自己的写入锁；用户可能在外部编辑器里开着 `settings.json`；会话日志有各自的 `session.lock`。规则：迁移碰到的数据若有自己的锁，就取那把锁。`settings.json` 经 `writeLayerFile` 取它的写入锁；会话日志取 `session.lock`，取不到（不该发生：没有别的服务端）时这条迁移失败。
- 项目子进程由服务端在就绪之后才起，迁移时不在。项目目录里的数据（`<项目>/.nbook/`）不在本机制范围内：项目数据要迁时另定（项目随目录移动，应该在打开项目时迁，不在服务端启动时）。

### 开发状态根与测试临时根

- 开发状态根 `packages/neuro-book/.dev-state`：开发入口同样经 `runServerProcess`，合入后第一次重启开发服务就迁。合入前在 Task 记录与交付说明里提醒开发者先备份（`cp -a`，t31 计划“验证”一节同样要求）。`.dev-sample` 之类的样本根同理。
- 还没并进 t27 的旧 worktree 用同一个开发状态根时，会把迁移过的状态根当旧布局用（bot 目录找不到）；这是开发环境里的“装回旧版本”，写进交付说明，不加机制。
- 测试临时根：e2e 经 fixture-entry 跑一遍（全新根上什么都不做，只多一个账本文件）；单测直接对 `createTestTmpRoot` 建的根调迁移。

### 迁移 0001：bot 目录搬出 `user://`（`0001-bots-out-of-user.ts`）

按两处的样子决定（`L` = `<状态根>/user/bots`，`N` = `<状态根>/bots`；“是目录”都按 `lstat`，链接不算目录）：

| `L` | `N` | 做什么 |
|---|---|---|
| 不在 | 任意 | 不搬（全新根或已搬过） |
| 是目录 | 不在 | `rename(L, N)` |
| 是目录 | 空目录 | 删掉空的 `N`，再 `rename(L, N)` |
| 是目录 | 非空，或不是目录 | 失败 `both-present`，两处都不动 |
| 是链接 | 任意 | 失败 `legacy-is-link`（待定，见问题 6） |
| 是普通文件 | 任意 | 不是 bot 数据，不动，`note`；这条算完成 |

- 改名一步完成：`.staging-*`、`.upload-*`、墓碑 `.removed-<id>/`、各 bot 目录里的 `.created.json`、`.removed.json`、用户头像随目录一起过去，名字与字节不变。bot 记录不记目录位置（`bots.md` 草稿输出 20 末段），不改。
- 改名得 `EXDEV`（`<状态根>/user` 链到别的磁盘）、`EPERM`/`EBUSY`（Windows 上有文件被占）等：失败，两处原样。待定（见问题 6），推荐不退回逐个复制。
- 改名之后同一次运行里处理 `avatar-user.*` 目录残留：遍历 `N` 下不以 `.` 开头的子目录，名为 `avatar-user.webp`、`.png`、`.jpg` 而本身是目录的，待定（见问题 5），推荐改名成不是头像位置的名字（例如 `avatar-user-webp.moved/`，实施时对照头像位置的判定选一个不会被认成头像的名字），`note` 一条。这一步看 `N`、不看 `L`，所以改名之后被杀，重跑时照样做完。
- 切换消费者（同一片里做，`common.md:9`）：`bots/backend/plugin.ts:97` 改成 `join(stateRoot, "bots")`；`create.ts:43,121`、`bots.ts:41`、`scheme.ts:2,21`、`avatar.ts:7,28,77,222` 的注释；测试与 e2e 里拼 `user/bots` 的地方（`bots.test.ts:99,414,438,501,1077,1358`、`backend/avatar.test.ts`、`agent/permissions.test.ts:675`、`e2e/bot-settings.e2e.ts:125,588,603`、`e2e/bots-chat.e2e.ts:288`、`e2e/files-explorer.e2e.ts:1442`）。改完 `grep -rn '"user", "bots"\|user/bots' packages/neuro-book/src packages/neuro-book/e2e` 应只剩 0001 自己。
- 业务代码不认旧位置：没跑迁移（不该发生，跑不成就不启动）时 bots 插件在 `N` 下建空容器，记录里的 bot 找不到目录，按现有规则处理，不加代码。

### 迁移 0002：岗位 key 改名（`0002-lyra-profile-key.ts`）

旧值 `nbook.bots.companion`、新值 `nbook.bots.lyra` 在文件里写死。按 t31 的清单，加上一处 t31 没列的（第 1 步）：

1. **Profile 的笔记目录** `<状态根>/agent/profiles/nbook.bots.companion/`（`profile://` 的落点，`docs/specs/agent/resources.md:113`；t31 清单没有它）：新名字不在就改名；两个都在就不动、`note`。
2. **设置** `<状态根>/settings.json`（只有用户层，`agent/shared/settings.ts:111-126`）：一次 `writeLayerFile`，在变换里用 `editLayerText` 改两个键的值：`nbook.agent/profileSettings` 里键 `nbook.bots.companion` 改名（新键已在就不动旧的、`note`），各项 `agents.added`、`agents.removed` 里等于旧值的元素换成新值；`nbook.agent/toolBindings` 的键同样改名。层读不懂（`invalid`）时不动、`note`。
3. **会话日志**：遍历 `<状态根>/agent/sessions/*/`（全部会话，不只 `bot-*`：主对话的 fork 没有归属、带着最后一条 `profileChanged`，t31 计划同节）。每个会话：
   - 先只读：第一行会话头 `profile` 等于旧值，或某行 `type` 为 `profileChanged` 且 `data.profile` 等于旧值，才往下；`format` 不是 1 的会话不动、`note`（那是 `needs-migration`）；中间某行读不懂的会话不动、`note`。
   - 取 `session.lock`（非阻塞），取不到就失败。原件进备份（问题 3）。只重写要改的那几行（解析、改字段、`JSON.stringify`），别的行与末尾没写完的半行按原字节照抄；`batch`、`hash`、`from`、`manifest`、`seq` 不动；大块内容引用不动。写临时文件、同步、改名、同步目录。
   - 再看 `index.json`：`profile` 等于旧值就原子改写。日志与索引分两步，重跑时各自按值判断，所以中间被杀也收敛。
   - 改写后用内核的读日志校验（`nb-harness` 的 `inspect` 或 `validate.ts` 的同一入口，实施时选能不取锁、不打开的那个）确认读得懂，不过就从备份还原并失败。
4. **创建凭据** `<状态根>/bots/<bot id>/.created.json`（不以 `.` 开头的目录；墓碑与 `.staging-*` 里的不读，t31 计划同节）：`record.profile` 等于旧值就原子改写；格式版本不认识的不动、`note`。依赖 0001 已把目录搬到 `N`。
5. **bot 记录** `<状态根>/storage/user.sqlite` 的 `records` 表 `owner = 'nbook.bots' AND key = 'bots'`：先核对 `meta.format` 为 1（不是就不动、`note`）；`version` 为 1、`value` 解析得出且形状对时，把 `bots[].profile` 等于旧值的改成新值，在一个 `BEGIN IMMEDIATE` 事务里写回、`revision` 取 `next_revision` 并递增（同 `partition.ts:140-153`）；读不懂的不动、`note`（业务代码照 `bots.record-unreadable`）。

- 不迁的与理由照 t31 计划同节（`bots-seen`、`bots-pinned` 按 bot id 存；`agent.drafts`、`agent.recent-session` 不存 Profile；墓碑不再读；会话正文与工具结果里的旧 key 是历史）。用户自写 Profile（`<状态根>/user/profiles/`）里写了旧 key 的不扫、不报：常驻助手一直 `hidden`，第三方引用它的几乎没有；记为已知限制。
- **与“有归属的会话不改写历史”**（`docs/specs/agent/sessions.md:90` 输出 26）、“会话头建后不变”（`docs/specs/harness/session.md:159`）：迁移是给同一个岗位改名，不增删事件，只在没有进程持有状态根时做。新 Spec 写明这是这两条的例外，两处各加一句链过来。打开时 Profile 哈希不同，内核写一条 `code-updated`，代价是一次缓存失效（t31 计划同节）。
- 开发状态根 2026-12-03 实查：旧 key 只出现在 `user/bots/lyra/.created.json`、`agent/sessions/bot-lyra/session.jsonl`、`index.json` 与 `storage/user.sqlite`（及其 `-wal`），`agent/profiles/` 下没有 `nbook.bots.companion`（`grep -rlI` 排除 `requests/`、`logs/`）。

### 发版冒烟与上一版样本

- 现有的“上一版升级到本次”冒烟（`.github/workflows/release.yml:466` 的 `upgrade-from-previous`，`desktop/scripts/smoke-update.ts` 的 `--previous`）在本次公开发布之后才跑，只核对作品登记、设置与一章正文（`smoke/app.ts:95-98`）。在它的页面一侧检查之后加三条：账本里有本版本清单的全部 id；`<状态根>/bots/<缺省 bot id>/persona.md` 在、`<状态根>/user/bots` 不在；“Bot”页里缺省 bot 能打开主对话（不是“不能用”的盖层）。前提是上一版第一次启动就建出缺省 bot（推断，S3 先在 v0.19.2 上核对）。
- 发版之前的覆盖：待定（见问题 7），推荐用 v0.19.2 真跑一次产出一份状态根样本，提交成迁移测试的夹具（只含建 bot 与打开主对话产生的数据，不调模型、不带密钥），0001、0002 的测试都从这份真实字节起步，再加手造的边角形状。

## Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/runtime/state-migrations.md`（新建，planned） | 目标与非目标（不做 down、不迁项目数据、不迁旧应用）；术语（迁移、账本）；输入（清单只在末尾追加、id 规则）；输出：何时跑、账本形状与写法、没有账本、账本读不懂、更新版本的 id、失败不启动、诊断码、迁移的六条规则、会话日志改写是 `agent/sessions.md` 输出 26 与 `harness/session.md` 输出 26 的例外；失败表；首批两条迁移各一条输出（含 0001 的状态表）；验收 |
| `docs/specs/README.md` | 注册表加一行 |
| `docs/specs/runtime/server-host.md` | “实例认领”与“启动序列”之间写明认领之后先跑状态迁移，失败的致命诊断与退出码 |
| `docs/specs/runtime/desktop-shell.md` | 启动失败的说明里加迁移失败一种 |
| `docs/specs/bots/bots.md` | 路径改成 `<状态根>/bots/…`（第 37、75、134、137、201、203、214 行等）；第 24 行 `avatar-user.*` 的出路改写；数据一节写明 v0.19.2 及更早的位置由迁移 0001 搬过来 |
| `docs/specs/bots/memory.md` | 删第 25 行 `user://bots` 别名的已知限制与第 181 行相关句；第 37、170 行的路径；“装回 v0.19.2 及更早”的后果写进已知限制 |
| `docs/specs/agent/sessions.md`、`docs/specs/harness/session.md` | 输出 26 各加一句链到新 Spec 的例外 |
| `packages/neuro-book/CHANGELOG.md` | Unreleased：升级后第一次启动会整理数据（bot 目录搬到状态根下的 `bots/`；0002 随 t31 写岗位改名）；之后不要装回 0.19.2 及更早；整理失败时怎样看日志 |
| Task README | 链接本计划，记决定 |

## 切片

1. **S1 运行器与 Spec**：新 Spec 与 `server-host.md`、`desktop-shell.md` 的 planned 改动；`runner.ts`、`ledger.ts`、空的 `migrations.ts`；`process.ts` 与 `fixture-entry.ts` 两处调用；`startServer` 补记诊断；桌面壳与 `nbook start` 的失败说明。测试：`runner.test.ts`（真实临时根，用测试里定义的几条假迁移：没有账本、已跑过的跳过、失败停下且不记、账本读不懂、更新版本的 id、做完没记账时重跑）；起真实子进程（fixture-entry）各一例：账本有未知 id 时以 1 退出、标准错误有那一行、状态根没有被插件写过；`owned-server.test.ts` 加认出迁移失败行的一例。提交一次。自跑（包目录）：`bun test src/server/state-migrations/ src/desktop/owned-server.test.ts`、`bun run typecheck`、`bun test src/architecture.test.ts`。
2. **S2 迁移 0001 与 bots 换位置**：迁移文件与测试；`bots/backend/plugin.ts:97` 与注释、测试、e2e 的路径；`bots.md`、`memory.md` 的 planned 改动。测试：状态表每行一例；改名后、处理头像目录前的中间状态重跑收敛；`avatar-user.png/` 目录的处理；`L` 是链接；跑两遍第二遍不改字节；从预置旧布局的状态根起真实 bots 插件（`bots.test.ts` 的世界），`bots://lyra/persona.md` 读得到、头像路由 200。提交一次。自跑：`bun test src/server/state-migrations/ src/plugins/bots/ src/plugins/agent/permissions.test.ts`、`bun run typecheck`。
3. **S3 上一版样本与升级冒烟**：在 v0.19.2 的临时 worktree 里起一次服务端、等缺省 bot 建好并打开主对话，停下后把状态根整理成夹具（问题 7 定了再做）；0001 的测试改从夹具起步；`smoke-update.ts` 的 `--previous` 加上面三条检查（只能在 Windows 发布流水线里跑，合入前只跑它的单测与类型检查）。
4. **S4 迁移 0002**：在 t27 分支上写、测，与 t31 的 S2 同一批合入（见“合入顺序”）。测试：夹具加一个 fork、一份带注释的 `settings.json`（`profileSettings` 与 `toolBindings` 都有旧键、另一个 Profile 的 `agents.added` 里有旧值）、`agent/profiles/nbook.bots.companion/notes.md`；迁移后起真实 bots 与 agent 插件，主对话 `held`、会话头与最后一条 `profileChanged` 是新值、打开后多一条 `code-updated`；跑第二遍全部文件字节不变；会话被另一个进程持锁时失败；某个会话 `format` 为 2、某行坏掉时不动它、`note`；状态根里再搜旧 key，只剩备份、墓碑、`requests/`、日志与会话正文（测试里的检查，不进产品）。
5. **S5 收口**：CHANGELOG、Spec 逐句核对后晋升、`test:affected --since master`、e2e 清单、开发状态根上跑一次（先备份）。

## 合入顺序（与 t09、t31）

- t09 已合入并随 v0.19.2 发布（`2d1bd25d5` 在 v0.19.2 里），bot 目录照旧在 `user/bots/`；它的 `user://bots` 别名限制由本 Task 的 S2 解除。
- t30 已合入 master、未发布：墓碑随 0001 的整体改名一起搬，不另处理。
- S1–S3 可以先合入 master、随下一个版本发布：0001 与 bots 换位置在同一片里，单独发布不留半个状态。
- 0002 必须与 t31 换 key 的代码一起进 master：单独先进的话，迁移把记录改成新 key、代码却只认旧 key，bot 变不可用；t31 单独先进则反过来（t31 计划“合入顺序”）。做法：S4 在 t27 分支上完成并通过审查后，t31 的 S2 并进同一个分支（或 t31 变基到它上面），两者一次快进进 master。清单里 0002 排在 0001 后面，它改的创建凭据在 `<状态根>/bots/` 下。

## 验收映射

新 Spec 的编号在起草时定；先按内容列：

| 内容 | 覆盖 |
|---|---|
| 认领之后、插件准备之前跑；失败不启动、以 1 退出、放下认领 | S1 的子进程测试 |
| 账本：没有、已跑跳过、读不懂、更新版本的 id、做完没记账时重跑 | `runner.test.ts` |
| 桌面壳与 `nbook start` 的失败说明 | `owned-server.test.ts`、`cli.test.ts` |
| 0001 状态表、中间状态、头像目录、链接与跨盘 | `0001-bots-out-of-user.test.ts` |
| 0001 后 bots 照常 | `bots.test.ts` 新用例；`bot-settings.e2e.ts`、`bots-chat.e2e.ts` 换路径后照过 |
| 0002 七处加笔记目录、读不懂的不动、持锁失败、跑两遍不变 | `0002-lyra-profile-key.test.ts` |
| 0002 后主对话可用、`code-updated` | 同文件的集成用例（真实 bots 与 agent 插件） |
| 上一版升级 | 夹具测试；发布后的 `upgrade-from-previous` 冒烟 |

## 验证

- 单测与集成：各片的命令；收口 `bun run test:affected --since master`。
- 门禁：`bun run typecheck`（包目录）、`bun run docs:check`、`bun run governance:check`。
- e2e（合入前一次，开工前在起点各跑一遍记基线）：`e2e/bot-settings.e2e.ts`、`e2e/bots-chat.e2e.ts`、`e2e/files-explorer.e2e.ts`（第 1442 行的路径）。`files-explorer` 有已知原有失败（245、634，t09 README 第 61 行），按行号对照。实施中只重跑改到的那一个。
- 真实进程：开发状态根先 `cp -a` 备份，起开发服务看迁移的诊断、“Bot”页与主对话；再起一次看账本让它什么都不做。
- 未验证边界：Windows 上文件被占时改名失败、跨盘链接只能靠单测里的错误码映射与发布后的冒烟；macOS 没有发布形态，不测。

## 不做与风险

- 不做：down 迁移与回滚命令；项目目录里的数据迁移；各存储自己的格式版本（会话日志的 `needs-migration`、存储分区的 `format`）；旧应用状态根；扫描用户自写 Profile 里的旧 key；桌面专属设置从用户层迁到本机层（`configuration.md:161` 说本机层实现时要迁，到时作为一条状态迁移加进来，本 Task 不做）。
- 风险：装回 v0.19.2 及更早。这些版本不读账本：0001 之后它们在 `user/bots` 建出空容器，bot 目录找不到（头像 404、人设与记忆空着）；0002 之后它们不认 `nbook.bots.lyra`，bot 不可用。再升级回来，账本说已跑过，旧版本这期间在 `user/bots` 写下的东西不再搬。写进 CHANGELOG 与 Spec 的已知限制，不加机制。
- 风险：迁移失败就不启动，一个状态根上的意外数据会让用户打不开应用（问题 1 的代价）。靠“读不懂的不动、只在做不完时失败”把失败面压到读写出错、两处都有数据、链接与跨盘几种，并在桌面壳给出原因。
- 风险：会话日志改写写坏。靠只改目标行、其余字节照抄、改后用内核的读日志校验、备份（问题 3），审查按高风险。
- 风险：清单在并行 Work 之间撞 id 或乱序。清单只在末尾追加、id 带编号，合并时冲突可见；已发布的 id 与顺序不改，由审查守。
