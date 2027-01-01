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

/** 已落盘一稿的定位锚点，用于原位换版时精确圈出该稿区间并保住段前段后作者的字。 */
export interface LandedAnchor {
    /** 写进正文时的规范 Markdown（LF 换行）。 */
    readonly text: string;
    /** 写之前正文里就已经有的同句（`draftKnown`）。 */
    readonly known: string;
    /** 写之前正文里完整出现过 `text` 的次数（通常为 0）。 */
    readonly priorOccurrences?: number;
    /** 紧挨在写入区间之前的末尾字符（用于同文多现消歧）。 */
    readonly beforeTail?: string;
    /** 紧挨在写入区间之后的开头字符（用于同文多现消歧）。 */
    readonly afterHead?: string;
    /** `join === "sentence"` 接在同一行时，写入前该行已有的前缀（绝不吃掉）。 */
    readonly joinedPrefix?: string;
}

export type LocateResult =
    | {readonly status: "exact"; readonly start: number; readonly end: number}
    | {readonly status: "edited"; readonly start: number; readonly end: number; readonly coverage: number}
    | {readonly status: "none"};

const CONTEXT_CHARS = 120;

/** 根据写入前后的正文计算落盘锚点上下文，供换版时精确消歧与保留同句衔接前缀。 */
export function anchorForLanded(
    beforeBody: string,
    afterBody: string,
    landedMd: string,
    join: DraftJoin,
): {readonly beforeTail: string; readonly afterHead: string; readonly joinedPrefix: string; readonly priorOccurrences: number} {
    const mine = fitLineEndings(landedMd, afterBody);
    const priorOccurrences = mine === "" ? 0 : countOf(beforeBody, mine);
    const pos = mine === "" ? -1 : afterBody.lastIndexOf(mine);
    if (pos < 0) return {beforeTail: "", afterHead: "", joinedPrefix: "", priorOccurrences};
    const beforeSlice = plain(afterBody.slice(0, pos));
    const afterSlice = plain(afterBody.slice(pos + mine.length));
    const lineStart = beforeSlice.lastIndexOf("\n") + 1;
    const linePrefix = beforeSlice.slice(lineStart);
    return {
        beforeTail: beforeSlice.slice(-CONTEXT_CHARS),
        afterHead: afterSlice.slice(0, CONTEXT_CHARS),
        joinedPrefix: join === "sentence" ? linePrefix : "",
        priorOccurrences,
    };
}

const FOLD_RE = /[\p{P}\p{S}\s]+/gu;
const foldText = (text: string): string => text.replace(FOLD_RE, "");

function bigrams(folded: string): Map<string, number> {
    const map = new Map<string, number>();
    const chars = [...folded];
    for (let i = 0; i < chars.length - 1; i++) {
        const bg = `${chars[i]!}${chars[i + 1]!}`;
        map.set(bg, (map.get(bg) ?? 0) + 1);
    }
    return map;
}

/** 比较正文某一段与旧稿某一段的相似度；仅在内容确实由该稿段落改来时返回 >= 0.45，绝不把写前正文里原本就有的句子误认成旧稿。 */
function paragraphSimilarity(candidate: string, draftPara: string, knownSet: ReadonlySet<string>): number {
    const draftClauses = clausesOf(draftPara);
    const ownClauses = draftClauses.filter((c) => !knownSet.has(c));
    // 整段的所有短句在写前正文里本来就存在：不能单靠它判定这一稿还在正文里（只有旁边还有别的非 known 段命中时才参与对齐）。
    if (draftClauses.length > 0 && ownClauses.length === 0) {
        return candidate === draftPara ? 0.25 : 0;
    }
    if (candidate === draftPara) return 1.0;

    // 若候选段与稿段共享的短句全部属于写前正文（known），也不算命中该稿。
    const ownSource = knownSet.size === 0 ? draftPara : ownClauses.join("");
    const candidateOwn = knownSet.size === 0 ? candidate : clausesOf(candidate).filter((c) => !knownSet.has(c)).join("");
    const a = foldText(candidateOwn);
    const b = foldText(ownSource);
    const aLen = [...a].length;
    const bLen = [...b].length;
    if (aLen < 4 || bLen < 4) return a === b && aLen > 0 ? 1.0 : 0;

    const bgA = bigrams(a);
    const bgB = bigrams(b);
    let inter = 0;
    let totalA = 0;
    let totalB = 0;
    for (const c of bgA.values()) totalA += c;
    for (const [k, c] of bgB) {
        totalB += c;
        const hit = bgA.get(k);
        if (hit !== undefined) inter += Math.min(hit, c);
    }
    if (inter < 3 || totalA === 0 || totalB === 0) return 0;
    const dice = (2 * inter) / (totalA + totalB);
    const containment = inter / Math.min(totalA, totalB);
    const minLen = Math.min(aLen, bLen);
    if (dice < 0.45 && !(containment >= 0.75 && minLen >= 6)) return 0;
    return Math.max(dice, containment * 0.85);
}

interface BodyBlock {
    readonly text: string;
    readonly start: number;
    readonly end: number;
}

function bodyBlocks(body: string): BodyBlock[] {
    const blocks: BodyBlock[] = [];
    const re = /[^\r\n]+/gu;
    let m: RegExpExecArray | null;
    while ((m = re.exec(body)) !== null) {
        const trimmed = m[0].trim();
        if (trimmed === "") continue;
        blocks.push({text: m[0], start: m.index, end: m.index + m[0].length});
    }
    return blocks;
}

/**
 * 在当前正文中精确找出已落盘一稿的字符区间 `[start, end)` 与状态：
 * - `"exact"`：一字未改，原样连着都在，可直接原位替换；
 * - `"edited"`：段内被作者改过字（或删改了部分段落），未确认前不许悄悄覆盖；确认后只替换 `[start, end)`，段外作者的字一字不动；
 * - `"none"`：这一稿已不在正文中（如已被撤回或删光）。
 */
export function locateLandedDraft(body: string, anchor: LandedAnchor): LocateResult {
    const mine = fitLineEndings(anchor.text, body);
    if (mine === "") return {status: "none"};

    // 1. 精确全文匹配（未改动）
    const positions: number[] = [];
    for (let idx = body.indexOf(mine); idx !== -1; idx = body.indexOf(mine, idx + 1)) positions.push(idx);
    const prior = anchor.priorOccurrences ?? 0;
    if (positions.length > prior) {
        if (positions.length === 1) {
            return {status: "exact", start: positions[0]!, end: positions[0]! + mine.length};
        }
        const tail = anchor.beforeTail ? fitLineEndings(anchor.beforeTail, body) : "";
        const head = anchor.afterHead ? fitLineEndings(anchor.afterHead, body) : "";
        const prefix = anchor.joinedPrefix ?? "";
        let bestPos = positions[0]!;
        let bestScore = -1;
        for (const pos of positions) {
            let score = 0;
            if (tail !== "" && body.slice(0, pos).endsWith(tail)) score += 2;
            if (head !== "" && body.slice(pos + mine.length).startsWith(head)) score += 1;
            if (prefix !== "" && body.slice(0, pos).endsWith(prefix)) score += 3;
            if (score > bestScore) {
                bestScore = score;
                bestPos = pos;
            }
        }
        return {status: "exact", start: bestPos, end: bestPos + mine.length};
    }

    // 2. 段内改过字：按单调动态规划对齐旧稿段落与当前正文段落，绝不吞并段前段后作者新增的段落。
    const blocks = bodyBlocks(body);
    const draftParas = anchor.text.split("\n").map((line) => line.trim()).filter((line) => line !== "");
    if (blocks.length === 0 || draftParas.length === 0) return {status: "none"};

    const knownSet = new Set(anchor.known.split("\n").map((line) => line.trim()).filter((line) => line !== ""));
    const prefix = anchor.joinedPrefix ?? "";
    const m = draftParas.length;
    const n = blocks.length;

    const scores: number[][] = Array.from({length: m}, (_, di) =>
        Array.from({length: n}, (_, bi) => {
            const rawLine = blocks[bi]!.text;
            const text = di === 0 && prefix !== "" && rawLine.startsWith(prefix) ? rawLine.slice(prefix.length) : rawLine;
            return paragraphSimilarity(text.trim(), draftParas[di]!, knownSet);
        }),
    );

    // 单调最大得分匹配（允许跳过被删的稿段或作者在中间/段外插入的新段）
    const dp: number[][] = Array.from({length: m + 1}, () => new Array<number>(n + 1).fill(0));
    const choice: Uint8Array[] = Array.from({length: m + 1}, () => new Uint8Array(n + 1));
    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            let best = dp[i - 1]![j]!;
            let pick = 1; // skip draftPara
            if (dp[i]![j - 1]! > best) {
                best = dp[i]![j - 1]!;
                pick = 2; // skip bodyBlock
            }
            const s = scores[i - 1]![j - 1]!;
            if (s > 0 && dp[i - 1]![j - 1]! + s > best) {
                best = dp[i - 1]![j - 1]! + s;
                pick = 3; // match (i-1, j-1)
            }
            dp[i]![j] = best;
            choice[i]![j] = pick;
        }
    }

    const pairs: Array<{readonly di: number; readonly bi: number; readonly score: number}> = [];
    for (let i = m, j = n; i > 0 && j > 0;) {
        const pick = choice[i]![j]!;
        if (pick === 3) {
            pairs.push({di: i - 1, bi: j - 1, score: scores[i - 1]![j - 1]!});
            i -= 1;
            j -= 1;
        } else if (pick === 1) {
            i -= 1;
        } else {
            j -= 1;
        }
    }
    pairs.reverse();

    // 至少有一处是高于 known 阈值的真实稿段命中，避免把写前正文里碰巧相同的短句误认成旧稿。
    const hasOwnHit = pairs.some((p) => p.score >= 0.45);
    if (hasOwnHit) {
        const first = pairs[0]!;
        const last = pairs[pairs.length - 1]!;
        const firstBlock = blocks[first.bi]!;
        const start = first.di === 0 && prefix !== "" && firstBlock.text.startsWith(prefix)
            ? firstBlock.start + prefix.length
            : firstBlock.start;
        const end = blocks[last.bi]!.end;
        const totalScore = pairs.reduce((sum, item) => sum + item.score, 0);
        return {status: "edited", start, end, coverage: totalScore / m};
    }

    // 3. 兜底：整段被重度改写或并段，但仍有独特短句残留（与 `draftLeft` 保持一致）。
    if (draftLeft(anchor.text, body, anchor.known) === "none") return {status: "none"};
    const own = clausesOf(anchor.text).filter((part) => !plain(anchor.known).includes(part) && lengthOf(part) >= CLAUSE.telling);
    const hitIndices: number[] = [];
    for (let bi = 0; bi < blocks.length; bi++) {
        if (own.some((part) => blocks[bi]!.text.includes(part))) hitIndices.push(bi);
    }
    if (hitIndices.length === 0) return {status: "none"};
    const firstBlock = blocks[hitIndices[0]!]!;
    const start = prefix !== "" && firstBlock.text.startsWith(prefix) ? firstBlock.start + prefix.length : firstBlock.start;
    const end = blocks[hitIndices[hitIndices.length - 1]!]!.end;
    return {status: "edited", start, end, coverage: hitIndices.length / Math.max(1, m) * 0.4};
}

/** 原位替换 `[span.start, span.end)` 为新稿，区间前后的字符（含空行与换行风格）一字不动。 */
export function replaceLandedDraft(body: string, span: {readonly start: number; readonly end: number}, nextDraft: string): string {
    const replacement = fitLineEndings(draftMarkdown(nextDraft), body);
    return `${body.slice(0, span.start)}${replacement}${body.slice(span.end)}`;
}
