<script setup lang="ts">
/** 改写框停在底部时最上面的一行：圈了哪几处、还剩几处（同名 .md）。 */
import {Button, IconButton} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import type {InlineSpot} from "./session";

const props = defineProps<{
    spots: readonly InlineSpot[];
    /** 正看着的那一处；写要求时几处不分主次，为 null。 */
    current: number | null;
    phase: "prompt" | "streaming" | "review";
    /** 剩下的几处里有没有留着的改动：一处都没有时不能全部收下。 */
    acceptable: boolean;
}>();
const emit = defineEmits<{
    /** 点了一处：去看它。 */
    (event: "pick", id: number): void;
    /** 不圈这一处了。 */
    (event: "drop", id: number): void;
    (event: "next"): void;
    (event: "accept"): void;
    (event: "reject"): void;
}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");
/** 剩最后一处时，下面那一行的收下、退回说的就是它。 */
const several = computed(() => props.phase === "review" && props.spots.length > 1);
</script>

<template>
    <div class="markdown-ai-places nb-inline-draft-pen" role="group" :aria-label="text('ai.places.label')" :data-phase="props.phase" data-inline-ai-places>
        <!-- 浮在右上角，几枚号绕着它排：头一行让开它，第二行起铺满。所以要写在清单前面。 -->
        <div v-if="several" class="markdown-ai-places__all">
            <span class="markdown-ai-places__left" role="status" data-inline-ai-left>{{ text("ai.places.left", {count: props.spots.length}) }}</span>
            <IconButton size="xs" icon-class="i-lucide-arrow-down" :title="`${text('ai.places.next')} (Alt+↓)`" :aria-label="text('ai.places.next')" data-inline-ai-next @click="emit('next')" />
            <Button size="xs" variant="ghost" data-inline-ai-reject-all @click="emit('reject')">{{ text("ai.places.rejectAll") }}</Button>
            <Button size="xs" variant="ghost" :disabled="!props.acceptable" data-inline-ai-accept-all @click="emit('accept')">{{ text("ai.places.acceptAll") }}</Button>
        </div>
        <TransitionGroup name="markdown-ai-place" tag="div" class="markdown-ai-places__list">
            <span v-for="spot in props.spots" :key="spot.id" class="markdown-ai-place" :data-current="spot.id === props.current ? '' : undefined" :data-state="spot.state" :data-inline-ai-place="spot.number">
                <button type="button" class="markdown-ai-place__pick nb-ui-focus-ring" :aria-current="spot.id === props.current" :aria-label="text('ai.places.go', {number: spot.number, quote: spot.quote})" @click="emit('pick', spot.id)">
                    <span class="markdown-ai-place__number" aria-hidden="true">{{ spot.number }}</span>
                    <span class="markdown-ai-place__quote">{{ spot.quote }}</span>
                </button>
                <button v-if="props.phase === 'prompt'" type="button" class="markdown-ai-place__drop nb-ui-focus-ring" :title="text('ai.places.drop')" :aria-label="text('ai.places.drop')" @click="emit('drop', spot.id)"><span class="i-lucide-x" aria-hidden="true" /></button>
            </span>
        </TransitionGroup>
    </div>
</template>

<style scoped>
.markdown-ai-places {
    display: flow-root;
    flex-shrink: 0;
    /* 每一枚自己带着下边、右边的 5px。 */
    padding: 9px 3px 0 11px;
    margin-bottom: -5px;
}

.markdown-ai-places__list {
    position: relative;
    font-size: 0;
}

.markdown-ai-place {
    display: inline-flex;
    align-items: center;
    height: 24px;
    margin: 0 5px 5px 0;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 5.5%, transparent);
    vertical-align: top;
    color: var(--text-secondary);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-place:hover {
    background: color-mix(in srgb, var(--text-main) 9%, transparent);
    color: var(--text-main);
}

.markdown-ai-place__pick {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 100%;
    padding: 0 10px 0 5px;
    border-radius: inherit;
}

/* 与正文里标的号同一种样子：绿笔写的圈号，正看着的那一处涂实。 */
.markdown-ai-place__number {
    /* 笔色在 `markdown.css`，与正文里的号是同一个。 */
    --pen: var(--nb-inline-draft-pen);

    display: grid;
    width: 15px;
    height: 15px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--pen) 20%, transparent);
    color: var(--pen);
    font-size: 10px;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    line-height: 1;
    place-items: center;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-place__quote {
    font-family: var(--font-prose, var(--font-serif));
    font-size: 12.5px;
    line-height: 18px;
    white-space: nowrap;
}

.markdown-ai-place[data-current] {
    background: color-mix(in srgb, var(--text-main) 10%, transparent);
    color: var(--text-main);
}

/* 写要求时几处不分主次，都涂实。 */
.markdown-ai-places[data-phase="prompt"] .markdown-ai-place__number,
.markdown-ai-place[data-current] .markdown-ai-place__number {
    background: var(--pen);
    color: var(--bg-panel);
}

/* 还没轮到、没写出来：字退一档。 */
.markdown-ai-places:has([data-state="writing"]) .markdown-ai-place[data-state="waiting"],
.markdown-ai-place[data-state="missing"]:not([data-current]) {
    color: var(--text-muted);
}

.markdown-ai-place[data-state="writing"] .markdown-ai-place__number {
    animation: markdown-ai-place-busy calc(var(--motion-layout) * 2.5) var(--ease-loop) infinite alternate;
}

.markdown-ai-place[data-state="missing"] .markdown-ai-place__number {
    --pen: var(--status-warning);
}

@keyframes markdown-ai-place-busy {
    to {
        opacity: 0.4;
    }
}

.markdown-ai-place__drop {
    display: grid;
    width: 18px;
    height: 18px;
    margin-inline: -6px 3px;
    border-radius: 50%;
    color: var(--text-muted);
    font-size: 11px;
    place-items: center;
}

.markdown-ai-place__drop:hover {
    background: color-mix(in srgb, var(--text-main) 10%, transparent);
    color: var(--text-main);
}

.markdown-ai-places__all {
    /* 清单的盒子占满整行、又定了位，会盖住浮着的这几枚按钮。 */
    position: relative;
    z-index: 1;
    display: flex;
    float: right;
    align-items: center;
    gap: 2px;
    height: 24px;
    margin: 0 5px 5px;
}

.markdown-ai-places__left {
    margin-inline-end: 2px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

/* 圈上、收掉一处：它自己淡入淡出，别的几枚滑过去补位。 */
.markdown-ai-place-move,
.markdown-ai-place-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-move) var(--ease-layout);
}

.markdown-ai-place-leave-active {
    position: absolute;
    opacity: 0;
    pointer-events: none;
}

.markdown-ai-place-enter-from {
    opacity: 0;
    transform: scale(0.9);
}

@container (max-width: 520px) {
    /* 放不进同一行：几枚号自己占满，这一排收在下面靠右。 */
    .markdown-ai-places {
        display: flex;
        flex-direction: column;
    }

    .markdown-ai-places__all {
        order: 1;
        align-self: flex-end;
        margin-block: 0 5px;
    }
}

@media (prefers-reduced-motion: reduce) {
    .markdown-ai-place[data-state="writing"] .markdown-ai-place__number {
        animation: none;
    }
}
</style>
