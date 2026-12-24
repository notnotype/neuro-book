---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: runtime.project-migrations
owners:
  - application-runtime
---

# 作品数据的统一迁移

## 目标与非目标

升级之后，作品目录里的数据格式可能变（第一次是世界日志从格式 2 换成格式 3）。业务代码只读现行格式，遇到旧格式就拒绝打开并提示迁移；旧格式到新格式的换算都做成有编号的作品迁移，由一份清单、一个账本与一组函数统一管理，用户经 `nbook migrate` 运行（[`runtime.cli`](cli.md) 输出 29）。状态根的迁移见 [`runtime.state-migrations`](state-migrations.md)，两边用同一种账本。

不承诺：

- 打开作品时自动迁移，或在应用界面里迁移：现在只有命令行入口；给界面用的函数已经有了（“实现合同”）。
- 打开作品时读账本：装回旧版本后能不能打开，由各份数据自己的格式版本判定（世界日志见 [`canon.project`](../canon/project.md)）。账本只拦迁移。
- down 迁移与回滚。要回到旧版本，用迁移留下的备份。
- 断电后一致：只承诺进程被杀后重跑收敛。
- 预演不带上前一条迁移的结果：每条都按现在的数据预演。

## 术语与参与者

- **作品迁移**（下称迁移）：一条有编号的、把作品目录里某处旧格式整理成现行格式的操作。`id` 是四位序号、一个短横线与名字，名字由小写字母、数字与短横线组成，例如 `0001-world-log-v3`；发布之后不改。
- **清单**：本版本认识的全部作品迁移，有次序。只在末尾追加；发布过的 `id` 与先后不改。
- **账本**：`<作品>/.nbook/migrations.json`，记录这部作品跑过哪些迁移。

## 输入与前置条件

- **作品目录**：由调用方给出，命令行怎样定目标见 [`runtime.cli`](cli.md) 输出 29。
- **账本的格式与读取**：与状态根的账本完全相同（[`runtime.state-migrations`](state-migrations.md) 的“输入与前置条件”）：`schema` 为 1，带 `writtenBy` 与 `migrations: [{id, state: "running" | "applied", version, at}]`，多出来的字段写回时原样带上。没有账本当作空账本；读不懂是 `ledger-unreadable`；`schema` 更高、或有本版本清单里没有的 `id`（`running` 与 `applied` 都算）是 `newer`。
- **每条迁移提供**：只读的检查（要、不要、判断不了）、只读的预演、执行。执行要守 [`runtime.state-migrations`](state-migrations.md) 输出 7 的第 1 至 6 条与第 8 条；备份放在哪里由各条迁移自己的 Spec 定。

## 输出与可观察行为

1. **账本不放行。** 账本是 `ledger-unreadable` 或 `newer` 时，查看、预演与执行都拒绝，作品里一个字节也不改，账本也不改。
2. **要不要做由数据定。** 每次都由迁移自己的检查看现在的数据，账本不能代替它：作品会随 Git、备份与复制走，账本写着 `applied` 而数据又是旧格式时照样要做。每条迁移的状态：

   | 状态 | 数据 | 账本 |
   |---|---|---|
   | `applied` | 不需要 | `applied` |
   | `not-needed` | 不需要 | 没有这一项，或是 `running` |
   | `pending` | 需要 | 任意；是 `running` 时另标 `interrupted`，表示上一次没有做完 |
   | `blocked` | 读不懂，带失败码与说明 | 任意 |

3. **查看。** 按清单次序列出每条的状态、说明与账本记的版本和时刻。只读，不建目录、不取锁，应用开着这部作品时也能用。
4. **预演。** 对 `pending` 与 `blocked` 的逐条预演，给出报告；不改、也不多出任何文件，账本不写。预演失败时失败码与执行相同。
5. **执行。** 按清单次序一次一条：
   - 数据需要的：第一次改动作品的数据之前，账本里这一项已经原子写成 `running`；做完改成 `applied`。
   - 数据不需要而账本还没记的：直接记 `applied`，不碰数据。
   - 某条失败就停下，后面的不执行，已经 `applied` 的保留。失败时已经开始改数据的那条留着 `running`；还没开始改就失败的（读不懂、锁被占、要先确认）不留记录。
   - 全部是 `applied` 时一个字节也不写。
6. **先问。** 迁移可以规定某些情形要用户先确认。没确认时以 `confirmation-required` 失败，数据与账本都不动。
7. **互斥。** 执行期间持有 `.nbook/locks/migrations.lock`，另一个迁移同一部作品的命令得到 `project-locked`。与开着这部作品的应用互斥由各条迁移负责：取它要改的那份数据的锁。
8. **0001：世界日志换成格式 3。** `id` 是 `0001-world-log-v3`，换算、备份、核对、换上与失败码见 [`canon.conversion`](../canon/conversion.md)。没有世界日志、日志是空的、或已是格式 3 时不需要；有格式 2 的日志、上一次转换没有收拾完时需要；日志读不懂或格式不认识时 `blocked`。

## 状态与转换

账本里一条迁移的状态：

| 当前 | 事件 | 结果 |
|---|---|---|
| 没有这一项、`running` 或 `applied` | 数据需要，执行到第一次改动之前 | `running` |
| `running` | 做完 | `applied` |
| `running` | 失败，或进程被杀 | 仍是 `running`；再执行时按现在的数据重跑 |
| 没有这一项或 `running` | 数据不需要 | `applied` |
| `applied` | 数据不需要 | 不改 |

- 等锁期间别的命令可能已经做过：拿到锁之后重读账本与数据，以这一次为准。
- 数据已经换完、账本还没写成 `applied` 就被杀：再执行时数据不需要，只补记账本。

## 副作用与数据

- `<作品>/.nbook/migrations.json`：整份原子替换。它随作品走，适合跟作品一起进 Git 与备份。
- `<作品>/.nbook/locks/`：没有时建出来；锁用完即放。
- 其余只写各条迁移自己管的数据与备份。不写状态根。

## 失败与恢复

| 码 | 情形 | 恢复 |
|---|---|---|
| `ledger-unreadable` | 账本读不懂 | 从备份或 Git 恢复账本；不要删 |
| `newer` | 作品被更新的版本整理过，带 `writtenBy`、`schema` 与不认识的 `id` | 装回不低于它的版本 |
| `project-locked` | 另一个迁移命令正在处理这部作品，或中途失去了锁 | 等它结束再运行 |
| `ledger-write-failed` | 写不出账本；写 `running` 时失败的，数据没有动 | 修好权限或磁盘再运行 |
| `io-failed` | 迁移里的读写抛出带系统错误码的异常，或取不到锁 | 按说明修好再运行 |
| `unexpected` | 别的异常 | 把报错交给开发者 |
| 迁移自己的失败码 | 见各条迁移的 Spec，带 `migration` | 见那里 |

## 边界与兼容

- 公开接口：账本的路径与字段（`schema` 与 `writtenBy` 的形状永远不变）、迁移的 `id`、状态名与失败码。迁移的标题与报告文字不是接口。
- 清单只在末尾追加，已发布的 `id` 与先后不改；两个并行的变更各加一条时，在合并时让冲突显出来。

## 验收与 Smoke

1. **从旧世界升级。** v0.20.1 写的作品：查看是 `pending`；预演给出报告，作品逐字节不变；执行后应用打得开，备份逐字节相同，账本是 `applied`；再执行一次逐字节不变。
2. **不需要的作品。** 没有世界日志、日志为空：账本记 `applied`，世界目录不动。
3. **装回旧版本与坏账本。** 账本不是 JSON、`schema` 更高、有不认识的 `applied` 或 `running`：查看、预演、执行都拒绝，作品逐字节不变。
4. **换回旧数据。** 迁移之后用备份换回格式 2 的日志：再执行一次照样转换。
5. **停在一半。** 上一次停在换上期间：预演不还原、不改盘；执行收拾好再转换。中间一条迁移失败，修好后只做没做完的。

Smoke：`bun test src/cli/migrate.test.ts`（含真实进程跑命令行）。

## 实现合同

- **公开入口**：`packages/neuro-book/src/server/project-migrations/runner.ts` 的 `inspectProjectMigrations`、`previewProjectMigrations`、`runProjectMigrations`；清单在 `migrations.ts`，一条迁移的形状在 `migration.ts`。
- **owner 与依赖方向**：application-runtime。命令行单向依赖它，它不解析参数、不输出；账本的读写与判定在 `src/server/state-migrations/ledger.ts`，两种迁移共用。旧格式的读取只在各条迁移里，业务代码不引用。
- **关键不变量**：
  - `running` 先于第一次改动落盘，还没改就失败的不留记录（`runner.test.ts` 的“账本”一组）。
  - 查看与预演不改盘（`runner.test.ts`、`migrate.test.ts` 逐字节比整个目录）。
  - 账本写着 `applied` 时仍按数据判定（`runner.test.ts` 的“照样要做，再转换一次”）。

## 证据

- 批准依据：开发者 2026-12-24 的决定（建立统一的 `nbook migrate`，同时覆盖状态根与作品；作品有自己的清单与账本；世界日志转换收编为第 1 条；去掉 `nbook project convert-world`，不留别名）。
- 实现入口：[`runner.ts`](../../../packages/neuro-book/src/server/project-migrations/runner.ts)、[`migration.ts`](../../../packages/neuro-book/src/server/project-migrations/migration.ts)、[`migrations.ts`](../../../packages/neuro-book/src/server/project-migrations/migrations.ts)、[`0001-world-log-v3.ts`](../../../packages/neuro-book/src/server/project-migrations/0001-world-log-v3.ts)、[`ledger.ts`](../../../packages/neuro-book/src/server/state-migrations/ledger.ts)、[`migrate.ts`](../../../packages/neuro-book/src/cli/migrate.ts)
- 合同测试：[`runner.test.ts`](../../../packages/neuro-book/src/server/project-migrations/runner.test.ts)、[`migrate.test.ts`](../../../packages/neuro-book/src/cli/migrate.test.ts)、[`convert-world.test.ts`](../../../packages/neuro-book/src/server/project-migrations/convert-world/convert-world.test.ts)
- Smoke：[`migrate.test.ts`](../../../packages/neuro-book/src/cli/migrate.test.ts)“真实进程”一组
