<script lang="ts">
/**
 * 仅原型阶段用于对比两套引用/标注视觉方向（`a` 素笺版刻 / `b` 夹页印签），
 * 真实站点实现时只保留定稿的一个并移除该类型与 prop。
 */
export type QuoteStyle = "a" | "b";
</script>

<script setup lang="ts">
/**
 * 阅读器原型中唯一允许使用 `v-html` 的组件；
 * 真实站点实现中直接替换为 `packages/nb-site-novels-web/src/components/SanitizedBlockHtml.vue`。
 * 仅接收与 `packages/nb-site-novels/src/content/sanitizer.ts` 输出形状一致的净化 HTML：
 * 1. 沿用 `SanitizedBlockHtml.vue` 的规则将安全的 `[data-color]` 属性映射到文字色；
 * 2. 因 `sanitizer.ts` 当前不输出引用署名类，挂载/更新时轻量标记以全角破折号（`——` / `──`）
 *    开头的引用末段（`data-quote-attribution="true"`），供落款排版使用。
 */
import {onMounted, onUpdated, ref} from "vue";

const props = withDefaults(
    defineProps<{
        readonly html: string;
        /** 仅原型阶段用于切换两套引用/标注视觉方向，实现时只留定稿的一个。 */
        readonly quoteStyle?: QuoteStyle;
    }>(),
    {
        quoteStyle: "a",
    },
);

const rootRef = ref<HTMLElement | null>(null);

const SAFE_COLOR = /^(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|(?:rgb|hsl)a?\(\s*[0-9.%\s,/+-]{3,40}\))$/u;
const ATTRIBUTION_PREFIX = /^(?:——|──)\s*\S/u;

function applyDataColors(root: HTMLElement): void {
    const nodes = root.querySelectorAll<HTMLElement>("[data-color]");
    for (const el of nodes) {
        const raw = el.getAttribute("data-color")?.trim() ?? "";
        if (SAFE_COLOR.test(raw)) {
            el.style.color = raw;
        } else {
            el.style.removeProperty("color");
        }
    }
}

function markQuoteAttributions(root: HTMLElement): void {
    for (const stale of root.querySelectorAll<HTMLElement>("[data-quote-attribution]")) {
        stale.removeAttribute("data-quote-attribution");
    }
    for (const quote of root.querySelectorAll("blockquote")) {
        if (quote.children.length < 2) continue;
        const last = quote.lastElementChild;
        if (!(last instanceof HTMLParagraphElement)) continue;
        const text = last.textContent?.trim() ?? "";
        if (ATTRIBUTION_PREFIX.test(text)) {
            last.setAttribute("data-quote-attribution", "true");
        }
    }
}

function enhanceRenderedHtml(): void {
    const root = rootRef.value;
    if (!root) return;
    applyDataColors(root);
    markQuoteAttributions(root);
}

onMounted(enhanceRenderedHtml);
onUpdated(enhanceRenderedHtml);
</script>

<template>
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div
        ref="rootRef"
        class="nr2-block-html select-text"
        :class="`nr2-block-html--quote-${props.quoteStyle}`"
        :data-quote-style="props.quoteStyle"
        v-html="props.html"
    />
</template>

<style scoped>
/* 样式严格消费 nb-ui 主题变量与令牌：零字面颜色、零字面圆角、禁用等宽字体。
   字号保持既定 4 档（--nr2-font-size / --text-xl / --text-sm / --text-xs）+ 1 个例外（rt 0.56em）；
   字重仅使用 --weight-normal（400）与 --weight-medium（500）。
   所有装饰均收束于块自身 border-box 内，无负向溢出，确保分页测高与页内滚动不发生裁切。 */
.nr2-block-html {
    display: flow-root;
    font-family: var(--nr2-font-family, var(--font-display));
    font-size: var(--nr2-font-size);
    font-weight: var(--weight-normal);
    line-height: var(--nr2-line-height);
    color: var(--page-ink);
    text-align: var(--nr2-text-align, justify);
    text-justify: inter-ideograph;
    line-break: strict;
    hanging-punctuation: allow-end;
    overflow-wrap: break-word;
    hyphens: none;
}

.nr2-block-html :deep(p) {
    margin: 0;
    text-indent: 2em;
}

.nr2-block-html :deep(p + p) {
    margin-top: calc(var(--nr2-font-size) * var(--nr2-para-spacing, 0.92));
}

.nr2-block-html :deep(strong),
.nr2-block-html :deep(b) {
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

/* 中文不做机械斜体变形，强调改换楷体字面（对齐 design-language 四、排版）。 */
.nr2-block-html :deep(em),
.nr2-block-html :deep(i) {
    font-style: normal;
    font-family: var(--font-emphasis, var(--font-display));
    color: color-mix(in srgb, var(--page-ink) 92%, var(--accent-main));
}

.nr2-block-html :deep(del),
.nr2-block-html :deep(s) {
    color: var(--text-muted);
    text-decoration-thickness: var(--border-w);
}

.nr2-block-html :deep(h1),
.nr2-block-html :deep(h2),
.nr2-block-html :deep(h3),
.nr2-block-html :deep(h4),
.nr2-block-html :deep(h5),
.nr2-block-html :deep(h6) {
    margin: 0;
    text-indent: 0;
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    letter-spacing: 0.02em;
    color: var(--page-ink);
}

.nr2-block-html :deep(h3),
.nr2-block-html :deep(h4),
.nr2-block-html :deep(h5),
.nr2-block-html :deep(h6) {
    font-size: var(--nr2-font-size);
}

/* 场景分隔线：居中三枚渐弱淡墨菱点夹渐隐细丝，取代呆板长灰杠。 */
.nr2-block-html :deep(hr) {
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
.nr2-block-html :deep(blockquote p),
.nr2-block-html :deep(.nb-callout p) {
    text-indent: 0;
}

.nr2-block-html :deep(blockquote p + p),
.nr2-block-html :deep(.nb-callout p + p) {
    margin-top: calc(var(--nr2-font-size) * 0.66);
}

.nr2-block-html :deep(blockquote p + ul),
.nr2-block-html :deep(blockquote p + ol),
.nr2-block-html :deep(blockquote ul + p),
.nr2-block-html :deep(blockquote ol + p),
.nr2-block-html :deep(.nb-callout p + ul),
.nr2-block-html :deep(.nb-callout p + ol),
.nr2-block-html :deep(.nb-callout ul + p),
.nr2-block-html :deep(.nb-callout ol + p) {
    margin-top: var(--space-4);
}

.nr2-block-html :deep(blockquote blockquote) {
    margin: var(--space-4) 0;
}

.nr2-block-html :deep(blockquote blockquote:first-child) {
    margin-top: 0;
}

.nr2-block-html :deep(blockquote blockquote:last-child) {
    margin-bottom: 0;
}

.nr2-block-html :deep(blockquote p[data-quote-attribution="true"]) {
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
.nr2-block-html :deep(.nb-callout) {
    --nr2-co-tone: color-mix(in srgb, var(--page-ink) 74%, var(--page-surface));
    --nr2-co-ink: color-mix(in srgb, var(--page-ink) 80%, var(--page-surface));
    --nr2-co-rule: color-mix(in srgb, var(--page-ink) 26%, transparent);
    --nr2-co-rule-strong: color-mix(in srgb, var(--page-ink) 48%, transparent);
    --nr2-co-wash: color-mix(in srgb, var(--bg-main) 36%, var(--page-surface));
    margin: 0;
    border-radius: 0;
    font-family: var(--font-display);
}

.nr2-block-html :deep(.nb-callout[data-kind="note" i]),
.nr2-block-html :deep(.nb-callout[data-kind="info" i]) {
    --nr2-co-tone: color-mix(in srgb, var(--status-info) 66%, var(--page-ink));
    --nr2-co-ink: color-mix(in srgb, var(--status-info) 64%, var(--page-ink));
    --nr2-co-rule: color-mix(in srgb, var(--status-info) 38%, var(--page-rule));
    --nr2-co-rule-strong: color-mix(in srgb, var(--status-info) 58%, var(--page-ink));
    --nr2-co-wash: color-mix(in srgb, var(--status-info-bg) 32%, color-mix(in srgb, var(--bg-main) 28%, var(--page-surface)));
}

.nr2-block-html :deep(.nb-callout[data-kind="tip" i]) {
    --nr2-co-tone: color-mix(in srgb, var(--status-success) 66%, var(--page-ink));
    --nr2-co-ink: color-mix(in srgb, var(--status-success) 64%, var(--page-ink));
    --nr2-co-rule: color-mix(in srgb, var(--status-success) 40%, var(--page-rule));
    --nr2-co-rule-strong: color-mix(in srgb, var(--status-success) 58%, var(--page-ink));
    --nr2-co-wash: color-mix(in srgb, var(--status-success-bg) 30%, color-mix(in srgb, var(--bg-main) 28%, var(--page-surface)));
}

.nr2-block-html :deep(.nb-callout[data-kind="warning" i]),
.nr2-block-html :deep(.nb-callout[data-kind="caution" i]) {
    --nr2-co-tone: color-mix(in srgb, var(--status-warning) 70%, var(--page-ink));
    --nr2-co-ink: color-mix(in srgb, var(--status-warning) 66%, var(--page-ink));
    --nr2-co-rule: color-mix(in srgb, var(--status-warning) 44%, var(--page-rule));
    --nr2-co-rule-strong: color-mix(in srgb, var(--status-warning) 66%, var(--page-ink));
    --nr2-co-wash: color-mix(in srgb, var(--status-warning-bg) 34%, color-mix(in srgb, var(--bg-main) 28%, var(--page-surface)));
}

.nr2-block-html :deep(.nb-callout[data-kind="danger" i]) {
    --nr2-co-tone: color-mix(in srgb, var(--status-danger) 74%, var(--page-ink));
    --nr2-co-ink: color-mix(in srgb, var(--status-danger) 70%, var(--page-ink));
    --nr2-co-rule: color-mix(in srgb, var(--status-danger) 48%, var(--page-rule));
    --nr2-co-rule-strong: color-mix(in srgb, var(--status-danger) 70%, var(--text-muted));
    --nr2-co-wash: color-mix(in srgb, var(--status-danger-bg) 36%, color-mix(in srgb, var(--bg-main) 24%, var(--page-surface)));
}

/* 标注标题前置纯 CSS 几何版刻符：缺省空心菱、note/info 双套方点、tip 空心圆环、warning 带心菱、danger 双套实菱。 */
.nr2-block-html :deep(.nb-callout-title::before) {
    content: "";
    flex: none;
    box-sizing: border-box;
    width: 6px;
    height: 6px;
    margin-inline: 1px;
    border: var(--border-w) solid var(--nr2-co-tone);
    border-radius: 0;
    background-color: transparent;
    transform: rotate(45deg);
}

.nr2-block-html :deep(.nb-callout[data-kind="note" i] > .nb-callout-title::before),
.nr2-block-html :deep(.nb-callout[data-kind="info" i] > .nb-callout-title::before) {
    width: 5px;
    height: 5px;
    margin-inline: 3px;
    border: 0;
    background-color: var(--nr2-co-tone);
    outline: var(--border-w) solid color-mix(in srgb, var(--nr2-co-tone) 42%, transparent);
    outline-offset: 2px;
    transform: none;
}

.nr2-block-html :deep(.nb-callout[data-kind="tip" i] > .nb-callout-title::before) {
    width: 7px;
    height: 7px;
    margin-inline: 1px;
    border: var(--border-w) solid var(--nr2-co-tone);
    border-radius: var(--radius-pill);
    background-color: transparent;
    transform: none;
}

.nr2-block-html :deep(.nb-callout[data-kind="warning" i] > .nb-callout-title::before),
.nr2-block-html :deep(.nb-callout[data-kind="caution" i] > .nb-callout-title::before) {
    width: 7px;
    height: 7px;
    margin-inline: 2px 3px;
    border: var(--border-w) solid var(--nr2-co-tone);
    background-image: radial-gradient(circle, var(--nr2-co-tone) 0, var(--nr2-co-tone) 1.4px, transparent 1.7px);
    transform: rotate(45deg);
}

.nr2-block-html :deep(.nb-callout[data-kind="danger" i] > .nb-callout-title::before) {
    width: 5px;
    height: 5px;
    margin-inline: 3px 4px;
    border: 0;
    background-color: var(--nr2-co-tone);
    outline: var(--border-w) solid color-mix(in srgb, var(--nr2-co-tone) 48%, transparent);
    outline-offset: 1.5px;
    transform: rotate(45deg);
}

/* ============================================================================
   方向 A：素笺版刻（开放无底色；引文用直角书钩与渐隐淡丝，标注用通眉版刻栏线）
   ============================================================================ */
.nr2-block-html--quote-a :deep(blockquote) {
    position: relative;
    margin: 0;
    padding: var(--space-3) clamp(var(--space-4), 3.6%, var(--space-7)) var(--space-4) clamp(1.55em, 5.4%, 2.35em);
    border: 0;
    background-color: transparent;
    font-family: var(--font-emphasis, var(--font-display));
    color: color-mix(in srgb, var(--page-ink) 86%, var(--page-surface));
}

/* 左上挂角直角书钩，取代生硬的整条粗竖线与漂移字体引号。 */
.nr2-block-html--quote-a :deep(blockquote::before) {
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
.nr2-block-html--quote-a :deep(blockquote::after) {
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
.nr2-block-html--quote-a :deep(blockquote blockquote),
.nr2-block-html--quote-a :deep(.nb-callout blockquote) {
    padding: var(--space-2) 0 var(--space-2) var(--space-5);
    border-left: var(--border-w) dashed color-mix(in srgb, var(--page-ink) 28%, transparent);
    font-size: var(--text-sm);
    line-height: var(--nr2-line-height);
    color: color-mix(in srgb, var(--page-ink) 80%, var(--page-surface));
}

.nr2-block-html--quote-a :deep(blockquote blockquote::before),
.nr2-block-html--quote-a :deep(blockquote blockquote::after),
.nr2-block-html--quote-a :deep(.nb-callout blockquote::before),
.nr2-block-html--quote-a :deep(.nb-callout blockquote::after) {
    content: none;
}

/* 方向 A 标注块：通眉题栏 + 底栏呼应，无底盒、无左色条。 */
.nr2-block-html--quote-a :deep(.nb-callout) {
    padding: var(--space-2) 0 var(--space-5);
    border-top: 0;
    border-right: 0;
    border-left: 0;
    border-bottom: var(--border-w) solid var(--nr2-co-rule);
    background-color: transparent;
    color: color-mix(in srgb, var(--page-ink) 88%, var(--page-surface));
}

.nr2-block-html--quote-a :deep(.nb-callout[data-kind="tip" i]) {
    border-bottom-style: dashed;
    border-bottom-color: var(--nr2-co-rule-strong);
}

.nr2-block-html--quote-a :deep(.nb-callout[data-kind="warning" i]),
.nr2-block-html--quote-a :deep(.nb-callout[data-kind="caution" i]) {
    border-bottom: calc(var(--border-w) * 3) double var(--nr2-co-rule-strong);
}

/* danger 采用古籍文武子母双栏线（内细外粗），全部绘于底部内边距之上，不外溢。 */
.nr2-block-html--quote-a :deep(.nb-callout[data-kind="danger" i]) {
    padding-bottom: calc(var(--space-5) + var(--space-2));
    border-bottom: 0;
    background-image: linear-gradient(
        to top,
        var(--nr2-co-rule-strong) 0,
        var(--nr2-co-rule-strong) 2px,
        transparent 2px,
        transparent 4px,
        var(--nr2-co-rule) 4px,
        var(--nr2-co-rule) 5px,
        transparent 5px
    );
    background-size: 100% 5px;
    background-position: left bottom;
    background-repeat: no-repeat;
}

.nr2-block-html--quote-a :deep(.nb-callout > .nb-callout-title) {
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
    color: var(--nr2-co-ink);
    text-indent: 0;
    text-align: left;
}

.nr2-block-html--quote-a :deep(.nb-callout[data-kind="note" i] > .nb-callout-title),
.nr2-block-html--quote-a :deep(.nb-callout[data-kind="info" i] > .nb-callout-title),
.nr2-block-html--quote-a :deep(.nb-callout[data-kind="tip" i] > .nb-callout-title) {
    font-weight: var(--weight-medium);
}

.nr2-block-html--quote-a :deep(.nb-callout[data-kind="warning" i] > .nb-callout-title),
.nr2-block-html--quote-a :deep(.nb-callout[data-kind="caution" i] > .nb-callout-title) {
    font-weight: var(--weight-medium);
    letter-spacing: 0.08em;
}

.nr2-block-html--quote-a :deep(.nb-callout[data-kind="danger" i] > .nb-callout-title) {
    font-weight: var(--weight-medium);
    letter-spacing: 0.1em;
}

.nr2-block-html--quote-a :deep(.nb-callout > .nb-callout-title::after) {
    content: "";
    flex: 1 0 28px;
    height: 0;
    border-top: var(--border-w) solid var(--nr2-co-rule);
}

.nr2-block-html--quote-a :deep(.nb-callout[data-kind="tip" i] > .nb-callout-title::after) {
    border-top-style: dashed;
    border-top-color: var(--nr2-co-rule-strong);
}

.nr2-block-html--quote-a :deep(.nb-callout[data-kind="warning" i] > .nb-callout-title::after),
.nr2-block-html--quote-a :deep(.nb-callout[data-kind="caution" i] > .nb-callout-title::after) {
    border-top: calc(var(--border-w) * 3) double var(--nr2-co-rule-strong);
}

.nr2-block-html--quote-a :deep(.nb-callout[data-kind="danger" i] > .nb-callout-title::after) {
    border-top: 0;
    height: 5px;
    background-image: linear-gradient(
        to bottom,
        var(--nr2-co-rule-strong) 0,
        var(--nr2-co-rule-strong) 2px,
        transparent 2px,
        transparent 4px,
        var(--nr2-co-rule) 4px,
        var(--nr2-co-rule) 5px,
        transparent 5px
    );
}

/* 无标题标注块：不编造缺省文字，顶部绘与语义同构的眉线起笔。 */
.nr2-block-html--quote-a :deep(.nb-callout:not(:has(> .nb-callout-title))) {
    padding-top: var(--space-3);
}

.nr2-block-html--quote-a :deep(.nb-callout:not(:has(> .nb-callout-title))::before) {
    content: "";
    display: block;
    height: 7px;
    margin-bottom: var(--space-4);
    background-image:
        linear-gradient(
            135deg,
            transparent 40%,
            var(--nr2-co-tone) 40%,
            var(--nr2-co-tone) 60%,
            transparent 60%
        ),
        linear-gradient(to right, var(--nr2-co-rule), var(--nr2-co-rule));
    background-size:
        7px 7px,
        calc(100% - 15px) var(--border-w);
    background-position:
        left center,
        right center;
    background-repeat: no-repeat;
}

.nr2-block-html--quote-a :deep(.nb-callout[data-kind="note" i]:not(:has(> .nb-callout-title))::before),
.nr2-block-html--quote-a :deep(.nb-callout[data-kind="info" i]:not(:has(> .nb-callout-title))::before) {
    background-image:
        linear-gradient(var(--nr2-co-tone), var(--nr2-co-tone)),
        linear-gradient(to right, var(--nr2-co-rule), var(--nr2-co-rule));
    background-size:
        5px 5px,
        calc(100% - 13px) var(--border-w);
}

.nr2-block-html--quote-a :deep(.nb-callout[data-kind="tip" i]:not(:has(> .nb-callout-title))::before) {
    background-image:
        radial-gradient(circle, transparent 0, transparent 2px, var(--nr2-co-tone) 2.2px, var(--nr2-co-tone) 3.2px, transparent 3.4px),
        repeating-linear-gradient(to right, var(--nr2-co-rule-strong) 0, var(--nr2-co-rule-strong) 5px, transparent 5px, transparent 9px);
    background-size:
        7px 7px,
        calc(100% - 15px) var(--border-w);
}

.nr2-block-html--quote-a :deep(.nb-callout[data-kind="warning" i]:not(:has(> .nb-callout-title))::before),
.nr2-block-html--quote-a :deep(.nb-callout[data-kind="caution" i]:not(:has(> .nb-callout-title))::before) {
    background-image:
        linear-gradient(135deg, transparent 36%, var(--nr2-co-tone) 36%, var(--nr2-co-tone) 64%, transparent 64%),
        linear-gradient(to bottom, var(--nr2-co-rule-strong) 0, var(--nr2-co-rule-strong) 1px, transparent 1px, transparent 2px, var(--nr2-co-rule-strong) 2px, var(--nr2-co-rule-strong) 3px);
    background-size:
        7px 7px,
        calc(100% - 15px) 3px;
}

.nr2-block-html--quote-a :deep(.nb-callout[data-kind="danger" i]:not(:has(> .nb-callout-title))::before) {
    background-image:
        linear-gradient(135deg, transparent 32%, var(--nr2-co-tone) 32%, var(--nr2-co-tone) 68%, transparent 68%),
        linear-gradient(to bottom, var(--nr2-co-rule-strong) 0, var(--nr2-co-rule-strong) 2px, transparent 2px, transparent 4px, var(--nr2-co-rule) 4px, var(--nr2-co-rule) 5px);
    background-size:
        7px 7px,
        calc(100% - 15px) 5px;
}

/* ============================================================================
   方向 B：夹页印签（微沉裁纸笺底；引文配四角压角线，标注配四边等厚细框与印章题签）
   ============================================================================ */
.nr2-block-html--quote-b :deep(blockquote) {
    --nr2-corner-ink: color-mix(in srgb, var(--page-ink) 32%, transparent);
    position: relative;
    margin: 0;
    padding: var(--space-5) clamp(var(--space-5), 4.6%, var(--space-7));
    border: 0;
    border-radius: 0;
    background-color: color-mix(in srgb, var(--bg-main) 46%, var(--page-surface));
    /* 四只内缩装帧压角线（无负定位溢出，长引文页内滚动不裁切）。 */
    background-image:
        linear-gradient(var(--nr2-corner-ink), var(--nr2-corner-ink)),
        linear-gradient(var(--nr2-corner-ink), var(--nr2-corner-ink)),
        linear-gradient(var(--nr2-corner-ink), var(--nr2-corner-ink)),
        linear-gradient(var(--nr2-corner-ink), var(--nr2-corner-ink)),
        linear-gradient(var(--nr2-corner-ink), var(--nr2-corner-ink)),
        linear-gradient(var(--nr2-corner-ink), var(--nr2-corner-ink)),
        linear-gradient(var(--nr2-corner-ink), var(--nr2-corner-ink)),
        linear-gradient(var(--nr2-corner-ink), var(--nr2-corner-ink));
    background-size:
        11px var(--border-w),
        var(--border-w) 11px,
        11px var(--border-w),
        var(--border-w) 11px,
        11px var(--border-w),
        var(--border-w) 11px,
        11px var(--border-w),
        var(--border-w) 11px;
    background-position:
        left var(--space-2) top var(--space-2),
        left var(--space-2) top var(--space-2),
        right var(--space-2) top var(--space-2),
        right var(--space-2) top var(--space-2),
        left var(--space-2) bottom var(--space-2),
        left var(--space-2) bottom var(--space-2),
        right var(--space-2) bottom var(--space-2),
        right var(--space-2) bottom var(--space-2);
    background-repeat: no-repeat;
    font-family: var(--font-emphasis, var(--font-display));
    color: color-mix(in srgb, var(--page-ink) 88%, var(--page-surface));
}

/* 嵌套二层或标注内引文：底色反转回原纸色，配单细全框形成叠笺层次。 */
.nr2-block-html--quote-b :deep(blockquote blockquote),
.nr2-block-html--quote-b :deep(.nb-callout blockquote) {
    padding: var(--space-4) var(--space-5);
    background-color: var(--page-surface);
    background-image: none;
    border: var(--border-w) solid var(--page-rule);
    font-size: var(--text-sm);
    line-height: var(--nr2-line-height);
    color: color-mix(in srgb, var(--page-ink) 82%, var(--page-surface));
}

/* 方向 B 标注块：四边等厚细框裁片（不贴左粗条）+ 左上独立印章题签。 */
.nr2-block-html--quote-b :deep(.nb-callout) {
    padding: var(--space-5) clamp(var(--space-5), 4.6%, var(--space-7));
    border: var(--border-w) solid var(--nr2-co-rule);
    background-color: var(--nr2-co-wash);
    color: color-mix(in srgb, var(--page-ink) 90%, var(--page-surface));
}

.nr2-block-html--quote-b :deep(.nb-callout[data-kind="tip" i]) {
    border-style: dashed;
    border-color: var(--nr2-co-rule-strong);
}

.nr2-block-html--quote-b :deep(.nb-callout[data-kind="warning" i]),
.nr2-block-html--quote-b :deep(.nb-callout[data-kind="caution" i]) {
    padding: calc(var(--space-5) + var(--space-2)) clamp(calc(var(--space-5) + var(--space-1)), 5%, calc(var(--space-7) + var(--space-1)));
    border-color: var(--nr2-co-rule-strong);
    box-shadow:
        inset 0 0 0 3px var(--nr2-co-wash),
        inset 0 0 0 4px var(--nr2-co-rule);
}

.nr2-block-html--quote-b :deep(.nb-callout[data-kind="danger" i]) {
    padding: calc(var(--space-5) + var(--space-2)) clamp(calc(var(--space-5) + var(--space-1)), 5%, calc(var(--space-7) + var(--space-1)));
    border-color: var(--nr2-co-rule-strong);
    box-shadow:
        inset 0 0 0 1px var(--nr2-co-rule-strong),
        inset 0 0 0 4px var(--nr2-co-wash),
        inset 0 0 0 5px var(--nr2-co-rule);
}

.nr2-block-html--quote-b :deep(.nb-callout > .nb-callout-title) {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    max-width: 100%;
    box-sizing: border-box;
    margin: 0 0 var(--space-4);
    padding: var(--space-1) var(--space-3);
    border: var(--border-w) solid var(--nr2-co-rule-strong);
    border-radius: 0;
    background-color: transparent;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    letter-spacing: 0.05em;
    color: var(--nr2-co-ink);
    text-indent: 0;
    text-align: left;
}

.nr2-block-html--quote-b :deep(.nb-callout[data-kind="note" i] > .nb-callout-title),
.nr2-block-html--quote-b :deep(.nb-callout[data-kind="info" i] > .nb-callout-title) {
    font-weight: var(--weight-medium);
    background-color: var(--page-surface);
}

.nr2-block-html--quote-b :deep(.nb-callout[data-kind="tip" i] > .nb-callout-title) {
    padding-inline: var(--space-4);
    border-style: dashed;
    border-radius: var(--radius-pill);
    background-color: var(--page-surface);
    font-weight: var(--weight-medium);
}

.nr2-block-html--quote-b :deep(.nb-callout[data-kind="warning" i] > .nb-callout-title),
.nr2-block-html--quote-b :deep(.nb-callout[data-kind="caution" i] > .nb-callout-title) {
    border: calc(var(--border-w) * 3) double var(--nr2-co-rule-strong);
    background-color: var(--page-surface);
    font-weight: var(--weight-medium);
    letter-spacing: 0.07em;
}

/* danger 题签为阴文印章：亮暗两态下 --nr2-co-rule-strong 配 --text-inverse 均满足高对比度。 */
.nr2-block-html--quote-b :deep(.nb-callout[data-kind="danger" i] > .nb-callout-title) {
    border-color: var(--nr2-co-rule-strong);
    background-color: var(--nr2-co-rule-strong);
    color: var(--text-inverse);
    font-weight: var(--weight-medium);
    letter-spacing: 0.08em;
}

.nr2-block-html--quote-b :deep(.nb-callout[data-kind="danger" i] > .nb-callout-title::before) {
    background-color: var(--text-inverse);
    outline-color: color-mix(in srgb, var(--text-inverse) 52%, transparent);
}

.nr2-block-html--quote-b :deep(.nb-callout:not(:has(> .nb-callout-title))::before) {
    content: "";
    display: block;
    width: 3em;
    height: 7px;
    margin-bottom: var(--space-3);
    background-image:
        linear-gradient(135deg, transparent 36%, var(--nr2-co-tone) 36%, var(--nr2-co-tone) 64%, transparent 64%),
        linear-gradient(to right, var(--nr2-co-rule-strong), var(--nr2-co-rule-strong));
    background-size:
        7px 7px,
        calc(100% - 13px) var(--border-w);
    background-position:
        left center,
        right center;
    background-repeat: no-repeat;
}

.nr2-block-html--quote-b :deep(.nb-callout[data-kind="note" i]:not(:has(> .nb-callout-title))::before),
.nr2-block-html--quote-b :deep(.nb-callout[data-kind="info" i]:not(:has(> .nb-callout-title))::before) {
    background-image:
        linear-gradient(var(--nr2-co-tone), var(--nr2-co-tone)),
        linear-gradient(to right, var(--nr2-co-rule-strong), var(--nr2-co-rule-strong));
    background-size:
        5px 5px,
        calc(100% - 11px) var(--border-w);
}

.nr2-block-html--quote-b :deep(.nb-callout[data-kind="tip" i]:not(:has(> .nb-callout-title))::before) {
    background-image:
        radial-gradient(circle, transparent 0, transparent 2px, var(--nr2-co-tone) 2.2px, var(--nr2-co-tone) 3.2px, transparent 3.4px),
        repeating-linear-gradient(to right, var(--nr2-co-rule-strong) 0, var(--nr2-co-rule-strong) 4px, transparent 4px, transparent 7px);
}

/* ---- 协调其余方言块 ---- */
/* 双语对照（DOM 中译文在前，通过 order 呈现原文在上、译文在下）：去掉厚重灰盒，改以原刻与短杠释文呼应书页节奏。 */
.nr2-block-html :deep(.nb-bilingual) {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: 0;
    padding: var(--space-4) clamp(var(--space-3), 3.6%, var(--space-7));
    border-top: 0;
    border-bottom: 0;
    background-color: transparent;
}

.nr2-block-html--quote-b :deep(.nb-bilingual) {
    border: var(--border-w) solid var(--page-rule);
    background-color: color-mix(in srgb, var(--bg-subtle) 45%, var(--page-surface));
}

.nr2-block-html :deep(.nb-bilingual > *) {
    order: 1;
}

.nr2-block-html :deep(.nb-bilingual p) {
    margin-top: 0;
    text-indent: 0;
}

.nr2-block-html :deep(.nb-bilingual > :not(.nb-bilingual__translation)) {
    color: var(--page-ink);
}

.nr2-block-html :deep(.nb-bilingual .nb-bilingual__translation) {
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

.nr2-block-html--quote-b :deep(.nb-bilingual .nb-bilingual__translation) {
    background-image: none;
    border-top: var(--border-w) dashed var(--page-rule);
}

.nr2-block-html :deep(.nb-align[data-align="left"]) {
    text-align: left;
}

.nr2-block-html :deep(.nb-align[data-align="center"]) {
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

.nr2-block-html :deep(.nb-align[data-align="right"]) {
    text-align: right;
}

.nr2-block-html :deep(.nb-align[data-align="justify"]) {
    text-align: justify;
}

.nr2-block-html :deep(.nb-align p) {
    text-indent: 0;
}

.nr2-block-html :deep(ul),
.nr2-block-html :deep(ol) {
    margin: 0;
    padding-left: 1.5em;
}

.nr2-block-html :deep(ul) {
    list-style-type: disc;
}

.nr2-block-html :deep(ul ul) {
    margin-top: var(--space-2);
    list-style-type: circle;
}

.nr2-block-html :deep(ol) {
    list-style-type: decimal;
    font-variant-numeric: tabular-nums;
}

.nr2-block-html :deep(ol ol) {
    margin-top: var(--space-2);
}

.nr2-block-html :deep(li::marker) {
    color: color-mix(in srgb, var(--page-ink) 56%, var(--page-surface));
}

.nr2-block-html :deep(li + li) {
    margin-top: var(--space-2);
}

.nr2-block-html :deep(li p) {
    text-indent: 0;
}

.nr2-block-html :deep(ruby) {
    ruby-position: over;
}

.nr2-block-html :deep(ruby rt) {
    font-family: var(--font-ui);
    font-size: 0.56em;
    font-weight: var(--weight-normal);
    line-height: 1;
    letter-spacing: 0.02em;
    color: color-mix(in srgb, var(--page-ink) 66%, var(--page-surface));
}

/* 批注高亮改用温润底沿淡染，避免冷色整块背景像软件选区。 */
.nr2-block-html :deep(mark) {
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

.nr2-block-html :deep(sup),
.nr2-block-html :deep(sub) {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 0;
    font-variant-numeric: tabular-nums;
}

.nr2-block-html :deep(.nb-footnote-ref) {
    margin-left: var(--space-1);
    color: var(--accent-text);
}

/* 传统纸书脚注：左齐短实细线起笔，避免满宽虚线与 tip 标注块撞线形。 */
.nr2-block-html :deep(.nb-footnote-def) {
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

.nr2-block-html :deep(.nb-footnote-def p) {
    text-indent: 0;
}

.nr2-block-html :deep(a) {
    color: var(--accent-text);
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--accent-text) 42%, transparent);
    text-underline-offset: 0.22em;
    text-decoration-thickness: var(--border-w);
    transition: color var(--motion-fast) var(--ease-layout), text-decoration-color var(--motion-fast) var(--ease-layout);
}

.nr2-block-html :deep(a:hover) {
    text-decoration-color: var(--accent-text);
}

.nr2-block-html :deep(.nb-image-fallback) {
    display: inline-block;
    padding: var(--space-1) var(--space-3);
    border: var(--border-w) dashed var(--border-color);
    border-radius: var(--radius-control);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    color: var(--text-secondary);
}
</style>
