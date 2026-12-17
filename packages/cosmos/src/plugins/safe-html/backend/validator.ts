/**
 * 资产 A：安全 HTML 简报 Fail-closed AST 校验器（移植自旧仓 `workspace-custom-html.ts` / ADR-0037）：
 * - ≤ 256 KiB UTF-8 硬限；
 * - 遍历 `parse5` AST 且显式钻入 `<template>.content`；
 * - 拦截危险标签（`base`/`object`/`embed`/`applet`/`iframe`/`frame`/`frameset`/`portal`/`foreignobject`/`meta[http-equiv]`）；
 * - 清除 ASCII 控制字符后严格白名单校验 URL（`<a href>` 仅允许 `#`；资源仅允许 `#` 或 `data:image/*`）；
 * - CSS 先去注释并解码十六进制转义，阻断 `@import` 与所有非白名单 `url()`；
 * - 支持 `allowInlineScripts: false` 静态加固模式。
 */

import {createHash} from "node:crypto";

import {parse} from "parse5";
import type {DefaultTreeAdapterTypes} from "parse5";
import {Type} from "typebox";
import {Value} from "typebox/value";

import {splitSafeHtmlDocument} from "cosmos/shared/safe-html/sandbox";

import {
    SAFE_HTML_LIMITS,
    type SafeHtmlEvidenceRef,
    type SafeHtmlFailureReason,
    type SafeHtmlValidationResult,
    type ValidateSafeHtmlOptions,
} from "../shared/contracts";

type HtmlNode = DefaultTreeAdapterTypes.Node;
type HtmlElement = DefaultTreeAdapterTypes.Element;

const DISALLOWED_TAGS: Readonly<Record<string, true>> = {
    base: true,
    object: true,
    embed: true,
    applet: true,
    iframe: true,
    frame: true,
    frameset: true,
    portal: true,
    foreignobject: true,
};

const RESOURCE_URL_ATTRS: Readonly<Record<string, true>> = {
    src: true,
    poster: true,
    action: true,
    formaction: true,
    "xlink:href": true,
    background: true,
    cite: true,
    data: true,
    manifest: true,
};

const DATA_IMAGE_URL_RE = /^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/iu;
const RAW_HTML_RE = /<\/?[a-z][^>]*>|<!--[\s\S]*?-->|<![a-z]/iu;

const RawBriefSchema = Type.Object({
    headline: Type.String({minLength: 1}),
    summary: Type.String({minLength: 1}),
    html: Type.String({minLength: 1}),
    evidence: Type.Array(
        Type.Object({
            itemId: Type.String({minLength: 1}),
            quote: Type.String({minLength: 1}),
            sourceName: Type.String({minLength: 1}),
        }, {additionalProperties: false}),
        {minItems: 1, maxItems: SAFE_HTML_LIMITS.maxEvidence},
    ),
}, {additionalProperties: false});

function stripControlChars(raw: string): string {
    let out = "";
    for (let i = 0; i < raw.length; i += 1) {
        const code = raw.charCodeAt(i);
        if (code >= 0x20 && code !== 0x7f) {
            out += raw[i]!;
        }
    }
    return out.trim();
}

function isAllowedResourceUrl(raw: string): boolean {
    const cleaned = stripControlChars(raw);
    return cleaned.startsWith("#") || DATA_IMAGE_URL_RE.test(cleaned);
}

function parseSrcsetUrls(value: string): string[] {
    const urls: string[] = [];
    const len = value.length;
    let pos = 0;

    while (pos < len) {
        while (pos < len && (value[pos] === "," || /\s/u.test(value[pos]!))) {
            pos += 1;
        }
        if (pos >= len) break;

        const start = pos;
        if (/^data:/iu.test(value.slice(pos))) {
            while (pos < len && value[pos] !== "," && !/\s/u.test(value[pos]!)) {
                pos += 1;
            }
            if (pos < len && value[pos] === ",") {
                pos += 1;
                while (pos < len && value[pos] !== "," && !/\s/u.test(value[pos]!)) {
                    pos += 1;
                }
            }
        } else {
            while (pos < len && !/\s/u.test(value[pos]!)) {
                pos += 1;
            }
            while (pos > start && value[pos - 1] === ",") {
                pos -= 1;
            }
        }

        const candidate = value.slice(start, pos);
        if (candidate.length > 0) urls.push(candidate);

        while (pos < len && value[pos] !== ",") {
            if (value[pos] === "(") {
                pos += 1;
                while (pos < len && value[pos] !== ")") pos += 1;
            }
            pos += 1;
        }
        if (pos < len && value[pos] === ",") pos += 1;
    }

    return urls;
}

export function normalizeCssForInspection(css: string): string {
    const withoutComments = css.replace(/\/\*[\s\S]*?\*\//gu, "");
    return withoutComments.replace(
        /\\([0-9a-fA-F]{1,6})\s?|\\([^\r\n\f0-9a-fA-F])/gu,
        (_match, hex: string | undefined, escaped: string | undefined) => {
            if (hex) {
                const codePoint = Number.parseInt(hex, 16);
                if (codePoint > 0 && codePoint <= 0x10ffff) {
                    return String.fromCodePoint(codePoint);
                }
                return "";
            }
            return escaped ?? "";
        },
    );
}

function validateCssText(rawCss: string): SafeHtmlFailureReason | null {
    const css = normalizeCssForInspection(rawCss);
    if (/@import(?![a-z0-9_-])/iu.test(css)) {
        return "disallowed_css";
    }

    const urlCallRe = /\burl\s*\(/giu;
    let match: RegExpExecArray | null;
    while ((match = urlCallRe.exec(css)) !== null) {
        let index = match.index + match[0].length;
        while (index < css.length && /\s/u.test(css[index]!)) index += 1;
        if (index >= css.length) return "disallowed_css";

        let target: string;
        const quote = css[index];
        if (quote === '"' || quote === "'") {
            index += 1;
            const start = index;
            while (index < css.length && css[index] !== quote) index += 1;
            if (index >= css.length) return "disallowed_css";
            target = css.slice(start, index);
            index += 1;
            while (index < css.length && /\s/u.test(css[index]!)) index += 1;
            if (css[index] !== ")") return "disallowed_css";
        } else {
            const closeIdx = css.indexOf(")", index);
            if (closeIdx === -1) return "disallowed_css";
            target = css.slice(index, closeIdx).trim();
            index = closeIdx;
        }

        if (!isAllowedResourceUrl(target)) {
            return "disallowed_css";
        }
        urlCallRe.lastIndex = index + 1;
    }

    return null;
}

function isElement(node: HtmlNode): node is HtmlElement {
    return "tagName" in node && typeof node.tagName === "string";
}

function collectStyleText(element: HtmlElement): string {
    let text = "";
    for (const child of element.childNodes) {
        if (child.nodeName === "#text" && "value" in child) {
            text += child.value;
        }
    }
    return text;
}

function validateElement(element: HtmlElement, allowInlineScripts: boolean): SafeHtmlFailureReason | null {
    const tag = element.tagName.toLowerCase();
    if (DISALLOWED_TAGS[tag]) {
        return "disallowed_tag";
    }
    if (!allowInlineScripts && tag === "script") {
        return "disallowed_script";
    }

    for (const attr of element.attrs) {
        const attrName = (attr.prefix ? `${attr.prefix}:${attr.name}` : attr.name).toLowerCase();

        if (!allowInlineScripts && attrName.startsWith("on")) {
            return "disallowed_script";
        }

        if (tag === "meta" && attrName === "http-equiv") {
            return "disallowed_tag";
        }

        if (attrName === "style") {
            const cssIssue = validateCssText(attr.value);
            if (cssIssue) return cssIssue;
            continue;
        }

        if (attrName === "ping") {
            const tokens = attr.value.trim().split(/\s+/u).filter(Boolean);
            if (tokens.some((token) => !isAllowedResourceUrl(token))) {
                return "external_url";
            }
            continue;
        }

        if (attrName === "srcset" || attrName === "imagesrcset") {
            const urls = parseSrcsetUrls(attr.value);
            if (urls.length === 0 || urls.some((url) => !isAllowedResourceUrl(url))) {
                return "external_url";
            }
            continue;
        }

        if (attrName === "href") {
            if (tag === "a") {
                const cleaned = stripControlChars(attr.value);
                if (!cleaned.startsWith("#")) {
                    return "external_url";
                }
            } else if (!isAllowedResourceUrl(attr.value)) {
                return "external_url";
            }
            continue;
        }

        if (RESOURCE_URL_ATTRS[attrName] && !isAllowedResourceUrl(attr.value)) {
            return "external_url";
        }
    }

    if (tag === "style") {
        const cssIssue = validateCssText(collectStyleText(element));
        if (cssIssue) return cssIssue;
    }

    return null;
}

function validateAst(root: HtmlNode, allowInlineScripts: boolean): SafeHtmlFailureReason | null {
    const stack: HtmlNode[] = [root];
    while (stack.length > 0) {
        const current = stack.pop()!;
        if (isElement(current)) {
            const issue = validateElement(current, allowInlineScripts);
            if (issue) return issue;
            // 显式钻入 <template>.content，封堵在 template 中藏匿恶意标签的绕过
            if ("content" in current && current.content) {
                stack.push(current.content as HtmlNode);
            }
        }
        if ("childNodes" in current && Array.isArray(current.childNodes)) {
            for (let i = current.childNodes.length - 1; i >= 0; i -= 1) {
                const child = current.childNodes[i];
                if (child) stack.push(child);
            }
        }
    }
    return null;
}

function isSafePlainText(value: string, maxLength: number): boolean {
    const trimmed = value.trim();
    return trimmed.length > 0 && trimmed.length <= maxLength && !RAW_HTML_RE.test(trimmed);
}

export function validateSafeHtmlBrief(raw: unknown, options: ValidateSafeHtmlOptions = {}): SafeHtmlValidationResult {
    let payload: unknown = raw;
    if (typeof raw === "string") {
        try {
            payload = JSON.parse(raw) as unknown;
        } catch {
            return {ok: false, reasonCode: "invalid_json"};
        }
    }

    if (!Value.Check(RawBriefSchema, payload)) {
        return {ok: false, reasonCode: "invalid_schema"};
    }

    const headline = payload.headline.trim();
    const summary = payload.summary.trim();
    const html = payload.html;
    const evidence: SafeHtmlEvidenceRef[] = payload.evidence;

    if (
        !isSafePlainText(headline, SAFE_HTML_LIMITS.maxHeadlineLength)
        || !isSafePlainText(summary, SAFE_HTML_LIMITS.maxSummaryLength)
        || html.trim().length === 0
    ) {
        return {ok: false, reasonCode: "invalid_schema"};
    }

    const byteSize = Buffer.byteLength(html, "utf8");
    if (byteSize === 0 || byteSize > SAFE_HTML_LIMITS.maxHtmlBytes) {
        return {ok: false, reasonCode: "size_exceeded"};
    }

    const document = parse(html);
    const astFailure = validateAst(document, options.allowInlineScripts !== false);
    if (astFailure) {
        return {ok: false, reasonCode: astFailure};
    }

    // 浏览器会把外壳序列化出的文本再解析一遍；两次解析不一致（命名空间混淆类 mXSS）的内容直接拒绝。
    const parts = splitSafeHtmlDocument(html);
    const reparsed = splitSafeHtmlDocument(`<!doctype html><html><head>${parts.headHtml}</head><body>${parts.bodyHtml}</body></html>`);
    if (reparsed.headHtml !== parts.headHtml || reparsed.bodyHtml !== parts.bodyHtml) {
        return {ok: false, reasonCode: "disallowed_tag"};
    }

    const htmlSha256 = createHash("sha256").update(html, "utf8").digest("hex");
    return {
        ok: true,
        data: {
            headline,
            summary,
            html,
            htmlSha256,
            byteSize,
            evidence,
        },
    };
}
