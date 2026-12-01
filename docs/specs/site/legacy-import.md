---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: site.legacy-import
owners:
  - nb-site-identity
---

# 官方站：旧站数据导入

## 目标与非目标

给部署的人：把旧官方站（`neuro-book-site`）数据库快照里的账号与注册码一次性导入新站的空库。导入之后账号的行为见 [`site.accounts`](accounts.md)。

不承诺：

- 不导入会话、设备码与它的令牌、旧的 OAuth 客户端与令牌、工坊、备份；它们留在旧站的快照里。
- 不做增量导入、不做双向同步：只在空库上跑一次。
- 不改旧站的快照。
- 不替不合规则的用户名自动改名。
- 不导入 GitHub 身份与邀请码：旧站最后的快照里两者都是 0 行；快照里有这两类数据时预检报“不支持”。
- 旧站删过 id 最大的那个账号时，新站之后发的 id 可能重用那个 id：序号只接到导入的最大 id。
- 长于 128 个码点的旧密码导入后登录不了（新站的上限，见 [`site.accounts`](accounts.md) 的字段规则），这样的用户找管理员重置。

## 术语与参与者

- **快照**：旧站停止写入后取的数据库文件。
- **预检**：只读快照、不写新库的一遍检查。

## 输入与前置条件

命令由进程入口 `nb-site` 提供，两个：`legacy-precheck <快照路径>`、`legacy-import <快照路径>`；导入先做同样的预检。导入要求账号模块的库里没有账号；服务没有在这个数据目录上运行。

旧库到新库的去向：

| 旧数据 | 去向 |
|---|---|
| 用户的 id、角色、状态、创建时间、更新时间、最后登录时间 | 原样；状态“停用”对应封禁；时间换成到毫秒的 UTC 写法 |
| 用户名 | 登录用的用户名取小写；原样的写法保留为“用户名的显示写法” |
| 显示名、头像、网站、签名 | 原样；显示名为空时取用户名；空串存为空 |
| 邮箱 | 旧库没有；填 `u<id>@placeholder.invalid`，并标记“邮箱待补” |
| 密码哈希 | 原样；没有密码的账号仍没有密码 |
| 会话版本号 | 不迁：所有人重新登录 |
| 注册码 | id、码、可用次数、已用次数、过期时间、停用时间、备注、创建者，原样；备注为空串时存为空；最后使用时间不迁 |
| 用户用了哪个注册码 | 原样 |
| 同意记录 | 旧库没有；导入的账号都没有同意记录 |

## 输出与可观察行为

1. **预检。** 预检不往账号模块的库写账号，在输出里列出：各类数据的条数；不合 [`site.accounts`](accounts.md) 用户名规则的用户（过短、过长、含不允许的字符）；转小写后重名的用户；快照里有 GitHub 身份或邀请码（不支持）。有上述任一项时以非零码退出。
2. **导入的前提。** 账号模块的库里已有账号、预检有问题、快照读不了时，导入不写任何东西，以非零码退出并说明原因。
3. **全有或全无。** 导入要么全部写入，要么新库保持空：中途失败之后数据目录里没有半份数据，可以直接重跑。
4. **账号可登录。** 导入之后，每个有密码的旧账号用原用户名（不分大小写）与原密码能登录（上限见“不承诺”）。登录后它们受同意门槛约束（[`site.accounts`](accounts.md) 输出 10），资料里“邮箱待补”为真。
5. **状态原样。** 旧站里停用的账号导入后不能登录；管理员仍是管理员。
6. **码的状态原样。** 用完的、停用的、过期的注册码导入后仍不能用；还有剩余次数的码剩余次数不变。
7. **id 不变并接着发。** 每个账号的 id 等于旧 id；导入之后新注册的账号 id 大于所有旧 id。
8. **占位邮箱不参与认人。** 占位邮箱不能用来登录，也不与任何上游给的邮箱相撞；用户补填真实邮箱之后标记消失。
9. **核对。** 导入写完后按快照逐类核对条数，不等时导入失败、按输出 3 回滚。预检与导入都在日志里写一行快照里各类数据的条数，导入成功后再写一行导入的条数；每个预检问题一行，带账号 id 与原样的用户名，或不支持的表名与行数。日志里没有密码哈希与码。

## 状态与转换

账号模块的库：没有账号 → 已导入。没有中间状态对外可见。预检与导入都会让入口照常建库、执行迁移（[`site.operations`](operations.md) 输出 2）。

时序与寿命：

- 导入期间与导入之前，服务不在这个数据目录上运行；导入成功之后才启动服务。
- 同一个快照重跑预检，输出的问题与条数相同。

## 副作用与数据

- 只写配置里的数据目录；快照以只读方式打开。

## 失败与恢复

| 码 | 含义 | 部署的人怎么办 |
|---|---|---|
| `snapshot_unreadable` | 快照打不开或不是旧站的库 | 重新取快照 |
| `precheck_failed` | 预检发现问题 | 按输出处理快照副本里的数据后重跑 |
| `target_not_empty` | 账号模块的库里已有账号 | 把账号模块的库（`identity.db` 与同名的 `-wal`、`-shm`）挪走后重跑，不要换整个数据目录 |

## 边界与兼容

- 只认旧站最后一个版本的库结构；读不出要用的表与列时按 `snapshot_unreadable` 处理。
- 快照里的密码哈希与码是敏感数据：命令不把它们写进日志与标准输出。

## 验收与 Smoke

1. 合成一个旧库：有密码的用户、停用的用户、id 有空洞、一个用完的注册码与一个还剩两次的注册码。导入后逐项符合输出 4 到 7。
2. 合成的旧库里有 `Bob` 与 `bob`：预检失败并在输出里列出这两个用户，导入不写入。
3. 导入中途出错：库里没有账号，重跑成功。

Smoke：合同测试包里用合成旧库导入后登录的用例。

## 实现合同

- 公开入口：程序 `nb-site` 的子命令 `legacy-precheck`、`legacy-import`（由 `@notnotype/nb-site-identity` 的 `legacyPrecheckCommand`、`legacyImportCommand` 登记，`nb-site-server/src/modules.ts` 接进入口，占用方式是 `exclusive`）。日志事件：`legacy_import.issue`（`kind`，加 `id` 与 `username`，或 `field` 与 `rows`）、`legacy_import.counts` 与 `legacy_import.done`（`users`、`usersWithPassword`、`registrationCodes`、`usersWithRegistrationCode`）。
- owner 是 `nb-site-identity`；读快照用 `bun:sqlite` 只读打开，写入只经账号模块自己的连接，不依赖别的模块。
- 写入是一个写事务：先查 `user` 表为空，写完按旧表上数的条数逐项核对，任一处出错整个事务回滚。
- 导入的账号行与库自己建的账号逐列一致（`library-rows.test.ts` 的存法契约）；时间换成库的写法，因为库按文字比较时间。

## 证据

- 批准依据：[官方站重写](../../proposals/official-site-rewrite.md)、[ADR 0060](../../adr/0060-official-site-identity-on-better-auth.md)
- 实现入口：[`packages/nb-site-identity/src/commands/legacy-import.ts`](../../../packages/nb-site-identity/src/commands/legacy-import.ts)
- 合同测试：[`packages/nb-site-contract-tests/src/legacy-import.test.ts`](../../../packages/nb-site-contract-tests/src/legacy-import.test.ts)、[`packages/nb-site-identity/src/legacy/write.test.ts`](../../../packages/nb-site-identity/src/legacy/write.test.ts)、[`packages/nb-site-identity/src/legacy/precheck.test.ts`](../../../packages/nb-site-identity/src/legacy/precheck.test.ts)
- Smoke：[`packages/nb-site-contract-tests/src/legacy-import.test.ts`](../../../packages/nb-site-contract-tests/src/legacy-import.test.ts)
