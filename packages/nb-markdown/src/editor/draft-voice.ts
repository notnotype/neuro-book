/**
 * 模型回来的稿怎么读（docs/specs/workbench/inline-ai.md 输出 8）：按段切开，`*心声*` 读成强调、`**重话**` 读成加粗，星号本身不留在字里。
 * 改写与接着写用同一套读法。只算文字，不认识编辑器。
 *
 * 作者原文里本来就有的星号是字：与原文逐字对得上的那几个不当记号。写成 `\*` 的、夹在字母数字中间的（`3*4`）也是字。
 */

import {diffRows} from "@notnotype/nb-ui/diff";

/** 一个字的写法，两位可以同时有。 */
export const EMPHASIS = 1;
export const STRONG = 2;

/** 一段（或几段，段之间一个换行）稿：去掉记号以后的字，与每个字（UTF-16 单元）的写法。 */
export interface DraftText {
    readonly text: string;
    readonly styles: readonly number[];
}

/** 模型回来的文字按段切开：去掉整体包着的代码围栏与空行，每段去掉首尾空白（含全角空格的段首缩进）。 */
export function draftParagraphs(text: string): string[] {
    const body = text.replace(/\r\n?/gu, "\n").trim().replace(/^```[^\n]*\n([\s\S]*?)\n?```$/u, "$1");
    return body.split("\n").map((line) => line.replace(/^[\s\u3000]+|[\s\u3000]+$/gu, "")).filter((line) => line !== "");
}

/** 没有写法的一段字。 */
export const plainText = (text: string): DraftText => ({text, styles: Array.from({length: text.length}, () => 0)});
export const sliceText = (draft: DraftText, from: number, to?: number): DraftText => ({text: draft.text.slice(from, to), styles: draft.styles.slice(from, to)});
export const joinText = (...parts: readonly DraftText[]): DraftText => ({text: parts.map((part) => part.text).join(""), styles: parts.flatMap((part) => part.styles)});

/** 稿里哪几个星号是作者原文里的：两边逐字比，没变的就是。 */
function originalStars(original: string, body: string): ReadonlySet<number> {
    const stars = new Set<number>();
    if (!original.includes("*") || !body.includes("*")) return stars;
    const flat = (value: string): string => value.replaceAll("\n", " ");
    const {rows: [row]} = diffRows(flat(original), flat(body), {maxEditRatio: 1, maxCharDiffLength: 8000, budgetMs: 60});
    let at = 0;
    for (const piece of row?.right ?? []) {
        if (!piece.mark) for (let index = 0; index < piece.text.length; index += 1) if (piece.text[index] === "*") stars.add(at + index);
        at += piece.text.length;
    }
    return stars;
}

interface Run {
    /** 还没配上的记号在 `body` 里的范围。 */
    from: number;
    to: number;
    readonly opens: boolean;
}

/**
 * `original`：改写时的原文，用来认出作者自己的星号。`writing`：稿还没来完（或停在半截），末尾没配上的开头记号先当真，免得星号闪一下
 * 又没了。
 */
export function readDraft(raw: string, options: {readonly original?: string; readonly writing?: boolean} = {}): DraftText {
    const body = draftParagraphs(raw).join("\n");
    if (!body.includes("*")) return plainText(body);
    const kept = originalStars(options.original ?? "", body);
    const styles = Array.from({length: body.length}, () => 0);
    /** 不写出来的位置：记号，与 `\*` 的反斜杠。 */
    const dropped = new Set<number>();
    const mark = (from: number, to: number, style: number): void => {
        for (let index = from; index < to; index += 1) styles[index]! |= style;
    };
    let open: Run[] = [];
    let at = 0;
    while (at < body.length) {
        if (body[at] === "\n") open = [];
        if (body[at] === "\\" && body[at + 1] === "*") {
            dropped.add(at);
            at += 2;
            continue;
        }
        if (body[at] !== "*" || kept.has(at)) {
            at += 1;
            continue;
        }
        let end = at;
        while (body[end] === "*" && !kept.has(end)) end += 1;
        const [before = "\n", after = "\n"] = [body[at - 1], body[end]];
        const run: Run = {from: at, to: end, opens: !/\s/u.test(after)};
        at = end;
        if (/[a-z0-9]/iu.test(before) && /[a-z0-9]/iu.test(after)) continue;
        // 先收前面开着的，收不完的再当开头。`**他说*快*走**`：两头都有字的一颗与两颗星凑成三颗时不是一对（CommonMark 的规则）。
        while (!/\s/u.test(before) && run.to > run.from) {
            let index = -1;
            for (let i = open.length - 1; i >= 0; i -= 1) {
                const item = open[i]!;
                if (!run.opens || (item.to - item.from + run.to - run.from) % 3 !== 0 || (item.to - item.from) % 3 === 0) {
                    index = i;
                    break;
                }
            }
            const last = index >= 0 ? open[index] : undefined;
            if (last === undefined) break;
            open.length = index + 1;
            const size = Math.min(2, last.to - last.from, run.to - run.from);
            mark(last.to, run.from, size === 2 ? STRONG : EMPHASIS);
            for (let star = 0; star < size; star += 1) {
                dropped.add(last.to - 1 - star);
                dropped.add(run.from + star);
            }
            last.to -= size;
            run.from += size;
            if (last.to === last.from) open.pop();
        }
        if (run.to > run.from && (run.opens || (options.writing === true && end === body.length))) open.push(run);
    }
    if (options.writing === true) for (const run of open) {
        mark(run.to, body.length, run.to - run.from >= 2 ? STRONG : EMPHASIS);
        for (let index = run.from; index < run.to; index += 1) dropped.add(index);
    }
    const left = Array.from({length: body.length}, (_, index) => index).filter((index) => !dropped.has(index));
    return {text: left.map((index) => body[index]).join(""), styles: left.map((index) => styles[index]!)};
}

/** 稿的全文，去掉记号，一段一行：放不回正文里时给作者拿走。 */
export const draftPlain = (raw: string): string => readDraft(raw, {writing: true}).text;

/** 一段稿按段分开。 */
export function draftLines(draft: DraftText): DraftText[] {
    const lines: DraftText[] = [];
    let from = 0;
    for (const line of draft.text === "" ? [] : draft.text.split("\n")) {
        lines.push(sliceText(draft, from, from + line.length));
        from += line.length + 1;
    }
    return lines;
}
