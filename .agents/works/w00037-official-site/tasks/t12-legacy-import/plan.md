# w00037 t12 旧站数据导入：实施计划（草稿）

## 1. Context

**为什么做。** 新官方站（账号模块 `nb-site-identity`）要接替旧站 `neuro-book-site`，开发者定了“旧站数据不弃用”（t01 第 2 条）、“用户的数字 id 保留”（t01 第四轮第 2 条）。本 Task 交付一次性的预检与导入两个命令、合成旧库的测试、在生产快照上的演练与核对，以及交给 t13 的切换步骤。合同是 [`site.legacy-import`](../../../../../docs/specs/site/legacy-import.md)（`planned`，本 Task 实现并晋升）；相关 [`site.accounts`](../../../../../docs/specs/site/accounts.md)、[`site.admin`](../../../../../docs/specs/site/admin.md)、[`site.operations`](../../../../../docs/specs/site/operations.md)。

**已定、不推翻的：**

- 旧站直接下线，切换时停掉，不准备退回旧站；快照在新站上线后留 90 天（开发者 2026-11-30、2026-12-01，t13 README）。
- llmlint 废弃：旧 OAuth 客户端、令牌、`/userinfo` 旧形状都不迁（t01）。
- 第一版不做市场与备份：工坊、云备份、设备码关联的数据不导入，留在快照里（2026-11-24 追认）。
- 对外的用户名是小写登录名，原样写法存在 `displayUsername`、不对外（t07 计划设计审查第 12 条）。
- 用户名不合新规则、转小写后重名的：照 Spec 由预检报出、不导入，不加改名机制（主会话 2026-12-01 按起草者与审查者的推荐定，见第 10 节末“已定”）。

**这次核实到的事实（只读结构与聚合，不读具体值）。**

快照 `.local/agent/works/w00037-official-site/tasks/t12-legacy-import/snapshot/site.db`（只读打开）：

| 项 | 结果 |
|---|---|
| 行数 | `User` 96、`RegistrationCode` 103、`InviteCode` 0、`PassportIdentity` 0；不导入的表：`OAuthClient` 1、`OAuthAccessToken` 41、`OAuthAuthorizationCode` 61、`PassportDeviceCode` 354、`PassportToken` 73、`PassportAuthorization` 30、`WorkshopItem` 2、`ItemVersion` 2、`InstanceBackup` 1，点赞、收藏、评论、举报 0 |
| 结构版本 | `_prisma_migrations` 10 条，最后一条 `20260814000000_oauth_provider`，全部 finished、没有 rolled back；与旧站仓库 `master`（`d1005bc4`，2026-08-15）的 `prisma/migrations` 一一对应 |
| 外键 | `PRAGMA foreign_key_check` 无违反 |
| 时间列 | 全是文本，形如 `2026-07-31T12:34:56.789+00:00`（到毫秒、偏移恒为 `+00:00`）；没有整数时间，不合这个写法的 0 个。`RegistrationCode.expiresAt` 全空。注意建表语句里 `createdAt` 等列带 `DEFAULT CURRENT_TIMESTAMP`（`User` 两处、另三张表各一处），绕过 Prisma 插入的行会是 `2026-07-22 09:07:24` 这种没有 `T`、没有偏移的写法；四张表都不是 STRICT 表，值的存储类型不受约束（快照里整数列存成别的类型的 0 个、`usedCount < 0` 的 0 个） |
| 用户 | 角色与状态：`admin`/`active` 1，`user`/`active` 95；没有 `disabled`。id 从 1 起，最大 id 以下有 2 个空洞 |
| 序号 | `sqlite_sequence` 里 `User`、`RegistrationCode` 的 `seq` 与各自最大 id 相等；`InviteCode`、`PassportIdentity` 没有行（“没有那一行”是真实情况） |
| 用户名 | 96 个全合新规则（长度 3–10 的 84、11–20 的 12；无不许的字符）；转小写后重名 0 组；含大写字母的 16 个 |
| 密码哈希 | 96 个都有；全部 `scrypt:` 前缀、恰好两个冒号；盐全是 32 位小写十六进制，值全是 128 位小写十六进制 |
| 显示名 | 无空值、无超过 50 的（最长 17）、无控制字符、无孤立代理项、无首尾空白；与用户名相同的 47 个 |
| 头像、网站、签名 | 96 个全为空串 |
| `sessionVersion > 1` | 1 个（不迁） |
| 注册码 | `maxUses` 全空（不限次）；`usedCount` 与引用它的用户数逐个相等，3 个用过、100 个没用过；创建者全部存在、只有 1 个人、是管理员；停用 17 个；`lastUsedAt` 有值 3 个；备注都非空、最长 2；码长全是 16，字符集是字母数字加 `-`、`_`，无首尾空白，不分大小写也无重复 |
| 用户引用的码 | 95 个用户有注册码、0 个悬空；管理员那 1 个没有；`inviteCodeId` 全空 |
| 保留表对用户的引用 | 工坊条目与备份引用的用户都在（各 1 个用户） |

旧站源码（`notnotype/neuro-book-site@d1005bc4`，`gh api` 只读）：

- `server/utils/password.ts`：`salt = randomBytes(16).toString("hex")`，`scrypt(password, salt, 64)`，盐**按字符串**交给 scrypt（UTF-8 字节，不解十六进制），存 `scrypt:<盐>:<key.toString("hex")>`。与新站 `packages/nb-site-identity/src/password.ts:1-20` 的假设一致。规划时已用旧站这份文件在 Node v26.13.0 上生成两个合成样本（ASCII 与含 `ü🙂` 的密码），新站 `verifyPassword` 对正确密码为真、错误为假，`needsRehash` 为真（旧站容器是 Node v24，scrypt 缺省参数相同）。第 3 片把这一步固化成测试向量。
- `shared/auth-schema.ts`：旧用户名 `trim().min(3).max(32).regex(/^[A-Za-z0-9_-]+$/)`；新规则是 `^[A-Za-z0-9_.]{3,30}$`（`packages/nb-site-identity-contract/src/field-rules.ts:31-36`）。旧登录按原样精确匹配用户名（`server/api/auth/login.post.ts` 的 `findUnique({where: {username}})`），所以旧站允许 `Bob` 与 `bob` 并存。GitHub 注册给的建议用户名把非法字符换成 `-`（`server/utils/github-oauth.ts` 的 `suggestUsername`）。
- 旧密码上限：登录与改密码 `max(200)`（UTF-16 码元），注册与改密码的新密码 `min(8)`，管理员脚本至少 16、没有上限（但旧站登录同样卡在 200，超过 200 的人在旧站本来就登录不了）。新站登录与旧密码现在只收至多 128 个码点（`field-rules.ts:63-68` 的 `existingPattern`）；改成 200，见 3.9。
- 管理员脚本（`scripts/admin-password.ts`、`init-db.ts`）建的用户名只去首尾空白、不过正则，所以以后可能出现的不合规用户名不止 `-`、31 到 32 个字符、大小写重名三种；预检会把它们报出来（3.3）。
- 状态只有 `active`、`disabled`（`server/utils/admin-dto.ts`）；封禁是 `status → disabled` 加 `sessionVersion + 1`。角色只有 `admin`、`user`。
- `PassportIdentity.providerUserId` 是 GitHub 数字 id 的字符串，`providerUsername` 是 GitHub 登录名（`github-oauth.ts` 注释）。

**工作方式。** 在 `.worktree/w00037-t12-legacy-import`（分支 `feat/w00037-t12-legacy-import`，从 master 开，照 `docs/standards/repository-workflow.md`）里实现；Spec 与 Task 记录在主工作区 master 上改。演练的数据只放 `.local/agent/works/w00037-official-site/tasks/t12-legacy-import/` 下（git 忽略），见第 7 节。规划阶段没有按 implementation-planning 第 2 步请子代理出独立设计，主会话定稿前可以补。

## 2. 技术选型

| 问题 | 选用 | 理由 | 否决 |
|---|---|---|---|
| 读旧库 | `bun:sqlite`，`readonly: true` 再 `PRAGMA query_only = 1` | 仓库已用；旧库是 SQLite，`journal_mode=delete` 的单文件 | Prisma 客户端：要引旧站的生成代码与依赖，只为读四张表 |
| 写新库 | 模块已有的 `IdentityConnection.write`（`packages/nb-site-identity/src/db/connection.ts`），一个同步回调、一个 `BEGIN IMMEDIATE` 事务 | 全有或全无由 SQLite 的事务给；与 `create-admin` 同一条路 | 分批提交：做不到“新库保持空” |
| 时间换写法 | 旧值先按 `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+00:00$` 严格匹配（且 `typeof` 是 `text`），再 `Date.parse` 后 `libDate`（`toISOString()`，`src/db/library-rows.ts:13-15`），最后 `libDateMs(libDate(ms))` 往返校验；不合的是预检问题 `date_invalid` | 新库按文字比较时间（`src/codes.ts:43-48` 的 `usableCodeSql`），必须是同一种写法；不带偏移的写法（`CURRENT_TIMESTAMP` 写的）交给 `new Date()` 会按进程所在时区解析、随容器的 `TZ` 变而不报错；正则限定四位年份，也挡住五位数年份（`toISOString()` 会写成 `+010000-…`，文字比较时排在 `2026…` 之前） | 宽松地 `new Date(text)`：上面两种情况都会悄悄写错；按 UTC 收 `CURRENT_TIMESTAMP` 的写法：快照里 0 个，窄场景不加规则，报出来个案处理 |
| 校验用户名、显示名、网址 | 合同包的 `parseUsernameInput`、`DISPLAY_NAME`、`isWebUrl`、`BIO`、`codePointLength`（`field-rules.ts`） | 与注册、改资料同一份规则 | 另写一份 |
| 哈希格式判断 | `password.ts` 现有的解析（导出一个 `passwordFormat(stored)`，只回格式名） | 预检与登录认同一种格式 | 预检里另写正则 |
| 文件摘要 | `node:crypto` 的 `createHash("sha256")` 流式读快照 | 内置 | 无 |
| 命令行 | 入口已有的 commander 与 `SiteCommand`（`packages/nb-site-server/src/cli.ts`、`src/module.ts:153-173`，类型在 165-173） | `SiteCommand` 的注释已写明“t12 的导入” | 单独的脚本：`site.legacy-import` 要求由进程入口提供 |
| 报告的 schema | TypeBox，放合同包 | 合同测试只认合同包；换语言重写时照样能核报告 | 只在 Spec 里写字段：合同测试要各自猜形状 |

## 3. 关键设计

### 3.1 去向表（对着快照的真实结构）

旧库只读 `User`、`RegistrationCode`、`InviteCode`、`PassportIdentity` 与 `_prisma_migrations`，其余表只数行数写进报告的“留在快照里”一栏。

**`User` → `user`（库的表）、`account`、`identity_profile`。**

| 旧列 | 新去向 | 写法 |
|---|---|---|
| `id` | `user.id` | 显式写入原值 |
| `username` | `user.username`、`user.displayUsername` | 前者 `parseUsernameInput(旧值)`（合规则才有值，否则是预检问题）；后者原样 |
| `displayName` | `user.name` | 原样；空串时取原样的用户名 |
| `passwordHash` | `account`（`providerId = 'credential'`、`accountId = String(id)`、`password` 原样） | 为空时不建这一行；非空但不是旧站格式是预检问题 |
| `avatarUrl` | `user.image` | 空串为 NULL；非空要合 `isWebUrl`，否则预检问题 |
| `bio`、`websiteUrl` | `identity_profile.bio`、`website` | 空串为 NULL；签名至多 200 个码点、网址合 `isWebUrl`，否则预检问题 |
| `role` | `user.role` | `admin`、`user` 原样；别的值是预检问题 |
| `status` | `user.banned` | `active` 为 0、`disabled` 为 1；`banReason`、`banExpires` 为 NULL；别的值是预检问题 |
| `sessionVersion` | 不迁 | 所有人重新登录 |
| `lastLoginAt` | `identity_profile.last_login_at` | 换成 `toISOString()`；空照空 |
| `createdAt`、`updatedAt` | `user.createdAt`、`updatedAt` | 换成 `toISOString()` |
| `registrationCodeId` | `identity_profile.registration_code_id` | 原 id（注册码的 id 也原样保留） |
| `inviteCodeId` | `identity_profile.invite_code_id`；`inviter_id` 取该邀请码的 `ownerId` | 旧库没有“邀请人”列，由邀请码的主人推出 |
| （无） | `user.email` = `u<id>@placeholder.invalid`，`identity_profile.email_pending = 1`，`emailVerified = 0` | 写法复用 `placeholderEmail`（`src/commands/create-admin.ts:107-109`） |
| （无） | 同意记录不建 | 导入的账号受同意门槛约束 |

`account` 行的 `createdAt`、`updatedAt` 取导入时刻（这一行在新站建出来）。

**`PassportIdentity` → `account`、`identity_upstream_name`。** `provider` 只收 `github`；`account` 一行经 `library-rows.ts` 新加的 `insertSocialAccountRow`（3.5）：`providerId = 'github'`、`accountId = providerUserId`（只收十进制数字串）、`userId`、令牌列与 `scope` 全空、时间取导入时刻。`identity_upstream_name` 一行：`provider = 'github'`、`upstream_account_id` 同上、`name` 取 `providerUsername` 截到 200 个字符（与 `social/providers.ts` 的截断同一个上限）、`linked_at` 取导入时刻。同一个用户有两个 GitHub 身份是预检问题（新表 `UNIQUE (user_id, provider)`，`migrations/0003_social.sql`）。旧的 `createdAt` 不迁（Spec 写的是关联时间取导入时刻）。

**`RegistrationCode` → `identity_registration_code`。** `id`、`code`、`usedCount`、`disabledAt`（时间，换写法）、`expiresAt`（换写法）、`createdById → created_by`、`createdAt` 原样；`maxUses` 原样（空为不限，0 或负数是预检问题：新表 `CHECK (max_uses > 0)`）；`note` 空串为 NULL、否则原样（超过 200 个码点是预检问题，`site.admin` 的备注上限）；`lastUsedAt` 不迁（新表没有这一列，报告里记它有值的个数）。

**`InviteCode` → `identity_invite_code`。** 同注册码：`ownerId → owner_id`，其余同上，`lastUsedAt` 不迁。

**与 t07 为导入照“最宽的可能”留的列对照。**

| t07 留的 | 真实结构 | 结论 |
|---|---|---|
| 邀请码的 `owner_id` 可空 | 旧 `InviteCode.ownerId` 非空、有外键 | 用不到，不改（迁移已发布，可空无害） |
| 邀请码的 `note` 可空 | 旧 `note` 非空、缺省空串 | 空串存 NULL；可空正好用上 |
| 注册码的 `created_by` 可空 | 旧 `createdById` 非空、有外键 | 用不到；引用不到时是预检问题 |
| 停用存时间 | 旧 `disabledAt` 就是时间 | 原样换写法；t07 准备写进 Spec 的“只有布尔时取导入时刻”不需要，不写 |
| 显式写 id | 旧 id 是整数自增 | 用上；另把序号接到旧序号之后（3.4） |

### 3.2 `packages/nb-site-server/src/module.ts`、`src/commands/module-command.ts`、`src/modules.ts`：不碰库的命令

预检不写新库，但 `exclusive`、`shared` 两种命令都先在数据目录里建库、跑迁移（`module-command.ts:46-69`）。加第三种占用方式：

```ts
// module.ts
export type CommandAccess = "exclusive" | "shared" | "none";
// CommandContext<C> 加一个字段：
//     /** 配置里的数据目录（已校验的绝对路径）。只给命令判断参数给的路径落没落在数据目录里，不写进日志与报告。 */
//     readonly dataDir: string;
// "none"：只校验入口与本模块的配置，不取锁、不开库、不迁移；context 里没有 db。
export interface OfflineCommandContext<C> extends Omit<CommandContext<C>, "db"> {}
export type SiteCommand<C> =
    | (CommandBase & {readonly access: "exclusive" | "shared"; run(context: CommandContext<C>): Promise<CommandFailure | undefined>})
    | (CommandBase & {readonly access: "none"; run(context: OfflineCommandContext<C>): Promise<CommandFailure | undefined>});
```

`runModuleCommand`（`module-command.ts`）在 `access === "none"` 时：配置校验照旧（与别的模块命令同一条，`site.operations` 输出 1；`parseSiteConfig` 对数据目录只做 `statSync` 与 `accessSync`，不建文件），跳过 `lockModules` 与 `openAndMigrate`，信号与强制停止的赛跑照旧；三种都把 `base.dataDir` 放进 context。`SiteCommand` 的注释（`module.ts:153-164`）补这一种。夹具的命令是数组里的对象字面量，TS 按 `access` 字面量判别联合、推出 `run` 参数的上下文类型，现有命令不用改（从代码推断，第 2 片以类型检查为准）。

账号包的 `IdentityCommand`（`packages/nb-site-identity/src/index.ts:71-77`）同样改成按 `access` 区分的联合，`IdentityCommandContext` 加 `dataDir`、另有不带 `db` 的离线版；`run` 的返回类型从写死的 `Promise<CreateAdminFailure | undefined>` 泛化成 `Promise<IdentityCommandFailure | undefined>`（`{code: string; message: string; fields?: …}`，与入口的 `CommandFailure` 同形；`CreateAdminFailure`、`LegacyFailure` 都是它的子类型）。`modules.ts` 把两个新命令加进 `commands`。

入口的夹具模块（`packages/nb-site-server/src/testing/modules.ts:241-` 的 `alpha`）现在只有 `exclusive`、`shared` 命令，加一个 `alpha-offline`（`access: "none"`，按参数等一个信号或立即返回），给第 2 片的用例用。

不变量：`none` 命令的运行期间数据目录里不出现任何文件（入口用例核对没有 `alpha.db`、`alpha.lock`；合同测试核对没有 `identity.db`、`identity.lock`）。

### 3.3 `packages/nb-site-identity/src/legacy/`：读快照、预检、写入、报告

新目录，五个文件（`snapshot.ts`、`structure.ts`、`precheck.ts`、`write.ts`、`report.ts`），都只给两个命令用（不从 `index.ts` 导出内部函数）。

**`snapshot.ts`：读快照。**

```ts
export interface LegacySnapshot {
    readonly file: SnapshotFile;
    readonly users: readonly LegacyUser[];          // 按 id 升序
    readonly registrationCodes: readonly LegacyCode[];
    readonly inviteCodes: readonly LegacyCode[];
    readonly githubIdentities: readonly LegacyIdentity[];
    /** sqlite_sequence 里旧表的 seq；没有那一行时为 null（快照里 InviteCode 就没有）。 */
    readonly sequences: {readonly user: number | null; readonly registrationCode: number | null; readonly inviteCode: number | null};
    /** 直接对旧表 COUNT(*) 得到的条数，不经预检的转换代码；写入后的条数与它比（write.ts）。 */
    readonly sourceCounts: LegacySourceCounts;
    readonly leftInSnapshot: Readonly<Record<string, number>>; // 不导入的表 → 行数
}
export interface SnapshotFile {readonly sha256: string; readonly sizeBytes: number}   // 文件字节的摘要，十六进制
export type SnapshotResult =
    | {readonly ok: true; readonly snapshot: LegacySnapshot}
    | {readonly ok: false; readonly reason: "missing" | "not_sqlite" | "corrupt" | "schema_mismatch"; readonly table?: string; readonly file?: SnapshotFile};  // file：文件读得到时给
export async function readLegacySnapshot(path: string, signal: AbortSignal): Promise<SnapshotResult>;
```

`LegacySourceCounts` 的每一项都是一句只读的 `SELECT COUNT(*)`，过滤条件与去向表一致：

| 项 | 旧表的计数 | 新表的计数（write.ts 写完后） |
|---|---|---|
| `users` | `User` | `user`；`identity_profile` |
| `passwords` | `User WHERE passwordHash IS NOT NULL` | `account WHERE providerId = 'credential'` |
| `githubIdentities` | `PassportIdentity` | `account WHERE providerId = 'github'`；`identity_upstream_name` |
| `registrationCodes`、`inviteCodes` | 两张码表 | 两张码表 |
| `codeUses` | `User WHERE registrationCodeId IS NOT NULL` | `identity_profile WHERE registration_code_id IS NOT NULL` |
| `invites` | `User WHERE inviteCodeId IS NOT NULL` | `identity_profile WHERE invite_code_id IS NOT NULL` |

（空串的哈希、`provider` 不是 `github` 的身份是预检问题，预检通过时这几个过滤条件与去向表一一对应。）

- 先流式算 sha256，再只读打开（`readonly: true`、`PRAGMA query_only = 1`），`PRAGMA quick_check` 不是 `ok` 为 `corrupt`。
- 结构核对（`schema_mismatch`）：`structure.ts` 里写死旧站最后一个版本的四张表的列（`pragma_table_info` 的名字、声明类型、非空），以及 `_prisma_migrations` 恰好是那 10 个名字、都 finished、没有 rolled back。只核这四张表与迁移账本；其余表只数行数，表不存在记 0。
- 读出来的值不做转换，转换都在预检里（预检要把不合规的报出来，不能在读的时候就丢掉）。
- 读完关库。快照所在目录里不写任何东西（只读打开 `delete` 日志模式的库不建文件；不经 `PRAGMA journal_mode` 改它）。

**`precheck.ts`：预检，纯函数。**

```ts
export interface PrecheckResult {
    readonly issues: readonly LegacyIssue[];   // 按 (table, id, kind) 排序
    readonly notes: LegacyNotes;               // 照原样收的情况各几个
    readonly counts: LegacyCounts;             // 快照里各类数据的条数
    readonly plan: ImportPlan | null;          // 有 issue 时为 null
}
export function precheckLegacy(snapshot: LegacySnapshot): PrecheckResult;
```

`LegacyIssue = {kind, table, id, field?, username?}`。只有用户名类的问题带 `username`（原样的写法），给部署的人认人；哈希、码、邮箱、显示名、网址的值一律不带。

报出来（有任一项时预检失败）：

| kind | 条件 |
|---|---|
| `username_invalid` | `parseUsernameInput` 回 `undefined`；`field` 写细分：`too_short`、`too_long`、`bad_chars` |
| `username_duplicate` | 转小写后重名；同组每个用户各一条 |
| `role_unknown`、`status_unknown` | 不是上面两组取值 |
| `password_format_unknown` | 非空且 `passwordFormat` 不是旧站格式（空串也算） |
| `display_name_invalid` | 非空且超过 50 个码点或不是良构的 UTF-16 |
| `profile_field_invalid` | 头像、网站非空且不合 `isWebUrl`，签名超过 200 个码点；`field` 写哪一项 |
| `date_invalid` | 任一要迁的时间列不是 `text`、不合第 2 节的严格写法，或往返校验不等；`field` 写列名 |
| `value_type_invalid` | 要迁的列的存储类型不对：按 `structure.ts` 记的声明类型查 `typeof`（`INTEGER` 列要 `integer`，`TEXT` 列要 `text`，可空列另允许 `null`）；`field` 写列名。旧表不是 STRICT，新码表是，类型不对的值会让插入在事务中途失败 |
| `code_used_count_invalid` | `usedCount < 0`（两张码表；新表 `CHECK (used_count >= 0)`） |
| `code_reference_missing` | 用户的 `registrationCodeId`、`inviteCodeId` 指向不存在的码 |
| `github_identity_orphan` | `PassportIdentity.userId` 指向不存在的用户 |
| `github_identity_invalid` | `provider` 不是 `github`，或 `providerUserId` 不是十进制数字串 |
| `github_identity_multiple` | 同一个用户有两个以上 GitHub 身份；每个各一条 |
| `code_max_uses_invalid` | `maxUses` 为 0 或负数（两张码表） |
| `code_creator_missing` | 注册码的创建者、邀请码的主人不存在 |
| `code_untrimmed` | 码有首尾空白（新站比对前去首尾空白，`src/codes.ts:35-41`，这样的码永远用不上） |
| `code_note_too_long` | 备注超过 200 个码点 |

照原样收（记进 `notes` 的计数，不算问题）：`usedCount` 大于 `maxUses`（就是用完了）；`usedCount` 与引用它的用户数不等（Spec“已用次数原样”）；显示名为空、取了用户名；GitHub 名字被截断；码的 `lastUsedAt` 有值（不迁）；`sessionVersion` 大于 1（不迁）；旧表的序号大于最大 id（三张表各计）。

`ImportPlan` 只是已转换好的目标行（`user`、`account`、`identity_profile`、两张码表、`identity_upstream_name`）与要接上的序号，不带“应写条数”：条数的基准是快照的 `sourceCounts`，不由转换代码自己算（否则转换里漏掉一行，写入数与应写数仍然相等）。同一个快照两次预检得到逐字节相同的报告：结果不含时间，排序固定。

**`write.ts`：写入，同步。**

```ts
export function writeLegacyImport(tx: IdentityTx, plan: ImportPlan, source: LegacySourceCounts, nowMs: number, hooks?: ImportHooks): ImportedCounts;
```

- 第一步在同一个事务里查目标是空的（“账号模块的库里没有账号数据”的定义，Spec 照这个写）：
  - 从 `sqlite_master` 列出本库所有的表（不含 `sqlite_` 开头的），除排除清单外每张都是 0 行。排除清单写死三张、各注明理由：`jwks`（服务启动时生成的签名钥，不是账号数据）、`verification` 与 `identity_social_flow`（社交登录流程的短期状态，不指向已存在的账号）。按 `sqlite_master` 列而不是写死要查的表：以后迁移加了新表，默认就在检查里，要排除得改清单。
  - 且 `sqlite_sequence` 里没有 `user` 这一行：说明这个库从没建过账号。手工删掉 `create-admin` 建的管理员之后，`identity_audit` 的行删不掉（有只追加的触发器，`migrations/0001_init.sql:128-130`），它的 `target_id` 没有外键，会把“命令行把 id 1 设为管理员”记在导入后另一个真实用户名下；这一条与上一条一起挡住。
  - 不合时抛 `TargetNotEmpty`（命令换成 `target_not_empty`，`fields` 写第一张不空的表名或 `sequence`）。事务开头查，免得与写之间被别人插入（数据目录已被 `exclusive` 锁住，这是第二道）。
- 插入先后照外键：`user` → `identity_registration_code`、`identity_invite_code` → `identity_profile` → `account`（密码、GitHub）→ `identity_upstream_name` → 序号（3.4）。每张表之前调 `hooks?.beforeTableInsert(table)`。
- 用户行经 `library-rows.ts` 新加的 `insertImportedUserRow`，GitHub 的 `account` 行经新加的 `insertSocialAccountRow`（3.5），密码行复用 `insertCredentialRow`（`library-rows.ts:55-64`），时间取 `nowMs`。
- 写完在同一个事务里按 `LegacySourceCounts` 那张表右栏逐项 `SELECT COUNT(*)`，与快照的 `source` 比，任一项不等就抛 `CountMismatch`（携带项名与两边的数），事务回滚，命令换成 `count_mismatch`。
- 回调里没有 `await`，不写日志（日志在提交之后）。

**`report.ts`：报告。** 形状是合同包的 `LegacyImportReport`（3.6）。报告是这次不可逆导入唯一的人工核对依据，所以不覆盖、不落进数据目录：

1. **落点检查**（打开之前）：取报告路径的父目录，从它往上逐级 `stat` 到根，任一级与 `stat(dataDir)` 的 `dev`、`ino` 相同就以 `invalid_argument`（`fields.reason = "report_in_data_dir"`）拒绝。按 `dev` 与 `ino` 比而不是比解析后的路径：容器里同一个宿主目录挂成两个挂载点（例如 `/data` 与 `/reports`）时，路径认不出来，`dev`、`ino` 认得出；符号链接也一样。父目录不存在时按 `invalid_argument`（`report_dir_missing`）拒绝。预检同样做这一步（`none` 命令也有 `dataDir`）：预检不取锁，可以在服务运行时执行，报告路径误写成 `<数据目录>/identity.db` 时不能动到它。
2. **打开**：`openSync(path, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600)`，已存在就以 `invalid_argument`（`report_exists`）拒绝。`O_EXCL` 保证是新建的文件：`0600` 一定生效（打开已有文件时权限参数不起作用），成功的报告不会被一次误重跑截掉，也不会是快照或库的硬链接（报告路径就是快照路径时同样因为已存在而被拒，原来按解析路径判“与快照同一个文件”的那一步由此取代）。
3. **写**：结束时用 `writeSync` 整份写入、`fsyncSync`、关闭，全程同步（3.7 说明为什么提交之后必须同步）。

每次运行都要一个新的报告路径；t13 的步骤里写成带时间的文件名。报告里没有密码哈希、码与邮箱（Spec 输出 9）。

### 3.4 id 与序号

`user`、两张码表的 id 都显式写原值；`identity_profile` 按 `user_id`，`account`、`identity_upstream_name` 让 AUTOINCREMENT 发号。显式写入以后 SQLite 把 `sqlite_sequence` 里对应表的 `seq` 提到最大 id。旧库的序号若大于最大 id（旧站删过最新的那一行），新站会把旧站发过的 id 再发一次：账号的 id 是工坊与备份的旧数据认人的依据（`site.accounts` 副作用一节“不重用”），码的 id 是管理列表翻页的锚点（`migrations/0001_init.sql` 的注释“id 对外可见，不能重用”）。所以三张表（`user` ← `User`、`identity_registration_code` ← `RegistrationCode`、`identity_invite_code` ← `InviteCode`）都接上旧序号：

```sql
-- 对每张表，旧序号不为 null 时，在写入的同一事务里：
INSERT INTO sqlite_sequence (name, seq) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = ?);
UPDATE sqlite_sequence SET seq = MAX(seq, ?) WHERE name = ?;
-- 然后读回，断言 seq = MAX(旧序号, 本表最大 id)，不等就抛（程序错误，事务回滚）。
```

先 `INSERT … WHERE NOT EXISTS`：一张表一行都没写时（例如旧表的行全删了、旧序号却大于 0），`sqlite_sequence` 里没有这一行，单用 `UPDATE` 影响 0 行、不报错，序号就悄悄没接上。取 `MAX` 而不直接设成旧值：读代码的人不用再推“SQLite 发号时取序号与最大 rowid 中较大的那个，设低了也无害”。旧序号为 null（旧表没有那一行）时不动。快照里两种情况都有（`User`、`RegistrationCode` 序号等于最大 id，`InviteCode` 没有行），合成旧库的用例对三张表各造一个“序号大于最大 id”的库、再造一个“码表 0 行但序号大于 0”的库。

### 3.5 `packages/nb-site-identity/src/db/library-rows.ts`：导入用的用户行与 GitHub 登录方式

```ts
export interface ImportedUserRow extends Omit<NewUserRow, "now"> {
    readonly id: number;
    readonly image: string | null;
    readonly banned: boolean;
    readonly createdAtMs: number;
    readonly updatedAtMs: number;
}
export function insertImportedUserRow(tx: IdentityTx, row: ImportedUserRow): void;

/** 社交登录方式（导入的 GitHub 身份）：库的写法是 providerId 为上游名、accountId 为上游的账号 id，令牌列与 scope 都空。 */
export function insertSocialAccountRow(tx: IdentityTx, row: {readonly userId: number; readonly providerId: "github"; readonly accountId: string; readonly now: number}): number;
```

列与 `insertUserRow` 相同，多写 `id`、`image`、`banned` 与两个时间。不改 `insertUserRow`。文件头的约定是“模块用自己的 SQL 写库的表（`user`、`account`、`session`）时，存法放在这里，并由 `library-rows.test.ts` 逐列比较”（`library-rows.ts:1-8`）；以后升级库时升级清单只重跑这份测试，所以两个新函数都要有存法契约用例（照现有两条的写法）：

- 同一份账号（带头像、封禁）经库写入与经 `insertImportedUserRow` 写入，逐列比原始行，再经库读回。库那一侧的封禁账号用 `internalAdapter.createUser` 直接带 `banned: true` 建，不用 admin 插件的 `banUser`：后者会写 `banReason = "No reason"`，与模块的封禁写法（`admin/users.ts:216` 的 `setUserColumn` 只改 `banned`）不同，逐列比较会对不上。
- 同一个 GitHub 身份经库的 `internalAdapter.linkAccount`（现有用例已用它写密码行，`library-rows.test.ts:61`）写入与经 `insertSocialAccountRow` 写入，逐列比较，再经库的 `findAccounts` 读回。

### 3.6 `packages/nb-site-identity-contract/src/legacy-import.ts`：报告的 schema

```ts
export const LEGACY_IMPORT_ISSUE_KINDS = [...]   // 3.3 表里的 kind，只追加
export const LegacyImportReport = strictObject({
    kind: Type.Union([Type.Literal("precheck"), Type.Literal("import")]),
    outcome: Type.Union([Type.Literal("ok"), Type.Literal("snapshot_unreadable"), Type.Literal("precheck_failed"), Type.Literal("target_not_empty"), Type.Literal("count_mismatch"), Type.Literal("write_failed")]),
    snapshot: strictObject({sha256: Type.Optional(Type.String()), sizeBytes: Type.Optional(Type.Integer())}),   // 文件读得到时才有；快照缺失时两项都没有
    counts: Type.Optional(...),        // 快照里各类条数（LegacySourceCounts）：users、passwords、githubIdentities、registrationCodes、inviteCodes、codeUses、invites
    imported: Type.Optional(...),      // 写入后新库的同一组条数（只在 import，ok 与 count_mismatch 时有）
    issues: Type.Array(LegacyImportIssue),
    notes: Type.Optional(...),
    leftInSnapshot: Type.Optional(Type.Record(Type.String(), Type.Integer())),
    importedAt: Type.Optional(Type.String()),   // 只在 import 成功时有；预检报告不带时间
});
```

从 `index.ts` 导出。

### 3.7 `packages/nb-site-identity/src/commands/legacy-import.ts`：两个命令

```ts
export const LEGACY_PRECHECK_COMMAND = "legacy-precheck";   // access "none"，参数 snapshot、report
export const LEGACY_IMPORT_COMMAND = "legacy-import";       // access "exclusive"，参数同上
export async function runLegacyPrecheck(options: LegacyCommandOptions): Promise<LegacyFailure | undefined>;
export async function runLegacyImport(options: LegacyCommandOptions & {readonly conn: IdentityConnection; readonly hooks?: ImportHooks}): Promise<LegacyFailure | undefined>;
```

导入的步骤与收手点：

1. 参数：两个路径都必须给。报告的落点检查与打开（3.3 的 `report.ts` 第 1、2 步），不合以 `invalid_argument` 失败（这时没有报告可写，原因只在失败行的 `fields.reason`）。
2. 读快照；读不了 → 报告 `snapshot_unreadable`，命令以同名码失败。看 `signal`。
3. 预检；有问题 → 报告 `precheck_failed`（带问题清单），失败。看 `signal`。
4. 在命令自己的连接上 `PRAGMA synchronous = FULL`（`IdentityCommandContext.db`；连接由入口在命令返回后关掉，所以只影响这次导入）。理由：库是 WAL 加 `synchronous = NORMAL`（`nb-site-server/src/db/open.ts:42`），进程崩溃时已提交的事务不丢，掉电时最后几个事务可能丢；导入提交之后马上会写 `committed` 日志与 `ok` 报告，部署的人据此停掉旧站的快照流程、起服务，掉电丢了这次事务的话日志、报告与库就对不上。`FULL` 让提交返回时 WAL 已经落盘，一次导入只多一次 `fsync`。
5. 日志一行 `legacy_import.write_started`（只带快照的各类条数），然后 `conn.write((tx) => writeLegacyImport(tx, plan, snapshot.sourceCounts, now, hooks))`。回调同步，期间到的停止信号在提交之后才处理（与 `create-admin` 相同，`create-admin.ts:13-16`）。`write` reject 时按错误分：`TargetNotEmpty`、`CountMismatch` 照上；别的 `SQLiteError`（`SQLITE_FULL`、`SQLITE_IOERR` 等写入错误）→ 报告 `write_failed`（`fields` 带 SQLite 的错误码名），命令以 `write_failed` 失败，库因回滚保持空；其余错误照旧抛给入口（程序错误，`internal`）。
6. **提交之后，到 `run` 返回为止全部同步，不再 `await`、不再看 `signal`**：
   1. 先用 `writeSync` 写一行日志 `legacy_import.committed`（各类条数、快照摘要前 12 位）。这一行是“已经导入”的唯一判据，写在报告之前。
   2. 写报告（`ok`、`importedAt`），`writeSync` 加 `fsyncSync`。写报告失败（报告所在的盘满了等）→ 日志一行 `legacy_import.report_failed`，命令以 `imported_report_failed` 失败，`message` 写明“数据已导入，只是报告没写成”，退出码非零；不再试别的路径。
   3. 日志一行 `legacy_import.done`，返回 `undefined`。

   为什么必须同步：入口拿 `running` 与 `stop.whenForced` 赛跑（`module-command.ts:91-95`），第二次信号到了 `whenForced` 就赢，命令以 `interrupted` 退出、进程随即结束，这时库已导入、报告却是空的。信号的处理是宏任务；提交之后只剩同步代码与 Promise 的微任务，排不进宏任务，赛跑一定由 `running` 赢；第一次信号让 `signal` 变成 aborted，但提交之后的代码不看它，`isAbort` 只在 reject 时才用。这条写进 `legacy-import.ts` 第 6 步的注释，并在实现审查里列为重点。

失败码（`CommandFailure.code`）：`snapshot_unreadable`、`precheck_failed`、`target_not_empty`、`count_mismatch`、`write_failed`、`imported_report_failed`、`invalid_argument`；入口另有 `data_dir_busy`、`interrupted`、`config_invalid`。前五个与 `invalid_argument` 都表示库没有被写；只有 `imported_report_failed` 表示已导入。失败前写的报告若也写不成（多半与 `write_failed` 同因），保留原来的码，另写一行日志 `legacy_import.report_failed`。失败行的 `fields` 只放码、原因词与条数，不放路径与值。

`ImportHooks` 只有一个可选的同步 `beforeTableInsert(table)`（产品不传，照 `create-admin` 注入 `hash` 的做法，`create-admin.ts:60-61`）。包内测试用它做两件事：抛错，核对整个事务回滚；在子进程里给自己发 `SIGKILL`，核对真实的崩溃恢复（第 6 片）。

预检命令：步骤 1 到 3，成功时报告 `ok`、退出 0，有问题以 `precheck_failed` 退出 1。

t13 的交接里写清：导入以非零码退出时，先看日志里有没有 `legacy_import.committed`；有就是已导入（不要换库重导），没有就是库没被写、改正原因后用新的报告路径重跑。

日志与标准输出不带用户名、哈希、码、路径；报告是唯一带用户名的地方（只有问题清单里有），部署的人在主机上看，用完随快照一起处理。

### 3.8 测试夹具：合成旧库

两份，各自一份旧站的建表语句：

- `packages/nb-site-identity/src/testing/legacy-snapshot.ts` 与 `legacy-site-schema.sql`（包内测试用）；
- `packages/nb-site-contract-tests/src/testing/legacy-snapshot.ts` 与同名 `.sql`（合同测试只能依赖合同包，不能借账号包的夹具）。

建表语句取快照的 `SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid`（只有结构），文件头写明来源（快照的结构，与旧站 `d1005bc4` 的 10 条迁移结果相同）；`_prisma_migrations` 插入那 10 个名字（校验和用假值）。旧站已下线、结构冻结，两份不会漂移，不另做同步检查。

夹具函数照旧站的写法造行：`legacyHash(password)` 是旧站 `hashUserPassword` 的逐行照抄（`scrypt`、16 字节十六进制盐按字符串用、64 字节），注明出处；时间写成 `YYYY-MM-DDTHH:MM:SS.sss+00:00`；外键默认打开，造“引用不到”的数据时临时关掉。用户名、密码、码全是编的，例如用户名 `Alice_01`、码 `T3st-c0de_AAAAAA`。

### 3.9 旧密码的长度上限改成 200（主会话 2026-12-01 按推荐定）

旧站登录与改密码收至多 200 个 UTF-16 码元（Zod `max(200)`），200 个码元至多 200 个码点，所以新站收至多 200 个码点就覆盖全部旧密码。新设的密码仍是 8 到 128 个码点。

- 合同包 `packages/nb-site-identity-contract/src/field-rules.ts:63-68`：`PASSWORD.existingPattern` 改成 `codePointPattern(0, 200)`（前端不再用上限，不另加常量）；文件头的注释写明 200 的来由。新站登录是模块自己的路由，`src` 里没有配置 Better Auth 的 `maxPasswordLength`（审查者 grep 过，第 4 片实施时再核一次），改常量就够。
- 前端三处给旧密码的输入框：`nb-site-web/src/pages/LoginPage.vue:146`、`account/LinkDialog.vue:78`、`account/PasswordDialog.vue:112`，现在都是 `:maxlength="PASSWORD.maxLength"`（128）。`maxlength` 会静默截断粘贴进来的长密码，后端放宽了也没用，必须一起改。改法是去掉这三处的 `maxlength`，与 `RegisterPage.vue:363` 的注释同一个理由：`maxlength` 数的是 UTF-16 码元，规则数的是码点，含表情的密码会被早早截断（现在 128 个码点的新密码含表情时就已经会被这三处截掉）；超长由服务端的 `existingPattern` 查出。这一片另派前端审查（Sonnet）。
- `site.accounts` 字段规则表的密码一行改成“旧密码至多 200 个码点”。

## 4. Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/site/legacy-import.md` | owners 改为 `nb-site-identity`（命令经 `nb-site` 提供）；输入一节写命令名 `legacy-precheck`、`legacy-import`，预检不读写数据目录，“数据目录是空的”改成“账号模块的库里没有账号数据，也从没建过账号”（定义照 3.3 `write.ts` 的空库检查）；去向表补：时间换成到毫秒的 UTC 写法、空串存为空、码的 id 原样、`lastUsedAt` 与 `sessionVersion` 不迁、邀请人取邀请码的主人、`updatedAt` 原样、GitHub 名字截到 200；输出 1 写全问题清单（3.3 的 kind，含时间写法与值的类型）与照原样收的几种；输出 4 补一句“GitHub 登录受 [`site.accounts`](accounts.md) 输出 12 的限制：上游这一次没给邮箱时登录失败”；输出 7 补“新 id 也大于旧站发过的最大 id”，并写明对账号与两种码都成立；输出 9 写报告的字段、条数与快照逐类比（快照直接计数，不经转换）、文件权限、报告路径已存在或落在数据目录里时拒绝、失败时也写报告、预检报告不带时间、`committed` 日志是“已导入”的判据；失败表加 `invalid_argument`、`write_failed`、`imported_report_failed`（唯一一个“已导入”的失败），`target_not_empty` 的补救从“换一个空的数据目录”改成“把账号模块的库（`identity.db` 与同名的 `-wal`、`-shm`）挪走后重跑；不要换整个数据目录，里面有别的模块的数据”；验收补第 4 条起（见第 6 节），验收 3 的写法改成“导入在写某张表之前进程被 `SIGKILL`”；实现后补实现合同与证据，`status` 改 `implemented` |
| `docs/specs/site/operations.md` | 命令表加两行；输出 1 的“做任何事之前校验配置”加上这两个；副作用一节“不往数据目录之外写文件”加例外：导入与预检写参数给的报告文件；失败表注明导入的码见 `site.legacy-import` |
| `docs/specs/site/accounts.md` | 输出 18 的“（planned）”随导入实现去掉；字段规则表的密码一行改成旧密码至多 200 个码点（3.9） |
| `packages/nb-site-identity/src/password.ts` 文件头 | “没有对照旧站源码”一段改成已对照（旧站 `server/utils/password.ts@d1005bc4`、测试向量在 `password.test.ts`） |
| `packages/nb-site-server/AGENTS.md` | “模块怎样接进入口”加 `none` 这种占用方式 |
| t12 README | 范围去掉“退回的步骤”（t13 的 2026-12-01 决定）；授权一句改成已取得；链接本计划；完成后写结果 |
| t13 README | 加“来自 t12”的几条（第 6 片，内容见第 7 节）；开发者确认第 10 节第 2 条（一步上线）后，范围与前置里的“分两步上线”改成一步 |
| Work README | 第 52 行“旧站不合规则的用户名”改成快照里 0 个、处理规则见 t12 |

## 5. 切片

每片在 worktree 里提交；Spec 与 Task 记录在主工作区 master 上改、单独提交。

1. **合同与合同测试（先失败）。** 主工作区：第 4 节对 `legacy-import.md`、`operations.md` 的改动（status 仍 `planned`）。worktree：合同包 3.6；合同测试包的夹具 3.8 与 `src/legacy-import.test.ts`（第 6 节的全部合同用例）。这片结束时合同用例因命令不存在而失败，其余照过。
   验证：`bun run test:affected --package nb-site-identity-contract --with-consumers --typecheck`；`bun run --cwd packages/nb-site-contract-tests typecheck`；`bun run docs:check`、`bun run governance:check`（主工作区）。
2. **入口的 `none` 命令与 `dataDir`（3.2）。** 改 `nb-site-server/src/module.ts`（联合类型、`dataDir`、注释）、`src/commands/module-command.ts`（`none` 分支、`dataDir` 进 context）、`src/testing/modules.ts`（夹具的 `alpha-offline`）、`nb-site-identity/src/index.ts`（`IdentityCommand` 的联合与泛化的失败类型）；`cli.ts` 不变。`commands.test.ts` 用 `alpha-offline` 加三条：运行期间与之后数据目录里没有 `alpha.db`、`alpha.lock`；配置不合格时以 `config_invalid` 退出、不运行；停止信号照旧报 `interrupted`。另加一条：三种命令的 context 里 `dataDir` 等于配置的数据目录。
   验证：`bun run test:affected --package nb-site-server --package nb-site-identity --with-consumers --typecheck`。
3. **旧站哈希的测试向量。** 用旧站 `server/utils/password.ts@d1005bc4` 在 Node 上生成三份样本（ASCII、含非 ASCII 与表情的、长 200 个 UTF-16 码元的），把命令与 Node 版本写进 `password.test.ts` 的注释与 Task 的 evidences；用例断言新站 `verifyPassword` 对正确密码为真、错一个字符为假、`needsRehash` 为真。`password.ts` 导出 `passwordFormat`。对不上时只改 `password.ts`（t07 计划的约定）。
   验证：`bun run test:affected --package nb-site-identity --typecheck`。
4. **旧密码上限 200（3.9）。** 合同包常量与注释、前端三处去掉 `maxlength`。包内 `login.test.ts` 加一条：直接写一个旧格式哈希、密码是 200 个码点（含表情）的账号，用原密码登录成功，201 个码点得 `validation_failed`（改常量前失败）。合同测试 `legacy-import.test.ts` 的夹具里加这样一个账号与同样两条断言（第 1 片写好，第 6 片导入实现后才通过）。前端 dom 测试：三个输入框能输入超过 128 个码元的密码不被截断（照这几个组件现有的 dom 测试写法）。另派前端审查（Sonnet），说明里写清只审这三处与它们的测试。
   验证：`bun run test:affected --package nb-site-identity-contract --package nb-site-web --with-consumers --typecheck`。
5. **读快照与预检（3.3 的 `snapshot.ts`、`precheck.ts`、`structure.ts`）。** 包内用例用 3.8 的夹具：每个 kind 一条报出（`date_invalid` 至少三条：`CURRENT_TIMESTAMP` 的写法、带别的偏移的写法、五位数年份；`value_type_invalid` 一条整数列存成文本的）、每种照原样收的一条不报；`sourceCounts` 的每一项在一个各类都不为 0 的夹具上等于手数的条数；`sequences` 三项（有行、没有行）；同一夹具两次预检结果相等；结构不对、不是 SQLite、文件坏了各一条；预检之后快照文件的字节与修改时间不变、目录里没有多出文件。
   验证：同第 3 片。
6. **写入与两个命令（3.3 的 `write.ts`、`report.ts`，3.4、3.5、3.7）。** 包内用例（`legacy/write.test.ts`、`commands/legacy-import.test.ts`）：
   - 完整导入后逐表核对行（3.1 的每一行去向）。
   - `beforeTableInsert` 在每张表前各抛一次：账号模块的所有表都是 0 行、`sqlite_sequence` 没变（表驱动，一张表一格）。
   - **SIGKILL（真实的崩溃恢复，与时间无关）**：起一个 Bun 子进程（包内 `src/testing/legacy-import-child.ts`：在临时数据目录上开库、迁移、调 `runLegacyImport`，`beforeTableInsert` 在指定的表前 `process.kill(process.pid, "SIGKILL")`）；父进程断言子进程以 `SIGKILL` 结束，然后只读打开库，断言账号模块的所有表都是 0 行、`sqlite_sequence` 里没有 `user` 这一行，再在同一个数据目录上跑一次导入，`ok`、条数等于快照。表驱动，每张表一格。
   - 空库检查表驱动：排除清单以外的每张表各放一行（`identity_audit` 用合法的插入）各一格得 `target_not_empty`；排除清单里的三张各放一行仍能导入；`user` 表为空但 `sqlite_sequence` 有 `user` 行（建账号后删掉）得 `target_not_empty`。
   - `count_mismatch`：直接用一份删掉一行的 `ImportPlan` 调 `writeLegacyImport`，`source` 仍是原快照的计数（`LegacySourceCounts` 每一项各一格），得 `CountMismatch` 且库为空。钩子做不到“换掉一条插入”，不靠它。
   - 序号：三张表各一个“旧序号大于最大 id”、一个“码表 0 行但旧序号大于 0”、一个“旧表没有序号行”。
   - `write_failed`：在命令的连接上把 `PRAGMA max_page_count` 设得刚好放不下导入（确定性的 `SQLITE_FULL`），得 `write_failed`、报告的 outcome 同名、库为空、日志里没有 `committed`。
   - 报告：路径已存在（含它就是快照路径）得 `invalid_argument` 且那个文件的字节不变；落在数据目录里、数据目录的子目录里、经符号链接指到数据目录的目录里，各得 `invalid_argument` 且没有建出文件；父目录不存在；新建的报告权限 `0600`（预先设 `umask 0`）。
   - 提交之后：`legacy_import.committed` 先于 `done` 出现。`runLegacyImport` 的选项里报告的写入函数可注入（缺省是 `writeSync` 加 `fsyncSync`，产品不传；同 `hash` 的注入方式）：注入一个抛 `ENOSPC` 错误的写法，得 `imported_report_failed`、库里是完整的导入、日志有 `committed` 与 `report_failed`；注入一个先 abort 命令的 `signal` 再照常写的写法，结果仍是 `ok`。
   - 报告与日志里搜不到夹具的哈希、码与占位邮箱以外的邮箱。
   
   `library-rows.test.ts` 的存法契约加两条（3.5）。`index.ts` 导出两个命令，`modules.ts` 登记。第 1 片的合同用例全部通过。t13 README 写交接（第 7 节末）。
   验证：`bun run test:affected --package nb-site-identity --package nb-site-server --with-consumers --typecheck`；`bun run --cwd packages/nb-site-contract-tests test src/legacy-import.test.ts`（服务进程测试，`--files` 选不到）；改了入口再跑 `bun run --cwd packages/nb-site-contract-tests test src/operations.test.ts`。
7. **核对脚本与本机演练（第 7 节）。** `packages/nb-site-identity/scripts/legacy-import-verify.ts`：按 Spec 的去向表另写一遍（不导入 `src/legacy/` 的转换函数），只读两个库，按主键逐行、按关系逐条比，只打印每项检查的“相符、不符”条数。**它只用于本机演练**（真实快照的副本加本机的新库），不进镜像、不进生产切换的步骤（第 7 节说明为什么）。演练只产出计数，证据写进 Task。
   验证：脚本自带一个对合成旧库的用例（`scripts/legacy-import-verify.test.ts`：导入合成库后全部相符；手改新库一列后那一项不符为 1）；演练的命令与结果见第 7 节。
8. **晋升与审查。** 主工作区：`legacy-import.md` 补实现合同与证据、`implemented`；`accounts.md`、`password.ts` 文件头、Work README。实现审查按“快速审查”（数据格式与不可逆的生产数据导入）：Opus 子代理先审，omp `@review` 后台审同一范围；重点列提交之后全同步（3.7 第 6 步）、空库检查与报告的落点检查。
   验证：`bun run docs:check`、`bun run governance:check`；合入前 `bun run test:affected --since master --typecheck`，再单独跑一次合同测试包全量（`bun run --cwd packages/nb-site-contract-tests test`：改了入口的命令分派）。

## 6. 验收映射

| Spec 条目 | 覆盖 |
|---|---|
| `site.legacy-import` 输出 1 | 包内 `legacy/precheck.test.ts`（每个 kind 一条）；合同 `legacy-import.test.ts`“预检列出问题并以非零码退出”“预检不建库”“同一快照两次预检的报告相同” |
| 输出 2 | 合同“预检有问题时导入不写入”“已导入过的数据目录再导入得 target_not_empty”“读不了的快照得 snapshot_unreadable”（随机字节、结构不对的 SQLite 两种） |
| 输出 3 | 包内 `commands/legacy-import.test.ts`：每张表前抛错各一格；每张表前子进程 `SIGKILL` 各一格（真实崩溃恢复后库为空、重跑成功）；`write_failed`（`SQLITE_FULL`）后库为空 |
| 输出 4 | 合同“导入后原密码登录（用户名不分大小写）”“200 个码点的原密码能登录、201 个被拒”“GitHub 身份经仿真上游登录（给主邮箱）”“登录后 `me` 的邮箱待补为真、受同意门槛约束”“旧格式登录一次后再登录仍成功”（换格式）；没给邮箱时的 `social_failed` 由 `site.accounts` 输出 12 现有的用例覆盖，这里不重复 |
| 输出 5 | 合同“停用的账号得 account_banned”“管理员补交同意后能调管理接口” |
| 输出 6 | 合同“用完的、停用的、过期的码注册得 registration_code_invalid；剩两次的码能注册两次、第三次被拒” |
| 输出 7 | 合同“id 等于旧 id（含空洞）；之后注册的 id 大于旧站序号”（夹具的序号大于最大 id）、“之后管理员新建的注册码 id 大于旧注册码的序号”；包内三张表的序号各格（第 6 片） |
| 输出 8 | 合同“占位邮箱加正确密码登录得 invalid_credentials”“`PATCH me` 改成真实邮箱后待补为假”（后半已有 `accounts-me.test.ts` 覆盖，这里只在导入的账号上断言一次） |
| 输出 9 | 包内“报告与日志不含哈希与码”、`count_mismatch` 各格、报告落点与已存在各格、`committed` 先于报告；合同“导入报告的条数与快照逐类相等、带快照的 sha256”“报告文件权限 0600”“报告路径已存在时以 `invalid_argument` 拒绝、原文件不变”“报告路径在数据目录里时拒绝”“标准输出与标准错误不含夹具的哈希与码”“成功导入的日志有 `legacy_import.committed`” |
| 失败表的码 | 合同：`snapshot_unreadable`、`precheck_failed`、`target_not_empty`、`invalid_argument` 各一条；`count_mismatch`、`write_failed`、`imported_report_failed` 只在包内能造（第 6 片），合同不测 |
| 验收 1 | 合同“合成旧库导入后逐项符合输出 4 到 7”（上面几条在同一个 `beforeAll` 的导入上） |
| 验收 2 | 合同“`Bob` 与 `bob`：预检失败并列出两人，导入不写入” |
| 验收 3 | 包内子进程 `SIGKILL` 各格与抛错各格（合同层不做：从外部按时间杀进程，杀早了空过、杀在提交之后又会误判，见设计审查第 4 条） |
| 新加验收 4（写进 Spec） | 合同“序号大于最大 id 的旧库：导入后新注册的 id 大于旧序号” |
| 新加验收 5 | 合同“预检运行期间与之后数据目录里没有文件” |
| `site.operations` 命令表两行、输出 1 | 合同 `legacy-import.test.ts`“缺会话密钥时预检以 config_invalid 退出” |
| 新加验收 6 | 合同“建过管理员（`create-admin`）的数据目录导入得 `target_not_empty`”；包内空库检查各格 |
| Smoke | 合同“合成旧库导入后登录”那一条 |

## 7. 验证

**合同测试**是主证据：起真实 `nb-site` 进程，只经命令行与 HTTP；合成旧库由测试自己用 `bun:sqlite` 建在沙箱根下（输入文件，不碰被测服务的库）。仿真上游用 `@notnotype/neuro-book-test-support/oauth-upstream`（`accounts-social.test.ts` 的做法），GitHub 用户的 id 设成夹具里 `providerUserId`，并给主邮箱（没有主邮箱时库拒绝登录，`site.accounts` 输出 12）。旧格式哈希每个约 64 毫秒，建库、导入、起服务都放 `beforeAll`。

**生产快照的本机演练**（第 7 片；按甲写，第 10 节第 1 条开发者明确同意后才做）：

- 路径一律绝对，数据目录先建好（入口的 `parseDataDir` 对相对路径报 `not_absolute`、对不存在的目录报 `not_directory`，不替人建，`nb-site-server/src/config.ts:79-85`）。从仓库根执行：

  ```sh
  T=$(realpath .local/agent/works/w00037-official-site/tasks/t12-legacy-import)
  S=$T/snapshot/site.db
  R=$T/rehearsal
  mkdir -m 700 "$R" "$R/data-a" "$R/data-b" "$R/b" "$R/reports"
  # 环境变量全部写在命令前：NB_SITE_URL=https://site.test NB_SITE_TELEMETRY_URL=https://telemetry.test
  # NB_SITE_DATA_DIR="$R/data-a"（乙换成 data-b） NB_SITE_SESSION_SECRET=<随机> NB_SITE_IDENTITY_TERMS_VERSION=2026-12-01
  # 命令：bun --no-env-file packages/nb-site-server/src/main.ts <子命令> …
  ```
- **甲（原快照，只读）**：`legacy-precheck "$S" "$R/reports/precheck-a.json"` → 期望 0 个问题，条数与 t12 README 的行数一致；`legacy-import "$S" "$R/reports/import-a.json"` → `ok`，日志有 `committed`；`bun packages/nb-site-identity/scripts/legacy-import-verify.ts "$S" "$R/data-a/identity.db"`（导入进程已退出、WAL 已在关库时 checkpoint，同一用户只读打开）→ 每项不符为 0；核对快照的 sha256 与 README 记的 `a14e2050…27bfc4` 一致、导入前后文件的修改时间不变。
- **乙（登录）**：把快照拷到 `$R/b/site.db`，用旧站的哈希写法加一个合成用户（用户名 `rehearsal_probe`、随机密码，id 取最大 id 加 1000），预检、导入到 `$R/data-b`，`serve` 后经 HTTP 探测。不设 `NB_SITE_TRUSTED_PROXIES`：设了可信代理而请求不带 `X-Forwarded-For` 时，来源地址取不到，登录第 1 步就回 `forbidden_origin`（`nb-site-identity/src/login.ts:5`、`:190-191`）；不设时直接以回环对端为来源。每个请求带 `Host: site.test` 与 `Origin: https://site.test`（照合同测试的 `identityRequest`，`nb-site-contract-tests/src/testing/identity.ts:87`）。探测：合成用户用原密码与大写的用户名登录成功、`me` 的邮箱待补与缺同意都为真、再登录一次仍成功且核对脚本看到这一行已是 `$argon2id$`；任挑两个真实账号用一个错误密码登录，得 `invalid_credentials`，日志里没有 `identity.password_format_unknown`。不用任何真实用户的密码。`serve` 的标准输出不存文件（里面有账号 id），只看退出与探测结果。
- 证据只记条数、退出码与“不符为 0”，写进 Task 的 evidences；报告里没有问题清单时（0 个问题）也只入库计数摘要，不入库报告本身。收尾删掉整个 `$R`（两个数据目录连同 `-wal`、`-shm`、`identity.lock`，乙的拷贝，`reports/` 下的四份报告），只留入库的计数摘要；删前 `git ls-files "$R"` 确认没有被跟踪的文件（`.local` 本来就被忽略）。

**为什么核对脚本不进生产切换。** 镜像里只有打包好的 `server.js` 与 `web/`（`nb-site-server/image/Dockerfile` 只拷这两样，入口 `bun --no-env-file /app/server.js`），脚本不在里面；新主机是 DMIT 上的新机器，不打算装 Bun 或放仓库检出。做成入口的第三个命令能随镜像发布，但要在同一个包里守“另写一遍、不导入转换函数”，为一次性的切换加一个长期的生产命令不值得。它要证明的“转换照 Spec 去向表写对了”与快照无关、与主机无关，本机演练在真实快照的副本上跑一遍就是这份证据；生产切换只需证明“这一次导入完整地写进去了”，由下面三样给出：导入命令自带的条数核对（快照直接计数，不经转换，3.3）、`legacy_import.committed` 日志、导入后用旧站管理员的原密码登录一次。

**交给 t13 的切换步骤**（写进 t13 README，第 6 片）。按一步上线写（第 10 节第 2 条待开发者确认）：t11、t12 都完成之后，在一次切换里停旧站、取快照、导入、起新站，站点域名与遥测写入口的域名同时上；之前不在新主机的生产数据目录上起服务，所以切换前不会有 `create-admin`。

1. **切换前（旧站照常运行）**：用 t12 README 的在线取法（旧站容器里只读打开、`VACUUM INTO` 到容器的 `/tmp`、`docker exec cat` 读出）取一份快照，传到新主机，用新站镜像跑 `legacy-precheck`，0 个问题才定切换时间。切换当天开工前再取一份、再预检一次，缩短“预检之后又有新注册”的窗口。
2. **停旧站并取最后一份快照。** 旧容器停了以后 `docker exec` 进不去，主机上又没有 `sqlite3`，所以用旧站自己的镜像起一个一次性容器，入口换成 node，按原取法 `VACUUM INTO` 到挂进去的另一个目录：

   ```sh
   # 旧主机。停之前记下旧站的镜像（停了以后 compose 仍认得，但先记下更稳）：
   IMG=$(docker inspect neuro-book-site-site-1 --format '{{.Config.Image}}')
   cd /srv/neuro-book-site && docker compose stop
   # 库是 journal_mode=delete：停机时留下热日志的话，没回放的事务只在日志里。有就停下，说明情况交开发者，不往下做。
   ls -la data/site.db-journal data/site.db-wal   # 两个都应报“没有这个文件”；任一存在就停在这里
   install -d -m 700 -o "$(stat -c %u data/site.db)" -g "$(stat -c %g data/site.db)" /srv/neuro-book-site/final
   docker run --rm --network none --user "$(stat -c %u:%g data/site.db)" \
     -v /srv/neuro-book-site/data:/data:ro -v /srv/neuro-book-site/final:/out \
     --entrypoint node "$IMG" -e '
       const {DatabaseSync} = require("node:sqlite");
       const src = new DatabaseSync("/data/site.db", {readOnly: true});
       src.exec("VACUUM INTO '\''/out/site-final.db'\''"); src.close();
       const copy = new DatabaseSync("/out/site-final.db", {readOnly: true});
       console.log(copy.prepare("PRAGMA integrity_check").get()); copy.close();'
   sha256sum /srv/neuro-book-site/final/site-final.db
   ```

   `--user` 取库文件的属主，好让它读得了 `data/`、写得了 `final/`（`install` 已把 `final/` 建成同一属主）。`data/` 以只读挂进去：只读打开 `delete` 日志模式的库不建文件，前面已确认没有热日志要回放。`integrity_check` 要回 `ok`。记下 sha256，副本与 90 天保留的快照放在一起；传到新主机后再算一次 sha256，两边相同才往下做。
3. **再跑一次 `legacy-precheck`。** 有问题（多半是这段时间新注册的人）时怎么办，由第 10 节第 3 条定；推荐是放弃这次切换、重新起旧站，改天再切。
4. **导入。** 新主机上，新站的数据目录是空的（第一次部署），服务没起：

   ```sh
   docker run --rm --network none --env-file <与 Compose 同一份环境> \
     -v <新站数据目录>:/data -v <快照目录>:/legacy:ro -v <报告目录>:/reports \
     <新站镜像> legacy-import /legacy/site-final.db /reports/import-$(date -u +%Y%m%dT%H%M%SZ).json
   ```

   快照对镜像的 `bun` 用户（uid 1000）可读，报告目录对 uid 1000 可写（`0700`、属主 1000），且不在数据目录里（命令会拒绝）。报告文件名带时间：已存在的路径会被拒绝。导入以非零码退出时先看日志有没有 `legacy_import.committed`：有就是已导入（只有 `imported_report_failed` 会这样），不要重导；没有就是库没被写，改正原因后换一个报告路径重跑。
5. **起新站服务**，就绪检查 200；用旧站管理员的原密码登录一次（之后按同意门槛补交同意），确认导入可用；切站点域名与遥测写入口的域名。
6. 导入之前不跑 `create-admin`、不在新站建任何账号：账号库里建过账号，导入以 `target_not_empty` 拒绝。真遇到了，补救是停服务、把 `identity.db` 与同名的 `-wal`、`-shm` 挪走后重跑导入；不要换整个数据目录。旧站的管理员随导入过来，用原密码登录；忘了密码再用 `create-admin` 重置（导入之后可以）。

**明确不验证的：** 真实 GitHub 账号的登录（快照里 0 个 GitHub 身份；合成用例经仿真上游覆盖）；容器里跑命令的权限与挂载（t13 照上面的形状在新主机上先拿合成库试一次）；旧站在切换窗口里的新注册（步骤 1、3 兜住）。

## 8. 测试分工

不分：合同用例由第 1 片的实施者照 Spec 先写，包内用例随各片写。界面只有第 4 片去掉三个 `maxlength`，由 dom 测试覆盖，没有 e2e。

## 9. 不做与风险

**不做：** 会话、设备码与令牌、OAuth 客户端与令牌、工坊、备份、旧审计（旧库没有）的导入；增量或重复导入；自动改名；导入写审计记录（`site.admin` 输出 8 的动作名是封闭的，报告就是记录）；码的 `lastUsedAt` 与 `sessionVersion`。

**风险与兜底：**

- 旧站最后一份快照里出现新的不合规用户名或重名（含管理员脚本建的、不过正则的名字）。兜底：切换前与切换当天开工前各预检一次，缩短窗口；停机后的预检报出问题时怎么办见第 10 节第 3 条。
- 密码长于 200 个码点的旧用户：旧站登录本来就卡在 200，不存在能登录旧站而登录不了新站的人（3.9）。
- 时间写法混用让码的“还能用”判错。兜底：预检严格匹配旧写法、一律经 `libDate` 写并往返校验；合同用例“停用的码注册被拒”“剩两次的码能用两次”在真实进程上走 `usableCodeSql`。
- 导入写的库行与库自己写的不一样，库读回出错。兜底：`library-rows.test.ts` 的两条存法契约（用户行、GitHub 的 account 行，真实的 Better Auth 读回）；合同用例经真实登录、真实社交登录读回。
- 有 GitHub 身份的旧账号，其 GitHub 账号没有已验证的主邮箱时用 GitHub 登录不了（`site.accounts` 输出 12，所用库的限制）。快照里 0 个 GitHub 身份，最后一份快照里可能有；有密码的仍可用密码登录。Spec 输出 4 补上这条例外，不另加机制。
- 掉电让刚提交的导入丢失而日志、报告说已导入。兜底：导入这一个事务用 `synchronous = FULL`（3.7 第 4 步）。
- 提交之后的失败被报成别的结果。兜底：提交之后全同步、`committed` 日志先于报告、写报告失败单独一个码（3.7 第 6 步）；t13 的交接写明先看 `committed`。
- 演练与报告里有真实个人数据：只放 `.local` 的 `0700` 目录，只入库计数，演练后删整个演练目录。

## 10. 要开发者定的事

**1. 在本机把真实快照导入一个演练用的新库。**

背景：开发者 2026-12-01 授权的是“读取快照（只取副本）”。演练（第 7 节）超出这句的字面：会在本机生成含真实用户名与密码哈希的派生库与报告，乙还要拷一份快照加一个合成用户，并拿两个真实账号做错误密码登录。

候选：甲，按第 7 节在 `.local` 的 `0700` 目录里做，只入库计数，做完删整个演练目录；乙，只在合成旧库上演练，真实快照只跑预检（不写任何新库）。

推荐甲。乙能覆盖的不少：结构可以用快照的建表语句建合成库来验（3.8 就是这么做的），哈希格式可以靠预检的 `passwordFormat` 在真实快照上验。真正只有甲能做的是两件：在真实数据上“按主键与关系逐行核对”，以及“真实哈希能登录”；而核对脚本不进生产切换（第 7 节），不做甲的话这两件在任何地方都没有证据。派生数据与快照放在同一个已授权的 git 忽略目录里、用完即删，暴露面不比快照本身大。

**2. 一步上线还是两步上线。**

背景：t13 README 现在写的是两步：先在遥测的域名上线（新站进程含账号模块，在生产数据目录上运行），再切站点域名（停旧站、导入）。可看板接口与反馈的管理接口都只按管理员身份判（t11 README），第一步上线后想看统计就得 `create-admin`，而账号库里建过账号，切换当天的导入就以 `target_not_empty` 失败；旧 Spec 给的补救“换一个空的数据目录”还会丢掉那时已有的 `telemetry.db`、`feedback.db`。

候选：
- 甲，一步上线：t11、t12 都完成后，一次切换里停旧站、取快照、导入、起新站，两个域名同时上。切换前新主机的生产数据目录上不起服务，不会有 `create-admin`。代价：遥测写入口要等到切换那天才上线，NeuroBook 里 `PRODUCTION_INGEST_ORIGIN` 也要等到那之后才能填（t13 README）。
- 乙，保持两步：导入改成容许账号库里“恰好只有一个由 `create-admin` 建的管理员”。要加的规则：空库检查放过 `user` 一行、它的 `credential` 行、`identity_profile`、`identity_consent`、`session`、它在 `identity_audit` 里的记录；导入前在同一事务里删掉它的会话、同意与资料，并把它挪到一个不与旧 id 相撞的 id 上（或删除），审计记录删不掉（只追加的触发器），只能留着指向一个导入后归了别人的 id 或一个空 id。风险：这是一套只为一次切换写的特例，碰的正好是审计与 id 这两处不可逆的地方；条件判断写错就会让一个真实用户继承管理员的会话或审计记录。

推荐甲。计划按甲写（第 7 节）。不管选哪个，空库检查都按 3.3 补全（含 `identity_audit` 与 `sqlite_sequence`）。

**3. 停掉旧站之后的预检报出问题时，是重新起旧站，还是当场处理。**

背景：开发者 2026-12-01 定“切换时停掉旧站，不准备退回旧站的步骤”。停机之后的那次预检若报出问题（多半是最后几天新注册的、不合新规则的用户名，或管理员脚本建的名字），用户名的处理已定为“报出、不导入、不加改名机制”，所以当场没有自动的出路。

候选：甲，重新起旧站，个案处理（例如联系那个用户、或由开发者决定怎么改）后改天再切。这时旧站的 `data/` 与快照都没被改动过（快照是只读挂载取的，新站一行没写），重新起是安全的；但字面上是“停了又起”，与“不准备退回”的说法要开发者确认是否算作例外。乙，不再起旧站，当场在快照的副本上手工改掉有问题的那几行再导入：要现场改真实用户数据，改法没有经过测试，改过的副本与 90 天保留的原快照不再一致。

推荐甲。第 7 节步骤 1 的两次在线预检把窗口缩到当天几小时，碰上的概率很小；碰上时甲不动任何数据。

**已定（主会话 2026-12-01 按起草者与审查者的推荐定，写进正文）：**

- 用户名不合新规则、转小写后重名：照 Spec 由预检报出、不导入，不加改名机制（3.3）。自动改名违背 Spec“不替不合规则的用户名自动改名”；快照里是 0 个。
- 旧密码上限：改成 200 个码点，前端三处一起改，那一片另派前端审查（3.9、第 4 片）。

## 设计审查的处理（2026-12-01）

审查报告：`/tmp/review-w00037-t12-design/report-opus.txt`（Opus，14 条：重要 7、建议 7）。逐条对照仓库核实，14 条都成立、都改了计划；没有“说明没写清”“接受取舍”“不成立”的。

| 编号 | 归类 | 怎么改 |
|---|---|---|
| 1 | 成立，要改 | 第 7 节切换步骤 2 写死取法：停容器后用旧站镜像起一次性容器（`docker run --rm`，`data/` 只读挂入，入口换成 node）`VACUUM INTO` 到另挂的目录，`integrity_check`、两边 sha256；取之前核对没有 `site.db-journal`（与 `-wal`），有就停下交开发者 |
| 2 | 成立，要改 | 3.3 `report.ts`：`O_CREAT \| O_EXCL \| O_NOFOLLOW`，已存在拒绝；按 `dev`、`ino` 逐级比对父目录与数据目录，落在数据目录里拒绝（预检也查，3.2 给命令加 `dataDir`）；与快照同一文件的判断由 `O_EXCL` 取代；3.6 的 `sha256` 改成可选 |
| 3 | 成立，要改 | 3.7：导入事务用 `synchronous = FULL`；`write_failed`（非 busy 的 SQLite 写入错误，带报告）；提交之后全同步、不看 `signal`，先写 `legacy_import.committed` 再写报告；写报告失败给 `imported_report_failed`（唯一的“已导入”失败）；t13 交接写明先看 `committed` |
| 4 | 成立，要改 | 删掉合同层按时间 SIGKILL 的用例；第 6 片改成包内子进程在每张表前 `SIGKILL` 自己，核对真实崩溃恢复后库为空、重跑成功（表驱动） |
| 5 | 成立，要改 | 计划按一步上线写，两步与一步交开发者（第 10 节第 2 条）；空库检查改成按 `sqlite_master` 列全部表、排除写死的三张，并要求 `sqlite_sequence` 没有 `user` 行；Spec 的 `target_not_empty` 补救改成挪走 `identity.db` 与 `-wal`、`-shm` |
| 6 | 成立，要改 | 3.3 `snapshot.ts` 加 `sourceCounts`（旧表直接 `COUNT(*)`，按去向表的过滤条件），写入后新表逐项与它比；`ImportPlan` 不再带应写条数；`count_mismatch` 的用例改成直接用少一行的 `ImportPlan` 调 `writeLegacyImport` |
| 7 | 成立，要改 | 核对脚本只用于本机演练，从生产切换步骤里删掉；生产证据改为导入自带的条数核对、`committed` 日志、旧站管理员原密码登录一次（第 7 节写明理由）；交接写明报告目录对 uid 1000 可写 |
| 8 | 成立，要改 | 第 2 节与 3.3：时间列严格匹配到毫秒、`+00:00` 的写法并往返校验；加 `value_type_invalid`（按声明类型查 `typeof`）与 `code_used_count_invalid`；第 5 片加对应用例 |
| 9 | 成立，要改 | 3.3 `LegacySnapshot.sequences` 三项（可为 null）；3.4 改成 `INSERT … WHERE NOT EXISTS` 加 `UPDATE … MAX`，读回断言；用例三张表各格 |
| 10 | 成立，要改 | 第 2 片的文件清单改正（`module.ts`、`module-command.ts`、`testing/modules.ts` 的 `alpha-offline`、账号包 `index.ts`）；`IdentityCommand` 的失败类型泛化；行号改正 |
| 11 | 成立，要改 | 3.5 加 `insertSocialAccountRow` 与经 `linkAccount` 的存法契约用例；写明库那一侧的封禁用 `createUser` 带 `banned: true` |
| 12 | 成立，要改 | 第 10 节加第 3 条：停机后预检报出问题时重新起旧站还是当场处理，交开发者 |
| 13 | 成立，要改 | 第 7 节演练改用 `realpath` 的绝对路径并先 `mkdir -m 700`；不设可信代理、带 `Host`、`Origin`；收尾删整个演练目录，`serve` 输出不存文件 |
| 14 | 成立，要改 | 第 4 节 Spec 输出 4 补“受 `site.accounts` 输出 12 的限制”；第 9 节加一条风险 |

审查对第 10 节的意见：用户名与旧密码上限两条同意推荐，已由主会话定并写进正文；本机演练一条它指出超出授权字面、乙能覆盖的比原稿说的多，已照改第 10 节第 1 条的推荐理由。另外核实时发现，前端三处 `maxlength` 按码元截断，现有 128 个码点的新密码含表情时就会被截掉，3.9 改成去掉 `maxlength`（与 `RegisterPage.vue:363` 的注释一致），不是改成 200。
