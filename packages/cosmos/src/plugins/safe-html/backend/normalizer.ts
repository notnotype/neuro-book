/**
 * 资产 B：外部不可信 HTML 正文结构化清洗器（移植自旧仓 `content-normalizer.ts`）：
 * 使用 `parse5` `parseFragment` 将外部 RSS/Atom HTML 转成受预算约束的结构化只读块与纯文本，
 * 彻底剥离 `<script>`/`<style>`/`<template>`/`<iframe>`/`<object>`/`<embed>`/`<form>` 及非 http(s) 链接。
 */

import {parseFragment} from "parse5";
import type {DefaultTreeAdapterTypes} from "parse5";

import type {NormalizedHtmlBlock, NormalizedHtmlDraft, NormalizedInline} from "../shared/contracts";

type HtmlNode = DefaultTreeAdapterTypes.Node;
type HtmlElement = DefaultTreeAdapterTypes.Element;

const INPUT_MAX_BYTES = 512 * 1024;
const NODE_MAX_COUNT = 4_000;
const MAX_DEPTH = 32;
const BLOCK_MAX_COUNT = 500;
const TEXT_MAX_LENGTH = 100_000;
const URL_MAX_LENGTH = 2_048;
const TABLE_MAX_ROWS = 100;
const TABLE_MAX_COLUMNS = 20;

const DANGEROUS_TAGS = new Set(["script", "style", "template", "iframe", "object", "embed", "form", "nav", "footer", "head"]);
const BLOCK_TAGS = new Set(["p", "div", "section", "article", "main", "header", "aside"]);
const FLOW_TAGS = new Set([
    "p", "div", "section", "article", "main", "header", "aside",
    "h1", "h2", "h3", "h4", "h5", "h6", "img", "hr", "pre", "blockquote", "ul", "ol", "table",
]);

interface State {
    readonly blocks: NormalizedHtmlBlock[];
    readonly warnings: string[];
    readonly text: string[];
    nodes: number;
    partial: boolean;
    readonly baseUrl?: string;
}

function controlledUrl(raw: string, baseUrl?: string): string | undefined {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed.length > URL_MAX_LENGTH) return undefined;
    try {
        const url = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
        return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
    } catch {
        return undefined;
    }
}

function textOf(node: HtmlNode): string {
    if (node.nodeName === "#text") return "value" in node ? node.value : "";
    if (!("childNodes" in node)) return "";
    if ("tagName" in node && DANGEROUS_TAGS.has(node.tagName.toLowerCase())) return "";
    return node.childNodes.map(textOf).join("");
}

function textOfInlines(inlines: readonly NormalizedInline[]): string {
    return inlines.map((inline) => ("text" in inline ? inline.text : textOfInlines(inline.inlines))).join("");
}

function textOfBlock(block: NormalizedHtmlBlock): string {
    switch (block.type) {
        case "paragraph":
        case "heading":
            return textOfInlines(block.inlines);
        case "image":
            return block.alt ?? "";
        case "code":
            return block.text;
        case "quote":
            return block.blocks.map(textOfBlock).join(" ");
        case "list":
            return block.items.map((item) => textOfInlines(item.inlines)).join(" ");
        case "table":
            return [...block.columns, ...block.rows.flat()].join(" ");
        case "divider":
            return "";
    }
}

function elementAttr(element: HtmlElement, name: string): string | undefined {
    return element.attrs.find((attr) => attr.name.toLowerCase() === name)?.value;
}

function inlineText(node: HtmlNode, state: State, depth: number): NormalizedInline[] {
    if (depth > MAX_DEPTH) {
        state.partial = true;
        state.warnings.push("content depth budget exceeded");
        return [];
    }
    if (node.nodeName === "#text") {
        return "value" in node && node.value ? [{type: "text", text: node.value}] : [];
    }
    if (!("childNodes" in node)) return [];
    const element = node as HtmlElement;
    const tag = element.tagName.toLowerCase();
    if (DANGEROUS_TAGS.has(tag)) return [];

    const children = element.childNodes.flatMap((child) => inlineText(child, state, depth + 1));
    switch (tag) {
        case "strong":
        case "b":
            return children.length > 0 ? [{type: "strong", inlines: children}] : [];
        case "em":
        case "i":
            return children.length > 0 ? [{type: "emphasis", inlines: children}] : [];
        case "code":
            return [{type: "code", text: textOf(node)}];
        case "a": {
            const href = elementAttr(element, "href") ?? "";
            const url = controlledUrl(href, state.baseUrl);
            if (!url) {
                if (href) state.warnings.push("unsafe or invalid link removed");
                return children;
            }
            return [{type: "link", text: textOf(node).trim(), url}];
        }
        case "br":
            return [{type: "text", text: "\n"}];
        default:
            return children;
    }
}

function pushBlock(state: State, block: NormalizedHtmlBlock): void {
    if (state.blocks.length >= BLOCK_MAX_COUNT) {
        state.partial = true;
        state.warnings.push("block budget exceeded");
        return;
    }
    state.blocks.push(block);
    const plain = textOfBlock(block).replace(/\s+/gu, " ").trim();
    if (!plain) return;
    const currentLen = state.text.join(" ").length;
    const remaining = TEXT_MAX_LENGTH - currentLen;
    if (remaining <= 0) {
        state.partial = true;
        return;
    }
    if (plain.length > remaining) {
        state.partial = true;
        state.warnings.push("block text budget exceeded");
        state.text.push(plain.slice(0, remaining));
    } else {
        state.text.push(plain);
    }
}

function walkFlow(nodes: readonly HtmlNode[], state: State, depth: number): void {
    let inline: NormalizedInline[] = [];
    const flush = (): void => {
        if (textOfInlines(inline).trim()) {
            pushBlock(state, {type: "paragraph", inlines: inline});
        }
        inline = [];
    };
    for (const node of nodes) {
        if (node.nodeName === "#text") {
            if ("value" in node && node.value) inline.push({type: "text", text: node.value});
            continue;
        }
        if ("tagName" in node && FLOW_TAGS.has(node.tagName.toLowerCase())) {
            flush();
            walkHtml(node, state, depth);
            continue;
        }
        inline.push(...inlineText(node, state, depth));
    }
    flush();
}

function walkHtml(node: HtmlNode, state: State, depth: number): void {
    if (++state.nodes > NODE_MAX_COUNT || depth > MAX_DEPTH) {
        state.partial = true;
        state.warnings.push("HTML traversal budget exceeded");
        return;
    }
    if (node.nodeName === "#text") {
        const text = "value" in node ? node.value : "";
        if (text.trim()) pushBlock(state, {type: "paragraph", inlines: [{type: "text", text}]});
        return;
    }
    if (!("childNodes" in node)) return;
    const element = node as HtmlElement;
    const tag = element.tagName.toLowerCase();
    if (DANGEROUS_TAGS.has(tag)) return;

    if (/^h[1-6]$/u.test(tag)) {
        const inlines = inlineText(node, state, depth);
        if (inlines.length > 0) pushBlock(state, {type: "heading", level: Number(tag.slice(1)), inlines});
        return;
    }
    if (tag === "img") {
        const url = controlledUrl(elementAttr(element, "src") ?? "", state.baseUrl);
        if (url) pushBlock(state, {type: "image", sourceUrl: url, alt: elementAttr(element, "alt")});
        else if (elementAttr(element, "src")) {
            state.partial = true;
            state.warnings.push("unsafe or invalid image URL removed");
        }
        return;
    }
    if (tag === "hr") {
        pushBlock(state, {type: "divider"});
        return;
    }
    if (tag === "pre") {
        const codeText = textOf(node).trim();
        if (codeText) pushBlock(state, {type: "code", text: codeText});
        return;
    }
    if (tag === "blockquote") {
        const before = state.blocks.length;
        const textBefore = state.text.length;
        walkFlow(element.childNodes, state, depth + 1);
        const nested = state.blocks.splice(before);
        state.text.splice(textBefore);
        if (nested.length > 0) pushBlock(state, {type: "quote", blocks: nested});
        return;
    }
    if (tag === "ul" || tag === "ol") {
        const items: {inlines: readonly NormalizedInline[]}[] = [];
        for (const child of element.childNodes) {
            if (!("tagName" in child) || child.tagName.toLowerCase() !== "li") continue;
            const inlines = inlineText(child, state, depth + 1);
            if (textOfInlines(inlines).trim()) items.push({inlines});
        }
        if (items.length > 0) pushBlock(state, {type: "list", ordered: tag === "ol", items});
        return;
    }
    if (tag === "table") {
        const rows: string[][] = [];
        const tableRows = element.childNodes.flatMap((child) => ("childNodes" in child ? child.childNodes : []));
        for (const row of tableRows) {
            if (!("tagName" in row) || row.tagName.toLowerCase() !== "tr") continue;
            const cells = row.childNodes
                .filter((cell): cell is HtmlElement => "tagName" in cell && (cell.tagName.toLowerCase() === "td" || cell.tagName.toLowerCase() === "th"))
                .map((cell) => textOf(cell).trim())
                .slice(0, TABLE_MAX_COLUMNS);
            if (cells.length > 0) rows.push(cells);
            if (rows.length >= TABLE_MAX_ROWS) {
                state.partial = true;
                break;
            }
        }
        if (rows.length > 0) {
            pushBlock(state, {type: "table", columns: rows[0] ?? [], rows: rows.slice(1)});
        }
        return;
    }
    if (BLOCK_TAGS.has(tag)) {
        walkFlow(element.childNodes, state, depth + 1);
        return;
    }
    for (const child of element.childNodes) {
        walkHtml(child, state, depth + 1);
    }
}

export function normalizeUntrustedHtml(rawHtml: string, baseUrl?: string): NormalizedHtmlDraft {
    const state: State = {
        blocks: [],
        warnings: [],
        text: [],
        nodes: 0,
        partial: false,
        baseUrl: baseUrl ? controlledUrl(baseUrl) : undefined,
    };

    let html = rawHtml;
    const encoded = new TextEncoder().encode(html);
    if (encoded.byteLength > INPUT_MAX_BYTES) {
        state.partial = true;
        state.warnings.push("input byte budget exceeded");
        html = new TextDecoder().decode(encoded.slice(0, INPUT_MAX_BYTES));
    }

    const fragment = parseFragment(html);
    for (const child of fragment.childNodes) {
        walkHtml(child, state, 0);
    }

    return {
        blocks: state.blocks,
        contentText: state.text.join(" ").replace(/\s+/gu, " ").trim(),
        status: state.partial ? "partial" : "complete",
        warnings: state.warnings,
    };
}
