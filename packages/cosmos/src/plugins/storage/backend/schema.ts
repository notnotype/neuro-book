/**
 * Cosmos 业务库幂等 Schema 迁移：10 张核心业务表（v1）+ Phase 3 的 3 张表（v2）+ 媒体缓存表与多平台扩展（v3）+ Phase 2 智能推荐与跨源聚类表（v4）+ 1 张 `items_fts` FTS5 虚表。
 */

import type {Database} from "bun:sqlite";

export const COSMOS_SCHEMA_VERSION = 4;

export const COSMOS_BUSINESS_TABLES = [
    "sources",
    "connector_state",
    "stories",
    "raw_items",
    "items",
    "story_tags",
    "briefs",
    "delivery_rules",
    "delivery_logs",
    "ingest_runs",
    // v2：Phase 3 垂直闭环新增
    "watchdog_rules",
    "watchdog_alerts",
    "feed_feedback",
    // v3：受控媒体缓存与多平台采集扩展
    "media_assets",
    // v4：Phase 2 智能推荐引擎（语义富化缓存、行为事件账本、双周期兴趣权重与跨源事件聚类）
    "item_enrichments",
    "user_events",
    "interest_weights",
    "story_clusters",
    "story_members",
] as const;

export const COSMOS_FTS_TABLE = "items_fts";

const MIGRATION_V1_STATEMENTS: readonly string[] = [
    `CREATE TABLE IF NOT EXISTS schema_migrations (
        version     INTEGER PRIMARY KEY,
        applied_at  INTEGER NOT NULL
    )`,
    // 1. 信息源配置表（不存明文密钥或私密群号，敏感项仅存 secret_ref；删除采用 deleted_at 墓碑语义）
    `CREATE TABLE IF NOT EXISTS sources (
        id                   TEXT PRIMARY KEY,
        name                 TEXT NOT NULL,
        kind                 TEXT NOT NULL CHECK (kind IN ('rss', 'qq_group', 'manual', 'bilibili', 'x')),
        enabled              INTEGER NOT NULL DEFAULT 1,
        config_json          TEXT NOT NULL DEFAULT '{}',
        secret_ref           TEXT,
        schedule_interval_ms INTEGER,
        cursor               TEXT,
        last_run_at          INTEGER,
        last_error           TEXT,
        revision             INTEGER NOT NULL DEFAULT 1,
        deleted_at           INTEGER,
        created_at           INTEGER NOT NULL,
        updated_at           INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sources_active ON sources(deleted_at, enabled, kind)`,

    // 2. 连接器非秘密状态存储（ETag / Last-Modified / 游标，带 version CAS）
    `CREATE TABLE IF NOT EXISTS connector_state (
        namespace   TEXT NOT NULL,
        key         TEXT NOT NULL,
        value_json  TEXT NOT NULL,
        version     INTEGER NOT NULL DEFAULT 1,
        updated_at  INTEGER NOT NULL,
        PRIMARY KEY (namespace, key)
    )`,

    // 3. 聚合情报事件表（先于 items 创建避免循环外键；primary_item_id 为逻辑引用）
    `CREATE TABLE IF NOT EXISTS stories (
        id                  TEXT PRIMARY KEY,
        title               TEXT NOT NULL,
        summary             TEXT,
        kind                TEXT NOT NULL DEFAULT 'event' CHECK (kind IN ('event', 'document', 'thread', 'topic_pulse', 'cross_source_cluster')),
        producer            TEXT NOT NULL DEFAULT 'system' CHECK (producer IN ('system', 'agent', 'human')),
        signal_level        TEXT NOT NULL DEFAULT 'normal' CHECK (signal_level IN ('normal', 'watch', 'alert')),
        status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'muted')),
        read_state          TEXT NOT NULL DEFAULT 'unread' CHECK (read_state IN ('unread', 'updated', 'read')),
        is_starred          INTEGER NOT NULL DEFAULT 0,
        revision            INTEGER NOT NULL DEFAULT 1,
        last_seen_revision  INTEGER NOT NULL DEFAULT 0,
        primary_item_id     TEXT,
        item_count          INTEGER NOT NULL DEFAULT 1,
        latest_activity_at  INTEGER NOT NULL,
        created_at          INTEGER NOT NULL,
        updated_at          INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_stories_radar ON stories(status, signal_level, latest_activity_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_stories_read ON stories(read_state, latest_activity_at DESC)`,

    // 4. 原始捕获证据表
    `CREATE TABLE IF NOT EXISTS raw_items (
        id              TEXT PRIMARY KEY,
        source_id       TEXT NOT NULL REFERENCES sources(id) ON DELETE RESTRICT,
        external_key    TEXT NOT NULL,
        idempotency_key TEXT UNIQUE,
        payload_ref     TEXT,
        raw_excerpt     TEXT,
        captured_at     INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_raw_items_source_key ON raw_items(source_id, external_key, captured_at DESC)`,

    // 5. 规范化情报条目表（同源按 external_key 严格去重）
    `CREATE TABLE IF NOT EXISTS items (
        id                  TEXT PRIMARY KEY,
        source_id           TEXT NOT NULL REFERENCES sources(id) ON DELETE RESTRICT,
        story_id            TEXT REFERENCES stories(id) ON DELETE SET NULL,
        external_key        TEXT NOT NULL,
        content_fingerprint TEXT NOT NULL,
        source_kind         TEXT NOT NULL CHECK (source_kind IN ('rss', 'qq_group', 'manual', 'bilibili', 'x')),
        content_kind        TEXT NOT NULL DEFAULT 'article',
        title               TEXT NOT NULL,
        summary             TEXT,
        content_text        TEXT NOT NULL,
        content_blocks_json TEXT,
        web_url             TEXT,
        author_name         TEXT,
        author_handle       TEXT,
        media_json          TEXT,
        platform_meta_json  TEXT,
        signal_score        REAL NOT NULL DEFAULT 0,
        signal_flags_json   TEXT NOT NULL DEFAULT '[]',
        published_at        INTEGER,
        captured_at         INTEGER NOT NULL,
        updated_at          INTEGER NOT NULL,
        UNIQUE (source_id, external_key)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_items_feed ON items(published_at DESC, captured_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_items_story ON items(story_id, published_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_items_source_time ON items(source_id, captured_at DESC)`,

    // 6. 全文检索虚拟表（FTS5 + unicode61）
    `CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(
        item_id UNINDEXED,
        title,
        summary,
        content_text,
        author_name,
        tokenize = 'unicode61'
    )`,

    // 独立 FTS 表没有外键级联：items 行无论经哪条路径被删，索引行都必须同事务跟着删，
    // 否则搜索（直接读 items_fts）会返回已不存在的条目。
    `CREATE TRIGGER IF NOT EXISTS items_fts_after_delete AFTER DELETE ON items BEGIN
        DELETE FROM items_fts WHERE item_id = old.id;
    END`,
    // 清掉触发器出现之前可能遗留的孤儿索引行（幂等）。
    `DELETE FROM items_fts WHERE item_id NOT IN (SELECT id FROM items)`,

    // 7. 轻量标签与专题归属
    `CREATE TABLE IF NOT EXISTS story_tags (
        story_id    TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        tag         TEXT NOT NULL,
        source      TEXT NOT NULL DEFAULT 'agent' CHECK (source IN ('system', 'agent', 'human')),
        created_at  INTEGER NOT NULL,
        PRIMARY KEY (story_id, tag)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_story_tags_tag ON story_tags(tag, story_id)`,

    // 8. 研报与安全 HTML 简报表
    `CREATE TABLE IF NOT EXISTS briefs (
        id                  TEXT PRIMARY KEY,
        story_id            TEXT REFERENCES stories(id) ON DELETE SET NULL,
        kind                TEXT NOT NULL CHECK (kind IN ('story_deep_read', 'daily_digest', 'alert_brief', 'custom_html')),
        render_mode         TEXT NOT NULL CHECK (render_mode IN ('markdown', 'custom_html')),
        version             INTEGER NOT NULL DEFAULT 1,
        headline            TEXT NOT NULL,
        summary             TEXT NOT NULL,
        markdown_body       TEXT,
        html_body           TEXT,
        html_sha256         TEXT,
        evidence_json       TEXT NOT NULL DEFAULT '[]',
        memory_refs_json    TEXT NOT NULL DEFAULT '[]',
        producer            TEXT NOT NULL DEFAULT 'agent',
        model_id            TEXT,
        created_at          INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_briefs_story ON briefs(story_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_briefs_kind ON briefs(kind, created_at DESC)`,

    // 9. QQ 推送规则与送达账本
    `CREATE TABLE IF NOT EXISTS delivery_rules (
        id                  TEXT PRIMARY KEY,
        name                TEXT NOT NULL,
        enabled             INTEGER NOT NULL DEFAULT 1,
        channel             TEXT NOT NULL DEFAULT 'qq_onebot11',
        target_label        TEXT NOT NULL,
        target_secret_ref   TEXT NOT NULL,
        trigger_mode        TEXT NOT NULL CHECK (trigger_mode IN ('schedule', 'alert', 'both')),
        cron_expr           TEXT,
        min_signal_level    TEXT NOT NULL DEFAULT 'alert' CHECK (min_signal_level IN ('normal', 'watch', 'alert')),
        filter_json         TEXT NOT NULL DEFAULT '{}',
        template_mode       TEXT NOT NULL DEFAULT 'text_summary' CHECK (template_mode IN ('text_summary', 'brief_link', 'digest_card')),
        cooldown_seconds    INTEGER NOT NULL DEFAULT 300,
        last_sent_at        INTEGER,
        created_at          INTEGER NOT NULL,
        updated_at          INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS delivery_logs (
        id                  TEXT PRIMARY KEY,
        rule_id             TEXT NOT NULL REFERENCES delivery_rules(id) ON DELETE CASCADE,
        brief_id            TEXT REFERENCES briefs(id) ON DELETE SET NULL,
        story_id            TEXT REFERENCES stories(id) ON DELETE SET NULL,
        idempotency_key     TEXT NOT NULL UNIQUE,
        status              TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'failed', 'skipped')),
        error_code          TEXT,
        error_message       TEXT,
        sent_at             INTEGER,
        created_at          INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_delivery_logs_rule ON delivery_logs(rule_id, created_at DESC)`,

    // 10. 轻量采集运行日志
    `CREATE TABLE IF NOT EXISTS ingest_runs (
        id                  TEXT PRIMARY KEY,
        source_id           TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
        trigger_kind        TEXT NOT NULL CHECK (trigger_kind IN ('schedule', 'manual', 'realtime_ws')),
        status              TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
        fetched_count       INTEGER NOT NULL DEFAULT 0,
        created_count       INTEGER NOT NULL DEFAULT 0,
        updated_count       INTEGER NOT NULL DEFAULT 0,
        duplicate_count     INTEGER NOT NULL DEFAULT 0,
        error_code          TEXT,
        error_message       TEXT,
        started_at          INTEGER NOT NULL,
        finished_at         INTEGER
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ingest_runs_source ON ingest_runs(source_id, started_at DESC)`,
];

/**
 * v2（Phase 3）：Watchdog 规则与告警、个性化信息流的“多看 / 少看”反馈。
 * 告警只存脱敏摘录（`matched_excerpt`）与条目引用；原群号、成员账号从不进这些表。
 */
const MIGRATION_V2_STATEMENTS: readonly string[] = [
    `CREATE TABLE IF NOT EXISTS watchdog_rules (
        id               TEXT PRIMARY KEY,
        name             TEXT NOT NULL,
        enabled          INTEGER NOT NULL DEFAULT 1,
        kind             TEXT NOT NULL CHECK (kind IN ('keyword', 'regex', 'mention', 'semantic')),
        pattern          TEXT NOT NULL DEFAULT '',
        source_id        TEXT REFERENCES sources(id) ON DELETE CASCADE,
        severity         TEXT NOT NULL DEFAULT 'watch' CHECK (severity IN ('normal', 'watch', 'alert')),
        cooldown_seconds INTEGER NOT NULL DEFAULT 300,
        notify_json      TEXT NOT NULL DEFAULT '{}',
        last_hit_at      INTEGER,
        snoozed_until    INTEGER,
        created_at       INTEGER NOT NULL,
        updated_at       INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS watchdog_alerts (
        id              TEXT PRIMARY KEY,
        rule_id         TEXT NOT NULL REFERENCES watchdog_rules(id) ON DELETE CASCADE,
        item_id         TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        source_id       TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
        severity        TEXT NOT NULL CHECK (severity IN ('normal', 'watch', 'alert')),
        status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'read', 'resolved')),
        reason          TEXT NOT NULL,
        matched_excerpt TEXT NOT NULL,
        notified_json   TEXT NOT NULL DEFAULT '{}',
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        UNIQUE (rule_id, item_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_watchdog_alerts_status ON watchdog_alerts(status, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS feed_feedback (
        id          TEXT PRIMARY KEY,
        item_id     TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        source_id   TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
        signal      TEXT NOT NULL CHECK (signal IN ('more', 'less')),
        terms_json  TEXT NOT NULL DEFAULT '[]',
        created_at  INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_feed_feedback_source ON feed_feedback(source_id, created_at DESC)`,
];

/**
 * v3：受控媒体缓存表（`media_assets`），并放宽 `sources.kind` 与 `items.source_kind` 约束以容纳 B 站与 X，
 * 同时为 `items` 增补 `platform_meta_json` 保存平台结构化元信息。
 */
const MIGRATION_V3_MEDIA_STATEMENTS: readonly string[] = [
    `CREATE TABLE IF NOT EXISTS media_assets (
        id               TEXT PRIMARY KEY,
        source_url       TEXT NOT NULL UNIQUE,
        sha256           TEXT NOT NULL,
        mime_type        TEXT NOT NULL,
        byte_size        INTEGER NOT NULL,
        file_name        TEXT NOT NULL,
        referer          TEXT,
        created_at       INTEGER NOT NULL,
        last_accessed_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_media_assets_sha256 ON media_assets(sha256)`,
];

function tableSql(db: Database, table: string): string | null {
    const row = db.query<{sql: string | null}, [string]>(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?",
    ).get(table);
    return row?.sql ?? null;
}

function tableHasColumn(db: Database, table: string, column: string): boolean {
    const rows = db.query<{name: string}, []>(`PRAGMA table_info(${table})`).all();
    return rows.some((row) => row.name === column);
}

/**
 * 已有 v1/v2 库升级到 v3 时重建 `sources` 与 `items`：
 * 按 SQLite 官方 12 步表重建要求在事务外关闭外键检查、事务内建新表拷数据再替换、事务外重开外键并做完整性核验。
 * 使用新建 `*_v3` -> 删旧表 -> 重命名新表，避免 SQLite 改写其它引用表里的外键目标名。
 */
function upgradeLegacyTablesToV3(db: Database): void {
    const sourcesSql = tableSql(db, "sources");
    const itemsSql = tableSql(db, "items");
    const needSourcesRebuild = sourcesSql !== null && (!sourcesSql.includes("'bilibili'") || !sourcesSql.includes("'x'"));
    const needItemsRebuild = itemsSql !== null && (!itemsSql.includes("'bilibili'") || !itemsSql.includes("'x'") || !tableHasColumn(db, "items", "platform_meta_json"));
    if (!needSourcesRebuild && !needItemsRebuild) return;

    const fkBefore = db.query<{foreign_keys: number}, []>("PRAGMA foreign_keys").get()?.foreign_keys ?? 1;
    db.exec("PRAGMA foreign_keys = OFF");
    try {
        db.transaction(() => {
            if (needSourcesRebuild) {
                db.exec(`CREATE TABLE sources_v3 (
                    id                   TEXT PRIMARY KEY,
                    name                 TEXT NOT NULL,
                    kind                 TEXT NOT NULL CHECK (kind IN ('rss', 'qq_group', 'manual', 'bilibili', 'x')),
                    enabled              INTEGER NOT NULL DEFAULT 1,
                    config_json          TEXT NOT NULL DEFAULT '{}',
                    secret_ref           TEXT,
                    schedule_interval_ms INTEGER,
                    cursor               TEXT,
                    last_run_at          INTEGER,
                    last_error           TEXT,
                    revision             INTEGER NOT NULL DEFAULT 1,
                    deleted_at           INTEGER,
                    created_at           INTEGER NOT NULL,
                    updated_at           INTEGER NOT NULL
                )`);
                db.exec(`INSERT INTO sources_v3 (
                    id, name, kind, enabled, config_json, secret_ref, schedule_interval_ms,
                    cursor, last_run_at, last_error, revision, deleted_at, created_at, updated_at
                ) SELECT
                    id, name, kind, enabled, config_json, secret_ref, schedule_interval_ms,
                    cursor, last_run_at, last_error, revision, deleted_at, created_at, updated_at
                FROM sources`);
                db.exec("DROP TABLE sources");
                db.exec("ALTER TABLE sources_v3 RENAME TO sources");
                db.exec("CREATE INDEX IF NOT EXISTS idx_sources_active ON sources(deleted_at, enabled, kind)");
            }

            if (needItemsRebuild) {
                const hasPlatformMeta = tableHasColumn(db, "items", "platform_meta_json");
                db.exec(`CREATE TABLE items_v3 (
                    id                  TEXT PRIMARY KEY,
                    source_id           TEXT NOT NULL REFERENCES sources(id) ON DELETE RESTRICT,
                    story_id            TEXT REFERENCES stories(id) ON DELETE SET NULL,
                    external_key        TEXT NOT NULL,
                    content_fingerprint TEXT NOT NULL,
                    source_kind         TEXT NOT NULL CHECK (source_kind IN ('rss', 'qq_group', 'manual', 'bilibili', 'x')),
                    content_kind        TEXT NOT NULL DEFAULT 'article',
                    title               TEXT NOT NULL,
                    summary             TEXT,
                    content_text        TEXT NOT NULL,
                    content_blocks_json TEXT,
                    web_url             TEXT,
                    author_name         TEXT,
                    author_handle       TEXT,
                    media_json          TEXT,
                    platform_meta_json  TEXT,
                    signal_score        REAL NOT NULL DEFAULT 0,
                    signal_flags_json   TEXT NOT NULL DEFAULT '[]',
                    published_at        INTEGER,
                    captured_at         INTEGER NOT NULL,
                    updated_at          INTEGER NOT NULL,
                    UNIQUE (source_id, external_key)
                )`);
                db.exec(`INSERT INTO items_v3 (
                    id, source_id, story_id, external_key, content_fingerprint,
                    source_kind, content_kind, title, summary, content_text,
                    content_blocks_json, web_url, author_name, author_handle, media_json,
                    platform_meta_json, signal_score, signal_flags_json, published_at, captured_at, updated_at
                ) SELECT
                    id, source_id, story_id, external_key, content_fingerprint,
                    source_kind, content_kind, title, summary, content_text,
                    content_blocks_json, web_url, author_name, author_handle, media_json,
                    ${hasPlatformMeta ? "platform_meta_json" : "NULL"}, signal_score, signal_flags_json, published_at, captured_at, updated_at
                FROM items`);
                db.exec("DROP TABLE items");
                db.exec("ALTER TABLE items_v3 RENAME TO items");
                db.exec("CREATE INDEX IF NOT EXISTS idx_items_feed ON items(published_at DESC, captured_at DESC)");
                db.exec("CREATE INDEX IF NOT EXISTS idx_items_story ON items(story_id, published_at DESC)");
                db.exec("CREATE INDEX IF NOT EXISTS idx_items_source_time ON items(source_id, captured_at DESC)");
                db.exec(`CREATE TRIGGER IF NOT EXISTS items_fts_after_delete AFTER DELETE ON items BEGIN
                    DELETE FROM items_fts WHERE item_id = old.id;
                END`);
            }
        })();
    } finally {
        db.exec(`PRAGMA foreign_keys = ${fkBefore ? "ON" : "OFF"}`);
    }

    const fkViolations = db.query<Record<string, unknown>, []>("PRAGMA foreign_key_check").all();
    if (fkViolations.length > 0) {
        throw new Error(`Cosmos v3 schema migration failed foreign key integrity check (${String(fkViolations.length)} violations).`);
    }
}

/**
 * v4：Phase 2 智能推荐流引擎——语义打标缓存、全链路行为事件、双周期衰减兴趣权重与跨源事件聚类关系。
 */
const MIGRATION_V4_STATEMENTS: readonly string[] = [
    // 1. 后台语义富化缓存（按 content_fingerprint + profile_hash 复用，避免重复调用模型）
    `CREATE TABLE IF NOT EXISTS item_enrichments (
        item_id             TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
        content_fingerprint TEXT NOT NULL,
        profile_hash        TEXT NOT NULL,
        topics_json         TEXT NOT NULL DEFAULT '[]',
        entities_json       TEXT NOT NULL DEFAULT '[]',
        content_format      TEXT NOT NULL DEFAULT 'other' CHECK (content_format IN ('deep_article', 'news_flash', 'video_guide', 'discussion', 'open_source', 'other')),
        density_score       REAL NOT NULL DEFAULT 5,
        semantic_score      REAL NOT NULL DEFAULT 50,
        reason_text         TEXT NOT NULL DEFAULT '',
        model_id            TEXT,
        enriched_at         INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_item_enrichments_profile ON item_enrichments(profile_hash, enriched_at DESC)`,

    // 2. 显隐式全链路行为信号账本（producer_id 预留给 Phase 3 自营 Bot 团队积分核算）
    `CREATE TABLE IF NOT EXISTS user_events (
        id           TEXT PRIMARY KEY,
        item_id      TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        source_id    TEXT NOT NULL,
        producer_id  TEXT NOT NULL,
        event_type   TEXT NOT NULL CHECK (event_type IN ('impression', 'open', 'read_progress', 'quick_bounce', 'bookmark', 'excerpt', 'more', 'less')),
        scope        TEXT NOT NULL DEFAULT 'item' CHECK (scope IN ('item', 'topic', 'author', 'source')),
        target_value TEXT,
        dwell_ms     INTEGER NOT NULL DEFAULT 0,
        scroll_ratio REAL NOT NULL DEFAULT 0,
        weight_delta REAL NOT NULL DEFAULT 0,
        created_at   INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_user_events_item_type ON user_events(item_id, event_type, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_user_events_producer ON user_events(producer_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_user_events_type_time ON user_events(event_type, created_at DESC)`,

    // 3. 双周期衰减兴趣权重与屏蔽账本（长期 30 天半衰期 / 短期 3 天半衰期）
    `CREATE TABLE IF NOT EXISTS interest_weights (
        kind        TEXT NOT NULL CHECK (kind IN ('topic', 'author', 'source', 'producer')),
        key         TEXT NOT NULL,
        label       TEXT NOT NULL,
        long_score  REAL NOT NULL DEFAULT 0,
        short_score REAL NOT NULL DEFAULT 0,
        muted       INTEGER NOT NULL DEFAULT 0,
        updated_at  INTEGER NOT NULL,
        PRIMARY KEY (kind, key)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_interest_weights_kind_muted ON interest_weights(kind, muted, updated_at DESC)`,

    // 4. 跨源事件聚类元信息与成员映射（与 topic_pulse 互不干扰）
    `CREATE TABLE IF NOT EXISTS story_clusters (
        story_id          TEXT PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE,
        lead_item_id      TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        source_kinds_json TEXT NOT NULL DEFAULT '[]',
        confidence        REAL NOT NULL DEFAULT 0,
        updated_at        INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_story_clusters_lead ON story_clusters(lead_item_id)`,
    `CREATE TABLE IF NOT EXISTS story_members (
        story_id    TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        item_id     TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        role        TEXT NOT NULL DEFAULT 'sibling' CHECK (role IN ('lead', 'sibling')),
        confidence  REAL NOT NULL DEFAULT 1,
        added_at    INTEGER NOT NULL,
        PRIMARY KEY (story_id, item_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_story_members_item ON story_members(item_id)`,
];

/**
 * 已有 v1/v2/v3 库升级到 v4 时放宽 `stories.kind` 约束以容纳 `cross_source_cluster`：
 * 同样按 SQLite 官方 12 步表重建要求，先关外键、事务内拷表替换、重开外键并做完整性校验。
 */
function upgradeLegacyStoriesToV4(db: Database): void {
    const storiesSql = tableSql(db, "stories");
    if (storiesSql === null || storiesSql.includes("'cross_source_cluster'")) return;

    const fkBefore = db.query<{foreign_keys: number}, []>("PRAGMA foreign_keys").get()?.foreign_keys ?? 1;
    db.exec("PRAGMA foreign_keys = OFF");
    try {
        db.transaction(() => {
            db.exec(`CREATE TABLE stories_v4 (
                id                  TEXT PRIMARY KEY,
                title               TEXT NOT NULL,
                summary             TEXT,
                kind                TEXT NOT NULL DEFAULT 'event' CHECK (kind IN ('event', 'document', 'thread', 'topic_pulse', 'cross_source_cluster')),
                producer            TEXT NOT NULL DEFAULT 'system' CHECK (producer IN ('system', 'agent', 'human')),
                signal_level        TEXT NOT NULL DEFAULT 'normal' CHECK (signal_level IN ('normal', 'watch', 'alert')),
                status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'muted')),
                read_state          TEXT NOT NULL DEFAULT 'unread' CHECK (read_state IN ('unread', 'updated', 'read')),
                is_starred          INTEGER NOT NULL DEFAULT 0,
                revision            INTEGER NOT NULL DEFAULT 1,
                last_seen_revision  INTEGER NOT NULL DEFAULT 0,
                primary_item_id     TEXT,
                item_count          INTEGER NOT NULL DEFAULT 1,
                latest_activity_at  INTEGER NOT NULL,
                created_at          INTEGER NOT NULL,
                updated_at          INTEGER NOT NULL
            )`);
            db.exec(`INSERT INTO stories_v4 (
                id, title, summary, kind, producer, signal_level, status, read_state,
                is_starred, revision, last_seen_revision, primary_item_id, item_count,
                latest_activity_at, created_at, updated_at
            ) SELECT
                id, title, summary, kind, producer, signal_level, status, read_state,
                is_starred, revision, last_seen_revision, primary_item_id, item_count,
                latest_activity_at, created_at, updated_at
            FROM stories`);
            db.exec("DROP TABLE stories");
            db.exec("ALTER TABLE stories_v4 RENAME TO stories");
            db.exec("CREATE INDEX IF NOT EXISTS idx_stories_radar ON stories(status, signal_level, latest_activity_at DESC)");
            db.exec("CREATE INDEX IF NOT EXISTS idx_stories_read ON stories(read_state, latest_activity_at DESC)");
        })();
    } finally {
        db.exec(`PRAGMA foreign_keys = ${fkBefore ? "ON" : "OFF"}`);
    }

    const fkViolations = db.query<Record<string, unknown>, []>("PRAGMA foreign_key_check").all();
    if (fkViolations.length > 0) {
        throw new Error(`Cosmos v4 schema migration failed foreign key integrity check (${String(fkViolations.length)} violations).`);
    }
}

export function applyCosmosMigrations(db: Database, nowMs: number = Date.now()): void {
    db.transaction(() => {
        for (const sql of MIGRATION_V1_STATEMENTS) {
            db.exec(sql);
        }
        db.query("INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(1, nowMs);
        for (const sql of MIGRATION_V2_STATEMENTS) {
            db.exec(sql);
        }
        db.query("INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(2, nowMs);
    })();

    upgradeLegacyTablesToV3(db);

    db.transaction(() => {
        for (const sql of MIGRATION_V3_MEDIA_STATEMENTS) {
            db.exec(sql);
        }
        db.query("INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(3, nowMs);
    })();

    upgradeLegacyStoriesToV4(db);

    db.transaction(() => {
        for (const sql of MIGRATION_V4_STATEMENTS) {
            db.exec(sql);
        }
        db.query("INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(
            COSMOS_SCHEMA_VERSION,
            nowMs,
        );
    })();
}
