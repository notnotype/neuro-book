/**
 * `@notnotype/nb-radar/bun-sqlite`：Bun SQLite WAL 时序与语料持久层（radar.data-layer 状态与转换 2、副作用与数据、失败码 8–9）。
 *
 * 持久层不变量：
 * 1. 所有文件严格位于 `<StateRoot>/radar/` 下（`radar.lock`、`radar.sqlite`），绝不写作品 `.nbook/`；
 * 2. 写模式打开前通过 `@notnotype/nb-flock` 独占锁住 `radar.lock`（释放时不删锁文件，避免 inode 重建导致互斥失效），
 *    被其它进程持有时立即以 `database-locked` 失败；
 * 3. `PRAGMA user_version` 高于当前支持版本 `1` 时保持 fail-closed，立即关闭连接并抛 `unsupported-db-version`；
 * 4. 平台自描述 `MetricDescriptor[]` 与榜单定义持久化在 `radar_platforms` / `radar_boards`，提供方停用后历史快照依旧自描述可读；
 * 5. `radar_comments` 表物理上不设任何读者用户名、UID、头像或 IP 列，从 Schema 层面保障零 PII。
 */

import {Database} from "bun:sqlite";
import {existsSync, mkdirSync} from "node:fs";
import {join} from "node:path";

import {tryLock} from "@notnotype/nb-flock";
import type {FileLock} from "@notnotype/nb-flock";

import {computeHeatPer10kWords} from "../analytics/overview";
import type {
    AcquisitionMode,
    ChapterParagraph,
    ChapterTocItem,
    ExtraMetricsMap,
    FetchedBoardPayload,
    FetchedChapterPayload,
    GenderChannel,
    HotParagraphItem,
    MetricDescriptor,
    NormalizedRankEntry,
    NormalizedWork,
    ParagraphCommentStat,
    PlatformCapabilities,
    PlatformId,
    RadarBoardDescriptor,
    RadarRunItemRecord,
    RadarRunRecord,
    RadarSkipCode,
    RadarSourceDeclaration,
    RedactedComment,
    SentimentBucket,
    SerialStatus,
    SkippedBoardInfo,
    StyleLabBookReviewRow,
    StyleLabChapterRow,
    StyleLabParaCommentRow,
    StyleLabRankSnapshotSummary,
    StyleLabSampledComment,
    StyleLabWorkRow,
    WorkTimelinePoint,
    WorkTimelineReport,
} from "../contracts";
import type {RadarStoragePort, StoredPlatformSummary} from "../coordinator";
import type {StyleLabCorpusDataset, StyleLabExportFilter} from "../corpus/stylelab-export";
import {RadarError} from "../errors";

export const RADAR_DB_SCHEMA_VERSION = 1;

const SCHEMA_V1_DDL = `
CREATE TABLE IF NOT EXISTS radar_platforms (
    platform TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    primary_heat_metric TEXT,
    metrics_json TEXT NOT NULL,
    capabilities_json TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS radar_boards (
    board_id TEXT PRIMARY KEY,
    platform TEXT NOT NULL REFERENCES radar_platforms(platform) ON DELETE CASCADE,
    board_kind TEXT NOT NULL,
    gender_channel TEXT NOT NULL,
    label TEXT NOT NULL,
    metric_group TEXT NOT NULL,
    primary_metric_key TEXT,
    per_genre_cap INTEGER,
    default_mode TEXT NOT NULL,
    fallback_mode TEXT,
    sparse_threshold INTEGER,
    is_newcomer_board INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS radar_runs (
    run_id TEXT PRIMARY KEY,
    snapshot_date TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    trigger_kind TEXT NOT NULL,
    status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS radar_run_items (
    run_id TEXT NOT NULL REFERENCES radar_runs(run_id) ON DELETE CASCADE,
    board_id TEXT NOT NULL,
    platform TEXT NOT NULL,
    mode_used TEXT NOT NULL,
    degraded_from TEXT,
    status TEXT NOT NULL,
    skip_code TEXT,
    item_count INTEGER NOT NULL DEFAULT 0,
    field_completeness REAL NOT NULL DEFAULT 0,
    diagnostic_detail TEXT,
    PRIMARY KEY (run_id, board_id)
);

CREATE TABLE IF NOT EXISTS radar_works (
    work_uid TEXT PRIMARY KEY,
    platform TEXT NOT NULL,
    platform_work_id TEXT NOT NULL,
    canonical_work_id TEXT NOT NULL,
    title TEXT NOT NULL,
    author_raw TEXT NOT NULL,
    author_norm TEXT NOT NULL,
    gender_channel TEXT NOT NULL,
    main_category TEXT NOT NULL,
    sub_category TEXT NOT NULL,
    tags_json TEXT NOT NULL,
    stylelab_domain TEXT,
    serial_status TEXT NOT NULL,
    word_count INTEGER,
    chapter_count INTEGER,
    intro_text TEXT NOT NULL,
    cover_url TEXT,
    source_url TEXT,
    latest_chapter_title TEXT,
    latest_updated_at TEXT,
    is_nonfiction_flag INTEGER NOT NULL DEFAULT 0,
    extra_metrics_json TEXT NOT NULL DEFAULT '{}',
    rights_scope TEXT NOT NULL DEFAULT 'private_local_research',
    allow_open_release INTEGER NOT NULL DEFAULT 0,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    UNIQUE (platform, platform_work_id)
);

CREATE TABLE IF NOT EXISTS radar_rank_snapshots (
    snapshot_date TEXT NOT NULL,
    board_id TEXT NOT NULL,
    sub_genre_key TEXT NOT NULL DEFAULT 'all',
    work_uid TEXT NOT NULL REFERENCES radar_works(work_uid) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    rank_pos INTEGER NOT NULL,
    primary_metric_key TEXT,
    primary_metric_value REAL,
    metric_raw_text TEXT,
    word_count INTEGER,
    extra_metrics_json TEXT NOT NULL DEFAULT '{}',
    mode_used TEXT NOT NULL,
    captured_at TEXT NOT NULL,
    run_id TEXT NOT NULL,
    PRIMARY KEY (snapshot_date, board_id, sub_genre_key, work_uid)
);

CREATE INDEX IF NOT EXISTS idx_radar_snapshots_platform_date
    ON radar_rank_snapshots(platform, snapshot_date, board_id, rank_pos);
CREATE INDEX IF NOT EXISTS idx_radar_snapshots_work_date
    ON radar_rank_snapshots(work_uid, snapshot_date);

CREATE TABLE IF NOT EXISTS radar_chapters (
    work_uid TEXT NOT NULL REFERENCES radar_works(work_uid) ON DELETE CASCADE,
    chapter_id TEXT NOT NULL,
    chapter_index INTEGER NOT NULL,
    volume_name TEXT,
    chapter_title TEXT NOT NULL,
    is_vip INTEGER NOT NULL DEFAULT 0,
    published_at TEXT,
    body_text TEXT,
    author_ps_text TEXT,
    is_author_note_only INTEGER NOT NULL DEFAULT 0,
    char_count INTEGER,
    content_sha256 TEXT,
    chapter_comment_count INTEGER,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (work_uid, chapter_id)
);

CREATE TABLE IF NOT EXISTS radar_chapter_paragraphs (
    work_uid TEXT NOT NULL,
    chapter_id TEXT NOT NULL,
    para_index INTEGER NOT NULL,
    para_id TEXT NOT NULL,
    char_start INTEGER NOT NULL,
    char_end INTEGER NOT NULL,
    para_char_len INTEGER NOT NULL,
    para_text TEXT NOT NULL,
    para_sha256 TEXT NOT NULL,
    is_dialogue INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (work_uid, chapter_id, para_index),
    FOREIGN KEY (work_uid, chapter_id) REFERENCES radar_chapters(work_uid, chapter_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS radar_paragraph_comment_stats (
    work_uid TEXT NOT NULL,
    chapter_id TEXT NOT NULL,
    para_index INTEGER NOT NULL,
    para_id TEXT NOT NULL,
    para_sha256 TEXT NOT NULL,
    para_char_len INTEGER NOT NULL,
    comment_count INTEGER NOT NULL DEFAULT 0,
    total_likes INTEGER NOT NULL DEFAULT 0,
    top1_likes INTEGER NOT NULL DEFAULT 0,
    top3_likes_sum INTEGER NOT NULL DEFAULT 0,
    reply_count_sum INTEGER NOT NULL DEFAULT 0,
    has_author_reply INTEGER NOT NULL DEFAULT 0,
    comments_per_100_chars REAL NOT NULL DEFAULT 0,
    chapter_para_percentile REAL NOT NULL DEFAULT 0,
    chapter_median_ratio REAL NOT NULL DEFAULT 0,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (work_uid, chapter_id, para_index),
    FOREIGN KEY (work_uid, chapter_id, para_index) REFERENCES radar_chapter_paragraphs(work_uid, chapter_id, para_index) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS radar_comments (
    comment_id_hash TEXT PRIMARY KEY,
    work_uid TEXT NOT NULL REFERENCES radar_works(work_uid) ON DELETE CASCADE,
    chapter_id TEXT,
    para_index INTEGER,
    level TEXT NOT NULL,
    sample_bucket TEXT NOT NULL,
    text_redacted TEXT NOT NULL,
    like_count INTEGER NOT NULL DEFAULT 0,
    reply_count INTEGER NOT NULL DEFAULT 0,
    is_author_reply INTEGER NOT NULL DEFAULT 0,
    rating REAL,
    sentiment_bucket TEXT,
    reader_progress_chapters INTEGER,
    created_at_bucket TEXT,
    captured_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_radar_comments_target
    ON radar_comments(work_uid, level, chapter_id, para_index);
`;

export interface OpenRadarStoreOptions {
    readonly radarDir: string;
    readonly readOnly?: boolean;
}

export interface RadarSqliteStore extends RadarStoragePort {
    readonly dbPath: string;
    readonly lockPath: string;
}

export function openRadarStore(options: OpenRadarStoreOptions): RadarSqliteStore {
    const readOnly = options.readOnly === true;
    const dbPath = join(options.radarDir, "radar.sqlite");
    const lockPath = join(options.radarDir, "radar.lock");

    if (!readOnly) {
        mkdirSync(options.radarDir, {recursive: true});
    } else if (!existsSync(dbPath)) {
        throw new RadarError("no-snapshots", `radar database does not exist yet at ${dbPath}`);
    }

    let fileLock: FileLock | null = null;
    if (!readOnly) {
        fileLock = tryLock(lockPath);
        if (fileLock === null) {
            throw new RadarError("database-locked", `radar store lock is currently held by another writer (${lockPath})`);
        }
    }

    let db: Database | null = null;
    try {
        db = readOnly ? new Database(dbPath, {readonly: true}) : new Database(dbPath, {create: true});
        if (!readOnly) {
            db.exec("PRAGMA journal_mode = WAL;");
            db.exec("PRAGMA synchronous = NORMAL;");
        }
        db.exec("PRAGMA foreign_keys = ON;");
        db.exec("PRAGMA busy_timeout = 3000;");

        const verRow = db.query<{readonly user_version: number}, []>("PRAGMA user_version;").get();
        const userVersion = verRow?.user_version ?? 0;
        if (userVersion > RADAR_DB_SCHEMA_VERSION) {
            throw new RadarError(
                "unsupported-db-version",
                `radar.sqlite user_version is ${String(userVersion)}, which is newer than supported version ${String(RADAR_DB_SCHEMA_VERSION)}`,
            );
        }

        if (!readOnly && userVersion === 0) {
            db.transaction(() => {
                db!.exec(SCHEMA_V1_DDL);
                db!.exec(`PRAGMA user_version = ${String(RADAR_DB_SCHEMA_VERSION)};`);
            })();
        }

        return createSqliteStoreAdapter(db, fileLock, dbPath, lockPath);
    } catch (err) {
        try {
            db?.close();
        } catch {
            // 忽略失败收尾时的二次关闭异常。
        }
        fileLock?.release();
        throw err;
    }
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
    if (typeof raw !== "string" || raw === "") return fallback;
    try {
        return JSON.parse(raw) as T;
    } catch {
        return fallback;
    }
}

function encodeExtraMetrics(map: ExtraMetricsMap): string {
    const json = JSON.stringify(map);
    if (Buffer.byteLength(json, "utf8") <= 8 * 1024) return json;
    // 超出 8 KiB 硬上限时按声明键截断保底
    const trimmed: Record<string, number | string | boolean | null> = {};
    let current = 2;
    for (const [k, v] of Object.entries(map)) {
        const piece = JSON.stringify({[k]: v});
        if (current + Buffer.byteLength(piece, "utf8") > 8 * 1024) break;
        trimmed[k] = v;
        current += Buffer.byteLength(piece, "utf8");
    }
    return JSON.stringify(trimmed);
}

function createSqliteStoreAdapter(
    db: Database,
    fileLock: FileLock | null,
    dbPath: string,
    lockPath: string,
): RadarSqliteStore {
    let closed = false;

    const upsertWorkRow = (work: NormalizedWork, nowIso: string): void => {
        db.query(`
            INSERT INTO radar_works (
                work_uid, platform, platform_work_id, canonical_work_id,
                title, author_raw, author_norm, gender_channel,
                main_category, sub_category, tags_json, stylelab_domain,
                serial_status, word_count, chapter_count, intro_text,
                cover_url, source_url, latest_chapter_title, latest_updated_at,
                is_nonfiction_flag, extra_metrics_json,
                rights_scope, allow_open_release, first_seen_at, last_seen_at
            ) VALUES (
                ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?,
                'private_local_research', 0, ?, ?
            )
            ON CONFLICT(work_uid) DO UPDATE SET
                title = excluded.title,
                author_raw = CASE WHEN excluded.author_raw != '' THEN excluded.author_raw ELSE radar_works.author_raw END,
                author_norm = CASE WHEN excluded.author_norm != '' THEN excluded.author_norm ELSE radar_works.author_norm END,
                gender_channel = CASE WHEN excluded.gender_channel != 'mixed' THEN excluded.gender_channel ELSE radar_works.gender_channel END,
                main_category = CASE WHEN excluded.main_category != '' THEN excluded.main_category ELSE radar_works.main_category END,
                sub_category = CASE WHEN excluded.sub_category != '' THEN excluded.sub_category ELSE radar_works.sub_category END,
                tags_json = CASE WHEN excluded.tags_json != '[]' THEN excluded.tags_json ELSE radar_works.tags_json END,
                stylelab_domain = COALESCE(excluded.stylelab_domain, radar_works.stylelab_domain),
                serial_status = CASE WHEN excluded.serial_status != 'unknown' THEN excluded.serial_status ELSE radar_works.serial_status END,
                word_count = COALESCE(excluded.word_count, radar_works.word_count),
                chapter_count = COALESCE(excluded.chapter_count, radar_works.chapter_count),
                intro_text = CASE WHEN excluded.intro_text != '' THEN excluded.intro_text ELSE radar_works.intro_text END,
                cover_url = COALESCE(excluded.cover_url, radar_works.cover_url),
                source_url = COALESCE(excluded.source_url, radar_works.source_url),
                latest_chapter_title = COALESCE(excluded.latest_chapter_title, radar_works.latest_chapter_title),
                latest_updated_at = COALESCE(excluded.latest_updated_at, radar_works.latest_updated_at),
                is_nonfiction_flag = excluded.is_nonfiction_flag,
                extra_metrics_json = CASE WHEN excluded.extra_metrics_json != '{}' THEN excluded.extra_metrics_json ELSE radar_works.extra_metrics_json END,
                last_seen_at = excluded.last_seen_at
        `).run(
            work.workUid,
            work.platform,
            work.platformWorkId,
            work.canonicalWorkId,
            work.title,
            work.authorRaw,
            work.authorNorm,
            work.genderChannel,
            work.mainCategory,
            work.subCategory,
            JSON.stringify(work.tags),
            work.stylelabDomain,
            work.serialStatus,
            work.wordCount,
            work.chapterCount,
            work.introText,
            work.coverUrl,
            work.sourceUrl,
            work.latestChapterTitle,
            work.latestUpdatedAt,
            work.isNonfictionFlag === true ? 1 : 0,
            encodeExtraMetrics(work.extraMetrics),
            nowIso,
            nowIso,
        );
    };

    const rowToWork = (row: Record<string, unknown>): NormalizedWork => ({
        workUid: String(row.work_uid),
        platform: String(row.platform),
        platformWorkId: String(row.platform_work_id),
        canonicalWorkId: String(row.canonical_work_id),
        title: String(row.title),
        authorRaw: String(row.author_raw),
        authorNorm: String(row.author_norm),
        genderChannel: String(row.gender_channel) as GenderChannel,
        mainCategory: String(row.main_category),
        subCategory: String(row.sub_category),
        tags: parseJsonSafe<string[]>(row.tags_json as string, []),
        stylelabDomain: (row.stylelab_domain as string | null) ?? null,
        serialStatus: String(row.serial_status) as SerialStatus,
        wordCount: typeof row.word_count === "number" ? row.word_count : null,
        chapterCount: typeof row.chapter_count === "number" ? row.chapter_count : null,
        introText: String(row.intro_text),
        coverUrl: (row.cover_url as string | null) ?? null,
        sourceUrl: (row.source_url as string | null) ?? null,
        latestChapterTitle: (row.latest_chapter_title as string | null) ?? null,
        latestUpdatedAt: (row.latest_updated_at as string | null) ?? null,
        isNonfictionFlag: Number(row.is_nonfiction_flag ?? 0) === 1,
        extraMetrics: parseJsonSafe<ExtraMetricsMap>(row.extra_metrics_json as string, {}),
    });

    const readPlatformDeclarationInternal = (platform: PlatformId): {readonly decl: RadarSourceDeclaration; readonly active: boolean} | null => {
        const pRow = db.query<Record<string, unknown>, [string]>(
            "SELECT * FROM radar_platforms WHERE platform = ?;",
        ).get(platform);
        if (pRow === null) return null;
        const bRows = db.query<Record<string, unknown>, [string]>(
            "SELECT * FROM radar_boards WHERE platform = ? ORDER BY board_id ASC;",
        ).all(platform);

        const boards: RadarBoardDescriptor[] = bRows.map((b) => ({
            boardId: String(b.board_id),
            platform: String(b.platform),
            kind: String(b.board_kind) as RadarBoardDescriptor["kind"],
            genderChannel: String(b.gender_channel) as GenderChannel,
            label: String(b.label),
            metricGroup: String(b.metric_group),
            primaryMetricKey: (b.primary_metric_key as string | null) ?? null,
            perGenreCap: typeof b.per_genre_cap === "number" ? b.per_genre_cap : null,
            defaultMode: String(b.default_mode) as AcquisitionMode,
            fallbackMode: b.fallback_mode === "cdp" ? "cdp" : null,
            ...(typeof b.sparse_threshold === "number" ? {sparseThreshold: b.sparse_threshold} : {}),
            isNewcomerBoard: Number(b.is_newcomer_board ?? 0) === 1,
        }));

        const decl: RadarSourceDeclaration = {
            platform: String(pRow.platform),
            displayName: String(pRow.display_name),
            primaryHeatMetric: (pRow.primary_heat_metric as string | null) ?? null,
            metrics: parseJsonSafe<MetricDescriptor[]>(pRow.metrics_json as string, []),
            boards,
            capabilities: parseJsonSafe<PlatformCapabilities>(pRow.capabilities_json as string, {
                boards: "full",
                library: "not_applicable",
                bookDetail: "not_applicable",
                toc: "not_applicable",
                freeChapterContent: "not_applicable",
                vipChapterContent: "not_applicable",
                bookReviews: "not_applicable",
                chapterComments: "not_applicable",
                paragraphComments: "not_applicable",
            }),
        };

        return {decl, active: Number(pRow.is_active ?? 0) === 1};
    };

    const rowToRedactedComment = (row: Record<string, unknown>): RedactedComment => ({
        commentIdHash: String(row.comment_id_hash),
        level: String(row.level) as RedactedComment["level"],
        chapterId: (row.chapter_id as string | null) ?? null,
        paraIndex: typeof row.para_index === "number" ? row.para_index : null,
        sampleBucket: String(row.sample_bucket) as RedactedComment["sampleBucket"],
        textRedacted: String(row.text_redacted),
        likeCount: Number(row.like_count ?? 0),
        replyCount: Number(row.reply_count ?? 0),
        isAuthorReply: Number(row.is_author_reply ?? 0) === 1,
        rating: typeof row.rating === "number" ? row.rating : null,
        sentimentBucket: (row.sentiment_bucket as SentimentBucket | null) ?? null,
        readerProgressChapters: typeof row.reader_progress_chapters === "number" ? row.reader_progress_chapters : null,
        createdAtBucket: (row.created_at_bucket as string | null) ?? null,
    });

    return {
        dbPath,
        lockPath,

        upsertPlatformDeclaration(declaration: RadarSourceDeclaration, active: boolean): void {
            const nowIso = new Date().toISOString();
            db.transaction(() => {
                db.query(`
                    INSERT INTO radar_platforms (
                        platform, display_name, primary_heat_metric, metrics_json, capabilities_json, is_active, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(platform) DO UPDATE SET
                        display_name = excluded.display_name,
                        primary_heat_metric = excluded.primary_heat_metric,
                        metrics_json = excluded.metrics_json,
                        capabilities_json = excluded.capabilities_json,
                        is_active = excluded.is_active,
                        updated_at = excluded.updated_at;
                `).run(
                    declaration.platform,
                    declaration.displayName,
                    declaration.primaryHeatMetric,
                    JSON.stringify(declaration.metrics),
                    JSON.stringify(declaration.capabilities),
                    active ? 1 : 0,
                    nowIso,
                );

                const upsertBoard = db.query(`
                    INSERT INTO radar_boards (
                        board_id, platform, board_kind, gender_channel, label,
                        metric_group, primary_metric_key, per_genre_cap,
                        default_mode, fallback_mode, sparse_threshold, is_newcomer_board, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(board_id) DO UPDATE SET
                        board_kind = excluded.board_kind,
                        gender_channel = excluded.gender_channel,
                        label = excluded.label,
                        metric_group = excluded.metric_group,
                        primary_metric_key = excluded.primary_metric_key,
                        per_genre_cap = excluded.per_genre_cap,
                        default_mode = excluded.default_mode,
                        fallback_mode = excluded.fallback_mode,
                        sparse_threshold = excluded.sparse_threshold,
                        is_newcomer_board = excluded.is_newcomer_board,
                        updated_at = excluded.updated_at;
                `);

                for (const b of declaration.boards) {
                    upsertBoard.run(
                        b.boardId,
                        b.platform,
                        b.kind,
                        b.genderChannel,
                        b.label,
                        b.metricGroup,
                        b.primaryMetricKey,
                        b.perGenreCap,
                        b.defaultMode,
                        b.fallbackMode,
                        b.sparseThreshold ?? null,
                        b.isNewcomerBoard === true ? 1 : 0,
                        nowIso,
                    );
                }
            })();
        },

        setPlatformActive(platform: PlatformId, active: boolean): void {
            db.query("UPDATE radar_platforms SET is_active = ?, updated_at = ? WHERE platform = ?;").run(
                active ? 1 : 0,
                new Date().toISOString(),
                platform,
            );
        },

        getPlatformDeclaration(platform: PlatformId): RadarSourceDeclaration | null {
            return readPlatformDeclarationInternal(platform)?.decl ?? null;
        },

        listStoredPlatforms(): readonly StoredPlatformSummary[] {
            const pRows = db.query<{readonly platform: string}, []>(
                "SELECT platform FROM radar_platforms ORDER BY is_active DESC, platform ASC;",
            ).all();

            return pRows.flatMap((row) => {
                const loaded = readPlatformDeclarationInternal(row.platform);
                if (loaded === null) return [];
                const snapMeta = db.query<{readonly latest: string | null; readonly day_cnt: number}, [string]>(
                    "SELECT MAX(snapshot_date) AS latest, COUNT(DISTINCT snapshot_date) AS day_cnt FROM radar_rank_snapshots WHERE platform = ?;",
                ).get(row.platform);
                const workMeta = db.query<{readonly cnt: number}, [string]>(
                    "SELECT COUNT(*) AS cnt FROM radar_works WHERE platform = ?;",
                ).get(row.platform);

                return [{
                    declaration: loaded.decl,
                    active: loaded.active,
                    latestSnapshotDate: snapMeta?.latest ?? null,
                    snapshotDayCount: snapMeta?.day_cnt ?? 0,
                    storedWorkCount: workMeta?.cnt ?? 0,
                }];
            });
        },

        saveBoardSnapshot(input: {
            readonly payload: FetchedBoardPayload;
            readonly runId: string;
            readonly modeUsed: AcquisitionMode;
            readonly capturedAt: string;
        }): void {
            const {payload, runId, modeUsed, capturedAt} = input;
            db.transaction(() => {
                // 同日同榜单幂等替换：移除当日该榜单旧排名行，再插入最新快照行，确保下榜作品不在当日残留、同日重复采集不产生多份排名。
                db.query(
                    "DELETE FROM radar_rank_snapshots WHERE snapshot_date = ? AND board_id = ?;",
                ).run(payload.snapshotDate, payload.boardId);

                const insertSnap = db.query(`
                    INSERT INTO radar_rank_snapshots (
                        snapshot_date, board_id, sub_genre_key, work_uid, platform,
                        rank_pos, primary_metric_key, primary_metric_value, metric_raw_text,
                        word_count, extra_metrics_json, mode_used, captured_at, run_id
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(snapshot_date, board_id, sub_genre_key, work_uid) DO UPDATE SET
                        rank_pos = excluded.rank_pos,
                        primary_metric_key = excluded.primary_metric_key,
                        primary_metric_value = excluded.primary_metric_value,
                        metric_raw_text = excluded.metric_raw_text,
                        word_count = excluded.word_count,
                        extra_metrics_json = excluded.extra_metrics_json,
                        mode_used = excluded.mode_used,
                        captured_at = excluded.captured_at,
                        run_id = excluded.run_id;
                `);

                for (const entry of payload.entries) {
                    upsertWorkRow(entry.work, capturedAt);
                    insertSnap.run(
                        payload.snapshotDate,
                        entry.boardId,
                        entry.subGenreKey || "all",
                        entry.work.workUid,
                        payload.platform,
                        entry.rankPos,
                        entry.primaryMetricKey,
                        entry.primaryMetricValue,
                        entry.metricRawText,
                        entry.work.wordCount,
                        encodeExtraMetrics(entry.extraMetrics),
                        modeUsed,
                        capturedAt,
                        runId,
                    );
                }
            })();
        },

        recordRun(run: RadarRunRecord): void {
            db.transaction(() => {
                db.query(`
                    INSERT INTO radar_runs (run_id, snapshot_date, started_at, finished_at, trigger_kind, status)
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT(run_id) DO UPDATE SET
                        finished_at = excluded.finished_at,
                        status = excluded.status;
                `).run(run.runId, run.snapshotDate, run.startedAt, run.finishedAt, run.triggerKind, run.status);

                const upsertItem = db.query(`
                    INSERT INTO radar_run_items (
                        run_id, board_id, platform, mode_used, degraded_from,
                        status, skip_code, item_count, field_completeness, diagnostic_detail
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(run_id, board_id) DO UPDATE SET
                        mode_used = excluded.mode_used,
                        degraded_from = excluded.degraded_from,
                        status = excluded.status,
                        skip_code = excluded.skip_code,
                        item_count = excluded.item_count,
                        field_completeness = excluded.field_completeness,
                        diagnostic_detail = excluded.diagnostic_detail;
                `);

                for (const item of run.items) {
                    upsertItem.run(
                        run.runId,
                        item.boardId,
                        item.platform,
                        item.modeUsed,
                        item.degradedFrom,
                        item.status,
                        item.skipCode,
                        item.itemCount,
                        item.fieldCompleteness,
                        item.diagnosticDetail,
                    );
                }
            })();
        },

        getLatestRun(): RadarRunRecord | null {
            const rRow = db.query<Record<string, unknown>, []>(
                "SELECT * FROM radar_runs ORDER BY started_at DESC, rowid DESC LIMIT 1;",
            ).get();
            if (rRow === null) return null;
            const runId = String(rRow.run_id);
            const iRows = db.query<Record<string, unknown>, [string]>(
                "SELECT * FROM radar_run_items WHERE run_id = ? ORDER BY board_id ASC;",
            ).all(runId);

            const items: RadarRunItemRecord[] = iRows.map((i) => ({
                boardId: String(i.board_id),
                platform: String(i.platform),
                modeUsed: String(i.mode_used) as AcquisitionMode,
                degradedFrom: i.degraded_from === "direct" ? "direct" : null,
                status: String(i.status) as RadarRunItemRecord["status"],
                skipCode: (i.skip_code as RadarSkipCode | null) ?? null,
                itemCount: Number(i.item_count ?? 0),
                fieldCompleteness: Number(i.field_completeness ?? 0),
                diagnosticDetail: (i.diagnostic_detail as string | null) ?? null,
            }));

            return {
                runId,
                snapshotDate: String(rRow.snapshot_date),
                startedAt: String(rRow.started_at),
                finishedAt: (rRow.finished_at as string | null) ?? null,
                triggerKind: String(rRow.trigger_kind) as RadarRunRecord["triggerKind"],
                status: String(rRow.status) as RadarRunRecord["status"],
                items,
            };
        },

        getWork(workUid: string): NormalizedWork | null {
            const row = db.query<Record<string, unknown>, [string]>(
                "SELECT * FROM radar_works WHERE work_uid = ?;",
            ).get(workUid);
            return row !== null ? rowToWork(row) : null;
        },

        upsertWork(work: NormalizedWork, capturedAt?: string): void {
            upsertWorkRow(work, capturedAt ?? new Date().toISOString());
        },

        getLatestSnapshotDate(platform: PlatformId): string | null {
            const row = db.query<{readonly latest: string | null}, [string]>(
                "SELECT MAX(snapshot_date) AS latest FROM radar_rank_snapshots WHERE platform = ?;",
            ).get(platform);
            return row?.latest ?? null;
        },

        getBaselineSnapshotDate(platform: PlatformId, targetDate: string, compareDays: number): string | null {
            const targetEpoch = Date.parse(`${targetDate}T00:00:00Z`);
            if (!Number.isNaN(targetEpoch)) {
                const desired = new Date(targetEpoch - Math.max(1, compareDays) * 86_400_000).toISOString().slice(0, 10);
                const exact = db.query<{readonly snapshot_date: string}, [string, string]>(
                    "SELECT snapshot_date FROM radar_rank_snapshots WHERE platform = ? AND snapshot_date = ? LIMIT 1;",
                ).get(platform, desired);
                if (exact !== null) return exact.snapshot_date;

                // 精确目标日无快照时，优先取 <= desired 的最近一份，否则取 < targetDate 的最近一份
                const olderOrEqual = db.query<{readonly d: string | null}, [string, string]>(
                    "SELECT MAX(snapshot_date) AS d FROM radar_rank_snapshots WHERE platform = ? AND snapshot_date <= ?;",
                ).get(platform, desired);
                if (olderOrEqual?.d !== undefined && olderOrEqual.d !== null) return olderOrEqual.d;
            }

            const prevAny = db.query<{readonly d: string | null}, [string, string]>(
                "SELECT MAX(snapshot_date) AS d FROM radar_rank_snapshots WHERE platform = ? AND snapshot_date < ?;",
            ).get(platform, targetDate);
            return prevAny?.d ?? null;
        },

        readPlatformSnapshots(platform: PlatformId, snapshotDate: string): readonly NormalizedRankEntry[] {
            const rows = db.query<Record<string, unknown>, [string, string]>(`
                SELECT
                    s.board_id AS s_board_id,
                    s.sub_genre_key AS s_sub_genre_key,
                    s.rank_pos AS s_rank_pos,
                    s.primary_metric_key AS s_primary_metric_key,
                    s.primary_metric_value AS s_primary_metric_value,
                    s.metric_raw_text AS s_metric_raw_text,
                    s.word_count AS s_word_count,
                    s.extra_metrics_json AS s_extra_metrics_json,
                    w.*
                FROM radar_rank_snapshots s
                JOIN radar_works w ON w.work_uid = s.work_uid
                WHERE s.platform = ? AND s.snapshot_date = ?
                ORDER BY s.board_id ASC, s.sub_genre_key ASC, s.rank_pos ASC;
            `).all(platform, snapshotDate);

            return rows.map((row) => {
                const work = rowToWork(row);
                const snapWordCount = typeof row.s_word_count === "number" ? row.s_word_count : work.wordCount;
                const extraMetrics = parseJsonSafe<ExtraMetricsMap>(row.s_extra_metrics_json as string, {});
                return {
                    work: snapWordCount !== work.wordCount ? {...work, wordCount: snapWordCount} : work,
                    boardId: String(row.s_board_id),
                    subGenreKey: String(row.s_sub_genre_key),
                    rankPos: Number(row.s_rank_pos),
                    primaryMetricKey: (row.s_primary_metric_key as string | null) ?? null,
                    primaryMetricValue: typeof row.s_primary_metric_value === "number" ? row.s_primary_metric_value : null,
                    metricRawText: (row.s_metric_raw_text as string | null) ?? null,
                    extraMetrics,
                };
            });
        },

        readSkippedBoardsForDate(platform: PlatformId, snapshotDate: string): readonly SkippedBoardInfo[] {
            const latestRunForPlatform = db.query<{readonly run_id: string}, [string, string]>(`
                SELECT r.run_id
                FROM radar_runs r
                JOIN radar_run_items i ON i.run_id = r.run_id
                WHERE r.snapshot_date = ? AND i.platform = ?
                ORDER BY r.started_at DESC, r.rowid DESC
                LIMIT 1;
            `).get(snapshotDate, platform);
            if (latestRunForPlatform === null) return [];

            const rows = db.query<Record<string, unknown>, [string, string]>(`
                SELECT i.board_id, COALESCE(b.label, i.board_id) AS label, i.skip_code, i.diagnostic_detail
                FROM radar_run_items i
                LEFT JOIN radar_boards b ON b.board_id = i.board_id
                WHERE i.run_id = ? AND i.platform = ? AND i.skip_code IS NOT NULL
                ORDER BY i.board_id ASC;
            `).all(latestRunForPlatform.run_id, platform);

            return rows.map((r) => ({
                boardId: String(r.board_id),
                label: String(r.label),
                skipCode: String(r.skip_code) as RadarSkipCode,
                detail: (r.diagnostic_detail as string | null) ?? null,
            }));
        },

        readHistoryDatesByWork(platform: PlatformId, upToDate: string, windowDays: number = 30): Map<string, Set<string>> {
            const epoch = Date.parse(`${upToDate}T00:00:00Z`);
            const minDate = !Number.isNaN(epoch)
                ? new Date(epoch - Math.max(1, windowDays) * 86_400_000).toISOString().slice(0, 10)
                : "0000-01-01";
            const rows = db.query<{readonly work_uid: string; readonly snapshot_date: string}, [string, string, string]>(`
                SELECT DISTINCT work_uid, snapshot_date
                FROM radar_rank_snapshots
                WHERE platform = ? AND snapshot_date >= ? AND snapshot_date <= ?;
            `).all(platform, minDate, upToDate);

            const map = new Map<string, Set<string>>();
            for (const row of rows) {
                let set = map.get(row.work_uid);
                if (set === undefined) {
                    set = new Set();
                    map.set(row.work_uid, set);
                }
                set.add(row.snapshot_date);
            }
            return map;
        },

        readWorkTimeline(workUid: string, days: number = 30): WorkTimelineReport {
            const work = this.getWork(workUid);
            if (work === null) {
                throw new RadarError("work-not-found", `work "${workUid}" does not exist in radar_works`);
            }
            const decl = this.getPlatformDeclaration(work.platform);
            const rows = db.query<Record<string, unknown>, [string, number]>(`
                SELECT *
                FROM radar_rank_snapshots
                WHERE work_uid = ?
                ORDER BY snapshot_date DESC, board_id ASC
                LIMIT ?;
            `).all(workUid, Math.max(1, days) * 10);

            const points: WorkTimelinePoint[] = rows
                .reverse()
                .map((r) => {
                    const primaryMetricValue = typeof r.primary_metric_value === "number" ? r.primary_metric_value : null;
                    const wordCount = typeof r.word_count === "number" ? r.word_count : work.wordCount;
                    return {
                        snapshotDate: String(r.snapshot_date),
                        boardId: String(r.board_id),
                        subGenreKey: String(r.sub_genre_key),
                        rankPos: Number(r.rank_pos),
                        wordCount,
                        primaryMetricKey: (r.primary_metric_key as string | null) ?? null,
                        primaryMetricValue,
                        heatPer10kWords: computeHeatPer10kWords(primaryMetricValue, wordCount),
                        extraMetrics: parseJsonSafe<ExtraMetricsMap>(r.extra_metrics_json as string, {}),
                    };
                });

            return {
                work,
                metrics: decl !== null ? [...decl.metrics] : [],
                points,
            };
        },

        saveTocItems(workUid: string, items: readonly ChapterTocItem[], capturedAt?: string): void {
            const nowIso = capturedAt ?? new Date().toISOString();
            db.transaction(() => {
                const stmt = db.query(`
                    INSERT INTO radar_chapters (
                        work_uid, chapter_id, chapter_index, volume_name, chapter_title,
                        is_vip, published_at, captured_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(work_uid, chapter_id) DO UPDATE SET
                        chapter_index = excluded.chapter_index,
                        volume_name = COALESCE(excluded.volume_name, radar_chapters.volume_name),
                        chapter_title = excluded.chapter_title,
                        is_vip = excluded.is_vip,
                        published_at = COALESCE(excluded.published_at, radar_chapters.published_at);
                `);
                for (const item of items) {
                    stmt.run(
                        workUid,
                        item.chapterId,
                        item.chapterIndex,
                        item.volumeName,
                        item.chapterTitle,
                        item.isVip ? 1 : 0,
                        item.publishedAt,
                        nowIso,
                    );
                }
            })();
        },

        saveChapterAndComments(input: {
            readonly chapter: FetchedChapterPayload;
            readonly paragraphStats: readonly ParagraphCommentStat[];
            readonly chapterComments: readonly RedactedComment[];
            readonly capturedAt?: string;
        }): void {
            const {chapter, paragraphStats, chapterComments} = input;
            const nowIso = input.capturedAt ?? new Date().toISOString();

            db.transaction(() => {
                const prev = db.query<{readonly content_sha256: string | null}, [string, string]>(
                    "SELECT content_sha256 FROM radar_chapters WHERE work_uid = ? AND chapter_id = ?;",
                ).get(chapter.workUid, chapter.chapterId);

                db.query(`
                    INSERT INTO radar_chapters (
                        work_uid, chapter_id, chapter_index, volume_name, chapter_title,
                        is_vip, published_at, body_text, author_ps_text, is_author_note_only,
                        char_count, content_sha256, chapter_comment_count, captured_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(work_uid, chapter_id) DO UPDATE SET
                        chapter_index = excluded.chapter_index,
                        volume_name = COALESCE(excluded.volume_name, radar_chapters.volume_name),
                        chapter_title = excluded.chapter_title,
                        is_vip = excluded.is_vip,
                        published_at = COALESCE(excluded.published_at, radar_chapters.published_at),
                        body_text = excluded.body_text,
                        author_ps_text = excluded.author_ps_text,
                        is_author_note_only = excluded.is_author_note_only,
                        char_count = excluded.char_count,
                        content_sha256 = excluded.content_sha256,
                        chapter_comment_count = COALESCE(excluded.chapter_comment_count, radar_chapters.chapter_comment_count),
                        captured_at = excluded.captured_at;
                `).run(
                    chapter.workUid,
                    chapter.chapterId,
                    chapter.chapterIndex,
                    chapter.volumeName,
                    chapter.chapterTitle,
                    chapter.isVip ? 1 : 0,
                    chapter.publishedAt,
                    chapter.bodyText,
                    chapter.authorPsText,
                    chapter.isAuthorNoteOnly ? 1 : 0,
                    chapter.charCount,
                    chapter.contentSha256,
                    chapter.chapterCommentCount,
                    nowIso,
                );

                // 正文内容哈希变更或重新写入段落时，在同一事务内级联清理旧段落与段评统计，杜绝旧索引残留错位（radar.corpus 状态与转换）
                if (prev !== null && prev.content_sha256 !== chapter.contentSha256) {
                    db.query("DELETE FROM radar_comments WHERE work_uid = ? AND chapter_id = ? AND level = 'paragraph';").run(
                        chapter.workUid,
                        chapter.chapterId,
                    );
                }
                db.query("DELETE FROM radar_chapter_paragraphs WHERE work_uid = ? AND chapter_id = ?;").run(
                    chapter.workUid,
                    chapter.chapterId,
                );

                const insertPara = db.query(`
                    INSERT INTO radar_chapter_paragraphs (
                        work_uid, chapter_id, para_index, para_id,
                        char_start, char_end, para_char_len, para_text, para_sha256, is_dialogue
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                `);
                for (const p of chapter.paragraphs) {
                    insertPara.run(
                        chapter.workUid,
                        chapter.chapterId,
                        p.paraIndex,
                        p.paraId,
                        p.charStart,
                        p.charEnd,
                        p.paraCharLen,
                        p.text,
                        p.paraSha256,
                        p.isDialogue ? 1 : 0,
                    );
                }

                const insertStat = db.query(`
                    INSERT INTO radar_paragraph_comment_stats (
                        work_uid, chapter_id, para_index, para_id, para_sha256, para_char_len,
                        comment_count, total_likes, top1_likes, top3_likes_sum, reply_count_sum, has_author_reply,
                        comments_per_100_chars, chapter_para_percentile, chapter_median_ratio, captured_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                `);

                const upsertComment = db.query(`
                    INSERT INTO radar_comments (
                        comment_id_hash, work_uid, chapter_id, para_index,
                        level, sample_bucket, text_redacted, like_count, reply_count,
                        is_author_reply, rating, sentiment_bucket, reader_progress_chapters,
                        created_at_bucket, captured_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(comment_id_hash) DO UPDATE SET
                        sample_bucket = excluded.sample_bucket,
                        text_redacted = excluded.text_redacted,
                        like_count = excluded.like_count,
                        reply_count = excluded.reply_count,
                        is_author_reply = excluded.is_author_reply,
                        captured_at = excluded.captured_at;
                `);

                for (const st of paragraphStats) {
                    insertStat.run(
                        chapter.workUid,
                        chapter.chapterId,
                        st.paraIndex,
                        st.paraId,
                        st.paraSha256,
                        st.paraCharLen,
                        st.commentCount,
                        st.totalLikes,
                        st.top1Likes,
                        st.top3LikesSum,
                        st.replyCountSum,
                        st.hasAuthorReply ? 1 : 0,
                        st.commentsPer100Chars,
                        st.chapterParaPercentile,
                        st.chapterMedianRatio,
                        nowIso,
                    );
                    for (const c of st.topComments) {
                        upsertComment.run(
                            c.commentIdHash,
                            chapter.workUid,
                            chapter.chapterId,
                            st.paraIndex,
                            "paragraph",
                            c.sampleBucket,
                            c.textRedacted,
                            c.likeCount,
                            c.replyCount,
                            c.isAuthorReply ? 1 : 0,
                            c.rating,
                            c.sentimentBucket,
                            c.readerProgressChapters,
                            c.createdAtBucket,
                            nowIso,
                        );
                    }
                }

                for (const c of chapterComments) {
                    upsertComment.run(
                        c.commentIdHash,
                        chapter.workUid,
                        chapter.chapterId,
                        null,
                        "chapter",
                        c.sampleBucket,
                        c.textRedacted,
                        c.likeCount,
                        c.replyCount,
                        c.isAuthorReply ? 1 : 0,
                        c.rating,
                        c.sentimentBucket,
                        c.readerProgressChapters,
                        c.createdAtBucket,
                        nowIso,
                    );
                }
            })();
        },

        saveBookReviews(workUid: string, reviews: readonly RedactedComment[], capturedAt?: string): void {
            const nowIso = capturedAt ?? new Date().toISOString();
            db.transaction(() => {
                const stmt = db.query(`
                    INSERT INTO radar_comments (
                        comment_id_hash, work_uid, chapter_id, para_index,
                        level, sample_bucket, text_redacted, like_count, reply_count,
                        is_author_reply, rating, sentiment_bucket, reader_progress_chapters,
                        created_at_bucket, captured_at
                    ) VALUES (?, ?, NULL, NULL, 'book_review', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(comment_id_hash) DO UPDATE SET
                        sample_bucket = excluded.sample_bucket,
                        text_redacted = excluded.text_redacted,
                        like_count = excluded.like_count,
                        reply_count = excluded.reply_count,
                        rating = COALESCE(excluded.rating, radar_comments.rating),
                        sentiment_bucket = COALESCE(excluded.sentiment_bucket, radar_comments.sentiment_bucket),
                        reader_progress_chapters = COALESCE(excluded.reader_progress_chapters, radar_comments.reader_progress_chapters),
                        captured_at = excluded.captured_at;
                `);
                for (const r of reviews) {
                    stmt.run(
                        r.commentIdHash,
                        workUid,
                        r.sampleBucket,
                        r.textRedacted,
                        r.likeCount,
                        r.replyCount,
                        r.isAuthorReply ? 1 : 0,
                        r.rating,
                        r.sentimentBucket,
                        r.readerProgressChapters,
                        r.createdAtBucket,
                        nowIso,
                    );
                }
            })();
        },

        readHotParagraphs(workUid: string, topK: number = 10): readonly HotParagraphItem[] {
            const rows = db.query<Record<string, unknown>, [string, number]>(`
                SELECT
                    p.work_uid,
                    p.chapter_id,
                    c.chapter_index,
                    c.chapter_title,
                    p.para_index,
                    p.para_id,
                    p.para_text,
                    p.is_dialogue,
                    COALESCE(s.comment_count, 0) AS comment_count,
                    COALESCE(s.total_likes, 0) AS total_likes,
                    COALESCE(s.comments_per_100_chars, 0) AS comments_per_100_chars,
                    COALESCE(s.chapter_para_percentile, 0) AS chapter_para_percentile,
                    COALESCE(s.chapter_median_ratio, 0) AS chapter_median_ratio
                FROM radar_chapter_paragraphs p
                JOIN radar_chapters c ON c.work_uid = p.work_uid AND c.chapter_id = p.chapter_id
                LEFT JOIN radar_paragraph_comment_stats s
                    ON s.work_uid = p.work_uid AND s.chapter_id = p.chapter_id AND s.para_index = p.para_index
                WHERE p.work_uid = ?
                ORDER BY COALESCE(s.chapter_median_ratio, 0) DESC, COALESCE(s.comment_count, 0) DESC, c.chapter_index ASC, p.para_index ASC
                LIMIT ?;
            `).all(workUid, Math.min(10, Math.max(1, topK)));

            const paraQuery = db.query<{readonly para_text: string}, [string, string, number]>(
                "SELECT para_text FROM radar_chapter_paragraphs WHERE work_uid = ? AND chapter_id = ? AND para_index = ?;",
            );
            const commentsQuery = db.query<Record<string, unknown>, [string, string, number]>(`
                SELECT * FROM radar_comments
                WHERE work_uid = ? AND chapter_id = ? AND para_index = ? AND level = 'paragraph'
                ORDER BY like_count DESC, reply_count DESC;
            `);

            return rows.map((r) => {
                const chapterId = String(r.chapter_id);
                const paraIndex = Number(r.para_index);
                const prevRow = paraIndex > 0 ? paraQuery.get(workUid, chapterId, paraIndex - 1) : null;
                const nextRow = paraQuery.get(workUid, chapterId, paraIndex + 1);
                const topComments = commentsQuery.all(workUid, chapterId, paraIndex).map(rowToRedactedComment);

                return {
                    workUid,
                    chapterId,
                    chapterIndex: Number(r.chapter_index),
                    chapterTitle: String(r.chapter_title),
                    paraIndex,
                    paraId: String(r.para_id),
                    previousParagraphText: prevRow?.para_text ?? null,
                    paragraphText: String(r.para_text),
                    nextParagraphText: nextRow?.para_text ?? null,
                    isDialogue: Number(r.is_dialogue ?? 0) === 1,
                    commentCount: Number(r.comment_count ?? 0),
                    totalLikes: Number(r.total_likes ?? 0),
                    commentsPer100Chars: Number(r.comments_per_100_chars ?? 0),
                    chapterParaPercentile: Number(r.chapter_para_percentile ?? 0),
                    chapterMedianRatio: Number(r.chapter_median_ratio ?? 0),
                    topComments,
                };
            });
        },

        readStyleLabDataset(filter?: StyleLabExportFilter): StyleLabCorpusDataset {
            return db.transaction(() => {
                const allWorkRows = db.query<Record<string, unknown>, []>(
                    "SELECT * FROM radar_works ORDER BY platform ASC, platform_work_id ASC;",
                ).all();

                const selectedWorkRows = allWorkRows.filter((w) => {
                    const platform = String(w.platform);
                    const workUid = String(w.work_uid);
                    if (filter?.platforms !== undefined && filter.platforms.length > 0 && !filter.platforms.includes(platform)) {
                        return false;
                    }
                    if (filter?.workUids !== undefined && filter.workUids.length > 0 && !filter.workUids.includes(workUid)) {
                        return false;
                    }
                    if (filter?.onlyWithChapters === true) {
                        const chHit = db.query<{readonly ok: number}, [string]>(
                            "SELECT 1 AS ok FROM radar_chapters WHERE work_uid = ? AND body_text IS NOT NULL LIMIT 1;",
                        ).get(workUid);
                        if (chHit === null) return false;
                    }
                    return true;
                });

                const works: StyleLabWorkRow[] = [];
                const chapters: StyleLabChapterRow[] = [];
                const paraComments: StyleLabParaCommentRow[] = [];
                const bookReviews: StyleLabBookReviewRow[] = [];

                const snapStmt = db.query<Record<string, unknown>, [string]>(`
                    SELECT snapshot_date, board_id, sub_genre_key, rank_pos, primary_metric_key, primary_metric_value, extra_metrics_json
                    FROM radar_rank_snapshots
                    WHERE work_uid = ?
                    ORDER BY snapshot_date DESC, board_id ASC, rank_pos ASC
                    LIMIT 30;
                `);
                const chapterStmt = db.query<Record<string, unknown>, [string]>(`
                    SELECT * FROM radar_chapters
                    WHERE work_uid = ? AND body_text IS NOT NULL
                    ORDER BY chapter_index ASC, chapter_id ASC;
                `);
                const paraStmt = db.query<Record<string, unknown>, [string, string]>(`
                    SELECT * FROM radar_chapter_paragraphs
                    WHERE work_uid = ? AND chapter_id = ?
                    ORDER BY para_index ASC;
                `);
                const statStmt = db.query<Record<string, unknown>, [string, string]>(`
                    SELECT * FROM radar_paragraph_comment_stats
                    WHERE work_uid = ? AND chapter_id = ?
                    ORDER BY para_index ASC;
                `);
                const commentByTargetStmt = db.query<Record<string, unknown>, [string, string, string]>(`
                    SELECT * FROM radar_comments
                    WHERE work_uid = ? AND chapter_id = ? AND level = ?
                    ORDER BY para_index ASC, like_count DESC, reply_count DESC, comment_id_hash ASC;
                `);
                const reviewStmt = db.query<Record<string, unknown>, [string]>(`
                    SELECT * FROM radar_comments
                    WHERE work_uid = ? AND level = 'book_review'
                    ORDER BY comment_id_hash ASC;
                `);

                for (const wRow of selectedWorkRows) {
                    const work = rowToWork(wRow);
                    const snaps: StyleLabRankSnapshotSummary[] = snapStmt.all(work.workUid).map((s) => ({
                        snapshot_date: String(s.snapshot_date),
                        board_id: String(s.board_id),
                        sub_genre_key: String(s.sub_genre_key),
                        rank_pos: Number(s.rank_pos),
                        primary_metric_key: (s.primary_metric_key as string | null) ?? null,
                        primary_metric_value: typeof s.primary_metric_value === "number" ? s.primary_metric_value : null,
                        extra_metrics: parseJsonSafe<ExtraMetricsMap>(s.extra_metrics_json as string, {}),
                    }));

                    const fav = typeof work.extraMetrics.favorites === "number" ? work.extraMetrics.favorites : null;
                    const mt = typeof work.extraMetrics.monthly_tickets === "number" ? work.extraMetrics.monthly_tickets : null;
                    const rScore = typeof work.extraMetrics.rating_score === "number" ? work.extraMetrics.rating_score : null;
                    const rCount = typeof work.extraMetrics.rating_count === "number" ? Math.trunc(work.extraMetrics.rating_count) : null;

                    works.push({
                        platform: work.platform,
                        platform_work_id: work.platformWorkId,
                        canonical_work_id: work.canonicalWorkId,
                        title: work.title,
                        author_raw: work.authorRaw,
                        author_norm: work.authorNorm,
                        main_category: work.mainCategory,
                        sub_category: work.subCategory,
                        tags: [...work.tags],
                        stylelab_domain: work.stylelabDomain,
                        gender_channel: work.genderChannel,
                        status: work.serialStatus,
                        word_count: work.wordCount,
                        favorites: fav,
                        monthly_tickets: mt,
                        rating_score: rScore,
                        rating_count: rCount,
                        extra_metrics: work.extraMetrics,
                        rank_snapshots: snaps,
                        rights_scope: "private_local_research",
                        allow_open_release: false,
                        captured_at: String(wRow.last_seen_at),
                    });

                    for (const cRow of chapterStmt.all(work.workUid)) {
                        const chapterId = String(cRow.chapter_id);
                        const pRows = paraStmt.all(work.workUid, chapterId);
                        const chComments: StyleLabSampledComment[] = commentByTargetStmt
                            .all(work.workUid, chapterId, "chapter")
                            .map((cm) => ({
                                comment_id_hash: String(cm.comment_id_hash),
                                sample_bucket: String(cm.sample_bucket) as StyleLabSampledComment["sample_bucket"],
                                text_redacted: String(cm.text_redacted),
                                like_count: Number(cm.like_count ?? 0),
                                reply_count: Number(cm.reply_count ?? 0),
                                is_author_reply: Number(cm.is_author_reply ?? 0) === 1,
                                created_at_bucket: (cm.created_at_bucket as string | null) ?? null,
                            }));

                        chapters.push({
                            platform: work.platform,
                            platform_work_id: work.platformWorkId,
                            chapter_id: chapterId,
                            volume_name: (cRow.volume_name as string | null) ?? null,
                            chapter_index: Number(cRow.chapter_index),
                            chapter_title: String(cRow.chapter_title),
                            is_vip: Number(cRow.is_vip ?? 0) === 1,
                            published_at: (cRow.published_at as string | null) ?? null,
                            body_text: String(cRow.body_text ?? ""),
                            author_ps_text: (cRow.author_ps_text as string | null) ?? null,
                            is_author_note_only: Number(cRow.is_author_note_only ?? 0) === 1,
                            paragraphs: pRows.map((p) => ({
                                para_index: Number(p.para_index),
                                para_id: String(p.para_id),
                                char_start: Number(p.char_start),
                                char_end: Number(p.char_end),
                                text: String(p.para_text),
                                is_dialogue: Number(p.is_dialogue ?? 0) === 1,
                            })),
                            char_count: Number(cRow.char_count ?? 0),
                            chapter_comment_count: typeof cRow.chapter_comment_count === "number" ? cRow.chapter_comment_count : null,
                            top_chapter_comments: chComments,
                            content_sha256: String(cRow.content_sha256 ?? ""),
                        });

                        const paraCommentsByIdx = new Map<number, StyleLabSampledComment[]>();
                        for (const pcm of commentByTargetStmt.all(work.workUid, chapterId, "paragraph")) {
                            const pIdx = Number(pcm.para_index ?? -1);
                            if (pIdx < 0) continue;
                            let bucket = paraCommentsByIdx.get(pIdx);
                            if (bucket === undefined) {
                                bucket = [];
                                paraCommentsByIdx.set(pIdx, bucket);
                            }
                            bucket.push({
                                comment_id_hash: String(pcm.comment_id_hash),
                                sample_bucket: String(pcm.sample_bucket) as StyleLabSampledComment["sample_bucket"],
                                text_redacted: String(pcm.text_redacted),
                                like_count: Number(pcm.like_count ?? 0),
                                reply_count: Number(pcm.reply_count ?? 0),
                                is_author_reply: Number(pcm.is_author_reply ?? 0) === 1,
                                created_at_bucket: (pcm.created_at_bucket as string | null) ?? null,
                            });
                        }

                        for (const st of statStmt.all(work.workUid, chapterId)) {
                            const paraIdx = Number(st.para_index);
                            paraComments.push({
                                platform: work.platform,
                                platform_work_id: work.platformWorkId,
                                chapter_id: chapterId,
                                para_index: paraIdx,
                                para_id: String(st.para_id),
                                para_sha256: String(st.para_sha256),
                                comment_count: Number(st.comment_count ?? 0),
                                total_likes: Number(st.total_likes ?? 0),
                                top1_likes: Number(st.top1_likes ?? 0),
                                top3_likes_sum: Number(st.top3_likes_sum ?? 0),
                                reply_count_sum: Number(st.reply_count_sum ?? 0),
                                has_author_reply: Number(st.has_author_reply ?? 0) === 1,
                                para_char_len: Number(st.para_char_len ?? 0),
                                comments_per_100_chars: Number(st.comments_per_100_chars ?? 0),
                                chapter_para_percentile: Number(st.chapter_para_percentile ?? 0),
                                chapter_median_ratio: Number(st.chapter_median_ratio ?? 0),
                                top_comments: paraCommentsByIdx.get(paraIdx) ?? [],
                            });
                        }
                    }

                    for (const rv of reviewStmt.all(work.workUid)) {
                        bookReviews.push({
                            platform: work.platform,
                            platform_work_id: work.platformWorkId,
                            review_id_hash: String(rv.comment_id_hash),
                            rating: typeof rv.rating === "number" ? rv.rating : null,
                            sentiment_bucket: (rv.sentiment_bucket as SentimentBucket | null) ?? null,
                            like_count: Number(rv.like_count ?? 0),
                            reply_count: Number(rv.reply_count ?? 0),
                            reader_progress_chapters: typeof rv.reader_progress_chapters === "number" ? rv.reader_progress_chapters : null,
                            text_redacted: String(rv.text_redacted),
                            created_at_bucket: (rv.created_at_bucket as string | null) ?? null,
                            captured_at: String(rv.captured_at),
                        });
                    }
                }

                return {works, chapters, paraComments, bookReviews};
            })();
        },

        pruneSnapshotsBefore(cutoffDate: string): {readonly deletedSnapshots: number} {
            const res = db.query("DELETE FROM radar_rank_snapshots WHERE snapshot_date < ?;").run(cutoffDate);
            return {deletedSnapshots: res.changes};
        },

        close(): void {
            if (closed) return;
            closed = true;
            try {
                db.close();
            } finally {
                fileLock?.release();
            }
        },
    };
}
