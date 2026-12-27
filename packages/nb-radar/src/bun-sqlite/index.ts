/**
 * `@notnotype/nb-radar/bun-sqlite`：Bun SQLite WAL 时序切片与脱敏语料持久层
 * （docs/specs/radar/data-layer.md、content-comments-and-corpus.md、analytics-and-tools.md、dashboard-ui.md）。
 *
 * 持久层不变量：
 * 1. 空库只读零写盘：`lazy: true` 下未发生写操作且 `radar.sqlite` 不存在时，所有读方法零建目录、零建库文件、零拿写锁；
 * 2. 新建空库首条语句固定设置 `PRAGMA auto_vacuum = INCREMENTAL;`（返回 `2`），日常清理用有界 `PRAGMA incremental_vacuum(256)` 回收空闲页；
 * 3. 单写者进程锁：写连接打开前经 `@notnotype/nb-flock` 独占锁住 `<StateRoot>/radar/radar.lock`（释放保留 inode），撞锁立即抛 `database-locked`；
 * 4. 启动崩溃恢复：首次打开写连接时将残留 `status = 'running'` 的批次统一结算为 `'interrupted'`；
 * 5. 整榜版本切片 `BoardSlice` 原子发布：同日同榜重采原子将旧 `active` 切片转为 `superseded`，Mode C `manual_excerpt` 记为 `excerpt_only` 绝不冲掉正式榜；
 * 6. `radar_chapter_paragraphs` 物理无 `text` 列，查询与导出统一由 `body_text.slice(char_start, char_end)` 还原；章节改稿重采按抗改稿 `para_id` + `para_sha256` 唯一匹配重锚，歧义或已改写旧评标 `stale_revision = 1`。
 */

import {Database} from "bun:sqlite";
import {randomUUID} from "node:crypto";
import {existsSync, mkdirSync} from "node:fs";
import {join} from "node:path";

import {tryLock} from "@notnotype/nb-flock";
import type {FileLock} from "@notnotype/nb-flock";

import {computeHeatPer10kWords} from "../analytics/overview";
import {
    buildDeclarationLiteralSnapshot,
    CATEGORY_MAPPING_VERSION,
    computeSourcePeriodKey,
    createDefaultObservationVisibility,
    defaultUsageScopeForTier,
    mapPlatformCategoryToGenesis,
    materializeDerivedMetrics,
    resolveRadarTextLiteral,
} from "../contracts";
import type {
    AccessTier,
    AcquisitionMode,
    AuthorNoteSeparation,
    AuthorWorkCountBasis,
    BoardCoverageKind,
    BoardSlice,
    BoardSliceStatus,
    BookReviewSummary,
    CanonicalLinkBasis,
    ChapterObservationVisibility,
    ChapterParagraph,
    ChapterParagraphContextQuery,
    ChapterParagraphContextResponse,
    ChapterTocItem,
    CleanupPreviewResponse,
    ControlParagraphSnippet,
    ContentUsageScope,
    DirectScheduleConfig,
    DossierChapterTocSummary,
    ExtraMetricsMap,
    FetchedBoardPayload,
    FetchedChapterPayload,
    FormerTitleRecord,
    GenderChannel,
    HotParagraphItem,
    ManualClaimStatus,
    MetricDescriptor,
    NormalizedRankEntry,
    NormalizedWork,
    ObservationVisibilityLevel,
    OperationRecord,
    ParagraphCommentStat,
    ParagraphPulsePoint,
    PlatformCapabilities,
    PlatformId,
    RadarBoardDescriptor,
    RadarRunItemRecord,
    RadarRunRecord,
    RadarSourceDeclaration,
    ReasonCode,
    RedactedComment,
    ReviewProgressBucket,
    SavedFilter,
    SentimentBucket,
    SentimentSource,
    SerialStatus,
    SkippedBoardInfo,
    StorageBreakdown,
    StoredLiteralSnapshot,
    StudyNoteRecord,
    StyleLabBookReviewRow,
    StyleLabChapterRow,
    StyleLabParaCommentRow,
    StyleLabRankSnapshotSummary,
    StyleLabSampledComment,
    StyleLabWorkRow,
    TextEvidenceRef,
    WorkTimelinePoint,
    WorkTimelineReport,
    WorkUpdateCadence,
} from "../contracts";
import {RadarError} from "../errors";
import type {
    RadarStoragePort,
    StoredPlatformSummary,
    StyleLabCorpusDataset,
    StyleLabExportFilter,
    WorkHistorySummary,
} from "../storage-port";
import {
    computeDirectoryBytes,
    computeFileBytesIfPresent,
    probeAvailableDiskBytes,
    RADAR_DB_SCHEMA_VERSION,
    SAFE_DISK_FREE_BYTES_DEFAULT,
    SCHEMA_V1_DDL,
} from "./schema";

export {RADAR_DB_SCHEMA_VERSION, SAFE_DISK_FREE_BYTES_DEFAULT};

/** 请求深度低于既有完整榜的这个比例才算“更浅”；番茄按分类数算深度，源站增减一个分类不算。 */
const SHALLOWER_DEPTH_RATIO = 0.8;

export interface OpenRadarStoreOptions {
    readonly radarDir: string;
    readonly readOnly?: boolean;
    /** 为 `true` 时惰性按需连接：空状态下纯读方法不建目录、不建 `radar.sqlite`、不拿 `radar.lock`。 */
    readonly lazy?: boolean;
    readonly safeDiskFreeBytes?: number;
    readonly getAvailableDiskBytes?: () => number | null;
}

export interface RadarSqliteStore extends RadarStoragePort {
    readonly dbPath: string;
    readonly lockPath: string;
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
    if (typeof raw !== "string" || raw === "") return fallback;
    try {
        return JSON.parse(raw) as T;
    } catch {
        return fallback;
    }
}

function encodeMetricsBounded(map: ExtraMetricsMap): string {
    const json = JSON.stringify(map);
    if (Buffer.byteLength(json, "utf8") <= 8 * 1024) return json;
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

function normalizeWorkTitleKey(title: string): string {
    return title.normalize("NFKC").trim().toLowerCase();
}

/** 逐项合并可见性：已经 `complete` 的项不被后来的不完整观测顶掉。 */
function keepCompleteVisibility(
    stored: ChapterObservationVisibility,
    next: ChapterObservationVisibility,
): ChapterObservationVisibility {
    const pick = <K extends keyof ChapterObservationVisibility>(key: K): ChapterObservationVisibility[K] =>
        stored[key]?.status === "complete" && next[key]?.status !== "complete" ? stored[key] : next[key];
    return {
        body: pick("body"),
        paraCounts: pick("paraCounts"),
        paraDetails: pick("paraDetails"),
        chapterComments: pick("chapterComments"),
        bookReviews: pick("bookReviews"),
    };
}

export function openRadarStore(options: OpenRadarStoreOptions): RadarSqliteStore {
    const strictReadOnly = options.readOnly === true;
    const lazy = options.lazy === true;
    const dbPath = join(options.radarDir, "radar.sqlite");
    const lockPath = join(options.radarDir, "radar.lock");
    const safeDiskFloor = options.safeDiskFreeBytes ?? SAFE_DISK_FREE_BYTES_DEFAULT;
    const probeDisk = options.getAvailableDiskBytes ?? (() => probeAvailableDiskBytes(options.radarDir));

    let readDb: Database | null = null;
    let activeWriteDb: Database | null = null;
    let activeWriteLock: FileLock | null = null;
    let writeDepth = 0;
    let crashRecovered = false;
    let closed = false;

    const checkUserVersion = (conn: Database): number => {
        const verRow = conn.query<{readonly user_version: number}, []>("PRAGMA user_version;").get();
        const userVersion = verRow?.user_version ?? 0;
        if (userVersion > RADAR_DB_SCHEMA_VERSION) {
            throw new RadarError(
                "unsupported-db-version",
                `radar.sqlite user_version is ${String(userVersion)}, newer than supported version ${String(RADAR_DB_SCHEMA_VERSION)}`,
            );
        }
        return userVersion;
    };

    const closeReadDb = (): void => {
        if (readDb !== null) {
            try {
                readDb.close();
            } catch {
                // ignore
            }
            readDb = null;
        }
    };

    const ensureReadDb = (): Database | null => {
        if (closed) throw new RadarError("platform-unavailable", "radar store is closed");
        if (activeWriteDb !== null) return activeWriteDb;
        if (readDb !== null) return readDb;
        if (!existsSync(dbPath)) {
            if (strictReadOnly && !lazy) {
                throw new RadarError("no-snapshots", `radar database does not exist yet at ${dbPath}`);
            }
            return null;
        }
        const ro = new Database(dbPath, {readonly: true});
        try {
            ro.exec("PRAGMA foreign_keys = ON;");
            ro.exec("PRAGMA busy_timeout = 3000;");
            checkUserVersion(ro);
            readDb = ro;
            return readDb;
        } catch (err) {
            try {
                ro.close();
            } catch {
                // ignore
            }
            throw err;
        }
    };

    const acquireWriteLease = (): {readonly conn: Database; readonly release: () => void} => {
        if (closed) throw new RadarError("platform-unavailable", "radar store is closed");
        if (strictReadOnly) {
            throw new RadarError("database-locked", "radar store was opened in readOnly mode");
        }
        if (activeWriteDb !== null) {
            writeDepth += 1;
            let released = false;
            return {
                conn: activeWriteDb,
                release: () => {
                    if (released) return;
                    released = true;
                    writeDepth = Math.max(0, writeDepth - 1);
                },
            };
        }

        mkdirSync(options.radarDir, {recursive: true});
        const lock = tryLock(lockPath);
        if (lock === null) {
            throw new RadarError("database-locked", `radar store lock is currently held by another writer (${lockPath})`);
        }

        let rw: Database | null = null;
        try {
            rw = new Database(dbPath, {create: true});
            const userVersion = checkUserVersion(rw);
            if (userVersion === 0) {
                closeReadDb();
                // 必须在空库建第一张表与切 WAL 之前设置 INCREMENTAL，SQLite 才会将页头标记为 auto_vacuum = 2。
                rw.exec("PRAGMA auto_vacuum = INCREMENTAL;");
            }
            rw.exec("PRAGMA journal_mode = WAL;");
            rw.exec("PRAGMA synchronous = NORMAL;");
            rw.exec("PRAGMA foreign_keys = ON;");
            rw.exec("PRAGMA busy_timeout = 3000;");

            if (userVersion === 0) {
                rw.transaction(() => {
                    rw!.exec(SCHEMA_V1_DDL);
                    rw!.exec(`PRAGMA user_version = ${String(RADAR_DB_SCHEMA_VERSION)};`);
                    rw!.query(
                        "INSERT OR IGNORE INTO radar_meta (meta_key, meta_value, updated_at) VALUES ('salt_generation', '1', ?);",
                    ).run(new Date().toISOString());
                })();
                crashRecovered = true;
            } else if (!crashRecovered) {
                // 仅在无其他写者持锁时将前次崩溃遗留的孤儿 running 批次统一结算为 interrupted（radar.data-layer 状态与转换 1）。
                rw.query(
                    "UPDATE radar_runs SET status = 'interrupted', finished_at = COALESCE(finished_at, ?) WHERE status = 'running';",
                ).run(new Date().toISOString());
                crashRecovered = true;
            }

            activeWriteDb = rw;
            activeWriteLock = lock;
            writeDepth = 1;
            let released = false;
            return {
                conn: rw,
                release: () => {
                    if (released) return;
                    released = true;
                    writeDepth = Math.max(0, writeDepth - 1);
                    if (writeDepth === 0) {
                        const connToClose = activeWriteDb;
                        const lockToRelease = activeWriteLock;
                        activeWriteDb = null;
                        activeWriteLock = null;
                        try {
                            connToClose?.close();
                        } finally {
                            lockToRelease?.release();
                        }
                    }
                },
            };
        } catch (err) {
            try {
                rw?.close();
            } catch {
                // ignore
            }
            lock.release();
            throw err;
        }
    };

    const withWriteDb = <T>(fn: (conn: Database) => T): T => {
        const lease = acquireWriteLease();
        try {
            return fn(lease.conn);
        } finally {
            lease.release();
        }
    };

    if (!lazy) {
        if (strictReadOnly) {
            ensureReadDb();
        } else {
            withWriteDb(() => {});
        }
    }

    const assertSufficientDiskSpace = (): void => {
        const free = probeDisk();
        if (free !== null && free < safeDiskFloor) {
            throw new RadarError(
                "insufficient-disk",
                `available disk space (${String(free)} bytes) is below safety floor (${String(safeDiskFloor)} bytes)`,
            );
        }
    };

    const rowToWork = (row: Record<string, unknown>): NormalizedWork => ({
        workUid: String(row.work_uid),
        platform: String(row.platform),
        platformWorkId: String(row.platform_work_id),
        canonicalWorkId: String(row.canonical_work_id),
        canonicalLinkBasis: (row.canonical_link_basis as CanonicalLinkBasis | null) ?? "self",
        title: String(row.title),
        formerTitles: parseJsonSafe<FormerTitleRecord[]>(row.former_titles_json as string, []),
        authorRaw: String(row.author_raw),
        authorNorm: String(row.author_norm),
        platformAuthorId: (row.platform_author_id as string | null) ?? null,
        authorTier: (row.author_tier as string | null) ?? null,
        authorWorkCount: typeof row.author_work_count === "number" ? row.author_work_count : null,
        authorWorkCountBasis: (row.author_work_count_basis as AuthorWorkCountBasis | null) ?? null,
        genderChannel: String(row.gender_channel) as GenderChannel,
        mainCategory: String(row.main_category),
        subCategory: String(row.sub_category),
        tags: parseJsonSafe<string[]>(row.tags_json as string, []),
        honorBadges: parseJsonSafe<string[]>(row.honor_badges_json as string, []),
        stylelabDomain: (row.stylelab_domain as string | null) ?? null,
        serialStatus: String(row.serial_status) as SerialStatus,
        wordCount: typeof row.word_count === "number" ? row.word_count : null,
        chapterCount: typeof row.chapter_count === "number" ? row.chapter_count : null,
        vipStartChapter: typeof row.vip_start_chapter === "number" ? row.vip_start_chapter : null,
        firstPublishedAt: typeof row.first_published_at === "number" ? row.first_published_at : null,
        introText: String(row.intro_text ?? ""),
        coverUrl: (row.cover_url as string | null) ?? null,
        sourceUrl: (row.source_url as string | null) ?? null,
        latestChapterTitle: (row.latest_chapter_title as string | null) ?? null,
        latestUpdatedAt: (row.latest_updated_at as string | null) ?? null,
        isNonfictionFlag: Number(row.is_nonfiction_flag ?? 0) === 1,
        primaryMetricKey: (row.primary_metric_key as string | null) ?? null,
        primaryMetricValue: typeof row.primary_metric_value === "number" ? row.primary_metric_value : null,
        extraMetrics: parseJsonSafe<ExtraMetricsMap>(row.metrics_json as string, {}),
        isTemporaryManual: Number(row.is_temporary_manual ?? 0) === 1,
        claimStatus: ((row.claim_status as ManualClaimStatus | null) ?? "official"),
        isStarred: Number(row.is_starred ?? 0) === 1,
        watchNote: (row.watch_note as string | null) ?? null,
        watchBaselineSliceId: (row.watch_baseline_slice_id as string | null) ?? null,
    });

    const rowToSlice = (row: Record<string, unknown>): BoardSlice => ({
        sliceId: String(row.slice_id),
        runId: String(row.run_id),
        platform: String(row.platform),
        ownerPluginId: String(row.owner_plugin_id),
        ownerGeneration: Number(row.owner_generation ?? 1),
        boardId: String(row.board_id),
        subGenreKey: String(row.sub_genre_key ?? "all"),
        genderChannel: String(row.gender_channel) as GenderChannel,
        sourcePeriodKey: String(row.source_period_key),
        snapshotDate: String(row.snapshot_date),
        timezone: String(row.timezone),
        descriptorVersion: Number(row.descriptor_version ?? 1),
        plannedDepth: typeof row.planned_depth === "number" ? row.planned_depth : null,
        coveredDepth: Number(row.covered_depth ?? 0),
        itemCount: Number(row.item_count ?? 0),
        fieldCompleteness: Number(row.field_completeness ?? 0),
        modeUsed: String(row.mode_used) as AcquisitionMode,
        degradedFrom: row.degraded_from === "direct" ? "direct" : null,
        qualityStatus: row.quality_status === "partial" ? "partial" : "ok",
        coverageKind: (row.coverage_kind === "manual_excerpt" ? "manual_excerpt" : "full_board") as BoardCoverageKind,
        status: String(row.status) as BoardSliceStatus,
        warnings: parseJsonSafe<string[]>(row.warnings_json as string, []),
        observedAt: String(row.observed_at),
        publishedAt: String(row.published_at),
    });

    const rowToRedactedComment = (row: Record<string, unknown>): RedactedComment => ({
        commentIdHash: String(row.comment_id_hash),
        level: String(row.level) as RedactedComment["level"],
        chapterId: (row.chapter_id as string | null) ?? null,
        paraIndex: typeof row.para_index === "number" ? row.para_index : null,
        paraId: (row.para_id as string | null) ?? null,
        paraSha256: (row.para_sha256 as string | null) ?? null,
        contentSha256: (row.content_sha256 as string | null) ?? null,
        sampleBucket: String(row.sample_bucket) as RedactedComment["sampleBucket"],
        bucketRank: Number(row.bucket_rank ?? 1),
        sourceScope: row.source_scope === "platform_featured" ? "platform_featured" : "full_list",
        dedupCertainty: row.dedup_certainty === "approx" ? "approx" : "exact",
        redactionRuleVersion: String(row.redaction_rule_version ?? "radar-redaction-v2"),
        saltGeneration: Number(row.salt_generation ?? 1),
        textRedacted: String(row.text_redacted),
        likeCount: Number(row.like_count ?? 0),
        replyCount: Number(row.reply_count ?? 0),
        isAuthorReply: Number(row.is_author_reply ?? 0) === 1,
        ratingRaw: typeof row.rating_raw === "number" ? row.rating_raw : null,
        ratingScale: typeof row.rating_scale === "number" ? row.rating_scale : null,
        sentimentBucket: (row.sentiment_bucket as SentimentBucket | null) ?? null,
        sentimentSource: row.sentiment_source === "platform_tag" ? "platform_tag" : null,
        readerProgressChapters: typeof row.reader_progress_chapters === "number" ? row.reader_progress_chapters : null,
        sortEntry: (row.sort_entry as string | null) ?? null,
        createdAtBucket: (row.created_at_bucket as string | null) ?? null,
        staleRevision: Number(row.stale_revision ?? 0) === 1,
    });

    const upsertWorkInternal = (conn: Database, work: NormalizedWork, observedAtIso: string): void => {
        const existing = conn.query<Record<string, unknown>, [string]>(
            "SELECT title, former_titles_json, is_starred, watch_note, watch_baseline_slice_id, metrics_json FROM radar_works WHERE work_uid = ?;",
        ).get(work.workUid);

        let formerTitles = parseJsonSafe<FormerTitleRecord[]>(
            existing?.former_titles_json as string | undefined,
            work.formerTitles ? [...work.formerTitles] : [],
        );
        if (existing !== null && typeof existing.title === "string" && existing.title !== work.title && existing.title.trim() !== "") {
            const oldTitle = existing.title;
            if (!formerTitles.some((item) => item.title === oldTitle)) {
                formerTitles = [...formerTitles, {title: oldTitle, observedAt: observedAtIso}].slice(-20);
            }
        }

        // 空作者署名严禁合并到同一个非空 platformAuthorId（radar.data-layer 输入与前置条件 3、radar.corpus 输出 7）
        const cleanAuthorRaw = work.authorRaw.trim();
        const cleanAuthorNorm = cleanAuthorRaw === "" ? "" : work.authorNorm.trim();
        const platformAuthorId = cleanAuthorRaw === ""
            ? null
            : ((work.platformAuthorId?.trim() || "") !== "" ? work.platformAuthorId!.trim() : null);

        const prevMetrics = parseJsonSafe<ExtraMetricsMap>(existing?.metrics_json as string | undefined, {});
        const mergedMetrics: ExtraMetricsMap = {...prevMetrics, ...work.extraMetrics};

        const genesis = work.stylelabDomain !== null
            ? null
            : mapPlatformCategoryToGenesis({
                  platform: work.platform,
                  mainCategory: work.mainCategory,
                  subCategory: work.subCategory,
                  tags: work.tags,
                  genderChannel: work.genderChannel,
              });
        const resolvedDomain = work.stylelabDomain ?? genesis?.stylelabDomain ?? null;

        const isTemporary = work.isTemporaryManual === true || work.platformWorkId.startsWith("manual_");
        const claimStatus: ManualClaimStatus = work.claimStatus ?? (isTemporary ? "pending-claim" : "official");

        conn.query(`
            INSERT INTO radar_works (
                work_uid, platform, platform_work_id, canonical_work_id, canonical_link_basis,
                title, former_titles_json, author_raw, author_norm, platform_author_id,
                author_tier, author_work_count, author_work_count_basis,
                gender_channel, main_category, sub_category, tags_json, honor_badges_json, stylelab_domain,
                serial_status, word_count, chapter_count, vip_start_chapter, first_published_at,
                intro_text, cover_url, source_url, latest_chapter_title, latest_updated_at,
                is_nonfiction_flag, primary_metric_key, primary_metric_value, metrics_json,
                is_temporary_manual, claim_status,
                is_starred, watch_note, watch_baseline_slice_id,
                rights_scope, allow_open_release, first_seen_at, last_seen_at
            ) VALUES (
                ?, ?, ?, ?, ?,
                ?, ?, ?, ?, ?,
                ?, ?, ?,
                ?, ?, ?, ?, ?, ?,
                ?, ?, ?, ?, ?,
                ?, ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?,
                ?, ?, ?,
                'private_local_research', 0, ?, ?
            )
            ON CONFLICT(work_uid) DO UPDATE SET
                title = excluded.title,
                former_titles_json = excluded.former_titles_json,
                author_raw = CASE WHEN excluded.author_raw != '' THEN excluded.author_raw ELSE radar_works.author_raw END,
                author_norm = CASE WHEN excluded.author_norm != '' THEN excluded.author_norm ELSE radar_works.author_norm END,
                platform_author_id = COALESCE(excluded.platform_author_id, radar_works.platform_author_id),
                author_tier = COALESCE(excluded.author_tier, radar_works.author_tier),
                author_work_count = COALESCE(excluded.author_work_count, radar_works.author_work_count),
                author_work_count_basis = COALESCE(excluded.author_work_count_basis, radar_works.author_work_count_basis),
                gender_channel = CASE WHEN excluded.gender_channel != 'mixed' THEN excluded.gender_channel ELSE radar_works.gender_channel END,
                main_category = CASE WHEN excluded.main_category != '' THEN excluded.main_category ELSE radar_works.main_category END,
                sub_category = CASE WHEN excluded.sub_category != '' THEN excluded.sub_category ELSE radar_works.sub_category END,
                tags_json = CASE WHEN excluded.tags_json != '[]' THEN excluded.tags_json ELSE radar_works.tags_json END,
                honor_badges_json = CASE WHEN excluded.honor_badges_json != '[]' THEN excluded.honor_badges_json ELSE radar_works.honor_badges_json END,
                stylelab_domain = COALESCE(excluded.stylelab_domain, radar_works.stylelab_domain),
                serial_status = CASE WHEN excluded.serial_status != 'unknown' THEN excluded.serial_status ELSE radar_works.serial_status END,
                word_count = COALESCE(excluded.word_count, radar_works.word_count),
                chapter_count = COALESCE(excluded.chapter_count, radar_works.chapter_count),
                vip_start_chapter = COALESCE(excluded.vip_start_chapter, radar_works.vip_start_chapter),
                first_published_at = COALESCE(excluded.first_published_at, radar_works.first_published_at),
                intro_text = CASE WHEN excluded.intro_text != '' THEN excluded.intro_text ELSE radar_works.intro_text END,
                cover_url = COALESCE(excluded.cover_url, radar_works.cover_url),
                source_url = COALESCE(excluded.source_url, radar_works.source_url),
                latest_chapter_title = COALESCE(excluded.latest_chapter_title, radar_works.latest_chapter_title),
                latest_updated_at = COALESCE(excluded.latest_updated_at, radar_works.latest_updated_at),
                is_nonfiction_flag = excluded.is_nonfiction_flag,
                primary_metric_key = COALESCE(excluded.primary_metric_key, radar_works.primary_metric_key),
                primary_metric_value = COALESCE(excluded.primary_metric_value, radar_works.primary_metric_value),
                metrics_json = excluded.metrics_json,
                last_seen_at = excluded.last_seen_at;
        `).run(
            work.workUid,
            work.platform,
            work.platformWorkId,
            work.canonicalWorkId,
            work.canonicalLinkBasis ?? "self",
            work.title,
            JSON.stringify(formerTitles),
            cleanAuthorRaw,
            cleanAuthorNorm,
            platformAuthorId,
            work.authorTier ?? null,
            work.authorWorkCount ?? null,
            work.authorWorkCountBasis ?? null,
            work.genderChannel,
            work.mainCategory,
            work.subCategory,
            JSON.stringify(work.tags),
            JSON.stringify(work.honorBadges ?? []),
            resolvedDomain,
            work.serialStatus,
            work.wordCount,
            work.chapterCount,
            work.vipStartChapter ?? null,
            work.firstPublishedAt ?? null,
            work.introText,
            work.coverUrl,
            work.sourceUrl,
            work.latestChapterTitle,
            work.latestUpdatedAt,
            work.isNonfictionFlag === true ? 1 : 0,
            work.primaryMetricKey ?? null,
            work.primaryMetricValue ?? null,
            encodeMetricsBounded(mergedMetrics),
            isTemporary ? 1 : 0,
            claimStatus,
            work.isStarred === true ? 1 : 0,
            work.watchNote ?? null,
            work.watchBaselineSliceId ?? null,
            observedAtIso,
            observedAtIso,
        );

        // Mode A/B 正式书目写入时：仅当同平台存在 (normTitle, authorNorm) 均非空且唯一无歧义的 manual_* 记录时才自动归并（radar.data-layer 输出 3）
        if (!isTemporary && cleanAuthorNorm !== "" && work.title.trim() !== "") {
            const normTitle = normalizeWorkTitleKey(work.title);
            const officialSameName = conn.query<{readonly work_uid: string}, [string, string]>(
                "SELECT work_uid FROM radar_works WHERE platform = ? AND is_temporary_manual = 0 AND author_norm = ?;",
            ).all(work.platform, cleanAuthorNorm);
            const matchingOfficials = officialSameName.filter((row) => {
                const full = conn.query<{readonly title: string}, [string]>("SELECT title FROM radar_works WHERE work_uid = ?;").get(row.work_uid);
                return full !== null && normalizeWorkTitleKey(full.title) === normTitle;
            });

            if (matchingOfficials.length === 1 && matchingOfficials[0]!.work_uid === work.workUid) {
                const tempCandidates = conn.query<Record<string, unknown>, [string, string]>(
                    "SELECT * FROM radar_works WHERE platform = ? AND is_temporary_manual = 1 AND author_norm = ?;",
                ).all(work.platform, cleanAuthorNorm).filter((r) => normalizeWorkTitleKey(String(r.title)) === normTitle);

                if (tempCandidates.length === 1) {
                    const tempRow = tempCandidates[0]!;
                    const manualUid = String(tempRow.work_uid);
                    conn.query(`
                        INSERT INTO radar_work_merges (merge_id, platform, manual_work_uid, target_work_uid, merged_at, snapshot_json)
                        VALUES (?, ?, ?, ?, ?, ?);
                    `).run(`merge_${randomUUID().slice(0, 12)}`, work.platform, manualUid, work.workUid, observedAtIso, JSON.stringify(tempRow));

                    conn.query("UPDATE radar_slice_entries SET work_uid = ? WHERE work_uid = ?;").run(work.workUid, manualUid);
                    conn.query("UPDATE radar_study_notes SET work_uid = ? WHERE work_uid = ?;").run(work.workUid, manualUid);
                    if (Number(tempRow.is_starred ?? 0) === 1) {
                        conn.query(`
                            UPDATE radar_works
                            SET is_starred = 1,
                                watch_note = COALESCE(radar_works.watch_note, ?),
                                watch_baseline_slice_id = COALESCE(radar_works.watch_baseline_slice_id, ?)
                            WHERE work_uid = ?;
                        `).run((tempRow.watch_note as string | null) ?? null, (tempRow.watch_baseline_slice_id as string | null) ?? null, work.workUid);
                    }
                    conn.query("DELETE FROM radar_works WHERE work_uid = ?;").run(manualUid);
                }
            }
        }
    };

    const readPlatformRecordInternal = (conn: Database, platform: PlatformId) => {
        const pRow = conn.query<Record<string, unknown>, [string]>(
            "SELECT * FROM radar_platforms WHERE platform = ?;",
        ).get(platform);
        if (pRow === null) return null;
        const bRows = conn.query<Record<string, unknown>, [string]>(
            "SELECT * FROM radar_boards WHERE platform = ? ORDER BY board_id ASC;",
        ).all(platform);

        const boards: RadarBoardDescriptor[] = bRows.map((b) =>
            parseJsonSafe<RadarBoardDescriptor>(b.descriptor_json as string, {
                boardId: String(b.board_id),
                platform: String(b.platform),
                displayName: String(b.label),
                endpointKind: (String(b.endpoint_kind || "api") as RadarBoardDescriptor["endpointKind"]),
                boardKind: (String(b.board_kind || "rank") as RadarBoardDescriptor["boardKind"]),
                genderChannel: String(b.gender_channel) as GenderChannel,
                primaryMetricKey: (b.primary_metric_key as string | null) ?? null,
                requiredFields: ["title"],
                periodKind: (String(b.period_kind || "daily_rolling") as RadarBoardDescriptor["periodKind"]),
                minExpectedItems: Number(b.min_expected_items ?? 1),
                perGenreCap: typeof b.per_genre_cap === "number" ? b.per_genre_cap : null,
                preferredMode: b.preferred_mode === "cdp" ? "cdp" : "direct",
                descriptorVersion: Number(b.descriptor_version ?? 1),
            }),
        );

        const declaration: RadarSourceDeclaration = {
            platform: String(pRow.platform),
            displayName: String(pRow.display_name),
            ...(typeof pRow.homepage_url === "string" ? {homepageUrl: pRow.homepage_url} : {}),
            primaryHeatMetric: (pRow.primary_heat_metric as string | null) ?? null,
            metrics: parseJsonSafe<MetricDescriptor[]>(pRow.metrics_json as string, []),
            boards,
            capabilities: parseJsonSafe<PlatformCapabilities>(pRow.capabilities_json as string, {
                boards: "full",
                newBookLibrary: "unsupported",
                bookDetail: "unsupported",
                toc: "unsupported",
                freeChapterContent: "unsupported",
                vipChapterContent: "unsupported",
                bookReviews: "unsupported",
                chapterComments: "unsupported",
                paragraphComments: "unsupported",
            }),
        };

        const literalSnapshot = parseJsonSafe<StoredLiteralSnapshot>(
            pRow.literal_snapshot_json as string,
            buildDeclarationLiteralSnapshot(declaration),
        );

        return {
            declaration,
            ownerPluginId: String(pRow.owner_plugin_id ?? "nbook.radar"),
            ownerGeneration: Number(pRow.owner_generation ?? 1),
            literalSnapshot,
            active: Number(pRow.is_active ?? 0) === 1,
        };
    };

    const readSliceEntriesInternal = (conn: Database, sliceIds: readonly string[]): NormalizedRankEntry[] => {
        if (sliceIds.length === 0) return [];
        const placeholders = sliceIds.map(() => "?").join(", ");
        const rows = conn.query<Record<string, unknown>, string[]>(`
            SELECT
                e.slice_id AS e_slice_id,
                e.board_id AS e_board_id,
                e.sub_genre_key AS e_sub_genre_key,
                e.rank_pos AS e_rank_pos,
                e.primary_metric_key AS e_primary_metric_key,
                e.primary_metric_value AS e_primary_metric_value,
                e.metric_raw_text AS e_metric_raw_text,
                e.metrics_json AS e_metrics_json,
                e.title_snap,
                e.author_raw_snap,
                e.author_norm_snap,
                e.gender_channel_snap,
                e.main_category_snap,
                e.sub_category_snap,
                e.tags_json_snap,
                e.serial_status_snap,
                e.word_count_snap,
                s.observed_at AS s_observed_at,
                s.source_period_key AS s_source_period_key,
                s.covered_depth AS s_covered_depth,
                w.*
            FROM radar_slice_entries e
            JOIN radar_board_slices s ON s.slice_id = e.slice_id
            JOIN radar_works w ON w.work_uid = e.work_uid
            WHERE e.slice_id IN (${placeholders})
            ORDER BY e.board_id ASC, e.sub_genre_key ASC, e.rank_pos ASC;
        `).all(...sliceIds);

        return rows.map((row) => {
            const latestWork = rowToWork(row);
            // 历史榜单回放与历史题材统计一律读取切片冻结快照，绝不用今日最新主表倒填历史书名/分类/字数（radar.data-layer 输出 14）。
            const frozenWork: NormalizedWork = {
                ...latestWork,
                title: String(row.title_snap ?? latestWork.title),
                authorRaw: String(row.author_raw_snap ?? latestWork.authorRaw),
                authorNorm: String(row.author_norm_snap ?? latestWork.authorNorm),
                genderChannel: (String(row.gender_channel_snap ?? latestWork.genderChannel) as GenderChannel),
                mainCategory: String(row.main_category_snap ?? latestWork.mainCategory),
                subCategory: String(row.sub_category_snap ?? latestWork.subCategory),
                tags: parseJsonSafe<string[]>(row.tags_json_snap as string, [...latestWork.tags]),
                serialStatus: (String(row.serial_status_snap ?? latestWork.serialStatus) as SerialStatus),
                wordCount: typeof row.word_count_snap === "number" ? row.word_count_snap : null,
                primaryMetricKey: (row.e_primary_metric_key as string | null) ?? null,
                primaryMetricValue: typeof row.e_primary_metric_value === "number" ? row.e_primary_metric_value : null,
                extraMetrics: parseJsonSafe<ExtraMetricsMap>(row.e_metrics_json as string, {}),
            };
            return {
                sliceId: String(row.e_slice_id),
                work: frozenWork,
                boardId: String(row.e_board_id),
                subGenreKey: String(row.e_sub_genre_key),
                rankPos: Number(row.e_rank_pos),
                primaryMetricKey: (row.e_primary_metric_key as string | null) ?? null,
                primaryMetricValue: typeof row.e_primary_metric_value === "number" ? row.e_primary_metric_value : null,
                metricRawText: (row.e_metric_raw_text as string | null) ?? null,
                extraMetrics: frozenWork.extraMetrics,
                observedAt: String(row.s_observed_at),
                sourcePeriodKey: String(row.s_source_period_key),
                coveredDepth: Number(row.s_covered_depth ?? 0),
            };
        });
    };

    const computeWorkCadenceInternal = (conn: Database, workUid: string, upToDate?: string): WorkUpdateCadence => {
        const rows = (upToDate !== undefined
            ? conn.query<{readonly snapshot_date: string; readonly observed_at: string; readonly word_count_snap: number | null}, [string, string]>(`
                  SELECT s.snapshot_date, s.observed_at, MAX(e.word_count_snap) AS word_count_snap
                  FROM radar_slice_entries e
                  JOIN radar_board_slices s ON s.slice_id = e.slice_id
                  WHERE e.work_uid = ? AND s.status = 'active' AND s.snapshot_date <= ?
                  GROUP BY s.snapshot_date
                  ORDER BY s.snapshot_date DESC
                  LIMIT 8;
              `).all(workUid, upToDate)
            : conn.query<{readonly snapshot_date: string; readonly observed_at: string; readonly word_count_snap: number | null}, [string]>(`
                  SELECT s.snapshot_date, s.observed_at, MAX(e.word_count_snap) AS word_count_snap
                  FROM radar_slice_entries e
                  JOIN radar_board_slices s ON s.slice_id = e.slice_id
                  WHERE e.work_uid = ? AND s.status = 'active'
                  GROUP BY s.snapshot_date
                  ORDER BY s.snapshot_date DESC
                  LIMIT 8;
              `).all(workUid)
        ).reverse();

        const validWordPts = rows.filter((r): r is {snapshot_date: string; observed_at: string; word_count_snap: number} =>
            typeof r.word_count_snap === "number" && r.word_count_snap > 0,
        );

        const tocPublished = conn.query<{readonly published_at: string | null}, [string]>(
            "SELECT published_at FROM radar_chapters WHERE work_uid = ? AND published_at IS NOT NULL ORDER BY chapter_index DESC LIMIT 20;",
        ).all(workUid);

        let hoursSinceLastChapter: number | null = null;
        if (tocPublished.length > 0 && tocPublished[0]?.published_at) {
            const parsed = Date.parse(tocPublished[0].published_at);
            if (!Number.isNaN(parsed)) {
                hoursSinceLastChapter = Math.max(0, Math.round(((Date.now() - parsed) / 3_600_000) * 10) / 10);
            }
        }

        if (validWordPts.length < 2) {
            return {
                observedDays7d: rows.length,
                updatedDays7d: 0,
                medianDailyNetWords: null,
                dailyWordsAvg: null,
                maxHiatusDays: null,
                hoursSinceLastChapter,
                suspectedRevision: false,
                cadenceBasis: tocPublished.length >= 2 ? "toc_timestamps" : "insufficient_observations",
            };
        }

        let updatedDays = 0;
        let suspectedRevision = false;
        let maxGapDays = 0;
        const dailyDeltas: number[] = [];

        for (let i = 1; i < validWordPts.length; i += 1) {
            const prev = validWordPts[i - 1]!;
            const curr = validWordPts[i]!;
            const delta = curr.word_count_snap - prev.word_count_snap;
            const d1 = Date.parse(`${prev.snapshot_date}T00:00:00Z`);
            const d2 = Date.parse(`${curr.snapshot_date}T00:00:00Z`);
            const spanDays = !Number.isNaN(d1) && !Number.isNaN(d2) ? Math.max(1, Math.round((d2 - d1) / 86_400_000)) : 1;
            if (delta < 0) {
                suspectedRevision = true;
            } else if (delta > 0) {
                updatedDays += 1;
                if (spanDays === 1) dailyDeltas.push(delta);
            } else if (spanDays > maxGapDays) {
                maxGapDays = spanDays;
            }
        }

        const first = validWordPts[0]!;
        const last = validWordPts[validWordPts.length - 1]!;
        const totalSpanDays = Math.max(
            1,
            Math.round((Date.parse(`${last.snapshot_date}T00:00:00Z`) - Date.parse(`${first.snapshot_date}T00:00:00Z`)) / 86_400_000),
        );
        const netWords = last.word_count_snap - first.word_count_snap;
        const dailyWordsAvg = Math.round((netWords / totalSpanDays) * 10) / 10;

        dailyDeltas.sort((a, b) => a - b);
        const medianDailyNetWords = dailyDeltas.length > 0
            ? Math.round(dailyDeltas[Math.floor((dailyDeltas.length - 1) * 0.5)]!)
            : null;

        return {
            observedDays7d: rows.length,
            updatedDays7d: updatedDays,
            medianDailyNetWords,
            dailyWordsAvg,
            maxHiatusDays: maxGapDays > 0 ? maxGapDays : 0,
            hoursSinceLastChapter,
            suspectedRevision,
            cadenceBasis: tocPublished.length >= 2 ? "toc_timestamps" : "interval_endpoints_only",
        };
    };

    const readBookReviewSummaryInternal = (conn: Database, workUid: string): BookReviewSummary => {
        const rows = conn.query<Record<string, unknown>, [string]>(
            "SELECT * FROM radar_comments WHERE work_uid = ? AND level = 'book_review' ORDER BY like_count DESC, reply_count DESC, comment_id_hash ASC;",
        ).all(workUid);
        const chRows = conn.query<Record<string, unknown>, [string]>(
            "SELECT * FROM radar_comments WHERE work_uid = ? AND level = 'chapter' ORDER BY like_count DESC, reply_count DESC, comment_id_hash ASC LIMIT 8;",
        ).all(workUid);

        const reviews = rows.map(rowToRedactedComment);
        const featuredChapterComments = chRows.map(rowToRedactedComment);

        if (reviews.length === 0) {
            return {
                visibility: "uncollected",
                capturedAt: null,
                ratingScale: null,
                averageRatingRaw: null,
                totalSampled: 0,
                sentimentSource: null,
                positiveCount: null,
                neutralCount: null,
                negativeCount: null,
                negativeReviewProgressBuckets: [],
                featuredReviews: [],
                featuredChapterComments,
            };
        }

        const capturedAt = String(rows[0]?.captured_at ?? null);
        const scale = reviews.find((r) => r.ratingScale !== null)?.ratingScale ?? null;
        const rated = reviews.filter((r) => r.ratingRaw !== null && (scale === null || r.ratingScale === scale));
        const averageRatingRaw = rated.length > 0
            ? Math.round((rated.reduce((s, r) => s + (r.ratingRaw ?? 0), 0) / rated.length) * 100) / 100
            : null;

        const hasPlatformSentiment = reviews.some((r) => r.sentimentSource === "platform_tag" && r.sentimentBucket !== null);
        const positiveCount = hasPlatformSentiment ? reviews.filter((r) => r.sentimentSource === "platform_tag" && r.sentimentBucket === "positive").length : null;
        const neutralCount = hasPlatformSentiment ? reviews.filter((r) => r.sentimentSource === "platform_tag" && (r.sentimentBucket === "neutral" || r.sentimentBucket === "mixed")).length : null;
        const negativeCount = hasPlatformSentiment ? reviews.filter((r) => r.sentimentSource === "platform_tag" && r.sentimentBucket === "negative").length : null;

        const bucketDefs = [
            {label: "1-3章", minChapter: 1, maxChapter: 3},
            {label: "4-10章", minChapter: 4, maxChapter: 10},
            {label: "11-30章", minChapter: 11, maxChapter: 30},
            {label: "31-100章", minChapter: 31, maxChapter: 100},
            {label: "100章以上", minChapter: 101, maxChapter: null},
        ] as const;

        const negativeReviewProgressBuckets: ReviewProgressBucket[] = bucketDefs.map((b) => {
            const inRange = reviews.filter((r) => {
                if (r.readerProgressChapters === null || r.readerProgressChapters < b.minChapter) return false;
                return b.maxChapter === null || r.readerProgressChapters <= b.maxChapter;
            });
            const negInRange = inRange.filter((r) => r.sentimentSource === "platform_tag" && r.sentimentBucket === "negative");
            return {
                label: b.label,
                minChapter: b.minChapter,
                maxChapter: b.maxChapter,
                negativeCount: negInRange.length,
                totalCount: inRange.length,
            };
        });

        return {
            visibility: "complete",
            capturedAt,
            ratingScale: scale,
            averageRatingRaw,
            totalSampled: reviews.length,
            sentimentSource: hasPlatformSentiment ? "platform_tag" : null,
            positiveCount,
            neutralCount,
            negativeCount,
            negativeReviewProgressBuckets,
            featuredReviews: reviews.slice(0, 12),
            featuredChapterComments,
        };
    };

    const getProtectedSliceIdsInternal = (conn: Database): Set<string> => {
        const protectedSet = new Set<string>();
        const watchRows = conn.query<{readonly watch_baseline_slice_id: string | null}, []>(
            "SELECT watch_baseline_slice_id FROM radar_works WHERE is_starred = 1 AND watch_baseline_slice_id IS NOT NULL;",
        ).all();
        for (const r of watchRows) {
            if (r.watch_baseline_slice_id) protectedSet.add(r.watch_baseline_slice_id);
        }
        const noteRows = conn.query<{readonly locked_slice_ids_json: string}, []>(
            "SELECT locked_slice_ids_json FROM radar_study_notes;",
        ).all();
        for (const n of noteRows) {
            for (const sid of parseJsonSafe<string[]>(n.locked_slice_ids_json, [])) {
                protectedSet.add(sid);
            }
        }
        return protectedSet;
    };

    // 清理预览与实际删除共用这两组条件，两边的数字才对得上。
    const expiredChapterWhere = `work_uid IN (SELECT work_uid FROM radar_works WHERE is_starred = 0) AND captured_at < ?`;
    /** 过期且删完旧切片后不再被任何切片引用、也没有用户手记的作品。 */
    const expiredWorkPredicate = (cutoffDate: string, protectedSlices: ReadonlySet<string>) => ({
        where: `is_starred = 0
            AND last_seen_at < ?
            AND watch_note IS NULL
            AND NOT EXISTS (SELECT 1 FROM radar_study_notes n WHERE n.work_uid = radar_works.work_uid)
            AND NOT EXISTS (
                SELECT 1 FROM radar_slice_entries e
                JOIN radar_board_slices s ON s.slice_id = e.slice_id
                WHERE e.work_uid = radar_works.work_uid
                  AND (s.snapshot_date >= ? OR s.slice_id IN (SELECT value FROM json_each(?)))
            )`,
        params: [`${cutoffDate}T00:00:00.000Z`, cutoffDate, JSON.stringify([...protectedSlices])] as [string, string, string],
    });

    const store: RadarSqliteStore = {
        dbPath,
        lockPath,

        isInitialized(): boolean {
            return existsSync(dbPath);
        },

        acquireWriteSession(): {release(): void} {
            const lease = acquireWriteLease();
            return {release: lease.release};
        },

        recoverInterruptedRunsIfUnlocked(): boolean {
            if (closed || strictReadOnly || !existsSync(dbPath)) return false;
            const ro = ensureReadDb();
            if (ro === null) return false;
            const hasRunning = ro.query<{readonly hit: number}, []>(
                "SELECT 1 AS hit FROM radar_runs WHERE status = 'running' LIMIT 1;",
            ).get();
            if (hasRunning === null) {
                crashRecovered = true;
                return false;
            }
            try {
                return withWriteDb((conn) => {
                    const res = conn.query(
                        "UPDATE radar_runs SET status = 'interrupted', finished_at = COALESCE(finished_at, ?) WHERE status = 'running';",
                    ).run(new Date().toISOString());
                    return res.changes > 0;
                });
            } catch (err) {
                if (err instanceof RadarError && err.code === "database-locked") {
                    return false;
                }
                throw err;
            }
        },

        getSaltGeneration(): number {
            const conn = ensureReadDb();
            if (conn === null) return 1;
            const row = conn.query<{readonly meta_value: string}, []>(
                "SELECT meta_value FROM radar_meta WHERE meta_key = 'salt_generation';",
            ).get();
            const parsed = Number(row?.meta_value ?? 1);
            return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
        },

        incrementSaltGeneration(): number {
            return withWriteDb((conn) => {
                const next = this.getSaltGeneration() + 1;
                conn.query(
                    "INSERT INTO radar_meta (meta_key, meta_value, updated_at) VALUES ('salt_generation', ?, ?) ON CONFLICT(meta_key) DO UPDATE SET meta_value = excluded.meta_value, updated_at = excluded.updated_at;",
                ).run(String(next), new Date().toISOString());
                return next;
            });
        },

        assertSufficientDiskSpace,

        measureStorageBreakdown(): StorageBreakdown {
            const sqliteTotalBytes =
                computeFileBytesIfPresent(dbPath) +
                computeFileBytesIfPresent(`${dbPath}-wal`) +
                computeFileBytesIfPresent(`${dbPath}-shm`);
            const exportsBytes = computeDirectoryBytes(join(options.radarDir, "exports"));
            const chromeProfileBytes = computeDirectoryBytes(join(options.radarDir, "chrome-profile"));
            const fontsBytes = computeDirectoryBytes(join(options.radarDir, "fonts"));
            const availableDiskBytes = probeDisk();

            let slicesEstimatedBytes = 0;
            let chaptersEstimatedBytes = 0;
            let commentsEstimatedBytes = 0;
            const conn = ensureReadDb();
            if (conn !== null) {
                const sliceBytesRow = conn.query<{readonly b: number | null}, []>(
                    "SELECT SUM(LENGTH(COALESCE(metrics_json, '')) + LENGTH(title_snap) + 128) AS b FROM radar_slice_entries;",
                ).get();
                const chBytesRow = conn.query<{readonly b: number | null}, []>(
                    "SELECT SUM(LENGTH(COALESCE(body_text, '')) + LENGTH(COALESCE(author_ps_text, '')) + 256) AS b FROM radar_chapters;",
                ).get();
                const cmBytesRow = conn.query<{readonly b: number | null}, []>(
                    "SELECT SUM(LENGTH(text_redacted) + 160) AS b FROM radar_comments;",
                ).get();
                slicesEstimatedBytes = Number(sliceBytesRow?.b ?? 0);
                chaptersEstimatedBytes = Number(chBytesRow?.b ?? 0);
                commentsEstimatedBytes = Number(cmBytesRow?.b ?? 0);
            }

            return {
                sqliteTotalBytes,
                slicesEstimatedBytes,
                chaptersEstimatedBytes,
                commentsEstimatedBytes,
                exportsBytes,
                chromeProfileBytes,
                fontsBytes,
                availableDiskBytes,
                belowSafeDiskFloor: availableDiskBytes !== null && availableDiskBytes < safeDiskFloor,
            };
        },

        previewCleanup(cutoffDate: string): CleanupPreviewResponse {
            const conn = ensureReadDb();
            if (conn === null) {
                return {
                    cutoffDate,
                    deletableSliceCount: 0,
                    deletableWorkCount: 0,
                    deletableChapterCount: 0,
                    protectedStarredWorkCount: 0,
                    protectedLockedSliceIds: [],
                    affectedSliceIds: [],
                    estimatedReclaimBytes: 0,
                    preservesExports: true,
                    preservesChromeProfile: true,
                    preservesSaltKey: true,
                };
            }

            const protectedSlices = getProtectedSliceIdsInternal(conn);
            const candidateSlices = conn.query<{readonly slice_id: string}, [string]>(
                "SELECT slice_id FROM radar_board_slices WHERE snapshot_date < ?;",
            ).all(cutoffDate);
            const affectedSliceIds = candidateSlices
                .map((r) => r.slice_id)
                .filter((sid) => !protectedSlices.has(sid));

            const starredCountRow = conn.query<{readonly cnt: number}, []>(
                "SELECT COUNT(*) AS cnt FROM radar_works WHERE is_starred = 1;",
            ).get();

            const expiredChapters = conn.query<{readonly cnt: number; readonly bytes: number | null}, [string]>(`
                SELECT COUNT(*) AS cnt, SUM(LENGTH(COALESCE(body_text, '')) + LENGTH(COALESCE(author_ps_text, ''))) AS bytes
                FROM radar_chapters WHERE ${expiredChapterWhere};
            `).get(`${cutoffDate}T00:00:00.000Z`);

            const expiredWorks = expiredWorkPredicate(cutoffDate, protectedSlices);
            const orphanWorks = conn.query<{readonly cnt: number}, [string, string, string]>(
                `SELECT COUNT(*) AS cnt FROM radar_works WHERE ${expiredWorks.where};`,
            ).get(...expiredWorks.params);

            const sliceEst = affectedSliceIds.length * 4096;
            const chEst = Number(expiredChapters?.bytes ?? 0);

            return {
                cutoffDate,
                deletableSliceCount: affectedSliceIds.length,
                deletableWorkCount: Number(orphanWorks?.cnt ?? 0),
                deletableChapterCount: Number(expiredChapters?.cnt ?? 0),
                protectedStarredWorkCount: Number(starredCountRow?.cnt ?? 0),
                protectedLockedSliceIds: [...protectedSlices].sort(),
                affectedSliceIds,
                estimatedReclaimBytes: sliceEst + chEst,
                preservesExports: true,
                preservesChromeProfile: true,
                preservesSaltKey: true,
            };
        },

        executeCleanup(cutoffDate: string) {
            closeReadDb();
            return withWriteDb((conn) => {
                const preview = this.previewCleanup(cutoffDate);
                let deletedSlices = 0;
                let deletedChapters = 0;
                let deletedWorks = 0;

                conn.transaction(() => {
                    for (const sliceId of preview.affectedSliceIds) {
                        const r = conn.query("DELETE FROM radar_board_slices WHERE slice_id = ?;").run(sliceId);
                        deletedSlices += r.changes;
                    }
                    // radar_comments 只外键到作品：删章节前在同一事务里删掉这些章节的评论正文。
                    conn.query(`
                        DELETE FROM radar_comments
                        WHERE chapter_id IS NOT NULL AND EXISTS (
                            SELECT 1 FROM radar_chapters c
                            WHERE c.work_uid = radar_comments.work_uid AND c.chapter_id = radar_comments.chapter_id
                              AND c.work_uid IN (SELECT work_uid FROM radar_works WHERE is_starred = 0) AND c.captured_at < ?
                        );
                    `).run(`${cutoffDate}T00:00:00.000Z`);
                    const chRes = conn.query(`DELETE FROM radar_chapters WHERE ${expiredChapterWhere};`)
                        .run(`${cutoffDate}T00:00:00.000Z`);
                    deletedChapters = chRes.changes;

                    const expiredWorks = expiredWorkPredicate(cutoffDate, new Set(preview.protectedLockedSliceIds));
                    const wRes = conn.query(`DELETE FROM radar_works WHERE ${expiredWorks.where};`).run(...expiredWorks.params);
                    deletedWorks = wRes.changes;

                    // 同步清理超过 7 天的旧 operationKey 账本
                    const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
                    conn.query("DELETE FROM radar_operations WHERE updated_at < ?;").run(sevenDaysAgo);
                })();

                const beforeFree = conn.query<{readonly freelist_count: number}, []>("PRAGMA freelist_count;").get()?.freelist_count ?? 0;
                conn.exec("PRAGMA incremental_vacuum(256);");
                const afterFree = conn.query<{readonly freelist_count: number}, []>("PRAGMA freelist_count;").get()?.freelist_count ?? 0;

                return {
                    deletedSlices,
                    deletedWorks,
                    deletedChapters,
                    vacuumedPages: Math.max(0, beforeFree - afterFree),
                };
            });
        },

        upsertPlatformDeclaration(declaration, opts = {}): void {
            withWriteDb((conn) => {
                const ownerPluginId = opts.ownerPluginId ?? "nbook.radar";
                const ownerGeneration = Math.max(1, Math.trunc(opts.ownerGeneration ?? 1));
                const active = opts.active !== false;
                const locale = opts.locale ?? "zh-CN";
                const nowIso = new Date().toISOString();

                const existing = conn.query<{readonly owner_plugin_id: string}, [string]>(
                    "SELECT owner_plugin_id FROM radar_platforms WHERE platform = ?;",
                ).get(declaration.platform);

                // 手工导入占下的平台允许之后装上的插件接管（radar.data-layer 输出 1）。
                if (existing !== null && existing.owner_plugin_id !== ownerPluginId && existing.owner_plugin_id !== "nbook.radar.manual") {
                    throw new RadarError(
                        "platform-owner-mismatch",
                        `platform "${declaration.platform}" belongs to plugin "${existing.owner_plugin_id}" and cannot be taken over by "${ownerPluginId}"`,
                    );
                }

                const literalSnapshot = buildDeclarationLiteralSnapshot(declaration, locale);

                conn.transaction(() => {
                    conn.query(`
                        INSERT INTO radar_platforms (
                            platform, owner_plugin_id, owner_generation, display_name, literal_snapshot_json,
                            homepage_url, primary_heat_metric, metrics_json, capabilities_json, is_active, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(platform) DO UPDATE SET
                            owner_plugin_id = excluded.owner_plugin_id,
                            owner_generation = excluded.owner_generation,
                            display_name = excluded.display_name,
                            literal_snapshot_json = excluded.literal_snapshot_json,
                            homepage_url = COALESCE(excluded.homepage_url, radar_platforms.homepage_url),
                            primary_heat_metric = excluded.primary_heat_metric,
                            metrics_json = excluded.metrics_json,
                            capabilities_json = excluded.capabilities_json,
                            is_active = excluded.is_active,
                            updated_at = excluded.updated_at;
                    `).run(
                        declaration.platform,
                        ownerPluginId,
                        ownerGeneration,
                        literalSnapshot.platformDisplayName,
                        JSON.stringify(literalSnapshot),
                        declaration.homepageUrl ?? null,
                        declaration.primaryHeatMetric,
                        JSON.stringify(declaration.metrics),
                        JSON.stringify(declaration.capabilities),
                        active ? 1 : 0,
                        nowIso,
                    );

                    const upsertBoard = conn.query(`
                        INSERT INTO radar_boards (
                            board_id, platform, board_kind, endpoint_kind, gender_channel, label,
                            primary_metric_key, period_kind, min_expected_items, planned_depth,
                            per_genre_cap, preferred_mode, descriptor_version, descriptor_json, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(board_id) DO UPDATE SET
                            board_kind = excluded.board_kind,
                            endpoint_kind = excluded.endpoint_kind,
                            gender_channel = excluded.gender_channel,
                            label = excluded.label,
                            primary_metric_key = excluded.primary_metric_key,
                            period_kind = excluded.period_kind,
                            min_expected_items = excluded.min_expected_items,
                            planned_depth = excluded.planned_depth,
                            per_genre_cap = excluded.per_genre_cap,
                            preferred_mode = excluded.preferred_mode,
                            descriptor_version = excluded.descriptor_version,
                            descriptor_json = excluded.descriptor_json,
                            updated_at = excluded.updated_at;
                    `);

                    for (const b of declaration.boards) {
                        const label = (literalSnapshot.boardLabels[b.boardId] ?? resolveRadarTextLiteral(b.displayName, locale)) || b.boardId;
                        upsertBoard.run(
                            b.boardId,
                            b.platform,
                            b.boardKind,
                            b.endpointKind,
                            b.genderChannel,
                            label,
                            b.primaryMetricKey,
                            b.periodKind,
                            b.minExpectedItems,
                            b.plannedDepth ?? null,
                            b.perGenreCap ?? null,
                            b.preferredMode,
                            b.descriptorVersion,
                            JSON.stringify(b),
                            nowIso,
                        );
                    }
                })();
            });
        },

        setPlatformActive(platform: PlatformId, active: boolean): void {
            const conn = ensureReadDb();
            if (conn === null) return;
            withWriteDb((rw) => {
                rw.query("UPDATE radar_platforms SET is_active = ?, updated_at = ? WHERE platform = ?;").run(
                    active ? 1 : 0,
                    new Date().toISOString(),
                    platform,
                );
            });
        },

        getPlatformRecord(platform: PlatformId) {
            const conn = ensureReadDb();
            if (conn === null) return null;
            return readPlatformRecordInternal(conn, platform);
        },

        getPlatformDeclaration(platform: PlatformId): RadarSourceDeclaration | null {
            return this.getPlatformRecord(platform)?.declaration ?? null;
        },

        listStoredPlatforms(): readonly StoredPlatformSummary[] {
            const conn = ensureReadDb();
            if (conn === null) return [];
            const pRows = conn.query<{readonly platform: string}, []>(
                "SELECT platform FROM radar_platforms ORDER BY is_active DESC, platform ASC;",
            ).all();

            return pRows.flatMap((row) => {
                const loaded = readPlatformRecordInternal(conn, row.platform);
                if (loaded === null) return [];
                const snapMeta = conn.query<{readonly latest: string | null; readonly day_cnt: number}, [string]>(
                    "SELECT MAX(snapshot_date) AS latest, COUNT(DISTINCT snapshot_date) AS day_cnt FROM radar_board_slices WHERE platform = ? AND status = 'active';",
                ).get(row.platform);
                const latestDate = snapMeta?.latest ?? null;
                const latestSlices = latestDate !== null
                    ? conn.query<{readonly slice_id: string}, [string, string]>(
                          "SELECT slice_id FROM radar_board_slices WHERE platform = ? AND snapshot_date = ? AND status = 'active' ORDER BY board_id ASC, sub_genre_key ASC;",
                      ).all(row.platform, latestDate).map((r) => r.slice_id)
                    : [];
                const workMeta = conn.query<{readonly cnt: number}, [string]>(
                    "SELECT COUNT(*) AS cnt FROM radar_works WHERE platform = ?;",
                ).get(row.platform);

                return [{
                    declaration: loaded.declaration,
                    ownerPluginId: loaded.ownerPluginId,
                    ownerGeneration: loaded.ownerGeneration,
                    literalSnapshot: loaded.literalSnapshot,
                    active: loaded.active,
                    latestSnapshotDate: latestDate,
                    latestSliceIds: latestSlices,
                    snapshotDayCount: snapMeta?.day_cnt ?? 0,
                    storedWorkCount: workMeta?.cnt ?? 0,
                }];
            });
        },

        publishBoardSlice(input): BoardSlice {
            assertSufficientDiskSpace();
            return withWriteDb((conn) => {
            const {payload, board, runId, modeUsed} = input;
            if (payload.mixedSourcePeriods === true) {
                throw new RadarError(
                    "schema-drift",
                    `refused to publish board slice for "${board.boardId}": pagination crossed sourcePeriodKey reset boundary`,
                );
            }

            const observedAt = input.observedAt ?? payload.observedAt ?? new Date().toISOString();
            const publishedAt = input.publishedAt ?? new Date().toISOString();
            const timezone = input.timezone ?? payload.timezone ?? "Asia/Shanghai";
            const subGenreKey = payload.subGenreKey ?? "all";
            const coverageKind: BoardCoverageKind = payload.coverageKind ?? "full_board";
            const obsMs = Date.parse(observedAt);
            const snapMidMs = Date.parse(`${payload.snapshotDate}T12:00:00Z`);
            const periodRefTs = Number.isFinite(obsMs) && Number.isFinite(snapMidMs) && Math.abs(obsMs - snapMidMs) <= 36 * 3_600_000
                ? observedAt
                : `${payload.snapshotDate}T12:00:00Z`;
            const sourcePeriodKey = payload.sourcePeriodKey ?? computeSourcePeriodKey(periodRefTs, board.periodKind, board.resetRule);
            const ownerPluginId = input.ownerPluginId ?? "nbook.radar";
            const ownerGeneration = Math.max(1, Math.trunc(input.ownerGeneration ?? 1));
            const qualityStatus = input.qualityStatus ?? "ok";
            const warnings = [...(input.warnings ?? [])];

            // Mode C 相同内容重复导入幂等去重：直接返回已落盘切片，不重复叠加（radar.data-layer 输出 7）
            if (input.contentHash !== undefined && input.contentHash !== null) {
                const dup = conn.query<Record<string, unknown>, [string, string, string, string, string]>(
                    "SELECT * FROM radar_board_slices WHERE platform = ? AND board_id = ? AND snapshot_date = ? AND coverage_kind = ? AND content_hash = ? AND status <> 'superseded' LIMIT 1;",
                ).get(payload.platform, payload.boardId, payload.snapshotDate, coverageKind, input.contentHash);
                if (dup !== null) {
                    return rowToSlice(dup);
                }
            }

            const pRec = readPlatformRecordInternal(conn, payload.platform);
            const metricDescs = pRec?.declaration.metrics ?? [];

            const maxRank = payload.entries.reduce((m, e) => Math.max(m, e.rankPos), 0);
            const coveredDepth = payload.coveredDepth ?? Math.max(payload.entries.length, maxRank);
            const plannedDepth = payload.plannedDepth ?? board.plannedDepth ?? null;
            // 实时采集的残榜或浅榜不顶掉当日既有的榜（radar.data-layer 输出 7、14）：新切片照常落库留痕，
            // 直接记为 superseded，查询仍读原来那份。手工导入是作者的明确动作，总是生效。
            // 完整结果只比请求深度：源站当天榜单少几本书是真实变化，较早的残榜条目再多也不能挡住它。
            const incumbent = coverageKind === "full_board" && modeUsed !== "manual"
                ? conn.query<{readonly quality_status: string; readonly item_count: number; readonly covered_depth: number; readonly planned_depth: number | null}, [string, string, string, string]>(`
                    SELECT quality_status, item_count, covered_depth, planned_depth FROM radar_board_slices
                    WHERE platform = ? AND snapshot_date = ? AND board_id = ? AND sub_genre_key = ? AND status = 'active'
                    ORDER BY item_count DESC LIMIT 1;
                `).get(payload.platform, payload.snapshotDate, payload.boardId, subGenreKey)
                : null;
            const demoted = incumbent !== null && (qualityStatus === "ok"
                ? incumbent.quality_status === "ok"
                    && plannedDepth !== null && incumbent.planned_depth !== null
                    && plannedDepth < incumbent.planned_depth * SHALLOWER_DEPTH_RATIO
                : incumbent.quality_status === "ok"
                    || payload.entries.length < incumbent.item_count
                    || coveredDepth < incumbent.covered_depth);
            if (demoted) {
                warnings.push("kept the earlier fuller slice of the day; this shallower result was not promoted");
            }
            const status: BoardSliceStatus = coverageKind === "manual_excerpt" ? "excerpt_only" : demoted ? "superseded" : "active";
            const sliceId = `sl_${payload.platform}_${payload.snapshotDate.replace(/-/gu, "")}_${randomUUID().slice(0, 10)}`;

            conn.transaction(() => {
                // 仅完整有效切片（`full_board`）替换同日同榜此前 `active` 切片为 `superseded`；`manual_excerpt` 绝不冲掉完整好榜（radar.data-layer 输出 7、14）。
                if (coverageKind === "full_board" && !demoted) {
                    conn.query(`
                        UPDATE radar_board_slices
                        SET status = 'superseded'
                        WHERE platform = ? AND snapshot_date = ? AND board_id = ? AND sub_genre_key = ? AND status = 'active';
                    `).run(payload.platform, payload.snapshotDate, payload.boardId, subGenreKey);
                }

                conn.query(`
                    INSERT INTO radar_board_slices (
                        slice_id, run_id, platform, owner_plugin_id, owner_generation,
                        board_id, sub_genre_key, gender_channel, source_period_key, snapshot_date, timezone,
                        descriptor_version, planned_depth, covered_depth, item_count, field_completeness,
                        mode_used, degraded_from, quality_status, coverage_kind, status, content_hash,
                        warnings_json, observed_at, published_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                `).run(
                    sliceId,
                    runId,
                    payload.platform,
                    ownerPluginId,
                    ownerGeneration,
                    payload.boardId,
                    subGenreKey,
                    board.genderChannel,
                    sourcePeriodKey,
                    payload.snapshotDate,
                    timezone,
                    board.descriptorVersion,
                    plannedDepth,
                    coveredDepth,
                    payload.entries.length,
                    input.fieldCompleteness ?? 1,
                    modeUsed,
                    input.degradedFrom ?? null,
                    qualityStatus,
                    coverageKind,
                    status,
                    input.contentHash ?? null,
                    JSON.stringify(warnings),
                    observedAt,
                    publishedAt,
                );

                const insertEntry = conn.query(`
                    INSERT INTO radar_slice_entries (
                        slice_id, sub_genre_key, rank_pos, work_uid, platform, board_id,
                        primary_metric_key, primary_metric_value, metric_raw_text, metrics_json,
                        title_snap, author_raw_snap, author_norm_snap, gender_channel_snap,
                        main_category_snap, sub_category_snap, tags_json_snap, serial_status_snap, word_count_snap
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                `);

                const recordStageEvent = conn.query(`
                    INSERT OR IGNORE INTO radar_work_events (event_id, work_uid, platform, event_kind, board_id, slice_id, observed_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?);
                `);

                const isNewSource = board.boardKind === "new_rank" || board.boardKind === "library_new" || board.boardKind === "rookie_author_rank";
                const seenSlotKeys = new Set<string>();

                for (const entry of payload.entries) {
                    const entrySubGenre = (entry.subGenreKey || subGenreKey) || "all";
                    const slotKey = `${entrySubGenre}:${String(entry.rankPos)}`;
                    if (seenSlotKeys.has(slotKey)) {
                        throw new RadarError(
                            "schema-drift",
                            `duplicate rank slot (${slotKey}) inside board slice "${payload.boardId}"`,
                        );
                    }
                    seenSlotKeys.add(slotKey);

                    // 严禁把昨日热度倒填进今日 partial 名次切片：此处只写本次条目真实采集到的 metric，再补声明式派生比率。
                    const entryMetrics = materializeDerivedMetrics(
                        metricDescs,
                        {...entry.work.extraMetrics, ...entry.extraMetrics},
                        entry.work.wordCount,
                    );
                    const workToUpsert: NormalizedWork = {
                        ...entry.work,
                        primaryMetricKey: entry.primaryMetricKey,
                        // 当本次为 partial 缺热度时，不将 null 覆盖进主表已有的非空值（由 COALESCE 保护），而本切片条目严格存 null。
                        primaryMetricValue: entry.primaryMetricValue,
                        extraMetrics: entryMetrics,
                    };
                    upsertWorkInternal(conn, workToUpsert, observedAt);

                    // 若该 manual_* 临时条目刚被唯一归并到正式 work_uid，确保切片引用归并后的真实 work_uid
                    const currentWorkRow = conn.query<{readonly work_uid: string}, [string]>(
                        "SELECT work_uid FROM radar_works WHERE work_uid = ?;",
                    ).get(workToUpsert.workUid);
                    const effectiveWorkUid = currentWorkRow !== null
                        ? currentWorkRow.work_uid
                        : (conn.query<{readonly target_work_uid: string}, [string]>(
                              "SELECT target_work_uid FROM radar_work_merges WHERE manual_work_uid = ? ORDER BY merged_at DESC LIMIT 1;",
                          ).get(workToUpsert.workUid)?.target_work_uid ?? workToUpsert.workUid);

                    insertEntry.run(
                        sliceId,
                        entrySubGenre,
                        entry.rankPos,
                        effectiveWorkUid,
                        payload.platform,
                        payload.boardId,
                        entry.primaryMetricKey,
                        entry.primaryMetricValue,
                        entry.metricRawText,
                        encodeMetricsBounded(entryMetrics),
                        entry.work.title,
                        entry.work.authorRaw,
                        entry.work.authorNorm,
                        entry.work.genderChannel,
                        entry.work.mainCategory,
                        entry.work.subCategory,
                        JSON.stringify(entry.work.tags),
                        entry.work.serialStatus,
                        entry.work.wordCount,
                    );

                    const eventKind = isNewSource ? "first_seen_new_board" : "first_seen_main_board";
                    recordStageEvent.run(
                        `ev_${randomUUID().slice(0, 12)}`,
                        effectiveWorkUid,
                        payload.platform,
                        eventKind,
                        payload.boardId,
                        sliceId,
                        observedAt,
                    );
                }
            })();

            const row = conn.query<Record<string, unknown>, [string]>(
                "SELECT * FROM radar_board_slices WHERE slice_id = ?;",
            ).get(sliceId);
            return rowToSlice(row!);
            });
        },

        saveBoardSnapshot(input): BoardSlice {
            const pRec = this.getPlatformRecord(input.payload.platform);
            const fallbackBoard: RadarBoardDescriptor = pRec?.declaration.boards.find((b) => b.boardId === input.payload.boardId) ?? {
                boardId: input.payload.boardId,
                platform: input.payload.platform,
                displayName: input.payload.boardId,
                endpointKind: "api",
                boardKind: "rank",
                genderChannel: "mixed",
                primaryMetricKey: input.payload.entries[0]?.primaryMetricKey ?? null,
                requiredFields: ["title"],
                periodKind: "daily_rolling",
                minExpectedItems: 1,
                preferredMode: input.modeUsed === "cdp" ? "cdp" : "direct",
                descriptorVersion: 1,
            };
            return this.publishBoardSlice({
                payload: input.payload,
                board: fallbackBoard,
                runId: input.runId,
                ownerPluginId: pRec?.ownerPluginId ?? "nbook.radar",
                ownerGeneration: pRec?.ownerGeneration ?? 1,
                modeUsed: input.modeUsed,
                observedAt: input.capturedAt,
                publishedAt: input.capturedAt,
            });
        },

        recordRun(run: RadarRunRecord): void {
            withWriteDb((conn) => {
            conn.transaction(() => {
                // 若批次已在崩溃恢复中被结算为 interrupted，拒绝任何迟到任务覆写（radar.data-layer 状态与转换 1）
                const existing = conn.query<{readonly status: string}, [string]>(
                    "SELECT status FROM radar_runs WHERE run_id = ?;",
                ).get(run.runId);
                if (existing?.status === "interrupted") return;

                conn.query(`
                    INSERT INTO radar_runs (
                        run_id, snapshot_date, planned_at, started_at, finished_at,
                        trigger_kind, status, all_skipped, published_slice_ids_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(run_id) DO UPDATE SET
                        finished_at = excluded.finished_at,
                        status = excluded.status,
                        all_skipped = excluded.all_skipped,
                        published_slice_ids_json = excluded.published_slice_ids_json;
                `).run(
                    run.runId,
                    run.snapshotDate,
                    run.plannedAt ?? null,
                    run.startedAt,
                    run.finishedAt,
                    run.triggerKind,
                    run.status,
                    run.allSkipped === true ? 1 : 0,
                    JSON.stringify(run.publishedSliceIds ?? []),
                );

                const upsertItem = conn.query(`
                    INSERT INTO radar_run_items (
                        run_id, board_id, platform, slice_id, mode_used, degraded_from,
                        status, reason_code, item_count, covered_depth, field_completeness, diagnostic_detail
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(run_id, board_id) DO UPDATE SET
                        slice_id = excluded.slice_id,
                        mode_used = excluded.mode_used,
                        degraded_from = excluded.degraded_from,
                        status = excluded.status,
                        reason_code = excluded.reason_code,
                        item_count = excluded.item_count,
                        covered_depth = excluded.covered_depth,
                        field_completeness = excluded.field_completeness,
                        diagnostic_detail = excluded.diagnostic_detail;
                `);

                for (const item of run.items) {
                    const reason = item.reasonCode ?? item.skipCode ?? null;
                    upsertItem.run(
                        run.runId,
                        item.boardId,
                        item.platform,
                        item.sliceId ?? null,
                        item.modeUsed,
                        item.degradedFrom,
                        item.status,
                        reason,
                        item.itemCount,
                        item.coveredDepth ?? item.itemCount,
                        item.fieldCompleteness,
                        item.diagnosticDetail,
                    );
                }
            })();
            });
        },

        getRun(runId: string): RadarRunRecord | null {
            const conn = ensureReadDb();
            if (conn === null) return null;
            const rRow = conn.query<Record<string, unknown>, [string]>(
                "SELECT * FROM radar_runs WHERE run_id = ?;",
            ).get(runId);
            if (rRow === null) return null;
            const iRows = conn.query<Record<string, unknown>, [string]>(
                "SELECT * FROM radar_run_items WHERE run_id = ? ORDER BY board_id ASC;",
            ).all(runId);

            const items: RadarRunItemRecord[] = iRows.map((i) => {
                const reason = (i.reason_code as ReasonCode | null) ?? null;
                return {
                    boardId: String(i.board_id),
                    platform: String(i.platform),
                    sliceId: (i.slice_id as string | null) ?? null,
                    modeUsed: String(i.mode_used) as AcquisitionMode,
                    degradedFrom: i.degraded_from === "direct" ? "direct" : null,
                    status: String(i.status) as RadarRunItemRecord["status"],
                    reasonCode: reason,
                    skipCode: reason,
                    itemCount: Number(i.item_count ?? 0),
                    coveredDepth: Number(i.covered_depth ?? i.item_count ?? 0),
                    fieldCompleteness: Number(i.field_completeness ?? 0),
                    diagnosticDetail: (i.diagnostic_detail as string | null) ?? null,
                };
            });

            return {
                runId,
                snapshotDate: String(rRow.snapshot_date),
                plannedAt: (rRow.planned_at as string | null) ?? null,
                startedAt: String(rRow.started_at),
                finishedAt: (rRow.finished_at as string | null) ?? null,
                triggerKind: String(rRow.trigger_kind) as RadarRunRecord["triggerKind"],
                status: String(rRow.status) as RadarRunRecord["status"],
                allSkipped: Number(rRow.all_skipped ?? 0) === 1,
                publishedSliceIds: parseJsonSafe<string[]>(rRow.published_slice_ids_json as string, []),
                items,
            };
        },

        getLatestRun(): RadarRunRecord | null {
            const conn = ensureReadDb();
            if (conn === null) return null;
            const rRow = conn.query<{readonly run_id: string}, []>(
                "SELECT run_id FROM radar_runs ORDER BY started_at DESC, rowid DESC LIMIT 1;",
            ).get();
            return rRow !== null ? this.getRun(rRow.run_id) : null;
        },

        getWork(workUid: string): NormalizedWork | null {
            const conn = ensureReadDb();
            if (conn === null) return null;
            const row = conn.query<Record<string, unknown>, [string]>(
                "SELECT * FROM radar_works WHERE work_uid = ?;",
            ).get(workUid);
            return row !== null ? rowToWork(row) : null;
        },

        upsertWork(work: NormalizedWork, capturedAt?: string): void {
            withWriteDb((conn) => {
                upsertWorkInternal(conn, work, capturedAt ?? new Date().toISOString());
            });
        },

        findManualClaimCandidates(platform: PlatformId, title: string, authorNorm: string) {
            const conn = ensureReadDb();
            if (conn === null || authorNorm.trim() === "" || title.trim() === "") {
                return {matchedWorkUid: null, ambiguous: authorNorm.trim() === ""};
            }
            const normTitle = normalizeWorkTitleKey(title);
            const rows = conn.query<{readonly work_uid: string; readonly title: string; readonly author_norm: string}, [string]>(
                "SELECT work_uid, title, author_norm FROM radar_works WHERE platform = ? AND is_temporary_manual = 0;",
            ).all(platform);
            const titleMatches = rows.filter((r) => normalizeWorkTitleKey(r.title) === normTitle);
            if (titleMatches.length === 0) return {matchedWorkUid: null, ambiguous: false};
            const exact = titleMatches.filter((r) => r.author_norm === authorNorm);
            if (exact.length === 1 && titleMatches.length === 1) {
                return {matchedWorkUid: exact[0]!.work_uid, ambiguous: false};
            }
            return {matchedWorkUid: null, ambiguous: true};
        },

        setWorkStarred(input): NormalizedWork {
            return withWriteDb((conn) => {
                const existing = conn.query<Record<string, unknown>, [string]>(
                    "SELECT * FROM radar_works WHERE work_uid = ?;",
                ).get(input.workUid);
                if (existing === null) {
                    throw new RadarError("work-not-found", `work "${input.workUid}" does not exist`);
                }
                const nowIso = new Date().toISOString();
                const wasStarred = Number(existing.is_starred ?? 0) === 1;
                const existingBaseline = (existing.watch_baseline_slice_id as string | null) ?? null;

                if (!input.starred) {
                    // 手写备注保留：移出盯盘池是易误点的开关，清空备注只由用户清空输入框触发。
                    conn.query(`
                        UPDATE radar_works
                        SET is_starred = 0,
                            watch_baseline_slice_id = NULL,
                            starred_at = NULL
                        WHERE work_uid = ?;
                    `).run(input.workUid);
                    return this.getWork(input.workUid)!;
                }

                // 区分未传 watchNote（保持原值）与显式传入 null / 空串（清空备注）
                const resolvedNote = input.watchNote !== undefined
                    ? (input.watchNote === null || input.watchNote.trim() === "" ? null : input.watchNote.trim())
                    : ((existing.watch_note as string | null) ?? null);

                // 已加星时后续编辑备注始终保持原有基线切片不变；首次加星仅在传入的候选切片集中绑定真正包含该书的切片
                let resolvedBaseline: string | null = wasStarred ? existingBaseline : null;
                if (!wasStarred) {
                    const candidateIds = [
                        ...(input.candidateSliceIds ?? []),
                        ...(input.baselineSliceId ? [input.baselineSliceId] : []),
                    ].filter((id, idx, arr) => id !== "" && arr.indexOf(id) === idx);

                    if (candidateIds.length > 0) {
                        const ph = candidateIds.map(() => "?").join(", ");
                        const matched = conn.query<{readonly slice_id: string}, string[]>(`
                            SELECT slice_id
                            FROM radar_slice_entries
                            WHERE work_uid = ? AND slice_id IN (${ph})
                            ORDER BY rank_pos ASC, board_id ASC
                            LIMIT 1;
                        `).get(input.workUid, ...candidateIds);
                        if (matched !== null) {
                            resolvedBaseline = matched.slice_id;
                        } else if (input.candidateSliceIds === undefined && input.baselineSliceId) {
                            resolvedBaseline = input.baselineSliceId;
                        }
                    }
                }

                conn.query(`
                    UPDATE radar_works
                    SET is_starred = 1,
                        watch_note = ?,
                        watch_baseline_slice_id = ?,
                        starred_at = COALESCE(starred_at, ?)
                    WHERE work_uid = ?;
                `).run(
                    resolvedNote,
                    resolvedBaseline,
                    nowIso,
                    input.workUid,
                );
                return this.getWork(input.workUid)!;
            });
        },

        listStarredWorks(platform?: PlatformId): readonly NormalizedWork[] {
            const conn = ensureReadDb();
            if (conn === null) return [];
            const rows = platform !== undefined
                ? conn.query<Record<string, unknown>, [string]>(
                      "SELECT * FROM radar_works WHERE is_starred = 1 AND platform = ? ORDER BY starred_at DESC, work_uid ASC;",
                  ).all(platform)
                : conn.query<Record<string, unknown>, []>(
                      "SELECT * FROM radar_works WHERE is_starred = 1 ORDER BY starred_at DESC, work_uid ASC;",
                  ).all();
            return rows.map(rowToWork);
        },

        listSavedFilters(platform?: PlatformId): readonly SavedFilter[] {
            const conn = ensureReadDb();
            if (conn === null) return [];
            const rows = platform !== undefined
                ? conn.query<Record<string, unknown>, [string]>(
                      "SELECT * FROM radar_saved_filters WHERE platform = ? ORDER BY updated_at DESC;",
                  ).all(platform)
                : conn.query<Record<string, unknown>, []>(
                      "SELECT * FROM radar_saved_filters ORDER BY updated_at DESC;",
                  ).all();
            return rows.map((r) => ({
                filterId: String(r.filter_id),
                name: String(r.name),
                platform: String(r.platform),
                genderChannel: String(r.gender_channel) as GenderChannel,
                boardScope: String(r.board_scope),
                filterRuleVersion: Number(r.filter_rule_version ?? 1),
                criteriaJson: parseJsonSafe<Record<string, unknown>>(r.criteria_json as string, {}),
                lastSeenSliceId: (r.last_seen_slice_id as string | null) ?? null,
                updatedAt: String(r.updated_at),
            }));
        },

        saveFilter(filter): SavedFilter {
            return withWriteDb((conn) => {
                const updatedAt = filter.updatedAt ?? new Date().toISOString();
                conn.query(`
                    INSERT INTO radar_saved_filters (
                        filter_id, name, platform, gender_channel, board_scope,
                        filter_rule_version, criteria_json, last_seen_slice_id, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(filter_id) DO UPDATE SET
                        name = excluded.name,
                        gender_channel = excluded.gender_channel,
                        board_scope = excluded.board_scope,
                        filter_rule_version = excluded.filter_rule_version,
                        criteria_json = excluded.criteria_json,
                        last_seen_slice_id = excluded.last_seen_slice_id,
                        updated_at = excluded.updated_at;
                `).run(
                    filter.filterId,
                    filter.name,
                    filter.platform,
                    filter.genderChannel,
                    filter.boardScope,
                    filter.filterRuleVersion,
                    JSON.stringify(filter.criteriaJson),
                    filter.lastSeenSliceId,
                    updatedAt,
                );
                return {...filter, updatedAt};
            });
        },

        deleteSavedFilter(filterId: string): boolean {
            return withWriteDb((conn) =>
                conn.query("DELETE FROM radar_saved_filters WHERE filter_id = ?;").run(filterId).changes > 0,
            );
        },

        listStudyNotes(studyKey: string, workUid?: string): readonly StudyNoteRecord[] {
            const conn = ensureReadDb();
            if (conn === null) return [];
            const rows = workUid !== undefined
                ? conn.query<Record<string, unknown>, [string, string]>(
                      "SELECT * FROM radar_study_notes WHERE study_key = ? AND work_uid = ? ORDER BY updated_at DESC;",
                  ).all(studyKey, workUid)
                : conn.query<Record<string, unknown>, [string]>(
                      "SELECT * FROM radar_study_notes WHERE study_key = ? ORDER BY updated_at DESC;",
                  ).all(studyKey);
            return rows.map((r) => ({
                noteId: String(r.note_id),
                studyKey: String(r.study_key),
                workUid: (r.work_uid as string | null) ?? null,
                tag: String(r.tag) as StudyNoteRecord["tag"],
                bodyText: String(r.body_text),
                lockedSliceIds: parseJsonSafe<string[]>(r.locked_slice_ids_json as string, []),
                updatedAt: String(r.updated_at),
            }));
        },

        saveStudyNote(note): StudyNoteRecord {
            return withWriteDb((conn) => {
                const updatedAt = note.updatedAt ?? new Date().toISOString();
                conn.query(`
                    INSERT INTO radar_study_notes (note_id, study_key, work_uid, tag, body_text, locked_slice_ids_json, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(note_id) DO UPDATE SET
                        tag = excluded.tag,
                        body_text = excluded.body_text,
                        locked_slice_ids_json = excluded.locked_slice_ids_json,
                        updated_at = excluded.updated_at;
                `).run(
                    note.noteId,
                    note.studyKey,
                    note.workUid,
                    note.tag,
                    note.bodyText.slice(0, 4000),
                    JSON.stringify(note.lockedSliceIds),
                    updatedAt,
                );
                return {...note, bodyText: note.bodyText.slice(0, 4000), updatedAt};
            });
        },

        listAvailableSnapshotDates(platform: PlatformId): readonly string[] {
            const conn = ensureReadDb();
            if (conn === null) return [];
            return conn.query<{readonly snapshot_date: string}, [string]>(
                "SELECT DISTINCT snapshot_date FROM radar_board_slices WHERE platform = ? AND status = 'active' ORDER BY snapshot_date DESC;",
            ).all(platform).map((r) => r.snapshot_date);
        },

        getLatestSnapshotDate(platform: PlatformId): string | null {
            const conn = ensureReadDb();
            if (conn === null) return null;
            const row = conn.query<{readonly latest: string | null}, [string]>(
                "SELECT MAX(snapshot_date) AS latest FROM radar_board_slices WHERE platform = ? AND status = 'active';",
            ).get(platform);
            return row?.latest ?? null;
        },

        getBaselineSnapshotDate(platform: PlatformId, targetDate: string, compareDays: number): string | null {
            const conn = ensureReadDb();
            if (conn === null) return null;
            const targetEpoch = Date.parse(`${targetDate}T00:00:00Z`);
            if (!Number.isNaN(targetEpoch)) {
                const desired = new Date(targetEpoch - Math.max(1, compareDays) * 86_400_000).toISOString().slice(0, 10);
                const exact = conn.query<{readonly snapshot_date: string}, [string, string]>(
                    "SELECT snapshot_date FROM radar_board_slices WHERE platform = ? AND snapshot_date = ? AND status = 'active' LIMIT 1;",
                ).get(platform, desired);
                if (exact !== null) return exact.snapshot_date;

                const olderOrEqual = conn.query<{readonly d: string | null}, [string, string]>(
                    "SELECT MAX(snapshot_date) AS d FROM radar_board_slices WHERE platform = ? AND snapshot_date <= ? AND status = 'active';",
                ).get(platform, desired);
                if (olderOrEqual?.d !== undefined && olderOrEqual.d !== null) return olderOrEqual.d;
            }
            const prevAny = conn.query<{readonly d: string | null}, [string, string]>(
                "SELECT MAX(snapshot_date) AS d FROM radar_board_slices WHERE platform = ? AND snapshot_date < ? AND status = 'active';",
            ).get(platform, targetDate);
            return prevAny?.d ?? null;
        },

        listActiveSlices(queryOpts): readonly BoardSlice[] {
            const conn = ensureReadDb();
            if (conn === null) return [];
            const targetDate = queryOpts.snapshotDate ?? this.getLatestSnapshotDate(queryOpts.platform);
            if (targetDate === null) return [];
            const allowedStatuses = queryOpts.includeExcerpts === true ? ["active", "excerpt_only"] : ["active"];
            const statusPh = allowedStatuses.map(() => "?").join(", ");

            const rows = conn.query<Record<string, unknown>, string[]>(`
                SELECT * FROM radar_board_slices
                WHERE platform = ? AND snapshot_date = ? AND status IN (${statusPh})
                ORDER BY board_id ASC, sub_genre_key ASC, published_at DESC;
            `).all(queryOpts.platform, targetDate, ...allowedStatuses);

            return rows
                .map(rowToSlice)
                .filter((s) => (queryOpts.boardId === undefined || queryOpts.boardId === "__merged__" || s.boardId === queryOpts.boardId))
                .filter((s) => (queryOpts.genderChannel === undefined || queryOpts.genderChannel === "mixed" || s.genderChannel === queryOpts.genderChannel || s.genderChannel === "mixed"));
        },

        getSlicesByIds(sliceIds: readonly string[]) {
            if (sliceIds.length === 0) return {slices: [], missingSliceIds: []};
            const conn = ensureReadDb();
            if (conn === null) return {slices: [], missingSliceIds: [...sliceIds]};
            const ph = sliceIds.map(() => "?").join(", ");
            const rows = conn.query<Record<string, unknown>, string[]>(
                `SELECT * FROM radar_board_slices WHERE slice_id IN (${ph});`,
            ).all(...sliceIds);
            const byId = new Map(rows.map((r) => [String(r.slice_id), rowToSlice(r)]));
            const slices: BoardSlice[] = [];
            const missingSliceIds: string[] = [];
            for (const id of sliceIds) {
                const found = byId.get(id);
                if (found !== undefined) slices.push(found);
                else missingSliceIds.push(id);
            }
            return {slices, missingSliceIds};
        },

        readEntriesForSlices(sliceIds: readonly string[]): readonly NormalizedRankEntry[] {
            const conn = ensureReadDb();
            if (conn === null || sliceIds.length === 0) return [];
            return readSliceEntriesInternal(conn, sliceIds);
        },

        readPlatformSnapshots(platform: PlatformId, snapshotDate: string): readonly NormalizedRankEntry[] {
            const conn = ensureReadDb();
            if (conn === null) return [];
            const sliceIds = conn.query<{readonly slice_id: string}, [string, string]>(
                "SELECT slice_id FROM radar_board_slices WHERE platform = ? AND snapshot_date = ? AND status = 'active' ORDER BY board_id ASC, sub_genre_key ASC;",
            ).all(platform, snapshotDate).map((r) => r.slice_id);
            return readSliceEntriesInternal(conn, sliceIds);
        },

        readSkippedBoardsForDate(platform: PlatformId, snapshotDate: string): readonly SkippedBoardInfo[] {
            const conn = ensureReadDb();
            if (conn === null) return [];
            const latestRunForPlatform = conn.query<{readonly run_id: string}, [string, string]>(`
                SELECT r.run_id
                FROM radar_runs r
                JOIN radar_run_items i ON i.run_id = r.run_id
                WHERE r.snapshot_date = ? AND i.platform = ? AND r.status != 'interrupted'
                ORDER BY r.started_at DESC, r.rowid DESC
                LIMIT 1;
            `).get(snapshotDate, platform);
            if (latestRunForPlatform === null) return [];

            const rows = conn.query<Record<string, unknown>, [string, string]>(`
                SELECT i.board_id, COALESCE(b.label, i.board_id) AS label, i.reason_code, i.diagnostic_detail
                FROM radar_run_items i
                LEFT JOIN radar_boards b ON b.board_id = i.board_id
                WHERE i.run_id = ? AND i.platform = ? AND i.reason_code IS NOT NULL
                ORDER BY i.board_id ASC;
            `).all(latestRunForPlatform.run_id, platform);

            return rows.map((r) => ({
                boardId: String(r.board_id),
                label: String(r.label),
                skipCode: String(r.reason_code) as ReasonCode,
                detail: (r.diagnostic_detail as string | null) ?? null,
            }));
        },

        readHistoryDatesByWork(platform: PlatformId, upToDate: string, windowDays: number = 30): Map<string, Set<string>> {
            const full = this.readWorkObservationHistory(platform, upToDate, windowDays);
            const out = new Map<string, Set<string>>();
            for (const [uid, summary] of full.entries()) {
                out.set(uid, summary.dates);
            }
            return out;
        },

        readWorkObservationHistory(platform: PlatformId, upToDate: string, windowDays: number = 30): Map<string, WorkHistorySummary> {
            const conn = ensureReadDb();
            const out = new Map<string, WorkHistorySummary>();
            if (conn === null) return out;

            const epoch = Date.parse(`${upToDate}T00:00:00Z`);
            const minDate = !Number.isNaN(epoch)
                ? new Date(epoch - Math.max(1, windowDays) * 86_400_000).toISOString().slice(0, 10)
                : "0000-01-01";

            const rows = conn.query<{
                readonly work_uid: string;
                readonly snapshot_date: string;
                readonly observed_at: string;
                readonly word_count_snap: number | null;
            }, [string, string, string]>(`
                SELECT e.work_uid, s.snapshot_date, MIN(s.observed_at) AS observed_at, MAX(e.word_count_snap) AS word_count_snap
                FROM radar_slice_entries e
                JOIN radar_board_slices s ON s.slice_id = e.slice_id
                WHERE s.platform = ? AND s.status = 'active' AND s.snapshot_date >= ? AND s.snapshot_date <= ?
                GROUP BY e.work_uid, s.snapshot_date
                ORDER BY s.snapshot_date ASC;
            `).all(platform, minDate, upToDate);

            const firstSeenRows = conn.query<{readonly work_uid: string; readonly first_obs: string}, [string]>(`
                SELECT e.work_uid, MIN(s.observed_at) AS first_obs
                FROM radar_slice_entries e
                JOIN radar_board_slices s ON s.slice_id = e.slice_id
                WHERE s.platform = ? AND s.status = 'active'
                GROUP BY e.work_uid;
            `).all(platform);
            const firstSeenByWork = new Map(firstSeenRows.map((r) => [r.work_uid, r.first_obs]));

            for (const row of rows) {
                let item = out.get(row.work_uid);
                if (item === undefined) {
                    item = {
                        dates: new Set<string>(),
                        firstSeenAt: firstSeenByWork.get(row.work_uid) ?? row.observed_at,
                        wordCountSeries: [],
                    };
                    out.set(row.work_uid, item);
                }
                item.dates.add(row.snapshot_date);
                if (typeof row.word_count_snap === "number") {
                    (item.wordCountSeries as {date: string; observedAt: string; wordCount: number}[]).push({
                        date: row.snapshot_date,
                        observedAt: row.observed_at,
                        wordCount: row.word_count_snap,
                    });
                }
            }
            return out;
        },

        readLastKnownMetricsBefore(platform: PlatformId, beforeDate: string, workUids: readonly string[], scopeByWork) {
            const out = new Map<string, {readonly date: string; readonly value: number}>();
            const conn = ensureReadDb();
            if (conn === null || workUids.length === 0) return out;
            const ph = workUids.map(() => "?").join(", ");
            const rows = conn.query<{
                readonly work_uid: string;
                readonly board_id: string;
                readonly primary_metric_key: string | null;
                readonly snapshot_date: string;
                readonly primary_metric_value: number;
            }, string[]>(`
                SELECT e.work_uid, e.board_id, e.primary_metric_key, s.snapshot_date, e.primary_metric_value
                FROM radar_slice_entries e
                JOIN radar_board_slices s ON s.slice_id = e.slice_id
                WHERE s.platform = ? AND s.status = 'active' AND s.snapshot_date < ?
                  AND e.primary_metric_value IS NOT NULL AND e.work_uid IN (${ph})
                ORDER BY s.snapshot_date DESC, e.rank_pos ASC;
            `).all(platform, beforeDate, ...workUids);

            for (const r of rows) {
                if (out.has(r.work_uid)) continue;
                const scope = scopeByWork?.get(r.work_uid);
                if (scope !== undefined) {
                    if (scope.boardId !== null && r.board_id !== scope.boardId) continue;
                    if (scope.primaryMetricKey !== null && r.primary_metric_key !== scope.primaryMetricKey) continue;
                }
                out.set(r.work_uid, {date: r.snapshot_date, value: r.primary_metric_value});
            }
            return out;
        },

        readLastAppearancesOnOrBefore(platform: PlatformId, onOrBeforeDate: string, workUids: readonly string[], boardId?: string | null) {
            const out = new Map<string, {
                readonly snapshotDate: string;
                readonly boardId: string;
                readonly rankPos: number;
                readonly primaryMetricKey: string | null;
                readonly primaryMetricValue: number | null;
            }>();
            const conn = ensureReadDb();
            if (conn === null || workUids.length === 0) return out;
            const ph = workUids.map(() => "?").join(", ");
            const singleBoard = boardId !== undefined && boardId !== null && boardId !== "__merged__" ? boardId : null;
            const boardClause = singleBoard !== null ? "AND e.board_id = ?" : "";
            const args = singleBoard !== null
                ? [platform, onOrBeforeDate, singleBoard, ...workUids]
                : [platform, onOrBeforeDate, ...workUids];

            const rows = conn.query<{
                readonly work_uid: string;
                readonly snapshot_date: string;
                readonly board_id: string;
                readonly rank_pos: number;
                readonly primary_metric_key: string | null;
                readonly primary_metric_value: number | null;
            }, string[]>(`
                SELECT e.work_uid, s.snapshot_date, e.board_id, e.rank_pos, e.primary_metric_key, e.primary_metric_value
                FROM radar_slice_entries e
                JOIN radar_board_slices s ON s.slice_id = e.slice_id
                WHERE s.platform = ? AND s.status = 'active' AND s.snapshot_date <= ? ${boardClause}
                  AND e.work_uid IN (${ph})
                ORDER BY s.snapshot_date DESC, e.rank_pos ASC;
            `).all(...args);

            for (const r of rows) {
                if (!out.has(r.work_uid)) {
                    out.set(r.work_uid, {
                        snapshotDate: r.snapshot_date,
                        boardId: r.board_id,
                        rankPos: r.rank_pos,
                        primaryMetricKey: r.primary_metric_key,
                        primaryMetricValue: typeof r.primary_metric_value === "number" ? r.primary_metric_value : null,
                    });
                }
            }
            return out;
        },

        listBoardLatestSliceSummaries(platform: PlatformId) {
            const conn = ensureReadDb();
            if (conn === null) return [];
            const rows = conn.query<{
                readonly board_id: string;
                readonly snapshot_date: string;
                readonly observed_at: string;
                readonly mode_used: string;
            }, [string]>(`
                SELECT board_id, snapshot_date, observed_at, mode_used
                FROM radar_board_slices
                WHERE platform = ? AND status = 'active'
                ORDER BY board_id ASC, snapshot_date DESC, observed_at DESC;
            `).all(platform);

            const byBoard = new Map<string, {
                readonly boardId: string;
                readonly latestSnapshotDate: string | null;
                readonly latestObservedAt: string | null;
                readonly latestModeUsed: AcquisitionMode | null;
            }>();
            for (const r of rows) {
                if (!byBoard.has(r.board_id)) {
                    byBoard.set(r.board_id, {
                        boardId: r.board_id,
                        latestSnapshotDate: r.snapshot_date,
                        latestObservedAt: r.observed_at,
                        latestModeUsed: r.mode_used as AcquisitionMode,
                    });
                }
            }
            return [...byBoard.values()];
        },

        readWorkSparklines(workUids, boardId, upToDate, windowDays, sparkOptions) {
            const out = new Map<string, readonly {readonly date: string; readonly rankPos: number | null; readonly metricValue: number | null}[]>();
            const conn = ensureReadDb();
            if (conn === null || workUids.length === 0) return out;
            const epoch = Date.parse(`${upToDate}T00:00:00Z`);
            const minDate = !Number.isNaN(epoch)
                ? new Date(epoch - Math.max(1, windowDays) * 86_400_000).toISOString().slice(0, 10)
                : "0000-01-01";
            const ph = workUids.map(() => "?").join(", ");
            const singleBoard = boardId !== null && boardId !== "__merged__" ? boardId : null;
            const boardClause = singleBoard !== null ? "AND e.board_id = ?" : "";
            const args = singleBoard !== null
                ? [minDate, upToDate, singleBoard, ...workUids]
                : [minDate, upToDate, ...workUids];

            const rows = conn.query<{
                readonly work_uid: string;
                readonly board_id: string;
                readonly primary_metric_key: string | null;
                readonly snapshot_date: string;
                readonly rank_pos: number;
                readonly primary_metric_value: number | null;
            }, string[]>(`
                SELECT e.work_uid, e.board_id, e.primary_metric_key, s.snapshot_date, e.rank_pos, e.primary_metric_value
                FROM radar_slice_entries e
                JOIN radar_board_slices s ON s.slice_id = e.slice_id
                WHERE s.status = 'active' AND s.snapshot_date >= ? AND s.snapshot_date <= ? ${boardClause}
                  AND e.work_uid IN (${ph})
                ORDER BY s.snapshot_date ASC, e.rank_pos ASC;
            `).all(...args);

            const perWorkPerDate = new Map<string, Map<string, {rankPos: number; metricValue: number | null}>>();
            for (const r of rows) {
                const scope = sparkOptions?.primaryMetricByWork?.get(r.work_uid);
                if (singleBoard === null && scope !== undefined) {
                    if (scope.boardId !== null && r.board_id !== scope.boardId) continue;
                    if (scope.primaryMetricKey !== null && r.primary_metric_key !== scope.primaryMetricKey) continue;
                }
                let byDate = perWorkPerDate.get(r.work_uid);
                if (byDate === undefined) {
                    byDate = new Map();
                    perWorkPerDate.set(r.work_uid, byDate);
                }
                const val = typeof r.primary_metric_value === "number" ? r.primary_metric_value : null;
                const existing = byDate.get(r.snapshot_date);
                if (existing === undefined) {
                    byDate.set(r.snapshot_date, {rankPos: r.rank_pos, metricValue: val});
                } else {
                    if (r.rank_pos < existing.rankPos) existing.rankPos = r.rank_pos;
                    if (val !== null && (existing.metricValue === null || val > existing.metricValue)) {
                        existing.metricValue = val;
                    }
                }
            }

            for (const [uid, byDate] of perWorkPerDate.entries()) {
                const pts = [...byDate.entries()]
                    .sort((a, b) => a[0].localeCompare(b[0]))
                    .map(([date, pt]) => ({
                        date,
                        rankPos: pt.rankPos,
                        metricValue: pt.metricValue,
                    }));
                out.set(uid, pts);
            }
            return out;
        },

        readWorkTimeline(
            workUid: string,
            rawOptions?: number | {
                readonly days?: number;
                readonly upToDate?: string;
                readonly boardId?: string | null;
                readonly lockedSliceIds?: readonly string[];
                readonly includeReviews?: boolean;
                readonly compareWorkUids?: readonly string[];
            },
        ): WorkTimelineReport {
            const opts = typeof rawOptions === "number" ? {days: rawOptions} : (rawOptions ?? {});
            const days = opts.days ?? 30;
            const conn = ensureReadDb();
            if (conn === null) {
                throw new RadarError("work-not-found", `work "${workUid}" does not exist (database not initialized)`);
            }
            const work = this.getWork(workUid);
            if (work === null) {
                throw new RadarError("work-not-found", `work "${workUid}" does not exist in radar_works`);
            }
            const decl = this.getPlatformDeclaration(work.platform);
            const singleBoard = opts.boardId !== undefined && opts.boardId !== null && opts.boardId !== "__merged__"
                ? opts.boardId
                : null;
            const upToDate = opts.upToDate;
            let minDate: string | null = null;
            if (upToDate !== undefined) {
                const epoch = Date.parse(`${upToDate}T00:00:00Z`);
                if (!Number.isNaN(epoch)) {
                    minDate = new Date(epoch - Math.max(1, days) * 86_400_000).toISOString().slice(0, 10);
                }
            }
            const lockedSliceIds = (opts.lockedSliceIds ?? []).filter((id) => id !== "");

            const mapRowToPoint = (r: Record<string, unknown>, fallbackWordCount: number | null): WorkTimelinePoint => {
                const primaryMetricValue = typeof r.primary_metric_value === "number" ? r.primary_metric_value : null;
                const wordCount = typeof r.word_count_snap === "number" ? r.word_count_snap : fallbackWordCount;
                return {
                    snapshotDate: String(r.snapshot_date),
                    observedAt: String(r.observed_at),
                    sliceId: String(r.slice_id),
                    boardId: String(r.board_id),
                    subGenreKey: String(r.sub_genre_key),
                    rankPos: Number(r.rank_pos),
                    coveredDepth: Number(r.covered_depth ?? 0),
                    missingReason: null,
                    wordCount,
                    primaryMetricKey: (r.primary_metric_key as string | null) ?? null,
                    primaryMetricValue,
                    heatPer10kWords: computeHeatPer10kWords(primaryMetricValue, wordCount),
                    extraMetrics: parseJsonSafe<ExtraMetricsMap>(r.metrics_json as string, {}),
                };
            };

            const queryPointsFor = (targetUid: string, fallbackWordCount: number | null): WorkTimelinePoint[] => {
                const whereParts = ["e.work_uid = ?", "s.status = 'active'"];
                const sqlArgs: Array<string | number> = [targetUid];
                if (minDate !== null) {
                    whereParts.push("s.snapshot_date >= ?");
                    sqlArgs.push(minDate);
                }
                if (upToDate !== undefined) {
                    whereParts.push("s.snapshot_date <= ?");
                    sqlArgs.push(upToDate);
                }
                if (singleBoard !== null) {
                    whereParts.push("e.board_id = ?");
                    sqlArgs.push(singleBoard);
                }
                sqlArgs.push(Math.max(1, days) * 10);

                const rows = conn.query<Record<string, unknown>, Array<string | number>>(`
                    SELECT
                        s.snapshot_date, s.observed_at, s.slice_id, s.covered_depth,
                        e.board_id, e.sub_genre_key, e.rank_pos, e.word_count_snap,
                        e.primary_metric_key, e.primary_metric_value, e.metrics_json
                    FROM radar_slice_entries e
                    JOIN radar_board_slices s ON s.slice_id = e.slice_id
                    WHERE ${whereParts.join(" AND ")}
                    ORDER BY s.snapshot_date DESC, e.board_id ASC
                    LIMIT ?;
                `).all(...sqlArgs);

                let pts = rows.reverse().map((r) => mapRowToPoint(r, fallbackWordCount));

                // 当看板锁定了特定历史/重采前/手动节选 sliceIds 时，末端日期严格取锁定切片记录，防止同日后台重采使曲线末端与表行不一致
                if (lockedSliceIds.length > 0 && upToDate !== undefined) {
                    const ph = lockedSliceIds.map(() => "?").join(", ");
                    const lockedArgs: string[] = [targetUid, ...lockedSliceIds];
                    const lockedBoardClause = singleBoard !== null ? "AND e.board_id = ?" : "";
                    if (singleBoard !== null) lockedArgs.push(singleBoard);

                    const lockedRows = conn.query<Record<string, unknown>, string[]>(`
                        SELECT
                            s.snapshot_date, s.observed_at, s.slice_id, s.covered_depth,
                            e.board_id, e.sub_genre_key, e.rank_pos, e.word_count_snap,
                            e.primary_metric_key, e.primary_metric_value, e.metrics_json
                        FROM radar_slice_entries e
                        JOIN radar_board_slices s ON s.slice_id = e.slice_id
                        WHERE e.work_uid = ? AND s.slice_id IN (${ph}) ${lockedBoardClause}
                        ORDER BY s.snapshot_date ASC, e.board_id ASC;
                    `).all(...lockedArgs);

                    const lockedDates = new Set(lockedRows.map((r) => String(r.snapshot_date)));
                    if (lockedDates.size > 0) {
                        pts = [
                            ...pts.filter((p) => !lockedDates.has(p.snapshotDate)),
                            ...lockedRows.map((r) => mapRowToPoint(r, fallbackWordCount)),
                        ].sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate) || a.boardId.localeCompare(b.boardId));
                    } else {
                        // 锁定切片为当日该榜正式快照而此书未在锁定切片中时，剔除同日后来新切片产生的不一致末端点
                        pts = pts.filter((p) => p.snapshotDate !== upToDate);
                    }
                }

                return pts;
            };

            const points = queryPointsFor(workUid, work.wordCount);
            const cadence = computeWorkCadenceInternal(conn, workUid, upToDate);
            const reviews = opts.includeReviews === true ? readBookReviewSummaryInternal(conn, workUid) : undefined;

            const compareWorks = (opts.compareWorkUids ?? []).slice(0, 3).map((cmpUid) => {
                const cmpWork = this.getWork(cmpUid);
                if (cmpWork === null) {
                    throw new RadarError("work-not-found", `compare work "${cmpUid}" does not exist`);
                }
                if (cmpWork.platform !== work.platform) {
                    throw new RadarError(
                        "compare-incomparable",
                        `cannot plot heterogeneous metrics across platforms ("${work.platform}" vs "${cmpWork.platform}")`,
                    );
                }
                return {
                    workUid: cmpWork.workUid,
                    title: cmpWork.title,
                    points: queryPointsFor(cmpWork.workUid, cmpWork.wordCount),
                };
            });

            return {
                work,
                metrics: decl !== null ? [...decl.metrics] : [],
                points,
                cadence,
                ...(reviews !== undefined ? {reviews} : {}),
                ...(compareWorks.length > 0 ? {compareWorks} : {}),
            };
        },

        saveTocItems(workUid: string, items: readonly ChapterTocItem[], capturedAt?: string): void {
            withWriteDb((conn) => {
            const nowIso = capturedAt ?? new Date().toISOString();
            const defaultScope = JSON.stringify(defaultUsageScopeForTier("public_free"));
            const defaultVis = JSON.stringify(createDefaultObservationVisibility());

            conn.transaction(() => {
                const stmt = conn.query(`
                    INSERT INTO radar_chapters (
                        work_uid, chapter_id, chapter_index, volume_name, chapter_title,
                        is_vip, access_tier, usage_scope_json, published_at,
                        is_author_note_only, visibility_json, captured_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(work_uid, chapter_id) DO UPDATE SET
                        chapter_index = excluded.chapter_index,
                        volume_name = COALESCE(excluded.volume_name, radar_chapters.volume_name),
                        chapter_title = excluded.chapter_title,
                        is_vip = excluded.is_vip,
                        published_at = COALESCE(excluded.published_at, radar_chapters.published_at);
                `);

                let vipStart: number | null = null;
                let earliestMs: number | null = null;

                for (const item of items) {
                    if (item.isVip && (vipStart === null || item.chapterIndex < vipStart)) {
                        vipStart = item.chapterIndex;
                    }
                    if (item.publishedAt) {
                        const t = Date.parse(item.publishedAt);
                        if (!Number.isNaN(t) && (earliestMs === null || t < earliestMs)) {
                            earliestMs = t;
                        }
                    }
                    const tier: AccessTier = item.isVip ? "vip_purchased_cdp" : "public_free";
                    stmt.run(
                        workUid,
                        item.chapterId,
                        item.chapterIndex,
                        item.volumeName,
                        item.chapterTitle,
                        item.isVip ? 1 : 0,
                        tier,
                        tier === "public_free" ? defaultScope : JSON.stringify(defaultUsageScopeForTier(tier)),
                        item.publishedAt,
                        item.isAuthorNoteOnlyHint === true ? 1 : 0,
                        defaultVis,
                        nowIso,
                    );
                }

                conn.query(`
                    UPDATE radar_works
                    SET chapter_count = ?,
                        vip_start_chapter = COALESCE(?, vip_start_chapter),
                        first_published_at = COALESCE(first_published_at, ?)
                    WHERE work_uid = ?;
                `).run(items.length, vipStart, earliestMs, workUid);
            })();
            });
        },

        listWorkToc(workUid: string): readonly DossierChapterTocSummary[] {
            const conn = ensureReadDb();
            if (conn === null) return [];
            const rows = conn.query<Record<string, unknown>, [string]>(
                "SELECT * FROM radar_chapters WHERE work_uid = ? ORDER BY chapter_index ASC, chapter_id ASC;",
            ).all(workUid);
            return rows.map((r) => ({
                chapterId: String(r.chapter_id),
                chapterIndex: Number(r.chapter_index),
                volumeName: (r.volume_name as string | null) ?? null,
                chapterTitle: String(r.chapter_title),
                isVip: Number(r.is_vip ?? 0) === 1,
                publishedAt: (r.published_at as string | null) ?? null,
                charCount: typeof r.char_count === "number" ? r.char_count : null,
                isAuthorNoteOnly: Number(r.is_author_note_only ?? 0) === 1,
                visibility: parseJsonSafe<ChapterObservationVisibility>(
                    r.visibility_json as string,
                    createDefaultObservationVisibility(),
                ),
            }));
        },

        countSampledChaptersByWork(workUids: readonly string[]): Map<string, number> {
            const out = new Map<string, number>();
            const conn = ensureReadDb();
            if (conn === null || workUids.length === 0) return out;
            const ph = workUids.map(() => "?").join(", ");
            const rows = conn.query<{readonly work_uid: string; readonly cnt: number}, string[]>(
                `SELECT work_uid, COUNT(*) AS cnt FROM radar_chapters WHERE body_text IS NOT NULL AND work_uid IN (${ph}) GROUP BY work_uid;`,
            ).all(...workUids);
            for (const r of rows) out.set(r.work_uid, r.cnt);
            return out;
        },

        saveChapterAndComments(input): {readonly reanchoredComments: number; readonly staleComments: number} {
            assertSufficientDiskSpace();
            return withWriteDb((conn) => {
            const {chapter, paragraphStats, chapterComments} = input;
            const nowIso = input.capturedAt ?? new Date().toISOString();

            const accessTier: AccessTier = chapter.accessTier ?? (chapter.isVip ? "vip_purchased_cdp" : "public_free");
            const usageScope: ContentUsageScope = chapter.usageScope ?? defaultUsageScopeForTier(accessTier);
            const authorNoteSeparation: AuthorNoteSeparation = chapter.authorNoteSeparation ?? (chapter.authorPsText !== null ? "native_dom" : "none");

            const baseVisibility = chapter.visibility ?? createDefaultObservationVisibility({
                body: {status: "complete", capturedAt: nowIso, reasonCode: null},
                paraCounts: paragraphStats.length > 0
                    ? {
                          status: paragraphStats[0]!.visibility,
                          capturedAt: nowIso,
                          reasonCode: null,
                          observedParas: paragraphStats.length,
                          totalParas: chapter.paragraphs.length,
                      }
                    : {status: "uncollected", capturedAt: null, reasonCode: null},
                paraDetails: paragraphStats.some((s) => s.topComments.length > 0)
                    ? {status: "complete", capturedAt: nowIso, reasonCode: null}
                    : {status: "uncollected", capturedAt: null, reasonCode: null},
                chapterComments: chapterComments.length > 0
                    ? {status: "complete", capturedAt: nowIso, reasonCode: null}
                    : {status: "uncollected", capturedAt: null, reasonCode: null},
            });

            let reanchoredComments = 0;
            let staleComments = 0;

            conn.transaction(() => {
                const prev = conn.query<{readonly content_sha256: string | null; readonly visibility_json: string}, [string, string]>(
                    "SELECT content_sha256, visibility_json FROM radar_chapters WHERE work_uid = ? AND chapter_id = ?;",
                ).get(chapter.workUid, chapter.chapterId);

                // 重采不得把已经完整的观测降级（radar.corpus）：正文这次没拿全就整章不写；
                // 正文没变时，评论这次没拿全就保留旧的可见性和段评统计。
                const stored = prev === null ? null : parseJsonSafe<ChapterObservationVisibility | null>(prev.visibility_json, null);
                if (stored?.body.status === "complete" && baseVisibility.body.status !== "complete") return;
                const sameContent = prev !== null && prev.content_sha256 === chapter.contentSha256;
                const visibility = sameContent && stored !== null
                    ? keepCompleteVisibility(stored, baseVisibility)
                    : baseVisibility;
                const keepParaStats = sameContent
                    && (paragraphStats.length === 0 || visibility.paraCounts !== baseVisibility.paraCounts);
                const freshStats = keepParaStats ? [] : paragraphStats;

                const oldParas = prev !== null && prev.content_sha256 !== null && prev.content_sha256 !== chapter.contentSha256
                    ? conn.query<{readonly para_index: number; readonly para_id: string; readonly para_sha256: string}, [string, string]>(
                          "SELECT para_index, para_id, para_sha256 FROM radar_chapter_paragraphs WHERE work_uid = ? AND chapter_id = ?;",
                      ).all(chapter.workUid, chapter.chapterId)
                    : [];

                conn.query(`
                    INSERT INTO radar_chapters (
                        work_uid, chapter_id, chapter_index, volume_name, chapter_title,
                        is_vip, access_tier, usage_scope_json, published_at,
                        body_text, author_ps_text, author_note_separation, is_author_note_only, chapter_kind_reason,
                        char_count, content_sha256, chapter_comment_count, visibility_json, captured_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(work_uid, chapter_id) DO UPDATE SET
                        chapter_index = excluded.chapter_index,
                        volume_name = COALESCE(excluded.volume_name, radar_chapters.volume_name),
                        chapter_title = excluded.chapter_title,
                        is_vip = excluded.is_vip,
                        access_tier = excluded.access_tier,
                        usage_scope_json = excluded.usage_scope_json,
                        published_at = COALESCE(excluded.published_at, radar_chapters.published_at),
                        body_text = excluded.body_text,
                        author_ps_text = excluded.author_ps_text,
                        author_note_separation = excluded.author_note_separation,
                        is_author_note_only = excluded.is_author_note_only,
                        chapter_kind_reason = excluded.chapter_kind_reason,
                        char_count = excluded.char_count,
                        content_sha256 = excluded.content_sha256,
                        chapter_comment_count = COALESCE(excluded.chapter_comment_count, radar_chapters.chapter_comment_count),
                        visibility_json = excluded.visibility_json,
                        captured_at = excluded.captured_at;
                `).run(
                    chapter.workUid,
                    chapter.chapterId,
                    chapter.chapterIndex,
                    chapter.volumeName,
                    chapter.chapterTitle,
                    chapter.isVip ? 1 : 0,
                    accessTier,
                    JSON.stringify(usageScope),
                    chapter.publishedAt,
                    chapter.bodyText,
                    chapter.authorPsText,
                    authorNoteSeparation,
                    chapter.isAuthorNoteOnly ? 1 : 0,
                    chapter.chapterKindReason ?? null,
                    chapter.charCount,
                    chapter.contentSha256,
                    chapter.chapterCommentCount,
                    JSON.stringify(visibility),
                    nowIso,
                );

                // 正文没变且本次没有可用段评时，段落表和段评统计原样保留（删段落会级联删统计）。
                if (!keepParaStats) {
                    // 重建零冗余段落偏移表（无 text 列），级联清理旧段评统计行
                    conn.query("DELETE FROM radar_chapter_paragraphs WHERE work_uid = ? AND chapter_id = ?;").run(
                        chapter.workUid,
                        chapter.chapterId,
                    );

                    const insertPara = conn.query(`
                        INSERT INTO radar_chapter_paragraphs (
                            work_uid, chapter_id, para_index, para_id,
                            char_start, char_end, para_char_len, para_sha256,
                            dialogue_char_ratio, is_dialogue, is_stat_panel, is_short_or_tail_meme
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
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
                            p.paraSha256,
                            p.dialogueCharRatio,
                            p.isDialogue ? 1 : 0,
                            p.isStatPanel ? 1 : 0,
                            p.isShortOrTailMeme ? 1 : 0,
                        );
                    }
                }

                // 章节改稿重采时的旧段评精确重锚或标记 `stale_revision = 1`（radar.corpus 输出 9）：绝不按旧 para_index 盲贴！
                if (oldParas.length > 0 && paragraphStats.length === 0) {
                    const oldShaCounts = new Map<string, number>();
                    for (const op of oldParas) oldShaCounts.set(op.para_sha256, (oldShaCounts.get(op.para_sha256) ?? 0) + 1);
                    const newShaCounts = new Map<string, number>();
                    const newByParaId = new Map<string, ChapterParagraph>();
                    const newByUniqueSha = new Map<string, ChapterParagraph>();
                    for (const np of chapter.paragraphs) {
                        newShaCounts.set(np.paraSha256, (newShaCounts.get(np.paraSha256) ?? 0) + 1);
                        newByParaId.set(np.paraId, np);
                    }
                    for (const np of chapter.paragraphs) {
                        if (newShaCounts.get(np.paraSha256) === 1) newByUniqueSha.set(np.paraSha256, np);
                    }

                    const existingParaComments = conn.query<{
                        readonly comment_id_hash: string;
                        readonly para_id: string | null;
                        readonly para_sha256: string | null;
                    }, [string, string]>(
                        "SELECT comment_id_hash, para_id, para_sha256 FROM radar_comments WHERE work_uid = ? AND chapter_id = ? AND level = 'paragraph' AND stale_revision = 0;",
                    ).all(chapter.workUid, chapter.chapterId);

                    for (const cm of existingParaComments) {
                        let matchedNew: ChapterParagraph | null = null;
                        if (cm.para_id?.startsWith("seg_") && cm.para_sha256 !== null) {
                            const bySeg = newByParaId.get(cm.para_id);
                            if (bySeg !== undefined && bySeg.paraSha256 === cm.para_sha256) {
                                matchedNew = bySeg;
                            }
                        } else if (cm.para_sha256 !== null && oldShaCounts.get(cm.para_sha256) === 1 && newShaCounts.get(cm.para_sha256) === 1) {
                            matchedNew = newByUniqueSha.get(cm.para_sha256) ?? null;
                        }

                        if (matchedNew !== null) {
                            reanchoredComments += 1;
                            conn.query(`
                                UPDATE radar_comments
                                SET para_index = ?, para_id = ?, content_sha256 = ?
                                WHERE comment_id_hash = ?;
                            `).run(matchedNew.paraIndex, matchedNew.paraId, chapter.contentSha256, cm.comment_id_hash);
                        } else {
                            staleComments += 1;
                            conn.query(`
                                UPDATE radar_comments
                                SET stale_revision = 1, para_index = NULL
                                WHERE comment_id_hash = ?;
                            `).run(cm.comment_id_hash);
                        }
                    }
                } else if (oldParas.length > 0 && paragraphStats.length > 0) {
                    // 同时携带了新一版评论时，旧版本不匹配当前 content_sha256 的评论先置为 stale_revision = 1，新采评论写入或覆盖激活。
                    const markRes = conn.query(
                        "UPDATE radar_comments SET stale_revision = 1, para_index = NULL WHERE work_uid = ? AND chapter_id = ? AND level = 'paragraph';",
                    ).run(chapter.workUid, chapter.chapterId);
                    staleComments = markRes.changes;
                } else if (
                    oldParas.length === 0 &&
                    paragraphStats.length > 0 &&
                    (paragraphStats.some((s) => s.topComments.length > 0) || paragraphStats.every((s) => s.commentCount === 0))
                ) {
                    // 未改稿重采最新段评时，先清理上一轮活跃抽样段评，防止已被挤出前 10/前 3 的旧热评残留累积。
                    conn.query(
                        "DELETE FROM radar_comments WHERE work_uid = ? AND chapter_id = ? AND level = 'paragraph' AND stale_revision = 0;",
                    ).run(chapter.workUid, chapter.chapterId);
                }

                if (chapterComments.length > 0) {
                    conn.query(
                        "DELETE FROM radar_comments WHERE work_uid = ? AND chapter_id = ? AND level = 'chapter' AND stale_revision = 0;",
                    ).run(chapter.workUid, chapter.chapterId);
                }

                const insertStat = conn.query(`
                    INSERT INTO radar_paragraph_comment_stats (
                        work_uid, chapter_id, para_index, para_id, para_sha256, para_char_len,
                        visibility, count_includes_replies,
                        comment_count, total_likes, top1_likes, top3_likes_sum, reply_count_sum, has_author_reply,
                        comments_per_100_chars, chapter_para_percentile, chapter_median_ratio,
                        median_baseline_zero, chapter_mean_ratio, is_short_or_tail_meme, captured_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                `);

                const upsertComment = conn.query(`
                    INSERT INTO radar_comments (
                        comment_id_hash, work_uid, chapter_id, para_index, para_id, para_sha256, content_sha256,
                        level, sample_bucket, bucket_rank, source_scope, dedup_certainty,
                        redaction_rule_version, salt_generation, text_redacted,
                        like_count, reply_count, is_author_reply,
                        rating_raw, rating_scale, sentiment_bucket, sentiment_source,
                        reader_progress_chapters, sort_entry, created_at_bucket, stale_revision, captured_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
                    ON CONFLICT(comment_id_hash) DO UPDATE SET
                        para_index = excluded.para_index,
                        para_id = excluded.para_id,
                        para_sha256 = excluded.para_sha256,
                        content_sha256 = excluded.content_sha256,
                        sample_bucket = excluded.sample_bucket,
                        bucket_rank = excluded.bucket_rank,
                        text_redacted = excluded.text_redacted,
                        like_count = excluded.like_count,
                        reply_count = excluded.reply_count,
                        is_author_reply = excluded.is_author_reply,
                        stale_revision = 0,
                        captured_at = excluded.captured_at;
                `);

                for (const st of freshStats) {
                    insertStat.run(
                        chapter.workUid,
                        chapter.chapterId,
                        st.paraIndex,
                        st.paraId,
                        st.paraSha256,
                        st.paraCharLen,
                        st.visibility,
                        st.countIncludesReplies === null ? null : (st.countIncludesReplies ? 1 : 0),
                        st.commentCount,
                        st.totalLikes,
                        st.top1Likes,
                        st.top3LikesSum,
                        st.replyCountSum,
                        st.hasAuthorReply ? 1 : 0,
                        st.commentsPer100Chars,
                        st.chapterParaPercentile,
                        st.chapterMedianRatio,
                        st.medianBaselineZero ? 1 : 0,
                        st.chapterMeanRatio,
                        st.isShortOrTailMeme ? 1 : 0,
                        nowIso,
                    );
                    for (const c of st.topComments) {
                        upsertComment.run(
                            c.commentIdHash,
                            chapter.workUid,
                            chapter.chapterId,
                            st.paraIndex,
                            st.paraId,
                            st.paraSha256,
                            chapter.contentSha256,
                            "paragraph",
                            c.sampleBucket,
                            c.bucketRank,
                            c.sourceScope,
                            c.dedupCertainty,
                            c.redactionRuleVersion,
                            c.saltGeneration,
                            c.textRedacted,
                            c.likeCount,
                            c.replyCount,
                            c.isAuthorReply ? 1 : 0,
                            c.ratingRaw,
                            c.ratingScale,
                            c.sentimentBucket,
                            c.sentimentSource,
                            c.readerProgressChapters,
                            c.sortEntry ?? null,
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
                        null,
                        null,
                        chapter.contentSha256,
                        "chapter",
                        c.sampleBucket,
                        c.bucketRank,
                        c.sourceScope,
                        c.dedupCertainty,
                        c.redactionRuleVersion,
                        c.saltGeneration,
                        c.textRedacted,
                        c.likeCount,
                        c.replyCount,
                        c.isAuthorReply ? 1 : 0,
                        c.ratingRaw,
                        c.ratingScale,
                        c.sentimentBucket,
                        c.sentimentSource,
                        c.readerProgressChapters,
                        c.sortEntry ?? null,
                        c.createdAtBucket,
                        nowIso,
                    );
                }
            })();

            return {reanchoredComments, staleComments};
            });
        },

        updateChapterVisibility(workUid, chapterId, patch, capturedAt) {
            withWriteDb((conn) => {
                const row = conn.query<{readonly visibility_json: string}, [string, string]>(
                    "SELECT visibility_json FROM radar_chapters WHERE work_uid = ? AND chapter_id = ?;",
                ).get(workUid, chapterId);
                if (row === null) return;
                const current = parseJsonSafe<ChapterObservationVisibility>(
                    row.visibility_json,
                    createDefaultObservationVisibility(),
                );
                const merged: ChapterObservationVisibility = {
                    body: patch.body ?? current.body,
                    paraCounts: patch.paraCounts ?? current.paraCounts,
                    paraDetails: patch.paraDetails ?? current.paraDetails,
                    chapterComments: patch.chapterComments ?? current.chapterComments,
                    bookReviews: patch.bookReviews ?? current.bookReviews,
                };
                const kept = keepCompleteVisibility(current, merged);
                conn.query(
                    "UPDATE radar_chapters SET visibility_json = ?, captured_at = COALESCE(?, captured_at) WHERE work_uid = ? AND chapter_id = ?;",
                ).run(JSON.stringify(kept), capturedAt ?? null, workUid, chapterId);
            });
        },

        saveBookReviews(workUid, reviews, reviewOpts = {}): void {
            withWriteDb((conn) => {
            const nowIso = reviewOpts.capturedAt ?? new Date().toISOString();
            conn.transaction(() => {
                const stmt = conn.query(`
                    INSERT INTO radar_comments (
                        comment_id_hash, work_uid, chapter_id, para_index, para_id, para_sha256, content_sha256,
                        level, sample_bucket, bucket_rank, source_scope, dedup_certainty,
                        redaction_rule_version, salt_generation, text_redacted,
                        like_count, reply_count, is_author_reply,
                        rating_raw, rating_scale, sentiment_bucket, sentiment_source,
                        reader_progress_chapters, sort_entry, created_at_bucket, stale_revision, captured_at
                    ) VALUES (?, ?, NULL, NULL, NULL, NULL, NULL, 'book_review', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
                    ON CONFLICT(comment_id_hash) DO UPDATE SET
                        sample_bucket = excluded.sample_bucket,
                        bucket_rank = excluded.bucket_rank,
                        text_redacted = excluded.text_redacted,
                        like_count = excluded.like_count,
                        reply_count = excluded.reply_count,
                        rating_raw = COALESCE(excluded.rating_raw, radar_comments.rating_raw),
                        rating_scale = COALESCE(excluded.rating_scale, radar_comments.rating_scale),
                        sentiment_bucket = COALESCE(excluded.sentiment_bucket, radar_comments.sentiment_bucket),
                        sentiment_source = COALESCE(excluded.sentiment_source, radar_comments.sentiment_source),
                        reader_progress_chapters = COALESCE(excluded.reader_progress_chapters, radar_comments.reader_progress_chapters),
                        captured_at = excluded.captured_at;
                `);
                for (const r of reviews) {
                    stmt.run(
                        r.commentIdHash,
                        workUid,
                        r.sampleBucket,
                        r.bucketRank,
                        r.sourceScope,
                        r.dedupCertainty,
                        r.redactionRuleVersion,
                        r.saltGeneration,
                        r.textRedacted,
                        r.likeCount,
                        r.replyCount,
                        r.isAuthorReply ? 1 : 0,
                        r.ratingRaw,
                        r.ratingScale ?? reviewOpts.ratingScale ?? null,
                        r.sentimentBucket,
                        r.sentimentSource,
                        r.readerProgressChapters,
                        r.sortEntry ?? null,
                        r.createdAtBucket,
                        nowIso,
                    );
                }
            })();
            });
        },

        readBookReviewSummary(workUid: string): BookReviewSummary {
            const conn = ensureReadDb();
            if (conn === null) {
                return {
                    visibility: "uncollected",
                    capturedAt: null,
                    ratingScale: null,
                    averageRatingRaw: null,
                    totalSampled: 0,
                    sentimentSource: null,
                    positiveCount: null,
                    neutralCount: null,
                    negativeCount: null,
                    negativeReviewProgressBuckets: [],
                    featuredReviews: [],
                    featuredChapterComments: [],
                };
            }
            return readBookReviewSummaryInternal(conn, workUid);
        },

        readChapterWithParagraphs(workUid: string, chapterId: string): FetchedChapterPayload | null {
            const conn = ensureReadDb();
            if (conn === null) return null;
            const cRow = conn.query<Record<string, unknown>, [string, string]>(
                "SELECT * FROM radar_chapters WHERE work_uid = ? AND chapter_id = ?;",
            ).get(workUid, chapterId);
            if (cRow === null || typeof cRow.body_text !== "string") return null;

            const bodyText = cRow.body_text;
            const pRows = conn.query<Record<string, unknown>, [string, string]>(
                "SELECT * FROM radar_chapter_paragraphs WHERE work_uid = ? AND chapter_id = ? ORDER BY para_index ASC;",
            ).all(workUid, chapterId);

            const paragraphs: ChapterParagraph[] = pRows.map((p) => {
                const start = Number(p.char_start);
                const end = Number(p.char_end);
                return {
                    paraIndex: Number(p.para_index),
                    paraId: String(p.para_id),
                    charStart: start,
                    charEnd: end,
                    paraCharLen: Number(p.para_char_len),
                    text: bodyText.slice(start, end),
                    paraSha256: String(p.para_sha256),
                    dialogueCharRatio: Number(p.dialogue_char_ratio ?? 0),
                    isDialogue: Number(p.is_dialogue ?? 0) === 1,
                    isStatPanel: Number(p.is_stat_panel ?? 0) === 1,
                    isShortOrTailMeme: Number(p.is_short_or_tail_meme ?? 0) === 1,
                };
            });

            const tier = (cRow.access_tier as AccessTier | null) ?? (Number(cRow.is_vip ?? 0) === 1 ? "vip_purchased_cdp" : "public_free");
            return {
                workUid,
                chapterId,
                chapterIndex: Number(cRow.chapter_index),
                volumeName: (cRow.volume_name as string | null) ?? null,
                chapterTitle: String(cRow.chapter_title),
                isVip: Number(cRow.is_vip ?? 0) === 1,
                accessTier: tier,
                usageScope: parseJsonSafe<ContentUsageScope>(cRow.usage_scope_json as string, defaultUsageScopeForTier(tier)),
                publishedAt: (cRow.published_at as string | null) ?? null,
                bodyText,
                authorPsText: (cRow.author_ps_text as string | null) ?? null,
                authorNoteSeparation: (cRow.author_note_separation as AuthorNoteSeparation | null) ?? "none",
                isAuthorNoteOnly: Number(cRow.is_author_note_only ?? 0) === 1,
                chapterKindReason: (cRow.chapter_kind_reason as string | null) ?? null,
                charCount: Number(cRow.char_count ?? 0),
                contentSha256: String(cRow.content_sha256 ?? ""),
                chapterCommentCount: typeof cRow.chapter_comment_count === "number" ? cRow.chapter_comment_count : null,
                visibility: parseJsonSafe<ChapterObservationVisibility>(cRow.visibility_json as string, createDefaultObservationVisibility()),
                paragraphs,
            };
        },

        readChapterParagraphPulses(workUid: string, chapterId: string): readonly ParagraphPulsePoint[] {
            const conn = ensureReadDb();
            if (conn === null) return [];
            const rows = conn.query<Record<string, unknown>, [string, string]>(`
                SELECT
                    p.para_index, p.para_id, p.para_char_len, p.is_dialogue, p.is_stat_panel, p.is_short_or_tail_meme,
                    s.comment_count, s.chapter_median_ratio, s.chapter_mean_ratio
                FROM radar_chapter_paragraphs p
                LEFT JOIN radar_paragraph_comment_stats s
                    ON s.work_uid = p.work_uid AND s.chapter_id = p.chapter_id AND s.para_index = p.para_index
                WHERE p.work_uid = ? AND p.chapter_id = ?
                ORDER BY p.para_index ASC;
            `).all(workUid, chapterId);

            return rows.map((r) => {
                const observed = typeof r.comment_count === "number";
                return {
                    paraIndex: Number(r.para_index),
                    paraId: String(r.para_id),
                    paraCharLen: Number(r.para_char_len),
                    observed,
                    commentCount: observed ? Number(r.comment_count) : null,
                    chapterMedianRatio: typeof r.chapter_median_ratio === "number" ? r.chapter_median_ratio : null,
                    chapterMeanRatio: typeof r.chapter_mean_ratio === "number" ? r.chapter_mean_ratio : null,
                    isDialogue: Number(r.is_dialogue ?? 0) === 1,
                    isStatPanel: Number(r.is_stat_panel ?? 0) === 1,
                    isShortOrTailMeme: Number(r.is_short_or_tail_meme ?? 0) === 1,
                };
            });
        },

        readChapterParagraphContext(query: ChapterParagraphContextQuery): ChapterParagraphContextResponse {
            const conn = ensureReadDb();
            if (conn === null) throw new RadarError("no-chapter-corpus", `database is not initialized`);
            const chapter = this.readChapterWithParagraphs(query.workUid, query.chapterId);
            if (chapter === null || chapter.paragraphs.length === 0) {
                throw new RadarError("no-chapter-corpus", `chapter "${query.chapterId}" of "${query.workUid}" has no collected body`);
            }

            let targetIdx = query.paraIndex;
            if (targetIdx === undefined) {
                const pulses = this.readChapterParagraphPulses(query.workUid, query.chapterId);
                const nonMemePeak = [...pulses]
                    .filter((p) => p.observed && !p.isShortOrTailMeme && (p.commentCount ?? 0) > 0)
                    .sort((a, b) => (b.commentCount ?? 0) - (a.commentCount ?? 0) || a.paraIndex - b.paraIndex)[0];
                targetIdx = nonMemePeak?.paraIndex ?? 0;
            }
            const clampedIdx = Math.min(chapter.paragraphs.length - 1, Math.max(0, targetIdx));
            const currentParagraph = chapter.paragraphs[clampedIdx]!;
            const previousParagraph = clampedIdx > 0 ? chapter.paragraphs[clampedIdx - 1]! : null;
            const nextParagraph = clampedIdx + 1 < chapter.paragraphs.length ? chapter.paragraphs[clampedIdx + 1]! : null;

            const paraComments = conn.query<Record<string, unknown>, [string, string, number]>(`
                SELECT * FROM radar_comments
                WHERE work_uid = ? AND chapter_id = ? AND para_index = ? AND level = 'paragraph' AND stale_revision = 0
                ORDER BY bucket_rank ASC, like_count DESC, reply_count DESC, comment_id_hash ASC;
            `).all(query.workUid, query.chapterId, clampedIdx).map(rowToRedactedComment);

            const topLikedComments = paraComments.filter((c) => c.sampleBucket === "top_liked").slice(0, 10);
            const controversialComments = paraComments
                .filter((c) => c.sampleBucket === "high_reply_controversial" && c.replyCount >= 3)
                .slice(0, 3);

            const offset = query.chapterCommentCursor ? Math.max(0, Number.parseInt(query.chapterCommentCursor, 10) || 0) : 0;
            const pageSize = 15;
            const chRows = conn.query<Record<string, unknown>, [string, string, number, number]>(`
                SELECT * FROM radar_comments
                WHERE work_uid = ? AND chapter_id = ? AND level = 'chapter' AND stale_revision = 0
                ORDER BY like_count DESC, reply_count DESC, comment_id_hash ASC
                LIMIT ? OFFSET ?;
            `).all(query.workUid, query.chapterId, pageSize + 1, offset).map(rowToRedactedComment);

            const hasMore = chRows.length > pageSize;
            const chapterCommentsPage = chRows.slice(0, pageSize);

            return {
                workUid: query.workUid,
                chapterId: query.chapterId,
                chapterIndex: chapter.chapterIndex,
                chapterTitle: chapter.chapterTitle,
                contentSha256: chapter.contentSha256,
                visibility: chapter.visibility ?? createDefaultObservationVisibility(),
                selectedParaIndex: clampedIdx,
                previousParagraph,
                currentParagraph,
                nextParagraph,
                authorPsText: chapter.authorPsText,
                topLikedComments,
                controversialComments,
                chapterCommentsPage,
                nextChapterCommentCursor: hasMore ? String(offset + pageSize) : null,
            };
        },

        verifyTextEvidenceRef(ref: TextEvidenceRef): ChapterParagraph {
            const chapter = this.readChapterWithParagraphs(ref.workUid, ref.chapterId);
            if (chapter === null) {
                throw new RadarError("no-chapter-corpus", `chapter "${ref.chapterId}" of "${ref.workUid}" is not collected`);
            }
            if (chapter.contentSha256 === ref.contentSha256) {
                const exact = chapter.paragraphs[ref.paraIndex];
                if (exact !== undefined && exact.paraSha256 === ref.paraSha256) return exact;
            }
            const byIdAndSha = chapter.paragraphs.filter((p) => p.paraId === ref.paraId && p.paraSha256 === ref.paraSha256);
            if (byIdAndSha.length === 1) return byIdAndSha[0]!;
            const byUniqueSha = chapter.paragraphs.filter((p) => p.paraSha256 === ref.paraSha256);
            if (byUniqueSha.length === 1) return byUniqueSha[0]!;
            throw new RadarError(
                "stale-revision",
                `chapter "${ref.chapterId}" was revised (current sha256=${chapter.contentSha256.slice(0, 12)}) and paragraph "${ref.paraId}" cannot be uniquely re-anchored`,
            );
        },

        readHotParagraphs(
            workUid: string,
            rawOptions?: number | {
                readonly topK?: number;
                readonly startChapter?: number;
                readonly endChapter?: number;
                readonly enforceModelBudget?: boolean;
                readonly requirePositiveComments?: boolean;
            },
        ): readonly HotParagraphItem[] {
            const opts = typeof rawOptions === "number" ? {topK: rawOptions} : (rawOptions ?? {});
            const topK = Math.min(10, Math.max(1, opts.topK ?? 10));
            const enforceModelBudget = opts.enforceModelBudget === true;
            const requirePositiveComments = opts.requirePositiveComments === true;

            const conn = ensureReadDb();
            if (conn === null) return [];

            const startCh = opts.startChapter ?? 1;
            const endCh = opts.endChapter ?? 999_999;
            const positiveCommentClause = requirePositiveComments
                ? "AND s.comment_count IS NOT NULL AND s.comment_count > 0"
                : "";

            const rows = conn.query<Record<string, unknown>, [string, number, number, number]>(`
                SELECT
                    p.work_uid, p.chapter_id, p.para_index, p.para_id, p.char_start, p.char_end, p.para_char_len, p.para_sha256,
                    p.dialogue_char_ratio, p.is_dialogue, p.is_stat_panel, p.is_short_or_tail_meme,
                    c.chapter_index, c.chapter_title, c.body_text, c.char_count, c.content_sha256, c.usage_scope_json, c.captured_at,
                    s.comment_count, s.total_likes, s.top1_likes, s.comments_per_100_chars,
                    s.chapter_para_percentile, s.chapter_median_ratio, s.median_baseline_zero, s.chapter_mean_ratio
                FROM radar_chapter_paragraphs p
                JOIN radar_chapters c ON c.work_uid = p.work_uid AND c.chapter_id = p.chapter_id
                LEFT JOIN radar_paragraph_comment_stats s
                    ON s.work_uid = p.work_uid AND s.chapter_id = p.chapter_id AND s.para_index = p.para_index
                WHERE p.work_uid = ? AND c.body_text IS NOT NULL AND c.chapter_index >= ? AND c.chapter_index <= ? ${positiveCommentClause}
                ORDER BY
                    CASE WHEN p.is_short_or_tail_meme = 0 THEN 0 ELSE 1 END ASC,
                    COALESCE(s.chapter_mean_ratio, 0) DESC,
                    COALESCE(s.chapter_median_ratio, 0) DESC,
                    COALESCE(s.comment_count, 0) DESC,
                    c.chapter_index ASC, p.para_index ASC
                LIMIT ?;
            `).all(workUid, startCh, endCh, topK);

            const paraOffsetQuery = conn.query<Record<string, unknown>, [string, string, number]>(
                "SELECT * FROM radar_chapter_paragraphs WHERE work_uid = ? AND chapter_id = ? AND para_index = ?;",
            );
            const allChapterParasQuery = conn.query<Record<string, unknown>, [string, string]>(`
                SELECT p.*, COALESCE(s.comment_count, 0) AS comment_count
                FROM radar_chapter_paragraphs p
                LEFT JOIN radar_paragraph_comment_stats s
                    ON s.work_uid = p.work_uid AND s.chapter_id = p.chapter_id AND s.para_index = p.para_index
                WHERE p.work_uid = ? AND p.chapter_id = ?
                ORDER BY p.para_index ASC;
            `);
            const commentsQuery = conn.query<Record<string, unknown>, [string, string, number]>(`
                SELECT * FROM radar_comments
                WHERE work_uid = ? AND chapter_id = ? AND para_index = ? AND level = 'paragraph' AND stale_revision = 0
                ORDER BY bucket_rank ASC, like_count DESC, reply_count DESC;
            `);

            // 防整章外泄双限（radar.analytics 输出 7）：按章追踪去重后已暴露段落的累计码点数，严禁超过 min(600, floor(char_count * 0.25))！
            const emittedParasPerChapter = new Map<string, Map<number, string>>();
            const usedCharsPerChapter = new Map<string, number>();

            const tryEmitParagraphText = (
                chapterId: string,
                chapterCharCount: number,
                paraIndex: number,
                paraCharLen: number,
                rawText: string,
                modelAllowed: boolean,
            ): string | null => {
                if (!enforceModelBudget) return rawText;
                if (!modelAllowed) return null;
                const cap = Math.min(600, Math.floor(Math.max(0, chapterCharCount) * 0.25));
                if (cap <= 0) return null;

                let emitted = emittedParasPerChapter.get(chapterId);
                if (emitted === undefined) {
                    emitted = new Map<number, string>();
                    emittedParasPerChapter.set(chapterId, emitted);
                }
                const already = emitted.get(paraIndex);
                if (already !== undefined) {
                    return already;
                }
                const currentUsed = usedCharsPerChapter.get(chapterId) ?? 0;
                if (currentUsed + paraCharLen <= cap) {
                    emitted.set(paraIndex, rawText);
                    usedCharsPerChapter.set(chapterId, currentUsed + paraCharLen);
                    return rawText;
                }
                const remaining = cap - currentUsed;
                if (remaining >= 12) {
                    const clipped = `${Array.from(rawText).slice(0, remaining - 1).join("")}…`;
                    emitted.set(paraIndex, clipped);
                    usedCharsPerChapter.set(chapterId, cap);
                    return clipped;
                }
                return null;
            };

            return rows.map((r) => {
                const chapterId = String(r.chapter_id);
                const bodyText = String(r.body_text);
                const chapterCharCount = Number(r.char_count ?? Array.from(bodyText).length);
                const contentSha256 = String(r.content_sha256 ?? "");
                const capturedAt = String(r.captured_at ?? "");
                const scope = parseJsonSafe<ContentUsageScope>(
                    r.usage_scope_json as string,
                    defaultUsageScopeForTier("public_free"),
                );
                const modelAllowed = scope.modelAllowed;

                const paraIndex = Number(r.para_index);
                const paraCharLen = Number(r.para_char_len);
                const rawMainText = bodyText.slice(Number(r.char_start), Number(r.char_end));

                const mainText = tryEmitParagraphText(chapterId, chapterCharCount, paraIndex, paraCharLen, rawMainText, modelAllowed);

                let prevText: string | null = null;
                if (paraIndex > 0) {
                    const prevRow = paraOffsetQuery.get(workUid, chapterId, paraIndex - 1);
                    if (prevRow !== null) {
                        const rawPrev = bodyText.slice(Number(prevRow.char_start), Number(prevRow.char_end));
                        prevText = tryEmitParagraphText(chapterId, chapterCharCount, paraIndex - 1, Number(prevRow.para_char_len), rawPrev, modelAllowed);
                    }
                }

                let nextText: string | null = null;
                const nextRow = paraOffsetQuery.get(workUid, chapterId, paraIndex + 1);
                if (nextRow !== null) {
                    const rawNext = bodyText.slice(Number(nextRow.char_start), Number(nextRow.char_end));
                    nextText = tryEmitParagraphText(chapterId, chapterCharCount, paraIndex + 1, Number(nextRow.para_char_len), rawNext, modelAllowed);
                }

                // 自动配对同章同长度档普通段 / 真零段作对照（radar.analytics 输出 7、radar.dashboard-ui 输出 8）：
                // 严格排除峰值段自身，并要求长度处于同一量级档；无合格候选时如实返回 null，绝不把峰值段冒充普通对照段。
                const peakComments = Number(r.comment_count ?? 0);
                const chapterParas = allChapterParasQuery.all(workUid, chapterId);
                const maxAllowedLenDiff = Math.max(40, Math.round(Math.max(paraCharLen, 1) * 0.75));
                const isLowCommentControl = (cp: Record<string, unknown>, minIndexDistance: number): boolean => {
                    const idx = Number(cp.para_index);
                    const cCount = Number(cp.comment_count ?? 0);
                    const cLen = Number(cp.para_char_len);
                    return (
                        idx !== paraIndex &&
                        Math.abs(idx - paraIndex) >= minIndexDistance &&
                        Number(cp.is_short_or_tail_meme ?? 0) === 0 &&
                        Math.abs(cLen - paraCharLen) <= maxAllowedLenDiff &&
                        (cCount <= 1 || (peakComments >= 4 && cCount <= Math.floor(peakComments * 0.25)))
                    );
                };
                let candidateControls = chapterParas.filter((cp) => isLowCommentControl(cp, 2));
                if (candidateControls.length === 0) {
                    candidateControls = chapterParas.filter((cp) => isLowCommentControl(cp, 1));
                }
                const controlRow = candidateControls.sort(
                    (a, b) =>
                        Number(a.comment_count ?? 0) - Number(b.comment_count ?? 0) ||
                        Math.abs(Number(a.para_char_len) - paraCharLen) - Math.abs(Number(b.para_char_len) - paraCharLen) ||
                        Number(a.para_index) - Number(b.para_index),
                )[0];

                let controlParagraph: ControlParagraphSnippet | null = null;
                if (controlRow !== undefined) {
                    const cIdx = Number(controlRow.para_index);
                    const cLen = Number(controlRow.para_char_len);
                    const rawCtrl = bodyText.slice(Number(controlRow.char_start), Number(controlRow.char_end));
                    const ctrlText = tryEmitParagraphText(chapterId, chapterCharCount, cIdx, cLen, rawCtrl, modelAllowed);
                    controlParagraph = {
                        paraIndex: cIdx,
                        paraId: String(controlRow.para_id),
                        paraCharLen: cLen,
                        commentCount: Number(controlRow.comment_count ?? 0),
                        paragraphText: ctrlText,
                        evidenceRef: {
                            workUid,
                            chapterId,
                            contentSha256,
                            paraId: String(controlRow.para_id),
                            paraSha256: String(controlRow.para_sha256),
                            chapterIndex: Number(r.chapter_index),
                            paraIndex: cIdx,
                            capturedAt,
                        },
                    };
                }

                const topComments = commentsQuery.all(workUid, chapterId, paraIndex).map(rowToRedactedComment);

                return {
                    workUid,
                    chapterId,
                    chapterIndex: Number(r.chapter_index),
                    chapterTitle: String(r.chapter_title),
                    paraIndex,
                    paraId: String(r.para_id),
                    evidenceRef: {
                        workUid,
                        chapterId,
                        contentSha256,
                        paraId: String(r.para_id),
                        paraSha256: String(r.para_sha256),
                        chapterIndex: Number(r.chapter_index),
                        paraIndex,
                        capturedAt,
                    },
                    textOmittedByBudgetOrScope: mainText === null,
                    previousParagraphText: prevText,
                    paragraphText: mainText,
                    nextParagraphText: nextText,
                    dialogueCharRatio: Number(r.dialogue_char_ratio ?? 0),
                    isDialogue: Number(r.is_dialogue ?? 0) === 1,
                    isStatPanel: Number(r.is_stat_panel ?? 0) === 1,
                    isShortOrTailMeme: Number(r.is_short_or_tail_meme ?? 0) === 1,
                    commentCount: Number(r.comment_count ?? 0),
                    totalLikes: typeof r.total_likes === "number" ? r.total_likes : null,
                    top1Likes: Number(r.top1_likes ?? 0),
                    commentsPer100Chars: Number(r.comments_per_100_chars ?? 0),
                    chapterParaPercentile: typeof r.chapter_para_percentile === "number" ? r.chapter_para_percentile : null,
                    chapterMedianRatio: typeof r.chapter_median_ratio === "number" ? r.chapter_median_ratio : null,
                    medianBaselineZero: Number(r.median_baseline_zero ?? 0) === 1,
                    chapterMeanRatio: typeof r.chapter_mean_ratio === "number" ? r.chapter_mean_ratio : null,
                    topComments,
                    controlParagraph,
                };
            });
        },

        readStyleLabDataset(filter?: StyleLabExportFilter): StyleLabCorpusDataset {
            const conn = ensureReadDb();
            if (conn === null) {
                return {
                    works: [],
                    chapters: [],
                    paraComments: [],
                    bookReviews: [],
                    sliceIds: [],
                    saltGeneration: 1,
                    excludedCounts: {
                        locked_or_uncollected_chapters: 0,
                        partial_para_visibility_chapters: 0,
                        permission_excluded_chapters: 0,
                    },
                    visibilityCoverage: {
                        complete_body_chapters: 0,
                        complete_para_count_chapters: 0,
                        complete_chapter_comment_chapters: 0,
                        works_with_book_reviews: 0,
                    },
                };
            }

            const saltGeneration = this.getSaltGeneration();

            return conn.transaction(() => {
                const allWorkRows = conn.query<Record<string, unknown>, []>(
                    "SELECT * FROM radar_works ORDER BY work_uid ASC;",
                ).all();

                let lockedOrUncollected = 0;
                let partialParaChapters = 0;
                let permissionExcluded = 0;
                let completeBodyChapters = 0;
                let completeParaCountChapters = 0;
                let completeChapterCommentChapters = 0;
                let worksWithBookReviews = 0;
                const referencedSliceIds = new Set<string>();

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
                        const chHit = conn.query<{readonly ok: number}, [string]>(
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

                const snapStmt = conn.query<Record<string, unknown>, [string]>(`
                    SELECT
                        s.slice_id, s.snapshot_date, s.covered_depth,
                        e.board_id, e.sub_genre_key, e.rank_pos,
                        e.primary_metric_key, e.primary_metric_value, e.metrics_json
                    FROM radar_slice_entries e
                    JOIN radar_board_slices s ON s.slice_id = e.slice_id
                    WHERE e.work_uid = ? AND s.status = 'active'
                    ORDER BY s.snapshot_date DESC, e.board_id ASC, e.rank_pos ASC, s.slice_id ASC
                    LIMIT 30;
                `);
                const allChaptersStmt = conn.query<Record<string, unknown>, [string]>(`
                    SELECT * FROM radar_chapters
                    WHERE work_uid = ?
                    ORDER BY chapter_index ASC, chapter_id ASC;
                `);
                const paraStmt = conn.query<Record<string, unknown>, [string, string]>(`
                    SELECT * FROM radar_chapter_paragraphs
                    WHERE work_uid = ? AND chapter_id = ?
                    ORDER BY para_index ASC;
                `);
                const statStmt = conn.query<Record<string, unknown>, [string, string]>(`
                    SELECT * FROM radar_paragraph_comment_stats
                    WHERE work_uid = ? AND chapter_id = ?
                    ORDER BY para_index ASC;
                `);
                const commentByTargetStmt = conn.query<Record<string, unknown>, [string, string, string]>(`
                    SELECT * FROM radar_comments
                    WHERE work_uid = ? AND chapter_id = ? AND level = ? AND stale_revision = 0
                    ORDER BY para_index ASC, bucket_rank ASC, like_count DESC, reply_count DESC, comment_id_hash ASC;
                `);
                const reviewStmt = conn.query<Record<string, unknown>, [string]>(`
                    SELECT * FROM radar_comments
                    WHERE work_uid = ? AND level = 'book_review'
                    ORDER BY comment_id_hash ASC;
                `);

                for (const wRow of selectedWorkRows) {
                    const work = rowToWork(wRow);
                    const workCapturedAt = String(wRow.last_seen_at);
                    const snaps: StyleLabRankSnapshotSummary[] = snapStmt.all(work.workUid).map((s) => {
                        const sid = String(s.slice_id);
                        referencedSliceIds.add(sid);
                        return {
                            slice_id: sid,
                            snapshot_date: String(s.snapshot_date),
                            board_id: String(s.board_id),
                            sub_genre_key: String(s.sub_genre_key),
                            rank_pos: Number(s.rank_pos),
                            covered_depth: Number(s.covered_depth ?? 0),
                            primary_metric_key: (s.primary_metric_key as string | null) ?? null,
                            primary_metric_value: typeof s.primary_metric_value === "number" ? s.primary_metric_value : null,
                            metrics: parseJsonSafe<ExtraMetricsMap>(s.metrics_json as string, {}),
                        };
                    });

                    works.push({
                        work_uid: work.workUid,
                        platform: work.platform,
                        platform_work_id: work.platformWorkId,
                        canonical_work_id: work.canonicalWorkId,
                        canonical_link_basis: work.canonicalLinkBasis ?? "self",
                        title: work.title,
                        former_titles: [...(work.formerTitles ?? [])],
                        author_raw: work.authorRaw,
                        author_norm: work.authorNorm,
                        platform_author_id: work.platformAuthorId ?? null,
                        main_category: work.mainCategory,
                        sub_category: work.subCategory,
                        tags: [...work.tags],
                        stylelab_domain: work.stylelabDomain,
                        stylelab_domain_version: CATEGORY_MAPPING_VERSION,
                        gender_channel: work.genderChannel,
                        status: work.serialStatus,
                        word_count: work.wordCount,
                        primary_metric_key: work.primaryMetricKey ?? null,
                        primary_metric_value: work.primaryMetricValue ?? null,
                        metrics: work.extraMetrics,
                        rank_snapshots: snaps,
                        rights_scope: "private_local_research",
                        allow_open_release: false,
                        captured_at: workCapturedAt,
                    });

                    for (const cRow of allChaptersStmt.all(work.workUid)) {
                        const vis = parseJsonSafe<ChapterObservationVisibility>(
                            cRow.visibility_json as string,
                            createDefaultObservationVisibility(),
                        );
                        if (typeof cRow.body_text !== "string" || cRow.body_text === "" || vis.body.status !== "complete") {
                            lockedOrUncollected += 1;
                            continue;
                        }
                        const tier = (cRow.access_tier as AccessTier | null) ?? "public_free";
                        const scope = parseJsonSafe<ContentUsageScope>(
                            cRow.usage_scope_json as string,
                            defaultUsageScopeForTier(tier),
                        );
                        if (!scope.localExport) {
                            permissionExcluded += 1;
                            continue;
                        }

                        completeBodyChapters += 1;
                        if (vis.chapterComments.status === "complete") completeChapterCommentChapters += 1;

                        const chapterId = String(cRow.chapter_id);
                        const bodyText = cRow.body_text;
                        const contentSha256 = String(cRow.content_sha256 ?? "");
                        const chapterCapturedAt = String(cRow.captured_at);
                        const pRows = paraStmt.all(work.workUid, chapterId);

                        const chComments: StyleLabSampledComment[] = commentByTargetStmt
                            .all(work.workUid, chapterId, "chapter")
                            .map((cm) => ({
                                comment_id_hash: String(cm.comment_id_hash),
                                sample_bucket: String(cm.sample_bucket) as StyleLabSampledComment["sample_bucket"],
                                bucket_rank: Number(cm.bucket_rank ?? 1),
                                text_redacted: String(cm.text_redacted),
                                like_count: Number(cm.like_count ?? 0),
                                reply_count: Number(cm.reply_count ?? 0),
                                is_author_reply: Number(cm.is_author_reply ?? 0) === 1,
                                created_at_bucket: (cm.created_at_bucket as string | null) ?? null,
                            }));

                        chapters.push({
                            work_uid: work.workUid,
                            platform: work.platform,
                            platform_work_id: work.platformWorkId,
                            canonical_work_id: work.canonicalWorkId,
                            chapter_id: chapterId,
                            volume_name: (cRow.volume_name as string | null) ?? null,
                            chapter_index: Number(cRow.chapter_index),
                            chapter_title: String(cRow.chapter_title),
                            is_vip: Number(cRow.is_vip ?? 0) === 1,
                            access_tier: tier,
                            published_at: (cRow.published_at as string | null) ?? null,
                            is_author_note_only: Number(cRow.is_author_note_only ?? 0) === 1,
                            chapter_kind_reason: (cRow.chapter_kind_reason as string | null) ?? null,
                            author_note_separation: ((cRow.author_note_separation as AuthorNoteSeparation | null) ?? "none"),
                            body_text: bodyText,
                            author_ps_text: (cRow.author_ps_text as string | null) ?? null,
                            paragraphs: pRows.map((p) => {
                                const start = Number(p.char_start);
                                const end = Number(p.char_end);
                                return {
                                    para_index: Number(p.para_index),
                                    para_id: String(p.para_id),
                                    char_start: start,
                                    char_end: end,
                                    para_char_len: Number(p.para_char_len),
                                    text: bodyText.slice(start, end),
                                    para_sha256: String(p.para_sha256),
                                    dialogue_char_ratio: Number(p.dialogue_char_ratio ?? 0),
                                    is_dialogue: Number(p.is_dialogue ?? 0) === 1,
                                    is_stat_panel: Number(p.is_stat_panel ?? 0) === 1,
                                    is_short_or_tail_meme: Number(p.is_short_or_tail_meme ?? 0) === 1,
                                };
                            }),
                            char_count: Number(cRow.char_count ?? 0),
                            chapter_comments_visibility: vis.chapterComments.status,
                            chapter_comment_count: typeof cRow.chapter_comment_count === "number" ? cRow.chapter_comment_count : null,
                            sampled_chapter_comment_count: chComments.length,
                            top_chapter_comments: chComments,
                            content_sha256: contentSha256,
                            captured_at: chapterCapturedAt,
                        });

                        const stRows = statStmt.all(work.workUid, chapterId);
                        if (vis.paraCounts.status === "partial") {
                            partialParaChapters += 1;
                        }
                        // `para_scope: "full_chapter_paragraphs"`：仅导出已确认完整枚举段评章节的全量自然段（0..N-1，含真零负样本，radar.corpus 输出 7）
                        if (stRows.length > 0 && stRows.every((s) => String(s.visibility ?? "complete") === "complete")) {
                            completeParaCountChapters += 1;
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
                                    bucket_rank: Number(pcm.bucket_rank ?? 1),
                                    text_redacted: String(pcm.text_redacted),
                                    like_count: Number(pcm.like_count ?? 0),
                                    reply_count: Number(pcm.reply_count ?? 0),
                                    is_author_reply: Number(pcm.is_author_reply ?? 0) === 1,
                                    created_at_bucket: (pcm.created_at_bucket as string | null) ?? null,
                                });
                            }

                            const statByIdx = new Map(stRows.map((s) => [Number(s.para_index), s]));
                            for (const p of pRows) {
                                const paraIdx = Number(p.para_index);
                                const st = statByIdx.get(paraIdx);
                                // 没有统计行就是没观测到：不导出成零评论。
                                if (st === undefined) continue;
                                paraComments.push({
                                    work_uid: work.workUid,
                                    platform: work.platform,
                                    platform_work_id: work.platformWorkId,
                                    canonical_work_id: work.canonicalWorkId,
                                    chapter_id: chapterId,
                                    content_sha256: contentSha256,
                                    para_index: paraIdx,
                                    para_id: String(p.para_id),
                                    para_sha256: String(p.para_sha256),
                                    visibility: "complete",
                                    count_includes_replies: st !== undefined && typeof st.count_includes_replies === "number"
                                        ? st.count_includes_replies === 1
                                        : null,
                                    comment_count: Number(st?.comment_count ?? 0),
                                    total_likes: st !== undefined && typeof st.total_likes === "number" ? st.total_likes : null,
                                    top1_likes: Number(st?.top1_likes ?? 0),
                                    top3_likes_sum: Number(st?.top3_likes_sum ?? 0),
                                    reply_count_sum: Number(st?.reply_count_sum ?? 0),
                                    has_author_reply: Number(st?.has_author_reply ?? 0) === 1,
                                    para_char_len: Number(p.para_char_len ?? 0),
                                    comments_per_100_chars: Number(st?.comments_per_100_chars ?? 0),
                                    chapter_para_percentile: typeof st.chapter_para_percentile === "number" ? st.chapter_para_percentile : null,
                                    chapter_median_ratio: typeof st.chapter_median_ratio === "number" ? st.chapter_median_ratio : null,
                                    median_baseline_zero: Number(st?.median_baseline_zero ?? 1) === 1,
                                    chapter_mean_ratio: typeof st.chapter_mean_ratio === "number" ? st.chapter_mean_ratio : null,
                                    is_short_or_tail_meme: Number(p.is_short_or_tail_meme ?? 0) === 1,
                                    top_comments: paraCommentsByIdx.get(paraIdx) ?? [],
                                    captured_at: String(st?.captured_at ?? chapterCapturedAt),
                                });
                            }
                        }
                    }

                    const rvRows = reviewStmt.all(work.workUid);
                    if (rvRows.length > 0) worksWithBookReviews += 1;
                    for (const rv of rvRows) {
                        bookReviews.push({
                            work_uid: work.workUid,
                            platform: work.platform,
                            platform_work_id: work.platformWorkId,
                            canonical_work_id: work.canonicalWorkId,
                            review_id_hash: String(rv.comment_id_hash),
                            rating_raw: typeof rv.rating_raw === "number" ? rv.rating_raw : null,
                            rating_scale: typeof rv.rating_scale === "number" ? rv.rating_scale : null,
                            sentiment_bucket: (rv.sentiment_bucket as SentimentBucket | null) ?? null,
                            sentiment_source: rv.sentiment_source === "platform_tag" ? "platform_tag" : null,
                            like_count: Number(rv.like_count ?? 0),
                            reply_count: Number(rv.reply_count ?? 0),
                            reader_progress_chapters: typeof rv.reader_progress_chapters === "number" ? rv.reader_progress_chapters : null,
                            sample_bucket: String(rv.sample_bucket) as StyleLabBookReviewRow["sample_bucket"],
                            sort_entry: (rv.sort_entry as string | null) ?? null,
                            text_redacted: String(rv.text_redacted),
                            created_at_bucket: (rv.created_at_bucket as string | null) ?? null,
                            captured_at: String(rv.captured_at),
                        });
                    }
                }

                return {
                    works,
                    chapters,
                    paraComments,
                    bookReviews,
                    sliceIds: [...referencedSliceIds].sort(),
                    saltGeneration,
                    excludedCounts: {
                        locked_or_uncollected_chapters: lockedOrUncollected,
                        partial_para_visibility_chapters: partialParaChapters,
                        permission_excluded_chapters: permissionExcluded,
                    },
                    visibilityCoverage: {
                        complete_body_chapters: completeBodyChapters,
                        complete_para_count_chapters: completeParaCountChapters,
                        complete_chapter_comment_chapters: completeChapterCommentChapters,
                        works_with_book_reviews: worksWithBookReviews,
                    },
                };
            })();
        },

        getOperation(operationKey: string): OperationRecord | null {
            const conn = ensureReadDb();
            if (conn === null) return null;
            const row = conn.query<Record<string, unknown>, [string]>(
                "SELECT * FROM radar_operations WHERE operation_key = ?;",
            ).get(operationKey);
            if (row === null) return null;
            return {
                operationKey: String(row.operation_key),
                toolName: String(row.tool_name),
                argsHash: String(row.args_hash),
                status: String(row.status) as OperationRecord["status"],
                targetId: (row.target_id as string | null) ?? null,
                resultJson: (row.result_json as string | null) ?? null,
                createdAt: String(row.created_at),
                updatedAt: String(row.updated_at),
            };
        },

        beginOrReuseOperation(input): {readonly reused: boolean; readonly record: OperationRecord} {
            return withWriteDb((conn) => {
            const nowIso = new Date().toISOString();
            let result!: {readonly reused: boolean; readonly record: OperationRecord};

            conn.transaction(() => {
                const existing = conn.query<Record<string, unknown>, [string]>(
                    "SELECT * FROM radar_operations WHERE operation_key = ?;",
                ).get(input.operationKey);

                if (existing !== null) {
                    if (String(existing.tool_name) !== input.toolName || String(existing.args_hash) !== input.argsHash) {
                        throw new RadarError(
                            "operation-key-conflict",
                            `operationKey "${input.operationKey}" is already bound to different tool or arguments`,
                        );
                    }
                    result = {
                        reused: true,
                        record: {
                            operationKey: String(existing.operation_key),
                            toolName: String(existing.tool_name),
                            argsHash: String(existing.args_hash),
                            status: String(existing.status) as OperationRecord["status"],
                            targetId: (existing.target_id as string | null) ?? null,
                            resultJson: (existing.result_json as string | null) ?? null,
                            createdAt: String(existing.created_at),
                            updatedAt: String(existing.updated_at),
                        },
                    };
                    return;
                }

                // 保持至多 1,000 条操作账本上限（radar.analytics 副作用与数据）
                conn.exec(`
                    DELETE FROM radar_operations
                    WHERE operation_key IN (
                        SELECT operation_key FROM radar_operations ORDER BY updated_at DESC LIMIT -1 OFFSET 999
                    );
                `);

                conn.query(`
                    INSERT INTO radar_operations (operation_key, tool_name, args_hash, status, target_id, result_json, created_at, updated_at)
                    VALUES (?, ?, ?, 'running', NULL, NULL, ?, ?);
                `).run(input.operationKey, input.toolName, input.argsHash, nowIso, nowIso);

                result = {
                    reused: false,
                    record: {
                        operationKey: input.operationKey,
                        toolName: input.toolName,
                        argsHash: input.argsHash,
                        status: "running",
                        targetId: null,
                        resultJson: null,
                        createdAt: nowIso,
                        updatedAt: nowIso,
                    },
                };
            })();

            return result;
            });
        },

        completeOperation(input): void {
            withWriteDb((conn) => {
                conn.query(`
                    UPDATE radar_operations
                    SET status = ?, target_id = COALESCE(?, target_id), result_json = COALESCE(?, result_json), updated_at = ?
                    WHERE operation_key = ?;
                `).run(
                    input.status,
                    input.targetId ?? null,
                    input.resultJson ?? null,
                    new Date().toISOString(),
                    input.operationKey,
                );
            });
        },

        recordScheduleTrigger(input): boolean {
            return withWriteDb((conn) => {
                const dedupKey = `${input.scheduleId}:${input.plannedAt}:${input.targetBoardsHash}`;
                const res = conn.query(`
                    INSERT OR IGNORE INTO radar_schedule_runs (dedup_key, schedule_id, planned_at, target_boards_hash, started_at)
                    VALUES (?, ?, ?, ?, ?);
                `).run(dedupKey, input.scheduleId, input.plannedAt, input.targetBoardsHash, input.startedAt);
                return res.changes > 0;
            });
        },

        releaseScheduleTrigger(input): void {
            withWriteDb((conn) => {
                const dedupKey = `${input.scheduleId}:${input.plannedAt}:${input.targetBoardsHash}`;
                conn.query("DELETE FROM radar_schedule_runs WHERE dedup_key = ? AND run_id IS NULL;").run(dedupKey);
            });
        },

        completeScheduleTrigger(input): void {
            withWriteDb((conn) => {
                const dedupKey = `${input.scheduleId}:${input.plannedAt}:${input.targetBoardsHash}`;
                conn.query(`
                    UPDATE radar_schedule_runs
                    SET observed_at = ?, published_at = ?, run_id = ?
                    WHERE dedup_key = ?;
                `).run(input.observedAt, input.publishedAt, input.runId, dedupKey);

                const cfg = this.getDirectScheduleConfig(input.scheduleId);
                if (cfg !== null) {
                    this.saveDirectScheduleConfig({
                        ...cfg,
                        lastTriggeredAt: input.observedAt,
                        lastRunId: input.runId,
                    });
                }
            });
        },

        getDirectScheduleConfig(scheduleId: string = "default"): DirectScheduleConfig | null {
            const conn = ensureReadDb();
            if (conn === null) return null;
            const row = conn.query<{readonly meta_value: string}, [string]>(
                "SELECT meta_value FROM radar_meta WHERE meta_key = ?;",
            ).get(`schedule:${scheduleId}`);
            return row !== null ? parseJsonSafe<DirectScheduleConfig | null>(row.meta_value, null) : null;
        },

        saveDirectScheduleConfig(config: DirectScheduleConfig): DirectScheduleConfig {
            return withWriteDb((conn) => {
                conn.query(
                    "INSERT INTO radar_meta (meta_key, meta_value, updated_at) VALUES (?, ?, ?) ON CONFLICT(meta_key) DO UPDATE SET meta_value = excluded.meta_value, updated_at = excluded.updated_at;",
                ).run(`schedule:${config.scheduleId}`, JSON.stringify(config), new Date().toISOString());
                return config;
            });
        },

        pruneSnapshotsBefore(cutoffDate: string): {readonly deletedSnapshots: number} {
            const out = this.executeCleanup(cutoffDate);
            return {deletedSnapshots: out.deletedSlices};
        },

        close(): void {
            if (closed) return;
            closed = true;
            closeReadDb();
            try {
                activeWriteDb?.close();
                activeWriteDb = null;
            } finally {
                writeDepth = 0;
                activeWriteLock?.release();
                activeWriteLock = null;
            }
        },
    };

    return store;
}
