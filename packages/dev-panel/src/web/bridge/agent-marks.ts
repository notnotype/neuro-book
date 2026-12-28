import type {AnswerAnnotation} from "../../core/annotations.js";
import {computeMarksNumbering, validateMarksDocument, type CategorySummary, type MarksDocument, type NumberedAgentMark} from "../../core/marks.js";
import {applyCropGeometry, computeMarkCropBox, injectCropStyles} from "./crop.js";
import {layoutMarkLabels, type LabelLayoutItem} from "./marks-layout.js";
import type {BridgeAnnotationInput} from "./protocol.js";
import {buildElementSelector} from "./selector.js";

/**
 * 页面里 Agent 标注（`<figure data-nbdev-marks="chat.marks.json">`）的自动渲染、分类开关、
 * 标签自动避让、旁侧列表悬停联动与一键回复（“回一句”或点“不改”）（t27 阶段 3）。
 *
 * 页面不再需要手写任何画框样式与联动脚本：只要放 `<figure data-nbdev-marks="..."><img ...></figure>`，
 * 其余全部由桥接脚本在载入后完成。标注框本身 `pointer-events: none`，不抢阶段 4 点击图片放大的交互；
 * 标签按钮与旁侧列表项可点，点击即就地弹出轻回复气泡，写入同一套草稿标注（带编号如“红7”）。
 */

export type AgentMarksCallbacks = {
    onReply: (annotation: BridgeAnnotationInput) => void;
    onRemoveReply: (id: string) => void;
    isAnnotateMode: () => boolean;
    /** 回复标注的浮层开了或关了。 */
    onReplyChange?: () => void;
};

export type ImageAgentMarksSnapshot = {
    marks: NumberedAgentMark[];
    hiddenCategories: string[];
};

/** 从 `data-nbdev-marks-view="cards"` 局部大图卡打开整屏原图时提供的元信息（t29 第 2 批）。 */
export type CardLightboxMeta = {
    sourceImg: HTMLImageElement;
    caption: string | null;
    marks: NumberedAgentMark[];
    hiddenCategories: string[];
    partnerImg: HTMLImageElement | null;
    partnerRole: "left" | "right" | null;
    focusMarkId: string;
};

export type AgentMarksController = {
    init: () => Promise<void>;
    setDraftAnnotations: (annotations: readonly AnswerAnnotation[], canAnnotate: boolean) => void;
    setTheme: (theme: "light" | "dark") => void;
    isReplyOpen: () => boolean;
    closeReply: () => void;
    getMarksForImage: (img: HTMLImageElement) => ImageAgentMarksSnapshot | null;
    getCardLightboxMeta: (img: HTMLImageElement) => CardLightboxMeta | null;
    toggleCategory: (categoryId: string) => void;
    relayoutAll: () => void;
};

type MountedFigure = {
    figure: HTMLElement;
    file: string;
    img: HTMLImageElement;
    layoutEl: HTMLDivElement;
    stageEl: HTMLDivElement;
    overlayEl: HTMLDivElement;
    svgEl: SVGSVGElement;
    listEl: HTMLOListElement | null;
    marks: NumberedAgentMark[];
    boxById: Map<string, HTMLDivElement>;
    labelById: Map<string, HTMLButtonElement>;
    itemById: Map<string, HTMLLIElement>;
    hasList: boolean;
};

type MountedCardEntry = {
    cardEl: HTMLElement;
    disagreeBtn: HTMLButtonElement;
    noteHost: HTMLDivElement;
    noteTextEl: HTMLSpanElement;
    primaryFigure: {img: HTMLImageElement};
    primaryMark: NumberedAgentMark;
    matchMarkIds: string[];
};

const PAGE_STYLE = `
.nbdev-mk-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 0 0 16px;
    font: 13px/1.45 -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif;
}
.nbdev-mk-toggle {
    display: inline-flex;
    align-items: baseline;
    gap: 8px;
    padding: 7px 12px;
    border-radius: 8px;
    border: 1px solid rgba(128, 120, 108, 0.28);
    background: var(--nb-mk-surface, rgba(255, 255, 255, 0.85));
    color: var(--nb-mk-ink, #1f1d19);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: opacity 140ms ease, background-color 140ms ease, border-color 140ms ease;
}
.nbdev-mk-toggle:hover {
    border-color: var(--nb-c);
}
.nbdev-mk-toggle:focus-visible {
    outline: 2px solid var(--nb-c);
    outline-offset: 2px;
}
.nbdev-mk-toggle[aria-pressed="false"] {
    opacity: 0.42;
}
.nbdev-mk-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--nb-c);
    flex: none;
    align-self: center;
}
.nbdev-mk-toggle-head {
    font-weight: 600;
    color: var(--nb-c);
    font-variant-numeric: tabular-nums;
}
.nbdev-mk-toggle-desc {
    font-size: 12px;
    color: var(--nb-mk-muted, #625c52);
}
[data-nb-appearance="dark"] .nbdev-mk-toggle {
    --nb-mk-surface: rgba(34, 35, 38, 0.9);
    --nb-mk-ink: #eceae4;
    --nb-mk-muted: #a29d93;
}
[data-nb-appearance="dark"] .nbdev-mk-toggle-head,
[data-nb-appearance="dark"] .nbdev-mk-suggestion {
    color: color-mix(in srgb, var(--nb-c) 64%, #ffffff);
}
figure[data-nbdev-marks] {
    margin: 0;
}
.nbdev-mk-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 18px;
    align-items: start;
}
.nbdev-mk-layout.has-list:not(.is-stacked):not(.is-portrait) {
    grid-template-columns: minmax(0, 1fr) minmax(260px, 320px);
}
.nbdev-mk-layout.has-list.is-portrait:not(.is-stacked) {
    grid-template-columns: clamp(220px, 52%, 420px) minmax(240px, 1fr);
}
.nbdev-mk-layout.has-list.is-stacked .nbdev-mk-list {
    display: grid;
    grid-template-columns: repeat(var(--nb-mk-cols, 1), minmax(0, 1fr));
    gap: 8px 20px;
    padding-top: 10px;
    border-top: 1px solid var(--nb-mk-line, rgba(128, 120, 108, 0.22));
}
.nbdev-mk-layout.has-list.is-stacked .nbdev-mk-item {
    border-top: 0;
    padding: 6px 8px;
}
.nbdev-mk-stage {
    position: relative;
    display: block;
    width: 100%;
    line-height: 0;
    border-radius: 8px;
    overflow: hidden;
    box-shadow: 0 0 0 1px rgba(128, 120, 108, 0.24);
}
.nbdev-mk-stage > img {
    display: block;
    width: 100%;
    height: auto;
}
.nbdev-mk-overlay {
    position: absolute;
    inset: 0;
    pointer-events: none;
    font: 12px/1.3 -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif;
}
.nbdev-mk-leaders {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    overflow: visible;
}
.nbdev-mk-box {
    position: absolute;
    box-sizing: border-box;
    border: 2px dashed var(--nb-c);
    border-radius: 6px;
    pointer-events: none;
    transition: background-color 120ms ease, border-style 120ms ease;
}
.nbdev-mk-box.is-hot {
    border-style: solid;
    background: color-mix(in srgb, var(--nb-c) 16%, transparent);
    z-index: 6;
}
.nbdev-mk-box.is-hidden,
.nbdev-mk-label.is-hidden,
.nbdev-mk-item.is-hidden {
    display: none !important;
}
.nbdev-mk-label {
    position: absolute;
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding: 0 7px;
    border: 0;
    border-radius: 5px;
    background: var(--nb-c);
    color: #fff;
    font: 600 12px/1 -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;
    z-index: 8;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.24);
    transition: transform 110ms ease, filter 110ms ease, box-shadow 110ms ease;
}
.nbdev-mk-label:hover,
.nbdev-mk-label.is-hot {
    z-index: 12;
    filter: brightness(1.08);
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.28);
}
.nbdev-mk-label:focus-visible {
    outline: 2px solid #fff;
    outline-offset: 1px;
    box-shadow: 0 0 0 4px var(--nb-c);
    z-index: 14;
}
.nbdev-mk-label.is-compact .nbdev-mk-text {
    display: none;
}
.nbdev-mk-label.is-replied {
    box-shadow: 0 0 0 2px #fff, 0 0 0 4px var(--nb-c);
}
.nbdev-mk-replied-dot {
    display: none;
    font-size: 10px;
    line-height: 1;
}
.nbdev-mk-label.is-replied .nbdev-mk-replied-dot {
    display: inline;
}
.nbdev-mk-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    font: 13.5px/1.5 -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif;
    color: var(--nb-mk-ink, #1f1d19);
}
[data-nb-appearance="dark"] .nbdev-mk-list {
    --nb-mk-ink: #eceae4;
    --nb-mk-muted: #a29d93;
    --nb-mk-line: rgba(255, 255, 255, 0.1);
    --nb-mk-hover: rgba(255, 255, 255, 0.06);
}
.nbdev-mk-item {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 8px 8px;
    border-top: 1px solid var(--nb-mk-line, rgba(128, 120, 108, 0.22));
    border-radius: 6px;
    cursor: pointer;
    transition: background-color 120ms ease;
}
.nbdev-mk-item:first-child {
    border-top: 0;
}
.nbdev-mk-item:hover,
.nbdev-mk-item.is-hot {
    background: var(--nb-mk-hover, rgba(128, 120, 108, 0.1));
}
.nbdev-mk-item:focus-visible {
    outline: 2px solid var(--nb-c);
    outline-offset: -2px;
}
.nbdev-mk-badge {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 32px;
    height: 22px;
    padding: 0 7px;
    border-radius: 5px;
    background: var(--nb-c);
    color: #fff;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1;
    margin-top: 1px;
}
.nbdev-mk-body {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.nbdev-mk-title {
    font-weight: 600;
    color: inherit;
    word-break: break-word;
}
.nbdev-mk-reason {
    font-size: 13px;
    color: var(--nb-mk-muted, #625c52);
    word-break: break-word;
}
.nbdev-mk-suggestion {
    font-size: 13px;
    font-weight: 600;
    color: var(--nb-c);
    word-break: break-word;
}
.nbdev-mk-reply-chip {
    margin-top: 4px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    align-self: flex-start;
    padding: 2px 8px;
    border-radius: 5px;
    background: rgba(29, 95, 209, 0.12);
    color: #1d5fd1;
    font-size: 12px;
    font-weight: 500;
}
[data-nb-appearance="dark"] .nbdev-mk-reply-chip {
    background: rgba(91, 155, 255, 0.18);
    color: #82b5ff;
}
.nbdev-mk-error {
    padding: 10px 12px;
    border-radius: 8px;
    border: 1px solid rgba(194, 32, 63, 0.35);
    background: rgba(194, 32, 63, 0.08);
    color: #a11a33;
    font: 13px/1.5 system-ui, sans-serif;
    margin-top: 8px;
}

/* ---- 声明式局部大图直配文字卡（data-nbdev-marks-view="cards"，t29 第 2 批）：说明在图上方，不用编号 ---- */
.nbdev-mc-stack {
    display: flex;
    flex-direction: column;
    gap: 10px;
    font-family: var(--font-ui, -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif);
}
.nbdev-mc-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    align-items: start;
    font-family: var(--font-ui, -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif);
}
.nbdev-mc-card {
    border-radius: var(--radius-panel, 12px);
    border: 1px solid var(--border-color, #dcd6ca);
    background: var(--bg-panel, #fdfbf7);
    color: var(--text-main, #1f1d1a);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    transition: border-color 110ms ease, box-shadow 110ms ease;
}
.nbdev-mc-card.is-wide {
    grid-column: 1 / -1;
}
.nbdev-mc-card.is-objected {
    border-color: var(--accent-main, #2b5f7e);
    box-shadow: 0 0 0 1px var(--accent-main, #2b5f7e);
}
[data-nb-appearance="dark"] .nbdev-mc-card {
    border-color: var(--border-color, #38332d);
    background: var(--bg-panel, #26231f);
    color: var(--text-main, #ede7dc);
}
[data-nb-appearance="dark"] .nbdev-mc-card.is-objected {
    border-color: var(--accent-main, #6da4c4);
    box-shadow: 0 0 0 1px var(--accent-main, #6da4c4);
}
.nbdev-mc-head-split {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    background: var(--bg-sidebar, #f5f2eb);
    border-bottom: 1px solid var(--divider, rgba(31, 29, 26, 0.09));
}
[data-nb-appearance="dark"] .nbdev-mc-head-split,
[data-nb-appearance="dark"] .nbdev-mc-head-single {
    background: var(--bg-sidebar, #201d1a);
    border-bottom-color: var(--divider, rgba(237, 231, 220, 0.09));
}
.nbdev-mc-head-half {
    padding: 7px 10px;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
}
.nbdev-mc-head-half + .nbdev-mc-head-half {
    border-left: 1px solid var(--divider, rgba(31, 29, 26, 0.09));
}
[data-nb-appearance="dark"] .nbdev-mc-head-half + .nbdev-mc-head-half {
    border-left-color: var(--divider, rgba(237, 231, 220, 0.09));
}
.nbdev-mc-head-single {
    padding: 7px 10px;
    background: var(--bg-sidebar, #f5f2eb);
    border-bottom: 1px solid var(--divider, rgba(31, 29, 26, 0.09));
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
}
.nbdev-mc-head-inline {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 10px;
    min-width: 0;
    flex: 1;
}
.nbdev-mc-copy {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.nbdev-mc-title-row {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
}
.nbdev-mc-side-tag {
    flex: none;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.35;
    padding: 1px 6px;
    border-radius: 5px;
    background: var(--bg-hover, #e6e1d7);
    color: var(--text-secondary, #4d4942);
}
[data-nb-appearance="dark"] .nbdev-mc-side-tag {
    background: var(--bg-hover, #332f2a);
    color: var(--text-secondary, #c2bab0);
}
.nbdev-mc-title {
    font-size: 13px;
    font-weight: 600;
    line-height: 1.4;
    color: var(--text-main, #1f1d1a);
    word-break: break-word;
}
[data-nb-appearance="dark"] .nbdev-mc-title {
    color: var(--text-main, #ede7dc);
}
.nbdev-mc-desc {
    font-size: 12px;
    line-height: 1.45;
    color: var(--text-secondary, #4d4942);
    word-break: break-word;
}
[data-nb-appearance="dark"] .nbdev-mc-desc {
    color: var(--text-secondary, #c2bab0);
}
.nbdev-mc-sug {
    font-size: 12px;
    font-weight: 500;
    line-height: 1.45;
    color: var(--accent-text, #235370);
    word-break: break-word;
}
[data-nb-appearance="dark"] .nbdev-mc-sug {
    color: var(--accent-text, #85bad8);
}
.nbdev-mc-disagree {
    flex: none;
    width: 78px;
    height: 26px;
    padding: 0 8px;
    border-radius: 7px;
    border: 1px solid var(--control-outline, rgba(31, 29, 26, 0.17));
    background: var(--bg-panel, #fdfbf7);
    color: var(--text-secondary, #4d4942);
    font-family: inherit;
    font-size: 12px;
    font-weight: 500;
    line-height: 1;
    text-align: center;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 90ms ease, color 90ms ease, border-color 90ms ease;
}
.nbdev-mc-disagree:hover:not(:disabled) {
    background: var(--bg-hover, #e6e1d7);
    color: var(--text-main, #1f1d1a);
    border-color: var(--control-outline-hover, rgba(31, 29, 26, 0.32));
}
.nbdev-mc-disagree.is-objected {
    background: var(--accent-main, #2b5f7e);
    color: var(--text-inverse, #fdfbf7);
    border-color: transparent;
}
.nbdev-mc-disagree:focus-visible {
    outline: 2px solid var(--accent-main, #2b5f7e);
    outline-offset: 2px;
}
[data-nb-appearance="dark"] .nbdev-mc-disagree {
    background: var(--bg-panel, #26231f);
    color: var(--text-secondary, #c2bab0);
    border-color: var(--control-outline, rgba(237, 231, 220, 0.16));
}
[data-nb-appearance="dark"] .nbdev-mc-disagree:hover:not(:disabled) {
    background: var(--bg-hover, #332f2a);
    color: var(--text-main, #ede7dc);
}
[data-nb-appearance="dark"] .nbdev-mc-disagree.is-objected {
    background: var(--accent-main, #6da4c4);
    color: var(--text-inverse, #181614);
    border-color: transparent;
}
.nbdev-mc-imgs-split {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    background: var(--bg-subtle, #f1ede4);
}
[data-nb-appearance="dark"] .nbdev-mc-imgs-split {
    background: var(--bg-subtle, #221f1c);
}
.nbdev-mc-imgs-split > .nbdev-crop-viewport + .nbdev-crop-viewport {
    border-left: 1px solid var(--divider, rgba(31, 29, 26, 0.09));
}
[data-nb-appearance="dark"] .nbdev-mc-imgs-split > .nbdev-crop-viewport + .nbdev-crop-viewport {
    border-left-color: var(--divider, rgba(237, 231, 220, 0.09));
}
.nbdev-mc-card .nbdev-crop-viewport {
    border-radius: 0;
    max-height: 260px;
}
.nbdev-mc-img-badge {
    position: absolute;
    top: 6px;
    left: 8px;
    z-index: 5;
    padding: 2px 7px;
    border-radius: 5px;
    background: rgba(253, 251, 247, 0.9);
    border: 1px solid rgba(31, 29, 26, 0.12);
    color: var(--text-secondary, #4d4942);
    font-size: 11px;
    font-weight: 600;
    line-height: 1.35;
    pointer-events: none;
}
[data-nb-appearance="dark"] .nbdev-mc-img-badge {
    background: rgba(32, 29, 26, 0.9);
    border-color: rgba(237, 231, 220, 0.14);
    color: var(--text-secondary, #c2bab0);
}
.nbdev-mc-focus-box {
    position: absolute;
    box-sizing: border-box;
    border: 1.5px dashed var(--accent-main, #2b5f7e);
    border-radius: 4px;
    pointer-events: none;
    z-index: 4;
}
[data-nb-appearance="dark"] .nbdev-mc-focus-box {
    border-color: var(--accent-main, #6da4c4);
}
.nbdev-mc-user-note {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 10px;
    background: var(--accent-bg, rgba(43, 95, 126, 0.1));
    border-top: 1px solid var(--divider, rgba(31, 29, 26, 0.09));
    font-size: 12px;
    color: var(--accent-text, #235370);
}
[data-nb-appearance="dark"] .nbdev-mc-user-note {
    background: var(--accent-bg, rgba(109, 164, 196, 0.16));
    border-top-color: var(--divider, rgba(237, 231, 220, 0.09));
    color: var(--accent-text, #85bad8);
}
.nbdev-mc-user-note[hidden] {
    display: none;
}
.nbdev-mc-edit-btn {
    flex: none;
    height: 22px;
    padding: 0 7px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: inherit;
    font-family: inherit;
    font-size: 12px;
    font-weight: 500;
    line-height: 1;
    cursor: pointer;
}
.nbdev-mc-edit-btn:hover {
    background: rgba(128, 120, 108, 0.15);
}
@media (max-width: 779px) {
    .nbdev-mc-grid,
    .nbdev-mc-head-split,
    .nbdev-mc-imgs-split {
        grid-template-columns: minmax(0, 1fr);
    }
    .nbdev-mc-head-half + .nbdev-mc-head-half,
    .nbdev-mc-imgs-split > .nbdev-crop-viewport + .nbdev-crop-viewport {
        border-left: 0;
        border-top: 1px solid var(--divider, rgba(31, 29, 26, 0.09));
    }
}
`;

const POPOVER_STYLE = `
:host { all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483580; font: 13px/1.5 -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif; }
:host { --nb-accent: #1d5fd1; --nb-surface: #ffffff; --nb-surface-2: #f6f4ef; --nb-border: #d8d2c6; --nb-ink: #1f1d19; --nb-muted: #645e53; --nb-danger: #c22b3e; --nb-shadow: 0 10px 30px rgba(18, 16, 12, 0.18), 0 1px 3px rgba(18, 16, 12, 0.1); }
:host([data-theme="dark"]) { --nb-accent: #5b9bff; --nb-surface: #222326; --nb-surface-2: #2b2d31; --nb-border: #3d4046; --nb-ink: #eceae4; --nb-muted: #a29d93; --nb-danger: #ff6b7d; --nb-shadow: 0 12px 34px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.06); }
* { box-sizing: border-box; }
.pop { position: fixed; pointer-events: auto; width: min(320px, calc(100vw - 16px)); padding: 10px 12px; border-radius: 10px; border: 1px solid var(--nb-border); background: var(--nb-surface); color: var(--nb-ink); box-shadow: var(--nb-shadow); display: none; flex-direction: column; gap: 8px; }
.pop.open { display: flex; }
.head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.badge { flex: none; padding: 2px 7px; border-radius: 5px; color: #fff; font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.2; }
.title { min-width: 0; flex: 1; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.detail { font-size: 12px; color: var(--nb-muted); margin: 0; }
.ta { width: 100%; min-height: 54px; padding: 6px 8px; border-radius: 6px; border: 1px solid var(--nb-border); background: var(--nb-surface-2); color: var(--nb-ink); font: inherit; resize: vertical; }
.ta:focus { outline: 2px solid var(--nb-accent); outline-offset: -1px; border-color: var(--nb-accent); }
.actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.spacer { flex: 1; }
.btn { height: 28px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--nb-border); background: var(--nb-surface); color: var(--nb-ink); font-family: inherit; font-size: 12px; font-weight: 500; line-height: 1; cursor: pointer; }
.btn:hover { background: var(--nb-surface-2); }
.btn-keep { border-color: var(--nb-border); background: var(--nb-surface-2); font-weight: 600; }
.btn-primary { border-color: transparent; background: var(--nb-accent); color: #fff; }
.btn-primary:hover { filter: brightness(1.08); }
.btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-danger { border-color: transparent; background: transparent; color: var(--nb-danger); padding: 0 6px; }
.btn-danger:hover { background: rgba(194, 43, 62, 0.1); }
.readonly { font-size: 12px; color: var(--nb-muted); margin: 0; }
`;

function estimateTextWidth(text: string): number {
    let px = 0;
    for (const ch of text) {
        px += ch.codePointAt(0)! > 0x7f ? 12.2 : 7.0;
    }
    return Math.ceil(px);
}

function measureLabelWidths(btn: HTMLButtonElement, mark: NumberedAgentMark): {fullWidth: number; compactWidth: number; height: number} {
    const keySpan = btn.querySelector<HTMLElement>(".nbdev-mk-key");
    const wasCompact = btn.classList.contains("is-compact");
    btn.classList.remove("is-compact");
    const rect = btn.getBoundingClientRect();
    const keyRect = keySpan?.getBoundingClientRect();
    if (wasCompact) btn.classList.add("is-compact");

    if (rect.width > 0 && rect.height > 0) {
        const fullWidth = Math.ceil(rect.width) + 2;
        const compactWidth = keyRect && keyRect.width > 0 ? Math.ceil(keyRect.width) + 16 : estimateTextWidth(mark.key) + 16;
        return {fullWidth, compactWidth, height: Math.ceil(rect.height)};
    }
    // 无排版引擎（如 jsdom 单测）时的稳定估算。
    const compactWidth = estimateTextWidth(mark.key) + 16;
    const fullWidth = compactWidth + 4 + estimateTextWidth(mark.label);
    return {fullWidth, compactWidth, height: 22};
}

export function createAgentMarksController(callbacks: AgentMarksCallbacks): AgentMarksController {
    const mounted: MountedFigure[] = [];
    const byImage = new WeakMap<HTMLImageElement, MountedFigure>();
    const cardEntries: MountedCardEntry[] = [];
    const cardLightboxByImg = new WeakMap<HTMLImageElement, CardLightboxMeta>();
    const hiddenCategories = new Set<string>();
    let categories: CategorySummary[] = [];
    let draftByMarkId = new Map<string, AnswerAnnotation>();
    let canAnnotate = true;
    let theme: "light" | "dark" = "light";
    let barEl: HTMLDivElement | null = null;
    let resizeObserver: ResizeObserver | null = null;

    // 轻量回复气泡（隔离在 Shadow DOM，防止页面样式串扰）
    let popHost: HTMLDivElement | null = null;
    let popForm: HTMLFormElement | null = null;
    let popBadge: HTMLSpanElement | null = null;
    let popTitle: HTMLSpanElement | null = null;
    let popDetail: HTMLParagraphElement | null = null;
    let popTextarea: HTMLTextAreaElement | null = null;
    let popKeepBtn: HTMLButtonElement | null = null;
    let popSaveBtn: HTMLButtonElement | null = null;
    let popDeleteBtn: HTMLButtonElement | null = null;
    let popReadonlyNote: HTMLParagraphElement | null = null;
    let activeReply: {figure: {img: HTMLImageElement}; mark: NumberedAgentMark; triggerEl: HTMLElement | null; hideBadge?: boolean} | null = null;

    function injectPageStyle(): void {
        if (document.querySelector("style[data-nbdev-marks-style]")) return;
        const style = document.createElement("style");
        style.setAttribute("data-nbdev-marks-style", "true");
        style.textContent = PAGE_STYLE;
        (document.head ?? document.documentElement).append(style);
    }

    function ensurePopover(): void {
        if (popHost && popHost.isConnected) return;
        popHost = document.createElement("div");
        popHost.setAttribute("data-nbdev-marks-popover", "true");
        popHost.dataset.theme = theme;
        const root = popHost.attachShadow({mode: "open"});

        const style = document.createElement("style");
        style.textContent = POPOVER_STYLE;

        popForm = document.createElement("form");
        popForm.className = "pop";
        popForm.setAttribute("role", "dialog");
        popForm.setAttribute("aria-label", "回复标注");

        const head = document.createElement("div");
        head.className = "head";
        popBadge = document.createElement("span");
        popBadge.className = "badge";
        popTitle = document.createElement("span");
        popTitle.className = "title";
        head.append(popBadge, popTitle);

        popDetail = document.createElement("p");
        popDetail.className = "detail";
        popDetail.hidden = true;

        popTextarea = document.createElement("textarea");
        popTextarea.className = "ta";
        popTextarea.placeholder = "回一句…（Enter 保存，Shift+Enter 换行）";
        popTextarea.maxLength = 2000;
        popTextarea.setAttribute("aria-label", "回复内容");

        popReadonlyNote = document.createElement("p");
        popReadonlyNote.className = "readonly";
        popReadonlyNote.textContent = "当前只读，不能新增或修改回复";
        popReadonlyNote.hidden = true;

        const actions = document.createElement("div");
        actions.className = "actions";

        popKeepBtn = document.createElement("button");
        popKeepBtn.type = "button";
        popKeepBtn.className = "btn btn-keep";
        popKeepBtn.textContent = "不改";

        popDeleteBtn = document.createElement("button");
        popDeleteBtn.type = "button";
        popDeleteBtn.className = "btn btn-danger";
        popDeleteBtn.textContent = "删回复";
        popDeleteBtn.hidden = true;

        const spacer = document.createElement("span");
        spacer.className = "spacer";

        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "btn";
        cancelBtn.textContent = "取消";

        popSaveBtn = document.createElement("button");
        popSaveBtn.type = "submit";
        popSaveBtn.className = "btn btn-primary";
        popSaveBtn.textContent = "保存";

        actions.append(popKeepBtn, popDeleteBtn, spacer, cancelBtn, popSaveBtn);
        popForm.append(head, popDetail, popTextarea, popReadonlyNote, actions);
        root.append(style, popForm);
        (document.documentElement ?? document.body).append(popHost);

        const submitNote = (noteText: string) => {
            if (!activeReply || !canAnnotate) return;
            const trimmed = noteText.trim();
            if (trimmed === "") return;
            const {figure, mark} = activeReply;
            const selector = buildElementSelector(figure.img, document);
            closePopover();
            callbacks.onReply({
                target: {
                    selector,
                    tag: "img",
                    excerpt: mark.label,
                    box: mark.box,
                    mark: mark.key,
                    markId: mark.markId,
                },
                note: trimmed,
            });
        };

        popKeepBtn.addEventListener("click", () => submitNote("不改"));
        popForm.addEventListener("submit", (event) => {
            event.preventDefault();
            if (popTextarea) submitNote(popTextarea.value);
        });
        popTextarea.addEventListener("input", () => {
            if (popSaveBtn && popTextarea) popSaveBtn.disabled = popTextarea.value.trim() === "";
        });
        popTextarea.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                closePopover(true);
                return;
            }
            if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
                event.preventDefault();
                if (popTextarea) submitNote(popTextarea.value);
            }
        });
        cancelBtn.addEventListener("click", () => closePopover(true));
        popDeleteBtn.addEventListener("click", () => {
            if (!activeReply) return;
            const existing = draftByMarkId.get(activeReply.mark.markId);
            closePopover(true);
            if (existing) callbacks.onRemoveReply(existing.id);
        });

        // 点外部区域或按 Esc 关闭气泡。
        document.addEventListener("pointerdown", (event) => {
            if (!activeReply || !popHost) return;
            if (event.composedPath().includes(popHost)) return;
            closePopover();
        });
        window.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && activeReply) {
                event.preventDefault();
                closePopover(true);
            }
        });
    }

    function openPopover(figure: {img: HTMLImageElement}, mark: NumberedAgentMark, triggerEl: HTMLElement, opts: {hideBadge?: boolean} = {}): void {
        if (callbacks.isAnnotateMode()) return;
        ensurePopover();
        if (!popForm || !popBadge || !popTitle || !popDetail || !popTextarea || !popKeepBtn || !popSaveBtn || !popDeleteBtn || !popReadonlyNote) return;

        activeReply = {figure, mark, triggerEl, hideBadge: opts.hideBadge};
        const existing = draftByMarkId.get(mark.markId) ?? null;

        popBadge.hidden = opts.hideBadge === true;
        popBadge.textContent = mark.key;
        popBadge.style.background = mark.color;
        popTitle.textContent = mark.label;
        if (mark.suggestion) {
            popDetail.textContent = `建议：${mark.suggestion}`;
            popDetail.hidden = false;
        } else if (mark.reason) {
            popDetail.textContent = mark.reason;
            popDetail.hidden = false;
        } else {
            popDetail.hidden = true;
        }

        popTextarea.value = existing?.note ?? "";
        popTextarea.hidden = !canAnnotate;
        popKeepBtn.hidden = !canAnnotate;
        popSaveBtn.hidden = !canAnnotate;
        popSaveBtn.disabled = popTextarea.value.trim() === "";
        popDeleteBtn.hidden = !canAnnotate || existing === null;
        popReadonlyNote.hidden = canAnnotate;

        const rect = triggerEl.getBoundingClientRect();
        const vw = window.innerWidth || 1024;
        const vh = window.innerHeight || 768;
        const popW = Math.min(320, vw - 16);
        const popH = 178;
        let left = rect.left;
        if (left + popW > vw - 8) left = vw - popW - 8;
        if (left < 8) left = 8;
        let top = rect.bottom + 6;
        if (top + popH > vh - 8) top = rect.top - popH - 6;
        if (top < 8) top = Math.max(8, Math.min(vh - popH - 8, rect.top + 8));

        popForm.style.left = `${Math.round(left)}px`;
        popForm.style.top = `${Math.round(top)}px`;
        popForm.classList.add("open");
        callbacks.onReplyChange?.();
        if (canAnnotate) popTextarea.focus();
    }

    function closePopover(restoreFocus = false): void {
        const trigger = activeReply?.triggerEl ?? null;
        activeReply = null;
        if (popForm) popForm.classList.remove("open");
        callbacks.onReplyChange?.();
        if (restoreFocus && trigger?.isConnected) trigger.focus({preventScroll: true});
    }

    function setHot(key: string, hot: boolean): void {
        for (const item of mounted) {
            for (const mark of item.marks) {
                if (mark.key !== key) continue;
                item.boxById.get(mark.markId)?.classList.toggle("is-hot", hot);
                item.labelById.get(mark.markId)?.classList.toggle("is-hot", hot);
                item.itemById.get(mark.markId)?.classList.toggle("is-hot", hot);
            }
        }
    }

    // 横图把列表放右边需要预留 320px 列表 + 18px 间距；剩余不足 900px（图容器 < 1238px）时改为图下 2–3 列。
    // 竖图（高明显大于宽，如 310×860 的侧栏）默认把列表放右边，仅在极窄视口（< 520px）下收到底部。
    const LANDSCAPE_SIDE_THRESHOLD = 1238;
    const PORTRAIT_STACK_THRESHOLD = 520;

    function layoutFigure(entry: MountedFigure): void {
        const figWidth = entry.figure.getBoundingClientRect().width;
        const natW = entry.img.naturalWidth;
        const natH = entry.img.naturalHeight;
        const isPortrait = natW > 0 && natH > 0 && natH > natW * 1.1;

        if (entry.hasList) {
            entry.layoutEl.classList.toggle("is-portrait", isPortrait);
            const stacked = figWidth > 0 && (isPortrait ? figWidth < PORTRAIT_STACK_THRESHOLD : figWidth < LANDSCAPE_SIDE_THRESHOLD);
            entry.layoutEl.classList.toggle("is-stacked", stacked);
            if (stacked && entry.listEl) {
                const cols = figWidth >= 820 ? 3 : figWidth >= 540 ? 2 : 1;
                entry.listEl.style.setProperty("--nb-mk-cols", String(cols));
            } else if (entry.listEl) {
                entry.listEl.style.removeProperty("--nb-mk-cols");
            }
        }

        const stageRect = entry.stageEl.getBoundingClientRect();
        const width = stageRect.width || entry.img.naturalWidth || 1000;
        const height = stageRect.height || entry.img.naturalHeight || 625;
        if (width <= 0 || height <= 0) return;

        const visibleItems: LabelLayoutItem[] = [];
        for (const mark of entry.marks) {
            const hidden = hiddenCategories.has(mark.category.id);
            const boxEl = entry.boxById.get(mark.markId);
            const labelEl = entry.labelById.get(mark.markId);
            const itemEl = entry.itemById.get(mark.markId);
            boxEl?.classList.toggle("is-hidden", hidden);
            labelEl?.classList.toggle("is-hidden", hidden);
            itemEl?.classList.toggle("is-hidden", hidden);
            if (hidden || !labelEl) continue;

            const measured = measureLabelWidths(labelEl, mark);
            visibleItems.push({
                id: mark.markId,
                box: {
                    x: (mark.box.x / 100) * width,
                    y: (mark.box.y / 100) * height,
                    w: (mark.box.w / 100) * width,
                    h: (mark.box.h / 100) * height,
                },
                fullWidth: measured.fullWidth,
                compactWidth: measured.compactWidth,
                height: measured.height,
            });
        }

        const placed = layoutMarkLabels(width, height, visibleItems, {hasList: entry.hasList});
        const svgNS = "http://www.w3.org/2000/svg";
        const lines: SVGLineElement[] = [];

        for (const p of placed) {
            const labelEl = entry.labelById.get(p.id);
            if (!labelEl) continue;
            labelEl.classList.toggle("is-compact", p.compact);
            labelEl.style.left = `${(p.x / width) * 100}%`;
            labelEl.style.top = `${(p.y / height) * 100}%`;
            if (p.leader) {
                const mark = entry.marks.find((m) => m.markId === p.id);
                const line = document.createElementNS(svgNS, "line");
                line.setAttribute("x1", String(p.leader.x1));
                line.setAttribute("y1", String(p.leader.y1));
                line.setAttribute("x2", String(p.leader.x2));
                line.setAttribute("y2", String(p.leader.y2));
                line.setAttribute("stroke", mark?.color ?? "#1f56c4");
                line.setAttribute("stroke-width", "1.5");
                line.setAttribute("stroke-dasharray", "3 2");
                lines.push(line);
            }
        }
        entry.svgEl.setAttribute("viewBox", `0 0 ${width} ${height}`);
        entry.svgEl.replaceChildren(...lines);
    }

    function relayoutAll(): void {
        for (const entry of mounted) layoutFigure(entry);
    }

    function syncRepliedMarkers(): void {
        for (const entry of mounted) {
            for (const mark of entry.marks) {
                const reply = draftByMarkId.get(mark.markId) ?? null;
                const labelEl = entry.labelById.get(mark.markId);
                labelEl?.classList.toggle("is-replied", reply !== null);
                if (labelEl) {
                    labelEl.title = reply ? `${mark.key} ${mark.label}（已回复：${reply.note}）` : `${mark.key} ${mark.label}（点一下回复或点“不改”）`;
                }
                const itemEl = entry.itemById.get(mark.markId);
                if (itemEl) {
                    const body = itemEl.querySelector(".nbdev-mk-body");
                    const existingChip = body?.querySelector(".nbdev-mk-reply-chip");
                    if (reply) {
                        if (existingChip) {
                            existingChip.textContent = `回复：${reply.note}`;
                        } else if (body) {
                            const chip = document.createElement("span");
                            chip.className = "nbdev-mk-reply-chip";
                            chip.textContent = `回复：${reply.note}`;
                            body.append(chip);
                        }
                    } else {
                        existingChip?.remove();
                    }
                }
            }
        }
        for (const card of cardEntries) {
            const reply = card.matchMarkIds.map((id) => draftByMarkId.get(id)).find((entry) => entry !== undefined) ?? null;
            card.cardEl.classList.toggle("is-objected", reply !== null);
            card.disagreeBtn.classList.toggle("is-objected", reply !== null);
            card.disagreeBtn.textContent = reply ? "已写意见" : "不同意";
            card.disagreeBtn.setAttribute("aria-pressed", String(reply !== null));
            if (reply) {
                card.noteTextEl.textContent = `你的意见：${reply.note}`;
                card.noteHost.hidden = false;
            } else {
                card.noteHost.hidden = true;
            }
        }
    }

    function renderLegendBar(firstFigure: HTMLElement): void {
        if (categories.length === 0) return;
        barEl?.remove();
        const bar = document.createElement("div");
        bar.className = "nbdev-mk-bar";
        bar.setAttribute("role", "group");
        bar.setAttribute("aria-label", "标注分类开关");
        bar.setAttribute("data-nbdev-marks-bar", "true");

        for (const cat of categories) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "nbdev-mk-toggle";
            btn.style.setProperty("--nb-c", cat.color);
            btn.setAttribute("data-nbdev-category", cat.id);
            btn.setAttribute("aria-pressed", String(!hiddenCategories.has(cat.id)));

            const dot = document.createElement("span");
            dot.className = "nbdev-mk-dot";
            dot.setAttribute("aria-hidden", "true");

            const head = document.createElement("span");
            head.className = "nbdev-mk-toggle-head";
            head.textContent = cat.title ? `${cat.name} ${cat.count} · ${cat.title}` : `${cat.name} ${cat.count}`;
            btn.append(dot, head);

            if (cat.summary) {
                const desc = document.createElement("span");
                desc.className = "nbdev-mk-toggle-desc";
                desc.textContent = cat.summary;
                btn.append(desc);
            }

            btn.addEventListener("click", () => toggleCategory(cat.id));
            bar.append(btn);
        }

        const slot = document.querySelector<HTMLElement>("[data-nbdev-marks-legend]");
        if (slot) {
            slot.replaceChildren(bar);
        } else {
            firstFigure.parentElement?.insertBefore(bar, firstFigure);
        }
        barEl = bar;
    }

    function toggleCategory(categoryId: string): void {
        if (hiddenCategories.has(categoryId)) hiddenCategories.delete(categoryId);
        else hiddenCategories.add(categoryId);
        const btn = barEl?.querySelector<HTMLButtonElement>(`[data-nbdev-category="${categoryId}"]`);
        btn?.setAttribute("aria-pressed", String(!hiddenCategories.has(categoryId)));
        relayoutAll();
    }

    function mountFigure(figure: HTMLElement, file: string, marks: NumberedAgentMark[]): void {
        const img = figure.querySelector("img");
        if (!img) return;
        const caption = figure.querySelector("figcaption");
        const hasList = figure.getAttribute("data-nbdev-marks-list") !== "none" && marks.some((m) => m.reason !== null || m.suggestion !== null);

        const layoutEl = document.createElement("div");
        layoutEl.className = `nbdev-mk-layout${hasList ? " has-list" : ""}`;

        const stageEl = document.createElement("div");
        stageEl.className = "nbdev-mk-stage";
        stageEl.append(img);

        const overlayEl = document.createElement("div");
        overlayEl.className = "nbdev-mk-overlay";

        const svgNS = "http://www.w3.org/2000/svg";
        const svgEl = document.createElementNS(svgNS, "svg");
        svgEl.setAttribute("class", "nbdev-mk-leaders");
        svgEl.setAttribute("aria-hidden", "true");
        overlayEl.append(svgEl);

        const boxById = new Map<string, HTMLDivElement>();
        const labelById = new Map<string, HTMLButtonElement>();
        const itemById = new Map<string, HTMLLIElement>();

        const listEl = hasList ? document.createElement("ol") : null;
        if (listEl) {
            listEl.className = "nbdev-mk-list";
            listEl.setAttribute("aria-label", "标注说明列表");
        }

        for (const mark of marks) {
            const boxEl = document.createElement("div");
            boxEl.className = "nbdev-mk-box";
            boxEl.style.setProperty("--nb-c", mark.color);
            boxEl.style.left = `${mark.box.x}%`;
            boxEl.style.top = `${mark.box.y}%`;
            boxEl.style.width = `${mark.box.w}%`;
            boxEl.style.height = `${mark.box.h}%`;
            boxEl.setAttribute("data-nbdev-mark-key", mark.key);
            boxEl.setAttribute("data-nbdev-mark-id", mark.markId);
            boxById.set(mark.markId, boxEl);
            overlayEl.append(boxEl);

            const labelBtn = document.createElement("button");
            labelBtn.type = "button";
            labelBtn.className = "nbdev-mk-label";
            labelBtn.style.setProperty("--nb-c", mark.color);
            labelBtn.setAttribute("data-nbdev-mark-key", mark.key);
            labelBtn.setAttribute("data-nbdev-mark-id", mark.markId);
            labelBtn.setAttribute("aria-label", `${mark.key}：${mark.label}`);
            labelBtn.title = `${mark.key} ${mark.label}（点一下回复或点“不改”）`;

            const keySpan = document.createElement("span");
            keySpan.className = "nbdev-mk-key";
            keySpan.textContent = mark.key;

            const textSpan = document.createElement("span");
            textSpan.className = "nbdev-mk-text";
            textSpan.textContent = mark.label;

            const dotSpan = document.createElement("span");
            dotSpan.className = "nbdev-mk-replied-dot";
            dotSpan.textContent = "✓";
            dotSpan.setAttribute("aria-hidden", "true");

            labelBtn.append(keySpan, textSpan, dotSpan);
            labelBtn.addEventListener("mouseenter", () => setHot(mark.key, true));
            labelBtn.addEventListener("mouseleave", () => setHot(mark.key, false));
            labelBtn.addEventListener("focus", () => setHot(mark.key, true));
            labelBtn.addEventListener("blur", () => setHot(mark.key, false));
            labelById.set(mark.markId, labelBtn);
            overlayEl.append(labelBtn);

            if (listEl) {
                const li = document.createElement("li");
                li.className = "nbdev-mk-item";
                li.tabIndex = 0;
                li.style.setProperty("--nb-c", mark.color);
                li.setAttribute("data-nbdev-mark-key", mark.key);
                li.setAttribute("data-nbdev-mark-id", mark.markId);

                const badge = document.createElement("span");
                badge.className = "nbdev-mk-badge";
                badge.textContent = mark.key;

                const body = document.createElement("div");
                body.className = "nbdev-mk-body";

                const titleEl = document.createElement("div");
                titleEl.className = "nbdev-mk-title";
                titleEl.textContent = mark.label;
                body.append(titleEl);

                if (mark.reason) {
                    const reasonEl = document.createElement("div");
                    reasonEl.className = "nbdev-mk-reason";
                    reasonEl.textContent = mark.reason;
                    body.append(reasonEl);
                }
                if (mark.suggestion) {
                    const suggEl = document.createElement("div");
                    suggEl.className = "nbdev-mk-suggestion";
                    suggEl.textContent = mark.suggestion;
                    body.append(suggEl);
                }

                li.append(badge, body);
                li.addEventListener("mouseenter", () => setHot(mark.key, true));
                li.addEventListener("mouseleave", () => setHot(mark.key, false));
                li.addEventListener("focus", () => setHot(mark.key, true));
                li.addEventListener("blur", () => setHot(mark.key, false));
                itemById.set(mark.markId, li);
                listEl.append(li);
            }
        }

        stageEl.append(overlayEl);
        layoutEl.append(stageEl);
        if (listEl) layoutEl.append(listEl);

        if (caption) {
            figure.replaceChildren(caption, layoutEl);
        } else {
            figure.replaceChildren(layoutEl);
        }

        const entry: MountedFigure = {figure, file, img, layoutEl, stageEl, overlayEl, svgEl, listEl, marks, boxById, labelById, itemById, hasList};
        mounted.push(entry);
        byImage.set(img, entry);

        for (const mark of marks) {
            const labelBtn = labelById.get(mark.markId)!;
            labelBtn.addEventListener("click", (event) => {
                event.stopPropagation();
                openPopover(entry, mark, labelBtn);
            });
            const li = itemById.get(mark.markId);
            if (li) {
                li.addEventListener("click", (event) => {
                    event.stopPropagation();
                    openPopover(entry, mark, li);
                });
                li.addEventListener("keydown", (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        openPopover(entry, mark, li);
                    }
                });
            }
        }

        img.addEventListener("load", () => layoutFigure(entry));
        if (resizeObserver) {
            resizeObserver.observe(figure);
            resizeObserver.observe(stageEl);
        }
        layoutFigure(entry);
    }

    function captionOfFigure(figure: HTMLElement, img: HTMLImageElement, fallback: string): string {
        const cap = figure.querySelector("figcaption")?.textContent?.replace(/\s+/gu, " ").trim() ?? "";
        if (cap !== "") return cap;
        const alt = img.getAttribute("alt")?.replace(/\s+/gu, " ").trim() ?? "";
        return alt !== "" ? alt : fallback;
    }

    function createCardCropViewport(
        sourceImg: HTMLImageElement,
        mark: NumberedAgentMark,
        caption: string,
        meta: Omit<CardLightboxMeta, "focusMarkId">,
    ): HTMLDivElement {
        const crop = computeMarkCropBox(mark.box);
        const viewport = document.createElement("div");
        viewport.className = "nbdev-crop-viewport";
        viewport.setAttribute("data-nbdev-crop-viewport", "true");
        viewport.setAttribute("data-nbdev-mark-card-crop", mark.markId);
        viewport.tabIndex = 0;
        viewport.setAttribute("role", "button");
        viewport.setAttribute("aria-haspopup", "dialog");
        viewport.setAttribute("aria-label", `点击查看整屏原图：${caption} · ${mark.label}`);

        const canvas = document.createElement("div");
        canvas.className = "nbdev-crop-canvas";

        const cloneImg = document.createElement("img");
        cloneImg.src = sourceImg.getAttribute("src") ?? sourceImg.currentSrc;
        cloneImg.alt = `${caption}：${mark.label}`;
        cloneImg.draggable = false;
        cloneImg.tabIndex = -1;
        canvas.append(cloneImg);
        viewport.append(canvas);

        // 标注范围明显小于局部视口时，只补一条极轻虚线框提示焦点区域，不压编号文字。
        if (mark.box.w < crop.w * 0.65 && mark.box.h < crop.h * 0.65) {
            const focusBox = document.createElement("div");
            focusBox.className = "nbdev-mc-focus-box";
            focusBox.setAttribute("aria-hidden", "true");
            focusBox.style.left = `${((mark.box.x - crop.x) / crop.w) * 100}%`;
            focusBox.style.top = `${((mark.box.y - crop.y) / crop.h) * 100}%`;
            focusBox.style.width = `${(mark.box.w / crop.w) * 100}%`;
            focusBox.style.height = `${(mark.box.h / crop.h) * 100}%`;
            viewport.append(focusBox);
        }

        applyCropGeometry(viewport, canvas, cloneImg, crop);
        cardLightboxByImg.set(cloneImg, {...meta, focusMarkId: mark.markId});
        return viewport;
    }

    function createCardFooterNote(figure: {img: HTMLImageElement}, mark: NumberedAgentMark): {noteHost: HTMLDivElement; noteTextEl: HTMLSpanElement} {
        const noteHost = document.createElement("div");
        noteHost.className = "nbdev-mc-user-note";
        noteHost.hidden = true;
        const noteTextEl = document.createElement("span");
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "nbdev-mc-edit-btn";
        editBtn.textContent = "修改";
        editBtn.addEventListener("click", (event) => {
            event.stopPropagation();
            openPopover(figure, mark, editBtn, {hideBadge: true});
        });
        noteHost.append(noteTextEl, editBtn);
        return {noteHost, noteTextEl};
    }

    function mountSingleCards(figure: HTMLElement, marks: NumberedAgentMark[]): void {
        const sourceImg = figure.querySelector("img");
        if (!sourceImg || marks.length === 0) return;
        injectCropStyles();
        const figCaption = captionOfFigure(figure, sourceImg, "截图");
        const grid = document.createElement("div");
        grid.className = "nbdev-mc-grid";
        grid.setAttribute("data-nbdev-marks-cards", "true");

        for (const mark of marks) {
            const crop = computeMarkCropBox(mark.box);
            const card = document.createElement("article");
            card.className = `nbdev-mc-card${crop.w >= 62 ? " is-wide" : ""}`;
            card.setAttribute("data-nbdev-mark-card", mark.markId);

            const head = document.createElement("div");
            head.className = "nbdev-mc-head-single";

            const copy = document.createElement("div");
            copy.className = "nbdev-mc-copy";
            const titleEl = document.createElement("div");
            titleEl.className = "nbdev-mc-title";
            titleEl.textContent = mark.label;
            copy.append(titleEl);
            if (mark.reason) {
                const descEl = document.createElement("div");
                descEl.className = "nbdev-mc-desc";
                descEl.textContent = mark.reason;
                copy.append(descEl);
            }
            if (mark.suggestion) {
                const sugEl = document.createElement("div");
                sugEl.className = "nbdev-mc-sug";
                sugEl.textContent = mark.suggestion;
                copy.append(sugEl);
            }

            const disagreeBtn = document.createElement("button");
            disagreeBtn.type = "button";
            disagreeBtn.className = "nbdev-mc-disagree";
            disagreeBtn.textContent = "不同意";
            disagreeBtn.setAttribute("data-nbdev-mark-disagree", mark.markId);
            disagreeBtn.setAttribute("aria-pressed", "false");
            disagreeBtn.addEventListener("click", (event) => {
                event.stopPropagation();
                openPopover({img: sourceImg}, mark, disagreeBtn, {hideBadge: true});
            });

            head.append(copy, disagreeBtn);

            const viewport = createCardCropViewport(sourceImg, mark, figCaption, {
                sourceImg,
                caption: figCaption,
                marks,
                hiddenCategories: [],
                partnerImg: null,
                partnerRole: null,
            });
            const {noteHost, noteTextEl} = createCardFooterNote({img: sourceImg}, mark);

            card.append(head, viewport, noteHost);
            grid.append(card);
            cardEntries.push({
                cardEl: card,
                disagreeBtn,
                noteHost,
                noteTextEl,
                primaryFigure: {img: sourceImg},
                primaryMark: mark,
                matchMarkIds: [mark.markId],
            });
        }

        // 原图藏在原 figure 里保持 naturalWidth/selector 有效，不重复显示两份图。
        sourceImg.setAttribute("data-nbdev-marks-source", "cards");
        sourceImg.style.display = "none";
        figure.append(grid);
    }

    function mountPairedCards(
        compareEl: HTMLElement,
        left: {figure: HTMLElement; marks: NumberedAgentMark[]},
        right: {figure: HTMLElement; marks: NumberedAgentMark[]},
    ): void {
        const leftImg = left.figure.querySelector("img");
        const rightImg = right.figure.querySelector("img");
        if (!leftImg || !rightImg) return;
        const count = Math.max(left.marks.length, right.marks.length);
        if (count === 0) return;

        injectCropStyles();
        const leftCaption = captionOfFigure(left.figure, leftImg, "定稿");
        const rightCaption = captionOfFigure(right.figure, rightImg, "真机");
        const stack = document.createElement("div");
        stack.className = "nbdev-mc-stack";
        stack.setAttribute("data-nbdev-marks-cards", "paired");

        const singleSided = left.marks.length === 0 || right.marks.length === 0;

        for (let i = 0; i < count; i += 1) {
            const leftMark = left.marks[i] ?? null;
            const rightMark = right.marks[i] ?? null;
            const primaryMark = (leftMark && (leftMark.reason || leftMark.suggestion))
                ? leftMark
                : (rightMark && (rightMark.reason || rightMark.suggestion))
                    ? rightMark
                    : (leftMark ?? rightMark)!;
            const primaryImg = primaryMark === rightMark ? rightImg : leftImg;
            const matchMarkIds = [leftMark?.markId, rightMark?.markId].filter((id): id is string => Boolean(id));

            const card = document.createElement("article");
            card.className = "nbdev-mc-card";
            card.setAttribute("data-nbdev-mark-card", primaryMark.markId);

            let head: HTMLElement;
            let disagreeBtn: HTMLButtonElement;

            if (singleSided) {
                head = document.createElement("div");
                head.className = "nbdev-mc-head-single";
                const inline = document.createElement("div");
                inline.className = "nbdev-mc-head-inline";
                const titleEl = document.createElement("span");
                titleEl.className = "nbdev-mc-title";
                titleEl.textContent = primaryMark.label;
                inline.append(titleEl);
                if (primaryMark.reason) {
                    const descEl = document.createElement("span");
                    descEl.className = "nbdev-mc-desc";
                    descEl.textContent = primaryMark.reason;
                    inline.append(descEl);
                }
                if (primaryMark.suggestion) {
                    const sugEl = document.createElement("span");
                    sugEl.className = "nbdev-mc-sug";
                    sugEl.textContent = primaryMark.suggestion;
                    inline.append(sugEl);
                }
                disagreeBtn = document.createElement("button");
                disagreeBtn.type = "button";
                disagreeBtn.className = "nbdev-mc-disagree";
                disagreeBtn.textContent = "不同意";
                disagreeBtn.setAttribute("data-nbdev-mark-disagree", primaryMark.markId);
                disagreeBtn.setAttribute("aria-pressed", "false");
                disagreeBtn.addEventListener("click", (event) => {
                    event.stopPropagation();
                    openPopover({img: primaryImg}, primaryMark, disagreeBtn, {hideBadge: true});
                });
                head.append(inline, disagreeBtn);
            } else {
                head = document.createElement("div");
                head.className = "nbdev-mc-head-split";

                const makeHalf = (tagText: string, mark: NumberedAgentMark | null, withDisagree: boolean): HTMLDivElement => {
                    const half = document.createElement("div");
                    half.className = "nbdev-mc-head-half";
                    const copy = document.createElement("div");
                    copy.className = "nbdev-mc-copy";
                    const titleRow = document.createElement("div");
                    titleRow.className = "nbdev-mc-title-row";
                    const tagEl = document.createElement("span");
                    tagEl.className = "nbdev-mc-side-tag";
                    tagEl.textContent = tagText;
                    titleRow.append(tagEl);
                    if (mark) {
                        const titleEl = document.createElement("span");
                        titleEl.className = "nbdev-mc-title";
                        titleEl.textContent = mark.label;
                        titleRow.append(titleEl);
                    }
                    copy.append(titleRow);
                    if (mark?.reason) {
                        const descEl = document.createElement("div");
                        descEl.className = "nbdev-mc-desc";
                        descEl.textContent = mark.reason;
                        copy.append(descEl);
                    }
                    if (mark?.suggestion) {
                        const sugEl = document.createElement("div");
                        sugEl.className = "nbdev-mc-sug";
                        sugEl.textContent = mark.suggestion;
                        copy.append(sugEl);
                    }
                    half.append(copy);
                    if (withDisagree) {
                        const btn = document.createElement("button");
                        btn.type = "button";
                        btn.className = "nbdev-mc-disagree";
                        btn.textContent = "不同意";
                        btn.setAttribute("data-nbdev-mark-disagree", primaryMark.markId);
                        btn.setAttribute("aria-pressed", "false");
                        btn.addEventListener("click", (event) => {
                            event.stopPropagation();
                            openPopover({img: primaryImg}, primaryMark, btn, {hideBadge: true});
                        });
                        half.append(btn);
                    }
                    return half;
                };

                const leftHalf = makeHalf(leftCaption, leftMark, false);
                const rightHalf = makeHalf(rightCaption, rightMark, true);
                disagreeBtn = rightHalf.querySelector<HTMLButtonElement>(".nbdev-mc-disagree")!;
                head.append(leftHalf, rightHalf);
            }

            const imgsRow = document.createElement("div");
            imgsRow.className = "nbdev-mc-imgs-split";
            const leftBoxMark = leftMark ?? rightMark;
            const rightBoxMark = rightMark ?? leftMark;
            if (leftBoxMark) {
                const vp = createCardCropViewport(leftImg, leftBoxMark, leftCaption, {
                    sourceImg: leftImg,
                    caption: leftCaption,
                    marks: left.marks,
                    hiddenCategories: [],
                    partnerImg: rightImg,
                    partnerRole: "left",
                });
                if (singleSided) {
                    const badge = document.createElement("span");
                    badge.className = "nbdev-mc-img-badge";
                    badge.textContent = leftCaption;
                    badge.setAttribute("aria-hidden", "true");
                    vp.append(badge);
                }
                imgsRow.append(vp);
            }
            if (rightBoxMark) {
                const vp = createCardCropViewport(rightImg, rightBoxMark, rightCaption, {
                    sourceImg: rightImg,
                    caption: rightCaption,
                    marks: right.marks,
                    hiddenCategories: [],
                    partnerImg: leftImg,
                    partnerRole: "right",
                });
                if (singleSided) {
                    const badge = document.createElement("span");
                    badge.className = "nbdev-mc-img-badge";
                    badge.textContent = rightCaption;
                    badge.setAttribute("aria-hidden", "true");
                    vp.append(badge);
                }
                imgsRow.append(vp);
            }

            const {noteHost, noteTextEl} = createCardFooterNote({img: primaryImg}, primaryMark);
            card.append(head, imgsRow, noteHost);
            stack.append(card);
            cardEntries.push({
                cardEl: card,
                disagreeBtn,
                noteHost,
                noteTextEl,
                primaryFigure: {img: primaryImg},
                primaryMark,
                matchMarkIds,
            });
        }

        left.figure.setAttribute("data-nbdev-marks-source", "cards");
        right.figure.setAttribute("data-nbdev-marks-source", "cards");
        left.figure.style.display = "none";
        right.figure.style.display = "none";
        compareEl.append(stack);
    }

    async function init(): Promise<void> {
        const figures = [...document.querySelectorAll<HTMLElement>("[data-nbdev-marks]")];
        if (figures.length === 0) return;

        injectPageStyle();
        if (typeof ResizeObserver !== "undefined" && !resizeObserver) {
            resizeObserver = new ResizeObserver(() => relayoutAll());
        }

        const loaded: Array<{figure: HTMLElement; file: string; document: MarksDocument; cardsView: boolean}> = [];
        for (const figure of figures) {
            if (figure.getAttribute("data-nbdev-marks-mounted") === "true") continue;
            const rawSrc = figure.getAttribute("data-nbdev-marks")?.trim() ?? "";
            if (rawSrc === "") continue;
            figure.setAttribute("data-nbdev-marks-mounted", "true");
            try {
                const url = new URL(rawSrc, document.baseURI).href;
                const response = await fetch(url);
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const json: unknown = await response.json();
                const checked = validateMarksDocument(json, rawSrc);
                if (!checked.document) {
                    const summary = checked.problems.slice(0, 3).map((p) => `${p.path} ${p.message}`).join("；");
                    throw new Error(summary);
                }
                loaded.push({
                    figure,
                    file: rawSrc,
                    document: checked.document,
                    cardsView: figure.getAttribute("data-nbdev-marks-view") === "cards",
                });
            } catch (error) {
                const errEl = document.createElement("div");
                errEl.className = "nbdev-mk-error";
                errEl.textContent = `标注文件 ${rawSrc} 加载失败：${error instanceof Error ? error.message : String(error)}`;
                figure.append(errEl);
            }
        }

        if (loaded.length === 0) return;
        const numbered = computeMarksNumbering(loaded.map(({file, document: doc}) => ({file, document: doc})));
        categories = numbered.categories;

        // 识别在同一个 `data-nbdev-compare` 容器内成对出现的 `cards` 视图标注图，自动双拼为左右对照卡。
        const handledIndices = new Set<number>();
        const classicFigures: HTMLElement[] = [];
        for (let i = 0; i < loaded.length; i += 1) {
            if (handledIndices.has(i)) continue;
            const current = loaded[i]!;
            const currentMarks = numbered.figures[i]!.marks;
            if (!current.cardsView) {
                mountFigure(current.figure, current.file, currentMarks);
                classicFigures.push(current.figure);
                continue;
            }
            const compareParent = current.figure.closest<HTMLElement>("[data-nbdev-compare]");
            let partnerIndex = -1;
            if (compareParent) {
                for (let j = i + 1; j < loaded.length; j += 1) {
                    if (handledIndices.has(j)) continue;
                    if (loaded[j]!.cardsView && loaded[j]!.figure.closest("[data-nbdev-compare]") === compareParent) {
                        partnerIndex = j;
                        break;
                    }
                }
            }
            if (compareParent && partnerIndex >= 0) {
                handledIndices.add(i);
                handledIndices.add(partnerIndex);
                mountPairedCards(
                    compareParent,
                    {figure: current.figure, marks: currentMarks},
                    {figure: loaded[partnerIndex]!.figure, marks: numbered.figures[partnerIndex]!.marks},
                );
            } else if (compareParent) {
                // 同一个 data-nbdev-compare 内只有一侧写了 marks JSON 时，另一侧普通 figure 按相同局部框自动同步并排对比。
                const siblingFigures = [...compareParent.querySelectorAll<HTMLElement>("figure")].filter(
                    (el) => el.closest("[data-nbdev-compare]") === compareParent && el !== current.figure && !el.hasAttribute("data-nbdev-marks") && el.querySelector("img") !== null,
                );
                const sibling = siblingFigures[0] ?? null;
                handledIndices.add(i);
                if (sibling) {
                    const isCurrentFirst = Boolean(current.figure.compareDocumentPosition(sibling) & Node.DOCUMENT_POSITION_FOLLOWING);
                    if (isCurrentFirst) {
                        mountPairedCards(compareParent, {figure: current.figure, marks: currentMarks}, {figure: sibling, marks: []});
                    } else {
                        mountPairedCards(compareParent, {figure: sibling, marks: []}, {figure: current.figure, marks: currentMarks});
                    }
                } else {
                    mountSingleCards(current.figure, currentMarks);
                }
            } else {
                handledIndices.add(i);
                mountSingleCards(current.figure, currentMarks);
            }
        }

        if (classicFigures.length > 0) {
            renderLegendBar(classicFigures[0]!);
        }
        syncRepliedMarkers();

        window.addEventListener("resize", relayoutAll, {passive: true});
    }

    return {
        init,
        setDraftAnnotations(annotations, allowed) {
            canAnnotate = allowed;
            draftByMarkId = new Map();
            for (const ann of annotations) {
                if (ann.target.markId) draftByMarkId.set(ann.target.markId, ann);
            }
            syncRepliedMarkers();
        },
        isReplyOpen: () => activeReply !== null,
        closeReply: () => closePopover(true),
        setTheme(nextTheme) {
            theme = nextTheme;
            if (popHost) popHost.dataset.theme = nextTheme;
        },
        getMarksForImage(img) {
            const entry = byImage.get(img);
            if (!entry) return null;
            return {
                marks: entry.marks,
                hiddenCategories: [...hiddenCategories],
            };
        },
        getCardLightboxMeta(img) {
            const meta = cardLightboxByImg.get(img);
            if (!meta) return null;
            return {
                ...meta,
                hiddenCategories: [...hiddenCategories],
            };
        },
        toggleCategory,
        relayoutAll,
    };
}
