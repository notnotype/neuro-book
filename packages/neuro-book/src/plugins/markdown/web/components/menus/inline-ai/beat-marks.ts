/**
 * 写过的拍落在正文的哪一段（docs/specs/workbench/inline-ai.md 输出 14）：讲述记着正文里的一句原句，按字面找到第一处所在的段。原句改没了的
 * 不标。与 nb-canon 的定位同样按字面找，但只要“在哪一段”，不分第几处。
 */

import type {Node as PMNode} from "@tiptap/pm/model";

import type {InlineBeat} from "nbook/plugins/inline-ai/shared/contracts";

export interface BeatMark {
    /** 段落节点的位置。 */
    readonly pos: number;
    /** 落在这一段的拍，按章里的先后；至少一个。 */
    readonly beats: readonly InlineBeat[];
}

export function beatMarks(doc: PMNode, beats: readonly InlineBeat[]): readonly BeatMark[] {
    const wanted = beats.filter((beat) => beat.quote !== null && beat.quote !== "");
    if (wanted.length === 0) return [];
    const found = new Map<number, InlineBeat[]>();
    const left = new Set(wanted);
    doc.descendants((node, pos) => {
        if (left.size === 0) return false;
        if (!node.isTextblock) return true;
        const text = node.textContent;
        for (const beat of left) {
            if (!text.includes(beat.quote!)) continue;
            left.delete(beat);
            found.set(pos, [...(found.get(pos) ?? []), beat]);
        }
        return false;
    });
    return [...found].map(([pos, items]) => ({pos, beats: items.sort((a, b) => a.order - b.order)}));
}

/** 几个拍的序号：连着的写成“3–5”，不连着的用顿号隔开。 */
export function orderLabel(orders: readonly number[], separator: string): string {
    const runs: Array<[number, number]> = [];
    for (const order of orders) {
        const last = runs.at(-1);
        if (last !== undefined && order === last[1] + 1) last[1] = order;
        else runs.push([order, order]);
    }
    return runs.map(([from, to]) => (from === to ? String(from) : `${String(from)}–${String(to)}`)).join(separator);
}
