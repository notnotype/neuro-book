<script setup lang="ts">
/**
 * 章卡的第二行（`ChaptersView.md` 的“拍点”）：前面是字数，后面是小圆环与“还差 N 拍”，点它就地展开下面的拍点清单。没有拍的章只有字数。
 *
 * 清单默认露五行，停在写到的那一拍附近；上面藏着几拍由“前面 N 拍”说出来。它压在五行窗口的第一行上，出现与消失都不改卡高。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch} from "vue";

import type {ChapterBeat, ChapterDigest} from "../../../shared/contracts";
import type {WordCount} from "../../chapter-words";
import {useCanonText} from "../../text";
import {chapterWords} from "./chapters-tree";

const props = defineProps<{
    /** 第几章，写在提示里。 */
    index: number;
    title: string;
    /** 这一章的字数，没读到时是 undefined。字在这里写：上一层在过渡的插槽里读整本的字数表，写好再传会让每一章都取一遍文字。 */
    count: WordCount | undefined;
    /** 没有拍的章是 null。 */
    digest: ChapterDigest | null;
    current: boolean;
    open: boolean;
}>();
const emit = defineEmits<{
    (event: "pick", at: number): void;
    (event: "toggle"): void;
}>();

const text = useCanonText();

/** 清单一行的高；五行加起来就是窗口的高。样式里的同名数跟着它走。 */
const ROW = 24;
const WINDOW_ROWS = 5;

const beats = computed<readonly ChapterBeat[]>(() => props.digest?.list ?? []);
const long = computed(() => beats.value.length > WINDOW_ROWS);
const list = useTemplateRef<HTMLElement>("list");
const full = shallowRef(false);
const above = shallowRef(0);
/** 作者自己滚过清单：断点挪动时不再跟过去。 */
let scrolledByUser = false;
const userScrolled = (): void => {
    scrolledByUser = true;
};

/** 写到的那一拍排在窗口第三行上下；第一行留给“前面 N 拍”。 */
function homeOf(): number {
    const last = beats.value.findLastIndex((beat) => beat.written);
    return Math.max(0, Math.max(0, last - 2) * ROW - ROW);
}
function measure(): void {
    const box = list.value;
    if (box === null) return;
    const top = box.scrollTop;
    above.value = top < 4 || full.value ? 0 : Math.min(beats.value.length, Math.floor((top + ROW) / ROW + 0.5));
}
function settle(): void {
    const box = list.value;
    if (box === null || full.value) return;
    box.scrollTop = homeOf();
    measure();
}

let frame = 0;
function toggleAll(): void {
    full.value = !full.value;
    scrolledByUser = false;
    if (full.value) {
        above.value = 0;
        return;
    }
    // 收回的过程里窗口越来越矮，逐帧对准断点，收完正好停在那里。
    const start = performance.now();
    const follow = (): void => {
        if (full.value || scrolledByUser || list.value === null) return;
        settle();
        if (performance.now() - start < 420) frame = requestAnimationFrame(follow);
    };
    void nextTick(follow);
}
onBeforeUnmount(() => cancelAnimationFrame(frame));

onMounted(() => {
    if (props.open) settle();
});
watch(() => props.open, (open) => {
    if (open) {
        void nextTick(settle);
        return;
    }
    full.value = false;
    scrolledByUser = false;
}, {flush: "post"});
// 写进一拍、增删几拍以后断点挪了：没在看别处时跟过去。
watch(() => `${String(beats.value.length)}:${String(beats.value.findLastIndex((beat) => beat.written))}`, () => {
    if (props.open && !scrolledByUser) settle();
}, {flush: "post"});

/** 别章的拍说明点下去会换章；当前章的一行文字已经完整，不提示。 */
const rowTitle = computed(() => (props.current ? undefined : text("chapterOutline.beatOpen", {index: props.index})));
const words = computed(() => chapterWords(text, props.count, props.digest !== null));
const left = computed(() => (props.digest === null ? 0 : props.digest.beats - props.digest.written));
const progress = computed(() => (props.digest === null ? {} : {"--written": `${String((props.digest.written / props.digest.beats) * 100)}%`}));
const summary = computed(() => (props.digest === null ? "" : text("chapterOutline.beatsOf", {name: props.title, written: props.digest.written, beats: props.digest.beats})));
/** 来源只给了拍数、没给清单时没有可展开的，画成一段不能按的字。 */
const listed = computed(() => beats.value.length > 0);
/** 按着修饰键点是在多选章，交给整张卡处理。 */
function pressMark(event: MouseEvent): void {
    if (!listed.value || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.stopPropagation();
    emit("toggle");
}
</script>

<template>
    <div class="chapter-beats" :data-current="props.current ? '' : undefined" data-chapter-beats>
        <div class="chapter-beats__line">
            <span class="chapter-beats__words" :title="words.hint" data-chapter-words>
                <span v-if="words.state === 'pending'" class="chapter-beats__pending nb-shimmer" aria-hidden="true"></span>
                <template v-else>{{ words.label }}</template>
            </span>
            <component
                :is="listed ? 'button' : 'span'"
                v-if="props.digest !== null"
                :type="listed ? 'button' : undefined"
                class="chapter-beats__mark"
                :class="listed ? 'chapter-beats__mark--button nb-ui-focus-ring-inset' : ''"
                :title="summary"
                :tabindex="listed ? (props.current ? 0 : -1) : undefined"
                :aria-expanded="listed ? props.open : undefined"
                :aria-label="listed ? summary : undefined"
                data-chapter-beats-mark
                :data-chapter-beats-toggle="listed ? '' : undefined"
                @click="pressMark"
                @dblclick="listed && $event.stopPropagation()"
            >
                <span class="chapter-beats__ring" :style="progress" aria-hidden="true"></span>
                <span class="chapter-beats__left">{{ left > 0 ? text("chapterOutline.beatsLeft", {count: left}) : text("chapterOutline.beatsDone") }}</span>
                <span v-if="listed" class="chapter-beats__twisty i-lucide-chevron-down" aria-hidden="true"></span>
            </component>
        </div>
        <Transition name="nb-ui-expand">
            <div v-if="props.open && listed" class="nb-ui-expand">
                <div>
                    <div class="chapter-beats__box">
                        <button v-if="long" type="button" class="chapter-beats__more chapter-beats__more--above" :data-shown="above > 0 ? '' : undefined" :tabindex="above > 0 ? 0 : -1" :aria-hidden="above > 0 ? undefined : 'true'" data-chapter-beats-above @click.stop="toggleAll">{{ text("chapterOutline.beatsAbove", {count: above}) }}</button>
                        <ul
                            ref="list"
                            class="chapter-beats__list"
                            :data-full="full ? '' : undefined"
                            :style="full ? {maxHeight: `${String(beats.length * ROW + 200)}px`} : undefined"
                            data-chapter-beats-list
                            @scroll.passive="measure"
                            @wheel.passive="userScrolled"
                            @touchmove.passive="userScrolled"
                        >
                            <li v-for="(beat, at) in beats" :key="beat.id">
                                <button
                                    type="button"
                                    class="chapter-beats__row"
                                    :data-written="beat.written ? '' : undefined"
                                    :title="rowTitle"
                                    :aria-label="text(beat.written ? 'chapterOutline.beatGoWritten' : 'chapterOutline.beatGoPlanned', {text: beat.text})"
                                    data-chapter-beat
                                    @click.stop="emit('pick', at)"
                                    @dblclick.stop
                                ><span class="chapter-beats__text">{{ beat.text }}</span></button>
                            </li>
                        </ul>
                        <button v-if="long" type="button" class="chapter-beats__more" :aria-expanded="full" data-chapter-beats-all @click.stop="toggleAll">{{ full ? text("chapterOutline.beatsFold", {count: WINDOW_ROWS}) : text("chapterOutline.beatsAll", {count: beats.length}) }}</button>
                    </div>
                </div>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.chapter-beats {
    container-type: inline-size;
}

/* 字数与章名对齐；卡高随这一行固定，拍数读到得晚也不会撑开。 */
.chapter-beats__line {
    display: flex;
    height: 20px;
    align-items: center;
    gap: 10px;
    padding-inline-start: 26px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.chapter-beats__words {
    flex: none;
}

.chapter-beats__pending {
    display: block;
    width: 1.75rem;
    height: var(--space-4);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
}

:where([inert]) .chapter-beats__pending::after {
    animation-play-state: paused;
}

.chapter-beats__mark {
    position: relative;
    display: flex;
    min-width: 0;
    height: 20px;
    align-items: center;
    gap: 5px;
    border-radius: 6px;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

/* 悬停底往外多 6px，圆环与字的位置和不能按的那种一样。 */
.chapter-beats__mark--button {
    margin-inline-start: -6px;
    padding-inline: 6px 4px;
}

/* 可点的范围上下各多 2px，够 24px 高。 */
.chapter-beats__mark--button::before {
    position: absolute;
    inset: -2px 0;
    content: "";
}

.chapter-beats__mark--button:hover {
    background: var(--side-press);
    color: var(--text-main);
}

.chapter-beats__ring {
    width: 12px;
    height: 12px;
    flex: none;
    border-radius: 50%;
    background: conic-gradient(var(--accent-main) var(--written), var(--side-ring-track) 0);
    mask: radial-gradient(closest-side, transparent 56%, black 60%);
}

.chapter-beats__left {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.chapter-beats__twisty {
    width: 10px;
    height: 10px;
    flex: none;
    opacity: 0.75;
    transition: transform var(--motion-move) var(--ease-layout);
}

[aria-expanded="true"] > .chapter-beats__twisty {
    transform: rotate(180deg);
}

/* 侧栏最窄时先省掉箭头、收紧间隔，字才写得全。 */
@container (max-width: 180px) {
    .chapter-beats__line {
        gap: 8px;
    }

    .chapter-beats__twisty {
        display: none;
    }
}

.chapter-beats__box {
    position: relative;
    margin: 7px -6px 0;
}

.chapter-beats__list {
    position: relative;
    max-height: 120px;
    overflow-y: auto;
    margin: 0;
    padding: 0;
    list-style: none;
    scroll-padding-top: 24px;
    scroll-snap-type: y proximity;
    scrollbar-width: none;
    transition: max-height var(--motion-move) var(--ease-layout);
}

.chapter-beats__list::-webkit-scrollbar {
    display: none;
}

.chapter-beats__list > li {
    scroll-snap-align: start;
}

.chapter-beats__row {
    display: flex;
    width: 100%;
    height: 24px;
    align-items: center;
    gap: 9px;
    padding-inline: 6px;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.chapter-beats__row:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: -2px;
}

.chapter-beats__text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.chapter-beats__row::before {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px var(--side-stitch-hollow);
    content: "";
}

.chapter-beats__row[data-written] {
    color: var(--text-secondary);
}

.chapter-beats__row[data-written]::before {
    background: var(--side-stitch);
    box-shadow: none;
}

.chapter-beats[data-current] .chapter-beats__row[data-written]::before {
    background: var(--accent-main);
}

.chapter-beats__row:hover {
    background: var(--side-hover);
    color: var(--text-main);
}

.chapter-beats__more {
    display: flex;
    width: 100%;
    height: 24px;
    align-items: center;
    margin-bottom: -4px;
    padding: 0 6px 0 21px;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    transition: color var(--motion-fast) var(--ease-layout);
}

.chapter-beats__more:hover {
    color: var(--text-main);
}

.chapter-beats__more:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: -2px;
}

/* 底色由所在的卡给（`--chapter-paper`），盖住后面滚过去的那一行。 */
.chapter-beats__more--above {
    position: absolute;
    z-index: 1;
    top: 0;
    right: 0;
    left: 0;
    margin: 0;
    border-radius: 0;
    background: var(--chapter-paper, var(--side-tile));
    opacity: 0;
    visibility: hidden;
    transition: opacity var(--motion-fast) var(--ease-layout), visibility var(--motion-fast) linear, color var(--motion-fast) var(--ease-layout);
}

.chapter-beats__more--above[data-shown] {
    opacity: 1;
    visibility: visible;
}
</style>
