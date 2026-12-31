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

const PROBES = 8;
const PROBE_CHARS = 24;
/** 这么多还在就算在：作者收下以后改过几句不算退掉。 */
const PRESENT_RATIO = 0.3;
/** 停在半截的稿，用末尾这么多字认正文是不是还停在那里。 */
const TAIL_CHARS = 40;

/** 从一稿里均匀取几句，记在收下的记录里：以后拿它看这一稿还在不在正文里，不用另存整章。 */
export function draftProbes(draft: string): readonly string[] {
    const sentences = draftMarkdown(draft).split(/(?<=[。！？!?…”」])|\n+/u).map((item) => item.trim()).filter((item) => [...item].length >= 6);
    const all = sentences.length > 0 ? sentences : [draft.trim()].filter((item) => item !== "");
    const step = Math.max(1, all.length / PROBES);
    return Array.from({length: Math.min(PROBES, all.length)}, (_, index) => [...all[Math.floor(index * step)]!].slice(0, PROBE_CHARS).join(""));
}

/** 收下的那一稿是不是还在正文里。作者撤回、删掉以后就不在了。 */
export function draftPresent(probes: readonly string[], text: string): boolean {
    return probes.length > 0 && probes.filter((probe) => text.includes(probe)).length >= probes.length * PRESENT_RATIO;
}

export const draftTail = (draft: string): string => [...draftMarkdown(draft)].slice(-TAIL_CHARS).join("");

/** 正文此刻是不是还停在这一稿断掉的地方。 */
export const stopsAt = (body: string, tail: string): boolean => tail !== "" && body.replace(/\r\n?/gu, "\n").trimEnd().endsWith(tail);
