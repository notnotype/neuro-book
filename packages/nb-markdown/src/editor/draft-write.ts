/**
 * 把一处改动写进文档（docs/specs/workbench/inline-ai.md 输出 8）：没改到的字原来是什么格式还是什么格式，新字随它换掉的字，稿里的星号写成强调、
 * 加粗。拆段、合段只动那一个分界，两边的注音、批注、加粗跟着各自的字走。
 */

import {Fragment} from "@tiptap/pm/model";
import type {Mark, Node as PMNode, Schema} from "@tiptap/pm/model";
import type {Transaction} from "@tiptap/pm/state";

import {keptRuns} from "./draft-hunks";
import {EMPHASIS, STRONG} from "./draft-voice";
import type {DraftText} from "./draft-voice";

/** 行内的原子节点（图片、表情、看不懂的标签）在交给模型的原文里读成这个字符，占一个位置。 */
export const DRAFT_ATOM = "\uFFFC";

/** 这种写法用的标记；语言里没有时不加。 */
function withStyle(schema: Schema, marks: readonly Mark[], style: number): readonly Mark[] {
    let out = marks;
    for (const [bit, name] of [[EMPHASIS, "italic"], [STRONG, "bold"]] as const) {
        const type = schema.marks[name];
        if ((style & bit) !== 0 && type !== undefined && type.isInSet(out) === undefined) out = type.create().addToSet(out);
    }
    return out;
}

/** 文档里这一截每个字已有的写法。 */
export function stylesIn(doc: PMNode, from: number, to: number): number[] {
    const styles = Array.from({length: to - from}, () => 0);
    doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isInline) return;
        const style = node.marks.reduce((sum, mark) => sum | (mark.type.name === "italic" ? EMPHASIS : mark.type.name === "bold" ? STRONG : 0), 0);
        styles.fill(style, Math.max(0, pos - from), Math.min(to, pos + node.nodeSize) - from);
    });
    return styles;
}

/** 换上、加上的字带什么标记：被换掉的那段（只加时是它两边）从头到尾都有的才带，强调与批注不会漫到旁边的字上。 */
export function marksFor(doc: PMNode, from: number, to: number): readonly Mark[] {
    const [first, last] = to > from ? [doc.nodeAt(from), doc.nodeAt(to - 1)] : [doc.resolve(from).nodeBefore, doc.resolve(from).nodeAfter];
    return first === null || last === null ? [] : first.marks.filter((mark) => mark.isInSet(last.marks));
}

/** 这个标记从哪个字盖到哪个字：同一段里连着的几截算一截。 */
function reach(doc: PMNode, pos: number, mark: Mark): {readonly from: number; readonly to: number} {
    const $pos = doc.resolve(pos);
    let from = pos;
    let to = pos;
    let at = $pos.start();
    let start = -1;
    $pos.parent.forEach((child) => {
        const end = at + child.nodeSize;
        if (!mark.isInSet(child.marks)) start = -1;
        else {
            if (start < 0) start = at;
            if (start <= pos && pos < end) from = start;
            if (from === start && end > pos) to = end;
        }
        at = end;
    });
    return {from, to};
}

/** 几段稿写成段落里的内容。 */
export function inlineNodes(schema: Schema, line: DraftText, marksAt: (index: number) => readonly Mark[] = () => []): PMNode[] {
    const nodes: PMNode[] = [];
    let from = 0;
    while (from < line.text.length) {
        const marks = withStyle(schema, marksAt(from), line.styles[from] ?? 0);
        let to = from + 1;
        while (to < line.text.length && sameSet(withStyle(schema, marksAt(to), line.styles[to] ?? 0), marks)) to += 1;
        // 原子节点放不进新字里：模型抄回来的占位符不写出去。
        const text = line.text.slice(from, to).replaceAll(DRAFT_ATOM, "");
        if (text !== "") nodes.push(schema.text(text, marks));
        from = to;
    }
    return nodes;
}
const sameSet = (left: readonly Mark[], right: readonly Mark[]): boolean => left.length === right.length && left.every((mark, index) => mark.eq(right[index]!));

export interface DraftWrite {
    readonly from: number;
    readonly to: number;
    /** 换上的字，换行是从那里拆成两段。 */
    readonly text: DraftText;
    /** 被换掉的字，长度等于 `to - from`；跨了段时各段各是一截，`from` 是它在文档里从哪起。 */
    readonly old: ReadonlyArray<{readonly from: number; readonly text: string}>;
}

/** 换上的每个字原来是文档里的哪个字；真是新写的为 null。 */
function origins(doc: PMNode, {old, text}: DraftWrite): ReadonlyArray<{readonly node: PMNode; readonly marks: readonly Mark[]} | null> {
    const places = old.flatMap((part, index) => [...(index === 0 ? [] : [-1]), ...Array.from({length: part.text.length}, (_, at) => part.from + at)]);
    const out = Array.from({length: text.text.length}, () => null as {node: PMNode; marks: readonly Mark[]} | null);
    for (const run of keptRuns(old.map((part) => part.text).join("\n"), text.text)) {
        const from = places[run.from]!;
        const to = from + run.length;
        for (let index = 0; index < run.length; index += 1) {
            const node = doc.nodeAt(from + index);
            if (node === null) continue;
            // 只有整截都留下的标记才跟着走：一段注音只剩碰巧相同的一个字时，读音对不上。
            out[run.at + index] = {node, marks: node.marks.filter((mark) => {
                const whole = reach(doc, from + index, mark);
                return whole.from >= from && whole.to <= to;
            })};
        }
    }
    return out;
}

/** 注音从中间拆开时读音也拆开：读音按空格数得出和字一样多时，各拿各的；数不出来时两边都留着整段读音，由作者改。 */
function splitReading(tr: Transaction, end: number, start: number): void {
    const type = tr.doc.type.schema.marks.markdownRuby;
    const mark = type?.isInSet(tr.doc.resolve(end).nodeBefore?.marks ?? []);
    if (mark === undefined || !mark.isInSet(tr.doc.resolve(start).nodeAfter?.marks ?? [])) return;
    const left = reach(tr.doc, end - 1, mark);
    const right = reach(tr.doc, start, mark);
    const count = (from: number, to: number): number => [...tr.doc.textBetween(from, to)].length;
    const reading = String(mark.attrs.text ?? "").trim().split(/\s+/u);
    const first = count(left.from, left.to);
    if (reading.length !== first + count(right.from, right.to)) return;
    // 换节点，不用加标记的步：注音是一个整体，那样一步会被补到原来的整段上（`whole-ruby.ts`）。
    for (const [range, text] of [[right, reading.slice(first)], [left, reading.slice(0, first)]] as const) {
        const next = mark.type.create({...mark.attrs, text: text.join(" ")});
        const nodes: PMNode[] = [];
        tr.doc.nodesBetween(range.from, range.to, (node, pos) => {
            if (node.isText) nodes.push(node.cut(Math.max(0, range.from - pos), Math.min(node.nodeSize, range.to - pos)).mark(next.addToSet(mark.removeFromSet(node.marks))));
        });
        tr.replaceWith(range.from, range.to, nodes);
    }
}

/** 写进一处，返回写完的末尾。`doc` 是改之前的文档：从后往前写，前面的位置一直有效。 */
export function writeDraft(tr: Transaction, doc: PMNode, write: DraftWrite): number {
    const {schema} = doc.type;
    const {from, to, text} = write;
    // 整段注音都换掉了：那是原来那个字的读音，不留给新字。
    const base = marksFor(doc, from, to).filter((mark) => {
        if (mark.type.name !== "markdownRuby" || to === from) return true;
        const whole = reach(doc, from, mark);
        return whole.from < from || whole.to > to;
    });
    const kept = origins(doc, write);
    if (to > from) tr.delete(from, to);
    let at = from;
    let read = 0;
    text.text.split("\n").forEach((line, index) => {
        if (index > 0) {
            if (tr.doc.resolve(at).parent.type.spec.code === true) {
                tr.insertText("\n", at);
                at += 1;
            } else {
                // 后一段总是普通段落：标题拆出来的正文不该还是标题。
                tr.split(at, 1, [{type: schema.nodes.paragraph!}]);
                splitReading(tr, at, at + 2);
                at += 2;
            }
            read += 1;
        }
        const start = read;
        let nodes: PMNode[] = [];
        let run = 0;
        const flush = (end: number): void => {
            if (end > run) nodes = nodes.concat(inlineNodes(schema, {text: line.slice(run, end), styles: text.styles.slice(start + run, start + end)}, (offset) => merged(base, kept[start + run + offset]?.marks)));
            run = end;
        };
        for (let offset = 0; offset < line.length; offset += 1) {
            const origin = kept[start + offset];
            if (origin == null || origin.node.isText) continue;
            flush(offset);
            nodes.push(origin.node);
            run = offset + 1;
        }
        flush(line.length);
        if (nodes.length > 0) tr.insert(at, nodes);
        at += nodes.reduce((sum, node) => sum + node.nodeSize, 0);
        read += line.length;
    });
    return at;
}
const merged = (base: readonly Mark[], more: readonly Mark[] = []): readonly Mark[] => more.reduce((set, mark) => mark.addToSet(set), base);

/**
 * 字没变，只加写法。注音是一个整体，只盖住其中几个字时整段都加。
 *
 * 换节点，不用加标记的步：存盘后编辑器会把标记换成记着 `**` 还是 `__` 的那一个（`codec/write.ts` 的 `restyleInline`，不进历史），历史里“去掉
 * 原来那个标记”的步就认不出它，撤销后字还是粗的。
 */
export function styleDraft(tr: Transaction, from: number, styles: readonly number[]): void {
    const {schema} = tr.doc.type;
    const ruby = schema.marks.markdownRuby;
    const wanted = new Map<number, number>();
    styles.forEach((style, index) => {
        const mark = style === 0 ? undefined : ruby?.isInSet(tr.doc.nodeAt(from + index)?.marks ?? []);
        const whole = mark === undefined ? {from: from + index, to: from + index + 1} : reach(tr.doc, from + index, mark);
        for (let at = whole.from; at < whole.to; at += 1) wanted.set(at, (wanted.get(at) ?? 0) | style);
    });
    const start = Math.min(...wanted.keys());
    const end = Math.max(...wanted.keys()) + 1;
    const nodes: PMNode[] = [];
    tr.doc.nodesBetween(start, end, (node, pos) => {
        if (!node.isInline) return;
        for (let at = Math.max(start, pos); at < Math.min(end, pos + node.nodeSize); at += 1) {
            const piece = node.isText ? node.cut(at - pos, at - pos + 1) : node;
            nodes.push(piece.mark(withStyle(schema, node.marks, wanted.get(at) ?? 0)));
        }
    });
    tr.replaceWith(start, end, Fragment.from(nodes));
}
