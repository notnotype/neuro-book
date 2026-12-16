<script setup lang="ts">
/**
 * 字段旁的一行状态（同名 .md）：图标加状态色的字。
 * 与 Banner 的区别是它没有底色与边线，而且可以“预留位置”：visible 为 false 时高度不变、内容透明，
 * 调用方用它而不是 v-if，提示出现与消失就不会推动下面的字段。
 */
import {computed, useSlots} from "vue";
import type {Tone} from "../shared-types";

export type InlineNoticeTone = Extract<Tone, "info" | "success" | "warning" | "danger">;

const props = withDefaults(defineProps<{
    tone?: InlineNoticeTone;
    iconClass?: string;
    visible?: boolean;
}>(), {
    tone: "warning",
    iconClass: "",
    visible: true,
});

const slots = useSlots();
const toneIcon = computed(() => {
    if (props.iconClass !== "") return props.iconClass;
    if (props.tone === "success") return "i-lucide-check-circle-2";
    if (props.tone === "warning") return "i-lucide-alert-triangle";
    if (props.tone === "danger") return "i-lucide-circle-x";
    return "i-lucide-info";
});

/**
 * 被截断时给全文：只取插槽里的纯文本，复杂内容不给 title。插槽内容随调用方重渲染变化，所以在模板里每次现取，不用 computed 缓存。
 */
function fullText(): string | undefined {
    const parts = (slots.default?.() ?? []).map((node) => (typeof node.children === "string" ? node.children : null));
    return parts.length > 0 && parts.every((part) => part !== null) ? parts.join("") : undefined;
}
</script>

<template>
    <div
        role="status"
        class="nb-inline-notice flex min-h-[1.25rem] min-w-0 items-center gap-[var(--space-2)] text-[length:var(--text-xs)] leading-[var(--leading-ui)]"
        :class="[`nb-inline-notice--${props.tone}`, props.visible ? '' : 'is-hidden']"
        :aria-hidden="props.visible ? undefined : 'true'"
        data-inline-notice
        :data-tone="props.tone"
    >
        <span class="nb-inline-notice__icon h-3.5 w-3.5 shrink-0" :class="toneIcon" aria-hidden="true"></span>
        <span class="min-w-0 flex-1 truncate" :title="fullText()"><slot /></span>
    </div>
</template>

<style scoped>
.nb-inline-notice {
    color: var(--nb-inline-notice-fg);
    transition: opacity var(--motion-fast) var(--ease-layout), visibility var(--motion-fast) var(--ease-layout);
}

.nb-inline-notice.is-hidden {
    visibility: hidden;
    opacity: 0;
}

/* 与源码高亮同一配方：状态色按面板底校过，往正文色混 25% 保证小字 4.5:1（tokens.css 的说明）。 */
.nb-inline-notice--info {
    --nb-inline-notice-fg: color-mix(in srgb, var(--status-info) 75%, var(--text-main));
}

.nb-inline-notice--success {
    --nb-inline-notice-fg: color-mix(in srgb, var(--status-success) 75%, var(--text-main));
}

.nb-inline-notice--warning {
    --nb-inline-notice-fg: color-mix(in srgb, var(--status-warning) 75%, var(--text-main));
}

.nb-inline-notice--danger {
    --nb-inline-notice-fg: color-mix(in srgb, var(--status-danger) 75%, var(--text-main));
}

@media (prefers-reduced-motion: reduce) {
    .nb-inline-notice {
        transition: visibility 0s;
    }
}
</style>
