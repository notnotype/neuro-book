/**
 * Agent 标注标签自动避让算法（t27 阶段 3，纯函数零 DOM 依赖）：
 * - 硬约束：任意两个已摆放标签互不重叠（留出视觉间距），且全部落在图片画布范围内不越界；
 * - 软目标：尽量贴近各自所属的框，尽量不压住自己框内内容，尽量不压住别的框；
 * - 窄图或高密度区当完整文字放不下时，单个标签自动降级为紧凑编号（如“红7”），避免硬挤重叠；
 * - 标签被迫移离所属框超过阈值时，计算一条从标签边缘指向框边缘的细引线坐标。
 */

export type LayoutRect = {
    x: number;
    y: number;
    w: number;
    h: number;
};

export type LabelLayoutItem = {
    id: string;
    box: LayoutRect;
    fullWidth: number;
    compactWidth: number;
    height: number;
};

export type LeaderSegment = {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
};

export type PlacedLabel = {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    compact: boolean;
    leader: LeaderSegment | null;
    /** 标签被迫压在框内或宽横条的上下紧邻文字区，未能落到无字留白侧时为 true，供放大看图降为半透明悬停变实。 */
    overlapsContent: boolean;
};

export type LayoutOptions = {
    /** 旁边是否有完整文字列表：有列表时窄图可更果断降级紧凑编号，无列表时尽量保住完整短标签。 */
    hasList?: boolean;
};

const EDGE_PAD = 2;
const LABEL_GAP = 4;
const LABEL_MARGIN = 3;
const LEADER_THRESHOLD_PX = 14;

function clamp(value: number, min: number, max: number): number {
    if (max < min) return min;
    return Math.min(max, Math.max(min, value));
}

function rectsOverlap(a: LayoutRect, b: LayoutRect, margin: number): boolean {
    return a.x < b.x + b.w + margin && a.x + a.w + margin > b.x && a.y < b.y + b.h + margin && a.y + a.h + margin > b.y;
}

function intersectionArea(a: LayoutRect, b: LayoutRect): number {
    const x1 = Math.max(a.x, b.x);
    const y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.w, b.x + b.w);
    const y2 = Math.min(a.y + a.h, b.y + b.h);
    return x2 > x1 && y2 > y1 ? (x2 - x1) * (y2 - y1) : 0;
}

/** 两个矩形之间的最短欧氏距离（相交或接触为 0）。 */
function rectDistance(a: LayoutRect, b: LayoutRect): number {
    const dx = Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w));
    const dy = Math.max(0, b.y - (a.y + a.h), a.y - (b.y + b.h));
    return Math.hypot(dx, dy);
}

/** 从标签边缘中点连向目标框最近边点的引线。 */
function computeLeader(label: LayoutRect, box: LayoutRect): LeaderSegment | null {
    if (rectDistance(label, box) < LEADER_THRESHOLD_PX) return null;
    const lcx = label.x + label.w / 2;
    const lcy = label.y + label.h / 2;
    const tx = clamp(lcx, box.x, box.x + box.w);
    const ty = clamp(lcy, box.y, box.y + box.h);
    const fx = clamp(tx, label.x, label.x + label.w);
    const fy = clamp(ty, label.y, label.y + label.h);
    return {x1: Math.round(fx * 10) / 10, y1: Math.round(fy * 10) / 10, x2: Math.round(tx * 10) / 10, y2: Math.round(ty * 10) / 10};
}

function generateCandidates(box: LayoutRect, lw: number, lh: number, W: number, H: number): LayoutRect[] {
    const maxX = Math.max(EDGE_PAD, W - lw - EDGE_PAD);
    const maxY = Math.max(EDGE_PAD, H - lh - EDGE_PAD);
    const raw: Array<[number, number]> = [
        // 1. 框外四边紧贴（不压框内内容）
        [box.x, box.y - lh - LABEL_GAP],
        [box.x + box.w - lw, box.y - lh - LABEL_GAP],
        [box.x + (box.w - lw) / 2, box.y - lh - LABEL_GAP],
        [box.x, box.y + box.h + LABEL_GAP],
        [box.x + box.w - lw, box.y + box.h + LABEL_GAP],
        [box.x + (box.w - lw) / 2, box.y + box.h + LABEL_GAP],
        [box.x + box.w + LABEL_GAP, box.y + (box.h - lh) / 2],
        [box.x + box.w + LABEL_GAP, box.y],
        [box.x + box.w + LABEL_GAP, box.y + box.h - lh],
        [box.x - lw - LABEL_GAP, box.y + (box.h - lh) / 2],
        [box.x - lw - LABEL_GAP, box.y],
        [box.x - lw - LABEL_GAP, box.y + box.h - lh],
        // 2. 框外微调（错开相邻同行/同列标签）
        [box.x + box.w + LABEL_GAP, box.y - lh - LABEL_GAP],
        [box.x - lw - LABEL_GAP, box.y - lh - LABEL_GAP],
        [box.x + box.w + LABEL_GAP, box.y + box.h + LABEL_GAP],
        [box.x - lw - LABEL_GAP, box.y + box.h + LABEL_GAP],
        [box.x, box.y - 2 * (lh + LABEL_GAP)],
        [box.x, box.y + box.h + lh + 2 * LABEL_GAP],
        [box.x + box.w - lw, box.y - 2 * (lh + LABEL_GAP)],
        [box.x + box.w - lw, box.y + box.h + lh + 2 * LABEL_GAP],
        // 3. 框内四角与右侧中位（大框如整块主区域优先留在框角）
        [box.x + box.w - lw - 6, box.y + 6],
        [box.x + box.w - lw - 6, box.y + box.h - lh - 6],
        [box.x + 6, box.y + 6],
        [box.x + 6, box.y + box.h - lh - 6],
        [box.x + box.w - lw - 6, box.y + (box.h - lh) / 2],
    ];

    const dedup = new Set<string>();
    const out: LayoutRect[] = [];
    for (const [rx, ry] of raw) {
        // 先保留未夹紧前落画布内的精确位置，也接受轻度夹紧贴边的位置。
        const x = Math.round(clamp(rx, EDGE_PAD, maxX));
        const y = Math.round(clamp(ry, EDGE_PAD, maxY));
        const key = `${x},${y}`;
        if (dedup.has(key)) continue;
        dedup.add(key);
        out.push({x, y, w: lw, h: lh});
    }
    return out;
}

function spiralScan(box: LayoutRect, lw: number, lh: number, W: number, H: number, placed: readonly LayoutRect[], margin: number, stepX: number, stepY: number, maxDist: number): LayoutRect[] {
    const maxX = Math.max(EDGE_PAD, W - lw - EDGE_PAD);
    const maxY = Math.max(EDGE_PAD, H - lh - EDGE_PAD);
    const out: LayoutRect[] = [];
    for (let y = EDGE_PAD; y <= maxY; y += stepY) {
        for (let x = EDGE_PAD; x <= maxX; x += stepX) {
            const candidate: LayoutRect = {x, y, w: lw, h: lh};
            if (maxDist < Infinity && rectDistance(candidate, box) > maxDist) continue;
            if (placed.some((other) => rectsOverlap(candidate, other, margin))) continue;
            out.push(candidate);
        }
    }
    return out;
}

/**
 * 为单张图上的全部可见 Agent 标注计算互不重叠的标签坐标。
 */
export function layoutMarkLabels(
    width: number,
    height: number,
    items: readonly LabelLayoutItem[],
    options: LayoutOptions = {},
): PlacedLabel[] {
    if (items.length === 0 || width <= 0 || height <= 0) return [];
    const hasList = options.hasList === true;
    const compactPenalty = hasList ? 65 : 220;

    // 面积小、约束紧的框先排；包裹整片区域的大框最后排（大框内部空角多，天然退让给小框）。
    const order = items.map((item, idx) => ({item, idx, area: Math.max(1, item.box.w * item.box.h)}))
        .sort((a, b) => a.area - b.area || a.idx - b.idx);

    const allBoxes = items.map((item) => item.box);
    const placedRects: LayoutRect[] = [];
    const results = new Map<string, PlacedLabel>();

    const scoreCandidate = (
        rect: LayoutRect,
        item: LabelLayoutItem,
        ownIdx: number,
        compact: boolean,
    ): number => {
        const labelArea = Math.max(1, rect.w * rect.h);
        const ownArea = Math.max(1, item.box.w * item.box.h);
        const ownOverlap = intersectionArea(rect, item.box) / labelArea;
        // 小框被标签压住非常影响辨认，大框（≥ 标签面积 4 倍）放框角则是合理且紧凑的排法。
        const ownWeight = ownArea >= labelArea * 4.5 ? 38 : 420;

        let otherOverlapScore = 0;
        for (let i = 0; i < allBoxes.length; i += 1) {
            if (i === ownIdx) continue;
            const other = allBoxes[i]!;
            const inter = intersectionArea(rect, other);
            if (inter > 0) {
                const otherArea = Math.max(1, other.w * other.h);
                // 压住别的小框惩罚重，压住整图背景大框（如 79%×93% 的主区框）惩罚很轻。
                const factor = otherArea > width * height * 0.35 ? 12 : 150;
                otherOverlapScore += (inter / labelArea) * factor;
            }
        }

        const dist = rectDistance(rect, item.box);
        // 窄图（完整文字超过画布 58%）若有旁侧列表，倾向用紧凑编号避免占满画面。
        const narrowFullPenalty = !compact && hasList && rect.w > width * 0.58 ? 90 : 0;
        // 宽横条（聊天卡片、横条提示等，宽高比 ≥ 3.5 且占画布宽度 ≥ 22%）优先放右侧或左侧留白，避免直接盖住上方紧邻的正文行；
        // 顶部小标签（如“主页”页签）不算宽横条，仍优先避让到上方、右侧或下方，避免向左盖住左侧头像标题。
        const isWideBar = item.box.w >= item.box.h * 3.5 && item.box.w >= width * 0.22;
        const isRight = rect.x >= item.box.x + item.box.w;
        const isLeft = rect.x + rect.w <= item.box.x;
        const isAbove = rect.y + rect.h <= item.box.y;
        const isBelow = rect.y >= item.box.y + item.box.h;
        const alignBias = isWideBar
            ? (isRight ? 0 : isLeft ? 0.6 : isBelow ? 1.8 : isAbove ? 2.2 : 3.0)
            : (isAbove ? 0 : isRight ? 1 : 2.5);

        return ownOverlap * ownWeight + otherOverlapScore + dist * 2.2 + (compact ? compactPenalty : 0) + narrowFullPenalty + alignBias;
    };

    const pickBest = (
        item: LabelLayoutItem,
        ownIdx: number,
        margin: number,
    ): {rect: LayoutRect; compact: boolean; score: number} | null => {
        const state: {best: {rect: LayoutRect; compact: boolean; score: number} | null} = {best: null};
        const evaluate = (rect: LayoutRect, compact: boolean) => {
            if (placedRects.some((other) => rectsOverlap(rect, other, margin))) return;
            const score = scoreCandidate(rect, item, ownIdx, compact);
            if (!state.best || score < state.best.score) state.best = {rect, compact, score};
        };

        const fullFitsWidth = item.fullWidth + EDGE_PAD * 2 <= width;
        const compactW = Math.min(item.compactWidth, Math.max(16, width - EDGE_PAD * 2));
        const lh = Math.min(item.height, Math.max(14, height - EDGE_PAD * 2));

        if (fullFitsWidth) {
            for (const cand of generateCandidates(item.box, item.fullWidth, lh, width, height)) {
                evaluate(cand, false);
            }
        }
        for (const cand of generateCandidates(item.box, compactW, lh, width, height)) {
            evaluate(cand, true);
        }

        // 若标准候选位全部冲突或距离过远，再做网格扩展搜索找最近的零重叠空位。
        if (!state.best || state.best.score > 180) {
            if (fullFitsWidth) {
                for (const cand of spiralScan(item.box, item.fullWidth, lh, width, height, placedRects, margin, 14, 10, 120)) {
                    evaluate(cand, false);
                }
            }
            for (const cand of spiralScan(item.box, compactW, lh, width, height, placedRects, margin, 10, 8, Infinity)) {
                evaluate(cand, true);
            }
        }
        return state.best;
    };

    for (const {item, idx} of order) {
        let chosen = pickBest(item, idx, LABEL_MARGIN);
        if (!chosen) chosen = pickBest(item, idx, 0.5);
        if (!chosen) {
            // 极端超小画布（例如 60×40）连紧凑标签也放不完所有空位时，仍做边界夹紧兜底。
            const w = Math.min(item.compactWidth, Math.max(16, width - EDGE_PAD * 2));
            const h = Math.min(item.height, Math.max(14, height - EDGE_PAD * 2));
            const x = clamp(item.box.x, EDGE_PAD, width - w - EDGE_PAD);
            const y = clamp(item.box.y, EDGE_PAD, height - h - EDGE_PAD);
            chosen = {rect: {x, y, w, h}, compact: true, score: Infinity};
        }
        placedRects.push(chosen.rect);
        const isWideBar = item.box.w >= item.box.h * 3.5 && item.box.w >= width * 0.22;
        const onSide = chosen.rect.x >= item.box.x + item.box.w || chosen.rect.x + chosen.rect.w <= item.box.x;
        const touchesOwn = intersectionArea(chosen.rect, item.box) > 0;
        const touchesOther = allBoxes.some((other, i) => i !== idx && other.w * other.h <= width * height * 0.35 && intersectionArea(chosen.rect, other) > 0);
        results.set(item.id, {
            id: item.id,
            x: Math.round(chosen.rect.x * 10) / 10,
            y: Math.round(chosen.rect.y * 10) / 10,
            w: Math.round(chosen.rect.w * 10) / 10,
            h: Math.round(chosen.rect.h * 10) / 10,
            compact: chosen.compact,
            leader: computeLeader(chosen.rect, item.box),
            overlapsContent: touchesOwn || touchesOther || (isWideBar && !onSide),
        });
    }

    return items.map((item) => results.get(item.id)!);
}
