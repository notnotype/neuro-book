/**
 * 第 24 轮因果网图的落点规则（w00039 t54 第五段，体验审查的 F1）：所有“跳过去”都算同一个视野。结果、大纲、检查、这一拍、引用
 * 节点、因果链、键盘移动、`Alt+←`、合成一场与撤销、换排法与换世界线，都经 `StoryBeatNet.vue` 的 `land` 交到这里。
 *
 * 术语：横排时先后轴是左右、另一轴是上下；纵排反过来。“可用区”是画布去掉标尺、选中栏、侧栏、缩略条与缩放以后的那一块（屏幕
 * 坐标，由宿主给），落点都按它算，免得要看的东西正好落在浮层底下。
 *
 * - **有目标拍**（`beat`）：先后轴上目标那一行居中；另一轴让它所在的整块完整可见，且离可用区两边各留可用区的五分之一；放得下时
 *   在这个范围里尽量对着这一屏内容的中间（局部只用了全书横轴的一段时，不在一边留出大片空白）。块放不下时目标行放在五分之二处
 *   （偏上，下面接着的几行看得到）。`reveal` 是键盘移动用的：那一行已经在可用区里（块也在，或块本来就放不下）时不动。
 * - **没有目标拍**（`flow`，给全书轨点一处用）：先后轴上那一点居中；另一轴对准那一段先后范围里的内容：内容放得下就整段居中，
 *   放不下时当前视野里已经有块就不动，没有就对准离当前另一轴位置最近的那个块。保证屏里至少有一个块；这一段一个节点都没有时
 *   取离它最近的那一列。
 * - `viewport`：退回到记下的视野（导航历史），原样给回。
 */
import {boxOfBeat, rowBoxOf, type BeatLayout, type Rect} from "./story-beat-graph";

export interface Viewport {
    readonly x: number;
    readonly y: number;
    readonly z: number;
}

/** 可用区（画布里的屏幕坐标）。 */
export interface ScreenArea {
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
}

export type LandingTarget =
    | {readonly kind: "beat"; readonly beatId: string; readonly mode: "center" | "reveal"}
    /** 先后轴上的一点（世界坐标）。 */
    | {readonly kind: "flow"; readonly at: number}
    | {readonly kind: "viewport"; readonly vp: Viewport};

/** 另一轴上离可用区两边各留多少（可用区的几分之一）。 */
export const LANDING_MARGIN = 1 / 5;
/** 块放不下时目标行的中线放在可用区的几分之几处。 */
export const LANDING_TALL_AT = 2 / 5;
/** `reveal` 时离可用区四边至少多少屏幕像素才算“已经看得清”。 */
export const REVEAL_PAD = 12;

interface Axes {
    readonly flow: (r: Rect) => number;
    readonly flowSize: (r: Rect) => number;
    readonly cross: (r: Rect) => number;
    readonly crossSize: (r: Rect) => number;
}

function axesOf(layout: BeatLayout): Axes {
    return layout.dir === "horizontal"
        ? {flow: (r) => r.x, flowSize: (r) => r.w, cross: (r) => r.y, crossSize: (r) => r.h}
        : {flow: (r) => r.y, flowSize: (r) => r.h, cross: (r) => r.x, crossSize: (r) => r.w};
}

/** 可用区在两条轴上的起点与长度（屏幕像素）。 */
function areaAxes(layout: BeatLayout, area: ScreenArea) {
    const H = layout.dir === "horizontal";
    return {
        flow0: H ? area.x0 : area.y0,
        flowLen: Math.max(1, H ? area.x1 - area.x0 : area.y1 - area.y0),
        cross0: H ? area.y0 : area.x0,
        crossLen: Math.max(1, H ? area.y1 - area.y0 : area.x1 - area.x0),
    };
}

/** 由两条轴上的“世界坐标对到屏幕哪里”拼出视野。 */
function compose(layout: BeatLayout, z: number, flowWorld: number, flowScreen: number, crossWorld: number, crossScreen: number): Viewport {
    const f = flowScreen - flowWorld * z;
    const c = crossScreen - crossWorld * z;
    return layout.dir === "horizontal" ? {x: f, y: c, z} : {x: c, y: f, z};
}

/** 视野在两条轴上的平移量。 */
function offsets(layout: BeatLayout, v: Viewport) {
    return layout.dir === "horizontal" ? {flow: v.x, cross: v.y} : {flow: v.y, cross: v.x};
}

/** 一个世界坐标的矩形在这个视野下是不是整个在可用区里（四边各留 `margin` 屏幕像素）。 */
export function rectInArea(r: Rect, v: Viewport, area: ScreenArea, margin = 0): boolean {
    const x0 = r.x * v.z + v.x;
    const y0 = r.y * v.z + v.y;
    return x0 >= area.x0 + margin && y0 >= area.y0 + margin && x0 + r.w * v.z <= area.x1 - margin && y0 + r.h * v.z <= area.y1 - margin;
}

/** 先后轴上落在 `[f0, f1]`（世界坐标）里的节点（块、拍卡；不含没先后的拍）。列按先后轴排好了，二分找起点。 */
function nodesInFlow(layout: BeatLayout, ax: Axes, f0: number, f1: number): Rect[] {
    const bands = layout.bands;
    let lo = 0;
    let hi = bands.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (bands[mid]!.end < f0) lo = mid + 1;
        else hi = mid;
    }
    const out: Rect[] = [];
    const seen = new Set<string>();
    for (let c = lo; c < bands.length && bands[c]!.start <= f1; c += 1) {
        for (const id of layout.spec.columns.columns[c]!.beatIds) {
            const nodeId = layout.spec.nodeOfBeat.get(id) ?? id;
            if (seen.has(nodeId)) continue;
            seen.add(nodeId);
            const box = layout.nodes.get(nodeId);
            if (box && ax.flow(box) + ax.flowSize(box) >= f0 && ax.flow(box) <= f1) out.push(box);
        }
    }
    return out;
}

/**
 * 落点：给目标、可用区与当前视野，算出新的视野（不夹边，宿主再按整张图夹一次）。缩放用 `z`（缺省取当前的）。目标拍不在这一版
 * 排版里时原样给回当前视野。
 */
export function landingViewport(layout: BeatLayout, target: LandingTarget, area: ScreenArea, current: Viewport, z = current.z): Viewport {
    if (target.kind === "viewport") return target.vp;
    const ax = axesOf(layout);
    const A = areaAxes(layout, area);
    const flowCenter = A.flow0 + A.flowLen / 2;
    const halfFlow = A.flowLen / 2 / z;
    const crossLen = A.crossLen / z;

    if (target.kind === "flow") {
        const at = target.at;
        let nodes = nodesInFlow(layout, ax, at - halfFlow, at + halfFlow);
        if (nodes.length === 0 && layout.bands.length > 0) {
            // 这一段一个节点都没有：取离它最近的那一列
            let best = layout.bands[0]!;
            for (const b of layout.bands) if (Math.abs((b.start + b.end) / 2 - at) < Math.abs((best.start + best.end) / 2 - at)) best = b;
            nodes = nodesInFlow(layout, ax, best.start, best.end);
        }
        const cur = offsets(layout, current);
        const curStart = (A.cross0 - cur.cross) / current.z;
        if (nodes.length === 0) return compose(layout, z, at, flowCenter, curStart, A.cross0);
        const c0 = Math.min(...nodes.map(ax.cross));
        const c1 = Math.max(...nodes.map((n) => ax.cross(n) + ax.crossSize(n)));
        let start: number;
        if (c1 - c0 <= crossLen) start = (c0 + c1) / 2 - crossLen / 2;
        else if (nodes.some((n) => ax.cross(n) + ax.crossSize(n) > curStart && ax.cross(n) < curStart + crossLen)) start = curStart;
        else {
            const mid = curStart + crossLen / 2;
            const near = nodes.reduce((a, b) => (Math.abs(ax.cross(a) + ax.crossSize(a) / 2 - mid) <= Math.abs(ax.cross(b) + ax.crossSize(b) / 2 - mid) ? a : b));
            start = Math.max(c0, Math.min(c1 - crossLen, ax.cross(near) + ax.crossSize(near) / 2 - crossLen / 2));
        }
        return compose(layout, z, at, flowCenter, start, A.cross0);
    }

    const row = rowBoxOf(layout, target.beatId);
    const node = boxOfBeat(layout, target.beatId);
    if (!row || !node) return current;
    if (target.mode === "reveal" && current.z === z) {
        // 已经看得清：那一行离可用区四边至少 12 像素，它所在的块也整个在里面（块比可用区还高时不要求）
        const tall = ax.crossSize(node) * z + 24 > A.crossLen;
        if (rectInArea(row, current, area, REVEAL_PAD) && (tall || rectInArea(node, current, area, REVEAL_PAD))) return current;
    }
    const f = ax.flow(row) + ax.flowSize(row) / 2;
    const margin = crossLen * LANDING_MARGIN;
    const n0 = ax.cross(node);
    const n1 = n0 + ax.crossSize(node);
    let start: number;
    if (n1 - n0 + 2 * margin <= crossLen) {
        // 这一屏内容（块、拍卡、引用节点、框）在另一轴上占的那一段的中间，夹在“整块可见、两边留余量”的范围里
        let c0 = n0;
        let c1 = n1;
        for (const r of [...layout.nodes.values(), ...layout.refs, ...layout.frames]) {
            if (ax.flow(r) + ax.flowSize(r) < f - halfFlow || ax.flow(r) > f + halfFlow) continue;
            if (r.w <= 0) continue;
            c0 = Math.min(c0, ax.cross(r));
            c1 = Math.max(c1, ax.cross(r) + ax.crossSize(r));
        }
        const lo = n1 + margin - crossLen;
        const hi = n0 - margin;
        start = Math.max(lo, Math.min(hi, (c0 + c1) / 2 - crossLen / 2));
    } else {
        const rowMid = ax.cross(row) + ax.crossSize(row) / 2;
        start = rowMid - crossLen * LANDING_TALL_AT;
    }
    return compose(layout, z, f, flowCenter, start, A.cross0);
}
