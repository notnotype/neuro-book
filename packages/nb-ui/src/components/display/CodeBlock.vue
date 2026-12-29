<script setup lang="ts">
/**
 * @deprecated 新页面改用 `nb-markdown` 渲染层或 L1 `--syntax-*` 令牌 + Tailwind 原子排版，避免在基础库维护带重度 scoped CSS 的代码块壳。旧调用方暂保持兼容。
 */
import {computed} from "vue";

import {useUiText} from "../../text-port";

export type CodeBlockLine = {text: string; tone?: "added" | "removed" | "muted"};

const props = withDefaults(defineProps<{
    lines: CodeBlockLine[];
    label?: string;
    /** 标题行悬停显示的完整文字（例如剥离前缀前的原始资源地址）；省略时同 `label`。 */
    labelTitle?: string;
    startLine?: number | null;
    truncated?: boolean;
    /** 没有行时显示的文字。 */
    emptyText?: string;
    /** `truncated` 时块底显示的说明。 */
    truncatedText?: string;
    /** 长行折行（字号取 xs）；缺省不折行，在块内横向滚动。 */
    wrap?: boolean;
    /** 去掉外框：没有边框与圆角，底色保留；放进贴边的卡片正文里用，免得卡片里再套一层框。 */
    bare?: boolean;
}>(), {
    label: "",
    labelTitle: undefined,
    startLine: null,
    truncated: false,
    wrap: false,
    bare: false,
});

const text = useUiText();
const emptyLabel = computed(() => props.emptyText ?? text("codeBlock.empty"));
const truncatedLabel = computed(() => props.truncatedText ?? text("codeBlock.truncated"));

const MARKS = {added: "+", removed: "-", muted: " "} as const;
</script>

<template>
    <div class="nb-code-block" :class="{'nb-code-block--wrap': props.wrap, 'nb-code-block--bare': props.bare}">
        <p v-if="props.label" class="nb-code-block__label" :title="props.labelTitle ?? props.label">{{ props.label }}</p>
        <div class="nb-code-block__scroll">
            <p v-if="props.lines.length === 0" class="nb-code-block__empty">{{ emptyLabel }}</p>
            <div
                v-for="(line, index) in props.lines"
                v-else
                :key="index"
                class="nb-code-block__line"
                :data-tone="line.tone"
            >
                <span v-if="props.startLine !== null" class="nb-code-block__number">{{ props.startLine + index }}</span>
                <span v-if="line.tone === 'added' || line.tone === 'removed'" class="nb-code-block__mark" aria-hidden="true">{{ MARKS[line.tone] }}</span>
                <span class="nb-code-block__text">{{ line.text }}</span>
            </div>
        </div>
        <p v-if="props.truncated" class="nb-code-block__note">{{ truncatedLabel }}</p>
    </div>
</template>

<style scoped>
.nb-code-block {
    min-width: 0;
    overflow: hidden;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    font-size: var(--text-2xs);
}

.nb-code-block--bare {
    border: 0;
    border-radius: 0;
}

.nb-code-block--wrap {
    font-size: var(--text-xs);
}

.nb-code-block__label,
.nb-code-block__note,
.nb-code-block__empty {
    padding: 3px 8px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nb-code-block__label {
    border-bottom: var(--border-w, 1px) solid var(--divider);
}

.nb-code-block__note {
    border-top: var(--border-w, 1px) solid var(--divider);
}

/* 长行不折行，在块内横向滚动，不撑宽外层。
   外层可能是 select-none（例如通知卡片），原文要能选中复制，所以这里显式 select-text。 */
.nb-code-block__scroll {
    max-height: 280px;
    overflow: auto;
    user-select: text;
    padding: 4px 0;
    font-family: var(--font-mono);
    line-height: 1.6;
}

/* 每行是一个块：选中多行时浏览器按块插入换行，粘出来的与原文一致。空行靠 min-height 占住行高，不写空格。 */
.nb-code-block__line {
    display: flex;
    width: max-content;
    min-width: 100%;
    min-height: 1lh;
    padding: 0 8px;
    color: var(--text-secondary);
}

.nb-code-block__line[data-tone="added"] {
    background: color-mix(in srgb, var(--status-success) 12%, transparent);
    color: var(--text-main);
}

.nb-code-block__line[data-tone="removed"] {
    background: color-mix(in srgb, var(--status-danger) 12%, transparent);
    color: var(--text-main);
}

.nb-code-block__line[data-tone="muted"] {
    color: var(--text-muted);
}

.nb-code-block__number {
    flex-shrink: 0;
    min-width: 3ch;
    margin-right: 10px;
    color: var(--text-muted);
    text-align: right;
    user-select: none;
}

.nb-code-block__mark {
    flex-shrink: 0;
    width: 1ch;
    margin-right: 6px;
    user-select: none;
}

.nb-code-block__line[data-tone="added"] .nb-code-block__mark {
    color: var(--status-success);
}

.nb-code-block__line[data-tone="removed"] .nb-code-block__mark {
    color: var(--status-danger);
}

.nb-code-block__text {
    white-space: pre;
}

/* 折行时整行收进块宽，原文的换行与缩进照旧保留（pre-wrap）；没有空格可断的长串（路径、哈希）在任意处断。 */
.nb-code-block--wrap .nb-code-block__line {
    width: auto;
    min-width: 0;
}

.nb-code-block--wrap .nb-code-block__text {
    min-width: 0;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
}
</style>
