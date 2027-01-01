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
    /** 整章收下以后，节拍对上了几条；没有可说的不给。 */
    matched?: {readonly text: string; readonly undo: boolean; readonly undoing: boolean} | null;
    /** 收下后有几条批注因没动到原本标出的字而仍留着未处理。 */
    untouchedComments?: number;
    /** 撤销的按键写法，按平台写好。 */
    shortcut: string;
}>();
const emit = defineEmits<{
    (event: "undo"): void;
    /** 只撤回对上的那几条节拍。 */
    (event: "undo-match"): void;
    /** 把退回的几处找回来。 */
    (event: "restore"): void;
    (event: "close"): void;
    /** 指针停在上面：先别收。 */
    (event: "hold", hold: boolean): void;
}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");
const said = computed(() => {
    const base = (() => {
        if (props.dropped > 0) return props.places > 0 ? text("ai.appliedSome", {count: props.places, dropped: props.dropped}) : text("ai.dropped", {count: props.dropped});
        if (props.kind === "chapter") return [...(props.places > 0 ? [text("ai.chapter.applied")] : []), ...(props.matched == null ? [] : [props.matched.text])].join(" · ");
        if (props.kind === "insert") return text("ai.appliedInsert");
        return props.places > 1 ? text("ai.appliedMany", {count: props.places}) : text("ai.applied");
    })();
    const untouched = props.untouchedComments ?? 0;
    if (props.places > 0 && untouched > 0) return `${base} · ${text("ai.untouchedComments", {count: untouched})}`;
    return base;
});
</script>

<template>
    <div class="markdown-ai-undo nb-surface-glass-elevated" role="status" data-inline-ai-undo @pointerenter="emit('hold', true)" @pointerleave="emit('hold', false)">
        <span class="markdown-ai-undo__dot" :data-dropped="props.places === 0 && props.dropped > 0 ? '' : undefined" aria-hidden="true" />
        <span class="markdown-ai-undo__said" :title="said">{{ said }}</span>
        <Button v-if="props.dropped > 0" size="xs" variant="secondary" data-inline-ai-restore @mousedown.prevent @click="emit('restore')">{{ text("ai.restore") }}</Button>
        <Button v-if="props.places > 0" size="xs" variant="secondary" :kbd="props.shortcut" data-inline-ai-undo-action @mousedown.prevent @click="emit('undo')">{{ text(props.kind === "chapter" ? "ai.chapter.undo" : "ai.undo") }}</Button>
        <Button v-if="props.matched?.undo" size="xs" variant="secondary" :disabled="props.matched.undoing" data-inline-ai-undo-match @mousedown.prevent @click="emit('undo-match')">{{ text("ai.chapter.undoMatch") }}</Button>
        <IconButton size="xs" icon-class="i-lucide-x" :title="text('ai.dismiss')" :aria-label="text('ai.dismiss')" @mousedown.prevent @click="emit('close')" />
    </div>
</template>

<style scoped>
.markdown-ai-undo {
    display: inline-flex;
    max-width: 100%;
    align-items: center;
    gap: 10px;
    height: 34px;
    padding: 0 6px 0 12px;
    border-radius: var(--radius-pill);
    color: var(--text-main);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.markdown-ai-undo__said {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.markdown-ai-undo__dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--status-success);
}

.markdown-ai-undo__dot[data-dropped] {
    background: var(--text-muted);
}
</style>
