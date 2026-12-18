/**
 * 受控媒体缓存服务：
 * - 严格按 SSRF 守卫（协议检查 + 初始主机检查 + 逐跳重定向检查）抓取图片；
 * - 对 B 站（`hdslb.com` / `bilibili.com`）与 X（`twimg.com` / `x.com`）图床自动补齐 Referer 解决防盗链；
 * - 流式限制体积（默认 5 MiB）、校验光栅图片 MIME 与魔数（拒绝 SVG/HTML 等非光栅内容）；
 * - 按 `source_url` 去重入库 SQLite `media_assets` 并按 SHA-256 复用本地磁盘文件。
 */

import {createHash} from "node:crypto";
import {existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync} from "node:fs";
import {join, resolve, sep} from "node:path";

import type {CosmosNetworkService} from "cosmos/plugins/network/shared/contracts";
import type {CosmosStorageService} from "cosmos/plugins/storage/shared/contracts";
import {isReservedNonRoutableDomain, isUrlAllowedForServerFetch} from "cosmos/shared/host-guard";
import type {HostClassifier} from "cosmos/shared/host-guard";
import {newId} from "cosmos/shared/ids";
import type {ItemMediaRef} from "cosmos/shared/item-meta";

import {
    MEDIA_DEFAULT_TIMEOUT_MS,
    MEDIA_MAX_BYTES,
    MEDIA_MAX_REDIRECTS,
} from "../shared/contracts";
import type {
    CosmosMediaService,
    MediaCacheStats,
    MediaIngestInput,
    MediaIngestResult,
    MediaPruneOptions,
    MediaPruneResult,
    MediaReadResult,
} from "../shared/contracts";

export interface MediaServiceDeps {
    readonly storage: CosmosStorageService;
    readonly network: CosmosNetworkService;
    readonly cacheDir: string;
    readonly clock: {now(): number};
    readonly isInternalHost?: HostClassifier;
    readonly maxBytes?: number;
}

interface MediaAssetRow {
    id: string;
    source_url: string;
    sha256: string;
    mime_type: string;
    byte_size: number;
    file_name: string;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SAFE_MEDIA_ID = /^med_[A-Za-z0-9_-]{6,64}$/u;

const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/avif": "avif",
};

/** 按文件魔数识别支持的光栅图片类型；不识别 SVG 或文本以防脚本夹带。 */
export function sniffRasterImageMime(bytes: Uint8Array): string | null {
    if (bytes.byteLength < 12) return null;
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
        bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
        && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
    ) {
        return "image/png";
    }
    // GIF: GIF87a / GIF89a
    if (
        bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38
        && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61
    ) {
        return "image/gif";
    }
    // WebP: RIFF....WEBP
    if (
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
        && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) {
        return "image/webp";
    }
    // AVIF: ....ftypavif / ....ftypavis
    if (
        bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70
        && bytes[8] === 0x61 && bytes[9] === 0x76 && bytes[10] === 0x69
        && (bytes[11] === 0x66 || bytes[11] === 0x73)
    ) {
        return "image/avif";
    }
    return null;
}

/** 校验响应头 Content-Type：允许常见光栅 image/* 与 octet-stream（后续再由魔数确认），明确拒绝 SVG 与文本。 */
function isAcceptableContentType(raw: string | null): boolean {
    if (raw === null || raw.trim() === "") return true;
    const base = raw.split(";")[0]!.trim().toLowerCase();
    if (base === "image/svg+xml") return false;
    if (base === "image/jpg") return true;
    if (base in MIME_EXTENSIONS) return true;
    return base === "application/octet-stream" || base === "binary/octet-stream";
}

/** 按主机名自动补齐防盗链 Referer（例如 B 站 hdslb.com 与 X twimg.com）。 */
export function resolveDefaultReferer(url: URL, explicitReferer?: string | null): string | null {
    if (explicitReferer !== undefined && explicitReferer !== null && explicitReferer.trim() !== "") {
        return explicitReferer.trim();
    }
    const host = url.hostname.toLowerCase();
    if (host === "hdslb.com" || host.endsWith(".hdslb.com") || host === "bilibili.com" || host.endsWith(".bilibili.com")) {
        return "https://www.bilibili.com/";
    }
    if (host === "twimg.com" || host.endsWith(".twimg.com") || host === "x.com" || host.endsWith(".x.com")) {
        return "https://x.com/";
    }
    return null;
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array | null> {
    if (response.body === null) return new Uint8Array(0);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel();
            return null;
        }
        chunks.push(value);
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return merged;
}

function raceAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise<T>((resolvePromise, reject) => {
        const onAbort = (): void => reject(signal.reason);
        if (signal.aborted) return onAbort();
        signal.addEventListener("abort", onAbort, {once: true});
        work.then(resolvePromise, reject).finally(() => signal.removeEventListener("abort", onAbort));
    });
}

export function createMediaService(deps: MediaServiceDeps): CosmosMediaService {
    const db = deps.storage.db;
    const cacheRoot = resolve(deps.cacheDir);
    const maxBytes = deps.maxBytes ?? MEDIA_MAX_BYTES;
    mkdirSync(cacheRoot, {recursive: true});

    const selectByUrl = db.query<MediaAssetRow, [string]>(
        "SELECT id, source_url, sha256, mime_type, byte_size, file_name FROM media_assets WHERE source_url = ?",
    );
    const selectById = db.query<MediaAssetRow, [string]>(
        "SELECT id, source_url, sha256, mime_type, byte_size, file_name FROM media_assets WHERE id = ?",
    );
    const selectBySha = db.query<{file_name: string}, [string]>(
        "SELECT file_name FROM media_assets WHERE sha256 = ? LIMIT 1",
    );
    const insertAsset = db.query(
        `INSERT INTO media_assets (id, source_url, sha256, mime_type, byte_size, file_name, referer, created_at, last_accessed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const touchAccess = db.query("UPDATE media_assets SET last_accessed_at = ? WHERE id = ?");

    const assetUrl = (mediaId: string): string => `/api/cosmos.media/assets/${encodeURIComponent(mediaId)}`;

    const safeFilePath = (fileName: string): string | null => {
        if (!/^[a-z0-9._-]{4,128}$/iu.test(fileName) || fileName.includes("..")) return null;
        const resolved = resolve(cacheRoot, fileName);
        if (!resolved.startsWith(`${cacheRoot}${sep}`)) return null;
        return resolved;
    };

    const toMediaRef = (row: Pick<MediaAssetRow, "id" | "mime_type">, input: Pick<MediaIngestInput, "alt" | "kind">): ItemMediaRef => ({
        id: row.id,
        url: assetUrl(row.id),
        mimeType: row.mime_type,
        ...(input.alt !== undefined ? {alt: input.alt} : {}),
        ...(input.kind !== undefined ? {kind: input.kind} : {}),
    });

    const inFlight = new Map<string, Promise<MediaIngestResult>>();

    const doIngest = async (input: MediaIngestInput): Promise<MediaIngestResult> => {
        const rawUrl = input.url.trim();
        let initialUrl: URL;
        try {
            initialUrl = new URL(rawUrl.startsWith("//") ? `https:${rawUrl}` : rawUrl);
        } catch {
            return {ok: false, code: "invalid_url", message: "Media URL is not valid."};
        }
        if (initialUrl.protocol !== "http:" && initialUrl.protocol !== "https:") {
            return {ok: false, code: "invalid_url", message: "Only http(s) media URLs are supported."};
        }
        if (isReservedNonRoutableDomain(initialUrl.hostname)) {
            return {ok: false, code: "network_error", message: "Reserved non-routable domain skipped."};
        }
        const canonicalUrl = initialUrl.href;

        // 命中本地缓存且文件存在时直接复用
        const existing = selectByUrl.get(canonicalUrl);
        if (existing !== null) {
            const existingPath = safeFilePath(existing.file_name);
            if (existingPath !== null && existsSync(existingPath)) {
                touchAccess.run(deps.clock.now(), existing.id);
                return {ok: true, media: toMediaRef(existing, input), cached: true};
            }
        }

        const timeoutMs = Math.max(1_000, Math.min(30_000, input.timeoutMs ?? MEDIA_DEFAULT_TIMEOUT_MS));
        const signal = AbortSignal.timeout(timeoutMs);
        const fetchImpl = deps.network.fetchForChannel("media");
        const guardOptions = {
            ...(deps.isInternalHost === undefined ? {} : {isInternalHost: deps.isInternalHost}),
            ...(input.allowInternalOrigin === undefined ? {} : {allowInternalOrigin: input.allowInternalOrigin}),
        };

        try {
            let current = initialUrl;
            const allowedInitial = await raceAbort(isUrlAllowedForServerFetch(current, guardOptions), signal);
            if (!allowedInitial) {
                return {ok: false, code: "ssrf_blocked", message: "Media URL targets a blocked internal or loopback host."};
            }

            let response: Response;
            for (let hop = 0; ; hop += 1) {
                const headers: Record<string, string> = {
                    accept: "image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5",
                    "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                };
                const referer = resolveDefaultReferer(current, input.referer);
                if (referer !== null) headers["referer"] = referer;

                response = await fetchImpl(current.href, {headers, redirect: "manual", signal});
                const location = REDIRECT_STATUSES.has(response.status) ? response.headers.get("location") : null;
                if (location === null) break;
                await response.body?.cancel();
                if (hop >= MEDIA_MAX_REDIRECTS) {
                    return {ok: false, code: "too_many_redirects", message: "Too many redirects while fetching media."};
                }
                let next: URL;
                try {
                    next = new URL(location, current);
                } catch {
                    return {ok: false, code: "ssrf_blocked", message: "Invalid redirect location."};
                }
                const allowedNext = await raceAbort(isUrlAllowedForServerFetch(next, guardOptions), signal);
                if (!allowedNext) {
                    return {ok: false, code: "ssrf_blocked", message: "Redirect target is blocked by SSRF guard."};
                }
                current = next;
            }

            if (!response.ok) {
                await response.body?.cancel();
                return {ok: false, code: "http_error", message: `Upstream answered HTTP ${String(response.status)}.`};
            }
            const contentLength = Number(response.headers.get("content-length"));
            if (Number.isFinite(contentLength) && contentLength > maxBytes) {
                await response.body?.cancel();
                return {ok: false, code: "too_large", message: "Media exceeds maximum allowed size."};
            }
            if (!isAcceptableContentType(response.headers.get("content-type"))) {
                await response.body?.cancel();
                return {ok: false, code: "unsupported_media", message: "Unsupported media MIME type."};
            }

            const bytes = await readCapped(response, maxBytes);
            if (bytes === null) {
                return {ok: false, code: "too_large", message: "Media exceeds maximum allowed size."};
            }
            const sniffed = sniffRasterImageMime(bytes);
            if (sniffed === null) {
                return {ok: false, code: "unsupported_media", message: "Payload is not a valid raster image."};
            }

            const ext = MIME_EXTENSIONS[sniffed] ?? "bin";
            const sha256 = createHash("sha256").update(bytes).digest("hex");
            const existingBlob = selectBySha.get(sha256);
            let fileName = existingBlob?.file_name ?? `${sha256.slice(0, 32)}.${ext}`;
            let targetPath = safeFilePath(fileName);
            if (targetPath === null) {
                fileName = `${sha256.slice(0, 32)}.${ext}`;
                targetPath = safeFilePath(fileName)!;
            }
            if (!existsSync(targetPath)) {
                mkdirSync(cacheRoot, {recursive: true});
                const tmpPath = `${targetPath}.${newId("tmp")}`;
                writeFileSync(tmpPath, bytes);
                renameSync(tmpPath, targetPath);
            }

            const now = deps.clock.now();
            const refererStored = resolveDefaultReferer(initialUrl, input.referer);
            const id = existing?.id ?? newId("med");
            if (existing !== null) {
                db.query(
                    "UPDATE media_assets SET sha256 = ?, mime_type = ?, byte_size = ?, file_name = ?, referer = ?, last_accessed_at = ? WHERE id = ?",
                ).run(sha256, sniffed, bytes.byteLength, fileName, refererStored, now, id);
            } else {
                insertAsset.run(id, canonicalUrl, sha256, sniffed, bytes.byteLength, fileName, refererStored, now, now);
            }
            return {
                ok: true,
                media: toMediaRef({id, mime_type: sniffed}, input),
                cached: false,
            };
        } catch (error) {
            const name = error instanceof Error ? error.name : "Error";
            return {
                ok: false,
                code: name === "TimeoutError" ? "timeout" : "network_error",
                message: name === "TimeoutError" ? "Media download timed out." : "Media download failed.",
            };
        }
    };

    const ingestImage: CosmosMediaService["ingestImage"] = (input) => {
        const key = `${input.url.trim()}|${input.referer ?? ""}|${input.allowInternalOrigin ?? ""}`;
        const pending = inFlight.get(key);
        if (pending !== undefined) return pending;
        const task = doIngest(input).finally(() => inFlight.delete(key));
        inFlight.set(key, task);
        return task;
    };

    const readAsset: CosmosMediaService["readAsset"] = (mediaId) => {
        if (!SAFE_MEDIA_ID.test(mediaId)) return null;
        const row = selectById.get(mediaId);
        if (row === null) return null;
        const filePath = safeFilePath(row.file_name);
        if (filePath === null || !existsSync(filePath)) return null;
        touchAccess.run(deps.clock.now(), row.id);
        const bytes = new Uint8Array(readFileSync(filePath));
        return {id: row.id, mimeType: row.mime_type, byteSize: bytes.byteLength, bytes};
    };

    const stats: CosmosMediaService["stats"] = (): MediaCacheStats => {
        const agg = db.query<{
            entry_count: number;
            total_bytes: number | null;
            oldest_accessed_at: number | null;
        }, []>(
            "SELECT COUNT(*) AS entry_count, COALESCE(SUM(byte_size), 0) AS total_bytes, MIN(last_accessed_at) AS oldest_accessed_at FROM media_assets",
        ).get();

        let diskFileCount = 0;
        let diskBytes = 0;
        if (existsSync(cacheRoot)) {
            for (const entry of readdirSync(cacheRoot)) {
                const filePath = safeFilePath(entry);
                if (filePath === null) continue;
                try {
                    const st = statSync(filePath);
                    if (st.isFile()) {
                        diskFileCount += 1;
                        diskBytes += st.size;
                    }
                } catch {
                    // 忽略并发消失的临时文件
                }
            }
        }

        return {
            cacheDir: cacheRoot,
            entryCount: agg?.entry_count ?? 0,
            totalBytes: agg?.total_bytes ?? 0,
            diskFileCount,
            diskBytes,
            oldestAccessedAt: agg?.oldest_accessed_at ?? null,
        };
    };

    const pruneExpired: CosmosMediaService["pruneExpired"] = (options: MediaPruneOptions = {}): MediaPruneResult => {
        const rawDays = options.maxAgeDays ?? 30;
        const maxAgeDays = Number.isFinite(rawDays) ? Math.max(0, Math.min(3650, rawDays)) : 30;
        const cutoff = maxAgeDays === 0 ? Number.MAX_SAFE_INTEGER : deps.clock.now() - Math.round(maxAgeDays * 86_400_000);

        const expiredRows = db.query<{id: string; file_name: string}, [number]>(
            "SELECT id, file_name FROM media_assets WHERE last_accessed_at < ?",
        ).all(cutoff);

        if (expiredRows.length > 0) {
            deps.storage.transaction((tx) => {
                const del = tx.query("DELETE FROM media_assets WHERE id = ?");
                for (const row of expiredRows) {
                    del.run(row.id);
                }
            });
        }

        // 统计仍然在库里被引用的文件名，其余（含历史孤儿文件）一并从磁盘回收
        const activeFiles = new Set<string>(
            db.query<{file_name: string}, []>("SELECT DISTINCT file_name FROM media_assets").all().map((row) => row.file_name),
        );

        let removedFiles = 0;
        let freedBytes = 0;
        if (existsSync(cacheRoot)) {
            for (const entry of readdirSync(cacheRoot)) {
                if (activeFiles.has(entry)) continue;
                const filePath = safeFilePath(entry);
                if (filePath === null) continue;
                try {
                    const st = statSync(filePath);
                    if (!st.isFile()) continue;
                    rmSync(filePath, {force: true});
                    removedFiles += 1;
                    freedBytes += st.size;
                } catch {
                    // 单文件删除失败继续回收其余文件
                }
            }
        }

        const after = stats();
        return {
            removedEntries: expiredRows.length,
            removedFiles,
            freedBytes,
            remainingEntries: after.entryCount,
            remainingBytes: after.diskBytes,
        };
    };

    return {ingestImage, readAsset, assetUrl, stats, pruneExpired};
}
