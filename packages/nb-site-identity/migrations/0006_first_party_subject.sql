-- 账号模块的第六条迁移：一方客户端的用户集（docs/specs/site/oauth-provider.md 输出 19；ADR 0072）。
-- 记“哪些用户经授权码换码为这个一方客户端登录过”，用来限定 user-status 接口只能问这些人。
-- 比 identity_first_party_grant 的凭证行活得久：凭证行过期一天后清掉，而这个接口要覆盖的正是凭证过期之后。
-- 只增不删：用户撤销授权、客户端停用或关闭能力都不清（ADR 0072 的后果一节）；每人每客户端一行。
-- 不改 Better Auth 的任何表；STRICT；外键写法同 0005，指向账号的外键不写 ON DELETE（账号不能删除）。
CREATE TABLE identity_first_party_subject (
    client_id TEXT NOT NULL REFERENCES "oauthClient" ("clientId") ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES "user" ("id"),
    PRIMARY KEY (client_id, user_id)
) STRICT;

-- 已有凭证行里的用户补进去。
INSERT OR IGNORE INTO identity_first_party_subject (client_id, user_id)
SELECT DISTINCT client_id, user_id FROM identity_first_party_grant;
