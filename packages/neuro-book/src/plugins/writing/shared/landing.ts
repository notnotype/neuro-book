/**
 * 一稿写进正文时落在哪、写成什么样，以及写进去以后还在不在（docs/specs/writing/pipeline.md 输出 10）。服务端写文件、稿纸画稿、细纲页判断
 * “写过了没有”都用这一份，画出来的与写进去的才是同一段。纯函数，两端共用。
 */

import {markdownBodyOffset} from "nbook/shared/prose-spans";

import type {DraftJoin, DraftPlacement} from "./contracts";

/** 章节文件开头的属性（标题、状态、标签，连同后面的空行）与正文。 */
export function splitChapter(text: string): {readonly head: string; readonly body: string} {
    const offset = markdownBodyOffset(text);
    const blank = offset === 0 ? 0 : /^(?:[ \t]*\r?\n)*/u.exec(text.slice(offset))![0].length;
    return {head: text.slice(0, offset + blank), body: text.slice(offset + blank)};
}

/** 停在半截的稿另用一种 id：接着做会从头再写一份 v0，不能把作者看着的那份换掉。 */
export const cutSnapshotId = (run: string, execution: number | string): string => `${run}:cut:${String(execution)}`;
export const isCutSnapshot = (snapshotId: string): boolean => snapshotId.includes(":cut:");

/** 列表、引用、表格的行：相邻的留在一起，隔开就散了。 */
const BLOCK_LINE = /^(?:[-*+] |\d+[.)] |[>|])/u;

/** 模型出的稿整理成 Markdown：一行一段，去掉段首缩进与整体包着的代码围栏，段与段之间空一行。稿纸上也是一行画成一段。 */
export function draftMarkdown(text: string): string {
    const lines = text.replace(/\r\n?/gu, "\n").trim().replace(/^```[^\n]*\n([\s\S]*?)\n?```$/u, "$1")
        .split("\n").map((line) => line.replace(/^[\s\u3000]+|[\s\u3000]+$/gu, "")).filter((line) => line !== "");
    return lines.map((line, index) => (index === 0 ? line : `${BLOCK_LINE.test(line) && BLOCK_LINE.test(lines[index - 1]!) ? "\n" : "\n\n"}${line}`)).join("");
}

/**
 * 稿子写进去以后的正文（不含文件开头的属性），末尾的换行照原来的，空章留一个。接在后面时前面的一个字不动；`sentence` 接在同一段里：上一稿停在半截，
 * 这一稿自己先空了行的除外。
 */
export function landDraft(body: string, draft: string, {placement, join}: {readonly placement: DraftPlacement; readonly join: DraftJoin}): string {
    // 原来末尾没有换行的，写进去以后也没有：撤回时才逐字回到原样。
    const text = `${draftMarkdown(draft)}${body.trim() === "" || body.endsWith("\n") ? "\n" : ""}`;
    if (placement === "replace" || body.trim() === "") return text;
    const kept = body.trimEnd();
    if (join === "sentence" && !/^\s*\n/u.test(draft)) return kept + fitLineEndings(text, body);
    const blank = body.slice(kept.length).match(/\n/gu)?.length ?? 0;
    return body + fitLineEndings("\n".repeat(Math.max(0, 2 - blank)) + text, body);
}

const fitLineEndings = (text: string, like: string): string => (like.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text);

/** 接在末尾的这一稿，从整份文件里拿下来、接到另一份后面：服务端写文件的同时作者又打了字，编辑器照它把两边并好。 */
export function appendedDraft(draft: string, join: DraftJoin): {readonly lift: (text: string) => string | null; readonly land: (text: string) => string} {
    let stopped = "";
    return {
        lift: (text) => {
            const {head, body} = splitChapter(text);
            const written = body.trimEnd();
            const mine = fitLineEndings(draftMarkdown(draft), body);
            if (mine === "" || !written.endsWith(mine)) return null;
            const bare = written.slice(0, -mine.length).trimEnd();
            stopped = draftTail(bare);
            return `${head}${bare}${body.slice(written.length)}`;
        },
        land: (text) => {
            const {head, body} = splitChapter(text);
            // 作者在断掉的那一句后面接着打了字：另起一段。
            return head + landDraft(body, draft, {placement: "append", join: join === "sentence" && stopsAt(body, stopped) ? "sentence" : "paragraph"});
        },
    };
}

const plain = (text: string): string => text.replace(/\r\n?/gu, "\n");
const countOf = (text: string, part: string): number => text.split(part).length - 1;
const clausesOf = (text: string): string[] => text.split(/[，。！？!?…、；：“”「」\n]+/u).map((part) => part.trim()).filter((part) => part !== "");
const lengthOf = (text: string): number => [...text].length;
/** 短过前一个数的小截到处都有，不看；够后一个数的，一处就认得出；中间的要有两处，免得作者自己写的一句碰巧撞上。 */
const CLAUSE = {telling: 6, alone: 8};

/** 写进去以前正文里就有的那几截（稿子写了一样的话）：以后认这一稿还在不在，不看它们。 */
export const draftKnown = (draft: string, before: string): string => clausesOf(draftMarkdown(draft)).filter((part) => plain(before).includes(part)).join("\n");

/**
 * 这一稿在正文里还剩多少：整份原样连着都在；只剩一部分；没有了。`known` 是写进去以前的正文，或 `draftKnown` 记下的那几截，里面有的不作数。
 */
export function draftLeft(draft: string, body: string, known: string): "whole" | "some" | "none" {
    const [text, here, old] = [draftMarkdown(draft), plain(body), plain(known)];
    if (text === "") return "none";
    if (countOf(here, text) > countOf(old, text)) return "whole";
    const own = clausesOf(text).filter((part) => !old.includes(part));
    const telling = own.filter((part) => lengthOf(part) >= CLAUSE.telling);
    const left = new Set((telling.length > 0 ? telling : own).filter((part) => here.includes(part)));
    return left.size >= Math.min(2, telling.length) && left.size > 0 || [...left].some((part) => lengthOf(part) >= CLAUSE.alone) ? "some" : "none";
}

/** 停在半截的稿，用末尾这么多字认正文是不是还停在那里。 */
const TAIL_CHARS = 40;

export const draftTail = (draft: string): string => [...draftMarkdown(draft)].slice(-TAIL_CHARS).join("");

/** 正文此刻是不是还停在这一稿断掉的地方。 */
export const stopsAt = (body: string, tail: string): boolean => tail !== "" && body.replace(/\r\n?/gu, "\n").trimEnd().endsWith(tail);

/** 提取一稿的开头一句（零模型成本，供多版本列表快速辨认）。 */
const OPENING_MAX_CHARS = 72;
const SENTENCE_STOP = /[。！？!?…]+["'”’」』）)]*/u;

export function openingSentence(draft: string): string {
    const md = draftMarkdown(splitChapter(draft).body);
    if (md === "") return "";
    const firstLine = (md.split("\n")[0] ?? "").replace(/^(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/u, "").trim();
    if (firstLine === "") return "";
    const match = SENTENCE_STOP.exec(firstLine);
    const sentence = match === null ? firstLine : firstLine.slice(0, match.index + match[0].length);
    const chars = [...sentence];
    return chars.length <= OPENING_MAX_CHARS ? sentence : `${chars.slice(0, OPENING_MAX_CHARS).join("")}…`;
}

/** 一行末尾还没说完的那半句；说完了的为空。 */
export const unfinishedIn = (line: string): string => line.split(new RegExp(SENTENCE_STOP, "gu")).at(-1)!;

// ── 换掉写进去的一稿 ──
//
// 规矩（docs/specs/writing/pipeline.md 输出 16）：要删的那一段必须由原样没动过的字确定，相似不算数；说不准就说不准，由作者定。

/** 一稿写进正文那一刻记下的样子：写的什么，紧挨着前后是什么。 */
export interface LandedAnchor {
    /** 写进去的 Markdown（LF 换行）。 */
    readonly text: string;
    /** 写进去以前正文里就有的同样的话，见 `draftKnown`。 */
    readonly known: string;
    /** 写进去以前，正文里已经整份有过它几次。 */
    readonly priorOccurrences?: number;
    /** 紧挨着前面、后面的字；早先的记录没有记。 */
    readonly beforeTail?: string;
    readonly afterHead?: string;
    /** 接在同一行里写的，那一行前面原有的字；另起一段的没有。 */
    readonly joinedPrefix?: string;
    /** 见过它不在正文里了（作者撤回、删掉）：整份原样回来才又算在用，短到作者自己也会写的还要前后都对得上。 */
    readonly withdrawn?: boolean;
}

/**
 * 写进去的那一稿此刻在哪：
 * - `exact`：一字没动，只有这一处，能直接换；`settled` 是前后也还是写进去时的样子；
 * - `edited`：动过，或挪过地方，从哪到哪仍说得准；换之前要问；
 * - `unsure`：还剩一些，从哪到哪说不准；
 * - `gone`：没有了。
 */
export type LocateResult =
    | {readonly status: "exact"; readonly start: number; readonly end: number; readonly settled: boolean}
    | {readonly status: "edited"; readonly start: number; readonly end: number}
    | {readonly status: "unsure"}
    | {readonly status: "gone"};

const CONTEXT_CHARS = 120;
/** 整份不到这么多字的稿，作者自己也写得出一样的一句：前后都对得上才认。 */
const DISTINCT_CHARS = 40;
/** 段首、段尾留着这么多原来的字，才认得出是这一段的头和尾。 */
const EDGE_CHARS = 12;

const lastLine = (text: string): string => text.slice(text.trimEnd().lastIndexOf("\n") + 1).trim();
const firstLine = (text: string): string => text.trimStart().split("\n", 1)[0]!.trim();

/** 写进去以后，紧挨着它前后的字与同样的话原有几次：以后靠它们认是哪一处。`start`、`end` 是它在 `body` 里的起止。 */
export function anchorAt(body: string, {start, end}: {readonly start: number; readonly end: number}, join: DraftJoin): Required<Pick<LandedAnchor, "beforeTail" | "afterHead" | "joinedPrefix" | "priorOccurrences">> {
    const [before, after] = [plain(body.slice(0, start)), plain(body.slice(end))];
    const mine = plain(body.slice(start, end));
    return {
        beforeTail: before.slice(-CONTEXT_CHARS),
        afterHead: after.slice(0, CONTEXT_CHARS),
        joinedPrefix: join === "sentence" ? before.slice(before.lastIndexOf("\n") + 1) : "",
        priorOccurrences: mine === "" ? 0 : countOf(before, mine) + countOf(after, mine),
    };
}

interface Line {
    readonly text: string;
    readonly start: number;
    readonly end: number;
}

const linesOf = (body: string): Line[] => [...body.matchAll(/[^\r\n]+/gu)].filter((found) => found[0].trim() !== "").map((found) => ({text: found[0], start: found.index, end: found.index + found[0].length}));
const headOf = (text: string): string | null => (lengthOf(text) < EDGE_CHARS ? null : [...text].slice(0, EDGE_CHARS).join(""));
const tailOf = (text: string): string | null => (lengthOf(text) < EDGE_CHARS ? null : [...text].slice(-EDGE_CHARS).join(""));

/** 找出写进去的那一稿此刻的起止。 */
export function locateLanded(body: string, anchor: LandedAnchor): LocateResult {
    const mine = fitLineEndings(anchor.text, body);
    if (mine === "") return {status: "gone"};
    const prefix = anchor.joinedPrefix ?? "";
    /** 前面、后面紧挨着的那一行还是不是写进去时的那一行；那一行的另一头改过不要紧。 */
    const sameBefore = (at: number): boolean => {
        if (anchor.beforeTail === undefined) return false;
        const [was, now] = [lastLine(anchor.beforeTail), lastLine(body.slice(0, at))];
        return was === now || (lengthOf(was) >= EDGE_CHARS && now.endsWith(was));
    };
    const sameAfter = (at: number): boolean => {
        if (anchor.afterHead === undefined) return false;
        const [was, now] = [firstLine(anchor.afterHead), firstLine(body.slice(at))];
        return was === now || (lengthOf(was) >= EDGE_CHARS && now.startsWith(was));
    };
    const left = (): LocateResult => ({status: anchor.withdrawn !== true && draftLeft(anchor.text, body, anchor.known) !== "none" ? "unsure" : "gone"});

    // 一、整份原样还在。作者自己的句子里碰巧含着它的不算：头尾要正好是行的头尾，或接着写进去时那一行原有的字。
    const found: number[] = [];
    for (let at = body.indexOf(mine); at !== -1; at = body.indexOf(mine, at + 1)) found.push(at);
    const opens = (at: number): boolean => body.slice(body.lastIndexOf("\n", at - 1) + 1, at).trim() === "" || (prefix !== "" && sameBefore(at));
    const closes = (at: number): boolean => /^[ \t\u3000]*(?:\r?\n|$)/u.test(body.slice(at));
    const whole = found.filter((at) => opens(at) && closes(at + mine.length));
    const settled = whole.filter((at) => sameBefore(at) && sameAfter(at + mine.length));
    if (settled.length === 1) return {status: "exact", start: settled[0]!, end: settled[0]! + mine.length, settled: true};
    // 同样的话不止一处，或短到作者自己也会写：说不准是哪一处。
    const telling = found.length === 1 && (anchor.priorOccurrences ?? 0) === 0 && lengthOf(anchor.text) >= DISTINCT_CHARS;
    // 撤回过的，要整份一字不差地回来、前后至少有一边还是当初的才又算；剩下的相似都不算。
    if (anchor.withdrawn === true) {
        const at = whole[0] ?? -1;
        return telling && whole.length === 1 && (sameBefore(at) || sameAfter(at + mine.length)) ? {status: "exact", start: at, end: at + mine.length, settled: false} : {status: "gone"};
    }
    if (found.length > 0) {
        const at = found[0]!;
        const end = at + mine.length;
        if (!telling) return {status: "unsure"};
        if (whole.length === 1) return sameBefore(at) || sameAfter(end) ? {status: "exact", start: at, end, settled: false} : {status: "edited", start: at, end};
        // 作者在它头一行前面、最后一行后面接着写了字：换的时候他那几个字留着。
        return (opens(at) && sameBefore(at)) || (closes(end) && sameAfter(end)) ? {status: "edited", start: at, end} : {status: "unsure"};
    }

    // 二、动过。头和尾各要两样挨在一起的东西都没动，才说得准从哪到哪；中间的不管是谁写的，都在要问的那一段里。
    const lines = linesOf(body);
    const drafted = anchor.text.split("\n").map((line) => line.trim()).filter((line) => line !== "");
    const [first, last] = [drafted[0]!, drafted.at(-1)!];
    const inner = (at: number): string => {
        const {text} = lines[at] ?? {text: ""};
        return (prefix !== "" && text.startsWith(prefix) ? text.slice(prefix.length) : text).trim();
    };
    /** 这一行是稿里的那一段：原样，或头尾之一没动。 */
    const near = (at: number, paragraph: string | undefined): boolean => {
        if (paragraph === undefined) return false;
        const [here, head, tail] = [inner(at), headOf(paragraph), tailOf(paragraph)];
        return here === paragraph || (head !== null && here.startsWith(head)) || (tail !== null && here.endsWith(tail));
    };
    const single = drafted.length === 1;
    const startOf = (at: number): number => lines[at]!.start + (prefix !== "" && lines[at]!.text.startsWith(prefix) ? prefix.length : 0);
    /** 合条件的只有一行才算数。 */
    const only = (fits: (at: number) => boolean): number | null => {
        const fit = lines.flatMap((_, at) => (fits(at) ? [at] : []));
        return fit.length === 0 ? null : fit.length === 1 ? fit[0]! : -1;
    };
    // 头一段、最后一段依次认：原样还在；改过，可夹在外面那一行和挨着的下一段中间，或自己的头尾还在；整段删了，外面那一行直接挨着稿里的另一段。
    const [opening, ending] = [headOf(first), tailOf(last)];
    const openAt = only((at) => inner(at) === first && (sameBefore(startOf(at)) || near(at + 1, drafted[1])))
        ?? only((at) => sameBefore(startOf(at)) && ((!single && inner(at + 1) === drafted[1]) || (opening !== null && inner(at).startsWith(opening) && (single ? inner(at).endsWith(ending!) : near(at + 1, drafted[1])))))
        ?? only((at) => sameBefore(startOf(at)) && drafted.some((paragraph, index) => index > 0 && inner(at) === paragraph && (headOf(paragraph) !== null || near(at + 1, drafted[index + 1]))))
        ?? -1;
    const closeAt = only((at) => inner(at) === last && (sameAfter(lines[at]!.end) || near(at - 1, drafted.at(-2))))
        ?? only((at) => sameAfter(lines[at]!.end) && ((!single && inner(at - 1) === drafted.at(-2)) || (ending !== null && inner(at).endsWith(ending) && (single ? inner(at).startsWith(opening!) : near(at - 1, drafted.at(-2))))))
        ?? only((at) => sameAfter(lines[at]!.end) && drafted.some((paragraph, index) => index < drafted.length - 1 && inner(at) === paragraph && (headOf(paragraph) !== null || near(at - 1, drafted[index - 1]))))
        ?? -1;
    if (openAt === -1 || closeAt === -1 || openAt > closeAt) return left();
    return {status: "edited", start: startOf(openAt), end: lines[closeAt]!.end};
}

/** 一句，连同后面的标点与收尾的引号。 */
const SENTENCE = /[^。！？!?…\n]*[。！？!?…]+["'”’」』）)]*|[^。！？!?…\n]+/gu;
const sentencesOf = (text: string): string[] => (text.match(SENTENCE) ?? []).map((part) => part.trim()).filter((part) => part !== "");

/**
 * 这一段里哪些话不是稿子写的：作者加的、改过的句子，挨在一起的合成一处，按先后排。和稿里一字不差的句子只有多出来的那几遍算作者的。
 * 只用来摆给作者看，不用来决定删哪里。
 */
export function authoredIn(segment: string, draft: string): string[] {
    const written = new Map<string, number>();
    for (const sentence of sentencesOf(draftMarkdown(draft))) written.set(sentence, (written.get(sentence) ?? 0) + 1);
    const out: string[] = [];
    for (const line of plain(segment).split("\n")) {
        let open = false;
        for (const sentence of sentencesOf(line)) {
            const spare = written.get(sentence) ?? 0;
            if (spare > 0) written.set(sentence, spare - 1);
            else if (open) out.push(out.pop()! + sentence);
            else out.push(sentence);
            open = spare === 0;
        }
    }
    return out;
}

/** 把 `[start, end)` 换成新稿，前后的字（含空行与换行的写法）一个不动。 */
export const replaceSpan = (body: string, {start, end}: {readonly start: number; readonly end: number}, draft: string): string => `${body.slice(0, start)}${fitLineEndings(draftMarkdown(draft), body)}${body.slice(end)}`;
