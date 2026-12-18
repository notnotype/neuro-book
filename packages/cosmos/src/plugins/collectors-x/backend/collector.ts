/**
 * X (Twitter) 纯 HTTP GraphQL 采集器：
 * - `auth_token` 与 `ct0`（以及可选代理地址）加密存入 `cosmos.secrets`，永不回显明文或落入 SQLite/日志；
 * - 支持 `For You`（`HomeTimeline`）与 `Following`（`HomeLatestTimeline`）双流，自动将图片与视频封面缓存到 `cosmos.media`；
 * - 强制防风控护栏：默认与最小轮询间隔均 ≥30 分钟；遇到 401/403/429 或错误码 226/32/64/88/326 立即熔断暂停，
 *   标记清晰错误并在定时/手动采集直接跳过，绝不死循环重试，直至用户重新同步凭据。
 */

import {createHash} from "node:crypto";

import type {ProxySetting} from "@notnotype/nb-host/network";

import type {CosmosMediaService} from "cosmos/plugins/media/shared/contracts";
import type {CosmosNetworkService} from "cosmos/plugins/network/shared/contracts";
import type {CosmosSecretsService} from "cosmos/plugins/secrets/shared/contracts";
import type {CosmosSettingsService} from "cosmos/plugins/settings/shared/contracts";
import {computeContentFingerprint, deriveExternalKey} from "cosmos/plugins/storage/backend/keys";
import type {CosmosStorageService} from "cosmos/plugins/storage/shared/contracts";
import {defaultHostClassifier} from "cosmos/shared/host-guard";
import {newId} from "cosmos/shared/ids";
import type {ItemMediaRef, XPlatformMeta} from "cosmos/shared/item-meta";

import {
    DEFAULT_X_API_BASE,
    DEFAULT_X_INTERVAL_MINUTES,
    MIN_X_INTERVAL_MINUTES,
    X_SECRET_REF,
    X_SETTING_KEYS,
} from "../shared/contracts";
import type {
    CosmosXService,
    XCollectResult,
    XConfigPatch,
    XCredentialsInput,
    XProbeResult,
    XStatusView,
    XStreamCollectResult,
    XStreamKind,
    XStreamView,
} from "../shared/contracts";
import {
    buildXTimelineUrl,
    DEFAULT_HOME_LATEST_TIMELINE_QUERY_ID,
    DEFAULT_HOME_TIMELINE_QUERY_ID,
    findXRiskError,
    parseXTimelineResponse,
    X_WEB_BEARER_TOKEN,
} from "./graphql";

export interface XCollectorDeps {
    readonly storage: CosmosStorageService;
    readonly secrets: CosmosSecretsService;
    readonly network: CosmosNetworkService;
    readonly media: CosmosMediaService;
    readonly settings: CosmosSettingsService;
    readonly clock: {now(): number};
    readonly report: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
    readonly minManualIntervalMs?: number;
}

interface StoredXSession {
    readonly authToken: string;
    readonly ct0: string;
    readonly proxyUrl?: string | null;
    readonly updatedAt: number;
}

interface XMetaState {
    screenName: string | null;
    proxyHost: string | null;
    hasProxy: boolean;
    intervalMinutes: number;
    paused: boolean;
    pausedCode: string | null;
    pausedReason: string | null;
    pausedAt: number | null;
}

interface SourceRow {
    id: string;
    name: string;
    enabled: number;
    config_json: string;
    schedule_interval_ms: number | null;
    last_run_at: number | null;
    last_error: string | null;
}

const DEFAULT_META: XMetaState = {
    screenName: null,
    proxyHost: null,
    hasProxy: false,
    intervalMinutes: DEFAULT_X_INTERVAL_MINUTES,
    paused: false,
    pausedCode: null,
    pausedReason: null,
    pausedAt: null,
};

const X_USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const PAUSED_ERROR_PREFIX = "登录态失效/触发风控，请重新同步";

function sha256(value: string): string {
    return createHash("sha256").update(value, "utf8").digest("hex");
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function sanitizeProxyHost(raw: string | null | undefined): {proxyUrl: string | null; proxyHost: string | null} {
    if (raw === undefined || raw === null || raw.trim() === "") return {proxyUrl: null, proxyHost: null};
    let parsed: URL;
    try {
        parsed = new URL(raw.trim());
    } catch {
        throw new Error("代理地址格式无效，请使用 http:// 或 https://。");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("代理协议仅支持 http 或 https。");
    }
    // 展示用 host 去掉用户名密码，绝不回显代理凭据。
    return {proxyUrl: parsed.href, proxyHost: `${parsed.protocol}//${parsed.host}`};
}

function isRiskHttpStatus(status: number): boolean {
    return status === 401 || status === 403 || status === 429;
}

export function createXCollector(deps: XCollectorDeps): CosmosXService {
    const {storage, secrets, network, media, settings, clock} = deps;
    const db = storage.db;
    const minManualIntervalMs = deps.minManualIntervalMs ?? 2_000;
    const inFlight = new Map<string, Promise<XStreamCollectResult>>();
    const lastAttemptByStream = new Map<XStreamKind, number>();

    const selectMeta = db.query<{value_json: string}, []>(
        "SELECT value_json FROM connector_state WHERE namespace = 'x' AND key = 'meta'",
    );
    const upsertState = db.query(
        `INSERT INTO connector_state (namespace, key, value_json, version, updated_at) VALUES ('x', ?, ?, 1, ?)
         ON CONFLICT(namespace, key) DO UPDATE SET value_json = excluded.value_json, version = version + 1, updated_at = excluded.updated_at`,
    );
    const selectSources = db.query<SourceRow, []>(
        "SELECT id, name, enabled, config_json, schedule_interval_ms, last_run_at, last_error FROM sources WHERE kind = 'x' AND deleted_at IS NULL ORDER BY created_at, rowid",
    );
    const countItems = db.query<{n: number}, [string]>(
        "SELECT count(*) AS n FROM items WHERE source_id = ?",
    );

    const readMeta = (): XMetaState => {
        const row = selectMeta.get();
        if (row === null) return {...DEFAULT_META};
        try {
            const parsed = JSON.parse(row.value_json) as Partial<XMetaState>;
            return {
                ...DEFAULT_META,
                ...parsed,
                intervalMinutes: Math.max(MIN_X_INTERVAL_MINUTES, parsed.intervalMinutes ?? DEFAULT_X_INTERVAL_MINUTES),
            };
        } catch {
            return {...DEFAULT_META};
        }
    };

    const writeMeta = (patch: Partial<XMetaState>): XMetaState => {
        const next = {...readMeta(), ...patch};
        next.intervalMinutes = Math.max(MIN_X_INTERVAL_MINUTES, next.intervalMinutes);
        upsertState.run("meta", JSON.stringify(next), clock.now());
        return next;
    };

    const apiBase = (): string => {
        const configured = settings.get<string>(X_SETTING_KEYS.apiBase, DEFAULT_X_API_BASE).trim();
        return (configured === "" ? DEFAULT_X_API_BASE : configured).replace(/\/+$/u, "");
    };

    const timeoutMs = (): number => Math.max(2, settings.get<number>(X_SETTING_KEYS.requestTimeoutSeconds, 15)) * 1000;

    const queryIdFor = (stream: XStreamKind): string =>
        stream === "for_you"
            ? settings.get<string>(X_SETTING_KEYS.homeTimelineQueryId, DEFAULT_HOME_TIMELINE_QUERY_ID)
            : settings.get<string>(X_SETTING_KEYS.homeLatestTimelineQueryId, DEFAULT_HOME_LATEST_TIMELINE_QUERY_ID);

    const resolveAllowInternalOrigin = async (base: string): Promise<string | null> => {
        try {
            const parsed = new URL(base);
            return (await defaultHostClassifier(parsed.hostname)) ? parsed.origin : null;
        } catch {
            return null;
        }
    };

    const streamOfRow = (row: SourceRow): XStreamKind | null => {
        try {
            const parsed = JSON.parse(row.config_json) as {stream?: string};
            return parsed.stream === "for_you" || parsed.stream === "following" ? parsed.stream : null;
        } catch {
            return null;
        }
    };

    const findStreamSource = (stream: XStreamKind): SourceRow | null =>
        selectSources.all().find((row) => streamOfRow(row) === stream) ?? null;

    const ensureStreamSource = (stream: XStreamKind, enabledDefault = true): SourceRow => {
        const found = findStreamSource(stream);
        if (found !== null) return found;
        const meta = readMeta();
        const id = newId("src");
        const now = clock.now();
        const name = stream === "for_you" ? "X · For You" : "X · Following";
        db.query(
            `INSERT INTO sources (id, name, kind, enabled, config_json, secret_ref, schedule_interval_ms, created_at, updated_at)
             VALUES (?, ?, 'x', ?, ?, ?, ?, ?, ?)`,
        ).run(
            id,
            name,
            enabledDefault ? 1 : 0,
            JSON.stringify({stream}),
            X_SECRET_REF,
            meta.intervalMinutes * 60_000,
            now,
            now,
        );
        return selectSources.all().find((row) => row.id === id)!;
    };

    const readSession = async (): Promise<StoredXSession | null> => {
        const raw = await secrets.read(X_SECRET_REF);
        if (raw === null) return null;
        try {
            const parsed = JSON.parse(raw) as Partial<StoredXSession>;
            if (typeof parsed.authToken !== "string" || parsed.authToken.trim() === "" || typeof parsed.ct0 !== "string" || parsed.ct0.trim() === "") {
                return null;
            }
            return {
                authToken: parsed.authToken.trim(),
                ct0: parsed.ct0.trim(),
                proxyUrl: typeof parsed.proxyUrl === "string" && parsed.proxyUrl.trim() !== "" ? parsed.proxyUrl.trim() : null,
                updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : clock.now(),
            };
        } catch {
            return null;
        }
    };

    const xFetch = async (url: string, session: StoredXSession): Promise<Response> => {
        const override: ProxySetting | undefined = session.proxyUrl ? {mode: "custom", url: session.proxyUrl} : undefined;
        const headers: Record<string, string> = {
            authorization: `Bearer ${X_WEB_BEARER_TOKEN}`,
            "x-csrf-token": session.ct0,
            "x-twitter-auth-type": "OAuth2Session",
            "x-twitter-active-user": "yes",
            "x-twitter-client-language": "zh-cn",
            cookie: `auth_token=${session.authToken}; ct0=${session.ct0}`,
            "user-agent": X_USER_AGENT,
            referer: "https://x.com/home",
            accept: "application/json, text/plain, */*",
        };
        return network.fetchForChannel("x", override)(url, {headers, signal: AbortSignal.timeout(timeoutMs())});
    };

    /** 触发防风控熔断：立即暂停全部 X 采集流并写明温和提醒，严禁死循环重试。 */
    const tripCircuitBreaker = (code: string, detail: string): string => {
        const now = clock.now();
        const reason = `${PAUSED_ERROR_PREFIX}（${detail}）`;
        writeMeta({paused: true, pausedCode: code, pausedReason: reason, pausedAt: now});
        db.query("UPDATE sources SET last_error = ?, updated_at = ? WHERE kind = 'x' AND deleted_at IS NULL").run(reason, now);
        deps.report("cosmos.x.circuit-breaker-tripped", "X collector paused due to auth or anti-bot guard", {code});
        return reason;
    };

    const status: CosmosXService["status"] = async () => {
        const configured = await secrets.has(X_SECRET_REF);
        const meta = readMeta();
        const forYouRow = findStreamSource("for_you");
        const followingRow = findStreamSource("following");
        const toStreamView = (row: SourceRow, stream: XStreamKind): XStreamView => ({
            id: row.id,
            stream,
            name: row.name,
            enabled: row.enabled === 1,
            lastRunAt: row.last_run_at,
            lastError: row.last_error,
            itemCount: countItems.get(row.id)?.n ?? 0,
        });
        const streams: XStreamView[] = [
            ...(forYouRow === null ? [] : [toStreamView(forYouRow, "for_you")]),
            ...(followingRow === null ? [] : [toStreamView(followingRow, "following")]),
        ];
        return {
            configured,
            screenName: configured ? meta.screenName : null,
            hasProxy: configured && meta.hasProxy,
            proxyHost: configured ? meta.proxyHost : null,
            forYouEnabled: forYouRow === null ? true : forYouRow.enabled === 1,
            followingEnabled: followingRow === null ? true : followingRow.enabled === 1,
            intervalMinutes: meta.intervalMinutes,
            paused: meta.paused,
            pausedCode: meta.pausedCode,
            pausedReason: meta.pausedReason,
            pausedAt: meta.pausedAt,
            streams,
        };
    };

    const setCredentials: CosmosXService["setCredentials"] = async (input: XCredentialsInput) => {
        const authToken = input.authToken.trim();
        const ct0 = input.ct0.trim();
        if (authToken === "" || ct0 === "") {
            throw new Error("auth_token 与 ct0 均不能为空。");
        }
        const {proxyUrl, proxyHost} = sanitizeProxyHost(input.proxyUrl);
        const now = clock.now();
        // 凭据与可选代理地址加密入库，绝不写进 SQLite 或日志。
        const payload: StoredXSession = {authToken, ct0, proxyUrl, updatedAt: now};
        await secrets.put(X_SECRET_REF, JSON.stringify(payload));
        // 重新配置凭据后自动解除之前的熔断状态。
        writeMeta({
            hasProxy: proxyUrl !== null,
            proxyHost,
            paused: false,
            pausedCode: null,
            pausedReason: null,
            pausedAt: null,
        });
        ensureStreamSource("for_you", true);
        ensureStreamSource("following", true);
        db.query("UPDATE sources SET last_error = NULL, updated_at = ? WHERE kind = 'x' AND deleted_at IS NULL").run(now);
        return status();
    };

    const clearCredentials: CosmosXService["clearCredentials"] = async () => {
        await secrets.delete(X_SECRET_REF);
        writeMeta({
            screenName: null,
            hasProxy: false,
            proxyHost: null,
            paused: false,
            pausedCode: null,
            pausedReason: null,
            pausedAt: null,
        });
        db.query("UPDATE sources SET last_error = NULL, updated_at = ? WHERE kind = 'x' AND deleted_at IS NULL").run(clock.now());
        return {configured: false as const};
    };

    const updateConfig: CosmosXService["updateConfig"] = async (patch: XConfigPatch) => {
        const now = clock.now();
        const nextInterval = patch.intervalMinutes === undefined
            ? readMeta().intervalMinutes
            : Math.max(MIN_X_INTERVAL_MINUTES, Math.min(1440, patch.intervalMinutes));
        writeMeta({intervalMinutes: nextInterval});
        if (patch.forYouEnabled !== undefined) {
            const row = ensureStreamSource("for_you", patch.forYouEnabled);
            db.query("UPDATE sources SET enabled = ?, schedule_interval_ms = ?, updated_at = ? WHERE id = ?")
                .run(patch.forYouEnabled ? 1 : 0, nextInterval * 60_000, now, row.id);
        }
        if (patch.followingEnabled !== undefined) {
            const row = ensureStreamSource("following", patch.followingEnabled);
            db.query("UPDATE sources SET enabled = ?, schedule_interval_ms = ?, updated_at = ? WHERE id = ?")
                .run(patch.followingEnabled ? 1 : 0, nextInterval * 60_000, now, row.id);
        }
        if (patch.intervalMinutes !== undefined) {
            db.query("UPDATE sources SET schedule_interval_ms = ?, updated_at = ? WHERE kind = 'x' AND deleted_at IS NULL")
                .run(nextInterval * 60_000, now);
        }
        return status();
    };

    const probe: CosmosXService["probe"] = async () => {
        const started = Date.now();
        const session = await readSession();
        if (session === null) {
            return {ok: false, configured: false, loggedIn: false, screenName: null, latencyMs: Date.now() - started, status: "unconfigured", paused: false, message: "尚未配置 X 登录凭据"};
        }
        try {
            const response = await xFetch(`${apiBase()}/i/api/1.1/account/settings.json`, session);
            const latencyMs = Date.now() - started;
            if (isRiskHttpStatus(response.status)) {
                await response.body?.cancel();
                const reason = tripCircuitBreaker(`http_${String(response.status)}`, `HTTP ${String(response.status)}`);
                return {ok: false, configured: true, loggedIn: false, screenName: readMeta().screenName, latencyMs, status: "risk_paused", paused: true, message: reason};
            }
            if (!response.ok) {
                await response.body?.cancel();
                return {ok: false, configured: true, loggedIn: false, screenName: readMeta().screenName, latencyMs, status: "auth_failed", paused: readMeta().paused, message: `X 接口返回 HTTP ${String(response.status)}`};
            }
            const json = await response.json() as unknown;
            const risk = findXRiskError(json);
            if (risk !== null) {
                const reason = tripCircuitBreaker(`x_${String(risk.code)}`, `错误码 ${String(risk.code)}`);
                return {ok: false, configured: true, loggedIn: false, screenName: readMeta().screenName, latencyMs, status: "risk_paused", paused: true, message: reason};
            }
            const rec = asRecord(json);
            const screenName = asString(rec?.["screen_name"]);
            if (screenName !== null) {
                writeMeta({screenName: screenName.startsWith("@") ? screenName : `@${screenName}`});
            }
            const display = readMeta().screenName;
            return {
                ok: true,
                configured: true,
                loggedIn: true,
                screenName: display,
                latencyMs,
                status: "ok",
                paused: false,
                message: display ? `登录态有效（${display}）` : "登录态有效",
            } satisfies XProbeResult;
        } catch (error) {
            return {
                ok: false,
                configured: true,
                loggedIn: false,
                screenName: readMeta().screenName,
                latencyMs: Date.now() - started,
                status: "network_error",
                paused: readMeta().paused,
                message: `连接 X 失败（${error instanceof Error ? error.name : "network_error"}）`,
            };
        }
    };

    const collectStream = async (stream: XStreamKind, trigger: "manual" | "schedule"): Promise<XStreamCollectResult> => {
        const running = inFlight.get(stream);
        if (running !== undefined) return running;
        const task = (async (): Promise<XStreamCollectResult> => {
            const skipped = (reason: string): XStreamCollectResult => ({stream, status: "skipped", reason, fetched: 0, created: 0, updated: 0, duplicates: 0});
            const pausedResult = (reason: string): XStreamCollectResult => ({stream, status: "paused", reason, fetched: 0, created: 0, updated: 0, duplicates: 0});
            const failed = (reason: string): XStreamCollectResult => ({stream, status: "failed", reason, fetched: 0, created: 0, updated: 0, duplicates: 0});

            const meta = readMeta();
            if (meta.paused) {
                return pausedResult(meta.pausedCode ?? "risk_paused");
            }
            const source = ensureStreamSource(stream, true);
            const now = clock.now();
            const lastAttempt = lastAttemptByStream.get(stream);
            if (trigger === "manual" && lastAttempt !== undefined && now - lastAttempt < minManualIntervalMs) {
                return skipped("rate_limited");
            }
            const session = await readSession();
            if (session === null) {
                db.query("UPDATE sources SET last_error = ?, updated_at = ? WHERE id = ?").run("尚未配置 X 登录凭据", now, source.id);
                return failed("unconfigured");
            }
            lastAttemptByStream.set(stream, now);

            const runId = newId("run");
            db.query("INSERT INTO ingest_runs (id, source_id, trigger_kind, status, started_at) VALUES (?, ?, ?, 'running', ?)")
                .run(runId, source.id, trigger, now);

            const finishRun = (runStatus: "succeeded" | "failed", fields: {fetched?: number; created?: number; updated?: number; duplicates?: number; errorCode?: string | null; errorMessage?: string | null}): void => {
                const finishedAt = clock.now();
                db.query(
                    `UPDATE ingest_runs SET status = ?, fetched_count = ?, created_count = ?, updated_count = ?, duplicate_count = ?,
                        error_code = ?, error_message = ?, finished_at = ? WHERE id = ?`,
                ).run(runStatus, fields.fetched ?? 0, fields.created ?? 0, fields.updated ?? 0, fields.duplicates ?? 0, fields.errorCode ?? null, fields.errorMessage ?? null, finishedAt, runId);
                db.query("UPDATE sources SET last_run_at = ?, last_error = ?, updated_at = ? WHERE id = ?")
                    .run(finishedAt, runStatus === "failed" ? (fields.errorMessage ?? fields.errorCode ?? "failed") : null, finishedAt, source.id);
            };

            try {
                const url = buildXTimelineUrl({
                    apiBase: apiBase(),
                    stream,
                    queryId: queryIdFor(stream),
                    count: 20,
                });
                const response = await xFetch(url, session);
                if (isRiskHttpStatus(response.status)) {
                    await response.body?.cancel();
                    const code = `http_${String(response.status)}`;
                    const reason = tripCircuitBreaker(code, `HTTP ${String(response.status)}`);
                    finishRun("failed", {errorCode: code, errorMessage: reason});
                    return pausedResult(code);
                }
                if (!response.ok) {
                    await response.body?.cancel();
                    const code = `http_${String(response.status)}`;
                    finishRun("failed", {errorCode: code, errorMessage: `X GraphQL 返回 HTTP ${String(response.status)}`});
                    return failed(code);
                }

                const json = await response.json() as unknown;
                const parsed = parseXTimelineResponse(json, stream);
                if (!parsed.ok) {
                    const code = `x_${String(parsed.riskCode)}`;
                    const reason = tripCircuitBreaker(code, `风控码 ${String(parsed.riskCode)}`);
                    finishRun("failed", {errorCode: code, errorMessage: reason});
                    return pausedResult(code);
                }

                const allowInternalOrigin = await resolveAllowInternalOrigin(apiBase());
                const prepared: Array<{
                    readonly tweet: (typeof parsed.tweets)[number];
                    readonly mediaRefs: readonly ItemMediaRef[];
                }> = [];

                for (const tweet of parsed.tweets) {
                    const mediaRefs: ItemMediaRef[] = [];
                    for (const entry of tweet.mediaUrls.slice(0, 4)) {
                        const res = await media.ingestImage({
                            url: entry.url,
                            referer: "https://x.com/",
                            kind: mediaRefs.length === 0 && entry.kind === "image" ? "cover" : entry.kind,
                            allowInternalOrigin,
                        });
                        if (res.ok) mediaRefs.push(res.media);
                    }
                    prepared.push({tweet, mediaRefs});
                }

                let created = 0;
                let updated = 0;
                let duplicates = 0;
                const selectExisting = db.query<{id: string; story_id: string | null}, [string, string]>(
                    "SELECT id, story_id FROM items WHERE source_id = ? AND external_key = ?",
                );
                const insertStory = db.query(
                    `INSERT INTO stories (id, title, summary, kind, producer, latest_activity_at, created_at, updated_at, primary_item_id)
                     VALUES (?, ?, ?, 'document', 'system', ?, ?, ?, ?)`,
                );
                const insertRaw = db.query(
                    "INSERT OR IGNORE INTO raw_items (id, source_id, external_key, idempotency_key, raw_excerpt, captured_at) VALUES (?, ?, ?, ?, ?, ?)",
                );
                const writeNow = clock.now();

                for (const {tweet, mediaRefs} of prepared) {
                    const firstLine = tweet.text.split(/\r?\n/u)[0]!.trim();
                    const title = `${tweet.authorName}：${firstLine.slice(0, 68)}`;
                    const contentParts = [tweet.text];
                    if (tweet.quotedTweet !== null) {
                        contentParts.push(`引用 ${tweet.quotedTweet.authorName} (${tweet.quotedTweet.authorHandle})：\n${tweet.quotedTweet.text}`);
                    }
                    const fullContent = contentParts.join("\n\n");
                    const externalKey = deriveExternalKey({externalId: `tweet:${tweet.tweetId}`, webUrl: tweet.webUrl});
                    const fingerprint = computeContentFingerprint({
                        title,
                        summary: tweet.text.slice(0, 280),
                        contentText: fullContent,
                        webUrl: tweet.webUrl,
                        contentKind: "tweet",
                        authorName: tweet.authorName,
                    });
                    const platformMeta: XPlatformMeta = {
                        platform: "x",
                        feedType: stream,
                        tweetId: tweet.tweetId,
                        authorHandle: tweet.authorHandle,
                        likes: tweet.likes,
                        retweets: tweet.retweets,
                        replies: tweet.replies,
                        views: tweet.views,
                        quotedTweet: tweet.quotedTweet,
                    };

                    storage.transaction(() => {
                        const existing = selectExisting.get(source.id, externalKey);
                        const itemId = existing?.id ?? newId("item");
                        let storyId = existing?.story_id ?? null;
                        if (existing === null) {
                            storyId = newId("story");
                            insertStory.run(storyId, title, tweet.text.slice(0, 280), tweet.publishedAt ?? writeNow, writeNow, writeNow, itemId);
                        }
                        const res = storage.upsertItemWithFts({
                            id: itemId,
                            sourceId: source.id,
                            storyId,
                            externalKey,
                            contentFingerprint: fingerprint,
                            sourceKind: "x",
                            contentKind: "tweet",
                            title,
                            summary: tweet.text.slice(0, 280),
                            contentText: fullContent,
                            webUrl: tweet.webUrl,
                            authorName: tweet.authorName,
                            authorHandle: tweet.authorHandle,
                            mediaJson: mediaRefs.length > 0 ? JSON.stringify(mediaRefs) : null,
                            platformMetaJson: JSON.stringify(platformMeta),
                            publishedAt: tweet.publishedAt,
                            capturedAt: writeNow,
                            updatedAt: writeNow,
                        });
                        if (res.created) created += 1;
                        else if (res.changed) updated += 1;
                        else {
                            duplicates += 1;
                            return;
                        }
                        insertRaw.run(newId("raw"), source.id, externalKey, sha256(`${source.id}\u001f${externalKey}\u001f${fingerprint}`), tweet.text.slice(0, 280), writeNow);
                    });
                }

                finishRun("succeeded", {fetched: parsed.tweets.length, created, updated, duplicates});
                return {stream, status: "succeeded", reason: null, fetched: parsed.tweets.length, created, updated, duplicates};
            } catch (error) {
                const reason = error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network_error";
                finishRun("failed", {errorCode: reason, errorMessage: `请求 X 失败（${reason}）`});
                deps.report("cosmos.x.collect-failed", "X collection failed", {stream, reason});
                return failed(reason);
            }
        })().finally(() => inFlight.delete(stream));
        inFlight.set(stream, task);
        return task;
    };

    const collect: CosmosXService["collect"] = async (target = "all", trigger = "manual") => {
        const meta = readMeta();
        if (meta.paused) {
            return {status: "paused", reason: meta.pausedCode ?? "risk_paused", streams: []};
        }
        const targets: XStreamKind[] = [];
        if (target === "for_you" || target === "following") {
            targets.push(target);
        } else {
            const forYouRow = findStreamSource("for_you");
            const followingRow = findStreamSource("following");
            if (forYouRow === null || forYouRow.enabled === 1) targets.push("for_you");
            if (followingRow === null || followingRow.enabled === 1) targets.push("following");
        }
        if (targets.length === 0) {
            return {status: "skipped", reason: "no_enabled_streams", streams: []};
        }
        const results: XStreamCollectResult[] = [];
        for (const stream of targets) {
            const result = await collectStream(stream, trigger);
            results.push(result);
            // 一旦触发风控熔断，立刻中止剩余流采集，不继续发请求。
            if (result.status === "paused") break;
        }
        if (results.some((r) => r.status === "paused")) {
            return {status: "paused", reason: results.find((r) => r.status === "paused")?.reason ?? "risk_paused", streams: results};
        }
        const anySucceeded = results.some((r) => r.status === "succeeded");
        const anyFailed = results.some((r) => r.status === "failed");
        return {
            status: anySucceeded ? "succeeded" : anyFailed ? "failed" : "skipped",
            reason: anyFailed ? (results.find((r) => r.status === "failed")?.reason ?? null) : null,
            streams: results,
        };
    };

    const dueStreams = async (): Promise<XStreamKind[]> => {
        if (readMeta().paused) return [];
        if (!(await secrets.has(X_SECRET_REF))) return [];
        const now = clock.now();
        const due: XStreamKind[] = [];
        for (const row of selectSources.all()) {
            if (row.enabled !== 1) continue;
            const stream = streamOfRow(row);
            if (stream === null) continue;
            const interval = Math.max(MIN_X_INTERVAL_MINUTES * 60_000, row.schedule_interval_ms ?? DEFAULT_X_INTERVAL_MINUTES * 60_000);
            if ((row.last_run_at ?? 0) + interval <= now) due.push(stream);
        }
        return due;
    };

    const collectDue: CosmosXService["collectDue"] = async () => {
        const streams = await dueStreams();
        if (streams.length === 0) return {status: "skipped", reason: readMeta().paused ? "paused" : "not_due", streams: []};
        const results: XStreamCollectResult[] = [];
        for (const stream of streams) {
            const result = await collectStream(stream, "schedule");
            results.push(result);
            if (result.status === "paused") break;
        }
        if (results.some((r) => r.status === "paused")) {
            return {status: "paused", reason: results.find((r) => r.status === "paused")?.reason ?? "risk_paused", streams: results};
        }
        const anySucceeded = results.some((r) => r.status === "succeeded");
        const anyFailed = results.some((r) => r.status === "failed");
        return {
            status: anySucceeded ? "succeeded" : anyFailed ? "failed" : "skipped",
            reason: anyFailed ? (results.find((r) => r.status === "failed")?.reason ?? null) : null,
            streams: results,
        };
    };

    return {
        status,
        updateConfig,
        setCredentials,
        clearCredentials,
        probe,
        collect,
        collectDue,
        hasDue: async () => (await dueStreams()).length > 0,
    };
}
