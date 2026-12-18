/**
 * `cosmos.media` 公开合同：
 * - 后端插件通过 `cosmosMediaKey` 调用 `ingestImage` 将合法外部图片安全下载并缓存到本地；
 * - 浏览器只通过 `/api/cosmos.media/assets/:id` 按库内 `mediaId` 读取已缓存文件，不接受任意外部 URL 参数。
 */

import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import type {ItemMediaRef} from "cosmos/shared/item-meta";

export const MEDIA_MAX_BYTES = 5 * 1024 * 1024;
export const MEDIA_DEFAULT_TIMEOUT_MS = 10_000;
export const MEDIA_MAX_REDIRECTS = 5;

export interface MediaIngestInput {
    readonly url: string;
    /** 可选显式 Referer；未传时对 B 站 / X 常见图床自动补齐对应 Referer。 */
    readonly referer?: string | null;
    readonly alt?: string | null;
    readonly kind?: "cover" | "image" | "poster";
    /** 若调用源本身指向本机回环地址（例如本机 RSSHub 或测试假服务），仅允许同 origin 抓取。 */
    readonly allowInternalOrigin?: string | null;
    readonly timeoutMs?: number;
}

export type MediaIngestErrorCode =
    | "invalid_url"
    | "ssrf_blocked"
    | "too_many_redirects"
    | "http_error"
    | "network_error"
    | "timeout"
    | "too_large"
    | "unsupported_media";

export type MediaIngestResult =
    | {readonly ok: true; readonly media: ItemMediaRef; readonly cached: boolean}
    | {readonly ok: false; readonly code: MediaIngestErrorCode; readonly message: string};

export interface MediaReadResult {
    readonly id: string;
    readonly mimeType: string;
    readonly byteSize: number;
    readonly bytes: Uint8Array;
}

export interface MediaCacheStats {
    readonly cacheDir: string;
    readonly entryCount: number;
    readonly totalBytes: number;
    readonly diskFileCount: number;
    readonly diskBytes: number;
    readonly oldestAccessedAt: number | null;
}

export interface MediaPruneOptions {
    /** 清理超过该天数未访问的缓存；0 表示清空全部缓存。默认 30 天。 */
    readonly maxAgeDays?: number;
}

export interface MediaPruneResult {
    readonly removedEntries: number;
    readonly removedFiles: number;
    readonly freedBytes: number;
    readonly remainingEntries: number;
    readonly remainingBytes: number;
}

export interface CosmosMediaService {
    ingestImage(input: MediaIngestInput): Promise<MediaIngestResult>;
    readAsset(mediaId: string): MediaReadResult | null;
    assetUrl(mediaId: string): string;
    stats(): MediaCacheStats;
    pruneExpired(options?: MediaPruneOptions): MediaPruneResult;
}

export const cosmosMediaKey: ServiceKey<CosmosMediaService> = defineServiceKey<CosmosMediaService>("cosmos.media/media");
