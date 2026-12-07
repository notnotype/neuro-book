/**
 * 故事编排工作台的纯计算辅助函数（承载键编码、大纲树投影、SVG 层次布局、倒置修正目标安放）。
 */
import type {BinderNode, ChapterItem, Placement} from "@notnotype/nb-canon/schema";

import {MAIN_LINE} from "nbook/plugins/canon/shared/contracts";

import type {WorkshopBeat, WorkshopCarrierFilter} from "../../../core/author/workshop";

export function carrierFilterFromKey(key: string | null): WorkshopCarrierFilter | undefined {
    if (key === null || key === "" || key === "all") return undefined;
    if (key === "prehistory") return {kind: "prehistory"};
    if (key === "unscheduled") return {kind: "unscheduled"};
    if (key === "orphaned") return {kind: "orphaned"};
    if (key.startsWith("chapter:")) return {kind: "chapter", chapter: key.slice("chapter:".length)};
    return undefined;
}

export function carrierKeyOfBeat(beat: WorkshopBeat): string {
    if (beat.orphaned) return "orphaned";
    if (beat.at.kind === "prehistory") return "prehistory";
    if (beat.at.kind === "unscheduled") return "unscheduled";
    return `chapter:${beat.at.chapter}`;
}

export interface FlatBinderRow {
    readonly kind: "group" | "chapter";
    readonly key: string;
    readonly depth: number;
    readonly title: string;
    readonly chapter?: ChapterItem;
}

/** 将递归 `.binder` `groups` 展平为带缩进深度的行列表；若无 `groups` 则回退为平铺章列表。 */
export function flattenBinderNodes(groups: readonly BinderNode[], chapters: readonly ChapterItem[]): FlatBinderRow[] {
    const byId = new Map(chapters.map((ch) => [ch.id, ch]));
    const out: FlatBinderRow[] = [];
    const seen = new Set<string>();
    const visit = (nodes: readonly BinderNode[], depth: number, prefix: string): void => {
        for (const [idx, node] of nodes.entries()) {
            if (node.kind === "group") {
                const key = `${prefix}g${String(idx)}:${node.title}`;
                out.push({kind: "group", key, depth, title: node.title});
                visit(node.children, depth + 1, `${key}/`);
            } else {
                const ch = byId.get(node.id);
                if (ch === undefined || seen.has(ch.id)) continue;
                seen.add(ch.id);
                out.push({kind: "chapter", key: `chapter:${ch.id}`, depth, title: ch.title ?? "", chapter: ch});
            }
        }
    };
    if (groups.length > 0) visit(groups, 0, "");
    for (const ch of chapters) {
        if (seen.has(ch.id)) continue;
        out.push({kind: "chapter", key: `chapter:${ch.id}`, depth: 0, title: ch.title ?? "", chapter: ch});
    }
    return out;
}

export interface OutlineRow {
    readonly beat: WorkshopBeat;
    readonly depth: number;
    readonly primaryCause: string | null;
    /** 除挂接的主前因之外的其余有效前因 id（以 `↳ 另源于` 副行渲染）。 */
    readonly extraCauses: readonly string[];
}

/**
 * 将可见拍集合投影为缩进因果大纲（有向无环图主树展开）：
 * - 每条拍仅以主行出现一次，挂在第一个可见前因下；其余前因列在 `extraCauses` 中；
 * - 根拍（无可见前因）按输入顺序（即后端已排好的安放全序）排列；
 * - 遇到意外环路时通过 `visited` 保证终止。
 */
export function buildCausalOutline(beats: readonly WorkshopBeat[]): OutlineRow[] {
    const byId = new Map(beats.map((b) => [b.id, b]));
    const children = new Map<string, WorkshopBeat[]>();
    const roots: WorkshopBeat[] = [];
    const primaryOf = new Map<string, string | null>();
    const extraOf = new Map<string, string[]>();

    for (const beat of beats) {
        const visibleCauses = beat.causal.activeCauses.filter((id) => byId.has(id));
        if (visibleCauses.length === 0) {
            roots.push(beat);
            primaryOf.set(beat.id, null);
            extraOf.set(beat.id, []);
        } else {
            const primary = visibleCauses[0]!;
            primaryOf.set(beat.id, primary);
            extraOf.set(beat.id, visibleCauses.slice(1));
            const list = children.get(primary) ?? [];
            list.push(beat);
            children.set(primary, list);
        }
    }

    const out: OutlineRow[] = [];
    const visited = new Set<string>();
    const dfs = (beat: WorkshopBeat, depth: number): void => {
        if (visited.has(beat.id)) return;
        visited.add(beat.id);
        out.push({
            beat,
            depth,
            primaryCause: primaryOf.get(beat.id) ?? null,
            extraCauses: extraOf.get(beat.id) ?? [],
        });
        for (const child of children.get(beat.id) ?? []) dfs(child, depth + 1);
    };

    for (const root of roots) dfs(root, 0);
    // 兜底：若存在仅互相引用的未访问节点
    for (const beat of beats) if (!visited.has(beat.id)) dfs(beat, 0);
    return out;
}

export interface CanvasNode {
    readonly beat: WorkshopBeat;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly layer: number;
}

export interface CanvasEdge {
    readonly key: string;
    readonly fromId: string;
    readonly toId: string;
    readonly primary: boolean;
    readonly inverted: boolean;
    readonly x1: number;
    readonly y1: number;
    readonly x2: number;
    readonly y2: number;
    readonly mx: number;
    readonly my: number;
}

export interface CanvasLayout {
    readonly width: number;
    readonly height: number;
    readonly nodes: readonly CanvasNode[];
    readonly edges: readonly CanvasEdge[];
}

const NODE_W = 204;
const NODE_H = 56;
const COL_GAP = 64;
const ROW_GAP = 22;
const PAD = 28;

/** 轻量分层 SVG 因果画布布局：按最长前因链深度分列，同列垂直排列。 */
export function buildCausalCanvas(beats: readonly WorkshopBeat[]): CanvasLayout {
    if (beats.length === 0) return {width: 400, height: 180, nodes: [], edges: []};
    const byId = new Map(beats.map((b) => [b.id, b]));
    const depthCache = new Map<string, number>();
    const visiting = new Set<string>();

    const depthOf = (id: string): number => {
        const cached = depthCache.get(id);
        if (cached !== undefined) return cached;
        if (visiting.has(id)) return 0;
        visiting.add(id);
        const beat = byId.get(id);
        let best = 0;
        if (beat !== undefined) {
            for (const c of beat.causal.activeCauses) {
                if (byId.has(c)) best = Math.max(best, depthOf(c) + 1);
            }
        }
        visiting.delete(id);
        depthCache.set(id, best);
        return best;
    };

    const columns = new Map<number, WorkshopBeat[]>();
    let maxLayer = 0;
    for (const beat of beats) {
        const layer = depthOf(beat.id);
        maxLayer = Math.max(maxLayer, layer);
        const col = columns.get(layer) ?? [];
        col.push(beat);
        columns.set(layer, col);
    }

    const nodes: CanvasNode[] = [];
    const posById = new Map<string, CanvasNode>();
    let maxRows = 1;
    for (let layer = 0; layer <= maxLayer; layer++) {
        const col = columns.get(layer) ?? [];
        maxRows = Math.max(maxRows, col.length);
        for (const [row, beat] of col.entries()) {
            const node: CanvasNode = {
                beat,
                layer,
                x: PAD + layer * (NODE_W + COL_GAP),
                y: PAD + row * (NODE_H + ROW_GAP),
                width: NODE_W,
                height: NODE_H,
            };
            nodes.push(node);
            posById.set(beat.id, node);
        }
    }

    const edges: CanvasEdge[] = [];
    for (const beat of beats) {
        const to = posById.get(beat.id);
        if (to === undefined) continue;
        const invertedSet = new Set(beat.causal.inversions.map((inv) => inv.causeId));
        const visibleCauses = beat.causal.activeCauses.filter((id) => posById.has(id));
        for (const [idx, causeId] of visibleCauses.entries()) {
            const from = posById.get(causeId)!;
            const x1 = from.x + from.width;
            const y1 = from.y + from.height / 2;
            const x2 = to.x;
            const y2 = to.y + to.height / 2;
            edges.push({
                key: `${causeId}->${beat.id}`,
                fromId: causeId,
                toId: beat.id,
                primary: idx === 0,
                inverted: invertedSet.has(causeId),
                x1,
                y1,
                x2,
                y2,
                mx: (x1 + x2) / 2,
                my: (y1 + y2) / 2,
            });
        }
    }

    return {
        width: Math.max(480, PAD * 2 + (maxLayer + 1) * NODE_W + maxLayer * COL_GAP),
        height: Math.max(200, PAD * 2 + maxRows * NODE_H + Math.max(0, maxRows - 1) * ROW_GAP),
        nodes,
        edges,
    };
}

/** 计算紧邻目标安放之后的合法安放（用于时间倒置“把本拍挪到前因之后”）。 */
export function placementAfter(anchor: Placement, line: string): Placement {
    if (anchor.kind === "prehistory") {
        return {kind: "prehistory", order: anchor.order + 1, ...(anchor.line !== undefined ? {line: anchor.line} : line !== MAIN_LINE ? {line} : {})};
    }
    if (anchor.kind === "chapter") {
        return {kind: "chapter", chapter: anchor.chapter, key: anchor.key + 1, ...(anchor.line !== undefined ? {line: anchor.line} : line !== MAIN_LINE ? {line} : {})};
    }
    return {kind: "unscheduled"};
}

/** 计算紧邻目标安放之前的合法安放（用于时间倒置“把前因挪到本拍之前”）。 */
export function placementBefore(anchor: Placement, line: string): Placement {
    if (anchor.kind === "prehistory") {
        return {kind: "prehistory", order: anchor.order - 1, ...(anchor.line !== undefined ? {line: anchor.line} : line !== MAIN_LINE ? {line} : {})};
    }
    if (anchor.kind === "chapter") {
        return {kind: "chapter", chapter: anchor.chapter, key: anchor.key - 1, ...(anchor.line !== undefined ? {line: anchor.line} : line !== MAIN_LINE ? {line} : {})};
    }
    return {kind: "unscheduled"};
}

export function shortBeatTitle(text: string, max = 28): string {
    const trimmed = text.trim();
    const chars = [...trimmed];
    return chars.length <= max ? trimmed : `${chars.slice(0, max).join("")}…`;
}
