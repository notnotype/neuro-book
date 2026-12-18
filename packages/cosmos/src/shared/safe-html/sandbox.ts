/**
 * 安全 HTML 简报浏览器沙箱纯 TS 封装（移植自旧仓 ADR-0037）：
 * - 在 `<head>` 首位强制注入不可覆写 CSP；
 * - 注入与宿主昼夜配色对齐的只读 CSS 变量；
 * - 注入带单次挂载 `mountToken` 的 `ResizeObserver` 高度上报脚本；
 * - 严格校验 `postMessage`（`origin === "null"` + `source` + `type` + `token`），高度钳制 `[240, 4000]`px。
 *
 * 简报 HTML 的拆分与校验用同一个解析器（parse5）：后端校验的是 `parse(html)` 的树，
 * 这里渲染的也是同一棵树序列化后的结果，不再用正则二次切 HTML（正则不认识属性值、
 * 脚本文本和注释里长得像标签的字符串，会让“校验过的”和“渲染的”不是同一份内容）。
 */

import {parse, serialize, serializeOuter} from "parse5";
import type {DefaultTreeAdapterTypes} from "parse5";

import {COSMOS_PALETTE, COSMOS_THEMES, isCosmosThemeId, resolveCosmosPalette} from "../palette";
import type {CosmosThemeId} from "../palette";

export const SAFE_HTML_SANDBOX_CSP =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

export const SAFE_HTML_HEIGHT_MIN = 240;
export const SAFE_HTML_HEIGHT_MAX = 4000;
export const SAFE_HTML_HEIGHT_DEFAULT = 480;
export const SAFE_HTML_HEIGHT_MESSAGE_TYPE = "cosmos:custom-height";
export const SAFE_HTML_ESCAPE_MESSAGE_TYPE = "cosmos:escape";

export type SafeHtmlAppearance = "light" | "dark";

const SANDBOX_TOKEN_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
const DROPPED_BODY_TAGS = new Set(["meta", "base", "link", "title"]);

export function isValidSafeHtmlSandboxToken(token: string): boolean {
    return SANDBOX_TOKEN_PATTERN.test(token);
}

export function generateSafeHtmlMountToken(): string {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function buildThemeStyleCss(appearance: SafeHtmlAppearance, themeId?: CosmosThemeId): string {
    // 沙箱是另一个文档、读不到宿主的 CSS 变量，颜色从同一份配色里抄进来。
    const palette = themeId !== undefined && isCosmosThemeId(themeId)
        ? resolveCosmosPalette(themeId)
        : COSMOS_PALETTE[appearance];
    const resolvedScheme: SafeHtmlAppearance = themeId !== undefined && isCosmosThemeId(themeId)
        ? COSMOS_THEMES[themeId].appearance
        : appearance;
    const bg = palette["--bg-subtle"];
    const fg = palette["--text-main"];
    const muted = palette["--text-muted"];
    const surface = palette["--bg-panel"];
    const border = palette["--border-color"];
    const accent = palette["--accent-main"];
    const colorScheme = resolvedScheme;

    return [
        ":root {",
        `  color-scheme: ${colorScheme};`,
        `  --bg: ${bg};`,
        `  --fg: ${fg};`,
        `  --text: ${fg};`,
        `  --muted: ${muted};`,
        `  --surface: ${surface};`,
        `  --border: ${border};`,
        `  --accent: ${accent};`,
        "}",
        "*, *::before, *::after { box-sizing: border-box; }",
        "html { height: auto; }",
        "html, body {",
        "  margin: 0;",
        "  padding: 0;",
        "  background: var(--surface);",
        "  color: var(--fg);",
        '  font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;',
        "  line-height: 1.65;",
        "}",
        "body { padding: 18px; min-height: 0; height: auto; }",
    ].join("\n");
}

/**
 * 注意：token 写在 iframe 内的脚本里，沙箱内的其他脚本读得到（例如读 `document.scripts`），
 * 所以它只能挡住别的窗口冒充上报，挡不住简报内容本身；高度上报被钳制在 `[MIN, MAX]`，影响有限。
 */
function buildHeightReportScript(token: string): string {
    const serializedType = JSON.stringify(SAFE_HTML_HEIGHT_MESSAGE_TYPE).replace(/</g, "\\u003c");
    const serializedToken = JSON.stringify(token).replace(/</g, "\\u003c");
    const serializedEscapeType = JSON.stringify(SAFE_HTML_ESCAPE_MESSAGE_TYPE).replace(/</g, "\\u003c");
    // 焦点在 iframe 里时按键不会冒泡到宿主页面，所以 Escape 由这里转发，宿主据此关闭精读弹层。
    return `(function(){var T=${serializedType},K=${serializedToken},E=${serializedEscapeType},MIN=${SAFE_HTML_HEIGHT_MIN},MAX=${SAFE_HTML_HEIGHT_MAX},prev=0;function report(){var b=document.body,d=document.documentElement;var raw=b?Math.max(b.scrollHeight,b.offsetHeight,Math.ceil(b.getBoundingClientRect().height)):(d?d.scrollHeight:0);if(!Number.isFinite(raw)||raw<=0)return;var h=Math.min(MAX,Math.max(MIN,Math.ceil(raw)));if(h===prev)return;prev=h;try{if(window.parent&&window.parent!==window){window.parent.postMessage({type:T,token:K,height:h},"*");}}catch(_e){}}if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",report,{once:true});}else{report();}window.addEventListener("load",report);document.addEventListener("keydown",function(ev){if(ev.key==="Escape"){try{window.parent.postMessage({type:E,token:K},"*");}catch(_e){}}});if(typeof ResizeObserver==="function"){var ro=new ResizeObserver(report);if(document.body)ro.observe(document.body);}})();`;
}

type HtmlNode = DefaultTreeAdapterTypes.Node;
type HtmlElement = DefaultTreeAdapterTypes.Element;

function isElement(node: HtmlNode): node is HtmlElement {
    return "tagName" in node;
}

function childElement(parent: HtmlNode, tagName: string): HtmlElement | undefined {
    if (!("childNodes" in parent)) return undefined;
    return parent.childNodes.find((child): child is HtmlElement => isElement(child) && child.tagName === tagName);
}

/** 摘掉 body 里会改变文档元信息的元素（meta/base/link/title）；宿主外壳已提供这些。 */
function dropMetaElements(parent: HtmlNode): void {
    if (!("childNodes" in parent)) return;
    parent.childNodes = parent.childNodes.filter((child) => !(isElement(child) && DROPPED_BODY_TAGS.has(child.tagName)));
    for (const child of parent.childNodes) dropMetaElements(child);
}

export interface SafeHtmlDocumentParts {
    /** head 里保留的 `<style>`、`<script>`，已由 parse5 序列化。 */
    readonly headHtml: string;
    /** body 内部 HTML，已由 parse5 序列化。 */
    readonly bodyHtml: string;
}

/**
 * 用 parse5 把一份简报 HTML 拆成宿主外壳要的 head 与 body 两段。
 * 校验器（后端）与外壳（前端）共用它，保证“校验的树”就是“渲染的树”。
 */
export function splitSafeHtmlDocument(html: string): SafeHtmlDocumentParts {
    const document = parse(html);
    const root = childElement(document, "html");
    const head = root ? childElement(root, "head") : undefined;
    const body = root ? childElement(root, "body") : undefined;

    const headHtml = (head?.childNodes ?? [])
        .filter((node): node is HtmlElement => isElement(node) && (node.tagName === "style" || node.tagName === "script"))
        .map((node) => serializeOuter(node))
        .join("\n");

    if (!body) return {headHtml, bodyHtml: ""};
    dropMetaElements(body);
    return {headHtml, bodyHtml: serialize(body).trim()};
}

export function buildSafeHtmlSrcDoc({
    html,
    token,
    appearance = "light",
    themeId,
}: {
    html: string;
    token: string;
    appearance?: SafeHtmlAppearance;
    themeId?: CosmosThemeId;
}): string {
    if (!isValidSafeHtmlSandboxToken(token)) {
        throw new Error("Invalid safe HTML sandbox token.");
    }

    const resolvedThemeId = themeId !== undefined && isCosmosThemeId(themeId) ? themeId : undefined;
    const resolvedAppearance: SafeHtmlAppearance = resolvedThemeId !== undefined
        ? COSMOS_THEMES[resolvedThemeId].appearance
        : appearance === "dark" ? "dark" : "light";
    const {headHtml, bodyHtml} = splitSafeHtmlDocument(html);
    const themeCss = buildThemeStyleCss(resolvedAppearance, resolvedThemeId);
    const heightScript = buildHeightReportScript(token);

    return [
        "<!doctype html>",
        `<html lang="zh-CN" data-cosmos-appearance="${resolvedAppearance}"${resolvedThemeId ? ` data-cosmos-theme="${resolvedThemeId}"` : ""}>`,
        "<head>",
        `<meta http-equiv="Content-Security-Policy" content="${SAFE_HTML_SANDBOX_CSP}">`,
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        `<style>${themeCss}</style>`,
        headHtml,
        "</head>",
        "<body>",
        bodyHtml,
        `<script>${heightScript}</script>`,
        "</body>",
        "</html>",
    ]
        .filter((part) => part.length > 0)
        .join("\n");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

/** 校验来自沙箱的消息：不透明源、来自本 iframe、带本次挂载的 token；通过时返回消息体。 */
function parseSandboxMessage(
    event: {origin: string; data: unknown; source: unknown},
    expectedSource: unknown,
    expectedToken: string,
): Record<string, unknown> | null {
    if (event.origin !== "null") {
        return null;
    }
    if (!expectedSource || event.source !== expectedSource) {
        return null;
    }
    if (!isValidSafeHtmlSandboxToken(expectedToken)) {
        return null;
    }
    if (!isPlainObject(event.data)) {
        return null;
    }
    if (event.data.token !== expectedToken) {
        return null;
    }
    return event.data;
}

export function parseSafeHtmlHeightMessage(
    event: {origin: string; data: unknown; source: unknown},
    expectedSource: unknown,
    expectedToken: string,
): number | null {
    const data = parseSandboxMessage(event, expectedSource, expectedToken);
    if (data === null || data.type !== SAFE_HTML_HEIGHT_MESSAGE_TYPE) {
        return null;
    }
    const rawHeight = data.height;
    if (typeof rawHeight !== "number" || !Number.isFinite(rawHeight) || rawHeight <= 0) {
        return null;
    }
    return Math.min(
        SAFE_HTML_HEIGHT_MAX,
        Math.max(SAFE_HTML_HEIGHT_MIN, Math.round(rawHeight)),
    );
}

export function isSafeHtmlEscapeMessage(
    event: {origin: string; data: unknown; source: unknown},
    expectedSource: unknown,
    expectedToken: string,
): boolean {
    return parseSandboxMessage(event, expectedSource, expectedToken)?.type === SAFE_HTML_ESCAPE_MESSAGE_TYPE;
}
