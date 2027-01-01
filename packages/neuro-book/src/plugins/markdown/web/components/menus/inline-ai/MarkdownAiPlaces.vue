<script setup lang="ts">
/** 改写框停在底部时最上面的一行：圈了哪几处、还剩几处（同名 .md）。 */
import {Button, IconButton} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {INLINE_PLACES_MAX} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import type {InlineSpot} from "./session";

const props = withDefaults(defineProps<{
    spots: readonly InlineSpot[];
    /** 正看着的那一处；写要求时几处不分主次，为 null。 */
    current: number | null;
    phase: "prompt" | "streaming" | "review";
    /** 剩下的几处里有没有留着的改动：一处都没有时不能全部收下。 */
    acceptable: boolean;
    /** 批注真正多于单次上限时，还有多少条留到下一批处理。 */
    overflow?: number;
    /** 因原范围与本批已选批注重叠而留到下一批处理的条数。 */
    overlapDeferred?: number;
    /** 从批注打开、还没发送时允许一键切到“接着写”。 */
    canContinue?: boolean;
}>(), {overflow: 0, overlapDeferred: 0, canContinue: false});
const emit = defineEmits<{
    /** 点了一处：去看它。 */
    (event: "pick", id: number): void;
    /** 不圈这一处了。 */
    (event: "drop", id: number): void;
    (event: "next"): void;
    (event: "accept"): void;
    (event: "reject"): void;
    (event: "continue"): void;
}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");
/** 剩最后一处时，下面那一行的收下、退回说的就是它。 */
const several = computed(() => props.phase === "review" && props.spots.length > 1);
/** 只要有一处带着批注意见，就按紧凑清单展示，每处能直接看到标出的字和意见。 */
const withNotes = computed(() => props.spots.some((spot) => spot.note !== undefined));
const batchNotice = computed(() => {
    if (props.overflow > 0 && props.overlapDeferred > 0) return text("ai.places.overflowAndOverlap", {limit: INLINE_PLACES_MAX, rest: props.overflow, overlap: props.overlapDeferred});
    if (props.overflow > 0) return text("ai.places.overflow", {limit: INLINE_PLACES_MAX, rest: props.overflow});
    if (props.overlapDeferred > 0) return text("ai.places.overlapDeferred", {count: props.overlapDeferred});
    return "";
});
const showContinue = computed(() => props.phase === "prompt" && props.canContinue);
</script>

<template>
    <div class="markdown-ai-places nb-inline-draft-pen" role="group" :aria-label="text('ai.places.label')" :data-phase="props.phase" :data-notes="withNotes ? '' : undefined" data-inline-ai-places>
        <template v-if="withNotes">
            <div v-if="several || batchNotice !== '' || showContinue" class="markdown-ai-places__head">
                <span v-if="batchNotice !== ''" class="markdown-ai-places__overflow" role="status" :data-inline-ai-overflow="props.overflow > 0 ? '' : undefined" :data-inline-ai-overlap="props.overlapDeferred > 0 ? '' : undefined">
                    <span class="i-lucide-layers" aria-hidden="true" />
                    <span>{{ batchNotice }}</span>
                </span>
                <div v-if="several" class="markdown-ai-places__head-summary">
                    <span class="markdown-ai-places__left" role="status" data-inline-ai-left>{{ text("ai.places.left", {count: props.spots.length}) }}</span>
                    <IconButton size="xs" icon-class="i-lucide-arrow-down" :title="`${text('ai.places.next')} (Alt+↓)`" :aria-label="text('ai.places.next')" data-inline-ai-next @click="emit('next')" />
                </div>
                <div v-if="several" class="markdown-ai-places__head-actions">
                    <Button size="xs" variant="ghost" data-inline-ai-reject-all @click="emit('reject')">{{ text("ai.places.rejectAll") }}</Button>
                    <Button size="xs" variant="ghost" :disabled="!props.acceptable" data-inline-ai-accept-all @click="emit('accept')">{{ text("ai.places.acceptAll") }}</Button>
                </div>
                <Button v-else-if="showContinue" size="xs" variant="ghost" class="markdown-ai-places__switch" data-inline-ai-switch-continue @click="emit('continue')">{{ text("ai.places.switchContinue") }}</Button>
            </div>
            <TransitionGroup name="markdown-ai-place" tag="div" class="markdown-ai-places__notes">
                <div v-for="spot in props.spots" :key="spot.id" class="markdown-ai-note" :data-current="spot.id === props.current ? '' : undefined" :data-state="spot.state" :data-inline-ai-place="spot.number">
                    <button type="button" class="markdown-ai-note__pick nb-ui-focus-ring" :aria-current="spot.id === props.current" :aria-label="text('ai.places.go', {number: spot.number, quote: spot.quote})" @click="emit('pick', spot.id)">
                        <span class="markdown-ai-place__number" aria-hidden="true">{{ spot.number }}</span>
                        <span class="markdown-ai-note__quote" :title="spot.quote">“{{ spot.quote }}”</span>
                        <span class="markdown-ai-note__body" :data-empty="spot.note ? undefined : ''" :title="spot.note || text('ai.places.noNote')">{{ spot.note || text("ai.places.noNote") }}</span>
                    </button>
                    <button v-if="props.phase === 'prompt'" type="button" class="markdown-ai-note__drop nb-ui-focus-ring" :title="text('ai.places.drop')" :aria-label="text('ai.places.drop')" data-inline-ai-place-drop @click="emit('drop', spot.id)"><span class="i-lucide-x" aria-hidden="true" /></button>
                </div>
            </TransitionGroup>
        </template>
        <template v-else>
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
                    <button v-if="props.phase === 'prompt'" type="button" class="markdown-ai-place__drop nb-ui-focus-ring" :title="text('ai.places.drop')" :aria-label="text('ai.places.drop')" data-inline-ai-place-drop @click="emit('drop', spot.id)"><span class="i-lucide-x" aria-hidden="true" /></button>
                </span>
            </TransitionGroup>
        </template>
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

.markdown-ai-places[data-phase="review"]:not([data-notes]) {
    padding-bottom: 6px;
    margin-bottom: 0;
    background: color-mix(in srgb, var(--text-main) 2.5%, transparent);
    box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--text-main) 8%, transparent);
}

.markdown-ai-places[data-notes] {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 8px 6px 10px;
    margin-bottom: 0;
    background: color-mix(in srgb, var(--text-main) 2.5%, transparent);
    box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--text-main) 8%, transparent);
}

.markdown-ai-places__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 0 2px 3px 4px;
}

.markdown-ai-places__head-summary {
    display: inline-flex;
    align-items: center;
    gap: 2px;
}

.markdown-ai-places__overflow {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: color-mix(in srgb, var(--status-warning) 78%, var(--text-main));
    font-size: 11.5px;
    line-height: 18px;
}

.markdown-ai-places__overflow > :first-child {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
}

.markdown-ai-places__head-actions {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    margin-inline-start: auto;
}

.markdown-ai-places__switch {
    margin-inline-start: auto;
    color: var(--text-muted);
}

.markdown-ai-places__notes {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 1px;
    max-height: 152px;
    overflow-y: auto;
    scrollbar-color: color-mix(in srgb, var(--text-main) 18%, transparent) transparent;
    scrollbar-width: thin;
}

.markdown-ai-note {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    border-radius: 7px;
    color: var(--text-secondary);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-note:hover {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

.markdown-ai-note[data-current] {
    background: color-mix(in srgb, var(--text-main) 9%, transparent);
    color: var(--text-main);
}

.markdown-ai-note__pick {
    display: flex;
    flex: 1;
    min-width: 0;
    align-items: center;
    gap: 7px;
    height: 100%;
    padding: 0 6px 0 4px;
    border-radius: inherit;
    text-align: start;
}

.markdown-ai-note__quote {
    flex: 0 0 8.5em;
    width: 8.5em;
    max-width: 34%;
    overflow: hidden;
    color: var(--text-secondary);
    font-family: var(--font-prose, var(--font-serif));
    font-size: 12px;
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-note__body {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-size: 12.5px;
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-note__body[data-empty] {
    color: var(--text-muted);
}

.markdown-ai-note__drop {
    display: grid;
    flex-shrink: 0;
    width: 22px;
    height: 22px;
    margin-inline-end: 2px;
    border-radius: 6px;
    color: var(--text-muted);
    font-size: 11px;
    place-items: center;
}

.markdown-ai-note__drop:hover {
    background: color-mix(in srgb, var(--text-main) 10%, transparent);
    color: var(--text-main);
}

.markdown-ai-places[data-phase="prompt"] .markdown-ai-note .markdown-ai-place__number,
.markdown-ai-note[data-current] .markdown-ai-place__number {
    background: var(--pen);
    color: var(--bg-panel);
}

.markdown-ai-places:has([data-state="writing"]) .markdown-ai-note[data-state="waiting"],
.markdown-ai-note[data-state="missing"]:not([data-current]) {
    color: var(--text-muted);
}

.markdown-ai-note[data-state="writing"] .markdown-ai-place__number {
    animation: markdown-ai-place-busy calc(var(--motion-layout) * 2.5) var(--ease-loop) infinite alternate;
}

.markdown-ai-note[data-state="missing"] .markdown-ai-place__number {
    --pen: var(--status-warning);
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
    .markdown-ai-places:not([data-notes]) {
        display: flex;
        flex-direction: column;
    }

    .markdown-ai-places__all {
        order: 1;
        align-self: flex-end;
        margin-block: 0 5px;
    }

    .markdown-ai-note__quote {
        flex-basis: 6.5em;
        width: 6.5em;
        max-width: 30%;
    }
}

@media (prefers-reduced-motion: reduce) {
    .markdown-ai-place[data-state="writing"] .markdown-ai-place__number,
    .markdown-ai-note[data-state="writing"] .markdown-ai-place__number {
        animation: none;
    }
}
</style>
