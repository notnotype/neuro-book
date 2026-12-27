/**
 * 加固版入库级零 PII（Zero-PII）评论脱敏、双桶代表性热评采样（含 `reply_count >= 3` 硬门槛）
 * 与五部位可见性感知的章内归一化段评突刺信号（docs/specs/radar/content-comments-and-corpus.md 输入 3、输出 4–6）。
 */

import {createHmac, randomBytes} from "node:crypto";
import {chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import type {
    ChapterParagraph,
    CommentLevel,
    ObservationVisibilityLevel,
    ParagraphCommentStat,
    PlatformId,
    RawCommentInput,
    RawParagraphCommentBundleInput,
    RedactedComment,
    SentimentBucket,
    SentimentSource,
} from "../contracts";

export const MAX_COMMENT_CODEPOINTS = 2_000;
export const REDACTION_RULE_VERSION = "radar-redaction-v3" as const;
export const SAMPLING_POLICY_VERSION = "radar-dual-bucket-v2" as const;

// 这些规则在 NFKC 归一后的文本上匹配（全角数字、字母、标点都能命中），替换落在原文上。
const EMAIL_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:[.。][A-Za-z0-9-]+)*[.。][A-Za-z]{2,}/gu;
const SOCIAL_CONTACT_RE = /(?:扣扣|企鹅号|微信号?|薇信|威信|[vV]信|抖音号?|(?<![A-Za-z])(?:qq|wx|vx|weixin))\s*(?:号)?\s*:?\s*[A-Za-z0-9_-]{5,24}/giu;
const SHORT_Q_RE = /(?:(?<![A-Za-z])q\s*:|加(?:我)?\s*q\s*:?)\s*\d{5,12}/giu;
const UID_RE = /(?<![A-Za-z])uid\s*[:=]?\s*\d{5,20}/giu;
const ID_CARD_RE = /(?<!\d)\d{17}[\dXx](?!\d)/gu;
const HOMOPHONE_GROUP_RE = /(?:群|裙|羊群|企鹅|扣扣)[^\d\n]{0,6}\d{6,11}/gu;
const MAINLAND_MOBILE_RE = /(?<!\d)(?:(?:\+\s?86|86)[\s-]?)?1[3-9]\d[\s.-]?\d{4}[\s.-]?\d{4}(?!\d)/gu;
const NO_AT_REPLY_RE = /(?:回复|引用)(?!\s*(?:大家|各位|我们|你们|他们|她们))\s*[^\s:@,.!?。、]{1,20}\s*:/gu;
/** 没有冒号时只认“昵称 + 说 / 的话 / 逗号”，并避开“回复很快”“回复评论”这类普通说法。 */
const BARE_REPLY_RE = /(?:回复|引用)(?!一下|一个|很|太|了|的|区|数|率|速度|评论|作者|楼主|@|大家|各位|别人|对方|[这那](?:些|个|条|样|位)|[我你您他她它]们?(?:说|的话|,))\s*[^\s:@,.!?。、]{2,8}?(?=说|的话|,)/gu;
const AT_MENTION_RE = /@([^\s@,。!?、:;.()【】[\]"'“”‘’「」『』《》<>]{1,24})/gu;

const REDACTED = "[已脱敏]";

const REDACTION_RULES: ReadonlyArray<readonly [RegExp, string]> = [
    [EMAIL_RE, REDACTED],
    [SOCIAL_CONTACT_RE, REDACTED],
    [SHORT_Q_RE, REDACTED],
    [UID_RE, REDACTED],
    [ID_CARD_RE, REDACTED],
    [HOMOPHONE_GROUP_RE, REDACTED],
    [MAINLAND_MOBILE_RE, REDACTED],
    [NO_AT_REPLY_RE, "回复 @读者："],
    [BARE_REPLY_RE, "回复 @读者"],
    [AT_MENTION_RE, "@读者"],
];

/** 按 NFKC 视图匹配 `pattern`，只改原文里命中的那几段，其余字符（含中文全角标点）原样保留。 */
function replaceNormalized(text: string, pattern: RegExp, replacement: string): string {
    let normalized = "";
    const starts: number[] = [];
    const ends: number[] = [];
    let offset = 0;
    for (const char of text) {
        const folded = char.normalize("NFKC");
        for (let i = 0; i < folded.length; i += 1) {
            starts.push(offset);
            ends.push(offset + char.length);
        }
        normalized += folded;
        offset += char.length;
    }
    let out = "";
    let copied = 0;
    for (const match of normalized.matchAll(pattern)) {
        const from = starts[match.index]!;
        const to = ends[match.index + match[0].length - 1]!;
        if (from < copied) continue;
        out += text.slice(copied, from) + replacement;
        copied = to;
    }
    return out + text.slice(copied);
}

function formatDateBucketInZone(date: Date, timeZone?: string): string {
    try {
        const parts = new Intl.DateTimeFormat("en-CA", {
            timeZone: timeZone || undefined,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        }).formatToParts(date);
        const y = parts.find((p) => p.type === "year")?.value;
        const m = parts.find((p) => p.type === "month")?.value;
        const d = parts.find((p) => p.type === "day")?.value;
        if (y && m && d) return `${y}-${m}-${d}`;
    } catch {
        // 非法时区标识回退本机日历分量
    }
    const y = String(date.getFullYear());
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

export function ensureLocalSalt(radarDir: string): Uint8Array {
    mkdirSync(radarDir, {recursive: true});
    const saltPath = join(radarDir, "salt.key");
    if (existsSync(saltPath)) {
        const existing = readFileSync(saltPath);
        if (existing.byteLength >= 32) {
            return new Uint8Array(existing.subarray(0, 32));
        }
    }
    return writeNewSaltFile(radarDir);
}

export function rotateLocalSalt(radarDir: string): Uint8Array {
    mkdirSync(radarDir, {recursive: true});
    return writeNewSaltFile(radarDir);
}

function writeNewSaltFile(radarDir: string): Uint8Array {
    const saltPath = join(radarDir, "salt.key");
    const generated = randomBytes(32);
    const tmpPath = join(radarDir, `.tmp-salt-${String(process.pid)}-${String(Date.now())}.key`);
    writeFileSync(tmpPath, generated, {mode: 0o600});
    try {
        chmodSync(tmpPath, 0o600);
    } catch {
        // Windows 文件系统不支持 POSIX 权限位时忽略
    }
    renameSync(tmpPath, saltPath);
    return new Uint8Array(generated);
}

export interface CommentIdentityScope {
    readonly platform: PlatformId;
    readonly workUid: string;
    readonly targetKind: CommentLevel;
    readonly chapterId?: string | null;
    readonly rawCommentId: string;
}

/**
 * 计算唯一作用域评论去重哈希（radar.corpus 输出 6）：
 * `HMAC-SHA256(salt, platform + ":" + workUid + ":" + targetKind + ":" + (chapterId ?? "") + ":" + rawCommentId)` 前 24 位小写十六进制。
 * 同时保留三参数兼容调用签名。
 */
export function hashCommentIdentity(
    salt: Uint8Array,
    scopeOrPlatform: CommentIdentityScope | PlatformId,
    legacyRawCommentId?: string,
): string {
    const payload = typeof scopeOrPlatform === "string"
        ? `${scopeOrPlatform}:${legacyRawCommentId ?? ""}`
        : `${scopeOrPlatform.platform}:${scopeOrPlatform.workUid}:${scopeOrPlatform.targetKind}:${scopeOrPlatform.chapterId ?? ""}:${scopeOrPlatform.rawCommentId}`;
    return createHmac("sha256", salt)
        .update(payload, "utf8")
        .digest("hex")
        .slice(0, 24);
}

/**
 * 评论正文脱敏（radar.corpus 输出 6）：邮箱、各类社交账号与书友群号、身份证号、手机号换成 `[已脱敏]`，
 * 回复前缀与 `@昵称` 换成 `@读者`。宁可误伤小说里的长数字，也不放过真实号码。
 */
export function redactCommentText(rawText: string): string {
    let cleaned = rawText.replace(/\r\n?/gu, "\n");
    for (const [pattern, replacement] of REDACTION_RULES) {
        cleaned = replaceNormalized(cleaned, pattern, replacement);
    }
    cleaned = cleaned.trim();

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
        return Number.isNaN(d.getTime()) ? null : formatDateBucketInZone(d, timeZone);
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

    // 缺年份的写法（"05-12"、"12-27 08:00"）交给 Date 会被补成 2001 年：没有四位年份就当未观测。
    if (!/(?<!\d)(?:19|20)\d{2}(?!\d)/u.test(text)) return null;
    const parsed = new Date(text);
    if (!Number.isNaN(parsed.getTime())) {
        return formatDateBucketInZone(parsed, timeZone);
    }
    return null;
}

export interface RedactCommentsOptions {
    readonly salt: Uint8Array;
    readonly saltGeneration?: number;
    readonly platform: PlatformId;
    readonly workUid?: string;
    readonly chapterId?: string | null;
    readonly paraIndex?: number | null;
    readonly paraId?: string | null;
    readonly paraSha256?: string | null;
    readonly contentSha256?: string | null;
    readonly defaultLevel?: CommentLevel;
    readonly defaultRatingScale?: number | null;
    readonly topLikedLimit?: number;
    readonly controversialLimit?: number;
    readonly timeZone?: string;
}

export const CONTROVERSIAL_MIN_REPLIES = 3;

/**
 * 对原始评论执行零 PII 脱敏与双桶代表性采样（radar.corpus 输出 5、6）：
 * - `top_liked`：按点赞降序前 `topLikedLimit`（缺省 10）条；
 * - `high_reply_controversial`：未进 `top_liked` 且满足硬门槛 `reply_count >= 3` 的高回复互动评，至多 `controversialLimit`（缺省 3）条；
 * - 书评严格保留 `ratingRaw` 与 `ratingScale`，无平台原生情绪标签时 `sentimentBucket = null`、`sentimentSource = null`。
 */
export function redactAndSampleComments(
    rawComments: readonly RawCommentInput[],
    options: RedactCommentsOptions,
): readonly RedactedComment[] {
    const topLikedLimit = Math.max(0, options.topLikedLimit ?? 10);
    const controversialLimit = Math.max(0, options.controversialLimit ?? 3);
    const saltGeneration = Math.max(1, options.saltGeneration ?? 1);
    const workUid = options.workUid ?? `${options.platform}:unknown`;

    type CandidateItem = Omit<RedactedComment, "sampleBucket" | "bucketRank">;
    const deduped = new Map<string, CandidateItem>();

    for (const raw of rawComments) {
        if (typeof raw?.text !== "string") continue;
        const textRedacted = redactCommentText(raw.text);
        if (textRedacted === "") continue;

        const level: CommentLevel = raw.level ?? options.defaultLevel ?? "paragraph";
        const createdAtBucket = toCreatedAtDateBucket(raw.createdAt, options.timeZone);
        const trimmedRawId = typeof raw.rawCommentId === "string" ? raw.rawCommentId.trim() : "";
        const hasExactId = trimmedRawId !== "";
        const effectiveRawKey = hasExactId
            ? trimmedRawId
            : `${String(raw.paraIndex ?? options.paraIndex ?? "")}:${createdAtBucket ?? ""}:${textRedacted}`;

        const hashId = hashCommentIdentity(options.salt, {
            platform: options.platform,
            workUid,
            targetKind: level,
            chapterId: options.chapterId ?? null,
            rawCommentId: effectiveRawKey,
        });
        if (deduped.has(hashId)) continue;

        const rawRatingVal = raw.ratingRaw !== undefined ? raw.ratingRaw : raw.rating;
        const ratingRaw = typeof rawRatingVal === "number" && Number.isFinite(rawRatingVal) ? rawRatingVal : null;
        const rawScaleVal = raw.ratingScale ?? options.defaultRatingScale ?? null;
        const ratingScale = ratingRaw !== null && typeof rawScaleVal === "number" && Number.isFinite(rawScaleVal) && rawScaleVal > 0
            ? rawScaleVal
            : (typeof raw.ratingScale === "number" && Number.isFinite(raw.ratingScale) && raw.ratingScale > 0 ? raw.ratingScale : null);

        const explicitPlatformTag: SentimentBucket | null =
            raw.platformSentimentTag ??
            (raw.sentimentSource === "platform_tag" ? (raw.sentimentBucket ?? null) : null);
        const sentimentSource: SentimentSource = explicitPlatformTag !== null ? "platform_tag" : null;
        const sentimentBucket: SentimentBucket | null = explicitPlatformTag;

        deduped.set(hashId, {
            commentIdHash: hashId,
            level,
            chapterId: options.chapterId ?? null,
            paraIndex: raw.paraIndex ?? options.paraIndex ?? null,
            paraId: raw.paraId ?? options.paraId ?? null,
            paraSha256: options.paraSha256 ?? null,
            contentSha256: options.contentSha256 ?? null,
            sourceScope: raw.sourceScope ?? "full_list",
            dedupCertainty: hasExactId ? "exact" : "approx",
            redactionRuleVersion: REDACTION_RULE_VERSION,
            saltGeneration,
            textRedacted,
            likeCount: Math.max(0, Math.trunc(raw.likeCount ?? 0)),
            replyCount: Math.max(0, Math.trunc(raw.replyCount ?? 0)),
            isAuthorReply: raw.isAuthorReply === true,
            ratingRaw,
            ratingScale,
            sentimentBucket,
            sentimentSource,
            readerProgressChapters: typeof raw.readerProgressChapters === "number" && Number.isFinite(raw.readerProgressChapters) && raw.readerProgressChapters >= 0
                ? Math.trunc(raw.readerProgressChapters)
                : null,
            sortEntry: raw.sortEntry ?? null,
            createdAtBucket,
            staleRevision: false,
        });
    }

    const all = [...deduped.values()];
    const byLikes = [...all].sort(
        (a, b) => (b.likeCount - a.likeCount) || (b.replyCount - a.replyCount) || a.commentIdHash.localeCompare(b.commentIdHash),
    );
    const topLiked = byLikes.slice(0, topLikedLimit);
    const pickedHashes = new Set(topLiked.map((c) => c.commentIdHash));

    const controversialCandidates = all
        .filter((c) => !pickedHashes.has(c.commentIdHash) && c.replyCount >= CONTROVERSIAL_MIN_REPLIES)
        .sort((a, b) => (b.replyCount - a.replyCount) || (a.likeCount - b.likeCount) || a.commentIdHash.localeCompare(b.commentIdHash))
        .slice(0, controversialLimit);

    return [
        ...topLiked.map((c, idx): RedactedComment => ({...c, sampleBucket: "top_liked", bucketRank: idx + 1})),
        ...controversialCandidates.map((c, idx): RedactedComment => ({
            ...c,
            sampleBucket: "high_reply_controversial",
            bucketRank: idx + 1,
        })),
    ];
}

export type RawParagraphCommentBundle = RawParagraphCommentBundleInput;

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
 * 计算章节段评统计与章内归一化热度信号（radar.corpus 输出 4）：
 * - `visibility === "complete"`：完整枚举全章 `0 .. N-1` 自然段，未出现段落补入真零 `commentCount = 0`，
 *   计算 `commentsPer100Chars`、`chapterParaPercentile`（全章相等时置 `0`）、`chapterMedianRatio`（带 `medianBaselineZero`）
 *   以及拉普拉斯平滑 `chapterMeanRatio = round((c + 1) / (mean + 1), 4)`；
 * - `visibility === "partial"`：仅输出已观测段落的原始计数，整章分位、中位倍率与平滑均值比一律置 `null`；
 * - `totalLikes`：仅当源站显式上报整段全量总赞（`reportedTotalLikes` 非空）时填入，严禁拿 Top 样本赞之和冒充全量总赞。
 */
export function computeParagraphCommentStats(
    paragraphs: readonly ChapterParagraph[],
    bundles: readonly RawParagraphCommentBundle[],
    redactOptions: {
        readonly salt: Uint8Array;
        readonly saltGeneration?: number;
        readonly platform: PlatformId;
        readonly workUid?: string;
        readonly chapterId: string;
        readonly contentSha256?: string | null;
        readonly visibility?: Extract<ObservationVisibilityLevel, "complete" | "partial">;
        readonly countIncludesReplies?: boolean | null;
        readonly topLikedLimit?: number;
        readonly controversialLimit?: number;
        readonly timeZone?: string;
    },
): readonly ParagraphCommentStat[] {
    if (paragraphs.length === 0) return [];
    const visibility: ObservationVisibilityLevel = redactOptions.visibility ?? "complete";
    const countIncludesReplies = redactOptions.countIncludesReplies ?? null;

    const byParaIndex = new Map<number, RawParagraphCommentBundle>();
    const byParaId = new Map<string, RawParagraphCommentBundle>();
    for (const bundle of bundles) {
        byParaIndex.set(bundle.paraIndex, bundle);
        if (typeof bundle.paraId === "string" && bundle.paraId !== "") {
            byParaId.set(bundle.paraId, bundle);
        }
    }

    const targetParagraphs = visibility === "partial"
        ? paragraphs.filter((p) => byParaIndex.has(p.paraIndex) || byParaId.has(p.paraId))
        : paragraphs;

    if (targetParagraphs.length === 0) return [];

    const rawCountsPerPara: number[] = [];
    const prepared = targetParagraphs.map((para) => {
        const bundle = byParaIndex.get(para.paraIndex) ?? byParaId.get(para.paraId);
        const rawList = bundle?.comments ?? [];
        const commentCount = Math.max(0, Math.trunc(bundle?.reportedCommentCount ?? 0), rawList.length);
        rawCountsPerPara.push(commentCount);

        const likesSorted = rawList
            .map((c) => Math.max(0, Math.trunc(c.likeCount ?? 0)))
            .sort((a, b) => b - a);
        const totalLikes = typeof bundle?.reportedTotalLikes === "number" && Number.isFinite(bundle.reportedTotalLikes) && bundle.reportedTotalLikes >= 0
            ? Math.trunc(bundle.reportedTotalLikes)
            : null;
        const top1Likes = likesSorted[0] ?? 0;
        const top3LikesSum = (likesSorted[0] ?? 0) + (likesSorted[1] ?? 0) + (likesSorted[2] ?? 0);
        const sumRawReplies = rawList.reduce((s, c) => s + Math.max(0, Math.trunc(c.replyCount ?? 0)), 0);
        const replyCountSum = Math.max(Math.trunc(bundle?.reportedReplyCountSum ?? 0), sumRawReplies);
        const hasAuthorReply = bundle?.hasAuthorReply === true || rawList.some((c) => c.isAuthorReply === true);

        const topComments = redactAndSampleComments(rawList, {
            salt: redactOptions.salt,
            saltGeneration: redactOptions.saltGeneration,
            platform: redactOptions.platform,
            workUid: redactOptions.workUid,
            chapterId: redactOptions.chapterId,
            paraIndex: para.paraIndex,
            paraId: para.paraId,
            paraSha256: para.paraSha256,
            contentSha256: redactOptions.contentSha256 ?? null,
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

    if (visibility === "partial") {
        return prepared.map((item): ParagraphCommentStat => ({
            paraIndex: item.para.paraIndex,
            paraId: item.para.paraId,
            paraSha256: item.para.paraSha256,
            paraCharLen: item.para.paraCharLen,
            visibility: "partial",
            countIncludesReplies,
            commentCount: item.commentCount,
            totalLikes: item.totalLikes,
            top1Likes: item.top1Likes,
            top3LikesSum: item.top3LikesSum,
            replyCountSum: item.replyCountSum,
            hasAuthorReply: item.hasAuthorReply,
            commentsPer100Chars: round4((item.commentCount / Math.max(1, item.para.paraCharLen)) * 100),
            chapterParaPercentile: null,
            chapterMedianRatio: null,
            medianBaselineZero: false,
            chapterMeanRatio: null,
            isShortOrTailMeme: item.para.isShortOrTailMeme,
            topComments: [...item.topComments],
        }));
    }

    const minCommentCount = Math.min(...rawCountsPerPara);
    const maxCommentCount = Math.max(...rawCountsPerPara);
    const allCountsEqual = minCommentCount === maxCommentCount;
    const chapterMedian = computeMedian(rawCountsPerPara);
    const medianBaselineZero = chapterMedian === 0;
    const medianDenom = Math.max(1, chapterMedian);
    const totalParas = targetParagraphs.length;
    const chapterMean = rawCountsPerPara.reduce((s, v) => s + v, 0) / totalParas;

    return prepared.map((item): ParagraphCommentStat => {
        const {para, commentCount} = item;
        const commentsPer100Chars = round4((commentCount / Math.max(1, para.paraCharLen)) * 100);
        let chapterParaPercentile = 0;
        if (!allCountsEqual && maxCommentCount > 0) {
            const strictlyLess = rawCountsPerPara.filter((c) => c < commentCount).length;
            chapterParaPercentile = totalParas <= 1 ? 0 : round4(strictlyLess / (totalParas - 1));
        }
        const chapterMedianRatio = round4(commentCount / medianDenom);
        const chapterMeanRatio = round4((commentCount + 1) / (chapterMean + 1));

        return {
            paraIndex: para.paraIndex,
            paraId: para.paraId,
            paraSha256: para.paraSha256,
            paraCharLen: para.paraCharLen,
            visibility: "complete",
            countIncludesReplies,
            commentCount,
            totalLikes: item.totalLikes,
            top1Likes: item.top1Likes,
            top3LikesSum: item.top3LikesSum,
            replyCountSum: item.replyCountSum,
            hasAuthorReply: item.hasAuthorReply,
            commentsPer100Chars,
            chapterParaPercentile,
            chapterMedianRatio,
            medianBaselineZero,
            chapterMeanRatio,
            isShortOrTailMeme: para.isShortOrTailMeme,
            topComments: [...item.topComments],
        };
    });
}
