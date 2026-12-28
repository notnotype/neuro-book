import type {LabEmbedHandle, LabEmbedOptions, LabStatusMessage, PageMessage} from "./protocol.js";

/**
 * 评审板页面内直嵌真实 Component Lab 画布的客户端控制器（w00022/t30 Phase 1）：
 * - 自动扫描 `[data-nbdev-lab]`，通过 `IntersectionObserver`（`rootMargin: "600px 0px"`）与并发队列（上限 2）按需唤醒；
 * - 自动在容器上标记 `data-nbdev-no-select`，避免在选卡内点击组件误触外层选项；
 * - 提供右上角轻量悬浮工具胶囊（多场景快切、重载、全屏舞台、`在 Lab 打开 ↗`），无灰底槽、无左边框、无中文斜体；
 * - 跟随宿主亮暗切换向 `data-cw="auto"` 子帧发 `nb-lab:set-state`，响应 `nb-lab:resize` 平滑托底防浮层裁切；
 * - 响应 `nbdev:annotate-mode` 同步切换 `.nbdev-lab-annotate-shield` 透明捕获护罩，使框选标注与真机交互零冲突；
 * - 精准识别远程 SSH 未转发端口、`mem_low`、`missing_checkout` 与 `failed` 状态并展示可操作提示卡。
 */

const MAX_CONCURRENT_INIT = 2;
const DEFAULT_TIGHT_MIN_HEIGHT = 220;
const DEFAULT_FILL_MIN_HEIGHT = 520;
const MAX_EMBED_HEIGHT = 2400;
const LAB_STYLE_ATTR = "data-nbdev-lab-style";

type LabProbeNode = {
    componentName: string;
    hostComponentName?: string;
    selector: string;
    tag: string;
    text?: string;
    rect: {left: number; top: number; width: number; height: number};
};

type LabChildEvent =
    | {
        type: "nb-lab:ready";
        embedId: string;
        component: string;
        scene: string;
        scenes: Array<{id: string; label: string}>;
        displayMode: "tight" | "fill";
        height: number;
    }
    | {
        type: "nb-lab:resize";
        embedId: string;
        contentHeight: number;
        hasOpenOverlay: boolean;
        requiredHeight: number;
    }
    | {
        type: "nb-lab:error";
        embedId: string;
        kind: string;
        message: string;
    }
    | {
        type: "nb-lab:escape";
        embedId: string;
    }
    | {
        type: "nb-lab:probe-result";
        embedId: string;
        node: LabProbeNode | null;
    };

export type LabResolvedSubTarget = {
    rect: {left: number; top: number; width: number; height: number};
    excerpt: string;
    tag: string;
};

export type LabEmbedControllerOptions = {
    postToHost: (message: PageMessage) => void;
    getTheme: () => "light" | "dark";
    isInFrame: () => boolean;
    getDevUrls: () => string[];
    onProbeChange?: (el: HTMLElement) => void;
};

export type LabEmbedController = {
    scanAndMount: () => void;
    embedLab: (targetEl: HTMLElement, options: LabEmbedOptions) => LabEmbedHandle;
    handleLabStatus: (message: LabStatusMessage) => void;
    setTheme: (theme: "light" | "dark") => void;
    setAnnotateMode: (active: boolean) => void;
    probeAt: (el: Element | null, clientX: number, clientY: number) => void;
    resolveSubTarget: (el: Element) => LabResolvedSubTarget | null;
    clearProbes: () => void;
};

type InstanceConfig = {
    component: string;
    scene: string;
    checkout: string | null;
    vp: string;
    theme: string;
    cw: string;
    backdrop: string;
    fixedHeight: string | null;
    explicitMinHeight: number | null;
    controls: "auto" | "none";
};

type LabInstance = {
    embedId: string;
    requestId: string;
    el: HTMLElement;
    config: InstanceConfig;
    stageWrap: HTMLElement;
    bodyWrap: HTMLElement;
    controlsBar: HTMLElement | null;
    sceneSelect: HTMLSelectElement | null;
    openLink: HTMLAnchorElement | null;
    shield: HTMLElement;
    iframe: HTMLIFrameElement | null;
    baseUrl: string | null;
    checkoutKey: string;
    currentScene: string;
    scenes: Array<{id: string; label: string}>;
    displayMode: "tight" | "fill";
    initialized: boolean;
    ready: boolean;
    queued: boolean;
    initializing: boolean;
    destroyed: boolean;
    probeToken: number;
    probeActive: boolean;
    lastProbe: LabProbeNode | null;
    pendingProbe: {x: number; y: number} | null;
    probeFrame: number | null;
};

const LAB_STYLE = `
.nbdev-lab-host {
    position: relative;
    display: block;
    width: 100%;
    box-sizing: border-box;
    border-radius: 10px;
    border: 1px solid var(--divider, rgba(120, 114, 102, 0.22));
    background: var(--bg-panel, #faf9f6);
    overflow: hidden;
    font-family: -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif;
}
:root[data-nb-appearance="dark"] .nbdev-lab-host {
    color-scheme: dark;
    border-color: var(--divider, rgba(255, 255, 255, 0.12));
    background: var(--bg-panel, #222326);
}
.nbdev-lab-stage-wrap {
    position: relative;
    width: 100%;
    min-height: 220px;
}
.nbdev-lab-body {
    width: 100%;
}
.nbdev-lab-iframe {
    display: block;
    width: 100%;
    border: 0;
    background: transparent;
    transition: height 140ms ease;
}
@media (prefers-reduced-motion: reduce) {
    .nbdev-lab-iframe { transition: none; }
}
.nbdev-lab-controls {
    position: absolute;
    top: 8px;
    right: 8px;
    z-index: 12;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: calc(100% - 16px);
    padding: 3px 6px;
    border-radius: 999px;
    border: 1px solid rgba(120, 114, 102, 0.24);
    background: rgba(255, 255, 255, 0.86);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    color: #2b2924;
    font-size: 11.5px;
    line-height: 1.4;
    opacity: 0.72;
    transition: opacity 120ms ease;
}
.nbdev-lab-host:hover .nbdev-lab-controls,
.nbdev-lab-controls:focus-within {
    opacity: 1;
}
:root[data-nb-appearance="dark"] .nbdev-lab-controls {
    border-color: rgba(255, 255, 255, 0.16);
    background: rgba(34, 35, 38, 0.86);
    color: #eceae4;
}
.nbdev-lab-ctrl-select {
    max-width: 160px;
    height: 22px;
    padding: 0 6px;
    border-radius: 999px;
    border: 1px solid rgba(120, 114, 102, 0.25);
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
}
.nbdev-lab-ctrl-btn,
.nbdev-lab-ctrl-link {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 22px;
    padding: 0 7px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: inherit;
    font: inherit;
    text-decoration: none;
    cursor: pointer;
    white-space: nowrap;
}
.nbdev-lab-ctrl-btn:hover,
.nbdev-lab-ctrl-link:hover {
    background: rgba(120, 114, 102, 0.14);
}
:root[data-nb-appearance="dark"] .nbdev-lab-ctrl-btn:hover,
:root[data-nb-appearance="dark"] .nbdev-lab-ctrl-link:hover {
    background: rgba(255, 255, 255, 0.12);
}
.nbdev-lab-annotate-shield {
    position: absolute;
    inset: 0;
    z-index: 15;
    pointer-events: none;
    background: transparent;
}
.nbdev-lab-annotate-shield[data-active="true"] {
    pointer-events: auto;
    cursor: crosshair;
}
.nbdev-lab-status-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 8px;
    min-height: 200px;
    padding: 20px 22px;
    color: var(--text-main, #1d1b17);
    font-size: 13px;
    line-height: 1.55;
}
:root[data-nb-appearance="dark"] .nbdev-lab-status-card {
    color: var(--text-main, #eceae4);
}
.nbdev-lab-status-title {
    margin: 0;
    font-size: 13.5px;
    font-weight: 600;
}
.nbdev-lab-status-desc {
    margin: 0;
    color: var(--text-secondary, #5c574e);
    font-size: 12.5px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}
:root[data-nb-appearance="dark"] .nbdev-lab-status-desc {
    color: var(--text-secondary, #a29d93);
}
.nbdev-lab-status-code {
    margin: 0;
    padding: 6px 10px;
    border-radius: 6px;
    background: rgba(120, 114, 102, 0.1);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    user-select: all;
}
.nbdev-lab-status-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 2px;
}
.nbdev-lab-action-btn {
    height: 28px;
    padding: 0 12px;
    border-radius: 6px;
    border: 1px solid rgba(120, 114, 102, 0.32);
    background: transparent;
    color: inherit;
    font-family: inherit;
    font-size: 12.5px;
    font-weight: 500;
    line-height: 1;
    cursor: pointer;
}
.nbdev-lab-action-btn:hover {
    background: rgba(120, 114, 102, 0.12);
}
.nbdev-lab-action-btn--primary {
    border-color: transparent;
    background: var(--accent-main, #1d5fd1);
    color: #fff;
}
.nbdev-lab-action-btn--primary:hover {
    filter: brightness(1.08);
}
.nbdev-lab-skeleton {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 200px;
    padding: 24px;
    color: var(--text-muted, #6f6a60);
    font-size: 12.5px;
}
:root[data-nb-appearance="dark"] .nbdev-lab-skeleton {
    color: var(--text-muted, #9a958b);
}
.nbdev-lab-pulse {
    width: 28px;
    height: 28px;
    border-radius: 999px;
    border: 2px solid rgba(120, 114, 102, 0.22);
    border-top-color: var(--accent-main, #1d5fd1);
    animation: nbdev-lab-spin 0.9s linear infinite;
}
@keyframes nbdev-lab-spin {
    to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
    .nbdev-lab-pulse { animation: none; }
}
`;

function injectLabStyle(): void {
    if (document.querySelector(`style[${LAB_STYLE_ATTR}]`)) return;
    const style = document.createElement("style");
    style.setAttribute(LAB_STYLE_ATTR, "true");
    style.textContent = LAB_STYLE;
    (document.head ?? document.documentElement).append(style);
}

function parsePositiveInt(raw: string | number | null | undefined): number | null {
    if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null;
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!/^\d+$/u.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function normalizeFixedHeight(raw: string | number | null | undefined): string | null {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? `${Math.round(raw)}px` : null;
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed.toLowerCase() === "auto") return null;
    if (/^\d+(?:\.\d+)?$/u.test(trimmed)) return `${trimmed}px`;
    return trimmed;
}

function readConfigFromElement(el: HTMLElement): InstanceConfig {
    const component = (el.getAttribute("data-nbdev-lab") ?? "").trim();
    const scene = (el.getAttribute("data-scene") ?? "").trim();
    const rawCheckout = el.getAttribute("data-checkout")?.trim() ?? "";
    const vp = (el.getAttribute("data-vp") ?? "free").trim() || "free";
    const theme = (el.getAttribute("data-theme") ?? "nbook").trim() || "nbook";
    const cw = (el.getAttribute("data-cw") ?? "auto").trim() || "auto";
    const backdrop = (el.getAttribute("data-backdrop") ?? "panel").trim() || "panel";
    const fixedHeight = normalizeFixedHeight(el.getAttribute("data-height"));
    const explicitMinHeight = parsePositiveInt(el.getAttribute("data-min-height"));
    const controls = el.getAttribute("data-controls")?.trim() === "none" ? "none" : "auto";
    return {
        component,
        scene,
        checkout: rawCheckout === "" ? null : rawCheckout,
        vp,
        theme,
        cw,
        backdrop,
        fixedHeight,
        explicitMinHeight,
        controls,
    };
}

function configFromOptions(options: LabEmbedOptions): InstanceConfig {
    return {
        component: options.component.trim(),
        scene: (options.scene ?? "").trim(),
        checkout: options.checkout && options.checkout.trim() !== "" ? options.checkout.trim() : null,
        vp: (options.vp ?? "free").trim() || "free",
        theme: (options.theme ?? "nbook").trim() || "nbook",
        cw: (options.cw ?? "auto").trim() || "auto",
        backdrop: (options.backdrop ?? "panel").trim() || "panel",
        fixedHeight: normalizeFixedHeight(options.height),
        explicitMinHeight: parsePositiveInt(options.minHeight),
        controls: options.controls === "none" ? "none" : "auto",
    };
}

function isLoopbackHttpUrl(raw: string): boolean {
    try {
        const u = new URL(raw);
        return u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost");
    } catch {
        return false;
    }
}

export function createLabEmbedController(controllerOptions: LabEmbedControllerOptions): LabEmbedController {
    let seq = 0;
    const scopeId = Math.random().toString(36).slice(2, 8);
    let annotateMode = false;
    const instances = new Map<string, LabInstance>();
    const byRequestId = new Map<string, LabInstance>();
    const byElement = new WeakMap<HTMLElement, LabInstance>();

    // 懒挂载并发队列：首个 iframe 先单独完成 Vite 冷启动预热，之后再并发 2 路。
    const initQueue: LabInstance[] = [];
    let activeInits = 0;
    let warmedUp = false;
    let observer: IntersectionObserver | null = null;

    function effectiveCw(config: InstanceConfig): string {
        return config.cw === "auto" ? controllerOptions.getTheme() : config.cw;
    }

    function minHeightFor(instance: LabInstance): number {
        if (instance.config.explicitMinHeight !== null) return instance.config.explicitMinHeight;
        return instance.displayMode === "fill" ? DEFAULT_FILL_MIN_HEIGHT : DEFAULT_TIGHT_MIN_HEIGHT;
    }

    function buildLabUrl(instance: LabInstance, embed: boolean): string {
        const base = (instance.baseUrl ?? "").replace(/\/+$/u, "");
        const params = new URLSearchParams();
        if (embed) params.set("embed", "1");
        params.set("c", instance.config.component);
        const scene = instance.currentScene || instance.config.scene;
        if (scene) params.set("s", scene);
        if (instance.config.vp && instance.config.vp !== "free") params.set("vp", instance.config.vp);
        if (instance.config.theme) params.set("theme", instance.config.theme);
        params.set("cw", effectiveCw(instance.config));
        if (embed) {
            if (instance.config.backdrop) params.set("bg", instance.config.backdrop);
            params.set("embedId", instance.embedId);
        }
        return `${base}/lab?${params.toString()}`;
    }

    function releaseInitSlot(instance: LabInstance): void {
        if (!instance.initializing) return;
        instance.initializing = false;
        activeInits = Math.max(0, activeInits - 1);
        drainQueue();
    }

    function drainQueue(): void {
        const limit = warmedUp ? MAX_CONCURRENT_INIT : 1;
        while (activeInits < limit && initQueue.length > 0) {
            const next = initQueue.shift()!;
            next.queued = false;
            if (next.destroyed || next.initialized) continue;
            startInstance(next);
        }
    }

    function enqueueInit(instance: LabInstance): void {
        if (instance.destroyed || instance.initialized || instance.queued) return;
        instance.queued = true;
        initQueue.push(instance);
        drainQueue();
    }

    function renderSkeleton(instance: LabInstance, text: string): void {
        const wrap = document.createElement("div");
        wrap.className = "nbdev-lab-skeleton";
        wrap.setAttribute("role", "status");
        const pulse = document.createElement("div");
        pulse.className = "nbdev-lab-pulse";
        pulse.setAttribute("aria-hidden", "true");
        const label = document.createElement("span");
        label.textContent = text;
        wrap.append(pulse, label);
        instance.bodyWrap.replaceChildren(wrap);
    }

    function renderStatusCard(
        instance: LabInstance,
        title: string,
        description: string,
        opts: {codeText?: string; actions?: Array<{label: string; primary?: boolean; onClick: () => void}>} = {},
    ): void {
        const card = document.createElement("div");
        card.className = "nbdev-lab-status-card";
        card.setAttribute("role", "status");
        const heading = document.createElement("p");
        heading.className = "nbdev-lab-status-title";
        heading.textContent = title;
        const desc = document.createElement("p");
        desc.className = "nbdev-lab-status-desc";
        desc.textContent = description;
        card.append(heading, desc);
        if (opts.codeText) {
            const code = document.createElement("code");
            code.className = "nbdev-lab-status-code";
            code.textContent = opts.codeText;
            card.append(code);
        }
        if (opts.actions && opts.actions.length > 0) {
            const row = document.createElement("div");
            row.className = "nbdev-lab-status-actions";
            for (const act of opts.actions) {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = act.primary ? "nbdev-lab-action-btn nbdev-lab-action-btn--primary" : "nbdev-lab-action-btn";
                btn.textContent = act.label;
                btn.addEventListener("click", act.onClick);
                row.append(btn);
            }
            card.append(row);
        }
        instance.bodyWrap.replaceChildren(card);
    }

    function requestEnsure(instance: LabInstance, opts: {forceLowMem?: boolean; retry?: boolean} = {}): void {
        if (instance.destroyed) return;
        const label = instance.config.checkout ? `「${instance.config.checkout}」` : "当前分支";
        renderSkeleton(instance, `正在唤醒 ${label} 真机画布…`);
        if (!controllerOptions.isInFrame()) {
            const fallbackBase = controllerOptions.getDevUrls()[0] ?? null;
            if (fallbackBase && isLoopbackHttpUrl(fallbackBase)) {
                mountIframe(instance, fallbackBase, instance.config.checkout ?? "main");
            } else {
                renderStatusCard(instance, "未连接到 nbdev 面板", "单独打开评审板时无法自动唤醒开发服务，请在 nbdev 面板内查看。");
                releaseInitSlot(instance);
            }
            return;
        }
        controllerOptions.postToHost({
            type: "nbdev:lab-ensure",
            requestId: instance.requestId,
            checkout: instance.config.checkout,
            ...(opts.forceLowMem ? {forceLowMem: true} : {}),
            ...(opts.retry ? {retry: true} : {}),
        });
    }

    function startInstance(instance: LabInstance): void {
        instance.initialized = true;
        instance.initializing = true;
        activeInits += 1;
        requestEnsure(instance);
    }

    function updateSceneControls(instance: LabInstance): void {
        if (!instance.controlsBar) return;
        if (instance.openLink && instance.baseUrl) {
            instance.openLink.href = buildLabUrl(instance, false);
            instance.openLink.hidden = false;
        }
        if (instance.sceneSelect) {
            if (instance.scenes.length > 1) {
                instance.sceneSelect.replaceChildren();
                for (const item of instance.scenes) {
                    const opt = document.createElement("option");
                    opt.value = item.id;
                    opt.textContent = item.label || item.id;
                    if (item.id === instance.currentScene) opt.selected = true;
                    instance.sceneSelect.append(opt);
                }
                instance.sceneSelect.hidden = false;
            } else {
                instance.sceneSelect.hidden = true;
            }
        }
    }

    function mountIframe(instance: LabInstance, baseUrl: string, checkoutKey: string): void {
        if (instance.destroyed) return;
        instance.baseUrl = baseUrl;
        instance.checkoutKey = checkoutKey;
        const src = buildLabUrl(instance, true);
        if (instance.iframe && instance.iframe.isConnected && instance.iframe.src === src) {
            updateSceneControls(instance);
            return;
        }
        instance.ready = false;
        clearInstanceProbe(instance);
        const iframe = document.createElement("iframe");
        iframe.className = "nbdev-lab-iframe";
        iframe.src = src;
        iframe.title = `${instance.config.component}${instance.currentScene ? ` (${instance.currentScene})` : ""} 真机画布`;
        iframe.setAttribute("referrerpolicy", "no-referrer");
        iframe.style.height = instance.config.fixedHeight ?? `${minHeightFor(instance)}px`;
        instance.iframe = iframe;
        instance.bodyWrap.replaceChildren(iframe);
        updateSceneControls(instance);

        // 后台异步探测端口连通性：若服务端已报 ready，但浏览器本机无法连上（常见于 SSH 远程访问未转发该端口），提示完整转发命令。
        const token = ++instance.probeToken;
        if (typeof window.fetch === "function") {
            const probeUrl = `${baseUrl.replace(/\/+$/u, "")}/`;
            void window.fetch(probeUrl, {mode: "no-cors", cache: "no-store"}).catch(() => {
                if (instance.destroyed || token !== instance.probeToken || instance.ready) return;
                let port = "4217";
                try {
                    port = new URL(baseUrl).port || "4217";
                } catch {
                    // ignore
                }
                const cmd = `ssh -L ${port}:127.0.0.1:${port} <远程主机>`;
                renderStatusCard(
                    instance,
                    `本机无法连接开发服务端口 :${port}`,
                    "服务端报告开发服务已就绪，但当前浏览器无法直连该回环端口。若你正通过 SSH 远程访问面板，请补充端口转发后重试：",
                    {
                        codeText: cmd,
                        actions: [{
                            label: "重新连接",
                            primary: true,
                            onClick: () => mountIframe(instance, baseUrl, checkoutKey),
                        }],
                    },
                );
                releaseInitSlot(instance);
            });
        }
    }

    function buildControlsBar(instance: LabInstance): HTMLElement {
        const bar = document.createElement("div");
        bar.className = "nbdev-lab-controls";
        bar.setAttribute("data-nbdev-lab-controls", "true");
        bar.setAttribute("data-nbdev-skip", "");

        const sceneSelect = document.createElement("select");
        sceneSelect.className = "nbdev-lab-ctrl-select";
        sceneSelect.setAttribute("aria-label", "切换 Lab 场景");
        sceneSelect.hidden = true;
        sceneSelect.addEventListener("change", () => {
            const nextScene = sceneSelect.value;
            instance.currentScene = nextScene;
            clearInstanceProbe(instance);
            instance.el.setAttribute("data-scene", nextScene);
            instance.iframe?.contentWindow?.postMessage({
                type: "nb-lab:set-state",
                embedId: instance.embedId,
                scene: nextScene,
            }, "*");
            updateSceneControls(instance);
        });
        instance.sceneSelect = sceneSelect;

        const reloadBtn = document.createElement("button");
        reloadBtn.type = "button";
        reloadBtn.className = "nbdev-lab-ctrl-btn";
        reloadBtn.textContent = "重载";
        reloadBtn.title = "重载组件场景";
        reloadBtn.addEventListener("click", () => {
            clearInstanceProbe(instance);
            if (instance.iframe?.contentWindow && instance.ready) {
                instance.iframe.contentWindow.postMessage({
                    type: "nb-lab:reload",
                    embedId: instance.embedId,
                }, "*");
            } else {
                requestEnsure(instance, {retry: true});
            }
        });

        const fullscreenBtn = document.createElement("button");
        fullscreenBtn.type = "button";
        fullscreenBtn.className = "nbdev-lab-ctrl-btn";
        fullscreenBtn.textContent = "全屏";
        fullscreenBtn.title = "在全屏舞台中交互体验";
        fullscreenBtn.addEventListener("click", () => {
            if (!instance.baseUrl) return;
            controllerOptions.postToHost({
                type: "nbdev:lab-fullscreen",
                url: buildLabUrl(instance, true),
                title: `${instance.config.component}${instance.currentScene ? ` · ${instance.currentScene}` : ""}`,
                openExternalUrl: buildLabUrl(instance, false),
                followTheme: instance.config.cw === "auto",
            });
        });

        const openLink = document.createElement("a");
        openLink.className = "nbdev-lab-ctrl-link";
        openLink.target = "_blank";
        openLink.rel = "noopener noreferrer";
        openLink.textContent = "在 Lab 打开 ↗";
        openLink.hidden = true;
        instance.openLink = openLink;

        bar.append(sceneSelect, reloadBtn, fullscreenBtn, openLink);
        return bar;
    }

    function createInstance(el: HTMLElement, config: InstanceConfig): LabInstance {
        injectLabStyle();
        const existing = byElement.get(el);
        if (existing && !existing.destroyed) return existing;

        seq += 1;
        const embedId = `lab-emb-${scopeId}-${seq}`;
        const requestId = `lab-req-${scopeId}-${seq}`;

        el.setAttribute("data-nbdev-lab-mounted", "true");
        el.setAttribute("data-nbdev-no-select", "");
        if (!el.getAttribute("data-nbdev-lab")) el.setAttribute("data-nbdev-lab", config.component);
        if (config.scene && !el.getAttribute("data-scene")) el.setAttribute("data-scene", config.scene);
        el.classList.add("nbdev-lab-host");

        const stageWrap = document.createElement("div");
        stageWrap.className = "nbdev-lab-stage-wrap";
        stageWrap.style.minHeight = config.fixedHeight ?? `${config.explicitMinHeight ?? DEFAULT_TIGHT_MIN_HEIGHT}px`;

        const bodyWrap = document.createElement("div");
        bodyWrap.className = "nbdev-lab-body";

        const shield = document.createElement("div");
        shield.className = "nbdev-lab-annotate-shield";
        shield.setAttribute("data-nbdev-lab-shield", "true");
        shield.setAttribute("data-active", annotateMode ? "true" : "false");

        const instance: LabInstance = {
            embedId,
            requestId,
            el,
            config,
            stageWrap,
            bodyWrap,
            controlsBar: null,
            sceneSelect: null,
            openLink: null,
            shield,
            iframe: null,
            baseUrl: null,
            checkoutKey: config.checkout ?? "",
            currentScene: config.scene,
            scenes: [],
            displayMode: "tight",
            initialized: false,
            ready: false,
            queued: false,
            initializing: false,
            destroyed: false,
            probeToken: 0,
            probeActive: false,
            lastProbe: null,
            pendingProbe: null,
            probeFrame: null,
        };

        stageWrap.append(bodyWrap);
        if (config.controls !== "none") {
            instance.controlsBar = buildControlsBar(instance);
            stageWrap.append(instance.controlsBar);
        }
        stageWrap.append(shield);
        el.replaceChildren(stageWrap);

        renderSkeleton(instance, `等待载入 ${config.component}…`);
        instances.set(embedId, instance);
        byRequestId.set(requestId, instance);
        byElement.set(el, instance);
        return instance;
    }

    function ensureObserver(): IntersectionObserver | null {
        if (observer !== null) return observer;
        if (typeof IntersectionObserver !== "function") return null;
        observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                const inst = byElement.get(entry.target as HTMLElement);
                if (inst) {
                    observer?.unobserve(entry.target);
                    enqueueInit(inst);
                }
            }
        }, {rootMargin: "600px 0px"});
        return observer;
    }

    function observeOrInit(instance: LabInstance): void {
        const io = ensureObserver();
        if (io) {
            io.observe(instance.el);
        } else {
            enqueueInit(instance);
        }
    }

    function handleChildMessage(event: MessageEvent): void {
        const data = event.data as LabChildEvent | null;
        if (typeof data !== "object" || data === null || typeof data.type !== "string" || !data.type.startsWith("nb-lab:")) return;
        const embedId = typeof data.embedId === "string" ? data.embedId : "";
        const instance = instances.get(embedId);
        if (!instance || instance.destroyed) return;
        if (!instance.iframe || event.source !== instance.iframe.contentWindow) return;

        if (data.type === "nb-lab:ready") {
            instance.ready = true;
            instance.currentScene = data.scene;
            instance.scenes = Array.isArray(data.scenes) ? data.scenes : [];
            instance.displayMode = data.displayMode === "fill" ? "fill" : "tight";
            if (data.scene) instance.el.setAttribute("data-scene", data.scene);
            if (!instance.config.fixedHeight && instance.iframe) {
                const nextH = Math.min(MAX_EMBED_HEIGHT, Math.max(minHeightFor(instance), Math.ceil(Number(data.height) || 0)));
                instance.iframe.style.height = `${nextH}px`;
                instance.stageWrap.style.minHeight = `${minHeightFor(instance)}px`;
            }
            updateSceneControls(instance);
            warmedUp = true;
            releaseInitSlot(instance);
            return;
        }

        if (data.type === "nb-lab:resize") {
            if (!instance.config.fixedHeight && instance.iframe) {
                const required = Math.ceil(Number(data.requiredHeight) || Number(data.contentHeight) || 0);
                const nextH = Math.min(MAX_EMBED_HEIGHT, Math.max(minHeightFor(instance), required));
                instance.iframe.style.height = `${nextH}px`;
            }
            return;
        }

        if (data.type === "nb-lab:error") {
            clearInstanceProbe(instance);
            warmedUp = true;
            releaseInitSlot(instance);
            return;
        }

        if (data.type === "nb-lab:probe-result") {
            // 退出标注、已清空探针（拖拽/移出/切场景/重载）后到达的迟到回包一律丢弃，防异步竞态回填。
            if (!annotateMode || !instance.probeActive) return;
            const raw = data.node as Partial<Record<keyof LabProbeNode, unknown>> | null;
            const rect = raw !== null && typeof raw === "object" ? (raw.rect as Partial<LabProbeNode["rect"]> | null | undefined) : null;
            if (
                raw !== null &&
                typeof raw === "object" &&
                rect !== null &&
                typeof rect === "object" &&
                typeof rect.left === "number" &&
                typeof rect.top === "number" &&
                typeof rect.width === "number" &&
                typeof rect.height === "number" &&
                Number.isFinite(rect.left) &&
                Number.isFinite(rect.top) &&
                Number.isFinite(rect.width) &&
                Number.isFinite(rect.height) &&
                rect.width > 0 &&
                rect.height > 0
            ) {
                instance.lastProbe = {
                    componentName: typeof raw.componentName === "string" ? raw.componentName : "",
                    ...(typeof raw.hostComponentName === "string" ? {hostComponentName: raw.hostComponentName} : {}),
                    selector: typeof raw.selector === "string" ? raw.selector : "",
                    tag: typeof raw.tag === "string" ? raw.tag : "",
                    ...(typeof raw.text === "string" ? {text: raw.text} : {}),
                    rect: {
                        left: rect.left,
                        top: rect.top,
                        width: rect.width,
                        height: rect.height,
                    },
                };
            } else {
                instance.lastProbe = null;
            }
            controllerOptions.onProbeChange?.(instance.el);
        }
    }

    window.addEventListener("message", handleChildMessage);

    function handleLabStatus(message: LabStatusMessage): void {
        const instance = byRequestId.get(message.requestId);
        if (!instance || instance.destroyed) return;

        if (message.status === "ready" && message.baseUrl && isLoopbackHttpUrl(message.baseUrl)) {
            mountIframe(instance, message.baseUrl, message.checkoutKey);
            return;
        }

        if (message.status === "starting") {
            const label = message.checkoutKey || instance.config.checkout || "当前分支";
            renderSkeleton(instance, `正在唤醒「${label}」真机画布…`);
            return;
        }

        if (message.status === "mem_low") {
            const gib = typeof message.availableMiB === "number" ? (message.availableMiB / 1024).toFixed(1) : "偏低";
            renderStatusCard(
                instance,
                "宿主机可用内存偏低，已暂缓自动拉起",
                message.message ?? `当前剩余可用内存约 ${gib} GiB。可先关闭占用较高的后台任务，或手动强制启动。`,
                {
                    actions: [{
                        label: "仍要启动",
                        primary: true,
                        onClick: () => requestEnsure(instance, {forceLowMem: true}),
                    }],
                },
            );
            releaseInitSlot(instance);
            return;
        }

        if (message.status === "missing_checkout") {
            renderStatusCard(
                instance,
                `找不到分支工作区「${message.checkoutKey || instance.config.checkout || ""}」`,
                message.message ?? "该开发分支可能已合入并清理，无法唤醒对应的 Lab 服务。",
            );
            releaseInitSlot(instance);
            return;
        }

        renderStatusCard(
            instance,
            `无法唤醒「${message.checkoutKey || instance.config.checkout || "开发服务"}」`,
            message.message ?? "开发服务启动失败，请查看面板日志。",
            {
                actions: [{
                    label: "重试",
                    primary: true,
                    onClick: () => requestEnsure(instance, {retry: true}),
                }],
            },
        );
        releaseInitSlot(instance);
    }

    function setTheme(theme: "light" | "dark"): void {
        for (const instance of instances.values()) {
            if (instance.destroyed || instance.config.cw !== "auto") continue;
            instance.iframe?.contentWindow?.postMessage({
                type: "nb-lab:set-state",
                embedId: instance.embedId,
                cw: theme,
            }, "*");
            updateSceneControls(instance);
        }
    }

    function clearInstanceProbe(instance: LabInstance): void {
        instance.probeActive = false;
        instance.pendingProbe = null;
        if (instance.probeFrame !== null && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(instance.probeFrame);
            instance.probeFrame = null;
        }
        instance.lastProbe = null;
    }

    function clearProbes(): void {
        for (const instance of instances.values()) {
            clearInstanceProbe(instance);
        }
    }

    function formatProbeExcerpt(instance: LabInstance, node: LabProbeNode): string {
        const comp = instance.config.component;
        const scene = instance.currentScene || instance.config.scene;
        const head = scene ? `Lab: ${comp}#${scene}` : `Lab: ${comp}`;
        const label = node.componentName || node.hostComponentName || node.tag || "element";
        const cleanText = (typeof node.text === "string" ? node.text : "").replace(/\s+/gu, " ").trim();
        const textPart = cleanText !== ""
            ? ` ("${cleanText.length > 20 ? `${cleanText.slice(0, 20)}…` : cleanText}")`
            : "";
        return `${head} › ${label}${textPart}`.slice(0, 80);
    }

    function probeAt(el: Element | null, clientX: number, clientY: number): void {
        const hostEl = el instanceof HTMLElement
            ? (el.hasAttribute("data-nbdev-lab") ? el : el.closest<HTMLElement>("[data-nbdev-lab]"))
            : null;
        const targetInstance = hostEl ? byElement.get(hostEl) ?? null : null;
        for (const instance of instances.values()) {
            if (instance !== targetInstance && (instance.probeActive || instance.lastProbe !== null)) {
                clearInstanceProbe(instance);
            }
        }
        if (!annotateMode || !targetInstance || targetInstance.destroyed || !targetInstance.ready || !targetInstance.iframe?.contentWindow) {
            return;
        }
        const iframeRect = targetInstance.iframe.getBoundingClientRect();
        const x = clientX - iframeRect.left;
        const y = clientY - iframeRect.top;
        if (x < 0 || y < 0 || x > iframeRect.width || y > iframeRect.height) {
            clearInstanceProbe(targetInstance);
            return;
        }
        targetInstance.probeActive = true;
        targetInstance.pendingProbe = {x, y};
        const flush = () => {
            targetInstance.probeFrame = null;
            const coords = targetInstance.pendingProbe;
            targetInstance.pendingProbe = null;
            if (!coords || !annotateMode || !targetInstance.probeActive || targetInstance.destroyed || !targetInstance.ready || !targetInstance.iframe?.contentWindow) return;
            targetInstance.iframe.contentWindow.postMessage({
                type: "nb-lab:probe",
                embedId: targetInstance.embedId,
                x: coords.x,
                y: coords.y,
            }, "*");
        };
        if (targetInstance.probeFrame !== null) return;
        if (typeof requestAnimationFrame === "function") {
            targetInstance.probeFrame = requestAnimationFrame(flush);
        } else {
            flush();
        }
    }

    function resolveSubTarget(el: Element): LabResolvedSubTarget | null {
        const hostEl = el instanceof HTMLElement
            ? (el.hasAttribute("data-nbdev-lab") ? el : el.closest<HTMLElement>("[data-nbdev-lab]"))
            : null;
        if (!hostEl) return null;
        const instance = byElement.get(hostEl);
        if (!instance || instance.destroyed || !instance.ready || !instance.iframe || !instance.probeActive || !instance.lastProbe) return null;
        const iframeRect = instance.iframe.getBoundingClientRect();
        if (iframeRect.width <= 0 || iframeRect.height <= 0) return null;
        const {rect} = instance.lastProbe;
        const left = Math.max(iframeRect.left, iframeRect.left + rect.left);
        const top = Math.max(iframeRect.top, iframeRect.top + rect.top);
        const right = Math.min(iframeRect.right, iframeRect.left + rect.left + rect.width);
        const bottom = Math.min(iframeRect.bottom, iframeRect.top + rect.top + rect.height);
        // 越界矩形（与 iframe 视口无交集或可见区过小）直接回退整画布标注，杜绝 iframe 外 4×4 幽灵框。
        if (right <= left || bottom <= top || right - left < 2 || bottom - top < 2) {
            return null;
        }
        const width = Math.min(iframeRect.right - left, Math.max(4, right - left));
        const height = Math.min(iframeRect.bottom - top, Math.max(4, bottom - top));
        return {
            rect: {left, top, width, height},
            excerpt: formatProbeExcerpt(instance, instance.lastProbe),
            tag: instance.lastProbe.tag || "div",
        };
    }

    function setAnnotateMode(active: boolean): void {
        annotateMode = active;
        for (const instance of instances.values()) {
            if (instance.destroyed) continue;
            instance.shield.setAttribute("data-active", active ? "true" : "false");
            if (!active) clearInstanceProbe(instance);
        }
    }

    function embedLab(targetEl: HTMLElement, options: LabEmbedOptions): LabEmbedHandle {
        const config = configFromOptions(options);
        const instance = createInstance(targetEl, config);
        enqueueInit(instance);
        return {
            reload() {
                if (instance.destroyed) return;
                clearInstanceProbe(instance);
                if (instance.iframe?.contentWindow && instance.ready) {
                    instance.iframe.contentWindow.postMessage({type: "nb-lab:reload", embedId: instance.embedId}, "*");
                } else {
                    requestEnsure(instance, {retry: true});
                }
            },
            destroy() {
                if (instance.destroyed) return;
                instance.destroyed = true;
                clearInstanceProbe(instance);
                observer?.unobserve(instance.el);
                releaseInitSlot(instance);
                instances.delete(instance.embedId);
                byRequestId.delete(instance.requestId);
                byElement.delete(instance.el);
                instance.el.replaceChildren();
            },
        };
    }

    function scanAndMount(): void {
        const nodes = document.querySelectorAll<HTMLElement>("[data-nbdev-lab]");
        for (const node of nodes) {
            if (node.getAttribute("data-nbdev-lab-mounted") === "true") continue;
            const config = readConfigFromElement(node);
            if (!config.component) continue;
            const instance = createInstance(node, config);
            observeOrInit(instance);
        }
    }

    return {
        scanAndMount,
        embedLab,
        handleLabStatus,
        setTheme,
        setAnnotateMode,
        probeAt,
        resolveSubTarget,
        clearProbes,
    };
}
