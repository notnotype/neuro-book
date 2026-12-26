/**
 * 入库级零 PII（Zero-PII）评论脱敏、双桶代表性热评采样与章内归一化段评突刺指标（radar.corpus 输入 3、输出 4–6）。
 *
 * 隐私不变量：
 * 1. 本机随机盐 `<StateRoot>/radar/salt.key`（32 字节，权限 `0600`）仅在本机保存，永不随导出包外发；
 * 2. 任何读者评论 ID 经 `HMAC-SHA256(salt, platform + ":" + rawCommentId)` 截断为 24 位小写十六进制；
 * 3. 正文内 `@昵称` 替换为 `@读者`，手机号、邮箱、QQ/微信号统一掩码为 `[已脱敏]`，时间戳截断为 `YYYY-MM-DD`。
 */

import {createHmac, randomBytes} from "node:crypto";
import {chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import type {
    ChapterParagraph,
    CommentLevel,
    ParagraphCommentStat,
    PlatformId,
    RawCommentInput,
    RedactedComment,
    SentimentBucket,
} from "../contracts";
import {formatLocalDateStamp} from "../manual/parser";

export const MAX_COMMENT_CODEPOINTS = 2_000;

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gu;
const MAINLAND_MOBILE_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/gu;
const SOCIAL_CONTACT_RE = /(?:QQ|qq|扣扣|微信|微信号|vx|VX|v信|V信)\s*(?:号|[:：])?\s*[A-Za-z0-9_-]{5,24}/gu;
const AT_MENTION_RE = /@([^\s@，。！？、：；,.!?:;()（）【】[\]"'“”‘’「」『』《》<>]{1,24})/gu;

export function ensureLocalSalt(radarDir: string): Uint8Array {
    mkdirSync(radarDir, {recursive: true});
    const saltPath = join(radarDir, "salt.key");
    if (existsSync(saltPath)) {
        const existing = readFileSync(saltPath);
        if (existing.byteLength >= 32) {
            return new Uint8Array(existing.subarray(0, 32));
        }
    }

    const generated = randomBytes(32);
    const tmpPath = join(radarDir, `.tmp-salt-${String(process.pid)}-${String(Date.now())}.key`);
    writeFileSync(tmpPath, generated, {mode: 0o600});
    try {
        chmodSync(tmpPath, 0o600);
    } catch {
        // Windows 文件系统不支持 POSIX 权限位时忽略。
    }
    renameSync(tmpPath, saltPath);
    return new Uint8Array(generated);
}

export function hashCommentIdentity(salt: Uint8Array, platform: PlatformId, rawCommentId: string): string {
    return createHmac("sha256", salt)
        .update(`${platform}:${rawCommentId}`, "utf8")
        .digest("hex")
        .slice(0, 24);
}

/**
 * 擦除评论正文中的个人标识与联系方式：
 * 先掩码邮箱（避免邮箱中的 `@domain` 被当成 `@昵称` 误改），再替换 `@昵称` 为 `@读者`，最后掩码手机号与社交账号。
 */
export function redactCommentText(rawText: string): string {
    const cleaned = rawText
        .replace(/\r\n?/gu, "\n")
        .replace(EMAIL_RE, "[已脱敏]")
        .replace(AT_MENTION_RE, "@读者")
        .replace(MAINLAND_MOBILE_RE, "[已脱敏]")
        .replace(SOCIAL_CONTACT_RE, "[已脱敏]")
        .trim();

    const codepoints = Array.from(cleaned);
    if (codepoints.length <= MAX_COMMENT_CODEPOINTS) return cleaned;
    return codepoints.slice(0, MAX_COMMENT_CODEPOINTS).join("");
}

export function toCreatedAtDateBucket(raw: string | number | null | undefined, timeZone?: string): string | null {
    if (raw === null || raw === undefined || raw === "") return null;
    if (typeof raw === "number") {
        if (!Number.isFinite(raw) || raw <= 0) return null;
        const ms = raw < 10_000_000_000 ? raw * 1000 : raw;
        const d = new Date(ms);
        return Number.isNaN(d.getTime()) ? null : formatLocalDateStamp(d, timeZone);
    }

    const text = raw.trim();
    const ymdMatch = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/u.exec(text);
    if (ymdMatch !== null) {
        const y = ymdMatch[1]!;
        const m = ymdMatch[2]!.padStart(2, "0");
        const d = ymdMatch[3]!.padStart(2, "0");
        return `${y}-${m}-${d}`;
    }

    if (/^\d{10,13}$/u.test(text)) {
        return toCreatedAtDateBucket(Number(text), timeZone);
    }

    const parsed = new Date(text);
    if (!Number.isNaN(parsed.getTime())) {
        return formatLocalDateStamp(parsed, timeZone);
    }
    return null;
}

export function inferSentimentBucket(rating: number | null | undefined, explicit?: SentimentBucket | null): SentimentBucket | null {
    if (explicit !== undefined && explicit !== null) return explicit;
    if (rating === null || rating === undefined || !Number.isFinite(rating)) return null;
    // 兼容 5 星制与 10 分制
    const normalized = rating > 5 ? rating / 2 : rating;
    if (normalized >= 4) return "positive";
    if (normalized <= 2) return "negative";
    return "neutral";
}

export interface RedactCommentsOptions {
    readonly salt: Uint8Array;
    readonly platform: PlatformId;
    readonly chapterId?: string | null;
    readonly paraIndex?: number | null;
    readonly defaultLevel?: CommentLevel;
    readonly topLikedLimit?: number;
    readonly controversialLimit?: number;
    readonly timeZone?: string;
}

/**
 * 对一组原始评论执行零 PII 脱敏与双桶代表性采样（radar.corpus 输出 5、6）：
 * - 按点赞数降序保留前 `topLikedLimit`（缺省 10）条作为 `top_liked`；
 * - 在其余有回复的评论中按回复数降序、点赞数升序额外保留至多 `controversialLimit`（缺省 3）条作为 `high_reply_controversial`。
 */
export function redactAndSampleComments(
    rawComments: readonly RawCommentInput[],
    options: RedactCommentsOptions,
): readonly RedactedComment[] {
    const topLikedLimit = Math.max(0, options.topLikedLimit ?? 10);
    const controversialLimit = Math.max(0, options.controversialLimit ?? 3);

    const deduped = new Map<string, Omit<RedactedComment, "sampleBucket">>();
    for (const raw of rawComments) {
        const textRedacted = redactCommentText(raw.text);
        if (textRedacted === "") continue;
        const hashId = hashCommentIdentity(
            options.salt,
            options.platform,
            raw.rawCommentId.trim() !== "" ? raw.rawCommentId.trim() : `${String(raw.paraIndex ?? "")}:${textRedacted}`,
        );
        if (deduped.has(hashId)) continue;
        const rating = typeof raw.rating === "number" && Number.isFinite(raw.rating) ? raw.rating : null;
        deduped.set(hashId, {
            commentIdHash: hashId,
            level: raw.level ?? options.defaultLevel ?? "paragraph",
            chapterId: options.chapterId ?? null,
            paraIndex: raw.paraIndex ?? options.paraIndex ?? null,
            textRedacted,
            likeCount: Math.max(0, Math.trunc(raw.likeCount ?? 0)),
            replyCount: Math.max(0, Math.trunc(raw.replyCount ?? 0)),
            isAuthorReply: raw.isAuthorReply === true,
            rating,
            sentimentBucket: inferSentimentBucket(rating, raw.sentimentBucket),
            readerProgressChapters: typeof raw.readerProgressChapters === "number" && raw.readerProgressChapters >= 0
                ? Math.trunc(raw.readerProgressChapters)
                : null,
            createdAtBucket: toCreatedAtDateBucket(raw.createdAt, options.timeZone),
        });
    }

    const all = [...deduped.values()];
    const byLikes = [...all].sort((a, b) => (b.likeCount - a.likeCount) || (b.replyCount - a.replyCount) || a.commentIdHash.localeCompare(b.commentIdHash));
    const topLiked = byLikes.slice(0, topLikedLimit);
    const pickedHashes = new Set(topLiked.map((c) => c.commentIdHash));

    const controversialCandidates = all
        .filter((c) => !pickedHashes.has(c.commentIdHash) && c.replyCount > 0)
        .sort((a, b) => (b.replyCount - a.replyCount) || (a.likeCount - b.likeCount) || a.commentIdHash.localeCompare(b.commentIdHash))
        .slice(0, controversialLimit);

    return [
        ...topLiked.map((c): RedactedComment => ({...c, sampleBucket: "top_liked"})),
        ...controversialCandidates.map((c): RedactedComment => ({...c, sampleBucket: "high_reply_controversial"})),
    ];
}

export interface RawParagraphCommentBundle {
    readonly paraIndex: number;
    /** 平台气泡上报的该段总评论数（若高于当前拉取的首屏热评条数，以此总数为准）。 */
    readonly reportedCommentCount?: number;
    readonly reportedTotalLikes?: number;
    readonly reportedReplyCountSum?: number;
    readonly hasAuthorReply?: boolean;
    readonly comments?: readonly RawCommentInput[];
}

function computeMedian(values: readonly number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    if (sorted.length % 2 === 1) return sorted[mid]!;
    return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function round4(val: number): number {
    return Math.round(val * 10_000) / 10_000;
}

/**
 * 计算整章全部自然段（`0 .. N-1`）的原始段评热度与章内归一化突刺信号（radar.corpus 输出 4）：
 * - `commentsPer100Chars = round((commentCount / max(1, paraCharLen)) * 100, 4)`
 * - `chapterParaPercentile`：章内经验分位 `[0, 1]`（全章评论均为 0 时取 0）
 * - `chapterMedianRatio = round(commentCount / max(1, median(全章各段 commentCount)), 4)`
 */
export function computeParagraphCommentStats(
    paragraphs: readonly ChapterParagraph[],
    bundles: readonly RawParagraphCommentBundle[],
    redactOptions: {
        readonly salt: Uint8Array;
        readonly platform: PlatformId;
        readonly chapterId: string;
        readonly topLikedLimit?: number;
        readonly controversialLimit?: number;
        readonly timeZone?: string;
    },
): readonly ParagraphCommentStat[] {
    if (paragraphs.length === 0) return [];
    const byParaIndex = new Map<number, RawParagraphCommentBundle>();
    for (const bundle of bundles) {
        byParaIndex.set(bundle.paraIndex, bundle);
    }

    const rawCountsPerPara: number[] = [];
    const prepared = paragraphs.map((para) => {
        const bundle = byParaIndex.get(para.paraIndex);
        const rawList = bundle?.comments ?? [];
        const commentCount = Math.max(0, Math.trunc(bundle?.reportedCommentCount ?? 0), rawList.length);
        rawCountsPerPara.push(commentCount);

        const likesSorted = rawList
            .map((c) => Math.max(0, Math.trunc(c.likeCount ?? 0)))
            .sort((a, b) => b - a);
        const sumRawLikes = likesSorted.reduce((s, v) => s + v, 0);
        const totalLikes = Math.max(Math.trunc(bundle?.reportedTotalLikes ?? 0), sumRawLikes);
        const top1Likes = likesSorted[0] ?? 0;
        const top3LikesSum = (likesSorted[0] ?? 0) + (likesSorted[1] ?? 0) + (likesSorted[2] ?? 0);
        const sumRawReplies = rawList.reduce((s, c) => s + Math.max(0, Math.trunc(c.replyCount ?? 0)), 0);
        const replyCountSum = Math.max(Math.trunc(bundle?.reportedReplyCountSum ?? 0), sumRawReplies);
        const hasAuthorReply = bundle?.hasAuthorReply === true || rawList.some((c) => c.isAuthorReply === true);

        const topComments = redactAndSampleComments(rawList, {
            salt: redactOptions.salt,
            platform: redactOptions.platform,
            chapterId: redactOptions.chapterId,
            paraIndex: para.paraIndex,
            defaultLevel: "paragraph",
            topLikedLimit: redactOptions.topLikedLimit,
            controversialLimit: redactOptions.controversialLimit,
            timeZone: redactOptions.timeZone,
        });

        return {
            para,
            commentCount,
            totalLikes,
            top1Likes,
            top3LikesSum,
            replyCountSum,
            hasAuthorReply,
            topComments,
        };
    });

    const maxCommentCount = Math.max(...rawCountsPerPara);
    const chapterMedian = computeMedian(rawCountsPerPara);
    const medianDenom = Math.max(1, chapterMedian);
    const totalParas = paragraphs.length;

    return prepared.map((item) => {
        const {para, commentCount} = item;
        const commentsPer100Chars = round4((commentCount / Math.max(1, para.paraCharLen)) * 100);
        let chapterParaPercentile = 0;
        if (maxCommentCount > 0) {
            if (totalParas === 1) {
                chapterParaPercentile = 1;
            } else {
                const strictlyLess = rawCountsPerPara.filter((c) => c < commentCount).length;
                chapterParaPercentile = round4(strictlyLess / (totalParas - 1));
            }
        }
        const chapterMedianRatio = round4(commentCount / medianDenom);

        return {
            paraIndex: para.paraIndex,
            paraId: para.paraId,
            paraSha256: para.paraSha256,
            paraCharLen: para.paraCharLen,
            commentCount,
            totalLikes: item.totalLikes,
            top1Likes: item.top1Likes,
            top3LikesSum: item.top3LikesSum,
            replyCountSum: item.replyCountSum,
            hasAuthorReply: item.hasAuthorReply,
            commentsPer100Chars,
            chapterParaPercentile,
            chapterMedianRatio,
            topComments: [...item.topComments],
        };
    });
}
