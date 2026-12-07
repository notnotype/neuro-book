# t27 实施计划：状态根数据的统一迁移（第 2 稿）

第 2 稿起草基于 master `e8f66a555`（2026-12-07）。第 1 稿基于 `87617f897`；自那以后 `src/server`、`src/desktop`、`src/cli`、`plugins/bots/backend` 没有代码改动（`git log 87617f897..HEAD` 核对），下面的行号按当前文件核过。

本稿按[设计审查的处理表](evidences/design-review-disposition.txt)改成：范围缩到迁移运行器与迁移 0001，账本、退出码、启动序列、夹具等按审查意见重做。末尾“设计审查的处理”逐条写了每条意见落在哪里。事实依据写 文件:行；没有读到证据的推断标明“推断”。

## Context

开发者 2026-12-01 在 t09 的设计里看到“启动时把 bot 目录从 `<状态根>/user/bots/` 改名到 `<状态根>/bots/`”的搬迁代码，定下：兼容旧设计的迁移不写进业务代码，要么直接不兼容，要么统一做迁移脚本；选统一的迁移脚本（[README](README.md)“来源”）。本 Task 做这套机制和它的第一条迁移。

**范围（开发者 2026-12-07 定）**：只做迁移运行器与迁移 0001（bot 目录搬出 `user://`）。第二条迁移（岗位 key 改名）取消：星璃岗位沿用旧 key，见 [t31](../t31-lyra-profile/README.md) 决定 6，t31 不再依赖本 Task（[README](README.md) 决定 3）。

**已定的决定**（[README](README.md) 决定 1、2，[待定问题](questions.txt)全部已答，本稿不再留“待定”）：

| 问题 | 结论 |
|---|---|
| 1 迁移失败时 | 不启动：桌面壳与 `nbook start` 给出说明；修好后重启接着跑 |
| 2 账本里有本版本不认识的迁移 | 拒绝启动 |
| 3 原地改写前备份 | 只备份真正改写的文件与记录旧值，放 `<状态根>/migration-backups/<迁移 id>/`，不自动清理。0001 只改名、没有改写，所以 v1 只在 Spec 写规则，辅助函数留给第一条改写文件的迁移 |
| 4 手动迁移命令 | 第一版不做 `nbook migrate` |
| 5 `avatar-user.*` 目录残留 | 改名成不是头像位置的名字，不删 |
| 6 旧位置是链接或跨磁盘 | 失败并说明怎么修，不退回逐个复制 |
| 7 发布前验证上一版升级 | 用 v0.19.2 真跑一次产出夹具，迁移测试从真实字节起步；发布后的升级冒烟再加检查；流水线双版本作业第一版不做 |

另一条输入（t09 第 2 轮审查 Opus 第 7 条）：t21 让用户在资源管理器里删误建的 `avatar-user.*` 目录，bot 目录搬出 `user://` 后这条路没了，搬迁时给残留一个出路（0001 的头像目录一步）。

依据与约束：

- `docs/standards/code/common.md:9`：迁移定义成功、失败、清理与重试所有权；迁移完整切换消费者并删除旧入口。
- `docs/specs/storage/boundaries.md:56`：改变归属要评估旧记录的迁移与保留。
- `docs/specs/runtime/server-host.md:47`：进程读完启动参数后、写状态根之前先认领；一个状态根同一时间只有一个服务端。
- `docs/specs/runtime/desktop-shell.md` 输出 5：壳不解析服务端标准输出的文字，启动失败时显示退出码与日志目录；`server-host.md` “托管宿主”把退出码列为托管宿主依赖的接口，标准输出与标准错误的内容不是接口。
- `docs/specs/harness/session.md:140,194`、`docs/specs/storage/persistence.md:19`：各存储自己的格式版本（会话日志的 `needs-migration`、分区的 `format`）不在本 Task 改。
- 参照：官方站的迁移运行器 `packages/nb-site-server/src/db/migrate.ts`（账本按 id 记）；旧应用的 Application State 迁移（`packages/neuro-book-legacy/docs/migrations/README.md`：sentinel、journal、备份、plan/apply/rollback 命令）。本方案取前者的“账本按 id 记”，不取后者的 journal 与回滚命令。

工作方式：碰启动顺序、账本格式与退出码合同、跨进程，审查按高风险走（快速审查：Opus 先审，omp `@review` 后台）。Spec 先写 planned 再实现。

## 技术选型

| 问题 | 选用 | 理由；否决 |
|---|---|---|
| 已跑迁移怎样记 | 状态根里一份账本，按迁移 id 记，每条带 `state`（`running` 或 `applied`） | 并行的几个 Work 各加迁移时，按 id 的清单在合并时显出冲突；单个格式版本号会被两边各加一撞号，也表达不了“被更新版本迁到一半”。否决“单个版本号” |
| 迁移的写法 | TypeScript 函数，每条一个文件，清单是显式数组 | 要改的是目录与文件，不是 SQL；通用迁移库（umzug 之类）为数据库与 up/down 成对写，本方案不做 down。否决引库、否决目录扫描（顺序要显式） |
| 账本的写入 | `@notnotype/nb-file-lock` 的 `replaceLocked`（`packages/nb-file-lock/src/index.ts:84`；neuro-book 已依赖它，`package.json:44`） | 现成的“临时文件、同步、改名”与锁；锁在这里是多余的保险（认领已保证只有一个服务端），换来不手写原子替换。否决自己写原子替换。它改名后不同步目录（`:202-224`），持久性只承诺到“进程被杀后重跑收敛”，见“账本” |
| 目录搬迁 | `fs.rename`，一次系统调用 | 同一文件系统内原子；跨盘与链接按已定的决定 6 失败。否决复制再删 |
| Windows 上改名被短暂占用 | 有界退避重试（仅 win32，总计 10 秒） | Defender、搜索索引、资源管理器会短暂打开 bot 目录里的文件；graceful-fs 仍只在 Windows 上对 rename 的 EPERM、EACCES、EBUSY 重试到 60 秒（Opus 查 `node_modules/graceful-fs/polyfills.js:88-105`）。仓库里没有现成的改名重试（`grep EBUSY` 只有 files 插件的错误码映射）。否决引 graceful-fs（只为一处改名）；否决所有平台都重试（Linux 上 EACCES 不是瞬时的，白等 10 秒） |
| 备份 | v1 只写 Spec 规则，不实现辅助函数 | 0001 只改名；没有调用者的函数要配测试与目录约定，第一个用它的迁移出现时多半还要改形状 |
| 夹具 | 用 v0.19.2 真跑产出，按文件白名单取，附生成脚本 | 真实字节能抓到手造夹具想不到的形状；白名单因为状态根里有 `agent/identity.key`、`agent/credentials.db`（Opus 在开发状态根实查） |

## 关键设计

### 迁移放在哪：`packages/neuro-book/src/server/state-migrations/`

- 放在应用包的服务端目录：迁移懂的是本应用的状态根布局，别的宿主用不上；`src/server/` 不属于任何插件。新公开导出 0、新包 0。候选“放进 nb-host 做成通用运行器”只有一个使用者，不做。
- 文件：
  - `runner.ts`：`migrateStateRoot({stateRoot, version, migrations?, report, now?})`，交回 `{ok: true, applied, notes} | {ok: false, reason: "failed" | "newer" | "ledger-unreadable", ...}`；`migrations` 缺省是产品清单，只有测试入口会传别的。
  - `ledger.ts`：账本的读、校验与写。
  - `migrations.ts`：有序清单 `STATE_MIGRATIONS: readonly StateMigration[]`。只在末尾追加；发布过的 id 与顺序不改。
  - `0001-bots-out-of-user.ts` 与同名 `.test.ts`。
  - `exit-codes.ts`：`STATE_MIGRATION_EXIT = {failed: 78, newer: 79}`，零导入，桌面壳只引它（`owned-server.ts:22-23` 已经引服务端模块，不会拖进运行器）。
  - `token.ts`：类型令牌（见下一节）。
- 每条迁移的形状：

  ```ts
  interface StateMigration {
      /** `NNNN-<小写短横线名>`，写进账本，发布后不能改。 */
      readonly id: string;
      run(context: MigrationContext): Promise<void>;   // 失败抛 MigrationError(code, detail)
  }
  interface MigrationContext {
      readonly stateRoot: string;
      /** 留下了没处理的数据（读不懂、做了替代处理）时记一条，迁移照样算完成。 */
      note(event: string, fields: Record<string, unknown>): void;
  }
  ```

- 迁移要守的规则（写进模块头与 Spec；备份一条只写规则）：
  1. **幂等、可重跑**：任何一步之后被杀，再跑一遍收敛到同一结果；跑完再跑一遍不改一个字节。
  2. **只改认得的形状**：值不是预期、形状认不出的，不碰。
  3. **读不懂的数据留着、记一条**：业务代码对读不懂的数据已有定义好的行为，迁移不替它修，`note` 记下后照样算完成。只有让这条迁移做不完的情况才失败：读写出错、新旧两处都有真实数据、旧位置是链接。
  4. **单个文件原子替换、目录搬迁一次 `rename`**；几步的迁移排成每个中间状态都能重跑的顺序（先写新再删旧）。
  5. **钉住旧格式**：旧值、新值、旧路径写死在迁移文件里，不引用以后会变的业务常量。
  6. 不执行插件代码、不联网、不调模型。
  7. **只碰服务端独占的数据**；有外部写者的路径要么取对方的锁，要么不迁（写者清单见“多进程与别的写者”）。
  8. **备份**：原地改写文件的迁移，先把被改写文件的原件（SQLite 记录则记旧值）备份到 `<状态根>/migration-backups/<迁移 id>/`，不自动清理；辅助函数随第一条改写文件的迁移实现，v1 没有。
- 持久性（Spec 写明）：只承诺进程被杀后重跑收敛，不承诺断电后一致。`replaceLocked` 与 `rename` 都不同步所在目录（`nb-file-lock/src/index.ts:202-224`）；为承诺断电要先逐个落点同步目录再写 `applied`，Windows 上还没有对应保证，第一版不做。

### 启动序列：认领、迁移、插件准备抽成一个函数，加类型令牌

现状是两份几乎逐行相同的手抄：`src/server/process.ts:136-155`（认领 `:138-146`、插件准备 `:148-155`）与 `src/server/testing/fixture-entry.ts:75-87`。`nbook start`（`cli/start.ts:112,145`）先自己认领，再把 `claim` 交给 `runServerProcess`；开发入口、桌面壳拉起的入口都经 `runServerProcess`。`startServer` 只有 `process.ts`、`fixture-entry.ts`、进程内测试入口 `testing/claimed-server.ts` 三个调用者（grep 核对）。

- **新函数** `claimMigratePrepare({config, kind, claim?, migrations?})`，放在 `src/server/state-startup.ts`，交回 `{ok: true, claim, migrated, prepared} | {ok: false, exitCode: 1 | 78 | 79}`。`runServerProcess` 与 `fixture-entry.ts` 都调它，之后各自 `startServer`。
- **逐步落点**（认领应答 `status: starting` 在认领一成功就对外可见，`server-host.md:52`；以下“放下”指 `claim.release()`）：

  | 步骤 | 位置 | 失败时 |
  |---|---|---|
  | 1 认领（`claim` 没给时） | 函数里，`try` 之外：还没有可放下的认领 | `reportClaimFailure` 写致命诊断，交回 `exitCode: 1`（同现状） |
  | 2 迁移 | `try` 之内：认领已对外可见（`starting`），别的进程可能正看着 | 写致命诊断与日志，放下认领，交回 `78` 或 `79`；运行器自己抛出意外异常时也放下认领再重新抛 |
  | 3 插件准备 | 同一个 `try` | 抛错：放下认领再重新抛（`process.ts:152` 现状；`ompProcess.cleanup()` 仍由 `process.ts` 的出口做，`fixture-entry.ts` 本来就没有） |
  | 4 交回 | 函数之外 | `startServer` 同步段里的装配失败由它自己放下认领（`server-host.md` “装配失败时同样放下”）；`startOrExit` 与 `server.stopped` 的退出逻辑不变 |

- **诊断走现成的缓冲通路**：`prepareInstalledPlugins` 已经把诊断存储建立之前的记录先缓冲，`startServer` 在 `src/server/start.ts:201` 调 `prepared.connectDiagnostics(record)` 一并交出（`src/plugin-platform/backend/startup.ts:79-83,90-100`）。新函数把迁移的结果包进同形状的 `connectDiagnostics`：先交 `runtime.state-migration.applied`（info，每条已执行的迁移一项）与 `runtime.state-migration.left-data`（warn，每条 `note` 一项），再交插件准备的缓冲。`startServer` 不加新选项。
- **类型令牌**：`MigratedStateRoot`（`token.ts`，带 `unique symbol` 品牌与 `stateRoot`）只由 `migrateStateRoot` 成功时造出。`StartServerOptions` 加必填的 `migrated: MigratedStateRoot`，`startServer` 入口核对 `migrated.stateRoot === config.stateRoot`（同 `claim` 必须就是 `config.stateRoot` 的做法，`start.ts:51-54`）。新增宿主入口忘记迁移时编译不过。
- 进程内测试入口 `testing/claimed-server.ts` 不跑迁移（单测各自直接调迁移）：它用 `src/server/testing/` 里的 `freshMigrated(stateRoot)` 造令牌，表示“这是全新的临时根”。令牌的铸造函数只许运行器与 `testing/` 引用，照 `src/architecture.test.ts` 的现有写法加一条检查（产品代码本来就不许引 `testing/`）。
- 测试入口怎样换清单：`fixture-entry.ts` 是测试专用入口（已经读 `NBOOK_TEST_PLUGINS`），再读 `NBOOK_TEST_MIGRATIONS`（一个模块路径，导出 `migrations`）传给新函数，用来在子进程测试里放“睡眠”“失败”的假迁移。产品入口不读它，产品代码里没有测试分支。
- 为什么在插件准备之前：`prepareInstalledPlugins` 会写状态根（处理待生效变化，`server-host.md:47`），以后某条迁移可能要改 `plugins/` 的登记表。也因此在建诊断存储之前，所以失败时没有诊断存储，记录只在标准错误一行与日志文件（见下）。

### 账本：`<状态根>/state-migrations.json`

```json
{"schema": 1, "writtenBy": "<PRODUCT_VERSION>", "migrations": [{"id": "0001-bots-out-of-user", "state": "applied", "version": "<PRODUCT_VERSION>", "at": "2026-12-05T10:00:00.000Z"}]}
```

账本是不同版本之间读的合同，第一个发布的运行器怎么读它以后改不了（旧版本已在用户机器上），所以第一版就定对：

- **写入顺序**：每条迁移的第一次改动之前，先原子写入这一项并令 `state` 为 `running`；`run` 成功后再原子改成 `applied`。清单里某条失败：不再往下跑，失败的这条保持 `running`，已 `applied` 的保留。
- **读取规则**（Spec 逐条写，`runner.test.ts` 逐条配用例）：
  1. 文件不存在：空账本，按清单从头跑；全新状态根上每条迁移看数据决定做不做、全是空操作，然后照样写账本。v0.19.2 及更早的状态根也是没有账本。
  2. 不是 JSON、根不是对象、`schema` 不是正整数：`ledger-unreadable`。不当作“没有账本”重跑全部：早就跑过的迁移在后来的数据上重跑不保证安全。
  3. `schema` 大于本版本认得的 1：`newer`，带 `writtenBy`。**`schema` 与 `writtenBy` 这两个顶层字段的形状永远不变**，其余字段只有 `schema: 1` 时才解释；这样以后加 `schema: 2` 时，带本运行器的旧版本报的是“被更新版本整理过”，不是“读不懂”。
  4. `schema` 为 1 但 `migrations` 形状不对（不是数组、项缺 `id` 或 `state` 不是 `running`、`applied`）：`ledger-unreadable`。
  5. 账本里有本版本清单里没有的 id（不论 `running` 还是 `applied`）：`newer`，带那些 id 与各自的 `version`。不认识的 `running` 也拒绝：它说明更新的版本迁到一半，数据是半迁移的形状。
  6. 本版本清单里的 id：`applied` 跳过；`running` 照常重跑（规则 1 保证安全）。
- 多出来的字段照留：以后的版本可以在 `schema: 1` 里加字段，本版本读的时候忽略、写的时候原样带上。
- v0.19.2 及更早版本不读账本，管不了拒绝降级；后果与办法见“已知限制”。

### 失败时用户看到什么

- **致命诊断**（诊断存储还没建，同 `process.ts` 的 `fatal`，写标准错误一行 JSON）：
  - `runtime.state-migration.failed`：带 `migration`（id）、`code`、`detail`、`ledger` 路径、`log` 路径；
  - `runtime.state-migration.newer`：带不认识的 id 与它们的 `version`，或更高的 `schema` 与 `writtenBy`；
  - `runtime.state-migration.ledger-unreadable`：带路径与读不懂的原因，不自动改账本。
- **日志文件** `<状态根>/logs/state-migrations.log`：追加写的 JSON 行，记每条迁移的开始、完成、`note` 与失败；先于账本写，所以 `note` 不会因为“账本写完、诊断没出就被杀”而丢。桌面壳“打开日志目录”打开的就是 `<状态根>/logs`（`shell.ts:671`）。诊断导出器只回收自己命名的文件（`nb-host/src/server/diagnostics/log-writer.ts:40-42` 的 `isOwnedLogFile`，`jsonl-exporter.ts:150` 用它），不碰它。桌面壳本来就把服务端的标准错误收进 `logs/desktop/server-output.log`（`owned-server.ts:85,94-95`，会轮转），所以日志文件的用处是不随轮转丢失、命令行与开发服务也有一份。
- **专用退出码**（写进 `server-host.md` 的退出码表与“托管宿主”依赖的接口一句）：

  | 结果 | 退出码 |
  |---|---|
  | 状态根数据整理没有完成（迁移失败、账本读不懂） | 78 |
  | 状态根已被更新版本整理过（账本里有本版本不认识的迁移，或 `schema` 更高） | 79 |

  与现有的 0、1、75（租约失效）、76（看门狗）不冲突（`server-host.md:86-93`；`nb-host` 的类型 `ExitCode = 0 | 1` 管的是启动之后的停止结算，迁移失败发生在 `startServer` 之前，不经它）。78 沿用 BSD sysexits 的 `EX_CONFIG`（推断：sysexits 的取值来自记忆，没有在仓库里核对），79 在 sysexits 之外；两者在本仓库的 `src`、`nb-host`、`nb-runtime` 里没有被占用（grep 核对）。75 与 76 目前只写在 Spec 里、服务端还没有实现发出它们（`nb-host/src/server/start.ts:37` 的 `ExitCode = 0 | 1`），所以 78、79 会是服务端第一批真正发出的非 0、1 退出码，桌面壳此前没有按具体退出码分支过；开发监督进程只看“就绪前退出”，不看退出码（`dev/supervisor.ts:82-96`），不受影响。
  - 79 是对处理表“建议 78”的补充：两种情形用户要做的事不同（78 修好后点“重试”，79 重试没用、要装回更高的版本），桌面壳只能凭退出码分辨，分开成本是一个常量。
- **桌面壳**：`desktop-shell.md` 输出 5 禁止解析服务端输出的文字，退出码不在禁止之列。现在 `owned-server.ts:131-138` 在服务端自己退出后，先看是不是被别人抢先认领（`:133-135`），再用 `busyPorts` 在服务端退出后自己监听来判端口占用（`:136`，函数注释“不读服务端输出的文字”），否则写“服务端在就绪前退出”。在抢先认领的检查之后、端口探测之前加：`outcome.exitCode` 是 78 或 79 时直接交回专门的说明，不再探测端口。`shell.ts:532` 已把详情拼成“退出码 N：<说明>”，三个按钮“重试”“打开日志”“退出”不变。建议文案（实施时按界面文案规范定）：
  - 78：“升级后第一次启动要整理已有的数据，这一步没有完成。原因记在日志目录的 state-migrations.log 里；处理后点‘重试’会接着整理。”
  - 79：“这份数据已经被更新版本的 NeuroBook 整理过，当前版本读不了。请装回不低于那个版本的 NeuroBook；版本号记在日志目录的 state-migrations.log 里。”
- **`nbook start`**：在本进程里直接调 `runServerProcess`（`cli/start.ts:145`），迁移与启动是同一个进程，不需要读文字：新函数失败时调 `options.onStartupFailed`，报告 `causes: [{source: "state-migration", reason: <码>, message: <详情>}]`；`cli/start.ts:154-158` 的处理函数见 `source` 为 `state-migration` 时用“数据整理没有完成：…”开头。结果对象仍是码 `startup-failed`（`cli.md:108`），进程退出码是 78 或 79（`cli.md:60` 的“以服务端的退出码结束”加两个码）。
- **开发入口**：标准错误那一行加上监督进程的“后端启动失败”提示已经够，不另做。

### 迁移期间的停止与信号（Spec 写这几句）

- 迁移在 `startServer` 之前，此时进程上没有停止通道与信号监听：`omp-process.ts` 已摘掉 OMP 装的 SIGINT、SIGTERM、SIGHUP 处理，宿主自己的在 `startServer` 里才挂（`server-host.md` 启动序列 1）。
- 壳写进标准输入的 `stop`、或标准输入结束，留在管道缓冲里，`startServer` 挂上停止通道后立即读到：迁移做完、账本写好、照常启动后马上有序停止，不会等到壳的 90 秒强杀截止（`desktop-shell.md` 输出 19）（推断，从管道语义与代码读出；S1 的子进程测试证实）。
- Ctrl-C、SIGTERM、SIGHUP 在迁移期间是信号的缺省动作：进程立即结束。迁移幂等，下次启动重跑收敛，所以不加协作停止。
- 迁移期间认领应答是 `starting`：`nbook start` 去等已有实例的上限是 60 秒（`cli/start.ts:39`），桌面壳照常显示启动页。0001 只是一次改名加一次目录遍历，预计远小于这些上限（推断，S2 在含 t30 墓碑的夹具上量一次写进报告）。

### 多进程与别的写者

- 服务端之间：认领保证同一时刻只有一个服务端在这个状态根上，迁移在认领之后、只在这一个进程里跑，不另加锁。
- 不认领状态根的写者（规则 7 据此判断）：`nbook plugin …` 只写 `plugins/` 且有自己的写入锁；`nbook skill` 写 `user/skills` 与 `agent/skills/locks`（`cli/skill.ts:53,58`）；桌面壳在服务端认领之前就写 `logs/desktop/*`（`owned-server.ts:85`）并持有 `desktop` 套接字；用户在外部编辑器里改文件。0001 只碰 `user/bots` 与 `bots`，与它们都不相交。
- 项目子进程由服务端在就绪之后才起，迁移时不在。项目目录里的数据不在本机制范围内：项目随目录移动，要迁时应在打开项目时迁，不在服务端启动时。
- 已知缺陷，不属于本 Task：`nb-host` 的认领在 `<根>/server.sock` 路径超过 100 字节时按进程环境选地址（`nb-host/src/server/claim.ts:136-142`），两个环境不同的进程可能同时认领同一个状态根。这是认领的既有缺陷，迁移之前插件、会话、SQLite 同样暴露；迁移依赖认领的独占，记入 README 的“下一步”，另开 nb-host 的 Task。

### 开发状态根与测试临时根

- 开发状态根缺省是包内 `packages/neuro-book/.dev-state`，每个 worktree 各一份（`dev/config.ts:7,38`）；开发入口同样经 `runServerProcess`，合入后第一次重启开发服务就迁。后端文件变化会让开发监督进程自动重启后端（`dev/run.ts:88-89`、`supervisor.ts`），所以备份要**先停监督进程与后端、再离线复制**整个状态根（`cp -a`），不能等“手动重启之前”。写进 Task 记录与交付说明。
- “还没并进 t27 的旧 worktree 用同一个开发状态根”只在显式传同一个 `NBOOK_STATE_ROOT` 时才发生，缺省每个 worktree 各一份。显式共用的旧 worktree 会把迁移过的状态根当旧布局用（bot 目录找不到），这是开发环境里的“装回旧版本”，写进交付说明，不加机制。`.dev-sample/xingxia/` 是作品目录，不是状态根。
- 测试临时根：e2e 经 `fixture-entry.ts` 跑一遍（全新根上 0001 是空操作，只多一个账本文件与日志目录里几行开始与完成的记录）；单测直接对 `createTestTmpRoot` 建的根调迁移。实施时 grep 断言“状态根顶层只有某些文件”的测试（本稿起草时 grep 没有发现：`layer-owner.test.ts` 等断言的是各自的临时目录，不是经 `fixture-entry.ts` 起的状态根）。

### 迁移 0001：bot 目录搬出 `user://`（`0001-bots-out-of-user.ts`）

背景：v0.15.0 到 v0.19.2 都把 bot 目录放在 `<状态根>/user/bots/`（`git show v0.19.2:packages/neuro-book/src/plugins/bots/backend/plugin.ts` 第 96–97 行；当前 `plugin.ts:97` 同样），同一批文件有 `user://bots/…`、`bots://…` 两个地址（`docs/specs/bots/memory.md:25`）。t30（已合入 master，未发布）起容器下还有 `.staging-*`、`.upload-*`、墓碑 `.removed-<id>/` 与删除标记 `.removed.json`（`docs/specs/bots/bots.md:36-37,203`）。

记 `U = <状态根>/user`、`L = U/bots`、`N = <状态根>/bots`。“是目录”都按 `lstat`，链接不算目录。判定顺序：

1. `L` 不存在（`ENOENT` 或 `ENOTDIR`）：`N` 也不存在则什么都不做（全新根）；`N` 存在且不是真实目录（链接、普通文件、悬空链接）则失败 `target-not-directory`：不能把它当成“已搬完”记账，否则 bot 被登记而文件打不开（头像、挂载入口拒绝链接容器，`avatar.ts:77-91`）。`N` 是真实目录则往下做第 6 步。
2. `L` 存在时先看 `U` 是不是链接：`realpath(U)` 与 `join(realpath(状态根), "user")` 不同即 `U` 是链接或 junction，失败 `legacy-is-link`，两处不动，说明写“把 user 目录里的 bots 挪成状态根下的真实目录 bots 后再启动”。只看 `lstat(L)` 会漏掉同盘的 `U` 链接：`rename` 会成功，把用户特意放到别处（例如同步盘）的 bot 目录悄悄搬走（用 Bun 在 Linux 上实测：`user` 是同盘符号链接时 `lstat(user/bots).isDirectory()` 为真、`realpath(user)` 与期望值不同、`rename` 成功）。
3. `L` 是链接：失败 `legacy-is-link`（同说明）。
4. `L` 是普通文件：不是 bot 数据，不动，`note`；这条算完成。
5. `L` 是目录：
   - `N` 不存在：`rename(L, N)`；
   - `N` 是空目录：直接 `rename(L, N)`，不先删 `N`（POSIX 的 `rename` 目录对空目录是原子替换，Linux 上用 Bun 实测可行）。Windows 上目录改名不能替换已存在的目录，改名会失败，按下面的失败处理报 `rename-failed`，说明写“状态根下有一个空的 bots 目录，删掉它再启动”（推断：来自 `MoveFileEx` 的文档，Windows 上没有实测；窄场景从简，不为它做“先删空目标再改名”的恢复机制，那样改名失败时会留下目录已被删掉的第三种状态）；
   - `N` 是别的（非空目录、文件、链接）：失败 `both-present`，两处都不动。
6. 头像残留：`N` 是目录时，遍历其下不以 `.` 开头的子目录，名为 `avatar-user.webp`、`avatar-user.png`、`avatar-user.jpg` 而本身是目录的，改名成 `avatar-user-<扩展名>.moved`（名字不会被头像判定认成头像位置：`avatar.ts:31,115` 只认 `avatar-user.<扩展名>` 与 `avatar.<扩展名>`）；目标名被占用时依次试 `-2` 到 `-9`，仍占用就不动、`note`。每改一个 `note` 一条，带原路径与新路径。这一步看 `N`、不看 `L`，所以第 5 步改名之后被杀，重跑时照样做完。

- 改名一步完成：`.staging-*`、`.upload-*`、墓碑 `.removed-<id>/`、各 bot 目录里的 `.created.json`、`.removed.json`、用户头像随目录一起过去，名字与字节不变。bot 记录不记目录位置（`bots.md` 输出 20 末段），不改。t30 的启动收拾 `recoverBots`（`create.ts:175` 起）只看容器下的内容，容器路径换了不影响。
- **改名失败的处理**：`EXDEV`（`U` 链到别的磁盘）、`EPERM`、`EACCES`、`EBUSY` 等：两处原样。win32 上对 `EPERM`、`EACCES`、`EBUSY` 做有界退避重试（总计 10 秒），仍失败报 `rename-failed`，说明写“请关掉正在打开 bot 文件的程序后重试”；别的平台与别的错误码不重试，直接报。`EXDEV` 报 `rename-cross-device`，说明同 `legacy-is-link`：不退回逐个复制（决定 6）。改名函数与睡眠作为参数注入，单测用注入的 `rename` 模拟。
- 切换消费者（同一片里做，`common.md:9`）：`bots/backend/plugin.ts:97` 改成 `join(stateRoot, "bots")`；`create.ts:43,121`、`bots.ts:41`、`scheme.ts:2,21`、`avatar.ts:7,28,77,222` 的注释；测试与 e2e 里拼 `user/bots` 的地方（`bots.test.ts:99,414,438,501,1077,1358`、`backend/avatar.test.ts`、`agent/permissions.test.ts:675`、`e2e/bot-settings.e2e.ts:125,588,603`、`e2e/bots-chat.e2e.ts:288`、`e2e/files-explorer.e2e.ts:1442`）。改完 `grep -rn '"user", "bots"\|user/bots' packages/neuro-book/src packages/neuro-book/e2e` 应只剩 0001 自己。
- 业务代码不认旧位置：没跑迁移（不该发生，跑不成就不启动）时 bots 插件在 `N` 下建空容器，记录里的 bot 找不到目录，按现有规则处理，不加代码。

### 发版冒烟与上一版夹具

- **夹具（S3）**：生成脚本放 `packages/neuro-book/scripts/state-fixtures/make.ts`（新脚本入口加进该包的 tsconfig 清单），取一个检出（版本标签或提交）在临时 worktree 里起真实服务端，等缺省 bot 建好，停下，把状态根按**文件白名单**复制进 `packages/neuro-book/src/server/state-migrations/fixtures/<来源>/`：只收 `user/bots/**`（缺省 bot 的 `.created.json`、`persona.md`、`avatar.webp`，开发状态根上共约 16 KB，`ls` 核对）。`agent/identity.key`、`agent/credentials.db`、`agent/requests/`、`logs/`、`storage/user.sqlite` 一律不收；提交前 grep `sk-`、`identity`、`credentials`。0001 的集成用例只需要 bot 目录：缺省 bot 由预设建出，目录在记录不在时由创建凭据补记录（`create.ts:8-9`），所以不放 SQLite（推断，S3 的测试证实）。夹具附 `README.md`：来源版本、生成命令、哪些字节是真跑产出的、哪些是手加的。
  - 两份夹具：`v0.19.2/`（发布版真跑，含缺省 bot）与 `pre-t27-master/`（t30 之后、t27 之前的 master 提交真跑，用 `remove` 删一个 bot 得到墓碑与删除标记；v0.19.2 没有删除，t30 未发布，这份不是发布版，README 写明提交号）。
  - 夹具必须含**旧版独有**的数据，迁移后核对它们原样在新位置，不能用新版现场产生的东西通过：生成脚本在服务端停下后往缺省 bot 目录写一份带唯一标记的 `persona.md` 改动与 `memory/` 下的记忆文件，另造一个 `avatar-user.png/` 目录残留（手加部分，README 标明）；测试断言迁移后 `bots/<id>/` 下这些文件逐字节与夹具相同、`user/bots` 不在、残留目录已改名、墓碑没有被复活成 bot。
- **子进程冒烟**：`scripts/smoke-server.ts`（`bun run smoke:server`，打包产物里起真实进程）加一个场景 S11：状态根里放上面的夹具，起一次，迁移通过、账本里 0001 是 `applied`、bot 目录在新位置，停止后再起一次，第二次什么都不改；另放一个 `user/bots` 与非空 `bots` 并存的根，以 78 退出、写出 `runtime.state-migration.failed`、认领已放下；再放一个账本里有未知 id 的根，以 79 退出。这是产品入口与打包产物上的退出码证据（Opus 的“真实托管进程分别验”要求）。
- **发布后的升级冒烟**（`.github/workflows/release.yml:466` 的 `upgrade-from-previous`、`desktop/scripts/smoke-update.ts --previous`；本次公开发布之后才跑，只核对作品登记、设置与一章正文，`desktop/scripts/smoke/app.ts:84-97`）加三处：
  1. 上一版装好、启动并 `closeApp` 之后（`smoke-update.ts` 里 `readBaseline` 之前）：若 `<状态根>/user/bots` 在，往缺省 bot 目录的 `memory/` 写一个带随机标记的文件，记下内容；若 `user/bots` 不在而 `bots` 在，说明上一版已含 0001，只记一笔“只验数据保留”，不把它算作跨过 0001 的证据（`PREVIOUS` 是流水线动态选的，`release.yml:71-79`）。
  2. 换上本次之后、第一次启动页面显示“已更新到”后（`firstCheck` 之后、`closeApp` 之前）：账本里有本版本清单的全部 id 且都是 `applied`；`<状态根>/user/bots` 不在；`bots/<缺省 bot id>/persona.md` 在；那个标记文件在新位置且字节相同。
  3. “Bot”页里缺省 bot 能打开主对话（不是“不能用”的盖层）。
  前提是上一版第一次启动就建出缺省 bot（推断，S3 先在 v0.19.2 上核对：开发状态根上 `user/bots/lyra` 就是首次启动建出的）。
- 这个冒烟用缺省状态根 `%LOCALAPPDATA%\NeuroBook`，只备份还原 `projects.json` 与 `settings.json`（`smoke-update.ts:166-167,259`）：新增的迁移会改 bot 目录与账本，而这些不还原。它设计上只在发布流水线的一次性 runner 上跑，本机跑会动缺省状态根里的数据，写进脚本头注释与已知限制，不加隔离机制。

## Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/runtime/state-migrations.md`（新建，planned） | 目标与非目标（不做 down、不迁项目数据、不迁旧应用、不做 `nbook migrate`）；术语（迁移、账本）；输入（清单只在末尾追加、id 规则）；输出：何时跑（认领之后、插件准备之前、启动序列一个函数）、账本形状与写入顺序、读取规则六条、`schema` 与 `writtenBy` 永不变的两个顶层字段、失败不启动、三个致命诊断码、日志文件、退出码 78 与 79、迁移的八条规则（含备份规则与持久性只承诺被杀后可续跑）、迁移期间的停止与信号、不认领状态根的写者清单；失败表；0001 一条输出（含判定顺序）；验收 |
| `docs/specs/README.md` | 注册表加一行 |
| `docs/specs/runtime/server-host.md` | “实例认领”与“启动序列”之间写明认领之后先跑状态迁移；退出码表加 78、79（认领已放下）；“托管宿主”依赖的退出码接口一句；迁移期间收到的停止（留在管道里，迁移完成后照常停）与信号（缺省动作）；“兼容”里退出码 0、1、75、76 的句子补 78、79 |
| `docs/specs/runtime/desktop-shell.md` | 输出 5：就绪前退出时退出码是 78、79 的另给专门说明（仍不解析输出文字）；失败表“自有服务端启动失败”一行补迁移失败；输出 19 不变 |
| `docs/specs/runtime/cli.md` | 第 60 行退出码一句补 78、79；失败码表 `startup-failed` 一行补 `causes` 里 `source` 为 `state-migration` 时退出 78 或 79 |
| `docs/specs/bots/bots.md` | 路径改成 `<状态根>/bots/…`（`grep user/bots` 的各行，第 37、75、134、137、201、203、214、271 行等）；第 24 行 `avatar-user.*` 的出路改写（改名成 `avatar-user-<扩展名>.moved`，界面里删不掉，见已知限制）；数据一节写明 v0.19.2 及更早的位置由迁移 0001 搬过来 |
| `docs/specs/bots/memory.md` | 删第 25 行 `user://bots` 别名的已知限制与第 181 行相关句；第 37、170 行的路径；已知限制：搬迁后仍按 `user://bots/…` 记下的引用会失效（见下“已知限制”） |
| `packages/neuro-book/CHANGELOG.md` | Unreleased：升级后第一次启动会整理数据（bot 目录搬到状态根下的 `bots/`）；要装回 0.19.2 及更早须先停全部 NeuroBook、用升级前复制的整个状态根替换，没有这份副本不保证能装回；整理失败时怎样看日志（桌面版“打开日志目录”里的 `state-migrations.log`）；`user://bots/…` 的旧引用失效 |
| Task README | 链接本计划，记决定与进展 |

## 切片

三片，收口不单列切片。每片自跑命令都在包目录 `packages/neuro-book` 下。

1. **S1 运行器、启动序列、退出码与桌面壳文案**
   - 新 Spec 与 `server-host.md`、`desktop-shell.md`、`cli.md` 的 planned 改动。
   - `runner.ts`、`ledger.ts`、`token.ts`、`exit-codes.ts`、空的 `migrations.ts`；`state-startup.ts`（新函数）；`process.ts` 与 `fixture-entry.ts` 改调它；`StartServerOptions.migrated`；`testing/claimed-server.ts` 的 `freshMigrated`（`startServer(` 在 `src` 的测试文件里没有直接调用点，grep 核对；调用者只有 `process.ts`、`fixture-entry.ts`、`claimed-server.ts`）；架构测试里令牌铸造点一条；`owned-server.ts` 的 78、79 说明；`cli/start.ts` 的 `onStartupFailed`；`logs/state-migrations.log`。
   - 测试：
     - `runner.test.ts`（真实临时根，测试里定义的假迁移）：没有账本、全新根写账本、先 `running` 再 `applied`（假迁移里读账本断言）、失败停下且保持 `running`、`running` 的本版 id 重跑、`applied` 跳过、账本读不懂的几种形状（非 JSON、根不是数组或对象、`schema` 缺失、`migrations` 形状错）、`schema` 为 2 得 `newer` 且带 `writtenBy`、未知 id（`applied` 与 `running` 各一）得 `newer`、多余字段保留。
     - `state-startup.test.ts`（同进程）：顺序是认领、迁移、插件准备；迁移失败时认领已放下（`queryNeuroBook` 查不到）、`plugins/` 没被写；诊断先缓冲、`connectDiagnostics` 时交出；`startServer` 在 `migrated.stateRoot` 与配置不同时抛错。
     - 真实子进程（`fixture-entry.ts` 加 `NBOOK_TEST_MIGRATIONS` 假清单）：账本有未知 id 以 79 退出、标准错误有 `runtime.state-migration.newer` 那一行、状态根的 `plugins/` 没被写、认领已放下；假迁移失败以 78 退出；睡眠中的假迁移期间写 `stop` 以及关闭标准输入各一例，断言迁移做完、账本是 `applied`、进程以 0 退出且没有进入就绪后的服务；SIGTERM 在迁移期间终止进程、账本留 `running`，再起一次收敛。
     - `owned-server.test.ts`：脚本化服务端以 78、以 79 退出各一例，详情是专门说明，且端口被占着时也不去报端口（不探测）。
     - `cli.test.ts`：`nbook start` 在账本有未知 id 的状态根上，结果对象 `startup-failed`、`causes[0].source` 为 `state-migration`，进程退出 79。
   - 提交一次。自跑：`bun test src/server/state-migrations/ src/server/state-startup.test.ts src/server/server.test.ts src/desktop/owned-server.test.ts src/cli/cli.test.ts`、`bun test src/architecture.test.ts`、`bun run typecheck`、`bun run docs:check`、`bun run governance:check`。
2. **S2 迁移 0001 与 bots 换位置**
   - 迁移文件与测试；`bots/backend/plugin.ts:97` 与注释、测试、e2e 的路径；`bots.md`、`memory.md` 的 planned 改动；清单加上 0001。
   - 测试（0001 先用手造的临时布局，S3 换夹具）：判定顺序每一步一例（`L` 不在且 `N` 不在、`N` 是链接或普通文件、`U` 是同盘符号链接、`L` 是链接、`L` 是普通文件、`N` 不在、`N` 是空目录、`N` 非空）；win32 的 `EBUSY`、`EPERM` 重试用注入的 `rename` 模拟（前几次抛、之后成功；一直抛到 10 秒失败；非 win32 不重试）；`EXDEV` 报 `rename-cross-device`；改名后、处理头像目录前被杀（先手工改名再跑）重跑收敛；`avatar-user.png/` 目录改名与目标名被占用；跑两遍第二遍不改一个字节；失败时两处的存在性、内容、权限都与跑之前相同（不只比错误码）；从预置旧布局的状态根起真实 bots 插件（`bots.test.ts` 的世界），`bots://lyra/persona.md` 读得到、头像路由 200。
   - 提交一次。自跑：`bun test src/server/state-migrations/ src/plugins/bots/ src/plugins/agent/permissions.test.ts`、`bun run typecheck`。
3. **S3 上一版夹具与冒烟**
   - 生成脚本与两份夹具（问题 7 已定）；0001 的测试加从夹具起步的用例（旧版独有数据逐字节相同、墓碑没被复活、残留目录改名）；`smoke-server.ts` 的 S11；`smoke-update.ts` 的 `--previous` 加上面三处（只能在 Windows 发布流水线里跑，合入前只跑它的单测与类型检查，`desktop/scripts/smoke/facts.test.ts` 如需加纯函数的判定就在那里加）。
   - 自跑：`bun test src/server/state-migrations/`、`bun run smoke:server`（先构建，见 `package.json` 的脚本）、`bun run typecheck`。

**收口**（不是切片）：CHANGELOG、Spec 逐句核对后晋升、`test:affected --since master`、合入前的 e2e 清单、开发状态根上跑一次（先停监督进程与后端、离线备份）。变异检查在提交之后做：去掉“先记 `running`”、去掉未知 id 拒绝、去掉 realpath 判定、去掉 `EBUSY` 重试、令牌核对 `stateRoot` 那行，各应至少一个用例失败。

## 合入顺序（与 t09、t30、t31）

- **t09**（bot 记忆）已合入 master 并随 v0.19.2 发布（`2d1bd25d5` 在 v0.19.2 里，`git tag --contains` 核对）。它的业务代码只认 `user/bots`，`user://bots` 别名的限制由本 Task 的 S2 解除。
- **t30**（设置里新建与删除 bot）已合入 master、未发布（`d775e428f` 是 master 的祖先、不在任何标签里）。墓碑、`.staging-*`、`.upload-*` 随 0001 的整体改名一起搬，不另处理。
- t09、t30 的业务代码都已在 master，所以不存在“业务后合”的次序约束：S2 把迁移与消费者切换放在同一个提交里，单独发布不留半个状态。独立设计提到的“迁移先合则来源不在即空操作无害、业务后合”套到 0001 上不安全：0001 的业务改动就是 `plugin.ts:97` 换路径，它在 S2 里；若拆成两个提交、迁移先合，启动时迁移把 `user/bots` 搬到 `bots/`，插件却还在旧位置建空容器，bot 目录就找不到了。所以迁移与换路径不能拆开先后合，必须同一个提交（S2 的提交边界）。其它还在飞的分支若引用 `user/bots` 路径，合入后按 S2 的 grep 清单变基。
- S1 单独先合入也无害：清单为空，只多一个账本文件与日志。发布时的顺序没有约束；已发布的带运行器的版本遇到后来的账本里有 `0001`，会按“未知 id”拒绝启动，这正是想要的。
- **t31**（星璃岗位）不再依赖本 Task、不换 key、不迁移，与本 Task 互不阻塞；两边都改 `docs/specs/bots/bots.md`，路径与预设文字撞到时合并时处理。

## 验收映射

新 Spec 的编号在起草时定；先按内容列：

| 内容 | 覆盖 |
|---|---|
| 认领之后、插件准备之前跑；失败不启动、放下认领、以 78 或 79 退出；令牌 | `state-startup.test.ts`；子进程用例；`smoke-server.ts` S11 |
| 账本：没有、已跑跳过、先 `running`、`running` 重跑、读不懂、`schema` 更高、未知 id、多余字段 | `runner.test.ts` |
| 退出码 78、79 与桌面壳说明、不解析输出 | `owned-server.test.ts`；`smoke-server.ts` S11 |
| `nbook start` 的失败说明与退出码 | `cli.test.ts` |
| 迁移期间的停止（stop、标准输入结束、SIGTERM） | 子进程用例 |
| 0001 判定顺序、Windows 重试、跨盘、头像目录、两处不动、跑两遍不变 | `0001-bots-out-of-user.test.ts` |
| 0001 后 bots 照常 | `bots.test.ts` 新用例；`bot-settings.e2e.ts`、`bots-chat.e2e.ts` 换路径后照过 |
| 旧版独有数据在新位置原样、墓碑不复活 | 夹具测试 |
| 上一版升级 | 夹具测试；发布后的 `upgrade-from-previous` 冒烟 |

## 验证

- 单测与集成：各片的命令；收口 `bun run test:affected --since master`（提交之后不加 `--since` 会选不到文件）。
- 门禁：`bun run typecheck`（包目录）、`bun run docs:check`、`bun run governance:check`。
- e2e（合入前清单写成文件 `evidences/e2e-premerge-list.txt`，写明每个文件为什么在清单里；只跑这一次，开工前在起点各跑一遍记基线，基线结果写进同一份证据）：`e2e/bot-settings.e2e.ts`、`e2e/bots-chat.e2e.ts`、`e2e/files-explorer.e2e.ts`（第 1442 行的路径）共 3 个文件，不到 8 个，不需要 `NB_E2E_WIDE`。每个 e2e 服务端都经 `fixture-entry.ts` 新增的迁移一步，只在全新根上多写账本与几行日志；若起点基线之外出现整批启动失败，先看是不是这一步。`files-explorer` 有已知原有失败（245、634，t09 README），按行号对照。实施中只重跑改到的那一个。
- 负载：e2e 与 `smoke:server` 要构建三份产物、占内存，跑前 `cat /proc/loadavg` 与看有无别的会话的 omp 审查在跑；负载高时失败先单独重跑，并在同一提交的无改动 worktree 上对照，不凭重跑一次过了下结论。S1 的子进程用例与 `smoke:server` 不和 e2e 同时跑。
- 真实进程：开发状态根先停监督进程与后端、离线 `cp -a` 备份，起开发服务看迁移的诊断与日志、“Bot”页与主对话；再起一次看账本让它什么都不做。
- 规模：新增约 8 个源文件、5 个测试文件、1 份新 Spec 与 6 处 Spec 改动、2 份夹具；改动面最大的是启动序列函数与退出码（`process.ts`、`fixture-entry.ts`、`start.ts` 的选项、桌面壳与命令行）。
- 未验证边界：Windows 上文件被占时改名失败与重试、跨盘链接只能靠单测里的错误码映射与注入的 `rename`；Windows 上替换空目录是否失败（推断）；macOS 旧根升级（发布产物里已有 macOS 版，现有 macOS 冒烟是空根启动，失败只告警）没有验收；升级冒烟里不制造文件占用与跨卷。

## 不做与已知限制

- 不做：down 迁移与回滚命令；`nbook migrate` 命令（问题 4）；备份辅助函数（规则写进 Spec，等第一条改写文件的迁移）；项目目录里的数据迁移；各存储自己的格式版本（会话日志的 `needs-migration`、存储分区的 `format`）；旧应用状态根；桌面专属设置从用户层迁到本机层（`docs/specs/settings/configuration.md` 输出 22 说本机层实现时要迁，到时作为一条状态迁移加进来）；协作式的迁移中止；断电后的一致性；跨盘或链接的逐个复制。
- 风险：迁移失败就不启动，一个状态根上的意外数据会让用户打不开应用（问题 1 的代价）。靠“读不懂的不动、只在做不完时失败”把失败面压到读写出错、两处都有数据、链接与跨盘几种，并在桌面壳给出原因与“重试”。
- 风险：清单在并行 Work 之间撞 id 或乱序。清单只在末尾追加、id 带编号，合并时冲突可见；已发布的 id 与顺序不改，由审查守。
- **已知限制**（成立但按“窄场景从简”接受，写进 Spec 或 CHANGELOG，不加机制）：
  - v0.19.2 及更早版本不读账本，管不了拒绝降级：0001 之后它们在 `user/bots` 建出空容器，bot 目录找不到（头像 404、人设与记忆空着），再升级回来账本说已迁过，旧版本期间在 `user/bots` 写下的东西不再搬。要装回，先停全部 NeuroBook，用升级前复制的整个状态根替换；没有这份副本不保证能装回。不指导用户删账本或拼接部分备份（omp 第 19 条）。
  - 搬迁后仍按 `user://bots/…` 记下的引用会静默失效：资源管理器的展开记录、用户写的 `user://bots/**` 权限规则、编辑器里开着的标签（`bots://` 的写授权照常）。开发状态根上这类记录 0 条（Opus 实查），影响窄。
  - bot 目录里的绝对符号链接搬迁后可能失效（目录项与字节不变，不等于链接仍可用）；不扫、不修。
  - 头像残留目录改名成 `avatar-user-<扩展名>.moved` 后，浏览器里仍删不掉（`scheme.ts:34,50-52` 只允许改 `persona.md` 与 `memory/`）；诊断（`note`）给出实际落点，用户在系统的文件管理器里处理，不为清残留放宽 `bots://` 授权。
  - 升级冒烟只在发布流水线的一次性 Windows runner 上跑；本机跑会改缺省状态根里的 bot 目录与账本，不还原。
  - 备份规则只在 Spec，v1 没有辅助函数，也没有 `migration-backups/` 目录。

## 设计审查的处理

审查三份：Opus（[报告](evidences/design-review-opus.txt)，15 条，第 2 至 6 条只针对已取消的第二条迁移）、omp `@review`（[报告](evidences/design-review-omp.txt)，27 条）、独立设计（[报告](evidences/design-independent-sonnet.txt)，只拿到目标）；总的取舍见[处理表](evidences/design-review-disposition.txt)。下表每条写落在本稿哪里。

| 来源与条目 | 处理 | 落点 |
|---|---|---|
| Opus 1（桌面壳读输出文字违反输出 5；`nbook start` 更正后不受影响） | 成立，改 | “失败时用户看到什么”：专用退出码、桌面壳按退出码给文案、`nbook start` 走 `onStartupFailed`；`server-host.md`、`desktop-shell.md`、`cli.md` 的 Spec 改动 |
| omp 17（桌面壳从 stderr 认失败码） | 成立，改（同 Opus 1） | 同上 |
| Opus 7、omp 2、独立设计（账本先记进行中、不认识的 id 拒绝、`schema` 更高与读不懂分开报） | 成立，改 | “账本”：写入顺序、读取规则六条、`schema` 与 `writtenBy` 永不变；`runner.test.ts` |
| Opus 8、omp 13（Windows 改名瞬时失败重试；`user` 是同盘链接；源不在时目标是链接） | 成立，改 | 0001 判定顺序第 1、2 步与改名失败的处理 |
| omp 12（空目标先删后搬失败时两处不能保持原样） | 成立，改（从简） | 0001 第 5 步：不先删空目标，POSIX 直接改名、Windows 失败就报失败；测试比较两处存在性、内容与权限 |
| Opus 9、独立设计（认领、迁移、插件准备两处手抄；类型令牌） | 成立，改 | “启动序列”：一个函数、逐步落点表、`MigratedStateRoot` 令牌 |
| omp 6、Opus 11（迁移期间收到停止；Ctrl-C） | 成立，改（不加协作停止） | “迁移期间的停止与信号”写进 Spec；S1 子进程用例 |
| Opus 14、omp 25（夹具有私钥与凭据库；旧版夹具覆盖） | 成立，改 | “发版冒烟与上一版夹具”：文件白名单、grep 检查、两份夹具、生成脚本与来源说明 |
| omp 23（冒烟可被新版现场产生的数据蒙混） | 成立，改 | 夹具里的旧版独有数据逐字节核对；升级冒烟先写标记再核对，上一版已含 0001 时不算证据 |
| Opus 15（迁移结果进诊断存储复用缓冲通路） | 成立，改 | “启动序列”：包进同形状的 `connectDiagnostics`，`startServer` 不加选项；失败启动时只有标准错误与日志文件 |
| Opus 12（不认领状态根的写者清单不全；开发状态根共用） | 成立，改 | “多进程与别的写者”加 `nbook skill` 与桌面壳；规则 7；“开发状态根”改成“显式共用同一状态根的旧 worktree” |
| omp 9（持久性） | 成立，改 | “迁移要守的规则”后的持久性段：只承诺被杀后重跑收敛，不承诺断电；Spec 写明 |
| Opus 10、独立设计（备份无使用者） | 接受取舍 | 规则 8、决定表问题 3：规则写进 Spec，v1 不实现辅助函数 |
| omp 19、独立设计（v0.19.2 及更早不读账本；备份不是可降级的快照） | 接受取舍 | “已知限制”第 1 条与 CHANGELOG：降级靠升级前的完整状态根副本 |
| Opus 13（`user://bots/…` 旧引用失效） | 接受取舍 | “已知限制”第 2 条；`memory.md` 的 Spec 改动 |
| omp 14（目录整体改名断开绝对链接）；其中 Profile 笔记目录的部分作废 | 接受取舍 | “已知限制”第 3 条 |
| omp 27（头像残留改名后界面里删不掉） | 接受取舍 | “已知限制”第 4 条；`note` 给落点 |
| omp 24、26（升级冒烟不隔离默认状态根；macOS 与 Windows 占用不覆盖） | 接受取舍，标未验证 | “发版冒烟”末段、“已知限制”第 5 条、“验证”的未验证边界 |
| omp 20（开发状态根要先停监督进程再离线备份） | 接受取舍，写进迁移说明 | “开发状态根与测试临时根”第一条；“验证”真实进程一条 |
| omp 1（nb-host 长路径时两个服务端可能同时认领） | 不属于 t27 | “多进程与别的写者”末条；README“下一步”记另开 nb-host 的 Task |
| omp 18（完成账本吞掉“数据未迁”提醒） | 作废：只剩 0001，迁不完就失败、不记完成。补一处：`note` 先写日志文件再写 `applied`，被杀也不丢 | “失败时用户看到什么”的日志文件一条 |
| Opus 2、3、4、5、6；omp 3、4、5、7、8、10、11、15、16、21、22；omp 14、19 里关于 Profile 笔记目录与设置备份的部分 | 作废：只因已取消的第二条迁移才有（会话日志、设置、凭据、SQLite 记录、笔记目录的改写与对应备份） | 不留在本稿；历史在证据目录 |
| 独立设计的其余部分：账本不记“进行中”、运行器自挂 SIGINT/SIGTERM、估算 | 不采用：“进行中”按 Opus 7 改；迁移期间不挂信号（见停止一节）；估算不写时间 | 同上 |
| 独立设计 8 与时序风险（迁移与业务改动同批合入） | 采纳并改写 | “合入顺序”：t09、t30 已在 master，S2 把迁移与消费者切换放同一提交 |
