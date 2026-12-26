/**
 * 第 24 轮因果网图的排版（w00039 t54 第二到四段）：一拍一列（同时的一组同列）；一场戏是它那一列里的一个竖排块（标题条下面一拍
 * 一行），横向时先后从左到右、纵向时从上到下。只算几何，不碰界面；模型与判据在 `story-beat-model.ts`，elkjs 怎么跑（Worker）在
 * `story-beat-elk.ts`。
 *
 * 分三步：
 * 1. `buildBeatGraph`：从世界线的视图算出要排的东西，与方向无关——节点（竖排块；没归场的拍一张拍卡）、引用节点（回溯、跨世界线、
 *    远距前因的两头）、提示合成一场的虚线框、几类线（交给 elkjs 的短前因、自己画的同列前因与远距前因、两头有没先后的拍的前因、
 *    一场里不相邻两拍之间的前因）、没先后的拍。线连的是行：两头各是哪一个块的第几行（拍卡没有行）。
 * 2. `toElkGraph`：交给 elkjs 的分层算法（layered）。列号就是分区（`elk.partitioning.partition`），所以同一列的块落在同一层、层按
 *    列的先后排；块是一个节点，接在一行上的每条线在那一行左边（进线）或右边（出线）有自己的端口，钉在那一行的高度上（同一行同一边
 *    的几个钉在同一点，读回时再错开）。引用节点占前一层或后一层，占位置、不压卡。
 * 3. `readElkLayout`：把 elkjs 的结果读成画面要的几何——块、行、拍卡与引用节点的矩形、框、线的 SVG 路径（圆角折线）、每列在先后轴
 *    上的起止（标尺与缩略条用）；elkjs 不排的几类线在这里自己画，避开它已经占了的入口与走线。
 *
 * 不交给 elkjs 的线与理由：
 * - 一场里相邻两拍之间的前因不画：竖排的先后已经说明，有前因时两行分界上画一枚朝下的小箭头，没有就不画。
 * - 一场里不相邻两拍之间的前因：两头在同一个节点上，elkjs 不画自环。画成块右边的一道小括弧，从前一行出、进后一行。
 * - 同一列里两个节点互为前因（同时的一组；一场与先后落在它里面的拍）：交给它会把两个节点拆进两层，列就不齐了。自己画小弯。
 * - 跨过 12 列以上的前因：平时只画两头的引用节点；交给 elkjs 会在中间每一层占一个虚节点，这些平时看不见的线把整张图撑开。
 *   选中一端时整条画出：从行上出来，在两层之间的空隙里转到一条一路上都没有卡与线的横道，走到后果前一层的空隙再转进去。
 *   框里相邻两拍之间的前因例外：它走框里的占位节点，跨几列都照常画。
 * - 两头有没先后的拍：没先后的拍不进分区（设计稿“没定先后的拍”），线自己连。
 *
 * 线在两种方向下都接在行的左右两边（进线在左、出线在右），块的上边是标题条，线从上边进就要横穿标题：
 * - 横向：左右就是先后轴的前后，交给 elkjs 的块每行有两个钉死位置的端口（FIXED_POS），线顺着先后轴进出。
 * - 纵向：左右是横轴的两侧。把端口钉在左右两边交给 elkjs 时，它当作与排版方向垂直的“南北端口”处理，在块旁边给每个端口让一个
 *   占位，r2 的图宽从 1958 撑到 9313。所以纵向时块不带端口交给 elkjs（两侧各宽出一条道 `V_SIDE`），线照常接在块的上下边；
 *   读回时把两头改道：出线从行的右边出来、沿块右边它自己那一道下到下面的空隙，在空隙里它自己那条横道上接上 elkjs 的走线；进线
 *   在上面的空隙里它自己那条横道上拐到块左边它那一道，下到那一行再拐进去。
 *
 * 几条线不共用一段（第六段，开发者 12-13：“有一些连线水平方向会合并在一起，不太好区分”）：
 * - 一条线一个端口：几条线共用一个端口时 elkjs 把它们当成一条超边，中间几层的虚节点挨着就并起来，几条前因从老远就共用一段。
 * - 同一行同一边几个线头在那一行的高度里错开（间距 8，挤不下缩到 5），上下次序按 elkjs 在那道空隙里的竖道排，错开以后不交叉。
 *   只排一遍：试过按第一遍里另一头的高度给端口排序再排一遍，引用节点换成现在的尺寸后星瑕 r2 横向交叉 29 对 29、r1 17 对 16，
 *   图反而高、时间翻倍，所以不排第二遍。
 * - 纵向时块两侧一条线一道（`verticalSides` 按线数给宽），每条线在块上下的空隙里各挑一条横道。
 */
import type {ElkExtendedEdge, ElkLabel, ElkNode, ElkPort, LayoutOptions} from "elkjs/lib/elk-api";

import {
    buildBeatColumns,
    dayOneTick,
    formatBeatRange,
    sceneUnits,
    type Beat,
    type BeatColumns,
    type BeatIndex,
    type BeatTimes,
    type BeatWorldView,
    type ViaEdge,
} from "./story-beat-model";

// ---------------------------------------------------------------------------
// 尺寸（世界坐标，像素）
// ---------------------------------------------------------------------------

export type BeatDirection = "horizontal" | "vertical";

/** 拍卡定宽定高：elkjs 要先知道节点尺寸，卡片自己不量内容。宽度放得下霜钟录最长的一句话（16 个字）。 */
export const CARD = {w: 236, h: 86} as const;
/**
 * 一场戏的竖排块：与拍卡同宽；上面一条标题（`head`），下面按先后一拍一行（`row`，两行字：一句话、时间与样子），底下留 `foot`。
 * 高度随拍数。改这里要同时改 `StoryBeatNetSceneCard.vue` 的样式（它按这几个数排行）。
 */
export const SCENE_BLOCK = {head: 30, row: 42, foot: 5} as const;
/**
 * 引用节点（第六段：写清楚那一头是什么、在哪、多远、为什么）：定宽，高按行数。单条的两行（对方那一句话；在哪、多远、写没写），有
 * “为什么”时第三行，“回溯自”的第三行写这条线自己几拍（分叉那一拍的一句话占满了第二行）；几条合成的一条一行（最多三行，多了加
 * 一行“另 N 条”），上面一行写几条。改这里要同时改 `StoryBeatNetRefNode.vue` 的行高。
 */
export const REF_NODE = {w: 216, pad: 6, line1: 18, line2: 15, why: 16, item: 19, head: 16, maxItems: 3} as const;

/** 引用节点的高（与 `StoryBeatNetRefNode.vue` 的排法一致）。 */
export function refNodeHeight(ref: Pick<BeatRefSpec, "kind" | "items">): number {
    if (ref.items.length > 1 && ref.kind !== "fork-to" && ref.kind !== "fork-from") {
        const shown = Math.min(REF_NODE.maxItems, ref.items.length);
        return 2 * REF_NODE.pad + REF_NODE.head + shown * REF_NODE.item + (ref.items.length > shown ? REF_NODE.line2 : 0);
    }
    const third = Boolean(ref.items[0]?.note) || ref.kind === "fork-from";
    return 2 * REF_NODE.pad + REF_NODE.line1 + REF_NODE.line2 + (third ? REF_NODE.why : 0);
}
/**
 * 提示合成一场的虚线框：横向时上面一条写入口（`title`），下面留 `pad`；纵向时入口竖着放在左边一栏（`side`），右边留 `pad`；
 * 先后轴两头各出卡 `flowPad`（在两层之间的空隙里）。
 */
export const FRAME = {title: 28, side: 26, pad: 10, flowPad: 12} as const;
/** 跨过这么多列以上的前因（约一屏）平时画成两头的引用节点。 */
export const LONG_CAUSE_COLS = 12;

export function sceneBlockHeight(rows: number): number {
    return SCENE_BLOCK.head + rows * SCENE_BLOCK.row + SCENE_BLOCK.foot;
}

/** 第 i 行（从 0 起）的上边，块内坐标。 */
export function sceneRowTop(i: number): number {
    return SCENE_BLOCK.head + i * SCENE_BLOCK.row;
}

/** 线接在第 i 行的哪一点（块内的 y）：第一行字（那一句话）的高度，箭头指着字，不指着两行字之间。 */
export function sceneRowPortY(i: number): number {
    return sceneRowTop(i) + 14;
}

const SPACING = {
    /** 相邻两层（两列）之间。 */
    layer: 56,
    /** 同一层里相邻两个节点之间。 */
    node: 22,
    edgeNode: 14,
    edgeEdge: 10,
    edgeNodeBetweenLayers: 16,
    edgeEdgeBetweenLayers: 10,
    /** 拍卡同一边几条线的入口间距（成品门槛：不小于 8）；块的行上一行一个入口，不用它。 */
    port: 10,
    padding: 32,
} as const;

/** 自己画的线在两层之间的空隙里转弯时，与别的平行线段至少隔这么远（成品门槛：平行走的线不贴在一起）。 */
const LANE_GAP = 8;
/** 自己画的线在后果前面那道空隙里竖着走时离后果所在的列至少多远：箭头 9 像素长，再隔开一点。 */
const ENTRY_LANE = 18;
/** 纵向时块两侧各宽出这么多交给 elkjs（块旁边那条道的位置，别的线与节点离它至少再隔 elkjs 的间距）。 */
const V_SIDE = 16;
/** 纵向时块旁边那条道离块多远（在 `V_SIDE` 里面）；自己画的线从行上出来、进行之前也走这条道。 */
const ROW_STUB = 10;
/** 一场里不相邻两拍之间的小括弧离块右边多远，几道括弧套着时一道比一道远。 */
const INNER_GAP = 10;
const INNER_STEP = 6;
/** 没先后的拍离排好的卡最外缘多远。 */
const UNPLACED_GAP = 40;

export interface Rect {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

export interface Point {
    readonly x: number;
    readonly y: number;
}

// ---------------------------------------------------------------------------
// 第一步：要排的东西（与方向无关）
// ---------------------------------------------------------------------------

export type BeatNodeKind = "beat" | "scene";

/** 一场戏的竖排块的节点 id。 */
export const sceneNodeId = (sceneId: string) => `scene:${sceneId}`;

export interface BeatNodeSpec {
    /** 拍卡是拍的 id；一场戏的块是 `scene:<场的 id>`。 */
    readonly id: string;
    readonly kind: BeatNodeKind;
    readonly col: number;
    /** 拍卡是它自己；块是一行一拍（在范围里的、有先后的，按先后）。 */
    readonly beatIds: readonly string[];
    /** 块：哪一场。 */
    readonly sceneId?: string;
    /** 拍卡在哪个提示合成一场的框里。 */
    readonly frameId?: string;
    /** 块：第 i 行与第 i + 1 行之间有前因（“只留这些”时经过被隐藏的拍的也算）。 */
    readonly links?: readonly boolean[];
    readonly w: number;
    readonly h: number;
}

/** 框里两拍之间隔着别的列时，那几列上的占位节点：不画，只占住框那一段，别的卡挤不进来。 */
export interface BeatSpacerSpec {
    readonly id: string;
    readonly frameId: string;
    readonly col: number;
}

/** 提示合成一场的一段（没归场的单线段）：画成虚线框，左上角是入口。 */
export interface BeatFrameSpec {
    readonly id: string;
    readonly beatIds: readonly string[];
}

export type BeatRefKind = "fork-to" | "fork-from" | "cross" | "long-in" | "long-out";

export interface BeatRefItem {
    readonly beatId: string;
    readonly worldId: string;
    readonly text: string;
    /** 远距引用对应的那条前因（拍到拍）。 */
    readonly edgeId?: string;
    /** 远距引用：两头隔几列。 */
    readonly span?: number;
    /** 这条前因的“为什么”。 */
    readonly note?: string;
}

/**
 * 引用节点：比卡小、一行字，用短线连到它所属的那一拍（`hostBeatId`；在块里时接在那一行上）。`side` 是它在先后轴上的前或后：
 * - `fork-to`：分叉的那一拍后面，“回溯到「子世界线」”，点了换到子世界线；
 * - `fork-from`：子世界线切口之后的第一拍前面，“回溯自「父世界线」”，点了回到父世界线、选中分叉那一拍；
 * - `cross`：前因在别的世界线、这条线上看不到，写在后果前面（对方的一句话与世界线名）；
 * - `long-in`、`long-out`：跨过 12 列以上的前因，后果前面写前因、前因后面写后果；同一拍同一侧几条合成一个。
 */
export interface BeatRefSpec {
    readonly id: string;
    readonly kind: BeatRefKind;
    /** 所属的节点（块或拍卡）。 */
    readonly hostId: string;
    readonly hostBeatId: string;
    /** 所属的那一拍在块里是第几行（从 0 起）；拍卡为 null。 */
    readonly hostRow: number | null;
    readonly side: "before" | "after";
    readonly items: readonly BeatRefItem[];
    /** 回溯：要换到的世界线与它的名字；跨世界线：对方的世界线名。 */
    readonly worldId?: string;
    readonly worldName?: string;
    /** 远距引用：对方在先后轴上比这一拍早（字前面画“←”或“↑”），还是晚（字后面画“→”或“↓”）。 */
    readonly otherEarlier?: boolean;
    readonly width: number;
    readonly height: number;
}

/** 合成一条线的那几条前因（拍到拍；“只留这些”时可以是经过被隐藏的拍的一条路）。 */
export interface BeatEdgeMember {
    readonly id: string;
    readonly sourceBeatId: string;
    readonly targetBeatId: string;
    readonly via?: number;
}

export interface BeatGraphEdge {
    /** 只有一条前因时就是那条前因的 id；否则是两头连起来。 */
    readonly id: string;
    /** 节点 id。 */
    readonly sourceId: string;
    readonly targetId: string;
    /** 两头接在块的第几行（从 0 起）；拍卡为 null。 */
    readonly sourceRow: number | null;
    readonly targetRow: number | null;
    /** 跨过几列；两头有没先后的拍、或在同一个块里时为 0。 */
    readonly span: number;
    /** 合成的几条都经过被隐藏的拍（“只留这些”）时：最少经过几拍。 */
    readonly via?: number;
    readonly members: readonly BeatEdgeMember[];
}

/**
 * 作者在一列里手摆的上下次序（编辑那一段用）：`rank` 小的在上（纵向时在左）。只比同一列里手摆过的节点（块或拍卡），没手摆的
 * 照常由 elkjs 排；交给 elkjs 的半交互交叉最小化（`semiInteractive` 加 `elk.position`）。
 */
export interface BeatPin {
    readonly rank: number;
}

export interface BeatGraphSpec {
    readonly columns: BeatColumns;
    readonly nodes: readonly BeatNodeSpec[];
    readonly nodeById: ReadonlyMap<string, BeatNodeSpec>;
    /** 每拍画在哪个节点上（一场里的拍是那个块）。 */
    readonly nodeOfBeat: ReadonlyMap<string, string>;
    readonly spacers: readonly BeatSpacerSpec[];
    readonly frames: readonly BeatFrameSpec[];
    /** 交给 elkjs 的：两头都有先后、不同列、跨度不超过 12 列（框里相邻两拍之间的走占位节点）。 */
    readonly shortEdges: readonly BeatGraphEdge[];
    readonly longEdges: readonly BeatGraphEdge[];
    readonly sameColumnEdges: readonly BeatGraphEdge[];
    /** 至少一头没有先后。 */
    readonly looseEdges: readonly BeatGraphEdge[];
    /** 一场里不相邻两拍之间的前因（相邻的不画）。 */
    readonly innerEdges: readonly BeatGraphEdge[];
    readonly refs: readonly BeatRefSpec[];
    readonly unplaced: readonly Beat[];
    readonly pins: ReadonlyMap<string, BeatPin>;
    /** 框里经过占位节点的连线（不画）：从框里一拍经过几个占位节点到下一拍，一段一条。 */
    readonly chainLinks: ReadonlyMap<string, {readonly sourceId: string; readonly targetId: string}>;
    /** 框里相邻两拍之间的前因走哪几段（交给 elkjs 的是这几段，画的时候接起来）：线的 id 到那几段的 id。 */
    readonly chainOf: ReadonlyMap<string, readonly string[]>;
}

export interface BuildBeatGraphOptions {
    /** 只排这些拍（筛选“只留这些”）。 */
    readonly only?: ReadonlySet<string>;
    /** 经过被隐藏的拍的前因（“只留这些”时画成虚线写“经 N 拍”）。 */
    readonly via?: readonly ViaEdge[];
    readonly pins?: ReadonlyMap<string, BeatPin>;
    /** 提示合成一场的几段（`findSceneSuggestions`）：画成虚线框。 */
    readonly suggestions?: readonly (readonly string[])[];
}

export function buildBeatGraph(idx: BeatIndex, view: BeatWorldView, options: BuildBeatGraphOptions = {}): BeatGraphSpec {
    const only = options.only;
    const columns = buildBeatColumns(view, {only});
    const colOf = columns.colOf;
    const inScope = (id: string) => view.byId.has(id) && (!only || only.has(id));
    const unplaced = view.unplaced.filter((b) => inScope(b.id));
    const units = sceneUnits(view, only);
    const via = options.via ?? [];

    // ---- 节点 ----
    const nodes: BeatNodeSpec[] = [];
    const nodeOfBeat = new Map<string, string>();
    const frames: BeatFrameSpec[] = [];
    const frameOfBeat = new Map<string, string>();
    for (const run of options.suggestions ?? []) {
        const ids = run.filter((b) => colOf.has(b) && !idx.beatById.get(b)?.sceneId);
        if (ids.length < 2) continue;
        const id = `suggest:${ids[0]}`;
        frames.push({id, beatIds: ids});
        for (const b of ids) frameOfBeat.set(b, id);
    }
    /** 一场里相邻两行之间有没有前因：直接的前因，或“只留这些”时经过被隐藏的拍的一条路。 */
    const linked = (a: string, b: string) => (view.inEdges.get(b) ?? []).some((e) => e.sourceId === a) || via.some((v) => v.sourceId === a && v.targetId === b);
    for (const col of columns.columns) {
        for (const sceneId of col.sceneIds) {
            const unit = units.get(sceneId)!;
            const id = sceneNodeId(sceneId);
            const links = unit.beatIds.slice(1).map((b, i) => linked(unit.beatIds[i]!, b));
            nodes.push({id, kind: "scene", col: col.index, beatIds: unit.beatIds, sceneId, links, w: CARD.w, h: sceneBlockHeight(unit.beatIds.length)});
            for (const b of unit.beatIds) nodeOfBeat.set(b, id);
        }
        for (const b of col.beatIds) {
            if (nodeOfBeat.has(b)) continue;
            nodes.push({id: b, kind: "beat", col: col.index, beatIds: [b], ...(frameOfBeat.has(b) ? {frameId: frameOfBeat.get(b)!} : {}), w: CARD.w, h: CARD.h});
            nodeOfBeat.set(b, b);
        }
    }
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const nodeCol = (nodeId: string) => nodeById.get(nodeId)?.col;
    /** 一拍在它的块里是第几行；拍卡（或没先后的拍）为 null。 */
    const rowOf = (nodeId: string, beatId: string): number | null => {
        const n = nodeById.get(nodeId);
        return n?.kind === "scene" ? n.beatIds.indexOf(beatId) : null;
    };

    // ---- 框里隔着别的列的相邻两拍：占位节点串起来 ----
    const spacers: BeatSpacerSpec[] = [];
    const chainOf = new Map<string, string[]>();
    const chainLinks = new Map<string, {sourceId: string; targetId: string}>();
    /** 框里相邻两拍（节点 id 对）：它们之间的前因走占位节点；没有前因时这几段只为对齐，照样交给 elkjs、不画。 */
    const chainPairs = new Map<string, string[]>();
    for (const f of frames) {
        const members = [...new Set(f.beatIds)].sort((a, b) => colOf.get(a)! - colOf.get(b)!);
        for (let i = 1; i < members.length; i += 1) {
            const a = members[i - 1]!;
            const b = members[i]!;
            const ca = colOf.get(a)!;
            const cb = colOf.get(b)!;
            if (ca === cb) continue;
            const seq = [a];
            for (let c = ca + 1; c < cb; c += 1) {
                const sid = `spacer:${f.id}:${c}`;
                spacers.push({id: sid, frameId: f.id, col: c});
                seq.push(sid);
            }
            seq.push(b);
            const links: string[] = [];
            for (let k = 1; k < seq.length; k += 1) {
                const id = `chain:${f.id}:${seq[k - 1]}:${seq[k]}`;
                chainLinks.set(id, {sourceId: seq[k - 1]!, targetId: seq[k]!});
                links.push(id);
            }
            chainPairs.set(`${a}->${b}`, links);
        }
    }

    // ---- 线：按“哪个节点的哪一行”到“哪个节点的哪一行”合并 ----
    const all: BeatEdgeMember[] = [
        ...view.edges.filter((e) => inScope(e.sourceId) && inScope(e.targetId)).map((e) => ({id: e.id, sourceBeatId: e.sourceId, targetBeatId: e.targetId})),
        ...via.map((v) => ({id: v.id, sourceBeatId: v.sourceId, targetBeatId: v.targetId, via: v.via})),
    ];
    const groups = new Map<string, {s: string; t: string; sRow: number | null; tRow: number | null; members: BeatEdgeMember[]}>();
    for (const m of all) {
        const s = nodeOfBeat.get(m.sourceBeatId) ?? m.sourceBeatId;
        const t = nodeOfBeat.get(m.targetBeatId) ?? m.targetBeatId;
        const sRow = rowOf(s, m.sourceBeatId);
        const tRow = rowOf(t, m.targetBeatId);
        const key = `${s}#${sRow ?? ""}->${t}#${tRow ?? ""}`;
        (groups.get(key) ?? groups.set(key, {s, t, sRow, tRow, members: []}).get(key)!).members.push(m);
    }
    const shortEdges: BeatGraphEdge[] = [];
    const longEdges: BeatGraphEdge[] = [];
    const sameColumnEdges: BeatGraphEdge[] = [];
    const looseEdges: BeatGraphEdge[] = [];
    const innerEdges: BeatGraphEdge[] = [];
    for (const [key, g] of groups) {
        const allVia = g.members.every((m) => m.via !== undefined);
        const base = {
            id: g.members.length === 1 ? g.members[0]!.id : key,
            sourceId: g.s,
            targetId: g.t,
            sourceRow: g.sRow,
            targetRow: g.tRow,
            members: g.members,
            ...(allVia ? {via: Math.min(...g.members.map((m) => m.via!))} : {}),
        };
        if (g.s === g.t) {
            // 一场里相邻两拍：竖排的先后已经说明，不画
            if (g.sRow !== null && g.tRow !== null && g.tRow !== g.sRow + 1) innerEdges.push({...base, span: 0});
            continue;
        }
        const cs = nodeCol(g.s);
        const ct = nodeCol(g.t);
        if (cs === undefined || ct === undefined) looseEdges.push({...base, span: 0});
        else if (cs === ct) sameColumnEdges.push({...base, span: 0});
        else if (chainPairs.has(`${g.s}->${g.t}`)) {
            chainOf.set(base.id, chainPairs.get(`${g.s}->${g.t}`)!);
            shortEdges.push({...base, span: Math.abs(ct - cs)});
        } else if (Math.abs(ct - cs) > LONG_CAUSE_COLS) longEdges.push({...base, span: Math.abs(ct - cs)});
        else shortEdges.push({...base, span: Math.abs(ct - cs)});
    }

    // ---- 引用节点：接在它所属的那一拍上 ----
    const refs: BeatRefSpec[] = [];
    const push = (ref: Omit<BeatRefSpec, "width" | "height" | "hostId" | "hostRow">) => {
        const hostId = nodeOfBeat.get(ref.hostBeatId);
        if (!hostId) return;
        refs.push({...ref, hostId, hostRow: rowOf(hostId, ref.hostBeatId), width: REF_NODE.w, height: refNodeHeight(ref)});
    };
    const textOf = (id: string) => idx.beatById.get(id)?.text ?? id;

    // 回溯到：分叉的那一拍后面
    for (const [beatId, worlds] of view.forks) {
        for (const w of worlds) push({id: `ref:fork-to:${beatId}:${w.id}`, kind: "fork-to", hostBeatId: beatId, side: "after", items: [{beatId, worldId: view.worldId, text: textOf(beatId)}], worldId: w.id, worldName: w.name});
    }
    // 回溯自：这条世界线与它的祖先线各自切口之后的第一拍前面（祖先线的切口在这张图上也看得到）
    const forkFromAt = new Map<string, string>();
    const seen = new Set<string>();
    let wid: string | null = view.worldId;
    while (wid && !seen.has(wid)) {
        seen.add(wid);
        const w = idx.worldById.get(wid);
        if (!w?.parentId) break;
        const parent = idx.worldById.get(w.parentId);
        const first = view.placed.find((b) => b.worldId === w.id && colOf.has(b.id));
        if (first && w.forkBeatId && parent) {
            push({id: `ref:fork-from:${w.id}`, kind: "fork-from", hostBeatId: first.id, side: "before", items: [{beatId: w.forkBeatId, worldId: parent.id, text: textOf(w.forkBeatId)}], worldId: parent.id, worldName: parent.name});
            forkFromAt.set(first.id, w.forkBeatId);
        }
        wid = w.parentId;
    }
    // 跨世界线的前因：后果前面，同一拍上的合成一个；切口那一拍以分叉为前因时已经画成“回溯自”，不重复
    for (const [targetId, list] of view.crossRefs) {
        if (!nodeOfBeat.has(targetId)) continue;
        const items = list.filter((r) => forkFromAt.get(targetId) !== r.beatId).map((r) => ({beatId: r.beatId, worldId: r.worldId, text: r.text, ...(r.note ? {note: r.note} : {})}));
        if (items.length > 0) push({id: `ref:cross:${targetId}`, kind: "cross", hostBeatId: targetId, side: "before", items, worldName: list.find((r) => forkFromAt.get(targetId) !== r.beatId)!.worldName});
    }
    // 远距前因：两头各一个，同一拍同一侧几条合成一个
    const longBySide = new Map<string, {hostBeatId: string; kind: "long-in" | "long-out"; items: BeatRefItem[]; earlier: boolean}>();
    for (const e of longEdges) {
        for (const m of e.members) {
            for (const kind of ["long-in", "long-out"] as const) {
                const hostBeatId = kind === "long-in" ? m.targetBeatId : m.sourceBeatId;
                const otherBeat = kind === "long-in" ? m.sourceBeatId : m.targetBeatId;
                const earlier = nodeCol(kind === "long-in" ? e.sourceId : e.targetId)! < nodeCol(kind === "long-in" ? e.targetId : e.sourceId)!;
                const key = `${hostBeatId}:${kind}:${earlier}`;
                const group = longBySide.get(key) ?? longBySide.set(key, {hostBeatId, kind, items: [], earlier}).get(key)!;
                const note = view.edgeById.get(m.id)?.note;
                if (!group.items.some((i) => i.beatId === otherBeat)) group.items.push({beatId: otherBeat, worldId: view.worldId, text: textOf(otherBeat), edgeId: m.id, span: e.span, ...(note ? {note} : {})});
            }
        }
    }
    for (const [key, g] of longBySide) push({id: `ref:${key}`, kind: g.kind, hostBeatId: g.hostBeatId, side: g.earlier ? "before" : "after", items: g.items, otherEarlier: g.earlier});

    return {
        columns,
        nodes,
        nodeById,
        nodeOfBeat,
        spacers,
        frames,
        shortEdges,
        longEdges,
        sameColumnEdges,
        looseEdges,
        innerEdges,
        refs,
        unplaced,
        pins: options.pins ?? pinsOf(idx.state.crossOrder ?? [], nodeById),
        chainLinks,
        chainOf,
    };
}

/**
 * 作者手摆的次序（`BeatState.crossOrder`，第九段）换成交给 elkjs 的位置：一组里第 i 个节点的 `rank` 是 i。elkjs 的半交互交叉最小化只在
 * 同一层里比都有位置的节点，所以一组记的是作者摆过的那一列的全部节点；换了列（改了先后）的节点模型里已经拿掉。不在这张图上的
 * （别的世界线、“只留这些”藏掉的）跳过。
 */
function pinsOf(orders: readonly (readonly string[])[], nodeById: ReadonlyMap<string, BeatNodeSpec>): ReadonlyMap<string, BeatPin> {
    const out = new Map<string, BeatPin>();
    for (const list of orders) {
        list.forEach((id, i) => {
            if (nodeById.has(id) && !out.has(id)) out.set(id, {rank: i});
        });
    }
    return out;
}

// ---------------------------------------------------------------------------
// 第二步：交给 elkjs 的图
// ---------------------------------------------------------------------------

/** 卡的分区是列号加一：列 0 前面的引用节点要落在分区 0。 */
const partitionOfCol = (col: number) => col + 1;

/** 试排法时覆盖缺省选项（Bun 里比较节点放置策略用）。 */
export type ElkOverrides = Readonly<Record<string, string>>;

/** 块上第几行的进线端口（左边）与出线端口（右边）。节点 id 里没有“#”，读回时按最后一个“#”切开。 */
export const rowPortId = (nodeId: string, role: "in" | "out", row: number) => `${nodeId}#${role}${row}`;

/**
 * 框的留白：框里的卡（与占位节点）在横轴两侧各挂一个外侧标签，elkjs 排版时让开它（`elk.margins` 它不认）。
 * 横向时上面一条放入口、下面留一点；纵向时左边一栏放入口、右边留一点。标签比卡窄，不撑宽这一层。
 * 试出来的几个坑（elkjs 0.12.2）：标签的字是空串时它不摆；节点上没写放法、只写在标签上时也不摆；标签与卡的间距只认
 * 根上的 `elk.spacing.labelNode`。
 */
function frameLabels(dir: BeatDirection, id: string): {labels: ElkLabel[]; options: LayoutOptions} {
    if (dir === "horizontal") {
        return {
            labels: [
                {id: `${id}#title`, text: "_", width: CARD.w - 40, height: FRAME.title, layoutOptions: {"elk.nodeLabels.placement": "[OUTSIDE, V_TOP, H_LEFT]"}},
                {id: `${id}#pad`, text: "_", width: CARD.w - 40, height: FRAME.pad, layoutOptions: {"elk.nodeLabels.placement": "[OUTSIDE, V_BOTTOM, H_LEFT]"}},
            ],
            // 节点上也要写一个放法：只写在标签上时 elkjs 不摆这两个标签，也就不让开
            options: {"elk.nodeLabels.placement": "[OUTSIDE, V_TOP, H_LEFT]"},
        };
    }
    return {
        labels: [
            {id: `${id}#title`, text: "_", width: FRAME.side, height: CARD.h - 30, layoutOptions: {"elk.nodeLabels.placement": "[OUTSIDE, H_LEFT, V_TOP, H_PRIORITY]"}},
            {id: `${id}#pad`, text: "_", width: FRAME.pad, height: CARD.h - 30, layoutOptions: {"elk.nodeLabels.placement": "[OUTSIDE, H_RIGHT, V_TOP, H_PRIORITY]"}},
        ],
        options: {"elk.nodeLabels.placement": "[OUTSIDE, H_LEFT, V_TOP, H_PRIORITY]"},
    };
}

export function toElkGraph(spec: BeatGraphSpec, dir: BeatDirection, overrides: ElkOverrides = {}): ElkNode {
    const layoutOptions: LayoutOptions = {
        "elk.algorithm": "layered",
        "elk.direction": dir === "horizontal" ? "RIGHT" : "DOWN",
        "elk.edgeRouting": "ORTHOGONAL",
        // 列号就是分区：同一列落在同一层、层按列的先后排
        "elk.partitioning.activate": "true",
        // 不拆连通块：拆开时每块各排各的再拼起来，列就对不齐了
        "elk.separateConnectedComponents": "false",
        "elk.layered.spacing.nodeNodeBetweenLayers": String(SPACING.layer),
        "elk.spacing.nodeNode": String(SPACING.node),
        "elk.spacing.edgeNode": String(SPACING.edgeNode),
        "elk.spacing.edgeEdge": String(SPACING.edgeEdge),
        "elk.layered.spacing.edgeNodeBetweenLayers": String(SPACING.edgeNodeBetweenLayers),
        "elk.layered.spacing.edgeEdgeBetweenLayers": String(SPACING.edgeEdgeBetweenLayers),
        "elk.spacing.portPort": String(SPACING.port),
        "elk.padding": `[top=${SPACING.padding},left=${SPACING.padding},bottom=${SPACING.padding},right=${SPACING.padding}]`,
        // 框的标签贴着卡（见 frameLabels）
        "elk.spacing.labelNode": "0",
        // 节点放置：见 PLACEMENT 的说明
        ...PLACEMENT,
        // 同一层里按输入顺序打破平局：加一拍、改一条前因时其余的卡少挪
        "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
        "elk.layered.thoroughness": "10",
        ...overrides,
    };
    // 手摆：elkjs 只在半交互模式下按 `elk.position` 排有位置的节点（层内次序约束 inLayerPredOf 与 positionChoiceConstraint
    // 在 0.12.2 上试过不起作用）；没有手摆时不开，结果与不开相同
    if (spec.pins.size > 0) layoutOptions["elk.layered.crossingMinimization.semiInteractive"] = "true";

    // 块的行上一条线一个端口（横向）：同一行同一边的几个端口钉在同一点上，读回时再在那一行的高度里错开（`readElkLayout` 的“块的一行一边的几个线头”）。不共用一个
    // 端口：几条线共用一个端口时 elkjs 把它们当成一条超边，中间几层的虚节点挨着就并起来（HyperedgeDummyMerger），几条前因从老远
    // 就共用一段（第六段之前 r2 横向重合的线段共 4.7 万像素）。纵向时块不带端口（见文件开头），线接在节点上
    const rowPorts = new Map<string, ElkPort[]>();
    const portKey = new Map<string, number>();
    const endOf = (nodeId: string, role: "in" | "out", row: number | null, tag: string, key: number): string => {
        if (row === null || dir === "vertical") return nodeId;
        const id = `${rowPortId(nodeId, role, row)}.${tag}`;
        const w = spec.nodeById.get(nodeId)?.w ?? CARD.w;
        const list = rowPorts.get(nodeId) ?? rowPorts.set(nodeId, []).get(nodeId)!;
        list.push({id, x: role === "in" ? 0 : w, y: sceneRowPortY(row), width: 0, height: 0, layoutOptions: {"elk.port.side": role === "in" ? "WEST" : "EAST"}});
        portKey.set(id, key);
        return id;
    };
    const nodeRank = new Map(spec.nodes.map((n, i) => [n.id, i]));
    const otherKey = (nodeId: string, row: number | null) => (nodeRank.get(nodeId) ?? spec.nodes.length) * 64 + (row ?? 0);
    const shortEnds = new Map<string, {readonly source: string; readonly target: string}>();
    spec.shortEdges.forEach((e, i) => {
        if (spec.chainOf.has(e.id)) return;
        shortEnds.set(e.id, {
            source: endOf(e.sourceId, "out", e.sourceRow, `e${i}`, otherKey(e.targetId, e.targetRow)),
            target: endOf(e.targetId, "in", e.targetRow, `e${i}`, otherKey(e.sourceId, e.sourceRow)),
        });
    });
    const refEnds = new Map<string, string>();
    spec.refs.forEach((ref, i) => refEnds.set(ref.id, endOf(ref.hostId, ref.side === "before" ? "in" : "out", ref.hostRow, `r${i}`, (spec.nodes.length + i) * 64)));
    // 同一行同一边的几个端口按另一头的输入次序排：同一点上的几个端口 elkjs 按次序排，次序每次一样，加一拍时其余的线少挪
    for (const list of rowPorts.values()) {
        const groups = new Map<number, ElkPort[]>();
        for (const port of list) (groups.get(port.y! * (port.x === 0 ? 1 : -1)) ?? groups.set(port.y! * (port.x === 0 ? 1 : -1), []).get(port.y! * (port.x === 0 ? 1 : -1))!).push(port);
        for (const g of groups.values()) {
            g.sort((a, b) => portKey.get(a.id!)! - portKey.get(b.id!)!);
            g.forEach((port, k) => (port.y = port.y! + k * 0.01));
        }
    }
    const sides = dir === "vertical" ? verticalSides(spec) : null;

    const children: ElkNode[] = [];
    /** 拍卡上接在横轴两侧（而不是先后轴两侧）的引用节点，见下面“引用节点的连线接在哪一边”。 */
    const portedRefs = new Set<string>();
    const refsByHost = new Map<string, BeatRefSpec[]>();
    for (const ref of spec.refs) (refsByHost.get(ref.hostId) ?? refsByHost.set(ref.hostId, []).get(ref.hostId)!).push(ref);
    // 交给 elkjs 的短前因按两头（节点加行）归拢：链上的线是前因只有这一个后果、后果只有这一个前因
    const endKey = (nodeId: string, row: number | null) => `${nodeId}#${row ?? ""}`;
    const shortIn = new Map<string, BeatGraphEdge[]>();
    const shortOut = new Map<string, BeatGraphEdge[]>();
    for (const e of spec.shortEdges) {
        const tk = endKey(e.targetId, e.targetRow);
        const sk = endKey(e.sourceId, e.sourceRow);
        (shortIn.get(tk) ?? shortIn.set(tk, []).get(tk)!).push(e);
        (shortOut.get(sk) ?? shortOut.set(sk, []).get(sk)!).push(e);
    }
    for (const n of spec.nodes) {
        const options: LayoutOptions = {"elk.partitioning.partition": String(partitionOfCol(n.col))};
        // 手摆的上下次序：两个坐标都写 rank，横向时 elkjs 比 y、纵向时比 x
        const pin = spec.pins.get(n.id);
        if (pin) options["elk.position"] = `(${pin.rank},${pin.rank})`;
        // 纵向时同一层（同一个先后）里高矮不同的块与拍卡上边对齐：读的时候一行一个先后，从同一条线开始。横向时同一层的节点
        // 一样宽，用不着
        if (dir === "vertical") options["elk.alignment"] = "TOP";
        const side = sides?.get(n.id);
        const node: ElkNode = {id: n.id, width: n.kind === "scene" && side ? n.w + side.left + side.right : n.w, height: n.h, layoutOptions: options};
        if (n.kind === "scene" && dir === "vertical") {
            // 纵向：两侧的道算在节点里，读回时再收回来
        } else if (n.kind === "scene") {
            // 块：端口钉在每一行的高度上，进线在左、出线在右（两种方向都是，见文件开头）；一条线一个端口（见上面 `endOf`）
            options["elk.portConstraints"] = "FIXED_POS";
            node.ports = rowPorts.get(n.id) ?? [];
        } else {
            // 引用节点的连线接在拍卡哪一边：缺省接在先后轴那一侧（写在前面的接前侧、写在后面的接后侧）。这一侧正好是链上的那条
            // 线时改接横轴的一侧（前面的接上边、后面的接下边；纵向时左边、右边）：和链上的线挤在同一侧时，elkjs 把两个入口在卡边上
            // 错开，链上相邻两卡为了让中间那条线是直的就跟着错开十几像素（第二段走查看到的）。只挪链上的这一侧：全挪时线的交叉多一倍
            // 多（读数见第三段报告）。块的行上端口钉死了位置，没有这个问题。
            const hostRefs = refsByHost.get(n.id);
            if (hostRefs) {
                const ins = shortIn.get(endKey(n.id, null)) ?? [];
                const outs = shortOut.get(endKey(n.id, null)) ?? [];
                const chainIn = ins.length === 1 && (shortOut.get(endKey(ins[0]!.sourceId, ins[0]!.sourceRow))?.length ?? 0) === 1;
                const chainOut = outs.length === 1 && (shortIn.get(endKey(outs[0]!.targetId, outs[0]!.targetRow))?.length ?? 0) === 1;
                const crossRefs = hostRefs.filter((ref) => (ref.side === "before" ? chainIn : chainOut));
                if (crossRefs.length > 0) {
                    options["elk.portConstraints"] = "FIXED_SIDE";
                    const before = dir === "horizontal" ? "NORTH" : "WEST";
                    const after = dir === "horizontal" ? "SOUTH" : "EAST";
                    // 框里的卡：入口在上边（纵向在左边），连线都接到另一边，不从入口上穿过
                    node.ports = crossRefs.map((ref) => ({id: refPortId(ref.id), layoutOptions: {"elk.port.side": ref.side === "before" && !n.frameId ? before : after}}));
                    for (const ref of crossRefs) portedRefs.add(ref.id);
                }
            }
            if (n.frameId) {
                const fl = frameLabels(dir, n.id);
                node.labels = fl.labels;
                Object.assign(options, fl.options);
            }
        }
        children.push(node);
    }
    for (const s of spec.spacers) {
        const fl = frameLabels(dir, s.id);
        children.push({id: s.id, width: CARD.w, height: CARD.h, labels: fl.labels, layoutOptions: {"elk.partitioning.partition": String(partitionOfCol(s.col)), ...fl.options}});
    }
    // 框里相邻两拍之间的前因交给 elkjs 的是经过占位节点的那几段（`chainLinks`），原来那条不给
    // 链上的线（这一头只有这一条出去、那一头只有这一条进来；框里经过占位节点的几段）要直：网络单纯形放置按它加权
    const straight: LayoutOptions = {"elk.layered.priority.straightness": String(CHAIN_STRAIGHTNESS)};
    const edges: ElkExtendedEdge[] = spec.shortEdges
        .filter((e) => !spec.chainOf.has(e.id))
        .map((e) => ({
            id: e.id,
            sources: [shortEnds.get(e.id)!.source],
            targets: [shortEnds.get(e.id)!.target],
            ...(shortOut.get(endKey(e.sourceId, e.sourceRow))?.length === 1 && shortIn.get(endKey(e.targetId, e.targetRow))?.length === 1 ? {layoutOptions: straight} : {}),
        }));
    const nodeCount = children.length + spec.refs.length;
    if (nodeCount > NETWORK_SIMPLEX_LIMIT && !overrides["elk.layered.nodePlacement.strategy"]) Object.assign(layoutOptions, FALLBACK_PLACEMENT);
    if (nodeCount > THOROUGH_LIMIT && !overrides["elk.layered.thoroughness"]) layoutOptions["elk.layered.thoroughness"] = "1";
    for (const [id, link] of spec.chainLinks) edges.push({id, sources: [link.sourceId], targets: [link.targetId], layoutOptions: straight});
    for (const ref of spec.refs) {
        const hostCol = spec.nodeById.get(ref.hostId)!.col;
        const partition = ref.side === "before" ? partitionOfCol(hostCol) - 1 : partitionOfCol(hostCol) + 1;
        children.push({id: ref.id, width: ref.width, height: ref.height, layoutOptions: {"elk.partitioning.partition": String(partition)}});
        const host = portedRefs.has(ref.id) ? refPortId(ref.id) : refEnds.get(ref.id)!;
        edges.push(ref.side === "before" ? {id: connectorId(ref.id), sources: [ref.id], targets: [host]} : {id: connectorId(ref.id), sources: [host], targets: [ref.id]});
    }
    return {id: "root", layoutOptions, children, edges};
}

/**
 * 节点放置：网络单纯形（NETWORK_SIMPLEX），链上的线加权要直（`CHAIN_STRAIGHTNESS`）。第三段在星瑕 r2 上与 Brandes-Köpf
 * （第二段用的 NONE 对齐、BALANCED）、LINEAR_SEGMENTS 比过（读数见第三段报告）：Brandes-Köpf 把长链拉成贯穿全书的道，局部两条链
 * 之间常空出三四百像素（“两条链隔得太开”）；网络单纯形局部紧得多，链上加权以后相邻两卡也对齐；LINEAR_SEGMENTS 也紧，但链歪。
 */
export const PLACEMENT: Readonly<Record<string, string>> = {
    "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
};
/**
 * 网络单纯形在大图上慢：霜钟录（620 个块）要十几秒，Brandes-Köpf 一两秒。交给 elkjs 的节点（块、拍卡、引用节点、占位节点）超过
 * 这么多时退回 Brandes-Köpf 的 NONE 对齐（第二段的放法）。星瑕 r2 约 200 个，还在网络单纯形这边。
 */
export const NETWORK_SIMPLEX_LIMIT = 450;
const FALLBACK_PLACEMENT: Readonly<Record<string, string>> = {
    "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
    "elk.layered.nodePlacement.bk.fixedAlignment": "NONE",
};
/**
 * 交叉最小化试几遍（`elk.layered.thoroughness`）：平时 10，节点（同上面的数法）超过这么多时只试 1 遍，大图的时间主要花在这里。
 * issue #286 那部 1565 拍、3646 个节点的作品上，报告者量得从约 30 秒降到约 5 秒，代价是线的交叉从 186 处变 234 处。
 */
export const THOROUGH_LIMIT = 1200;
/** 链上的线的直度权重（`elk.layered.priority.straightness`）：10 与 100 量出来一样，取 10。 */
const CHAIN_STRAIGHTNESS = 10;

export const connectorId = (refId: string) => `conn:${refId}`;
const refPortId = (refId: string) => `${refId}#port`;

// ---------------------------------------------------------------------------
// 第三步：读回 elkjs 的结果
// ---------------------------------------------------------------------------

/** 竖排块里的一行（世界坐标）。 */
export interface BeatRowBox extends Rect {
    readonly beatId: string;
    readonly index: number;
}

export interface BeatNodeBox extends Rect {
    readonly id: string;
    readonly kind: BeatNodeKind;
    /** 没有先后的拍为 -1。 */
    readonly col: number;
    readonly unplaced: boolean;
    readonly beatIds: readonly string[];
    readonly sceneId?: string;
    /** 块：每一行的矩形，与 `beatIds` 一一对应。 */
    readonly rows?: readonly BeatRowBox[];
    /** 块：第 i 行与第 i + 1 行之间有没有前因（见 `BeatNodeSpec.links`）。 */
    readonly links?: readonly boolean[];
}

export interface BeatRefBox extends Rect {
    readonly ref: BeatRefSpec;
}

export interface BeatFrameBox extends Rect {
    readonly frame: BeatFrameSpec;
}

/** `inner` 是一场里不相邻两拍之间的小括弧。 */
export type BeatPathKind = "cause" | "long" | "connector" | "inner";

export interface BeatEdgePath {
    readonly id: string;
    readonly kind: BeatPathKind;
    /** 节点 id。 */
    readonly sourceId: string;
    readonly targetId: string;
    readonly d: string;
    readonly segs: readonly Seg[];
    readonly bbox: Rect;
    /** 路径一半长度处：“为什么”与“经 N 拍”放在这里。 */
    readonly mid: Point;
    readonly span: number;
    readonly via?: number;
    /** 这条线合了哪几条前因（拍到拍）；引用节点的短线为空。 */
    readonly members: readonly BeatEdgeMember[];
    /** 引用节点的连线：属于哪个引用节点。 */
    readonly refId?: string;
}

/** 一列在先后轴上占的范围（横向是 x，纵向是 y）。 */
export interface ColumnBand {
    readonly start: number;
    readonly end: number;
}

export interface BeatLayout {
    readonly dir: BeatDirection;
    /** elkjs 用的节点放置（`NETWORK_SIMPLEX`，大图退回 `BRANDES_KOEPF`）。 */
    readonly placement: string;
    readonly spec: BeatGraphSpec;
    /** 节点（块、拍卡、没先后的拍），按节点 id。 */
    readonly nodes: ReadonlyMap<string, BeatNodeBox>;
    readonly refs: readonly BeatRefBox[];
    readonly refById: ReadonlyMap<string, BeatRefBox>;
    readonly frames: readonly BeatFrameBox[];
    /** 平时画的前因：elkjs 排的、同列的小弯、两头有没先后的拍的、一场里的小括弧。 */
    readonly edges: readonly BeatEdgePath[];
    /** 远距前因的整条路径：选中一端时才画。 */
    readonly longEdges: readonly BeatEdgePath[];
    readonly connectors: readonly BeatEdgePath[];
    readonly edgeById: ReadonlyMap<string, BeatEdgePath>;
    readonly bands: readonly ColumnBand[];
    readonly width: number;
    readonly height: number;
    /** 排好的卡与引用节点在横轴上的范围（不含没先后的拍）。 */
    readonly crossStart: number;
    readonly crossEnd: number;
}

/** 一拍画在哪个节点上（一场里的拍是那个块）。 */
export function boxOfBeat(layout: BeatLayout, beatId: string): BeatNodeBox | undefined {
    return layout.nodes.get(layout.spec.nodeOfBeat.get(beatId) ?? beatId);
}

/** 一拍自己占的矩形：在块里是那一行，拍卡是整张卡。选中、跳转、过渡按它算。 */
export function rowBoxOf(layout: BeatLayout, beatId: string): Rect | undefined {
    const box = boxOfBeat(layout, beatId);
    return box?.rows?.find((r) => r.beatId === beatId) ?? box;
}

/** 先后轴与横轴：横向时先后轴是 x，纵向时是 y。几何都先按这两个轴算，最后再换成 x、y。 */
interface Axes {
    readonly flow: (r: Rect) => number;
    readonly flowSize: (r: Rect) => number;
    readonly cross: (r: Rect) => number;
    readonly crossSize: (r: Rect) => number;
    readonly pt: (flow: number, cross: number) => Point;
    readonly flowOfPoint: (p: Point) => number;
    readonly crossOfPoint: (p: Point) => number;
}

function axesOf(dir: BeatDirection): Axes {
    return dir === "horizontal"
        ? {flow: (r) => r.x, flowSize: (r) => r.w, cross: (r) => r.y, crossSize: (r) => r.h, pt: (f, c) => ({x: f, y: c}), flowOfPoint: (p) => p.x, crossOfPoint: (p) => p.y}
        : {flow: (r) => r.y, flowSize: (r) => r.h, cross: (r) => r.x, crossSize: (r) => r.w, pt: (f, c) => ({x: c, y: f}), flowOfPoint: (p) => p.y, crossOfPoint: (p) => p.x};
}

type Side = "start" | "end" | "crossStart" | "crossEnd";

/**
 * 自己画的线的一头：接在哪一点、沿哪个轴进出。出口的 `sign` 是往外走的方向，入口的 `sign` 是箭头指的方向（进节点的方向）；
 * +1 是坐标变大的方向。拍卡接在先后轴两侧（沿先后轴）；块的行接在左右两边，横向时沿先后轴、纵向时沿横轴。
 */
interface Attach {
    readonly p: Point;
    readonly axis: "flow" | "cross";
    readonly sign: 1 | -1;
    /** 沿横轴出来的（纵向时块的行）先走多远再拐：那条线在块旁边的哪一道。 */
    readonly stub?: number;
}

/**
 * 块的一行一边上的一头：哪条线（elkjs 的线、引用的点线，或自己画的线预留的一个位置）、哪一类。横向时按 elkjs 在出口后、入口前那道空隙里
 * 给的竖道排上下次序（见 `readElkLayout` 里“上下次序”那一段）；`head`、`tail` 是自己画的线，排在最上、最下。
 */
interface RowEnd {
    readonly id: string;
    readonly cls: "head" | "up" | "straight" | "down" | "tail";
    /** 竖道的位置（先后轴上）；纵向时是线从上面空隙来、往下面空隙去的那个横坐标。 */
    readonly slot: number;
}

/** 一行一边几个线头在那一行的高度里错开：间距 8，挤不下时缩到 5；离行的上下边至少 4。 */
const FAN = {gap: 8, minGap: 5, pad: 4} as const;

/**
 * 一行一边 `k` 个线头的高度（块内坐标，从上到下）。`pin` 是要留在原来入口高度（`pinY`）的那一个的下标（横向时直着进来的那条，
 * 改它的高度就要多拐一道弯）；放不下时整组夹进这一行。只有一个时就在原来的入口。
 */
function spreadInRow(top: number, k: number, pin: number | null, pinY: number): number[] {
    if (k <= 1) return [pinY];
    const lo = top + FAN.pad;
    const hi = top + SCENE_BLOCK.row - FAN.pad;
    let g = Math.max(FAN.minGap, Math.min(FAN.gap, (hi - lo) / (k - 1)));
    // 直着进来的那条尽量留在原来的高度：放不下时先把间距缩小
    if (pin !== null) {
        for (let t = g; t >= FAN.minGap; t -= 0.5) {
            if (pinY - pin * t >= lo && pinY + (k - 1 - pin) * t <= hi) {
                g = t;
                break;
            }
        }
    }
    let start = pin !== null ? pinY - pin * g : pinY - ((k - 1) * g) / 2;
    start = Math.max(lo, Math.min(hi - (k - 1) * g, start));
    return Array.from({length: k}, (_, i) => start + i * g);
}

/** 纵向时块旁边的道：第 j 道离块多远（最里面一道 8，往外每道 6）。 */
const laneOffset = (j: number) => V_LANE0 + j * V_LANE_STEP;
const V_LANE0 = 8;
const V_LANE_STEP = 6;

/**
 * 纵向时每个块两侧交给 elkjs 的宽度：左边是进线的道，右边是出线与小括弧的道，一条线一道（同一块的几条线不并成一条）。至少
 * `V_SIDE`；`toElkGraph` 与 `readElkLayout` 用同一份。
 */
function verticalSides(spec: BeatGraphSpec): Map<string, {left: number; right: number; inCount: number; outCount: number; innerCount: number}> {
    const out = new Map<string, {left: number; right: number; inCount: number; outCount: number; innerCount: number}>();
    const get = (id: string) => out.get(id) ?? out.set(id, {left: 0, right: 0, inCount: 0, outCount: 0, innerCount: 0}).get(id)!;
    for (const n of spec.nodes) if (n.kind === "scene") get(n.id);
    const count = (e: {readonly sourceId: string; readonly targetId: string; readonly sourceRow: number | null; readonly targetRow: number | null}) => {
        if (e.sourceRow !== null && out.has(e.sourceId)) get(e.sourceId).outCount += 1;
        if (e.targetRow !== null && out.has(e.targetId)) get(e.targetId).inCount += 1;
    };
    for (const e of [...spec.shortEdges, ...spec.longEdges, ...spec.looseEdges, ...spec.sameColumnEdges]) count(e);
    for (const ref of spec.refs) {
        if (ref.hostRow === null || !out.has(ref.hostId)) continue;
        if (ref.side === "before") get(ref.hostId).inCount += 1;
        else get(ref.hostId).outCount += 1;
    }
    for (const e of spec.innerEdges) if (out.has(e.sourceId)) get(e.sourceId).innerCount += 1;
    const width = (k: number) => Math.max(V_SIDE, k === 0 ? 0 : laneOffset(k - 1) + 8);
    for (const s of out.values()) {
        s.left = width(s.inCount);
        s.right = width(s.outCount + s.innerCount);
    }
    return out;
}

/**
 * 按先后轴分桶的一张表（`r24-perf.txt` 第 4.5 节）：读回里三处“与这一段先后轴范围相交的东西”原来每次全扫一遍（远距前因找横道、
 * 拍卡挑入口、没先后的拍推开与量外缘），书长了是平方。一样东西放进它的先后轴范围碰到的每一桶；查一段范围时只看那几桶、去掉
 * 重复，调用方再按原来的判据筛一遍，所以结果与全扫相同：调用方取的是最小、最大、有没有，或交给先排序再合并的 `freeCross`，
 * 与次序无关。桶宽 2048（约七八列）。
 */
const FLOW_BUCKET = 2048;
interface FlowBuckets<T> {
    add(item: T): void;
    /** 先后轴上可能与 [f0, f1] 相交的（不重复）。 */
    near(f0: number, f1: number): T[];
}
function flowBuckets<T extends object>(span: (item: T) => readonly [number, number]): FlowBuckets<T> {
    const buckets = new Map<number, T[]>();
    const seen = new WeakMap<T, number>();
    let stamp = 0;
    return {
        add(item) {
            const [a, b] = span(item);
            for (let k = Math.floor(Math.min(a, b) / FLOW_BUCKET); k <= Math.floor(Math.max(a, b) / FLOW_BUCKET); k += 1) (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(item);
        },
        near(f0, f1) {
            stamp += 1;
            const out: T[] = [];
            for (let k = Math.floor(Math.min(f0, f1) / FLOW_BUCKET); k <= Math.floor(Math.max(f0, f1) / FLOW_BUCKET); k += 1) {
                for (const item of buckets.get(k) ?? []) {
                    if (seen.get(item) === stamp) continue;
                    seen.set(item, stamp);
                    out.push(item);
                }
            }
            return out;
        },
    };
}

export function readElkLayout(spec: BeatGraphSpec, result: ElkNode, dir: BeatDirection): BeatLayout {
    const ax = axesOf(dir);
    const H = dir === "horizontal";
    const rectOf = new Map<string, Rect>();
    for (const n of result.children ?? []) rectOf.set(n.id, {x: n.x ?? 0, y: n.y ?? 0, w: n.width ?? 0, h: n.height ?? 0});
    // 纵向时块两侧宽出的道收回来（见文件开头）
    const sides = H ? null : verticalSides(spec);
    if (sides) {
        for (const n of spec.nodes) {
            const r = rectOf.get(n.id);
            const s = sides.get(n.id);
            if (n.kind === "scene" && r && s) rectOf.set(n.id, {x: r.x + s.left, y: r.y, w: r.w - s.left - s.right, h: r.h});
        }
    }

    const nodes = new Map<string, BeatNodeBox>();
    for (const n of spec.nodes) {
        const r = rectOf.get(n.id);
        if (!r) continue;
        const rows = n.kind === "scene" ? n.beatIds.map((beatId, index): BeatRowBox => ({beatId, index, x: r.x, y: r.y + sceneRowTop(index), w: r.w, h: SCENE_BLOCK.row})) : undefined;
        nodes.set(n.id, {...r, id: n.id, kind: n.kind, col: n.col, unplaced: false, beatIds: n.beatIds, ...(n.sceneId ? {sceneId: n.sceneId} : {}), ...(rows ? {rows, links: n.links ?? []} : {})});
    }
    const refs: BeatRefBox[] = [];
    for (const ref of spec.refs) {
        const r = rectOf.get(ref.id);
        if (r) refs.push({...r, ref});
    }
    // 一列在先后轴上的范围：这一列所有节点的并（纵向时块比拍卡高，同一层里 elkjs 让它们居中）
    const bandAcc = spec.columns.columns.map(() => ({start: Number.POSITIVE_INFINITY, end: Number.NEGATIVE_INFINITY}));
    for (const n of nodes.values()) {
        const b = bandAcc[n.col]!;
        b.start = Math.min(b.start, ax.flow(n));
        b.end = Math.max(b.end, ax.flow(n) + ax.flowSize(n));
    }
    const bands: ColumnBand[] = bandAcc.map((b) => ({start: b.start, end: b.end}));
    let crossStart = Number.POSITIVE_INFINITY;
    let crossEnd = Number.NEGATIVE_INFINITY;
    for (const r of [...nodes.values(), ...refs]) {
        crossStart = Math.min(crossStart, ax.cross(r));
        crossEnd = Math.max(crossEnd, ax.cross(r) + ax.crossSize(r));
    }
    if (!Number.isFinite(crossStart)) {
        crossStart = SPACING.padding;
        crossEnd = SPACING.padding;
    }

    // ---- 提示合成一场的框：框里的卡与占位节点的并，横轴两侧加上留给入口与留白的那一条，先后轴两头出卡一点 ----
    const frames: BeatFrameBox[] = [];
    const frameRects: Rect[] = [];
    for (const f of spec.frames) {
        const parts: Rect[] = [];
        for (const b of f.beatIds) {
            const r = rectOf.get(b);
            if (r) parts.push(r);
        }
        for (const s of spec.spacers) if (s.frameId === f.id && rectOf.has(s.id)) parts.push(rectOf.get(s.id)!);
        if (parts.length === 0) continue;
        const f0 = Math.min(...parts.map((r) => ax.flow(r))) - FRAME.flowPad;
        const f1 = Math.max(...parts.map((r) => ax.flow(r) + ax.flowSize(r))) + FRAME.flowPad;
        const c0 = Math.min(...parts.map((r) => ax.cross(r))) - (H ? FRAME.title : FRAME.side);
        const c1 = Math.max(...parts.map((r) => ax.cross(r) + ax.crossSize(r))) + FRAME.pad;
        const p0 = ax.pt(f0, c0);
        const p1 = ax.pt(f1, c1);
        const rect = {x: Math.min(p0.x, p1.x), y: Math.min(p0.y, p1.y), w: Math.abs(p1.x - p0.x), h: Math.abs(p1.y - p0.y)};
        frames.push({...rect, frame: f});
        frameRects.push(rect);
        crossStart = Math.min(crossStart, c0);
        crossEnd = Math.max(crossEnd, c1);
    }

    // elkjs 的线：读出路径，并记下每张拍卡每一边已经占了的入口（自己画的线避开它们）
    const ports = new Map<string, number[]>();
    const claimPort = (id: string, side: Side, c: number) => (ports.get(`${id}:${side}`) ?? ports.set(`${id}:${side}`, []).get(`${id}:${side}`)!).push(c);
    const sideOf = (r: Rect, p: Point): Side => {
        const f = ax.flowOfPoint(p);
        if (Math.abs(f - ax.flow(r)) < 0.5) return "start";
        if (Math.abs(f - (ax.flow(r) + ax.flowSize(r))) < 0.5) return "end";
        return Math.abs(ax.crossOfPoint(p) - ax.cross(r)) < 0.5 ? "crossStart" : "crossEnd";
    };
    /** elkjs 的线里与先后轴平行的那几段（横道）：远距前因找横道时当作障碍，免得平行贴在一起。 */
    const flowRuns = flowBuckets<{f0: number; f1: number; c: number}>((r) => [r.f0, r.f1]);
    /**
     * 与横轴平行的那几段（两层之间空隙里的竖道）：自己画的线在空隙里转弯时避开它们。按先后轴分桶（一桶一层多宽）：挑竖道时只看
     * 附近那几桶，霜钟录纵向时几千段、挑几千次，全扫一遍要两百毫秒。
     */
    const RUN_BUCKET = 64;
    const crossRunBuckets = new Map<number, {f: number; c0: number; c1: number}[]>();
    const addCrossRun = (r: {f: number; c0: number; c1: number}) => {
        const k = Math.floor(r.f / RUN_BUCKET);
        (crossRunBuckets.get(k) ?? crossRunBuckets.set(k, []).get(k)!).push(r);
    };
    const recordRuns = (pts: readonly Point[]) => {
        for (let i = 1; i < pts.length; i += 1) {
            const a = pts[i - 1]!;
            const b = pts[i]!;
            if (Math.abs(ax.crossOfPoint(a) - ax.crossOfPoint(b)) < 0.5) flowRuns.add({f0: Math.min(ax.flowOfPoint(a), ax.flowOfPoint(b)), f1: Math.max(ax.flowOfPoint(a), ax.flowOfPoint(b)), c: ax.crossOfPoint(a)});
            else addCrossRun({f: ax.flowOfPoint(a), c0: Math.min(ax.crossOfPoint(a), ax.crossOfPoint(b)), c1: Math.max(ax.crossOfPoint(a), ax.crossOfPoint(b))});
        }
    };
    /**
     * 在 `edge` 外面那道两层之间的空隙里挑一条竖道（`dirSign` 是往空隙里走的方向）：从离卡 `minD` 起每 2 像素试一次，挑第一条
     * 与这段横轴范围里所有已有竖道都隔开 `LANE_GAP` 的；空隙里挤满了就贴着卡走（不会穿卡，只是和别的线靠得近）。挑中的记下来。
     * 进线一侧的竖道要离卡远一点（`ENTRY_LANE`）：卡边外面那一截是别的线的箭头，竖道从箭头上穿过去时像接错了地方。
     */
    const pickLane = (edge: number, dirSign: 1 | -1, c0: number, c1: number, minD: number = LANE_GAP): number => {
        const lo = Math.min(c0, c1) - 4;
        const hi = Math.max(c0, c1) + 4;
        // 离得比一桶还远的竖道不影响挑哪一条：距离封顶在一桶
        const gapAt = (f: number) => {
            let m = RUN_BUCKET;
            const k = Math.floor(f / RUN_BUCKET);
            for (let b = k - 1; b <= k + 1; b += 1) {
                for (const r of crossRunBuckets.get(b) ?? []) if (r.c1 >= lo && r.c0 <= hi) m = Math.min(m, Math.abs(r.f - f));
            }
            return m;
        };
        let best = edge + dirSign * minD;
        for (let d = minD; d <= SPACING.layer - LANE_GAP; d += 2) {
            const f = edge + dirSign * d;
            if (gapAt(f) >= LANE_GAP) {
                best = f;
                break;
            }
            if (gapAt(f) > gapAt(best)) best = f;
        }
        addCrossRun({f: best, c0: lo, c1: hi});
        return best;
    };

    /**
     * 纵向时把 elkjs 接在块上下边的线改道接到行上（见文件开头）。`raw` 是 elkjs 的折线（起点在前因的下边、终点在后果的上边）。
     * `src` 给了时出线从行的右边出来、沿右边它自己那一道（`lane`：离块多远）下到块下面的空隙里它自己那条横道（`gap`），横到 elkjs
     * 的线往下走的地方再接上它；`tgt` 倒过来：在块上面的空隙里它自己那条横道上横到左边它那一道、下到那一行（`y`）再拐进去。
     * elkjs 在这两道空隙里的横段不用：几条线从块的同一边出来，elkjs 的横段各自不重叠，改从边上的道出来以后就叠在一起了。
     */
    const sideLanes = (raw: readonly Point[], src: {box: BeatNodeBox; y: number; lane: number; gap: number} | null, tgt: {box: BeatNodeBox; y: number; lane: number; gap: number} | null): Point[] => {
        let bends = raw.slice(1, -1);
        const first = raw[0]!;
        const last = raw.at(-1)!;
        // elkjs 在出口下面那道空隙里的横段（前两个拐点）、入口上面那道空隙里的横段（后两个拐点）
        const outBend = src !== null && bends.length >= 2 && bends[0]!.y < bands[src.box.col]!.end + SPACING.layer;
        const inBend = tgt !== null && bends.length >= 2 && bends.at(-1)!.y > bands[tgt.box.col]!.start - SPACING.layer;
        const out: Point[] = [];
        if (src && tgt && outBend && inBend && bends.length === 2) {
            // 相邻两层之间只有一道空隙：一条横道从右边那一道走到左边那一道
            const xa = src.box.x + src.box.w + src.lane;
            const xb = tgt.box.x - tgt.lane;
            return dedupePoints([{x: src.box.x + src.box.w, y: src.y}, {x: xa, y: src.y}, {x: xa, y: src.gap}, {x: xb, y: src.gap}, {x: xb, y: tgt.y}, {x: tgt.box.x, y: tgt.y}]);
        }
        if (src) {
            const x = src.box.x + src.box.w + src.lane;
            out.push({x: src.box.x + src.box.w, y: src.y}, {x, y: src.y}, {x, y: src.gap});
            if (outBend) {
                // 接到 elkjs 横段的另一头再往下
                out.push({x: bends[1]!.x, y: src.gap});
                bends = bends.slice(2);
            } else out.push({x: first.x, y: src.gap});
        } else out.push(first);
        if (tgt) {
            const x = tgt.box.x - tgt.lane;
            const tail: Point[] = [];
            if (inBend && bends.length >= 2) {
                tail.push({x: bends.at(-2)!.x, y: tgt.gap});
                bends = bends.slice(0, -2);
            } else tail.push({x: last.x, y: tgt.gap});
            out.push(...bends, ...tail, {x, y: tgt.gap}, {x, y: tgt.y}, {x: tgt.box.x, y: tgt.y});
        } else out.push(...bends, last);
        return dedupePoints(out);
    };

    /**
     * 横向时把一条 elkjs 的线两头挪到错开以后的高度（`endY`）：出口后（入口前）那道竖道的上端（下端）跟着挪。原来直着出去（进来）
     * 的线要改高度时，在出口后（入口前）那道空隙里挑一道拐一下；两头都要改、中间又没有竖道时只拐一次。
     */
    const fanEnds = (raw: readonly Point[], sY: number | undefined, tY: number | undefined, sBox: BeatNodeBox | undefined, tBox: BeatNodeBox | undefined): readonly Point[] => {
        const n = raw.length;
        const sMove = sY !== undefined && !same(sY, raw[0]!.y);
        const tMove = tY !== undefined && !same(tY, raw[n - 1]!.y);
        if (!sMove && !tMove) return raw;
        const p = raw.map((q) => ({x: q.x, y: q.y}));
        // 出口后（入口前）那道空隙里有竖道：见上面 `addEnd` 的分类，判据相同
        const sTurns = n >= 3 && same(p[1]!.y, p[0]!.y) && same(p[2]!.x, p[1]!.x) && (!sBox || sBox.col < 0 || p[1]!.x <= bands[sBox.col]!.end + SPACING.layer + 1);
        const tTurns = n >= 3 && same(p[n - 2]!.y, p[n - 1]!.y) && same(p[n - 3]!.x, p[n - 2]!.x) && (!tBox || tBox.col < 0 || p[n - 2]!.x >= bands[tBox.col]!.start - SPACING.layer - 1);
        const exitAt = (box: BeatNodeBox | undefined, fallback: number) => (box && box.col >= 0 ? bands[box.col]!.end : fallback);
        const entryAt = (box: BeatNodeBox | undefined, fallback: number) => (box && box.col >= 0 ? bands[box.col]!.start : fallback);
        const within = (x: number, a: number, b: number) => Math.max(Math.min(a, b) + 4, Math.min(Math.max(a, b) - 4, x));
        if (n === 2 && sMove && tMove) {
            const x = within(pickLane(entryAt(tBox, p[1]!.x), -1, sY!, tY!, ENTRY_LANE), p[0]!.x, p[1]!.x);
            return [{x: p[0]!.x, y: sY!}, {x, y: sY!}, {x, y: tY!}, {x: p[1]!.x, y: tY!}];
        }
        let head: Point[] = [];
        let tail: Point[] = [];
        if (sMove) {
            if (sTurns) {
                p[0]!.y = sY!;
                p[1]!.y = sY!;
            } else {
                const x = within(pickLane(exitAt(sBox, p[0]!.x), 1, sY!, p[0]!.y), p[0]!.x, p[1]!.x);
                head = [{x: p[0]!.x, y: sY!}, {x, y: sY!}, {x, y: p[0]!.y}];
            }
        }
        if (tMove) {
            if (tTurns) {
                p[n - 1]!.y = tY!;
                p[n - 2]!.y = tY!;
            } else {
                const x = within(pickLane(entryAt(tBox, p[n - 1]!.x), -1, p[n - 1]!.y, tY!, ENTRY_LANE), p[n - 2]!.x, p[n - 1]!.x);
                tail = [{x, y: p[n - 1]!.y}, {x, y: tY!}, {x: p[n - 1]!.x, y: tY!}];
            }
        }
        return dedupePoints([...(head.length > 0 ? head : [p[0]!]), ...p.slice(1, -1), ...(tail.length > 0 ? tail : [p[n - 1]!])]);
    };

    // ---- elkjs 的线：先读出折线（原样的走线都记下来，改道、挑空隙时避开它们） ----
    const edgeInfo = new Map<string, BeatGraphEdge>(spec.shortEdges.map((e) => [e.id, e]));
    const refByConnector = new Map(spec.refs.map((r) => [connectorId(r.id), r]));
    const hostOfRefPort = new Map(spec.refs.map((r) => [refPortId(r.id), r.hostId]));
    /** 线头接的是端口时换回节点：拍卡上引用节点的端口查表，块的行端口按最后一个“#”切开。 */
    const nodeOfEnd = (id: string) => hostOfRefPort.get(id) ?? (id.includes("#") ? id.slice(0, id.lastIndexOf("#")) : id);
    interface ElkLine {
        readonly id: string;
        readonly sourceId: string;
        readonly targetId: string;
        readonly sRow: number | null;
        readonly tRow: number | null;
        readonly raw: readonly Point[];
    }
    const lines: ElkLine[] = [];
    for (const e of result.edges ?? []) {
        const sec = e.sections?.[0];
        if (!sec) continue;
        const sourceId = nodeOfEnd(e.sources[0]!);
        const targetId = nodeOfEnd(e.targets[0]!);
        const sr = rectOf.get(sourceId);
        const tr = rectOf.get(targetId);
        if (sr) claimPort(sourceId, sideOf(sr, sec.startPoint), crossAlong(ax, sideOf(sr, sec.startPoint), sec.startPoint));
        if (tr) claimPort(targetId, sideOf(tr, sec.endPoint), crossAlong(ax, sideOf(tr, sec.endPoint), sec.endPoint));
        const raw = [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint];
        recordRuns(raw);
        const ref = refByConnector.get(e.id);
        const info = edgeInfo.get(e.id);
        const sRow = ref ? (ref.side === "after" ? ref.hostRow : null) : (info?.sourceRow ?? null);
        const tRow = ref ? (ref.side === "before" ? ref.hostRow : null) : (info?.targetRow ?? null);
        lines.push({id: e.id, sourceId, targetId, sRow, tRow, raw});
    }

    // ---- 块的一行一边的几个线头：在那一行的高度里错开，一条线一个入口（开发者 12-13：几条前因并成一段分不清） ----
    // 线头的键：`<线的 id>|s`（前因那头）、`<线的 id>|t`（后果那头）。自己画的线（远距、同列、两头有没先后的、场里的小括弧）
    // 在这里先占一个位置，画的时候按键取。
    const same = (a: number, b: number) => Math.abs(a - b) < 0.5;
    const rowGroups = new Map<string, {readonly box: BeatNodeBox; readonly row: number; readonly side: "L" | "R"; readonly ends: (RowEnd & {readonly key: string})[]}>();
    const addEnd = (nodeId: string, row: number | null, side: "L" | "R", key: string, cls: RowEnd["cls"], slot = 0) => {
        const box = nodes.get(nodeId);
        if (row === null || !box?.rows) return;
        const gk = `${nodeId}#${row}#${side}`;
        const g = rowGroups.get(gk) ?? rowGroups.set(gk, {box, row, side, ends: []}).get(gk)!;
        g.ends.push({id: key, key, cls, slot});
    };
    for (const l of lines) {
        const p = l.raw;
        const n = p.length;
        if (l.tRow !== null) {
            if (H) {
                // 进线：最后一段横着进来；它前面那一段在入口前那道空隙里竖着时，竖道的位置与从哪边来决定上下次序。竖道在更前面
                // 的空隙里（经过中间几层的虚节点直着进来）的算直着进来
                const gapStart = (bands[nodes.get(l.targetId)?.col ?? 0]?.start ?? 0) - SPACING.layer - 1;
                const turns = n >= 3 && same(p[n - 2]!.y, p[n - 1]!.y) && same(p[n - 3]!.x, p[n - 2]!.x) && p[n - 2]!.x >= gapStart;
                addEnd(l.targetId, l.tRow, "L", `${l.id}|t`, turns ? (p[n - 3]!.y < p[n - 1]!.y ? "up" : "down") : "straight", turns ? p[n - 2]!.x : 0);
            } else {
                const bends = p.slice(1, -1);
                const above = bands[nodes.get(l.targetId)?.col ?? 0]?.start ?? 0;
                const from = bends.length >= 2 && bends.at(-1)!.y > above - SPACING.layer ? bends.at(-2)!.x : p[n - 1]!.x;
                addEnd(l.targetId, l.tRow, "L", `${l.id}|t`, "up", from);
            }
        }
        if (l.sRow !== null) {
            if (H) {
                const gapEnd = (bands[nodes.get(l.sourceId)?.col ?? 0]?.end ?? 0) + SPACING.layer + 1;
                const turns = n >= 3 && same(p[1]!.y, p[0]!.y) && same(p[2]!.x, p[1]!.x) && p[1]!.x <= gapEnd;
                addEnd(l.sourceId, l.sRow, "R", `${l.id}|s`, turns ? (p[2]!.y < p[0]!.y ? "up" : "down") : "straight", turns ? p[1]!.x : 0);
            } else {
                const bends = p.slice(1, -1);
                const below = bands[nodes.get(l.sourceId)?.col ?? 0]?.end ?? 0;
                const to = bends.length >= 2 && bends[0]!.y < below + SPACING.layer ? bends[1]!.x : p[0]!.x;
                addEnd(l.sourceId, l.sRow, "R", `${l.id}|s`, "down", to);
            }
        }
    }
    for (const e of [...spec.longEdges, ...spec.looseEdges, ...spec.sameColumnEdges]) {
        addEnd(e.sourceId, e.sourceRow, "R", `${e.id}|s`, "tail");
        // 同一列里互为前因：横向时进后一行的右边（见下面“同一列里互为前因”）
        addEnd(e.targetId, e.targetRow, H && spec.sameColumnEdges.includes(e) ? "R" : "L", `${e.id}|t`, "tail");
    }
    for (const e of spec.innerEdges) {
        addEnd(e.sourceId, e.sourceRow, "R", `${e.id}|s`, "tail");
        addEnd(e.targetId, e.targetRow, "R", `${e.id}|t`, "head");
    }
    /**
     * 上下次序（横向，按 elkjs 的竖道排，排出来的几段不互相交叉）：进线里从上面来的，竖道离块越近越靠上；从下面来的，竖道离块越近
     * 越靠下；直着进来的在中间、留在原来的高度。出线倒过来：往上去的竖道离块越近越靠上，往下去的越近越靠下。纵向时进线都从上面的
     * 空隙来、出线都往下面的空隙去：同一行里几条进线按来处从右到左、几条出线按去处从右到左排。
     */
    const endY = new Map<string, number>();
    for (const g of rowGroups.values()) {
        const by = (cls: RowEnd["cls"]) => g.ends.filter((e) => e.cls === cls);
        const ups = by("up").sort((a, b) => (g.side === "L" ? b.slot - a.slot : a.slot - b.slot));
        const downs = by("down").sort((a, b) => (g.side === "L" ? a.slot - b.slot : b.slot - a.slot));
        const straights = by("straight");
        const ordered = [...by("head"), ...ups, ...straights, ...downs, ...by("tail")];
        const pin = H && straights.length > 0 ? ordered.indexOf(straights[0]!) : null;
        const ys = spreadInRow(g.box.y + sceneRowTop(g.row), ordered.length, pin, g.box.y + sceneRowPortY(g.row));
        ordered.forEach((e, i) => endY.set(e.key, ys[i]!));
    }
    /**
     * 纵向时块旁边的道：一条线一道。左边（进线）按行从上到下、同一行里按高度从上到下，越往后越靠外：下面一行的线走外道，竖着下来时
     * 不横穿上面一行的进线。右边（出线）倒过来，越往上的越靠外；场里的小括弧占最里面几道，出线排在它们外面。
     */
    const endLane = new Map<string, number>();
    const endGap = new Map<string, number>();
    const lineByKey = new Map<string, ElkLine>();
    for (const l of lines) {
        lineByKey.set(`${l.id}|s`, l);
        lineByKey.set(`${l.id}|t`, l);
    }
    if (!H) {
        const bySide = new Map<string, {box: BeatNodeBox; side: "L" | "R"; list: {key: string; row: number; y: number; inner: boolean}[]}>();
        for (const g of rowGroups.values()) {
            const k = `${g.box.id}#${g.side}`;
            const s = bySide.get(k) ?? bySide.set(k, {box: g.box, side: g.side, list: []}).get(k)!;
            for (const e of g.ends) s.list.push({key: e.key, row: g.row, y: endY.get(e.key)!, inner: spec.innerEdges.some((x) => e.key === `${x.id}|s` || e.key === `${x.id}|t`)});
        }
        for (const s of bySide.values()) {
            const list = s.list.filter((x) => !x.inner).sort((a, b) => (s.side === "L" ? a.y - b.y : b.y - a.y));
            const innerCount = spec.innerEdges.filter((x) => x.sourceId === s.box.id).length;
            const base = s.side === "R" && innerCount > 0 ? INNER_GAP + innerCount * INNER_STEP : 0;
            list.forEach((x, j) => endLane.set(x.key, base + laneOffset(j)));
            // 每条线在块下面（上面）那道空隙里各挑一条横道：里道的先挑、离块近，外道的离块远，外道的横段不横穿里道的竖段
            for (const x of list) {
                const line = lineByKey.get(x.key);
                if (!line) continue;
                const p = line.raw;
                const b = p.slice(1, -1);
                if (s.side === "R") {
                    const below = bands[s.box.col]!.end;
                    const next = b.length >= 2 && b[0]!.y < below + SPACING.layer ? b[1]!.x : p[0]!.x;
                    endGap.set(x.key, pickLane(below, 1, s.box.x + s.box.w + endLane.get(x.key)!, next));
                } else {
                    const above = bands[s.box.col]!.start;
                    const prev = b.length >= 2 && b.at(-1)!.y > above - SPACING.layer ? b.at(-2)!.x : p.at(-1)!.x;
                    endGap.set(x.key, pickLane(above, -1, prev, s.box.x - endLane.get(x.key)!));
                }
            }
        }
    }

    const sections = new Map<string, {pts: Point[]; geo: Seg[]}>();
    const edges: BeatEdgePath[] = [];
    const connectors: BeatEdgePath[] = [];
    for (const l of lines) {
        const sBox = nodes.get(l.sourceId);
        const tBox = nodes.get(l.targetId);
        const sKey = `${l.id}|s`;
        const tKey = `${l.id}|t`;
        let pts: readonly Point[];
        if (H) pts = fanEnds(l.raw, endY.get(sKey), endY.get(tKey), sBox, tBox);
        else {
            pts = sideLanes(
                l.raw,
                sBox && l.sRow !== null ? {box: sBox, y: endY.get(sKey) ?? sBox.y + sceneRowPortY(l.sRow), lane: endLane.get(sKey) ?? ROW_STUB, gap: endGap.get(sKey) ?? bands[sBox.col]!.end + LANE_GAP} : null,
                tBox && l.tRow !== null ? {box: tBox, y: endY.get(tKey) ?? tBox.y + sceneRowPortY(l.tRow), lane: endLane.get(tKey) ?? ROW_STUB, gap: endGap.get(tKey) ?? bands[tBox.col]!.start - LANE_GAP} : null,
            );
        }
        if (pts !== l.raw) recordRuns(pts);
        const geo = roundedGeometry(pts, 8);
        if (l.id.startsWith("chain:")) {
            sections.set(l.id, {pts: [...pts], geo});
            continue;
        }
        const ref = refByConnector.get(l.id);
        if (ref) {
            connectors.push(pathOf(l.id, "connector", l.sourceId, l.targetId, geo, 0, undefined, [], ref.id));
            continue;
        }
        const info = edgeInfo.get(l.id);
        edges.push(pathOf(l.id, "cause", l.sourceId, l.targetId, geo, info?.span ?? 0, info?.via, info?.members ?? []));
    }
    // 框里相邻两拍之间的前因：把经过占位节点的那几段接起来（穿过占位节点的那一截是直线）
    for (const e of spec.shortEdges) {
        const chain = spec.chainOf.get(e.id);
        if (!chain) continue;
        const pieces = chain.map((id) => sections.get(id)).filter((x): x is {pts: Point[]; geo: Seg[]} => Boolean(x));
        if (pieces.length !== chain.length) continue;
        const geo: Seg[] = [];
        pieces.forEach((p, i) => {
            if (i > 0) {
                const a = pieces[i - 1]!.pts.at(-1)!;
                const b = p.pts[0]!;
                if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 0.5) geo.push({k: "L", a, b});
            }
            geo.push(...p.geo);
        });
        edges.push(pathOf(e.id, "cause", e.sourceId, e.targetId, geo, e.span, e.via, e.members));
    }

    /**
     * 拍卡边上给自己画的线挑一个入口：离中间最近（给了 `toward` 时离它最近：线从哪边来就接哪边，不横穿这条边上别的入口）、与已有
     * 入口都隔开 `SPACING.port` 的；这一边挤满了就挑离已有入口最远的那一点（每 2 像素试一次）。挑中的记下来，下一条线避开它。
     * 卡边外面半个空隙里别的线的横段也算占着（入口一出来就会和它们并排）。
     */
    const freePort = (box: Rect & {readonly id: string}, side: Side, toward?: number): number => {
        const edgeF = side === "end" ? ax.flow(box) + ax.flowSize(box) : ax.flow(box);
        const w0 = side === "end" ? edgeF : edgeF - SPACING.layer / 2;
        const w1 = side === "end" ? edgeF + SPACING.layer / 2 : edgeF;
        const nearRuns = side === "start" || side === "end" ? flowRuns.near(w0, w1).filter((r) => r.f1 > w0 + 1 && r.f0 < w1 - 1).map((r) => r.c) : [];
        const taken = [...(ports.get(`${box.id}:${side}`) ?? []), ...nearRuns];
        const size = side === "start" || side === "end" ? ax.crossSize(box) : ax.flowSize(box);
        const base = side === "start" || side === "end" ? ax.cross(box) : ax.flow(box);
        const center = base + size / 2;
        const gapAt = (c: number) => taken.reduce((m, t) => Math.min(m, Math.abs(t - c)), Number.POSITIVE_INFINITY);
        if (toward !== undefined) {
            const want = Math.min(base + size - 8, Math.max(base + 8, toward));
            let pick: number | undefined;
            for (let c = base + 8; c <= base + size - 8; c += 2) {
                if (gapAt(c) >= SPACING.port && (pick === undefined || Math.abs(c - want) < Math.abs(pick - want))) pick = c;
            }
            if (pick !== undefined) {
                claimPort(box.id, side, pick);
                return pick;
            }
        }
        for (let k = 0; k < 16; k += 1) {
            const c = center + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * SPACING.port;
            if (c < base + 8 || c > base + size - 8) continue;
            if (gapAt(c) >= SPACING.port) {
                claimPort(box.id, side, c);
                return c;
            }
        }
        let best = center;
        for (let c = base + 6; c <= base + size - 6; c += 2) if (gapAt(c) > gapAt(best)) best = c;
        claimPort(box.id, side, best);
        return best;
    };

    /** 块的行上的出口与入口（左右两边、那一行的高度）。 */
    const rowAttach = (box: Rect, row: number, role: "in" | "out", key: string): Attach => ({
        p: {x: box.x + (role === "in" ? 0 : box.w), y: endY.get(key) ?? box.y + sceneRowPortY(row)},
        axis: H ? "flow" : "cross",
        sign: 1,
        stub: endLane.get(key) ?? ROW_STUB,
    });
    /** 拍卡在先后轴一侧的出口或入口（`toward`：线从横轴上哪里来）。`sign` 见 `Attach`。 */
    const cardAttach = (box: Rect & {readonly id: string}, side: "start" | "end", sign: 1 | -1, toward?: number): Attach => {
        const c = freePort(box, side, toward);
        return {p: ax.pt(side === "end" ? ax.flow(box) + ax.flowSize(box) : ax.flow(box), c), axis: "flow", sign};
    };
    /** 出口沿它的方向走到先后轴上的 `lane`（两层之间的空隙）：沿横轴出来的先走一小截再拐。 */
    const leave = (a: Attach, lane: number): Point[] => {
        if (a.axis === "flow") return [a.p, ax.pt(lane, ax.crossOfPoint(a.p))];
        const c = ax.crossOfPoint(a.p) + a.sign * (a.stub ?? ROW_STUB);
        return [a.p, ax.pt(ax.flowOfPoint(a.p), c), ax.pt(lane, c)];
    };
    /** 从先后轴上的 `lane` 走进入口（`leave` 倒过来）。 */
    const enter = (a: Attach, lane: number): Point[] => {
        if (a.axis === "flow") return [ax.pt(lane, ax.crossOfPoint(a.p)), a.p];
        const c = ax.crossOfPoint(a.p) - a.sign * (a.stub ?? ROW_STUB);
        return [ax.pt(lane, c), ax.pt(ax.flowOfPoint(a.p), c), a.p];
    };
    /** 出口或入口在横轴上的位置（找竖道、横道时用）：沿横轴出来的按它拐弯的那一点。 */
    const crossOfAttach = (a: Attach, role: "in" | "out") => (a.axis === "flow" ? ax.crossOfPoint(a.p) : ax.crossOfPoint(a.p) + (role === "out" ? a.sign : -a.sign) * (a.stub ?? ROW_STUB));
    const bandEnd = (box: BeatNodeBox) => (box.col >= 0 ? bands[box.col]!.end : ax.flow(box) + ax.flowSize(box));
    const bandStart = (box: BeatNodeBox) => (box.col >= 0 ? bands[box.col]!.start : ax.flow(box));

    // 同一列里互为前因：拐到这一列后面那道空隙里再回来。拍卡从后侧出、后侧进；块的行横向时从右边出、在右边那一行的下半截进
    // （左边被前一层的线占着，绕过去要横穿同一列别的卡）；纵向时从右边出、拐下来再从左边进
    for (const e of spec.sameColumnEdges) {
        const s = nodes.get(e.sourceId);
        const t = nodes.get(e.targetId);
        if (!s || !t) continue;
        const lane0 = Math.max(bandEnd(s), bandEnd(t));
        const a = e.sourceRow !== null ? rowAttach(s, e.sourceRow, "out", `${e.id}|s`) : cardAttach(s, "end", 1);
        let b: Attach;
        if (e.targetRow !== null && !H) b = rowAttach(t, e.targetRow, "in", `${e.id}|t`);
        else if (e.targetRow !== null) b = {p: {x: t.x + t.w, y: endY.get(`${e.id}|t`) ?? t.y + sceneRowPortY(e.targetRow) + 10}, axis: "flow", sign: -1};
        else b = cardAttach(t, "end", -1);
        const lane = pickLane(lane0, 1, crossOfAttach(a, "out"), crossOfAttach(b, "in"));
        edges.push(pathOf(e.id, "cause", e.sourceId, e.targetId, roundedGeometry(dedupePoints([...leave(a, lane), ...enter(b, lane)]), 6), 0, e.via, e.members));
    }

    // 远距前因的整条路径
    const obstacles = flowBuckets<{f0: number; f1: number; c0: number; c1: number}>((o) => [o.f0, o.f1]);
    for (const r of [...nodes.values(), ...refs, ...frameRects]) obstacles.add({f0: ax.flow(r), f1: ax.flow(r) + ax.flowSize(r), c0: ax.cross(r), c1: ax.cross(r) + ax.crossSize(r)});
    const longEdges: BeatEdgePath[] = [];
    for (const e of spec.longEdges) {
        const s = nodes.get(e.sourceId);
        const t = nodes.get(e.targetId);
        if (!s || !t) continue;
        const exitF = bandEnd(s);
        const entryF = bandStart(t);
        // 先按两头的中线找横道，再在拍卡上挑靠横道那一边的入口：横道在卡下面时线接卡边靠下的入口，不横穿这条边上 elkjs 排的
        // 那几条线的线头。块的行入口是定的
        const mid = (box: BeatNodeBox, row: number | null) => (row !== null && H ? box.y + sceneRowPortY(row) : ax.cross(box) + ax.crossSize(box) / 2);
        const blocked: [number, number][] = [];
        for (const o of obstacles.near(exitF, entryF)) if (o.f1 > exitF && o.f0 < entryF) blocked.push([o.c0 - 14, o.c1 + 14]);
        for (const r of flowRuns.near(exitF, entryF)) if (r.f1 > exitF && r.f0 < entryF) blocked.push([r.c - 7, r.c + 7]);
        const cc = freeCross(blocked, (mid(s, e.sourceRow) + mid(t, e.targetRow)) / 2);
        const a = e.sourceRow !== null ? rowAttach(s, e.sourceRow, "out", `${e.id}|s`) : cardAttach(s, "end", 1, cc);
        const b = e.targetRow !== null ? rowAttach(t, e.targetRow, "in", `${e.id}|t`) : cardAttach(t, "start", 1, cc);
        const lane1 = pickLane(exitF, 1, crossOfAttach(a, "out"), cc);
        const lane2 = pickLane(entryF, -1, cc, crossOfAttach(b, "in"), ENTRY_LANE);
        const pts = [...leave(a, lane1), ax.pt(lane1, cc), ax.pt(lane2, cc), ...enter(b, lane2)];
        longEdges.push(pathOf(e.id, "long", e.sourceId, e.targetId, roundedGeometry(dedupePoints(pts), 8), e.span, e.via, e.members));
        flowRuns.add({f0: Math.min(lane1, lane2), f1: Math.max(lane1, lane2), c: cc});
    }

    // 一场里不相邻两拍之间的前因：块右边的小括弧，从前一行出、进后一行的下半截（上半截是那一行自己的出口）。套着的括弧一道比
    // 一道远：短的在里面
    const innerByNode = new Map<string, BeatGraphEdge[]>();
    for (const e of spec.innerEdges) (innerByNode.get(e.sourceId) ?? innerByNode.set(e.sourceId, []).get(e.sourceId)!).push(e);
    for (const [nodeId, list] of innerByNode) {
        const box = nodes.get(nodeId);
        if (!box) continue;
        const sorted = [...list].sort((a, b) => a.targetRow! - a.sourceRow! - (b.targetRow! - b.sourceRow!));
        sorted.forEach((e, i) => {
            const level = sorted.slice(0, i).filter((o) => o.sourceRow! >= e.sourceRow! && o.targetRow! <= e.targetRow!).length;
            const x = box.x + box.w + INNER_GAP + level * INNER_STEP;
            const y0 = endY.get(`${e.id}|s`) ?? box.y + sceneRowPortY(e.sourceRow!);
            const y1 = endY.get(`${e.id}|t`) ?? box.y + sceneRowPortY(e.targetRow!) + 10;
            const pts = [{x: box.x + box.w, y: y0}, {x, y: y0}, {x, y: y1}, {x: box.x + box.w, y: y1}];
            edges.push(pathOf(e.id, "inner", nodeId, nodeId, roundedGeometry(pts, 5), 0, e.via, e.members));
        });
    }

    // 没先后的拍：放在作者建它的地方（某拍那张卡往后几列、附近几列排好的卡外面），推开到不压别的卡。外缘按附近几列量，不按
    // 全书：全书的横轴是所有列里最宽处撑出来的（r2 横向 2400 多），按它量会把没先后的拍放到离上下文很远的地方
    const pitch = flowPitch(bands);
    const flowAtCol = (c: number): number => flowAtColumn(bands, c);
    const placedObstacles = flowBuckets<Rect>((r) => [ax.flow(r), ax.flow(r) + ax.flowSize(r)]);
    for (const r of [...nodes.values(), ...refs, ...frameRects]) placedObstacles.add(r);
    // 远距前因的整条路径平时不画，选中时画；它走的横道就在内容外缘，没先后的拍也放在外缘，所以把它当障碍让开
    for (const e of longEdges) {
        const pts = sampleGeometry(e.segs);
        for (let i = 1; i < pts.length; i += 1) {
            const a = pts[i - 1]!;
            const b = pts[i]!;
            placedObstacles.add({x: Math.min(a.x, b.x) - 4, y: Math.min(a.y, b.y) - 4, w: Math.abs(b.x - a.x) + 8, h: Math.abs(b.y - a.y) + 8});
        }
    }
    const causeOf = new Map<string, string[]>();
    for (const e of spec.looseEdges) for (const m of e.members) (causeOf.get(m.targetBeatId) ?? causeOf.set(m.targetBeatId, []).get(m.targetBeatId)!).push(e.sourceId);
    const overlaps = (r: Rect) => placedObstacles.near(ax.flow(r) - 16, ax.flow(r) + ax.flowSize(r) + 16).some((o) => r.x < o.x + o.w + 16 && o.x < r.x + r.w + 16 && r.y < o.y + o.h + 16 && o.y < r.y + r.h + 16);
    /**
     * 记着“在哪一拍附近”的参照节点。参照是还没放的没先后的拍（第八段：在虚线框旁边按 `Tab` 建的）时先等它放好；参照不在图上
     * （“只留这些”藏起来了、删掉了）时按前因放。
     */
    const anchorOf = (b: Beat, rest: readonly Beat[]): BeatNodeBox | "wait" | null => {
        const pos = b.canvasPos;
        if (!pos) return null;
        const near = nodes.get(spec.nodeOfBeat.get(pos.nearBeatId) ?? pos.nearBeatId);
        if (near) return near;
        return rest.some((r) => r.id === pos.nearBeatId && r.id !== b.id) ? "wait" : null;
    };
    const anchorCol = (b: Beat): number | null => {
        const near = b.canvasPos ? nodes.get(spec.nodeOfBeat.get(b.canvasPos.nearBeatId) ?? "") : undefined;
        return near ? near.col + b.canvasPos!.dCol : null;
    };
    /** 先后轴上 `f` 附近（前后各两列）排好的东西在横轴上的最外缘；附近什么都没有时取中间。 */
    const localCrossEnd = (f: number): number => {
        let m = Number.NEGATIVE_INFINITY;
        for (const r of placedObstacles.near(f - 2 * pitch, f + CARD.w + 2 * pitch)) {
            if (ax.flow(r) + ax.flowSize(r) < f - 2 * pitch || ax.flow(r) > f + CARD.w + 2 * pitch) continue;
            m = Math.max(m, ax.cross(r) + ax.crossSize(r));
        }
        return Number.isFinite(m) ? m : (crossStart + crossEnd) / 2;
    };
    const unplacedOrder = [...spec.unplaced].sort((a, b) => Number(anchorCol(b) !== null) - Number(anchorCol(a) !== null));
    for (let round = 0, rest = unplacedOrder; rest.length > 0 && round <= spec.unplaced.length; round += 1) {
        const later: Beat[] = [];
        for (const b of rest) {
            let f: number;
            let c: number;
            const pos = b.canvasPos;
            const anchor = anchorOf(b, rest);
            if (anchor === "wait" && round < spec.unplaced.length) {
                later.push(b);
                continue;
            }
            if (pos && (pos.rel ?? "edge") === "card" && anchor && anchor !== "wait") {
                // 按卡量：先后轴上从参照那一列（参照也没先后时从它的卡）往后 dCol 列，横轴上从参照节点的上边（左边）量 dy
                f = anchor.unplaced ? ax.flow(anchor) + pos.dCol * pitch : flowAtCol(anchor.col + pos.dCol);
                c = ax.cross(anchor) + pos.dy;
            } else if (anchorCol(b) !== null) {
                f = flowAtCol(anchorCol(b)!);
                c = localCrossEnd(f) + UNPLACED_GAP + b.canvasPos!.dy;
            } else {
                const causes = (causeOf.get(b.id) ?? []).map((id) => nodes.get(id)).filter((x): x is BeatNodeBox => Boolean(x));
                const waiting = (causeOf.get(b.id) ?? []).some((id) => !nodes.has(id) && rest.some((r) => r.id === id));
                if (waiting && round < spec.unplaced.length) {
                    later.push(b);
                    continue;
                }
                f = causes.length > 0 ? Math.max(...causes.map((x) => ax.flow(x))) + pitch : flowAtCol(bands.length + 0.5);
                c = causes.length > 0 && causes.every((x) => x.unplaced) ? ax.cross(causes[0]!) : localCrossEnd(f) + UNPLACED_GAP;
            }
            let p = ax.pt(f, c);
            let box: BeatNodeBox = {id: b.id, kind: "beat", beatIds: [b.id], col: -1, unplaced: true, x: p.x, y: p.y, w: CARD.w, h: CARD.h};
            // 不压排好的卡、也不压别的没先后的拍：沿横轴往外推
            for (let guard = 0; overlaps(box) && guard < 200; guard += 1) {
                c += 24;
                p = ax.pt(f, c);
                box = {...box, x: p.x, y: p.y};
            }
            nodes.set(b.id, box);
            placedObstacles.add(box);
        }
        rest = later;
    }

    // 两头有没先后的拍的前因：从前因出来，在它后面的空隙里转到后果的高度，进后果的前侧（后果不在后面时进它的后侧）。
    // 没先后的拍排在所有排好的卡外面，横段走在卡外，不穿卡；入口与竖道照样错开。
    for (const e of spec.looseEdges) {
        const s = nodes.get(e.sourceId);
        const t = nodes.get(e.targetId);
        if (!s || !t) continue;
        const tMid = ax.cross(t) + ax.crossSize(t) / 2;
        const a = e.sourceRow !== null ? rowAttach(s, e.sourceRow, "out", `${e.id}|s`) : cardAttach(s, "end", 1, tMid);
        const sEnd = bandEnd(s);
        const tStart = ax.flow(t);
        const forward = tStart >= sEnd + 2 * LANE_GAP;
        const b = e.targetRow !== null ? rowAttach(t, e.targetRow, "in", `${e.id}|t`) : cardAttach(t, forward ? "start" : "end", forward ? 1 : -1, crossOfAttach(a, "out"));
        // 往后走时竖道夹在前因这一层与后果之间：没先后的拍可能就放在这道空隙里，竖道挑到它后面去就从它身上横穿过去
        const lane = forward ? Math.max(sEnd + 4, Math.min(tStart - LANE_GAP, pickLane(sEnd, 1, crossOfAttach(a, "out"), crossOfAttach(b, "in")))) : Math.max(sEnd, ax.flow(t) + ax.flowSize(t)) + LANE_GAP * 2;
        edges.push(pathOf(e.id, "cause", e.sourceId, e.targetId, roundedGeometry(dedupePoints([...leave(a, lane), ...enter(b, lane)]), 8), 0, e.via, e.members));
    }

    let width = result.width ?? 0;
    let height = result.height ?? 0;
    for (const b of nodes.values()) {
        width = Math.max(width, b.x + b.w + SPACING.padding);
        height = Math.max(height, b.y + b.h + SPACING.padding);
    }
    for (const e of [...longEdges, ...edges]) {
        width = Math.max(width, e.bbox.x + e.bbox.w + SPACING.padding);
        height = Math.max(height, e.bbox.y + e.bbox.h + SPACING.padding);
    }
    const all = [...edges, ...longEdges, ...connectors];
    return {
        dir,
        placement: String(result.layoutOptions?.["elk.layered.nodePlacement.strategy"] ?? ""),
        spec,
        nodes,
        refs,
        refById: new Map(refs.map((r) => [r.ref.id, r])),
        frames,
        edges,
        longEdges,
        connectors,
        edgeById: new Map(all.map((e) => [e.id, e])),
        bands,
        width,
        height,
        crossStart,
        crossEnd,
    };
}

/** 列与列的平均间距（先后轴上，世界坐标）；不到两列时取一张卡宽加层间距。没先后的拍按卡量时，参照也没先后就按它往后几个列距。 */
export function flowPitch(bands: readonly ColumnBand[]): number {
    return bands.length > 1 ? (bands.at(-1)!.start - bands[0]!.start) / (bands.length - 1) : CARD.w + SPACING.layer;
}

/** 第 `c` 列（可以是小数、负数、超出末列）在先后轴上的起点：列与列之间按两列的起点线性插，两头之外按平均间距。 */
export function flowAtColumn(bands: readonly ColumnBand[], c: number): number {
    if (bands.length === 0) return SPACING.padding;
    const pitch = flowPitch(bands);
    if (c <= 0) return bands[0]!.start + c * pitch;
    if (c >= bands.length - 1) return bands.at(-1)!.start + (c - (bands.length - 1)) * pitch;
    const i = Math.floor(c);
    return bands[i]!.start + (c - i) * (bands[i + 1]!.start - bands[i]!.start);
}

/** {@link flowAtColumn} 反过来：先后轴上的 `f` 落在第几列（小数）。双击空白建拍时，宿主据此记“在哪一拍往后几列”。 */
export function columnAtFlow(bands: readonly ColumnBand[], f: number): number {
    if (bands.length === 0) return 0;
    const pitch = flowPitch(bands);
    const first = bands[0]!.start;
    const last = bands.at(-1)!.start;
    if (f <= first) return (f - first) / pitch;
    if (f >= last) return bands.length - 1 + (f - last) / pitch;
    let lo = 0;
    let hi = bands.length - 1;
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (bands[mid]!.start <= f) lo = mid;
        else hi = mid;
    }
    const span = bands[lo + 1]!.start - bands[lo]!.start;
    return lo + (span > 0 ? (f - bands[lo]!.start) / span : 0);
}

/** 入口沿着卡边的位置：在先后轴两侧时是横坐标（横轴），在另两侧时是先后坐标。 */
function crossAlong(ax: Axes, side: Side, p: Point): number {
    return side === "start" || side === "end" ? ax.crossOfPoint(p) : ax.flowOfPoint(p);
}

/** 在被占的区间之外找一条横道：离 `pref` 最近的空处；排好的图最外面总是空的。 */
function freeCross(blocked: readonly (readonly [number, number])[], pref: number): number {
    const merged: [number, number][] = [];
    for (const [a, b] of [...blocked].sort((x, y) => x[0] - y[0])) {
        const last = merged.at(-1);
        if (last && a <= last[1]) last[1] = Math.max(last[1], b);
        else merged.push([a, b]);
    }
    if (merged.every(([a, b]) => pref < a || pref > b)) return pref;
    let best = pref;
    let bestD = Number.POSITIVE_INFINITY;
    const gaps: [number, number][] = [[Number.NEGATIVE_INFINITY, merged[0]![0]]];
    for (let i = 1; i < merged.length; i += 1) gaps.push([merged[i - 1]![1], merged[i]![0]]);
    gaps.push([merged.at(-1)![1], Number.POSITIVE_INFINITY]);
    for (const [a, b] of gaps) {
        if (b - a < 2) continue;
        const c = Math.max(a + 1, Math.min(b - 1, pref));
        const d = Math.abs(c - pref);
        if (d < bestD) {
            bestD = d;
            best = c;
        }
    }
    return best;
}

function dedupePoints(pts: readonly Point[]): Point[] {
    const out: Point[] = [];
    for (const p of pts) {
        const last = out.at(-1);
        if (last && Math.abs(last.x - p.x) < 0.5 && Math.abs(last.y - p.y) < 0.5) continue;
        out.push(p);
    }
    // 去掉共线的中间点（横道恰好与出口同高时）
    const res: Point[] = [];
    for (const p of out) {
        while (res.length >= 2) {
            const a = res.at(-2)!;
            const b = res.at(-1)!;
            const collinear = (Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - p.x) < 0.5) || (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - p.y) < 0.5);
            if (!collinear) break;
            res.pop();
        }
        res.push(p);
    }
    return res;
}

// ---------------------------------------------------------------------------
// 路径几何：直线与二次贝塞尔段（圆角），转成 SVG 的 d、包围盒与中点
// ---------------------------------------------------------------------------

export type Seg = {readonly k: "L"; readonly a: Point; readonly b: Point} | {readonly k: "Q"; readonly a: Point; readonly c: Point; readonly b: Point};

/** 折线的拐点画成圆角（半径不超过相邻两段各自的一半）。 */
function roundedGeometry(pts: readonly Point[], radius: number): Seg[] {
    if (pts.length < 2) return [];
    const segs: Seg[] = [];
    let cur = pts[0]!;
    for (let i = 1; i < pts.length - 1; i += 1) {
        const p = pts[i]!;
        const prev = pts[i - 1]!;
        const next = pts[i + 1]!;
        const lin = Math.hypot(p.x - prev.x, p.y - prev.y);
        const lout = Math.hypot(next.x - p.x, next.y - p.y);
        const r = Math.min(radius, lin / 2, lout / 2);
        if (r < 0.5 || lin === 0 || lout === 0) {
            segs.push({k: "L", a: cur, b: p});
            cur = p;
            continue;
        }
        const inPt = {x: p.x - ((p.x - prev.x) / lin) * r, y: p.y - ((p.y - prev.y) / lin) * r};
        const outPt = {x: p.x + ((next.x - p.x) / lout) * r, y: p.y + ((next.y - p.y) / lout) * r};
        segs.push({k: "L", a: cur, b: inPt});
        segs.push({k: "Q", a: inPt, c: p, b: outPt});
        cur = outPt;
    }
    segs.push({k: "L", a: cur, b: pts.at(-1)!});
    return segs;
}

const f1 = (n: number) => Math.round(n * 10) / 10;

export function dOf(segs: readonly Seg[]): string {
    if (segs.length === 0) return "";
    const parts = [`M ${f1(segs[0]!.a.x)} ${f1(segs[0]!.a.y)}`];
    for (const s of segs) {
        if (s.k === "L") parts.push(`L ${f1(s.b.x)} ${f1(s.b.y)}`);
        else parts.push(`Q ${f1(s.c.x)} ${f1(s.c.y)} ${f1(s.b.x)} ${f1(s.b.y)}`);
    }
    return parts.join(" ");
}

function sampleSeg(s: Seg, n: number): Point[] {
    if (s.k === "L") return [s.a, s.b];
    const out: Point[] = [];
    for (let i = 0; i <= n; i += 1) {
        const t = i / n;
        const u = 1 - t;
        out.push({x: u * u * s.a.x + 2 * u * t * s.c.x + t * t * s.b.x, y: u * u * s.a.y + 2 * u * t * s.c.y + t * t * s.b.y});
    }
    return out;
}

export function sampleGeometry(segs: readonly Seg[]): Point[] {
    const out: Point[] = [];
    for (const s of segs) {
        const pts = sampleSeg(s, 6);
        if (out.length > 0) pts.shift();
        out.push(...pts);
    }
    return out;
}

function pathOf(id: string, kind: BeatPathKind, sourceId: string, targetId: string, segs: readonly Seg[], span: number, via: number | undefined, members: readonly BeatEdgeMember[], refId?: string): BeatEdgePath {
    const pts = sampleGeometry(segs);
    let x0 = Number.POSITIVE_INFINITY;
    let y0 = Number.POSITIVE_INFINITY;
    let x1 = Number.NEGATIVE_INFINITY;
    let y1 = Number.NEGATIVE_INFINITY;
    for (const p of pts) {
        x0 = Math.min(x0, p.x);
        y0 = Math.min(y0, p.y);
        x1 = Math.max(x1, p.x);
        y1 = Math.max(y1, p.y);
    }
    // 一半长度处
    let total = 0;
    for (let i = 1; i < pts.length; i += 1) total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    let acc = 0;
    let mid: Point = pts[0] ?? {x: 0, y: 0};
    for (let i = 1; i < pts.length; i += 1) {
        const l = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
        if (acc + l >= total / 2 && l > 0) {
            const k = (total / 2 - acc) / l;
            mid = {x: pts[i - 1]!.x + (pts[i]!.x - pts[i - 1]!.x) * k, y: pts[i - 1]!.y + (pts[i]!.y - pts[i - 1]!.y) * k};
            break;
        }
        acc += l;
    }
    return {id, kind, sourceId, targetId, d: dOf(segs), segs, bbox: {x: x0, y: y0, w: x1 - x0, h: y1 - y0}, mid, span, members, ...(via !== undefined ? {via} : {}), ...(refId ? {refId} : {})};
}

// ---------------------------------------------------------------------------
// 跑 elkjs（调用方给跑法：页面里是 Worker，Bun 脚本里直接跑）
// ---------------------------------------------------------------------------

export type ElkRunner = (graph: ElkNode) => Promise<ElkNode>;

export async function layoutBeatGraph(spec: BeatGraphSpec, dir: BeatDirection, run: ElkRunner, overrides?: ElkOverrides): Promise<BeatLayout> {
    return readElkLayout(spec, await run(toElkGraph(spec, dir, overrides)), dir);
}

// ---------------------------------------------------------------------------
// 标尺（按列算，位置由 `BeatLayout.bands` 换算）：只写时间，不写章
// ---------------------------------------------------------------------------

export interface RulerSegment {
    readonly key: string;
    /** 列号。 */
    readonly start: number;
    readonly end: number;
    readonly label: string;
}

/**
 * 标尺只写时间（nb-time 算出的范围）：一列里只有一种标尺字时写它；一场戏这种一列里几拍时间不同的，写从最早到最晚
 * （“第 42 到 43 天”）。两列写着同一段、中间几列没写时间的也算这一段（先后与时间一致时它们只能落在这里）；相同的相邻几列
 * 合成一格。没有时间的地方空着。
 */
export function beatRulerSegments(idx: BeatIndex, columns: BeatColumns, times: BeatTimes): RulerSegment[] {
    const anchor = dayOneTick(idx);
    const raw: (string | null)[] = columns.columns.map((c) => {
        const labels: string[] = [];
        let lo = Number.POSITIVE_INFINITY;
        let hi = Number.NEGATIVE_INFINITY;
        for (const id of c.beatIds) {
            const t = times.byBeat.get(id);
            if (!t?.rulerLabel) continue;
            if (!labels.includes(t.rulerLabel)) labels.push(t.rulerLabel);
            if (t.lo !== undefined) lo = Math.min(lo, t.lo);
            if (t.hi !== undefined) hi = Math.max(hi, t.hi);
        }
        if (labels.length <= 1) return labels[0] ?? null;
        return Number.isFinite(lo) && Number.isFinite(hi) ? formatBeatRange(idx, lo, hi, anchor, false).ruler || labels[0]! : labels[0]!;
    });
    const filled = [...raw];
    let lastIdx = -1;
    for (let i = 0; i < raw.length; i += 1) {
        if (raw[i] === null) continue;
        if (lastIdx >= 0 && raw[lastIdx] === raw[i]) for (let j = lastIdx + 1; j < i; j += 1) filled[j] = raw[i]!;
        lastIdx = i;
    }
    const out: RulerSegment[] = [];
    let i = 0;
    while (i < filled.length) {
        const label = filled[i];
        let j = i;
        while (j + 1 < filled.length && filled[j + 1] === label) j += 1;
        if (label) out.push({key: `time${i}`, start: i, end: j, label});
        i = j + 1;
    }
    return out;
}
