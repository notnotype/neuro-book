-- 账号模块的第五条迁移：一方派生会话检验（docs/specs/site/oauth-provider.md 输出 18、验收 23；ADR 0065 决策 3）自家的三张表。
-- 不改 Better Auth 的任何表（沿用 0003_social.sql 的约定，守住 db/schema.test.ts 与相邻版本向前兼容）。
-- 表名带 identity_ 前缀、STRICT；时间列是模块时钟的到毫秒 ISO 8601 UTC 文本；指向账号的外键不写 ON DELETE（账号不能删除）。

-- 机密客户端的一方派生会话检验能力开关，与 oauthClient.skipConsent 完全独立。
-- 无记录等价于 introspect = 0；只有机密客户端允许写 introspect = 1（由管理接口强制）。
CREATE TABLE identity_first_party_client (
    client_id TEXT PRIMARY KEY REFERENCES "oauthClient" ("clientId") ON DELETE CASCADE,
    introspect INTEGER NOT NULL CHECK (introspect IN (0, 1)),
    updated_at TEXT NOT NULL
) STRICT;

-- 具备一方会话检验能力的机密客户端完成授权码换码后，账号模块为其签发的不透明派生会话凭证（最长有效 14 天）。
-- 库内只存 grant_hash（带域分隔的 SHA-256 base64url），明文仅在换码响应返回一次。
-- 账号级或客户端级撤权在同一写事务写下 revoked_at；账号中心单次会话登出不碰此表。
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

-- 单调递增撤权水位日志：挡住换码途中（认领授权码到写入 grant 之间）并发发生的改密、重置密码、改角色、结束全部会话、
-- 撤销授权、停用客户端或关闭一方能力，跨进程（如 create-admin）同样可见。
CREATE TABLE identity_first_party_revocation_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    client_id TEXT,
    created_at TEXT NOT NULL
) STRICT;
CREATE INDEX identity_first_party_revocation_log_created ON identity_first_party_revocation_log (created_at);
