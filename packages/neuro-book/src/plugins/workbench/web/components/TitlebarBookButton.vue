<script setup lang="ts">
/** 标题栏左上角的书名按钮（同名 .md）：一本小书加书名，场景模式与 IDE 模式共用。 */
import {useWorkbenchText} from "../text";

defineOptions({name: "TitlebarBookButton"});

const props = defineProps<{
    title: string;
    /** 书的颜色，`#rrggbb`；null 是还没读到。 */
    color: string | null;
    open?: boolean;
    /** 书已经从按钮里取出去了：小书的位置空着。 */
    out?: boolean;
    /** 只留小书。 */
    compact?: boolean;
}>();

/** 按下了书名。双击只算一下：第二下若落在这里，会把刚打开的窗口又关掉。 */
const emit = defineEmits<{(event: "press"): void}>();

const text = useWorkbenchText();
</script>

<template>
    <button
        type="button"
        class="titlebar-book nb-ui-focus-ring"
        :class="{'titlebar-book--compact': props.compact}"
        :title="text('titlebar.bookTitle', {name: props.title})"
        :aria-label="text('titlebar.projectButton', {name: props.title})"
        aria-haspopup="dialog"
        :aria-expanded="props.open"
        @click="(event: MouseEvent) => { if (event.detail <= 1) emit('press'); }"
    >
        <span class="titlebar-book__cover" :class="{'titlebar-book__cover--out': props.out}" :style="props.color === null ? undefined : {'--titlebar-book-color': props.color}" data-titlebar-book aria-hidden="true"></span>
        <span v-if="!props.compact" class="titlebar-book__name">{{ props.title }}</span>
    </button>
</template>

<style scoped>
.titlebar-book {
    display: inline-flex;
    flex: 0 1 auto;
    align-items: center;
    gap: 9px;
    min-width: 0;
    max-width: 230px;
    height: 32px;
    padding: 0 12px 0 8px;
    border: 0;
    border-radius: var(--radius-button-md);
    background: transparent;
    color: var(--text-main);
    font: var(--weight-strong) 15px var(--font-prose);
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.titlebar-book--compact {
    padding-inline: 8px;
}

.titlebar-book:hover {
    background: var(--workbench-wash-hover);
}

.titlebar-book[aria-expanded="true"] {
    background: var(--bg-sidebar);
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 10%, transparent),
        0 1px 3px color-mix(in srgb, var(--shadow-color) 14%, transparent);
}

/* 书的布面与金线不随主题变，像真书；颜色混进深蓝，再浅的主题色也压得住金线。 */
.titlebar-book__cover {
    position: relative;
    flex: none;
    width: 15px;
    height: 21px;
    border-radius: 2px 3px 3px 2px;
    background: color-mix(in srgb, var(--titlebar-book-color, #4a5a78) 58%, #1c2233);
    box-shadow:
        inset 2px 0 0 rgb(0 0 0 / 0.18),
        inset 0 0 0 1px rgb(255 255 255 / 0.12),
        0 1px 2px rgb(0 0 0 / 0.25);
    transform-origin: 0 50%;
    transition: transform var(--motion-move) var(--ease-layout);
}

.titlebar-book__cover::after {
    position: absolute;
    inset: 3px 2px 3px 4px;
    border: 1px solid #d9b978;
    border-radius: 1px;
    content: "";
    opacity: 0.9;
}

.titlebar-book:is(:hover, [aria-expanded="true"]) .titlebar-book__cover {
    transform: perspective(60px) rotateY(-24deg) scale(1.06);
}

.titlebar-book__cover--out {
    opacity: 0;
}

.titlebar-book__name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

@media (prefers-reduced-motion: reduce) {
    .titlebar-book:is(:hover, [aria-expanded="true"]) .titlebar-book__cover {
        transform: none;
    }
}
</style>
