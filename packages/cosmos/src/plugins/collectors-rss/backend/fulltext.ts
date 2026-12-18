/**
 * RSS 原文正文提取与封面图抓取：
 * - 当 RSS 条目正文过短（< 240 字或含“查看全文”等截断词）或缺少封面图时，按限速安全抓取 `webUrl`；
 * - 使用 `parse5` 剥离脚本、样式、导航、评论与侧边栏噪音，提取干净多段正文及 `og:image` / 正文图片；
 * - 严格执行 SSRF 防线（初始主机与逐跳重定向均经 `isUrlAllowedForServerFetch` 校验）、2 MiB 上限与超时；
 * - 提取失败或遇到反爬短页时优雅回退，不覆盖已有正文、不拖垮采集任务。
 */

import {parse, parseFragment} from "parse5";
import type {DefaultTreeAdapterTypes} from "parse5";

import type {NormalizedHtmlBlock, NormalizedInline} from "cosmos/plugins/safe-html/shared/contracts";
import {isReservedNonRoutableDomain, isUrlAllowedForServerFetch} from "cosmos/shared/host-guard";
import type {HostClassifier} from "cosmos/shared/host-guard";

import {decodeFeedBytes, MAX_REDIRECTS} from "./fetch-feed";

type HtmlNode = DefaultTreeAdapterTypes.Node;
type HtmlElement = DefaultTreeAdapterTypes.Element;

export const FULLTEXT_MIN_CHARS = 240;
export const MAX_ARTICLE_HTML_BYTES = 2 * 1024 * 1024;
export const DEFAULT_ARTICLE_TIMEOUT_MS = 8_000;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const TRUNCATION_RE = /(?:查看全文|阅读全文|继续阅读|点击阅读|前往阅读|展开全文|点击查看|read\s+more|continue\s+reading|\[\s*…\s*\]|\[\.\.\.\])\s*$/iu;
const SKIP_TAGS = new Set([
    "script", "style", "noscript", "template", "iframe", "object", "embed",
    "svg", "canvas", "nav", "header", "footer", "aside", "form", "button",
    "input", "select", "textarea", "dialog", "menu",
]);
const NOISE_ATTR_RE = /(?:^|[\s_-])(?:comment|comments|sidebar|related|recommend|share|social|breadcrumb|pagination|copyright|footer|navbar|nav|topbar|toolbar|menu|popup|modal|advert|ads|sponsor|subscribe|newsletter|cookie|banner|login|signup|author-bio|widget|toc|catalog)(?:$|[\s_-])/iu;
const POSITIVE_ATTR_RE = /(?:^|[\s_-])(?:article|post|entry|content|markdown|prose|story|main|body|detail|rich-text|richtext|wangEditor|post-content|article-content|entry-content)(?:$|[\s_-])/iu;
const BAD_IMAGE_RE = /(?:avatar|favicon|emoji|smiley|icon|logo|badge|spacer|pixel|blank|1x1|gravatar|tracking|analytics|\.svg(?:\?|$))/iu;

export interface ExtractedArticle {
    readonly paragraphs: readonly string[];
    readonly contentText: string;
    readonly coverUrl: string | null;
    readonly imageUrls: readonly string[];
}

export interface FetchWebArticleOptions {
    readonly fetch: typeof fetch;
    readonly url: string;
    readonly timeoutMs?: number;
    readonly isInternalHost?: HostClassifier;
    readonly allowInternalOrigin?: string | null;
}

export type FetchWebArticleOutcome =
    | {readonly ok: true; readonly finalUrl: string; readonly article: ExtractedArticle}
    | {readonly ok: false; readonly reason: string};

function isElement(node: HtmlNode): node is HtmlElement {
    return "tagName" in node;
}

function attrOf(element: HtmlElement, name: string): string | null {
    const found = element.attrs.find((attr) => attr.name.toLowerCase() === name);
    return found === undefined ? null : found.value.trim();
}

function resolveImageUrl(raw: string | null | undefined, baseUrl: string): string | null {
    if (raw === null || raw === undefined) return null;
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed.startsWith("data:") || trimmed.startsWith("javascript:")) return null;
    try {
        const normalized = trimmed.startsWith("//") ? `https:${trimmed}` : trimmed;
        const parsed = new URL(normalized, baseUrl);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
        return parsed.href;
    } catch {
        return null;
    }
}

function isLikelyContentImage(url: string, element?: HtmlElement): boolean {
    if (BAD_IMAGE_RE.test(url)) return false;
    if (element !== undefined) {
        const width = Number(attrOf(element, "width"));
        const height = Number(attrOf(element, "height"));
        if ((Number.isFinite(width) && width > 0 && width < 48) || (Number.isFinite(height) && height > 0 && height < 48)) {
            return false;
        }
        const cls = `${attrOf(element, "class") ?? ""} ${attrOf(element, "alt") ?? ""}`;
        if (/(?:avatar|icon|emoji|logo|badge)/iu.test(cls)) return false;
    }
    return true;
}

function isNoisyElement(element: HtmlElement): boolean {
    const tag = element.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag)) return true;
    if (attrOf(element, "aria-hidden") === "true" || attrOf(element, "hidden") !== null) return true;
    const style = (attrOf(element, "style") ?? "").replace(/\s+/gu, "").toLowerCase();
    if (style.includes("display:none") || style.includes("visibility:hidden")) return true;
    const marker = `${attrOf(element, "id") ?? ""} ${attrOf(element, "class") ?? ""}`.trim();
    if (marker !== "" && NOISE_ATTR_RE.test(marker) && !POSITIVE_ATTR_RE.test(marker)) return true;
    return false;
}

function cleanText(node: HtmlNode, skipNoisy = true): string {
    if (node.nodeName === "#text") return "value" in node ? node.value : "";
    if (!isElement(node)) {
        return "childNodes" in node ? node.childNodes.map((child) => cleanText(child, skipNoisy)).join("") : "";
    }
    const tag = node.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag)) return "";
    if (skipNoisy && isNoisyElement(node)) return "";
    if (tag === "br") return "\n";
    return node.childNodes.map((child) => cleanText(child, skipNoisy)).join("");
}

function squashSpaces(text: string): string {
    return text.replace(/[ \t\f\v]+/gu, " ").replace(/\n{3,}/gu, "\n\n").trim();
}

function linkTextLength(node: HtmlNode): number {
    if (!isElement(node)) return 0;
    const tag = node.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag)) return 0;
    if (tag === "a") return squashSpaces(cleanText(node, false)).length;
    return node.childNodes.reduce((sum, child) => sum + linkTextLength(child), 0);
}

function findElements(root: HtmlNode, predicate: (el: HtmlElement) => boolean, out: HtmlElement[] = []): HtmlElement[] {
    if (isElement(root)) {
        if (predicate(root)) out.push(root);
    }
    if ("childNodes" in root) {
        for (const child of root.childNodes) {
            findElements(child, predicate, out);
        }
    }
    return out;
}

function scoreContainer(element: HtmlElement): number {
    if (isNoisyElement(element)) return -1;
    const tag = element.tagName.toLowerCase();
    const paragraphs = findElements(element, (el) => el.tagName.toLowerCase() === "p" && !isNoisyElement(el));
    let pTextLen = 0;
    for (const p of paragraphs) {
        const len = squashSpaces(cleanText(p)).length;
        if (len >= 16) pTextLen += len;
    }
    const totalLen = squashSpaces(cleanText(element)).length;
    if (totalLen < 60) return -1;
    const linkLen = linkTextLength(element);
    const linkDensity = totalLen > 0 ? linkLen / totalLen : 1;
    if (linkDensity > 0.65) return -1;

    let score = pTextLen * 1.4 + Math.min(totalLen, 12_000) * 0.35;
    if (tag === "article") score += 600;
    else if (tag === "main") score += 350;
    const marker = `${attrOf(element, "id") ?? ""} ${attrOf(element, "class") ?? ""}`;
    if (POSITIVE_ATTR_RE.test(marker)) score += 300;
    if (NOISE_ATTR_RE.test(marker)) score -= 400;
    score *= (1 - Math.min(0.6, linkDensity * 0.7));
    return score;
}

function pickMainContainer(doc: HtmlNode): HtmlElement | null {
    const body = findElements(doc, (el) => el.tagName.toLowerCase() === "body")[0] ?? null;
    if (body === null) return null;
    const candidates = findElements(body, (el) => {
        const tag = el.tagName.toLowerCase();
        return tag === "article" || tag === "main" || tag === "section" || tag === "div";
    });
    let best: HtmlElement | null = null;
    let bestScore = 0;
    for (const candidate of candidates) {
        const score = scoreContainer(candidate);
        if (score > bestScore) {
            bestScore = score;
            best = candidate;
        }
    }
    return best ?? body;
}

function extractBlocksFromContainer(root: HtmlElement, baseUrl: string): {paragraphs: string[]; images: string[]} {
    const paragraphs: string[] = [];
    const seenParagraphs = new Set<string>();
    const images: string[] = [];
    const seenImages = new Set<string>();

    const pushParagraph = (raw: string): void => {
        const text = squashSpaces(raw);
        if (text.length < 4) return;
        if (seenParagraphs.has(text)) return;
        seenParagraphs.add(text);
        paragraphs.push(text);
    };

    const pushImage = (element: HtmlElement): void => {
        const candidate = attrOf(element, "data-original")
            ?? attrOf(element, "data-src")
            ?? attrOf(element, "data-actualsrc")
            ?? attrOf(element, "src");
        const resolved = resolveImageUrl(candidate, baseUrl);
        if (resolved === null || seenImages.has(resolved)) return;
        if (!isLikelyContentImage(resolved, element)) return;
        seenImages.add(resolved);
        images.push(resolved);
    };

    const walk = (node: HtmlNode, depth: number): void => {
        if (depth > 40 || paragraphs.length >= 200) return;
        if (!isElement(node)) return;
        if (isNoisyElement(node)) return;
        const tag = node.tagName.toLowerCase();

        if (tag === "img") {
            pushImage(node);
            return;
        }
        if (/^h[1-6]$/u.test(tag)) {
            const heading = squashSpaces(cleanText(node));
            if (heading.length >= 2) pushParagraph(heading);
            return;
        }
        if (tag === "p" || tag === "blockquote" || tag === "li") {
            // 收集段落内部的图片，同时保留干净正文
            for (const img of findElements(node, (el) => el.tagName.toLowerCase() === "img")) {
                pushImage(img);
            }
            const text = squashSpaces(cleanText(node));
            if (text.length >= 8) pushParagraph(tag === "li" ? `• ${text}` : text);
            return;
        }
        if (tag === "pre") {
            const code = cleanText(node, false).trim();
            if (code.length >= 4) pushParagraph(code);
            return;
        }
        for (const child of node.childNodes) {
            walk(child, depth + 1);
        }
    };

    walk(root, 0);

    // 兜底：部分老站点用 <div>/<br> 直接排段落而不包 <p>
    if (paragraphs.length === 0) {
        const fallback = cleanText(root).split(/\r?\n\s*\r?\n/u).map(squashSpaces).filter((part) => part.length >= 12);
        for (const part of fallback.slice(0, 80)) pushParagraph(part);
    }

    return {paragraphs, images};
}

/** 从完整 HTML 网页中提取干净多段正文、封面图（优先 `og:image`）与正文图片列表。 */
export function extractWebArticle(html: string, pageUrl: string): ExtractedArticle {
    const doc = parse(html);

    let coverUrl: string | null = null;
    const metaCandidates: string[] = [];
    for (const meta of findElements(doc, (el) => el.tagName.toLowerCase() === "meta")) {
        const prop = (attrOf(meta, "property") ?? attrOf(meta, "name") ?? "").toLowerCase();
        if (prop === "og:image" || prop === "og:image:secure_url" || prop === "twitter:image" || prop === "twitter:image:src") {
            const resolved = resolveImageUrl(attrOf(meta, "content"), pageUrl);
            if (resolved !== null && isLikelyContentImage(resolved)) {
                metaCandidates.push(resolved);
            }
        }
    }
    for (const link of findElements(doc, (el) => el.tagName.toLowerCase() === "link")) {
        if ((attrOf(link, "rel") ?? "").toLowerCase() === "image_src") {
            const resolved = resolveImageUrl(attrOf(link, "href"), pageUrl);
            if (resolved !== null && isLikelyContentImage(resolved)) {
                metaCandidates.push(resolved);
            }
        }
    }
    coverUrl = metaCandidates[0] ?? null;

    const main = pickMainContainer(doc);
    const extracted = main === null ? {paragraphs: [], images: []} : extractBlocksFromContainer(main, pageUrl);

    const imageUrls: string[] = [];
    const seen = new Set<string>();
    for (const candidate of [...(coverUrl === null ? [] : [coverUrl]), ...extracted.images]) {
        if (seen.has(candidate)) continue;
        seen.add(candidate);
        imageUrls.push(candidate);
    }

    return {
        paragraphs: extracted.paragraphs,
        contentText: extracted.paragraphs.join("\n\n").slice(0, 60_000),
        coverUrl: coverUrl ?? extracted.images[0] ?? null,
        imageUrls,
    };
}

/** 从 RSS 片段 HTML 里直接提取所有候选图片地址（不发起网络请求）。 */
export function extractInlineImageUrls(rawHtml: string | null | undefined, baseUrl: string): string[] {
    if (rawHtml === null || rawHtml === undefined || !rawHtml.includes("<")) return [];
    const fragment = parseFragment(rawHtml);
    const out: string[] = [];
    const seen = new Set<string>();
    for (const img of findElements(fragment, (el) => el.tagName.toLowerCase() === "img")) {
        const candidate = attrOf(img, "data-original") ?? attrOf(img, "data-src") ?? attrOf(img, "src");
        const resolved = resolveImageUrl(candidate, baseUrl);
        if (resolved === null || seen.has(resolved) || !isLikelyContentImage(resolved, img)) continue;
        seen.add(resolved);
        out.push(resolved);
    }
    return out;
}

/** 判断 RSS 条目正文是否过短或被截断，需要抓取 `webUrl` 补全正文。 */
export function needsFulltextEnrichment(text: string): boolean {
    const trimmed = text.trim();
    if (trimmed.length < FULLTEXT_MIN_CHARS) return true;
    return trimmed.length < 600 && TRUNCATION_RE.test(trimmed);
}

function inlinePlain(inlines: readonly NormalizedInline[]): string {
    return inlines.map((inline) => ("text" in inline ? inline.text : inlinePlain(inline.inlines))).join("");
}

function blockPlain(block: NormalizedHtmlBlock): string {
    switch (block.type) {
        case "paragraph":
        case "heading":
            return squashSpaces(inlinePlain(block.inlines));
        case "code":
            return block.text.trim();
        case "quote":
            return block.blocks.map(blockPlain).filter((part) => part !== "").join("\n");
        case "list":
            return block.items.map((item) => `• ${squashSpaces(inlinePlain(item.inlines))}`).filter((part) => part !== "• ").join("\n");
        case "table":
            return [block.columns.join(" | "), ...block.rows.map((row) => row.join(" | "))].filter((part) => part.trim() !== "").join("\n");
        case "image":
        case "divider":
            return "";
    }
}

/** 把 `cosmos.safe-html` 的结构化块还原成带段落分隔（`\n\n`）的纯净正文。 */
export function blocksToParagraphText(blocks: readonly NormalizedHtmlBlock[]): string {
    return blocks
        .map(blockPlain)
        .filter((part) => part !== "")
        .join("\n\n");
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

/** 受 SSRF 防线、超时与体积上限保护的网页抓取与正文/封面提取。 */
export async function fetchWebArticle(options: FetchWebArticleOptions): Promise<FetchWebArticleOutcome> {
    let initialUrl: URL;
    try {
        initialUrl = new URL(options.url);
    } catch {
        return {ok: false, reason: "invalid_url"};
    }
    if (initialUrl.protocol !== "http:" && initialUrl.protocol !== "https:") {
        return {ok: false, reason: "invalid_url"};
    }
    if (isReservedNonRoutableDomain(initialUrl.hostname)) {
        return {ok: false, reason: "reserved_domain"};
    }

    const timeoutMs = Math.max(1_000, Math.min(20_000, options.timeoutMs ?? DEFAULT_ARTICLE_TIMEOUT_MS));
    const signal = AbortSignal.timeout(timeoutMs);
    const guardOptions = {
        ...(options.isInternalHost === undefined ? {} : {isInternalHost: options.isInternalHost}),
        ...(options.allowInternalOrigin === undefined ? {} : {allowInternalOrigin: options.allowInternalOrigin}),
    };

    try {
        let current = initialUrl;
        if (!(await raceAbort(isUrlAllowedForServerFetch(current, guardOptions), signal))) {
            return {ok: false, reason: "ssrf_blocked"};
        }

        let response: Response;
        for (let hop = 0; ; hop += 1) {
            response = await options.fetch(current.href, {
                headers: {
                    accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5",
                    "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
                    "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                },
                redirect: "manual",
                signal,
            });
            const location = REDIRECT_STATUSES.has(response.status) ? response.headers.get("location") : null;
            if (location === null) break;
            await response.body?.cancel();
            if (hop >= MAX_REDIRECTS) return {ok: false, reason: "too_many_redirects"};
            let next: URL;
            try {
                next = new URL(location, current);
            } catch {
                return {ok: false, reason: "redirect_blocked"};
            }
            if (!(await raceAbort(isUrlAllowedForServerFetch(next, guardOptions), signal))) {
                return {ok: false, reason: "redirect_blocked"};
            }
            current = next;
        }

        if (!response.ok) {
            await response.body?.cancel();
            return {ok: false, reason: `http_${String(response.status)}`};
        }
        const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
        if (contentType !== "" && !contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
            await response.body?.cancel();
            return {ok: false, reason: "non_html"};
        }
        const bytes = await readCapped(response, MAX_ARTICLE_HTML_BYTES);
        if (bytes === null) return {ok: false, reason: "body_too_large"};
        const html = decodeFeedBytes(bytes, response.headers.get("content-type"));
        return {ok: true, finalUrl: current.href, article: extractWebArticle(html, current.href)};
    } catch (error) {
        const name = error instanceof Error ? error.name : "Error";
        return {ok: false, reason: name === "TimeoutError" ? "timeout" : "network_error"};
    }
}
