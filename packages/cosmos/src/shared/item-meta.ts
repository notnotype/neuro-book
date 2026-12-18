/**
 * 情报条目的媒体引用与平台扩展元数据契约（前后端共用）。
 *
 * 所有前端可见的图片地址一律指向本机 `cosmos.media` 代理路径 `/api/cosmos.media/assets/<id>`，
 * 不直接暴露或外链防盗链原始地址。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

const NullableString = Type.Union([Type.String(), Type.Null()]);
const NullableNumber = Type.Union([Type.Number(), Type.Null()]);

export const ItemMediaRefSchema = Type.Object({
    id: Type.String(),
    url: Type.String(),
    mimeType: Type.String(),
    alt: Type.Optional(NullableString),
    kind: Type.Optional(Type.Union([Type.Literal("cover"), Type.Literal("image"), Type.Literal("poster")])),
});

export type ItemMediaRef = Static<typeof ItemMediaRefSchema>;

export const BilibiliAiOutlineSchema = Type.Object({
    title: Type.String(),
    points: Type.Array(Type.String()),
});

export const BilibiliAiSummarySchema = Type.Object({
    summary: Type.String(),
    outline: Type.Array(BilibiliAiOutlineSchema),
});

export const BilibiliPlatformMetaSchema = Type.Object({
    platform: Type.Literal("bilibili"),
    feedType: Type.Union([Type.Literal("rcmd"), Type.Literal("dynamic")]),
    bvid: Type.Optional(NullableString),
    aid: Type.Optional(NullableNumber),
    cid: Type.Optional(NullableNumber),
    durationSeconds: Type.Optional(NullableNumber),
    views: Type.Optional(NullableNumber),
    likes: Type.Optional(NullableNumber),
    upName: Type.Optional(NullableString),
    aiSummary: Type.Optional(Type.Union([BilibiliAiSummarySchema, Type.Null()])),
});

export const XQuotedTweetSchema = Type.Object({
    tweetId: Type.String(),
    authorName: Type.String(),
    authorHandle: Type.String(),
    text: Type.String(),
    webUrl: Type.String(),
});

export const XPlatformMetaSchema = Type.Object({
    platform: Type.Literal("x"),
    feedType: Type.Union([Type.Literal("for_you"), Type.Literal("following")]),
    tweetId: Type.String(),
    authorHandle: Type.String(),
    likes: Type.Number(),
    retweets: Type.Number(),
    replies: Type.Number(),
    views: Type.Optional(NullableNumber),
    quotedTweet: Type.Optional(Type.Union([XQuotedTweetSchema, Type.Null()])),
});

export const RssPlatformMetaSchema = Type.Object({
    platform: Type.Literal("rss"),
    fulltextExtracted: Type.Boolean(),
    fulltextAttemptedAt: Type.Optional(NullableNumber),
});

export const ItemPlatformMetaSchema = Type.Union([
    BilibiliPlatformMetaSchema,
    XPlatformMetaSchema,
    RssPlatformMetaSchema,
]);

export type BilibiliPlatformMeta = Static<typeof BilibiliPlatformMetaSchema>;
export type XQuotedTweet = Static<typeof XQuotedTweetSchema>;
export type XPlatformMeta = Static<typeof XPlatformMetaSchema>;
export type RssPlatformMeta = Static<typeof RssPlatformMetaSchema>;
export type ItemPlatformMeta = Static<typeof ItemPlatformMetaSchema>;

export const COSMOS_SOURCE_KINDS = ["rss", "qq_group", "manual", "bilibili", "x"] as const;
export type CosmosSourceKind = (typeof COSMOS_SOURCE_KINDS)[number];

/** 将 `media_json` 列容错解析成合法的 `ItemMediaRef` 列表（忽略旧格式或非代理地址）。 */
export function parseStoredMediaRefs(raw: string | null | undefined): ItemMediaRef[] {
    if (raw === null || raw === undefined || raw.trim() === "") return [];
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return [];
    }
    if (!Array.isArray(parsed)) return [];
    const out: ItemMediaRef[] = [];
    for (const entry of parsed) {
        if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
        const record = entry as Record<string, unknown>;
        if (typeof record["id"] !== "string" || typeof record["url"] !== "string" || typeof record["mimeType"] !== "string") continue;
        if (!record["url"].startsWith("/api/cosmos.media/assets/")) continue;
        const kind = record["kind"] === "cover" || record["kind"] === "image" || record["kind"] === "poster" ? record["kind"] : undefined;
        out.push({
            id: record["id"],
            url: record["url"],
            mimeType: record["mimeType"],
            ...(typeof record["alt"] === "string" || record["alt"] === null ? {alt: record["alt"]} : {}),
            ...(kind === undefined ? {} : {kind}),
        });
    }
    return out;
}

/** 容错解析 `platform_meta_json` 列。 */
export function parsePlatformMeta(raw: string | null | undefined): ItemPlatformMeta | null {
    if (raw === null || raw === undefined || raw.trim() === "") return null;
    try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
        if (parsed["platform"] === "bilibili" || parsed["platform"] === "x" || parsed["platform"] === "rss") {
            return parsed as unknown as ItemPlatformMeta;
        }
        return null;
    } catch {
        return null;
    }
}
