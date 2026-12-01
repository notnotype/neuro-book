# w00037 t12 旧站数据导入：实施计划（草稿）

## 1. Context

**为什么做。** 新官方站（账号模块 `nb-site-identity`）要接替旧站 `neuro-book-site`，开发者定了“旧站数据不弃用”（t01 第 2 条）、“用户的数字 id 保留”（t01 第四轮第 2 条）。本 Task 交付两个一次性命令（只预检不写的 `legacy-precheck` 与导入 `legacy-import`）、合成旧库的测试、在真实快照上跑一次预检，以及交给 t13 的切换步骤。合同是 [`site.legacy-import`](../../../../../docs/specs/site/legacy-import.md)（`planned`，本 Task 实现并晋升）；相关 [`site.accounts`](../../../../../docs/specs/site/accounts.md)、[`site.operations`](../../../../../docs/specs/site/operations.md)。

**分量（开发者 2026-12-01）。** “旧站目前没人用，不用太复杂，业务目前都不是很重要。怎么简单怎么来。不要过度防御。”旧站 96 个账号、103 个注册码，没人在用；导入只跑一次，出了问题可以清空数据目录重来。所以计划只做必须的：用户名规则检查、一个事务、按旧表条数核对、时间写法、与旧站一致的哈希格式；“几乎不会发生”的情况不加检查，列在第 9 节的已知限制里。

**已定、不推翻的：**

- 旧站直接下线，切换时停掉，不准备退回旧站；快照在新站上线后留 90 天（开发者 2026-11-30、2026-12-01，t13 README）。一步上线（第 7 节）。
- llmlint 废弃：旧 OAuth 客户端、令牌、`/userinfo` 旧形状都不迁（t01）。
- 第一版不做市场与备份：工坊、云备份、设备码关联的数据不导入，留在快照里（2026-11-24 追认）。
- 对外的用户名是小写登录名，原样写法存在 `displayUsername`、不对外（t07 计划设计审查第 12 条）。
- 用户名不合新规则、转小写后重名的：由预检报出、不导入，不加改名机制；切换时报出就当场手工处理（第 7 节）。

**这次核实到的事实（只读结构与聚合，不读具体值）。** 快照 `.local/agent/works/w00037-official-site/tasks/t12-legacy-import/snapshot/site.db`：

| 项 | 结果 |
|---|---|
| 行数 | `User` 96、`RegistrationCode` 103、`InviteCode` 0、`PassportIdentity` 0；其余表（OAuth、设备码、工坊、备份等）不导入 |
| 时间列 | 全是文本，形如 `2026-07-31T12:34:56.789+00:00`；`RegistrationCode.expiresAt` 全空 |
| 用户 | `admin` 1、`user` 95，全部 `active`；id 从 1 起，有 2 个空洞；`sqlite_sequence` 的 `seq` 等于最大 id（`User`、`RegistrationCode` 都是） |
| 用户名 | 96 个全合新规则；转小写后重名 0 组；含大写字母的 16 个 |
| 密码哈希 | 96 个都有，全部 `scrypt:<32 位十六进制盐>:<128 位十六进制值>` |
| 显示名、资料 | 显示名无空值、最长 17；头像、网站、签名全为空串 |
| 注册码 | `maxUses` 全空（不限次）；3 个用过、17 个停用；创建者都是那个管理员；95 个用户引用了注册码、0 个悬空；`inviteCodeId` 全空 |

旧站源码（`notnotype/neuro-book-site@d1005bc4`，`gh api` 只读）：

- `server/utils/password.ts`：`scrypt(password, salt, 64)`，16 字节十六进制盐**按字符串**交给 scrypt，存 `scrypt:<盐>:<key.toString("hex")>`，与新站 `packages/nb-site-identity/src/password.ts` 的假设一致。规划时已在 Node 上用旧站这份文件生成样本，新站 `verifyPassword` 对正确密码为真、错误为假，`needsRehash` 为真；第 2 片把这一步固化成测试向量。
- 旧用户名规则 `^[A-Za-z0-9_-]+$`、3 到 32 个字符，旧登录按原样精确匹配（允许 `Bob` 与 `bob` 并存）；新规则 `^[A-Za-z0-9_.]{3,30}$`（`nb-site-identity-contract/src/field-rules.ts`）。
- 状态只有 `active`、`disabled`；角色只有 `admin`、`user`。

**工作方式。** 在 `.worktree/w00037-t12-legacy-import`（分支 `feat/w00037-t12-legacy-import`，从 master 开）里实现；Spec 与 Task 记录在主工作区 master 上改。

## 2. 技术选型

| 问题 | 选用 | 理由 |
|---|---|---|
| 读旧库 | `bun:sqlite`，`readonly: true` | 仓库已用；旧库是单文件 SQLite |
| 写新库 | 模块已有的 `IdentityConnection.write`，一个同步回调、一个事务 | 全有或全无由 SQLite 的事务给；与 `create-admin` 同一条路 |
| 时间换写法 | `libDate(Date.parse(旧值))`（`src/db/library-rows.ts`，即 `toISOString()`） | 新库按文字比较时间（`src/codes.ts` 的 `usableCodeSql`），必须与库的写法一致；解析不了时 `toISOString()` 抛 `RangeError`，事务不开始 |
| 校验用户名 | 合同包的 `parseUsernameInput` | 与注册同一份规则 |
| 命令行 | 入口已有的 commander 与 `SiteCommand`，两个命令名、入口不改（3.2） | `SiteCommand` 的注释已写明“t12 的导入” |

## 3. 关键设计

### 3.1 去向

旧库只读 `User`、`RegistrationCode`，另数 `InviteCode`、`PassportIdentity` 的行数（不为 0 就是预检问题，3.3）。

**`User` → `user`、`account`、`identity_profile`。**

| 旧列 | 新去向 | 写法 |
|---|---|---|
| `id` | `user.id` | 显式写入原值 |
| `username` | `user.username`、`user.displayUsername` | 前者 `parseUsernameInput(旧值)`；后者原样 |
| `displayName` | `user.name` | 原样；空串时取原样的用户名 |
| `passwordHash` | `account`（`providerId = 'credential'`、`password` 原样） | 空或空串时不建这一行；复用 `insertCredentialRow` |
| `avatarUrl` | `user.image` | 空串为 NULL，否则原样 |
| `bio`、`websiteUrl` | `identity_profile.bio`、`website` | 空串为 NULL，否则原样 |
| `role` | `user.role` | 原样 |
| `status` | `user.banned` | `disabled` 为 1，其余为 0 |
| `sessionVersion` | 不迁 | 所有人重新登录 |
| `lastLoginAt` | `identity_profile.last_login_at` | 换写法；空照空 |
| `createdAt`、`updatedAt` | `user.createdAt`、`updatedAt` | 换写法 |
| `registrationCodeId` | `identity_profile.registration_code_id` | 原 id（注册码的 id 也原样保留） |
| （无） | `user.email` = `u<id>@placeholder.invalid`，`identity_profile.email_pending = 1`，`emailVerified = 0` | 复用 `placeholderEmail`（`src/commands/create-admin.ts`） |
| （无） | 同意记录不建 | 导入的账号受同意门槛约束 |

**`RegistrationCode` → `identity_registration_code`。** `id`、`code`、`maxUses`、`usedCount`、`createdById → created_by`、`createdAt`、`disabledAt`、`expiresAt` 原样（时间换写法）；`note` 空串为 NULL；`lastUsedAt` 不迁（新表没有这一列）。

### 3.2 入口：不改

两个命令名，都只有一个位置参数（快照路径），用入口现有的 `exclusive` 占用方式，入口（`cli.ts`、`module.ts`、`module-command.ts`）不改。账号包 `IdentityCommand` 的失败类型放宽成 `{code: string; message: string; fields?: …}`，`CreateAdminFailure` 与导入的失败都是它的子类型。

### 3.3 `packages/nb-site-identity/src/legacy/`：读快照、预检、写入

三个文件，只给导入命令用（不从 `index.ts` 导出内部函数）。

**`snapshot.ts`。** 只读打开快照，按 3.1 列出的列 `SELECT` 两张表（用户按 id 升序），另做几句 `SELECT COUNT(*)`：`InviteCode`、`PassportIdentity` 的行数，以及写入后要核对的旧表条数 `sourceCounts`（用户数；`passwordHash` 非空且不是空串的用户数；注册码数；`registrationCodeId` 不为空的用户数）。打不开、不是 SQLite、缺表或缺列（`SQLiteError`）都回 `snapshot_unreadable`。读完关库。

**`precheck.ts`，纯函数。** 回 `{issues, counts, plan}`，有问题时 `plan` 为 null。问题只有三种：

| kind | 条件 |
|---|---|
| `username_invalid` | `parseUsernameInput` 回 `undefined` |
| `username_duplicate` | 转小写后重名；同组每个用户各一条 |
| `unsupported_data` | `InviteCode` 或 `PassportIdentity` 有行；`field` 写表名，带行数 |

用户名类的问题带 `id` 与原样的用户名，给部署的人认人。`plan` 是已转换好的目标行；条数的基准是 `sourceCounts`，不由转换代码自己算。

**`write.ts`，同步。** `writeLegacyImport(tx, plan, sourceCounts, nowMs, hooks?)`：

- 开头在同一个事务里查 `user` 表为空，否则抛 `TargetNotEmpty`（命令换成 `target_not_empty`）。
- 照外键先后插入：`user`（`library-rows.ts` 新加的 `insertImportedUserRow`，3.4）→ `identity_registration_code` → `identity_profile` → `account`。插完用户行后调一次 `hooks?.afterUsers?.()`（产品不传；包内测试用它在中途抛错）。
- 写完按 `sourceCounts` 逐项对新表 `SELECT COUNT(*)`（`user`、`identity_profile`；`account WHERE providerId = 'credential'`；注册码表；`identity_profile WHERE registration_code_id IS NOT NULL`），任一项不等就抛错，事务回滚，命令以 `internal` 退出。
- id 显式写原值，SQLite 自己把 `sqlite_sequence` 提到最大 id，不另改序号（第 9 节）。

### 3.4 `library-rows.ts`：导入用的用户行

```ts
export interface ImportedUserRow extends Omit<NewUserRow, "now"> {
    readonly id: number;
    readonly image: string | null;
    readonly banned: boolean;
    readonly createdAtMs: number;
    readonly updatedAtMs: number;
}
export function insertImportedUserRow(tx: IdentityTx, row: ImportedUserRow): void;
```

列与 `insertUserRow` 相同，多写 `id`、`image`、`banned` 与两个时间，不改 `insertUserRow`。照文件头的约定（`library-rows.ts:1-8`）在 `library-rows.test.ts` 加一条存法契约：同一份账号（带头像、封禁）经库写入与经 `insertImportedUserRow` 写入，逐列比原始行，再经库读回。库那一侧用 `internalAdapter.createUser` 直接带 `banned: true` 建（admin 插件的 `banUser` 会写 `banReason`，逐列比较对不上）。

### 3.5 `packages/nb-site-identity/src/commands/legacy-import.ts`：命令

`legacy-precheck <snapshot>` 与 `legacy-import <snapshot>`，都是 `access: "exclusive"`（入口现有的占用方式：取锁、建库、跑迁移；预检也会建出空库，无所谓；服务在跑时得 `data_dir_busy`）。两个命令共用下面的步骤，预检做到第 2 步为止。

1. 读快照；读不了 → `snapshot_unreadable`。
2. 预检。每个问题一行日志 `legacy_import.issue`（`kind`、`id`、用户名或表名与行数），再一行 `legacy_import.counts`（各类条数）；有问题 → `precheck_failed`。
3. `legacy-precheck` 到此以 0 退出。
4. 看一次 `signal`，已 abort 就 reject（与 `create-admin` 相同）；然后 `conn.write((tx) => writeLegacyImport(...))`。`TargetNotEmpty` 换成 `target_not_empty`；别的错误照旧抛给入口（`internal`，事务已回滚）。
5. 一行日志 `legacy_import.done`（各类条数），返回 `undefined`。

日志与标准输出里没有密码哈希与码；用户名只出现在问题行里。

### 3.6 测试夹具：合成旧库

两份，各带一份旧站的建表语句：`packages/nb-site-identity/src/testing/legacy-snapshot.ts`（包内）与 `packages/nb-site-contract-tests/src/testing/legacy-snapshot.ts`（合同测试只能依赖合同包）。建表语句取快照的 `SELECT sql FROM sqlite_master …`（只有结构），文件头写明来源。`legacyHash(password)` 照抄旧站 `hashUserPassword`、注明出处；时间照旧站写成 `YYYY-MM-DDTHH:MM:SS.sss+00:00`。用户名、密码、码全是编的。

## 4. Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/site/legacy-import.md` | owners 改为 `nb-site-identity`（命令经 `nb-site` 提供）；术语去掉“报告”，预检是 `legacy-precheck` 命令；不承诺里加：GitHub 身份与邀请码不导入（快照里有就预检失败）、旧站删过最新一行时的序号不接、长于 128 个码点的旧密码；输入一节写两个命令 `legacy-precheck <快照路径>`、`legacy-import <快照路径>`（导入先做同样的预检），前提改成“账号模块的库里没有账号”；去向表删 GitHub 身份一行与邀请码、邀请人，补时间换成到毫秒的 UTC 写法、空串存为空、码的 id 原样、`lastUsedAt` 不迁；输出 1 改成预检把条数与问题（不合规则的用户名、转小写重名、不支持的数据）打到输出，删“指向不存在用户的 GitHub 身份与码的使用关系”；输出 4 删 GitHub 登录那半句；输出 9 改成“写完按快照逐类核对条数，不等时回滚（按输出 3）；输出里不含密码哈希与码”；副作用改成只写数据目录；失败表删 `count_mismatch`（归 `internal`），`target_not_empty` 的补救改成“把账号模块的库（`identity.db` 与同名的 `-wal`、`-shm`）挪走后重跑，不要换整个数据目录”；验收 1 删“只有 GitHub 身份的用户”，验收 3 改成“导入中途出错：库里没有账号，重跑成功”；实现后补实现合同与证据，`status` 改 `implemented` |
| `docs/specs/site/operations.md` | 命令表加两行 `legacy-precheck`、`legacy-import` |
| `docs/specs/site/accounts.md` | 输出 18 的“（planned）”随导入实现去掉 |
| `packages/nb-site-identity/src/password.ts` 文件头 | “没有对照旧站源码”一段改成已对照（旧站 `server/utils/password.ts@d1005bc4`，测试向量在 `password.test.ts`） |
| t12 README | 范围去掉“退回的步骤”与报告；授权一句改成已取得；链接本计划；完成后写结果 |
| t13 README | 加“来自 t12”的切换步骤（第 7 节） |
| Work README | 第 52 行“旧站不合规则的用户名”改成快照里 0 个、处理规则见 t12 |

## 5. 切片

每片在 worktree 里提交；Spec 与 Task 记录在主工作区 master 上改、单独提交。

1. **合同与合同测试（先失败）。** 主工作区改 `legacy-import.md`、`operations.md`（status 仍 `planned`）；worktree 写合同测试的夹具（3.6）与 `src/legacy-import.test.ts`（第 6 节的合同用例），这片结束时它们因命令不存在而失败。
   验证：`bun run --cwd packages/nb-site-contract-tests typecheck`；`bun run docs:check`、`bun run governance:check`（主工作区）。
2. **旧站哈希的测试向量。** 用旧站 `password.ts@d1005bc4` 在 Node 上生成两份样本（ASCII、含非 ASCII 与表情），命令与 Node 版本写进 `password.test.ts` 的注释；断言新站 `verifyPassword` 对正确密码为真、错一个字符为假、`needsRehash` 为真。对不上时只改 `password.ts`。
   验证：`bun run test:affected --package nb-site-identity --typecheck`。
3. **读快照、预检、写入与两个命令（3.2 到 3.5）。** 包内用例见第 6 节；`index.ts` 导出命令、`nb-site-server/src/modules.ts` 登记；第 1 片的合同用例全部通过。
   验证：`bun run test:affected --package nb-site-identity --package nb-site-server --with-consumers --typecheck`；`bun run --cwd packages/nb-site-contract-tests test src/legacy-import.test.ts`。
4. **真实快照预检、交接、晋升与审查。** 按第 7 节在本机对真实快照跑 `legacy-precheck`，证据只记条数与退出码；t13 README 写切换步骤；`legacy-import.md` 补实现合同与证据、`implemented`，`accounts.md`、`password.ts` 文件头、Work README。实现审查按普通审查（Sonnet，后端）：开发者把这次导入定为低风险、出错可清空重来。
   验证：`bun run docs:check`、`bun run governance:check`；合入前 `bun run test:affected --since master --typecheck`，再跑一次 `src/operations.test.ts`（入口登记了新命令）。

## 6. 验收映射与用例

**合同用例**（`nb-site-contract-tests/src/legacy-import.test.ts`，真实 `nb-site` 进程，只经命令行与 HTTP；建库、导入、起服务放 `beforeAll`）：

| 用例 | 覆盖 |
|---|---|
| 合成旧库导入后，原密码与大小写不同的用户名都能登录；`me` 的邮箱待补为真、受同意门槛约束 | 输出 4、验收 1、Smoke |
| 停用的账号登录得 `account_banned`；管理员仍是管理员 | 输出 5 |
| 用完的、停用的、过期的码注册得 `registration_code_invalid`；剩两次的码能用两次、第三次被拒 | 输出 6 |
| id 等于旧 id（含空洞）；之后注册的 id 大于所有旧 id | 输出 7 |
| 占位邮箱加正确密码登录得 `invalid_credentials` | 输出 8 |
| 先 `create-admin` 再导入得 `target_not_empty` | 输出 2 |
| 旧库里有 `Bob` 与 `bob`、一个含 `-` 的用户名：`legacy-precheck` 以非零码退出、输出里列出这三个用户名；随后`legacy-import` 也以 `precheck_failed` 退出、库里没有账号 | 输出 1、2，验收 2 |

**包内用例**（`nb-site-identity`，第 3 片）：

- 预检：三种 kind 各一条；干净的夹具 0 个问题；`sourceCounts` 在一个各项都不为 0 的夹具上等于手数的条数。
- 读快照：随机字节的文件得 `snapshot_unreadable`。
- 写入：完整导入后逐表核对 3.1 的去向（含时间换成 `toISOString()` 的写法、空显示名取用户名、空串为 NULL、停用对应封禁）。
- 中途失败（输出 3、验收 3）：`afterUsers` 抛一次错，账号模块的几张表都是 0 行；同一个库再导入一次成功。
- 输出 9：日志里搜不到夹具的密码哈希与码。
- `library-rows.test.ts` 的存法契约一条（3.4）。

## 7. 验证与切换

**合同测试**是主证据；合成旧库由测试自己用 `bun:sqlite` 建在沙箱根下（输入文件，不碰被测服务的库）。

**真实快照只跑 `legacy-precheck`**（第 4 片）：在 `.local/agent/works/w00037-official-site/tasks/t12-legacy-import/` 下建一个空的临时数据目录（绝对路径，`mkdir -m 700`），配置的环境变量写在命令前，`bun --no-env-file packages/nb-site-server/src/main.ts legacy-precheck <快照的绝对路径>`。期望 0 个问题、以 0 退出、条数与第 1 节一致。数据目录里只会有迁移后的空库，用完删掉。不在本机建含真实数据的库。

**交给 t13 的切换步骤**（一步上线，写进 t13 README）：

1. 停旧站。
2. 用旧站自己的镜像起一次性容器取最后一份快照（停了以后 `docker exec` 进不去，主机上没有 `sqlite3`）：

   ```sh
   IMG=$(docker inspect neuro-book-site-site-1 --format '{{.Config.Image}}')
   cd /srv/neuro-book-site && docker compose stop
   install -d -m 700 -o "$(stat -c %u data/site.db)" -g "$(stat -c %g data/site.db)" /srv/neuro-book-site/final
   docker run --rm --network none --user "$(stat -c %u:%g data/site.db)" \
     -v /srv/neuro-book-site/data:/data:ro -v /srv/neuro-book-site/final:/out \
     --entrypoint node "$IMG" -e '
       const {DatabaseSync} = require("node:sqlite");
       const src = new DatabaseSync("/data/site.db", {readOnly: true});
       src.exec("VACUUM INTO '\''/out/site-final.db'\''"); src.close();'
   ```

   传到新主机，放进一个对镜像的 `bun` 用户（uid 1000）可读的目录；这份也是保留 90 天的快照。
3. `legacy-precheck`：

   ```sh
   docker run --rm --network none --env-file <与 Compose 同一份环境> \
     -v <新站数据目录>:/data -v <快照目录>:/legacy:ro <新站镜像> legacy-precheck /legacy/site-final.db
   ```

   报出问题（多半是最后几天新注册的不合规用户名）就当场处理：在快照的副本上手工改掉或删掉那几行再预检。没人在用，不重新起旧站。
4. `legacy-import` 导入。新站的数据目录是第一次部署、空的；导入之前不跑 `create-admin`（建过账号会得 `target_not_empty`，补救见 Spec 失败表）。
5. 起新站，就绪检查 200；旧站管理员用原密码登录一次（之后按同意门槛补交同意）；切站点域名与遥测写入口的域名。

**明确不验证的：** 真实 GitHub 账号登录（不导入）；容器里跑命令的权限与挂载（t13 在新主机上先拿合成库试一次）。

## 8. 测试分工

不分：合同用例由第 1 片照 Spec 先写，包内用例随各片写。没有界面改动。

## 9. 不做与已知限制

**不做：** 会话、设备码与令牌、OAuth 客户端与令牌、工坊、备份的导入；GitHub 身份与邀请码的导入（快照里都是 0 行，有就预检失败）；增量或重复导入；自动改名；导入写审计记录；报告文件（结果只在日志里）；码的 `lastUsedAt` 与 `sessionVersion`。

**已知限制**（快照里都不出现，或出错可清空重来）：

- 序号不接旧序号：旧站若删过最新的一行，那个 id 会再发一次。快照里两张表的序号都等于最大 id。
- 旧密码上限仍是 128 个码点（旧站登录收到 200 个码元）：超过的人找管理员用 `create-admin` 重置。
- 目标只查 `user` 表为空：建过账号又删掉、只留下审计记录或序号的库不会被拦。
- 时间按 `Date.parse` 解析：不带偏移的写法（`CURRENT_TIMESTAMP` 写的）会按进程所在时区解析；快照里 0 个。
- 不核对旧库的迁移账本、`quick_check` 与值的存储类型；角色、状态、资料字段与码的备注、次数照原样写，不合新表约束时插入失败、事务回滚、命令以 `internal` 退出。
- 哈希格式不在预检里查，由第 2 片的测试向量保证与旧站一致。
- 断电时刚提交的导入可能丢（库是 WAL 加 `synchronous = NORMAL`）：重新导入即可。

## 10. 要开发者定的事

无：开发者 2026-12-01 的简化要求已把原先的三条（本机演练、一步还是两步上线、停机后预检报出问题怎么办）一并定了，见第 7 节。

## 设计审查的处理（2026-12-01）

审查报告：`/tmp/review-w00037-t12-design/report-opus.txt`（Opus，14 条：重要 7、建议 7）。逐条对照仓库核实，14 条都成立。随后开发者 2026-12-01 要求简单，被简化取消的条目改判为“成立但接受取舍”。

| 编号 | 归类 | 怎么处理 |
|---|---|---|
| 1 | 成立，要改（部分接受取舍） | 第 7 节切换步骤 2 保留一次性容器取最后一份快照；热日志检查、`integrity_check` 与两边 sha256 删掉：成立但接受取舍，开发者 2026-12-01 要求简单 |
| 2 | 成立但接受取舍：开发者 2026-12-01 要求简单 | 不写报告文件，`O_EXCL`、`O_NOFOLLOW`、落点检查都不需要 |
| 3 | 成立但接受取舍：开发者 2026-12-01 要求简单 | 不设 `synchronous = FULL`，没有 `committed`、`write_failed`、`imported_report_failed`；提交之后照 `create-admin` 的做法；断电丢失列为已知限制 |
| 4 | 成立，要改（部分接受取舍） | 合同层按时间杀进程的用例删掉（照改）；包内逐表 `SIGKILL` 子进程也不做，改成钩子中途抛错一次核对库为空：成立但接受取舍 |
| 5 | 成立，要改（部分接受取舍） | 一步上线照改；`target_not_empty` 的补救改成挪走 `identity.db` 与 `-wal`、`-shm` 照改；空库检查只查 `user` 表：成立但接受取舍，列为已知限制 |
| 6 | 成立，要改 | 写入后按旧表直接 `COUNT(*)` 的条数核对（3.3），`ImportPlan` 不带应写条数；少一行 `ImportPlan` 的专门用例不做：成立但接受取舍 |
| 7 | 成立但接受取舍：开发者 2026-12-01 要求简单 | 核对脚本与本机演练甲、乙都删掉，真实快照只跑预检；生产证据是导入自带的条数核对与旧站管理员原密码登录一次 |
| 8 | 成立但接受取舍：开发者 2026-12-01 要求简单 | 时间只转 `toISOString()`，不做严格匹配、往返校验与值类型检查；列为已知限制 |
| 9 | 成立但接受取舍：开发者 2026-12-01 要求简单 | 不改 `sqlite_sequence`，列为已知限制 |
| 10 | 成立但接受取舍：开发者 2026-12-01 要求简单 | `access: "none"` 与 `dataDir` 整个取消，用现有的 `exclusive`；`IdentityCommand` 的失败类型放宽照改（3.2） |
| 11 | 成立，要改（部分接受取舍） | 用户行的存法契约与 `createUser` 带 `banned: true` 照改（3.4）；GitHub 身份不导入，`insertSocialAccountRow` 不做：成立但接受取舍 |
| 12 | 成立但接受取舍：开发者 2026-12-01 要求简单 | 停机后预检报出问题当场手工处理，不重新起旧站（第 7 节） |
| 13 | 成立但接受取舍：开发者 2026-12-01 要求简单 | 演练只剩真实快照预检，仍用绝对路径与 `0700` 目录，用完删；登录探测不做 |
| 14 | 成立但接受取舍：开发者 2026-12-01 要求简单 | GitHub 身份不导入，Spec 输出 4 删掉 GitHub 登录，不需要补这条例外 |

审查对原第 10 节的意见（用户名、旧密码上限、本机演练）随这次简化一并定了：用户名照旧报出不导入；旧密码上限不改、列为已知限制，原第 4 片与前端改动删掉；本机只跑预检。主会话随后把 `--dry-run` 选项改成两个命令名（`legacy-precheck`、`legacy-import`），入口不改，原第 2 片删掉。
