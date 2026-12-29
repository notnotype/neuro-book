import type {AnswerAnnotation} from "../../core/annotations.js";
import {ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES} from "../../core/attachments.js";
import {BUILTIN_OTHER_LABEL, BUILTIN_OTHER_VALUE} from "../../core/questions.js";
import {hasLeadingQuestionNumber} from "../host/answers.js";
import {createAgentMarksController} from "./agent-marks.js";
import {createAnnotateOverlay} from "./annotate.js";
import {mountDeclarativeCrops} from "./crop.js";
import {createLabEmbedController} from "./lab-embed.js";
import {createLightboxTrigger} from "./lightbox-trigger.js";
import {createPageLayers} from "./page-layers.js";
import type {BridgeContext, BridgeQuestion, DraftStateSnapshot, EmbedOptions, NbdevSdk, PageMessage, ShellMessage} from "./protocol.js";
import {
    REF_CHIP_CORE_CSS,
    REF_CHIP_SHADOW_DARK_CSS,
    buildRibbonDescFragment,
    createRefHighlightController,
    injectEmbedHighlightScaffold,
    installSubpageHighlightReceiver,
    isCanvasHostVisible,
    matchesCanvasHostScope,
    type CanvasHighlightDispatchSummary,
    type CanvasHighlightRequest,
} from "./ref-highlight.js";

/**
 * 评审板页面里的桥接与 `window.nbdev` 富交互 SDK（t23、t25、t27）：
 * 产物来源给每个 HTML 回应注入这段打包后的脚本（`src/server/artifact-bridge.ts`），承担：
 * 1. 默认在每个 `[data-nbdev-question]` 末尾放一块 Shadow DOM 答题控件（`data-nbdev-ui="custom"` 时跳过）；
 * 2. 暴露 `window.nbdev` SDK（`draft`、`context`、`stage`、`embed`）并自动挂载 `[data-nbdev-embed]` 同产物原型；
 * 3. 页内统一标注覆盖层（`annotate.ts`），并将标注模式与标注数据透传进内嵌子页。
 *
 * 页面里填的与标注都只发给外壳当草稿，提交仍在外壳的侧栏里按。
 */
(() => {
    const MARKER = "__nbdevAnswerBridge";
    const pageGlobal = window as unknown as Record<string, unknown>;
    if (pageGlobal[MARKER]) return;
    pageGlobal[MARKER] = true;

    const inFrame = window.parent !== window;

    const TEXT_DEBOUNCE_MS = 300;
    const CONFIRM_OPTIONS = [{value: "true", label: "同意"}, {value: "false", label: "不同意"}];
    const OTHER_VALUE = BUILTIN_OTHER_VALUE;
    const OTHER_LABEL = BUILTIN_OTHER_LABEL;
    const IMAGE_TYPES = Object.keys(ATTACHMENT_TYPES);
    const MAX_IMAGE_BYTES = MAX_ATTACHMENT_BYTES;

    function otherValueOf(question: BridgeQuestion): string | null {
        if (question.type !== "single" && question.type !== "multi") return null;
        return question.options.some((opt) => opt.value === "other") ? "other" : OTHER_VALUE;
    }

    function choiceOptionsOf(question: BridgeQuestion): Array<{value: string; label: string}> {
        if (question.type === "confirm") return CONFIRM_OPTIONS;
        if (question.type !== "single" && question.type !== "multi") return question.options;
        if (question.options.some((opt) => opt.value === "other")) return question.options;
        return [...question.options, {value: OTHER_VALUE, label: OTHER_LABEL}];
    }

    type InlineOptionBinding = {
        target: HTMLElement;
        question: BridgeQuestion;
        disabled: boolean;
        options: Map<string, HTMLElement>;
        order: string[];
        cleanup: () => void;
    };

    type RibbonBinding = {
        hiddenNodes: HTMLElement[];
        cleanup: () => void;
    };

    type Block = {
        host: HTMLElement;
        root: ShadowRoot;
        shape: string;
        inlineMode: boolean;
        ribbonMode: boolean;
        commentOpen: boolean;
        manualCommentHeight: number | null;
        syncCommentHeight: (() => void) | null;
        cleanupCommentResize: (() => void) | null;
        inline: InlineOptionBinding | null;
        ribbon: RibbonBinding | null;
        pendingText: {timer: ReturnType<typeof setTimeout>; value: string} | null;
        pendingComment: {timer: ReturnType<typeof setTimeout>; value: string} | null;
        lastSelection: {field: "value" | "comment"; start: number; end: number} | null;
    };
    const blocks = new Map<string, Block>();
    const embeddedIframes = new Map<HTMLIFrameElement, {subpage: string; hostEl: HTMLElement; highlighted: boolean}>();
    const usedSubpages = new Map<string, number>();
    let lightboxOpen = false;

    let currentSubpage: string | null = null;
    let currentQuestions: BridgeQuestion[] = [];
    let currentDisabledReason: string | null = null;
    let currentNote = "";
    let currentNoteAttachments = 0;
    let currentAnnotations: AnswerAnnotation[] = [];
    let currentSubmittedAnnotations: AnswerAnnotation[] = [];
    let currentCanAnnotate = true;
    let currentContext: BridgeContext = {
        theme: "light",
        workId: "",
        taskId: null,
        artifactId: "",
        version: null,
        devUrls: [],
    };
    const localValues: Record<string, unknown> = {};
    const localComments: Record<string, string> = {};

    const draftListeners = new Set<(state: DraftStateSnapshot) => void>();
    const contextListeners = new Set<(context: Readonly<BridgeContext>) => void>();

    function post(message: PageMessage, transfer: Transferable[] = []): void {
        if (!inFrame) return;
        window.parent.postMessage(message, "*", transfer);
    }

    const annotate = createAnnotateOverlay({
        onAdd(annotation) {
            const page = annotation.target.page ?? currentSubpage;
            post({type: "nbdev:annotation-add", annotation: {...annotation, target: {...annotation.target, page}}});
        },
        onUpdate(id, note) {
            post({type: "nbdev:annotation-update", id, note});
        },
        onRemove(id) {
            post({type: "nbdev:annotation-remove", id});
        },
        onMissingChange(missingIds) {
            post({type: "nbdev:annotation-status", page: currentSubpage, missingIds});
        },
        onExitMode() {
            labEmbed.setAnnotateMode(false);
            for (const iframe of embeddedIframes.keys()) {
                iframe.contentWindow?.postMessage({type: "nbdev:annotate-mode", active: false} satisfies ShellMessage, "*");
            }
            post({type: "nbdev:annotate-exit"});
        },
        onComposerChange: () => pageLayers.refresh(),
        labProbe: {
            onPointerMove: (el, x, y) => labEmbed.probeAt(el, x, y),
            resolveSubTarget: (el) => labEmbed.resolveSubTarget(el),
            clear: () => labEmbed.clearProbes(),
        },
    });

    const labEmbed = createLabEmbedController({
        postToHost: (message) => post(message),
        getTheme: () => currentContext.theme,
        isInFrame: () => inFrame,
        getDevUrls: () => currentContext.devUrls,
        onProbeChange: (el) => annotate.refreshHoverFor(el),
        onHighlightResult: (payload) => refHighlight.handleHighlightResult(payload),
        onCanvasReady: () => refHighlight.notifyCanvasReady(),
        onChildEscape: () => refHighlight.handleChildEscape(),
    });

    const agentMarks = createAgentMarksController({
        onReply(annotation) {
            const page = annotation.target.page ?? currentSubpage;
            post({type: "nbdev:annotation-add", annotation: {...annotation, target: {...annotation.target, page}}});
        },
        onRemoveReply(id) {
            post({type: "nbdev:annotation-remove", id});
        },
        isAnnotateMode: () => annotate.isModeActive(),
        onReplyChange: () => pageLayers.refresh(),
    });

    const pageLayers = createPageLayers({
        extras: [
            {isOpen: () => agentMarks.isReplyOpen(), close: () => agentMarks.closeReply()},
            {isOpen: () => annotate.isComposerOpen(), close: () => annotate.closeComposer()},
        ],
        post: (count) => post({type: "nbdev:layers", count}),
    });

    const lightboxTrigger = createLightboxTrigger({
        getSubpage: () => currentSubpage,
        isAnnotateMode: () => annotate.isModeActive(),
        getMarksForImage: (img) => agentMarks.getMarksForImage(img),
        getCardLightboxMeta: (img) => agentMarks.getCardLightboxMeta(img),
        onOpen(gallery, activeIndex) {
            lightboxOpen = true;
            post({type: "nbdev:lightbox-open", gallery, activeIndex});
        },
    });

    function highlightEmbedIframes(req: CanvasHighlightRequest): CanvasHighlightDispatchSummary {
        const matched: Array<{iframe: HTMLIFrameElement; info: {subpage: string; hostEl: HTMLElement; highlighted: boolean}}> = [];
        for (const [iframe, info] of [...embeddedIframes]) {
            if (!iframe.isConnected) {
                embeddedIframes.delete(iframe);
                continue;
            }
            if (req.scope === null || matchesCanvasHostScope(info.hostEl, req.scope) || info.subpage === req.scope) {
                matched.push({iframe, info});
            }
        }
        const visible = matched.filter(({info}) => isCanvasHostVisible(info.hostEl));
        const visibleIframes = new Set(visible.map((entry) => entry.iframe));
        for (const [iframe, info] of embeddedIframes) {
            if (!visibleIframes.has(iframe) && info.highlighted) {
                info.highlighted = false;
                iframe.contentWindow?.postMessage({type: "nb-lab:clear-highlight"}, "*");
            }
        }

        let sentCount = 0;
        let loadingCount = 0;
        for (const {iframe, info} of visible) {
            if (iframe.contentWindow) {
                info.highlighted = true;
                iframe.contentWindow.postMessage({
                    type: "nb-lab:highlight",
                    requestId: req.requestId,
                    selector: req.selector,
                    label: req.label,
                    pinned: req.pinned,
                    scrollIntoView: req.scrollIntoView,
                }, "*");
                sentCount += 1;
            } else {
                loadingCount += 1;
            }
        }
        return {sentCount, loadingCount, totalMatched: matched.length};
    }

    function clearEmbedHighlights(): void {
        for (const [iframe, info] of [...embeddedIframes]) {
            if (!iframe.isConnected) {
                embeddedIframes.delete(iframe);
                continue;
            }
            if (info.highlighted) {
                info.highlighted = false;
                iframe.contentWindow?.postMessage({type: "nb-lab:clear-highlight"}, "*");
            }
        }
    }

    const refHighlight = createRefHighlightController({
        highlightLabs: (req) => labEmbed.highlight(req),
        clearLabs: () => labEmbed.clearHighlight(),
        highlightEmbeds: highlightEmbedIframes,
        clearEmbeds: clearEmbedHighlights,
        hasBlockingLayer: () => lightboxOpen || annotate.isModeActive() || annotate.isComposerOpen() || agentMarks.isReplyOpen(),
    });

    // ---------- 底部审阅条让位：页底留空位 + 聚焦输入框自动滚到条上方，绝不让审阅条跳动 ----------

    const DOCK_CLEARANCE_PX = 96;
    let appliedDockPadding: {el: HTMLElement; prevInline: string} | null = null;

    function injectPageLayoutStyle(): void {
        if (document.querySelector("style[data-nbdev-page-layout-style]")) return;
        const style = document.createElement("style");
        style.setAttribute("data-nbdev-page-layout-style", "true");
        style.textContent = `
[data-nbdev-ribbon-hidden="true"] { display: none !important; }
details[data-nbdev-archive] {
    margin-top: 16px;
    border-radius: var(--radius-panel, 12px);
    border: 1px solid var(--divider, rgba(31, 29, 26, 0.1));
    background: var(--bg-sidebar, #f5f2eb);
    overflow: hidden;
    font-family: var(--font-ui, -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif);
}
:root[data-nb-appearance="dark"] details[data-nbdev-archive] {
    border-color: var(--divider, rgba(237, 231, 220, 0.1));
    background: var(--bg-sidebar, #201d1a);
}
details[data-nbdev-archive] > summary {
    padding: 10px 14px;
    cursor: pointer;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-secondary, #4d4942);
}
:root[data-nb-appearance="dark"] details[data-nbdev-archive] > summary {
    color: var(--text-secondary, #c2bab0);
}
`;
        (document.head ?? document.documentElement).append(style);
    }

    function injectDockClearanceStyle(): void {
        if (document.querySelector("style[data-nbdev-dock-clearance-style]")) return;
        const style = document.createElement("style");
        style.setAttribute("data-nbdev-dock-clearance-style", "true");
        style.textContent = `:where(html) { scroll-padding-bottom: ${DOCK_CLEARANCE_PX}px; }`;
        (document.head ?? document.documentElement).append(style);
    }

    function clearDockBottomSpace(): void {
        document.querySelector("style[data-nbdev-dock-clearance-style]")?.remove();
        if (appliedDockPadding) {
            appliedDockPadding.el.style.paddingBottom = appliedDockPadding.prevInline;
            appliedDockPadding = null;
        }
    }

    function ensureDockBottomSpace(): void {
        if (!inFrame || currentSubpage !== null) return;
        injectPageLayoutStyle();
        injectDockClearanceStyle();
        const body = document.body;
        if (!body || typeof window.getComputedStyle !== "function") return;
        const htmlStyle = window.getComputedStyle(document.documentElement);
        const bodyStyle = window.getComputedStyle(body);
        // 整屏应用型原型自己锁死了 overflow: hidden，不额外加底部留白以免破坏满屏布局。
        if (htmlStyle.overflowY === "hidden" || bodyStyle.overflowY === "hidden") return;
        const pad = Number.parseFloat(bodyStyle.paddingBottom) || 0;
        if (pad < DOCK_CLEARANCE_PX - 4) {
            if (!appliedDockPadding || appliedDockPadding.el !== body) {
                appliedDockPadding = {el: body, prevInline: body.style.paddingBottom};
            }
            body.style.paddingBottom = `${DOCK_CLEARANCE_PX}px`;
        }
    }

    function isEditableInputElement(el: HTMLElement): boolean {
        if (el instanceof HTMLTextAreaElement) return true;
        if (el instanceof HTMLInputElement) {
            const ignored = new Set(["checkbox", "radio", "button", "submit", "reset", "file", "hidden", "range", "color"]);
            return !ignored.has(el.type);
        }
        return el.isContentEditable;
    }

    function findScrollableAncestor(node: Node | null): HTMLElement | null {
        let cur: Node | null = node;
        while (cur) {
            if (cur instanceof ShadowRoot) {
                cur = cur.host;
                continue;
            }
            if (cur instanceof HTMLElement && cur !== document.body && cur !== document.documentElement) {
                const oy = typeof window.getComputedStyle === "function" ? window.getComputedStyle(cur).overflowY : "";
                if ((oy === "auto" || oy === "scroll") && cur.scrollHeight > cur.clientHeight + 2) {
                    return cur;
                }
            }
            cur = cur.parentNode;
        }
        return null;
    }

    function scrollEditableAboveDock(target: HTMLElement): void {
        if (!inFrame || currentSubpage !== null || !isEditableInputElement(target)) return;
        const run = () => {
            if (!target.isConnected) return;
            const vh = window.innerHeight;
            if (vh <= DOCK_CLEARANCE_PX) return;
            const rect = target.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) return;
            const safeBottom = vh - DOCK_CLEARANCE_PX;
            if (rect.bottom <= safeBottom) return;
            const needed = Math.ceil(rect.bottom - safeBottom) + 12;
            const maxShift = Math.max(0, Math.floor(rect.top - 16));
            const shift = Math.min(needed, maxShift);
            if (shift <= 0) return;
            const scroller = findScrollableAncestor(target.parentNode);
            const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            const behavior: ScrollBehavior = reduced ? "auto" : "smooth";
            if (scroller) {
                if (typeof scroller.scrollBy === "function") scroller.scrollBy({top: shift, behavior});
                else scroller.scrollTop += shift;
            } else if (typeof window.scrollBy === "function") {
                window.scrollBy({top: shift, behavior});
            }
        };
        if (typeof window.requestAnimationFrame === "function") {
            window.requestAnimationFrame(run);
        } else {
            run();
        }
    }

    // ---------- 页面自绘脚本出错上报（t29 第 2 批）：引导切到右下核对单填答 ----------

    const reportedPageErrors = new Set<string>();
    function reportPageError(rawMessage: string): void {
        if (!inFrame || currentSubpage !== null) return;
        const message = rawMessage.replace(/\s+/gu, " ").trim();
        if (message === "" || /ResizeObserver loop/iu.test(message)) return;
        if (reportedPageErrors.has(message) || reportedPageErrors.size >= 3) return;
        reportedPageErrors.add(message);
        post({type: "nbdev:page-error", message: message.slice(0, 300)});
    }

    function imageProblem(file: Blob): string | null {
        if (file.type !== "" && !IMAGE_TYPES.includes(file.type)) return "只能附 PNG、JPEG、WebP 或 GIF 图片";
        if (file.size === 0) return "图片是空文件";
        if (file.size > MAX_IMAGE_BYTES) return "图片超过 10 MB";
        return null;
    }

    async function attachImage(
        id: string | null,
        file: Blob,
        name?: string,
        cursor?: {field?: "value" | "comment"; selectionStart?: number; selectionEnd?: number; followLast?: boolean},
    ): Promise<void> {
        const problem = imageProblem(file);
        if (problem) throw new Error(problem);
        if (!inFrame) return;
        const data = await file.arrayBuffer();
        const fileName = name ?? (typeof (file as File).name === "string" ? (file as File).name : "");
        post({
            type: "nbdev:attach",
            id,
            name: fileName,
            mime: file.type,
            data,
            ...(cursor?.field ? {field: cursor.field} : {}),
            ...(cursor?.selectionStart !== undefined ? {selectionStart: cursor.selectionStart} : {}),
            ...(cursor?.selectionEnd !== undefined ? {selectionEnd: cursor.selectionEnd} : {}),
            ...(cursor?.followLast ? {followLast: true} : {}),
        }, [data]);
    }

    function imageFiles(transfer: DataTransfer | null): File[] {
        if (!transfer) return [];
        const files = [...transfer.files];
        if (files.length > 0) return files.filter((file) => file.type.startsWith("image/"));
        return [...transfer.items].flatMap((item) => {
            if (item.kind !== "file" || !item.type.startsWith("image/")) return [];
            const file = item.getAsFile();
            return file ? [file] : [];
        });
    }

    function trackBlockSelection(ta: HTMLTextAreaElement, block: Block, field: "value" | "comment"): void {
        const update = () => {
            const start = ta.selectionStart ?? ta.value.length;
            const end = ta.selectionEnd ?? start;
            block.lastSelection = {field, start, end};
        };
        ta.addEventListener("input", update);
        ta.addEventListener("focus", update);
        ta.addEventListener("select", update);
        ta.addEventListener("keyup", update);
        ta.addEventListener("mouseup", update);
    }

    function fieldOfBlockTextarea(ta: HTMLTextAreaElement): "value" | "comment" {
        if (ta.classList.contains("other-input") || ta.classList.contains("rb-comment-input")) return "comment";
        return "value";
    }

    function attachFromBlock(id: string, block: Block, files: readonly File[], sourceTarget?: EventTarget | null): void {
        // 先把还没到防抖时间的文字刷给外壳，避免外壳往旧文本里插入 `[图 N]` 覆盖刚打的字。
        flushText(id, block);
        flushComment(id, block);
        const question = currentQuestions.find((entry) => entry.id === id) ?? null;
        let field: "value" | "comment" = question?.type === "text" ? "value" : "comment";
        let selectionStart: number | undefined;
        let selectionEnd: number | undefined;
        if (sourceTarget instanceof HTMLTextAreaElement) {
            field = fieldOfBlockTextarea(sourceTarget);
            selectionStart = sourceTarget.selectionStart ?? sourceTarget.value.length;
            selectionEnd = sourceTarget.selectionEnd ?? selectionStart;
        } else if (block.lastSelection) {
            if (block.lastSelection.field === "comment" || question?.type === "text") {
                field = block.lastSelection.field;
                selectionStart = block.lastSelection.start;
                selectionEnd = block.lastSelection.end;
            }
        }
        // 按顺序发送同一批图片，确保多图一次粘贴/选择按原序插入 `[图 1][图 2]`。
        void (async () => {
            let sentValid = 0;
            for (const file of files) {
                try {
                    await attachImage(id, file, undefined, {
                        field,
                        ...(sentValid === 0 && selectionStart !== undefined ? {selectionStart, selectionEnd} : {}),
                        ...(sentValid > 0 ? {followLast: true} : {}),
                    });
                    sentValid += 1;
                } catch (error: unknown) {
                    const status = block.root.querySelector(".status");
                    if (status) {
                        status.className = "status error";
                        status.textContent = error instanceof Error ? error.message : String(error);
                    }
                }
            }
        })();
    }

    function applyAttachInserted(message: Extract<ShellMessage, {type: "nbdev:attach-inserted"}>): void {
        if (message.id === null || message.field === "note") return;
        const block = blocks.get(message.id);
        if (!block) return;
        const {root} = block;
        let ta: HTMLTextAreaElement | null = null;
        if (message.field === "value") {
            if (block.pendingText) {
                clearTimeout(block.pendingText.timer);
                block.pendingText = null;
            }
            ta = root.querySelector<HTMLTextAreaElement>("textarea.rb-text-input")
                ?? root.querySelector<HTMLTextAreaElement>("textarea:not(.other-input):not(.rb-comment-input)");
        } else {
            if (block.pendingComment) {
                clearTimeout(block.pendingComment.timer);
                block.pendingComment = null;
            }
            block.commentOpen = true;
            const container = root.querySelector<HTMLElement>(".rb-extra, .inline-comment, .other-wrap");
            if (container) container.hidden = false;
            root.querySelector<HTMLButtonElement>("button.comment-toggle")?.setAttribute("aria-expanded", "true");
            ta = root.querySelector<HTMLTextAreaElement>("textarea.rb-comment-input, textarea.other-input");
        }
        if (!ta) return;
        ta.value = message.value;
        const caret = Math.max(0, Math.min(ta.value.length, message.caret));
        block.lastSelection = {field: message.field, start: caret, end: caret};
        if (message.field === "comment") block.syncCommentHeight?.();
        const clearBtn = root.querySelector<HTMLButtonElement>("button.clear");
        if (clearBtn) {
            if (block.ribbonMode) clearBtn.setAttribute("data-empty", "false");
            else clearBtn.hidden = false;
        }
        ta.focus();
        ta.setSelectionRange(caret, caret);
    }

    function snapshotContext(): Readonly<BridgeContext> {
        return Object.freeze({
            theme: currentContext.theme,
            workId: currentContext.workId,
            taskId: currentContext.taskId,
            artifactId: currentContext.artifactId,
            version: currentContext.version,
            devUrls: [...currentContext.devUrls],
        });
    }

    function snapshotDraft(): DraftStateSnapshot {
        const values: Record<string, unknown> = {};
        const comments: Record<string, string> = {};
        if (currentQuestions.length > 0) {
            for (const q of currentQuestions) {
                if (q.value !== null && q.value !== undefined) values[q.id] = Array.isArray(q.value) ? [...q.value] : q.value;
                if (typeof q.comment === "string" && q.comment !== "") comments[q.id] = q.comment;
            }
        } else {
            for (const [key, value] of Object.entries(localValues)) values[key] = Array.isArray(value) ? [...value] : value;
            for (const [key, text] of Object.entries(localComments)) if (text !== "") comments[key] = text;
        }
        return {
            questions: currentQuestions.map((q) => ({
                ...q,
                options: q.options.map((opt) => ({...opt})),
                recommend: [...q.recommend],
                value: Array.isArray(q.value) ? [...q.value] : q.value,
            })),
            values,
            comments,
            note: currentNote,
            disabledReason: currentDisabledReason,
            attachments: Object.fromEntries(currentQuestions.filter((q) => (q.attachments ?? 0) > 0).map((q) => [q.id, q.attachments ?? 0])),
            noteAttachments: currentNoteAttachments,
            annotations: currentAnnotations.map((ann) => ({...ann, target: {...ann.target, box: ann.target.box ? {...ann.target.box} : null}})),
        };
    }

    function notifyDraft(): void {
        if (draftListeners.size === 0) return;
        const snap = snapshotDraft();
        for (const fn of [...draftListeners]) {
            try {
                fn(snap);
            } catch (error) {
                console.error("nbdev.draft.onChange 回调出错：", error);
            }
        }
    }

    function syncChildState(iframe: HTMLIFrameElement, subpage: string): void {
        const ownDraft = currentAnnotations.filter((ann) => ann.target.page === subpage);
        const ownSubmitted = currentSubmittedAnnotations.filter((ann) => ann.target.page === subpage);
        iframe.contentWindow?.postMessage({
            type: "nbdev:state",
            questions: [],
            disabledReason: currentDisabledReason,
            annotations: ownDraft,
            submittedAnnotations: ownSubmitted,
            canAnnotate: currentCanAnnotate,
        } satisfies ShellMessage, "*");
    }

    function notifyContext(): void {
        const snap = snapshotContext();
        for (const [iframe] of [...embeddedIframes]) {
            if (!iframe.isConnected) {
                embeddedIframes.delete(iframe);
                continue;
            }
            iframe.contentWindow?.postMessage({type: "nbdev:context", context: snap} satisfies ShellMessage, "*");
        }
        if (contextListeners.size === 0) return;
        for (const fn of [...contextListeners]) {
            try {
                fn(snap);
            } catch (error) {
                console.error("nbdev.onContextChange 回调出错：", error);
            }
        }
    }

    function questionElement(id: string): HTMLElement | null {
        return [...document.querySelectorAll<HTMLElement>("[data-nbdev-question]")].find((node) => node.getAttribute("data-nbdev-question") === id) ?? null;
    }

    function isCustomUi(target: HTMLElement): boolean {
        return target.closest('[data-nbdev-ui="custom"]') !== null;
    }

    const INLINE_OPTION_STYLE = `
:root {
    --nb-opt-accent: #1d5fd1;
    --nb-opt-hover-bg: rgba(29, 95, 209, 0.05);
    --nb-opt-hover-ring: rgba(29, 95, 209, 0.36);
    --nb-opt-sel-bg: rgba(29, 95, 209, 0.09);
    --nb-opt-rec-bg: rgba(29, 95, 209, 0.11);
    --nb-opt-border: rgba(120, 114, 102, 0.55);
}
:root[data-nb-appearance="dark"] {
    --nb-opt-accent: #5b9bff;
    --nb-opt-hover-bg: rgba(91, 155, 255, 0.08);
    --nb-opt-hover-ring: rgba(91, 155, 255, 0.45);
    --nb-opt-sel-bg: rgba(91, 155, 255, 0.15);
    --nb-opt-rec-bg: rgba(91, 155, 255, 0.18);
    --nb-opt-border: rgba(180, 176, 168, 0.52);
}
:where([data-nbdev-option][data-nbdev-opt-mode]) {
    position: relative;
    border-radius: 8px;
    margin-block: 4px;
    transition: background-color 120ms ease, box-shadow 120ms ease;
}
[data-nbdev-question] [data-nbdev-option][data-nbdev-opt-pad="true"] {
    padding-inline-start: 36px;
    padding-inline-end: 12px;
}
[data-nbdev-option][data-nbdev-opt-mode]:not([aria-disabled="true"]) {
    cursor: pointer;
}
[data-nbdev-option][data-nbdev-opt-mode]:not([aria-disabled="true"]):hover {
    background-color: var(--nb-opt-hover-bg);
    box-shadow: inset 0 0 0 1px var(--nb-opt-hover-ring);
}
[data-nbdev-option][data-nbdev-opt-mode][data-nbdev-selected="true"] {
    background-color: var(--nb-opt-sel-bg);
    box-shadow: inset 0 0 0 1.5px var(--nb-opt-accent);
}
[data-nbdev-option][data-nbdev-opt-mode]:focus-visible {
    outline: 2px solid var(--nb-opt-accent);
    outline-offset: 2px;
}
[data-nbdev-option][data-nbdev-opt-mode][aria-disabled="true"] {
    cursor: default;
}
.nbdev-opt-dot {
    position: absolute;
    left: 11px;
    top: var(--nb-opt-top, 11px);
    width: 16px;
    height: 16px;
    border: 1.5px solid var(--nb-opt-border);
    background: transparent;
    pointer-events: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    transition: border-color 120ms ease, background-color 120ms ease;
}
[data-nbdev-opt-mode="single"] > .nbdev-opt-dot {
    border-radius: 999px;
}
[data-nbdev-opt-mode="multi"] > .nbdev-opt-dot {
    border-radius: 4px;
}
[data-nbdev-option][data-nbdev-opt-mode]:not([aria-disabled="true"]):hover > .nbdev-opt-dot {
    border-color: var(--nb-opt-accent);
}
[data-nbdev-option][data-nbdev-selected="true"] > .nbdev-opt-dot {
    border-color: var(--nb-opt-accent);
    background: var(--nb-opt-accent);
}
[data-nbdev-opt-mode="single"][data-nbdev-selected="true"] > .nbdev-opt-dot::after {
    content: "";
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: #fff;
}
[data-nbdev-opt-mode="multi"][data-nbdev-selected="true"] > .nbdev-opt-dot::after {
    content: "";
    width: 9px;
    height: 5px;
    border-left: 2px solid #fff;
    border-bottom: 2px solid #fff;
    transform: rotate(-45deg) translate(0.5px, -1px);
    box-sizing: border-box;
}
.nbdev-opt-rec {
    display: inline-flex;
    align-items: center;
    margin-left: 8px;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--nb-opt-rec-bg);
    color: var(--nb-opt-accent);
    font-size: 11px;
    font-weight: 600;
    line-height: 1.45;
    vertical-align: 1px;
    letter-spacing: 0.01em;
}
.nbdev-opt-rec-block {
    margin-left: 0;
    margin-bottom: 4px;
}
@media (prefers-reduced-motion: reduce) {
    :where([data-nbdev-option][data-nbdev-opt-mode]),
    .nbdev-opt-dot { transition: none; }
}
`;

    function injectInlineOptionStyle(): void {
        if (document.querySelector("style[data-nbdev-options-style]")) return;
        const style = document.createElement("style");
        style.setAttribute("data-nbdev-options-style", "true");
        style.textContent = INLINE_OPTION_STYLE;
        (document.head ?? document.documentElement).append(style);
    }

    const STYLE = `
:host { all: initial; display: block; margin: 10px 0 4px; --nb-bg: #fbfaf6; --nb-bg-2: #fff; --nb-hover: #f0ece3; --nb-border: #cfc9bd; --nb-input-border: #b9b2a5; --nb-ink: #1d1b17; --nb-muted: #5c574e; --nb-accent: #0b63c5; --nb-accent-soft: #eef4fb; --nb-tag-bg: #fbe7c6; --nb-tag-ink: #6d4300; --nb-opt-tag-bg: #efece5; --nb-danger: #a12a1f; }
:host([data-theme="dark"]) { --nb-bg: #222326; --nb-bg-2: #2b2d31; --nb-hover: #32353b; --nb-border: #3d4046; --nb-input-border: #4a4e57; --nb-ink: #eceae4; --nb-muted: #a29d93; --nb-accent: #5b9bff; --nb-accent-soft: rgba(91, 155, 255, 0.16); --nb-tag-bg: rgba(245, 180, 65, 0.2); --nb-tag-ink: #f7c772; --nb-opt-tag-bg: #2e3036; --nb-danger: #ff7b89; }
* { box-sizing: border-box; }
.box { margin: 0; padding: 10px 12px 12px; border: 1px solid var(--nb-border); border-radius: 8px; background: var(--nb-bg); color: var(--nb-ink); font: 14px/1.55 system-ui, -apple-system, "Segoe UI", "PingFang SC", "Noto Sans CJK SC", sans-serif; outline: 2px dashed transparent; outline-offset: 3px; transition: outline-color 120ms ease, background-color 120ms ease; }
.box[data-dragging], .inline-foot[data-dragging] { outline-color: var(--nb-accent); background: var(--nb-accent-soft); }
@media (prefers-reduced-motion: reduce) { .box, .inline-foot { transition: none; } }
.status.error { color: var(--nb-danger); }
.images { color: var(--nb-accent); }
legend { padding: 0 4px; font-weight: 600; font-size: 13px; color: var(--nb-ink); }
.tag { margin-left: 6px; padding: 0 6px; border-radius: 999px; font-size: 12px; font-weight: 500; background: var(--nb-tag-bg); color: var(--nb-tag-ink); }
.tag.opt-tag { background: var(--nb-opt-tag-bg); color: var(--nb-muted); font-weight: 400; }
.opts { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
.opts.row { flex-direction: row; flex-wrap: wrap; gap: 4px 16px; }
label.opt { display: flex; align-items: flex-start; gap: 8px; padding: 4px 6px; border-radius: 6px; cursor: pointer; }
label.opt:hover { background: var(--nb-hover); }
label.opt input { margin: 4px 0 0; }
.rec { margin-left: 4px; font-size: 12px; color: var(--nb-accent); }
.other-wrap { margin-top: 6px; padding-left: 24px; }
.other-wrap[hidden] { display: none; }
textarea { width: 100%; min-height: 4.5em; margin-top: 4px; padding: 6px 8px; border: 1px solid var(--nb-input-border); border-radius: 6px; background: var(--nb-bg-2); color: inherit; font: inherit; resize: vertical; }
textarea.other-input { min-height: 94px; max-height: 55vh; margin-top: 0; padding: 6px 10px; line-height: 20px; resize: vertical; }
textarea:focus-visible, input:focus-visible, button:focus-visible { outline: 2px solid var(--nb-accent); outline-offset: 2px; }
.foot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 6px; font-size: 13px; color: var(--nb-muted); }
.changed { color: var(--nb-accent); font-weight: 500; }
button { padding: 2px 10px; border: 1px solid var(--nb-input-border); border-radius: 6px; background: var(--nb-bg-2); color: var(--nb-ink); font: inherit; font-size: 13px; cursor: pointer; }
button:hover { background: var(--nb-hover); }
button:disabled { opacity: 0.5; cursor: default; }
.answer { font-weight: 500; overflow-wrap: anywhere; }
.reason { margin: 4px 0 0; font-size: 13px; color: var(--nb-muted); }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.inline-foot { padding: 4px 4px 2px 10px; border-radius: 6px; color: var(--nb-ink); font: 13.5px/1.5 system-ui, -apple-system, "Segoe UI", "PingFang SC", "Noto Sans CJK SC", sans-serif; outline: 2px dashed transparent; outline-offset: 2px; transition: outline-color 120ms ease, background-color 120ms ease; }
.inline-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.opt-inline { display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px 3px 4px; border-radius: 6px; cursor: pointer; color: var(--nb-ink); font-size: 13px; }
.opt-inline:hover { background: var(--nb-hover); }
.opt-inline input { margin: 0; }
label.opt input, .opt-inline input { appearance: none; position: relative; width: 16px; height: 16px; flex: none; border: 1.5px solid var(--nb-opt-border, var(--nb-input-border)); border-radius: 999px; background: transparent; cursor: inherit; }
label.opt input[type="checkbox"], .opt-inline input[type="checkbox"] { border-radius: 4px; }
label.opt input:checked, .opt-inline input:checked { border-color: var(--nb-accent); background: var(--nb-accent); }
label.opt input:checked::after, .opt-inline input:checked::after { content: ""; position: absolute; left: 50%; top: 50%; width: 6px; height: 6px; border-radius: 999px; background: #fff; transform: translate(-50%, -50%); }
label.opt input[type="checkbox"]:checked::after, .opt-inline input[type="checkbox"]:checked::after { width: 9px; height: 5px; border-radius: 0; background: transparent; border-left: 2px solid #fff; border-bottom: 2px solid #fff; transform: translate(-50%, -70%) rotate(-45deg); }
label.opt input:disabled, .opt-inline input:disabled { opacity: 0.55; }
.opt-inline[data-disabled="true"] { opacity: 0.55; cursor: default; }
.chip-btn { padding: 2px 9px; border: 1px solid var(--nb-border); border-radius: 6px; background: transparent; color: var(--nb-muted); font-size: 12.5px; line-height: 1.5; }
.chip-btn:hover:not(:disabled) { background: var(--nb-hover); color: var(--nb-ink); }
.chip-btn[aria-expanded="true"] { border-color: var(--nb-accent); color: var(--nb-accent); }
.inline-comment { margin-top: 6px; }
.inline-comment[hidden] { display: none; }
.inline-answered { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; font-size: 13px; color: var(--nb-muted); }
.inline-answered .answer { color: var(--nb-ink); }
@keyframes nbdev-flash { from { box-shadow: 0 0 0 4px rgba(11, 99, 197, 0.45); } to { box-shadow: 0 0 0 4px rgba(11, 99, 197, 0); } }
.flash { animation: nbdev-flash 1.6s ease-out; }
`;

    /** 单行紧凑题条样式（data-nbdev-layout="ribbon"，t29 第 2 批）：52–74px 单行，点击不改宽高与位置。 */
    const RIBBON_STYLE = `
:host {
    all: initial;
    display: block;
    margin: 0 0 10px;
    --nb-bg: #f5f2eb;
    --nb-bg-2: #fdfbf7;
    --nb-hover: #e6e1d7;
    --nb-border: #dcd6ca;
    --nb-border-hover: #c3bcb0;
    --nb-divider: rgba(31, 29, 26, 0.09);
    --nb-ink: #1f1d1a;
    --nb-secondary: #4d4942;
    --nb-muted: #605b52;
    --nb-accent: #2b5f7e;
    --nb-accent-soft: rgba(43, 95, 126, 0.11);
    --nb-accent-ink: #235370;
    --nb-warn-bg: rgba(139, 84, 19, 0.12);
    --nb-warn-ink: #8b5413;
    --nb-danger: #b4372d;
}
:host([data-theme="dark"]) {
    --nb-bg: #201d1a;
    --nb-bg-2: #26231f;
    --nb-hover: #332f2a;
    --nb-border: #38332d;
    --nb-border-hover: #4b453e;
    --nb-divider: rgba(237, 231, 220, 0.09);
    --nb-ink: #ede7dc;
    --nb-secondary: #c2bab0;
    --nb-muted: #a49c91;
    --nb-accent: #6da4c4;
    --nb-accent-soft: rgba(109, 164, 196, 0.18);
    --nb-accent-ink: #85bad8;
    --nb-warn-bg: rgba(227, 162, 71, 0.16);
    --nb-warn-ink: #e3a247;
    --nb-danger: #ed877c;
}
* { box-sizing: border-box; }
.rb {
    display: grid;
    grid-template-columns: minmax(220px, 1fr) auto auto;
    align-items: center;
    gap: 8px 14px;
    padding: 8px 12px;
    border-radius: 12px;
    border: 1px solid var(--nb-border);
    background: var(--nb-bg);
    color: var(--nb-ink);
    font: 13.5px/1.4 -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif;
    outline: 2px dashed transparent;
    outline-offset: 2px;
    transition: outline-color 120ms ease, background-color 120ms ease;
}
.rb[data-dragging] {
    outline-color: var(--nb-accent);
    background: var(--nb-accent-soft);
}
.rb.is-answered {
    grid-template-columns: minmax(0, 1fr) auto;
}
.rb-head {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.rb-title-row {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
}
.rb-num {
    font-variant-numeric: tabular-nums;
}
.rb-title {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--nb-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.rb-req {
    flex: none;
    height: 19px;
    padding: 0 6px;
    border-radius: 5px;
    background: var(--nb-warn-bg);
    color: var(--nb-warn-ink);
    font-size: 11px;
    font-weight: 600;
    line-height: 19px;
}
.rb-desc {
    margin: 0;
    font-size: 12px;
    line-height: 1.35;
    color: var(--nb-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.rb-desc.has-refs {
    white-space: normal;
    overflow: visible;
    text-overflow: clip;
    line-height: 1.55;
}
.rb-desc code {
    padding: 0 4px;
    border-radius: 4px;
    background: var(--nb-hover);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11.5px;
}
${REF_CHIP_CORE_CSS}
${REF_CHIP_SHADOW_DARK_CSS}
.rb-opts {
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}
.rb-opt {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    padding: 4px 11px;
    border-radius: 8px;
    border: 1px solid var(--nb-border);
    background: var(--nb-bg-2);
    color: var(--nb-ink);
    font-family: inherit;
    font-size: 13px;
    font-weight: 500;
    line-height: 1.3;
    text-align: left;
    cursor: pointer;
    max-width: 100%;
    transition: background-color 90ms ease, border-color 90ms ease, box-shadow 90ms ease, color 90ms ease;
}
.rb-opt:hover:not(:disabled) {
    border-color: var(--nb-border-hover);
    background: var(--nb-hover);
}
.rb-opt[aria-checked="true"] {
    background: var(--nb-accent-soft);
    border-color: var(--nb-accent);
    box-shadow: inset 0 0 0 0.5px var(--nb-accent);
    color: var(--nb-accent-ink);
}
.rb-opt:focus-visible,
.rb-tool:focus-visible,
.rb-input:focus-visible {
    outline: 2px solid var(--nb-accent);
    outline-offset: 2px;
}
.rb-opt:disabled,
.rb-tool:disabled {
    opacity: 0.5;
    cursor: default;
}
.rb-opt-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.rb-rec {
    flex: none;
    height: 18px;
    padding: 0 5px;
    border-radius: 5px;
    background: var(--nb-accent-soft);
    color: var(--nb-accent-ink);
    font-size: 11px;
    font-weight: 600;
    line-height: 18px;
}
.rb-actions {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 4px;
}
.rb-tool {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 30px;
    padding: 0 9px;
    border-radius: 7px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--nb-secondary);
    font-family: inherit;
    font-size: 12.5px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 90ms ease, color 90ms ease, border-color 90ms ease;
}
.rb-tool-ico {
    display: none;
    align-items: center;
    justify-content: center;
    flex: none;
}
.rb-tool-ico svg {
    display: block;
    width: 15px;
    height: 15px;
}
.rb-tool:hover:not(:disabled) {
    background: var(--nb-hover);
    color: var(--nb-ink);
}
.rb-tool[aria-expanded="true"] {
    background: var(--nb-accent-soft);
    color: var(--nb-accent-ink);
}
/* 清除钮占固定槽位，未填时仅隐藏可见性，避免点击选项后整行选项与工具位跳动。 */
.rb-tool.clear[data-empty="true"] {
    visibility: hidden;
    pointer-events: none;
}
.rb-text-input {
    width: 100%;
    min-height: 34px;
    padding: 6px 10px;
    border-radius: 8px;
    border: 1px solid var(--nb-border);
    background: var(--nb-bg-2);
    color: var(--nb-ink);
    font-family: inherit;
    font-size: 13px;
    line-height: 1.4;
    resize: vertical;
}
.rb-comment-input {
    width: 100%;
    min-height: 94px;
    max-height: 55vh;
    padding: 6px 10px;
    border-radius: 8px;
    border: 1px solid var(--nb-border);
    background: var(--nb-bg-2);
    color: var(--nb-ink);
    font-family: inherit;
    font-size: 13.5px;
    line-height: 20px;
    resize: vertical;
}
.rb-extra {
    grid-column: 1 / -1;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
    padding-top: 8px;
    border-top: 1px solid var(--nb-divider);
}
.rb-extra-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}
.rb-extra-meta:empty {
    display: none;
}
.rb-extra[hidden] {
    display: none;
}
.rb-meta {
    flex: none;
    font-size: 12px;
    color: var(--nb-accent-ink);
    white-space: nowrap;
}
.rb-meta.error {
    color: var(--nb-danger);
}
.rb-answered-meta {
    font-size: 12.5px;
    color: var(--nb-muted);
    white-space: nowrap;
}
.rb-answered-val {
    color: var(--nb-ink);
    font-weight: 500;
}
@keyframes nbdev-flash { from { box-shadow: 0 0 0 4px rgba(43, 95, 126, 0.35); } to { box-shadow: 0 0 0 4px rgba(43, 95, 126, 0); } }
.flash { animation: nbdev-flash 1.4s ease-out; }
@media (prefers-reduced-motion: reduce) {
    .rb, .rb-opt, .rb-tool { transition: none; }
}
@media (max-width: 960px) {
    .rb:not(.is-answered) {
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: start;
    }
    .rb:not(.is-answered) .rb-head { grid-column: 1; }
    .rb:not(.is-answered) .rb-actions { grid-column: 2; grid-row: 1; align-self: start; }
    .rb:not(.is-answered) .rb-opts { grid-column: 1 / -1; }
    .rb-title { white-space: normal; }
}
@media (max-width: 639px) {
    .rb {
        padding: 8px 10px;
        gap: 6px 8px;
    }
    .rb:not(.is-answered) .rb-actions {
        gap: 2px;
        margin-top: -2px;
    }
    .rb-tool {
        width: 28px;
        height: 28px;
        padding: 0;
    }
    .rb-tool-ico {
        display: inline-flex;
    }
    .rb-tool-text {
        display: none;
    }
    /* 390px 窄屏里按钮在标题同行右侧，未填时收起清除槽避免把两个图标推离右缘；选项行在第二行不受影响。 */
    .rb-tool.clear[data-empty="true"] {
        display: none;
    }
    .rb.is-answered {
        grid-template-columns: minmax(0, 1fr);
    }
    .rb-answered-meta { white-space: normal; }
    .rb-opt { flex: 1 1 auto; }
}
`;

    function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Record<string, string>> = {}, text?: string): HTMLElementTagNameMap[K] {
        const node = document.createElement(tag);
        for (const [name, value] of Object.entries(props)) if (value !== undefined) node.setAttribute(name, value);
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function findInlineOptionElements(target: HTMLElement, question: BridgeQuestion): Map<string, HTMLElement> {
        const result = new Map<string, HTMLElement>();
        if (question.type !== "single" && question.type !== "multi") return result;
        const allowed = new Set(question.options.map((opt) => opt.value));
        for (const el of target.querySelectorAll<HTMLElement>("[data-nbdev-option]")) {
            if (el.closest("[data-nbdev-question]") !== target) continue;
            const val = el.getAttribute("data-nbdev-option")?.trim() ?? "";
            if (val !== "" && allowed.has(val) && !result.has(val)) result.set(val, el);
        }
        return result;
    }

    function isInteractiveDescendant(eventTarget: EventTarget | null, optionEl: HTMLElement): boolean {
        if (!(eventTarget instanceof Element)) return false;
        const hit = eventTarget.closest(
            'a[href], button, input, textarea, select, summary, label, [contenteditable="true"], [role="button"], [role="link"], [role="menuitem"], [data-nbdev-no-select]',
        );
        return hit !== null && hit !== optionEl && optionEl.contains(hit);
    }

    const COMMENT_LINE_HEIGHT_PX = 20;
    const COMMENT_MIN_LINES = 4;
    const COMMENT_VERT_CHROME_PX = 14;
    const COMMENT_MIN_HEIGHT_PX = COMMENT_MIN_LINES * COMMENT_LINE_HEIGHT_PX + COMMENT_VERT_CHROME_PX;

    function commentMaxAutoHeight(): number {
        const vh = typeof window !== "undefined" && window.innerHeight > 0 ? window.innerHeight : 900;
        const target = Math.floor(vh * 0.4);
        if (target <= COMMENT_MIN_HEIGHT_PX) return COMMENT_MIN_HEIGHT_PX;
        const maxLines = Math.max(COMMENT_MIN_LINES, Math.floor((target - COMMENT_VERT_CHROME_PX) / COMMENT_LINE_HEIGHT_PX));
        return maxLines * COMMENT_LINE_HEIGHT_PX + COMMENT_VERT_CHROME_PX;
    }

    /**
     * 给“按我说的来 / 补一句 / 说明”输入框绑定 4 行起步、最高视口约四成自动长高，
     * 并监听右下角拖拽调高：用户手动拖过后记住本次高度，后续输入与收起再开都不再覆盖。
     */
    function bindResizableCommentTextarea(ta: HTMLTextAreaElement, block: Block): () => void {
        block.cleanupCommentResize?.();
        let syncing = false;
        let lastAutoHeight: number | null = null;

        const syncHeight = (): void => {
            if (block.manualCommentHeight !== null) {
                syncing = true;
                ta.style.height = `${block.manualCommentHeight}px`;
                ta.style.overflowY = "auto";
                syncing = false;
                return;
            }
            const maxH = commentMaxAutoHeight();
            syncing = true;
            ta.style.height = `${COMMENT_MIN_HEIGHT_PX}px`;
            const rawScroll = ta.scrollHeight;
            const contentHeight = rawScroll > 0
                ? rawScroll + 2
                : Math.max(COMMENT_MIN_LINES, ta.value.split("\n").length) * COMMENT_LINE_HEIGHT_PX + COMMENT_VERT_CHROME_PX;
            const nextH = Math.min(maxH, Math.max(COMMENT_MIN_HEIGHT_PX, contentHeight));
            const scrollable = contentHeight > maxH + 1;
            ta.style.height = `${nextH}px`;
            ta.style.overflowY = scrollable ? "auto" : "hidden";
            lastAutoHeight = nextH;
            syncing = false;
        };

        const captureManual = (): void => {
            if (syncing || ta.closest("[hidden]")) return;
            const inlineH = Number.parseFloat(ta.style.height);
            const measured = Number.isFinite(inlineH) && inlineH > 0 ? Math.round(inlineH) : Math.round(ta.getBoundingClientRect().height);
            if (measured <= 0) return;
            const baseline = block.manualCommentHeight ?? lastAutoHeight;
            if (baseline !== null && Math.abs(measured - baseline) <= 2) return;
            const clamped = Math.max(COMMENT_MIN_HEIGHT_PX, measured);
            block.manualCommentHeight = clamped;
            syncing = true;
            ta.style.height = `${clamped}px`;
            ta.style.overflowY = "auto";
            syncing = false;
        };

        const onPaste = () => queueMicrotask(syncHeight);
        ta.addEventListener("input", syncHeight);
        ta.addEventListener("paste", onPaste);
        ta.addEventListener("compositionupdate", syncHeight);
        ta.addEventListener("compositionend", syncHeight);
        ta.addEventListener("mouseup", captureManual);
        ta.addEventListener("pointerup", captureManual);

        let ro: ResizeObserver | null = null;
        if (typeof ResizeObserver !== "undefined") {
            ro = new ResizeObserver(() => captureManual());
            ro.observe(ta);
        }

        block.syncCommentHeight = syncHeight;
        block.cleanupCommentResize = () => {
            ta.removeEventListener("input", syncHeight);
            ta.removeEventListener("paste", onPaste);
            ta.removeEventListener("compositionupdate", syncHeight);
            ta.removeEventListener("compositionend", syncHeight);
            ta.removeEventListener("mouseup", captureManual);
            ta.removeEventListener("pointerup", captureManual);
            ro?.disconnect();
            if (block.syncCommentHeight === syncHeight) block.syncCommentHeight = null;
        };
        syncHeight();
        return syncHeight;
    }

    function teardownInline(block: Block): void {
        if (block.cleanupCommentResize) {
            block.cleanupCommentResize();
            block.cleanupCommentResize = null;
        }
        block.syncCommentHeight = null;
        if (block.inline) {
            block.inline.cleanup();
            block.inline = null;
        }
        if (block.ribbon) {
            block.ribbon.cleanup();
            block.ribbon = null;
        }
    }

    function blockFor(id: string, target: HTMLElement, prepend: boolean): Block {
        const existing = blocks.get(id);
        if (existing && existing.host.isConnected && existing.host.parentElement === target) {
            if (prepend && target.firstElementChild !== existing.host) target.prepend(existing.host);
            else if (!prepend && target.lastElementChild !== existing.host) target.append(existing.host);
            return existing;
        }
        if (existing) {
            teardownInline(existing);
            existing.host.remove();
        }
        const host = element("div", {"data-nbdev-answer": id});
        host.dataset.theme = currentContext.theme;
        const root = host.attachShadow({mode: "open"});
        if (prepend) target.prepend(host);
        else target.append(host);
        const block: Block = {
            host,
            root,
            shape: "",
            inlineMode: false,
            ribbonMode: false,
            commentOpen: false,
            manualCommentHeight: null,
            syncCommentHeight: null,
            cleanupCommentResize: null,
            inline: null,
            ribbon: null,
            pendingText: null,
            pendingComment: null,
            lastSelection: null,
        };
        blocks.set(id, block);
        return block;
    }

    function flushText(id: string, block: Block): void {
        if (!block.pendingText) return;
        clearTimeout(block.pendingText.timer);
        const {value} = block.pendingText;
        block.pendingText = null;
        post({type: "nbdev:draft", id, value: value.trim() === "" ? null : value});
    }

    function flushComment(id: string, block: Block): void {
        if (!block.pendingComment) return;
        clearTimeout(block.pendingComment.timer);
        const {value} = block.pendingComment;
        block.pendingComment = null;
        post({type: "nbdev:comment", id, text: value});
    }

    function bindDropAndPaste(zone: HTMLElement, id: string, block: Block): void {
        let depth = 0;
        const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") === true;
        zone.addEventListener("paste", (event) => {
            const files = imageFiles(event.clipboardData);
            if (files.length === 0) return;
            event.preventDefault();
            attachFromBlock(id, block, files, event.target);
        });
        zone.addEventListener("dragenter", (event) => {
            if (!carriesFiles(event)) return;
            event.preventDefault();
            depth += 1;
            zone.setAttribute("data-dragging", "");
        });
        zone.addEventListener("dragover", (event) => {
            if (carriesFiles(event)) event.preventDefault();
        });
        zone.addEventListener("dragleave", (event) => {
            if (!carriesFiles(event)) return;
            depth = Math.max(0, depth - 1);
            if (depth === 0) zone.removeAttribute("data-dragging");
        });
        zone.addEventListener("drop", (event) => {
            depth = 0;
            zone.removeAttribute("data-dragging");
            if (!carriesFiles(event)) return;
            event.preventDefault();
            attachFromBlock(id, block, imageFiles(event.dataTransfer), event.target);
        });
    }

    function readSelectedSet(question: BridgeQuestion): Set<string> {
        return new Set(
            Array.isArray(question.value)
                ? question.value.map(String)
                : question.value === null || question.value === undefined
                    ? []
                    : [String(question.value)],
        );
    }

    function readInlineSelectedSet(block: Block): Set<string> {
        const selected = new Set<string>();
        if (block.inline) {
            for (const [val, el] of block.inline.options) {
                if (el.getAttribute("aria-checked") === "true") selected.add(val);
            }
        }
        const otherInput = block.root.querySelector<HTMLInputElement>("input.other-toggle");
        if (otherInput?.checked) selected.add(otherInput.value);
        return selected;
    }

    function applyInlineSelectionToDom(block: Block, question: BridgeQuestion, selected: Set<string>): void {
        if (!block.inline) return;
        const single = question.type === "single";
        const firstVal = block.inline.order[0] ?? null;
        const hasCheckedPageOption = block.inline.order.some((val) => selected.has(val));
        for (const [val, el] of block.inline.options) {
            const checked = selected.has(val);
            el.setAttribute("aria-checked", checked ? "true" : "false");
            if (checked) el.setAttribute("data-nbdev-selected", "true");
            else el.removeAttribute("data-nbdev-selected");
            if (single) {
                el.tabIndex = block.inline.disabled ? -1 : checked || (!hasCheckedPageOption && val === firstVal) ? 0 : -1;
            } else {
                el.tabIndex = block.inline.disabled ? -1 : 0;
            }
        }
        const otherInput = block.root.querySelector<HTMLInputElement>("input.other-toggle");
        if (otherInput) otherInput.checked = selected.has(otherInput.value) || selected.has(OTHER_VALUE);
    }

    function buildInlineOptions(block: Block, target: HTMLElement, question: BridgeQuestion, optionEls: Map<string, HTMLElement>, disabledReason: string | null): void {
        injectInlineOptionStyle();
        teardownInline(block);

        const disabled = disabledReason !== null || question.state === "answered";
        const single = question.type === "single";
        const order = [...optionEls.keys()];
        const cleanups: Array<() => void> = [];

        const prevRole = target.getAttribute("role");
        const prevAriaLabel = target.getAttribute("aria-label");
        if (!prevRole) target.setAttribute("role", single ? "radiogroup" : "group");
        if (!prevAriaLabel) target.setAttribute("aria-label", question.label);
        cleanups.push(() => {
            if (!prevRole) target.removeAttribute("role");
            if (!prevAriaLabel) target.removeAttribute("aria-label");
        });

        const selectValue = (optValue: string, focusNextEl?: HTMLElement): void => {
            if (disabled || annotate.isModeActive()) return;
            const current = readInlineSelectedSet(block);
            let nextValue: unknown;
            let nextSet: Set<string>;
            if (single) {
                nextValue = optValue;
                nextSet = new Set([optValue]);
            } else {
                nextSet = new Set(current);
                if (nextSet.has(optValue)) nextSet.delete(optValue);
                else nextSet.add(optValue);
                nextValue = nextSet.size === 0 ? null : [...nextSet];
            }
            applyInlineSelectionToDom(block, question, nextSet);
            if (focusNextEl) focusNextEl.focus();
            // 若显式选项本身是 value="other"，选中时同步展开说明框方便直接写内容。
            if (optValue === "other" && nextSet.has("other")) {
                block.commentOpen = true;
                const wrap = block.root.querySelector<HTMLElement>(".inline-comment");
                const toggleBtn = block.root.querySelector<HTMLButtonElement>("button.comment-toggle");
                if (wrap) {
                    const wasHidden = wrap.hidden;
                    wrap.hidden = false;
                    toggleBtn?.setAttribute("aria-expanded", "true");
                    block.syncCommentHeight?.();
                    const ta = wrap.querySelector<HTMLTextAreaElement>("textarea.other-input");
                    if (wasHidden && ta) {
                        ta.focus();
                        scrollEditableAboveDock(ta);
                    }
                }
            }
            const clearBtn = block.root.querySelector<HTMLButtonElement>("button.clear");
            const commentVal = block.root.querySelector<HTMLTextAreaElement>("textarea.other-input")?.value ?? "";
            if (clearBtn) clearBtn.hidden = nextSet.size === 0 && commentVal.trim() === "";
            post({type: "nbdev:draft", id: question.id, value: nextValue});
        };

        for (let idx = 0; idx < order.length; idx += 1) {
            const val = order[idx]!;
            const el = optionEls.get(val)!;
            const prevOptRole = el.getAttribute("role");
            const prevTabIndex = el.getAttribute("tabindex");
            const prevInlineTop = el.style.getPropertyValue("--nb-opt-top");

            el.setAttribute("data-nbdev-opt-mode", single ? "single" : "multi");
            el.setAttribute("role", single ? "radio" : "checkbox");
            el.setAttribute("aria-checked", "false");
            if (disabled) el.setAttribute("aria-disabled", "true");
            else el.removeAttribute("aria-disabled");

            let pt = 8;
            let pl = 0;
            if (typeof window.getComputedStyle === "function") {
                const cs = window.getComputedStyle(el);
                pt = Number.parseFloat(cs.paddingTop) || 0;
                pl = Number.parseFloat(cs.paddingLeft) || 0;
            }
            if (pl < 34) el.setAttribute("data-nbdev-opt-pad", "true");
            el.style.setProperty("--nb-opt-top", `${Math.max(8, Math.round(pt + 3))}px`);

            const dot = element("span", {class: "nbdev-opt-dot", "data-nbdev-skip": "", "data-nbdev-opt-ui": "true", "aria-hidden": "true"});
            el.prepend(dot);

            let recEl: HTMLElement | null = null;
            if (question.recommend.includes(val)) {
                recEl = element("span", {class: "nbdev-opt-rec", "data-nbdev-skip": "", "data-nbdev-opt-ui": "true"}, "推荐");
                const heading = el.querySelector<HTMLElement>("h1, h2, h3, h4, h5, h6");
                if (heading && !isInteractiveDescendant(heading, el)) {
                    heading.append(recEl);
                } else {
                    recEl.classList.add("nbdev-opt-rec-block");
                    dot.after(recEl);
                }
            }

            const onClick = (event: MouseEvent) => {
                if (disabled || event.defaultPrevented || annotate.isModeActive()) return;
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                if (isInteractiveDescendant(event.target, el)) return;
                const sel = window.getSelection?.();
                if (sel && !sel.isCollapsed && sel.toString().trim() !== "") return;
                selectValue(val);
            };

            const onKeydown = (event: KeyboardEvent) => {
                if (disabled || event.defaultPrevented || annotate.isModeActive()) return;
                if (isInteractiveDescendant(event.target, el)) return;
                if (event.key === " " || event.key === "Enter") {
                    event.preventDefault();
                    selectValue(val);
                    return;
                }
                if (single && (event.key === "ArrowDown" || event.key === "ArrowRight" || event.key === "ArrowUp" || event.key === "ArrowLeft")) {
                    event.preventDefault();
                    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
                    const nextVal = order[(idx + step + order.length) % order.length]!;
                    const nextEl = optionEls.get(nextVal)!;
                    selectValue(nextVal, nextEl);
                }
            };

            el.addEventListener("click", onClick);
            el.addEventListener("keydown", onKeydown);

            cleanups.push(() => {
                el.removeEventListener("click", onClick);
                el.removeEventListener("keydown", onKeydown);
                dot.remove();
                recEl?.remove();
                el.removeAttribute("data-nbdev-opt-mode");
                el.removeAttribute("data-nbdev-opt-pad");
                el.removeAttribute("data-nbdev-selected");
                el.removeAttribute("aria-checked");
                el.removeAttribute("aria-disabled");
                if (prevOptRole === null) el.removeAttribute("role");
                else el.setAttribute("role", prevOptRole);
                if (prevTabIndex === null) el.removeAttribute("tabindex");
                else el.setAttribute("tabindex", prevTabIndex);
                if (prevInlineTop === "") el.style.removeProperty("--nb-opt-top");
                else el.style.setProperty("--nb-opt-top", prevInlineTop);
            });
        }

        block.inline = {
            target,
            question,
            disabled,
            options: optionEls,
            order,
            cleanup: () => {
                for (const fn of cleanups) fn();
            },
        };

        // 题末轻量 Shadow DOM 条：不重复选项，只留“其他”、说明、附图、清除。
        const {root} = block;
        root.replaceChildren(element("style", {}, STYLE));
        const footWrap = element("div", {class: "inline-foot"});
        if (question.state === "answered") {
            const line = element("div", {class: "inline-answered"});
            line.append(element("span", {}, "已答："), element("span", {class: "answer"}, question.answerText ?? ""), element("span", {}, "（要改答，打开右下核对单直接改）"));
            footWrap.append(line);
            root.append(footWrap);
            return;
        }

        const row = element("div", {class: "inline-row"});
        const hasExplicitOtherOnPage = optionEls.has("other");
        const otherVal = otherValueOf(question);

        if (!hasExplicitOtherOnPage && otherVal !== null) {
            const label = element("label", {class: "opt-inline"});
            if (disabledReason !== null) label.setAttribute("data-disabled", "true");
            const input = element("input", {
                type: single ? "radio" : "checkbox",
                class: "other-toggle",
                name: `nbdev-other-${question.id}`,
                value: otherVal,
            });
            if (disabledReason !== null) input.disabled = true;
            input.addEventListener("change", () => {
                if (disabledReason !== null) return;
                const current = readInlineSelectedSet(block);
                let nextValue: unknown;
                let nextSet: Set<string>;
                if (single) {
                    nextValue = input.checked ? otherVal : null;
                    nextSet = input.checked ? new Set([otherVal]) : new Set();
                } else {
                    nextSet = new Set(current);
                    if (input.checked) nextSet.add(otherVal);
                    else nextSet.delete(otherVal);
                    nextValue = nextSet.size === 0 ? null : [...nextSet];
                }
                applyInlineSelectionToDom(block, question, nextSet);
                post({type: "nbdev:draft", id: question.id, value: nextValue});
                if (input.checked) {
                    block.commentOpen = true;
                    const wrap = root.querySelector<HTMLElement>(".inline-comment");
                    const toggleBtn = root.querySelector<HTMLButtonElement>("button.comment-toggle");
                    if (wrap) {
                        const wasHidden = wrap.hidden;
                        wrap.hidden = false;
                        toggleBtn?.setAttribute("aria-expanded", "true");
                        block.syncCommentHeight?.();
                        const ta = wrap.querySelector<HTMLTextAreaElement>("textarea.other-input");
                        if (wasHidden && ta) {
                            ta.focus();
                            scrollEditableAboveDock(ta);
                        }
                    }
                }
                const clearBtn = root.querySelector<HTMLButtonElement>("button.clear");
                const commentVal = root.querySelector<HTMLTextAreaElement>("textarea.other-input")?.value ?? "";
                if (clearBtn) clearBtn.hidden = nextSet.size === 0 && commentVal.trim() === "";
            });
            label.append(input, element("span", {}, OTHER_LABEL));
            row.append(label);
        }

        const commentWrap = element("div", {class: "inline-comment"});
        commentWrap.hidden = !block.commentOpen;
        const commentInput = element("textarea", {
            class: "other-input",
            rows: "4",
            "aria-label": `${question.label}：说明`,
            placeholder: "补充说明或其他想法（可选，可拖右下角调高）",
        });
        if (disabledReason !== null) commentInput.disabled = true;
        bindResizableCommentTextarea(commentInput, block);
        trackBlockSelection(commentInput, block, "comment");
        commentInput.addEventListener("input", () => {
            if (block.pendingComment) clearTimeout(block.pendingComment.timer);
            block.pendingComment = {value: commentInput.value, timer: setTimeout(() => flushComment(question.id, block), TEXT_DEBOUNCE_MS)};
        });
        commentInput.addEventListener("blur", () => flushComment(question.id, block));
        commentWrap.append(commentInput);

        const commentBtn = element("button", {type: "button", class: "chip-btn comment-toggle", "aria-expanded": String(block.commentOpen)}, "说明");
        if (disabledReason !== null) commentBtn.disabled = true;
        commentBtn.addEventListener("click", () => {
            block.commentOpen = !block.commentOpen;
            commentWrap.hidden = !block.commentOpen;
            commentBtn.setAttribute("aria-expanded", String(block.commentOpen));
            if (block.commentOpen) {
                block.syncCommentHeight?.();
                commentInput.focus();
                scrollEditableAboveDock(commentInput);
            }
        });
        row.append(commentBtn);

        if (disabledReason === null) {
            const attachBtn = element("button", {type: "button", class: "chip-btn attach"}, "附图片");
            attachBtn.addEventListener("click", () => {
                const picker = element("input", {type: "file", accept: IMAGE_TYPES.join(","), multiple: ""});
                picker.addEventListener("change", () => attachFromBlock(question.id, block, [...(picker.files ?? [])]), {once: true});
                picker.click();
            });
            row.append(attachBtn);
            bindDropAndPaste(footWrap, question.id, block);
        }

        const clearBtn = element("button", {type: "button", class: "chip-btn clear"}, "清除");
        if (disabledReason !== null) clearBtn.disabled = true;
        clearBtn.hidden = true;
        clearBtn.addEventListener("click", () => {
            if (block.pendingComment) {
                clearTimeout(block.pendingComment.timer);
                block.pendingComment = null;
            }
            const hadComment = commentInput.value.trim() !== "";
            commentInput.value = "";
            block.commentOpen = false;
            commentWrap.hidden = true;
            commentBtn.setAttribute("aria-expanded", "false");
            applyInlineSelectionToDom(block, question, new Set());
            clearBtn.hidden = true;
            post({type: "nbdev:draft", id: question.id, value: null});
            if (hadComment) post({type: "nbdev:comment", id: question.id, text: ""});
        });
        row.append(clearBtn);

        if (question.required) row.append(element("span", {class: "tag"}, "必答"));
        row.append(element("span", {class: "status", role: "status"}), element("span", {class: "images"}));

        footWrap.append(row, commentWrap);
        if (disabledReason !== null) footWrap.append(element("p", {class: "reason"}, disabledReason));
        root.append(footWrap);
    }

    function build(block: Block, question: BridgeQuestion, disabledReason: string | null): void {
        teardownInline(block);
        const {root} = block;
        root.replaceChildren(element("style", {}, STYLE));
        if (question.state === "answered") {
            const box = element("div", {class: "box", role: "group", "aria-label": `答题：${question.label}`});
            const line = element("div", {class: "foot"});
            line.append(element("span", {}, "已答："), element("span", {class: "answer"}, question.answerText ?? ""));
            box.append(line, element("p", {class: "reason"}, "要改答，在右下核对单里直接改。"));
            root.append(box);
            return;
        }
        const box = element("fieldset", {class: "box"});
        if (disabledReason !== null) box.disabled = true;
        const legend = element("legend", {}, "在这里答");
        legend.append(element("span", {class: "sr"}, `：${question.label}`));
        if (question.required) legend.append(element("span", {class: "tag"}, "必答"));
        else legend.append(element("span", {class: "tag opt-tag"}, "选答，可跳过"));
        box.append(legend);
        if (question.type === "text") {
            const textarea = element("textarea", {"aria-label": question.label, rows: "3"});
            trackBlockSelection(textarea, block, "value");
            textarea.addEventListener("input", () => {
                if (block.pendingText) clearTimeout(block.pendingText.timer);
                block.pendingText = {value: textarea.value, timer: setTimeout(() => flushText(question.id, block), TEXT_DEBOUNCE_MS)};
            });
            textarea.addEventListener("blur", () => flushText(question.id, block));
            box.append(textarea);
        } else {
            const multi = question.type === "multi";
            const options = choiceOptionsOf(question);
            const otherVal = otherValueOf(question);
            const list = element("div", {class: question.type === "confirm" ? "opts row" : "opts"});
            for (const option of options) {
                const label = element("label", {class: "opt"});
                const input = element("input", {type: multi ? "checkbox" : "radio", name: `nbdev-${question.id}`, value: option.value});
                input.addEventListener("change", () => {
                    const nextValue = readChoice(block, question);
                    post({type: "nbdev:draft", id: question.id, value: nextValue});
                    if (otherVal !== null) {
                        const wrap = block.root.querySelector<HTMLElement>(".other-wrap");
                        if (wrap) {
                            const pickedOther = Array.isArray(nextValue) ? nextValue.includes(otherVal) : nextValue === otherVal;
                            const wasHidden = wrap.hidden;
                            wrap.hidden = !pickedOther;
                            if (pickedOther) block.syncCommentHeight?.();
                            const ta = wrap.querySelector<HTMLTextAreaElement>("textarea.other-input");
                            if (pickedOther && wasHidden && ta) {
                                ta.focus();
                                scrollEditableAboveDock(ta);
                            }
                        }
                    }
                });
                const text = element("span", {}, option.label);
                if (question.recommend.includes(option.value)) text.append(element("span", {class: "rec"}, "推荐"));
                label.append(input, text);
                list.append(label);
            }
            box.append(list);
            if (otherVal !== null) {
                const otherWrap = element("div", {class: "other-wrap"});
                otherWrap.hidden = true;
                const otherInput = element("textarea", {
                    class: "other-input",
                    rows: "4",
                    "aria-label": `${question.label}：其他说明`,
                    placeholder: "请填写其他想法或补充说明（可选，可拖右下角调高）",
                });
                bindResizableCommentTextarea(otherInput, block);
                trackBlockSelection(otherInput, block, "comment");
                otherInput.addEventListener("input", () => {
                    if (block.pendingComment) clearTimeout(block.pendingComment.timer);
                    block.pendingComment = {value: otherInput.value, timer: setTimeout(() => flushComment(question.id, block), TEXT_DEBOUNCE_MS)};
                });
                otherInput.addEventListener("blur", () => flushComment(question.id, block));
                otherWrap.append(otherInput);
                box.append(otherWrap);
            }
        }
        const foot = element("div", {class: "foot"});
        foot.append(element("span", {class: "status", role: "status"}), element("span", {class: "images"}));
        if (disabledReason === null) {
            const attach = element("button", {type: "button", class: "attach"}, "附图片");
            attach.addEventListener("click", () => {
                const picker = element("input", {type: "file", accept: IMAGE_TYPES.join(","), multiple: ""});
                picker.addEventListener("change", () => attachFromBlock(question.id, block, [...(picker.files ?? [])]), {once: true});
                picker.click();
            });
            foot.append(attach);
            bindDropAndPaste(box, question.id, block);
        }
        if (question.type !== "text") {
            const clear = element("button", {type: "button", class: "clear"}, "清除 / 跳过");
            clear.addEventListener("click", () => {
                if (block.pendingComment) {
                    clearTimeout(block.pendingComment.timer);
                    block.pendingComment = null;
                }
                const otherInput = block.root.querySelector<HTMLTextAreaElement>("textarea.other-input");
                const hadComment = otherInput !== null && otherInput.value.trim() !== "";
                if (otherInput) otherInput.value = "";
                const otherWrap = block.root.querySelector<HTMLElement>(".other-wrap");
                if (otherWrap) otherWrap.hidden = true;
                post({type: "nbdev:draft", id: question.id, value: null});
                if (hadComment) post({type: "nbdev:comment", id: question.id, text: ""});
            });
            foot.append(clear);
        }
        box.append(foot);
        if (disabledReason !== null) box.append(element("p", {class: "reason"}, disabledReason));
        root.append(box);
    }

    function readRibbonSourceMeta(target: HTMLElement, question: BridgeQuestion): {desc: string; descNode: HTMLElement | null; optionDescs: Map<string, string>; hiddenNodes: HTMLElement[]} {
        const hiddenNodes: HTMLElement[] = [];
        const optionDescs = new Map<string, string>();
        let desc = "";
        let descNode: HTMLElement | null = null;

        // 找本题范围内的首标题（不进选项元素）、[data-nbdev-desc] 与 [data-nbdev-option]，由单行题条统一呈现并收起原始节点。
        for (const el of target.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")) {
            if (el.closest("[data-nbdev-question]") !== target || el.closest("[data-nbdev-option]")) continue;
            hiddenNodes.push(el);
            break;
        }
        for (const el of target.querySelectorAll<HTMLElement>("[data-nbdev-desc]")) {
            if (el.closest("[data-nbdev-question]") !== target || el.closest("[data-nbdev-option]")) continue;
            const text = el.textContent?.replace(/\s+/gu, " ").trim() ?? "";
            if (desc === "" && text !== "") {
                desc = text;
                descNode = el;
            }
            hiddenNodes.push(el);
        }
        if (question.type === "single" || question.type === "multi") {
            const optionEls = findInlineOptionElements(target, question);
            for (const [val, el] of optionEls) {
                const explicitLabel = el.getAttribute("data-nbdev-label")?.trim() ?? "";
                const rawText = el.textContent?.replace(/\s+/gu, " ").trim() ?? "";
                if (explicitLabel !== "" && rawText !== "" && rawText !== explicitLabel) {
                    optionDescs.set(val, rawText);
                }
                // 仅收起纯文字选项声明节点；包着截图、活原型或裁图卡片的容器保留给画面展示。
                if (!el.querySelector("img, figure, iframe, canvas, svg, [data-nbdev-embed], [data-nbdev-marks], [data-nbdev-crop]")) {
                    hiddenNodes.push(el);
                }
            }
        }
        return {desc, descNode, optionDescs, hiddenNodes};
    }

    function createRibbonToolIcon(kind: "comment" | "attach" | "clear"): HTMLSpanElement {
        const SVG_NS = "http://www.w3.org/2000/svg";
        const wrap = element("span", {class: "rb-tool-ico", "aria-hidden": "true"});
        const svg = document.createElementNS(SVG_NS, "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("width", "15");
        svg.setAttribute("height", "15");
        svg.setAttribute("fill", "none");
        svg.setAttribute("stroke", "currentColor");
        svg.setAttribute("stroke-width", "1.8");
        svg.setAttribute("stroke-linecap", "round");
        svg.setAttribute("stroke-linejoin", "round");
        const add = (tag: string, attrs: Record<string, string>) => {
            const node = document.createElementNS(SVG_NS, tag);
            for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
            svg.append(node);
        };
        if (kind === "comment") {
            add("path", {d: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"});
        } else if (kind === "attach") {
            add("rect", {width: "18", height: "18", x: "3", y: "3", rx: "2", ry: "2"});
            add("circle", {cx: "9", cy: "9", r: "2"});
            add("path", {d: "m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"});
        } else {
            add("path", {d: "m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"});
            add("path", {d: "M22 21H7"});
            add("path", {d: "m5 11 9 9"});
        }
        wrap.append(svg);
        return wrap;
    }

    function buildRibbon(block: Block, target: HTMLElement, question: BridgeQuestion, questionIndex: number, disabledReason: string | null): void {
        teardownInline(block);
        injectPageLayoutStyle();

        const {desc, descNode, optionDescs, hiddenNodes} = readRibbonSourceMeta(target, question);
        for (const node of hiddenNodes) node.setAttribute("data-nbdev-ribbon-hidden", "true");
        block.ribbon = {
            hiddenNodes,
            cleanup() {
                for (const node of hiddenNodes) node.removeAttribute("data-nbdev-ribbon-hidden");
            },
        };

        const {root} = block;
        root.replaceChildren(element("style", {}, RIBBON_STYLE));
        const rb = element("div", {
            class: `rb${question.state === "answered" ? " is-answered" : ""}`,
            role: "region",
            "aria-label": question.label,
            "data-nbdev-ribbon": question.id,
        });

        const head = element("div", {class: "rb-head"});
        const titleRow = element("div", {class: "rb-title-row"});
        const titleEl = element("h2", {class: "rb-title", title: question.label});
        if (!hasLeadingQuestionNumber(question.label)) {
            titleEl.append(element("span", {class: "rb-num"}, `${questionIndex + 1}.`), " ");
        }
        titleEl.append(question.label);
        titleRow.append(titleEl);
        if (question.required && question.state !== "answered") {
            titleRow.append(element("span", {class: "rb-req"}, "必答"));
        }
        head.append(titleRow);
        if (desc !== "" && question.state !== "answered") {
            if (descNode) {
                const rich = buildRibbonDescFragment(descNode, document);
                if (rich.hasChips) {
                    const p = element("p", {class: "rb-desc has-refs"});
                    p.append(rich.fragment);
                    head.append(p);
                } else {
                    head.append(element("p", {class: "rb-desc", title: rich.plainText || desc}, rich.plainText || desc));
                }
            } else {
                head.append(element("p", {class: "rb-desc", title: desc}, desc));
            }
        }
        rb.append(head);

        if (question.state === "answered") {
            const meta = element("div", {class: "rb-answered-meta"});
            meta.append(
                element("span", {}, "已答："),
                element("span", {class: "rb-answered-val"}, question.answerText ?? ""),
                element("span", {}, " · 在右下核对单直接改"),
            );
            rb.append(meta);
            root.append(rb);
            return;
        }

        const disabled = disabledReason !== null;
        const single = question.type === "single" || question.type === "confirm";
        const otherVal = otherValueOf(question);

        const optsWrap = element("div", {
            class: "rb-opts",
            ...(question.type !== "text" ? {role: single ? "radiogroup" : "group", "aria-label": question.label} : {}),
        });

        const emitRibbonChoice = (nextVal: unknown, nextSet: Set<string>): void => {
            for (const btn of optsWrap.querySelectorAll<HTMLButtonElement>("button.rb-opt")) {
                const val = btn.getAttribute("data-opt-val") ?? "";
                btn.setAttribute("aria-checked", nextSet.has(val) ? "true" : "false");
            }
            const pickedOther = otherVal !== null && (nextSet.has(otherVal) || nextSet.has(OTHER_VALUE));
            if (pickedOther) {
                block.commentOpen = true;
                const extra = root.querySelector<HTMLElement>(".rb-extra");
                const toggleBtn = root.querySelector<HTMLButtonElement>("button.comment-toggle");
                const ta = extra?.querySelector<HTMLTextAreaElement>("textarea.rb-comment-input") ?? null;
                if (extra) {
                    const wasHidden = extra.hidden;
                    extra.hidden = false;
                    toggleBtn?.setAttribute("aria-expanded", "true");
                    block.syncCommentHeight?.();
                    if (wasHidden && ta) {
                        ta.focus();
                        scrollEditableAboveDock(ta);
                    }
                }
            }
            const clearBtn = root.querySelector<HTMLButtonElement>("button.clear");
            const commentVal = root.querySelector<HTMLTextAreaElement>("textarea.rb-comment-input")?.value ?? "";
            if (clearBtn) clearBtn.setAttribute("data-empty", String(nextSet.size === 0 && commentVal.trim() === ""));
            post({type: "nbdev:draft", id: question.id, value: nextVal});
        };

        if (question.type === "text") {
            const textInput = element("textarea", {
                class: "rb-text-input rb-input",
                rows: "1",
                "aria-label": question.label,
                placeholder: "写在这里",
            });
            if (disabled) textInput.disabled = true;
            trackBlockSelection(textInput, block, "value");
            textInput.addEventListener("input", () => {
                if (block.pendingText) clearTimeout(block.pendingText.timer);
                block.pendingText = {value: textInput.value, timer: setTimeout(() => flushText(question.id, block), TEXT_DEBOUNCE_MS)};
                const clearBtn = root.querySelector<HTMLButtonElement>("button.clear");
                if (clearBtn) clearBtn.setAttribute("data-empty", String(textInput.value.trim() === ""));
            });
            textInput.addEventListener("blur", () => flushText(question.id, block));
            optsWrap.append(textInput);
        } else {
            const options = choiceOptionsOf(question);
            for (const option of options) {
                const isOther = otherVal !== null && (option.value === otherVal || option.value === OTHER_VALUE);
                const labelText = isOther && (option.label === OTHER_LABEL || option.label === "其他") ? "按我说的来" : option.label;
                const optDesc = optionDescs.get(option.value);
                const btn = element("button", {
                    type: "button",
                    class: "rb-opt",
                    role: single ? "radio" : "checkbox",
                    "aria-checked": "false",
                    "data-opt-val": option.value,
                    ...(isOther && labelText === "按我说的来" ? {"aria-label": "其他，按我说的来"} : {}),
                    ...(optDesc ? {title: optDesc} : {}),
                });
                if (disabled) btn.disabled = true;
                btn.append(element("span", {class: "rb-opt-label"}, labelText));
                if (question.recommend.includes(option.value)) {
                    btn.append(element("span", {class: "rb-rec"}, "推荐"));
                }
                btn.addEventListener("click", () => {
                    if (disabled || annotate.isModeActive()) return;
                    const currentSelected = new Set(
                        [...optsWrap.querySelectorAll<HTMLButtonElement>('button.rb-opt[aria-checked="true"]')].map((b) => b.getAttribute("data-opt-val") ?? ""),
                    );
                    if (question.type === "confirm") {
                        const boolVal = option.value === "true";
                        emitRibbonChoice(boolVal, new Set([option.value]));
                    } else if (question.type === "single") {
                        emitRibbonChoice(option.value, new Set([option.value]));
                    } else {
                        const nextSet = new Set(currentSelected);
                        if (nextSet.has(option.value)) nextSet.delete(option.value);
                        else nextSet.add(option.value);
                        emitRibbonChoice(nextSet.size === 0 ? null : [...nextSet], nextSet);
                    }
                });
                optsWrap.append(btn);
            }
        }
        rb.append(optsWrap);

        const actions = element("div", {class: "rb-actions"});
        const extra = element("div", {class: "rb-extra"});
        extra.hidden = !block.commentOpen;

        const commentInput = element("textarea", {
            class: "rb-comment-input rb-input",
            rows: "4",
            "aria-label": `${question.label}：补充说明`,
            placeholder: "补一句想法或理由（可选，可拖右下角调高）",
        });
        if (disabled) commentInput.disabled = true;
        bindResizableCommentTextarea(commentInput, block);
        trackBlockSelection(commentInput, block, "comment");
        commentInput.addEventListener("input", () => {
            if (block.pendingComment) clearTimeout(block.pendingComment.timer);
            block.pendingComment = {value: commentInput.value, timer: setTimeout(() => flushComment(question.id, block), TEXT_DEBOUNCE_MS)};
        });
        commentInput.addEventListener("blur", () => flushComment(question.id, block));

        const commentBtn = element("button", {type: "button", class: "rb-tool comment-toggle", "aria-expanded": String(block.commentOpen), "aria-label": "补一句", title: "补一句"});
        commentBtn.append(createRibbonToolIcon("comment"), element("span", {class: "rb-tool-text"}, "补一句"));
        if (disabled) commentBtn.disabled = true;
        commentBtn.addEventListener("click", () => {
            block.commentOpen = !block.commentOpen;
            extra.hidden = !block.commentOpen;
            commentBtn.setAttribute("aria-expanded", String(block.commentOpen));
            if (block.commentOpen) {
                block.syncCommentHeight?.();
                commentInput.focus();
                scrollEditableAboveDock(commentInput);
            }
        });
        actions.append(commentBtn);

        if (!disabled) {
            const attachBtn = element("button", {type: "button", class: "rb-tool attach", "aria-label": "附图", title: "附图"});
            attachBtn.append(createRibbonToolIcon("attach"), element("span", {class: "rb-tool-text"}, "附图"));
            attachBtn.addEventListener("click", () => {
                const picker = element("input", {type: "file", accept: IMAGE_TYPES.join(","), multiple: ""});
                picker.addEventListener("change", () => attachFromBlock(question.id, block, [...(picker.files ?? [])]), {once: true});
                picker.click();
            });
            actions.append(attachBtn);
            bindDropAndPaste(rb, question.id, block);
        }

        const clearBtn = element("button", {type: "button", class: "rb-tool clear", "data-empty": "true", "aria-label": "清除", title: "清除"});
        clearBtn.append(createRibbonToolIcon("clear"), element("span", {class: "rb-tool-text"}, "清除"));
        if (disabled) clearBtn.disabled = true;
        clearBtn.addEventListener("click", () => {
            if (block.pendingText) {
                clearTimeout(block.pendingText.timer);
                block.pendingText = null;
            }
            if (block.pendingComment) {
                clearTimeout(block.pendingComment.timer);
                block.pendingComment = null;
            }
            const textEl = optsWrap.querySelector<HTMLTextAreaElement>("textarea.rb-text-input");
            if (textEl) textEl.value = "";
            const hadComment = commentInput.value.trim() !== "";
            commentInput.value = "";
            block.commentOpen = false;
            extra.hidden = true;
            commentBtn.setAttribute("aria-expanded", "false");
            for (const btn of optsWrap.querySelectorAll<HTMLButtonElement>("button.rb-opt")) {
                btn.setAttribute("aria-checked", "false");
            }
            clearBtn.setAttribute("data-empty", "true");
            post({type: "nbdev:draft", id: question.id, value: null});
            if (hadComment) post({type: "nbdev:comment", id: question.id, text: ""});
        });
        actions.append(clearBtn);
        rb.append(actions);

        const extraMeta = element("div", {class: "rb-extra-meta"});
        const imagesSpan = element("span", {class: "rb-meta images"});
        const statusSpan = element("span", {class: "rb-meta status", role: "status"});
        extraMeta.append(imagesSpan, statusSpan);
        extra.append(commentInput, extraMeta);
        rb.append(extra);

        if (disabledReason !== null) {
            const reasonEl = element("p", {class: "rb-desc", style: "grid-column:1/-1"}, disabledReason);
            rb.append(reasonEl);
        }
        root.append(rb);
    }

    function readChoice(block: Block, question: BridgeQuestion): unknown {
        const checked = [...block.root.querySelectorAll<HTMLInputElement>("input:checked")].map((input) => input.value);
        if (question.type === "multi") return checked.length === 0 ? null : checked;
        if (checked.length === 0) return null;
        return question.type === "confirm" ? checked[0] === "true" : checked[0];
    }

    function sync(block: Block, question: BridgeQuestion): void {
        block.host.dataset.theme = currentContext.theme;
        if (question.state === "answered") return;
        const {root} = block;
        if (block.ribbonMode) {
            const selected = readSelectedSet(question);
            const otherVal = otherValueOf(question);
            const pickedOther = otherVal !== null && (selected.has(otherVal) || selected.has(OTHER_VALUE));
            if (question.type === "text") {
                const ta = root.querySelector<HTMLTextAreaElement>("textarea.rb-text-input");
                const value = typeof question.value === "string" ? question.value : "";
                if (ta && root.activeElement !== ta && block.pendingText === null && ta.value !== value) ta.value = value;
            } else {
                for (const btn of root.querySelectorAll<HTMLButtonElement>("button.rb-opt")) {
                    const val = btn.getAttribute("data-opt-val") ?? "";
                    btn.setAttribute("aria-checked", selected.has(val) ? "true" : "false");
                }
            }
            const comment = typeof question.comment === "string" ? question.comment : "";
            const extra = root.querySelector<HTMLElement>(".rb-extra");
            const commentBtn = root.querySelector<HTMLButtonElement>("button.comment-toggle");
            const commentInput = extra?.querySelector<HTMLTextAreaElement>("textarea.rb-comment-input") ?? null;
            if (commentInput) {
                commentInput.placeholder = pickedOther ? "写下你的想法，按你说的来…" : "补一句想法或理由（可选，可拖右下角调高）";
                if (root.activeElement !== commentInput && block.pendingComment === null && commentInput.value !== comment) {
                    commentInput.value = comment;
                }
            }
            const hasImages = (question.attachments ?? 0) > 0;
            const shouldOpen = block.commentOpen || pickedOther || comment.trim() !== "" || hasImages;
            block.commentOpen = shouldOpen;
            if (extra) extra.hidden = !shouldOpen;
            if (shouldOpen) block.syncCommentHeight?.();
            commentBtn?.setAttribute("aria-expanded", String(shouldOpen));
            const clearBtn = root.querySelector<HTMLButtonElement>("button.clear");
            const hasText = question.type === "text" && typeof question.value === "string" && question.value.trim() !== "";
            const isEmpty = (question.type === "text" ? !hasText : selected.size === 0) && comment.trim() === "";
            if (clearBtn) clearBtn.setAttribute("data-empty", String(isEmpty));
            const images = root.querySelector(".images");
            if (images) images.textContent = hasImages ? `已附 ${question.attachments} 张图` : "";
            return;
        }
        if (block.inlineMode && block.inline) {
            const selected = readSelectedSet(question);
            applyInlineSelectionToDom(block, question, selected);
            const otherVal = otherValueOf(question);
            const pickedOther = otherVal !== null && (selected.has(otherVal) || selected.has(OTHER_VALUE));
            const comment = typeof question.comment === "string" ? question.comment : "";
            const commentWrap = root.querySelector<HTMLElement>(".inline-comment");
            const commentBtn = root.querySelector<HTMLButtonElement>("button.comment-toggle");
            const commentInput = commentWrap?.querySelector<HTMLTextAreaElement>("textarea.other-input") ?? null;
            if (commentInput && root.activeElement !== commentInput && block.pendingComment === null && commentInput.value !== comment) {
                commentInput.value = comment;
            }
            const shouldOpen = block.commentOpen || pickedOther || comment.trim() !== "";
            block.commentOpen = shouldOpen;
            if (commentWrap) commentWrap.hidden = !shouldOpen;
            if (shouldOpen) block.syncCommentHeight?.();
            commentBtn?.setAttribute("aria-expanded", String(shouldOpen));
            const clear = root.querySelector<HTMLButtonElement>("button.clear");
            if (clear) clear.hidden = selected.size === 0 && comment.trim() === "";
            const status = root.querySelector(".status");
            if (status) {
                status.className = question.changed ? "status changed" : "status";
                status.textContent = question.changed ? "已选" : "";
            }
            const images = root.querySelector(".images");
            if (images) images.textContent = (question.attachments ?? 0) > 0 ? `已附 ${question.attachments} 张图` : "";
            return;
        }
        if (question.type === "text") {
            const textarea = root.querySelector("textarea");
            const value = typeof question.value === "string" ? question.value : "";
            if (textarea && root.activeElement !== textarea && block.pendingText === null && textarea.value !== value) textarea.value = value;
        } else {
            const selected = readSelectedSet(question);
            for (const input of root.querySelectorAll<HTMLInputElement>("input")) input.checked = selected.has(input.value);
            const otherVal = otherValueOf(question);
            const otherWrap = root.querySelector<HTMLElement>(".other-wrap");
            if (otherVal !== null && otherWrap) {
                const pickedOther = selected.has(otherVal) || selected.has(OTHER_VALUE);
                otherWrap.hidden = !pickedOther;
                const otherInput = otherWrap.querySelector<HTMLTextAreaElement>("textarea.other-input");
                const comment = typeof question.comment === "string" ? question.comment : "";
                if (otherInput && root.activeElement !== otherInput && block.pendingComment === null && otherInput.value !== comment) {
                    otherInput.value = comment;
                }
                if (pickedOther) block.syncCommentHeight?.();
            }
            const clear = root.querySelector<HTMLButtonElement>("button.clear");
            if (clear) clear.hidden = selected.size === 0;
        }
        const status = root.querySelector(".status");
        if (status) {
            status.className = question.changed ? "status changed" : "status";
            status.textContent = question.changed ? "已填，还没提交：在右下核对单提交" : "";
        }
        const images = root.querySelector(".images");
        if (images) images.textContent = (question.attachments ?? 0) > 0 ? `已附 ${question.attachments} 张图片，在右下核对单看` : "";
    }

    function applyState(message: Extract<ShellMessage, {type: "nbdev:state"}>): void {
        currentQuestions = message.questions;
        currentDisabledReason = message.disabledReason;
        ensureDockBottomSpace();
        if (typeof message.note === "string") currentNote = message.note;
        if (typeof message.noteAttachments === "number") currentNoteAttachments = message.noteAttachments;
        if (Array.isArray(message.annotations)) currentAnnotations = message.annotations;
        if (Array.isArray(message.submittedAnnotations)) currentSubmittedAnnotations = message.submittedAnnotations;
        if (typeof message.canAnnotate === "boolean") currentCanAnnotate = message.canAnnotate;

        const ownDraft = currentAnnotations.filter((ann) => ann.target.page === currentSubpage);
        const ownSubmitted = currentSubmittedAnnotations.filter((ann) => ann.target.page === currentSubpage);
        annotate.setAnnotations(ownDraft, ownSubmitted, currentCanAnnotate);
        agentMarks.setDraftAnnotations(ownDraft, currentCanAnnotate);
        for (const [iframe, info] of [...embeddedIframes]) {
            if (!iframe.isConnected) {
                embeddedIframes.delete(iframe);
                continue;
            }
            syncChildState(iframe, info.subpage);
        }

        const seen = new Set<string>();
        const pageQuestionOrder = [...document.querySelectorAll<HTMLElement>("[data-nbdev-question]")].map((el) => el.getAttribute("data-nbdev-question") ?? "");
        for (const question of message.questions) {
            const target = questionElement(question.id);
            if (!target || isCustomUi(target)) continue;
            seen.add(question.id);
            const ribbonMode = target.closest<HTMLElement>("[data-nbdev-layout]")?.getAttribute("data-nbdev-layout") === "ribbon";
            const block = blockFor(question.id, target, ribbonMode);
            const inlineOptionEls = ribbonMode ? new Map<string, HTMLElement>() : findInlineOptionElements(target, question);
            const inlineMode = !ribbonMode && inlineOptionEls.size > 0;
            const inlineKeys = inlineMode ? [...inlineOptionEls.keys()] : [];
            const domIndex = Math.max(0, pageQuestionOrder.indexOf(question.id));
            const shape = JSON.stringify([ribbonMode, domIndex, question.type, question.label, question.options, question.recommend, question.required, question.state, question.answerText, message.disabledReason, inlineKeys]);
            if (block.shape !== shape) {
                if (block.pendingText) clearTimeout(block.pendingText.timer);
                if (block.pendingComment) clearTimeout(block.pendingComment.timer);
                block.pendingText = null;
                block.pendingComment = null;
                block.ribbonMode = ribbonMode;
                block.inlineMode = inlineMode;
                if (ribbonMode) {
                    buildRibbon(block, target, question, domIndex, message.disabledReason);
                } else if (inlineMode) {
                    buildInlineOptions(block, target, question, inlineOptionEls, message.disabledReason);
                } else {
                    build(block, question, message.disabledReason);
                }
                block.shape = shape;
            }
            sync(block, question);
        }
        for (const [id, block] of blocks) {
            if (seen.has(id)) continue;
            if (block.pendingText) clearTimeout(block.pendingText.timer);
            if (block.pendingComment) clearTimeout(block.pendingComment.timer);
            teardownInline(block);
            block.host.remove();
            blocks.delete(id);
        }
        notifyDraft();
    }

    function applyContext(context: BridgeContext): void {
        currentContext = {
            theme: context.theme === "dark" ? "dark" : "light",
            workId: typeof context.workId === "string" ? context.workId : "",
            taskId: typeof context.taskId === "string" ? context.taskId : null,
            artifactId: typeof context.artifactId === "string" ? context.artifactId : "",
            version: typeof context.version === "number" ? context.version : null,
            devUrls: Array.isArray(context.devUrls) ? context.devUrls.filter((entry): entry is string => typeof entry === "string") : [],
        };
        document.documentElement.dataset.nbAppearance = currentContext.theme;
        for (const block of blocks.values()) block.host.dataset.theme = currentContext.theme;
        annotate.setTheme(currentContext.theme);
        agentMarks.setTheme(currentContext.theme);
        labEmbed.setTheme(currentContext.theme);
        notifyContext();
    }

    function reveal(id: string): void {
        const target = questionElement(id);
        if (!target) return;
        target.scrollIntoView({block: "start", behavior: "smooth"});
        const box = blocks.get(id)?.root.querySelector(".box, .rb");
        if (box) {
            box.classList.remove("flash");
            void (box as HTMLElement).offsetWidth;
            box.classList.add("flash");
            return;
        }
        if (typeof target.animate === "function") {
            target.animate(
                [{boxShadow: "0 0 0 4px rgba(11, 99, 197, 0.45)"}, {boxShadow: "0 0 0 4px rgba(11, 99, 197, 0)"}],
                {duration: 1400, easing: "ease-out"},
            );
        }
    }

    function revealAnnotation(id: string): void {
        if (annotate.reveal(id)) return;
        const target = currentAnnotations.find((ann) => ann.id === id) ?? currentSubmittedAnnotations.find((ann) => ann.id === id);
        if (!target?.target.page) return;
        for (const [iframe, info] of embeddedIframes) {
            if (info.subpage !== target.target.page) continue;
            if (typeof iframe.scrollIntoView === "function") iframe.scrollIntoView({block: "center", behavior: "smooth"});
            iframe.contentWindow?.postMessage({type: "nbdev:reveal-annotation", id} satisfies ShellMessage, "*");
            return;
        }
    }

    // ---------- 同产物交互原型内嵌（t25） ----------

    function escapeAttr(value: string): string {
        return value.replace(/&/gu, "&amp;").replace(/"/gu, "&quot;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
    }

    function injectBaseHref(html: string, baseHref: string): string {
        if (/<base\b/iu.test(html)) return html;
        const baseTag = `<base href="${escapeAttr(baseHref)}">`;
        const headMatch = /<head(\s[^>]*)?>/iu.exec(html);
        if (headMatch) {
            const insertAt = headMatch.index + headMatch[0].length;
            return `${html.slice(0, insertAt)}\n${baseTag}${html.slice(insertAt)}`;
        }
        const htmlMatch = /<html(\s[^>]*)?>/iu.exec(html);
        if (htmlMatch) {
            const insertAt = htmlMatch.index + htmlMatch[0].length;
            return `${html.slice(0, insertAt)}\n<head>${baseTag}</head>${html.slice(insertAt)}`;
        }
        return `${baseTag}\n${html}`;
    }

    function normalizeHeight(value: number | string | null | undefined): string {
        if (typeof value === "number" && Number.isFinite(value) && value > 0) return `${value}px`;
        if (typeof value === "string") {
            const trimmed = value.trim();
            if (/^\d+(?:\.\d+)?$/u.test(trimmed)) return `${trimmed}px`;
            if (trimmed !== "") return trimmed;
        }
        return "520px";
    }

    function resolveEmbedUrl(relativePath: string): string {
        const trimmed = relativePath.trim();
        if (trimmed === "" || /^[a-z][a-z0-9+.-]*:/iu.test(trimmed) || trimmed.startsWith("//") || trimmed.includes("\\") || trimmed.includes("\0")) {
            throw new Error(`embed 只接受同产物的相对路径：${relativePath}`);
        }
        const base = new URL(document.baseURI);
        const resolved = new URL(trimmed, base);
        if (resolved.origin !== base.origin) {
            throw new Error(`embed 目标不能跨源：${relativePath}`);
        }
        const prefixMatch = /^\/a\/[^/]+\//u.exec(base.pathname);
        if (prefixMatch && !resolved.pathname.startsWith(prefixMatch[0])) {
            throw new Error(`embed 目标超出了当前产物来源：${relativePath}`);
        }
        return resolved.href;
    }

    function allocateSubpageKey(relativePath: string): string {
        const clean = relativePath.trim().replace(/^\.\//u, "");
        const count = (usedSubpages.get(clean) ?? 0) + 1;
        usedSubpages.set(clean, count);
        return count === 1 ? clean : `${clean}#${count}`;
    }

    async function embed(targetEl: HTMLElement, relativePath: string, options: EmbedOptions = {}): Promise<HTMLIFrameElement> {
        const targetUrl = resolveEmbedUrl(relativePath);
        const response = await fetch(targetUrl);
        if (!response.ok) {
            const message = `无法载入内嵌原型 ${relativePath}（HTTP ${response.status}）`;
            targetEl.replaceChildren(element("div", {
                style: "padding:12px 14px;border:1px solid #d9b8b4;border-radius:8px;background:#fdf4f2;color:#9f2c20;font:13px/1.5 system-ui,sans-serif;",
            }, message));
            throw new Error(message);
        }
        const html = await response.text();
        const prepared = injectEmbedHighlightScaffold(injectBaseHref(html, targetUrl));
        const iframe = element("iframe", {
            sandbox: "allow-scripts allow-forms allow-popups",
            referrerpolicy: "no-referrer",
            title: options.title ?? targetEl.getAttribute("data-title") ?? relativePath,
        });
        if (options.className) iframe.className = options.className;
        iframe.style.width = "100%";
        iframe.style.height = normalizeHeight(options.height ?? targetEl.getAttribute("data-height"));
        iframe.style.border = "0";
        iframe.style.display = "block";
        iframe.srcdoc = prepared;
        targetEl.setAttribute("data-nbdev-embed-mounted", "true");
        targetEl.replaceChildren(iframe);
        const subpage = allocateSubpageKey(relativePath);
        embeddedIframes.set(iframe, {subpage, hostEl: targetEl, highlighted: false});
        iframe.addEventListener("load", () => {
            refHighlight.notifyCanvasReady();
        });
        return iframe;
    }

    function autoMountEmbeds(): void {
        const nodes = document.querySelectorAll<HTMLElement>("[data-nbdev-embed]");
        for (const node of nodes) {
            if (node.getAttribute("data-nbdev-embed-mounted") === "true") continue;
            const path = node.getAttribute("data-nbdev-embed");
            if (!path || path.trim() === "") continue;
            node.setAttribute("data-nbdev-embed-mounted", "true");
            void embed(node, path).catch((error: unknown) => {
                console.warn("nbdev.embed 自动挂载失败：", error);
            });
        }
    }

    function findEmbeddedEntry(source: MessageEventSource | null): {iframe: HTMLIFrameElement; subpage: string} | null {
        if (!source) return null;
        for (const [iframe, info] of [...embeddedIframes]) {
            if (!iframe.isConnected) {
                embeddedIframes.delete(iframe);
                continue;
            }
            if (iframe.contentWindow === source) return {iframe, subpage: info.subpage};
        }
        return null;
    }

    // ---------- `window.nbdev` SDK ----------

    const contextProxy: Readonly<BridgeContext> = Object.defineProperties({} as BridgeContext, {
        theme: {enumerable: true, get: () => currentContext.theme},
        workId: {enumerable: true, get: () => currentContext.workId},
        taskId: {enumerable: true, get: () => currentContext.taskId},
        artifactId: {enumerable: true, get: () => currentContext.artifactId},
        version: {enumerable: true, get: () => currentContext.version},
        devUrls: {enumerable: true, get: () => [...currentContext.devUrls]},
    });

    const sdk: NbdevSdk = {
        get context() {
            return contextProxy;
        },
        onContextChange(fn) {
            contextListeners.add(fn);
            return () => {
                contextListeners.delete(fn);
            };
        },
        draft: {
            set(questionId: string, value: unknown) {
                if (inFrame) {
                    post({type: "nbdev:draft", id: questionId, value});
                    return;
                }
                if (value === null || value === undefined || (Array.isArray(value) && value.length === 0) || (typeof value === "string" && value.trim() === "")) {
                    delete localValues[questionId];
                } else {
                    localValues[questionId] = value;
                }
                notifyDraft();
            },
            comment(questionId: string, text: string) {
                const normalized = String(text ?? "");
                if (inFrame) {
                    post({type: "nbdev:comment", id: questionId, text: normalized});
                    return;
                }
                localComments[questionId] = normalized;
                notifyDraft();
            },
            attach(questionId: string | null, file: Blob, name?: string) {
                return attachImage(questionId, file, name);
            },
            getState: snapshotDraft,
            onChange(fn) {
                draftListeners.add(fn);
                return () => {
                    draftListeners.delete(fn);
                };
            },
        },
        stage: {
            openFullscreen(relativePath: string, title?: string) {
                if (typeof relativePath !== "string" || relativePath.trim() === "") return;
                post({type: "nbdev:stage-fullscreen", path: relativePath.trim(), ...(title ? {title} : {})});
            },
        },
        embed,
        embedLab: labEmbed.embedLab,
    };

    pageGlobal.nbdev = sdk;

    window.addEventListener("message", (event) => {
        const data = event.data as ShellMessage | PageMessage | null;
        if (typeof data !== "object" || data === null) return;

        if (inFrame && event.source === window.parent) {
            if (data.type === "nbdev:state" && Array.isArray(data.questions)) applyState(data);
            else if (data.type === "nbdev:reveal" && typeof data.id === "string") reveal(data.id);
            else if (data.type === "nbdev:context" && typeof data.context === "object" && data.context !== null) applyContext(data.context);
            else if (data.type === "nbdev:subpage") {
                currentSubpage = typeof data.page === "string" && data.page.trim() !== "" ? data.page.trim() : null;
                if (currentSubpage !== null) clearDockBottomSpace();
                annotate.refresh();
            } else if (data.type === "nbdev:annotate-mode") {
                annotate.setMode(data.active === true, data.focus === true, data.silent === true);
                const nextAnnotateActive = annotate.isModeActive();
                labEmbed.setAnnotateMode(nextAnnotateActive);
                for (const [iframe] of embeddedIframes) {
                    iframe.contentWindow?.postMessage({type: "nbdev:annotate-mode", active: nextAnnotateActive, silent: true} satisfies ShellMessage, "*");
                }
            } else if (data.type === "nbdev:lab-status") {
                labEmbed.handleLabStatus(data);
                for (const [iframe] of embeddedIframes) {
                    iframe.contentWindow?.postMessage(data, "*");
                }
            } else if (data.type === "nbdev:reveal-annotation" && typeof data.id === "string") {
                revealAnnotation(data.id);
            } else if (data.type === "nbdev:close-layer") {
                pageLayers.closeTop();
            } else if (data.type === "nbdev:lightbox-closed") {
                lightboxOpen = false;
                lightboxTrigger.restoreFocus();
                for (const [iframe] of embeddedIframes) {
                    iframe.contentWindow?.postMessage({type: "nbdev:lightbox-closed"} satisfies ShellMessage, "*");
                }
            } else if (data.type === "nbdev:attach-inserted") {
                applyAttachInserted(data);
            } else if (data.type === "nbdev:ref-highlight") {
                refHighlight.activateExternal(data);
            }
            return;
        }

        const child = findEmbeddedEntry(event.source);
        if (!child) return;
        const rawChildMsg = data as unknown as {type?: unknown; requestId?: unknown; matchedCount?: unknown};
        if (rawChildMsg.type === "nb-lab:highlight-result") {
            refHighlight.handleHighlightResult({
                ...(typeof rawChildMsg.requestId === "string" ? {requestId: rawChildMsg.requestId} : {}),
                matchedCount: typeof rawChildMsg.matchedCount === "number" && Number.isFinite(rawChildMsg.matchedCount) ? rawChildMsg.matchedCount : 0,
            });
            return;
        }
        if (rawChildMsg.type === "nb-lab:escape") {
            refHighlight.handleChildEscape();
            return;
        }
        if (data.type === "nbdev:ready") {
            child.iframe.contentWindow?.postMessage({type: "nbdev:subpage", page: child.subpage} satisfies ShellMessage, "*");
            child.iframe.contentWindow?.postMessage({type: "nbdev:context", context: snapshotContext()} satisfies ShellMessage, "*");
            syncChildState(child.iframe, child.subpage);
            if (annotate.isModeActive()) {
                child.iframe.contentWindow?.postMessage({type: "nbdev:annotate-mode", active: true, silent: true} satisfies ShellMessage, "*");
            }
            refHighlight.notifyCanvasReady();
            return;
        }
        if (data.type === "nbdev:annotation-add") {
            post({
                type: "nbdev:annotation-add",
                annotation: {...data.annotation, target: {...data.annotation.target, page: data.annotation.target.page ?? child.subpage}},
            });
            return;
        }
        if (data.type === "nbdev:annotation-status") {
            post({type: "nbdev:annotation-status", page: data.page ?? child.subpage, missingIds: data.missingIds});
            return;
        }
        if (data.type === "nbdev:layers") {
            pageLayers.setChild(child.iframe, data.count);
            return;
        }
        if (data.type === "nbdev:annotate-exit") {
            annotate.setMode(false);
            post(data);
            return;
        }
        if (data.type === "nbdev:lightbox-open") {
            post({
                type: "nbdev:lightbox-open",
                gallery: data.gallery.map((item) => ({...item, page: item.page ?? child.subpage})),
                activeIndex: data.activeIndex,
            });
            return;
        }
        if (data.type === "nbdev:draft" || data.type === "nbdev:comment" || data.type === "nbdev:stage-fullscreen" || data.type === "nbdev:annotation-update" || data.type === "nbdev:annotation-remove" || data.type === "nbdev:lab-ensure" || data.type === "nbdev:lab-fullscreen") {
            post(data);
        } else if (data.type === "nbdev:attach" && data.data instanceof ArrayBuffer) {
            post(data, [data.data]);
        }
    });

    if (inFrame) {
        window.addEventListener("resize", () => {
            for (const block of blocks.values()) block.syncCommentHeight?.();
        });
        window.addEventListener("pagehide", () => {
            for (const [id, block] of blocks) {
                flushText(id, block);
                flushComment(id, block);
            }
        });
        document.addEventListener("focusin", (event) => {
            const path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
            const first = path[0];
            if (first instanceof HTMLElement) scrollEditableAboveDock(first);
        });
        window.addEventListener("error", (event) => {
            const msg = event.message || (event.error instanceof Error ? event.error.message : "");
            if (msg) reportPageError(msg);
        });
        window.addEventListener("unhandledrejection", (event) => {
            const reason = event.reason;
            const msg = reason instanceof Error ? reason.message : typeof reason === "string" ? reason : "";
            if (msg) reportPageError(msg);
        });
        post({type: "nbdev:ready"});
        pageLayers.init();
    }

    installSubpageHighlightReceiver(window);
    lightboxTrigger.init();
    refHighlight.init();
    const onDomReady = () => {
        if (document.querySelector("details[data-nbdev-archive]")) injectPageLayoutStyle();
        refHighlight.scanAndEnhance();
        autoMountEmbeds();
        labEmbed.scanAndMount();
        mountDeclarativeCrops();
        void agentMarks.init().then(() => lightboxTrigger.refreshZoomableHints());
        lightboxTrigger.refreshZoomableHints();
    };
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", onDomReady, {once: true});
    } else {
        onDomReady();
    }

    if (typeof CustomEvent === "function") {
        window.dispatchEvent(new CustomEvent("nbdev:sdk-ready", {detail: sdk}));
    }
})();
