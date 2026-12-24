---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: runtime.state-migrations
owners:
  - application-runtime
---

# 状态根数据的统一迁移

## 目标与非目标

升级之后，状态根里的数据布局可能变（第一次是 bot 目录从 `<状态根>/user/bots/` 搬到 `<状态根>/bots/`，第二次是插件登记表从 v1 升到 v2）。业务代码不兼容旧布局，也不各自在激活里搬迁；服务端在认领状态根之后、启动序列之前，按一份有序的迁移清单把状态根整理成本版本认得的布局，已经整理过的记在状态根里的账本上。整理没做完就不启动，状态根被更新的版本整理过（用户装回了旧版本）也不启动，两种情形都以专用退出码结束，桌面壳与 `nbook start` 据此告诉用户怎么办。

不承诺：

- 不做 down 迁移与回滚命令。
- 不迁项目目录里的数据：项目随目录移动，不在服务端启动时迁，见 [`runtime.project-migrations`](project-migrations.md)。
- 不迁旧应用的状态根；各存储自己的格式版本（会话日志的 `needs-migration`、存储分区的 `format`）仍由各存储自己处理，不在这里。
- 不承诺断电后一致，只承诺进程被杀后重跑收敛（输出 8）；不做协作式中止（输出 9）。
- 旧位置是链接或在另一块磁盘上时，不退回逐个复制，失败并说明怎么修（输出 10）。
- 备份的规则见输出 7 的第 8 条：0001 只改名、不改写文件，没有用到它，0002 改写登记表，用了它；备份目录不自动清理。
- 已知限制：
  - 本机制发布之前的版本不读账本，管不了拒绝降级。装回那样的版本后，它们在旧位置建出空的 bot 容器，bot 的人设、头像与记忆找不到；再升级回来时账本已说迁过，旧版本期间在旧位置写下的东西不再搬。要装回，先停掉全部 NeuroBook，用升级前复制的整个状态根替换；没有这份副本不保证能装回，也不指导删账本或拼接部分备份。
  - 进程恰好被杀在写账本的锁内时，锁目录残留要约 10 秒才被判旧，这段时间内重启会得到一次 `ledger-write-failed`（退出 78）；隔几秒重试即可，迁移尚未动数据，没有数据风险。
  - bot 目录搬走之后，仍按 `user://bots/…` 记下的引用会静默失效：资源管理器的展开记录、用户写的 `user://bots/**` 权限规则、编辑器里开着的标签（`bots://` 的写授权照常）。
  - bot 目录里的绝对符号链接搬走后可能失效：目录项与字节不变，不等于链接仍可用；迁移不扫、不修。
  - 头像位置上的残留目录改名成不是头像位置的名字之后，浏览器里仍删不掉（[`bots/memory.md`](../bots/memory.md) 输出 2 不许浏览器删头像位置以外的条目），要在系统的文件管理器里处理。

## 术语与参与者

- **状态根**、**认领**、**启动序列**：见 [`runtime/server-host.md`](server-host.md)。
- **状态迁移**（下称迁移）：一条有编号的、把状态根里某处旧布局整理成新布局的操作。编号 `id` 形如 `0001-bots-out-of-user`：四位序号、一个短横线、小写字母与短横线组成的名字；发布之后不改。
- **清单**：本版本认识的全部迁移的有序列表。只在末尾追加；发布过的 `id` 与先后次序不改。
- **账本**：状态根里记录已经跑过哪些迁移的文件（输入）。
- **迁移日志**：`<状态根>/logs/state-migrations.log`（输出 6）。
- **留下的数据**：迁移碰到的、读不懂或做了替代处理的数据；迁移记一条说明，仍算完成（输出 7 的第 3 条）。

## 输入与前置条件

- **触发**：每个认领了状态根的服务端进程在启动时跑一次（产品入口、`nbook start`、桌面壳拉起的托管入口、开发入口与测试入口）；另可用 `nbook migrate --state` 不启动服务端就跑一次（输出 14）。
- **账本**：`<状态根>/state-migrations.json`，一个 JSON 对象：

  ```json
  {"schema": 1, "writtenBy": "<产品版本>", "migrations": [{"id": "0001-bots-out-of-user", "state": "applied", "version": "<产品版本>", "at": "2026-12-05T10:00:00.000Z"}]}
  ```

  `schema` 是正整数，本版本认得 1；`writtenBy` 是写出这份账本的产品版本；`migrations` 的每一项是一条迁移的记录：`state` 是 `running`（开始了、没确认做完）或 `applied`（做完了），`version` 是写这一项时的产品版本，`at` 是写这一项的时刻（ISO 8601，UTC）。**`schema` 与 `writtenBy` 这两个顶层字段的形状永远不变**，其余字段只有 `schema` 为 1 时才解释；以后加 `schema: 2` 时，带本机制的旧版本报的是“被更新版本整理过”，不是“读不懂”。`schema` 为 1 的账本里多出来的字段，读的时候忽略、写的时候原样带上。
- **账本的读取**：按下表次序判，取第一个命中的：

  | 次序 | 账本的情形 | 结果 |
  |---|---|---|
  | 1 | 文件不存在（含 `v0.19.2` 及更早的状态根） | 空账本，按清单从头跑 |
  | 2 | 不是 JSON、根不是对象、`schema` 不是正整数 | `ledger-unreadable` |
  | 3 | `schema` 大于本版本认得的 1 | `newer`，带 `writtenBy` |
  | 4 | `schema` 为 1，但 `migrations` 不是数组，或某一项缺 `id`、`state` 不是 `running` 与 `applied` 之一 | `ledger-unreadable` |
  | 5 | 账本里有本版本清单里没有的 `id`（`running` 与 `applied` 都算） | `newer`，带这些 `id` 与各自记的 `version` |
  | 6 | 其余 | 继续：清单里 `applied` 的跳过，`running` 与账本里没有的照常执行 |

  账本读不懂时不当作“没有账本”从头重跑：早就跑过的迁移在后来的数据上重跑不保证安全。不认识的 `running` 同样拒绝：它说明更新的版本迁到一半，数据是半迁移的形状。
- **迁移的写法约束**：见输出 7。

## 输出与可观察行为

1. **何时跑。** 进程认领状态根之后、启动序列里写状态根的任何事（处理插件的待生效变化、建诊断存储、写日志、登记表、起项目子进程）之前，跑迁移；迁移跑完才进入启动序列。所有进程入口共用这一步。迁移期间认领应答的 `status` 是 `starting`（[`runtime/server-host.md`](server-host.md) 的“实例认领”）。同一个进程只跑一次。
2. **逐条执行与账本的写入。** 清单里的迁移按清单次序一次一条地执行：账本里 `applied` 的跳过；没有的与 `running` 的执行。每条迁移做第一次改动之前，账本里这一项已经原子写入、`state` 为 `running`；迁移成功后再原子改成 `applied`，更新这一项的 `version` 与 `at`。某条失败时不再往下执行，失败的保持 `running`，已经 `applied` 的保留。清单里的迁移都已是 `applied` 时不改账本。每次写账本，`writtenBy` 是写它的产品版本。
3. **全新的与已迁过的状态根。** 状态根上没有账本时，每条迁移看数据决定做不做；数据本来就是新布局（全新状态根）时迁移什么都不改，账本照样写出。已经跑完的状态根再起一次，数据与账本的每个字节都不变。
4. **不启动。** 迁移失败、账本读不懂、账本里有本版本不认识的迁移时，服务端不建立运行实例、不监听端口：写致命诊断（标准错误一行 JSON）与迁移日志，放下认领，以专用退出码结束；此时没有改动 `plugins/` 登记表，也没有处理插件的待生效变化。数据修好（或装回更高的版本）之后再启动，从失败的那条接着跑。

   | 结果 | 退出码 | 致命诊断 |
   |---|---|---|
   | 一条迁移失败 | 78 | `runtime.state-migration.failed`：带 `migration`（`id`）、`code`、`detail`、账本路径、迁移日志路径 |
   | 账本读不懂 | 78 | `runtime.state-migration.ledger-unreadable`：带账本路径与读不懂的原因；不自动改账本 |
   | 账本里有不认识的迁移 | 79 | `runtime.state-migration.newer`：带不认识的 `id` 与各自的 `version` |
   | 账本的 `schema` 更高 | 79 | `runtime.state-migration.newer`：带 `schema` 与 `writtenBy` |

   78 是“状态根数据的整理没有完成，处理后重试”；79 是“状态根已被更新的版本整理过，要装回不低于它的版本，重试没用”。托管宿主凭退出码分辨这两种，不读输出文字（[`runtime/server-host.md`](server-host.md) 的“托管宿主”）。
5. **成功时的记录。** 诊断存储（[`runtime/diagnostics.md`](diagnostics.md)）建立之后补记迁移的结果：这次执行了的每条迁移一条 `runtime.state-migration.applied`（info，带 `id`），迁移记下的每条“留下的数据”一条 `runtime.state-migration.left-data`（warn，带 `id` 与说明）。没有执行任何迁移时两者都没有。
6. **迁移日志。** `<状态根>/logs/state-migrations.log`，追加写，每行一个 JSON，记每条迁移的开始、完成、留下的数据与失败，以及不启动的原因（账本读不懂、账本里有不认识的迁移，带版本信息）。先于账本写：每条“留下的数据”写进日志之后，这一项才改成 `applied`，所以账本写完、诊断还没交出就被杀也不丢。诊断日志的轮转与回收不删它。桌面壳“打开日志目录”打开的目录里能看到它。
7. **对每条迁移的要求。**
   1. **幂等、可重跑**：任何一步之后被杀，再跑一遍收敛到同一个结果；跑完再跑一遍不改一个字节。
   2. **只改认得的形状**：值不是预期、形状认不出的，不碰。
   3. **读不懂的数据留着、记一条**：业务代码对读不懂的数据已有定义好的行为，迁移不替它修，记下“留下的数据”后照样算完成。只有让这条迁移做不完的情况才失败：读写出错、新旧两处都有真实数据、旧位置是链接。
   4. **单个文件原子替换、目录整个一次搬过去**；几步的迁移排成每个中间状态都能重跑的顺序（先写新再删旧）。
   5. **钉住旧格式**：旧值、新值与旧路径写死在迁移里，不引用以后会变的业务常量。
   6. 不执行插件代码、不联网、不调模型。
   7. **只碰服务端独占的数据**：有外部写者的路径要么取对方的锁，要么不迁。外部写者有：`nbook plugin` 写 `plugins/`（有自己的写入锁）、`nbook skill` 写 `user/skills` 与 `agent/skills/locks`、桌面壳写 `logs/desktop/` 与桌面锁、用户在外部编辑器里改文件。项目子进程在服务端就绪之后才起，迁移时不在。
   8. **备份**：原地改写文件的迁移，先把被改写文件的原件（SQLite 记录则记旧值）备份到 `<状态根>/migration-backups/<迁移 id>/`，不自动清理。只改名、不改写的迁移不产生这个目录。
8. **持久性。** 只承诺进程被杀后重跑收敛，不承诺断电后一致：改名与原子替换之后不保证所在目录已同步到磁盘。
9. **迁移期间的停止与信号。** 迁移在服务端挂上停止通道与信号监听之前：
   - 壳写进标准输入的 `stop`、或标准输入结束，留在管道里；迁移做完、账本写好、服务端挂上停止通道之后立即读到，照常有序停止并以 0 退出，不会等到壳的强制结束截止。
   - Ctrl-C（SIGINT）、SIGTERM、SIGHUP 在迁移期间是信号的缺省动作：进程立即结束。迁移幂等，下次启动重跑收敛。
10. **0001：bot 目录搬出 `user://`。** 清单的第一条，`id` 为 `0001-bots-out-of-user`。bot 目录原先在 `<状态根>/user/bots/`（同一批文件有 `user://bots/…` 与 `bots://…` 两个地址），迁移把整个目录搬到 `<状态根>/bots/`（[`bots/bots.md`](../bots/bots.md) 的“副作用与数据”）。记 `U` 为 `<状态根>/user`，`L` 为 `<状态根>/user/bots`，`N` 为 `<状态根>/bots`；“是目录”都指真实目录，符号链接与 junction 不算。按下面的次序判，取第一个命中的：
    1. `L` 不存在：`N` 也不存在时什么都不做（全新状态根）；`N` 存在但不是真实目录（链接、普通文件、悬空链接）时失败 `target-not-directory`：不能当成“已搬完”记账，否则 bot 被登记而文件打不开；`N` 是真实目录时做第 6 步。
    2. `L` 存在、但 `U` 是符号链接或 junction：失败 `legacy-is-link`，两处不动，说明写“把 user 目录里的 bots 挪成状态根下的真实目录 bots 后再启动”。
    3. `L` 是符号链接或 junction：失败 `legacy-is-link`，说明同上。
    4. `L` 既不是目录也不是链接（普通文件、FIFO 等）：不是 bot 数据，不动，记一条留下的数据；这条迁移算完成。
    5. `L` 是空目录：删掉它，当作 `L` 不存在，回到第 1 步判（旧版本的 bot 插件激活时一定建出空的 `user/bots`，装回旧版再升级回来不应被挡住）；`L` 是非空目录：
       - `N` 不存在：把 `L` 整个搬成 `N`；
       - `N` 是空目录：同样把 `L` 搬成 `N`；Windows 上目录改名不保证能替换已存在的空目录，改名失败按下面“改名失败”处理，说明写“状态根下有一个空的 bots 目录，删掉它再启动”；
       - `N` 是别的（非空目录、文件、链接）：失败 `both-present`，两处都不动。

       搬完之后做第 6 步。
    6. **头像位置上的残留目录。** `N` 下每个 bot 目录（名字不以 `.` 开头的子目录）里，名为 `avatar-user.webp`、`avatar-user.png`、`avatar-user.jpg` 而本身是目录的项，改名成 `avatar-user-<扩展名>.moved`（例如 `avatar-user-png.moved`；这样的名字不会被认成头像）；目标名已被占用时依次试在名字后加 `-2` 到 `-9`，仍被占用就不动、记一条留下的数据。每改一个记一条留下的数据，带原路径与新路径。这一步看 `N`、不看 `L`，所以第 5 步搬完之后被杀，重跑时照样做完。

    **改名失败。** `U` 是符号链接或 junction 的情形在改名之前已按 `legacy-is-link` 失败；`user/bots` 或 `bots` 本身是别的磁盘的挂载点、改名返回跨设备错误时失败 `rename-cross-device`，说明同 `legacy-is-link`；其余错误失败 `rename-failed`，说明写“请关掉正在打开 bot 文件的程序后重试”。Windows 上改名遇到 `EPERM`、`EACCES`、`EBUSY`（杀毒、搜索索引、资源管理器会短暂占用文件）时在总计 10 秒内退避重试，仍失败才报 `rename-failed`；别的平台与别的错误码不重试。容器改名阶段失败时，`L` 与 `N` 的存在性、内容与权限都与迁移开始之前相同；不先删空的 `N` 再搬，也不退回逐个复制。头像位置残留目录的改名（第 6 步）失败也报 `rename-failed`，那时容器已经搬到 `N`、`N` 已是新布局，数据没有丢；修好原因后重启，从这一步接着做。
11. **0001 做完之后。** `L` 原来是目录时：`<状态根>/user/bots` 不在，原来在里面的一切（各 bot 目录，以及容器下的 `.staging-*`、`.upload-*`、墓碑 `.removed-<bot id>/`、各 bot 目录里的 `.created.json`、`.removed.json`、用户头像）都在 `<状态根>/bots/` 下，名字与字节不变；bot 记录不改（记录不记目录位置）；墓碑仍是墓碑，不会被当成 bot；跑第二遍不改一个字节。
12. **0002：插件登记表升到 v2。** 清单的第二条，`id` 为 `0002-plugin-registry-origin`。把 `<状态根>/plugins/plugins.json` 的 `schema` 从 `nbook.plugins/v1` 升到 `nbook.plugins/v2`（v2 每项多出的字段见 [`runtime/plugin-sources.md`](plugin-sources.md) 的“副作用与数据”）。按下面的次序判，取第一个命中的：
    1. 登记表不存在（没装过第三方插件）：什么都不做，不建 `plugins/` 目录；之后命令行与服务端直接写 v2。
    2. 登记表的 `schema` 已是 `nbook.plugins/v2`（服务端运行时命令行先写了）：不改，不建备份。
    3. 读不懂：不是合法 JSON，记留下的数据 `registry-unreadable`；`schema` 既不是 v1 也不是 v2，记 `registry-schema-unknown`（带读到的 `schema`，不是字符串时为 null）；`schema` 是 v1 但形状不是 v1 认得的（顶层除 `schema` 与 `plugins` 外还有别的字段，`plugins` 不是对象，或某一项不是恰好 `version`、`pendingVersion`、`state`、`deleteData` 四个字段且类型都对），记 `registry-shape-unknown`（带出错的项）。三种都不碰登记表，说明里写出 v2 的字段与怎么改（改成 v2 的形状，或删掉登记表后重新安装插件）；这条迁移算完成，登记表仍留着读不懂的内容，插件管理照它对读不懂的登记表的既有行为处理（`registry-failed`，[`runtime/plugin-install.md`](plugin-install.md)）。
    4. 是 v1：每一项的 `version`、`pendingVersion`、`state`、`deleteData` 原样保留，补上 `origin`（本地：`{kind: "local", path: null, file: false}`）、`pinned`（`false`）、`contentHash` 与 `pendingContentHash`（都是 `null`，表示没记过）、`extra`（`null`）。先把原件备份到 `<状态根>/migration-backups/0002-plugin-registry-origin/plugins.json`，再整份原子替换登记表。

    **备份与重跑。** 备份不覆盖已有的文件：已在且内容与现在的登记表相同（上次备份后、替换前被杀）就跳过；是它的一段前缀（上次备份写到一半被杀）就重写；已在而内容是别的，失败 `backup-conflict`，登记表与备份都不动，那是别人放的文件，覆盖会丢数据。

    **锁。** 读、改、写都在登记表的写入锁里做，与 `nbook plugin` 是同一把（输出 7 的第 7 条）；等锁至多 30 秒，仍拿不到失败 `io-failed`。拿到锁之后重新读一次登记表，以这一次为准。
13. **0002 做完之后。** 登记表原来是 v1 时：每个插件仍在、版本、待切换版本与状态都不变，每项补全了字段；安装目录与插件的私有数据不动；原件在备份目录里，字节不变；跑第二遍不改一个字节。同一次启动里，升级后的启动序列照常处理待生效的变化（待切换版本切过去、卸载中的移除），迁移来的项两个指纹仍是 `null`，不报本地改动。
14. **不启动服务端就迁移。** `nbook migrate --state`（命令行的目标、方式与结果对象见 [`runtime.cli`](cli.md) 输出 29）与服务端启动走同一份清单、账本与运行器：
    - **查看与预演**（`--status`、`--dry-run`）只读账本，不认领、不写日志，也不建状态根。每条是 `applied`、`pending`（账本里没有）或 `interrupted`（账本里是 `running`）。迁移不提供只读的检查，所以 `pending` 的数据可能本来就是新布局，执行时只记账。
    - **执行**：都已 `applied`、或状态根的目录不存在时不认领、不写任何文件。否则认领状态根，按输出 2 逐条执行，成功或失败都放下认领；不处理插件的待生效变化，不监听端口。执行期间认领应答的 `status` 是 `starting`，这时 `nbook start` 照常等它。
    - **失败**：同样的失败码与账本状态，修好后再运行、或启动服务端都从失败的那条接着做；进程以 1 退出，不是 78、79。“留下的数据”写进迁移日志，并进结果对象的 `warnings`；诊断存储里没有这次的记录（输出 5 只属于服务端启动）。

## 状态与转换

账本里一条迁移的状态：

| 当前 | 事件 | 结果 |
|---|---|---|
| 没有这一项 | 轮到它执行 | `running`（先于它的第一次改动写入） |
| `running` | 执行成功 | `applied` |
| `running` | 执行失败，或进程被杀 | 仍是 `running`；下一次启动重新执行 |
| `running`（本版本清单里没有的 `id`） | 启动读账本 | 不执行，`newer`（79） |
| `applied` | 启动读账本 | 跳过 |
| `applied`（本版本清单里没有的 `id`） | 启动读账本 | 不执行，`newer`（79） |

一次启动里迁移这一步的结果：

| 情形 | 结果 |
|---|---|
| 清单里的迁移都成功（或都已 `applied`） | 进入启动序列 |
| 某条迁移失败 | 放下认领，78 |
| 账本读不懂 | 放下认领，78 |
| 账本里有不认识的迁移，或 `schema` 更高 | 放下认领，79 |

时序与寿命：

- **认领先于迁移，迁移先于启动序列**：同一状态根上同一时刻只有一个服务端在迁移；迁移期间别的进程问认领应答得到 `starting`；迁移成功之后才进入启动序列里写状态根的步骤。
- **失败之后认领已放下**：以 78、79 退出之前认领已经放下，下一次启动立即可以认领，不会看到“启动中”的残留。
- **账本的写入时机**：一条迁移的 `running` 在它第一次改动数据之前落盘，`applied` 在它做完之后落盘；“留下的数据”的日志行在 `applied` 之前落盘。账本每次整份原子替换，被杀时账本不会是半份。
- **迁移中被杀后重跑**：账本里留着 `running`；再起一次，只重跑那一条，收敛到与没被杀时相同的结果；已 `applied` 的不重跑。
- **装回旧版本**：本机制发布之后的版本之间，旧版本在账本里碰到自己清单里没有的迁移，就以 79 拒绝启动，不改动数据；本机制发布之前的版本不读账本（已知限制）。
- **迁移期间的停止与信号**：见输出 9。迁移期间 `nbook start` 等已有实例的上限是 60 秒（[`runtime/cli.md`](cli.md) 输出 7），桌面壳照常显示启动页。
- **并发**：同一状态根上的两个进程同时启动，认领恰好一个成功，另一个不迁移、以 1 退出；迁移本身不另加跨进程锁，互斥靠认领；写账本时用的一把同目录短暂锁只是原子替换的实现。

## 副作用与数据

- 写 `<状态根>/state-migrations.json`（整份原子替换，写的过程中同目录短暂有 `.state-migrations.json.lock`，写完即删）、`<状态根>/logs/state-migrations.log`（追加）。需要备份的迁移写 `<状态根>/migration-backups/<迁移 id>/`，不自动清理。其余只写各迁移自己管的数据：0001 只碰 `<状态根>/user/bots` 与 `<状态根>/bots`；0002 只碰 `<状态根>/plugins/plugins.json` 与它的写入锁（写的过程中同目录短暂有临时文件，写完即删）。
- 账本的格式版本 1：`schema` 与 `writtenBy` 两个顶层字段的形状永远不变；`schema` 为 1 时多出来的字段原样保留。清单里的 `id` 与先后次序发布之后不改。
- 迁移日志的行格式不是接口；账本的字段是接口（上面“输入与前置条件”）。
- 迁移不执行插件代码、不联网、不调模型，不删除用户数据：0001 只搬动与改名，0002 只整份替换登记表（原件已备份）。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `target-not-directory` | 0001：`L` 不存在，而 `N` 存在却不是真实目录 | 把状态根下的 `bots` 改成真实目录或挪走后重试 |
| `legacy-is-link` | 0001：`U` 或 `L` 是符号链接或 junction，两处不动 | 把 `user` 目录里的 `bots` 挪成状态根下的真实目录 `bots` 后重试 |
| `both-present` | 0001：非空的 `L` 与非空的 `N`（或是文件、链接的 `N`）都在，两处不动 | 自己判断留哪一份、合并或挪走另一份后重试 |
| `rename-cross-device` | 0001：`L` 与 `N` 不在同一块磁盘，不退回逐个复制 | 同 `legacy-is-link` |
| `rename-failed` | 0001：改名失败（含 Windows 上空的 `N` 挡着，或文件被占用重试仍失败） | 按说明删掉空的 `bots` 目录，或关掉占用文件的程序后重试 |
| `ledger-unreadable` | 账本读不懂（输入的读取表次序 2、4），不自动改账本 | 看账本文件与迁移日志；不要删账本（早已跑过的迁移会被当成没跑过） |
| `newer` | 状态根已被更新的版本整理过（不认识的迁移，或 `schema` 更高） | 装回不低于迁移日志里所记版本的 NeuroBook |
| `io-failed` | 迁移里的读写抛出带系统错误码的异常，已有数据原样；`detail` 带系统错误码。0002 等不到登记表的写入锁（30 秒）也是它 | 按 `detail` 修权限或磁盘后重试；等不到锁时关掉正在运行的 `nbook plugin` 命令再试 |
| `unexpected` | 迁移里抛出别的异常，已有数据原样 | 看迁移日志；仍不明就带日志反馈 |
| `ledger-write-failed` | 写 `running` 或 `applied` 的账本失败；第一次就写不出账本时，诊断里的 `migration` 为空 | 修好状态根的写权限或磁盘后重试 |
| `log-write-failed` | 写迁移日志失败，按迁移失败处理 | 修好 `logs/` 的写权限或磁盘后重试 |
| `backup-conflict` | 0002：备份文件已在，内容既不与现在的登记表相同、也不是它的前缀，没有覆盖，登记表与备份都不动 | 自己判断留哪一份，挪走备份文件后重试 |

0001 的前五个码、0002 的 `backup-conflict` 与上面的 `io-failed`、`unexpected`、`ledger-write-failed`、`log-write-failed` 是 `runtime.state-migration.failed` 的 `code`；`ledger-unreadable` 与 `newer` 是对应致命诊断的种类，也是命令行结果里 `causes` 的 `reason`（[`runtime/cli.md`](cli.md) 输出 8）。

- 迁移失败之后账本保持 `running`，已完成的不回滚；修好数据重启即接着跑。
- 状态根里的数据在迁移失败时不被改成半个状态：0001 是整个目录一次搬动，失败时两处原样；0002 先备份再整份原子替换，失败时登记表原样。

## 边界与兼容

- 公开接口：账本文件的路径与字段（`schema`、`writtenBy` 永不变形状）、退出码 78 与 79（桌面壳与服务端之间的约定，两边同版本发布）、三个致命诊断码与两个记录诊断码（另有不影响结果、写标准错误的次要警告，事件名以 `runtime.state-migration.ledger.` 与 `runtime.state-migration.log-write-failed` 起头，不属公开接口）、迁移日志的路径、备份目录的路径、迁移 `id` 的写法。
- 清单只在末尾追加，已发布的 `id` 与先后次序不改；两个并行开发的变更各加一条迁移时，在合并时让冲突显出来。
- 退出码 0、1、75、76 的含义不变；78、79 只在启动序列之前出现（[`runtime/server-host.md`](server-host.md)）。
- 桌面壳与 `nbook start` 怎样呈现 78、79：[`runtime/desktop-shell.md`](desktop-shell.md) 输出 5、[`runtime/cli.md`](cli.md) 输出 8。
- bot 目录的新位置与旧位置的关系：[`bots/bots.md`](../bots/bots.md)、[`bots/memory.md`](../bots/memory.md)。

## 验收与 Smoke

1. **从上一个版本升级。** 状态根是本机制发布之前的版本真实产出的（含缺省 bot；另一份含删除 bot 留下的墓碑与删除标记）：起一次服务端，迁移成功，账本里 `0001-bots-out-of-user` 是 `applied`；bot 目录在 `<状态根>/bots/` 下，旧版本独有的数据（人设改动、记忆文件）与夹具逐字节相同，`<状态根>/user/bots` 不在，墓碑没有被当成 bot；人为放进去的 `avatar-user.png/` 目录已改名成 `avatar-user-png.moved`；停止后再起一次，账本与数据的每个字节都不变。
2. **全新状态根。** 起一次：缺省 bot 建在 `<状态根>/bots/` 下，账本里 0001 是 `applied`，没有 `user/bots`。
3. **迁移失败不启动。** `user/bots` 与非空的 `bots` 并存：进程以 78 退出，标准错误有 `runtime.state-migration.failed`（`code` 为 `both-present`），认领已放下，没有监听端口，`plugins/` 没被写，两处都不动；挪走一边后再起，成功，账本里 0001 是 `applied`。
4. **装回旧版本。** 账本里有本版本不认识的迁移（`applied` 与 `running` 各一例）：进程以 79 退出、不改账本与数据；`schema` 为 2：79，诊断带 `writtenBy`；账本不是 JSON：78，`ledger-unreadable`，账本原样。
5. **迁移中被杀。** 迁移进行中结束进程：账本里该迁移是 `running`；再起一次，迁移收敛，账本里是 `applied`，数据与没被杀时相同。0001 在搬完目录之后、处理头像残留之前被杀：重跑后残留目录已改名。
6. **迁移期间的停止。** 迁移进行中，壳往标准输入写 `stop`，以及标准输入结束各一例：迁移做完、账本是 `applied`，服务端有序停止并以 0 退出，不进入就绪后的服务。迁移进行中收到 SIGTERM：进程结束、账本留 `running`，再起一次收敛。
7. **失败时现场不变。** 0001 容器改名阶段失败的每一种（`target-not-directory`、`legacy-is-link`、`both-present`、`rename-cross-device`、`rename-failed`）：两处的存在性、内容与权限都与迁移前相同。
8. **桌面壳与命令行。** 状态根让迁移以 78、79 结束：桌面壳启动页给专门的说明（不去探测端口）；`nbook start --json` 的结果对象是 `startup-failed`、`causes[0].source` 为 `state-migration`，进程以 78、79 结束（[`runtime/desktop-shell.md`](desktop-shell.md)、[`runtime/cli.md`](cli.md)）。
9. **插件登记表 v1 升 v2。** 状态根里的 `plugins/plugins.json` 是上一版真实写出的 v1 夹具（有已启用、已禁用、待切换版本、卸载中各一项）：起一次，账本里 0002 是 `applied`；登记表读得回，每项的版本、待切换版本、状态不变，补全的字段是输出 12 写的值（来源本地、不固定、两个指纹 `null`）；原件逐字节备份在 `migration-backups/0002-plugin-registry-origin/`；安装目录一个字节不动；同一次启动里待切换版本已切过去、卸载中的已移除；停止后再起一次，状态根里（含账本与迁移日志）的每个字节都不变。没有登记表的状态根（全新、或插件目录里没有 `plugins.json`）起一次，不建 `plugins/` 与备份目录；登记表已是 v2 时不改、不建备份。
10. **读不懂的登记表留着。** 不是合法 JSON、`schema` 不认识、形状不是 v1（多出顶层字段、某一项字段不对）各一例：登记表与目录原样，没有备份，诊断里有对应的留下的数据（`registry-unreadable`、`registry-schema-unknown`、`registry-shape-unknown`），说明写出 v2 的字段；0002 记为 `applied`，服务端照常启动。
11. **备份与并发。** 备份文件已在且内容相同（备份后、替换前被杀）：跳过备份、接着做完；备份写到一半（原件的一段前缀）：重写后做完；备份已在而内容不同：失败 `backup-conflict`、退出 78，登记表与备份都不动。`nbook plugin` 占着登记表的写入锁超过 30 秒：失败 `io-failed`、登记表不动，锁放开后重试成功；命令行只占一小会儿：迁移等到锁，照常迁完。
12. **命令行迁移。** 旧布局的状态根上 `nbook migrate --state --status` 与 `--dry-run` 之后逐字节不变；`nbook migrate --state` 之后数据在新位置、账本都是 `applied`、认领已放下，再运行一次逐字节不变；有实例在运行而有要执行的迁移时拒绝，账本不写。

Smoke：`bun run smoke:server`（打包产物里起真实进程：夹具状态根的升级、`user/bots` 与非空 `bots` 并存的 78、账本里有未知 `id` 的 79，场景 1、3、4；v1 登记表夹具起两次的升级与重跑，场景 9）；发布流水线里的 `upgrade-from-previous`（`desktop/scripts/smoke-update.ts --previous`）在上一版装好、启动并关闭之后，往缺省 bot 的 `memory/` 写一个带随机标记的文件，换上本次的版本启动后核对账本、bot 目录新位置与这个标记文件字节相同（上一版已含 0001 时只验数据保留，不算跨过 0001 的证据）。

## 实现合同

- **公开入口**：`packages/neuro-book/src/server/state-migrations/runner.ts` 的 `migrateStateRoot` 与 `STATE_MIGRATIONS`（清单在 `migrations.ts`）；`src/server/state-startup.ts` 的 `claimMigratePrepare`（认领、迁移、插件准备三步，产品入口与测试入口共用）；不启动服务端的 `inspectStateMigrations` 与 `runStateMigrations`（`offline.ts`）；退出码常量 `exit-codes.ts`；令牌类型 `token.ts` 的 `MigratedStateRoot`（`startServer` 的选项 `migrated` 必填）。
- **owner 与依赖方向**：application-runtime。迁移只依赖 Node 文件系统与 `nb-file-lock`，不 import 任何插件；桌面壳与 `nbook start` 只凭退出码 78、79 与结果对象的字段呈现，不读服务端输出的文字。
- **关键不变量**（各有测试锁定）：
  - 一条迁移的 `running` 在它第一次改动数据之前就已原子落盘；失败或被杀后账本里它仍是 `running`，下次启动重跑（`runner.test.ts`、`startup-process.test.ts`）。
  - 迁移“留下的数据”的说明先同步写进迁移日志、再改 `applied`；日志写不出算这条迁移失败，不会变成 `applied`（`runner.test.ts`）。
  - 账本里清单没有的迁移 `id`（`running` 与 `applied` 都算）、或更高的 `schema`，一律拒绝启动（79），不改账本与数据；账本读不懂不当作没有账本重跑（78）（`runner.test.ts`、`state-startup.test.ts`、`startup-process.test.ts`）。
  - `MigratedStateRoot` 令牌只由迁移运行器铸造，别处只能引类型，新的进程入口不跑迁移就起不了服务端（`src/architecture.test.ts` 机检）。
  - 0001 搬 bot 目录只做一次整目录 `rename`，不先删空的目标、不逐个复制；任何一种失败都让容器改名阶段的两处现场与迁移前相同（`0001-bots-out-of-user.test.ts`、`upgrade-fixtures.test.ts`）。0002 在与 `nbook plugin` 同一把写入锁里先备份（不覆盖）、再整份原子替换登记表，只改 v1 的形状（`0002-plugin-registry-origin.test.ts`）。

## 证据

- 批准依据：开发者 2026-12-01 在 [w00043 t09 的设计](../../../.agents/works/w00043-neurobot/tasks/t09-bot-memory/README.md)里的决定（兼容旧设计的迁移不写进业务代码，要么直接不兼容，要么统一做一个迁移脚本；选统一的迁移脚本）；[w00043 t27 的“决定”](../../../.agents/works/w00043-neurobot/tasks/t27-state-migrations/README.md)1 至 3 是开发者的：2026-12-03 的答复（失败不启动并说明、账本里有不认识的迁移时拒绝启动、备份规则、夹具取法）与按推荐的其余几项，2026-12-07 取消第二条迁移。同一处的决定 4 是主会话 2026-12-07 接受的计划做法（退出码分 78 与 79、第二份夹具取自删除 bot 之后的 master 提交），尚无开发者的单独确认。
- 批准依据：输出 14 依据开发者 2026-12-24 的决定（统一 `nbook migrate`，覆盖状态根与作品）。
- 实现入口：[`offline.ts`](../../../packages/neuro-book/src/server/state-migrations/offline.ts)、[`runner.ts`](../../../packages/neuro-book/src/server/state-migrations/runner.ts)、[`ledger.ts`](../../../packages/neuro-book/src/server/state-migrations/ledger.ts)、[`migrations.ts`](../../../packages/neuro-book/src/server/state-migrations/migrations.ts)、[`0001-bots-out-of-user.ts`](../../../packages/neuro-book/src/server/state-migrations/0001-bots-out-of-user.ts)、[`0002-plugin-registry-origin.ts`](../../../packages/neuro-book/src/server/state-migrations/0002-plugin-registry-origin.ts)、[`exit-codes.ts`](../../../packages/neuro-book/src/server/state-migrations/exit-codes.ts)、[`token.ts`](../../../packages/neuro-book/src/server/state-migrations/token.ts)、[`state-startup.ts`](../../../packages/neuro-book/src/server/state-startup.ts)、桌面壳的失败说明 [`owned-server.ts`](../../../packages/neuro-book/src/desktop/owned-server.ts)
- 合同测试：[`migrate.test.ts`](../../../packages/neuro-book/src/cli/migrate.test.ts)（输出 14）、[`runner.test.ts`](../../../packages/neuro-book/src/server/state-migrations/runner.test.ts)、[`0001-bots-out-of-user.test.ts`](../../../packages/neuro-book/src/server/state-migrations/0001-bots-out-of-user.test.ts)、[`0002-plugin-registry-origin.test.ts`](../../../packages/neuro-book/src/server/state-migrations/0002-plugin-registry-origin.test.ts)、[`upgrade-fixtures.test.ts`](../../../packages/neuro-book/src/server/state-migrations/upgrade-fixtures.test.ts)、[`startup-process.test.ts`](../../../packages/neuro-book/src/server/state-migrations/startup-process.test.ts)、[`state-startup.test.ts`](../../../packages/neuro-book/src/server/state-startup.test.ts)、[`architecture.test.ts`](../../../packages/neuro-book/src/architecture.test.ts)、[`owned-server.test.ts`](../../../packages/neuro-book/src/desktop/owned-server.test.ts)、[`cli.test.ts`](../../../packages/neuro-book/src/cli/cli.test.ts)
- Smoke：[`smoke-server.ts`](../../../packages/neuro-book/scripts/smoke-server.ts)（`bun run smoke:server` 的 S11：夹具状态根的升级属于 0001，插件登记表 v1 夹具起两次的升级与重跑属于 0002）；发布流水线 `upgrade-from-previous` 调用的 [`smoke-update.ts`](../../../packages/neuro-book/desktop/scripts/smoke-update.ts)
