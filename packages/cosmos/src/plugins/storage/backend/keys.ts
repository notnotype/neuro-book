/**
 * 情报条目去重键、内容变更指纹与 FTS5 安全查询转义工具（继承旧仓不变量）。
 */

import {createHash} from "node:crypto";

export interface ExternalKeyInput {
    readonly externalId?: string | null;
    readonly webUrl?: string | null;
    readonly title?: string | null;
    readonly contentText?: string | null;
    readonly publishedAt?: number | string | null;
    readonly locator?: unknown;
}

export interface ContentFingerprintInput {
    readonly title: string;
    readonly summary?: string | null;
    readonly contentText: string;
    readonly webUrl?: string | null;
    readonly contentKind?: string | null;
    readonly authorName?: string | null;
}

function stableStringify(value: unknown): string {
    if (value === null || value === undefined) return "null";
    if (typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) {
        return `[${value.map((item) => stableStringify(item)).join(",")}]`;
    }
    const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, entryValue]) => entryValue !== undefined)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return `{${entries.map(([key, entryValue]) => `${JSON.stringify(key)}:${stableStringify(entryValue)}`).join(",")}}`;
}

function normalizeWebUrl(raw: string): string | null {
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    try {
        const parsed = new URL(trimmed);
        parsed.hash = "";
        return parsed.href;
    } catch {
        return trimmed;
    }
}

/**
 * 三层确定性去重键：
 * 1. `external:<externalId>`（RSS guid/id 或 QQ `qq:<sourceId>:<messageId>`）
 * 2. `url:<normalizedWebUrl>`
 * 3. `fallback:<sha256(title \x1f contentText \x1f publishedAt \x1f stableStringify(locator))>`
 */
export function deriveExternalKey(input: ExternalKeyInput): string {
    const externalId = input.externalId?.trim();
    if (externalId) {
        return `external:${externalId}`;
    }
    const normalizedUrl = input.webUrl ? normalizeWebUrl(input.webUrl) : null;
    if (normalizedUrl) {
        return `url:${normalizedUrl}`;
    }
    const payload = [
        (input.title ?? "").trim(),
        (input.contentText ?? "").trim(),
        input.publishedAt === null || input.publishedAt === undefined ? "" : String(input.publishedAt),
        stableStringify(input.locator ?? null),
    ].join("\x1f");
    const digest = createHash("sha256").update(payload, "utf8").digest("hex");
    return `fallback:${digest}`;
}

/**
 * 内容变更指纹：仅包含正文核心字段，剔除互动 metrics 与发现渠道，防止伪修订。
 */
export function computeContentFingerprint(input: ContentFingerprintInput): string {
    const canonical = stableStringify({
        title: input.title.trim(),
        summary: input.summary?.trim() ?? null,
        contentText: input.contentText.trim(),
        webUrl: input.webUrl ? normalizeWebUrl(input.webUrl) : null,
        contentKind: input.contentKind?.trim() ?? "article",
        authorName: input.authorName?.trim() ?? null,
    });
    return createHash("sha256").update(canonical, "utf8").digest("hex");
}

const HAS_ALNUM_RE = /[\p{L}\p{N}]/u;

/**
 * FTS5 字面短语安全转义：避免用户输入 `-`、`*`、`()`、`OR`、`NEAR` 触发 `fts5: syntax error`。
 * 无有效检索词时返回 `null`，调用方应退化为非全文条件查询。
 */
export function toFtsMatchQuery(rawQuery: string): string | null {
    // NUL 会让 FTS5 在结束引号之前截断字面量（报 unterminated string），先当作分隔符。
    const tokens = rawQuery
        .replaceAll("\u0000", " ")
        .trim()
        .split(/\s+/u)
        .map((token) => token.trim())
        .filter((token) => token.length > 0 && HAS_ALNUM_RE.test(token));
    if (tokens.length === 0) return null;
    return tokens.map((token) => `"${token.replaceAll('"', '""')}"`).join(" ");
}
