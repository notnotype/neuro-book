/**
 * 候选稿怎么画（docs/specs/writing/pipeline.md 的“窗口里的写作”）：把前后两稿的对照与留住的原句合成一段段可以直接渲染的文字。
 *
 * 改动写在同一段里：删掉的字就在补上的字前面，读的时候不用上下对照。改得面目全非的一段没有逐字对照，先写删掉的整段，再写新的。
 */

import {diffRows} from "@notnotype/nb-ui/diff";
import type {DiffPiece} from "@notnotype/nb-ui/diff";

export interface DraftPiece {
    readonly text: string;
    readonly mark: "same" | "del" | "add";
    /** 是留住的原句的一部分。 */
    readonly keep: boolean;
    /** 留住的一句到这里为止：后面画一枚小印。 */
    readonly sealed: boolean;
}

export interface DraftParagraph {
    readonly pieces: readonly DraftPiece[];
    readonly changed: boolean;
}

export interface DraftView {
    readonly paragraphs: readonly DraftParagraph[];
    /** 改动的处数：连着的一段算一处。 */
    readonly changes: number;
    /** 在这一稿里找得到的留住的原句。 */
    readonly keeps: number;
}

type Marked = Pick<DraftPiece, "text" | "mark">;

/** 左右两边没变的字是同一份，按它一截一截对齐：先写这一处删掉的，再写补上的。两边的切法可能不同，每次只走两截里短的那么长。 */
function weave(left: readonly DiffPiece[], right: readonly DiffPiece[]): Marked[] {
    const pieces: Marked[] = [];
    const push = (text: string, mark: Marked["mark"]): void => {
        const last = pieces.at(-1);
        if (text === "") return;
        if (last?.mark === mark) pieces[pieces.length - 1] = {text: last.text + text, mark};
        else pieces.push({text, mark});
    };
    let l = 0;
    let r = 0;
    let usedLeft = 0;
    let usedRight = 0;
    while (l < left.length || r < right.length) {
        const old = left[l];
        const next = right[r];
        if (old?.mark === true) {
            push(old.text, "del");
            l += 1;
        } else if (next?.mark === true) {
            push(next.text, "add");
            r += 1;
        } else {
            const restLeft = old === undefined ? Number.POSITIVE_INFINITY : old.text.length - usedLeft;
            const restRight = next === undefined ? Number.POSITIVE_INFINITY : next.text.length - usedRight;
            const step = Math.min(restLeft, restRight);
            if (next !== undefined) push(next.text.slice(usedRight, usedRight + step), "same");
            usedLeft += step;
            usedRight += step;
            if (step === restLeft) {
                l += 1;
                usedLeft = 0;
            }
            if (step === restRight) {
                r += 1;
                usedRight = 0;
            }
        }
    }
    return pieces;
}

/** 夹在两处改动之间、不长于这么多字的没变的字，才可能是碰巧相同。 */
const COINCIDENCE = 6;

/**
 * 整句重写时，两句里碰巧相同的几个字会把删掉的与补上的切成单字交错，两句都读不成。夹在两处改动之间、比两边的改动都短的
 * 没变的字并进改动里，写成“先整句旧的、再整句新的”。
 */
function settle(pieces: readonly Marked[]): Marked[] {
    interface Run {same: string; del: string; add: string}
    const runs: Run[] = [];
    for (const piece of pieces) {
        const last = runs.at(-1);
        if (piece.mark === "same") runs.push({same: piece.text, del: "", add: ""});
        else if (last === undefined || last.same !== "") runs.push({same: "", del: "", add: "", [piece.mark]: piece.text});
        else last[piece.mark] += piece.text;
    }
    const size = (run: Run): number => Math.max(run.del.length, run.add.length);
    for (let index = 1; index + 1 < runs.length;) {
        const [before, middle, after] = [runs[index - 1]!, runs[index]!, runs[index + 1]!];
        const length = middle.same.length;
        if (length === 0 || length > COINCIDENCE || length > size(before) || length > size(after)) {
            index += 1;
            continue;
        }
        runs.splice(index - 1, 3, {same: "", del: before.del + middle.same + after.del, add: before.add + middle.same + after.add});
        // 并完变长了，前一段没变的字可能也该并进来。
        index = Math.max(1, index - 2);
    }
    return runs.flatMap((run): Marked[] => [{text: run.same, mark: "same" as const}, {text: run.del, mark: "del" as const}, {text: run.add, mark: "add" as const}].filter((piece) => piece.text !== ""));
}

/** 留住的原句在这一段新文字里的位置，合并重叠的。 */
function keepRanges(text: string, keeps: readonly string[]): Array<readonly [number, number]> {
    const found = keeps.flatMap((quote): Array<readonly [number, number]> => {
        const at = text.indexOf(quote);
        return at < 0 ? [] : [[at, at + quote.length]];
    }).sort((a, b) => a[0] - b[0]);
    const merged: Array<readonly [number, number]> = [];
    for (const range of found) {
        const last = merged.at(-1);
        if (last !== undefined && range[0] < last[1]) merged[merged.length - 1] = [last[0], Math.max(last[1], range[1])];
        else merged.push(range);
    }
    return merged;
}

function withKeeps(pieces: readonly Marked[], keeps: readonly string[]): DraftPiece[] {
    const text = pieces.filter((piece) => piece.mark !== "del").map((piece) => piece.text).join("");
    const ranges = keepRanges(text, keeps);
    if (ranges.length === 0) return pieces.map((piece) => ({...piece, keep: false, sealed: false}));
    const result: DraftPiece[] = [];
    let offset = 0;
    for (const piece of pieces) {
        if (piece.mark === "del") {
            result.push({...piece, keep: false, sealed: false});
            continue;
        }
        const end = offset + piece.text.length;
        const cuts = [offset, ...ranges.flat().filter((cut) => cut > offset && cut < end), end];
        for (let index = 0; index + 1 < cuts.length; index += 1) {
            const from = cuts[index]!;
            const to = cuts[index + 1]!;
            const range = ranges.find(([start, stop]) => from >= start && to <= stop);
            result.push({text: text.slice(from, to), mark: piece.mark, keep: range !== undefined, sealed: range !== undefined && to === range[1]});
        }
        offset = end;
    }
    return result;
}

/** 整章对照放宽按字比的门槛：看的是改了哪几个字，整段标色等于没说。 */
const DIFF_OPTIONS = {maxEditRatio: 0.6, budgetMs: 250} as const;

/** `before` 为 null 时没有可比的上一稿，照原样写。 */
export function draftView(before: string | null, after: string, keeps: readonly string[]): DraftView {
    const quotes = [...new Set(keeps.map((quote) => quote.trim()).filter((quote) => quote !== ""))];
    const kept = quotes.filter((quote) => after.includes(quote)).length;
    if (before === null) {
        const paragraphs = after.split("\n").filter((line) => line.trim() !== "").map((line) => ({pieces: withKeeps([{text: line, mark: "same"}], quotes), changed: false}));
        return {paragraphs, changes: 0, keeps: kept};
    }
    const {rows, hunks} = diffRows(before, after, DIFF_OPTIONS);
    const paragraphs = rows.flatMap((row): DraftParagraph[] => {
        const pieces = row.kind === "same" ? (row.right ?? []).map((piece): Marked => ({text: piece.text, mark: "same"})) : settle(weave(row.left ?? [], row.right ?? []));
        if (pieces.every((piece) => piece.text.trim() === "")) return [];
        const whole = pieces.every((piece) => piece.mark !== "same") && row.left !== null && row.right !== null;
        const groups = whole ? [pieces.filter((piece) => piece.mark === "del"), pieces.filter((piece) => piece.mark === "add")] : [pieces];
        return groups.filter((group) => group.some((piece) => piece.text.trim() !== "")).map((group) => ({pieces: withKeeps(group, quotes), changed: row.kind !== "same"}));
    });
    return {paragraphs, changes: hunks.length, keeps: kept};
}

/** 收起没有改动的段：改动上下各留一段，有留住的原句的段照写（上面写着留住几句，得看得到是哪几句）。连着的没改动的段少于两段时照写。 */
export type DraftBlock =
    | {readonly kind: "paragraph"; readonly index: number; readonly paragraph: DraftParagraph}
    | {readonly kind: "fold"; readonly index: number; readonly count: number};

export function foldDraft(paragraphs: readonly DraftParagraph[]): readonly DraftBlock[] {
    const near = (index: number): boolean => [index - 1, index, index + 1].some((at) => paragraphs[at]?.changed === true) || paragraphs[index]?.pieces.some((piece) => piece.keep) === true;
    const blocks: DraftBlock[] = [];
    let index = 0;
    while (index < paragraphs.length) {
        let end = index;
        while (end < paragraphs.length && !near(end)) end += 1;
        if (end - index >= 2) {
            blocks.push({kind: "fold", index, count: end - index});
            index = end;
            continue;
        }
        blocks.push({kind: "paragraph", index, paragraph: paragraphs[index]!});
        index += 1;
    }
    return blocks;
}
