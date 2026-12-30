<script setup lang="ts">
/**
 * 目录里一章的拍（`ChaptersView.md` 的“拍点”）：一行针脚（一针一拍，按讲述先后各在原位）与下面的拍点清单，两处互相照亮。
 * 指到哪一拍、清单滚到哪只在这里：指针划过几十根针时，目录别的行不跟着重画。
 *
 * 清单默认露五行，停在写到的那一拍附近；上面藏着几拍由“前面 N 拍”说出来。它压在五行窗口的第一行上，出现与消失都不改卡高。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch} from "vue";

import type {ChapterBeat, ChapterDigest} from "../../../shared/contracts";
import {useCanonText} from "../../text";

const props = defineProps<{
    /** 第几章，写在提示里。 */
    index: number;
    title: string;
    digest: ChapterDigest;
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

const beats = computed<readonly ChapterBeat[]>(() => props.digest.list ?? []);
/** 来源只给了拍数时按数画针：先后不知道，已写的排在前面。 */
const stitches = computed<readonly {readonly written: boolean}[]>(() => (props.digest.list ?? Array.from({length: props.digest.beats}, (_, at) => ({written: at < props.digest.written}))));
const long = computed(() => beats.value.length > WINDOW_ROWS);
/** 全写完和没动笔的章，针脚已经说明白了：拍数等指过来再写。 */
const settled = computed(() => props.digest.written === 0 || props.digest.written === props.digest.beats);

const lit = shallowRef<number | null>(null);
const list = useTemplateRef<HTMLElement>("list");
const full = shallowRef(false);
const above = shallowRef(0);
/** 作者自己滚过清单：离开针脚行时回到作者停的地方，不拉回断点。 */
let scrolledByUser = false;
const userScrolled = (): void => {
    scrolledByUser = true;
};
/** 指针在针脚行里时清单会跟着滚；离开时回到这个位置。 */
let before: number | null = null;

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
const still = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
function scrollList(top: number): void {
    list.value?.scrollTo?.({top, behavior: still() ? "auto" : "smooth"});
}

function light(at: number | null, from: "stitch" | "row"): void {
    lit.value = at;
    const box = list.value;
    if (from !== "stitch" || at === null || box === null || full.value) return;
    before ??= box.scrollTop;
    const top = at * ROW;
    if (top < box.scrollTop + (box.scrollTop > 3 ? ROW - 1 : 0) || top + ROW > box.scrollTop + box.clientHeight + 1) scrollList(top - box.clientHeight / 2 + ROW / 2);
}
function leaveStitches(): void {
    lit.value = null;
    if (before === null) return;
    const back = scrolledByUser ? before : homeOf();
    before = null;
    if (!full.value) scrollList(back);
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
    lit.value = null;
    before = null;
}, {flush: "post"});
// 写进一拍、增删几拍以后断点挪了：没在看别处时跟过去。
watch(() => `${String(beats.value.length)}:${String(beats.value.findLastIndex((beat) => beat.written))}`, () => {
    if (props.open && !scrolledByUser && before === null) settle();
}, {flush: "post"});

const stateOf = (written: boolean): string => text(written ? "chapterOutline.beatWritten" : "chapterOutline.beatPlanned");
/** 清单露着这一拍时不再提示一遍同样的字。 */
const stitchTitle = (at: number): string | undefined => {
    const beat = beats.value[at];
    if (beat === undefined || props.open) return undefined;
    return text("chapterOutline.beatHint", {index: at + 1, state: stateOf(beat.written), text: beat.text});
};
/** 别章的拍说明点下去会换章；当前章的一行文字已经完整，不提示。 */
const rowTitle = computed(() => (props.current ? undefined : text("chapterOutline.beatOpen", {index: props.index})));
const counted = computed(() => text("chapterOutline.beats", {written: props.digest.written, beats: props.digest.beats}));
</script>

<template>
    <div class="chapter-beats" :data-current="props.current ? '' : undefined" data-chapter-beats>
        <div class="chapter-beats__line" @pointerleave="leaveStitches">
            <!-- 针脚是清单的另一种画法，读屏听旁边的拍数与清单，不逐针念。 -->
            <span class="chapter-beats__stitches" aria-hidden="true">
                <span
                    v-for="(stitch, at) in stitches"
                    :key="at"
                    class="chapter-beats__stitch"
                    :data-written="stitch.written ? '' : undefined"
                    :data-lit="lit === at ? '' : undefined"
                    :title="stitchTitle(at)"
                    data-chapter-stitch
                    @pointerenter="light(at, 'stitch')"
                    @click.stop="beats.length > 0 && emit('pick', at)"
                    @dblclick.stop
                ></span>
            </span>
            <button
                v-if="beats.length > 0"
                type="button"
                class="chapter-beats__count nb-ui-focus-ring-inset"
                :data-settled="settled ? '' : undefined"
                :tabindex="props.current ? 0 : -1"
                :aria-expanded="props.open"
                :aria-label="text('chapterOutline.beatsOf', {name: props.title, written: props.digest.written, beats: props.digest.beats})"
                data-chapter-beats-toggle
                @click.stop="emit('toggle')"
                @dblclick.stop
            >
                <span class="chapter-beats__twisty i-lucide-chevron-down" aria-hidden="true"></span><span class="chapter-beats__number">{{ counted }}</span>
            </button>
            <span v-else class="chapter-beats__count" :data-settled="settled ? '' : undefined"><span class="chapter-beats__number">{{ counted }}</span></span>
        </div>
        <Transition name="nb-ui-expand">
            <div v-if="props.open && beats.length > 0" class="nb-ui-expand">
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
                            @pointerleave="lit = null"
                        >
                            <li v-for="(beat, at) in beats" :key="beat.id">
                                <button
                                    type="button"
                                    class="chapter-beats__row"
                                    :data-written="beat.written ? '' : undefined"
                                    :data-lit="lit === at ? '' : undefined"
                                    :title="rowTitle"
                                    :aria-label="text(beat.written ? 'chapterOutline.beatGoWritten' : 'chapterOutline.beatGoPlanned', {text: beat.text})"
                                    data-chapter-beat
                                    @pointerenter="light(at, 'row')"
                                    @focus="light(at, 'row')"
                                    @blur="lit = null"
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
.chapter-beats__line {
    position: relative;
    z-index: 0;
    display: flex;
    height: 13px;
    align-items: center;
    gap: 15px;
    color: var(--text-muted);
    white-space: nowrap;
}

.chapter-beats__stitches {
    display: flex;
    height: 13px;
    min-width: 0;
    flex: 1;
}

.chapter-beats__stitch {
    position: relative;
    max-width: 15px;
    flex: 1;
    cursor: pointer;
}

/* 可点的范围上下各多出 6px：看着是一根针，按得中的是 24px 高的一格。 */
.chapter-beats__stitch::after {
    position: absolute;
    inset: -6px 0;
    content: "";
}

/* 空心短框是没写的拍；实针已写。形状不同，不只靠深浅分。 */
.chapter-beats__stitch::before {
    position: absolute;
    top: 4px;
    right: 3px;
    left: 0;
    height: 5px;
    border-radius: 2px;
    box-shadow: inset 0 0 0 1px var(--side-stitch-hollow);
    content: "";
    transition: transform var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.chapter-beats__stitch[data-written]::before {
    top: 5px;
    height: 3px;
    border-radius: 1px;
    background: var(--side-stitch);
    box-shadow: none;
}

.chapter-beats[data-current] .chapter-beats__stitch[data-written]::before {
    background: var(--accent-main);
}

.chapter-beats__stitch[data-lit]::before {
    background: var(--side-lamp);
    transform: scaleY(1.9);
}

.chapter-beats__stitch[data-written][data-lit]::before,
.chapter-beats[data-current] .chapter-beats__stitch[data-written][data-lit]::before {
    background: var(--side-lamp);
    transform: scaleY(3);
}

.chapter-beats__count {
    position: relative;
    display: flex;
    align-items: center;
    border-radius: var(--radius-inline);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 13px;
    transition: color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

button.chapter-beats__count::before {
    position: absolute;
    inset: -6px -8px -6px -14px;
    content: "";
}

button.chapter-beats__count:hover {
    color: var(--text-main);
}

.chapter-beats__twisty {
    position: absolute;
    top: 0.5px;
    left: -14px;
    width: 12px;
    height: 12px;
    opacity: 0;
    transform: rotate(-90deg);
    transition: transform var(--motion-move) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

[aria-expanded="true"] > .chapter-beats__twisty {
    transform: none;
}

.chapter-beats__number {
    transition: opacity var(--motion-fast) var(--ease-layout);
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
}

.chapter-beats__row[data-lit] {
    background: var(--side-lamp-wash);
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

@media (prefers-reduced-motion: reduce) {
    .chapter-beats__stitch::before,
    .chapter-beats__stitch[data-lit]::before,
    .chapter-beats__stitch[data-written][data-lit]::before,
    .chapter-beats[data-current] .chapter-beats__stitch[data-written][data-lit]::before {
        transform: none;
    }
}
</style>
