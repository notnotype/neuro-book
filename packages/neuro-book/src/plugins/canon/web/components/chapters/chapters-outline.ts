/**
 * “章节”视图的目录（同名视图的 `ChaptersView.md`）：把读取层给的章表（`items`）与活页夹的卷（`groups`）折成树，再拍成键盘
 * 走的扁平行。纯函数，不碰世界与 DOM。
 *
 * 行 id 是展开状态的键：卷用“上级的键加卷名”（同一层里重名的卷按出现先后加 `#n`），章用章 id。卷名不是稳定标识，作者改卷名后
 * 这一卷的收起状态就不跟着走了；换来的是不必让内核给卷发 id，收起状态只存在窗口里，丢一次不伤数据。
 */

import type {TreeRow} from "@notnotype/nb-tree";
import type {BinderNode, ChapterItem} from "@notnotype/nb-canon/schema";

import {BINDER_DIR, chapterOfFile} from "../../../shared/binder-files";
import type {ChapterDigest} from "../../../shared/contracts";
import type {WordCount} from "../../chapter-words";
import {parseResource} from "nbook/plugins/files/shared/contracts";

export interface OutlineChapter {
    readonly kind: "chapter";
    /** 章 id（活页夹里 `<chapter id>`）。 */
    readonly chapter: string;
    /** 全书序号，从 1 起。 */
    readonly index: number;
    /** 没有标题时为 null，由视图写“第 N 章”。 */
    readonly title: string | null;
}

export interface OutlineGroup {
    readonly kind: "group";
    /** 展开状态的键，见文件头。 */
    readonly key: string;
    /** 活页夹里从上到下（含嵌套）数的第几卷，从 0 起；写入按它认卷（`canon/shared/contracts.ts` 的 `VolumePlace`）。 */
    readonly volume: number;
    readonly title: string;
    readonly children: readonly OutlineNode[];
    /** 这一卷里的章数，含嵌套的卷。 */
    readonly chapters: number;
}

export type OutlineNode = OutlineChapter | OutlineGroup;

/** 章行的 id。 */
export const chapterRowId = (chapter: string): string => `chapter:${chapter}`;

/** 一项在目录里的 id：卷是它的键，章是章行的 id。 */
export const nodeId = (node: OutlineNode): string => (node.kind === "chapter" ? chapterRowId(node.chapter) : node.key);

/**
 * 章表加活页夹的卷折成树。活页夹里点名了但章表里没有的章不画（章表是读取层的结果，以它为准）；章表里有、活页夹没点名的章
 * 补在根的末尾：不让一章从目录里消失。没有卷时是平铺的章。
 */
export function buildOutline(items: readonly ChapterItem[], groups: readonly BinderNode[]): OutlineNode[] {
    const byId = new Map(items.map((item) => [item.id, item]));
    const placed = new Set<string>();
    let volumes = 0;
    const fold = (nodes: readonly BinderNode[], parent: string): OutlineNode[] => {
        const seen = new Map<string, number>();
        const out: OutlineNode[] = [];
        for (const node of nodes) {
            if (node.kind === "chapter") {
                const item = byId.get(node.id);
                if (item === undefined || placed.has(item.id)) continue;
                placed.add(item.id);
                out.push({kind: "chapter", chapter: item.id, index: item.index, title: item.title});
                continue;
            }
            const nth = (seen.get(node.title) ?? 0) + 1;
            seen.set(node.title, nth);
            const key = `group:${parent}/${node.title}${nth > 1 ? `#${nth}` : ""}`;
            const volume = volumes++;
            const children = fold(node.children, key);
            out.push({kind: "group", key, volume, title: node.title, children, chapters: countChapters(children)});
        }
        return out;
    };
    const roots = fold(groups, "");
    for (const item of items) {
        if (!placed.has(item.id)) roots.push({kind: "chapter", chapter: item.id, index: item.index, title: item.title});
    }
    return roots;
}

/** 目录里的章数（含嵌套的卷）。 */
export function countChapters(nodes: readonly OutlineNode[]): number {
    let total = 0;
    for (const node of nodes) total += node.kind === "chapter" ? 1 : node.chapters;
    return total;
}

export type OutlineRow = TreeRow & (
    | {readonly kind: "group"; readonly title: string; readonly chapters: number; readonly setsize: number; readonly posinset: number}
    | {readonly kind: "chapter"; readonly chapter: string; readonly index: number; readonly title: string | null; readonly setsize: number; readonly posinset: number}
);

/** 拍平成可见的行：收起的卷只留卷自己的一行。 */
export function outlineRows(nodes: readonly OutlineNode[], collapsed: readonly string[]): OutlineRow[] {
    const closed = new Set(collapsed);
    const rows: OutlineRow[] = [];
    const walk = (list: readonly OutlineNode[], depth: number, parent: string | null): void => {
        list.forEach((node, at) => {
            const place = {depth, parent, setsize: list.length, posinset: at + 1};
            if (node.kind === "chapter") {
                rows.push({...place, id: chapterRowId(node.chapter), kind: "chapter", chapter: node.chapter, index: node.index, title: node.title, expandable: false, expanded: false});
                return;
            }
            const expanded = !closed.has(node.key);
            rows.push({...place, id: node.key, kind: "group", title: node.title, chapters: node.chapters, expandable: true, expanded});
            if (expanded) walk(node.children, depth + 1, node.key);
        });
    };
    walk(nodes, 0, null);
    return rows;
}

/** 编辑器里打开的文档地址对应的章 id；不是活页夹里的章节文件时为 null。 */
export function chapterOfAddress(address: string): string | null {
    const name = binderFileOf(address);
    return name === null ? null : chapterOfFile(name);
}

/** 作品的活页夹目录里这个地址的文件名；不在那里（或在它的子目录里）为 null。 */
export function binderFileOf(address: string): string | null {
    const parsed = parseResource(address);
    if (!parsed.ok || parsed.resource.scheme !== "project") return null;
    const prefix = `${BINDER_DIR}/`;
    const {path} = parsed.resource;
    if (!path.startsWith(prefix)) return null;
    const name = path.slice(prefix.length);
    return name.includes("/") ? null : name;
}

/** 查找：章名或序号含有 `query`、或所在的卷名含有它的章留下，空了的卷去掉；空查找原样返回。没有标题的章按 `untitled` 给的名字找。 */
export function filterOutline(nodes: readonly OutlineNode[], query: string, untitled: (index: number) => string): readonly OutlineNode[] {
    const needle = query.trim().toLowerCase();
    if (needle === "") return nodes;
    const keep = (list: readonly OutlineNode[]): OutlineNode[] => list.flatMap((node): OutlineNode[] => {
        if (node.kind === "chapter") {
            const name = (node.title ?? untitled(node.index)).toLowerCase();
            return name.includes(needle) || String(node.index) === needle ? [node] : [];
        }
        if (node.title.toLowerCase().includes(needle)) return [node];
        const children = keep(node.children);
        return children.length === 0 ? [] : [{...node, children, chapters: countChapters(children)}];
    });
    return keep(nodes);
}

/** 目录里的章 id，按书里的次序；当前章与展开着的卷里的章排在前面：字数先读看得见的。 */
export function chaptersToRead(nodes: readonly OutlineNode[], collapsed: readonly string[], active: string | null): string[] {
    const closed = new Set(collapsed);
    const shown: string[] = [];
    const hidden: string[] = [];
    const walk = (list: readonly OutlineNode[], open: boolean): void => {
        for (const node of list) {
            if (node.kind === "chapter") (open ? shown : hidden).push(node.chapter);
            else walk(node.children, open && !closed.has(node.key));
        }
    };
    walk(nodes, true);
    const all = [...shown, ...hidden];
    return active === null || !all.includes(active) ? all : [active, ...all.filter((chapter) => chapter !== active)];
}

export interface OutlineTotals {
    /** 有正文（字数大于 0）的章数。 */
    readonly drafted: number;
    /** 这些章的字数之和。 */
    readonly words: number;
    /** 每一章都有了结果；为假时 `words` 只是已读到的一部分，不当总数写出来。 */
    readonly complete: boolean;
}

/** 一段目录的字数合计。读不出来的章不算进合计，也不让合计一直等它。 */
export function outlineTotals(nodes: readonly OutlineNode[], counts: Readonly<Record<string, WordCount>>): OutlineTotals {
    let drafted = 0;
    let words = 0;
    let complete = true;
    const walk = (list: readonly OutlineNode[]): void => {
        for (const node of list) {
            if (node.kind === "group") {
                walk(node.children);
                continue;
            }
            const count = counts[node.chapter];
            if (count === undefined) complete = false;
            else if (count.kind === "ready" && count.words > 0) {
                drafted += 1;
                words += count.words;
            }
        }
    };
    walk(nodes);
    return {drafted, words, complete};
}

/** 一章写到哪了。`pending` 是字数还没读到，或文件读不出来：不猜。 */
export type ChapterProgress = "pending" | "written" | "writing" | "outline" | "blank";

/** 有正文、细纲里还有没落进正文的拍是“正在写”；没有正文的按有没有拍分“只有细纲”与“还没写”。 */
export function chapterProgress(count: WordCount | undefined, digest: ChapterDigest | undefined): ChapterProgress {
    if (count === undefined || count.kind === "unavailable") return "pending";
    if (count.words > 0) return digest !== undefined && digest.written < digest.beats ? "writing" : "written";
    return digest !== undefined && digest.beats > 0 ? "outline" : "blank";
}

/** 完整的数，千位分隔。 */
export const formatCount = (words: number): string => String(words).replace(/\B(?=(\d{3})+(?!\d))/gu, ",");

/** 合计用的短写法：以 `scale`（中文一万、英文一千）计的一位小数；不到一万为 null，写完整的数。单位由文案加。 */
export function shortCount(words: number, scale: number): string | null {
    return words < 10_000 ? null : String(Math.round((words * 10) / scale) / 10);
}
