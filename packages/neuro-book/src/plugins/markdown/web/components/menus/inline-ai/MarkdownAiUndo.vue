<script setup lang="ts">
/** 刚收下、刚全部退回改稿后的撤回条（同名 .md）：带 8 秒轻柔进度条，悬停暂停同步。 */
import {computed, ref} from "vue";

import {Button, IconButton} from "@notnotype/nb-ui/components";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import {UNDO_BAR_MS} from "./session";

const props = withDefaults(defineProps<{
    kind: "rewrite" | "insert";
    /** 收下了几处；一次撤回全部。只是退回时为 0。 */
    places: number;
    /** 一起退回了几处，能找回来；没有时为 0。 */
    dropped: number;
    /** 收下后有几条批注因没动到原本标出的字而仍留着未处理。 */
    untouchedComments?: number;
    /** 撤销的按键写法，按平台写好。 */
    shortcut: string;
    /** 自动收起时长（毫秒），与 `session.ts` 保持一致。 */
    durationMs?: number;
}>(), {durationMs: UNDO_BAR_MS});
const emit = defineEmits<{
    (event: "undo"): void;
    /** 把退回的几处找回来。 */
    (event: "restore"): void;
    (event: "close"): void;
    /** 指针停在上面：先别收。 */
    (event: "hold", hold: boolean): void;
}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");

const holding = ref(false);
const cycle = ref(0);

function onEnter(): void {
    holding.value = true;
    emit("hold", true);
}
function onLeave(): void {
    holding.value = false;
    cycle.value += 1;
    emit("hold", false);
}

const said = computed(() => {
    const base = (() => {
        if (props.dropped > 0) return props.places > 0 ? text("ai.appliedSome", {count: props.places, dropped: props.dropped}) : text("ai.dropped", {count: props.dropped});
        if (props.kind === "insert") return text("ai.appliedInsert");
        return props.places > 1 ? text("ai.appliedMany", {count: props.places}) : text("ai.applied");
    })();
    const untouched = props.untouchedComments ?? 0;
    if (props.places > 0 && untouched > 0) return `${base} · ${text("ai.untouchedComments", {count: untouched})}`;
    return base;
});

const progressStyle = computed(() => ({
    animationDuration: `${String(props.durationMs)}ms`,
    animationPlayState: holding.value ? "paused" : "running",
}));
</script>

<template>
    <div class="markdown-ai-undo" role="status" data-inline-ai-undo @pointerenter="onEnter" @pointerleave="onLeave">
        <span class="markdown-ai-undo__dot" :data-dropped="props.places === 0 && props.dropped > 0 ? '' : undefined" aria-hidden="true" />
        <span class="markdown-ai-undo__said" :title="said">{{ said }}</span>
        <div
            v-if="props.places > 0 || props.dropped > 0"
            class="markdown-ai-undo__progress"
            aria-hidden="true"
            data-inline-ai-undo-progress
        >
            <div :key="cycle" class="markdown-ai-undo__progress-fill" :data-dropped="props.places === 0 && props.dropped > 0 ? '' : undefined" :style="progressStyle" />
        </div>
        <Button v-if="props.dropped > 0" size="xs" variant="secondary" data-inline-ai-restore @mousedown.prevent @click="emit('restore')">{{ text("ai.restore") }}</Button>
        <Button v-if="props.places > 0" size="xs" variant="secondary" :kbd="props.shortcut" data-inline-ai-undo-action @mousedown.prevent @click="emit('undo')">{{ text("ai.undo") }}</Button>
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
    border-radius: var(--radius-menu);
    background: linear-gradient(
        180deg,
        color-mix(in srgb, var(--bg-panel) 94%, var(--bg-subtle)),
        color-mix(in srgb, var(--bg-sidebar) 62%, var(--bg-panel))
    );
    -webkit-backdrop-filter: var(--overlay-blur);
    backdrop-filter: var(--overlay-blur);
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--shadow-color) 13%, transparent),
        inset 0 1px 0 color-mix(in srgb, var(--bg-input) 96%, transparent),
        0 2px 6px -1px color-mix(in srgb, var(--shadow-color) 7%, transparent),
        0 12px 26px -8px color-mix(in srgb, var(--shadow-color) 13%, transparent);
    color: var(--text-main);
    font-size: var(--text-xs);
    white-space: nowrap;
}

:root[data-nb-appearance="dark"] .markdown-ai-undo {
    background: linear-gradient(
        180deg,
        color-mix(in srgb, var(--bg-hover) 93%, var(--status-danger) 7%),
        color-mix(in srgb, var(--bg-input) 95%, var(--status-danger) 5%)
    );
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--status-danger) 24%, color-mix(in srgb, var(--text-main) 12%, transparent)),
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 12%, transparent),
        0 8px 22px -4px color-mix(in srgb, var(--shadow-color) 52%, transparent),
        0 20px 42px -10px color-mix(in srgb, var(--shadow-color) 62%, transparent);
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
    border-radius: var(--radius-pill);
    background: var(--status-success);
}

.markdown-ai-undo__dot[data-dropped] {
    background: var(--text-muted);
}

.markdown-ai-undo__progress {
    flex: none;
    width: 36px;
    height: 3px;
    overflow: hidden;
    border-radius: var(--radius-inline);
    background: var(--divider);
}

.markdown-ai-undo__progress-fill {
    width: 100%;
    height: 100%;
    background: var(--status-success);
    transform-origin: left center;
    animation-name: markdown-ai-undo-drain;
    animation-timing-function: linear;
    animation-fill-mode: forwards;
}

.markdown-ai-undo__progress-fill[data-dropped] {
    background: var(--text-muted);
}

@keyframes markdown-ai-undo-drain {
    from {
        transform: scaleX(1);
    }

    to {
        transform: scaleX(0);
    }
}

@media (prefers-reduced-motion: reduce) {
    .markdown-ai-undo__progress-fill {
        animation: none;
    }
}
</style>
