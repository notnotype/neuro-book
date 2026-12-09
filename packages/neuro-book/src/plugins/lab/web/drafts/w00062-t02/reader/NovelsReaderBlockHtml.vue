<script setup lang="ts">
/**
 * 第 2 轮阅读器原型中唯一允许使用 `v-html` 的组件；
 * 真实站点实现中直接替换为 `packages/nb-site-novels-web/src/components/SanitizedBlockHtml.vue`。
 * 仅接收与 `packages/nb-site-novels/src/content/sanitizer.ts` 输出形状一致的净化 HTML，
 * 并在挂载与更新后沿用 `SanitizedBlockHtml.vue` 的规则将安全的 `[data-color]` 属性映射到文字色。
 */
import {onMounted, onUpdated, ref} from "vue";

const props = defineProps<{
    readonly html: string;
}>();

const rootRef = ref<HTMLElement | null>(null);

const SAFE_COLOR = /^(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|(?:rgb|hsl)a?\(\s*[0-9.%\s,/+-]{3,40}\))$/u;

function applyDataColors(): void {
    const root = rootRef.value;
    if (!root) return;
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

onMounted(applyDataColors);
onUpdated(applyDataColors);
</script>

<template>
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div ref="rootRef" class="nr2-block-html select-text" v-html="props.html" />
</template>

<style scoped>
/* 样式严格消费 nb-ui 主题变量与令牌，只使用 400 / 500 两档字重，禁用等宽字体。 */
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

.nr2-block-html :deep(hr) {
    border: 0;
    height: var(--border-w);
    width: 36%;
    margin: var(--space-5) auto;
    background-color: var(--page-rule);
}

/* 去灰框摘录：左 2px 墨线 + 楷体，与正文保持清晰呼吸。 */
.nr2-block-html :deep(blockquote) {
    margin: 0;
    padding: var(--space-1) 0 var(--space-1) var(--space-6);
    border-left: 2px solid var(--page-rule);
    font-family: var(--font-emphasis, var(--font-display));
    color: var(--text-secondary);
}

.nr2-block-html :deep(blockquote p) {
    text-indent: 0;
}

/* 对齐 sanitizer.ts 真实输出属性 data-kind（现网 novels.css 误写为 data-callout）。 */
.nr2-block-html :deep(.nb-callout) {
    margin: 0;
    padding: var(--space-5) var(--space-6);
    border-left: 2px solid var(--status-info);
    border-radius: 0 var(--radius-control) var(--radius-control) 0;
    background-color: color-mix(in srgb, var(--bg-subtle) 78%, transparent);
    color: var(--text-secondary);
}

.nr2-block-html :deep(.nb-callout[data-kind="warning"]),
.nr2-block-html :deep(.nb-callout[data-kind="caution"]) {
    border-left-color: var(--status-warning);
    background-color: color-mix(in srgb, var(--status-warning-bg) 52%, transparent);
}

.nr2-block-html :deep(.nb-callout[data-kind="danger"]) {
    border-left-color: var(--status-danger);
    background-color: color-mix(in srgb, var(--status-danger-bg) 52%, transparent);
}

.nr2-block-html :deep(.nb-callout p) {
    text-indent: 0;
}

.nr2-block-html :deep(.nb-callout-title) {
    margin-bottom: var(--space-2);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
    letter-spacing: 0.04em;
    color: var(--text-muted);
    text-indent: 0;
}

/* 对齐 sanitizer.ts 真实类名 .nb-bilingual__translation（DOM 中译文在前，通过 order 呈现原文在上、译文在下）。 */
.nr2-block-html :deep(.nb-bilingual) {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: 0;
    padding: var(--space-5) var(--space-6);
    border-top: var(--border-w) solid var(--page-rule);
    border-bottom: var(--border-w) solid var(--page-rule);
    background-color: color-mix(in srgb, var(--bg-subtle) 42%, transparent);
}

.nr2-block-html :deep(.nb-bilingual > *) {
    order: 1;
}

.nr2-block-html :deep(.nb-bilingual p) {
    margin-top: 0;
    text-indent: 0;
}

.nr2-block-html :deep(.nb-bilingual .nb-bilingual__translation) {
    order: 2;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.nr2-block-html :deep(.nb-align[data-align="left"]) {
    text-align: left;
}

.nr2-block-html :deep(.nb-align[data-align="center"]) {
    text-align: center;
    padding: var(--space-3) 0;
    font-family: var(--font-emphasis, var(--font-display));
    color: var(--text-secondary);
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

.nr2-block-html :deep(ol) {
    list-style-type: decimal;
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
    color: var(--text-muted);
}

.nr2-block-html :deep(mark) {
    background-color: color-mix(in srgb, var(--accent-main) 18%, transparent);
    color: inherit;
    padding: 0 var(--space-1);
    border-radius: var(--space-1);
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

.nr2-block-html :deep(.nb-footnote-def) {
    padding-top: var(--space-4);
    border-top: var(--border-w) dashed var(--page-rule);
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
    text-decoration-color: color-mix(in srgb, var(--accent-text) 45%, transparent);
    text-underline-offset: 0.2em;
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
