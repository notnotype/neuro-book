/**
 * RSS 2.0、RSS 1.0（RDF）、Atom 与 JSON Feed 的解析，输出统一的 `ParsedFeed`。
 *
 * 安全：外部订阅源不可信。XML 一律拒绝带 `<!DOCTYPE` 或 `<!ENTITY` 声明的文档，不存在外部实体（XXE）与
 * 实体膨胀（“十亿笑声”）的入口，此后解析器只会展开 XML 预定义的五个实体与数字字符引用
 * （非法码位换成 U+FFFD，不会变成控制字符）。
 * 条目里的 HTML 不在这里清洗，由调用方交给 `cosmos.safe-html` 的 `normalizeUntrustedHtml`。
 */

import {XMLParser} from "fast-xml-parser";

export type FeedFormat = "rss2" | "rss1" | "atom" | "jsonfeed";

export interface ParsedFeedItem {
    readonly externalId: string | null;
    readonly title: string;
    readonly link: string | null;
    /** 原始摘要，可能含 HTML。 */
    readonly summary: string | null;
    /** 原始正文，可能含 HTML；没有正文时回落到摘要。 */
    readonly content: string | null;
    readonly authorName: string | null;
    readonly publishedAt: number | null;
    readonly tags: readonly string[];
    /** 订阅源条目里自带的候选图片地址（enclosure / media:thumbnail / media:content / JSON Feed image）。 */
    readonly imageUrls?: readonly string[];
}

export interface ParsedFeed {
    readonly format: FeedFormat;
    readonly title: string;
    readonly items: readonly ParsedFeedItem[];
}

export class FeedParseError extends Error {
    constructor(readonly code: "empty" | "doctype_forbidden" | "malformed" | "unsupported", message: string) {
        super(message);
        this.name = "FeedParseError";
    }
}

const MAX_ITEMS = 500;

const PREDEFINED_ENTITIES: Readonly<Record<string, string>> = {amp: "&", lt: "<", gt: ">", quot: '"', apos: "'"};

/** XML 1.0 的合法字符：制表、换行、回车，以及除代理项与 U+FFFE、U+FFFF 之外的 U+0020 到 U+10FFFF。 */
function isXmlChar(codePoint: number): boolean {
    return codePoint === 0x9 || codePoint === 0xa || codePoint === 0xd
        || (codePoint >= 0x20 && codePoint <= 0xd7ff)
        || (codePoint >= 0xe000 && codePoint <= 0xfffd)
        || (codePoint >= 0x10000 && codePoint <= 0x10ffff);
}

/**
 * 一遍扫描只认 XML 预定义的五个实体与数字字符引用，不依赖也不允许任何自定义实体（DOCTYPE 已在解析前拒绝）。
 * 一遍替换意味着 `&amp;#8217;` 只解一层成字面的 `&#8217;`，不会被再解成字符；非法码位换成 U+FFFD。
 * 解析器库默认把“数字引用解码”和一整张 HTML 命名实体表绑在一起，所以这里接管解码。
 */
const xmlEntityDecoder = {
    setExternalEntities: (): void => undefined,
    addInputEntities: (): void => undefined,
    reset: (): void => undefined,
    setXmlVersion: (): void => undefined,
    decode: (text: string): string => text.replace(/&(?:#(\d{1,8})|#[xX]([0-9a-fA-F]{1,8})|(amp|lt|gt|quot|apos));/gu, (_match, decimal?: string, hex?: string, name?: string) => {
        if (name !== undefined) return PREDEFINED_ENTITIES[name]!;
        const codePoint = decimal !== undefined ? Number.parseInt(decimal, 10) : Number.parseInt(hex!, 16);
        return isXmlChar(codePoint) ? String.fromCodePoint(codePoint) : "\uFFFD";
    }),
};

const xmlParser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    textNodeName: "#text",
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: true,
    processEntities: true,
    entityDecoder: xmlEntityDecoder,
    removeNSPrefix: false,
});

// Atom 的 `type="xhtml"` 正文是内嵌的 XML 子树，常规解析会把混排的文本与标签拆散；
// 停在 `content` 与 `summary` 取回原始子树文本，再交给 safe-html 当 HTML 处理。只在文档里出现 xhtml 时才解析第二遍。
const xhtmlRawParser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    textNodeName: "#text",
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: true,
    processEntities: false,
    htmlEntities: false,
    removeNSPrefix: false,
    stopNodes: ["*.content", "*.summary"],
});

type Node = Record<string, unknown>;

function asArray(value: unknown): unknown[] {
    if (value === undefined || value === null) return [];
    return Array.isArray(value) ? value : [value];
}

function isNode(value: unknown): value is Node {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 取节点的文本：字符串、带属性的 `{#text}`、CDATA 都归一成字符串。 */
function text(value: unknown): string | null {
    if (typeof value === "string") return value.trim() === "" ? null : value.trim();
    if (typeof value === "number") return String(value);
    if (isNode(value)) return text(value["#text"]);
    if (Array.isArray(value)) return text(value[0]);
    return null;
}

function parseDate(raw: string | null): number | null {
    if (raw === null) return null;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : null;
}

function collectTags(...sources: unknown[]): string[] {
    const tags = new Set<string>();
    for (const source of sources) {
        for (const entry of asArray(source)) {
            const value = isNode(entry) ? (text(entry["@_term"]) ?? text(entry)) : text(entry);
            if (value !== null) tags.add(value.slice(0, 40));
        }
    }
    return [...tags].slice(0, 10);
}

function collectMediaUrls(...sources: unknown[]): string[] {
    const urls = new Set<string>();
    const add = (candidate: string | null): void => {
        if (candidate === null) return;
        const trimmed = candidate.trim();
        if (trimmed !== "" && !trimmed.startsWith("data:")) urls.add(trimmed);
    };
    for (const source of sources) {
        for (const entry of asArray(source)) {
            if (typeof entry === "string") {
                add(entry);
                continue;
            }
            if (!isNode(entry)) continue;
            const type = (text(entry["@_type"]) ?? text(entry["mime_type"]) ?? "").toLowerCase();
            const medium = (text(entry["@_medium"]) ?? "").toLowerCase();
            const rel = (text(entry["@_rel"]) ?? "").toLowerCase();
            const href = text(entry["@_url"]) ?? text(entry["@_href"]) ?? text(entry["url"]);
            if (href === null) continue;
            const looksImage = type.startsWith("image/") || medium === "image"
                || /\.(?:jpe?g|png|webp|gif|avif)(?:\?|$)/iu.test(href);
            if (rel === "" || rel === "enclosure") {
                if (looksImage || (type === "" && medium === "")) add(href);
            }
        }
    }
    return [...urls].slice(0, 6);
}

function parseRss2(channel: Node): ParsedFeed {
    const items = asArray(channel["item"]).filter(isNode).slice(0, MAX_ITEMS).map((item): ParsedFeedItem => {
        const guid = text(item["guid"]);
        const description = text(item["description"]);
        const encoded = text(item["content:encoded"]);
        const imageUrls = collectMediaUrls(item["media:thumbnail"], item["media:content"], item["enclosure"]);
        return {
            externalId: guid,
            title: text(item["title"]) ?? "",
            link: text(item["link"]),
            summary: description,
            content: encoded ?? description,
            authorName: text(item["dc:creator"]) ?? text(item["author"]),
            publishedAt: parseDate(text(item["pubDate"]) ?? text(item["dc:date"])),
            tags: collectTags(item["category"]),
            ...(imageUrls.length > 0 ? {imageUrls} : {}),
        };
    });
    return {format: "rss2", title: text(channel["title"]) ?? "", items};
}

function parseRss1(rdf: Node): ParsedFeed {
    const channel = isNode(rdf["channel"]) ? rdf["channel"] : {};
    const items = asArray(rdf["item"]).filter(isNode).slice(0, MAX_ITEMS).map((item): ParsedFeedItem => {
        const description = text(item["description"]);
        const imageUrls = collectMediaUrls(item["media:thumbnail"], item["media:content"]);
        return {
            externalId: text(item["@_rdf:about"]),
            title: text(item["title"]) ?? "",
            link: text(item["link"]),
            summary: description,
            content: text(item["content:encoded"]) ?? description,
            authorName: text(item["dc:creator"]),
            publishedAt: parseDate(text(item["dc:date"])),
            tags: collectTags(item["dc:subject"]),
            ...(imageUrls.length > 0 ? {imageUrls} : {}),
        };
    });
    return {format: "rss1", title: text(channel["title"]) ?? "", items};
}

function atomLink(links: unknown): string | null {
    const candidates = asArray(links).filter(isNode);
    const alternate = candidates.find((link) => (text(link["@_rel"]) ?? "alternate") === "alternate");
    return text((alternate ?? candidates[0])?.["@_href"]);
}

function isXhtml(value: unknown): boolean {
    return isNode(value) && text(value["@_type"])?.toLowerCase() === "xhtml";
}

function parseAtom(feed: Node, rawFeed: Node | null): ParsedFeed {
    const rawEntries = rawFeed === null ? [] : asArray(rawFeed["entry"]).filter(isNode);
    const items = asArray(feed["entry"]).filter(isNode).slice(0, MAX_ITEMS).map((entry, index): ParsedFeedItem => {
        const author = asArray(entry["author"]).find(isNode);
        // 两遍解析的条目顺序一致；xhtml 字段取第二遍的原始子树，其余字段照常。
        const rawEntry = rawEntries[index];
        const field = (name: string): string | null =>
            isXhtml(entry[name]) && rawEntry !== undefined ? text(rawEntry[name]) : text(entry[name]);
        const summary = field("summary");
        const imageUrls = collectMediaUrls(entry["media:thumbnail"], entry["media:content"], entry["link"]);
        return {
            externalId: text(entry["id"]),
            title: text(entry["title"]) ?? "",
            link: atomLink(entry["link"]),
            summary,
            content: field("content") ?? summary,
            authorName: author === undefined ? null : text(author["name"]),
            publishedAt: parseDate(text(entry["published"]) ?? text(entry["updated"])),
            tags: collectTags(entry["category"]),
            ...(imageUrls.length > 0 ? {imageUrls} : {}),
        };
    });
    return {format: "atom", title: text(feed["title"]) ?? "", items};
}

function parseJsonFeed(doc: Node): ParsedFeed {
    const items = asArray(doc["items"]).filter(isNode).slice(0, MAX_ITEMS).map((item): ParsedFeedItem => {
        const authors = asArray(item["authors"] ?? item["author"]).filter(isNode);
        const html = text(item["content_html"]);
        const plain = text(item["content_text"]);
        const imageUrls = collectMediaUrls(item["image"], item["banner_image"], item["attachments"]);
        return {
            externalId: text(item["id"]),
            title: text(item["title"]) ?? "",
            link: text(item["url"]) ?? text(item["external_url"]),
            summary: text(item["summary"]),
            content: html ?? plain ?? text(item["summary"]),
            authorName: authors.length === 0 ? null : text(authors[0]!["name"]),
            publishedAt: parseDate(text(item["date_published"]) ?? text(item["date_modified"])),
            tags: collectTags(item["tags"]),
            ...(imageUrls.length > 0 ? {imageUrls} : {}),
        };
    });
    return {format: "jsonfeed", title: text(doc["title"]) ?? "", items};
}

/**
 * 按 XML 词法从头扫一遍，跳过注释、CDATA 与处理指令，其余位置出现 `<!DOCTYPE` 或 `<!ENTITY` 就拒绝。
 * 不能对全文做正则：CDATA 或注释里合法地写着 `<!DOCTYPE html>` 的订阅源（正文是整页 HTML）会被误杀；
 * 也不能只看序言：解析器遇到文档中段的 DOCTYPE 同样会处理。没有结束标记的注释或 CDATA 按格式错误拒绝。
 */
function assertNoDoctype(xml: string): void {
    let at = 0;
    for (;;) {
        const open = xml.indexOf("<", at);
        if (open < 0) return;
        const skipTo = (terminator: string, from: number): number => {
            const end = xml.indexOf(terminator, from);
            if (end < 0) throw new FeedParseError("malformed", "Feed XML has an unterminated comment, CDATA section or processing instruction");
            return end + terminator.length;
        };
        if (xml.startsWith("<!--", open)) {
            at = skipTo("-->", open + 4);
        } else if (xml.startsWith("<![CDATA[", open)) {
            at = skipTo("]]>", open + 9);
        } else if (xml.startsWith("<?", open)) {
            at = skipTo("?>", open + 2);
        } else if (/^<!(?:DOCTYPE|ENTITY)/iu.test(xml.slice(open, open + 9))) {
            throw new FeedParseError("doctype_forbidden", "Feeds with DOCTYPE or ENTITY declarations are rejected");
        } else {
            at = open + 1;
        }
    }
}

export function parseFeed(body: string): ParsedFeed {
    const trimmed = body.replace(/^\uFEFF/u, "").trim();
    if (trimmed === "") throw new FeedParseError("empty", "Feed body is empty");

    if (trimmed.startsWith("{")) {
        let doc: unknown;
        try {
            doc = JSON.parse(trimmed);
        } catch {
            throw new FeedParseError("malformed", "Feed body is not valid JSON");
        }
        if (!isNode(doc) || !Array.isArray(doc["items"])) {
            throw new FeedParseError("unsupported", "JSON document is not a JSON Feed");
        }
        return parseJsonFeed(doc);
    }

    assertNoDoctype(trimmed);
    let doc: unknown;
    try {
        doc = xmlParser.parse(trimmed);
    } catch (error) {
        throw new FeedParseError("malformed", `Feed XML is malformed: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!isNode(doc)) throw new FeedParseError("malformed", "Feed XML has no root element");

    const rss = doc["rss"];
    if (isNode(rss) && isNode(rss["channel"])) return parseRss2(rss["channel"]);
    const rdf = doc["rdf:RDF"];
    if (isNode(rdf)) return parseRss1(rdf);
    const atom = doc["feed"];
    if (isNode(atom)) {
        let rawAtom: Node | null = null;
        if (/\btype\s*=\s*["']xhtml["']/iu.test(trimmed)) {
            const rawDoc: unknown = xhtmlRawParser.parse(trimmed);
            rawAtom = isNode(rawDoc) && isNode(rawDoc["feed"]) ? rawDoc["feed"] : null;
        }
        return parseAtom(atom, rawAtom);
    }
    throw new FeedParseError("unsupported", "XML document is not RSS, Atom or RDF");
}
