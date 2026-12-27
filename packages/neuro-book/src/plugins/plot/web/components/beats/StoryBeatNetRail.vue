<script setup lang="ts">
/**
 * 全书轨（w00039 t54 第 24 轮第七段）：因果网图贴画布边的一条（横排贴下沿、纵排贴右边），取代右下角的缩略条。
 * 画全书的疏密、时间刻度（没有时间的书写地标）、几类标记与视野框；点一处、拖视野框、点标记、悬停看那一段、键盘走。
 * 算在 `story-beat-rail.ts`，落点与导航历史在宿主：这里只把指针与按键换成轨上的位置交出去。写法见同名 `.md`。
 *
 * 重画的分工：宿主给的 `base`（跟排版）、`marks`（跟查询、检查、选中）、`window`（跟视野）是三个 prop；平移时只有 `window`
 * 变，这里按它只改视野框与框上的字，疏密与标记的路径是缓存的字符串，Vue 比过不动。
 */
import {computed, onBeforeUnmount, onMounted, ref, shallowRef} from "vue";

import {
    densityBins,
    downsampleMarks,
    labelLength,
    placeTicks,
    segmentAt,
    type PlacedTick,
    type RailBase,
    type RailMark,
    type RailMarkInput,
    type RailWindow,
} from "../../beats/story-beat-rail";
import {bt} from "../../beats/beat-text";

/** 宿主给的几类标记（每类每拍一个位置；不是降采样过的）。 */
export interface RailMarks {
    readonly hits: readonly RailMarkInput[];
    /** 查找结果里正走到的那一条。 */
    readonly current: RailMarkInput | null;
    readonly time: readonly RailMarkInput[];
    readonly unlinked: readonly RailMarkInput[];
    readonly dangling: readonly RailMarkInput[];
    readonly unplaced: readonly RailMarkInput[];
    /** 刚建、刚挪、刚改过的拍（第八段）：到下一次修改为止。 */
    readonly recent: readonly RailMarkInput[];
    /** 上下游、因果链亮着的那一组：从最前到最后。 */
    readonly lit: {readonly from: number; readonly to: number; readonly count: number} | null;
    readonly selected: RailMarkInput | null;
}

/** 悬停标记时提示卡里写的：一句话与一行小字。 */
export interface RailBeatInfo {
    readonly text: string;
    readonly meta: string;
}

/** 键盘走一步：一屏（方向键）、一成（Shift 加方向键）、到两头（Home、End）。从哪里算由宿主定（视野动画的终点）。 */
export type RailStep = {readonly kind: "page"; readonly dir: 1 | -1} | {readonly kind: "tenth"; readonly dir: 1 | -1} | {readonly kind: "home"} | {readonly kind: "end"};

const props = withDefaults(
    defineProps<{
        orientation: "horizontal" | "vertical";
        /** 窄画布：收成一条细轨，悬停、聚焦、拖着时展开（浮在内容上，松开就收回）。 */
        thin?: boolean;
        base: RailBase | null;
        marks: RailMarks;
        window: RailWindow | null;
        /** 悬停标记时提示卡写什么。 */
        describe: (beatId: string) => RailBeatInfo | null;
        /** 子世界线：轨上哪几段是从别的线继承来的（斜纹淡底，与标尺那一行一样）。 */
        inherited?: readonly {readonly from: number; readonly to: number; readonly label: string}[];
        /** Lab 场景：打开时指针停在轨上这一处（0 到 1），提示卡开着；细轨这时是展开的。 */
        initialHover?: number | null;
    }>(),
    {thin: false, inherited: () => [], initialHover: null},
);

const emit = defineEmits<{
    /** 点了轨上一处（`at` 是那一点，0 到 1）。 */
    (e: "jump", at: number): void;
    /** 开始拖视野框（宿主压一条导航历史）。 */
    (e: "dragstart"): void;
    /** 拖着走：视野中心到 `at`。 */
    (e: "drag", at: number): void;
    /** 松手：视野中心在 `at`，宿主按落点规则对准那里的内容。 */
    (e: "dragend", at: number): void;
    /** 点了一个标记：跳到那一拍并选中。 */
    (e: "mark", beatId: string): void;
    /** 键盘走一步（连按时宿主只压一条导航历史）。 */
    (e: "step", step: RailStep): void;
}>();

const H = computed(() => props.orientation === "horizontal");

// ---- 尺寸：轨的长度按真实盒子量（宽窄、侧栏开合都会变），降采样按它 ----
const trackRef = ref<HTMLElement | null>(null);
const length = ref(0);
let observer: ResizeObserver | null = null;
onMounted(() => {
    const el = trackRef.value;
    if (!el) return;
    const measure = () => {
        const next = Math.round(H.value ? el.clientWidth : el.clientHeight);
        if (next > 0) length.value = next;
    };
    measure();
    observer = new ResizeObserver(measure);
    observer.observe(el);
    if (props.initialHover !== null) {
        hovering.value = true;
        // 展开的尺寸要等下一帧量到
        requestAnimationFrame(() => requestAnimationFrame(() => showTipAt(props.initialHover!, lanes.value.size)));
    }
});
onBeforeUnmount(() => observer?.disconnect());

/** 展开：窄画布里悬停、聚焦、拖着的时候（宽画布总是展开的）。 */
const hovering = ref(false);
const focused = ref(false);
const dragging = ref(false);
const expanded = computed(() => !props.thin || hovering.value || focused.value || dragging.value);

/**
 * 轨里的几道（横轴上从靠内容的一侧量起，像素）：问题与没先后的小记号一道、命中的刻度一道、疏密从靠边的一侧长出来。
 * 收成细轨时只剩命中与问题两道细刻度。
 */
const lanes = computed(() =>
    expanded.value
        ? {size: 20, mark: [1, 7] as const, hit: [8, 20] as const, cur: [6, 20] as const, density: 13}
        : {size: 8, mark: [0, 3] as const, hit: [3, 8] as const, cur: [2, 8] as const, density: 0},
);

/** 轨上的坐标换成 SVG 的 x、y：横排时沿着轨是 x；纵排时沿着轨是 y，横轴从左（靠内容）到右（靠边）。 */
function pt(along: number, across: number): string {
    return H.value ? `${along.toFixed(1)} ${across.toFixed(1)}` : `${across.toFixed(1)} ${along.toFixed(1)}`;
}
function rectPath(a0: number, a1: number, c0: number, c1: number): string {
    return `M${pt(a0, c0)}L${pt(a1, c0)}L${pt(a1, c1)}L${pt(a0, c1)}Z`;
}

const densityPath = computed(() => {
    const base = props.base;
    const len = length.value;
    const L = lanes.value;
    if (!base || len <= 0 || L.density <= 0) return "";
    // 一条起伏的轮廓（从靠边的一侧长出来），不是一格一根柱子
    const bin = 2;
    const bins = densityBins(base.placedAt, len, bin);
    let d = `M${pt(0, L.size)}`;
    for (let i = 0; i < bins.length; i += 1) d += `L${pt(i * bin + bin / 2, L.size - bins[i]! * L.density)}`;
    return `${d}L${pt(len, L.size)}Z`;
});

/** 降采样以后的几类标记（一像素一个；收成细轨时两像素一个）。 */
const sampled = computed(() => {
    const len = length.value;
    const step = expanded.value ? 1 : 2;
    const m = props.marks;
    const ds = (list: readonly RailMarkInput[]) => (len > 0 ? downsampleMarks(list, len, step) : []);
    return {hits: ds(m.hits), time: ds(m.time), unlinked: ds(m.unlinked), dangling: ds(m.dangling), unplaced: ds(m.unplaced), recent: ds(m.recent)};
});

/**
 * 刚改过的拍：从靠内容那一边朝轨里指的小三角，正文色（不是警示色、强调色：那两种各有所指），细轨时是一道短刻度。
 * 改完一处，往全书轨上看得出刚才改在哪（挪了先后时是挪到的地方）。
 */
const recentPath = computed(() => {
    const list = sampled.value.recent;
    if (list.length === 0) return "";
    if (!expanded.value) return list.map((m) => rectPath(m.px - 1, m.px + 1, 0, 4)).join("");
    return list.map((m) => `M${pt(m.px - 4, 0)}L${pt(m.px + 4, 0)}L${pt(m.px, 6)}Z`).join("");
});

const hitPath = computed(() => {
    const [c0, c1] = lanes.value.hit;
    return sampled.value.hits.map((m) => rectPath(m.px - 0.75, m.px + 0.75, c0, c1)).join("");
});
const currentPath = computed(() => {
    const cur = props.marks.current;
    if (!cur || length.value <= 0) return "";
    const px = cur.at * length.value;
    const [c0, c1] = lanes.value.cur;
    return rectPath(px - 1.5, px + 1.5, c0, c1);
});
/**
 * 问题按类型分形状（颜色都是警示色，一种颜色只表示一件事）：时间打架是菱形，孤立的拍是空心圆，写了没下文是朝先后方向的三角。
 * 收成细轨时只画一道短刻度。
 */
const problemPaths = computed(() => {
    const L = lanes.value;
    const [c0, c1] = L.mark;
    const mid = (c0 + c1) / 2;
    const r = (c1 - c0) / 2;
    if (!expanded.value) {
        const all = [...sampled.value.time, ...sampled.value.unlinked, ...sampled.value.dangling];
        return {time: all.map((m) => rectPath(m.px - 1, m.px + 1, c0, c1)).join(""), unlinked: "", dangling: ""};
    }
    const diamond = (m: RailMark) => `M${pt(m.px, mid - r)}L${pt(m.px + r, mid)}L${pt(m.px, mid + r)}L${pt(m.px - r, mid)}Z`;
    // 空心圆：两段圆弧拼一圈，描边画
    const ring = (m: RailMark) => {
        const rr = r - 0.8;
        return H.value ? `M${m.px - rr} ${mid}a${rr} ${rr} 0 1 0 ${rr * 2} 0a${rr} ${rr} 0 1 0 ${-rr * 2} 0` : `M${mid} ${m.px - rr}a${rr} ${rr} 0 1 0 0 ${rr * 2}a${rr} ${rr} 0 1 0 0 ${-rr * 2}`;
    };
    const tri = (m: RailMark) => `M${pt(m.px - r * 0.8, mid - r)}L${pt(m.px + r, mid)}L${pt(m.px - r * 0.8, mid + r)}Z`;
    return {time: sampled.value.time.map(diamond).join(""), unlinked: sampled.value.unlinked.map(ring).join(""), dangling: sampled.value.dangling.map(tri).join("")};
});
/** 没先后的拍：虚线小方块（和图上没先后的拍卡同一个意思）。 */
const unplacedPath = computed(() => {
    const [c0, c1] = lanes.value.mark;
    const s = (c1 - c0) / 2 - 0.5;
    const mid = (c0 + c1) / 2;
    return sampled.value.unplaced.map((m) => rectPath(m.px - s, m.px + s, mid - s, mid + s)).join("");
});
const litPath = computed(() => {
    const lit = props.marks.lit;
    if (!lit || length.value <= 0) return "";
    const a = lit.from * length.value;
    const b = Math.max(a + 2, lit.to * length.value);
    return rectPath(a - 1, b + 1, 0, lanes.value.size);
});
const selectedAt = computed(() => (props.marks.selected && length.value > 0 ? props.marks.selected.at * length.value : null));

// ---- 视野框与刻度 ----
const FONT = 10;
const windowBox = computed(() => {
    const w = props.window;
    if (!w || length.value <= 0) return null;
    const len = length.value;
    let a = w.from * len;
    let b = w.to * len;
    // 拿得住：框至少 8 像素
    if (b - a < 8) {
        const c = (a + b) / 2;
        a = c - 4;
        b = c + 4;
    }
    const labelW = labelLength(w.label, FONT + 1);
    const center = (a + b) / 2;
    const labelAt = Math.max(0, Math.min(len - labelW, center - labelW / 2));
    return {a, b, labelAt, labelW};
});
/** 刻度只跟排版与轨长排一次；视野框的字挪到哪，压着的那几个刻度藏起来（不重排，平移时刻度不跳）。 */
const placedTicks = computed(() => {
    const base = props.base;
    const len = length.value;
    if (!base || len <= 0) return [];
    return placeTicks(base.ticks, len, FONT, 10);
});
// 平移时每帧都算：藏起来的几个没变时给回上一次的数组，刻度那一行不重画
let lastTicks: readonly PlacedTick[] = [];
const ticks = computed(() => {
    if (!expanded.value) return [];
    const box = windowBox.value;
    const all = placedTicks.value;
    let next: readonly PlacedTick[] = all;
    if (box && props.window?.label) {
        const a = box.labelAt - 6;
        const b = box.labelAt + box.labelW + 6;
        next = all.filter((t) => t.px + labelLength(t.label, FONT) + (t.opening ? FONT : 0) < a || t.px > b);
    }
    if (next.length === lastTicks.length && next.every((t, i) => t === lastTicks[i])) return lastTicks;
    lastTicks = next;
    return next;
});

/**
 * 纵排时刻度字竖着写：两位以内的数字横着并进一格（“第 41 天”里的 41）；三位以上的数字整串侧过来（“第 287 天”里的 287，不再
 * 一个字一个字地立着排，第七段走查看到读着费劲），与直排排版的习惯一致；其余的字一个个立着。
 */
function verticalRuns(label: string): {text: string; run: "tcy" | "side" | "upright"}[] {
    const out: {text: string; run: "tcy" | "side" | "upright"}[] = [];
    for (const part of label.replace(/ /gu, "").split(/([\d.]+)/u)) {
        if (!part) continue;
        const digits = /^[\d.]+$/u.test(part);
        out.push({text: part, run: !digits ? "upright" : part.length <= 2 ? "tcy" : "side"});
    }
    return out;
}

// ---- 指针：点一处、拖视野框、点标记、悬停 ----
function atOf(ev: PointerEvent): number {
    const el = trackRef.value;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    const raw = H.value ? (ev.clientX - r.left) / r.width : (ev.clientY - r.top) / r.height;
    return Math.max(0, Math.min(1, raw));
}
/** 指针在轨的横轴上的哪里（0 是靠内容的一侧）：分得出点的是标记那一道还是别处。 */
function acrossOf(ev: PointerEvent): number {
    const el = trackRef.value;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return H.value ? ev.clientY - r.top : ev.clientX - r.left;
}

/**
 * 指针附近（4 像素以内）的标记。按指针在哪一道分：靠内容那一道是问题与没先后，下面是命中与正走到的那条（命中的刻度画在那里）；
 * 收成细轨时两道挤在一起，都算。点在疏密上、旁边没有命中时不算点了标记（点一处是跳过去）。
 */
function markNear(px: number, across: number): {kind: MarkKind; beatId: string; count: number} | null {
    // 刻度那一行与轨外的留白里不算点了标记
    if (expanded.value && (across < -2 || across > lanes.value.size + 2)) return null;
    const s = sampled.value;
    const upper = !expanded.value || across <= lanes.value.mark[1] + 1;
    const lower = !expanded.value || across > lanes.value.mark[1] + 1;
    const cur = props.marks.current;
    if (lower && cur && Math.abs(cur.at * length.value - px) <= 4) return {kind: "current", beatId: cur.beatId, count: 1};
    const lists: [MarkKind, readonly RailMark[]][] = [
        ...(upper ? ([["recent", s.recent], ["time", s.time], ["unlinked", s.unlinked], ["dangling", s.dangling], ["unplaced", s.unplaced]] as [MarkKind, readonly RailMark[]][]) : []),
        ...(lower ? ([["hit", s.hits]] as [MarkKind, readonly RailMark[]][]) : []),
    ];
    let best: {kind: MarkKind; beatId: string; count: number; d: number} | null = null;
    for (const [kind, list] of lists) {
        for (const m of list) {
            const d = Math.abs(m.px - px);
            if (d <= 4 && (!best || d < best.d - 0.5)) best = {kind, beatId: m.beatId, count: m.count, d};
        }
        if (best) break;
    }
    return best ? {kind: best.kind, beatId: best.beatId, count: best.count} : null;
}

type MarkKind = "current" | "time" | "unlinked" | "dangling" | "hit" | "unplaced" | "recent";
const MARK_LABEL: Readonly<Record<MarkKind, string>> = {get current() { return bt("currentOne"); }, get time() { return bt("timeConflict"); }, get unlinked() { return bt("isolatedBeat"); }, get dangling() { return bt("writtenNothingFollows"); }, get hit() { return bt("searchMatch"); }, get unplaced() { return bt("noOrder"); }, get recent() { return bt("justChanged"); }};

let drag: {id: number; offset: number; moved: boolean; started: boolean} | null = null;
function onPointerDown(ev: PointerEvent) {
    if (ev.button !== 0 || !props.base) return;
    const at = atOf(ev);
    const px = at * length.value;
    ev.preventDefault();
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    // 点中一个标记：跳到那一拍（视野框里的命中刻度不算，按在框上是拖）
    const near = markNear(px, acrossOf(ev));
    const w = props.window;
    const box = windowBox.value;
    if (near && !(box && px >= box.a && px <= box.b && near.kind === "hit")) {
        emit("mark", near.beatId);
        drag = null;
        return;
    }
    tip.value = null;
    dragging.value = true;
    if (w && box && px >= box.a - 6 && px <= box.b + 6) {
        // 按在视野框上：拖着走，框与指针的相对位置不变
        drag = {id: ev.pointerId, offset: at - (w.from + w.to) / 2, moved: false, started: false};
        return;
    }
    drag = {id: ev.pointerId, offset: 0, moved: false, started: true};
    emit("jump", at);
}
function onPointerMove(ev: PointerEvent) {
    if (drag && ev.pointerId === drag.id) {
        if (!drag.started) {
            drag.started = true;
            emit("dragstart");
        }
        drag.moved = true;
        emit("drag", Math.max(0, Math.min(1, atOf(ev) - drag.offset)));
        return;
    }
    updateTip(ev);
}
function onPointerUp(ev: PointerEvent) {
    if (!drag || ev.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    dragging.value = false;
    if (d.moved) emit("dragend", Math.max(0, Math.min(1, atOf(ev) - d.offset)));
}

// ---- 悬停的提示卡：马上出，不等原生提示 ----
interface Tip {
    readonly px: number;
    readonly title: string;
    readonly lines: readonly string[];
    readonly warn: string;
    readonly kind: "segment" | MarkKind;
}
const tip = shallowRef<Tip | null>(null);
function updateTip(ev: PointerEvent) {
    showTipAt(atOf(ev), acrossOf(ev));
}
/** 指针在轨上 `at`（横轴上 `across`）时的提示卡：靠近标记写那一拍，否则写那一段。 */
function showTipAt(at: number, across: number) {
    const base = props.base;
    if (!base || length.value <= 0) return;
    const px = at * length.value;
    const near = markNear(px, across);
    if (near) {
        const info = props.describe(near.beatId);
        tip.value = {px, kind: near.kind, title: MARK_LABEL[near.kind] + (near.count > 1 ? bt("beatsHere", {count: near.count}) : ""), lines: info ? [info.text, info.meta].filter(Boolean) : [], warn: ""};
        return;
    }
    const seg = segmentAt(base.segments, at);
    if (!seg) {
        tip.value = null;
        return;
    }
    const names = seg.scenes.slice(0, 3).join(bt("text3")) + (seg.scenes.length > 3 ? bt("andOthers") : "");
    const problems = Object.entries(seg.problems)
        .filter(([, n]) => n && n > 0)
        .map(([p, n]) => `${MARK_LABEL[p as MarkKind]} ${n}`)
        .join(" · ");
    const world = props.inherited.find((w) => at >= w.from && at <= w.to);
    tip.value = {px, kind: "segment", title: seg.title, lines: [[seg.sceneCount > 0 ? bt("scenes", {count: seg.sceneCount}) : "", bt("beats", {count: seg.beats}), world?.label ?? ""].filter(Boolean).join(" · "), names], warn: problems};
}
function onPointerLeave() {
    hovering.value = false;
    if (!drag) tip.value = null;
}
/** 提示卡贴着指针，沿着轨不出轨的两头。 */
const tipStyle = computed(() => {
    const t = tip.value;
    if (!t) return {};
    const W = 236;
    const at = Math.max(0, Math.min(length.value - (H.value ? W : 0), t.px - (H.value ? W / 2 : 0)));
    return H.value ? {left: `${at}px`} : {top: `${Math.max(0, Math.min(length.value - 40, t.px - 20))}px`};
});

// ---- 键盘：方向键一屏，Shift 加方向键一成，Home、End 到两头；带别的修饰键的不管（Alt+← 是返回） ----
function onKeydown(ev: KeyboardEvent) {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const back = ev.key === "ArrowLeft" || ev.key === "ArrowUp" || ev.key === "PageUp";
    const fwd = ev.key === "ArrowRight" || ev.key === "ArrowDown" || ev.key === "PageDown";
    let step: RailStep | null = null;
    if (back || fwd) step = ev.shiftKey ? {kind: "tenth", dir: fwd ? 1 : -1} : {kind: "page", dir: fwd ? 1 : -1};
    else if (ev.key === "Home") step = {kind: "home"};
    else if (ev.key === "End") step = {kind: "end"};
    if (!step) return;
    ev.preventDefault();
    emit("step", step);
}

const valueNow = computed(() => (props.window ? Math.round(((props.window.from + props.window.to) / 2) * 100) : 0));
</script>

<template>
    <div
        class="bnrail"
        :class="[H ? 'is-h' : 'is-v', {'is-thin': thin, 'is-expanded': expanded, 'is-dragging': dragging}]"
        data-bn-control
        data-bn-rail
        :data-rail-expanded="expanded ? 'true' : undefined"
        @pointerenter="hovering = true"
        @pointerleave="onPointerLeave"
        @focusin="focused = true"
        @focusout="focused = false"
    >
        <!-- 指针接在整块上（刻度那一行也能点）：细轨展开时轨会挪到别处，第一下点在留白里也照样算 -->
        <div class="bnrail-body" @pointerdown="onPointerDown" @pointermove="onPointerMove" @pointerup="onPointerUp" @pointercancel="onPointerUp">
            <!-- 刻度：时间段开头或地标；视野框的字（当前时间段）压在它们上面，挡住的不写 -->
            <div class="bnrail-labels" aria-hidden="true">
                <span
                    v-for="t in ticks"
                    :key="t.key"
                    class="bnrail-tick"
                    :class="{'is-opening': t.opening}"
                    :style="H ? {left: `${t.px}px`} : {top: `${t.px}px`}"
                    :data-rail-tick="t.label"
                >
                    <span v-if="t.opening" class="i-lucide-flag bnrail-flag" />
                    <template v-if="H">{{ t.label }}</template>
                    <template v-else><span v-for="(r, i) in verticalRuns(t.label)" :key="i" :class="`bnrail-run is-${r.run}`">{{ r.text }}</span></template>
                </span>
                <span
                    v-if="windowBox && window?.label"
                    class="bnrail-wlabel"
                    :style="H ? {left: `${windowBox.labelAt}px`} : {top: `${windowBox.labelAt}px`}"
                    data-rail-window-label
                >
                    <template v-if="H">{{ window.label }}</template>
                    <template v-else><span v-for="(r, i) in verticalRuns(window.label)" :key="i" :class="`bnrail-run is-${r.run}`">{{ r.text }}</span></template>
                </span>
            </div>

            <!-- 轨：疏密、标记、视野框。整条是一个滑块（role=slider），点、拖、方向键 -->
            <div
                ref="trackRef"
                class="bnrail-track"
                role="slider"
                tabindex="0"
                :aria-label="bt('bookTrack')"
                :aria-orientation="orientation"
                :aria-valuenow="valueNow"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-valuetext="window?.label || `${valueNow}%`"
                data-bn-control
                data-bn-region="map"
                data-bn-rail-track
                @keydown="onKeydown"
            >
                <span
                    v-for="(w, i) in inherited"
                    :key="i"
                    class="bnrail-inherited"
                    :style="H ? {left: `${w.from * 100}%`, width: `${(w.to - w.from) * 100}%`} : {top: `${w.from * 100}%`, height: `${(w.to - w.from) * 100}%`}"
                    :data-rail-inherited="w.label"
                />
                <svg v-if="length > 0" class="bnrail-svg" :width="H ? length : lanes.size" :height="H ? lanes.size : length" aria-hidden="true">
                    <path v-if="litPath" :d="litPath" class="bnrail-lit" data-rail-lit />
                    <path v-if="densityPath" :d="densityPath" class="bnrail-density" />
                    <path v-if="hitPath" :d="hitPath" class="bnrail-hit" :data-rail-hits="sampled.hits.length" />
                    <path v-if="currentPath" :d="currentPath" class="bnrail-current" data-rail-current />
                    <path v-if="unplacedPath" :d="unplacedPath" class="bnrail-unplaced" :data-rail-unplaced="sampled.unplaced.length" />
                    <path v-if="problemPaths.time" :d="problemPaths.time" class="bnrail-problem" :data-rail-time="sampled.time.length" />
                    <path v-if="problemPaths.unlinked" :d="problemPaths.unlinked" class="bnrail-problem is-ring" :data-rail-unlinked="sampled.unlinked.length" />
                    <path v-if="problemPaths.dangling" :d="problemPaths.dangling" class="bnrail-problem" :data-rail-dangling="sampled.dangling.length" />
                    <path v-if="recentPath" :d="recentPath" class="bnrail-recent" :data-rail-recent="sampled.recent.length" />
                </svg>
                <span
                    v-if="windowBox"
                    class="bnrail-window"
                    :style="H ? {left: `${windowBox.a}px`, width: `${windowBox.b - windowBox.a}px`} : {top: `${windowBox.a}px`, height: `${windowBox.b - windowBox.a}px`}"
                    data-rail-window
                    :data-rail-from="window?.from.toFixed(4)"
                    :data-rail-to="window?.to.toFixed(4)"
                />
                <span v-if="selectedAt !== null" class="bnrail-sel" :style="H ? {left: `${selectedAt}px`} : {top: `${selectedAt}px`}" data-rail-selected />
            </div>
        </div>

        <!-- 缩放：横排在轨的右端，纵排在下端 -->
        <div v-if="$slots.tools" class="bnrail-tools">
            <slot name="tools" />
        </div>

        <Transition name="bnrail-tip">
            <div v-if="tip" class="bnrail-tipcard" :class="`is-${tip.kind}`" :style="tipStyle" role="tooltip" data-rail-tip :data-rail-tip-kind="tip.kind">
                <span class="bnrail-tip-title">{{ tip.title }}</span>
                <span v-for="(l, i) in tip.lines" :key="i" class="bnrail-tip-line" :class="{'is-text': i === 0 && tip.kind !== 'segment', 'is-names': i === 1 && tip.kind === 'segment'}">{{ l }}</span>
                <span v-if="tip.warn" class="bnrail-tip-warn"><span class="i-lucide-triangle-alert bnrail-tip-ico" aria-hidden="true" />{{ tip.warn }}</span>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.bnrail {
    /* 缩放在轨的末端，正是窗口右下角：场景里收着的写作搭子占着那里时让开它（`--workbench-corner-reserve`，IDE 模式里没有）。 */
    --bnrail-tail: max(6px, var(--workbench-corner-reserve, 0px));
    position: absolute;
    z-index: 5;
    display: flex;
    box-sizing: border-box;
    background: var(--bg-panel);
    color: var(--text-secondary);
    cursor: default;
    transition:
        height var(--motion-fast) var(--ease-layout),
        width var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

/* 横排：贴下沿一条；字一行在上，轨在下，缩放在右端 */
.bnrail.is-h {
    flex-direction: row;
    align-items: stretch;
    height: 46px;
    padding: 0 var(--bnrail-tail) 0 14px;
    border-top: var(--border-w) solid var(--divider);
}

/* 纵排：贴右边一条；字一栏在左（竖着写），轨在右，缩放在下端 */
.bnrail.is-v {
    flex-direction: column;
    width: 46px;
    padding: 12px 0 var(--bnrail-tail);
    border-left: var(--border-w) solid var(--divider);
}

/* 窄画布：细轨；悬停、聚焦、拖着时展开，浮在内容上（这时才有影子）。沿着轨的两头留白与展开时一样：展开前后轨一样长，标记不挪 */
.bnrail.is-thin.is-h {
    height: 12px;
}

.bnrail.is-thin.is-v {
    width: 12px;
}

.bnrail.is-thin.is-expanded.is-h {
    height: 46px;
    padding: 0 var(--bnrail-tail) 0 14px;
    box-shadow: 0 -6px 16px -8px color-mix(in srgb, var(--shadow-color) 30%, transparent);
}

.bnrail.is-thin.is-expanded.is-v {
    width: 46px;
    padding: 12px 0 var(--bnrail-tail);
    box-shadow: -6px 0 16px -8px color-mix(in srgb, var(--shadow-color) 30%, transparent);
}

.bnrail-body {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    cursor: pointer;
    touch-action: none;
}

.bnrail.is-h .bnrail-body {
    flex-direction: column;
    justify-content: flex-end;
    padding-bottom: 5px;
}

.bnrail.is-v .bnrail-body {
    flex-direction: row;
    justify-content: flex-end;
    padding-right: 5px;
}

.bnrail.is-thin:not(.is-expanded) .bnrail-body {
    padding: 2px 0;
}

.bnrail.is-thin.is-v:not(.is-expanded) .bnrail-body {
    padding: 0 2px;
}

/* ---- 刻度与视野框的字 ---- */
.bnrail-labels {
    position: relative;
    flex: none;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.bnrail.is-h .bnrail-labels {
    height: 16px;
    margin-bottom: 3px;
}

.bnrail.is-v .bnrail-labels {
    width: 16px;
    margin-right: 3px;
}

.bnrail:not(.is-expanded) .bnrail-labels {
    display: none;
}

.bnrail-tick,
.bnrail-wlabel {
    position: absolute;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    white-space: nowrap;
    font-size: var(--text-2xs);
    line-height: 16px;
    font-variant-numeric: tabular-nums;
}

.bnrail-tick {
    color: var(--text-muted);
}

/* 刻度：字左边一道细线，指着那一段的开头 */
.bnrail.is-h .bnrail-tick {
    top: 0;
    padding-left: 5px;
    border-left: 1px solid color-mix(in srgb, var(--text-muted) 45%, transparent);
}

.bnrail.is-v .bnrail-tick,
.bnrail.is-v .bnrail-wlabel {
    left: 0;
    writing-mode: vertical-rl;
    text-orientation: upright;
    line-height: 16px;
    letter-spacing: -1px;
}

.bnrail.is-v .bnrail-tick {
    padding-top: 5px;
    border-top: 1px solid color-mix(in srgb, var(--text-muted) 45%, transparent);
}

/* 竖着写时两位以内的数字横着并进一格，三位以上的整串侧过来 */
.bnrail-run.is-tcy {
    text-combine-upright: all;
}

.bnrail-run.is-side {
    text-orientation: sideways;
    letter-spacing: 0;
}

.bnrail-flag {
    width: 9px;
    height: 9px;
    flex: none;
}

/* 视野框的字：强调色、加一档，底色盖住它后面的刻度 */
.bnrail-wlabel {
    top: 0;
    padding: 0 4px;
    border-radius: 3px;
    background: var(--bg-panel);
    color: var(--accent-text);
    font-weight: var(--weight-medium);
    font-size: var(--text-xs);
}

.bnrail.is-v .bnrail-wlabel {
    padding: 4px 0;
}

/* ---- 轨 ---- */
.bnrail-track {
    position: relative;
    flex: none;
    border-radius: 3px;
    background: color-mix(in srgb, var(--text-muted) 7%, transparent);
    cursor: pointer;
    touch-action: none;
    outline: none;
}

.bnrail.is-h .bnrail-track {
    height: 20px;
}

.bnrail.is-v .bnrail-track {
    width: 20px;
    flex: 1 1 auto;
}

.bnrail.is-h .bnrail-body .bnrail-track {
    width: 100%;
}

.bnrail.is-v .bnrail-body {
    align-items: stretch;
}

.bnrail.is-thin:not(.is-expanded).is-h .bnrail-track {
    height: 8px;
}

.bnrail.is-thin:not(.is-expanded).is-v .bnrail-track {
    width: 8px;
}

/* 焦点环画在里面：轨贴着画布边，往外扩的光晕会被画布裁掉 */
.bnrail-track:focus-visible {
    box-shadow: inset 0 0 0 2px var(--focus-outline);
}

/* 继承来的那几段：斜纹淡底（与标尺上子世界线那一行一样），靠这条线自己的一头一道虚线 */
.bnrail-inherited {
    position: absolute;
    box-sizing: border-box;
    pointer-events: none;
    background: repeating-linear-gradient(135deg, color-mix(in srgb, var(--text-muted) 18%, transparent) 0 1px, transparent 1px 5px);
}

.bnrail.is-h .bnrail-inherited {
    top: 0;
    bottom: 0;
    border-right: 1px dashed color-mix(in srgb, var(--text-muted) 60%, transparent);
}

.bnrail.is-v .bnrail-inherited {
    left: 0;
    right: 0;
    border-bottom: 1px dashed color-mix(in srgb, var(--text-muted) 60%, transparent);
}

.bnrail-svg {
    position: absolute;
    left: 0;
    top: 0;
    overflow: visible;
    pointer-events: none;
}

.bnrail-density {
    fill: color-mix(in srgb, var(--text-muted) 24%, transparent);
    stroke: color-mix(in srgb, var(--text-muted) 45%, transparent);
    stroke-width: 0.8;
    stroke-linejoin: round;
}

.bnrail-lit {
    fill: color-mix(in srgb, var(--accent-main) 16%, transparent);
}

.bnrail-hit {
    fill: color-mix(in srgb, var(--accent-main) 72%, transparent);
}

.bnrail-current {
    fill: var(--accent-text);
}

.bnrail-recent {
    fill: var(--text-main);
}

.bnrail-problem {
    fill: var(--status-warning);
}

.bnrail-problem.is-ring {
    fill: none;
    stroke: var(--status-warning);
    stroke-width: 1.4;
}

.bnrail-unplaced {
    fill: none;
    stroke: var(--text-secondary);
    stroke-width: 1;
    stroke-dasharray: 2 1.2;
}

/* 视野框：强调色的框，淡强调底；拿得住（至少 8 像素） */
.bnrail-window {
    position: absolute;
    box-sizing: border-box;
    border: 1.5px solid var(--accent-main);
    border-radius: 3px;
    background: color-mix(in srgb, var(--accent-main) 10%, transparent);
    pointer-events: none;
}

.bnrail.is-h .bnrail-window {
    top: -2px;
    bottom: -2px;
}

.bnrail.is-v .bnrail-window {
    left: -2px;
    right: -2px;
}

.bnrail.is-dragging .bnrail-window {
    background: color-mix(in srgb, var(--accent-main) 18%, transparent);
}

/* 选中的那一拍：一道强调色的竖线，靠内容那头一个小圆点（和命中的刻度分得开）；都在轨里，不伸进刻度字那一行（会压住视野框上的字） */
.bnrail-sel {
    position: absolute;
    background: var(--accent-main);
    pointer-events: none;
}

.bnrail.is-h .bnrail-sel {
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
}

.bnrail.is-v .bnrail-sel {
    left: 0;
    right: 0;
    height: 2px;
    margin-top: -1px;
}

.bnrail-sel::before {
    content: "";
    position: absolute;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent-main);
}

.bnrail.is-h .bnrail-sel::before {
    left: -2px;
    top: 0;
}

.bnrail.is-v .bnrail-sel::before {
    top: -2px;
    left: 0;
}

/* ---- 缩放 ---- */
.bnrail-tools {
    display: flex;
    flex: none;
    align-items: center;
    gap: 2px;
}

.bnrail.is-h .bnrail-tools {
    margin-left: 10px;
    padding-left: 6px;
    border-left: var(--border-w) solid var(--divider);
}

.bnrail.is-v .bnrail-tools {
    flex-direction: column-reverse;
    margin-top: 10px;
    padding-top: 6px;
    border-top: var(--border-w) solid var(--divider);
}

.bnrail:not(.is-expanded) .bnrail-tools {
    display: none;
}

/* ---- 悬停的提示卡（马上出；不接指针，不挡轨） ---- */
.bnrail-tipcard {
    position: absolute;
    z-index: 6;
    display: flex;
    flex-direction: column;
    gap: 1px;
    box-sizing: border-box;
    width: 236px;
    padding: 7px 10px 8px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    box-shadow: var(--elevation-popover);
    pointer-events: none;
    font-size: var(--text-xs);
    line-height: 17px;
    color: var(--text-secondary);
}

.bnrail.is-h .bnrail-tipcard {
    bottom: calc(100% + 6px);
}

.bnrail.is-v .bnrail-tipcard {
    right: calc(100% + 6px);
}

.bnrail-tip-title {
    color: var(--text-main);
    font-weight: var(--weight-medium);
    font-variant-numeric: tabular-nums;
}

.bnrail-tip-line {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 场名那一行最多两行（前三场写全） */
.bnrail-tip-line.is-names {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    white-space: normal;
    /* 只在顿号与空格处换行，一个场名不拆到两行 */
    word-break: keep-all;
    text-wrap: pretty;
}

.bnrail-tip-line.is-text {
    font-family: var(--font-display);
    color: var(--text-main);
}

.bnrail-tip-warn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--status-warning);
}

.bnrail-tip-ico {
    width: 12px;
    height: 12px;
    flex: none;
}

.bnrail-tip-enter-active,
.bnrail-tip-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.bnrail-tip-enter-from,
.bnrail-tip-leave-to {
    opacity: 0;
}
</style>
