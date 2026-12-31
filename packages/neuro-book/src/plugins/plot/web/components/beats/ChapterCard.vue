<script setup lang="ts">
/**
 * “本章剧情”里的一张纸卡（同名 .md）。在面板里是一摞里的一张，按住头能拿出去；拿出去以后面板里只剩一行（`ChapterCardAway.vue`）；
 * 在自己的浮窗里它就是整扇窗：头拖得动窗，内容多了自己滚。三处画的是同一份内容。
 */
import {computed, inject, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from "vue";

import {OverlayScrollbar} from "@notnotype/nb-ui/components";

import {PLOT_CARD_VIEWS} from "../../../shared/sidebar";
import type {PlotCard} from "../../../shared/sidebar";
import {CARD_FRAME, NO_FRAME} from "../../beats/card-frame";
import {CARD_NAMES} from "../../beats/card-places";
import {ROW_MOTION} from "../../beats/pane-motion";
import {usePlotText} from "../../text";
import ChapterCardAway from "./ChapterCardAway.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterCard", inheritAttrs: false});

const props = defineProps<{card: PlotCard}>();
defineSlots<{
    /** 头里的字与按钮。 */
    head?: () => unknown;
    /** 整个头自己画（粗纲、节拍、细纲那种带章名的）：把 `attrs` 写到头的根元素上。 */
    sheet?: (given: {readonly attrs: Readonly<Record<string, string | undefined>>}) => unknown;
    default?: () => unknown;
    /** 只有浮着时画：贴着窗底的一行。 */
    foot?: () => unknown;
}>();

const text = usePlotText();
const {places, floating, chapter, fit} = inject(CARD_FRAME, NO_FRAME);
const mode = computed(() => (floating !== null ? "float" : places?.available === true && places.floating(props.card) ? "away" : "here"));
/** 写在头上的：面板里标出它是哪一张（工作台按它拿起来），浮窗里标出拖得动窗。 */
const headAttrs = computed((): Readonly<Record<string, string | undefined>> => ({
    "data-scene-detach": floating === null && places?.available === true ? PLOT_CARD_VIEWS[props.card] : undefined,
    "data-window-drag": floating === null ? undefined : "",
}));

const here = useTemplateRef<HTMLElement>("here");
const height = ref(0);
watch(mode, (to) => {
    if (to === "away") height.value = here.value?.offsetHeight ?? 0;
});
/**
 * 点按钮收回、浮出时卡和那一行一收一放；用手拿起、放回时不放：那时面板已经让出一样高的地方，再动一次就晃了。
 * 放回的那一下 `returning` 先清掉、卡才回来，所以多记到这一轮画完。
 */
let held = false;
watch(() => places?.returning === props.card, (now, before) => {
    if (now) held = true;
    else if (before) void nextTick(() => nextTick(() => (held = false)));
}, {immediate: true, flush: "sync"});
const motion = {
    onEnter: (element: Element, done: () => void): void => (held ? done() : ROW_MOTION.onEnter(element, done)),
    onLeave: (element: Element, done: () => void): void => (held ? done() : ROW_MOTION.onLeave(element, done)),
};

const [scroller, frame, inner] = [useTemplateRef<HTMLElement>("scroller"), useTemplateRef<HTMLElement>("frame"), useTemplateRef<HTMLElement>("inner")];
let observer: ResizeObserver | null = null;
/** 除了滚动的那一段，别的都是实高。 */
function measure(): void {
    if (frame.value === null || inner.value === null || scroller.value === null) return;
    fit?.(Math.ceil(frame.value.offsetHeight - scroller.value.offsetHeight + inner.value.offsetHeight));
}
onMounted(() => {
    if (fit === undefined || frame.value === null || inner.value === null || typeof ResizeObserver !== "function") return;
    observer = new ResizeObserver(measure);
    observer.observe(inner.value);
    for (const part of frame.value.children) if (!part.contains(inner.value)) observer.observe(part);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
    <section v-if="mode === 'float'" ref="frame" class="ccd-float cp-scope" :aria-label="text(CARD_NAMES[props.card])" v-bind="$attrs" :data-cheat-card="props.card">
        <slot v-if="$slots.sheet" name="sheet" :attrs="headAttrs" />
        <h3 v-else class="cp-head ccd-float__head" v-bind="headAttrs"><slot name="head" /><span v-if="chapter?.() != null" class="ccd-float__chapter" data-cheat-card-chapter>{{ chapter() }}</span></h3>
        <div class="ccd-float__body">
            <div ref="scroller" class="ccd-float__scroll" tabindex="-1" data-cheat-card-scroll><div ref="inner"><slot /></div></div>
            <OverlayScrollbar :target="scroller" />
        </div>
        <slot name="foot" />
    </section>
    <Transition v-else :css="false" v-bind="motion">
        <section v-if="mode === 'here'" ref="here" class="cp-card" :aria-label="text(CARD_NAMES[props.card])" v-bind="$attrs" :data-cheat-card="props.card" :data-scene-card="headAttrs['data-scene-detach']">
            <slot v-if="$slots.sheet" name="sheet" :attrs="headAttrs" />
            <h3 v-else class="cp-head" v-bind="headAttrs" :title="headAttrs['data-scene-detach'] === undefined ? undefined : text('cheat.dragOut')"><slot name="head" /><span v-if="headAttrs['data-scene-detach'] !== undefined" class="cp-grip i-lucide-grip-vertical" aria-hidden="true" /></h3>
            <slot />
        </section>
        <ChapterCardAway v-else :card="props.card" :height="height" />
    </Transition>
</template>

<style scoped>
.ccd-float {
    display: flex;
    width: 100%;
    height: 100%;
    min-height: 0;
    flex-direction: column;
    color: var(--text-main);
    container: chapter-plot / inline-size;
}

.ccd-float > :deep([data-window-drag]) {
    flex: none;
    padding-inline-end: max(12px, var(--workbench-own-head-inset-end, 0px));
    cursor: grab;
    touch-action: none;
    user-select: none;
}

/* 比面板里多一个章名：窄的时候它先让，头不折成两行，拿起来的那一刻下面的内容才不跳。 */
.ccd-float__head {
    white-space: nowrap;
}

.ccd-float__chapter {
    min-width: 0;
    margin-inline-start: 2px;
    color: var(--text-muted);
    font-size: 12px;
    font-weight: 400;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ccd-float__body {
    position: relative;
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
}

.ccd-float__scroll {
    min-height: 0;
    flex: 1;
    outline: none;
    overflow: hidden auto;
    overscroll-behavior: contain;
}
</style>
