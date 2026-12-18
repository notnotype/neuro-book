/**
 * 按标签「穿线」纯函数排线器（移植自旧版剧情线穿线排线器，零 DOM / Vue 依赖）。
 *
 * 思路与阶段：
 * 1. 通道发现（Channel Discovery）：
 *    - 根据视窗内全部可见卡片（含非本标签障碍卡）的矩形，提取真实空隙作为走线通道：
 *      - `h-lanes`：视角行之间的水平留白带（行顶、相邻行间、末行下方）与槽位间的竖直空隙；
 *      - `h-single`：章列之间的竖直通道、列顶/行间水平间隙与跨列下方的开放底带；
 *      - `v-single`：卡片右侧留白带（及未开视角线时的左侧留白带）。
 * 2. 端口分散（Port Spreading）：
 *    - 同一卡片同一侧挂多条因果边时，按对端坐标排序后沿边均匀错开锚点，减少局部交叉与端点重叠。
 * 3. 按跨度升序的区间着色分轨（Interval-Overlap Track Allocation）：
 *    - 边按主轴跨度升序处理，使短边紧贴内轨、长边居于外轨，降低嵌套边交叉；
 *    - 每条通道各自维护区间列表并做容量判定，满轨后溢出至次优通道，不再把多条线硬夹到同一坐标。
 * 4. 沿可见段采样 + 碰撞避让的标签放置（Collision-Free Label Placement）：
 *    - 仅对在安全视窗内有可见段的因果边放标签，倒因与高亮边优先、短边优先；
 *    - 在裁剪后的可见折线段上多点采样并评估罚分（压卡片正文 > 压其它边线 > 偏离中点），
 *      硬约束保证标签两两间距 ≥ `minGap`、完全落在安全视窗内且避开 `reservedRects`（边缘跳转按钮）；
 *    - 局部极密时退化为视窗内确定性螺旋网格搜索，偏离路径较远时补一条细引线指向原锚点。
 */

export type ThreadRoutingMode = "h-single" | "h-lanes" | "v-single";

export interface ThreadPoint {
    readonly x: number;
    readonly y: number;
}

export interface ThreadRect {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

export interface ThreadViewport {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

export interface ThreadCardNode {
    readonly key: string;
    readonly sceneId: string;
    readonly chapterId: string;
    readonly rect: ThreadRect;
    /** 所属章节列的左右边界（`h-single` 用于精确定位列间空隙）。 */
    readonly colBounds?: {readonly left: number; readonly right: number};
    /** 所属视角行序号（`h-lanes` 用于按行提取行间通道）。 */
    readonly laneIndex?: number;
    readonly isThreadMember: boolean;
}

export interface ThreadSequenceEdge {
    readonly key: string;
    readonly fromKey: string;
    readonly toKey: string;
}

export interface ThreadCausalEdgeInput {
    readonly key: string;
    readonly sourceId: string;
    readonly targetId: string;
    readonly label: string;
    readonly inverted: boolean;
    readonly crossWorld: boolean;
    readonly isHighlighted: boolean;
}

export interface ThreadLabelMetrics {
    readonly height: number;
    readonly padX: number;
    readonly charWidth: number;
    readonly minGap: number;
    readonly edgeMargin: number;
}

export interface ThreadRoutingInput {
    readonly mode: ThreadRoutingMode;
    readonly viewport: ThreadViewport;
    /** 视窗及滑窗内已测量的全部卡片（含非本线卡片，作为避让障碍）。 */
    readonly cards: readonly ThreadCardNode[];
    /** 按讲述顺序排列的相邻本线分段对。 */
    readonly sequencePairs: readonly ThreadSequenceEdge[];
    /** 本剧情线内需绘制的因果边。 */
    readonly causalEdges: readonly ThreadCausalEdgeInput[];
    /** 纵向单轴是否开启了左侧视角竖线（开启时绕行改走右侧）。 */
    readonly hasVerticalPovRail?: boolean;
    /** 画布内需避让的固定保留区（例如边缘上一场/下一场跳转按钮）。 */
    readonly reservedRects?: readonly ThreadRect[];
    readonly labelMetrics?: Partial<ThreadLabelMetrics>;
}

export interface RoutedSequencePath {
    readonly key: string;
    readonly d: string;
    readonly points: readonly ThreadPoint[];
    readonly startDot: ThreadPoint;
    readonly endDot: ThreadPoint;
}

export interface RoutedNodeDot {
    readonly key: string;
    readonly x: number;
    readonly y: number;
}

export interface RoutedCausalLabel {
    readonly cx: number;
    readonly cy: number;
    readonly width: number;
    readonly height: number;
    readonly text: string;
    /** 若标签因避让偏离主路径较远，给出连回主路径锚点的细引线路径。 */
    readonly leaderD: string | null;
}

export interface RoutedCausalPath {
    readonly key: string;
    readonly d: string;
    readonly points: readonly ThreadPoint[];
    readonly label: RoutedCausalLabel | null;
    readonly inverted: boolean;
    readonly crossWorld: boolean;
    readonly isHighlighted: boolean;
    readonly corridorId: string;
    readonly trackIndex: number;
}

export interface ThreadRoutingResult {
    readonly sequences: readonly RoutedSequencePath[];
    readonly dots: readonly RoutedNodeDot[];
    readonly causals: readonly RoutedCausalPath[];
}

export interface IntervalItem {
    readonly id: string;
    readonly start: number;
    readonly end: number;
}

interface IntervalRange {
    readonly l: number;
    readonly r: number;
}

interface BandCorridor {
    readonly id: string;
    readonly kind: "top" | "between" | "bottom" | "side";
    readonly start: number;
    readonly end: number;
    readonly pitch: number;
    readonly capacity: number;
    readonly tracks: IntervalRange[][];
}

const DEFAULT_LABEL_METRICS: ThreadLabelMetrics = {
    height: 20,
    padX: 7,
    charWidth: 12,
    minGap: 8,
    edgeMargin: 6,
};

const EPS = 0.25;

function roundCoord(v: number): number {
    return Math.round(v * 10) / 10;
}

function clamp(v: number, lo: number, hi: number): number {
    if (hi < lo) return (lo + hi) / 2;
    return Math.max(lo, Math.min(hi, v));
}

function rectsOverlap(a: ThreadRect, b: ThreadRect, margin = 0): boolean {
    return !(
        a.right + margin <= b.left ||
        a.left - margin >= b.right ||
        a.bottom + margin <= b.top ||
        a.top - margin >= b.bottom
    );
}

function rectOverlapArea(a: ThreadRect, b: ThreadRect): number {
    const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    if (ox <= 0) return 0;
    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (oy <= 0) return 0;
    return ox * oy;
}

function rectHeight(r: ThreadRect): number {
    return Math.max(0, r.bottom - r.top);
}

/**
 * 贪心区间着色分轨：按跨度升序排列，短区间优先进内轨，避免嵌套边交叉。
 * 返回 `id -> trackIndex` 映射。
 */
export function allocateIntervalTracks(
    items: readonly IntervalItem[],
    margin = 10,
): ReadonlyMap<string, number> {
    const sorted = [...items].sort((a, b) => {
        const sa = Math.abs(a.end - a.start);
        const sb = Math.abs(b.end - b.start);
        if (sa !== sb) return sa - sb;
        const la = Math.min(a.start, a.end);
        const lb = Math.min(b.start, b.end);
        if (la !== lb) return la - lb;
        return a.id.localeCompare(b.id);
    });
    const tracks: IntervalRange[][] = [];
    const result = new Map<string, number>();
    for (const item of sorted) {
        const l = Math.min(item.start, item.end);
        const r = Math.max(item.start, item.end);
        let t = 0;
        while (true) {
            const list = tracks[t];
            if (!list) {
                tracks[t] = [{l, r}];
                result.set(item.id, t);
                break;
            }
            const conflict = list.some((rng) => !(r + margin < rng.l || l - margin > rng.r));
            if (!conflict) {
                list.push({l, r});
                result.set(item.id, t);
                break;
            }
            t += 1;
        }
    }
    return result;
}

/** 去重并合并共线点后，生成带圆角的正交 SVG path 字符串。 */
export function buildRoundedOrthogonalPath(rawPoints: readonly ThreadPoint[], maxRadius = 7): string {
    if (rawPoints.length === 0) return "";
    const dedup: ThreadPoint[] = [];
    for (const p of rawPoints) {
        const prev = dedup[dedup.length - 1];
        if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > EPS) {
            dedup.push({x: roundCoord(p.x), y: roundCoord(p.y)});
        }
    }
    if (dedup.length === 1) return `M ${dedup[0]!.x} ${dedup[0]!.y}`;

    // 合并连续水平或连续竖直的共线点
    const pts: ThreadPoint[] = [dedup[0]!];
    for (let i = 1; i < dedup.length - 1; i += 1) {
        const a = pts[pts.length - 1]!;
        const b = dedup[i]!;
        const c = dedup[i + 1]!;
        const sameX = Math.abs(a.x - b.x) <= EPS && Math.abs(b.x - c.x) <= EPS;
        const sameY = Math.abs(a.y - b.y) <= EPS && Math.abs(b.y - c.y) <= EPS;
        if (sameX || sameY) continue;
        pts.push(b);
    }
    pts.push(dedup[dedup.length - 1]!);

    if (pts.length === 2) {
        return `M ${pts[0]!.x} ${pts[0]!.y} L ${pts[1]!.x} ${pts[1]!.y}`;
    }

    const cmds: string[] = [`M ${pts[0]!.x} ${pts[0]!.y}`];
    for (let i = 1; i < pts.length - 1; i += 1) {
        const prev = pts[i - 1]!;
        const curr = pts[i]!;
        const next = pts[i + 1]!;
        const v1x = prev.x - curr.x;
        const v1y = prev.y - curr.y;
        const v2x = next.x - curr.x;
        const v2y = next.y - curr.y;
        const len1 = Math.hypot(v1x, v1y);
        const len2 = Math.hypot(v2x, v2y);
        if (len1 <= EPS || len2 <= EPS) continue;
        const r = Math.min(maxRadius, len1 * 0.45, len2 * 0.45);
        if (r < 1) {
            cmds.push(`L ${curr.x} ${curr.y}`);
            continue;
        }
        const p1x = roundCoord(curr.x + (v1x / len1) * r);
        const p1y = roundCoord(curr.y + (v1y / len1) * r);
        const p2x = roundCoord(curr.x + (v2x / len2) * r);
        const p2y = roundCoord(curr.y + (v2y / len2) * r);
        cmds.push(`L ${p1x} ${p1y} Q ${curr.x} ${curr.y} ${p2x} ${p2y}`);
    }
    const last = pts[pts.length - 1]!;
    cmds.push(`L ${last.x} ${last.y}`);
    return cmds.join(" ");
}

function makeCorridor(
    id: string,
    kind: BandCorridor["kind"],
    start: number,
    end: number,
    pitch: number,
): BandCorridor {
    const span = Math.max(0, end - start);
    const capacity = span < 2 ? 0 : Math.max(1, Math.floor(span / pitch) + 1);
    return {id, kind, start, end, pitch, capacity, tracks: []};
}

function peekCorridorTrack(corridor: BandCorridor, l: number, r: number, margin: number): number {
    const lo = Math.min(l, r);
    const hi = Math.max(l, r);
    let t = 0;
    while (t < corridor.tracks.length) {
        const list = corridor.tracks[t]!;
        const conflict = list.some((rng) => !(hi + margin < rng.l || lo - margin > rng.r));
        if (!conflict) return t;
        t += 1;
    }
    return t;
}

function commitCorridorTrack(corridor: BandCorridor, track: number, l: number, r: number): void {
    const lo = Math.min(l, r);
    const hi = Math.max(l, r);
    const list = corridor.tracks[track] ?? [];
    list.push({l: lo, r: hi});
    corridor.tracks[track] = list;
}

/** 计算通道内第 `track` 条轨的中心坐标；超出容量时仍保持严格错开（不坍缩到同一像素）。 */
function corridorTrackCoord(corridor: BandCorridor, track: number, vpMin: number, vpMax: number): number {
    const {kind, start, end, pitch} = corridor;
    if (kind === "top") {
        // 内轨靠近卡片顶缘，外轨向上展开
        const raw = end - 3 - track * pitch;
        if (raw >= start) return roundCoord(raw);
        // 超出窄顶带时用微距交错，避免完全重合
        const overflow = track - Math.max(0, corridor.capacity - 1);
        return roundCoord(clamp(start + (overflow % 4) * 2.5, vpMin + 2, vpMax - 2));
    }
    if (kind === "bottom") {
        const raw = start + 6 + track * pitch;
        if (raw <= end) return roundCoord(raw);
        const overflow = track - Math.max(0, corridor.capacity - 1);
        return roundCoord(clamp(end - 4 - (overflow % 5) * 2.5, vpMin + 2, vpMax - 2));
    }
    if (kind === "side") {
        const raw = start + track * pitch;
        if (raw <= end) return roundCoord(raw);
        const overflow = track - Math.max(0, corridor.capacity - 1);
        return roundCoord(clamp(end - 2 - (overflow % 4) * 2.5, vpMin + 2, vpMax - 2));
    }
    // between：从通道中线对称向两侧铺轨
    const mid = (start + end) / 2;
    if (track === 0) return roundCoord(mid);
    const step = Math.ceil(track / 2) * pitch;
    const sign = track % 2 === 1 ? -1 : 1;
    const raw = mid + sign * step;
    if (raw >= start && raw <= end) return roundCoord(raw);
    return roundCoord(clamp(mid + sign * Math.min(step, Math.max(0, (end - start) / 2 - 1)), vpMin + 2, vpMax - 2));
}

function mergeIntervals(intervals: readonly {start: number; end: number}[], gapTolerance = 1): {start: number; end: number}[] {
    if (intervals.length === 0) return [];
    const sorted = [...intervals].sort((a, b) => a.start - b.start || a.end - b.end);
    const merged: {start: number; end: number}[] = [{...sorted[0]!}];
    for (let i = 1; i < sorted.length; i += 1) {
        const cur = sorted[i]!;
        const last = merged[merged.length - 1]!;
        if (cur.start <= last.end + gapTolerance) {
            last.end = Math.max(last.end, cur.end);
        } else {
            merged.push({...cur});
        }
    }
    return merged;
}

/** 构造水平走线通道（行顶、相邻行间、末行下方）。 */
function buildHorizontalCorridors(
    mode: ThreadRoutingMode,
    cards: readonly ThreadCardNode[],
    vp: ThreadViewport,
    pitch: number,
): BandCorridor[] {
    const vpTop = vp.y + 2;
    const vpBottom = vp.y + vp.h - 2;
    const visibleCards = cards.filter((c) => c.rect.right > vp.x - 160 && c.rect.left < vp.x + vp.w + 160);
    if (visibleCards.length === 0) {
        return [makeCorridor("h-center", "between", vpTop, vpBottom, pitch)];
    }

    const rowBands: {start: number; end: number}[] = [];
    if (mode === "h-lanes") {
        const byLane = new Map<number, {start: number; end: number}>();
        for (const c of visibleCards) {
            const lane = c.laneIndex ?? 0;
            const prev = byLane.get(lane);
            if (!prev) byLane.set(lane, {start: c.rect.top, end: c.rect.bottom});
            else {
                prev.start = Math.min(prev.start, c.rect.top);
                prev.end = Math.max(prev.end, c.rect.bottom);
            }
        }
        rowBands.push(...mergeIntervals([...byLane.values()], 2));
    } else {
        // h-single：收集各列卡片实际垂直边界与列底留白
        const intervals = visibleCards.map((c) => ({start: c.rect.top, end: c.rect.bottom}));
        rowBands.push(...mergeIntervals(intervals, 2));
    }

    const corridors: BandCorridor[] = [];
    const firstTop = rowBands[0]!.start;
    if (firstTop - vpTop >= 4) {
        corridors.push(makeCorridor("h-top", "top", vpTop + 2, firstTop - 3, pitch));
    }

    for (let i = 0; i < rowBands.length - 1; i += 1) {
        const gapStart = rowBands[i]!.end + 3;
        const gapEnd = rowBands[i + 1]!.start - 3;
        if (gapEnd - gapStart >= 4) {
            corridors.push(makeCorridor(`h-gap-${i}`, "between", gapStart, gapEnd, pitch));
        }
    }

    const lastBottom = rowBands[rowBands.length - 1]!.end;
    if (vpBottom - lastBottom >= 10) {
        corridors.push(makeCorridor("h-bottom", "bottom", lastBottom + 4, vpBottom - 4, pitch));
    }

    // h-single 下部分列较矮、部分列较高时，额外把各列内部相邻卡片间的缝隙登记为候选通道
    if (mode === "h-single") {
        const gapMids: number[] = [];
        const byChapter = new Map<string, ThreadCardNode[]>();
        for (const c of visibleCards) {
            const list = byChapter.get(c.chapterId) ?? [];
            list.push(c);
            byChapter.set(c.chapterId, list);
        }
        for (const list of byChapter.values()) {
            list.sort((a, b) => a.rect.top - b.rect.top);
            for (let i = 0; i < list.length - 1; i += 1) {
                const g0 = list[i]!.rect.bottom + 2;
                const g1 = list[i + 1]!.rect.top - 2;
                if (g1 - g0 >= 3) {
                    const mid = (g0 + g1) / 2;
                    if (!gapMids.some((m) => Math.abs(m - mid) < 16)) {
                        gapMids.push(mid);
                        corridors.push(makeCorridor(`h-subgap-${Math.round(mid)}`, "between", g0, g1, Math.max(4, pitch - 1)));
                    }
                }
            }
            const last = list[list.length - 1]!;
            const colFloor = last.rect.bottom + 10;
            if (colFloor < lastBottom - 20 && colFloor < vpBottom - 16) {
                if (!gapMids.some((m) => Math.abs(m - colFloor) < 28)) {
                    gapMids.push(colFloor);
                    corridors.push(
                        makeCorridor(
                            `h-colfloor-${Math.round(colFloor)}`,
                            "bottom",
                            last.rect.bottom + 5,
                            Math.min(vpBottom - 6, last.rect.bottom + 64),
                            pitch,
                        ),
                    );
                }
            }
        }
    }

    if (corridors.length === 0) {
        corridors.push(makeCorridor("h-fallback-top", "top", vpTop + 2, Math.min(vpBottom - 2, vpTop + 18), pitch));
    }
    return corridors;
}

/** 竖直空隙通道管理器（按缝隙中点量化成键，避免同缝多条竖线重合）。 */
class VerticalGutterPool {
    private readonly channels = new Map<string, BandCorridor>();
    private readonly pitch: number;

    constructor(pitch = 6) {
        this.pitch = pitch;
    }

    allocate(
        lowX: number,
        highX: number,
        y1: number,
        y2: number,
        vpLeft: number,
        vpRight: number,
        margin = 6,
    ): number {
        const start = Math.min(lowX, highX);
        const end = Math.max(lowX, highX);
        const mid = (start + end) / 2;
        const key = `vg-${Math.round(mid / 20)}`;
        let cor = this.channels.get(key);
        if (!cor) {
            const safeStart = start + 2;
            const safeEnd = Math.max(safeStart, end - 2);
            cor = makeCorridor(key, "between", safeStart, safeEnd, this.pitch);
            this.channels.set(key, cor);
        }
        const t = peekCorridorTrack(cor, y1, y2, margin);
        commitCorridorTrack(cor, t, y1, y2);
        return corridorTrackCoord(cor, t, vpLeft - 120, vpRight + 120);
    }
}

/** 计算水平线段穿过卡片正文的个数（排除两端自身）。 */
function countHorizontalCrossings(
    y: number,
    x1: number,
    x2: number,
    cards: readonly ThreadCardNode[],
    excludeSceneIds: ReadonlySet<string>,
): number {
    const lo = Math.min(x1, x2) + 2;
    const hi = Math.max(x1, x2) - 2;
    if (hi <= lo) return 0;
    let count = 0;
    for (const c of cards) {
        if (excludeSceneIds.has(c.sceneId)) continue;
        if (y > c.rect.top + 1 && y < c.rect.bottom - 1 && c.rect.right > lo && c.rect.left < hi) {
            count += 1;
        }
    }
    return count;
}

/** 计算竖直线段穿过卡片正文的个数（排除两端自身）。 */
function countVerticalCrossings(
    x: number,
    y1: number,
    y2: number,
    cards: readonly ThreadCardNode[],
    excludeSceneIds: ReadonlySet<string>,
): number {
    const lo = Math.min(y1, y2) + 2;
    const hi = Math.max(y1, y2) - 2;
    if (hi <= lo) return 0;
    let count = 0;
    for (const c of cards) {
        if (excludeSceneIds.has(c.sceneId)) continue;
        if (x > c.rect.left + 1 && x < c.rect.right - 1 && c.rect.bottom > lo && c.rect.top < hi) {
            count += 1;
        }
    }
    return count;
}

/** 查找某卡片左右紧邻的真实竖直空隙边界 `[lowX, highX]`。 */
function findAdjacentVerticalGap(
    card: ThreadCardNode,
    side: "left" | "right",
    allCards: readonly ThreadCardNode[],
): {low: number; high: number} {
    if (side === "right") {
        const edge = card.rect.right;
        let nearestLeft = Infinity;
        for (const other of allCards) {
            if (other.key === card.key) continue;
            if (other.rect.left >= edge + 2 && other.rect.left < nearestLeft) {
                nearestLeft = other.rect.left;
            }
        }
        if (Number.isFinite(nearestLeft) && nearestLeft - edge <= 80) {
            return {low: edge + 3, high: Math.max(edge + 3, nearestLeft - 3)};
        }
        const colR = card.colBounds?.right ?? edge + 10;
        return {low: edge + 4, high: Math.max(edge + 12, colR + 8)};
    }
    const edge = card.rect.left;
    let nearestRight = -Infinity;
    for (const other of allCards) {
        if (other.key === card.key) continue;
        if (other.rect.right <= edge - 2 && other.rect.right > nearestRight) {
            nearestRight = other.rect.right;
        }
    }
    if (Number.isFinite(nearestRight) && edge - nearestRight <= 80) {
        return {low: Math.min(edge - 3, nearestRight + 3), high: edge - 3};
    }
    const colL = card.colBounds?.left ?? edge - 10;
    return {low: Math.min(edge - 12, colL - 8), high: edge - 4};
}

/** 检查两张卡片之间在水平方向上是否不存在任何其它列/槽位卡片。 */
function isHorizontallyAdjacent(
    a: ThreadCardNode,
    b: ThreadCardNode,
    allCards: readonly ThreadCardNode[],
): boolean {
    const leftCard = a.rect.right <= b.rect.left ? a : b;
    const rightCard = leftCard === a ? b : a;
    const gap = rightCard.rect.left - leftCard.rect.right;
    if (gap < 2 || gap > 72) return false;
    for (const c of allCards) {
        if (c.key === a.key || c.key === b.key) continue;
        if (c.rect.left >= leftCard.rect.right - 2 && c.rect.right <= rightCard.rect.left + 2) {
            return false;
        }
    }
    return true;
}

/** Liang-Barsky 线段裁剪至矩形区域。 */
function clipSegmentToRect(
    p1: ThreadPoint,
    p2: ThreadPoint,
    rect: ThreadRect,
): [ThreadPoint, ThreadPoint] | null {
    let t0 = 0;
    let t1 = 1;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const checks: [number, number][] = [
        [-dx, p1.x - rect.left],
        [dx, rect.right - p1.x],
        [-dy, p1.y - rect.top],
        [dy, rect.bottom - p1.y],
    ];
    for (const [p, q] of checks) {
        if (Math.abs(p) < 1e-9) {
            if (q < 0) return null;
        } else {
            const r = q / p;
            if (p < 0) {
                if (r > t1) return null;
                if (r > t0) t0 = r;
            } else {
                if (r < t0) return null;
                if (r < t1) t1 = r;
            }
        }
    }
    if (t1 < t0) return null;
    return [
        {x: p1.x + t0 * dx, y: p1.y + t0 * dy},
        {x: p1.x + t1 * dx, y: p1.y + t1 * dy},
    ];
}

/** 估算标签胶囊宽高（中文字符约占 1 个 charWidth，ASCII 占 0.62）。 */
function measureLabelSize(text: string, m: ThreadLabelMetrics): {width: number; height: number} {
    let units = 0;
    for (const ch of text) {
        units += ch.charCodeAt(0) > 127 ? 1 : 0.62;
    }
    const width = Math.max(m.height + 4, Math.ceil(units * m.charWidth + m.padX * 2));
    return {width, height: m.height};
}

/** 计算水平模式下某条边的最优水平走廊并登记轨道。 */
function pickHorizontalCorridor(
    corridors: readonly BandCorridor[],
    segL: number,
    segR: number,
    sy: number,
    ty: number,
    sourceExitX: number,
    targetEntryX: number,
    allCards: readonly ThreadCardNode[],
    excludeSceneIds: ReadonlySet<string>,
    vp: ThreadViewport,
    preferTop: boolean,
    margin: number,
): {corridor: BandCorridor; track: number; y: number} {
    const vpTop = vp.y + 2;
    const vpBottom = vp.y + vp.h - 2;
    let best: {corridor: BandCorridor; track: number; y: number; score: number} | null = null;

    for (const cor of corridors) {
        if (cor.capacity === 0) continue;
        const t = peekCorridorTrack(cor, segL, segR, margin);
        const y = corridorTrackCoord(cor, t, vpTop, vpBottom);
        const overflow = Math.max(0, t - (cor.capacity - 1));
        const hCross = countHorizontalCrossings(y, segL, segR, allCards, excludeSceneIds);
        const vCross =
            countVerticalCrossings(sourceExitX, sy, y, allCards, excludeSceneIds) +
            countVerticalCrossings(targetEntryX, y, ty, allCards, excludeSceneIds);
        const detour = Math.abs(sy - y) + Math.abs(ty - y);
        const topBias = preferTop && cor.kind === "top" ? -60 : preferTop && cor.kind === "between" ? -20 : 0;
        const crowdedPenalty = overflow * 4500 + t * 24;
        // 尽量偏好宽裕的行间/底带通道，少挤占极窄的顶缝
        const tightPenalty = cor.end - cor.start < 12 ? 90 : 0;
        const score = hCross * 2400 + vCross * 1600 + crowdedPenalty + detour + tightPenalty + topBias;
        if (!best || score < best.score) {
            best = {corridor: cor, track: t, y, score};
        }
    }

    const chosen = best ?? {
        corridor: corridors[0]!,
        track: peekCorridorTrack(corridors[0]!, segL, segR, margin),
        y: corridorTrackCoord(corridors[0]!, 0, vpTop, vpBottom),
    };
    commitCorridorTrack(chosen.corridor, chosen.track, segL, segR);
    return {corridor: chosen.corridor, track: chosen.track, y: chosen.y};
}

interface PendingCausal {
    readonly edge: ThreadCausalEdgeInput;
    readonly points: readonly ThreadPoint[];
    readonly d: string;
    readonly corridorId: string;
    readonly trackIndex: number;
    readonly span: number;
}

/**
 * 端口分散表：同一卡片同一侧多条边按对端坐标排序后均分锚点。
 * key 格式 `${sceneId}:${side}`。
 */
function buildPortOffsets(
    entries: readonly {
        readonly edgeKey: string;
        readonly role: "src" | "dst";
        readonly sceneId: string;
        readonly side: "left" | "right" | "top" | "bottom";
        readonly sortKey: number;
        readonly minCoord: number;
        readonly maxCoord: number;
        readonly preferred: number;
    }[],
    minSpacing: number,
): ReadonlyMap<string, number> {
    const groups = new Map<string, (typeof entries)[number][]>();
    for (const e of entries) {
        const gk = `${e.sceneId}:${e.side}`;
        const list = groups.get(gk) ?? [];
        list.push(e);
        groups.set(gk, list);
    }
    const out = new Map<string, number>();
    for (const list of groups.values()) {
        if (list.length === 1) {
            const only = list[0]!;
            out.set(`${only.edgeKey}:${only.role}`, roundCoord(clamp(only.preferred, only.minCoord, only.maxCoord)));
            continue;
        }
        list.sort((a, b) => a.sortKey - b.sortKey || a.edgeKey.localeCompare(b.edgeKey));
        const minC = Math.max(...list.map((x) => x.minCoord));
        const maxC = Math.min(...list.map((x) => x.maxCoord));
        const span = Math.max(0, maxC - minC);
        const step = list.length > 1 ? Math.min(minSpacing, span / (list.length - 1)) : 0;
        const total = step * (list.length - 1);
        const avgPref = list.reduce((s, x) => s + x.preferred, 0) / list.length;
        const start = clamp(avgPref - total / 2, minC, Math.max(minC, maxC - total));
        list.forEach((item, i) => {
            out.set(`${item.edgeKey}:${item.role}`, roundCoord(start + i * step));
        });
    }
    return out;
}

/** 为全部因果边计算无重叠、不出安全视窗的标签位置。 */
function placeCausalLabels(
    pending: readonly PendingCausal[],
    allCards: readonly ThreadCardNode[],
    sequencePaths: readonly RoutedSequencePath[],
    vp: ThreadViewport,
    reservedRects: readonly ThreadRect[],
    metrics: ThreadLabelMetrics,
): ReadonlyMap<string, RoutedCausalLabel | null> {
    const result = new Map<string, RoutedCausalLabel | null>();
    const placed: ThreadRect[] = [...reservedRects];

    const clipBounds: ThreadRect = {
        left: vp.x,
        top: vp.y,
        right: vp.x + vp.w,
        bottom: vp.y + vp.h,
    };

    // 预提取所有可见线段用于交叉罚分
    const otherPolylines = new Map<string, readonly ThreadPoint[]>();
    for (const p of pending) otherPolylines.set(p.edge.key, p.points);

    // 排序：倒因优先、高亮优先、短边优先（候选空间更少）
    const order = [...pending].sort((a, b) => {
        if (a.edge.inverted !== b.edge.inverted) return a.edge.inverted ? -1 : 1;
        if (a.edge.isHighlighted !== b.edge.isHighlighted) return a.edge.isHighlighted ? -1 : 1;
        if (a.span !== b.span) return a.span - b.span;
        return a.edge.key.localeCompare(b.edge.key);
    });

    const visibleCards = allCards.filter((c) => rectsOverlap(c.rect, clipBounds, 2));
    const sampleFractions = [0.5, 0.36, 0.64, 0.24, 0.76, 0.14, 0.86, 0.06, 0.94];

    for (const item of order) {
        const {width, height} = measureLabelSize(item.edge.label, metrics);
        const hw = width / 2;
        const hh = height / 2;
        const safeLeft = vp.x + metrics.edgeMargin + hw;
        const safeRight = vp.x + vp.w - metrics.edgeMargin - hw;
        const safeTop = vp.y + metrics.edgeMargin + hh;
        const safeBottom = vp.y + vp.h - metrics.edgeMargin - hh;
        if (safeRight < safeLeft || safeBottom < safeTop) {
            result.set(item.edge.key, null);
            continue;
        }

        // 收集该边裁剪到视窗后的可见线段
        const visSegs: {a: ThreadPoint; b: ThreadPoint; len: number; horiz: boolean}[] = [];
        for (let i = 0; i < item.points.length - 1; i += 1) {
            const clipped = clipSegmentToRect(item.points[i]!, item.points[i + 1]!, clipBounds);
            if (!clipped) continue;
            const [a, b] = clipped;
            const len = Math.hypot(b.x - a.x, b.y - a.y);
            if (len < 2) continue;
            visSegs.push({a, b, len, horiz: Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)});
        }

        const totalVisLen = visSegs.reduce((s, x) => s + x.len, 0);
        if (visSegs.length === 0 || totalVisLen < 8) {
            result.set(item.edge.key, null);
            continue;
        }

        // 最长可见段（水平略优先）作为主参考锚点
        const sortedSegs = [...visSegs].sort((a, b) => {
            const wa = a.len * (a.horiz ? 1.15 : 1);
            const wb = b.len * (b.horiz ? 1.15 : 1);
            return wb - wa;
        });
        const primary = sortedSegs[0]!;
        const prefAnchor: ThreadPoint = {
            x: (primary.a.x + primary.b.x) / 2,
            y: (primary.a.y + primary.b.y) / 2,
        };
        const clampedPref: ThreadPoint = {
            x: clamp(prefAnchor.x, safeLeft, safeRight),
            y: clamp(prefAnchor.y, safeTop, safeBottom),
        };

        // 构造候选点（去重）
        const candidates: {cx: number; cy: number; anchor: ThreadPoint}[] = [];
        const pushCand = (cx: number, cy: number, anchor: ThreadPoint) => {
            const x = roundCoord(clamp(cx, safeLeft, safeRight));
            const y = roundCoord(clamp(cy, safeTop, safeBottom));
            if (candidates.some((c) => Math.abs(c.cx - x) < 2 && Math.abs(c.cy - y) < 2)) return;
            candidates.push({cx: x, cy: y, anchor});
        };

        for (const seg of sortedSegs) {
            for (const f of sampleFractions) {
                const ax = seg.a.x + (seg.b.x - seg.a.x) * f;
                const ay = seg.a.y + (seg.b.y - seg.a.y) * f;
                const anchor = {x: roundCoord(ax), y: roundCoord(ay)};
                pushCand(ax, ay, anchor);
                // 沿法向微移一档，避开并行线或紧贴的卡片边
                if (seg.horiz) {
                    pushCand(ax, ay - (hh + 4), anchor);
                    pushCand(ax, ay + (hh + 4), anchor);
                } else {
                    pushCand(ax + (hw + 4), ay, anchor);
                    pushCand(ax - (hw + 4), ay, anchor);
                }
            }
        }

        // 额外绕主锚点做一圈偏移候选
        const stepX = width + metrics.minGap;
        const stepY = height + metrics.minGap;
        for (const dy of [0, -stepY, stepY, -stepY * 2, stepY * 2]) {
            for (const dx of [0, -stepX * 0.6, stepX * 0.6, -stepX, stepX]) {
                pushCand(clampedPref.x + dx, clampedPref.y + dy, prefAnchor);
            }
        }

        const isHardValid = (cx: number, cy: number): boolean => {
            if (cx < safeLeft - 0.01 || cx > safeRight + 0.01 || cy < safeTop - 0.01 || cy > safeBottom + 0.01) {
                return false;
            }
            const box: ThreadRect = {left: cx - hw, top: cy - hh, right: cx + hw, bottom: cy + hh};
            for (const p of placed) {
                if (rectsOverlap(box, p, metrics.minGap)) return false;
            }
            return true;
        };

        const labelArea = Math.max(1, width * height);
        const scoreCandidate = (cand: {cx: number; cy: number; anchor: ThreadPoint}): number => {
            const box: ThreadRect = {left: cand.cx - hw, top: cand.cy - hh, right: cand.cx + hw, bottom: cand.cy + hh};
            let penalty = 0;

            // 惩罚压住卡片正文（卡片内部比边沿权重更高）
            for (const c of visibleCards) {
                const area = rectOverlapArea(box, c.rect);
                if (area <= 0) continue;
                penalty += (area / labelArea) * 1400;
                const bodyRect: ThreadRect = {
                    left: c.rect.left + 8,
                    top: c.rect.top + 8,
                    right: Math.max(c.rect.left + 8, c.rect.right - 8),
                    bottom: Math.max(c.rect.top + 8, c.rect.bottom - 8),
                };
                const innerArea = rectOverlapArea(box, bodyRect);
                if (innerArea > 0) penalty += (innerArea / labelArea) * 900;
            }

            // 惩罚压住其它因果边
            for (const [k, pts] of otherPolylines) {
                if (k === item.edge.key) continue;
                for (let i = 0; i < pts.length - 1; i += 1) {
                    if (clipSegmentToRect(pts[i]!, pts[i + 1]!, box) !== null) {
                        penalty += 140;
                        break;
                    }
                }
            }

            // 轻微惩罚压住讲述序穿线
            for (const seq of sequencePaths) {
                for (let i = 0; i < seq.points.length - 1; i += 1) {
                    if (clipSegmentToRect(seq.points[i]!, seq.points[i + 1]!, box) !== null) {
                        penalty += 45;
                        break;
                    }
                }
            }

            const offPath = Math.hypot(cand.cx - cand.anchor.x, cand.cy - cand.anchor.y);
            const distPref = Math.hypot(cand.cx - clampedPref.x, cand.cy - clampedPref.y);
            penalty += offPath * 1.4 + distPref * 0.25;
            return penalty;
        };

        let chosen: {cx: number; cy: number; anchor: ThreadPoint; score: number} | null = null;
        for (const cand of candidates) {
            if (!isHardValid(cand.cx, cand.cy)) continue;
            const score = scoreCandidate(cand);
            if (!chosen || score < chosen.score) {
                chosen = {...cand, score};
            }
        }

        // 兜底：若局部候选全被占满，按距主锚点由近到远扫描整个安全视窗离散网格
        if (!chosen) {
            const gx = Math.max(16, Math.round((width + metrics.minGap) * 0.5));
            const gy = Math.max(14, Math.round((height + metrics.minGap) * 0.5));
            for (let y = safeTop; y <= safeBottom + 0.01; y += gy) {
                const cy = roundCoord(Math.min(y, safeBottom));
                for (let x = safeLeft; x <= safeRight + 0.01; x += gx) {
                    const cx = roundCoord(Math.min(x, safeRight));
                    if (!isHardValid(cx, cy)) continue;
                    const score = scoreCandidate({cx, cy, anchor: prefAnchor});
                    if (!chosen || score < chosen.score) {
                        chosen = {cx, cy, anchor: prefAnchor, score};
                    }
                }
            }
        }

        if (!chosen) {
            result.set(item.edge.key, null);
            continue;
        }

        placed.push({
            left: chosen.cx - hw,
            top: chosen.cy - hh,
            right: chosen.cx + hw,
            bottom: chosen.cy + hh,
        });

        // 偏离原路径锚点较远时画一条短引线连回可见锚点
        const visAnchor: ThreadPoint = {
            x: roundCoord(clamp(chosen.anchor.x, vp.x + 2, vp.x + vp.w - 2)),
            y: roundCoord(clamp(chosen.anchor.y, vp.y + 2, vp.y + vp.h - 2)),
        };
        const dx = chosen.cx - visAnchor.x;
        const dy = chosen.cy - visAnchor.y;
        const dist = Math.hypot(dx, dy);
        let leaderD: string | null = null;
        if (dist > Math.max(hw, hh) + 10) {
            leaderD = `M ${roundCoord(chosen.cx)} ${roundCoord(chosen.cy)} L ${visAnchor.x} ${visAnchor.y}`;
        }

        result.set(item.edge.key, {
            cx: chosen.cx,
            cy: chosen.cy,
            width,
            height,
            text: item.edge.label,
            leaderD,
        });
    }

    return result;
}

/**
 * 纯函数入口：根据视窗、全部可见卡片矩形、讲述序边与因果边，计算无重叠走线与标签位置。
 */
export function routePlotlineThread(input: ThreadRoutingInput): ThreadRoutingResult {
    const {mode, viewport: vp, cards, sequencePairs, causalEdges} = input;
    const hasVerticalPovRail = Boolean(input.hasVerticalPovRail);
    const reservedRects = input.reservedRects ?? [];
    const metrics: ThreadLabelMetrics = {...DEFAULT_LABEL_METRICS, ...input.labelMetrics};

    if (vp.w <= 0 || vp.h <= 0 || cards.length === 0) {
        return {sequences: [], dots: [], causals: []};
    }

    const cardByKey = new Map<string, ThreadCardNode>();
    const primaryByScene = new Map<string, ThreadCardNode>();
    for (const c of cards) {
        cardByKey.set(c.key, c);
        if (!primaryByScene.has(c.sceneId)) {
            primaryByScene.set(c.sceneId, c);
        }
    }

    const isHorizontal = mode === "h-single" || mode === "h-lanes";
    const vpLeft = vp.x;
    const vpRight = vp.x + vp.w;
    const vpTop = vp.y;
    const vpBottom = vp.y + vp.h;

    const hCorridors = isHorizontal ? buildHorizontalCorridors(mode, cards, vp, 8) : [];
    const vGutters = new VerticalGutterPool(6);

    // 纵向单轴的左右外侧走线走廊
    let vRightCorridor: BandCorridor | null = null;
    let vLeftCorridor: BandCorridor | null = null;
    if (!isHorizontal) {
        const visibleCards = cards.filter((c) => c.rect.bottom > vpTop - 160 && c.rect.top < vpBottom + 160);
        const maxR = visibleCards.length > 0 ? Math.max(...visibleCards.map((c) => c.rect.right)) : vpRight - 48;
        const minL = visibleCards.length > 0 ? Math.min(...visibleCards.map((c) => c.rect.left)) : vpLeft + 24;
        const rightStart = Math.min(vpRight - 10, maxR + (hasVerticalPovRail ? 14 : 12));
        vRightCorridor = makeCorridor("v-right", "side", rightStart, Math.max(rightStart, vpRight - 8), 10);
        if (!hasVerticalPovRail && minL - vpLeft >= 18) {
            vLeftCorridor = makeCorridor("v-left", "top", vpLeft + 6, minL - 10, 9);
        }
    }

    // ---- 第一层：讲述顺序穿线（走卡间/列间/行间空隙，优先占独立轨） ----
    const sequences: RoutedSequencePath[] = [];
    const dots: RoutedNodeDot[] = [];
    const dotSeen = new Set<string>();
    const pushDot = (key: string, p: ThreadPoint) => {
        if (dotSeen.has(key)) return;
        dotSeen.add(key);
        dots.push({key, x: roundCoord(p.x), y: roundCoord(p.y)});
    };

    const visibleSeqPairs: {pair: ThreadSequenceEdge; a: ThreadCardNode; b: ThreadCardNode; span: number}[] = [];
    for (const pair of sequencePairs) {
        const a = cardByKey.get(pair.fromKey);
        const b = cardByKey.get(pair.toKey);
        if (!a || !b) continue;
        if (isHorizontal) {
            if (a.rect.right < vpLeft - 100 && b.rect.right < vpLeft - 100) continue;
            if (a.rect.left > vpRight + 100 && b.rect.left > vpRight + 100) continue;
            visibleSeqPairs.push({pair, a, b, span: Math.abs(b.rect.left - a.rect.left)});
        } else {
            if (a.rect.bottom < vpTop - 100 && b.rect.bottom < vpTop - 100) continue;
            if (a.rect.top > vpBottom + 100 && b.rect.top > vpBottom + 100) continue;
            visibleSeqPairs.push({pair, a, b, span: Math.abs(b.rect.top - a.rect.top)});
        }
    }
    visibleSeqPairs.sort((x, y) => x.span - y.span || x.pair.key.localeCompare(y.pair.key));

    for (const {pair, a, b} of visibleSeqPairs) {
        const exclude = new Set([a.sceneId, b.sceneId]);
        let points: ThreadPoint[];
        let startKey: string;
        let endKey: string;

        if (isHorizontal) {
            const sameCol = mode === "h-single" && a.chapterId === b.chapterId;
            if (sameCol) {
                const gapY = b.rect.top - a.rect.bottom;
                if (gapY >= -2 && gapY <= 22) {
                    const x = roundCoord(Math.min(a.rect.left, b.rect.left) + 22);
                    const start = {x, y: roundCoord(a.rect.bottom)};
                    const end = {x, y: roundCoord(b.rect.top - 2)};
                    points = [start, end];
                    startKey = `${a.key}-b`;
                    endKey = `${b.key}-t`;
                } else {
                    const gap = findAdjacentVerticalGap(a, "right", cards);
                    const sy = roundCoord(a.rect.top + Math.min(20, rectHeight(a.rect) * 0.35));
                    const ty = roundCoord(b.rect.top + Math.min(20, rectHeight(b.rect) * 0.35));
                    const gx = vGutters.allocate(gap.low, gap.high, sy, ty, vpLeft, vpRight, 5);
                    points = [
                        {x: roundCoord(a.rect.right), y: sy},
                        {x: gx, y: sy},
                        {x: gx, y: ty},
                        {x: roundCoord(b.rect.right + 2), y: ty},
                    ];
                    startKey = `${a.key}-sr`;
                    endKey = `${b.key}-sr`;
                }
            } else {
                const sy = roundCoord(a.rect.top + Math.min(20, rectHeight(a.rect) * 0.32));
                const ty = roundCoord(b.rect.top + Math.min(20, rectHeight(b.rect) * 0.32));
                const sx = roundCoord(a.rect.right);
                const tx = roundCoord(b.rect.left - 2);
                const adjacent = isHorizontallyAdjacent(a, b, cards) && b.rect.left > a.rect.right;

                if (adjacent) {
                    const gx = vGutters.allocate(a.rect.right + 3, b.rect.left - 3, sy, ty, vpLeft, vpRight, 5);
                    points =
                        Math.abs(sy - ty) <= 1
                            ? [
                                  {x: sx, y: sy},
                                  {x: tx, y: ty},
                              ]
                            : [
                                  {x: sx, y: sy},
                                  {x: gx, y: sy},
                                  {x: gx, y: ty},
                                  {x: tx, y: ty},
                              ];
                } else {
                    const directClear =
                        b.rect.left > a.rect.right &&
                        Math.abs(sy - ty) <= 2 &&
                        countHorizontalCrossings(sy, sx, tx, cards, exclude) === 0;
                    if (directClear) {
                        points = [
                            {x: sx, y: sy},
                            {x: tx, y: ty},
                        ];
                    } else {
                        const exitGap = findAdjacentVerticalGap(a, "right", cards);
                        const entryGap = findAdjacentVerticalGap(b, "left", cards);
                        const approxExitX = (exitGap.low + exitGap.high) / 2;
                        const approxEntryX = (entryGap.low + entryGap.high) / 2;
                        const picked = pickHorizontalCorridor(
                            hCorridors,
                            Math.min(approxExitX, approxEntryX),
                            Math.max(approxExitX, approxEntryX),
                            sy,
                            ty,
                            approxExitX,
                            approxEntryX,
                            cards,
                            exclude,
                            vp,
                            false,
                            8,
                        );
                        const gx1 = vGutters.allocate(exitGap.low, exitGap.high, sy, picked.y, vpLeft, vpRight, 4);
                        const gx2 = vGutters.allocate(entryGap.low, entryGap.high, picked.y, ty, vpLeft, vpRight, 4);
                        points = [
                            {x: sx, y: sy},
                            {x: gx1, y: sy},
                            {x: gx1, y: picked.y},
                            {x: gx2, y: picked.y},
                            {x: gx2, y: ty},
                            {x: tx, y: ty},
                        ];
                    }
                }
                startKey = `${a.key}-r`;
                endKey = `${b.key}-l`;
            }
        } else {
            const gapY = b.rect.top - a.rect.bottom;
            if (gapY >= -2 && gapY <= 28) {
                const x = roundCoord(a.rect.left + 18);
                points = [
                    {x, y: roundCoord(a.rect.bottom)},
                    {x, y: roundCoord(b.rect.top - 2)},
                ];
                startKey = `${a.key}-vb`;
                endKey = `${b.key}-vt`;
            } else if (vLeftCorridor) {
                const sy = roundCoord(a.rect.top + Math.min(20, rectHeight(a.rect) * 0.35));
                const ty = roundCoord(b.rect.top + Math.min(20, rectHeight(b.rect) * 0.35));
                const t = peekCorridorTrack(vLeftCorridor, sy, ty, 6);
                commitCorridorTrack(vLeftCorridor, t, sy, ty);
                const lx = corridorTrackCoord(vLeftCorridor, t, vpLeft, vpRight);
                points = [
                    {x: roundCoord(a.rect.left), y: sy},
                    {x: lx, y: sy},
                    {x: lx, y: ty},
                    {x: roundCoord(b.rect.left - 2), y: ty},
                ];
                startKey = `${a.key}-vl`;
                endKey = `${b.key}-vl`;
            } else {
                const sy = roundCoord(a.rect.top + Math.min(20, rectHeight(a.rect) * 0.35));
                const ty = roundCoord(b.rect.top + Math.min(20, rectHeight(b.rect) * 0.35));
                const rc = vRightCorridor!;
                const t = peekCorridorTrack(rc, sy, ty, 6);
                commitCorridorTrack(rc, t, sy, ty);
                const rx = corridorTrackCoord(rc, t, vpLeft, vpRight);
                points = [
                    {x: roundCoord(a.rect.right), y: sy},
                    {x: rx, y: sy},
                    {x: rx, y: ty},
                    {x: roundCoord(b.rect.right + 2), y: ty},
                ];
                startKey = `${a.key}-vr`;
                endKey = `${b.key}-vr`;
            }
        }

        const startDot = points[0]!;
        const endDot = points[points.length - 1]!;
        pushDot(startKey, startDot);
        pushDot(endKey, endDot);
        sequences.push({
            key: pair.key,
            d: buildRoundedOrthogonalPath(points, 6),
            points,
            startDot,
            endDot,
        });
    }

    // ---- 第二层：因果边（端口分散 + 跨度升序区间着色分轨） ----
    const visibleCausals: {
        edge: ThreadCausalEdgeInput;
        s: ThreadCardNode;
        t: ThreadCardNode;
        span: number;
        sameCol: boolean;
        forward: boolean;
        adjacent: boolean;
    }[] = [];

    for (const edge of causalEdges) {
        const s = primaryByScene.get(edge.sourceId);
        const t = primaryByScene.get(edge.targetId);
        if (!s || !t || s.key === t.key) continue;
        if (isHorizontal) {
            if (s.rect.right < vpLeft - 120 && t.rect.right < vpLeft - 120) continue;
            if (s.rect.left > vpRight + 120 && t.rect.left > vpRight + 120) continue;
            const sameCol = mode === "h-single" && s.chapterId === t.chapterId;
            const forward = t.rect.left >= s.rect.left;
            const adjacent = !sameCol && isHorizontallyAdjacent(s, t, cards);
            visibleCausals.push({
                edge,
                s,
                t,
                span: sameCol ? Math.abs(t.rect.top - s.rect.top) : Math.abs(t.rect.left - s.rect.left),
                sameCol,
                forward,
                adjacent,
            });
        } else {
            if (s.rect.bottom < vpTop - 120 && t.rect.bottom < vpTop - 120) continue;
            if (s.rect.top > vpBottom + 120 && t.rect.top > vpBottom + 120) continue;
            visibleCausals.push({
                edge,
                s,
                t,
                span: Math.abs(t.rect.top - s.rect.top),
                sameCol: true,
                forward: t.rect.top >= s.rect.top,
                adjacent: false,
            });
        }
    }

    visibleCausals.sort((a, b) => {
        if (a.span !== b.span) return a.span - b.span;
        if (a.edge.inverted !== b.edge.inverted) return a.edge.inverted ? -1 : 1;
        return a.edge.key.localeCompare(b.edge.key);
    });

    // 收集端口分散请求
    const portRequests: {
        edgeKey: string;
        role: "src" | "dst";
        sceneId: string;
        side: "left" | "right" | "top" | "bottom";
        sortKey: number;
        minCoord: number;
        maxCoord: number;
        preferred: number;
    }[] = [];

    for (const item of visibleCausals) {
        const {edge, s, t, sameCol, forward} = item;
        if (isHorizontal) {
            if (sameCol) {
                const sh = rectHeight(s.rect);
                const th = rectHeight(t.rect);
                portRequests.push(
                    {
                        edgeKey: edge.key,
                        role: "src",
                        sceneId: s.sceneId,
                        side: "right",
                        sortKey: t.rect.top,
                        minCoord: s.rect.top + Math.min(28, sh * 0.4),
                        maxCoord: s.rect.bottom - Math.min(12, sh * 0.18),
                        preferred: s.rect.top + sh * 0.62,
                    },
                    {
                        edgeKey: edge.key,
                        role: "dst",
                        sceneId: t.sceneId,
                        side: "right",
                        sortKey: s.rect.top,
                        minCoord: t.rect.top + Math.min(24, th * 0.35),
                        maxCoord: t.rect.bottom - Math.min(14, th * 0.2),
                        preferred: t.rect.top + th * 0.48,
                    },
                );
            } else {
                const sSide: "left" | "right" = forward ? "right" : "left";
                const tSide: "left" | "right" = forward ? "left" : "right";
                const sh = rectHeight(s.rect);
                const th = rectHeight(t.rect);
                // 与讲述序穿线（偏卡片顶部 ~0.32）错开，因果边偏中下（倒因偏上沿）
                const sPref = edge.inverted ? s.rect.top + Math.min(14, sh * 0.2) : s.rect.top + Math.max(28, sh * 0.62);
                const tPref = edge.inverted ? t.rect.top + Math.min(14, th * 0.2) : t.rect.top + Math.max(28, th * 0.62);
                portRequests.push(
                    {
                        edgeKey: edge.key,
                        role: "src",
                        sceneId: s.sceneId,
                        side: sSide,
                        sortKey: t.rect.top + (edge.inverted ? -1000 : 0),
                        minCoord: s.rect.top + 10,
                        maxCoord: Math.max(s.rect.top + 10, s.rect.bottom - 10),
                        preferred: sPref,
                    },
                    {
                        edgeKey: edge.key,
                        role: "dst",
                        sceneId: t.sceneId,
                        side: tSide,
                        sortKey: s.rect.top + (edge.inverted ? -1000 : 0),
                        minCoord: t.rect.top + 10,
                        maxCoord: Math.max(t.rect.top + 10, t.rect.bottom - 10),
                        preferred: tPref,
                    },
                );
            }
        } else {
            const sh = rectHeight(s.rect);
            const th = rectHeight(t.rect);
            portRequests.push(
                {
                    edgeKey: edge.key,
                    role: "src",
                    sceneId: s.sceneId,
                    side: "right",
                    sortKey: t.rect.top,
                    minCoord: s.rect.top + 12,
                    maxCoord: Math.max(s.rect.top + 12, s.rect.bottom - 12),
                    preferred: s.rect.top + sh * 0.62,
                },
                {
                    edgeKey: edge.key,
                    role: "dst",
                    sceneId: t.sceneId,
                    side: "right",
                    sortKey: s.rect.top,
                    minCoord: t.rect.top + 12,
                    maxCoord: Math.max(t.rect.top + 12, t.rect.bottom - 12),
                    preferred: t.rect.top + th * 0.42,
                },
            );
        }
    }

    const ports = buildPortOffsets(portRequests, 11);
    const pendingCausals: PendingCausal[] = [];

    for (const item of visibleCausals) {
        const {edge, s, t, sameCol, forward, adjacent, span} = item;
        const exclude = new Set([s.sceneId, t.sceneId]);
        let points: ThreadPoint[];
        let corridorId = "direct";
        let trackIndex = 0;

        if (isHorizontal) {
            if (sameCol) {
                const sy = ports.get(`${edge.key}:src`) ?? roundCoord(s.rect.top + rectHeight(s.rect) * 0.6);
                const ty = ports.get(`${edge.key}:dst`) ?? roundCoord(t.rect.top + rectHeight(t.rect) * 0.45);
                const gap = findAdjacentVerticalGap(s, "right", cards);
                const gx = vGutters.allocate(gap.low, gap.high, sy, ty, vpLeft, vpRight, 7);
                points = [
                    {x: roundCoord(s.rect.right), y: sy},
                    {x: gx, y: sy},
                    {x: gx, y: ty},
                    {x: roundCoord(t.rect.right + 3), y: ty},
                ];
                corridorId = `same-col-${s.chapterId}`;
            } else if (adjacent && !edge.inverted) {
                const sy = ports.get(`${edge.key}:src`) ?? roundCoord(s.rect.top + rectHeight(s.rect) * 0.62);
                const ty = ports.get(`${edge.key}:dst`) ?? roundCoord(t.rect.top + rectHeight(t.rect) * 0.62);
                const sx = roundCoord(forward ? s.rect.right : s.rect.left);
                const tx = roundCoord(forward ? t.rect.left - 3 : t.rect.right + 3);
                const lowX = forward ? s.rect.right + 3 : t.rect.right + 3;
                const highX = forward ? t.rect.left - 3 : s.rect.left - 3;
                const gx = vGutters.allocate(lowX, highX, sy, ty, vpLeft, vpRight, 7);
                points =
                    Math.abs(sy - ty) <= 1
                        ? [
                              {x: sx, y: sy},
                              {x: tx, y: ty},
                          ]
                        : [
                              {x: sx, y: sy},
                              {x: gx, y: sy},
                              {x: gx, y: ty},
                              {x: tx, y: ty},
                          ];
                corridorId = `adj-${Math.round((lowX + highX) / 2)}`;
            } else if (edge.inverted && hCorridors.some((c) => c.kind === "top" && c.capacity > 0)) {
                // 倒因优先走顶缘水平通道（从源卡顶缘偏左/右引出到目标卡顶缘），既醒目又在源卡靠近左缘时留出足够可见水平段放标签
                const sTopX = roundCoord(
                    clamp(
                        forward ? s.rect.right - 36 : s.rect.left + Math.min(72, Math.max(0, s.rect.right - s.rect.left) * 0.36),
                        s.rect.left + 18,
                        s.rect.right - 18,
                    ),
                );
                const tTopX = roundCoord(
                    clamp(
                        forward ? t.rect.left + Math.min(72, Math.max(0, t.rect.right - t.rect.left) * 0.36) : t.rect.right - 36,
                        t.rect.left + 18,
                        t.rect.right - 18,
                    ),
                );
                const sy = roundCoord(s.rect.top);
                const ty = roundCoord(t.rect.top - 3);
                const picked = pickHorizontalCorridor(
                    hCorridors,
                    Math.min(sTopX, tTopX),
                    Math.max(sTopX, tTopX),
                    sy,
                    ty,
                    sTopX,
                    tTopX,
                    cards,
                    exclude,
                    vp,
                    true,
                    12,
                );
                corridorId = picked.corridor.id;
                trackIndex = picked.track;
                if (picked.y <= Math.min(sy, ty)) {
                    points = [
                        {x: sTopX, y: sy},
                        {x: sTopX, y: picked.y},
                        {x: tTopX, y: picked.y},
                        {x: tTopX, y: ty},
                    ];
                } else {
                    // 顶带不可达（卡片在下行）时从侧边进所选行间通道，避免竖直穿卡
                    const exitSide: "left" | "right" = forward ? "right" : "left";
                    const entrySide: "left" | "right" = forward ? "left" : "right";
                    const sSideY = ports.get(`${edge.key}:src`) ?? roundCoord(s.rect.top + 14);
                    const tSideY = ports.get(`${edge.key}:dst`) ?? roundCoord(t.rect.top + 14);
                    const exitGap = findAdjacentVerticalGap(s, exitSide, cards);
                    const entryGap = findAdjacentVerticalGap(t, entrySide, cards);
                    const gx1 = vGutters.allocate(exitGap.low, exitGap.high, sSideY, picked.y, vpLeft, vpRight, 6);
                    const gx2 = vGutters.allocate(entryGap.low, entryGap.high, picked.y, tSideY, vpLeft, vpRight, 6);
                    points = [
                        {x: roundCoord(forward ? s.rect.right : s.rect.left), y: sSideY},
                        {x: gx1, y: sSideY},
                        {x: gx1, y: picked.y},
                        {x: gx2, y: picked.y},
                        {x: gx2, y: tSideY},
                        {x: roundCoord(forward ? t.rect.left - 3 : t.rect.right + 3), y: tSideY},
                    ];
                }
            } else {
                const exitSide: "left" | "right" = forward ? "right" : "left";
                const entrySide: "left" | "right" = forward ? "left" : "right";
                const sy = ports.get(`${edge.key}:src`) ?? roundCoord(s.rect.top + rectHeight(s.rect) * 0.62);
                const ty = ports.get(`${edge.key}:dst`) ?? roundCoord(t.rect.top + rectHeight(t.rect) * 0.62);
                const sx = roundCoord(forward ? s.rect.right : s.rect.left);
                const tx = roundCoord(forward ? t.rect.left - 3 : t.rect.right + 3);
                const exitGap = findAdjacentVerticalGap(s, exitSide, cards);
                const entryGap = findAdjacentVerticalGap(t, entrySide, cards);
                const approxX1 = (exitGap.low + exitGap.high) / 2;
                const approxX2 = (entryGap.low + entryGap.high) / 2;
                const picked = pickHorizontalCorridor(
                    hCorridors,
                    Math.min(approxX1, approxX2),
                    Math.max(approxX1, approxX2),
                    sy,
                    ty,
                    approxX1,
                    approxX2,
                    cards,
                    exclude,
                    vp,
                    edge.inverted,
                    12,
                );
                const gx1 = vGutters.allocate(exitGap.low, exitGap.high, sy, picked.y, vpLeft, vpRight, 6);
                const gx2 = vGutters.allocate(entryGap.low, entryGap.high, picked.y, ty, vpLeft, vpRight, 6);
                corridorId = picked.corridor.id;
                trackIndex = picked.track;
                points = [
                    {x: sx, y: sy},
                    {x: gx1, y: sy},
                    {x: gx1, y: picked.y},
                    {x: gx2, y: picked.y},
                    {x: gx2, y: ty},
                    {x: tx, y: ty},
                ];
            }
        } else {
            const sy = ports.get(`${edge.key}:src`) ?? roundCoord(s.rect.top + rectHeight(s.rect) * 0.6);
            const ty = ports.get(`${edge.key}:dst`) ?? roundCoord(t.rect.top + rectHeight(t.rect) * 0.4);
            const rc = vRightCorridor!;
            const tr = peekCorridorTrack(rc, sy, ty, 12);
            if (tr >= rc.capacity && vLeftCorridor && peekCorridorTrack(vLeftCorridor, sy, ty, 12) < vLeftCorridor.capacity) {
                const tl = peekCorridorTrack(vLeftCorridor, sy, ty, 12);
                commitCorridorTrack(vLeftCorridor, tl, sy, ty);
                const lx = corridorTrackCoord(vLeftCorridor, tl, vpLeft, vpRight);
                corridorId = vLeftCorridor.id;
                trackIndex = tl;
                points = [
                    {x: roundCoord(s.rect.left), y: sy},
                    {x: lx, y: sy},
                    {x: lx, y: ty},
                    {x: roundCoord(t.rect.left - 3), y: ty},
                ];
            } else {
                commitCorridorTrack(rc, tr, sy, ty);
                const rx = corridorTrackCoord(rc, tr, vpLeft, vpRight);
                corridorId = rc.id;
                trackIndex = tr;
                points = [
                    {x: roundCoord(s.rect.right), y: sy},
                    {x: rx, y: sy},
                    {x: rx, y: ty},
                    {x: roundCoord(t.rect.right + 3), y: ty},
                ];
            }
        }

        pendingCausals.push({
            edge,
            points,
            d: buildRoundedOrthogonalPath(points, 7),
            corridorId,
            trackIndex,
            span,
        });
    }

    // ---- 第三层：标签碰撞避让与视窗安全裁剪 ----
    const labelMap = placeCausalLabels(pendingCausals, cards, sequences, vp, reservedRects, metrics);
    const causals: RoutedCausalPath[] = pendingCausals.map((item) => ({
        key: item.edge.key,
        d: item.d,
        points: item.points,
        label: labelMap.get(item.edge.key) ?? null,
        inverted: item.edge.inverted,
        crossWorld: item.edge.crossWorld,
        isHighlighted: item.edge.isHighlighted,
        corridorId: item.corridorId,
        trackIndex: item.trackIndex,
    }));

    return {sequences, dots, causals};
}
