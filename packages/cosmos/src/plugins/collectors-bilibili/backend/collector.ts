/**
 * B 站纯 HTTP 采集器：页内二维码扫码登录、WBI 按日缓存签名、首页推荐流与关注动态流采集、
 * 防盗链封面入库 `cosmos.media` 与官方 AI 视频总结拉取。
 *
 * 安全约束：
 * - `SESSDATA` / `bili_jct` / `buvid3` / `refresh_token` / 真实 UID 只加密存于 `cosmos.secrets`；
 * - SQLite（`sources` / `connector_state` / `items`）、诊断日志与 HTTP 响应只出现昵称与脱敏 UID；
 * - 遇到未登录（`-101`）或 HTTP 401/403 时标记清晰错误并进入退避，严禁高频死循环重试。
 */

import {createHash} from "node:crypto";

import type {CosmosMediaService} from "cosmos/plugins/media/shared/contracts";
import type {CosmosNetworkService} from "cosmos/plugins/network/shared/contracts";
import type {CosmosSecretsService} from "cosmos/plugins/secrets/shared/contracts";
import type {CosmosSettingsService} from "cosmos/plugins/settings/shared/contracts";
import {computeContentFingerprint, deriveExternalKey} from "cosmos/plugins/storage/backend/keys";
import type {CosmosStorageService} from "cosmos/plugins/storage/shared/contracts";
import {defaultHostClassifier} from "cosmos/shared/host-guard";
import {maskTail, newId} from "cosmos/shared/ids";
import type {BilibiliPlatformMeta, ItemMediaRef} from "cosmos/shared/item-meta";

import {
    BILIBILI_SECRET_REF,
    BILIBILI_SETTING_KEYS,
    DEFAULT_BILIBILI_API_BASE,
    DEFAULT_BILIBILI_INTERVAL_MINUTES,
    DEFAULT_BILIBILI_PASSPORT_BASE,
    MIN_BILIBILI_INTERVAL_MINUTES,
} from "../shared/contracts";
import type {
    BilibiliCollectResult,
    BilibiliConfigPatch,
    BilibiliProbeResult,
    BilibiliQrCodeView,
    BilibiliQrPollView,
    BilibiliStatusView,
    BilibiliStreamCollectResult,
    BilibiliStreamKind,
    BilibiliStreamView,
    CosmosBilibiliService,
} from "../shared/contracts";
import {renderQrSvg} from "./qr-svg";
import {
    buildBilibiliCookieHeader,
    extractBilibiliSessionFromPoll,
    extractWbiKeyFromUrl,
    signWbiParams,
} from "./wbi";
import type {BilibiliSessionCookies} from "./wbi";

export interface BilibiliCollectorDeps {
    readonly storage: CosmosStorageService;
    readonly secrets: CosmosSecretsService;
    readonly network: CosmosNetworkService;
    readonly media: CosmosMediaService;
    readonly settings: CosmosSettingsService;
    readonly clock: {now(): number};
    readonly report: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
    readonly minManualIntervalMs?: number;
}

interface BilibiliMetaState {
    nickname: string | null;
    maskedUid: string | null;
    fetchAiSummary: boolean;
    intervalMinutes: number;
    wbiDay: string | null;
    wbiImgKey: string | null;
    wbiSubKey: string | null;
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

interface StreamHttpState {
    failures: number;
    nextAttemptAt: number | null;
    lastAttemptAt: number | null;
}

interface NormalizedBiliItem {
    readonly externalKey: string;
    readonly contentKind: "video" | "dynamic";
    readonly title: string;
    readonly summary: string;
    readonly contentText: string;
    readonly webUrl: string;
    readonly authorName: string | null;
    readonly publishedAt: number | null;
    readonly coverUrls: readonly string[];
    readonly bvid: string | null;
    readonly aid: number | null;
    readonly cid: number | null;
    readonly upMid: number | null;
    readonly durationSeconds: number | null;
    readonly views: number | null;
    readonly likes: number | null;
}

const DEFAULT_META: BilibiliMetaState = {
    nickname: null,
    maskedUid: null,
    fetchAiSummary: true,
    intervalMinutes: DEFAULT_BILIBILI_INTERVAL_MINUTES,
    wbiDay: null,
    wbiImgKey: null,
    wbiSubKey: null,
};
const EMPTY_STREAM_STATE: StreamHttpState = {failures: 0, nextAttemptAt: null, lastAttemptAt: null};
const BILI_USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAX_AI_SUMMARY_PER_RUN = 5;
const QR_TTL_MS = 180_000;
const BACKOFF_BASE_MS = 120_000;
const BACKOFF_CAP_MS = 6 * 3_600_000;

function sha256(value: string): string {
    return createHash("sha256").update(value, "utf8").digest("hex");
}

function utcDay(ms: number): string {
    return new Date(ms).toISOString().slice(0, 10);
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function asNumber(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) return parsed;
    }
    return null;
}

function normalizeImageUrl(raw: string | null): string | null {
    if (raw === null) return null;
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    if (trimmed.startsWith("//")) return `https:${trimmed}`;
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
    return null;
}

function parseDurationText(raw: unknown): number | null {
    const num = asNumber(raw);
    if (num !== null) return Math.max(0, Math.round(num));
    const text = asString(raw);
    if (text === null) return null;
    const parts = text.split(":").map((part) => Number(part));
    if (parts.some((part) => !Number.isFinite(part) || part < 0)) return null;
    if (parts.length === 2) return parts[0]! * 60 + parts[1]!;
    if (parts.length === 3) return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
    return null;
}

function formatDuration(seconds: number | null): string {
    if (seconds === null || seconds <= 0) return "";
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins)}:${String(secs).padStart(2, "0")}`;
}

export function createBilibiliCollector(deps: BilibiliCollectorDeps): CosmosBilibiliService {
    const {storage, secrets, network, media, settings, clock} = deps;
    const db = storage.db;
    const minManualIntervalMs = deps.minManualIntervalMs ?? 2_000;
    const inFlight = new Map<string, Promise<BilibiliStreamCollectResult>>();

    const selectMeta = db.query<{value_json: string}, []>(
        "SELECT value_json FROM connector_state WHERE namespace = 'bilibili' AND key = 'meta'",
    );
    const upsertState = db.query(
        `INSERT INTO connector_state (namespace, key, value_json, version, updated_at) VALUES ('bilibili', ?, ?, 1, ?)
         ON CONFLICT(namespace, key) DO UPDATE SET value_json = excluded.value_json, version = version + 1, updated_at = excluded.updated_at`,
    );
    const selectStreamState = db.query<{value_json: string}, [string]>(
        "SELECT value_json FROM connector_state WHERE namespace = 'bilibili' AND key = ?",
    );
    const selectSources = db.query<SourceRow, []>(
        "SELECT id, name, enabled, config_json, schedule_interval_ms, last_run_at, last_error FROM sources WHERE kind = 'bilibili' AND deleted_at IS NULL ORDER BY created_at, rowid",
    );
    const countItems = db.query<{n: number}, [string]>(
        "SELECT count(*) AS n FROM items WHERE source_id = ?",
    );

    const readMeta = (): BilibiliMetaState => {
        const row = selectMeta.get();
        if (row === null) return {...DEFAULT_META};
        try {
            return {...DEFAULT_META, ...(JSON.parse(row.value_json) as Partial<BilibiliMetaState>)};
        } catch {
            return {...DEFAULT_META};
        }
    };

    const writeMeta = (patch: Partial<BilibiliMetaState>): BilibiliMetaState => {
        const next = {...readMeta(), ...patch};
        upsertState.run("meta", JSON.stringify(next), clock.now());
        return next;
    };

    const readStreamState = (stream: BilibiliStreamKind): StreamHttpState => {
        const row = selectStreamState.get(`stream:${stream}`);
        if (row === null) return {...EMPTY_STREAM_STATE};
        try {
            return {...EMPTY_STREAM_STATE, ...(JSON.parse(row.value_json) as Partial<StreamHttpState>)};
        } catch {
            return {...EMPTY_STREAM_STATE};
        }
    };

    const writeStreamState = (stream: BilibiliStreamKind, state: StreamHttpState): void => {
        upsertState.run(`stream:${stream}`, JSON.stringify(state), clock.now());
    };

    const passportBase = (): string => {
        const configured = settings.get<string>(BILIBILI_SETTING_KEYS.passportBase, DEFAULT_BILIBILI_PASSPORT_BASE).trim();
        return (configured === "" ? DEFAULT_BILIBILI_PASSPORT_BASE : configured).replace(/\/+$/u, "");
    };

    const apiBase = (): string => {
        const configured = settings.get<string>(BILIBILI_SETTING_KEYS.apiBase, DEFAULT_BILIBILI_API_BASE).trim();
        return (configured === "" ? DEFAULT_BILIBILI_API_BASE : configured).replace(/\/+$/u, "");
    };

    const timeoutMs = (): number => Math.max(2, settings.get<number>(BILIBILI_SETTING_KEYS.requestTimeoutSeconds, 15)) * 1000;

    const resolveAllowInternalOrigin = async (base: string): Promise<string | null> => {
        try {
            const parsed = new URL(base);
            return (await defaultHostClassifier(parsed.hostname)) ? parsed.origin : null;
        } catch {
            return null;
        }
    };

    const streamOfRow = (row: SourceRow): BilibiliStreamKind | null => {
        try {
            const parsed = JSON.parse(row.config_json) as {stream?: string};
            return parsed.stream === "rcmd" || parsed.stream === "dynamic" ? parsed.stream : null;
        } catch {
            return null;
        }
    };

    const ensureStreamSource = (stream: BilibiliStreamKind, enabledDefault = true): SourceRow => {
        for (const row of selectSources.all()) {
            if (streamOfRow(row) === stream) return row;
        }
        const meta = readMeta();
        const id = newId("src");
        const now = clock.now();
        const name = stream === "rcmd" ? "B 站 · 首页推荐" : "B 站 · 关注动态";
        db.query(
            `INSERT INTO sources (id, name, kind, enabled, config_json, secret_ref, schedule_interval_ms, created_at, updated_at)
             VALUES (?, ?, 'bilibili', ?, ?, ?, ?, ?, ?)`,
        ).run(
            id,
            name,
            enabledDefault ? 1 : 0,
            JSON.stringify({stream}),
            BILIBILI_SECRET_REF,
            meta.intervalMinutes * 60_000,
            now,
            now,
        );
        return selectSources.all().find((row) => row.id === id)!;
    };

    const findStreamSource = (stream: BilibiliStreamKind): SourceRow | null =>
        selectSources.all().find((row) => streamOfRow(row) === stream) ?? null;

    const readSession = async (): Promise<BilibiliSessionCookies | null> => {
        const raw = await secrets.read(BILIBILI_SECRET_REF);
        if (raw === null) return null;
        try {
            const parsed = JSON.parse(raw) as Partial<BilibiliSessionCookies>;
            if (typeof parsed.sessdata !== "string" || parsed.sessdata.trim() === "") return null;
            return {
                sessdata: parsed.sessdata,
                biliJct: typeof parsed.biliJct === "string" ? parsed.biliJct : "",
                buvid3: typeof parsed.buvid3 === "string" ? parsed.buvid3 : "",
                ...(typeof parsed.buvid4 === "string" ? {buvid4: parsed.buvid4} : {}),
                dedeUserId: typeof parsed.dedeUserId === "string" ? parsed.dedeUserId : "",
                refreshToken: typeof parsed.refreshToken === "string" ? parsed.refreshToken : "",
                updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : clock.now(),
            };
        } catch {
            return null;
        }
    };

    const biliFetch = async (url: string, session: BilibiliSessionCookies | null): Promise<Response> => {
        const headers: Record<string, string> = {
            "user-agent": BILI_USER_AGENT,
            referer: "https://www.bilibili.com/",
            origin: "https://www.bilibili.com",
            accept: "application/json, text/plain, */*",
        };
        if (session !== null) {
            headers["cookie"] = buildBilibiliCookieHeader(session);
        }
        return network.fetchForChannel("bilibili")(url, {headers, signal: AbortSignal.timeout(timeoutMs())});
    };

    /** 调用 `/x/web-interface/nav` 校验登录态并顺手刷新当日 WBI 密钥。 */
    const fetchNav = async (session: BilibiliSessionCookies): Promise<{
        ok: boolean;
        httpStatus: number;
        loggedIn: boolean;
        nickname: string | null;
        maskedUid: string | null;
        imgKey: string | null;
        subKey: string | null;
        message: string;
    }> => {
        const response = await biliFetch(`${apiBase()}/x/web-interface/nav`, session);
        if (!response.ok) {
            await response.body?.cancel();
            return {ok: false, httpStatus: response.status, loggedIn: false, nickname: null, maskedUid: null, imgKey: null, subKey: null, message: `HTTP ${String(response.status)}`};
        }
        const json = asRecord(await response.json());
        const code = asNumber(json?.["code"]) ?? -1;
        const data = asRecord(json?.["data"]);
        const wbiImg = asRecord(data?.["wbi_img"]);
        const imgUrl = asString(wbiImg?.["img_url"]);
        const subUrl = asString(wbiImg?.["sub_url"]);
        const imgKey = imgUrl === null ? null : extractWbiKeyFromUrl(imgUrl);
        const subKey = subUrl === null ? null : extractWbiKeyFromUrl(subUrl);
        if (imgKey !== null && subKey !== null) {
            writeMeta({wbiDay: utcDay(clock.now()), wbiImgKey: imgKey, wbiSubKey: subKey});
        }
        const isLogin = data?.["isLogin"] === true && code === 0;
        const nickname = asString(data?.["uname"]);
        const midRaw = asNumber(data?.["mid"]) ?? asString(data?.["mid"]);
        const maskedUid = midRaw === null ? (session.dedeUserId !== "" ? maskTail("uid", session.dedeUserId) : null) : maskTail("uid", String(midRaw));
        if (isLogin) {
            writeMeta({nickname, maskedUid});
        }
        return {
            ok: isLogin,
            httpStatus: 200,
            loggedIn: isLogin,
            nickname,
            maskedUid,
            imgKey,
            subKey,
            message: isLogin ? `已登录（${nickname ?? maskedUid ?? "B 站账号"}）` : (asString(json?.["message"]) ?? "登录态已失效，请重新扫码"),
        };
    };

    const ensureWbiKeys = async (session: BilibiliSessionCookies): Promise<{imgKey: string; subKey: string} | null> => {
        const today = utcDay(clock.now());
        const meta = readMeta();
        if (meta.wbiDay === today && meta.wbiImgKey !== null && meta.wbiSubKey !== null) {
            return {imgKey: meta.wbiImgKey, subKey: meta.wbiSubKey};
        }
        const nav = await fetchNav(session);
        if (nav.imgKey !== null && nav.subKey !== null) {
            return {imgKey: nav.imgKey, subKey: nav.subKey};
        }
        return null;
    };

    const fetchBuvid = async (session: BilibiliSessionCookies): Promise<BilibiliSessionCookies> => {
        if (session.buvid3 !== "") return session;
        try {
            const response = await biliFetch(`${apiBase()}/x/frontend/finger/spi`, session);
            if (!response.ok) return session;
            const json = asRecord(await response.json());
            const data = asRecord(json?.["data"]);
            const b3 = asString(data?.["b_3"]);
            const b4 = asString(data?.["b_4"]);
            if (b3 !== null) {
                return {...session, buvid3: b3, ...(b4 !== null ? {buvid4: b4} : {})};
            }
        } catch {
            // 获取 buvid 失败不影响主登录流程
        }
        return session;
    };

    const generateQrCode: CosmosBilibiliService["generateQrCode"] = async () => {
        const response = await biliFetch(`${passportBase()}/x/passport-login/web/qrcode/generate`, null);
        if (!response.ok) {
            await response.body?.cancel();
            throw new Error(`B 站二维码接口返回 HTTP ${String(response.status)}`);
        }
        const json = asRecord(await response.json());
        const data = asRecord(json?.["data"]);
        const url = asString(data?.["url"]);
        const qrcodeKey = asString(data?.["qrcode_key"]);
        if (asNumber(json?.["code"]) !== 0 || url === null || qrcodeKey === null) {
            throw new Error(asString(json?.["message"]) ?? "B 站二维码生成失败");
        }
        return {
            qrcodeKey,
            url,
            svg: renderQrSvg(url),
            expiresAt: clock.now() + QR_TTL_MS,
        } satisfies BilibiliQrCodeView;
    };

    const pollQrCode: CosmosBilibiliService["pollQrCode"] = async (qrcodeKey) => {
        const trimmed = qrcodeKey.trim();
        if (trimmed === "") {
            return {status: "error", loggedIn: false, nickname: null, maskedUid: null, message: "缺少二维码标识"};
        }
        const response = await biliFetch(
            `${passportBase()}/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(trimmed)}`,
            null,
        );
        if (!response.ok) {
            await response.body?.cancel();
            return {status: "error", loggedIn: false, nickname: null, maskedUid: null, message: `轮询失败（HTTP ${String(response.status)}）`};
        }
        const json = asRecord(await response.json());
        const data = asRecord(json?.["data"]);
        const code = asNumber(data?.["code"]) ?? asNumber(json?.["code"]) ?? -1;

        if (code === 86101) {
            return {status: "waiting", loggedIn: false, nickname: null, maskedUid: null, message: "请使用哔哩哔哩 App 扫码"};
        }
        if (code === 86090) {
            return {status: "scanned", loggedIn: false, nickname: null, maskedUid: null, message: "已扫码，请在手机上确认登录"};
        }
        if (code === 86038) {
            return {status: "expired", loggedIn: false, nickname: null, maskedUid: null, message: "二维码已过期，请重新生成"};
        }
        if (code !== 0) {
            return {status: "error", loggedIn: false, nickname: null, maskedUid: null, message: asString(data?.["message"]) ?? "扫码登录失败"};
        }

        const extracted = extractBilibiliSessionFromPoll(response, asString(data?.["url"]), asString(data?.["refresh_token"]), clock.now());
        if (extracted === null) {
            return {status: "error", loggedIn: false, nickname: null, maskedUid: null, message: "未从登录响应中解析到 SESSDATA"};
        }
        const enriched = await fetchBuvid(extracted);
        // 敏感登录凭据只进加密 SecretStore，绝不落 SQLite 或日志。
        await secrets.put(BILIBILI_SECRET_REF, JSON.stringify(enriched));

        let nickname: string | null = null;
        let maskedUid: string | null = enriched.dedeUserId !== "" ? maskTail("uid", enriched.dedeUserId) : null;
        try {
            const nav = await fetchNav(enriched);
            nickname = nav.nickname;
            maskedUid = nav.maskedUid ?? maskedUid;
        } catch {
            writeMeta({nickname, maskedUid});
        }
        // 登录成功后确保两条默认采集流就位
        ensureStreamSource("rcmd", true);
        ensureStreamSource("dynamic", true);
        // 清掉旧的认证失效错误
        db.query("UPDATE sources SET last_error = NULL, updated_at = ? WHERE kind = 'bilibili' AND deleted_at IS NULL").run(clock.now());
        writeStreamState("rcmd", {...EMPTY_STREAM_STATE});
        writeStreamState("dynamic", {...EMPTY_STREAM_STATE});

        return {
            status: "confirmed",
            loggedIn: true,
            nickname,
            maskedUid,
            message: `登录成功（${nickname ?? maskedUid ?? "B 站账号"}）`,
        } satisfies BilibiliQrPollView;
    };

    const probe: CosmosBilibiliService["probe"] = async () => {
        const started = Date.now();
        const session = await readSession();
        if (session === null) {
            return {ok: false, loggedIn: false, nickname: null, maskedUid: null, latencyMs: Date.now() - started, message: "尚未扫码登录 B 站"};
        }
        try {
            const nav = await fetchNav(session);
            return {
                ok: nav.ok,
                loggedIn: nav.loggedIn,
                nickname: nav.nickname,
                maskedUid: nav.maskedUid,
                latencyMs: Date.now() - started,
                message: nav.message,
            } satisfies BilibiliProbeResult;
        } catch (error) {
            return {
                ok: false,
                loggedIn: false,
                nickname: readMeta().nickname,
                maskedUid: readMeta().maskedUid,
                latencyMs: Date.now() - started,
                message: `连接 B 站失败（${error instanceof Error ? error.name : "network_error"}）`,
            };
        }
    };

    const logout: CosmosBilibiliService["logout"] = async () => {
        await secrets.delete(BILIBILI_SECRET_REF);
        writeMeta({nickname: null, maskedUid: null, wbiDay: null, wbiImgKey: null, wbiSubKey: null});
        return {loggedIn: false as const};
    };

    const fetchAiSummary = async (
        item: NormalizedBiliItem,
        session: BilibiliSessionCookies,
        wbiKeys: {imgKey: string; subKey: string},
    ): Promise<NonNullable<BilibiliPlatformMeta["aiSummary"]> | null> => {
        if (item.bvid === null || item.cid === null || item.upMid === null) return null;
        try {
            const query = signWbiParams({bvid: item.bvid, cid: item.cid, up_mid: item.upMid}, wbiKeys, clock.now());
            const response = await biliFetch(`${apiBase()}/x/web-interface/view/conclusion/get?${query}`, session);
            if (!response.ok) {
                await response.body?.cancel();
                return null;
            }
            const json = asRecord(await response.json());
            if (asNumber(json?.["code"]) !== 0) return null;
            const data = asRecord(json?.["data"]);
            const modelResult = asRecord(data?.["model_result"]);
            const summary = asString(modelResult?.["summary"]);
            const rawOutline = Array.isArray(modelResult?.["outline"]) ? modelResult["outline"] : [];
            const outline: {title: string; points: string[]}[] = [];
            for (const entry of rawOutline) {
                const section = asRecord(entry);
                const sectionTitle = asString(section?.["title"]);
                if (sectionTitle === null) continue;
                const rawParts = Array.isArray(section?.["part_outline"]) ? section["part_outline"] : [];
                const points = rawParts
                    .map((part) => asString(asRecord(part)?.["content"]))
                    .filter((point): point is string => point !== null);
                outline.push({title: sectionTitle, points});
            }
            if (summary === null && outline.length === 0) return null;
            return {summary: summary ?? outline[0]!.title, outline};
        } catch {
            return null;
        }
    };

    const parseRcmdItems = (rawItems: unknown[]): NormalizedBiliItem[] => {
        const out: NormalizedBiliItem[] = [];
        for (const raw of rawItems) {
            const item = asRecord(raw);
            if (item === null) continue;
            const bvid = asString(item["bvid"]);
            const aid = asNumber(item["id"]) ?? asNumber(item["aid"]);
            const cid = asNumber(item["cid"]);
            const title = asString(item["title"]);
            if (title === null || (bvid === null && aid === null)) continue;
            const owner = asRecord(item["owner"]);
            const stat = asRecord(item["stat"]);
            const rcmdReason = asRecord(item["rcmd_reason"]);
            const reasonText = asString(rcmdReason?.["content"]);
            const upName = asString(owner?.["name"]);
            const upMid = asNumber(owner?.["mid"]);
            const duration = asNumber(item["duration"]);
            const views = asNumber(stat?.["view"]);
            const likes = asNumber(stat?.["like"]);
            const pubdate = asNumber(item["pubdate"]);
            const cover = normalizeImageUrl(asString(item["pic"]));
            const desc = asString(item["desc"]) ?? "";
            const webUrl = bvid !== null ? `https://www.bilibili.com/video/${bvid}` : `https://www.bilibili.com/video/av${String(aid)}`;
            const summaryParts = [
                upName !== null ? `UP 主：${upName}` : null,
                duration !== null ? `时长 ${formatDuration(duration)}` : null,
                reasonText !== null ? `推荐理由：${reasonText}` : null,
                desc !== "" ? desc.slice(0, 180) : null,
            ].filter((part): part is string => part !== null);

            out.push({
                externalKey: bvid !== null ? `bvid:${bvid}` : `aid:${String(aid)}`,
                contentKind: "video",
                title,
                summary: summaryParts.join(" · ") || title,
                contentText: [desc, reasonText !== null ? `推荐理由：${reasonText}` : ""].filter((part) => part !== "").join("\n\n") || summaryParts.join(" · "),
                webUrl,
                authorName: upName,
                publishedAt: pubdate !== null ? pubdate * 1000 : null,
                coverUrls: cover === null ? [] : [cover],
                bvid,
                aid,
                cid,
                upMid,
                durationSeconds: duration,
                views,
                likes,
            });
        }
        return out;
    };

    const parseDynamicItems = (rawItems: unknown[]): NormalizedBiliItem[] => {
        const out: NormalizedBiliItem[] = [];
        for (const raw of rawItems) {
            const entry = asRecord(raw);
            if (entry === null) continue;
            const idStr = asString(entry["id_str"]);
            const modules = asRecord(entry["modules"]);
            const author = asRecord(modules?.["module_author"]);
            const dynamic = asRecord(modules?.["module_dynamic"]);
            const stat = asRecord(modules?.["module_stat"]);
            const major = asRecord(dynamic?.["major"]);
            const archive = asRecord(major?.["archive"]);
            const draw = asRecord(major?.["draw"]);
            const descObj = asRecord(dynamic?.["desc"]);
            const upName = asString(author?.["name"]);
            const upMid = asNumber(author?.["mid"]);
            const pubTs = asNumber(author?.["pub_ts"]);
            const descText = asString(descObj?.["text"]) ?? "";

            if (archive !== null) {
                const bvid = asString(archive["bvid"]);
                const aid = asNumber(archive["aid"]);
                const title = asString(archive["title"]);
                if (title === null || (bvid === null && idStr === null)) continue;
                const cover = normalizeImageUrl(asString(archive["cover"]));
                const archiveDesc = asString(archive["desc"]) ?? descText;
                const archiveStat = asRecord(archive["stat"]);
                const duration = parseDurationText(archive["duration_text"]);
                const views = asNumber(archiveStat?.["play"]);
                const likes = asNumber(asRecord(stat?.["like"])?.["count"]);
                const webUrl = bvid !== null ? `https://www.bilibili.com/video/${bvid}` : `https://t.bilibili.com/${idStr!}`;
                out.push({
                    externalKey: bvid !== null ? `bvid:${bvid}` : `dyn:${idStr!}`,
                    contentKind: "video",
                    title,
                    summary: (archiveDesc || `${upName ?? "UP 主"} 发布了新视频`).slice(0, 260),
                    contentText: [archiveDesc, descText !== archiveDesc ? descText : ""].filter((part) => part !== "").join("\n\n") || title,
                    webUrl,
                    authorName: upName,
                    publishedAt: pubTs !== null ? pubTs * 1000 : null,
                    coverUrls: cover === null ? [] : [cover],
                    bvid,
                    aid,
                    cid: asNumber(archive["cid"]),
                    upMid,
                    durationSeconds: duration,
                    views,
                    likes,
                });
                continue;
            }

            if (idStr !== null && descText !== "") {
                const drawItems = Array.isArray(draw?.["items"]) ? draw["items"] : [];
                const images = drawItems
                    .map((item) => normalizeImageUrl(asString(asRecord(item)?.["src"])))
                    .filter((href): href is string => href !== null)
                    .slice(0, 4);
                const firstLine = descText.split(/\r?\n/u)[0]!.trim().slice(0, 80);
                out.push({
                    externalKey: `dyn:${idStr}`,
                    contentKind: "dynamic",
                    title: firstLine || `${upName ?? "B 站动态"}`,
                    summary: descText.slice(0, 260),
                    contentText: descText,
                    webUrl: `https://t.bilibili.com/${idStr}`,
                    authorName: upName,
                    publishedAt: pubTs !== null ? pubTs * 1000 : null,
                    coverUrls: images,
                    bvid: null,
                    aid: null,
                    cid: null,
                    upMid,
                    durationSeconds: null,
                    views: null,
                    likes: asNumber(asRecord(stat?.["like"])?.["count"]),
                });
            }
        }
        return out;
    };

    const collectStream = async (stream: BilibiliStreamKind, trigger: "manual" | "schedule"): Promise<BilibiliStreamCollectResult> => {
        const running = inFlight.get(stream);
        if (running !== undefined) return running;
        const task = (async (): Promise<BilibiliStreamCollectResult> => {
            const skipped = (reason: string): BilibiliStreamCollectResult => ({stream, status: "skipped", reason, fetched: 0, created: 0, updated: 0, duplicates: 0});
            const failed = (reason: string): BilibiliStreamCollectResult => ({stream, status: "failed", reason, fetched: 0, created: 0, updated: 0, duplicates: 0});
            const source = ensureStreamSource(stream, true);
            const now = clock.now();
            const state = readStreamState(stream);
            if (trigger === "schedule" && state.nextAttemptAt !== null && state.nextAttemptAt > now) return skipped("backoff");
            if (trigger === "manual" && state.lastAttemptAt !== null && now - state.lastAttemptAt < minManualIntervalMs) return skipped("rate_limited");

            const session = await readSession();
            if (session === null) {
                db.query("UPDATE sources SET last_error = ?, updated_at = ? WHERE id = ?").run("尚未扫码登录 B 站", now, source.id);
                return failed("unauthenticated");
            }

            const runId = newId("run");
            db.query("INSERT INTO ingest_runs (id, source_id, trigger_kind, status, started_at) VALUES (?, ?, ?, 'running', ?)")
                .run(runId, source.id, trigger, now);

            const finishRun = (status: "succeeded" | "failed", fields: {fetched?: number; created?: number; updated?: number; duplicates?: number; errorCode?: string | null; errorMessage?: string | null}): void => {
                const finishedAt = clock.now();
                db.query(
                    `UPDATE ingest_runs SET status = ?, fetched_count = ?, created_count = ?, updated_count = ?, duplicate_count = ?,
                        error_code = ?, error_message = ?, finished_at = ? WHERE id = ?`,
                ).run(status, fields.fetched ?? 0, fields.created ?? 0, fields.updated ?? 0, fields.duplicates ?? 0, fields.errorCode ?? null, fields.errorMessage ?? null, finishedAt, runId);
                db.query("UPDATE sources SET last_run_at = ?, last_error = ?, updated_at = ? WHERE id = ?")
                    .run(finishedAt, status === "failed" ? (fields.errorMessage ?? fields.errorCode ?? "failed") : null, finishedAt, source.id);
            };

            const recordFail = (code: string, message: string): BilibiliStreamCollectResult => {
                const failures = state.failures + 1;
                const delay = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, failures - 1));
                writeStreamState(stream, {failures, nextAttemptAt: clock.now() + delay, lastAttemptAt: now});
                finishRun("failed", {errorCode: code, errorMessage: message});
                deps.report("cosmos.bilibili.collect-failed", "Bilibili collection failed", {stream, code, failures});
                return failed(code);
            };

            try {
                const wbiKeys = await ensureWbiKeys(session);
                if (wbiKeys === null) {
                    return recordFail("wbi_unavailable", "无法获取 B 站 WBI 签名密钥");
                }
                const endpoint = stream === "rcmd"
                    ? `${apiBase()}/x/web-interface/wbi/index/top/feed/rcmd?${signWbiParams({fresh_type: 4, feed_version: "V8", brush: 1, fresh_idx: 1, ps: 12}, wbiKeys, clock.now())}`
                    : `${apiBase()}/x/polymer/web-dynamic/v1/feed/all?type=all`;

                const response = await biliFetch(endpoint, session);
                if (response.status === 401 || response.status === 403) {
                    await response.body?.cancel();
                    return recordFail(`http_${String(response.status)}`, "登录态已失效，请重新扫码登录");
                }
                if (!response.ok) {
                    await response.body?.cancel();
                    return recordFail(`http_${String(response.status)}`, `B 站接口返回 HTTP ${String(response.status)}`);
                }

                const json = asRecord(await response.json());
                const code = asNumber(json?.["code"]) ?? -1;
                if (code === -101) {
                    return recordFail("auth_expired", "登录态已失效，请重新扫码登录");
                }
                if (code !== 0) {
                    return recordFail(`bili_${String(code)}`, asString(json?.["message"]) ?? `B 站接口返回错误码 ${String(code)}`);
                }

                const data = asRecord(json?.["data"]);
                const rawList = stream === "rcmd"
                    ? (Array.isArray(data?.["item"]) ? data["item"] : [])
                    : (Array.isArray(data?.["items"]) ? data["items"] : []);
                const parsed = stream === "rcmd" ? parseRcmdItems(rawList) : parseDynamicItems(rawList);

                const allowInternalOrigin = await resolveAllowInternalOrigin(apiBase());
                const meta = readMeta();
                let aiBudget = meta.fetchAiSummary ? MAX_AI_SUMMARY_PER_RUN : 0;

                const prepared: Array<{
                    readonly item: NormalizedBiliItem;
                    readonly mediaRefs: readonly ItemMediaRef[];
                    readonly aiSummary: BilibiliPlatformMeta["aiSummary"];
                }> = [];

                for (const item of parsed) {
                    const mediaRefs: ItemMediaRef[] = [];
                    for (const coverUrl of item.coverUrls.slice(0, 4)) {
                        const res = await media.ingestImage({
                            url: coverUrl,
                            referer: "https://www.bilibili.com/",
                            kind: mediaRefs.length === 0 ? "cover" : "image",
                            allowInternalOrigin,
                        });
                        if (res.ok) mediaRefs.push(res.media);
                    }

                    let aiSummary: BilibiliPlatformMeta["aiSummary"] = null;
                    if (aiBudget > 0 && item.bvid !== null && item.cid !== null && item.upMid !== null) {
                        const existing = db.query<{id: string}, [string, string]>(
                            "SELECT id FROM items WHERE source_id = ? AND external_key = ?",
                        ).get(source.id, item.externalKey);
                        if (existing === null) {
                            aiBudget -= 1;
                            aiSummary = await fetchAiSummary(item, session, wbiKeys);
                        }
                    }
                    prepared.push({item, mediaRefs, aiSummary});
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

                for (const {item, mediaRefs, aiSummary} of prepared) {
                    const aiParagraphs: string[] = [];
                    if (aiSummary !== null && aiSummary !== undefined) {
                        aiParagraphs.push(aiSummary.summary);
                        for (const section of aiSummary.outline) {
                            aiParagraphs.push(`${section.title}\n${section.points.map((point) => `• ${point}`).join("\n")}`);
                        }
                    }
                    const fullContent = [item.contentText, ...aiParagraphs].filter((part) => part.trim() !== "").join("\n\n");
                    const summaryText = aiSummary?.summary ?? item.summary;
                    const externalKey = deriveExternalKey({externalId: item.externalKey, webUrl: item.webUrl});
                    const fingerprint = computeContentFingerprint({
                        title: item.title,
                        summary: summaryText,
                        contentText: fullContent,
                        webUrl: item.webUrl,
                        contentKind: item.contentKind,
                        authorName: item.authorName,
                    });
                    const platformMeta: BilibiliPlatformMeta = {
                        platform: "bilibili",
                        feedType: stream,
                        bvid: item.bvid,
                        aid: item.aid,
                        cid: item.cid,
                        durationSeconds: item.durationSeconds,
                        views: item.views,
                        likes: item.likes,
                        upName: item.authorName,
                        aiSummary: aiSummary ?? null,
                    };

                    storage.transaction(() => {
                        const existing = selectExisting.get(source.id, externalKey);
                        const itemId = existing?.id ?? newId("item");
                        let storyId = existing?.story_id ?? null;
                        if (existing === null) {
                            storyId = newId("story");
                            insertStory.run(storyId, item.title, summaryText.slice(0, 300), item.publishedAt ?? writeNow, writeNow, writeNow, itemId);
                        }
                        const res = storage.upsertItemWithFts({
                            id: itemId,
                            sourceId: source.id,
                            storyId,
                            externalKey,
                            contentFingerprint: fingerprint,
                            sourceKind: "bilibili",
                            contentKind: item.contentKind,
                            title: item.title,
                            summary: summaryText.slice(0, 300),
                            contentText: fullContent,
                            webUrl: item.webUrl,
                            authorName: item.authorName,
                            mediaJson: mediaRefs.length > 0 ? JSON.stringify(mediaRefs) : null,
                            platformMetaJson: JSON.stringify(platformMeta),
                            publishedAt: item.publishedAt,
                            capturedAt: writeNow,
                            updatedAt: writeNow,
                        });
                        if (res.created) created += 1;
                        else if (res.changed) updated += 1;
                        else {
                            duplicates += 1;
                            return;
                        }
                        insertRaw.run(newId("raw"), source.id, externalKey, sha256(`${source.id}\u001f${externalKey}\u001f${fingerprint}`), summaryText.slice(0, 300), writeNow);
                    });
                }

                writeStreamState(stream, {failures: 0, nextAttemptAt: null, lastAttemptAt: now});
                finishRun("succeeded", {fetched: parsed.length, created, updated, duplicates});
                return {stream, status: "succeeded", reason: null, fetched: parsed.length, created, updated, duplicates};
            } catch (error) {
                const reason = error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network_error";
                return recordFail(reason, `请求 B 站失败（${reason}）`);
            }
        })().finally(() => inFlight.delete(stream));
        inFlight.set(stream, task);
        return task;
    };

    const status: CosmosBilibiliService["status"] = async () => {
        const loggedIn = await secrets.has(BILIBILI_SECRET_REF);
        const meta = readMeta();
        const rcmdRow = findStreamSource("rcmd");
        const dynamicRow = findStreamSource("dynamic");
        const toStreamView = (row: SourceRow, stream: BilibiliStreamKind): BilibiliStreamView => ({
            id: row.id,
            stream,
            name: row.name,
            enabled: row.enabled === 1,
            lastRunAt: row.last_run_at,
            lastError: row.last_error,
            itemCount: countItems.get(row.id)?.n ?? 0,
        });
        const streams: BilibiliStreamView[] = [
            ...(rcmdRow === null ? [] : [toStreamView(rcmdRow, "rcmd")]),
            ...(dynamicRow === null ? [] : [toStreamView(dynamicRow, "dynamic")]),
        ];
        return {
            loggedIn,
            nickname: loggedIn ? meta.nickname : null,
            maskedUid: loggedIn ? meta.maskedUid : null,
            rcmdEnabled: rcmdRow === null ? true : rcmdRow.enabled === 1,
            dynamicEnabled: dynamicRow === null ? true : dynamicRow.enabled === 1,
            fetchAiSummary: meta.fetchAiSummary,
            intervalMinutes: meta.intervalMinutes,
            streams,
        };
    };

    const updateConfig: CosmosBilibiliService["updateConfig"] = async (patch: BilibiliConfigPatch) => {
        const now = clock.now();
        const nextInterval = patch.intervalMinutes === undefined
            ? readMeta().intervalMinutes
            : Math.max(MIN_BILIBILI_INTERVAL_MINUTES, Math.min(1440, patch.intervalMinutes));
        writeMeta({
            ...(patch.fetchAiSummary === undefined ? {} : {fetchAiSummary: patch.fetchAiSummary}),
            intervalMinutes: nextInterval,
        });
        if (patch.rcmdEnabled !== undefined) {
            const row = ensureStreamSource("rcmd", patch.rcmdEnabled);
            db.query("UPDATE sources SET enabled = ?, schedule_interval_ms = ?, updated_at = ? WHERE id = ?")
                .run(patch.rcmdEnabled ? 1 : 0, nextInterval * 60_000, now, row.id);
        }
        if (patch.dynamicEnabled !== undefined) {
            const row = ensureStreamSource("dynamic", patch.dynamicEnabled);
            db.query("UPDATE sources SET enabled = ?, schedule_interval_ms = ?, updated_at = ? WHERE id = ?")
                .run(patch.dynamicEnabled ? 1 : 0, nextInterval * 60_000, now, row.id);
        }
        if (patch.intervalMinutes !== undefined) {
            db.query("UPDATE sources SET schedule_interval_ms = ?, updated_at = ? WHERE kind = 'bilibili' AND deleted_at IS NULL")
                .run(nextInterval * 60_000, now);
        }
        return status();
    };

    const collect: CosmosBilibiliService["collect"] = async (target = "all", trigger = "manual") => {
        const targets: BilibiliStreamKind[] = [];
        if (target === "rcmd" || target === "dynamic") {
            targets.push(target);
        } else {
            const rcmdRow = findStreamSource("rcmd");
            const dynamicRow = findStreamSource("dynamic");
            if (rcmdRow === null || rcmdRow.enabled === 1) targets.push("rcmd");
            if (dynamicRow === null || dynamicRow.enabled === 1) targets.push("dynamic");
        }
        if (targets.length === 0) {
            return {status: "skipped", reason: "no_enabled_streams", streams: []};
        }
        const results: BilibiliStreamCollectResult[] = [];
        for (const stream of targets) {
            results.push(await collectStream(stream, trigger));
        }
        const anySucceeded = results.some((r) => r.status === "succeeded");
        const anyFailed = results.some((r) => r.status === "failed");
        return {
            status: anySucceeded ? "succeeded" : anyFailed ? "failed" : "skipped",
            reason: anyFailed ? (results.find((r) => r.status === "failed")?.reason ?? null) : null,
            streams: results,
        };
    };

    const dueStreams = async (): Promise<BilibiliStreamKind[]> => {
        if (!(await secrets.has(BILIBILI_SECRET_REF))) return [];
        const now = clock.now();
        const due: BilibiliStreamKind[] = [];
        for (const row of selectSources.all()) {
            if (row.enabled !== 1) continue;
            const stream = streamOfRow(row);
            if (stream === null) continue;
            const state = readStreamState(stream);
            const interval = row.schedule_interval_ms ?? DEFAULT_BILIBILI_INTERVAL_MINUTES * 60_000;
            const dueAt = Math.max((row.last_run_at ?? 0) + interval, state.nextAttemptAt ?? 0);
            if (dueAt <= now) due.push(stream);
        }
        return due;
    };

    const collectDue: CosmosBilibiliService["collectDue"] = async () => {
        const streams = await dueStreams();
        if (streams.length === 0) return {status: "skipped", reason: "not_due", streams: []};
        const results: BilibiliStreamCollectResult[] = [];
        for (const stream of streams) results.push(await collectStream(stream, "schedule"));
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
        generateQrCode,
        pollQrCode,
        probe,
        logout,
        collect,
        collectDue,
        hasDue: async () => (await dueStreams()).length > 0,
    };
}
