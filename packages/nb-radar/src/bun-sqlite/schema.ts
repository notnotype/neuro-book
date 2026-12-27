/**
 * `@notnotype/nb-radar/bun-sqlite`Schema DDL 与磁盘体积探针辅助（radar.data-layer 输出 1、3、14、16，radar.corpus 输出 3–9）。
 *
 * 关键不变量：
 * 1. 新建空库首个事务内必须先设 `PRAGMA auto_vacuum = INCREMENTAL;` 再建表，之后用有界 `PRAGMA incremental_vacuum(N)` 回收空闲页；
 * 2. `radar_works` 废除五站硬编码指标列，统一用 `primary_metric_key` / `primary_metric_value` / `metrics_json`；
 * 3. `radar_chapter_paragraphs` 物理上不设 `text` / `para_text` 列，全文仅在 `radar_chapters.body_text` 存一份，按 UTF-16 `[char_start, char_end)` 还原；
 * 4. `radar_comments` 物理上不设任何读者昵称、UID、头像、IP 或秒级时间戳列。
 */

import {existsSync, readdirSync, statSync, statfsSync} from "node:fs";
import {join} from "node:path";

export const RADAR_DB_SCHEMA_VERSION = 1;
export const SAFE_DISK_FREE_BYTES_DEFAULT = 256 * 1024 * 1024;

export const SCHEMA_V1_DDL = `
CREATE TABLE IF NOT EXISTS radar_meta (
    meta_key TEXT PRIMARY KEY,
    meta_value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS radar_platforms (
    platform TEXT PRIMARY KEY,
    owner_plugin_id TEXT NOT NULL,
    owner_generation INTEGER NOT NULL DEFAULT 1,
    display_name TEXT NOT NULL,
    literal_snapshot_json TEXT NOT NULL,
    homepage_url TEXT,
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
    endpoint_kind TEXT NOT NULL,
    gender_channel TEXT NOT NULL,
    label TEXT NOT NULL,
    primary_metric_key TEXT,
    period_kind TEXT NOT NULL,
    min_expected_items INTEGER NOT NULL DEFAULT 1,
    planned_depth INTEGER,
    per_genre_cap INTEGER,
    preferred_mode TEXT NOT NULL,
    descriptor_version INTEGER NOT NULL DEFAULT 1,
    descriptor_json TEXT NOT NULL,
    dynamic_categories_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS radar_runs (
    run_id TEXT PRIMARY KEY,
    snapshot_date TEXT NOT NULL,
    planned_at TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    trigger_kind TEXT NOT NULL,
    status TEXT NOT NULL,
    all_skipped INTEGER NOT NULL DEFAULT 0,
    published_slice_ids_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS radar_run_items (
    run_id TEXT NOT NULL REFERENCES radar_runs(run_id) ON DELETE CASCADE,
    board_id TEXT NOT NULL,
    platform TEXT NOT NULL,
    slice_id TEXT,
    mode_used TEXT NOT NULL,
    degraded_from TEXT,
    status TEXT NOT NULL,
    reason_code TEXT,
    item_count INTEGER NOT NULL DEFAULT 0,
    covered_depth INTEGER NOT NULL DEFAULT 0,
    field_completeness REAL NOT NULL DEFAULT 0,
    diagnostic_detail TEXT,
    PRIMARY KEY (run_id, board_id)
);

CREATE TABLE IF NOT EXISTS radar_works (
    work_uid TEXT PRIMARY KEY,
    platform TEXT NOT NULL,
    platform_work_id TEXT NOT NULL,
    canonical_work_id TEXT NOT NULL,
    canonical_link_basis TEXT NOT NULL DEFAULT 'self',
    title TEXT NOT NULL,
    former_titles_json TEXT NOT NULL DEFAULT '[]',
    author_raw TEXT NOT NULL,
    author_norm TEXT NOT NULL,
    platform_author_id TEXT,
    author_tier TEXT,
    author_work_count INTEGER,
    author_work_count_basis TEXT,
    gender_channel TEXT NOT NULL,
    main_category TEXT NOT NULL,
    sub_category TEXT NOT NULL,
    tags_json TEXT NOT NULL DEFAULT '[]',
    honor_badges_json TEXT NOT NULL DEFAULT '[]',
    stylelab_domain TEXT,
    serial_status TEXT NOT NULL,
    word_count INTEGER,
    chapter_count INTEGER,
    vip_start_chapter INTEGER,
    first_published_at INTEGER,
    intro_text TEXT NOT NULL DEFAULT '',
    cover_url TEXT,
    source_url TEXT,
    latest_chapter_title TEXT,
    latest_updated_at TEXT,
    is_nonfiction_flag INTEGER NOT NULL DEFAULT 0,
    primary_metric_key TEXT,
    primary_metric_value REAL,
    metrics_json TEXT NOT NULL DEFAULT '{}',
    is_temporary_manual INTEGER NOT NULL DEFAULT 0,
    claim_status TEXT NOT NULL DEFAULT 'official',
    is_starred INTEGER NOT NULL DEFAULT 0,
    watch_note TEXT,
    watch_baseline_slice_id TEXT,
    starred_at TEXT,
    rights_scope TEXT NOT NULL DEFAULT 'private_local_research',
    allow_open_release INTEGER NOT NULL DEFAULT 0,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    UNIQUE (platform, platform_work_id)
);

CREATE INDEX IF NOT EXISTS idx_radar_works_platform_starred
    ON radar_works(platform, is_starred);
CREATE INDEX IF NOT EXISTS idx_radar_works_platform_norm_title
    ON radar_works(platform, is_temporary_manual, author_norm);

CREATE TABLE IF NOT EXISTS radar_work_merges (
    merge_id TEXT PRIMARY KEY,
    platform TEXT NOT NULL,
    manual_work_uid TEXT NOT NULL,
    target_work_uid TEXT NOT NULL,
    merged_at TEXT NOT NULL,
    snapshot_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS radar_board_slices (
    slice_id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    platform TEXT NOT NULL,
    owner_plugin_id TEXT NOT NULL,
    owner_generation INTEGER NOT NULL DEFAULT 1,
    board_id TEXT NOT NULL,
    sub_genre_key TEXT NOT NULL DEFAULT 'all',
    gender_channel TEXT NOT NULL,
    source_period_key TEXT NOT NULL,
    snapshot_date TEXT NOT NULL,
    timezone TEXT NOT NULL,
    descriptor_version INTEGER NOT NULL DEFAULT 1,
    planned_depth INTEGER,
    covered_depth INTEGER NOT NULL DEFAULT 0,
    item_count INTEGER NOT NULL DEFAULT 0,
    field_completeness REAL NOT NULL DEFAULT 0,
    mode_used TEXT NOT NULL,
    degraded_from TEXT,
    quality_status TEXT NOT NULL,
    coverage_kind TEXT NOT NULL DEFAULT 'full_board',
    status TEXT NOT NULL,
    content_hash TEXT,
    warnings_json TEXT NOT NULL DEFAULT '[]',
    observed_at TEXT NOT NULL,
    published_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_radar_slices_lookup
    ON radar_board_slices(platform, snapshot_date, board_id, sub_genre_key, status);

CREATE TABLE IF NOT EXISTS radar_slice_entries (
    slice_id TEXT NOT NULL REFERENCES radar_board_slices(slice_id) ON DELETE CASCADE,
    sub_genre_key TEXT NOT NULL DEFAULT 'all',
    rank_pos INTEGER NOT NULL,
    work_uid TEXT NOT NULL REFERENCES radar_works(work_uid) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    board_id TEXT NOT NULL,
    primary_metric_key TEXT,
    primary_metric_value REAL,
    metric_raw_text TEXT,
    metrics_json TEXT NOT NULL DEFAULT '{}',
    title_snap TEXT NOT NULL,
    author_raw_snap TEXT NOT NULL,
    author_norm_snap TEXT NOT NULL,
    gender_channel_snap TEXT NOT NULL,
    main_category_snap TEXT NOT NULL,
    sub_category_snap TEXT NOT NULL,
    tags_json_snap TEXT NOT NULL DEFAULT '[]',
    serial_status_snap TEXT NOT NULL,
    word_count_snap INTEGER,
    PRIMARY KEY (slice_id, sub_genre_key, rank_pos)
);

CREATE INDEX IF NOT EXISTS idx_radar_slice_entries_work
    ON radar_slice_entries(work_uid, slice_id);

CREATE TABLE IF NOT EXISTS radar_work_events (
    event_id TEXT PRIMARY KEY,
    work_uid TEXT NOT NULL REFERENCES radar_works(work_uid) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    event_kind TEXT NOT NULL,
    board_id TEXT,
    slice_id TEXT,
    observed_at TEXT NOT NULL,
    UNIQUE (work_uid, event_kind)
);

CREATE TABLE IF NOT EXISTS radar_chapters (
    work_uid TEXT NOT NULL REFERENCES radar_works(work_uid) ON DELETE CASCADE,
    chapter_id TEXT NOT NULL,
    chapter_index INTEGER NOT NULL,
    volume_name TEXT,
    chapter_title TEXT NOT NULL,
    is_vip INTEGER NOT NULL DEFAULT 0,
    access_tier TEXT NOT NULL DEFAULT 'public_free',
    usage_scope_json TEXT NOT NULL,
    published_at TEXT,
    body_text TEXT,
    author_ps_text TEXT,
    author_note_separation TEXT NOT NULL DEFAULT 'none',
    is_author_note_only INTEGER NOT NULL DEFAULT 0,
    chapter_kind_reason TEXT,
    char_count INTEGER,
    content_sha256 TEXT,
    chapter_comment_count INTEGER,
    visibility_json TEXT NOT NULL,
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
    para_sha256 TEXT NOT NULL,
    dialogue_char_ratio REAL NOT NULL DEFAULT 0,
    is_dialogue INTEGER NOT NULL DEFAULT 0,
    is_stat_panel INTEGER NOT NULL DEFAULT 0,
    is_short_or_tail_meme INTEGER NOT NULL DEFAULT 0,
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
    visibility TEXT NOT NULL DEFAULT 'complete',
    count_includes_replies INTEGER,
    comment_count INTEGER NOT NULL DEFAULT 0,
    total_likes INTEGER,
    top1_likes INTEGER NOT NULL DEFAULT 0,
    top3_likes_sum INTEGER NOT NULL DEFAULT 0,
    reply_count_sum INTEGER NOT NULL DEFAULT 0,
    has_author_reply INTEGER NOT NULL DEFAULT 0,
    comments_per_100_chars REAL NOT NULL DEFAULT 0,
    chapter_para_percentile REAL,
    chapter_median_ratio REAL,
    median_baseline_zero INTEGER NOT NULL DEFAULT 0,
    chapter_mean_ratio REAL,
    is_short_or_tail_meme INTEGER NOT NULL DEFAULT 0,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (work_uid, chapter_id, para_index),
    FOREIGN KEY (work_uid, chapter_id, para_index) REFERENCES radar_chapter_paragraphs(work_uid, chapter_id, para_index) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS radar_comments (
    comment_id_hash TEXT PRIMARY KEY,
    work_uid TEXT NOT NULL REFERENCES radar_works(work_uid) ON DELETE CASCADE,
    chapter_id TEXT,
    para_index INTEGER,
    para_id TEXT,
    para_sha256 TEXT,
    content_sha256 TEXT,
    level TEXT NOT NULL,
    sample_bucket TEXT NOT NULL,
    bucket_rank INTEGER NOT NULL DEFAULT 1,
    source_scope TEXT NOT NULL DEFAULT 'full_list',
    dedup_certainty TEXT NOT NULL DEFAULT 'exact',
    redaction_rule_version TEXT NOT NULL,
    salt_generation INTEGER NOT NULL DEFAULT 1,
    text_redacted TEXT NOT NULL,
    like_count INTEGER NOT NULL DEFAULT 0,
    reply_count INTEGER NOT NULL DEFAULT 0,
    is_author_reply INTEGER NOT NULL DEFAULT 0,
    rating_raw REAL,
    rating_scale REAL,
    sentiment_bucket TEXT,
    sentiment_source TEXT,
    reader_progress_chapters INTEGER,
    sort_entry TEXT,
    created_at_bucket TEXT,
    stale_revision INTEGER NOT NULL DEFAULT 0,
    captured_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_radar_comments_target
    ON radar_comments(work_uid, level, chapter_id, para_index, stale_revision);

CREATE TABLE IF NOT EXISTS radar_saved_filters (
    filter_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    platform TEXT NOT NULL,
    gender_channel TEXT NOT NULL,
    board_scope TEXT NOT NULL,
    filter_rule_version INTEGER NOT NULL DEFAULT 1,
    criteria_json TEXT NOT NULL,
    last_seen_slice_id TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS radar_study_notes (
    note_id TEXT PRIMARY KEY,
    study_key TEXT NOT NULL,
    work_uid TEXT,
    tag TEXT NOT NULL,
    body_text TEXT NOT NULL,
    locked_slice_ids_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS radar_operations (
    operation_key TEXT PRIMARY KEY,
    tool_name TEXT NOT NULL,
    args_hash TEXT NOT NULL,
    status TEXT NOT NULL,
    target_id TEXT,
    result_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS radar_schedule_runs (
    dedup_key TEXT PRIMARY KEY,
    schedule_id TEXT NOT NULL,
    planned_at TEXT NOT NULL,
    target_boards_hash TEXT NOT NULL,
    started_at TEXT NOT NULL,
    observed_at TEXT,
    published_at TEXT,
    run_id TEXT
);
`;

export function computeDirectoryBytes(dirPath: string): number {
    if (!existsSync(dirPath)) return 0;
    let total = 0;
    try {
        for (const entry of readdirSync(dirPath, {withFileTypes: true})) {
            const full = join(dirPath, entry.name);
            if (entry.isSymbolicLink()) continue;
            if (entry.isDirectory()) {
                total += computeDirectoryBytes(full);
            } else if (entry.isFile()) {
                total += statSync(full).size;
            }
        }
    } catch {
        return total;
    }
    return total;
}

export function computeFileBytesIfPresent(filePath: string): number {
    try {
        return existsSync(filePath) ? statSync(filePath).size : 0;
    } catch {
        return 0;
    }
}

export function probeAvailableDiskBytes(targetOrAncestorDir: string): number | null {
    let cursor = targetOrAncestorDir;
    for (let i = 0; i < 8; i += 1) {
        if (existsSync(cursor)) {
            try {
                const fs = statfsSync(cursor);
                const avail = Number(fs.bavail) * Number(fs.bsize);
                return Number.isFinite(avail) && avail >= 0 ? avail : null;
            } catch {
                return null;
            }
        }
        const next = join(cursor, "..");
        if (next === cursor) break;
        cursor = next;
    }
    return null;
}
