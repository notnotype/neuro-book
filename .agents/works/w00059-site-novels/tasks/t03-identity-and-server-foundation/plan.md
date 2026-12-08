# `t03-identity-and-server-foundation` 实施计划

## 1. 目标与边界

本 Task 在不破坏既有账号站、遥测、反馈合同与未启用小说站行为的前提下，补齐官方站进入多子域与小说站后端前所需的两块公共底座：

1. **账号模块（`nb-site-identity-contract` + `nb-site-identity`）**：实现 [`site.oauth-provider`](../../../../../docs/specs/site/oauth-provider.md) 输出 18 与验收 23（`planned`）以及 [ADR 0065](../../../../../docs/adr/0065-official-site-subdomain-expansion-and-first-party-auth.md) 决策 3：
   - 独立于 `skipConsent` 的一方能力开关 `first_party_session_introspect`（缺省 `false`，仅机密客户端可授予，不从 `skipConsent` 推导）；
   - 具备该能力且未停用的机密客户端完成授权码换码时，账号模块生成绑定该次授权与该客户端的不透明派生会话凭证 `grantId`（最长 14 天，仅库内只存哈希）；
   - `POST /api/identity/v1/oauth/first-party/session-check` 与同进程函数桥共用同一鉴权与校验逻辑，支持客户端登出主动撤销 `POST /api/identity/v1/oauth/first-party/session-revoke`；
   - 完整撤权传播矩阵：封禁、改角色、管理员重置密码、用户自己改密码、管理员结束全部会话、`create-admin` 重置、停用客户端在同一写事务内立即吊销 `grantId`；换密钥不吊销 `grantId`（仅拒绝旧密钥）；账号中心单次会话登出不连锁吊销一方 `grantId`。
2. **进程入口（`nb-site-server` + `nb-site-web` 条款清单）**：实现 [`site.operations`](../../../../../docs/specs/site/operations.md) 输出 13–15 与验收 7（`planned`）以及 [ADR 0065](../../../../../docs/adr/0065-official-site-subdomain-expansion-and-first-party-auth.md) 决策 2、4：
   - `Surface` 扩展为 `"site" | "ingest" | "novels"`，`SiteModule` 支持可选按配置启用（`isEnabled?(env)`）、停止前中断钩子（`onStopping?()`）与备份附件清单/Blob 引用钩子；
   - `NB_SITE_NOVELS_URL` 与 `NB_SITE_NOVELS_WEB_DIR` 配置解析与主机隔离路由：未设 `NB_SITE_NOVELS_URL` 时 `novels` 零装配，`/health/ready`、`serve`、`migrate`、`backup` 与原三模块完全一致；
   - `serve` 收到 `SIGTERM`/`SIGINT` 后在等待在途 HTTP 请求排空之前调用活动模块的 `onStopping()`，提前中止长耗时上传；
   - `nb-site backup` 严格按“先业务模块库、最后 `identity.db`”的顺序备份，支持 `<模块>.blobs.json` 对象引用清单与 `<数据目录>/backups/_blobs/` 同盘硬链接去重池（跨文件系统自动退回复制），全部清单对象校验就绪后再原子发布快照，清理过期快照时回收不再被任何留存快照引用的 `_blobs/` 对象；
   - 法律条款版本一致性核对：`nb-site-web` 构建产物写出 `legal-manifest.json`（记录 `termsVersion`），`nb-site-server` 启动/配置校验时当 `NB_SITE_WEB_DIR`（或 `NB_SITE_NOVELS_WEB_DIR`）存在 `legal-manifest.json` 且账号模块配置了 `NB_SITE_IDENTITY_TERMS_VERSION` 时，核对两者一致，不一致以 `config_invalid` 拒绝启动（不存在清单文件时保持向后兼容，待既有手工夹具或未迁前端不受影响；发布构建与真实前端产物必含清单并强制校验）。

**不在本 Task 范围**：

- 不实现 `nb-site-novels-contract`、`nb-site-novels`（留 `t04`）与 `nb-site-novels-web`（留 `t06`）；本 Task 对 `novels` 入口的端到端装配/路由/备份/停止钩子通过 `nb-site-server` 夹具模块（`testing/modules.ts`）和完整单测/子进程测试验证，`t04` 合入真实 `novels` 模块后直接复用同一机制。
- 不修改管理后台前端 UI 增设 `firstPartySessionIntrospect` 表单控件（后台管理员已可通过 `POST`/`PATCH /api/identity/v1/admin/oauth-clients` 或 `t06` 前端补齐；本 Task 先完成合同与后端 API 并保持既有 `nb-site-web` 全部测试与类型检查绿色）。
- 不动生产镜像推送、不部署、`git push` 不在授权内。

## 2. 现状核对与关键约束

核实以下既有实现不变量（均已直接读源码确认，并吸收独立设计审查 [`evidences/design-review-sonnet.txt`](evidences/design-review-sonnet.txt) 的 2 条阻断、11 条重要与建议意见）：

1. **Better Auth 表结构守卫（`packages/nb-site-identity/src/db/schema.test.ts`）**：`schema.test.ts` 严格校验库的 12 张表（含 `oauthClient`）与 `schema/better-auth-baseline.sql` 仅差 `AUTOINCREMENT` 一处。因此**绝不向 `oauthClient` 表加列**；改为新建本模块自有 `STRICT` 表（沿用 `0003_social.sql` 约定：`identity_` 前缀、不改库表），满足向前兼容与相邻版本可互换（`site.operations` 输出 7）。
   - **回退再升级已知限制（审查 I2）**：上一版程序不认识新增的一方凭证表；若回退至上一版运行期间发生改密/重置密码/结束全部会话/改角色/封禁再解封，再升回新版时旧的 `identity_first_party_grant` 不会被上一版吊销。本项写进 `site.oauth-provider` / `operations` 运维说明（回退再升级后若发生敏感撤权或不确定时执行清空 `identity_first_party_grant`，所有一方子域会话通过标准 OIDC 自动重建）并登记在 `pending-confirmations.md`。
2. **账号模块架构守卫（`packages/nb-site-identity/src/architecture.test.ts`）**：
   - 数据库连接只经 `db/connection.ts` 与 `index.ts` 使用；
   - 删会话只在 `session.ts`；
   - 改 `oauthAccessToken` 与删 `verification` 只在 `oauth/revoke.ts`；
   - 本 Task 将架构守卫扩展到新表：`identity_first_party_grant` 的 `UPDATE`/`DELETE` 与 `identity_first_party_revocation_log` 的写操作均收口在 `oauth/revoke.ts`（`INSERT INTO identity_first_party_grant` 在 `oauth/first-party.ts`）。
3. **换码签发 `grant_id` 的并发撤权防护（审查 B1）**：
   - Better Auth 的 `tokenEndpoint` 先认领授权码，再插 `oauthAccessToken`，最后才返回 200 JSON；单在补插 `grantId` 时复核 `banned`/`disabled` 挡不住在“认领码→插令牌”或“插令牌→插 grant”窗口内发生的重置密码、自己改密码（当前会话保留）、结束全部会话、改角色、撤销授权或取消一方能力。
   - 解决方案：引入持久化的自增单调撤权水位表 `identity_first_party_revocation_log(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, client_id TEXT, created_at TEXT NOT NULL)`。`oauth/revoke.ts` 中 `revokeOAuthForUser`（写 `(userId, NULL)`）、`revokeOAuthForGrant`（写 `(userId, clientId)`）、`revokeOAuthForClient` 与 `revokeFirstPartyGrantsForClient`（写 `(NULL, clientId)`）在同一写事务写入一行（跨进程有效，覆盖另起进程的 `create-admin`）。
   - `tokenEndpoint` 处理 `grant_type=authorization_code` 前先在 `conn.read` 读当前 `watermark = COALESCE(MAX(id), 0)`；调 `auth.handler` 收到 200 JSON 且响应带 `access_token` 后，按库存储的 `access_token` 哈希（`SHA-256` base64url 无填充，见 Better Auth 1.7.27 `defaultHasher`，登记进 `nb-site-identity/AGENTS.md` 升级清单）查出刚写入的 `oauthAccessToken` 行，从中取权威的 `(id, clientId, userId, authorizationCodeId, revoked)`（不解 `id_token` 的 `sub`）；若客户端未开启 `first_party_session_introspect = 1`，原样返回 200 响应。
   - 若客户端开启了 `first_party_session_introspect = 1`：在同一个 `conn.write` 写事务内同时核对：① 该令牌行仍在且 `revoked IS NULL`；② `oauthClient` 存在、机密、未停用且 `identity_first_party_client.introspect = 1`；③ `user` 存在且 `banned !== 1`；④ `identity_first_party_revocation_log` 中不存在 `id > watermark` 且匹配 `(user_id = ? AND client_id IS NULL) OR (user_id IS NULL AND client_id = ?) OR (user_id = ? AND client_id = ?)` 的记录。
   - 任一不成立：在同一事务调 `oauth/revoke.ts` 的 `revokeAccessTokenById(tx, tokenRow.id, nowMs)` 仅撤这一枚刚发令牌，返回 400 `invalid_grant`（客户端停用返回 401 `invalid_client`），绝不发 `grant_id`。全部成立则写入 `identity_first_party_grant`（含 `authorization_code_id`）并把 `grant_id` 并入 200 JSON 响应。若写 grant 遇 `isDbUnavailable`，尽力撤这一枚令牌并返回 503 `unavailable`（不返回缺 `grant_id` 的 200）。
4. **来源头中间件与同进程桥对称性（审查 I4）**：
   - `firstPartyApp` 自身挂载 `Cache-Control: no-store`、`bodySizeLimit` 与 `onError`，既通过 `createIdentityApp` 对外提供（且仅对精确路径 `POST /oauth/first-party/session-check` 与 `POST /oauth/first-party/session-revoke` 豁免 `requireSameOrigin`，其余路径与方法照旧检查 `Origin`），又直接作为 `IdentityAssembly.firstPartyIdentity` / `IdentityModule.firstPartyIdentity` / `ModuleInstance.firstPartyIdentity` / `ModuleContext.firstPartyIdentity` 同名桥接函数暴露给进程内调用方，确保 HTTP 与同进程桥走 100% 同一条中间件与鉴权链；`serve.ts` 按与 `whoami` 完全对称的顺序在建完全部模块后 `connect`、`close()` 前 `disconnect`，断开或未装配账号模块时均回 503 `unavailable` + `no-store`。
5. **法律条款清单与既有真实产物测试兼容（审查 B2、I6）**：
   - `nb-site-web/src/legal/zh-CN/terms.md` 当前版本为 `2026-12-01`；`nb-site-server/image/smoke.ts` 原先硬编码 `2026-11-20`，`nb-site-web/e2e/real/site.e2e.ts:114` 仅调高环境变量重启验证重新同意。
   - 处置：① 法律条款版本一致性核对**仅在 `serve` 中执行**（不挡 `backup`/`migrate`/`create-admin`），且版本从活动 `identity` 模块已解析的 `IdentityConfig.termsVersion` 取，不读其它模块环境变量；无活动 `identity` 模块时（拆进程独立运行小说站）跳过比对。② 检查产物目录下 `legal-manifest.json` 时，**仅 `ENOENT`（文件不存在）放行**；悬空符号链接、路径逃出产物目录、无读权限、非法 JSON、缺合法 `YYYY-MM-DD` 的 `termsVersion` 一律以 `config_invalid` 拒绝启动。③ 更新 `nb-site-server/image/smoke.ts` 从 `dist/image/web/legal-manifest.json` 读 `termsVersion`；更新 `nb-site-web/e2e/real/site.e2e.ts` 在条款升版重启测试中使用临时产物副本并同步更新副本 `legal-manifest.json`。④ 在 `nb-site-server/AGENTS.md` 与 `docs/specs/site/operations.md` 写明“升级条款版本须同步部署含新版正文的产物”。
6. **既有合同测试守卫**：
   - `nb-site-contract-tests/src/operations.test.ts:81` 断言未设 `NB_SITE_NOVELS_URL` 时 `/health/ready` 恰返回 `{feedback: "ready", identity: "ready", telemetry: "ready"}`；
   - `nb-site-contract-tests/src/oauth-admin.test.ts:149` 断言 `OAuthClientItem` 精确字段匹配；新增 `firstPartySessionIntrospect: boolean` 后同步更新合同包、后端、合同测试与 `nb-site-web` 夹具。

## 3. 详细设计

### 3.1 `nb-site-identity-contract` 合同增量

1. **`src/path-constants.ts`**：
   - `IDENTITY_PATHS` 新增：
     - `oauthFirstPartySessionCheck: "/oauth/first-party/session-check"`
     - `oauthFirstPartySessionRevoke: "/oauth/first-party/session-revoke"`
2. **`src/oauth-constants.ts` & `src/oauth.ts`**：
   - 新增常量 `FIRST_PARTY_GRANT_ID_FIELD = "grant_id"`（规范换码 200 JSON 中一方客户端收到的不透明派生凭证字段名，同步写进 `docs/specs/site/oauth-provider.md` 输出 18；审查 I3）。
   - `OAuthClientItem` 新增 `firstPartySessionIntrospect: Type.Boolean()`（独立于 `skipConsent`）。
   - `CreateOAuthClientRequest` 新增可选 `firstPartySessionIntrospect: Type.Optional(Type.Boolean())`（省略缺省 `false`；公开客户端传 `true` 回 409 `client_public`，同步更新 `docs/specs/site/oauth-provider.md` 输出 16 与 `client_public` 说明）。
   - `PatchOAuthClientRequest` 新增可选 `firstPartySessionIntrospect: Type.Optional(Type.Boolean())`（公开客户端传 `true` 回 409 `client_public`；从 `true` 改为 `false` 在同一写事务内吊销该客户端全部已有 `grantId` 并记撤权水位）。
   - 新增一方会话检验与撤销合同 Schema（去掉未用 pattern 常量，防 DoS 长度限制 `minLength: 1, maxLength: 256`）：
     - `FirstPartySessionCheckRequest = strictObject({grantId: Type.String({minLength: 1, maxLength: 256})})`（禁止 `userId` 等多余字段，违规回 400 `validation_failed`）。
     - `FirstPartySessionUser = strictObject({id: Id, username: Type.String({minLength: 1}), displayName: Type.String(), role: RoleSchema})`。
     - `FirstPartySessionInactiveReason = literalUnion(["consent_required", "revoked", "banned", "expired"])`。
     - `FirstPartySessionCheckResponse = Type.Union([strictObject({active: Type.Literal(true), user: FirstPartySessionUser}), strictObject({active: Type.Literal(false), reason: FirstPartySessionInactiveReason})])`。
     - `FirstPartySessionRevokeRequest = strictObject({grantId: Type.String({minLength: 1, maxLength: 256})})`；响应为 `EmptyResponse`（200 `{}`，幂等不泄漏归属）。
   - `constants.ts` 仅导出常量与类型，零 TypeBox 运行时泄漏（`constants.test.ts` 验证）。

### 3.2 `nb-site-identity` 数据库迁移、换码签发、检验与撤权

1. **新迁移 `migrations/0005_first_party_session.sql`**（注册到 `src/migrations.ts`）：
   - 表 1：`identity_first_party_client`（STRICT）：
     ```sql
     CREATE TABLE identity_first_party_client (
         client_id TEXT PRIMARY KEY REFERENCES "oauthClient" ("clientId") ON DELETE CASCADE,
         introspect INTEGER NOT NULL CHECK (introspect IN (0, 1)),
         updated_at TEXT NOT NULL
     ) STRICT;
     ```
   - 表 2：`identity_first_party_grant`（STRICT）：
     ```sql
     CREATE TABLE identity_first_party_grant (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         grant_hash TEXT NOT NULL UNIQUE,
         client_id TEXT NOT NULL REFERENCES "oauthClient" ("clientId") ON DELETE CASCADE,
         user_id INTEGER NOT NULL REFERENCES "user" ("id"),
         authorization_code_id TEXT,
         created_at TEXT NOT NULL,
         expires_at TEXT NOT NULL,
         revoked_at TEXT
     ) STRICT;
     CREATE INDEX identity_first_party_grant_user ON identity_first_party_grant (user_id);
     CREATE INDEX identity_first_party_grant_client ON identity_first_party_grant (client_id);
     CREATE INDEX identity_first_party_grant_expires ON identity_first_party_grant (expires_at);
     ```
   - 表 3：`identity_first_party_revocation_log`（STRICT，单调自增水位，挡并发换码撤权竞态，审查 B1）：
     ```sql
     CREATE TABLE identity_first_party_revocation_log (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         user_id INTEGER,
         client_id TEXT,
         created_at TEXT NOT NULL
     ) STRICT;
     CREATE INDEX identity_first_party_revocation_log_created ON identity_first_party_revocation_log (created_at);
     ```
   - `grant_hash` 为 SHA-256 + 域分隔前缀 `"nb-site-identity/first-party-grant/v1\0"`（base64url 无填充），明文 `grant_id` 为 32 字节随机数 base64url，仅在换码响应返回一次。
   - 最长有效 14 天：`FIRST_PARTY_GRANT_TTL_MS = 14 * 86_400_000`，以模块时钟 `clock.now()` 起算。

2. **客户端管理接口（`src/admin/oauth-clients.ts`）**：
   - `SELECT` 关联 `LEFT JOIN identity_first_party_client fp ON fp.client_id = o."clientId"` 读 `COALESCE(fp.introspect, 0) AS firstPartySessionIntrospect`。
   - `POST admin/oauth-clients`：公开客户端传 `firstPartySessionIntrospect: true` 抛 `IdentityFailure("client_public")`（409）；机密客户端在 `withLibTransaction` 内写入 `identity_first_party_client`；审计参数补 `firstPartySessionIntrospect: Boolean(body.firstPartySessionIntrospect)`（布尔标量）。
   - `PATCH admin/oauth-clients/:id`：
     - `PATCH_PROPERTIES` 追加 `"firstPartySessionIntrospect"`；
     - 公开客户端传 `firstPartySessionIntrospect: true` 抛 `IdentityFailure("client_public")`；
     - 修复空赋值列表拼接（审查 I1）：当 `assignments.length === 0`（如只改 `firstPartySessionIntrospect`）时，执行 `UPDATE "oauthClient" SET "updatedAt" = ? WHERE "id" = ?`，绝不拼出 `SET , "updatedAt"`；
     - 当 `body.firstPartySessionIntrospect !== undefined` 时 upsert `identity_first_party_client`，若从 `1` 改为 `0` 同一写事务调 `revokeFirstPartyGrantsForClient(tx, clientId, nowMs)`；
     - 当 `body.disabled === true && row.disabled !== 1` 时 `revokeOAuthForClient` 同步吊销该客户端全部 `identity_first_party_grant` 并写水位。
   - `rotate-secret`：不吊销已有 `identity_first_party_grant`，仅更新 `oauthClient.clientSecret`。

3. **撤权矩阵、清理与架构守卫（`src/oauth/revoke.ts`、`src/architecture.test.ts`）**：
   - `revokeOAuthForUser(tx, userId, nowMs)`：同事务吊销 `identity_first_party_grant`（`WHERE user_id = ? AND revoked_at IS NULL`）并向 `identity_first_party_revocation_log` 插入 `(user_id, NULL, at)`。覆盖 `endAllSessions`（封禁、改角色、管理员重置密码、结束全部会话、`create-admin`）和 `endOtherSessionsRevokingAllOAuth`（用户自己改密码）。
   - `revokeOAuthForGrant(tx, userId, clientId, nowMs)`：同事务吊销该用户在该客户端的 `identity_first_party_grant` 并写水位 `(user_id, client_id, at)`。
   - `revokeOAuthForClient(tx, clientId, nowMs)` 与 `revokeFirstPartyGrantsForClient(tx, clientId, nowMs)`：同事务吊销该客户端下 `identity_first_party_grant` 并写水位 `(NULL, client_id, at)`。
   - `revokeAccessTokenById(tx, tokenId, nowMs)`：专供 `tokenEndpoint` 并发窗口回退时仅撤这一枚刚发出的访问令牌。
   - `revokeFirstPartyGrantByHash(tx, grantHash, clientId, nowMs)`：供 `session-revoke` 主动撤销本客户端名下单个 `grantId`。
   - **`revokeOAuthForSession` 与 `revokeOAuthForExpiredSessions`**：**不**碰 `identity_first_party_grant`，账号中心单次会话登出不连锁吊销一方 `grantId`。
   - `purgeExpiredOAuthRows(tx, nowMs)`：物理删除过期超过 24 小时宽限期（`expires_at <= libDate(nowMs - 86_400_000)`）的 `identity_first_party_grant` 行（Spec 说明：清理前返回 `expired`，宽限期清理后再验回 `revoked`），以及早于 1 小时的 `identity_first_party_revocation_log` 行。
   - `architecture.test.ts`：新增守卫，禁止 `oauth/revoke.ts` 之外任何产品文件对 `identity_first_party_grant` 执行 `UPDATE`/`DELETE` 或对 `identity_first_party_revocation_log` 执行写入。

4. **一方客户端认证、会话检验/撤销与换码钩子（`src/oauth/first-party.ts`、`src/oauth/mount.ts`）**：
   - **Basic 凭证解析（审查 I5）**：复用与 `@better-auth/core/oauth2` `decodeBasicCredentials` 完全一致的 RFC 6749 规则（`/^Basic +(.*)$/i`、base64 解码、首个 `:` 拆分、`new URLSearchParams("v=...")` 解码，非法 `%` 透传交下游失败，与库行为 100% 对齐），同时允许空 `clientSecret` 以便识别公开客户端回 403 `forbidden`：
     - 缺 `Authorization` / 非 Basic / base64 非法 / 缺 `:` / 空 `clientId` / 客户端不存在 / `disabled === 1` → **401 `invalid_credentials`**（附 `WWW-Authenticate: Basic realm="first-party"`、`Cache-Control: no-store`）；
     - 客户端存在且未停用：若是公开客户端（`tokenEndpointAuthMethod === "none"`）→ **403 `forbidden`**；
     - 机密客户端：空密钥或 `timingSafeEqual(clientSecretHash(secret), storedSecret)` 不匹配 → **401 `invalid_credentials`**；密钥匹配但 `firstPartySessionIntrospect !== 1` → **403 `forbidden`**。
   - **`POST /oauth/first-party/session-check`**：
     - 经 `firstPartyApp`（自带 `no-store`、`bodySizeLimit`、`onError`）；
     - 认证通过后校验 `FirstPartySessionCheckRequest`，在 `conn.read` 查 `identity_first_party_grant g JOIN "user" u ON u."id" = g.user_id WHERE g.grant_hash = ?`：
       - 无行或 `g.client_id !== client.clientId` → `200 {active: false, reason: "revoked"}`；
       - `u.banned === 1` → `200 {active: false, reason: "banned"}`；
       - `g.revoked_at !== null` → `200 {active: false, reason: "revoked"}`（覆盖封禁再解封仍不可复用）；
       - `g.expires_at <= libDate(nowMs)` → `200 {active: false, reason: "expired"}`；
       - `consentRequiredIn(tx, u.id, termsVersion)` → `200 {active: false, reason: "consent_required"}`；
       - 全部通过 → `200 {active: true, user: {id: u.id, username: u.username, displayName: u.name, role: u.role === "admin" ? "admin" : "user"}}`（`role` 按 `session.ts` 同样归一）。
   - **`POST /oauth/first-party/session-revoke`**：
     - 同样的客户端认证 + `FirstPartySessionRevokeRequest` 校验；调 `revokeFirstPartyGrantByHash`，恒回 `200 {}`。
   - **换码签发钩子与并发测试口（`src/oauth/mount.ts`、`src/module.ts`）**：
     - `IdentityOverrides` 新增可选 `afterTokenExchange?: () => Promise<void>` 与 `beforeTokenExchange?: () => Promise<void>`（仅包内测试用），直接确定性复现审查 B1 要求的两个并发窗口（“认领码→插令牌”间与“插令牌→插 grant”间发生改密/撤权）！

### 3.3 `nb-site-server` 按配置装配、停止前中断钩子、顺序备份与硬链接 Blob 池、条款版本核对

1. **扩展 `Surface` 与 `SiteModule` / `ModuleInstance`（`src/module.ts`）**：
   - `export type Surface = "site" | "ingest" | "novels";`
   - `SiteSettings` 新增 `readonly novelsUrl: string | null;`。
   - `ModuleContext<C>` 新增：
     - `readonly dataDir: string;`
     - `readonly firstPartyIdentity: (request: Request) => Promise<Response>;`（同进程调用账号模块一方端点的函数桥，与 `whoami` 同构，未接上或断开时回 503 `unavailable` + `no-store`）。
   - `ModuleInstance` 新增：
     - `readonly firstPartyIdentity?: (request: Request) => Promise<Response>;`（仅账号模块提供，多于一个按 `start_failed` 收口，与 `whoami` 同构）；
     - `onStopping?(): undefined;`（审查 I11：返回类型严格 `undefined` 并在运行时校验，杜绝 `async` 吞 reject；契约定为持续态“进程已进入停止阶段，须中止进行中的可中断长上传并拒绝新起同类长耗时上传”）。
   - `SiteModule<C>` 新增：
     - `isEnabled?(env: Readonly<Record<string, string | undefined>>): boolean;`
     - `readonly backupPhase?: "business" | "identity";`（缺省 `"business"`；`identity` 模块显式声明 `"identity"`，备份时所有 `"business"` 模块在前、`"identity"` 在后，不硬编码模块名字符串）；
     - `backupBlobs?(dataDir: string, copy: Database): readonly string[];`（同步回调，返回相对 `<dataDir>/blobs/<module>/` 的规范路径列表）。

2. **按配置筛选活动模块、CLI 子命令守卫与配置校验（`src/config.ts`、`src/cli.ts`、`src/commands/module-command.ts`、`src/site.ts`）**：
   - `activeModules(env, modules)` 供 `serve`、`migrate`、`backup` 使用；未启用的模块不校验自身配置、不建锁、不建库、不出现在 `/health/ready` 与 `backup`。
   - 模块子命令（审查 I7）：`runModuleCommand` 在读配置、拿锁、建库前先检查 `module.isEnabled?.(env) ?? true`，未启用时直接返回 `{code: "config_invalid", ...}`，绝不触碰数据目录。
   - `NB_SITE_NOVELS_URL` 与 `NB_SITE_NOVELS_WEB_DIR`：
     - 若 `NB_SITE_NOVELS_URL` 设了非空值：始终校验 `parseRootUrl`，主机名不得与 `NB_SITE_URL` 或 `NB_SITE_TELEMETRY_URL` 相同（`same_host`）；若此时设了 `NB_SITE_NOVELS_WEB_DIR`，按 `parseWebDir` 校验。
     - 若有活动模块声明了 `surfaces.includes("novels")` 但未设 `NB_SITE_NOVELS_URL`：报 `{name: "NB_SITE_NOVELS_URL", problem: "missing"}`。
     - 若未设 `NB_SITE_NOVELS_URL`：`NB_SITE_NOVELS_WEB_DIR` 忽略不生效；原三模块零变化。t03 阶段产品 `SITE_MODULES` 尚未注册 `novels` 模块，设了合法 `NB_SITE_NOVELS_URL` 允许启动（合法性已校验）；夹具模块完整验证三主机分派与 `novels` SPA 发页。
   - `serve.ts` 停止时序：`await stop.whenRequested` 触发后，**先**同步调用所有已建成实例的 `instance.onStopping?.()`（捕获并记录异常与非 `undefined` 返回，不阻塞排空），再 `server.stop()` 排空在途请求，再断开 `whoami` 与 `firstPartyIdentity` 桥，再逆序 `close()`。
   - 提示留存：四模块部署时 `stop_grace_period` 公式 `10 + 2 * (模块数 + 1) + 1 = 21s`，将在 `t04`/`t06` 的 Compose 配置与 `nb-site-server/AGENTS.md` 注明。

3. **跨库顺序备份与硬链接 Blob 池（`src/commands/backup.ts`）**：
   - **顺序**：`orderForBackup(active)` 将 `backupPhase !== "identity"` 排在前、`backupPhase === "identity"` 排在后（三模块与四模块均生效，先业务库后账号库，`backup.done` 的 `modules` 按实际顺序输出）。
   - **Blob 清单与 `_blobs/` 池（审查 I8、I9、I10）**：
     - 池目录 `<dataDir>/backups/_blobs/`（权限 `0o700`）；仅当本轮有模块声明 `backupBlobs` 且返回非空列表时才建立并写入。
     - 调用 `module.backupBlobs(dataDir, check)`：若抛错、返回非数组或非字符串数组、含空串/绝对路径/`..`/反斜杠/重复后归一化逃逸出 `<dataDir>/blobs/<module>/` → `backup_failed`（`reason: "prepare_failed"`，带 `module`）。
     - 源文件校验：用 `lstatSync(src)`（不跟随符号链接！防止 `linkSync` 链接符号链接本身）：`ENOENT` 报 `blob_missing`，非普通文件（符号链接/目录等）报 `prepare_failed`，其余读错报 `io_failed`。
     - 写入池文件 `<backupsDir>/_blobs/<module>/<rel>`：
       - 若池文件已存在且 `lstatSync(poolDest).isFile()` 且 `size === srcStat.size` → 复用；若为异常文件或大小不符（如上次断电残留 0 字节文件）→ 删除后重写；
       - 建父目录（`0o700`），先尝试 `linkSync(src, poolDest)`；遇 `EXDEV`/`EPERM`/`EOPNOTSUPP` 退回复制到同目录临时文件 + `fsyncSync` + `renameSync` 原子落盘（临时文件在失败时清理）；
       - 每处理 32 个对象让出一次事件循环并检查 `stop.requested`（被停止时退出并清理 `.partial`）。
     - 清单格式：`<partial>/<module>.blobs.json` 写 `{"schema":"nbook.site-backup-blobs/v1","module":"<name>","blobs":[{"path":"<rel>","size":<bytes>}]}`（发布前验证每条池文件 `lstatSync.isFile() && size === entry.size`）。
     - **过期清理与安全 GC（审查 I8）**：删除超量旧快照后，遍历全部留存快照目录下的 `*.blobs.json` 汇总仍被引用的 `<module>/<rel>`；若任意留存清单不可读、JSON 损坏或 schema 不合法，**立即中止回收并以 `prune_failed` 报错**，绝不误删仍在用的 `_blobs/` 文件！
     - 还原步骤写入 `packages/nb-site-server/AGENTS.md` 与 `docs/specs/site/operations.md`（包含异地拷贝须一并带走 `_blobs/`，并提醒关闭 `NB_SITE_NOVELS_URL` 后旧含小说快照随 `backupKeep` 轮转回收），并在 `backup.test.ts` 加真实还原到全新空目录的端到端测试。

4. **法律条款构建版本与运行版本一致性（`nb-site-web/build/legal-docs.ts`、`nb-site-server/src/commands/serve.ts`、审查 B2 & I6）**：
   - `nb-site-web/build/legal-docs.ts`：在 `buildStart` 记录校验后的统一 `termsVersion`，在 `generateBundle` 发出 `legal-manifest.json`（`{"schema":"nbook.site-legal-manifest/v1","termsVersion":"YYYY-MM-DD"}`），零入口块体积增量；`nb-site-web/tests/build.test.ts` 与 `nb-site-server/image/build.ts` 校验 `legal-manifest.json` 必存在且版本合法。
   - `nb-site-server/src/commands/serve.ts`（独立纯函数放 `src/legal-manifest.ts`，方便单测）：在 `parseSiteConfig` 通过之后、建锁/迁移之前，若活动模块中存在 `identity`（能读出其解析配置 `termsVersion`），分别检查 `base.webDir`（`NB_SITE_WEB_DIR`）与 `base.novelsWebDir`（`NB_SITE_NOVELS_WEB_DIR`）：
     - 用 `lstatSync` 检查 `<dir>/legal-manifest.json`：仅 `ENOENT` 放行；
     - 若存在（含符号链接）：解析 `realpathSync` 并校验 `isInsideDir(dir, real)` 与 `statSync(real).isFile()`，读取并校验 JSON schema 与 `YYYY-MM-DD` 真日期格式；任一失败（悬空链接、逃出目录、不可读、坏 JSON、格式错）→ `config_invalid`（`problem: "bad_format"`）；
     - 若清单 `termsVersion !== identityConfig.termsVersion` → `config_invalid`（`problem: "legal_version_mismatch"`），拒绝启动。
   - 兼容既有测试：`nb-site-server/image/smoke.ts` 改为从 `dist/image/web/legal-manifest.json` 读取 `termsVersion`；`nb-site-web/e2e/real/site.e2e.ts` 的条款升版重启测试改为复制产物到临时目录并把副本里的 `legal-manifest.json` 改成 `next` 后带 `NB_SITE_WEB_DIR` 与 `NB_SITE_IDENTITY_TERMS_VERSION` 重启。

## 4. 切片规划

1. **切片 1：`nb-site-identity-contract` 与 `nb-site-identity` 一方派生会话检验、撤权水位与全量撤权矩阵**
   - 合同包新增路径、`FIRST_PARTY_GRANT_ID_FIELD`、`OAuthClientItem.firstPartySessionIntrospect`、`FirstPartySessionCheck*` / `FirstPartySessionRevoke*`。
   - 账号包新增 `migrations/0005_first_party_session.sql`、更新 `migrations.ts`、`admin/oauth-clients.ts`（含 I1 空赋值修复）、`oauth/revoke.ts`（撤权矩阵 + 水位日志 + 单枚令牌回退 + 宽限清理）、`oauth/first-party.ts`、`oauth/mount.ts`（水印 + 权威令牌查表 + 并发回退）、`app.ts`、`module.ts`、`index.ts`、`architecture.test.ts`、`AGENTS.md`。
   - 补齐账号包测试（含 B1 两类并发窗口确定性测试、I1 仅改能力 PATCH 测试、全量撤权与鉴权顺序测试）；同步更新 `nb-site-web` 夹具以保持类型检查与 `ClientsPage.dom.test.ts` 绿色。
   - 独立提交：`feat(nb-site-identity): add first-party session introspection and revocation matrix`。

2. **切片 2：`nb-site-server` 按配置装配、停止前中断钩子、顺序备份与硬链接 Blob 池、条款清单核对**
   - `nb-site-web/build/legal-docs.ts` 输出 `legal-manifest.json`；更新 `nb-site-web/tests/build.test.ts`、`nb-site-web/e2e/real/site.e2e.ts`、`nb-site-server/image/build.ts`、`nb-site-server/image/smoke.ts`。
   - `nb-site-server` 实现 `Surface` 扩展、`isEnabled`（含 `module-command.ts` 拦截）、`NB_SITE_NOVELS_URL` / `NB_SITE_NOVELS_WEB_DIR`、三主机路由、同进程 `firstPartyIdentity` 桥、`onStopping()` 持续停止态钩子、`backupPhase` 顺序备份 + `<module>.blobs.json` + `_blobs/` 硬链接池/跨盘复制/损坏清单拒绝 GC/还原测试、`legal-manifest.ts` 核对（仅 `serve`）与 `nb-site-server/AGENTS.md` 运维/还原说明。
   - 补齐 `nb-site-server` 单测与子进程测试（`config.test.ts`、`site.test.ts`、`serve.test.ts`、`backup.test.ts`、`commands.test.ts`、`legal-manifest.test.ts`）。
   - 独立提交：`feat(nb-site-server): add opt-in novels assembly, stopping hook, ordered blob backup, and legal version check`。

3. **切片 3：黑盒合同测试（`nb-site-contract-tests`）与 Spec 状态同步**
   - 新增 `packages/nb-site-contract-tests/src/oauth-first-party.test.ts`（完整黑盒覆盖 `site.oauth-provider` 输出 18、验收 23）并更新 `oauth-admin.test.ts`、`operations.test.ts`（未启用小说站零影响、先业务后账号备份顺序、条款清单错配/损坏拒绝启动）。
   - 更新 `docs/specs/site/oauth-provider.md`（晋升输出 18、验收 23，补 `grant_id` 定义与输出 16/`client_public` 说明，润色措辞，记录回退再升级注意事项）与 `docs/specs/site/operations.md`（补 `blob_missing`/`legal_version_mismatch` 词表、还原步骤与 `t03` 已实现证据；真实 `novels` 模块端到端留 `t04` 晋升）。
   - 独立提交：`test(nb-site-contract-tests): verify first-party session check and server foundation contracts`。

## 5. 验收映射

| Spec / ADR 判据 | 覆盖测试 |
|---|---|
| `site.oauth-provider` 输出 18、验收 23：`skipConsent` 与 `first_party_session_introspect` 独立、公开客户端/无能力回 403、错密钥/停用回 401、换码签发 `grant_id` | `nb-site-identity/src/oauth/first-party.test.ts`、`nb-site-contract-tests/src/oauth-first-party.test.ts` |
| `site.oauth-provider` 输出 18、验收 23：全量撤权矩阵（重置密码、改密码、结束全部会话、改角色、封禁再解封、条款升版、停用客户端、取消能力）、换密钥不撤、单次登出不撤、14 天到期、主动撤销、两类换码并发窗口 | `nb-site-identity/src/oauth/first-party.test.ts`、`nb-site-contract-tests/src/oauth-first-party.test.ts` |
| ADR 0065 决策 3：同进程桥与 HTTPS 走同一中间件与鉴权逻辑 | `nb-site-identity/src/oauth/first-party.test.ts`、`nb-site-server/src/serve.test.ts` |
| `site.operations` 输出 13、验收 7：未配 `NB_SITE_NOVELS_URL` 零装配（含子命令拦截）；配后三主机隔离与 `onStopping()` 在排空前触发 | `nb-site-server/src/config.test.ts`、`site.test.ts`、`serve.test.ts`、`commands.test.ts`、`nb-site-contract-tests/src/operations.test.ts` |
| `site.operations` 输出 14：先业务库后 `identity.db` 顺序备份、`<module>.blobs.json` 与 `_blobs/` 硬链接池、跨盘回退、损坏清单中止回收、端到端还原到空目录 | `nb-site-server/src/backup.test.ts`、`nb-site-contract-tests/src/operations.test.ts` |
| `site.operations` 输出 15：`legal-manifest.json` 随构建输出，仅 `serve` 校验版本匹配与文件安全；`smoke:image` 与 `site.e2e.ts` 同步适配 | `nb-site-web/tests/build.test.ts`、`nb-site-server/src/legal-manifest.test.ts`、`nb-site-server/src/serve.test.ts`、`nb-site-contract-tests/src/operations.test.ts` |

## 6. 风险与注意点

1. **换码并发撤权窗口（B1）**：通过 `identity_first_party_revocation_log` 持久化单调水位（跨进程可见）与权威 `oauthAccessToken` 查表封闭“认领码→插令牌”及“插令牌→插 grant”两个窗口；失败时仅撤刚发单枚令牌，不返回缺 `grant_id` 的 200。
2. **第三方客户端零破坏**：非一方客户端（`introspect !== 1`）的 `/oauth2/token` 响应逐字节不变（不带 `grant_id` 键）。
3. **版本回退再升级（I2）**：上一版不认识 `identity_first_party_grant`；若回退期间发生敏感撤权，再升回新版后须按运维手册清空 `identity_first_party_grant`，所有一方子域会话自动重新经 OIDC 建立。
4. **条款版本核对不阻断维护命令（I6）**：仅 `serve` 检查 `legal-manifest.json` 与 `identity` 配置条款版本一致，不阻断 `backup`/`migrate`/`create-admin`；仅 `ENOENT` 放行，坏清单或版本不匹配一律拒启。
