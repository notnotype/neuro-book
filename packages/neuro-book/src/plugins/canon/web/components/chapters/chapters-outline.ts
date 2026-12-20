/**
 * “章节”视图的目录（同名视图的 `ChaptersView.md`）：把读取层给的章表（`items`）与活页夹的卷（`groups`）折成树，再拍成共用树
 * `VirtualTree` 要的扁平行。纯函数，不碰世界与 DOM。
 *
 * 行 id 是展开状态的键：卷用“上级的键加卷名”（同一层里重名的卷按出现先后加 `#n`），章用章 id。卷名不是稳定标识，作者改卷名后
 * 这一卷的收起状态就不跟着走了；换来的是不必让内核给卷发 id，收起状态只存在窗口里，丢一次不伤数据。
 */

import type {TreeRow} from "@notnotype/nb-tree";
import type {BinderNode, ChapterItem} from "@notnotype/nb-canon/schema";

import {BINDER_DIR, chapterOfFile} from "../../../shared/binder-files";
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
    readonly title: string;
    readonly children: readonly OutlineNode[];
    /** 这一卷里的章数，含嵌套的卷。 */
    readonly chapters: number;
}

export type OutlineNode = OutlineChapter | OutlineGroup;

/** 章行的 id。 */
export const chapterRowId = (chapter: string): string => `chapter:${chapter}`;

/**
 * 章表加活页夹的卷折成树。活页夹里点名了但章表里没有的章不画（章表是读取层的结果，以它为准）；章表里有、活页夹没点名的章
 * 补在根的末尾：不让一章从目录里消失。没有卷时是平铺的章。
 */
export function buildOutline(items: readonly ChapterItem[], groups: readonly BinderNode[]): OutlineNode[] {
    const byId = new Map(items.map((item) => [item.id, item]));
    const placed = new Set<string>();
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
            const children = fold(node.children, key);
            out.push({kind: "group", key, title: node.title, children, chapters: countChapters(children)});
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

/**
 * 一章的字数写在行尾：不到一万写完整数字（千位分隔），一万起写成 `12.3k`（一位小数，整数不带 `.0`）。单位“字”由视图的文案加。
 */
export function formatWordCount(words: number): string {
    if (words < 10_000) return String(words).replace(/\B(?=(\d{3})+(?!\d))/gu, ",");
    return `${Math.round(words / 100) / 10}k`;
}
