<script setup lang="ts">
/**
 * 字段旁的一行状态（同名 .md）：图标加状态色的字。
 * 与 Banner 的区别是它没有底色与边线，而且可以“预留位置”：visible 为 false 时高度不变、不画内容，
 * 调用方用它而不是 v-if，提示出现与消失就不会推动下面的字段。内容是拿掉而不是藏起来：字段经 `aria-describedby`
 * 指向这一行时，藏起来的文字照样算进描述；根一直在，读屏的实时区域也要先在、后有字才稳定播报。
 */
import {Comment, computed, useSlots} from "vue";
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
    // 注释节点（例如没命中的 `v-if`）的 children 也是字符串，先去掉。
    const nodes = (slots.default?.() ?? []).filter((node) => node.type !== Comment);
    const parts = nodes.map((node) => (typeof node.children === "string" ? node.children : null));
    return parts.length > 0 && parts.every((part) => part !== null) ? parts.join("") : undefined;
}
</script>

<template>
    <div
        role="status"
        class="nb-inline-notice flex min-h-[1.25rem] min-w-0 items-center text-[length:var(--text-xs)] leading-[var(--leading-ui)]"
        :class="`nb-inline-notice--${props.tone}`"
        data-inline-notice
        :data-tone="props.tone"
    >
        <Transition name="nb-inline-notice">
            <span v-if="props.visible" class="flex min-w-0 flex-1 items-center gap-[var(--space-2)]">
                <span class="nb-inline-notice__icon h-3.5 w-3.5 shrink-0" :class="toneIcon" aria-hidden="true"></span>
                <span class="min-w-0 flex-1 truncate" :title="fullText()"><slot /></span>
            </span>
        </Transition>
    </div>
</template>

<style scoped>
.nb-inline-notice {
    color: var(--nb-inline-notice-fg);
}

.nb-inline-notice-enter-active,
.nb-inline-notice-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nb-inline-notice-enter-from,
.nb-inline-notice-leave-to {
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
    .nb-inline-notice-enter-active,
    .nb-inline-notice-leave-active {
        transition: none;
    }
}
</style>
