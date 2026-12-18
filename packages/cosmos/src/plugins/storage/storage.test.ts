import {afterEach, describe, expect, test} from "bun:test";
import {Database} from "bun:sqlite";
import {rmSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import {makeCosmosTempDir} from "cosmos/server/testing/temp-dir";

import {CosmosDatabaseLockError, openCosmosDatabase, SQLITE_PRAGMA_SEQUENCE} from "./backend/database";
import {computeContentFingerprint, deriveExternalKey, toFtsMatchQuery} from "./backend/keys";
import {COSMOS_BUSINESS_TABLES, COSMOS_FTS_TABLE, COSMOS_SCHEMA_VERSION} from "./backend/schema";

const createdDirs: string[] = [];

function createTempDir(): string {
    const dir = makeCosmosTempDir("cosmos-storage-");
    createdDirs.push(dir);
    return dir;
}

afterEach(() => {
    while (createdDirs.length > 0) {
        const dir = createdDirs.pop()!;
        rmSync(dir, {recursive: true, force: true});
    }
});

describe("cosmos.storage", () => {
    test("严格按序执行 PRAGMA、建齐 10 张业务表与 items_fts 虚表并支持幂等重启", () => {
        const dir = createTempDir();
        const dbPath = join(dir, "cosmos.sqlite");
        const executedPragmas: string[] = [];

        const first = openCosmosDatabase({
            dbPath,
            onPragma: (statement) => executedPragmas.push(statement),
        });
        try {
            expect(executedPragmas).toEqual([...SQLITE_PRAGMA_SEQUENCE]);
            expect(first.db.query<{busy_timeout?: number; timeout?: number}, []>("PRAGMA busy_timeout").get()).toBeTruthy();
            const modeRow = first.db.query<{journal_mode: string}, []>("PRAGMA journal_mode").get();
            expect(modeRow?.journal_mode.toLowerCase()).toBe("wal");
            const fkRow = first.db.query<{foreign_keys: number}, []>("PRAGMA foreign_keys").get();
            expect(fkRow?.foreign_keys).toBe(1);

            const tables = first.db
                .query<{name: string}, []>("SELECT name FROM sqlite_master WHERE type = 'table'")
                .all()
                .map((row) => row.name);
            for (const tableName of COSMOS_BUSINESS_TABLES) {
                expect(tables).toContain(tableName);
            }
            expect(tables).toContain(COSMOS_FTS_TABLE);
        } finally {
            first.close();
        }

        // 二次打开幂等通过
        const second = openCosmosDatabase({dbPath});
        try {
            const versionRow = second.db.query<{version: number}, []>("SELECT MAX(version) AS version FROM schema_migrations").get();
            expect(versionRow?.version).toBe(COSMOS_SCHEMA_VERSION);
        } finally {
            second.close();
        }
    });

    test("v2 已有库平滑升级到 v3：保留原有外键与行数据，新增 bilibili/x 类型、platform_meta_json 与 media_assets", () => {
        const dir = createTempDir();
        const dbPath = join(dir, "legacy-v2.sqlite");
        const legacy = new Database(dbPath, {create: true});
        legacy.exec("PRAGMA foreign_keys = ON");
        legacy.exec(`
            CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
            CREATE TABLE sources (
                id TEXT PRIMARY KEY, name TEXT NOT NULL,
                kind TEXT NOT NULL CHECK (kind IN ('rss', 'qq_group', 'manual')),
                enabled INTEGER NOT NULL DEFAULT 1, config_json TEXT NOT NULL DEFAULT '{}',
                secret_ref TEXT, schedule_interval_ms INTEGER, cursor TEXT,
                last_run_at INTEGER, last_error TEXT, revision INTEGER NOT NULL DEFAULT 1,
                deleted_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
            );
            CREATE TABLE stories (
                id TEXT PRIMARY KEY, title TEXT NOT NULL, summary TEXT,
                kind TEXT NOT NULL DEFAULT 'event', producer TEXT NOT NULL DEFAULT 'system',
                signal_level TEXT NOT NULL DEFAULT 'normal', status TEXT NOT NULL DEFAULT 'active',
                read_state TEXT NOT NULL DEFAULT 'unread', is_starred INTEGER NOT NULL DEFAULT 0,
                revision INTEGER NOT NULL DEFAULT 1, last_seen_revision INTEGER NOT NULL DEFAULT 0,
                primary_item_id TEXT, item_count INTEGER NOT NULL DEFAULT 1,
                latest_activity_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
            );
            CREATE TABLE items (
                id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE RESTRICT,
                story_id TEXT REFERENCES stories(id) ON DELETE SET NULL,
                external_key TEXT NOT NULL, content_fingerprint TEXT NOT NULL,
                source_kind TEXT NOT NULL CHECK (source_kind IN ('rss', 'qq_group', 'manual')),
                content_kind TEXT NOT NULL DEFAULT 'article', title TEXT NOT NULL, summary TEXT,
                content_text TEXT NOT NULL, content_blocks_json TEXT, web_url TEXT,
                author_name TEXT, author_handle TEXT, media_json TEXT,
                signal_score REAL NOT NULL DEFAULT 0, signal_flags_json TEXT NOT NULL DEFAULT '[]',
                published_at INTEGER, captured_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
                UNIQUE (source_id, external_key)
            );
            CREATE TABLE raw_items (
                id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE RESTRICT,
                external_key TEXT NOT NULL, idempotency_key TEXT UNIQUE,
                payload_ref TEXT, raw_excerpt TEXT, captured_at INTEGER NOT NULL
            );
            INSERT INTO schema_migrations VALUES (1, 1000), (2, 1000);
            INSERT INTO sources (id, name, kind, created_at, updated_at) VALUES ('src_rss_legacy', '少数派', 'rss', 1000, 1000);
            INSERT INTO stories (id, title, latest_activity_at, created_at, updated_at) VALUES ('story_legacy', '旧文', 1000, 1000, 1000);
            INSERT INTO items (id, source_id, story_id, external_key, content_fingerprint, source_kind, title, content_text, captured_at, updated_at)
                VALUES ('item_legacy', 'src_rss_legacy', 'story_legacy', 'external:1', 'fp-1', 'rss', '旧文', '短摘要', 1000, 1000);
            INSERT INTO raw_items (id, source_id, external_key, idempotency_key, raw_excerpt, captured_at)
                VALUES ('raw_legacy', 'src_rss_legacy', 'external:1', 'idem-1', '短摘要', 1000);
        `);
        legacy.close();

        const upgraded = openCosmosDatabase({dbPath});
        try {
            expect(upgraded.db.query<{version: number}, []>("SELECT MAX(version) AS version FROM schema_migrations").get()?.version).toBe(COSMOS_SCHEMA_VERSION);
            expect(upgraded.db.query<Record<string, unknown>, []>("PRAGMA foreign_key_check").all()).toEqual([]);
            expect(upgraded.db.query<{title: string}, [string]>("SELECT title FROM items WHERE id = ?").get("item_legacy")?.title).toBe("旧文");

            // 升级后可正常写入 bilibili 与 x 源及条目、platform_meta_json 与 media_assets
            upgraded.db.query("INSERT INTO sources (id, name, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run("src_bili", "B站推荐", "bilibili", 2000, 2000);
            upgraded.db.query("INSERT INTO sources (id, name, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run("src_x", "X Following", "x", 2000, 2000);
            upgraded.upsertItemWithFts({
                id: "item_bili_1",
                sourceId: "src_bili",
                externalKey: "bvid:BV1xx411c7mD",
                contentFingerprint: "fp-bili",
                sourceKind: "bilibili",
                contentKind: "video",
                title: "B站测试视频",
                contentText: "视频简介",
                platformMetaJson: JSON.stringify({platform: "bilibili", feedType: "rcmd", bvid: "BV1xx411c7mD"}),
                capturedAt: 2000,
                updatedAt: 2000,
            });
            const row = upgraded.db.query<{platform_meta_json: string | null}, [string]>("SELECT platform_meta_json FROM items WHERE id = ?").get("item_bili_1");
            expect(row?.platform_meta_json).toContain("BV1xx411c7mD");
        } finally {
            upgraded.close();
        }
    });

    test("v3 已有库无损升级到 v4：放宽 stories.kind 容纳 cross_source_cluster、建齐推荐四表并守住级联外键", () => {
        const dir = createTempDir();
        const dbPath = join(dir, "legacy-v3.sqlite");
        const legacy = new Database(dbPath, {create: true});
        legacy.exec("PRAGMA foreign_keys = ON");
        legacy.exec(`
            CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
            CREATE TABLE sources (
                id TEXT PRIMARY KEY, name TEXT NOT NULL,
                kind TEXT NOT NULL CHECK (kind IN ('rss', 'qq_group', 'manual', 'bilibili', 'x')),
                enabled INTEGER NOT NULL DEFAULT 1, config_json TEXT NOT NULL DEFAULT '{}',
                secret_ref TEXT, schedule_interval_ms INTEGER, cursor TEXT,
                last_run_at INTEGER, last_error TEXT, revision INTEGER NOT NULL DEFAULT 1,
                deleted_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
            );
            CREATE TABLE stories (
                id TEXT PRIMARY KEY, title TEXT NOT NULL, summary TEXT,
                kind TEXT NOT NULL DEFAULT 'event' CHECK (kind IN ('event', 'document', 'thread', 'topic_pulse')),
                producer TEXT NOT NULL DEFAULT 'system',
                signal_level TEXT NOT NULL DEFAULT 'normal', status TEXT NOT NULL DEFAULT 'active',
                read_state TEXT NOT NULL DEFAULT 'unread', is_starred INTEGER NOT NULL DEFAULT 0,
                revision INTEGER NOT NULL DEFAULT 1, last_seen_revision INTEGER NOT NULL DEFAULT 0,
                primary_item_id TEXT, item_count INTEGER NOT NULL DEFAULT 1,
                latest_activity_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
            );
            CREATE TABLE items (
                id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE RESTRICT,
                story_id TEXT REFERENCES stories(id) ON DELETE SET NULL,
                external_key TEXT NOT NULL, content_fingerprint TEXT NOT NULL,
                source_kind TEXT NOT NULL CHECK (source_kind IN ('rss', 'qq_group', 'manual', 'bilibili', 'x')),
                content_kind TEXT NOT NULL DEFAULT 'article', title TEXT NOT NULL, summary TEXT,
                content_text TEXT NOT NULL, content_blocks_json TEXT, web_url TEXT,
                author_name TEXT, author_handle TEXT, media_json TEXT, platform_meta_json TEXT,
                signal_score REAL NOT NULL DEFAULT 0, signal_flags_json TEXT NOT NULL DEFAULT '[]',
                published_at INTEGER, captured_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
                UNIQUE (source_id, external_key)
            );
            CREATE TABLE media_assets (
                id TEXT PRIMARY KEY, source_url TEXT NOT NULL UNIQUE, sha256 TEXT NOT NULL,
                mime_type TEXT NOT NULL, byte_size INTEGER NOT NULL, file_name TEXT NOT NULL,
                referer TEXT, created_at INTEGER NOT NULL, last_accessed_at INTEGER NOT NULL
            );
            INSERT INTO schema_migrations VALUES (1, 1000), (2, 1000), (3, 1000);
            INSERT INTO sources (id, name, kind, created_at, updated_at) VALUES ('src_v3', '少数派', 'rss', 1000, 1000);
            INSERT INTO stories (id, title, kind, latest_activity_at, created_at, updated_at)
                VALUES ('topic_v3', '旧群聊热议', 'topic_pulse', 1000, 1000, 1000);
            INSERT INTO items (id, source_id, story_id, external_key, content_fingerprint, source_kind, title, content_text, captured_at, updated_at)
                VALUES ('item_v3', 'src_v3', 'topic_v3', 'ext:v3', 'fp-v3', 'rss', '旧条目', '完整内容', 1000, 1000);
        `);
        legacy.close();

        const upgraded = openCosmosDatabase({dbPath});
        try {
            expect(upgraded.db.query<{version: number}, []>("SELECT MAX(version) AS version FROM schema_migrations").get()?.version).toBe(4);
            expect(upgraded.db.query<Record<string, unknown>, []>("PRAGMA foreign_key_check").all()).toEqual([]);
            expect(upgraded.db.query<{kind: string}, [string]>("SELECT kind FROM stories WHERE id = ?").get("topic_v3")?.kind).toBe("topic_pulse");

            // 可写入 cross_source_cluster、item_enrichments、user_events、interest_weights、story_clusters 与 story_members
            upgraded.db.query(
                `INSERT INTO stories (id, title, kind, primary_item_id, item_count, latest_activity_at, created_at, updated_at)
                 VALUES ('cluster_1', '跨源事件', 'cross_source_cluster', 'item_v3', 1, 2000, 2000, 2000)`,
            ).run();
            upgraded.db.query(
                `INSERT INTO story_clusters (story_id, lead_item_id, source_kinds_json, confidence, updated_at)
                 VALUES ('cluster_1', 'item_v3', '["rss","x"]', 0.92, 2000)`,
            ).run();
            upgraded.db.query(
                `INSERT INTO story_members (story_id, item_id, role, confidence, added_at)
                 VALUES ('cluster_1', 'item_v3', 'lead', 1.0, 2000)`,
            ).run();
            upgraded.db.query(
                `INSERT INTO item_enrichments (item_id, content_fingerprint, profile_hash, topics_json, entities_json, content_format, density_score, semantic_score, reason_text, model_id, enriched_at)
                 VALUES ('item_v3', 'fp-v3', 'prof_1', '["AI"]', '["Blackwell"]', 'deep_article', 8.5, 88, '高密度长文', 'heuristic', 2000)`,
            ).run();
            upgraded.db.query(
                `INSERT INTO user_events (id, item_id, source_id, producer_id, event_type, scope, dwell_ms, scroll_ratio, weight_delta, created_at)
                 VALUES ('evt_1', 'item_v3', 'src_v3', 'src_v3', 'read_progress', 'item', 52000, 0.85, 2.5, 2000)`,
            ).run();
            upgraded.db.query(
                `INSERT INTO interest_weights (kind, key, label, long_score, short_score, muted, updated_at)
                 VALUES ('topic', 'ai', 'AI', 4.5, 4.5, 0, 2000)`,
            ).run();

            // 删除 item_v3 应自动级联清理 item_enrichments、user_events 与 story_members
            upgraded.db.query("DELETE FROM items WHERE id = ?").run("item_v3");
            expect(upgraded.db.query<{n: number}, []>("SELECT COUNT(*) AS n FROM item_enrichments").get()?.n).toBe(0);
            expect(upgraded.db.query<{n: number}, []>("SELECT COUNT(*) AS n FROM user_events").get()?.n).toBe(0);
            expect(upgraded.db.query<{n: number}, []>("SELECT COUNT(*) AS n FROM story_members").get()?.n).toBe(0);
            expect(upgraded.db.query<Record<string, unknown>, []>("PRAGMA foreign_key_check").all()).toEqual([]);
        } finally {
            upgraded.close();
        }

        // 幂等二次重启
        const again = openCosmosDatabase({dbPath});
        try {
            expect(again.db.query<{version: number}, []>("SELECT MAX(version) AS version FROM schema_migrations").get()?.version).toBe(4);
        } finally {
            again.close();
        }
    });

    test("nb-flock 单写锁阻止同库并发双写句柄，并在关闭后释放", () => {
        const dir = createTempDir();
        const dbPath = join(dir, "cosmos.sqlite");
        const first = openCosmosDatabase({dbPath});
        try {
            expect(() => openCosmosDatabase({dbPath})).toThrow(CosmosDatabaseLockError);
        } finally {
            first.close();
        }
        const reopened = openCosmosDatabase({dbPath});
        reopened.close();
    });

    test("强制外键约束、支持事务同步 items_fts 与安全特殊字符转义检索", () => {
        const dir = createTempDir();
        const dbPath = join(dir, "cosmos.sqlite");
        const handle = openCosmosDatabase({dbPath});
        try {
            // 外键约束：引用不存在的 source_id 必须失败
            expect(() =>
                handle.upsertItemWithFts({
                    id: "item-orphan",
                    sourceId: "src-missing",
                    externalKey: "external:1",
                    contentFingerprint: "fp-1",
                    sourceKind: "rss",
                    title: "Orphan",
                    contentText: "Should fail FK",
                    capturedAt: 1000,
                    updatedAt: 1000,
                }),
            ).toThrow();

            // 插入合法 source 与 story
            handle.db
                .query("INSERT INTO sources (id, name, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
                .run("src-rss-1", "SemiAnalysis RSS", "rss", 1000, 1000);
            handle.db
                .query("INSERT INTO stories (id, title, latest_activity_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
                .run("story-1", "Blackwell 液冷散热", 1000, 1000, 1000);

            const fp1 = computeContentFingerprint({
                title: "Blackwell Rack Thermal Rumor",
                summary: "Supply chain checks on liquid cooling",
                contentText: "Detailed report on NVIDIA Blackwell GB200 cooling and manifold suppliers.",
                webUrl: "https://example.com/posts/1#frag",
            });
            const created = handle.upsertItemWithFts({
                id: "item-1",
                sourceId: "src-rss-1",
                storyId: "story-1",
                externalKey: deriveExternalKey({externalId: "guid-100"}),
                contentFingerprint: fp1,
                sourceKind: "rss",
                title: "Blackwell Rack Thermal Rumor",
                summary: "Supply chain checks on liquid cooling",
                contentText: "Detailed report on NVIDIA Blackwell GB200 cooling and manifold suppliers.",
                webUrl: "https://example.com/posts/1",
                authorName: "Dylan",
                capturedAt: 1000,
                updatedAt: 1000,
            });
            expect(created).toEqual({id: "item-1", created: true, changed: true});

            // 相同内容指纹重复入库返回 unchanged
            const dup = handle.upsertItemWithFts({
                id: "item-2",
                sourceId: "src-rss-1",
                storyId: "story-1",
                externalKey: deriveExternalKey({externalId: "guid-100"}),
                contentFingerprint: fp1,
                sourceKind: "rss",
                title: "Blackwell Rack Thermal Rumor",
                summary: "Supply chain checks on liquid cooling",
                contentText: "Detailed report on NVIDIA Blackwell GB200 cooling and manifold suppliers.",
                capturedAt: 2000,
                updatedAt: 2000,
            });
            expect(dup).toEqual({id: "item-1", created: false, changed: false});

            // FTS5 正常检索与特殊字符（-、*、()、OR、NEAR、双引号）不抛语法错
            const hits = handle.searchItemsFts("Blackwell manifold");
            expect(hits.length).toBe(1);
            expect(hits[0]?.itemId).toBe("item-1");

            expect(() => handle.searchItemsFts('Blackwell -OR (GB200*) NEAR "cooling"')).not.toThrow();
            expect(handle.searchItemsFts("--- *** ()")).toEqual([]);

            // 内容更新时同步覆盖 FTS5 索引（旧词不可命中，新词可命中）
            const fp2 = computeContentFingerprint({
                title: "Blackwell Rack Updated",
                contentText: "Updated manifold shipment schedule confirmed for Q3.",
            });
            const updated = handle.upsertItemWithFts({
                id: "item-3",
                sourceId: "src-rss-1",
                storyId: "story-1",
                externalKey: deriveExternalKey({externalId: "guid-100"}),
                contentFingerprint: fp2,
                sourceKind: "rss",
                title: "Blackwell Rack Updated",
                contentText: "Updated manifold shipment schedule confirmed for Q3.",
                capturedAt: 3000,
                updatedAt: 3000,
            });
            expect(updated).toEqual({id: "item-1", created: false, changed: true});
            expect(handle.searchItemsFts("shipment")).toHaveLength(1);
            expect(handle.searchItemsFts("Rumor")).toHaveLength(0);
        } finally {
            handle.close();
        }
    });

    test("删除条目同事务清掉全文索引、检索词含 NUL 不报错、同指纹仍刷新附件与作者账号", () => {
        const dir = createTempDir();
        const handle = openCosmosDatabase({dbPath: join(dir, "cosmos.sqlite")});
        try {
            handle.db
                .query("INSERT INTO sources (id, name, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
                .run("src-1", "RSS", "rss", 1000, 1000);
            const base = {
                sourceId: "src-1",
                externalKey: "external:a",
                contentFingerprint: "fp-a",
                sourceKind: "rss" as const,
                title: "needle title",
                contentText: "alpha beta",
                capturedAt: 1000,
                updatedAt: 1000,
            };
            handle.upsertItemWithFts({...base, id: "item-a", mediaJson: '["old.png"]'});
            expect(handle.searchItemsFts("needle")).toHaveLength(1);

            // 同指纹：正文不变，附件与作者账号照常刷新，且不算内容修订
            const refreshed = handle.upsertItemWithFts({
                ...base,
                id: "item-a2",
                mediaJson: '["new.png"]',
                authorHandle: "@dylan",
            });
            expect(refreshed).toEqual({id: "item-a", created: false, changed: false});
            expect(
                handle.db.query("SELECT media_json, author_handle FROM items WHERE id = ?").get("item-a"),
            ).toEqual({media_json: '["new.png"]', author_handle: "@dylan"});

            // NUL 当作分隔符，不再触发 FTS5 的 unterminated string
            expect(handle.searchItemsFts("needle\u0000title")).toHaveLength(1);

            // 经公开 transaction 删除主表行后，全文索引不得再命中
            handle.transaction((db) => db.query("DELETE FROM items WHERE id = ?").run("item-a"));
            expect(handle.searchItemsFts("needle")).toEqual([]);
        } finally {
            handle.close();
        }
    });

    test("初始化失败会关掉连接并释放锁，同进程可重试", () => {
        const dir = createTempDir();
        const dbPath = join(dir, "broken.sqlite");
        writeFileSync(dbPath, "this is not a sqlite database file".repeat(64));
        for (let attempt = 0; attempt < 2; attempt += 1) {
            // 第二次不是 CosmosDatabaseLockError，说明第一次失败后锁已释放
            expect(() => openCosmosDatabase({dbPath})).toThrow(/not a database/u);
        }
    });

    test("deriveExternalKey 三层优先级、content_fingerprint 剔除噪声与 toFtsMatchQuery 转义", () => {
        expect(deriveExternalKey({externalId: "guid-1", webUrl: "https://a.com/1"})).toBe("external:guid-1");
        expect(deriveExternalKey({webUrl: "https://a.com/1#section"})).toBe("url:https://a.com/1");
        const fb1 = deriveExternalKey({title: "T", contentText: "Body", publishedAt: 10, locator: {b: 2, a: 1}});
        const fb2 = deriveExternalKey({title: "T", contentText: "Body", publishedAt: 10, locator: {a: 1, b: 2}});
        expect(fb1.startsWith("fallback:")).toBe(true);
        expect(fb1).toBe(fb2);

        const fpA = computeContentFingerprint({title: "A", contentText: "Hello", webUrl: "https://a.com/x#1"});
        const fpB = computeContentFingerprint({title: " A ", contentText: "Hello ", webUrl: "https://a.com/x#2"});
        expect(fpA).toBe(fpB);

        expect(toFtsMatchQuery('foo-bar "baz" OR *')).toBe('"foo-bar" """baz""" "OR"');
        expect(toFtsMatchQuery("   ---   ")).toBeNull();
    });
});
