/**
 * 改稿与原文的对照（docs/specs/workbench/inline-ai.md 输出 6、8）：把一段原文（按段切开）与新稿算成一处处可以单独取舍的改动。只算文字，
 * 不认识编辑器；位置是“第几段的第几个字”，由 `inline-draft.ts` 换成文档里的位置。
 *
 * 逐字比较用 `@notnotype/nb-ui/diff`。中文逐字比出来常有一两个字碰巧相同，把一句话切成满屏碎片，所以这里再做两步：
 * 夹在两处改动之间的一两个字并进改动；同一句里的几处改动合成一处取舍（作者按句决定要不要，不按字）。
 *
 * **段与段的分界也当一个字来比**：模型把一段拆成两段、两段并成一段时，改动只是加、去一个分界，两边没变的字不进改动，它们的注音、批注、
 * 加粗才留得住。整段新加、整段删掉的另算（`added`、`removed`）：那样段落自己的结构（列表项、标题）也不受牵连。
 */

import {diffRows} from "@notnotype/nb-ui/diff";
import type {DiffPiece} from "@notnotype/nb-ui/diff";

import {draftLines} from "./draft-voice";
import type {DraftText} from "./draft-voice";

/**
 * 从 `segment` 段的第 `from` 个字到 `toSegment` 段（不写就是同一段）的第 `to` 个字，换成 `insert`。起止相同是只加，`insert` 为空是只删。
 * `insert` 里的换行是把这一段从那里拆开；跨了段是把中间的分界去掉，前后并成一段。
 */
export interface DraftEdit {
    readonly segment: number;
    readonly from: number;
    readonly toSegment?: number;
    readonly to: number;
    readonly insert: string;
    /** 每个新字的写法（`draft-voice.ts`）；都没有写法时不写。 */
    readonly styles?: readonly number[];
    /** 字没变，只是模型给它加了写法。 */
    readonly restyle?: true;
}

export interface DraftParagraph {
    readonly text: string;
    readonly styles?: readonly number[];
}

/** 一处取舍。`edits` 是段内的替换；`removed` 是整段删掉；`added` 是在第 `after` 段后面（-1 是最前面）加的几段。 */
export interface DraftHunk {
    readonly id: number;
    readonly edits: readonly DraftEdit[];
    readonly removed: number | null;
    readonly added: {readonly after: number; readonly paragraphs: readonly DraftParagraph[]} | null;
}

/** 原文的一段。`styles` 是每个字已有的写法，不给就当都没有。 */
export interface DraftSegment {
    readonly text: string;
    readonly styles?: readonly number[];
}

export interface DraftHunksOptions {
    /** 第一段前面还有没选中的字：加在最前面的段要从那里拆开，不能放到这一段前面。 */
    readonly openStart?: boolean;
    /** 最后一段后面还有没选中的字。 */
    readonly openEnd?: boolean;
}

interface Op {
    readonly kind: "same" | "change";
    readonly before: string;
    readonly after: string;
}

/** 段与段的分界。Unicode 里保留不用的字符，正文与稿里都不会有。 */
const BREAK = "\uFDD0";
/** 两处改动之间不超过这么多字的相同文字并进改动。 */
const ABSORB_MAX = 2;
/** 同一句里两处改动离得比这还远时仍分成两处取舍。 */
const SAME_HUNK_MAX = 40;
const SENTENCE_END = /[。！？!?…]/u;
/** 改写可以把一句话全换掉，不按缺省的“改动超过两成就整行标记”。 */
const DIFF_OPTIONS = {maxEditRatio: 1, maxCharDiffLength: 6000, budgetMs: 200} as const;

/** 左右两列的片段并成一串“相同、改动”：两列里没标记的文字逐字相等，按它对齐。 */
function opsOf(left: readonly DiffPiece[], right: readonly DiffPiece[]): Op[] {
    const flat = (pieces: readonly DiffPiece[]): Array<{text: string; mark: boolean}> => {
        const out: Array<{text: string; mark: boolean}> = [];
        for (const piece of pieces) {
            const last = out.at(-1);
            if (last !== undefined && last.mark === piece.mark) last.text += piece.text;
            else if (piece.text !== "") out.push({text: piece.text, mark: piece.mark});
        }
        return out;
    };
    const a = flat(left);
    const b = flat(right);
    const ops: Op[] = [];
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
        const before = a[i]?.mark === true ? a[i++]!.text : "";
        const after = b[j]?.mark === true ? b[j++]!.text : "";
        if (before !== "" || after !== "") {
            ops.push({kind: "change", before, after});
            continue;
        }
        const x = a[i];
        const y = b[j];
        if (x === undefined || y === undefined) break;
        // 一侧的相同文字中间没有断开、另一侧断开了（那里只加或只删）：先走到较近的断点。
        const length = Math.min(x.text.length, y.text.length);
        ops.push({kind: "same", before: x.text.slice(0, length), after: x.text.slice(0, length)});
        x.text = x.text.slice(length);
        y.text = y.text.slice(length);
        if (x.text === "") i += 1;
        if (y.text === "") j += 1;
    }
    return ops;
}

/** 一处改动两头一样的字仍算没改：改得多的一行会整行标成换掉，并进来的一两个字也可能正好在头尾，不收掉就是划掉几个字又原样写一遍。 */
function trimmed(op: Op): Op[] {
    if (op.kind === "same") return [op];
    const {before, after} = op;
    const max = Math.min(before.length, after.length);
    let head = 0;
    while (head < max && before[head] === after[head]) head += 1;
    let tail = 0;
    while (tail < max - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
    const middle = change(before.slice(head, before.length - tail), after.slice(head, after.length - tail));
    return [same(before.slice(0, head)), middle, same(before.slice(before.length - tail))].filter((part) => part.before !== "" || part.after !== "");
}

function absorbed(ops: readonly Op[]): Op[] {
    const out: Op[] = [];
    ops.forEach((op, index) => {
        const last = out.at(-1);
        const joins = op.kind === "change" || (op.before !== BREAK && op.before.length <= ABSORB_MAX && ops[index + 1]?.kind === "change");
        if (last?.kind === "change" && joins) out[out.length - 1] = {kind: "change", before: last.before + op.before, after: last.after + op.after};
        else out.push(op);
    });
    return out;
}

const change = (before: string, after: string): Op => ({kind: "change", before, after});
const same = (text: string): Op => ({kind: "same", before: text, after: text});
const BOUNDARY = same(BREAK);

/** 没变的分界单独成一项。 */
const parted = (op: Op): Op[] => (op.kind === "change" ? [op] : op.before.split(BREAK).flatMap((text, index) => [...(index === 0 ? [] : [BOUNDARY]), ...(text === "" ? [] : [same(text)])]));

/** 改动的两边都有分界时按先后一一对上：两段都重写了也还是两段，各自的结构不动。剩下的分界只在一边。 */
function paired(op: Op): Op[] {
    if (op.kind === "same") return [op];
    const before = op.before.split(BREAK);
    const after = op.after.split(BREAK);
    const shared = Math.min(before.length, after.length) - 1;
    const out: Op[] = [];
    for (let index = 0; index < shared; index += 1) out.push(change(before[index]!, after[index]!), BOUNDARY);
    out.push(change(before.slice(shared).join(BREAK), after.slice(shared).join(BREAK)));
    return out.filter((part) => part.before !== "" || part.after !== "");
}

/**
 * 只在一边有分界的改动，能算成“这一段照旧改，另加（或另删）整段”时就那样算：那几段画成单独的段，读起来比从中间拆开清楚。真是从中间
 * 拆开、并起来的原样留下。`atStart`、`atEnd`：改动顶着这一段的开头、末尾，而且那里能另起一段。
 */
function settled(op: Op, tail: string, atStart: boolean, atEnd: boolean): Op[] {
    const grows = op.after.includes(BREAK);
    if (op.kind === "same" || (!grows && !op.before.includes(BREAK))) return [op, ...(tail === "" ? [] : [same(tail)])];
    const [long, short] = grows ? [op.after, op.before] : [op.before, op.after];
    /** 有分界的一边写在前面，另一边写在后面，合成一项。 */
    const make = (left: string, right: string): Op => (grows ? change(right, left) : change(left, right));
    const full = long + tail;
    const cut = full.indexOf(BREAK);
    const first = full.slice(0, cut);
    const kept = (ops: readonly Op[]): Op[] => ops.filter((part) => part.before !== "" || part.after !== "");
    // 第一段的末尾就是后面没变的那几个字：没变的留在第一段，多出来的都在它后面。
    if (atEnd && first.endsWith(tail)) return kept([make(first.slice(0, first.length - tail.length), short), same(tail), make(full.slice(cut), "")]);
    if (atStart) {
        const last = long.lastIndexOf(BREAK) + 1;
        return kept([make(long.slice(0, last), ""), make(long.slice(last), short), same(tail)]);
    }
    return kept([op, same(tail)]);
}

function diffOps(before: readonly string[], after: readonly string[]): Op[] {
    const {rows: [row]} = diffRows(before.join(BREAK), after.join(BREAK), DIFF_OPTIONS);
    return row === undefined ? [] : absorbed(opsOf(row.left!, row.right!).flatMap(parted)).flatMap(paired).flatMap(trimmed);
}
/** 认得出没变的有多少字：碰巧相同的一两个字不算。 */
const unchanged = (ops: readonly Op[]): number => ops.reduce((sum, op) => (op.kind === "same" && op.before.length > ABSORB_MAX ? sum + op.before.length : sum), 0);
/** 挪动分界至少要多认出这么多没变的字，才不按一段对一段算。 */
const SHIFT_MIN = 4;

/** 连着几段都改了的一块。段数没变时先按一段对一段比；两边连起来比明显更像时（分界往前、往后挪了），按连起来的算。 */
function blockOps(before: readonly string[], after: readonly string[]): Op[] {
    const whole = diffOps(before, after);
    if (before.length !== after.length || before.length === 1) return whole;
    const each = before.flatMap((text, index) => [...(index === 0 ? [] : [BOUNDARY]), ...(text === after[index] ? [same(text)] : diffOps([text], [after[index]!]))]);
    return unchanged(whole) > unchanged(each) + SHIFT_MIN ? whole : each;
}

/** 这几个字的写法；都没有时为空。 */
const stylesOf = (styles: readonly number[]): {readonly styles?: readonly number[]} => (styles.some((style) => style !== 0) ? {styles} : {});

/** `segments` 是原文各段（不含空段），`draft` 是读好的新稿（`readDraft`）。 */
export function draftHunks(segments: readonly DraftSegment[], draft: DraftText, options: DraftHunksOptions = {}): readonly DraftHunk[] {
    const lines = draftLines(draft).map((line) => line.text);
    // 段里的换行（代码块）按空格比，长度不变，位置仍对得上。
    const texts = segments.map((segment) => segment.text.replaceAll("\n", " "));
    const hunks: DraftHunk[] = [];
    const push = (hunk: Omit<DraftHunk, "id">): void => void hunks.push({id: hunks.length, ...hunk});

    // 位置：原文第几段的第几个字，新稿的第几个字。
    let segment = 0;
    let at = 0;
    let read = 0;
    let edits: DraftEdit[] = [];
    const settle = (): void => {
        if (edits.length > 0) push({edits, removed: null, added: null});
        edits = [];
    };
    const take = (length: number): readonly number[] => {
        read += length;
        return draft.styles.slice(read - length, read);
    };
    /** 在第 `after` 段后面加几段；那里还有没选中的字时，从原文的边上拆开。`text` 不带两头的分界。 */
    const add = (after: number, text: string, styles: readonly number[]): void => {
        settle();
        if (after < 0 ? options.openStart === true : options.openEnd === true && after === segments.length - 1) {
            const to = after < 0 ? 0 : texts[after]!.length;
            const insert = text.replaceAll(BREAK, "\n");
            push({edits: [{segment: Math.max(after, 0), from: to, to, insert: after < 0 ? `${insert}\n` : `\n${insert}`, ...stylesOf(after < 0 ? [...styles, 0] : [0, ...styles])}], removed: null, added: null});
            return;
        }
        const paragraphs = draftLines({text: text.replaceAll(BREAK, "\n"), styles}).map((line) => ({text: line.text, ...stylesOf(line.styles)}));
        push({edits: [], removed: null, added: {after, paragraphs}});
    };
    const remove = (index: number): void => {
        settle();
        push({edits: [], removed: index, added: null});
    };
    /** 没变的字：模型给它们加了原文没有的写法时，那几个字算一处改动。 */
    const keep = (text: string): void => {
        const had = segments[segment]!.styles;
        const styles = take(text.length);
        const fresh = styles.map((style, index) => (style & ~(had?.[at + index] ?? 0)) !== 0);
        for (let from = 0; from < text.length; from += 1) {
            if (fresh[from] !== true) continue;
            let to = from;
            while (fresh[to] === true) to += 1;
            edits.push({segment, from: at + from, to: at + to, insert: text.slice(from, to), styles: styles.slice(from, to), restyle: true});
            from = to;
        }
        if (text.length > SAME_HUNK_MAX || SENTENCE_END.test(text)) settle();
        at += text.length;
    };
    const boundary = (): void => {
        settle();
        segment += 1;
        at = 0;
        read += 1;
    };
    const walk = (ops: readonly Op[]): void => {
        const queue = [...ops];
        for (let op = queue.shift(); op !== undefined; op = queue.shift()) {
            if (op === BOUNDARY) {
                boundary();
                continue;
            }
            if (op.kind === "same") {
                keep(op.before);
                continue;
            }
            const {before, after} = op;
            const breaks = before.split(BREAK).length - 1;
            const end = segment + breaks;
            const to = breaks === 0 ? at + before.length : before.length - before.lastIndexOf(BREAK) - 1;
            // 整段加、整段删：分界在这一段的边上。
            if (before === "" && at === texts[segment]!.length && after.startsWith(BREAK) && !(options.openEnd === true && segment === segments.length - 1)) {
                read += 1;
                add(segment, after.slice(1), take(after.length - 1));
                continue;
            }
            if (before === "" && at === 0 && after.endsWith(BREAK) && !(options.openStart === true && segment === 0)) {
                add(segment - 1, after.slice(0, -1), take(after.length - 1));
                read += 1;
                continue;
            }
            if (after === "" && breaks > 0 && at === texts[segment]!.length && before.startsWith(BREAK) && to === texts[end]!.length) {
                for (let index = segment + 1; index <= end; index += 1) remove(index);
                [segment, at] = [end, to];
                continue;
            }
            if (after === "" && breaks > 0 && at === 0 && to === 0) {
                for (let index = segment; index < end; index += 1) remove(index);
                segment = end;
                continue;
            }
            edits.push({segment, from: at, ...(breaks === 0 ? {} : {toSegment: end}), to, insert: after.replaceAll(BREAK, "\n"), ...stylesOf(take(after.length))});
            [segment, at] = [end, to];
        }
        settle();
    };
    /** 走之前先把只在一边有分界的改动摆好（`settled`）。 */
    const arrange = (ops: readonly Op[], start: number, stop: number): Op[] => {
        const out: Op[] = [];
        let left = start;
        for (let index = 0; index < ops.length; index += 1) {
            const op = ops[index]!;
            const next = ops[index + 1];
            const right = left + op.before.split(BREAK).length - 1;
            if (op.kind === "change" && op.before.includes(BREAK) !== op.after.includes(BREAK)) {
                const tail = next?.kind === "same" && next !== BOUNDARY && (ops[index + 2] === undefined || ops[index + 2] === BOUNDARY) ? next.before : "";
                const ends = tail !== "" || next === undefined || next === BOUNDARY;
                const first = out.length === 0 || out.at(-1) === BOUNDARY;
                out.push(...settled(op, tail, first && !(options.openStart === true && left === 0), ends && !(tail === "" && options.openEnd === true && right === stop - 1 && stop === segments.length)));
                if (tail !== "") index += 1;
            } else out.push(op);
            left = right;
        }
        return out.flatMap(trimmed);
    };

    // 先按段找出一字没变的段，它们之间改过的一块一块再逐字比。
    const {rows} = diffRows(texts.join("\n"), lines.join("\n"), {...DIFF_OPTIONS, maxCharDiffLength: 0});
    /** 新稿每一段从第几个字起。 */
    const starts = lines.map((_, index) => lines.slice(0, index).reduce((sum, text) => sum + text.length + 1, 0));
    let row = 0;
    let line = 0;
    while (row < rows.length) {
        read = starts[line] ?? draft.text.length;
        if (rows[row]!.kind === "same") {
            segment = rows[row]!.leftLine!;
            at = 0;
            keep(texts[segment]!);
            settle();
            segment += 1;
            line += 1;
            row += 1;
            continue;
        }
        const first = segment;
        const before: string[] = [];
        const after: string[] = [];
        for (; row < rows.length && rows[row]!.kind !== "same"; row += 1) {
            if (rows[row]!.left !== null) before.push(texts[first + before.length]!);
            if (rows[row]!.right !== null) after.push(lines[line + after.length]!);
        }
        at = 0;
        if (before.length === 0) add(first - 1, after.join(BREAK), take(after.join(BREAK).length));
        else if (after.length === 0) before.forEach((_, index) => remove(first + index));
        else walk(arrange(blockOps(before, after), first, first + before.length));
        segment = first + before.length;
        line += after.length;
    }
    return hunks;
}

/**
 * 一处改动里两边都有的字：并进改动的一两个字（`ABSORB_MAX`）画成划掉又重写，其实没改，写进文档时格式要照旧。`from` 是原文里的位置，`at` 是新字里的。
 */
export function keptRuns(before: string, after: string): ReadonlyArray<{readonly from: number; readonly at: number; readonly length: number}> {
    if (before === "" || after === "") return [];
    const {rows: [row]} = diffRows(before.replaceAll("\n", BREAK), after.replaceAll("\n", BREAK), DIFF_OPTIONS);
    const runs: Array<{from: number; at: number; length: number}> = [];
    let from = 0;
    let at = 0;
    for (const op of row === undefined ? [] : opsOf(row.left!, row.right!).flatMap(parted)) {
        if (op.kind === "same" && op !== BOUNDARY) runs.push({from, at, length: op.before.length});
        from += op.before.length;
        at += op.after.length;
    }
    return runs;
}
