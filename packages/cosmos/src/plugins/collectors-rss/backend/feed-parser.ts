/**
 * RSS 2.0、RSS 1.0（RDF）、Atom 与 JSON Feed 的解析，输出统一的 `ParsedFeed`。
 *
 * 安全：外部订阅源不可信。XML 一律拒绝带 `<!DOCTYPE` 或 `<!ENTITY` 的文档，不存在外部实体（XXE）与
 * 实体膨胀（“十亿笑声”）的入口，此后解析器只会展开 XML 预定义的五个实体与数字字符引用。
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

const xmlParser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    textNodeName: "#text",
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: true,
    processEntities: true,
    htmlEntities: false,
    removeNSPrefix: false,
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

function parseRss2(channel: Node): ParsedFeed {
    const items = asArray(channel["item"]).filter(isNode).slice(0, MAX_ITEMS).map((item): ParsedFeedItem => {
        const guid = text(item["guid"]);
        const description = text(item["description"]);
        const encoded = text(item["content:encoded"]);
        return {
            externalId: guid,
            title: text(item["title"]) ?? "",
            link: text(item["link"]),
            summary: description,
            content: encoded ?? description,
            authorName: text(item["dc:creator"]) ?? text(item["author"]),
            publishedAt: parseDate(text(item["pubDate"]) ?? text(item["dc:date"])),
            tags: collectTags(item["category"]),
        };
    });
    return {format: "rss2", title: text(channel["title"]) ?? "", items};
}

function parseRss1(rdf: Node): ParsedFeed {
    const channel = isNode(rdf["channel"]) ? rdf["channel"] : {};
    const items = asArray(rdf["item"]).filter(isNode).slice(0, MAX_ITEMS).map((item): ParsedFeedItem => {
        const description = text(item["description"]);
        return {
            externalId: text(item["@_rdf:about"]),
            title: text(item["title"]) ?? "",
            link: text(item["link"]),
            summary: description,
            content: text(item["content:encoded"]) ?? description,
            authorName: text(item["dc:creator"]),
            publishedAt: parseDate(text(item["dc:date"])),
            tags: collectTags(item["dc:subject"]),
        };
    });
    return {format: "rss1", title: text(channel["title"]) ?? "", items};
}

function atomLink(links: unknown): string | null {
    const candidates = asArray(links).filter(isNode);
    const alternate = candidates.find((link) => (text(link["@_rel"]) ?? "alternate") === "alternate");
    return text((alternate ?? candidates[0])?.["@_href"]);
}

function parseAtom(feed: Node): ParsedFeed {
    const items = asArray(feed["entry"]).filter(isNode).slice(0, MAX_ITEMS).map((entry): ParsedFeedItem => {
        const author = asArray(entry["author"]).find(isNode);
        const summary = text(entry["summary"]);
        return {
            externalId: text(entry["id"]),
            title: text(entry["title"]) ?? "",
            link: atomLink(entry["link"]),
            summary,
            content: text(entry["content"]) ?? summary,
            authorName: author === undefined ? null : text(author["name"]),
            publishedAt: parseDate(text(entry["published"]) ?? text(entry["updated"])),
            tags: collectTags(entry["category"]),
        };
    });
    return {format: "atom", title: text(feed["title"]) ?? "", items};
}

function parseJsonFeed(doc: Node): ParsedFeed {
    const items = asArray(doc["items"]).filter(isNode).slice(0, MAX_ITEMS).map((item): ParsedFeedItem => {
        const authors = asArray(item["authors"] ?? item["author"]).filter(isNode);
        const html = text(item["content_html"]);
        const plain = text(item["content_text"]);
        return {
            externalId: text(item["id"]),
            title: text(item["title"]) ?? "",
            link: text(item["url"]) ?? text(item["external_url"]),
            summary: text(item["summary"]),
            content: html ?? plain ?? text(item["summary"]),
            authorName: authors.length === 0 ? null : text(authors[0]!["name"]),
            publishedAt: parseDate(text(item["date_published"]) ?? text(item["date_modified"])),
            tags: collectTags(item["tags"]),
        };
    });
    return {format: "jsonfeed", title: text(doc["title"]) ?? "", items};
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

    if (/<!DOCTYPE|<!ENTITY/iu.test(trimmed)) {
        throw new FeedParseError("doctype_forbidden", "Feeds with DOCTYPE or ENTITY declarations are rejected");
    }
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
    if (isNode(atom)) return parseAtom(atom);
    throw new FeedParseError("unsupported", "XML document is not RSS, Atom or RDF");
}
