-- 时刻一律是 Unix 毫秒。写库只用同步的 db.transaction：事务里不能 await（模块只有这一条连接）。

-- 登录两张表的形状由 nb-site-bff 约定。
CREATE TABLE oidc_states (
    state_hash TEXT PRIMARY KEY,
    browser_bind_hash TEXT NOT NULL,
    nonce TEXT NOT NULL,
    code_verifier TEXT NOT NULL,
    next_path TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);
CREATE INDEX idx_oidc_states_browser ON oidc_states (browser_bind_hash, created_at);
CREATE INDEX idx_oidc_states_expires ON oidc_states (expires_at);

CREATE TABLE bff_sessions (
    session_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    grant_id TEXT NOT NULL,
    last_checked_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);
CREATE INDEX idx_bff_sessions_user ON bff_sessions (user_id);
CREATE INDEX idx_bff_sessions_expires ON bff_sessions (expires_at);

-- 账号站身份的投影。grant_id 是最近一次登录拿到的复核凭证：退出与清会话都不删，每小时复核用它。
CREATE TABLE accounts (
    user_id INTEGER PRIMARY KEY,
    username TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'admin')),
    last_checked_at INTEGER NOT NULL,
    last_status TEXT NOT NULL,
    grant_id TEXT,
    grant_expires_at INTEGER
);
CREATE INDEX idx_accounts_username ON accounts (username);

-- 发布者名不删除。frozen_by 为 NULL 表示市场自己冻结的。
CREATE TABLE publishers (
    name TEXT PRIMARY KEY,
    owner_user_id INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('active', 'frozen')),
    frozen_reason TEXT,
    frozen_by INTEGER,
    created_at INTEGER NOT NULL
);
CREATE INDEX idx_publishers_owner ON publishers (owner_user_id);

CREATE TABLE name_alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    publisher TEXT NOT NULL REFERENCES publishers (name),
    similar_to TEXT NOT NULL REFERENCES publishers (name),
    rule TEXT NOT NULL CHECK (rule IN ('edit', 'hyphen')),
    created_at INTEGER NOT NULL
);

CREATE TABLE plugins (
    id TEXT PRIMARY KEY,
    publisher TEXT NOT NULL REFERENCES publishers (name),
    -- 登记时给的 owner/repo；repo_key 是它的小写，只用来查找与提示，不做唯一性。
    repo_input TEXT NOT NULL,
    repo_key TEXT NOT NULL,
    verified INTEGER NOT NULL DEFAULT 0,
    -- 钉住的来源。
    repo_id INTEGER,
    repo_path TEXT,
    -- 市场检查时发现的新来源；作者改的仓库地址另存在 requested_repo。
    source_pending_id INTEGER,
    source_pending_path TEXT,
    requested_repo TEXT,
    requested_at INTEGER,
    delisted INTEGER NOT NULL DEFAULT 0,
    atom_etag TEXT,
    next_check_at INTEGER NOT NULL,
    last_check_at INTEGER,
    last_manual_at INTEGER,
    transient_reason TEXT,
    check_error_json TEXT,
    first_included_at INTEGER,
    created_at INTEGER NOT NULL
);
CREATE INDEX idx_plugins_publisher ON plugins (publisher);
CREATE INDEX idx_plugins_repo_key ON plugins (repo_key);
CREATE INDEX idx_plugins_next_check ON plugins (next_check_at);
-- 一个仓库只归一个验证过的登记；没验证过的登记占不住仓库。
CREATE UNIQUE INDEX uq_plugins_verified_repo ON plugins (repo_id) WHERE verified = 1 AND repo_id IS NOT NULL;

-- 版本有行就是版本号用过了。refused 与 withdrawn 是终态。
CREATE TABLE versions (
    plugin_id TEXT NOT NULL REFERENCES plugins (id) ON DELETE CASCADE,
    version TEXT NOT NULL,
    tag TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('check_failed', 'pending', 'included', 'refused', 'withdrawn')),
    -- 写进索引的版本项（不含 url 与 publishedAt），检查通过时才有。
    info_json TEXT,
    sha256 TEXT,
    size INTEGER,
    -- 附件第一跳的 github.com 地址。
    asset_url TEXT,
    checked_repo_id INTEGER,
    checked_repo_path TEXT,
    failure_json TEXT,
    pending_reasons TEXT NOT NULL DEFAULT '[]',
    findings_json TEXT NOT NULL DEFAULT '[]',
    decided_by INTEGER,
    decided_at INTEGER,
    decision_reason TEXT,
    withdrawn_reason TEXT,
    withdrawn_by INTEGER,
    included_at INTEGER,
    head_404_since INTEGER,
    last_head_at INTEGER,
    hosted_sha256 TEXT,
    hosted_problem TEXT,
    PRIMARY KEY (plugin_id, version)
);
CREATE INDEX idx_versions_state ON versions (state);

-- 发现了、还没有版本行的标签。发现即记账，排队、重启、被挤出 atom 的 10 条窗口都不漏。
CREATE TABLE check_attempts (
    plugin_id TEXT NOT NULL REFERENCES plugins (id) ON DELETE CASCADE,
    tag TEXT NOT NULL,
    version TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    crashes INTEGER NOT NULL DEFAULT 0,
    first_seen_at INTEGER NOT NULL,
    next_try_at INTEGER NOT NULL,
    last_reason TEXT,
    gave_up INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (plugin_id, tag)
);

-- plugin_id 不引用 plugins：可以封禁市场里没登记的插件。
CREATE TABLE bans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plugin_id TEXT NOT NULL,
    versions TEXT NOT NULL,
    reason TEXT NOT NULL,
    note TEXT,
    at INTEGER NOT NULL,
    created_by_kind TEXT NOT NULL CHECK (created_by_kind IN ('admin', 'cli', 'system')),
    created_by_user INTEGER,
    revoked_at INTEGER,
    revoked_by_kind TEXT,
    revoked_by_user INTEGER
);

CREATE TABLE audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_kind TEXT NOT NULL CHECK (actor_kind IN ('admin', 'cli', 'system')),
    actor_user_id INTEGER,
    action TEXT NOT NULL,
    object TEXT NOT NULL,
    reason TEXT,
    at INTEGER NOT NULL
);

-- last_generated_at、last_signed_ok_at、public_key。
CREATE TABLE market_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
