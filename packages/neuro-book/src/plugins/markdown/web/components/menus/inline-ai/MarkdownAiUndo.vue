<script setup lang="ts">
/** 刚收下、刚全部退回改稿后的撤回条（同名 .md）。 */
import {computed} from "vue";

import {Button, IconButton} from "@notnotype/nb-ui/components";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";

const props = defineProps<{
    kind: "rewrite" | "insert" | "chapter";
    /** 收下了几处；一次撤回全部。只是退回时为 0。 */
    places: number;
    /** 一起退回了几处，能找回来；没有时为 0。 */
    dropped: number;
    /** 撤销的按键写法，按平台写好。 */
    shortcut: string;
}>();
const emit = defineEmits<{
    (event: "undo"): void;
    /** 把退回的几处找回来。 */
    (event: "restore"): void;
    (event: "close"): void;
    /** 指针停在上面：先别收。 */
    (event: "hold", hold: boolean): void;
}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");
const said = computed(() => {
    if (props.dropped > 0) return props.places > 0 ? text("ai.appliedSome", {count: props.places, dropped: props.dropped}) : text("ai.dropped", {count: props.dropped});
    if (props.kind === "chapter") return text("ai.chapter.applied");
    if (props.kind === "insert") return text("ai.appliedInsert");
    return props.places > 1 ? text("ai.appliedMany", {count: props.places}) : text("ai.applied");
});
</script>

<template>
    <div class="markdown-ai-undo nb-surface-glass-elevated" role="status" data-inline-ai-undo @pointerenter="emit('hold', true)" @pointerleave="emit('hold', false)">
        <span class="markdown-ai-undo__dot" :data-dropped="props.places === 0 && props.dropped > 0 ? '' : undefined" aria-hidden="true" />
        <span>{{ said }}</span>
        <Button v-if="props.dropped > 0" size="xs" variant="secondary" data-inline-ai-restore @mousedown.prevent @click="emit('restore')">{{ text("ai.restore") }}</Button>
        <Button v-if="props.places > 0" size="xs" variant="secondary" :kbd="props.shortcut" data-inline-ai-undo-action @mousedown.prevent @click="emit('undo')">{{ text("ai.undo") }}</Button>
        <IconButton size="xs" icon-class="i-lucide-x" :title="text('ai.dismiss')" :aria-label="text('ai.dismiss')" @mousedown.prevent @click="emit('close')" />
    </div>
</template>

<style scoped>
.markdown-ai-undo {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    height: 34px;
    padding: 0 6px 0 12px;
    border-radius: var(--radius-pill);
    color: var(--text-main);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.markdown-ai-undo__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--status-success);
}

.markdown-ai-undo__dot[data-dropped] {
    background: var(--text-muted);
}
</style>
