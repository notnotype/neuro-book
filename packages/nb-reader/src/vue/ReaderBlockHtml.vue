<script setup lang="ts">
/**
 * 阅读器里唯一使用 `v-html` 的组件（`src/v-html.test.ts` 守卫）。前提见同名 `.md`：传入的 HTML 必须已由宿主按净化合同净化，
 * 这里不再净化，也不对它含哪些标签做放宽。样式因此只认净化器已有的输出形状；块 HTML 在发布时存库、旧章保持旧形状，样式要容忍它们。
 *
 * 渲染后做两件客户端后处理，都因为净化器只能输出静态 HTML：
 * 1. `[data-color]` 是服务端校验过的文字色，不能直接当行内样式用（深纸面上读不清），改成按浅、深纸面各算一个值交给 CSS。
 * 2. 引文末段以全角破折号开头的是落款，净化器不给它标记，这里补 `data-quote-attribution` 供排版。
 */
import {onMounted, onUpdated, ref} from "vue";

import {mapBlockColor} from "./block-colors";

defineProps<{
    /** 已净化的块 HTML。 */
    readonly html: string;
}>();

const rootRef = ref<HTMLElement | null>(null);

const ATTRIBUTION_PREFIX = /^(?:——|──)\s*\S/u;
const COLOR_LIGHT = "--nb-reader-color-light";
const COLOR_DARK = "--nb-reader-color-dark";

function applyDataColors(root: HTMLElement): void {
    for (const el of root.querySelectorAll<HTMLElement>("[data-color]")) {
        const pair = mapBlockColor(el.getAttribute("data-color") ?? "");
        // 不合法的颜色不上色，文字用正文色；更新后同一节点复用时要把上一次的值清掉。
        if (pair === null) {
            el.style.removeProperty(COLOR_LIGHT);
            el.style.removeProperty(COLOR_DARK);
        } else {
            el.style.setProperty(COLOR_LIGHT, pair.light);
            el.style.setProperty(COLOR_DARK, pair.dark);
        }
    }
}

/** 只认引文的最后一个子元素、且引文至少有两段：只有一段的引文整段都是引文，不是“正文加落款”。 */
function markQuoteAttributions(root: HTMLElement): void {
    for (const stale of root.querySelectorAll("[data-quote-attribution]")) {
        stale.removeAttribute("data-quote-attribution");
    }
    for (const quote of root.querySelectorAll("blockquote")) {
        if (quote.children.length < 2) continue;
        const last = quote.lastElementChild;
        if (last?.tagName !== "P") continue;
        if (ATTRIBUTION_PREFIX.test(last.textContent?.trim() ?? "")) {
            last.setAttribute("data-quote-attribution", "true");
        }
    }
}

function enhanceRenderedHtml(): void {
    const root = rootRef.value;
    if (root === null) return;
    applyDataColors(root);
    markQuoteAttributions(root);
}

onMounted(enhanceRenderedHtml);
onUpdated(enhanceRenderedHtml);
</script>

<template>
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div ref="rootRef" class="nb-reader-block-html" v-html="html" />
</template>

<style scoped>
/* 样式只消费 nb-ui 的主题变量：不写字面颜色、不用等宽字体、不做负向溢出（分页测高与页内滚动不能被装饰撑出或裁切）。
   正文排版参数由放它的舞台经 `--nb-reader-*` 变量给，缺省值与 `DEFAULT_READER_PREFS` 一致。
   画法是“素笺版刻”：引用块左上直角书钩加淡线，标注块通栏题眉线，都不用底色与整圈边框。 */
.nb-reader-block-html {
    display: flow-root;
    font-family: var(--nb-reader-font-family, var(--font-display));
    font-size: var(--nb-reader-font-size, 17px);
    font-weight: var(--weight-normal);
    line-height: var(--nb-reader-line-height, 1.85);
    color: var(--page-ink);
    text-align: var(--nb-reader-text-align, justify);
    text-justify: inter-ideograph;
    line-break: strict;
    hanging-punctuation: allow-end;
    overflow-wrap: break-word;
    hyphens: none;
    user-select: text;
}

.nb-reader-block-html :deep(p) {
    margin: 0;
    text-indent: 2em;
}

.nb-reader-block-html :deep(p + p) {
    margin-top: calc(var(--nb-reader-font-size, 17px) * var(--nb-reader-para-spacing, 0.92));
}

.nb-reader-block-html :deep(strong),
.nb-reader-block-html :deep(b) {
    font-weight: var(--nb-reader-strong-weight, var(--weight-medium));
    color: var(--text-main);
}

/* 中文不做机械斜体变形，强调改换楷体字面（对齐 design-language 四、排版）。 */
.nb-reader-block-html :deep(em),
.nb-reader-block-html :deep(i) {
    font-style: normal;
    font-family: var(--font-emphasis, var(--font-display));
    color: color-mix(in srgb, var(--page-ink) 92%, var(--accent-main));
}

.nb-reader-block-html :deep(del),
.nb-reader-block-html :deep(s) {
    color: var(--text-muted);
    text-decoration-thickness: var(--border-w);
}

.nb-reader-block-html :deep(h1),
.nb-reader-block-html :deep(h2),
.nb-reader-block-html :deep(h3),
.nb-reader-block-html :deep(h4),
.nb-reader-block-html :deep(h5),
.nb-reader-block-html :deep(h6) {
    margin: 0;
    text-indent: 0;
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    letter-spacing: 0.02em;
    color: var(--page-ink);
}

.nb-reader-block-html :deep(h3),
.nb-reader-block-html :deep(h4),
.nb-reader-block-html :deep(h5),
.nb-reader-block-html :deep(h6) {
    font-size: var(--nb-reader-font-size, 17px);
}

/* 场景分隔线：居中三枚渐弱淡墨菱点夹渐隐细丝，取代呆板长灰杠。 */
.nb-reader-block-html :deep(hr) {
    border: 0;
    height: var(--space-5);
    width: min(14em, 64%);
    margin: var(--space-4) auto;
    background-color: transparent;
    background-image:
        linear-gradient(
            135deg,
            transparent 42%,
            color-mix(in srgb, var(--page-ink) 44%, transparent) 42%,
            color-mix(in srgb, var(--page-ink) 44%, transparent) 58%,
            transparent 58%
        ),
        linear-gradient(
            to right,
            transparent,
            color-mix(in srgb, var(--page-ink) 24%, transparent) 78%,
            transparent
        ),
        linear-gradient(
            to left,
            transparent,
            color-mix(in srgb, var(--page-ink) 24%, transparent) 78%,
            transparent
        );
    background-size:
        7px 7px,
        calc(50% - 14px) var(--border-w),
        calc(50% - 14px) var(--border-w);
    background-position:
        center center,
        left center,
        right center;
    background-repeat: no-repeat;
}

/* ---- 引用块与标注块共用排版韵律与语义调和色 ---- */
.nb-reader-block-html :deep(blockquote p),
.nb-reader-block-html :deep(.nb-callout p) {
    text-indent: 0;
}

.nb-reader-block-html :deep(blockquote p + p),
.nb-reader-block-html :deep(.nb-callout p + p) {
    margin-top: calc(var(--nb-reader-font-size, 17px) * 0.66);
}

.nb-reader-block-html :deep(blockquote p + ul),
.nb-reader-block-html :deep(blockquote p + ol),
.nb-reader-block-html :deep(blockquote ul + p),
.nb-reader-block-html :deep(blockquote ol + p),
.nb-reader-block-html :deep(.nb-callout p + ul),
.nb-reader-block-html :deep(.nb-callout p + ol),
.nb-reader-block-html :deep(.nb-callout ul + p),
.nb-reader-block-html :deep(.nb-callout ol + p) {
    margin-top: var(--space-4);
}

.nb-reader-block-html :deep(blockquote blockquote) {
    margin: var(--space-4) 0;
}

.nb-reader-block-html :deep(blockquote blockquote:first-child) {
    margin-top: 0;
}

.nb-reader-block-html :deep(blockquote blockquote:last-child) {
    margin-bottom: 0;
}

.nb-reader-block-html :deep(blockquote p[data-quote-attribution="true"]) {
    margin-top: var(--space-4);
    text-indent: 0;
    text-align: right;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    letter-spacing: 0.02em;
    text-wrap: pretty;
    color: color-mix(in srgb, var(--page-ink) 74%, var(--page-surface));
}

/* 将状态色与纸墨混匀，避免饱和警示色割裂书页；明暗两态均维持充足对比度。 */
.nb-reader-block-html :deep(.nb-callout) {
    --nb-reader-co-tone: color-mix(in srgb, var(--page-ink) 74%, var(--page-surface));
    --nb-reader-co-ink: color-mix(in srgb, var(--page-ink) 80%, var(--page-surface));
    --nb-reader-co-rule: color-mix(in srgb, var(--page-ink) 26%, transparent);
    --nb-reader-co-rule-strong: color-mix(in srgb, var(--page-ink) 48%, transparent);
    --nb-reader-co-wash: color-mix(in srgb, var(--bg-main) 36%, var(--page-surface));
    margin: 0;
    border-radius: 0;
    font-family: var(--font-display);
}

.nb-reader-block-html :deep(.nb-callout[data-kind="note" i]),
.nb-reader-block-html :deep(.nb-callout[data-kind="info" i]) {
    --nb-reader-co-tone: color-mix(in srgb, var(--status-info) 66%, var(--page-ink));
    --nb-reader-co-ink: color-mix(in srgb, var(--status-info) 64%, var(--page-ink));
    --nb-reader-co-rule: color-mix(in srgb, var(--status-info) 38%, var(--page-rule));
    --nb-reader-co-rule-strong: color-mix(in srgb, var(--status-info) 58%, var(--page-ink));
    --nb-reader-co-wash: color-mix(in srgb, var(--status-info-bg) 32%, color-mix(in srgb, var(--bg-main) 28%, var(--page-surface)));
}

.nb-reader-block-html :deep(.nb-callout[data-kind="tip" i]) {
    --nb-reader-co-tone: color-mix(in srgb, var(--status-success) 66%, var(--page-ink));
    --nb-reader-co-ink: color-mix(in srgb, var(--status-success) 64%, var(--page-ink));
    --nb-reader-co-rule: color-mix(in srgb, var(--status-success) 40%, var(--page-rule));
    --nb-reader-co-rule-strong: color-mix(in srgb, var(--status-success) 58%, var(--page-ink));
    --nb-reader-co-wash: color-mix(in srgb, var(--status-success-bg) 30%, color-mix(in srgb, var(--bg-main) 28%, var(--page-surface)));
}

.nb-reader-block-html :deep(.nb-callout[data-kind="warning" i]),
.nb-reader-block-html :deep(.nb-callout[data-kind="caution" i]) {
    --nb-reader-co-tone: color-mix(in srgb, var(--status-warning) 70%, var(--page-ink));
    --nb-reader-co-ink: color-mix(in srgb, var(--status-warning) 66%, var(--page-ink));
    --nb-reader-co-rule: color-mix(in srgb, var(--status-warning) 44%, var(--page-rule));
    --nb-reader-co-rule-strong: color-mix(in srgb, var(--status-warning) 66%, var(--page-ink));
    --nb-reader-co-wash: color-mix(in srgb, var(--status-warning-bg) 34%, color-mix(in srgb, var(--bg-main) 28%, var(--page-surface)));
}

.nb-reader-block-html :deep(.nb-callout[data-kind="danger" i]) {
    --nb-reader-co-tone: color-mix(in srgb, var(--status-danger) 74%, var(--page-ink));
    --nb-reader-co-ink: color-mix(in srgb, var(--status-danger) 70%, var(--page-ink));
    --nb-reader-co-rule: color-mix(in srgb, var(--status-danger) 48%, var(--page-rule));
    --nb-reader-co-rule-strong: color-mix(in srgb, var(--status-danger) 70%, var(--text-muted));
    --nb-reader-co-wash: color-mix(in srgb, var(--status-danger-bg) 36%, color-mix(in srgb, var(--bg-main) 24%, var(--page-surface)));
}

/* 标注标题前置纯 CSS 几何版刻符：缺省空心菱、note/info 双套方点、tip 空心圆环、warning 带心菱、danger 双套实菱。 */
.nb-reader-block-html :deep(.nb-callout-title::before) {
    content: "";
    flex: none;
    box-sizing: border-box;
    width: 6px;
    height: 6px;
    margin-inline: 1px;
    border: var(--border-w) solid var(--nb-reader-co-tone);
    border-radius: 0;
    background-color: transparent;
    transform: rotate(45deg);
}

.nb-reader-block-html :deep(.nb-callout[data-kind="note" i] > .nb-callout-title::before),
.nb-reader-block-html :deep(.nb-callout[data-kind="info" i] > .nb-callout-title::before) {
    width: 5px;
    height: 5px;
    margin-inline: 3px;
    border: 0;
    background-color: var(--nb-reader-co-tone);
    outline: var(--border-w) solid color-mix(in srgb, var(--nb-reader-co-tone) 42%, transparent);
    outline-offset: 2px;
    transform: none;
}

.nb-reader-block-html :deep(.nb-callout[data-kind="tip" i] > .nb-callout-title::before) {
    width: 7px;
    height: 7px;
    margin-inline: 1px;
    border: var(--border-w) solid var(--nb-reader-co-tone);
    border-radius: var(--radius-pill);
    background-color: transparent;
    transform: none;
}

.nb-reader-block-html :deep(.nb-callout[data-kind="warning" i] > .nb-callout-title::before),
.nb-reader-block-html :deep(.nb-callout[data-kind="caution" i] > .nb-callout-title::before) {
    width: 7px;
    height: 7px;
    margin-inline: 2px 3px;
    border: var(--border-w) solid var(--nb-reader-co-tone);
    background-image: radial-gradient(circle, var(--nb-reader-co-tone) 0, var(--nb-reader-co-tone) 1.4px, transparent 1.7px);
    transform: rotate(45deg);
}

.nb-reader-block-html :deep(.nb-callout[data-kind="danger" i] > .nb-callout-title::before) {
    width: 5px;
    height: 5px;
    margin-inline: 3px 4px;
    border: 0;
    background-color: var(--nb-reader-co-tone);
    outline: var(--border-w) solid color-mix(in srgb, var(--nb-reader-co-tone) 48%, transparent);
    outline-offset: 1.5px;
    transform: rotate(45deg);
}

/* ============================================================================
   方向 A：素笺版刻（开放无底色；引文用直角书钩与渐隐淡丝，标注用通眉版刻栏线）
   ============================================================================ */
.nb-reader-block-html :deep(blockquote) {
    position: relative;
    margin: 0;
    padding: var(--space-3) clamp(var(--space-4), 3.6%, var(--space-7)) var(--space-4) clamp(1.55em, 5.4%, 2.35em);
    border: 0;
    background-color: transparent;
    font-family: var(--font-emphasis, var(--font-display));
    color: color-mix(in srgb, var(--page-ink) 86%, var(--page-surface));
}

/* 左上挂角直角书钩，取代生硬的整条粗竖线与漂移字体引号。 */
.nb-reader-block-html :deep(blockquote::before) {
    content: "";
    position: absolute;
    top: var(--space-4);
    left: clamp(2px, 1.1%, 8px);
    width: 10px;
    height: 10px;
    border-top: calc(var(--border-w) * 2) solid color-mix(in srgb, var(--page-ink) 38%, transparent);
    border-left: calc(var(--border-w) * 2) solid color-mix(in srgb, var(--page-ink) 38%, transparent);
    pointer-events: none;
}

/* 自书钩下方垂落的一缕渐隐淡墨丝，跨半屏长引文仍可辨认边界而不显沉重。 */
.nb-reader-block-html :deep(blockquote::after) {
    content: "";
    position: absolute;
    top: calc(var(--space-4) + 14px);
    bottom: var(--space-3);
    left: clamp(2px, 1.1%, 8px);
    width: var(--border-w);
    background-image: linear-gradient(
        to bottom,
        color-mix(in srgb, var(--page-ink) 24%, transparent),
        color-mix(in srgb, var(--page-ink) 12%, transparent) 62%,
        transparent 100%
    );
    pointer-events: none;
}

/* 嵌套二层引文或标注内引文：去掉书钩，以极细虚线缩进退后一阶。 */
.nb-reader-block-html :deep(blockquote blockquote),
.nb-reader-block-html :deep(.nb-callout blockquote) {
    padding: var(--space-2) 0 var(--space-2) var(--space-5);
    border-left: var(--border-w) dashed color-mix(in srgb, var(--page-ink) 28%, transparent);
    font-size: var(--text-sm);
    line-height: var(--nb-reader-line-height, 1.85);
    color: color-mix(in srgb, var(--page-ink) 80%, var(--page-surface));
}

.nb-reader-block-html :deep(blockquote blockquote::before),
.nb-reader-block-html :deep(blockquote blockquote::after),
.nb-reader-block-html :deep(.nb-callout blockquote::before),
.nb-reader-block-html :deep(.nb-callout blockquote::after) {
    content: none;
}

/* 方向 A 标注块：通眉题栏 + 底栏呼应，无底盒、无左色条。 */
.nb-reader-block-html :deep(.nb-callout) {
    padding: var(--space-2) 0 var(--space-5);
    border-top: 0;
    border-right: 0;
    border-left: 0;
    border-bottom: var(--border-w) solid var(--nb-reader-co-rule);
    background-color: transparent;
    color: color-mix(in srgb, var(--page-ink) 88%, var(--page-surface));
}

.nb-reader-block-html :deep(.nb-callout[data-kind="tip" i]) {
    border-bottom-style: dashed;
    border-bottom-color: var(--nb-reader-co-rule-strong);
}

.nb-reader-block-html :deep(.nb-callout[data-kind="warning" i]),
.nb-reader-block-html :deep(.nb-callout[data-kind="caution" i]) {
    border-bottom: calc(var(--border-w) * 3) double var(--nb-reader-co-rule-strong);
}

/* danger 采用古籍文武子母双栏线（内细外粗），全部绘于底部内边距之上，不外溢。 */
.nb-reader-block-html :deep(.nb-callout[data-kind="danger" i]) {
    padding-bottom: calc(var(--space-5) + var(--space-2));
    border-bottom: 0;
    background-image: linear-gradient(
        to top,
        var(--nb-reader-co-rule-strong) 0,
        var(--nb-reader-co-rule-strong) 2px,
        transparent 2px,
        transparent 4px,
        var(--nb-reader-co-rule) 4px,
        var(--nb-reader-co-rule) 5px,
        transparent 5px
    );
    background-size: 100% 5px;
    background-position: left bottom;
    background-repeat: no-repeat;
}

.nb-reader-block-html :deep(.nb-callout > .nb-callout-title) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    margin: 0 0 var(--space-4);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    letter-spacing: 0.04em;
    color: var(--nb-reader-co-ink);
    text-indent: 0;
    text-align: left;
}

.nb-reader-block-html :deep(.nb-callout[data-kind="note" i] > .nb-callout-title),
.nb-reader-block-html :deep(.nb-callout[data-kind="info" i] > .nb-callout-title),
.nb-reader-block-html :deep(.nb-callout[data-kind="tip" i] > .nb-callout-title) {
    font-weight: var(--weight-medium);
}

.nb-reader-block-html :deep(.nb-callout[data-kind="warning" i] > .nb-callout-title),
.nb-reader-block-html :deep(.nb-callout[data-kind="caution" i] > .nb-callout-title) {
    font-weight: var(--weight-medium);
    letter-spacing: 0.08em;
}

.nb-reader-block-html :deep(.nb-callout[data-kind="danger" i] > .nb-callout-title) {
    font-weight: var(--weight-medium);
    letter-spacing: 0.1em;
}

.nb-reader-block-html :deep(.nb-callout > .nb-callout-title::after) {
    content: "";
    flex: 1 0 28px;
    height: 0;
    border-top: var(--border-w) solid var(--nb-reader-co-rule);
}

.nb-reader-block-html :deep(.nb-callout[data-kind="tip" i] > .nb-callout-title::after) {
    border-top-style: dashed;
    border-top-color: var(--nb-reader-co-rule-strong);
}

.nb-reader-block-html :deep(.nb-callout[data-kind="warning" i] > .nb-callout-title::after),
.nb-reader-block-html :deep(.nb-callout[data-kind="caution" i] > .nb-callout-title::after) {
    border-top: calc(var(--border-w) * 3) double var(--nb-reader-co-rule-strong);
}

.nb-reader-block-html :deep(.nb-callout[data-kind="danger" i] > .nb-callout-title::after) {
    border-top: 0;
    height: 5px;
    background-image: linear-gradient(
        to bottom,
        var(--nb-reader-co-rule-strong) 0,
        var(--nb-reader-co-rule-strong) 2px,
        transparent 2px,
        transparent 4px,
        var(--nb-reader-co-rule) 4px,
        var(--nb-reader-co-rule) 5px,
        transparent 5px
    );
}

/* 无标题标注块：不编造缺省文字，顶部绘与语义同构的眉线起笔。 */
.nb-reader-block-html :deep(.nb-callout:not(:has(> .nb-callout-title))) {
    padding-top: var(--space-3);
}

.nb-reader-block-html :deep(.nb-callout:not(:has(> .nb-callout-title))::before) {
    content: "";
    display: block;
    height: 7px;
    margin-bottom: var(--space-4);
    background-image:
        linear-gradient(
            135deg,
            transparent 40%,
            var(--nb-reader-co-tone) 40%,
            var(--nb-reader-co-tone) 60%,
            transparent 60%
        ),
        linear-gradient(to right, var(--nb-reader-co-rule), var(--nb-reader-co-rule));
    background-size:
        7px 7px,
        calc(100% - 15px) var(--border-w);
    background-position:
        left center,
        right center;
    background-repeat: no-repeat;
}

.nb-reader-block-html :deep(.nb-callout[data-kind="note" i]:not(:has(> .nb-callout-title))::before),
.nb-reader-block-html :deep(.nb-callout[data-kind="info" i]:not(:has(> .nb-callout-title))::before) {
    background-image:
        linear-gradient(var(--nb-reader-co-tone), var(--nb-reader-co-tone)),
        linear-gradient(to right, var(--nb-reader-co-rule), var(--nb-reader-co-rule));
    background-size:
        5px 5px,
        calc(100% - 13px) var(--border-w);
}

.nb-reader-block-html :deep(.nb-callout[data-kind="tip" i]:not(:has(> .nb-callout-title))::before) {
    background-image:
        radial-gradient(circle, transparent 0, transparent 2px, var(--nb-reader-co-tone) 2.2px, var(--nb-reader-co-tone) 3.2px, transparent 3.4px),
        repeating-linear-gradient(to right, var(--nb-reader-co-rule-strong) 0, var(--nb-reader-co-rule-strong) 5px, transparent 5px, transparent 9px);
    background-size:
        7px 7px,
        calc(100% - 15px) var(--border-w);
}

.nb-reader-block-html :deep(.nb-callout[data-kind="warning" i]:not(:has(> .nb-callout-title))::before),
.nb-reader-block-html :deep(.nb-callout[data-kind="caution" i]:not(:has(> .nb-callout-title))::before) {
    background-image:
        linear-gradient(135deg, transparent 36%, var(--nb-reader-co-tone) 36%, var(--nb-reader-co-tone) 64%, transparent 64%),
        linear-gradient(to bottom, var(--nb-reader-co-rule-strong) 0, var(--nb-reader-co-rule-strong) 1px, transparent 1px, transparent 2px, var(--nb-reader-co-rule-strong) 2px, var(--nb-reader-co-rule-strong) 3px);
    background-size:
        7px 7px,
        calc(100% - 15px) 3px;
}

.nb-reader-block-html :deep(.nb-callout[data-kind="danger" i]:not(:has(> .nb-callout-title))::before) {
    background-image:
        linear-gradient(135deg, transparent 32%, var(--nb-reader-co-tone) 32%, var(--nb-reader-co-tone) 68%, transparent 68%),
        linear-gradient(to bottom, var(--nb-reader-co-rule-strong) 0, var(--nb-reader-co-rule-strong) 2px, transparent 2px, transparent 4px, var(--nb-reader-co-rule) 4px, var(--nb-reader-co-rule) 5px);
    background-size:
        7px 7px,
        calc(100% - 15px) 5px;
}


/* ---- 协调其余方言块 ---- */
/* 双语对照（DOM 中译文在前，通过 order 呈现原文在上、译文在下）：去掉厚重灰盒，改以原刻与短杠释文呼应书页节奏。 */
.nb-reader-block-html :deep(.nb-bilingual) {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: 0;
    padding: var(--space-4) clamp(var(--space-3), 3.6%, var(--space-7));
    border-top: 0;
    border-bottom: 0;
    background-color: transparent;
}


.nb-reader-block-html :deep(.nb-bilingual > *) {
    order: 1;
}

.nb-reader-block-html :deep(.nb-bilingual p) {
    margin-top: 0;
    text-indent: 0;
}

.nb-reader-block-html :deep(.nb-bilingual > :not(.nb-bilingual__translation)) {
    color: var(--page-ink);
}

.nb-reader-block-html :deep(.nb-bilingual .nb-bilingual__translation) {
    order: 2;
    padding-top: var(--space-3);
    background-image: linear-gradient(to right, var(--page-rule), var(--page-rule));
    background-size: 2.6em var(--border-w);
    background-position: left top;
    background-repeat: no-repeat;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}


.nb-reader-block-html :deep(.nb-align[data-align="left"]) {
    text-align: left;
}

.nb-reader-block-html :deep(.nb-align[data-align="center"]) {
    text-align: center;
    padding: var(--space-5) var(--space-4);
    background-image:
        linear-gradient(to right, var(--page-rule), var(--page-rule)),
        linear-gradient(to right, var(--page-rule), var(--page-rule));
    background-size:
        2.2em var(--border-w),
        2.2em var(--border-w);
    background-position:
        center top,
        center bottom;
    background-repeat: no-repeat;
    font-family: var(--font-emphasis, var(--font-display));
    color: color-mix(in srgb, var(--page-ink) 84%, var(--page-surface));
}

.nb-reader-block-html :deep(.nb-align[data-align="right"]) {
    text-align: right;
}

.nb-reader-block-html :deep(.nb-align[data-align="justify"]) {
    text-align: justify;
}

.nb-reader-block-html :deep(.nb-align p) {
    text-indent: 0;
}

.nb-reader-block-html :deep(ul),
.nb-reader-block-html :deep(ol) {
    margin: 0;
    padding-left: 1.5em;
}

.nb-reader-block-html :deep(ul) {
    list-style-type: disc;
}

.nb-reader-block-html :deep(ul ul) {
    margin-top: var(--space-2);
    list-style-type: circle;
}

.nb-reader-block-html :deep(ol) {
    list-style-type: decimal;
    font-variant-numeric: tabular-nums;
}

.nb-reader-block-html :deep(ol ol) {
    margin-top: var(--space-2);
}

.nb-reader-block-html :deep(li::marker) {
    color: color-mix(in srgb, var(--page-ink) 56%, var(--page-surface));
}

.nb-reader-block-html :deep(li + li) {
    margin-top: var(--space-2);
}

.nb-reader-block-html :deep(li p) {
    text-indent: 0;
}

.nb-reader-block-html :deep(ruby) {
    ruby-position: over;
}

.nb-reader-block-html :deep(ruby rt) {
    font-family: var(--font-ui);
    font-size: 0.56em;
    font-weight: var(--weight-normal);
    line-height: 1;
    letter-spacing: 0.02em;
    color: color-mix(in srgb, var(--page-ink) 66%, var(--page-surface));
}

/* 批注高亮改用温润底沿淡染，避免冷色整块背景像软件选区。 */
.nb-reader-block-html :deep(mark) {
    background-color: transparent;
    background-image: linear-gradient(
        to top,
        color-mix(in srgb, var(--status-warning) 26%, transparent) 0,
        color-mix(in srgb, var(--status-warning) 26%, transparent) 42%,
        transparent 42%
    );
    color: inherit;
    padding: 0 var(--space-1);
    border-radius: 0;
    -webkit-box-decoration-break: clone;
    box-decoration-break: clone;
}

.nb-reader-block-html :deep(sup),
.nb-reader-block-html :deep(sub) {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 0;
    font-variant-numeric: tabular-nums;
}

.nb-reader-block-html :deep(.nb-footnote-ref) {
    margin-left: var(--space-1);
    color: var(--accent-text);
}

/* 传统纸书脚注：左齐短实细线起笔，避免满宽虚线与 tip 标注块撞线形。 */
.nb-reader-block-html :deep(.nb-footnote-def) {
    padding-top: var(--space-4);
    border-top: 0;
    background-image: linear-gradient(to right, color-mix(in srgb, var(--page-ink) 30%, transparent), color-mix(in srgb, var(--page-ink) 30%, transparent));
    background-size: 4.5em var(--border-w);
    background-position: left top;
    background-repeat: no-repeat;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.nb-reader-block-html :deep(.nb-footnote-def p) {
    text-indent: 0;
}

.nb-reader-block-html :deep(a) {
    color: var(--accent-text);
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--accent-text) 42%, transparent);
    text-underline-offset: 0.22em;
    text-decoration-thickness: var(--border-w);
}

.nb-reader-block-html :deep(a:hover) {
    text-decoration-color: var(--accent-text);
}

.nb-reader-block-html :deep(.nb-image-fallback) {
    display: inline-block;
    padding: var(--space-1) var(--space-3);
    border: var(--border-w) dashed var(--border-color);
    border-radius: var(--radius-control);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

/* 作者给的文字颜色：JS 已按两张标称纸面各算好一个够对比度的值（见 block-colors.ts），这里按纸面明暗选。
   light-dark() 读的是 color-scheme，所以放纸面的元素必须带与纸面一致的 color-scheme。
   颜色不合法时两个变量都没有，声明在计算时失效、文字继承正文色。写在 mark 的 color: inherit 之后才压得过它。 */
.nb-reader-block-html :deep([data-color]) {
    color: light-dark(var(--nb-reader-color-light), var(--nb-reader-color-dark));
}

/* 待办列表：净化器输出 `<li><input type="checkbox" disabled> 文字</li>`，勾选框挂在原本放项目符号的位置。 */
.nb-reader-block-html :deep(li:has(> input[type="checkbox"]:first-child)) {
    list-style: none;
}

.nb-reader-block-html :deep(input[type="checkbox"]) {
    margin: 0 0.4em 0 -1.4em;
    vertical-align: -0.1em;
    accent-color: var(--accent-main);
}
</style>
