<script setup lang="ts">
/**
 * 章节编排的全书章号条（w00039 t54 第十段之三）。
 *
 * 外形向因果网 `StoryBeatNetRail` 看齐：
 * - 横排贴画布上沿（46px 高），与它下面的节奏带、章列挨着读，纵排贴画布右边（46px 宽）；窄画布收成 12px 细轨，悬停、聚焦或拖动时原地展开覆盖画布边缘不重排。
 * - 60 章以内按卷分组直印章号，每卷只在段首印一次卷名（落在外侧标签层，与轨道内连续章号对齐）；
 * - 超过 60 章切成比例尺，按卷章数画交替浅带并印卷名与起止章，视野框保底 18px，选中拍的落点画强调标；
 * - 卷名是按钮，点了跳到这一卷；支持点章跳章、按住视野框拖动、键盘步进与向画布内侧弹出的悬停气泡。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";

import type {BeatChapter, BeatVolume} from "../../beats/story-beat-model";
import type {VolumeGroup} from "../../beats/story-beat-telling";
import {bt} from "../../beats/beat-text";

const PROPORTIONAL_THRESHOLD = 60;

const props = withDefaults(
    defineProps<{
        orientation?: "horizontal" | "vertical";
        thin?: boolean;
        groups: readonly VolumeGroup[];
        chapters: readonly BeatChapter[];
        chapterCounts: ReadonlyMap<string, number>;
        viewportFirst: number;
        viewportLast: number;
        viewportStartRatio: number;
        viewportSpanRatio: number;
        selectedBeatChapters: ReadonlySet<string>;
    }>(),
    {
        orientation: "horizontal",
        thin: false,
    },
);

const emit = defineEmits<{
    (event: "jump", chapterId: string): void;
    (event: "jump-volume", volumeId: string): void;
    (event: "scrub", ratio: number): void;
}>();

const isVert = computed(() => props.orientation === "vertical");
const proportional = computed(() => props.chapters.length > PROPORTIONAL_THRESHOLD);
const chapterIndexById = computed(() => new Map(props.chapters.map((c, i) => [c.id, i])));

const volumeName = (volume: BeatVolume): string => [volume.label, volume.title].filter(Boolean).join(" ");
const nonEmptyGroups = computed(() => props.groups.filter((g) => g.chapters.length > 0));

/** 比例尺每卷的数据（起止章号、起止比例与占比）。 */
const volumeBands = computed(() => {
    const total = Math.max(1, props.chapters.length);
    let acc = 0;
    return nonEmptyGroups.value.map((g, gi) => {
        const first = g.chapters[0]!;
        const last = g.chapters[g.chapters.length - 1]!;
        const frac = g.chapters.length / total;
        const startFrac = acc;
        acc += frac;
        return {
            key: g.volume?.id ?? `loose-${gi}`,
            volumeId: g.volume?.id ?? null,
            label: g.volume?.label ?? "",
            title: g.volume?.title ?? "",
            range: first.order === last.order ? `${first.order}` : `${first.order}–${last.order}`,
            flex: g.chapters.length,
            frac,
            startFrac,
            endFrac: acc,
            alt: gi % 2 === 1,
        };
    });
});

/** 比例尺及细轨模式下选中拍的落点标（按章序比例定位）。 */
const selectedPins = computed(() => {
    const total = props.chapters.length;
    if (total === 0) return [];
    const out: {readonly id: string; readonly pct: number}[] = [];
    for (const id of props.selectedBeatChapters) {
        const idx = chapterIndexById.value.get(id);
        if (idx === undefined) continue;
        out.push({id, pct: ((idx + 0.5) / total) * 100});
    }
    return out;
});

const rootRef = ref<HTMLElement | null>(null);
const scrollRef = ref<HTMLElement | null>(null);
const trackRef = ref<HTMLElement | null>(null);
const scrollAxis = ref(0);
const trackAxis = ref(0);
const discreteFrame = ref<{start: number; size: number} | null>(null);

const hovered = ref(false);
const focused = ref(false);
const kbdFocused = ref(false);
const dragging = ref(false);
let pointerFocusing = false;
const expanded = computed(() => !props.thin || hovered.value || focused.value || dragging.value);
const collapsedThin = computed(() => props.thin && !expanded.value);

/** 离散印号档每章格尺寸：40 章在 1600/1000 横排与 940 高纵排都能自然铺满且不挤字，少章封顶防拉得过宽。 */
const discreteCellPx = computed(() => {
    const n = Math.max(1, props.chapters.length);
    const avail = Math.max(0, scrollAxis.value - 2);
    if (avail <= 0) return isVert.value ? 20 : 26;
    const minPx = isVert.value ? 18 : 20;
    const maxPx = isVert.value ? 34 : 38;
    return Math.max(minPx, Math.min(maxPx, Math.floor(avail / n)));
});

/** 60 章以内且章数适中、正好放得下轨道时用弹性铺满，消除取整留下的右端空轨道尾差。 */
const discreteFill = computed(() => {
    if (proportional.value || collapsedThin.value) return false;
    const n = props.chapters.length;
    if (n < 8 || scrollAxis.value <= 0) return false;
    const avg = scrollAxis.value / n;
    const minPx = isVert.value ? 18 : 20;
    const maxPx = isVert.value ? 34 : 38;
    return avg >= minPx && avg <= maxPx;
});

/** 极少章（如新书第 1 章）保持紧凑轨道宽，不拉出整条空灰尾巴。 */
const discreteCompact = computed(() => !proportional.value && !collapsedThin.value && props.chapters.length < 8);

/** 当前视野范围文字（用于比例尺档标签层与读屏）。 */
const viewportRangeLabel = computed(() => {
    const a = props.chapters[props.viewportFirst];
    const b = props.chapters[props.viewportLast];
    if (!a) return "";
    if (!b || a.id === b.id) return a.label;
    return bt("ch", {startOrd: a.order, endOrd: b.order});
});

const currentAriaText = computed(() => {
    const a = props.chapters[props.viewportFirst];
    const b = props.chapters[props.viewportLast];
    if (!a) return "";
    if (!b || a.id === b.id) return `${a.label}${a.title ? ` ${a.title}` : ""}`;
    return bt("toChapters", {label: a.label, label2: b.label, count: props.chapters.length});
});

/**
 * 按章印号模式的几何，只在 `measure` 里量，之后换视野都照它算。视野跟着画布的滚动走，那条路上读布局会让浏览器每一帧当场排一次版。
 * `cells` 按章序，位置相对轨道；`pane` 是可以滚动的那一层。
 */
let cells: readonly ({readonly start: number; readonly end: number} | undefined)[] = [];
const pane = {view: 0, content: 0, at: 0};

function measureCells() {
    const track = trackRef.value;
    const sc = scrollRef.value;
    if (proportional.value || collapsedThin.value || !track || !sc) {
        cells = [];
        return;
    }
    const origin = rectStart(track.getBoundingClientRect());
    const next: {readonly start: number; readonly end: number}[] = [];
    for (const cell of track.querySelectorAll<HTMLElement>("[data-sbar-ch]")) {
        const index = chapterIndexById.value.get(cell.dataset.sbarCh ?? "");
        const rect = cell.getBoundingClientRect();
        if (index !== undefined) next[index] = {start: rectStart(rect) - origin, end: rectEnd(rect) - origin};
    }
    cells = next;
    pane.view = isVert.value ? sc.clientHeight : sc.clientWidth;
    pane.content = isVert.value ? sc.scrollHeight : sc.scrollWidth;
    readPane();
}

function readPane() {
    const sc = scrollRef.value;
    if (sc) pane.at = isVert.value ? sc.scrollTop : sc.scrollLeft;
}

/** 按量好的章格放视野框（紧贴首末可见章格），出了轨道的可见区就滚进来。只算不量。 */
function updateIndicator() {
    const lastIndex = props.chapters.length - 1;
    const firstAt = Math.max(0, Math.min(lastIndex, props.viewportFirst));
    const first = cells[firstAt];
    const last = cells[Math.max(firstAt, Math.min(lastIndex, props.viewportLast))];
    if (proportional.value || collapsedThin.value || !first || !last) {
        discreteFrame.value = null;
        return;
    }
    const start = Math.max(0, first.start);
    const end = Math.max(start + 16, last.end);
    discreteFrame.value = {start, size: end - start};
    const sc = scrollRef.value;
    if (!sc || pane.content <= pane.view + 1) return;
    const pad = isVert.value ? 20 : 24;
    let to = pane.at;
    if (start < pane.at + pad) to = Math.max(0, start - pad);
    else if (end > pane.at + pane.view - pad) to = Math.min(pane.content - pane.view, end - pane.view + pad);
    if (to === pane.at) return;
    pane.at = to;
    if (isVert.value) sc.scrollTop = to;
    else sc.scrollLeft = to;
}

const propFrameGeom = computed(() => {
    const len = Math.max(1, trackAxis.value);
    const minSize = Math.min(len, 18);
    const size = Math.max(minSize, props.viewportSpanRatio * len);
    const maxStart = Math.max(0, len - size);
    const start = Math.max(0, Math.min(maxStart, props.viewportStartRatio * len));
    return {start, size, len};
});

const frameStyle = computed(() => {
    if (!proportional.value && !collapsedThin.value) {
        if (!discreteFrame.value) return {opacity: "0"};
        return isVert.value
            ? {transform: `translateY(${discreteFrame.value.start}px)`, height: `${discreteFrame.value.size}px`}
            : {transform: `translateX(${discreteFrame.value.start}px)`, width: `${discreteFrame.value.size}px`};
    }
    const {start, size} = propFrameGeom.value;
    return isVert.value
        ? {transform: `translateY(${start}px)`, height: `${size}px`}
        : {transform: `translateX(${start}px)`, width: `${size}px`};
});

/** 比例尺横排视野框正上方的当前章范围标签及其水平像素覆盖区间（供邻近卷标主动避让，不截半个字）。 */
const propHereGeom = computed(() => {
    const {start, size, len} = propFrameGeom.value;
    const center = start + size / 2;
    const text = viewportRangeLabel.value;
    // 估算 11px 字体下的标签总宽（中文约 11px、数字/连字符约 6.5px，另加左右 padding 与安全余量）
    let textW = 0;
    for (const ch of text) textW += ch.charCodeAt(0) > 127 ? 11 : 6.5;
    const halfW = Math.max(36, Math.ceil(textW / 2) + 12);
    const clamped = Math.max(halfW, Math.min(Math.max(halfW, len - halfW), center));
    return {center: clamped, left: clamped - halfW, right: clamped + halfW};
});

const propHereStyle = computed(() => ({left: `${propHereGeom.value.center}px`}));

function isBandLabelOccluded(band: {readonly startFrac: number; readonly label: string; readonly range: string}, part: "label" | "range"): boolean {
    if (isVert.value || !proportional.value || !viewportRangeLabel.value || trackAxis.value <= 0) return false;
    const len = trackAxis.value;
    const x0 = band.startFrac * len + 4;
    let lblW = 0;
    for (const ch of band.label) lblW += ch.charCodeAt(0) > 127 ? 11 : 6.5;
    let rngW = 0;
    for (const ch of band.range) rngW += ch.charCodeAt(0) > 127 ? 11 : 6.5;
    const segLeft = part === "label" ? x0 : x0 + lblW + 5;
    const segRight = part === "label" ? x0 + lblW : x0 + lblW + 5 + rngW;
    return segRight > propHereGeom.value.left - 4 && segLeft < propHereGeom.value.right + 4;
}

// ---------------------------------------------------------------------------
// 悬停气泡与指针拖动
// ---------------------------------------------------------------------------

interface HoverTip {
    readonly chapter: BeatChapter;
    readonly count: number;
    readonly pos: number;
}
const hoverTip = ref<HoverTip | null>(null);
let dragPointerId: number | null = null;
let dragGrabOffsetPx = 0;
let dragMode: "frame" | "jump" = "jump";
let downPos = 0;
let movedDuringDrag = false;

function eventAxis(e: PointerEvent): number {
    return isVert.value ? e.clientY : e.clientX;
}
function rectStart(r: DOMRect): number {
    return isVert.value ? r.top : r.left;
}
function rectEnd(r: DOMRect): number {
    return isVert.value ? r.bottom : r.right;
}
function rectSize(r: DOMRect): number {
    return isVert.value ? r.height : r.width;
}

function chapterAtClientPos(clientPos: number): {readonly chapter: BeatChapter; readonly index: number; readonly localPos: number} | null {
    const track = trackRef.value;
    if (!track || props.chapters.length === 0) return null;
    const rect = track.getBoundingClientRect();
    const size = rectSize(rect);
    if (size <= 0) return null;
    const localPos = Math.max(0, Math.min(size, clientPos - rectStart(rect)));
    if (!proportional.value && !collapsedThin.value) {
        const cells = track.querySelectorAll<HTMLElement>("[data-sbar-ch]");
        if (cells.length > 0) {
            let bestId: string | null = null;
            let bestDist = Infinity;
            cells.forEach((el) => {
                const r = el.getBoundingClientRect();
                const center = (rectStart(r) + rectEnd(r)) / 2;
                const d = Math.abs(clientPos - center);
                if (d < bestDist) {
                    bestDist = d;
                    bestId = el.dataset.sbarCh ?? null;
                }
            });
            const bestIdx = bestId !== null ? (chapterIndexById.value.get(bestId) ?? -1) : -1;
            const ch = bestIdx >= 0 ? props.chapters[bestIdx] : undefined;
            if (ch) return {chapter: ch, index: bestIdx, localPos};
        }
    }
    const idx = Math.max(0, Math.min(props.chapters.length - 1, Math.floor((localPos / size) * props.chapters.length)));
    return {chapter: props.chapters[idx]!, index: idx, localPos};
}

function updateHover(clientPos: number) {
    const host = rootRef.value;
    const hit = chapterAtClientPos(clientPos);
    if (!host || !hit) {
        hoverTip.value = null;
        return;
    }
    const hostRect = host.getBoundingClientRect();
    const raw = clientPos - rectStart(hostRect);
    const pad = isVert.value ? 20 : 80;
    const maxPos = Math.max(pad, rectSize(hostRect) - pad);
    const pos = Math.max(pad, Math.min(maxPos, raw));
    hoverTip.value = {chapter: hit.chapter, count: props.chapterCounts.get(hit.chapter.id) ?? 0, pos};
}

function ratioFromClientPos(clientPos: number): number {
    const track = trackRef.value;
    if (!track) return 0;
    const rect = track.getBoundingClientRect();
    const size = rectSize(rect);
    if (size <= 0) return 0;
    const span = Math.max(0.01, Math.min(1, props.viewportSpanRatio));
    const maxStart = Math.max(0.0001, 1 - span);
    if (dragMode === "frame") {
        const targetStart = clientPos - rectStart(rect) - dragGrabOffsetPx;
        const startRatio = Math.max(0, Math.min(maxStart, targetStart / size));
        return startRatio / maxStart;
    }
    const clickRatio = Math.max(0, Math.min(1, (clientPos - rectStart(rect)) / size));
    const centered = Math.max(0, Math.min(maxStart, clickRatio - span / 2));
    return centered / maxStart;
}

function onPointerDown(e: PointerEvent) {
    if (e.button !== 0 || props.chapters.length === 0) return;
    const track = trackRef.value;
    if (!track) return;
    e.preventDefault();
    hovered.value = true;
    pointerFocusing = true;
    kbdFocused.value = false;
    track.focus({preventScroll: true});
    pointerFocusing = false;
    track.setPointerCapture(e.pointerId);
    dragPointerId = e.pointerId;
    dragging.value = true;
    const pos = eventAxis(e);
    downPos = pos;
    movedDuringDrag = false;

    const frameEl = track.querySelector<HTMLElement>("[data-sbar-viewport]");
    const frameRect = frameEl?.getBoundingClientRect();
    if (frameRect && pos >= rectStart(frameRect) && pos <= rectEnd(frameRect)) {
        dragMode = "frame";
        dragGrabOffsetPx = pos - rectStart(frameRect);
    } else {
        dragMode = "jump";
        dragGrabOffsetPx = 0;
        const hit = chapterAtClientPos(pos);
        if (hit) {
            if (proportional.value || collapsedThin.value) emit("scrub", ratioFromClientPos(pos));
            else emit("jump", hit.chapter.id);
        }
    }
    updateHover(pos);
}

function onPointerMove(e: PointerEvent) {
    const pos = eventAxis(e);
    updateHover(pos);
    if (!dragging.value || dragPointerId !== e.pointerId) return;
    if (Math.abs(pos - downPos) >= 3) movedDuringDrag = true;
    if (proportional.value || collapsedThin.value || dragMode === "frame") {
        emit("scrub", ratioFromClientPos(pos));
    } else {
        const hit = chapterAtClientPos(pos);
        if (hit) emit("jump", hit.chapter.id);
    }
}

function onPointerUp(e: PointerEvent) {
    if (dragPointerId !== e.pointerId) return;
    // 在离散档里单击视野框内的某一章（未拖动）也直接跳过去
    if (dragMode === "frame" && !movedDuringDrag && !proportional.value && !collapsedThin.value) {
        const hit = chapterAtClientPos(eventAxis(e));
        if (hit) emit("jump", hit.chapter.id);
    }
    dragging.value = false;
    dragPointerId = null;
    try {
        trackRef.value?.releasePointerCapture(e.pointerId);
    } catch {
        // 指针已经离开或释放时忽略
    }
}

function onHostPointerEnter() {
    hovered.value = true;
}
function onHostPointerLeave() {
    hovered.value = false;
    if (!dragging.value) hoverTip.value = null;
}
function onHostFocusIn() {
    focused.value = true;
    if (!pointerFocusing) kbdFocused.value = true;
}
function onHostFocusOut(e: FocusEvent) {
    if (!rootRef.value?.contains(e.relatedTarget as Node | null)) {
        focused.value = false;
        kbdFocused.value = false;
    }
}

function onKeyDown(e: KeyboardEvent) {
    const n = props.chapters.length;
    if (n === 0) return;
    let targetIdx: number | null = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") targetIdx = Math.max(0, props.viewportFirst - 1);
    else if (e.key === "ArrowRight" || e.key === "ArrowDown") targetIdx = Math.min(n - 1, props.viewportFirst + 1);
    else if (e.key === "PageUp") targetIdx = Math.max(0, props.viewportFirst - Math.max(1, props.viewportLast - props.viewportFirst + 1));
    else if (e.key === "PageDown") targetIdx = Math.min(n - 1, props.viewportFirst + Math.max(1, props.viewportLast - props.viewportFirst + 1));
    else if (e.key === "Home") targetIdx = 0;
    else if (e.key === "End") targetIdx = n - 1;
    if (targetIdx === null) return;
    e.preventDefault();
    emit("jump", props.chapters[targetIdx]!.id);
}

function measure() {
    const sc = scrollRef.value;
    const tr = trackRef.value;
    if (sc) scrollAxis.value = isVert.value ? sc.clientHeight : sc.clientWidth;
    if (tr) trackAxis.value = isVert.value ? tr.clientHeight : tr.clientWidth;
    measureCells();
    updateIndicator();
}

let ro: ResizeObserver | null = null;
onMounted(() => {
    measure();
    ro = new ResizeObserver(measure);
    if (scrollRef.value) ro.observe(scrollRef.value);
    if (trackRef.value) ro.observe(trackRef.value);
});
onBeforeUnmount(() => {
    ro?.disconnect();
});

// 会挪动章格的才重新量；轨道自己的尺寸变了由上面的 ResizeObserver 接着。
watch([() => props.orientation, () => props.thin, expanded, () => props.chapters, () => props.groups, proportional, discreteCellPx, discreteFill], () => void nextTick(measure));
watch([() => props.viewportFirst, () => props.viewportLast], updateIndicator);
</script>

<template>
    <div
        v-if="chapters.length > 0"
        ref="rootRef"
        class="sbar"
        :class="{
            'is-horizontal': !isVert,
            'is-vertical': isVert,
            'is-thin': thin,
            'is-expanded': expanded,
            'is-prop': proportional,
            'is-dragging': dragging,
            'is-kbd-focus': kbdFocused,
        }"
        data-ba-ruler
        data-ba-region="ruler"
        :data-ba-ruler-mode="proportional ? 'proportional' : 'discrete'"
        :data-ba-ruler-orient="orientation"
        :data-ba-ruler-thin="thin ? 'true' : 'false'"
        @pointerenter="onHostPointerEnter"
        @pointerleave="onHostPointerLeave"
        @focusin="onHostFocusIn"
        @focusout="onHostFocusOut"
    >
        <div ref="scrollRef" class="sbar-scroll" @scroll.passive="readPane">
            <div class="sbar-body" :class="{'is-fill': proportional || collapsedThin || discreteFill, 'is-compact': discreteCompact}">
                <!-- 外侧标签层（横排在轨道上方，纵排在轨道左侧）：每卷印一次卷名，与 StoryBeatNetRail 刻度层同高同位 -->
                <div v-if="!collapsedThin" class="sbar-labels">
                    <template v-if="!proportional">
                        <div
                            v-for="(g, gi) in nonEmptyGroups"
                            :key="g.volume?.id ?? `loose-${gi}`"
                            class="sbar-lbl-group"
                            :style="discreteFill ? {flexGrow: g.chapters.length, flexBasis: 0} : isVert ? {height: `${g.chapters.length * discreteCellPx}px`} : {width: `${g.chapters.length * discreteCellPx}px`}"
                        >
                            <button v-if="g.volume" type="button" class="sbar-vol-btn nb-ui-focus-ring-inset" :title="volumeName(g.volume)" :aria-label="bt('jumpTo', {volumeName: volumeName(g.volume)})" :data-sbar-volume="g.volume.id" @click="emit('jump-volume', g.volume.id)">
                                <span class="sbar-vol-lbl">{{ g.volume.label }}</span>
                            </button>
                        </div>
                    </template>
                    <template v-else>
                        <div v-for="band in volumeBands" :key="band.key" class="sbar-lbl-band" :style="{flexGrow: band.flex}">
                            <component
                                :is="band.volumeId === null ? 'span' : 'button'"
                                :type="band.volumeId === null ? undefined : 'button'"
                                class="sbar-vol-btn nb-ui-focus-ring-inset"
                                :title="[band.label, band.title].filter(Boolean).join(' ') || undefined"
                                :aria-label="band.volumeId === null ? undefined : bt('jumpTo2', {label: band.label, title: band.title}).trim()"
                                :data-sbar-volume="band.volumeId ?? undefined"
                                @click="band.volumeId !== null && emit('jump-volume', band.volumeId)"
                            >
                                <span v-if="band.frac >= 0.08" class="sbar-vol-lbl" :class="{'is-occluded': isBandLabelOccluded(band, 'label')}">{{ band.label }}</span>
                                <span v-if="!isVert && band.frac >= 0.11 && trackAxis >= 720" class="sbar-band-range" :class="{'is-occluded': isBandLabelOccluded(band, 'label') || isBandLabelOccluded(band, 'range')}">{{ band.range }}</span>
                            </component>
                        </div>
                        <span v-if="!isVert && viewportRangeLabel" class="sbar-here" :style="propHereStyle">{{ viewportRangeLabel }}</span>
                    </template>
                </div>

                <!-- 轨道层（高/宽 20px，细轨 8px；圆角与浅灰底色向 StoryBeatNetRail 看齐） -->
                <div
                    ref="trackRef"
                    class="sbar-track"
                    role="slider"
                    tabindex="0"
                    data-ba-ruler-track
                    :aria-label="bt('chapterRuler')"
                    :aria-orientation="orientation"
                    :aria-valuemin="1"
                    :aria-valuemax="chapters.length"
                    :aria-valuenow="viewportFirst + 1"
                    :aria-valuetext="currentAriaText"
                    @pointerdown="onPointerDown"
                    @pointermove="onPointerMove"
                    @pointerup="onPointerUp"
                    @pointercancel="onPointerUp"
                    @keydown="onKeyDown"
                >
                    <!-- 细轨收起态：极简轨道 + 选中标记点 + 视野条 -->
                    <template v-if="collapsedThin">
                        <span
                            v-for="pin in selectedPins"
                            :key="pin.id"
                            class="sbar-pin"
                            :style="isVert ? {top: `${pin.pct}%`} : {left: `${pin.pct}%`}"
                            :data-sbar-pin="pin.id"
                            aria-hidden="true"
                        />
                        <span class="sbar-viewport is-thin-vp" :style="frameStyle" data-sbar-viewport aria-hidden="true" />
                    </template>

                    <!-- 60 章以内：按卷分段、每章印号 -->
                    <template v-else-if="!proportional">
                        <div
                            v-for="(g, gi) in nonEmptyGroups"
                            :key="g.volume?.id ?? `loose-${gi}`"
                            class="sbar-vol-group"
                            :style="discreteFill ? {flexGrow: g.chapters.length, flexBasis: 0} : undefined"
                        >
                            <span
                                v-for="c in g.chapters"
                                :key="c.id"
                                class="sbar-ch"
                                :class="{
                                    'is-mark': selectedBeatChapters.has(c.id),
                                    'is-inview': (chapterIndexById.get(c.id) ?? -1) >= viewportFirst && (chapterIndexById.get(c.id) ?? -1) <= viewportLast,
                                }"
                                :style="discreteFill ? {flex: '1 1 0'} : isVert ? {height: `${discreteCellPx}px`} : {width: `${discreteCellPx}px`}"
                                :data-sbar-ch="c.id"
                                :data-sbar-mark="selectedBeatChapters.has(c.id) ? 'true' : undefined"
                            >
                                <span class="sbar-ch-n">{{ c.order }}</span>
                                <span v-if="selectedBeatChapters.has(c.id)" class="sbar-mark" aria-hidden="true" />
                            </span>
                        </div>
                        <span class="sbar-viewport" :style="frameStyle" data-sbar-viewport aria-hidden="true" />
                    </template>

                    <!-- 超过 60 章：按卷宽/高画比例尺 -->
                    <template v-else>
                        <div class="sbar-prop-bands">
                            <div v-for="band in volumeBands" :key="band.key" class="sbar-vol-band" :class="{'is-alt': band.alt}" :style="{flexGrow: band.flex}" />
                        </div>
                        <span
                            v-for="pin in selectedPins"
                            :key="pin.id"
                            class="sbar-pin"
                            :style="isVert ? {top: `${pin.pct}%`} : {left: `${pin.pct}%`}"
                            :data-sbar-pin="pin.id"
                            aria-hidden="true"
                        />
                        <span class="sbar-viewport is-prop" :style="frameStyle" data-sbar-viewport aria-hidden="true" />
                    </template>
                </div>
            </div>
        </div>

        <!-- 悬停气泡（横排向下弹、纵排向左弹，不贴边裁切） -->
        <Transition name="sbar-tip">
            <div
                v-if="hoverTip && expanded"
                class="sbar-tip nb-ui-popover-surface"
                :style="isVert ? {top: `${hoverTip.pos}px`} : {left: `${hoverTip.pos}px`}"
                data-sbar-tip
                role="status"
                aria-hidden="true"
            >
                <span class="sbar-tip-ch">{{ hoverTip.chapter.label }}</span>
                <span v-if="hoverTip.chapter.title" class="sbar-tip-title">{{ hoverTip.chapter.title }}</span>
                <span class="sbar-tip-count">{{ bt("tellings3", {count: hoverTip.count}) }}</span>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.sbar {
    position: absolute;
    z-index: 26;
    box-sizing: border-box;
    display: flex;
    background: var(--bg-panel);
    user-select: none;
    transition:
        height var(--motion-fast) var(--ease-layout),
        width var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

/* ---- 横排贴上边（与 StoryBeatNetRail 同高 46px、同底色） ---- */
.sbar.is-horizontal {
    left: 0;
    right: 0;
    top: 0;
    height: 46px;
    padding: 0 14px;
    border-bottom: var(--border-w) solid var(--divider);
    align-items: center;
}
.sbar.is-horizontal.is-thin {
    height: 12px;
    padding: 0 10px;
}
.sbar.is-horizontal.is-thin.is-expanded {
    z-index: 30;
    height: 46px;
    padding: 0 14px;
    box-shadow: 0 6px 16px -8px color-mix(in srgb, var(--shadow-color) 20%, transparent);
}

/* ---- 纵排贴右边（与 StoryBeatNetRail 同宽 46px、同底色、同左边细线） ---- */
.sbar.is-vertical {
    top: 0;
    right: 0;
    bottom: 0;
    width: 46px;
    padding: 12px 0;
    border-left: var(--border-w) solid var(--divider);
    justify-content: center;
}
.sbar.is-vertical.is-thin {
    width: 12px;
    padding: 8px 0;
}
.sbar.is-vertical.is-thin.is-expanded {
    z-index: 30;
    width: 46px;
    padding: 12px 0;
    box-shadow: -6px 0 16px -8px color-mix(in srgb, var(--shadow-color) 20%, transparent);
}

/* ---- 内部滚区与双层骨架 ---- */
.sbar-scroll {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    width: 100%;
    height: 100%;
    scrollbar-width: none;
}
.sbar-scroll::-webkit-scrollbar {
    display: none;
}
.sbar.is-horizontal .sbar-scroll {
    overflow-x: auto;
    overflow-y: hidden;
    display: flex;
    align-items: center;
}
.sbar.is-vertical .sbar-scroll {
    overflow-x: hidden;
    overflow-y: auto;
    display: flex;
    justify-content: center;
}

.sbar-body {
    display: flex;
    flex: 0 0 auto;
    min-width: 0;
    min-height: 0;
}
.sbar.is-horizontal .sbar-body {
    flex-direction: column;
    justify-content: center;
    min-width: 100%;
    width: max-content;
    padding: 1px 0 3px;
}
.sbar.is-horizontal .sbar-body.is-fill {
    width: 100%;
}
.sbar.is-horizontal .sbar-body.is-compact {
    min-width: 0;
    width: max-content;
}
.sbar.is-horizontal.is-thin:not(.is-expanded) .sbar-body {
    padding: 0;
}

.sbar.is-vertical .sbar-body {
    flex-direction: row;
    justify-content: center;
    min-height: 100%;
    height: max-content;
    padding: 0 3px 0 1px;
}
.sbar.is-vertical .sbar-body.is-fill {
    height: 100%;
}
.sbar.is-vertical .sbar-body.is-compact {
    min-height: 0;
    height: max-content;
}
.sbar.is-vertical.is-thin:not(.is-expanded) .sbar-body {
    padding: 0;
}

/* ---- 外侧卷标层（18px，向 .bnrail-labels 看齐） ---- */
.sbar-labels {
    position: relative;
    display: flex;
    flex-shrink: 0;
}
.sbar.is-horizontal .sbar-labels {
    flex-direction: row;
    align-items: stretch;
    height: 20px;
    padding-bottom: 2px;
}
.sbar.is-vertical .sbar-labels {
    flex-direction: column;
    align-items: flex-end;
    width: 18px;
    padding-right: 3px;
}

.sbar-lbl-group,
.sbar-lbl-band {
    position: relative;
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 5px;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
}
.sbar-lbl-band {
    flex-basis: 0;
}
.sbar.is-horizontal .sbar-lbl-group,
.sbar.is-horizontal .sbar-lbl-band {
    padding-inline: 1px;
}
.sbar.is-horizontal .sbar-lbl-group + .sbar-lbl-group::before,
.sbar.is-horizontal .sbar-lbl-band + .sbar-lbl-band::before {
    content: "";
    position: absolute;
    left: 0;
    bottom: 0;
    width: 1px;
    height: 10px;
    background: color-mix(in srgb, var(--text-muted) 26%, transparent);
}

.sbar.is-vertical .sbar-lbl-group,
.sbar.is-vertical .sbar-lbl-band {
    flex-direction: column;
    align-items: center;
}
.sbar.is-vertical .sbar-lbl-group + .sbar-lbl-group::before,
.sbar.is-vertical .sbar-lbl-band + .sbar-lbl-band::before {
    content: "";
    position: absolute;
    top: 0;
    right: 0;
    height: 1px;
    width: 10px;
    background: color-mix(in srgb, var(--text-muted) 26%, transparent);
}

/* 卷名按钮铺满这一卷在轨道上的那一段：章少的卷也有点得到的宽度，指上去时淡底标出它管哪几章。 */
.sbar-vol-btn {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    align-items: center;
    gap: 5px;
    padding: 0 4px;
    border-radius: var(--radius-inline);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
button.sbar-vol-btn {
    cursor: pointer;
}
button.sbar-vol-btn:hover {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
}
button.sbar-vol-btn:hover .sbar-vol-lbl {
    color: var(--text-main);
}
.sbar.is-vertical .sbar-vol-btn {
    flex-direction: column;
    padding: 3px 0;
}
.sbar-vol-lbl {
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    line-height: 1.1;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.sbar-vol-lbl.is-occluded,
.sbar-band-range.is-occluded {
    opacity: 0;
}
.sbar.is-vertical .sbar-vol-lbl {
    writing-mode: vertical-rl;
    letter-spacing: 0.04em;
}
.sbar-band-range {
    flex-shrink: 0;
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
    color: color-mix(in srgb, var(--text-muted) 82%, transparent);
    white-space: nowrap;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

/* 比例尺视野正上方的当前章范围（实底 + 柔和遮边盖住底下刻度字，避免撞字，与 .bnrail-here 同款） */
.sbar-here {
    position: absolute;
    bottom: 2px;
    z-index: 3;
    padding: 0 7px;
    pointer-events: none;
    border-radius: var(--radius-inline);
    background: var(--bg-panel);
    box-shadow: 0 0 6px 4px var(--bg-panel);
    color: var(--accent-text);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    font-variant-numeric: tabular-nums;
    line-height: 1.3;
    white-space: nowrap;
    transform: translateX(-50%);
}

/* ---- 轨道（20px 圆角浅灰底，与 .bnrail-track 一致） ---- */
.sbar-track {
    position: relative;
    display: flex;
    flex-shrink: 0;
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--text-muted) 7%, transparent);
    cursor: pointer;
    outline: none;
}
.sbar.is-horizontal .sbar-track {
    flex-direction: row;
    align-items: stretch;
    height: 20px;
    min-width: 100%;
    width: max-content;
}
.sbar.is-horizontal .sbar-body.is-fill .sbar-track {
    width: 100%;
}
.sbar.is-horizontal .sbar-body.is-compact .sbar-track {
    min-width: 0;
    width: max-content;
}
.sbar.is-horizontal.is-thin:not(.is-expanded) .sbar-track {
    height: 8px;
}

.sbar.is-vertical .sbar-track {
    flex-direction: column;
    align-items: stretch;
    width: 20px;
    min-height: 100%;
    height: max-content;
}
.sbar.is-vertical .sbar-body.is-fill .sbar-track {
    height: 100%;
}
.sbar.is-vertical .sbar-body.is-compact .sbar-track {
    min-height: 0;
    height: max-content;
}
.sbar.is-vertical.is-thin:not(.is-expanded) .sbar-track {
    width: 8px;
}

.sbar.is-dragging .sbar-track {
    cursor: grabbing;
}
.sbar.is-kbd-focus .sbar-track:focus-visible,
.sbar.is-kbd-focus .sbar-track:focus {
    box-shadow:
        0 0 0 2px var(--accent-main),
        0 0 0 4px color-mix(in srgb, var(--accent-main) 24%, transparent);
}

/* ---- 离散章号格（<= 60 章） ---- */
.sbar-vol-group {
    position: relative;
    display: flex;
    flex: 0 0 auto;
    min-width: 0;
    min-height: 0;
    align-items: stretch;
}
.sbar.is-vertical .sbar-vol-group {
    flex-direction: column;
}
.sbar.is-horizontal .sbar-vol-group + .sbar-vol-group::before {
    content: "";
    position: absolute;
    left: 0;
    top: 3px;
    bottom: 3px;
    width: 1px;
    background: color-mix(in srgb, var(--text-muted) 24%, transparent);
    pointer-events: none;
}
.sbar.is-vertical .sbar-vol-group + .sbar-vol-group::before {
    content: "";
    position: absolute;
    top: 0;
    left: 3px;
    right: 3px;
    height: 1px;
    background: color-mix(in srgb, var(--text-muted) 24%, transparent);
    pointer-events: none;
}

.sbar-ch {
    position: relative;
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    transition: color var(--motion-fast) var(--ease-layout);
}
.sbar-ch.is-inview {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}
.sbar-ch.is-mark {
    color: var(--accent-text);
    font-weight: var(--weight-strong);
}
.sbar-ch-n {
    position: relative;
    z-index: 1;
    line-height: 1;
}
.sbar-mark {
    position: absolute;
    border-radius: var(--radius-pill);
    background: var(--accent-main);
    pointer-events: none;
}
.sbar.is-horizontal .sbar-mark {
    left: 50%;
    bottom: 1.5px;
    width: 10px;
    height: 2px;
    transform: translateX(-50%);
}
.sbar.is-vertical .sbar-mark {
    right: 1.5px;
    top: 50%;
    width: 2px;
    height: 10px;
    transform: translateY(-50%);
}

/* ---- 比例尺卷带（> 60 章） ---- */
.sbar-prop-bands {
    display: flex;
    width: 100%;
    height: 100%;
    border-radius: inherit;
    overflow: hidden;
}
.sbar.is-vertical .sbar-prop-bands {
    flex-direction: column;
}
.sbar-vol-band {
    flex-basis: 0;
    min-width: 0;
    min-height: 0;
}
.sbar.is-horizontal .sbar-vol-band + .sbar-vol-band {
    border-left: 1px solid color-mix(in srgb, var(--text-muted) 22%, transparent);
}
.sbar.is-vertical .sbar-vol-band + .sbar-vol-band {
    border-top: 1px solid color-mix(in srgb, var(--text-muted) 22%, transparent);
}
.sbar-vol-band.is-alt {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

/* ---- 比例尺与细轨上的选中拍标记 ---- */
.sbar-pin {
    position: absolute;
    border-radius: var(--radius-pill);
    background: var(--accent-main);
    pointer-events: none;
    z-index: 2;
}
.sbar.is-horizontal .sbar-pin {
    top: 2px;
    bottom: 2px;
    width: 2.5px;
    margin-left: -1.25px;
}
.sbar.is-horizontal.is-thin:not(.is-expanded) .sbar-pin {
    top: 1px;
    bottom: 1px;
    width: 2px;
    margin-left: -1px;
}
.sbar.is-vertical .sbar-pin {
    left: 2px;
    right: 2px;
    height: 2.5px;
    margin-top: -1.25px;
}
.sbar.is-vertical.is-thin:not(.is-expanded) .sbar-pin {
    left: 1px;
    right: 1px;
    height: 2px;
    margin-top: -1px;
}

/* ---- 视野框（与 .bnrail-win 同款：1.5px 强调边、10% 底、微探出轨道 2px） ---- */
.sbar-viewport {
    position: absolute;
    box-sizing: border-box;
    border: 1.5px solid var(--accent-main);
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--accent-main) 10%, transparent);
    pointer-events: none;
    z-index: 3;
    transition:
        transform var(--motion-fast) var(--ease-layout),
        width var(--motion-fast) var(--ease-layout),
        height var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}
.sbar.is-horizontal .sbar-viewport {
    top: -2px;
    bottom: -2px;
    left: 0;
}
.sbar.is-horizontal .sbar-viewport.is-thin-vp {
    top: -1px;
    bottom: -1px;
}
.sbar.is-vertical .sbar-viewport {
    left: -2px;
    right: -2px;
    top: 0;
}
.sbar.is-vertical .sbar-viewport.is-thin-vp {
    left: -1px;
    right: -1px;
}
.sbar.is-dragging .sbar-viewport {
    transition: none;
    background: color-mix(in srgb, var(--accent-main) 18%, transparent);
}

/* ---- 悬停气泡（横排向下、纵排向左） ---- */
.sbar-tip {
    position: absolute;
    z-index: 32;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 280px;
    padding: 5px 10px;
    border-radius: var(--radius-control);
    font-size: var(--text-xs);
    color: var(--text-main);
    white-space: nowrap;
    pointer-events: none;
}
.sbar.is-horizontal .sbar-tip {
    top: calc(100% + 6px);
    transform: translateX(-50%);
}
.sbar.is-vertical .sbar-tip {
    right: calc(100% + 6px);
    transform: translateY(-50%);
}
.sbar-tip-ch {
    flex-shrink: 0;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
}
.sbar-tip-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-family: var(--font-display);
}
.sbar-tip-count {
    flex-shrink: 0;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.sbar-tip-enter-active,
.sbar-tip-leave-active {
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}
.sbar.is-horizontal .sbar-tip-enter-from,
.sbar.is-horizontal .sbar-tip-leave-to {
    opacity: 0;
    transform: translateX(-50%) translateY(-4px);
}
.sbar.is-vertical .sbar-tip-enter-from,
.sbar.is-vertical .sbar-tip-leave-to {
    opacity: 0;
    transform: translateY(-50%) translateX(4px);
}

@media (prefers-reduced-motion: reduce) {
    .sbar,
    .sbar-viewport,
    .sbar-ch,
    .sbar-vol-btn,
    .sbar-tip-enter-active,
    .sbar-tip-leave-active {
        transition: none;
    }
}
</style>
