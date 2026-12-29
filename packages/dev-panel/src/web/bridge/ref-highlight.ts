import {parseComponentRefTarget, scanComponentRefs, type ParsedComponentRef} from "../../core/component-ref.js";
import {escapeCssIdent} from "./selector.js";

/**
 * 评审板正文组件引用小芯片（`.nbdev-ref-chip`）与跨帧实时聚光高亮控制器（w00022）：
 * 1. 自动增强 HTML 声明式 `<button/span data-nbdev-ref="...">` 与正文文本里的 `@[显示名称](ref:<target>)`；
 * 2. 支持单行紧凑题条（`data-nbdev-layout="ribbon"`）的 `[data-nbdev-desc]` 保留可交互小芯片；
 * 3. 鼠标悬停 / 键盘聚焦实时向匹配的 `data-nbdev-lab` 与 `data-nbdev-embed` 画布发送 `nb-lab:highlight`；
 * 4. 点击锁定高亮（派发冒泡 `nbdev:ref-activate` 并按 `data-nbdev-tab` 自动切换页签），再点 / 点空白 / 按 `Escape`（避让弹窗与灯箱）解锁；
 * 5. 为 `data-nbdev-embed` 同产物 HTML 原型 iframe 提供零外部依赖的聚光高亮监听脚手架。
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const REF_CHIP_STYLE_ATTR = "data-nbdev-ref-chip-style";
const TOOLTIP_ATTR = "data-nbdev-ref-tooltip";

const SKIP_PROSE_TAGS = new Set([
    "script",
    "style",
    "textarea",
    "pre",
    "code",
    "kbd",
    "samp",
    "template",
    "noscript",
    "svg",
    "math",
    "iframe",
    "object",
    "select",
    "option",
]);

/** Shadow DOM（如 ribbon `.rb-desc`）与主文档共用的 `.nbdev-ref-chip` 核心样式。 */
export const REF_CHIP_CORE_CSS = `
.nbdev-ref-chip {
    appearance: none;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 1px 6px 1px 5px;
    margin: 0 1px;
    border-radius: 6px;
    border: 1px solid color-mix(in srgb, var(--accent-main, #23587a) 26%, var(--divider, rgba(31, 29, 26, 0.14)));
    background: color-mix(in srgb, var(--accent-main, #23587a) 7%, var(--bg-panel, #fdfbf7));
    color: var(--accent-text, var(--accent-main, #235370));
    font-family: var(--font-ui, -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif);
    font-size: 12.5px;
    font-weight: 500;
    line-height: 1.4;
    vertical-align: -1px;
    white-space: nowrap;
    text-decoration: none;
    cursor: pointer;
    user-select: none;
    box-sizing: border-box;
    transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, box-shadow 120ms ease;
}
.nbdev-ref-chip-icon {
    flex: none;
    width: 12px;
    height: 12px;
    opacity: 0.82;
    transition: opacity 120ms ease;
}
.nbdev-ref-chip-label {
    line-height: 1.35;
}
.nbdev-ref-chip:hover,
.nbdev-ref-chip:focus-visible {
    border-color: color-mix(in srgb, var(--accent-main, #23587a) 50%, var(--divider, rgba(31, 29, 26, 0.2)));
    background: color-mix(in srgb, var(--accent-main, #23587a) 14%, var(--bg-panel, #fdfbf7));
    box-shadow: 0 1px 2px rgba(24, 22, 18, 0.07);
}
.nbdev-ref-chip:hover .nbdev-ref-chip-icon,
.nbdev-ref-chip:focus-visible .nbdev-ref-chip-icon {
    opacity: 1;
}
.nbdev-ref-chip:focus-visible {
    outline: 2px solid color-mix(in srgb, var(--accent-main, #23587a) 58%, transparent);
    outline-offset: 1px;
}
.nbdev-ref-chip[data-nbdev-ref-pinned="true"],
.nbdev-ref-chip[aria-pressed="true"] {
    border-color: var(--accent-main, #23587a);
    background: color-mix(in srgb, var(--accent-main, #23587a) 19%, var(--bg-panel, #fdfbf7));
    color: var(--accent-text, var(--accent-main, #1b4661));
    box-shadow: inset 0 0 0 0.5px var(--accent-main, #23587a), 0 1px 3px rgba(35, 88, 122, 0.14);
}
.nbdev-ref-chip[data-nbdev-ref-pinned="true"] .nbdev-ref-chip-icon,
.nbdev-ref-chip[aria-pressed="true"] .nbdev-ref-chip-icon {
    opacity: 1;
}
.nbdev-ref-chip[data-nbdev-ref-status="miss"],
.nbdev-ref-chip[data-nbdev-ref-status="loading"] {
    border-style: dashed;
    border-color: color-mix(in srgb, var(--text-muted, #6f6a60) 46%, var(--divider, rgba(31, 29, 26, 0.2)));
    background: color-mix(in srgb, var(--text-muted, #6f6a60) 9%, var(--bg-panel, #fdfbf7));
    color: var(--text-secondary, #58534a);
    box-shadow: none;
}
@media (prefers-reduced-motion: reduce) {
    .nbdev-ref-chip,
    .nbdev-ref-chip-icon {
        transition: none;
    }
}
`;

const REF_CHIP_DOCUMENT_CSS = `
${REF_CHIP_CORE_CSS}
:root[data-nb-appearance="dark"] .nbdev-ref-chip {
    border-color: color-mix(in srgb, var(--accent-main, #6da4c4) 34%, var(--divider, rgba(237, 231, 220, 0.14)));
    background: color-mix(in srgb, var(--accent-main, #6da4c4) 13%, var(--bg-panel, #22201d));
    color: var(--accent-text, #8cc0de);
}
:root[data-nb-appearance="dark"] .nbdev-ref-chip:hover,
:root[data-nb-appearance="dark"] .nbdev-ref-chip:focus-visible {
    border-color: color-mix(in srgb, var(--accent-main, #6da4c4) 58%, var(--divider, rgba(237, 231, 220, 0.22)));
    background: color-mix(in srgb, var(--accent-main, #6da4c4) 22%, var(--bg-panel, #22201d));
    box-shadow: 0 2px 5px rgba(0, 0, 0, 0.24);
}
:root[data-nb-appearance="dark"] .nbdev-ref-chip[data-nbdev-ref-pinned="true"],
:root[data-nb-appearance="dark"] .nbdev-ref-chip[aria-pressed="true"] {
    border-color: var(--accent-main, #7db3d1);
    background: color-mix(in srgb, var(--accent-main, #6da4c4) 28%, var(--bg-panel, #22201d));
    color: var(--accent-text, #b4dcf2);
    box-shadow: inset 0 0 0 0.5px var(--accent-main, #7db3d1), 0 2px 6px rgba(0, 0, 0, 0.3);
}
:root[data-nb-appearance="dark"] .nbdev-ref-chip[data-nbdev-ref-status="miss"],
:root[data-nb-appearance="dark"] .nbdev-ref-chip[data-nbdev-ref-status="loading"] {
    border-color: color-mix(in srgb, var(--text-muted, #a49c91) 46%, rgba(237, 231, 220, 0.16));
    background: color-mix(in srgb, var(--text-muted, #a49c91) 12%, var(--bg-panel, #22201d));
    color: var(--text-secondary, #c2bab0);
}
@media (prefers-color-scheme: dark) {
    :root:not([data-nb-appearance="light"]) .nbdev-ref-chip {
        border-color: color-mix(in srgb, var(--accent-main, #6da4c4) 34%, var(--divider, rgba(237, 231, 220, 0.14)));
        background: color-mix(in srgb, var(--accent-main, #6da4c4) 13%, var(--bg-panel, #22201d));
        color: var(--accent-text, #8cc0de);
    }
    :root:not([data-nb-appearance="light"]) .nbdev-ref-chip:hover,
    :root:not([data-nb-appearance="light"]) .nbdev-ref-chip:focus-visible {
        border-color: color-mix(in srgb, var(--accent-main, #6da4c4) 58%, var(--divider, rgba(237, 231, 220, 0.22)));
        background: color-mix(in srgb, var(--accent-main, #6da4c4) 22%, var(--bg-panel, #22201d));
    }
    :root:not([data-nb-appearance="light"]) .nbdev-ref-chip[data-nbdev-ref-pinned="true"],
    :root:not([data-nb-appearance="light"]) .nbdev-ref-chip[aria-pressed="true"] {
        border-color: var(--accent-main, #7db3d1);
        background: color-mix(in srgb, var(--accent-main, #6da4c4) 28%, var(--bg-panel, #22201d));
        color: var(--accent-text, #b4dcf2);
    }
}
[${TOOLTIP_ATTR}] {
    position: fixed;
    z-index: 2147483635;
    pointer-events: none;
    padding: 3px 8px;
    border-radius: 6px;
    border: 1px solid rgba(31, 29, 26, 0.14);
    background: rgba(31, 29, 26, 0.88);
    color: #f7f5f0;
    font: 500 11.5px/1.35 -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif;
    white-space: nowrap;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.16);
}
:root[data-nb-appearance="dark"] [${TOOLTIP_ATTR}] {
    border-color: rgba(255, 255, 255, 0.14);
    background: rgba(42, 40, 36, 0.94);
    color: #ede7dc;
}
[${TOOLTIP_ATTR}][hidden] {
    display: none !important;
}
`;

/** Shadow DOM `:host([data-theme="dark"])` 下的暗色覆写片段（供 ribbon `.rb-desc` 使用）。 */
export const REF_CHIP_SHADOW_DARK_CSS = `
:host([data-theme="dark"]) .nbdev-ref-chip {
    border-color: color-mix(in srgb, var(--nb-accent, #6da4c4) 38%, var(--nb-border, #38332d));
    background: color-mix(in srgb, var(--nb-accent, #6da4c4) 14%, var(--nb-bg-2, #26231f));
    color: var(--nb-accent-ink, #85bad8);
}
:host([data-theme="dark"]) .nbdev-ref-chip:hover,
:host([data-theme="dark"]) .nbdev-ref-chip:focus-visible {
    border-color: color-mix(in srgb, var(--nb-accent, #6da4c4) 62%, var(--nb-border, #38332d));
    background: color-mix(in srgb, var(--nb-accent, #6da4c4) 24%, var(--nb-bg-2, #26231f));
}
:host([data-theme="dark"]) .nbdev-ref-chip[data-nbdev-ref-pinned="true"],
:host([data-theme="dark"]) .nbdev-ref-chip[aria-pressed="true"] {
    border-color: var(--nb-accent, #6da4c4);
    background: color-mix(in srgb, var(--nb-accent, #6da4c4) 30%, var(--nb-bg-2, #26231f));
    color: #b4dcf2;
}
:host([data-theme="dark"]) .nbdev-ref-chip[data-nbdev-ref-status="miss"],
:host([data-theme="dark"]) .nbdev-ref-chip[data-nbdev-ref-status="loading"] {
    border-color: var(--nb-border-hover, #4b453e);
    background: color-mix(in srgb, var(--nb-muted, #a49c91) 14%, var(--nb-bg-2, #26231f));
    color: var(--nb-secondary, #c2bab0);
}
`;

export function createRefReticleSvg(doc: Document): SVGSVGElement {
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "nbdev-ref-chip-icon");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", "12");
    svg.setAttribute("height", "12");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.5");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    const ring = doc.createElementNS(SVG_NS, "circle");
    ring.setAttribute("cx", "8");
    ring.setAttribute("cy", "8");
    ring.setAttribute("r", "4.5");

    const ticks = doc.createElementNS(SVG_NS, "path");
    ticks.setAttribute("d", "M8 1.5v2.2M8 12.3v2.2M1.5 8h2.2M12.3 8h2.2");

    const dot = doc.createElementNS(SVG_NS, "circle");
    dot.setAttribute("cx", "8");
    dot.setAttribute("cy", "8");
    dot.setAttribute("r", "1.15");
    dot.setAttribute("fill", "currentColor");
    dot.setAttribute("stroke", "none");

    svg.append(ring, ticks, dot);
    return svg;
}

/**
 * 将单个带 `data-nbdev-ref` 的元素幂等增强为带准星微图标与无障碍语义的 `.nbdev-ref-chip`；
 * 目标串为空或非法时静默跳过，不抛异常。
 */
export function enhanceRefChipElement(el: HTMLElement): boolean {
    if (el.getAttribute("data-nbdev-ref-ready") === "true") return true;
    if (el.getAttribute("data-nbdev-ref-invalid") === "true") return false;
    const parsed = parseComponentRefTarget(el.getAttribute("data-nbdev-ref"), el.getAttribute("data-nbdev-tab"));
    const labelText = (el.textContent ?? "").replace(/\s+/gu, " ").trim();
    if (!parsed || labelText === "") {
        el.setAttribute("data-nbdev-ref-invalid", "true");
        return false;
    }

    const doc = el.ownerDocument;
    el.classList.add("nbdev-ref-chip");
    el.setAttribute("data-nbdev-ref", parsed.raw);
    if (parsed.tab) el.setAttribute("data-nbdev-tab", parsed.tab);
    else el.removeAttribute("data-nbdev-tab");
    el.setAttribute("data-nbdev-ref-ready", "true");
    el.setAttribute("data-nbdev-no-select", "");
    if (!el.hasAttribute("aria-pressed")) el.setAttribute("aria-pressed", "false");

    if (el.tagName === "BUTTON") {
        if (!el.hasAttribute("type")) el.setAttribute("type", "button");
    } else {
        if (!el.hasAttribute("role")) el.setAttribute("role", "button");
        if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "0");
    }

    if (!el.querySelector(".nbdev-ref-chip-icon")) {
        const labelWrap = doc.createElement("span");
        labelWrap.className = "nbdev-ref-chip-label";
        while (el.firstChild) {
            labelWrap.append(el.firstChild);
        }
        el.append(createRefReticleSvg(doc), labelWrap);
    }
    return true;
}

function shouldSkipProseElement(el: Element): boolean {
    const tag = el.tagName.toLowerCase();
    if (SKIP_PROSE_TAGS.has(tag)) return true;
    if (
        el.hasAttribute("data-nbdev-no-refs")
        || el.hasAttribute("data-nbdev-ref")
        || el.hasAttribute("data-nbdev-overlay-host")
        || el.hasAttribute("data-nbdev-answer")
        || el.hasAttribute("data-nbdev-highlight-host")
        || el.hasAttribute(TOOLTIP_ATTR)
    ) {
        return true;
    }
    return (el as HTMLElement).isContentEditable === true;
}

/**
 * 迭代扫描容器内的正文文本节点，把 `@[显示名称](ref:<target>)` 自动升级为 `<button type="button" class="nbdev-ref-chip">`；
 * 同时增强所有声明式 `[data-nbdev-ref]` 元素。跳过 `<code>`、`<pre>`、`<script>` 等代码与脚本节点。
 */
export function upgradeRefChipsInSubtree(root: ParentNode, doc: Document = document): void {
    const textNodes: Text[] = [];
    const stack: Node[] = [root];

    while (stack.length > 0) {
        const node = stack.pop()!;
        if (node.nodeType === 3) {
            const val = node.nodeValue ?? "";
            if (val.includes("@[")) textNodes.push(node as Text);
            continue;
        }
        if (node.nodeType !== 1 && node.nodeType !== 11) continue;
        if (node.nodeType === 1 && shouldSkipProseElement(node as Element)) continue;
        const children = node.childNodes;
        for (let i = children.length - 1; i >= 0; i -= 1) {
            stack.push(children[i]!);
        }
    }

    for (const textNode of textNodes) {
        const text = textNode.nodeValue ?? "";
        const tokens = scanComponentRefs(text);
        if (tokens.length === 0) continue;
        const frag = doc.createDocumentFragment();
        let cursor = 0;
        for (const tok of tokens) {
            if (tok.start > cursor) {
                frag.append(doc.createTextNode(text.slice(cursor, tok.start)));
            }
            const btn = doc.createElement("button");
            btn.type = "button";
            btn.setAttribute("data-nbdev-ref", tok.target.raw);
            if (tok.target.tab) btn.setAttribute("data-nbdev-tab", tok.target.tab);
            btn.textContent = tok.label;
            enhanceRefChipElement(btn);
            frag.append(btn);
            cursor = tok.end;
        }
        if (cursor < text.length) {
            frag.append(doc.createTextNode(text.slice(cursor)));
        }
        textNode.replaceWith(frag);
    }

    if ("querySelectorAll" in root) {
        for (const el of root.querySelectorAll<HTMLElement>("[data-nbdev-ref]")) {
            enhanceRefChipElement(el);
        }
    }
}

/**
 * 为 `data-nbdev-layout="ribbon"` 单行题条提取并克隆 `[data-nbdev-desc]` 的富行内节点（保留 `<code>`、`<strong>` 与 `.nbdev-ref-chip`）。
 */
export function buildRibbonDescFragment(sourceEl: HTMLElement, doc: Document = sourceEl.ownerDocument): {fragment: DocumentFragment; plainText: string; hasChips: boolean} {
    const clone = sourceEl.cloneNode(true) as HTMLElement;
    upgradeRefChipsInSubtree(clone, doc);
    const fragment = doc.createDocumentFragment();
    let hasChips = false;

    const ALLOWED_INLINE_TAGS = new Set(["code", "strong", "b", "em", "span"]);
    const appendSanitized = (src: Node, dst: Node): void => {
        for (const child of [...src.childNodes]) {
            if (child.nodeType === 3) {
                dst.appendChild(doc.createTextNode(child.nodeValue ?? ""));
                continue;
            }
            if (child.nodeType !== 1) continue;
            const el = child as HTMLElement;
            if (el.hasAttribute("data-nbdev-skip")) continue;
            if (el.hasAttribute("data-nbdev-ref") && el.getAttribute("data-nbdev-ref-invalid") !== "true") {
                const chipClone = el.cloneNode(true) as HTMLElement;
                enhanceRefChipElement(chipClone);
                dst.appendChild(chipClone);
                hasChips = true;
                continue;
            }
            const tag = el.tagName.toLowerCase();
            if (ALLOWED_INLINE_TAGS.has(tag)) {
                const inlineEl = doc.createElement(tag);
                appendSanitized(el, inlineEl);
                dst.appendChild(inlineEl);
            } else {
                appendSanitized(el, dst);
            }
        }
    };

    appendSanitized(clone, fragment);
    const plainText = (clone.textContent ?? "").replace(/\s+/gu, " ").trim();
    return {fragment, plainText, hasChips};
}

/** 判断内嵌画布宿主元素当前是否处于可见页签/可见区域（排除 `display:none`、`visibility:hidden`、`opacity:0` 与 `[hidden]`）。 */
export function isCanvasHostVisible(el: HTMLElement): boolean {
    if (!el.isConnected) return false;
    const view = el.ownerDocument.defaultView;
    let cur: HTMLElement | null = el;
    while (cur && cur !== el.ownerDocument.documentElement) {
        if (cur.hidden || cur.getAttribute("aria-hidden") === "true") return false;
        if (view && typeof view.getComputedStyle === "function") {
            const cs = view.getComputedStyle(cur);
            if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return false;
            const op = Number.parseFloat(cs.opacity);
            if (Number.isFinite(op) && op <= 0 && cs.pointerEvents === "none") return false;
        }
        cur = cur.parentElement;
    }
    return true;
}

/** 判断内嵌画布宿主元素是否匹配 `<scope>::<selector>` 中的 `<scope>`。 */
export function matchesCanvasHostScope(el: HTMLElement, scope: string): boolean {
    const cleanScope = scope.trim();
    if (cleanScope === "") return true;
    const id = el.getAttribute("id")?.trim() ?? "";
    if (id !== "" && id === cleanScope) return true;
    const nbId = el.getAttribute("data-nbdev-id")?.trim() ?? "";
    if (nbId !== "" && nbId === cleanScope) return true;

    const lab = el.getAttribute("data-nbdev-lab")?.trim() ?? "";
    if (lab !== "") {
        if (lab === cleanScope) return true;
        const scene = el.getAttribute("data-scene")?.trim() ?? "";
        if (scene !== "" && `${lab}#${scene}` === cleanScope) return true;
    }

    const embed = el.getAttribute("data-nbdev-embed")?.trim() ?? "";
    if (embed !== "") {
        const normEmbed = embed.replace(/^\.\//u, "");
        const normScope = cleanScope.replace(/^\.\//u, "");
        if (embed === cleanScope || normEmbed === normScope) return true;
    }
    return false;
}

export type CanvasHighlightRequest = {
    scope: string | null;
    selector: string;
    label: string;
    pinned: boolean;
    scrollIntoView: boolean;
    requestId: string;
};

export type CanvasHighlightDispatchSummary = {
    sentCount: number;
    loadingCount: number;
    totalMatched: number;
};

export type RefHighlightControllerOptions = {
    highlightLabs: (req: CanvasHighlightRequest) => CanvasHighlightDispatchSummary;
    clearLabs: () => void;
    highlightEmbeds: (req: CanvasHighlightRequest) => CanvasHighlightDispatchSummary;
    clearEmbeds: () => void;
    /** 当前是否有高优先级弹层（标注模式、标注输入框、Agent 标注回复框、宿主灯箱）打开，打开时 Escape 不抢先解锁芯片。 */
    hasBlockingLayer: () => boolean;
};

export type RefHighlightController = {
    init: () => void;
    scanAndEnhance: (root?: ParentNode) => void;
    handleHighlightResult: (payload: {requestId?: string; matchedCount: number}) => void;
    handleChildEscape: () => void;
    notifyCanvasReady: () => void;
    activateExternal: (payload: {ref: string | null; label?: string; tab?: string | null; pinned?: boolean; scrollIntoView?: boolean}) => void;
    hasPinned: () => boolean;
    clearAll: () => void;
};

export function createRefHighlightController(options: RefHighlightControllerOptions): RefHighlightController {
    let reqSeq = 0;
    let hoveredChip: HTMLElement | null = null;
    let pinnedChip: HTMLElement | null = null;
    let tooltipEl: HTMLDivElement | null = null;
    let initialized = false;
    let mutationScheduled = false;
    let switchingTab = false;

    type ActiveDispatch = {
        requestId: string;
        chip: HTMLElement | null;
        target: ParsedComponentRef;
        expectedReplies: number;
        receivedReplies: number;
        totalHits: number;
        loadingCount: number;
        totalMatched: number;
    };
    let activeDispatch: ActiveDispatch | null = null;

    function injectChipStyle(): void {
        if (document.querySelector(`style[${REF_CHIP_STYLE_ATTR}]`)) return;
        const style = document.createElement("style");
        style.setAttribute(REF_CHIP_STYLE_ATTR, "true");
        style.textContent = REF_CHIP_DOCUMENT_CSS;
        (document.head ?? document.documentElement).append(style);
    }

    function ensureTooltip(): HTMLDivElement {
        if (tooltipEl && tooltipEl.isConnected) return tooltipEl;
        tooltipEl = document.createElement("div");
        tooltipEl.setAttribute(TOOLTIP_ATTR, "true");
        tooltipEl.setAttribute("role", "status");
        tooltipEl.setAttribute("aria-live", "polite");
        tooltipEl.hidden = true;
        (document.documentElement ?? document.body).append(tooltipEl);
        return tooltipEl;
    }

    function hideTooltip(): void {
        if (tooltipEl) {
            tooltipEl.hidden = true;
            tooltipEl.textContent = "";
        }
    }

    function showTooltipForChip(chip: HTMLElement, message: string): void {
        if (!chip.isConnected) return;
        // 仅在芯片当前正被悬停或聚焦时展示轻浮提示，避免锁定后常驻遮挡正文。
        const isFocused = (chip.getRootNode() as Document | ShadowRoot).activeElement === chip;
        if (hoveredChip !== chip && !isFocused) {
            hideTooltip();
            return;
        }
        const tip = ensureTooltip();
        tip.textContent = message;
        tip.hidden = false;
        const rect = chip.getBoundingClientRect();
        if (rect.width <= 0 && rect.height <= 0) return;
        const tipRect = tip.getBoundingClientRect();
        const tipW = tipRect.width || 160;
        const tipH = tipRect.height || 24;
        const vw = Math.max(320, window.innerWidth || 1024);
        const vh = Math.max(240, window.innerHeight || 768);
        const top = rect.top >= tipH + 10 ? rect.top - tipH - 6 : Math.min(vh - tipH - 6, rect.bottom + 6);
        const left = Math.min(Math.max(6, rect.left), Math.max(6, vw - tipW - 6));
        tip.style.top = `${Math.round(top)}px`;
        tip.style.left = `${Math.round(left)}px`;
    }

    function findTabTrigger(tabId: string): HTMLElement | null {
        const clean = tabId.trim();
        if (clean === "") return null;
        const escaped = escapeCssIdent(clean);
        try {
            return (
                document.querySelector<HTMLElement>(`.btn[data-tab="${escaped}"]:not([data-nbdev-ref])`)
                ?? document.querySelector<HTMLElement>(`[data-tab="${escaped}"]:not([data-nbdev-ref])`)
            );
        } catch {
            for (const btn of document.querySelectorAll<HTMLElement>("[data-tab]")) {
                if (btn.hasAttribute("data-nbdev-ref")) continue;
                if (btn.getAttribute("data-tab")?.trim() === clean) return btn;
            }
            return null;
        }
    }

    function isTabTriggerInactive(trigger: HTMLElement): boolean {
        if (trigger.getAttribute("aria-selected") === "false" || trigger.getAttribute("aria-pressed") === "false") return true;
        if (trigger.classList.contains("btn") && !trigger.classList.contains("on") && !trigger.classList.contains("active") && !trigger.classList.contains("is-active")) {
            // 同组存在带 .on / .active 的兄弟页签钮时，可确判当前页签尚未激活。
            const group = trigger.parentElement;
            if (group?.querySelector(".btn.on, .btn.active, .btn.is-active")) return true;
        }
        return false;
    }

    function applyChipStatus(chip: HTMLElement | null, status: "hit" | "loading" | "miss" | null, target?: ParsedComponentRef): void {
        if (!chip || !chip.isConnected) return;
        if (status === null || status === "hit") {
            chip.removeAttribute("data-nbdev-ref-status");
            hideTooltip();
            return;
        }
        chip.setAttribute("data-nbdev-ref-status", status);
        if (status === "loading") {
            showTooltipForChip(chip, "画布加载中，就绪后自动高亮");
            return;
        }
        if (target?.tab) {
            const tabBtn = findTabTrigger(target.tab);
            if (tabBtn && isTabTriggerInactive(tabBtn)) {
                showTooltipForChip(chip, "点击切换页签并定位该组件");
                return;
            }
        }
        showTooltipForChip(chip, "当前画面未找到该组件");
    }

    function readChipLabel(chip: HTMLElement): string {
        const labelEl = chip.querySelector(".nbdev-ref-chip-label");
        return ((labelEl ? labelEl.textContent : chip.textContent) ?? "").replace(/\s+/gu, " ").trim();
    }

    function readChipSpec(chip: HTMLElement): {target: ParsedComponentRef; label: string} | null {
        const parsed = parseComponentRefTarget(chip.getAttribute("data-nbdev-ref"), chip.getAttribute("data-nbdev-tab"));
        if (!parsed) return null;
        return {target: parsed, label: readChipLabel(chip)};
    }

    function setChipPinnedState(chip: HTMLElement, pinned: boolean): void {
        chip.setAttribute("aria-pressed", pinned ? "true" : "false");
        if (pinned) chip.setAttribute("data-nbdev-ref-pinned", "true");
        else chip.removeAttribute("data-nbdev-ref-pinned");
    }

    function dispatchForSpec(
        spec: {target: ParsedComponentRef; label: string},
        opts: {pinned: boolean; scrollIntoView: boolean; chip: HTMLElement | null},
    ): void {
        const requestId = `nbdev-hl-${++reqSeq}`;
        const req: CanvasHighlightRequest = {
            scope: spec.target.scope,
            selector: spec.target.selector,
            label: spec.label,
            pinned: opts.pinned,
            scrollIntoView: opts.scrollIntoView,
            requestId,
        };
        const labRes = options.highlightLabs(req);
        const embedRes = options.highlightEmbeds(req);
        const expectedReplies = labRes.sentCount + embedRes.sentCount;
        const loadingCount = labRes.loadingCount + embedRes.loadingCount;
        const totalMatched = labRes.totalMatched + embedRes.totalMatched;

        activeDispatch = {
            requestId,
            chip: opts.chip,
            target: spec.target,
            expectedReplies,
            receivedReplies: 0,
            totalHits: 0,
            loadingCount,
            totalMatched,
        };

        if (expectedReplies === 0) {
            applyChipStatus(opts.chip, loadingCount > 0 ? "loading" : "miss", spec.target);
        } else if (opts.chip) {
            // 等待跨帧回包期间先清掉上一次的 miss 虚线态，避免闪烁。
            opts.chip.removeAttribute("data-nbdev-ref-status");
        }
    }

    function clearCanvases(): void {
        activeDispatch = null;
        hideTooltip();
        options.clearLabs();
        options.clearEmbeds();
    }

    function clearChipTransientStatus(chip: HTMLElement | null): void {
        if (!chip || !chip.isConnected) return;
        if (chip !== pinnedChip) {
            chip.removeAttribute("data-nbdev-ref-status");
        }
    }

    function unpinCurrent(clearHighlight = true): void {
        if (pinnedChip) {
            const prev = pinnedChip;
            pinnedChip = null;
            if (prev.isConnected) {
                setChipPinnedState(prev, false);
                prev.removeAttribute("data-nbdev-ref-status");
            }
        }
        if (clearHighlight) {
            hoveredChip = null;
            clearCanvases();
        }
    }

    function activateChipByClick(chip: HTMLElement): void {
        const spec = readChipSpec(chip);
        if (!spec) {
            applyChipStatus(chip, "miss");
            return;
        }

        if (pinnedChip === chip) {
            unpinCurrent(false);
            clearCanvases();
            chip.dispatchEvent(new CustomEvent("nbdev:ref-activate", {
                bubbles: true,
                composed: true,
                detail: {ref: spec.target.raw, tab: spec.target.tab, pinned: false},
            }));
            return;
        }

        if (pinnedChip && pinnedChip !== chip && pinnedChip.isConnected) {
            setChipPinnedState(pinnedChip, false);
            pinnedChip.removeAttribute("data-nbdev-ref-status");
        }
        pinnedChip = chip;
        setChipPinnedState(chip, true);

        let switchedTab = false;
        if (spec.target.tab) {
            const trigger = findTabTrigger(spec.target.tab);
            if (trigger) {
                switchingTab = true;
                try {
                    trigger.click();
                } finally {
                    switchingTab = false;
                }
                switchedTab = true;
            }
        }

        dispatchForSpec(spec, {pinned: true, scrollIntoView: true, chip});
        if (switchedTab && typeof window.requestAnimationFrame === "function") {
            // 兼容异步响应式切页签：下一帧若该芯片仍处于锁定态，再同步补发一次定位。
            window.requestAnimationFrame(() => {
                if (pinnedChip === chip && chip.isConnected) {
                    dispatchForSpec(spec, {pinned: true, scrollIntoView: true, chip});
                }
            });
        }

        chip.dispatchEvent(new CustomEvent("nbdev:ref-activate", {
            bubbles: true,
            composed: true,
            detail: {ref: spec.target.raw, tab: spec.target.tab, pinned: true},
        }));
    }

    function isElementNode(value: unknown): value is HTMLElement {
        return typeof value === "object" && value !== null && (value as Node).nodeType === 1;
    }

    function chipFromComposedEvent(event: Event): HTMLElement | null {
        const path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
        for (const node of path) {
            if (isElementNode(node) && node.hasAttribute("data-nbdev-ref") && node.getAttribute("data-nbdev-ref-invalid") !== "true") {
                enhanceRefChipElement(node);
                return node;
            }
        }
        return null;
    }

    function isRelatedInsideChip(chip: HTMLElement, related: EventTarget | null): boolean {
        if (!related || typeof (related as Node).nodeType !== "number") return false;
        return chip.contains(related as Node);
    }

    function hasOpenModalDialog(): boolean {
        for (const dialog of document.querySelectorAll("dialog[open]")) {
            try {
                if (dialog.matches(":modal")) return true;
            } catch {
                // ignore
            }
            if (typeof window.getComputedStyle === "function" && window.getComputedStyle(dialog).position === "fixed") {
                return true;
            }
        }
        return false;
    }

    function onPointerOver(event: PointerEvent): void {
        const chip = chipFromComposedEvent(event);
        if (!chip) return;
        if (isRelatedInsideChip(chip, event.relatedTarget)) return;
        if (hoveredChip && hoveredChip !== chip) {
            clearChipTransientStatus(hoveredChip);
        }
        hoveredChip = chip;
        const spec = readChipSpec(chip);
        if (!spec) {
            applyChipStatus(chip, "miss");
            return;
        }
        dispatchForSpec(spec, {pinned: pinnedChip === chip, scrollIntoView: true, chip});
    }

    function onPointerOut(event: PointerEvent): void {
        const chip = chipFromComposedEvent(event);
        if (!chip) return;
        if (isRelatedInsideChip(chip, event.relatedTarget)) return;
        if (hoveredChip === chip) hoveredChip = null;
        clearChipTransientStatus(chip);
        hideTooltip();

        if (pinnedChip && pinnedChip.isConnected) {
            if (pinnedChip !== chip) {
                const pinnedSpec = readChipSpec(pinnedChip);
                if (pinnedSpec) {
                    dispatchForSpec(pinnedSpec, {pinned: true, scrollIntoView: false, chip: pinnedChip});
                    return;
                }
            }
            return;
        }
        clearCanvases();
    }

    function onFocusIn(event: FocusEvent): void {
        const chip = chipFromComposedEvent(event);
        if (!chip) return;
        hoveredChip = chip;
        const spec = readChipSpec(chip);
        if (!spec) {
            applyChipStatus(chip, "miss");
            return;
        }
        dispatchForSpec(spec, {pinned: pinnedChip === chip, scrollIntoView: true, chip});
    }

    function onFocusOut(event: FocusEvent): void {
        const chip = chipFromComposedEvent(event);
        if (!chip) return;
        if (isRelatedInsideChip(chip, event.relatedTarget)) return;
        if (hoveredChip === chip) hoveredChip = null;
        clearChipTransientStatus(chip);
        hideTooltip();

        if (pinnedChip && pinnedChip.isConnected) {
            const pinnedSpec = readChipSpec(pinnedChip);
            if (pinnedSpec) {
                dispatchForSpec(pinnedSpec, {pinned: true, scrollIntoView: false, chip: pinnedChip});
                return;
            }
        }
        clearCanvases();
    }

    function isNonBlankControlClick(event: MouseEvent): boolean {
        const path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
        for (const node of path) {
            if (!isElementNode(node)) continue;
            if (
                node.hasAttribute("data-nbdev-answer")
                || node.hasAttribute("data-nbdev-overlay-host")
                || node.hasAttribute("data-nbdev-embed")
                || node.hasAttribute("data-nbdev-lab")
                || node.classList.contains("nbdev-lab-card")
                || node.tagName === "DIALOG"
            ) {
                return true;
            }
        }
        return false;
    }

    function onClick(event: MouseEvent): void {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const chip = chipFromComposedEvent(event);
        if (chip) {
            event.preventDefault();
            activateChipByClick(chip);
            return;
        }
        if (pinnedChip !== null && !switchingTab && !options.hasBlockingLayer() && !isNonBlankControlClick(event)) {
            unpinCurrent(true);
        }
    }

    function onKeydown(event: KeyboardEvent): void {
        if (event.defaultPrevented) return;
        if (event.key === "Escape") {
            if (pinnedChip !== null && !options.hasBlockingLayer() && !hasOpenModalDialog()) {
                event.preventDefault();
                unpinCurrent(true);
            }
            return;
        }
        if (event.key === "Enter" || event.key === " ") {
            const chip = chipFromComposedEvent(event);
            if (chip && chip.tagName !== "BUTTON") {
                event.preventDefault();
                activateChipByClick(chip);
            }
        }
    }

    function scheduleEnhanceMutation(): void {
        if (mutationScheduled) return;
        mutationScheduled = true;
        queueMicrotask(() => {
            mutationScheduled = false;
            if (document.body) upgradeRefChipsInSubtree(document.body, document);
        });
    }

    return {
        init() {
            if (initialized) return;
            initialized = true;
            injectChipStyle();
            if (document.body) {
                upgradeRefChipsInSubtree(document.body, document);
            }
            document.addEventListener("pointerover", onPointerOver);
            document.addEventListener("pointerout", onPointerOut);
            document.addEventListener("focusin", onFocusIn);
            document.addEventListener("focusout", onFocusOut);
            document.addEventListener("click", onClick);
            window.addEventListener("keydown", onKeydown);
            window.addEventListener("scroll", hideTooltip, {capture: true, passive: true});

            if (typeof MutationObserver === "function") {
                const mo = new MutationObserver((records) => {
                    for (const rec of records) {
                        for (const added of rec.addedNodes) {
                            if (added.nodeType === 1) {
                                const el = added as Element;
                                if (shouldSkipProseElement(el)) continue;
                                scheduleEnhanceMutation();
                                return;
                            }
                            if (added.nodeType === 3 && (added.nodeValue ?? "").includes("@[")) {
                                scheduleEnhanceMutation();
                                return;
                            }
                        }
                    }
                });
                const startObserve = () => {
                    if (document.body) mo.observe(document.body, {childList: true, subtree: true});
                };
                if (document.body) startObserve();
                else document.addEventListener("DOMContentLoaded", startObserve, {once: true});
            }
        },
        scanAndEnhance(root?: ParentNode) {
            injectChipStyle();
            const targetRoot = root ?? document.body;
            if (targetRoot) upgradeRefChipsInSubtree(targetRoot, document);
        },
        handleHighlightResult(payload) {
            if (!activeDispatch || !payload.requestId || payload.requestId !== activeDispatch.requestId) return;
            activeDispatch.receivedReplies += 1;
            if (typeof payload.matchedCount === "number" && Number.isFinite(payload.matchedCount) && payload.matchedCount > 0) {
                activeDispatch.totalHits += payload.matchedCount;
            }
            if (activeDispatch.totalHits > 0) {
                applyChipStatus(activeDispatch.chip, "hit", activeDispatch.target);
                return;
            }
            if (activeDispatch.receivedReplies >= activeDispatch.expectedReplies) {
                applyChipStatus(
                    activeDispatch.chip,
                    activeDispatch.loadingCount > 0 ? "loading" : "miss",
                    activeDispatch.target,
                );
            }
        },
        handleChildEscape() {
            if (pinnedChip !== null && !options.hasBlockingLayer() && !hasOpenModalDialog()) {
                unpinCurrent(true);
            }
        },
        notifyCanvasReady() {
            const activeChip = hoveredChip?.isConnected ? hoveredChip : pinnedChip?.isConnected ? pinnedChip : null;
            if (!activeChip) return;
            const spec = readChipSpec(activeChip);
            if (!spec) return;
            dispatchForSpec(spec, {
                pinned: pinnedChip === activeChip,
                scrollIntoView: false,
                chip: activeChip,
            });
        },
        activateExternal(payload) {
            if (!payload.ref) {
                unpinCurrent(false);
                clearCanvases();
                return;
            }
            const parsed = parseComponentRefTarget(payload.ref, payload.tab ?? null);
            if (!parsed) return;
            if (payload.pinned && parsed.tab) {
                const trigger = findTabTrigger(parsed.tab);
                if (trigger) {
                    switchingTab = true;
                    try {
                        trigger.click();
                    } finally {
                        switchingTab = false;
                    }
                }
            }
            dispatchForSpec(
                {target: parsed, label: (payload.label ?? "").trim()},
                {pinned: payload.pinned === true, scrollIntoView: payload.scrollIntoView !== false, chip: null},
            );
        },
        hasPinned: () => pinnedChip !== null,
        clearAll() {
            unpinCurrent(false);
            hoveredChip = null;
            clearCanvases();
        },
    };
}

// ---------- 同产物内嵌子页（`data-nbdev-embed`）聚光高亮叠层接收器与内联脚手架 ----------

const EMBED_HIGHLIGHT_FLAG = "__nbdevEmbedHighlightReady";

const EMBED_OVERLAY_STYLE = `
:host {
    all: initial;
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 2147483640;
    font: 500 11.5px/1.35 -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif;
}
* { box-sizing: border-box; }
.hl-stage {
    position: fixed;
    inset: 0;
    pointer-events: none;
    opacity: 0;
    transition: opacity 130ms ease-out;
}
.hl-stage[data-visible="true"] {
    opacity: 1;
}
.hl-veil {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
}
.hl-veil path {
    fill: rgba(18, 22, 28, 0.085);
}
:host([data-theme="dark"]) .hl-veil path {
    fill: rgba(4, 6, 10, 0.24);
}
.hl-box {
    position: fixed;
    pointer-events: none;
    border-radius: calc(7px * var(--hl-inv-scale, 1));
    border: calc(2px * var(--hl-inv-scale, 1)) solid #1a6ce0;
    background: rgba(26, 108, 224, 0.055);
    box-shadow:
        inset 0 0 0 calc(1px * var(--hl-inv-scale, 1)) rgba(255, 255, 255, 0.82),
        0 0 0 calc(4px * var(--hl-inv-scale, 1)) rgba(26, 108, 224, 0.2),
        0 6px 18px rgba(26, 108, 224, 0.16);
}
:host([data-theme="dark"]) .hl-box {
    border-color: #5ea8ff;
    background: rgba(94, 168, 255, 0.08);
    box-shadow:
        inset 0 0 0 calc(1px * var(--hl-inv-scale, 1)) rgba(12, 16, 22, 0.88),
        0 0 0 calc(4px * var(--hl-inv-scale, 1)) rgba(94, 168, 255, 0.24),
        0 8px 22px rgba(0, 0, 0, 0.42);
}
.hl-box[data-pinned="false"] {
    animation: nbdev-hl-breathe 1.8s ease-in-out infinite;
}
.hl-badge {
    position: fixed;
    pointer-events: none;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 300px;
    padding: 3px 8px;
    border-radius: 6px;
    background: #175cc2;
    color: #ffffff;
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1.3;
    letter-spacing: 0.01em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    box-shadow: 0 3px 10px rgba(15, 23, 42, 0.22), 0 0 0 1px rgba(255, 255, 255, 0.22);
    transform: scale(var(--hl-inv-scale, 1));
    transform-origin: 0 0;
}
:host([data-theme="dark"]) .hl-badge {
    background: #3b82f6;
    color: #ffffff;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.24);
}
.hl-pin-dot {
    width: 5px;
    height: 5px;
    border-radius: 999px;
    background: #ffffff;
    flex: none;
}
@keyframes nbdev-hl-breathe {
    0%, 100% { box-shadow: inset 0 0 0 calc(1px * var(--hl-inv-scale, 1)) rgba(255, 255, 255, 0.82), 0 0 0 calc(3.5px * var(--hl-inv-scale, 1)) rgba(26, 108, 224, 0.18), 0 6px 18px rgba(26, 108, 224, 0.15); }
    50% { box-shadow: inset 0 0 0 calc(1px * var(--hl-inv-scale, 1)) rgba(255, 255, 255, 0.88), 0 0 0 calc(5.5px * var(--hl-inv-scale, 1)) rgba(26, 108, 224, 0.28), 0 6px 20px rgba(26, 108, 224, 0.22); }
}
@media (prefers-reduced-motion: reduce) {
    .hl-stage { transition: none; }
    .hl-box[data-pinned="false"] { animation: none; }
}
`;

function roundedHolePath(x: number, y: number, w: number, h: number, r: number): string {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    return `M ${x + rad} ${y} H ${x + w - rad} Q ${x + w} ${y} ${x + w} ${y + rad} V ${y + h - rad} Q ${x + w} ${y + h} ${x + w - rad} ${y + h} H ${x + rad} Q ${x} ${y + h} ${x} ${y + h - rad} V ${y + rad} Q ${x} ${y} ${x + rad} ${y} Z`;
}

/**
 * 仅在当前子帧自己的内部滚动容器与子帧 `window` 内轻柔滚入视野（绝不调 `element.scrollIntoView()`，防止拉动外层评审板滚条）。
 */
export function scrollElementInsideFrameOnly(target: Element, win: Window): void {
    const doc = target.ownerDocument;
    const reduced = typeof win.matchMedia === "function" && win.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = reduced ? "auto" : "smooth";

    let cur: HTMLElement | null = target.parentElement;
    while (cur && cur !== doc.body && cur !== doc.documentElement) {
        if (typeof win.getComputedStyle === "function") {
            const cs = win.getComputedStyle(cur);
            const canScrollY = (cs.overflowY === "auto" || cs.overflowY === "scroll" || cs.overflowY === "overlay") && cur.scrollHeight > cur.clientHeight + 2;
            const canScrollX = (cs.overflowX === "auto" || cs.overflowX === "scroll" || cs.overflowX === "overlay") && cur.scrollWidth > cur.clientWidth + 2;
            if (canScrollY || canScrollX) {
                const tr = target.getBoundingClientRect();
                const sr = cur.getBoundingClientRect();
                let dy = 0;
                let dx = 0;
                if (canScrollY && sr.height > 0) {
                    const padY = Math.min(28, Math.round(sr.height * 0.14));
                    if (tr.top < sr.top + padY) dy = tr.top - (sr.top + padY);
                    else if (tr.bottom > sr.bottom - padY) dy = Math.min(tr.top - (sr.top + padY), tr.bottom - (sr.bottom - padY));
                }
                if (canScrollX && sr.width > 0) {
                    const padX = Math.min(28, Math.round(sr.width * 0.14));
                    if (tr.left < sr.left + padX) dx = tr.left - (sr.left + padX);
                    else if (tr.right > sr.right - padX) dx = Math.min(tr.left - (sr.left + padX), tr.right - (sr.right - padX));
                }
                if (dy !== 0 || dx !== 0) {
                    if (typeof cur.scrollBy === "function") cur.scrollBy({top: dy, left: dx, behavior});
                    else {
                        cur.scrollTop += dy;
                        cur.scrollLeft += dx;
                    }
                }
            }
        }
        cur = cur.parentElement;
    }

    const vh = win.innerHeight || doc.documentElement.clientHeight || 0;
    const scroller = doc.scrollingElement ?? doc.documentElement;
    if (vh > 0 && scroller && scroller.scrollHeight > vh + 2) {
        const tr = target.getBoundingClientRect();
        const padY = Math.min(36, Math.round(vh * 0.15));
        let dy = 0;
        if (tr.top < padY) dy = tr.top - padY;
        else if (tr.bottom > vh - padY) dy = Math.min(tr.top - padY, tr.bottom - (vh - padY));
        if (dy !== 0) {
            if (typeof win.scrollBy === "function") win.scrollBy({top: dy, behavior});
            else scroller.scrollTop += dy;
        }
    }
}

/**
 * 在子帧窗口（`answer-bridge.js` 运行于内嵌子页时）安装 `nb-lab:highlight` 聚光高亮层监听；幂等安全。
 */
export function installSubpageHighlightReceiver(win: Window = window): void {
    const globalBag = win as unknown as Record<string, unknown>;
    if (globalBag[EMBED_HIGHLIGHT_FLAG]) return;
    globalBag[EMBED_HIGHLIGHT_FLAG] = true;

    const doc = win.document;
    let host: HTMLDivElement | null = null;
    let shadow: ShadowRoot | null = null;
    let stage: HTMLDivElement | null = null;
    let veilPath: SVGPathElement | null = null;
    let boxesWrap: HTMLDivElement | null = null;
    let badgeEl: HTMLDivElement | null = null;

    let activeElements: Element[] = [];
    let activeLabel = "";
    let activePinned = false;
    let activeInvScale = 1;
    let rafId: number | null = null;
    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    let ro: ResizeObserver | null = null;

    function detectDark(): boolean {
        const rootAttr = doc.documentElement.getAttribute("data-nb-appearance") ?? doc.documentElement.getAttribute("data-theme");
        if (rootAttr === "dark") return true;
        if (rootAttr === "light") return false;
        return typeof win.matchMedia === "function" && win.matchMedia("(prefers-color-scheme: dark)").matches;
    }

    function ensureOverlay(): void {
        if (host && host.isConnected) {
            host.dataset.theme = detectDark() ? "dark" : "light";
            return;
        }
        host = doc.createElement("div");
        host.setAttribute("data-nbdev-highlight-host", "true");
        host.dataset.theme = detectDark() ? "dark" : "light";
        shadow = host.attachShadow({mode: "open"});

        const style = doc.createElement("style");
        style.textContent = EMBED_OVERLAY_STYLE;

        stage = doc.createElement("div");
        stage.className = "hl-stage";
        stage.setAttribute("data-visible", "false");

        const veilSvg = doc.createElementNS(SVG_NS, "svg");
        veilSvg.setAttribute("class", "hl-veil");
        veilSvg.setAttribute("aria-hidden", "true");
        veilPath = doc.createElementNS(SVG_NS, "path");
        veilPath.setAttribute("fill-rule", "evenodd");
        veilSvg.append(veilPath);

        boxesWrap = doc.createElement("div");
        badgeEl = doc.createElement("div");
        badgeEl.className = "hl-badge";
        badgeEl.hidden = true;

        stage.append(veilSvg, boxesWrap, badgeEl);
        shadow.append(style, stage);
        (doc.documentElement ?? doc.body).append(host);
    }

    function isHighlightableElement(el: Element): boolean {
        if (el.closest("[data-nbdev-highlight-host], [data-nbdev-overlay-host], [data-nbdev-answer]")) return false;
        if ((el as HTMLElement).hidden) return false;
        if (typeof win.getComputedStyle === "function") {
            const cs = win.getComputedStyle(el);
            if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse" || Number.parseFloat(cs.opacity) === 0) {
                return false;
            }
        }
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    function renderGeometry(): void {
        rafId = null;
        if (!stage || !veilPath || !boxesWrap || !badgeEl || !host) return;
        const connected = activeElements.filter((el) => el.isConnected && isHighlightableElement(el));
        if (connected.length === 0) {
            stage.setAttribute("data-visible", "false");
            return;
        }
        host.dataset.theme = detectDark() ? "dark" : "light";
        host.style.setProperty("--hl-inv-scale", String(activeInvScale));

        const vw = Math.max(1, win.innerWidth || doc.documentElement.clientWidth || 1024);
        const vh = Math.max(1, win.innerHeight || doc.documentElement.clientHeight || 768);
        const pad = 3 * activeInvScale;
        const radius = 7 * activeInvScale;

        let d = `M 0 0 H ${vw} V ${vh} H 0 Z`;
        boxesWrap.replaceChildren();

        const rects: Array<{left: number; top: number; width: number; height: number}> = [];
        for (const el of connected.slice(0, 12)) {
            const r = el.getBoundingClientRect();
            const bx = r.left - pad;
            const by = r.top - pad;
            const bw = r.width + pad * 2;
            const bh = r.height + pad * 2;
            rects.push({left: bx, top: by, width: bw, height: bh});
            d += ` ${roundedHolePath(bx, by, bw, bh, radius)}`;

            const box = doc.createElement("div");
            box.className = "hl-box";
            box.setAttribute("data-pinned", activePinned ? "true" : "false");
            box.style.left = `${bx}px`;
            box.style.top = `${by}px`;
            box.style.width = `${bw}px`;
            box.style.height = `${bh}px`;
            boxesWrap.append(box);
        }
        veilPath.setAttribute("d", d);

        const primary = rects[0]!;
        const text = activeLabel !== ""
            ? (connected.length > 1 ? `${activeLabel} · ${connected.length} 处` : activeLabel)
            : (connected.length > 1 ? `${connected.length} 处匹配` : "");
        if (text !== "") {
            badgeEl.replaceChildren();
            if (activePinned) {
                const dot = doc.createElement("span");
                dot.className = "hl-pin-dot";
                badgeEl.append(dot);
            }
            const span = doc.createElement("span");
            span.textContent = text;
            badgeEl.append(span);
            badgeEl.hidden = false;

            const rawW = badgeEl.offsetWidth || Math.min(260, text.length * 12 + 20);
            const rawH = badgeEl.offsetHeight || 22;
            const scaledW = rawW * activeInvScale;
            const scaledH = rawH * activeInvScale;
            const gap = 6 * activeInvScale;
            const edge = 6 * activeInvScale;

            let top = primary.top - scaledH - gap;
            let left = Math.min(Math.max(edge, primary.left), Math.max(edge, vw - scaledW - edge));
            if (top < edge) {
                const belowTop = primary.top + primary.height + gap;
                if (belowTop + scaledH <= vh - edge) {
                    top = belowTop;
                } else if (primary.left - scaledW - gap >= edge) {
                    left = primary.left - scaledW - gap;
                    top = Math.min(Math.max(edge, primary.top + (primary.height - scaledH) / 2), Math.max(edge, vh - scaledH - edge));
                } else if (primary.left + primary.width + gap + scaledW <= vw - edge) {
                    left = primary.left + primary.width + gap;
                    top = Math.min(Math.max(edge, primary.top + (primary.height - scaledH) / 2), Math.max(edge, vh - scaledH - edge));
                } else {
                    top = Math.max(edge, primary.top + edge);
                }
            }
            badgeEl.style.left = `${left}px`;
            badgeEl.style.top = `${top}px`;
        } else {
            badgeEl.hidden = true;
        }
        stage.setAttribute("data-visible", "true");
    }

    function scheduleRender(): void {
        if (activeElements.length === 0 || rafId !== null) return;
        if (typeof win.requestAnimationFrame === "function") {
            rafId = win.requestAnimationFrame(renderGeometry);
        } else {
            renderGeometry();
        }
    }

    function clearHighlight(): void {
        activeElements = [];
        activePinned = false;
        ro?.disconnect();
        if (stage) {
            stage.setAttribute("data-visible", "false");
            if (hideTimer !== null) clearTimeout(hideTimer);
            const reduced = typeof win.matchMedia === "function" && win.matchMedia("(prefers-reduced-motion: reduce)").matches;
            const clearDom = () => {
                hideTimer = null;
                if (activeElements.length === 0) {
                    boxesWrap?.replaceChildren();
                    if (badgeEl) badgeEl.hidden = true;
                    veilPath?.setAttribute("d", "");
                }
            };
            if (reduced) clearDom();
            else hideTimer = setTimeout(clearDom, 140);
        }
    }

    win.addEventListener("scroll", scheduleRender, {capture: true, passive: true});
    win.addEventListener("resize", scheduleRender, {passive: true});

    win.addEventListener("keydown", (event) => {
        if (win.parent === win || event.key !== "Escape" || event.defaultPrevented || activeElements.length === 0) return;
        if (doc.querySelector('dialog[open], [role="dialog"]:not([hidden])')) return;
        win.parent.postMessage({type: "nb-lab:escape"}, "*");
    });

    win.addEventListener("message", (event) => {
        if (win.parent === win || event.source !== win.parent) return;
        const data = event.data as Record<string, unknown> | null;
        if (!data || typeof data !== "object") return;
        if (data.type === "nb-lab:clear-highlight") {
            clearHighlight();
            return;
        }
        if (data.type !== "nb-lab:highlight") return;

        const selector = typeof data.selector === "string" ? data.selector.trim() : "";
        if (selector === "") {
            clearHighlight();
            return;
        }

        if (hideTimer !== null) {
            clearTimeout(hideTimer);
            hideTimer = null;
        }

        let matched: Element[] = [];
        try {
            matched = [...doc.querySelectorAll(selector)].filter(isHighlightableElement);
        } catch {
            matched = [];
        }

        const requestId = typeof data.requestId === "string" ? data.requestId : undefined;
        win.parent.postMessage({
            type: "nb-lab:highlight-result",
            ...(requestId ? {requestId} : {}),
            matchedCount: matched.length,
        }, "*");

        if (matched.length === 0) {
            clearHighlight();
            return;
        }

        activeElements = matched;
        activeLabel = typeof data.label === "string" ? data.label.trim() : "";
        activePinned = data.pinned === true;
        const rawScale = typeof data.scale === "number" && Number.isFinite(data.scale) && data.scale > 0 ? data.scale : 1;
        activeInvScale = rawScale < 0.995 ? Math.min(2.6, 1 / rawScale) : 1;

        ensureOverlay();
        if (data.scrollIntoView !== false) {
            scrollElementInsideFrameOnly(matched[0]!, win);
        }
        ro?.disconnect();
        if (typeof ResizeObserver === "function") {
            ro = new ResizeObserver(scheduleRender);
            for (const el of matched.slice(0, 12)) ro.observe(el);
        }
        renderGeometry();
    });
}

/**
 * 为 `window.nbdev.embed` / `[data-nbdev-embed]` 的 `srcdoc` HTML 注入零依赖轻量聚光高亮脚手架：
 * 即使子页是未经过产物服务器注入 `answer-bridge.js` 的纯静态 HTML 片段，也能响应 `nb-lab:highlight` 并回传 `nb-lab:highlight-result`。
 */
const EMBED_SCAFFOLD_SCRIPT = `<script data-nbdev-embed-highlight="true">(()=>{if(window.${EMBED_HIGHLIGHT_FLAG})return;window.${EMBED_HIGHLIGHT_FLAG}=true;`
    + `const NS="http://www.w3.org/2000/svg",CSS=${JSON.stringify(EMBED_OVERLAY_STYLE)};`
    + `let host=null,stage=null,veil=null,boxes=null,badge=null,els=[],label="",pinned=false,inv=1,raf=null,timer=null,ro=null;`
    + `const isDark=()=>{const a=document.documentElement.getAttribute("data-nb-appearance")||document.documentElement.getAttribute("data-theme");if(a==="dark")return true;if(a==="light")return false;return typeof matchMedia==="function"&&matchMedia("(prefers-color-scheme: dark)").matches;};`
    + `const hole=(x,y,w,h,r)=>{const k=Math.max(0,Math.min(r,w/2,h/2));return "M "+(x+k)+" "+y+" H "+(x+w-k)+" Q "+(x+w)+" "+y+" "+(x+w)+" "+(y+k)+" V "+(y+h-k)+" Q "+(x+w)+" "+(y+h)+" "+(x+w-k)+" "+(y+h)+" H "+(x+k)+" Q "+x+" "+(y+h)+" "+x+" "+(y+h-k)+" V "+(y+k)+" Q "+x+" "+y+" "+(x+k)+" "+y+" Z";};`
    + `const vis=(el)=>{if(el.closest("[data-nbdev-highlight-host],[data-nbdev-overlay-host],[data-nbdev-answer]")||el.hidden)return false;if(typeof getComputedStyle==="function"){const s=getComputedStyle(el);if(s.display==="none"||s.visibility==="hidden"||s.visibility==="collapse"||parseFloat(s.opacity)===0)return false;}const r=el.getBoundingClientRect();return r.width>0&&r.height>0;};`
    + `const ensure=()=>{if(host&&host.isConnected){host.dataset.theme=isDark()?"dark":"light";return;}host=document.createElement("div");host.setAttribute("data-nbdev-highlight-host","true");host.dataset.theme=isDark()?"dark":"light";const sr=host.attachShadow({mode:"open"}),st=document.createElement("style");st.textContent=CSS;stage=document.createElement("div");stage.className="hl-stage";stage.setAttribute("data-visible","false");const svg=document.createElementNS(NS,"svg");svg.setAttribute("class","hl-veil");veil=document.createElementNS(NS,"path");veil.setAttribute("fill-rule","evenodd");svg.append(veil);boxes=document.createElement("div");badge=document.createElement("div");badge.className="hl-badge";badge.hidden=true;stage.append(svg,boxes,badge);sr.append(st,stage);(document.documentElement||document.body).append(host);};`
    + `const scrollIn=(el)=>{const red=typeof matchMedia==="function"&&matchMedia("(prefers-reduced-motion: reduce)").matches,beh=red?"auto":"smooth";let c=el.parentElement;while(c&&c!==document.body&&c!==document.documentElement){if(typeof getComputedStyle==="function"){const s=getComputedStyle(c),cy=(s.overflowY==="auto"||s.overflowY==="scroll"||s.overflowY==="overlay")&&c.scrollHeight>c.clientHeight+2,cx=(s.overflowX==="auto"||s.overflowX==="scroll"||s.overflowX==="overlay")&&c.scrollWidth>c.clientWidth+2;if(cy||cx){const tr=el.getBoundingClientRect(),sr=c.getBoundingClientRect();let dy=0,dx=0;if(cy&&sr.height>0){const py=Math.min(28,Math.round(sr.height*0.14));if(tr.top<sr.top+py)dy=tr.top-(sr.top+py);else if(tr.bottom>sr.bottom-py)dy=Math.min(tr.top-(sr.top+py),tr.bottom-(sr.bottom-py));}if(cx&&sr.width>0){const px=Math.min(28,Math.round(sr.width*0.14));if(tr.left<sr.left+px)dx=tr.left-(sr.left+px);else if(tr.right>sr.right-px)dx=Math.min(tr.left-(sr.left+px),tr.right-(sr.right-px));}if(dy||dx){if(typeof c.scrollBy==="function")c.scrollBy({top:dy,left:dx,behavior:beh});else{c.scrollTop+=dy;c.scrollLeft+=dx;}}}}c=c.parentElement;}const vh=window.innerHeight||document.documentElement.clientHeight||0,sc=document.scrollingElement||document.documentElement;if(vh>0&&sc&&sc.scrollHeight>vh+2){const tr=el.getBoundingClientRect(),py=Math.min(36,Math.round(vh*0.15));let dy=0;if(tr.top<py)dy=tr.top-py;else if(tr.bottom>vh-py)dy=Math.min(tr.top-py,tr.bottom-(vh-py));if(dy){if(typeof window.scrollBy==="function")window.scrollBy({top:dy,behavior:beh});else sc.scrollTop+=dy;}}};`
    + `const draw=()=>{raf=null;if(!stage||!veil||!boxes||!badge||!host)return;const live=els.filter((e)=>e.isConnected&&vis(e));if(!live.length){stage.setAttribute("data-visible","false");return;}host.dataset.theme=isDark()?"dark":"light";host.style.setProperty("--hl-inv-scale",String(inv));const vw=Math.max(1,window.innerWidth||document.documentElement.clientWidth||1024),vh=Math.max(1,window.innerHeight||document.documentElement.clientHeight||768),pad=3*inv,rad=7*inv;let d="M 0 0 H "+vw+" V "+vh+" H 0 Z";boxes.replaceChildren();const rs=[];for(const e of live.slice(0,12)){const r=e.getBoundingClientRect(),bx=r.left-pad,by=r.top-pad,bw=r.width+pad*2,bh=r.height+pad*2;rs.push({left:bx,top:by,width:bw,height:bh});d+=" "+hole(bx,by,bw,bh,rad);const b=document.createElement("div");b.className="hl-box";b.setAttribute("data-pinned",pinned?"true":"false");b.style.left=bx+"px";b.style.top=by+"px";b.style.width=bw+"px";b.style.height=bh+"px";boxes.append(b);}veil.setAttribute("d",d);const p=rs[0],txt=label?(live.length>1?label+" · "+live.length+" 处":label):(live.length>1?live.length+" 处匹配":"");if(txt){badge.replaceChildren();if(pinned){const dt=document.createElement("span");dt.className="hl-pin-dot";badge.append(dt);}const sp=document.createElement("span");sp.textContent=txt;badge.append(sp);badge.hidden=false;const rw=badge.offsetWidth||Math.min(260,txt.length*12+20),rh=badge.offsetHeight||22,sw=rw*inv,sh=rh*inv,g=6*inv,ed=6*inv;let tp=p.top-sh-g,lf=Math.min(Math.max(ed,p.left),Math.max(ed,vw-sw-ed));if(tp<ed){const bt=p.top+p.height+g;if(bt+sh<=vh-ed)tp=bt;else if(p.left-sw-g>=ed){lf=p.left-sw-g;tp=Math.min(Math.max(ed,p.top+(p.height-sh)/2),Math.max(ed,vh-sh-ed));}else if(p.left+p.width+g+sw<=vw-ed){lf=p.left+p.width+g;tp=Math.min(Math.max(ed,p.top+(p.height-sh)/2),Math.max(ed,vh-sh-ed));}else tp=Math.max(ed,p.top+ed);}badge.style.left=lf+"px";badge.style.top=tp+"px";}else badge.hidden=true;stage.setAttribute("data-visible","true");};`
    + `const sched=()=>{if(!els.length||raf!==null)return;if(typeof requestAnimationFrame==="function")raf=requestAnimationFrame(draw);else draw();};`
    + `const clear=()=>{els=[];pinned=false;if(ro)ro.disconnect();if(stage){stage.setAttribute("data-visible","false");if(timer)clearTimeout(timer);const done=()=>{timer=null;if(!els.length){boxes&&boxes.replaceChildren();if(badge)badge.hidden=true;veil&&veil.setAttribute("d","");}};if(typeof matchMedia==="function"&&matchMedia("(prefers-reduced-motion: reduce)").matches)done();else timer=setTimeout(done,140);}};`
    + `window.addEventListener("scroll",sched,{capture:true,passive:true});window.addEventListener("resize",sched,{passive:true});`
    + `window.addEventListener("keydown",(ev)=>{if(window.parent===window||ev.key!=="Escape"||ev.defaultPrevented||!els.length)return;if(document.querySelector('dialog[open],[role="dialog"]:not([hidden])'))return;window.parent.postMessage({type:"nb-lab:escape"},"*");});`
    + `window.addEventListener("message",(ev)=>{if(window.parent===window||ev.source!==window.parent)return;const m=ev.data;if(!m||typeof m!=="object")return;if(m.type==="nb-lab:clear-highlight"){clear();return;}if(m.type!=="nb-lab:highlight")return;const sel=typeof m.selector==="string"?m.selector.trim():"";if(!sel){clear();return;}if(timer){clearTimeout(timer);timer=null;}let hit=[];try{hit=[...document.querySelectorAll(sel)].filter(vis);}catch{hit=[];}window.parent.postMessage({type:"nb-lab:highlight-result",...(typeof m.requestId==="string"?{requestId:m.requestId}:{}),matchedCount:hit.length},"*");if(!hit.length){clear();return;}els=hit;label=typeof m.label==="string"?m.label.trim():"";pinned=m.pinned===true;const sc=typeof m.scale==="number"&&isFinite(m.scale)&&m.scale>0?m.scale:1;inv=sc<0.995?Math.min(2.6,1/sc):1;ensure();if(m.scrollIntoView!==false)scrollIn(hit[0]);if(ro)ro.disconnect();if(typeof ResizeObserver==="function"){ro=new ResizeObserver(sched);for(const e of hit.slice(0,12))ro.observe(e);}draw();});`
    + `})();</script>`;

export function injectEmbedHighlightScaffold(html: string): string {
    if (html.includes("data-nbdev-embed-highlight")) return html;
    const closeBodyIdx = html.toLowerCase().lastIndexOf("</body>");
    if (closeBodyIdx >= 0) {
        return `${html.slice(0, closeBodyIdx)}${EMBED_SCAFFOLD_SCRIPT}\n${html.slice(closeBodyIdx)}`;
    }
    return `${html}\n${EMBED_SCAFFOLD_SCRIPT}`;
}
