<script setup lang="ts">
/**
 * 树形拖影浮层与无障碍落点播报（同名 .md，docs/specs/ui/virtual-tree.md）：供 `VirtualTree` 与变高流式树（`ChaptersView`）共用。
 */
import {computed, nextTick, onBeforeUnmount, ref} from "vue";

export interface TreeDragReturnInput {
    readonly from: {readonly x: number; readonly y: number};
    readonly to: {readonly x: number; readonly y: number} | null;
    readonly what: string;
    readonly motionRoot?: Element | null;
}

const props = withDefaults(defineProps<{
    point: {readonly x: number; readonly y: number} | null;
    what: string;
    action?: string;
    active?: boolean;
}>(), {action: "", active: undefined});

const MOTION_SLACK_MS = 100;

const isDragging = computed(() => props.active ?? props.point !== null);
const ghost = computed(() => {
    if (!isDragging.value || props.point === null || props.what === "") return null;
    return {x: props.point.x + 12, y: props.point.y + 4, what: props.what, action: props.action};
});

const returning = ref<{readonly what: string; x: number; y: number; flying: boolean} | null>(null);
let returnTimer: ReturnType<typeof setTimeout> | null = null;

function motionMs(element: Element | null, name: "--motion-base" | "--motion-move"): number {
    if (element === null) return 0;
    const token = getComputedStyle(element).getPropertyValue(name).trim();
    const value = Number.parseFloat(token);
    return value > 0 ? value * (token.endsWith("s") && !token.endsWith("ms") ? 1000 : 1) : 0;
}

function flyBack(input: TreeDragReturnInput): void {
    const host = input.motionRoot === undefined ? (typeof document === "undefined" ? null : document.documentElement) : input.motionRoot;
    const moveDuration = motionMs(host, "--motion-move");
    if (input.what === "" || moveDuration <= 0) return;
    const baseDuration = motionMs(host, "--motion-base");
    const start = {x: input.from.x + 12, y: input.from.y + 4};
    const target = input.to ?? start;
    returning.value = {what: input.what, x: start.x, y: start.y, flying: false};
    void nextTick(() => requestAnimationFrame(() => requestAnimationFrame(() => {
        if (returning.value !== null) returning.value = {...returning.value, ...target, flying: true};
    })));
    if (returnTimer !== null) clearTimeout(returnTimer);
    returnTimer = setTimeout(() => {
        returning.value = null;
        returnTimer = null;
    }, Math.max(baseDuration * 2, moveDuration) + MOTION_SLACK_MS);
}

onBeforeUnmount(() => {
    if (returnTimer !== null) clearTimeout(returnTimer);
});

defineExpose({flyBack});
</script>

<template>
    <Teleport to="body">
        <div
            v-if="ghost !== null"
            class="nb-tree-drag-ghost"
            :style="{left: `${String(ghost.x)}px`, top: `${String(ghost.y)}px`}"
            aria-hidden="true"
            data-drag-feedback
            data-tree-drag-ghost
        >
            <div class="nb-tree-drag-ghost__what">{{ ghost.what }}</div>
            <div v-if="ghost.action !== ''" class="nb-tree-drag-ghost__action" data-tree-drag-action>{{ ghost.action }}</div>
        </div>
        <div
            v-if="returning !== null"
            class="nb-tree-drag-ghost nb-tree-drag-ghost--returning"
            :data-flying="returning.flying ? '' : undefined"
            :style="{left: `${String(returning.x)}px`, top: `${String(returning.y)}px`}"
            aria-hidden="true"
            data-drag-feedback
            data-tree-drag-return
        >
            <div class="nb-tree-drag-ghost__what">{{ returning.what }}</div>
        </div>
        <span class="nb-tree-drag-live" aria-live="polite" aria-atomic="true" data-tree-drop-live>{{ isDragging ? props.action : "" }}</span>
    </Teleport>
</template>

<style>
.nb-tree-drag-live {
    position: fixed;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

.nb-tree-drag-ghost {
    position: fixed;
    z-index: 9500;
    max-width: 260px;
    padding: 4px 8px;
    border-radius: var(--radius-control);
    border: var(--border-w) solid var(--panel-outline);
    background: var(--bg-panel);
    box-shadow: var(--elevation-menu, var(--elevation-popover));
    color: var(--text-main);
    font-size: var(--text-xs);
    line-height: 1.5;
    pointer-events: none;
    animation: nb-tree-drag-ghost-in var(--motion-fast) var(--ease-layout);
}

.nb-tree-drag-ghost__what,
.nb-tree-drag-ghost__action {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nb-tree-drag-ghost__what {
    font-weight: var(--weight-medium, 500);
    font-variant-numeric: tabular-nums;
}

.nb-tree-drag-ghost__action {
    color: var(--text-muted);
}

@keyframes nb-tree-drag-ghost-in {
    from {
        opacity: 0;
        transform: scale(0.96);
    }
}

.nb-tree-drag-ghost--returning {
    animation: none;
}

.nb-tree-drag-ghost--returning[data-flying] {
    opacity: 0;
    transition: left var(--motion-move) var(--ease-layout), top var(--motion-move) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout) var(--motion-base);
}

@media (prefers-reduced-motion: reduce) {
    @keyframes nb-tree-drag-ghost-in {
        from {
            opacity: 0;
        }
    }
}
</style>
