/**
 * 章节正文清洗、付费残页前置拦截、作者的话物理剥离与抗改稿段落偏移切分
 * （docs/specs/radar/content-comments-and-corpus.md 输入与前置条件 2、输出 1–3、失败码 3/4/7）。
 *
 * 硬约束：
 * 1. VIP 付费墙与试读残页硬校验严格先于正文入库与 `< 300` 字请假条判定；
 * 2. 严禁将直角引号「」『』与弯引号“”‘’互转，严禁强加段首缩进或跨自然段合并；
 * 3. `author_ps_text` 与 `body_text` 物理分离；
 * 4. 每个段落满足 `bodyText.slice(charStart, charEnd) === text` 的 UTF-16 码点对齐切片不变量，
 *    无原生段 ID 时生成抗改稿锚点 `p_<paraSha256前12位>_<occurrenceIndex>`。
 */

import {createHash} from "node:crypto";

import {
    createDefaultObservationVisibility,
    defaultUsageScopeForTier,
} from "../contracts";
import type {
    AccessTier,
    AuthorNoteSeparation,
    ChapterObservationVisibility,
    ChapterParagraph,
    ContentUsageScope,
    FetchedChapterPayload,
} from "../contracts";
import {RadarError} from "../errors";

export const MAX_CHAPTER_BODY_BYTES = 512 * 1024;

const NAMED_HTML_ENTITIES: Readonly<Record<string, string>> = {
    nbsp: " ",
    amp: "&",
    lt: "<",
    gt: ">",
    quot: "\"",
    apos: "'",
    ldquo: "“",
    rdquo: "”",
    lsquo: "‘",
    rsquo: "’",
    hellip: "……",
    mdash: "——",
    ndash: "–",
    middot: "·",
};

const AUTHOR_NOTE_TITLE_RE = /(?:请假|假条|感言|上架|通知|公告|致谢|完结感言|单章|推迟更新|停更|延更)/u;
const DIALOGUE_SPAN_RE = /(?:“[^”\n]*”|「[^」\n]*」|『[^』\n]*』|"[^"\n]*")/gu;
const STAT_PANEL_BRACKET_RE = /【[^】\n]{1,24}[：:][^】\n]{1,48}】/gu;
const STAT_PANEL_MULTI_KV_BRACKET_RE = /【[^】\n]{1,120}[：:][^】\n]{1,120}[|｜/，,;\s]+[^】\n]{1,40}[：:][^】\n]{1,120}】/u;
const STAT_PANEL_LINE_RE = /(?:姓名|属性|等级|境界|力量|敏捷|体质|精神|智力|技能|天赋|气血|修为|寿元|功法|剑意|灵力|悟性|根骨|面板|宿主|战力|生命值|法力值)\s*[：:]\s*[^\s，。；,\n]+/gu;
const TAIL_MEME_RE = /(?:求月票|求推荐|求收藏|求订阅|求追读|求打赏|求刀片|求营养液|求票|催更|加更|悬赏|月票加更|保底第|感谢.{0,12}打赏|祝大家)/u;

const PAYWALL_HTML_MARKER_RE = /(?:class|id)\s*=\s*["'][^"']*(?:vip-pay|pay-box|subscribe-box|read-subscribe|chapter-lock|vip_buy|j_subscribe|need-buy|lock-chapter|paywall|vip-mask|reader-pay)[^"']*["']|data-vip-locked\s*=\s*["']true["']/iu;
const PAYWALL_TEXT_RE = /(?:订阅本章(?:后)?继续阅读|请订阅(?:本章)?后(?:继续)?阅读|购买本章(?:后)?继续阅读|本章为\s*VIP\s*章节|本章为付费章节|VIP章节需要订阅|开通会员(?:后)?继续阅读|付费解锁(?:本章|全文)|尚未(?:订阅|购买)本章|余额不足[，,\s]*请充值|试读(?:已)?结束[，,\s]*(?:请|订阅|购买|解锁))/iu;

/** 检测私用区与反爬西夏文映射区间（`U+E000..U+F8FF`、`U+17000..U+18D8F`、`U+F0000..U+10FFFF`）。 */
export function hasUnmappedPuaCodepoints(text: string): boolean {
    for (const ch of text) {
        const cp = ch.codePointAt(0);
        if (cp === undefined) continue;
        if (
            (cp >= 0xe000 && cp <= 0xf8ff) ||
            (cp >= 0x17000 && cp <= 0x18d8f) ||
            (cp >= 0xf0000 && cp <= 0x10ffff)
        ) {
            return true;
        }
    }
    return false;
}

export interface PaywallDetectionResult {
    readonly isPaywalled: boolean;
    readonly reason: string | null;
}

/**
 * VIP 付费墙与试读截断残页前置校验（radar.corpus 输入与前置条件 2）：
 * 必须在一切正文落盘与 `< 300` 字请假条判定之前运行，防止“120 字试读 + 订阅提示”误入库为 `is_author_note_only`。
 */
export function detectPaywallOrTruncatedPreview(input: {
    readonly rawHtml?: string | null;
    readonly bodyText: string;
    readonly isVip?: boolean;
    readonly isLockedFlag?: boolean;
}): PaywallDetectionResult {
    if (input.isLockedFlag === true) {
        return {isPaywalled: true, reason: "explicit_locked_flag"};
    }
    if (typeof input.rawHtml === "string" && input.rawHtml !== "") {
        if (PAYWALL_HTML_MARKER_RE.test(input.rawHtml)) {
            return {isPaywalled: true, reason: "paywall_dom_marker"};
        }
        if (PAYWALL_TEXT_RE.test(input.rawHtml)) {
            return {isPaywalled: true, reason: "paywall_prompt_in_html"};
        }
    }
    const trimmed = input.bodyText.trim();
    if (PAYWALL_TEXT_RE.test(trimmed)) {
        // 仅在短章试读或章尾截断处出现付费墙提示词时拦截，避免长篇正文中角色台词偶然提及被误杀
        const codepoints = Array.from(trimmed);
        const tailWindow = codepoints.slice(Math.max(0, codepoints.length - 200)).join("");
        if (codepoints.length < 1200 || PAYWALL_TEXT_RE.test(tailWindow)) {
            return {isPaywalled: true, reason: "paywall_prompt_in_text"};
        }
    }
    if (input.isVip === true && trimmed.length === 0) {
        return {isPaywalled: true, reason: "empty_vip_chapter"};
    }
    return {isPaywalled: false, reason: null};
}

export function decodeHtmlEntitiesPreservingQuotes(raw: string): string {
    return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/gu, (full, entity: string) => {
        if (entity.startsWith("#x") || entity.startsWith("#X")) {
            const cp = Number.parseInt(entity.slice(2), 16);
            return Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
        }
        if (entity.startsWith("#")) {
            const cp = Number.parseInt(entity.slice(1), 10);
            return Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
        }
        return NAMED_HTML_ENTITIES[entity] ?? full;
    });
}

/**
 * 将章节 HTML 片段清洗为纯文本，仅剥离脚本、样式、注释、HTML 标签与首尾空行，
 * 100% 保留源文本的自然段换行与原始引号字符。
 */
export function cleanChapterHtmlToText(html: string): string {
    const withoutNoise = html
        .replace(/<!--[\s\S]*?-->/gu, "")
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, "")
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, "")
        .replace(/<br\s*\/?>/giu, "\n")
        .replace(/<\/(?:p|div|li|section|article|h[1-6])>/giu, "\n")
        .replace(/<(?:p|div)\b[^>]*>/giu, "\n")
        .replace(/<[^>]+>/gu, "");

    const decoded = decodeHtmlEntitiesPreservingQuotes(withoutNoise).replace(/\r\n?/gu, "\n");
    const lines = decoded.split("\n");

    let start = 0;
    while (start < lines.length && lines[start]!.trim() === "") start += 1;
    let end = lines.length - 1;
    while (end >= start && lines[end]!.trim() === "") end -= 1;

    const kept: string[] = [];
    let consecutiveBlank = 0;
    for (let i = start; i <= end; i += 1) {
        const line = lines[i]!;
        if (line.trim() === "") {
            consecutiveBlank += 1;
            if (consecutiveBlank <= 1) kept.push("");
        } else {
            consecutiveBlank = 0;
            kept.push(line);
        }
    }
    return kept.join("\n");
}

export function assertChapterBodySizeWithinLimit(bodyText: string): void {
    const bytes = Buffer.byteLength(bodyText, "utf8");
    if (bytes > MAX_CHAPTER_BODY_BYTES) {
        throw new RadarError(
            "content-too-large",
            `chapter body size (${String(bytes)} bytes) exceeds safety limit (${String(MAX_CHAPTER_BODY_BYTES)} bytes)`,
        );
    }
}

export function detectAuthorNoteOnlyWithReason(input: {
    readonly chapterTitle: string;
    readonly bodyText: string;
    readonly authorPsText?: string | null;
}): {readonly isAuthorNoteOnly: boolean; readonly reason: string | null} {
    const trimmedBody = input.bodyText.trim();
    if (trimmedBody.length === 0) {
        return {
            isAuthorNoteOnly: true,
            reason: input.authorPsText ? "author_ps_only_no_narrative_body" : "empty_narrative_body",
        };
    }
    const bodyCodepoints = Array.from(trimmedBody).length;
    if (bodyCodepoints < 300 && AUTHOR_NOTE_TITLE_RE.test(input.chapterTitle)) {
        return {
            isAuthorNoteOnly: true,
            reason: "short_chapter_with_notice_title",
        };
    }
    return {isAuthorNoteOnly: false, reason: null};
}

export function detectAuthorNoteOnly(input: {
    readonly chapterTitle: string;
    readonly bodyText: string;
    readonly authorPsText?: string | null;
}): boolean {
    return detectAuthorNoteOnlyWithReason(input).isAuthorNoteOnly;
}

function round4(val: number): number {
    return Math.round(val * 10_000) / 10_000;
}

function computeDialogueCharRatio(text: string, paraCharLen: number): number {
    if (paraCharLen <= 0) return 0;
    let quotedChars = 0;
    for (const match of text.matchAll(DIALOGUE_SPAN_RE)) {
        quotedChars += Array.from(match[0]).length;
    }
    return Math.min(1, round4(quotedChars / paraCharLen));
}

function detectStatPanelParagraph(text: string): boolean {
    if (STAT_PANEL_MULTI_KV_BRACKET_RE.test(text)) return true;
    const bracketMatches = text.match(STAT_PANEL_BRACKET_RE);
    if (bracketMatches !== null && bracketMatches.length >= 2) return true;
    const kvMatches = text.match(STAT_PANEL_LINE_RE);
    return kvMatches !== null && kvMatches.length >= 2;
}

function isHighSurrogate(code: number): boolean {
    return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
    return code >= 0xdc00 && code <= 0xdfff;
}

function normalizeNativeParaId(raw: string | null | undefined): string {
    if (typeof raw !== "string") return "";
    const trimmed = raw.trim().slice(0, 88);
    if (trimmed === "") return "";
    return trimmed.startsWith("seg_") ? trimmed : `seg_${trimmed}`;
}

/**
 * 在不改动 `bodyText` 任何字符的前提下切分自然段，计算对齐 Unicode 码点边界的 UTF-16 `[charStart, charEnd)`、
 * `paraCharLen`、`paraSha256`、抗改稿 `paraId`（`seg_<nativeId>` 或 `p_<sha256前12位>_<occurrenceIndex>`）
 * 以及 `dialogueCharRatio`、`isDialogue`、`isStatPanel`、`isShortOrTailMeme`（radar.corpus 输出 3）。
 */
export function splitChapterParagraphs(
    bodyText: string,
    nativeParaIds?: Readonly<Record<number, string>> | readonly (string | null | undefined)[],
): readonly ChapterParagraph[] {
    assertChapterBodySizeWithinLimit(bodyText);
    const rawSlices: Array<{
        readonly paraIndex: number;
        readonly paraId: string;
        readonly charStart: number;
        readonly charEnd: number;
        readonly paraCharLen: number;
        readonly text: string;
        readonly paraSha256: string;
        readonly dialogueCharRatio: number;
        readonly isDialogue: boolean;
        readonly isStatPanel: boolean;
    }> = [];

    const occurrenceBySha = new Map<string, number>();
    const totalLen = bodyText.length;
    let cursor = 0;
    let paraIndex = 0;

    while (cursor < totalLen) {
        let lineEnd = bodyText.indexOf("\n", cursor);
        if (lineEnd < 0) lineEnd = totalLen;

        let start = cursor;
        let end = lineEnd;
        while (start < end && isParagraphTrimWhitespace(bodyText.charCodeAt(start))) {
            start += 1;
        }
        while (end > start && isParagraphTrimWhitespace(bodyText.charCodeAt(end - 1))) {
            end -= 1;
        }
        // 防御性对齐 UTF-16 代理对边界，绝不切出半个代理码元
        if (start < end && isLowSurrogate(bodyText.charCodeAt(start)) && start > 0 && isHighSurrogate(bodyText.charCodeAt(start - 1))) {
            start -= 1;
        }
        if (end > start && isHighSurrogate(bodyText.charCodeAt(end - 1)) && end < totalLen && isLowSurrogate(bodyText.charCodeAt(end))) {
            end += 1;
        }

        if (end > start) {
            const text = bodyText.slice(start, end);
            const paraSha256 = createHash("sha256").update(text, "utf8").digest("hex");
            const occ = occurrenceBySha.get(paraSha256) ?? 0;
            occurrenceBySha.set(paraSha256, occ + 1);

            const rawNativeId = Array.isArray(nativeParaIds)
                ? nativeParaIds[paraIndex]
                : (nativeParaIds as Readonly<Record<number, string>> | undefined)?.[paraIndex];
            const cleanNativeId = normalizeNativeParaId(rawNativeId);
            const paraId = cleanNativeId !== "" ? cleanNativeId : `p_${paraSha256.slice(0, 12)}_${String(occ)}`;

            const paraCharLen = Array.from(text).length;
            const dialogueCharRatio = computeDialogueCharRatio(text, paraCharLen);

            rawSlices.push({
                paraIndex,
                paraId,
                charStart: start,
                charEnd: end,
                paraCharLen,
                text,
                paraSha256,
                dialogueCharRatio,
                isDialogue: dialogueCharRatio >= 0.3,
                isStatPanel: detectStatPanelParagraph(text),
            });
            paraIndex += 1;
        }

        cursor = lineEnd + 1;
    }

    const totalParas = rawSlices.length;
    return rawSlices.map((item): ChapterParagraph => {
        const isTailPosition = item.paraIndex >= Math.max(0, totalParas - 2);
        const isShortOrTailMeme = item.paraCharLen < 10 || (isTailPosition && TAIL_MEME_RE.test(item.text));
        return {
            ...item,
            isShortOrTailMeme,
        };
    });
}

function isParagraphTrimWhitespace(code: number): boolean {
    return code === 0x20 || code === 0x09 || code === 0x0d || code === 0x3000 || code === 0xfeff;
}

export function buildFetchedChapterPayload(input: {
    readonly workUid: string;
    readonly chapterId: string;
    readonly chapterIndex: number;
    readonly volumeName?: string | null;
    readonly chapterTitle: string;
    readonly isVip: boolean;
    readonly isLockedFlag?: boolean;
    readonly rawHtml?: string | null;
    readonly accessTier?: AccessTier;
    readonly usageScope?: ContentUsageScope;
    readonly publishedAt?: string | null;
    readonly bodyText: string;
    readonly authorPsText?: string | null;
    readonly authorNoteSeparation?: AuthorNoteSeparation;
    readonly isAuthorNoteOnly?: boolean;
    readonly chapterKindReason?: string | null;
    readonly chapterCommentCount?: number | null;
    readonly visibility?: Partial<ChapterObservationVisibility>;
    readonly capturedAt?: string;
    readonly nativeParaIds?: Readonly<Record<number, string>> | readonly (string | null | undefined)[];
}): FetchedChapterPayload {
    const normalizedBody = input.bodyText.replace(/\r\n?/gu, "\n");
    assertChapterBodySizeWithinLimit(normalizedBody);

    // 1. 严格先执行 VIP 付费墙与试读截断残页门禁，先于一切 `< 300` 字请假条判定
    const paywall = detectPaywallOrTruncatedPreview({
        rawHtml: input.rawHtml,
        bodyText: normalizedBody,
        isVip: input.isVip,
        isLockedFlag: input.isLockedFlag,
    });
    if (paywall.isPaywalled) {
        throw new RadarError(
            "auth-required",
            `chapter "${input.chapterId}" of "${input.workUid}" hit VIP paywall or truncated preview (${paywall.reason ?? "locked"})`,
            {detail: {workUid: input.workUid, chapterId: input.chapterId, reason: paywall.reason}},
        );
    }

    // 2. 校验无未映射反爬私用区码点残留（radar.data-layer 输出 8、radar.corpus 失败码 4）
    if (hasUnmappedPuaCodepoints(normalizedBody)) {
        throw new RadarError(
            "incomplete-chapter-excluded",
            `chapter "${input.chapterId}" of "${input.workUid}" contains unmapped PUA cipher codepoints`,
            {detail: {workUid: input.workUid, chapterId: input.chapterId}},
        );
    }

    const normalizedPs = input.authorPsText !== undefined && input.authorPsText !== null && input.authorPsText.trim() !== ""
        ? input.authorPsText.replace(/\r\n?/gu, "\n").trim()
        : null;
    if (normalizedPs !== null && hasUnmappedPuaCodepoints(normalizedPs)) {
        throw new RadarError(
            "incomplete-chapter-excluded",
            `chapter "${input.chapterId}" author note contains unmapped PUA cipher codepoints`,
            {detail: {workUid: input.workUid, chapterId: input.chapterId}},
        );
    }

    const paragraphs = splitChapterParagraphs(normalizedBody, input.nativeParaIds);
    const charCount = paragraphs.reduce((sum, p) => sum + p.paraCharLen, 0);
    const contentSha256 = createHash("sha256").update(normalizedBody, "utf8").digest("hex");

    const noteCheck = detectAuthorNoteOnlyWithReason({
        chapterTitle: input.chapterTitle,
        bodyText: normalizedBody,
        authorPsText: normalizedPs,
    });
    const isAuthorNoteOnly = input.isAuthorNoteOnly ?? noteCheck.isAuthorNoteOnly;
    const chapterKindReason = input.chapterKindReason !== undefined
        ? input.chapterKindReason
        : (isAuthorNoteOnly ? noteCheck.reason : null);

    const accessTier: AccessTier = input.accessTier ?? (input.isVip ? "vip_purchased_cdp" : "public_free");
    const usageScope = input.usageScope ?? defaultUsageScopeForTier(accessTier);
    const capturedAt = input.capturedAt ?? new Date().toISOString();
    const visibility = createDefaultObservationVisibility({
        body: {status: "complete", capturedAt, reasonCode: null},
        ...input.visibility,
    });

    return {
        workUid: input.workUid,
        chapterId: input.chapterId,
        chapterIndex: input.chapterIndex,
        volumeName: input.volumeName ?? null,
        chapterTitle: input.chapterTitle.trim() || `第${String(input.chapterIndex)}章`,
        isVip: input.isVip,
        accessTier,
        usageScope,
        publishedAt: input.publishedAt ?? null,
        bodyText: normalizedBody,
        authorPsText: normalizedPs,
        authorNoteSeparation: input.authorNoteSeparation ?? (normalizedPs !== null ? "native_dom" : "none"),
        isAuthorNoteOnly,
        chapterKindReason,
        charCount,
        contentSha256,
        chapterCommentCount: input.chapterCommentCount ?? null,
        visibility,
        paragraphs: [...paragraphs],
    };
}
