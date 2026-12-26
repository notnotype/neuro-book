/**
 * 全书轨（w00039 t54 第 24 轮第七段）：贴着画布边的一条，取代右下角的缩略条（`r24-ux.txt` 第 3.5 节的候选甲，开发者 12-12 定）。
 * 这里只算，不碰页面；画法与操作在 `StoryBeatNetRail.vue`，宿主（`StoryBeatNet.vue`）把视野、标记与落点接起来。
 *
 * 三份东西跟着不同的东西变，分开算（`r24-perf.txt` 第 4.6 节：平移一步不该随书长变慢）：
 * - `railBase`：跟一版排版与模型走——先后轴的全长、每拍落在轨上的哪里、段（有时间的书是标尺的时间段，没有时间的每
 *   {@link RAIL_GROUP_COLUMNS} 列一组）与刻度的候选。
 * - 标记（宿主按排版、查询、检查、选中给出每类的拍）：组件按轨的像素降采样（{@link downsampleMarks}），一像素只画一个。
 * - 视野框（{@link railWindow}）：跟视野走，只做二分与一次拼字。
 *
 * 不写章（开发者定的：因果网不挂章）。没有时间的书用地标：作者标的开端、每组里最大的那一场。
 */
import {formatBeatRange, type BeatIndex, type BeatTimes, type BeatWorldView} from "./story-beat-model";
import {rowBoxOf, type BeatLayout, type RulerSegment} from "./story-beat-graph";
import {PROBLEM_COUNTED, type FindProblem} from "./story-beat-find";
import {bt} from "./beat-text";

/** 没有时间的书每多少列一组（与侧栏大纲的分组一样多，作者在两处看到的段对得上）。 */
export const RAIL_GROUP_COLUMNS = 20;
/** 两列之间的空隙（与 `story-beat-graph.ts` 的层间距一致）：全书从第一列前半个空隙起，到最后一列后半个空隙止。 */
const COLUMN_GAP = 56;

/** 轨上的一段：有时间的书是一段时间（没写时间的列并进前一段），没有时间的书是一组列。 */
export interface RailSegment {
    readonly key: string;
    /** 时间（“第 42 天”）或地标（这一组里最大的那一场的名字）。 */
    readonly title: string;
    /** 在轨上的起止（0 到 1）。 */
    readonly from: number;
    readonly to: number;
    readonly colStart: number;
    readonly colEnd: number;
    readonly beats: number;
    /** 这一段的场名（没归场的拍写它的一句话），按先后、不重复。 */
    readonly scenes: readonly string[];
    readonly sceneCount: number;
    /** 算进检查的问题，各几处。 */
    readonly problems: Readonly<Partial<Record<FindProblem, number>>>;
    /** 时间的范围（绝对时间），给视野框拼“第 41 到 44 天”；没有时间的书为 null。 */
    readonly lo: number | null;
    readonly hi: number | null;
}

/** 刻度的候选：放得下才写，按 `priority` 从小到大先放。 */
export interface RailTick {
    readonly key: string;
    readonly at: number;
    readonly label: string;
    readonly priority: number;
    /** 作者标的开端（画一面小旗）。 */
    readonly opening: boolean;
}

export interface RailBase {
    /** 先后轴上的全书（世界坐标）：起点与长度。 */
    readonly start: number;
    readonly len: number;
    /** 每拍（含没先后的拍）在轨上的位置。 */
    readonly beatAt: ReadonlyMap<string, number>;
    /** 有先后的拍的位置，从小到大（疏密用）。 */
    readonly placedAt: Float64Array;
    readonly segments: readonly RailSegment[];
    readonly ticks: readonly RailTick[];
    readonly hasTime: boolean;
    /** 第 1 天（绝对时间），给视野框拼时间用。 */
    readonly anchor: number | null;
}

/** 一拍在先后轴上的中点（块里的拍取它那一行：纵向时一场里几拍的先后坐标不同）。 */
function flowCenterOf(layout: BeatLayout, beatId: string): number | null {
    const r = rowBoxOf(layout, beatId);
    if (!r) return null;
    return layout.dir === "horizontal" ? r.x + r.w / 2 : r.y + r.h / 2;
}

/** 先后轴上的全书：第一列前半个空隙到最后一列后半个空隙；没先后的拍放在外面时也算进去。 */
function axisOf(layout: BeatLayout): {start: number; len: number} {
    const H = layout.dir === "horizontal";
    let a = (layout.bands[0]?.start ?? 0) - COLUMN_GAP;
    let b = (layout.bands.at(-1)?.end ?? 0) + COLUMN_GAP;
    for (const n of layout.nodes.values()) {
        if (!n.unplaced) continue;
        a = Math.min(a, (H ? n.x : n.y) - COLUMN_GAP / 2);
        b = Math.max(b, (H ? n.x + n.w : n.y + n.h) + COLUMN_GAP / 2);
    }
    return {start: a, len: Math.max(1, b - a)};
}

export function railBase(
    idx: BeatIndex,
    view: BeatWorldView,
    layout: BeatLayout,
    times: BeatTimes,
    ruler: readonly RulerSegment[],
    problemsOf: ReadonlyMap<string, readonly FindProblem[]>,
    anchor: number | null,
): RailBase {
    const {start, len} = axisOf(layout);
    const frac = (f: number) => Math.max(0, Math.min(1, (f - start) / len));
    const beatAt = new Map<string, number>();
    const placed: number[] = [];
    for (const b of view.placed) {
        const f = flowCenterOf(layout, b.id);
        if (f === null) continue;
        const at = frac(f);
        beatAt.set(b.id, at);
        placed.push(at);
    }
    for (const b of view.unplaced) {
        const f = flowCenterOf(layout, b.id);
        if (f !== null) beatAt.set(b.id, frac(f));
    }
    const placedAt = Float64Array.from(placed).sort();

    // ---- 段：列分组（有时间的书按标尺的时间段，没写时间的列并进前一段；没有时间的书每 20 列一组） ----
    const cols = layout.spec.columns.columns;
    const hasTime = ruler.length > 0;
    const groups: {key: string; title: string; c0: number; c1: number}[] = [];
    if (hasTime) {
        const segOfCol = new Map<number, RulerSegment>();
        for (const seg of ruler) for (let c = seg.start; c <= seg.end; c += 1) segOfCol.set(c, seg);
        for (let c = 0; c < cols.length; c += 1) {
            const seg = segOfCol.get(c);
            const cur = groups.at(-1);
            if (seg && (!cur || cur.key !== seg.key)) groups.push({key: seg.key, title: seg.label, c0: c, c1: c});
            else if (!cur) groups.push({key: "head", title: bt("start"), c0: c, c1: c});
            else cur.c1 = c;
        }
    } else {
        for (let c = 0; c < cols.length; c += RAIL_GROUP_COLUMNS) groups.push({key: `cols${c}`, title: "", c0: c, c1: Math.min(cols.length, c + RAIL_GROUP_COLUMNS) - 1});
    }
    const bandFrom = (c: number) => frac((layout.bands[c]?.start ?? start) - COLUMN_GAP / 2);
    const bandTo = (c: number) => frac((layout.bands[c]?.end ?? start) + COLUMN_GAP / 2);
    const segments: RailSegment[] = [];
    const ticks: RailTick[] = [];
    for (const g of groups) {
        const sceneOrder: string[] = [];
        const sceneSize = new Map<string, number>();
        const problems: Partial<Record<FindProblem, number>> = {};
        let beats = 0;
        let lo = Number.POSITIVE_INFINITY;
        let hi = Number.NEGATIVE_INFINITY;
        for (let c = g.c0; c <= g.c1; c += 1) {
            for (const id of cols[c]?.beatIds ?? []) {
                const b = view.byId.get(id);
                if (!b) continue;
                beats += 1;
                const name = b.sceneId ? (idx.sceneById.get(b.sceneId)?.title ?? b.text) : b.text;
                if (!sceneSize.has(name)) sceneOrder.push(name);
                sceneSize.set(name, (sceneSize.get(name) ?? 0) + (b.sceneId ? 1 : 0));
                for (const p of problemsOf.get(id) ?? []) if (PROBLEM_COUNTED[p]) problems[p] = (problems[p] ?? 0) + 1;
                const t = times.byBeat.get(id);
                if (t?.rulerLabel && t.lo !== undefined && t.hi !== undefined) {
                    lo = Math.min(lo, t.lo);
                    hi = Math.max(hi, t.hi);
                }
            }
        }
        if (beats === 0) continue;
        // 地标：这一组里拍数最多的那一场（一样多取先出现的）；没有一场时取第一拍的一句话
        let landmark = sceneOrder[0] ?? "";
        for (const name of sceneOrder) if ((sceneSize.get(name) ?? 0) > (sceneSize.get(landmark) ?? 0)) landmark = name;
        const title = g.title || landmark;
        const seg: RailSegment = {
            key: g.key,
            title,
            from: bandFrom(g.c0),
            to: bandTo(g.c1),
            colStart: g.c0,
            colEnd: g.c1,
            beats,
            scenes: sceneOrder,
            sceneCount: [...sceneSize.values()].filter((n) => n > 0).length,
            problems,
            lo: Number.isFinite(lo) ? lo : null,
            hi: Number.isFinite(hi) ? hi : null,
        };
        segments.push(seg);
        // 有时间的书：每段开头一个刻度，按先后放（挤了就隔着放）；没有时间的：大的那一场先放
        const landmarkAt = hasTime ? seg.from : (() => {
            const first = (cols.slice(g.c0, g.c1 + 1).flatMap((c) => c.beatIds) as string[]).find((id) => {
                const b = view.byId.get(id);
                return b && (b.sceneId ? idx.sceneById.get(b.sceneId)?.title : b.text) === landmark;
            });
            return first !== undefined ? (beatAt.get(first) ?? seg.from) : seg.from;
        })();
        ticks.push({key: `seg:${g.key}`, at: landmarkAt, label: title, priority: hasTime ? 10 + segments.length : 100 - Math.min(90, sceneSize.get(landmark) ?? 0) * 10 + segments.length / 1000, opening: false});
    }
    // 开端：作者标的，最先放
    for (const b of view.placed) {
        if (!b.opening) continue;
        const at = beatAt.get(b.id);
        if (at === undefined) continue;
        ticks.push({key: `open:${b.id}`, at, label: bt("opening"), priority: 0, opening: true});
    }
    return {start, len, beatAt, placedAt, segments, ticks, hasTime, anchor};
}

/** 轨上 `at` 落在哪一段（段按位置排好，二分）。 */
export function segmentAt(segments: readonly RailSegment[], at: number): RailSegment | null {
    if (segments.length === 0) return null;
    let lo = 0;
    let hi = segments.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (segments[mid]!.from <= at) lo = mid;
        else hi = mid - 1;
    }
    return segments[lo]!;
}

export interface RailWindow {
    readonly from: number;
    readonly to: number;
    /** 框里写的：时间段（“第 41 到 44 天”）或地标（“「试探潮汐图」一带”）。 */
    readonly label: string;
}

/**
 * 视野框：可用区在先后轴上的两头（世界坐标 `w0`、`w1`）换成轨上的位置，框里写当前时间段。有时间的书取视野里第一段到最后一段
 * 的时间拼起来（nb-time 的写法，“第 41 到 44 天”）；没有时间的书写视野中间那一组的地标。
 */
export function railWindow(idx: BeatIndex, base: RailBase, w0: number, w1: number): RailWindow {
    const from = Math.max(0, Math.min(1, (w0 - base.start) / base.len));
    const to = Math.max(0, Math.min(1, (w1 - base.start) / base.len));
    const a = segmentAt(base.segments, from);
    const b = segmentAt(base.segments, to);
    if (!a || !b) return {from, to, label: ""};
    if (!base.hasTime) {
        const mid = segmentAt(base.segments, (from + to) / 2) ?? a;
        return {from, to, label: bt("around", {title: mid.title})};
    }
    if (a === b || a.lo === null || b.hi === null) return {from, to, label: a === b ? a.title : bt("to3", {title: a.title, title2: b.title})};
    let lo = Number.POSITIVE_INFINITY;
    let hi = Number.NEGATIVE_INFINITY;
    for (let i = base.segments.indexOf(a); i <= base.segments.indexOf(b); i += 1) {
        const s = base.segments[i]!;
        if (s.lo !== null) lo = Math.min(lo, s.lo);
        if (s.hi !== null) hi = Math.max(hi, s.hi);
    }
    const label = Number.isFinite(lo) && Number.isFinite(hi) ? formatBeatRange(idx, lo, hi, base.anchor, false).ruler : "";
    return {from, to, label: label || bt("to3", {title: a.title, title2: b.title})};
}

/** 一类标记：每拍一个位置。 */
export interface RailMarkInput {
    readonly beatId: string;
    readonly at: number;
}

/** 降采样以后的一个标记：一像素一个（同一像素里取先给的那一拍，点它跳到那一拍）。 */
export interface RailMark {
    readonly px: number;
    readonly beatId: string;
    /** 这一像素里合了几拍。 */
    readonly count: number;
}

export function downsampleMarks(list: readonly RailMarkInput[], length: number, step = 1): RailMark[] {
    const byPx = new Map<number, {beatId: string; count: number}>();
    for (const m of list) {
        const px = Math.round((m.at * length) / step) * step;
        const cur = byPx.get(px);
        if (cur) cur.count += 1;
        else byPx.set(px, {beatId: m.beatId, count: 1});
    }
    return [...byPx.entries()].sort((a, b) => a[0] - b[0]).map(([px, v]) => ({px, beatId: v.beatId, count: v.count}));
}

/**
 * 疏密：轨长按 `bin` 像素一格数拍，再按 `sigma` 格做一次高斯平滑（一格一两拍时画出来是一把梳子，看不出哪里密），
 * 最后按最密处归一、开平方（稀的地方也看得出有东西）。0 到 1。
 */
export function densityBins(placedAt: Float64Array, length: number, bin: number, sigma = 2.5): Float32Array {
    const n = Math.max(1, Math.floor(length / bin));
    const counts = new Float32Array(n);
    for (const at of placedAt) counts[Math.min(n - 1, Math.floor(at * n))]! += 1;
    const r = Math.ceil(sigma * 3);
    const kernel = Array.from({length: r * 2 + 1}, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
    const out = new Float32Array(n);
    let max = 0;
    for (let i = 0; i < n; i += 1) {
        let s = 0;
        for (let k = -r; k <= r; k += 1) {
            const j = i + k;
            if (j >= 0 && j < n) s += counts[j]! * kernel[k + r]!;
        }
        out[i] = s;
        max = Math.max(max, s);
    }
    if (max > 0) for (let i = 0; i < n; i += 1) out[i] = Math.sqrt(out[i]! / max);
    return out;
}

/** 刻度字沿着轨占多长（像素）：汉字一个字号宽，数字与西文约半个，前后各留 4。 */
export function labelLength(label: string, font: number): number {
    let w = 8;
    for (const ch of label) w += ch === " " ? font * 0.3 : ch.charCodeAt(0) < 0x2000 ? font * 0.58 : font;
    return Math.ceil(w);
}

export interface PlacedTick {
    readonly key: string;
    readonly px: number;
    readonly label: string;
    readonly opening: boolean;
}

/**
 * 刻度放得下才写：按优先级一个个放，与已放的（和视野框的字 `reserved`）隔开至少 `gap` 像素。字从刻度往后写（左对齐），到轨的尽头
 * 放不下时往前挪进来。
 */
export function placeTicks(ticks: readonly RailTick[], length: number, font: number, gap: number, reserved: readonly (readonly [number, number])[] = []): PlacedTick[] {
    const taken: [number, number][] = reserved.map(([a, b]) => [a, b]);
    const out: PlacedTick[] = [];
    for (const t of [...ticks].sort((a, b) => a.priority - b.priority || a.at - b.at)) {
        const w = labelLength(t.label, font) + (t.opening ? font : 0);
        const px = Math.round(t.at * length);
        const x0 = Math.max(0, Math.min(length - w, px));
        const x1 = x0 + w;
        if (taken.some(([a, b]) => x0 < b + gap && a < x1 + gap)) continue;
        taken.push([x0, x1]);
        out.push({key: t.key, px: x0, label: t.label, opening: t.opening});
    }
    return out.sort((a, b) => a.px - b.px);
}
