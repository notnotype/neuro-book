/**
 * 活态拓扑图的确定性布局：同一份快照与选项永远得到同一组坐标，不量 DOM。横向一条主轴，一列是一批同时进行的节点；循环画成一口凹进去的井，
 * 回边是一条弧，从井底下面绕回开头。坐标单位是 100% 缩放下的 CSS 像素。
 */

import type {WorkflowGraphEdgeKind, WorkflowGraphNode, WorkflowGraphSnapshot, WorkflowLoopKind} from "@notnotype/nb-workflow/protocol";

import {isReadablePreview} from "../format";
import {foldLoopRounds} from "./fold";
import type {ShownRounds} from "./fold";
import {layerGraph} from "./layers";
import {fitText, textWidth} from "./text-metrics";

/** 渲染层按同一套字号画，改这里要同时看 `WorkflowLiveGraph.vue` 的样式。 */
export const GRAPH_TYPE = {title: 13, sub: 11.5, meta: 11, label: 11} as const;

export const GRAPH_METRICS = {
    margin: 24,
    nodeHeight: 66,
    minWidth: 128,
    maxWidth: 220,
    paddingX: 12,
    /** 标题左边的状态点占的宽度。 */
    lead: 14,
    laneGap: 16,
    columnGap: 30,
    viaHeight: 18,
    loopSide: 14,
    loopTop: 30,
    loopBottom: 14,
    /** 回边的弧底到井底的距离：弧上的字压在弧底，整个落在井外。 */
    loopArc: 26,
    /** 边上的字的高度。 */
    labelHeight: 18,
    /** 叠卡露出的后两层各偏移多少。 */
    sheet: 4,
    /** 标题右边的印章、闪电各占的宽度。 */
    seal: 26,
    bolt: 18,
} as const;

export interface LayoutNode {
    readonly id: string;
    readonly node: WorkflowGraphNode;
    readonly column: number;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    /** 按卡片宽度截断后的字；原文在 `node` 里。 */
    readonly title: string;
    /** 内容摘要；没有能读的摘要时为 null，由渲染层写节点类型。 */
    readonly sub: string | null;
    readonly actor: string | null;
}

export interface LayoutLabel {
    readonly text: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
}

export interface LayoutEdge {
    readonly id: string;
    readonly from: string;
    readonly to: string;
    readonly kind: WorkflowGraphEdgeKind;
    readonly path: string;
    readonly arrow: string;
    /** 回边，以及回退、跳过这类没有产出的去向画虚线。 */
    readonly dashed: boolean;
    readonly label: LayoutLabel | null;
}

export interface LayoutLoop {
    readonly id: string;
    readonly label: string;
    readonly loopKind: WorkflowLoopKind;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly rounds: readonly number[];
    readonly shownRound: number;
    readonly currentRound: number;
    readonly maxRounds: number;
    readonly exitReason: string | null;
    /** 回边；没有走过时 `taken` 为假，画成淡的虚线。 */
    readonly back: (LayoutEdge & {readonly taken: boolean}) | null;
}

export interface WorkflowLayout {
    readonly width: number;
    readonly height: number;
    readonly columnCount: number;
    readonly nodes: readonly LayoutNode[];
    readonly edges: readonly LayoutEdge[];
    readonly loops: readonly LayoutLoop[];
}

export interface LayoutOptions {
    readonly rounds?: ShownRounds;
}

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}
interface Point {
    readonly x: number;
    readonly y: number;
}

const round = (value: number): number => Math.round(value * 10) / 10;
const at = (point: Point): string => `${round(point.x)} ${round(point.y)}`;

/** 叠卡右上角那枚“×28”的宽度；渲染层画它也用这个数。 */
export const batchBadgeWidth = (total: number): number => Math.ceil(textWidth(`×${String(total)}`, GRAPH_TYPE.meta)) + 12;

/** 标题右边要让出多少：印章、叠卡的数目，或命中缓存的闪电。 */
function badgeRoom(node: WorkflowGraphNode): number {
    if (node.kind === "human_gate") return GRAPH_METRICS.seal;
    if (node.batchSummary !== undefined) return batchBadgeWidth(node.batchSummary.total) + 6;
    return node.cacheHit === true ? GRAPH_METRICS.bolt : 0;
}

function nodeSize(node: WorkflowGraphNode): {width: number; height: number; room: number} {
    const M = GRAPH_METRICS;
    const badge = badgeRoom(node);
    const chrome = M.paddingX * 2;
    const sub = isReadablePreview(node.ioPreview) ? Math.min(textWidth(node.ioPreview, GRAPH_TYPE.sub), 180) : 0;
    // 第三行一头是角色、一头是耗时，中间至少隔开一点。
    const meta = textWidth(node.actorTag ?? "", GRAPH_TYPE.meta) + 56;
    const wanted = Math.max(textWidth(node.label, GRAPH_TYPE.title) + M.lead + badge, sub, meta) + chrome;
    const width = Math.ceil(Math.min(M.maxWidth, Math.max(M.minWidth, wanted)));
    return {width, height: M.nodeHeight, room: width - chrome};
}

/** 水平进出的一段三次贝塞尔：控制点都在两端的中线上，首尾都是水平的，接成长线时不折角。 */
function curve(from: Point, to: Point): string {
    const middle = (from.x + to.x) / 2;
    return `C ${at({x: middle, y: from.y})} ${at({x: middle, y: to.y})} ${at(to)}`;
}

/** 上面那段曲线在横坐标 `x` 处的高度：两个控制点的横坐标相同，横向是单调的，二分即可。 */
function curveY(from: Point, to: Point, x: number): number {
    const middle = (from.x + to.x) / 2;
    let low = 0;
    let high = 1;
    for (let step = 0; step < 24; step += 1) {
        const t = (low + high) / 2;
        const u = 1 - t;
        const value = u ** 3 * from.x + 3 * u * t * middle + t ** 3 * to.x;
        if (value < x) low = t;
        else high = t;
    }
    const t = (low + high) / 2;
    const u = 1 - t;
    return (u ** 3 + 3 * u * u * t) * from.y + (3 * u * t * t + t ** 3) * to.y;
}

const labelWidth = (text: string): number => Math.ceil(textWidth(text, GRAPH_TYPE.label)) + 18;

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export function layoutWorkflowGraph(snapshot: WorkflowGraphSnapshot, options: LayoutOptions = {}): WorkflowLayout {
    const M = GRAPH_METRICS;
    const graph = foldLoopRounds(snapshot, options.rounds);
    if (graph.nodes.length === 0) return {width: 0, height: 0, columnCount: 0, nodes: [], edges: [], loops: []};
    const {columns, columnOf} = layerGraph(graph.nodes, graph.edges);
    const nodeById = new Map(graph.nodes.map((node) => [node.nodeId, node]));
    const sizes = new Map(graph.nodes.map((node) => [node.nodeId, nodeSize(node)]));
    const loops = graph.loops.map((loop) => {
        const at = loop.members.map((id) => columnOf.get(id)!);
        return {...loop, first: Math.min(...at), last: Math.max(...at)};
    });

    // 横向：列宽取最宽的一张卡；列间距按那里要放的东西加宽（井壁、边上的字）。
    const columnX: number[] = [];
    const columnWidth = columns.map((slots) => Math.max(M.minWidth, ...slots.map((slot) => sizes.get(slot.id)?.width ?? 0)));
    let cursor: number = M.margin;
    columns.forEach((_, index) => {
        const opening = loops.filter((loop) => loop.first === index).length;
        cursor += opening * M.loopSide;
        columnX.push(cursor);
        const closing = loops.filter((loop) => loop.last === index).length;
        const labels = graph.edges.filter((edge) => edge.label !== undefined && columnOf.get(edge.from) === index).map((edge) => labelWidth(edge.label!) + 24);
        cursor += columnWidth[index]! + closing * M.loopSide + Math.max(M.columnGap, ...labels);
    });

    // 纵向：每一列各自居中在主轴（y = 0）上，最后整体平移到边距以内。
    const boxes = new Map<string, Box>();
    columns.forEach((slots, index) => {
        const heights = slots.map((slot) => sizes.get(slot.id)?.height ?? M.viaHeight);
        const total = heights.reduce((sum, value) => sum + value, 0) + M.laneGap * (slots.length - 1);
        let y = -total / 2;
        slots.forEach((slot, lane) => {
            const width = sizes.get(slot.id)?.width ?? columnWidth[index]!;
            boxes.set(slot.id, {x: columnX[index]! + (columnWidth[index]! - width) / 2, y, width, height: heights[lane]!});
            y += heights[lane]! + M.laneGap;
        });
    });

    const wellOf = (loop: (typeof loops)[number]): Box => {
        const inside = loop.members.map((id) => boxes.get(id)!);
        const left = columnX[loop.first]! - M.loopSide;
        const right = columnX[loop.last]! + columnWidth[loop.last]! + M.loopSide;
        const top = Math.min(...inside.map((box) => box.y)) - M.loopTop;
        const bottom = Math.max(...inside.map((box) => box.y + box.height)) + M.loopBottom;
        return {x: left, y: top, width: right - left, height: bottom - top};
    };
    /** 井加上井底下面的弧与它的字。 */
    const reachOf = (loop: (typeof loops)[number]): Box => {
        const well = wellOf(loop);
        return loop.back === null ? well : {...well, height: well.height + M.loopArc + M.labelHeight / 2};
    };
    // 和循环并行的节点与途经点会落进井的范围里：挪到井下面，同一列后面的跟着往下排。
    for (const loop of loops) {
        const well = reachOf(loop);
        const members = new Set(loop.members);
        for (let index = loop.first; index <= loop.last; index += 1) {
            let floor = well.y + well.height + M.laneGap;
            let moved = false;
            // 按此刻的上下顺序走：前一个井可能已经把靠前的卡片挪到了后面。
            const outside = columns[index]!.filter((slot) => !members.has(slot.id)).map((slot) => boxes.get(slot.id)!).sort((a, b) => a.y - b.y);
            for (const box of outside) {
                if (!overlaps(box, well) && !(moved && box.y < floor)) continue;
                moved = true;
                box.y = floor;
                floor += box.height + M.laneGap;
            }
        }
    }

    const wells = loops.map(wellOf);
    const all = [...boxes.values(), ...loops.map(reachOf)];
    // 叠卡往右下露出两层，算进画布的范围。
    const top = Math.min(...all.map((box) => box.y));
    const bottom = Math.max(...all.map((box) => box.y + box.height)) + M.sheet * 2;
    const shift = M.margin - top;
    for (const box of [...boxes.values(), ...wells]) box.y += shift;
    const right = Math.max(...all.map((box) => box.x + box.width)) + M.sheet * 2;

    const nodes = columns.flatMap((slots, column) => slots.flatMap((slot): LayoutNode[] => {
        if (slot.via !== null) return [];
        const node = nodeById.get(slot.id)!;
        const box = boxes.get(slot.id)!;
        const {room} = sizes.get(slot.id)!;
        return [{
            id: slot.id,
            node,
            column,
            x: round(box.x),
            y: round(box.y),
            width: box.width,
            height: box.height,
            title: fitText(node.label, room - M.lead - badgeRoom(node), GRAPH_TYPE.title),
            sub: isReadablePreview(node.ioPreview) ? fitText(node.ioPreview, room, GRAPH_TYPE.sub) : null,
            actor: node.actorTag === undefined ? null : fitText(node.actorTag, room - 48, GRAPH_TYPE.meta),
        }];
    }));

    const edges = graph.edges.map((edge): LayoutEdge => {
        const start = boxes.get(edge.from)!;
        const end = boxes.get(edge.to)!;
        const source = nodeById.get(edge.from)!;
        const target = nodeById.get(edge.to)!;
        const points: Point[] = [{x: start.x + start.width + (source.kind === "batch" ? M.sheet * 2 : 0), y: start.y + start.height / 2}];
        for (let column = columnOf.get(edge.from)! + 1; column < columnOf.get(edge.to)!; column += 1) {
            const via = boxes.get(`${edge.id}@${column}`)!;
            const y = via.y + via.height / 2;
            points.push({x: via.x, y}, {x: via.x + via.width, y});
        }
        const tip = {x: end.x - 2, y: end.y + end.height / 2};
        points.push(tip);
        const path = `M ${at(points[0]!)} ${points.slice(1).map((point, index) => (index % 2 === 0 ? curve(points[index]!, point) : `L ${at(point)}`)).join(" ")}`;

        let label: LayoutLabel | null = null;
        if (edge.label !== undefined) {
            // 字放在第一段空隙里：从井壁（或列的右沿）到下一段的起点，避开井壁与箭头。
            const width = labelWidth(edge.label);
            const from = points[0]!;
            const to = points[1]!;
            const column = columnOf.get(edge.from)!;
            const wall = Math.max(columnX[column]! + columnWidth[column]!, ...wells.filter((_, index) => loops[index]!.last === column).map((well) => well.x + well.width));
            const x = (wall + to.x) / 2;
            label = {text: edge.label, x: round(x), y: round(curveY(from, to, x)), width};
        }
        const quiet = target.status === "rolled_back" || target.status === "skipped" || target.status === "pending";
        const regressed = loops.some((loop) => loop.members.includes(edge.from) && !loop.members.includes(edge.to) && loop.state.exitReason === "regressed_rolled_back");
        return {
            id: edge.id,
            from: edge.from,
            to: edge.to,
            kind: edge.kind,
            path,
            arrow: `M ${at({x: tip.x - 5.5, y: tip.y - 4})} L ${at(tip)} L ${at({x: tip.x - 5.5, y: tip.y + 4})}`,
            dashed: quiet || regressed,
            label,
        };
    });

    const laidLoops = loops.map((loop, index): LayoutLoop => {
        const well = wells[index]!;
        let back: LayoutLoop["back"] = null;
        if (loop.back !== null) {
            // 从那一列最下面的一张接：弧从井底绕，不穿过同一列排在下面的卡片。
            const lowest = (id: string): {readonly id: string; readonly box: Box} => loop.members
                .filter((member) => columnOf.get(member) === columnOf.get(id))
                .map((member) => ({id: member, box: boxes.get(member)!}))
                .reduce((low, item) => (item.box.y > low.box.y ? item : low));
            const from = lowest(loop.back.from);
            const to = lowest(loop.back.to);
            const self = loop.back.from === loop.back.to;
            const lift = (id: string): number => (nodeById.get(id)!.kind === "batch" ? M.sheet * 2 : 0);
            const tail = {x: from.box.x + from.box.width * (self ? 0.76 : 0.5), y: from.box.y + from.box.height + lift(from.id)};
            const head = {x: to.box.x + to.box.width * (self ? 0.24 : 0.5), y: to.box.y + to.box.height + lift(to.id) + 3};
            // 三次贝塞尔的中点是 (P0 + 3·P1 + 3·P2 + P3) / 8：反推控制点的深度，弧底正好落在井底下面。
            const floor = well.y + well.height + M.loopArc;
            const depth = (floor * 8 - tail.y - head.y) / 6;
            const lean = (tail.x - head.x) * 0.12;
            const id = `${loop.state.stageId}:back`;
            const text = loop.back.label;
            back = {
                id,
                from: loop.back.from,
                to: loop.back.to,
                kind: "loop_back",
                path: `M ${at(tail)} C ${at({x: tail.x - lean, y: depth})} ${at({x: head.x + lean, y: depth})} ${at(head)}`,
                arrow: `M ${at({x: head.x - 4, y: head.y + 5.5})} L ${at(head)} L ${at({x: head.x + 4, y: head.y + 5.5})}`,
                dashed: true,
                label: text === undefined ? null : {text, x: round((tail.x + head.x) / 2), y: round(floor), width: labelWidth(text)},
                taken: loop.back.taken,
            };
        }
        return {
            id: loop.state.stageId,
            label: loop.state.label,
            loopKind: loop.state.loopKind,
            x: round(well.x),
            y: round(well.y),
            width: round(well.width),
            height: round(well.height),
            rounds: loop.rounds,
            shownRound: loop.shownRound,
            currentRound: loop.state.currentRound,
            maxRounds: loop.state.maxRounds,
            exitReason: loop.state.exitReason ?? null,
            back,
        };
    });

    return {width: Math.ceil(right + M.margin), height: Math.ceil(bottom + shift + M.margin), columnCount: columns.length, nodes, edges, loops: laidLoops};
}
