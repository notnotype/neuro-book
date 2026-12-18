/**
 * RSS 采集器：源配置的增删改查、探活、条件请求抓取与指纹去重入库。
 *
 * 所有权与时序：
 * - 一个源同一时刻只跑一次抓取（`inFlight` 合并并发触发），避免重复入库与状态互相覆盖；
 * - 条件请求状态（ETag / Last-Modified / 失败计数 / 退避窗口）存 `connector_state`，探活不读不写它；
 * - 抓取失败只更新状态与 `ingest_runs`，不动已入库条目；
 * - 请求等待网络期间源可能被改地址或删除：回来后重新读源行，修订号变了或已删除就整份丢弃本次结果，
 *   旧地址的 ETag 与条目不能落到新地址或墓碑上；
 * - 外部 HTML 一律经 `cosmos.safe-html` 清洗成纯文本与结构化块再入库。
 */

import {createHash} from "node:crypto";

import type {CosmosMediaService} from "cosmos/plugins/media/shared/contracts";
import type {CosmosNetworkService} from "cosmos/plugins/network/shared/contracts";
import type {CosmosSafeHtmlService} from "cosmos/plugins/safe-html/shared/contracts";
import type {CosmosSecretsService} from "cosmos/plugins/secrets/shared/contracts";
import type {CosmosSettingsService} from "cosmos/plugins/settings/shared/contracts";
import {computeContentFingerprint, deriveExternalKey} from "cosmos/plugins/storage/backend/keys";
import type {CosmosStorageService} from "cosmos/plugins/storage/shared/contracts";
import {defaultHostClassifier, isReservedNonRoutableDomain} from "cosmos/shared/host-guard";
import {newId} from "cosmos/shared/ids";
import {parsePlatformMeta, parseStoredMediaRefs} from "cosmos/shared/item-meta";
import type {ItemMediaRef} from "cosmos/shared/item-meta";

import {
    DEFAULT_INTERVAL_MINUTES,
    DEFAULT_RSSHUB_BASE,
    RSS_SETTING_KEYS,
} from "../shared/contracts";
import type {
    CosmosRssService,
    RssCollectResult,
    RssProbeResult,
    RssSourceInput,
    RssSourceView,
} from "../shared/contracts";
import {fetchFeed} from "./fetch-feed";
import type {FetchFeedOutcome} from "./fetch-feed";
import {FeedParseError, parseFeed} from "./feed-parser";
import type {ParsedFeedItem} from "./feed-parser";
import {
    blocksToParagraphText,
    extractInlineImageUrls,
    fetchWebArticle,
    needsFulltextEnrichment,
} from "./fulltext";
import type {HostClassifier} from "./host-guard";

export interface RssCollectorDeps {
    readonly storage: CosmosStorageService;
    readonly secrets: CosmosSecretsService;
    readonly network: CosmosNetworkService;
    readonly safeHtml: CosmosSafeHtmlService;
    readonly settings: CosmosSettingsService;
    readonly media?: CosmosMediaService;
    readonly clock: {now(): number};
    readonly report: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
    /** 同一源两次手动抓取的最短间隔（毫秒），防止界面连点打爆对方站点。 */
    readonly minManualIntervalMs?: number;
    /** 重定向守卫用的主机分类；缺省按字面地址与 DNS 解析判断，测试里可注入以在本机上划出“外部”与“内网”。 */
    readonly isInternalHost?: HostClassifier;
}

interface SourceRow {
    id: string;
    name: string;
    enabled: number;
    config_json: string;
    secret_ref: string | null;
    schedule_interval_ms: number | null;
    last_run_at: number | null;
    last_error: string | null;
    revision: number;
}

interface SourceConfig {
    url?: string;
    rsshubRoute?: string;
    tags?: string[];
}

interface HttpState {
    etag: string | null;
    lastModified: string | null;
    failures: number;
    nextAttemptAt: number | null;
    lastAttemptAt: number | null;
}

const EMPTY_STATE: HttpState = {etag: null, lastModified: null, failures: 0, nextAttemptAt: null, lastAttemptAt: null};
const BACKOFF_BASE_MS = 60_000;
const BACKOFF_CAP_MS = 6 * 3_600_000;
const HTML_HINT = /<\/?[a-z][^>]*>|<!--/iu;
const MAX_ENRICH_PER_RUN = 10;
const MAX_MEDIA_PER_ITEM = 4;
const ENRICH_CONCURRENCY = 3;

export function backoffDelayMs(failures: number): number {
    return Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, failures - 1));
}

function plainTitle(value: string): string {
    return value.replace(/\s+/gu, " ").trim().slice(0, 80);
}

function sha256(value: string): string {
    return createHash("sha256").update(value, "utf8").digest("hex");
}

export function createRssCollector(deps: RssCollectorDeps): CosmosRssService {
    const {storage, secrets, safeHtml, settings, clock} = deps;
    const db = storage.db;
    const minManualIntervalMs = deps.minManualIntervalMs ?? 2_000;
    const inFlight = new Map<string, Promise<RssCollectResult>>();

    const selectSources = db.query<SourceRow, []>(
        "SELECT id, name, enabled, config_json, secret_ref, schedule_interval_ms, last_run_at, last_error, revision FROM sources WHERE kind = 'rss' AND deleted_at IS NULL ORDER BY created_at, rowid",
    );
    const selectSource = db.query<SourceRow, [string]>(
        "SELECT id, name, enabled, config_json, secret_ref, schedule_interval_ms, last_run_at, last_error, revision FROM sources WHERE id = ? AND kind = 'rss' AND deleted_at IS NULL",
    );
    const selectState = db.query<{value_json: string}, [string]>(
        "SELECT value_json FROM connector_state WHERE namespace = 'rss' AND key = ?",
    );
    const upsertState = db.query(
        `INSERT INTO connector_state (namespace, key, value_json, version, updated_at) VALUES ('rss', ?, ?, 1, ?)
         ON CONFLICT(namespace, key) DO UPDATE SET value_json = excluded.value_json, version = version + 1, updated_at = excluded.updated_at`,
    );

    const readState = (sourceId: string): HttpState => {
        const row = selectState.get(sourceId);
        if (row === null) return {...EMPTY_STATE};
        try {
            return {...EMPTY_STATE, ...(JSON.parse(row.value_json) as Partial<HttpState>)};
        } catch {
            return {...EMPTY_STATE};
        }
    };
    const writeState = (sourceId: string, state: HttpState): void => {
        upsertState.run(sourceId, JSON.stringify(state), clock.now());
    };

    const parseConfig = (row: SourceRow): SourceConfig => {
        try {
            return JSON.parse(row.config_json) as SourceConfig;
        } catch {
            return {};
        }
    };

    const rsshubBase = (): string => {
        const configured = settings.get<string>(RSS_SETTING_KEYS.rsshubBase, DEFAULT_RSSHUB_BASE);
        return configured.trim() === "" ? DEFAULT_RSSHUB_BASE : configured.trim();
    };

    /** 把源配置解析成要抓的绝对 URL；不是 http(s) 时返回 null。 */
    const resolveUrl = (config: {url?: string | undefined; rsshubRoute?: string | undefined}): string | null => {
        let candidate: string | undefined;
        if (config.rsshubRoute !== undefined) {
            const route = config.rsshubRoute.startsWith("/") ? config.rsshubRoute : `/${config.rsshubRoute}`;
            candidate = `${rsshubBase().replace(/\/+$/u, "")}${route}`;
        } else {
            candidate = config.url;
        }
        if (candidate === undefined) return null;
        try {
            const parsed = new URL(candidate);
            return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
        } catch {
            return null;
        }
    };

    const toView = (row: SourceRow): RssSourceView => {
        const config = parseConfig(row);
        const state = readState(row.id);
        return {
            id: row.id,
            name: row.name,
            enabled: row.enabled === 1,
            url: resolveUrl(config) ?? config.url ?? "",
            rsshubRoute: config.rsshubRoute ?? null,
            intervalMinutes: Math.round((row.schedule_interval_ms ?? DEFAULT_INTERVAL_MINUTES * 60_000) / 60_000),
            tags: config.tags ?? [],
            hasAuth: row.secret_ref !== null,
            lastRunAt: row.last_run_at,
            lastError: row.last_error,
            consecutiveFailures: state.failures,
            nextAttemptAt: state.nextAttemptAt,
        };
    };

    const requestTimeoutMs = (): number =>
        Math.max(1, settings.get<number>(RSS_SETTING_KEYS.requestTimeoutSeconds, 15)) * 1000;

    const doFetch = async (url: string, authHeader: string | null, state: HttpState | null): Promise<FetchFeedOutcome> =>
        fetchFeed({
            fetch: deps.network.fetchForChannel("rss"),
            url,
            authHeader,
            etag: state?.etag ?? null,
            lastModified: state?.lastModified ?? null,
            timeoutMs: requestTimeoutMs(),
            ...(deps.isInternalHost === undefined ? {} : {isInternalHost: deps.isInternalHost}),
        });

    /** 条目链接按订阅源地址解析成绝对地址，只留 http(s)；`javascript:`、`data:` 之类会被前端当成可点链接，一律不入库。 */
    const resolveItemLink = (link: string | null, feedUrl: string): string | null => {
        if (link === null) return null;
        try {
            const parsed = new URL(link, feedUrl);
            return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
        } catch {
            return null;
        }
    };

    const normalizeContent = (raw: string | null, baseUrl: string | null): {text: string; blocksJson: string | null} => {
        if (raw === null) return {text: "", blocksJson: null};
        if (!HTML_HINT.test(raw)) return {text: raw.trim(), blocksJson: null};
        const draft = safeHtml.normalizeUntrustedHtml(raw, baseUrl ?? undefined);
        const paragraphed = blocksToParagraphText(draft.blocks);
        return {text: (paragraphed !== "" ? paragraphed : draft.contentText).trim(), blocksJson: JSON.stringify(draft.blocks)};
    };

    const resolveAllowInternalOrigin = async (feedUrl: string): Promise<string | null> => {
        try {
            const parsed = new URL(feedUrl);
            const classify = deps.isInternalHost ?? defaultHostClassifier;
            return (await classify(parsed.hostname)) ? parsed.origin : null;
        } catch {
            return null;
        }
    };

    const cacheItemImages = async (
        candidateUrls: readonly string[],
        referer: string | null,
        allowInternalOrigin: string | null,
    ): Promise<ItemMediaRef[]> => {
        if (deps.media === undefined || candidateUrls.length === 0) return [];
        const cached: ItemMediaRef[] = [];
        const seen = new Set<string>();
        for (const raw of candidateUrls) {
            if (cached.length >= MAX_MEDIA_PER_ITEM) break;
            if (seen.has(raw)) continue;
            seen.add(raw);
            const res = await deps.media.ingestImage({
                url: raw,
                referer,
                kind: cached.length === 0 ? "cover" : "image",
                allowInternalOrigin,
                timeoutMs: Math.min(requestTimeoutMs(), 10_000),
            });
            if (res.ok) cached.push(res.media);
        }
        return cached;
    };

    interface PreparedFeedItem {
        readonly item: ParsedFeedItem;
        readonly link: string | null;
        readonly title: string;
        readonly summaryPlain: string | null;
        readonly contentText: string;
        readonly contentBlocksJson: string | null;
        readonly externalKey: string;
        readonly media: readonly ItemMediaRef[];
        readonly fulltextExtracted: boolean;
        readonly fulltextAttemptedAt: number | null;
    }

    const prepareItems = async (source: SourceRow, parsedItems: readonly ParsedFeedItem[], feedUrl: string): Promise<PreparedFeedItem[]> => {
        const allowInternalOrigin = await resolveAllowInternalOrigin(feedUrl);
        const selectExistingMeta = db.query<{
            id: string;
            content_text: string;
            media_json: string | null;
            platform_meta_json: string | null;
        }, [string, string]>(
            "SELECT id, content_text, media_json, platform_meta_json FROM items WHERE source_id = ? AND external_key = ?",
        );

        const prelim = parsedItems.map((item) => {
            const link = resolveItemLink(item.link, feedUrl);
            const contentRaw = item.content ?? item.summary;
            const normalized = normalizeContent(contentRaw, link ?? feedUrl);
            const summaryPlain = item.summary === null ? null : normalizeContent(item.summary, link ?? feedUrl).text;
            const title = item.title.trim() !== ""
                ? plainTitle(normalizeContent(item.title, null).text)
                : plainTitle(normalized.text || link || "(untitled)");
            const externalKey = deriveExternalKey({
                externalId: item.externalId,
                webUrl: link,
                title,
                contentText: normalized.text,
                publishedAt: item.publishedAt,
            });
            const inlineImages = extractInlineImageUrls(contentRaw, link ?? feedUrl);
            const feedImages = (item.imageUrls ?? [])
                .map((raw) => resolveItemLink(raw, link ?? feedUrl))
                .filter((href): href is string => href !== null);
            return {
                item,
                link,
                title,
                summaryPlain,
                normalized,
                externalKey,
                feedImages: [...new Set([...feedImages, ...inlineImages])],
            };
        });

        let enrichBudget = MAX_ENRICH_PER_RUN;
        const prepared: PreparedFeedItem[] = new Array(prelim.length);
        let cursor = 0;

        const worker = async (): Promise<void> => {
            for (;;) {
                const index = cursor++;
                if (index >= prelim.length) return;
                const entry = prelim[index]!;
                const existing = selectExistingMeta.get(source.id, entry.externalKey);
                const existingMedia = parseStoredMediaRefs(existing?.media_json);
                const existingMeta = parsePlatformMeta(existing?.platform_meta_json);
                const existingRssMeta = existingMeta?.platform === "rss" ? existingMeta : null;

                let contentText = entry.normalized.text;
                let contentBlocksJson = entry.normalized.blocksJson;
                let fulltextExtracted = existingRssMeta?.fulltextExtracted ?? false;
                let fulltextAttemptedAt = existingRssMeta?.fulltextAttemptedAt ?? null;
                const candidateImages = [...entry.feedImages];

                // 若已有条目此前已拉取过全文且比当前 RSS 摘要更长，保留已提取的完整正文。
                if (existing !== null && existing.content_text.length > contentText.length && fulltextExtracted) {
                    contentText = existing.content_text;
                }

                const wantFulltext = needsFulltextEnrichment(contentText) && fulltextAttemptedAt === null;
                const wantCover = existingMedia.length === 0 && candidateImages.length === 0 && fulltextAttemptedAt === null;
                const canFetchLink = entry.link !== null && (() => {
                    try {
                        return !isReservedNonRoutableDomain(new URL(entry.link).hostname);
                    } catch {
                        return false;
                    }
                })();

                if ((wantFulltext || wantCover) && canFetchLink && enrichBudget > 0) {
                    enrichBudget -= 1;
                    fulltextAttemptedAt = clock.now();
                    try {
                        const fetched = await fetchWebArticle({
                            fetch: deps.network.fetchForChannel("rss"),
                            url: entry.link!,
                            timeoutMs: Math.min(requestTimeoutMs(), 8_000),
                            ...(deps.isInternalHost === undefined ? {} : {isInternalHost: deps.isInternalHost}),
                            allowInternalOrigin,
                        });
                        if (fetched.ok) {
                            if (fetched.article.contentText.length > contentText.length && fetched.article.contentText.length >= 80) {
                                contentText = fetched.article.contentText;
                                contentBlocksJson = null;
                                fulltextExtracted = true;
                            }
                            for (const imgUrl of fetched.article.imageUrls) {
                                if (!candidateImages.includes(imgUrl)) candidateImages.push(imgUrl);
                            }
                        }
                    } catch {
                        // 原文抓取失败时静默回退到 RSS 摘要，绝不拖垮采集任务。
                    }
                }

                let media: ItemMediaRef[] = existingMedia;
                if (media.length === 0 && candidateImages.length > 0) {
                    media = await cacheItemImages(candidateImages, entry.link ?? feedUrl, allowInternalOrigin);
                }

                prepared[index] = {
                    item: entry.item,
                    link: entry.link,
                    title: entry.title,
                    summaryPlain: entry.summaryPlain,
                    contentText,
                    contentBlocksJson,
                    externalKey: entry.externalKey,
                    media,
                    fulltextExtracted,
                    fulltextAttemptedAt,
                };
            }
        };

        await Promise.all(Array.from({length: Math.min(ENRICH_CONCURRENCY, Math.max(1, prelim.length))}, () => worker()));
        return prepared;
    };

    /** 当订阅源返回 304 但库内仍有未补全正文/封面的旧短条目时，限速补拉一波（例如升级后首次手动采集）。 */
    const backfillShortItems = async (source: SourceRow, feedUrl: string): Promise<number> => {
        const rows = db.query<{
            id: string;
            story_id: string | null;
            external_key: string;
            title: string;
            summary: string | null;
            content_text: string;
            web_url: string | null;
            author_name: string | null;
            media_json: string | null;
            platform_meta_json: string | null;
            signal_flags_json: string;
            published_at: number | null;
            captured_at: number;
        }, [string, number]>(
            `SELECT id, story_id, external_key, title, summary, content_text, web_url, author_name,
                    media_json, platform_meta_json, signal_flags_json, published_at, captured_at
             FROM items
             WHERE source_id = ? AND web_url IS NOT NULL
             ORDER BY COALESCE(published_at, captured_at) DESC LIMIT ?`,
        ).all(source.id, MAX_ENRICH_PER_RUN * 2);

        const candidates = rows.filter((row) => {
            if (row.web_url === null) return false;
            try {
                if (isReservedNonRoutableDomain(new URL(row.web_url).hostname)) return false;
            } catch {
                return false;
            }
            const meta = parsePlatformMeta(row.platform_meta_json);
            if (meta?.platform === "rss" && meta.fulltextAttemptedAt !== null && meta.fulltextAttemptedAt !== undefined) return false;
            return needsFulltextEnrichment(row.content_text) || parseStoredMediaRefs(row.media_json).length === 0;
        }).slice(0, MAX_ENRICH_PER_RUN);

        if (candidates.length === 0) return 0;
        const allowInternalOrigin = await resolveAllowInternalOrigin(feedUrl);
        let updated = 0;

        for (const row of candidates) {
            let nextText = row.content_text;
            let fulltextExtracted = false;
            const images: string[] = [];
            const attemptedAt = clock.now();
            try {
                const fetched = await fetchWebArticle({
                    fetch: deps.network.fetchForChannel("rss"),
                    url: row.web_url!,
                    timeoutMs: Math.min(requestTimeoutMs(), 8_000),
                    ...(deps.isInternalHost === undefined ? {} : {isInternalHost: deps.isInternalHost}),
                    allowInternalOrigin,
                });
                if (fetched.ok) {
                    if (fetched.article.contentText.length > nextText.length && fetched.article.contentText.length >= 80) {
                        nextText = fetched.article.contentText;
                        fulltextExtracted = true;
                    }
                    images.push(...fetched.article.imageUrls);
                }
            } catch {
                // 单篇失败忽略，继续下一篇
            }
            const existingMedia = parseStoredMediaRefs(row.media_json);
            const media = existingMedia.length > 0
                ? existingMedia
                : await cacheItemImages(images, row.web_url, allowInternalOrigin);

            const currentSource = selectSource.get(source.id);
            if (currentSource === null || currentSource.revision !== source.revision) return updated;

            const fingerprint = computeContentFingerprint({
                title: row.title,
                summary: row.summary,
                contentText: nextText,
                webUrl: row.web_url,
                contentKind: "article",
                authorName: row.author_name,
            });
            const now = clock.now();
            storage.upsertItemWithFts({
                id: row.id,
                sourceId: source.id,
                storyId: row.story_id,
                externalKey: row.external_key,
                contentFingerprint: fingerprint,
                sourceKind: "rss",
                contentKind: "article",
                title: row.title,
                summary: row.summary ?? (nextText.slice(0, 300) || null),
                contentText: nextText,
                contentBlocksJson: null,
                webUrl: row.web_url,
                authorName: row.author_name,
                mediaJson: media.length > 0 ? JSON.stringify(media) : row.media_json,
                platformMetaJson: JSON.stringify({platform: "rss", fulltextExtracted, fulltextAttemptedAt: attemptedAt}),
                signalFlagsJson: row.signal_flags_json,
                publishedAt: row.published_at,
                capturedAt: row.captured_at,
                updatedAt: now,
            });
            if (fulltextExtracted || (existingMedia.length === 0 && media.length > 0)) updated += 1;
        }
        return updated;
    };

    const probe: CosmosRssService["probe"] = async (input) => {
        let url: string | null;
        let authHeader: string | null = null;
        if (input.sourceId !== undefined) {
            const row = selectSource.get(input.sourceId);
            if (row === null) {
                return {ok: false, status: "invalid_url", httpStatus: null, latencyMs: 0, format: null, feedTitle: null, itemCount: 0, latestTitles: [], message: "Source not found."};
            }
            url = resolveUrl(parseConfig(row));
            authHeader = row.secret_ref === null ? null : await secrets.read(row.secret_ref);
        } else {
            url = resolveUrl({url: input.url, rsshubRoute: input.rsshubRoute});
        }
        if (url === null) {
            return {ok: false, status: "invalid_url", httpStatus: null, latencyMs: 0, format: null, feedTitle: null, itemCount: 0, latestTitles: [], message: "Feed URL must be an absolute http(s) address."};
        }
        const outcome = await doFetch(url, authHeader, null);
        const base = {httpStatus: null as number | null, latencyMs: outcome.latencyMs, format: null as string | null, feedTitle: null as string | null, itemCount: 0, latestTitles: [] as string[]};
        switch (outcome.kind) {
            case "network_error":
                return {...base, ok: false, status: "network_error", message: `Network failure: ${outcome.reason}.`};
            case "http_error":
                return {...base, ok: false, status: "http_error", httpStatus: outcome.status, message: `Feed server answered HTTP ${String(outcome.status)}.`};
            case "not_modified":
                return {...base, ok: true, status: "not_modified", httpStatus: 304, message: "Feed server reports no change."};
            case "ok":
                try {
                    const feed = parseFeed(outcome.body);
                    return {
                        ...base,
                        ok: true,
                        status: "ok",
                        httpStatus: 200,
                        format: feed.format,
                        feedTitle: feed.title === "" ? null : plainTitle(feed.title),
                        itemCount: feed.items.length,
                        latestTitles: feed.items.slice(0, 5).map((item) => plainTitle(normalizeContent(item.title, null).text)),
                        message: `Parsed ${String(feed.items.length)} items as ${feed.format}.`,
                    };
                } catch (error) {
                    const code = error instanceof FeedParseError ? error.code : "malformed";
                    return {...base, ok: false, status: "parse_error", httpStatus: 200, message: `Feed could not be parsed (${code}).`};
                }
        }
    };

    interface IngestCounts {created: number; updated: number; duplicates: number}

    const ingest = (source: SourceRow, preparedItems: readonly PreparedFeedItem[]): IngestCounts => {
        const counts: IngestCounts = {created: 0, updated: 0, duplicates: 0};
        const selectExisting = db.query<{id: string; story_id: string | null}, [string, string]>(
            "SELECT id, story_id FROM items WHERE source_id = ? AND external_key = ?",
        );
        const insertStory = db.query(
            `INSERT INTO stories (id, title, summary, kind, producer, latest_activity_at, created_at, updated_at, primary_item_id)
             VALUES (?, ?, ?, 'document', 'system', ?, ?, ?, ?)`,
        );
        const bumpStory = db.query(
            `UPDATE stories SET title = ?, summary = ?, revision = revision + 1,
                read_state = CASE WHEN read_state = 'read' THEN 'updated' ELSE read_state END,
                latest_activity_at = ?, updated_at = ?
             WHERE id = ? AND producer != 'human'`,
        );
        const insertRaw = db.query(
            "INSERT OR IGNORE INTO raw_items (id, source_id, external_key, idempotency_key, raw_excerpt, captured_at) VALUES (?, ?, ?, ?, ?, ?)",
        );
        const now = clock.now();

        for (const prepared of preparedItems) {
            const {item, link, title, summaryPlain, contentText, contentBlocksJson, externalKey, media} = prepared;
            const fingerprint = computeContentFingerprint({
                title,
                summary: summaryPlain,
                contentText,
                webUrl: link,
                contentKind: "article",
                authorName: item.authorName,
            });
            const excerpt = (summaryPlain ?? contentText).slice(0, 300);
            const platformMetaJson = JSON.stringify({
                platform: "rss",
                fulltextExtracted: prepared.fulltextExtracted,
                ...(prepared.fulltextAttemptedAt === null ? {} : {fulltextAttemptedAt: prepared.fulltextAttemptedAt}),
            });

            storage.transaction(() => {
                const existing = selectExisting.get(source.id, externalKey);
                let storyId = existing?.story_id ?? null;
                const itemId = existing?.id ?? newId("item");
                if (existing === null) {
                    storyId = newId("story");
                    insertStory.run(storyId, title, excerpt, item.publishedAt ?? now, now, now, itemId);
                }
                const result = storage.upsertItemWithFts({
                    id: itemId,
                    sourceId: source.id,
                    storyId,
                    externalKey,
                    contentFingerprint: fingerprint,
                    sourceKind: "rss",
                    contentKind: "article",
                    title,
                    summary: excerpt === "" ? null : excerpt,
                    contentText,
                    contentBlocksJson,
                    webUrl: link,
                    authorName: item.authorName,
                    mediaJson: media.length > 0 ? JSON.stringify(media) : null,
                    platformMetaJson,
                    signalFlagsJson: JSON.stringify(item.tags),
                    publishedAt: item.publishedAt,
                    capturedAt: now,
                    updatedAt: now,
                });
                if (result.created) {
                    counts.created += 1;
                } else if (result.changed) {
                    counts.updated += 1;
                    if (storyId !== null) bumpStory.run(title, excerpt, item.publishedAt ?? now, now, storyId);
                } else {
                    counts.duplicates += 1;
                    return;
                }
                insertRaw.run(newId("raw"), source.id, externalKey, sha256(`${source.id}\u001f${externalKey}\u001f${fingerprint}`), excerpt, now);
            });
        }
        return counts;
    };

    const runCollect = async (sourceId: string, trigger: "manual" | "schedule"): Promise<RssCollectResult> => {
        const skipped = (reason: string): RssCollectResult => ({sourceId, status: "skipped", reason, fetched: 0, created: 0, updated: 0, duplicates: 0, runId: null});
        const source = selectSource.get(sourceId);
        if (source === null) return {...skipped("source_not_found"), status: "failed"};
        const now = clock.now();
        const state = readState(sourceId);
        if (trigger === "schedule" && state.nextAttemptAt !== null && state.nextAttemptAt > now) return skipped("backoff");
        if (trigger === "manual" && state.lastAttemptAt !== null && now - state.lastAttemptAt < minManualIntervalMs) return skipped("rate_limited");

        const url = resolveUrl(parseConfig(source));
        const runId = newId("run");
        db.query(
            "INSERT INTO ingest_runs (id, source_id, trigger_kind, status, started_at) VALUES (?, ?, ?, 'running', ?)",
        ).run(runId, sourceId, trigger === "manual" ? "manual" : "schedule", now);

        const finish = (status: "succeeded" | "failed", fields: {fetched?: number; created?: number; updated?: number; duplicates?: number; errorCode?: string | null; errorMessage?: string | null}): void => {
            db.query(
                `UPDATE ingest_runs SET status = ?, fetched_count = ?, created_count = ?, updated_count = ?, duplicate_count = ?,
                    error_code = ?, error_message = ?, finished_at = ? WHERE id = ?`,
            ).run(status, fields.fetched ?? 0, fields.created ?? 0, fields.updated ?? 0, fields.duplicates ?? 0, fields.errorCode ?? null, fields.errorMessage ?? null, clock.now(), runId);
            db.query("UPDATE sources SET last_run_at = ?, last_error = ?, updated_at = ? WHERE id = ?")
                .run(clock.now(), status === "failed" ? (fields.errorMessage ?? fields.errorCode ?? "failed") : null, clock.now(), sourceId);
        };
        const failResult = (reason: string): RssCollectResult => ({sourceId, status: "failed", reason, fetched: 0, created: 0, updated: 0, duplicates: 0, runId});
        const recordFailure = (code: string, message: string, retryAfterMs: number | null): RssCollectResult => {
            const failures = state.failures + 1;
            const delay = Math.max(backoffDelayMs(failures), retryAfterMs ?? 0);
            writeState(sourceId, {...state, failures, nextAttemptAt: clock.now() + delay, lastAttemptAt: now});
            finish("failed", {errorCode: code, errorMessage: message});
            deps.report("cosmos.rss.collect-failed", "RSS collection failed", {sourceId, code, failures});
            return failResult(code);
        };

        if (url === null) {
            finish("failed", {errorCode: "invalid_url", errorMessage: "Source URL is not an absolute http(s) address."});
            return failResult("invalid_url");
        }
        const authHeader = source.secret_ref === null ? null : await secrets.read(source.secret_ref);
        const outcome = await doFetch(url, authHeader, state);

        // 等网络期间源可能被改地址或删除（修订号随改动递增，删除后查不到行）：这份结果属于旧配置，整份丢弃。
        // 此后到写库之间没有 await，不会再被插入。
        const current = selectSource.get(sourceId);
        if (current === null || current.revision !== source.revision) {
            db.query("UPDATE ingest_runs SET status = 'failed', error_code = 'source_changed', error_message = ?, finished_at = ? WHERE id = ?")
                .run("Source was changed or removed while fetching; the result was discarded.", clock.now(), runId);
            return {...skipped("source_changed"), runId};
        }

        switch (outcome.kind) {
            case "network_error":
                return recordFailure(outcome.reason, `Network failure: ${outcome.reason}.`, null);
            case "http_error":
                return recordFailure(`http_${String(outcome.status)}`, `Feed server answered HTTP ${String(outcome.status)}.`, outcome.retryAfterMs);
            case "not_modified": {
                const updated = await backfillShortItems(source, url);
                writeState(sourceId, {...state, failures: 0, nextAttemptAt: null, lastAttemptAt: now});
                finish("succeeded", {updated});
                return {sourceId, status: "not_modified", reason: null, fetched: 0, created: 0, updated, duplicates: 0, runId};
            }
            case "ok": {
                let parsedItems: readonly ParsedFeedItem[];
                try {
                    parsedItems = parseFeed(outcome.body).items;
                } catch (error) {
                    const code = error instanceof FeedParseError ? `parse_${error.code}` : "parse_malformed";
                    return recordFailure(code, `Feed could not be parsed (${code}).`, null);
                }
                const preparedItems = await prepareItems(source, parsedItems, url);
                // 原文/封面抓取期间源若被修改或删除，同样整份丢弃。
                const afterEnrich = selectSource.get(sourceId);
                if (afterEnrich === null || afterEnrich.revision !== source.revision) {
                    db.query("UPDATE ingest_runs SET status = 'failed', error_code = 'source_changed', error_message = ?, finished_at = ? WHERE id = ?")
                        .run("Source was changed or removed while fetching; the result was discarded.", clock.now(), runId);
                    return {...skipped("source_changed"), runId};
                }
                const counts = ingest(source, preparedItems);
                writeState(sourceId, {etag: outcome.etag, lastModified: outcome.lastModified, failures: 0, nextAttemptAt: null, lastAttemptAt: now});
                finish("succeeded", {fetched: parsedItems.length, ...counts});
                return {sourceId, status: "succeeded", reason: null, fetched: parsedItems.length, ...counts, runId};
            }
        }
    };

    const collect: CosmosRssService["collect"] = (sourceId, trigger) => {
        const running = inFlight.get(sourceId);
        if (running !== undefined) return running;
        const task = runCollect(sourceId, trigger).finally(() => inFlight.delete(sourceId));
        inFlight.set(sourceId, task);
        return task;
    };

    const dueSourceIds = (): string[] => {
        const now = clock.now();
        const ids: string[] = [];
        for (const row of selectSources.all()) {
            if (row.enabled !== 1) continue;
            const state = readState(row.id);
            const interval = row.schedule_interval_ms ?? DEFAULT_INTERVAL_MINUTES * 60_000;
            const due = (row.last_run_at ?? 0) + interval;
            const dueAt = Math.max(due, state.nextAttemptAt ?? 0);
            if (dueAt <= now) ids.push(row.id);
        }
        return ids;
    };

    const collectDue: CosmosRssService["collectDue"] = async () => {
        const results: RssCollectResult[] = [];
        for (const id of dueSourceIds()) results.push(await collect(id, "schedule"));
        return results;
    };

    const buildConfig = (input: {url?: string | undefined; rsshubRoute?: string | undefined; tags?: readonly string[] | undefined}): SourceConfig => {
        const config: SourceConfig = {};
        if (input.rsshubRoute !== undefined) config.rsshubRoute = input.rsshubRoute;
        else if (input.url !== undefined) config.url = input.url;
        if (input.tags !== undefined && input.tags.length > 0) config.tags = [...input.tags];
        return config;
    };

    const addSource: CosmosRssService["addSource"] = async (input: RssSourceInput) => {
        if ((input.url === undefined) === (input.rsshubRoute === undefined)) {
            throw new Error("Exactly one of url or rsshubRoute is required.");
        }
        const config = buildConfig(input);
        if (resolveUrl(config) === null) throw new Error("Feed URL must be an absolute http(s) address.");
        const id = newId("src");
        const secretRef = input.authHeader === undefined ? null : `sec_rss_auth_${id}`;
        if (secretRef !== null) await secrets.put(secretRef, input.authHeader!);
        const now = clock.now();
        db.query(
            `INSERT INTO sources (id, name, kind, enabled, config_json, secret_ref, schedule_interval_ms, created_at, updated_at)
             VALUES (?, ?, 'rss', ?, ?, ?, ?, ?, ?)`,
        ).run(id, input.name, input.enabled === false ? 0 : 1, JSON.stringify(config), secretRef, (input.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES) * 60_000, now, now);
        return toView(selectSource.get(id)!);
    };

    const updateSource: CosmosRssService["updateSource"] = async (id, patch) => {
        const row = selectSource.get(id);
        if (row === null) return null;
        const current = parseConfig(row);
        const touchesAddress = patch.url !== undefined || patch.rsshubRoute !== undefined;
        const nextConfig = touchesAddress
            ? buildConfig({url: patch.url, rsshubRoute: patch.rsshubRoute, tags: patch.tags ?? current.tags})
            : buildConfig({url: current.url, rsshubRoute: current.rsshubRoute, tags: patch.tags ?? current.tags});
        if (resolveUrl(nextConfig) === null) throw new Error("Feed URL must be an absolute http(s) address.");
        let secretRef = row.secret_ref;
        if (patch.authHeader !== undefined) {
            secretRef = secretRef ?? `sec_rss_auth_${id}`;
            await secrets.put(secretRef, patch.authHeader);
        } else if (patch.clearAuth === true && secretRef !== null) {
            await secrets.delete(secretRef);
            secretRef = null;
        }
        db.query(
            `UPDATE sources SET name = ?, enabled = ?, config_json = ?, secret_ref = ?, schedule_interval_ms = ?,
                revision = revision + 1, updated_at = ? WHERE id = ?`,
        ).run(
            patch.name ?? row.name,
            patch.enabled === undefined ? row.enabled : patch.enabled ? 1 : 0,
            JSON.stringify(nextConfig),
            secretRef,
            patch.intervalMinutes === undefined ? row.schedule_interval_ms : patch.intervalMinutes * 60_000,
            clock.now(),
            id,
        );
        if (touchesAddress) writeState(id, {...EMPTY_STATE});
        return toView(selectSource.get(id)!);
    };

    const removeSource: CosmosRssService["removeSource"] = async (id) => {
        const row = selectSource.get(id);
        if (row === null) return false;
        if (row.secret_ref !== null) await secrets.delete(row.secret_ref);
        db.query("UPDATE sources SET deleted_at = ?, enabled = 0, secret_ref = NULL, updated_at = ? WHERE id = ?")
            .run(clock.now(), clock.now(), id);
        return true;
    };

    return {
        addSource,
        updateSource,
        removeSource,
        listSources: () => selectSources.all().map(toView),
        getSource: (id) => {
            const row = selectSource.get(id);
            return row === null ? null : toView(row);
        },
        probe,
        collect,
        collectDue,
        hasDue: () => dueSourceIds().length > 0,
    };
}

export type {RssProbeResult};
