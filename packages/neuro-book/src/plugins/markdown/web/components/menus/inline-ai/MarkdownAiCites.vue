<script setup lang="ts">
/** 这句话引用着的几处（同名 .md）。 */
import {Textarea} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from "vue";

import {INLINE_INSTRUCTION_MAX} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import type {InlineSpot} from "./session";

const props = withDefaults(defineProps<{
    spots: readonly InlineSpot[];
    /** 能不能拿掉；只是指出说的是哪一处时不能，也不能改意见。 */
    removable?: boolean;
}>(), {removable: true});
const emit = defineEmits<{
    /** 点了一处：去看它。 */
    (event: "pick", id: number): void;
    (event: "drop", id: number): void;
    (event: "note", id: number, note: string): void;
    /** 一处的意见写完了（回车）：接着写总的那句。 */
    (event: "done"): void;
}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");

/** 有一处带着自己的意见，就一处一行：意见要看得全、改得了。 */
const noted = computed(() => props.removable && props.spots.some((spot) => spot.note !== undefined));

// ── 小片最多两行，再多的收成“还有 N 处” ──

const ROWS = 2;
const GAP = 4;
const root = useTemplateRef<HTMLElement>("root");
const expanded = ref(false);
/** 露着前几枚。 */
const shown = ref(Number.POSITIVE_INFINITY);
const folded = computed(() => (expanded.value ? 0 : Math.max(0, props.spots.length - shown.value)));
/** 收起来的量不到宽度，用露着时量过的。 */
const widths = new Map<string, number>();
const keyOf = (spot: InlineSpot): string => `${String(spot.number)}:${spot.quote}`;

/** 按量到的宽度排一遍：前 `ROWS` 行放得下几枚，末行给“还有 N 处”留位置。 */
function fit(): void {
    const element = root.value;
    if (element === null || noted.value) return;
    const chips = [...element.querySelectorAll<HTMLElement>("[data-inline-ai-place]")];
    for (const [at, spot] of props.spots.entries()) {
        const width = chips[at]?.offsetWidth ?? 0;
        if (width > 0) widths.set(keyOf(spot), width);
    }
    const more = element.querySelector<HTMLElement>("[data-inline-ai-places-more]")?.offsetWidth || 72;
    const room = element.clientWidth;
    /** 露 `count` 枚（收着的有剩时加上那颗按钮）要几行。 */
    const rowsOf = (count: number): number => {
        let rows = 1;
        let used = 0;
        const items = [...props.spots.slice(0, count).map((spot) => widths.get(keyOf(spot)) ?? 0), ...(count < props.spots.length ? [more] : [])];
        for (const width of items) {
            if (used > 0 && used + GAP + width > room) {
                rows += 1;
                used = 0;
            }
            used += (used > 0 ? GAP : 0) + width;
        }
        return rows;
    };
    let count = props.spots.length;
    while (count > 1 && rowsOf(count) > ROWS) count -= 1;
    shown.value = count === props.spots.length ? Number.POSITIVE_INFINITY : count;
}
watch(() => props.spots.map(keyOf).join("\n"), async () => {
    // 先全露出来量一遍再收，都在同一帧里，看不到闪。
    if (props.spots.some((spot) => !widths.has(keyOf(spot)))) shown.value = Number.POSITIVE_INFINITY;
    await nextTick();
    fit();
});
let observer: ResizeObserver | null = null;
onMounted(() => {
    fit();
    if (root.value === null || typeof ResizeObserver === "undefined") return;
    observer = new ResizeObserver(fit);
    observer.observe(root.value);
});
onBeforeUnmount(() => observer?.disconnect());

function onNoteKey(event: KeyboardEvent): void {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    emit("done");
}
</script>

<template>
    <div ref="root" class="markdown-ai-cites" :class="{'is-noted': noted}" role="group" :aria-label="text('ai.places.label')">
        <TransitionGroup name="markdown-ai-cite">
            <span
                v-for="(spot, at) in props.spots"
                :key="spot.id"
                class="markdown-ai-cite"
                :data-state="spot.state"
                :data-folded="!noted && !expanded && at >= shown ? '' : undefined"
                :data-inline-ai-place="spot.number"
            >
                <button type="button" class="markdown-ai-cite__pick nb-ui-focus-ring" :title="spot.quote" :aria-label="text('ai.places.go', {number: spot.number, quote: spot.quote})" @click="emit('pick', spot.id)">
                    <sup class="markdown-ai-cite__number" aria-hidden="true">{{ spot.number }}</sup>
                    <span class="markdown-ai-cite__quote">{{ spot.quote }}</span>
                </button>
                <Textarea
                    v-if="noted"
                    :model-value="spot.note ?? ''"
                    variant="bare"
                    autosize
                    :rows="1"
                    :min-rows="1"
                    :max-rows="3"
                    line-height="20px"
                    class="markdown-ai-cite__note"
                    :placeholder="text('ai.places.ownNote')"
                    :aria-label="text('ai.places.noteLabel', {number: spot.number})"
                    :maxlength="INLINE_INSTRUCTION_MAX"
                    data-inline-ai-place-note
                    @update:model-value="(value) => emit('note', spot.id, String(value))"
                    @keydown="onNoteKey"
                />
                <button v-if="props.removable" type="button" class="markdown-ai-cite__drop nb-ui-focus-ring" :title="text('ai.places.drop')" :aria-label="text('ai.places.drop')" data-inline-ai-place-drop @click="emit('drop', spot.id)"><span class="i-lucide-x" aria-hidden="true" /></button>
            </span>
        </TransitionGroup>
        <button v-if="!noted && (folded > 0 || expanded)" type="button" class="markdown-ai-cites__more nb-ui-focus-ring" :aria-expanded="expanded" data-inline-ai-places-more @click="expanded = !expanded">{{ expanded ? text("ai.places.less") : text("ai.places.more", {count: folded}) }}</button>
    </div>
</template>

<style scoped>
.markdown-ai-cites {
    position: relative;
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    gap: 4px;
}

.markdown-ai-cite {
    display: inline-flex;
    min-width: 0;
    align-items: center;
    height: 24px;
    border-radius: 7px;
    background: color-mix(in srgb, var(--nb-inline-cite) 8%, transparent);
    color: var(--text-secondary);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-cite[data-folded] {
    display: none;
}

.markdown-ai-cite:hover {
    background: color-mix(in srgb, var(--nb-inline-cite) 14%, transparent);
}

.markdown-ai-cite__pick {
    display: inline-flex;
    min-width: 0;
    align-items: baseline;
    height: 24px;
    padding-inline: 7px 8px;
    border-radius: inherit;
    line-height: 24px;
    white-space: nowrap;
}

/* 与正文里那几个字左上角的号是同一种小数字，像脚注：眼睛从这里跳到正文不用换记号。 */
.markdown-ai-cite__number {
    margin-inline-end: 3px;
    color: var(--nb-inline-cite);
    font-size: 10.5px;
    font-variant-numeric: tabular-nums;
    font-weight: 650;
    line-height: 1;
    transform: translateY(-4px);
}

.markdown-ai-cite__quote {
    overflow: hidden;
    color: var(--text-main);
    font-family: var(--font-prose, var(--font-serif));
    font-size: 12.5px;
    text-overflow: ellipsis;
}

.markdown-ai-cite__drop {
    display: grid;
    flex-shrink: 0;
    width: 18px;
    height: 18px;
    margin-inline: -4px 3px;
    border-radius: 5px;
    color: var(--text-muted);
    font-size: 11px;
    place-items: center;
}

.markdown-ai-cite__drop:hover {
    background: color-mix(in srgb, var(--text-main) 10%, transparent);
    color: var(--text-main);
}

.markdown-ai-cites__more {
    height: 24px;
    padding-inline: 7px;
    border-radius: 7px;
    color: var(--text-muted);
    font-size: 12px;
    white-space: nowrap;
}

.markdown-ai-cites__more:hover {
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-main);
}

/* 带着意见：一处一行，原文一列、意见一列。多了在里面滚，总的那句一直看得到。 */
.markdown-ai-cites.is-noted {
    max-height: 142px;
    flex-direction: column;
    flex-wrap: nowrap;
    gap: 1px;
    overflow-y: auto;
    scrollbar-color: color-mix(in srgb, var(--text-main) 18%, transparent) transparent;
    scrollbar-width: thin;
}

.is-noted .markdown-ai-cite {
    display: grid;
    flex-shrink: 0;
    grid-template-columns: minmax(0, 9.6rem) minmax(0, 1fr) auto;
    align-items: start;
    height: auto;
    min-height: 26px;
    background: transparent;
}

.is-noted .markdown-ai-cite:hover,
.is-noted .markdown-ai-cite:focus-within {
    background: color-mix(in srgb, var(--nb-inline-cite) 8%, transparent);
}

.is-noted .markdown-ai-cite__pick {
    height: 26px;
    padding-inline-start: 3px;
    line-height: 26px;
}

.markdown-ai-cite__note {
    min-width: 0;
    margin-block: 3px;
    color: var(--text-main);
    font-size: 12.5px;
}

.is-noted .markdown-ai-cite__drop {
    margin: 4px 3px 0 4px;
}

/* 引用、拿掉一处：它自己淡入淡出，别的几枚滑过去补位。 */
.markdown-ai-cite-move,
.markdown-ai-cite-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-move) var(--ease-layout);
}

.markdown-ai-cite-leave-active {
    position: absolute;
    opacity: 0;
    pointer-events: none;
}

.markdown-ai-cite-enter-from {
    opacity: 0;
    transform: translateY(3px);
}
</style>
