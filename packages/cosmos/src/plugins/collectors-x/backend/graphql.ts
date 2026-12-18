/**
 * X (Twitter) GraphQL `HomeTimeline`（For You）与 `HomeLatestTimeline`（Following）请求构造与响应解析。
 */

import type {XQuotedTweet} from "cosmos/shared/item-meta";

import type {XStreamKind} from "../shared/contracts";

/** X Web 客户端公开 Bearer 令牌（与浏览器前端静态包一致，非用户密钥）。 */
export const X_WEB_BEARER_TOKEN = "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";

export const DEFAULT_HOME_TIMELINE_QUERY_ID = "HCosKfLNW1AcOo3la3mMgg";
export const DEFAULT_HOME_LATEST_TIMELINE_QUERY_ID = "DiTkXJgZkhxL5m5Q7pY2Xw";

/** 命中这些 X 业务错误码时必须立即熔断暂停，防止账号风控升级。 */
export const X_RISK_ERROR_CODES = new Set([32, 64, 88, 226, 326]);

export const X_TIMELINE_FEATURES = {
    rweb_tipjar_consumption_enabled: true,
    responsive_web_graphql_exclude_directive_enabled: true,
    verified_phone_label_enabled: false,
    creator_subscriptions_tweet_preview_api_enabled: true,
    responsive_web_graphql_timeline_navigation_enabled: true,
    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
    communities_web_enable_tweet_community_results_fetch: true,
    c9s_tweet_anatomy_moderator_badge_enabled: true,
    articles_preview_enabled: true,
    responsive_web_edit_tweet_api_enabled: true,
    graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
    view_counts_everywhere_api_enabled: true,
    longform_notetweets_consumption_enabled: true,
    responsive_web_twitter_article_tweet_consumption_enabled: true,
    tweet_awards_web_tipping_enabled: false,
    freedom_of_speech_not_reach_fetch_enabled: true,
    standardized_nudges_misinfo: true,
    tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
    longform_notetweets_rich_text_read_enabled: true,
    longform_notetweets_inline_media_enabled: true,
    responsive_web_enhance_cards_enabled: false,
} as const;

export interface ParsedXTweet {
    readonly tweetId: string;
    readonly authorName: string;
    readonly authorHandle: string;
    readonly text: string;
    readonly webUrl: string;
    readonly publishedAt: number | null;
    readonly likes: number;
    readonly retweets: number;
    readonly replies: number;
    readonly views: number | null;
    readonly mediaUrls: readonly {readonly url: string; readonly kind: "image" | "poster"}[];
    readonly quotedTweet: XQuotedTweet | null;
    readonly feedType: XStreamKind;
}

export type ParsedXTimelineOutcome =
    | {readonly ok: true; readonly tweets: readonly ParsedXTweet[]}
    | {readonly ok: false; readonly riskCode: number; readonly message: string};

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

function unwrapTweetResult(raw: unknown): Record<string, unknown> | null {
    const record = asRecord(raw);
    if (record === null) return null;
    if (record["__typename"] === "TweetWithVisibilityResults" && asRecord(record["tweet"]) !== null) {
        return asRecord(record["tweet"]);
    }
    return record;
}

function extractTweetCore(raw: unknown): {
    tweetId: string;
    authorName: string;
    authorHandle: string;
    text: string;
    webUrl: string;
    publishedAt: number | null;
    likes: number;
    retweets: number;
    replies: number;
    views: number | null;
    mediaUrls: {url: string; kind: "image" | "poster"}[];
    quotedRaw: unknown;
} | null {
    const tweet = unwrapTweetResult(raw);
    if (tweet === null) return null;
    const legacy = asRecord(tweet["legacy"]);
    if (legacy === null) return null;

    // 转发推文时取被转原推文主体，保留真实作者与完整媒体
    const retweeted = asRecord(asRecord(legacy["retweeted_status_result"])?.["result"]);
    if (retweeted !== null) {
        return extractTweetCore(retweeted);
    }

    const tweetId = asString(tweet["rest_id"]) ?? asString(legacy["id_str"]);
    if (tweetId === null) return null;

    const userResult = asRecord(asRecord(asRecord(tweet["core"])?.["user_results"])?.["result"]);
    const userLegacy = asRecord(userResult?.["legacy"]);
    const userCore = asRecord(userResult?.["core"]);
    const screenName = asString(userLegacy?.["screen_name"]) ?? asString(userCore?.["screen_name"]) ?? "unknown";
    const displayName = asString(userLegacy?.["name"]) ?? asString(userCore?.["name"]) ?? screenName;

    const noteText = asString(asRecord(asRecord(asRecord(tweet["note_tweet"])?.["note_tweet_results"])?.["result"])?.["text"]);
    const legacyText = asString(legacy["full_text"]) ?? "";
    const text = (noteText ?? legacyText).trim();
    if (text === "") return null;

    const createdRaw = asString(legacy["created_at"]);
    const publishedAt = createdRaw === null ? null : (() => {
        const ms = Date.parse(createdRaw);
        return Number.isFinite(ms) ? ms : null;
    })();

    const mediaUrls: {url: string; kind: "image" | "poster"}[] = [];
    const seen = new Set<string>();
    const extMedia = asRecord(legacy["extended_entities"])?.["media"] ?? asRecord(legacy["entities"])?.["media"];
    if (Array.isArray(extMedia)) {
        for (const entry of extMedia) {
            const media = asRecord(entry);
            if (media === null) continue;
            const mediaUrl = asString(media["media_url_https"]) ?? asString(media["media_url"]);
            if (mediaUrl === null || seen.has(mediaUrl)) continue;
            seen.add(mediaUrl);
            const mediaType = asString(media["type"]) ?? "photo";
            mediaUrls.push({
                url: mediaUrl,
                kind: mediaType === "video" || mediaType === "animated_gif" ? "poster" : "image",
            });
        }
    }

    return {
        tweetId,
        authorName: displayName,
        authorHandle: screenName.startsWith("@") ? screenName : `@${screenName}`,
        text,
        webUrl: `https://x.com/${screenName.replace(/^@/u, "")}/status/${tweetId}`,
        publishedAt,
        likes: asNumber(legacy["favorite_count"]) ?? 0,
        retweets: asNumber(legacy["retweet_count"]) ?? 0,
        replies: asNumber(legacy["reply_count"]) ?? 0,
        views: asNumber(asRecord(tweet["views"])?.["count"]),
        mediaUrls: mediaUrls.slice(0, 4),
        quotedRaw: asRecord(tweet["quoted_status_result"])?.["result"],
    };
}

export function buildXTimelineUrl(options: {
    readonly apiBase: string;
    readonly stream: XStreamKind;
    readonly queryId: string;
    readonly count?: number;
}): string {
    const operation = options.stream === "for_you" ? "HomeTimeline" : "HomeLatestTimeline";
    const variables = {
        count: options.count ?? 20,
        includePromotedContent: false,
        latestControlAvailable: true,
        requestContext: "launch",
    };
    const params = new URLSearchParams({
        variables: JSON.stringify(variables),
        features: JSON.stringify(X_TIMELINE_FEATURES),
    });
    return `${options.apiBase.replace(/\/+$/u, "")}/i/api/graphql/${encodeURIComponent(options.queryId)}/${operation}?${params.toString()}`;
}

export function findXRiskError(payload: unknown): {code: number; message: string} | null {
    const root = asRecord(payload);
    if (root === null) return null;
    const errors = root["errors"];
    if (!Array.isArray(errors)) return null;
    for (const entry of errors) {
        const rec = asRecord(entry);
        const code = asNumber(rec?.["code"]);
        if (code !== null && X_RISK_ERROR_CODES.has(code)) {
            return {code, message: asString(rec?.["message"]) ?? `X error ${String(code)}`};
        }
    }
    return null;
}

export function parseXTimelineResponse(payload: unknown, stream: XStreamKind): ParsedXTimelineOutcome {
    const risk = findXRiskError(payload);
    if (risk !== null) {
        return {ok: false, riskCode: risk.code, message: risk.message};
    }

    const root = asRecord(payload);
    const home = asRecord(asRecord(root?.["data"])?.["home"]);
    const urt = asRecord(home?.["home_timeline_urt"]);
    const instructions = Array.isArray(urt?.["instructions"]) ? urt["instructions"] : [];

    const tweets: ParsedXTweet[] = [];
    const seenIds = new Set<string>();

    const visitItemContent = (itemContent: unknown): void => {
        const content = asRecord(itemContent);
        if (content === null) return;
        const result = asRecord(content["tweet_results"])?.["result"];
        const core = extractTweetCore(result);
        if (core === null || seenIds.has(core.tweetId)) return;
        seenIds.add(core.tweetId);

        let quotedTweet: XQuotedTweet | null = null;
        if (core.quotedRaw !== undefined && core.quotedRaw !== null) {
            const quoted = extractTweetCore(core.quotedRaw);
            if (quoted !== null) {
                quotedTweet = {
                    tweetId: quoted.tweetId,
                    authorName: quoted.authorName,
                    authorHandle: quoted.authorHandle,
                    text: quoted.text,
                    webUrl: quoted.webUrl,
                };
            }
        }
        tweets.push({
            tweetId: core.tweetId,
            authorName: core.authorName,
            authorHandle: core.authorHandle,
            text: core.text,
            webUrl: core.webUrl,
            publishedAt: core.publishedAt,
            likes: core.likes,
            retweets: core.retweets,
            replies: core.replies,
            views: core.views,
            mediaUrls: core.mediaUrls,
            quotedTweet,
            feedType: stream,
        });
    };

    for (const instruction of instructions) {
        const inst = asRecord(instruction);
        if (inst === null) continue;
        const entries = Array.isArray(inst["entries"]) ? inst["entries"] : inst["entry"] ? [inst["entry"]] : [];
        for (const entry of entries) {
            const content = asRecord(asRecord(entry)?.["content"]);
            if (content === null) continue;
            if (content["itemContent"] !== undefined) {
                visitItemContent(content["itemContent"]);
            }
            if (Array.isArray(content["items"])) {
                for (const sub of content["items"]) {
                    visitItemContent(asRecord(asRecord(sub)?.["item"])?.["itemContent"]);
                }
            }
        }
    }

    return {ok: true, tweets};
}
