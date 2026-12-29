/**
 * 伏笔脉络轴的 Lab 样本（docs/specs/plot/author-ui.md 输出 10–11）：一部 120 章、三卷的悬疑长篇，所选位置在第 42 章；九条伏笔覆盖
 * 久没提、在途、收了、放弃、只有打算、答案派生的节点、同章并珠与待排。千章的样本给横向滚动用。行的形状同 `nbook.plot/author` 的
 * `ledger`，章与活页夹分组同 canon 的 `chapters`。
 */
import type {BinderNode, ChapterItem} from "@notnotype/nb-canon/schema";

import type {AuthorName} from "nbook/plugins/plot/core/author/knowing";
import type {AuthorLedgerNode, AuthorLedgerRow} from "nbook/plugins/plot/core/author/ledger";
import type {Role} from "nbook/plugins/plot/core/foreshadowing";

export interface ForeshadowSample {
    readonly rows: readonly AuthorLedgerRow[];
    readonly names: Readonly<Record<string, AuthorName>>;
    readonly chapters: readonly ChapterItem[];
    readonly binder: readonly BinderNode[];
    readonly now: number;
}

const chapterId = (index: number) => `ch-${String(index)}`;

function chaptersOf(count: number): ChapterItem[] {
    return Array.from({length: count}, (_, at) => ({id: chapterId(at + 1), index: at + 1, title: null, lines: []}));
}

function volumesOf(cuts: readonly (readonly [string, number, number])[]): BinderNode[] {
    return cuts.map(([title, from, to]) => ({kind: "group", title, children: Array.from({length: to - from + 1}, (_, at) => ({kind: "chapter", id: chapterId(from + at)}))}));
}

let mark = 0;
const node = (role: Role, chapter: number, written: boolean, note: string | null = null, source: "node" | "reveal" = "node"): AuthorLedgerNode => {
    mark += 1;
    const owner = source === "reveal" ? `point-${String(mark)}` : `beat-${String(mark)}`;
    const ownerKind = source === "reveal" ? "entry" : "change";
    return {role, chapter: chapterId(chapter), written, note, ownerKind, ownerId: owner, tellingId: `telling-${String(mark)}`, markIndex: 0, source, editableTarget: {ownerKind, ownerId: owner, tellingId: `telling-${String(mark)}`, markIndex: 0}};
};

type RowSeed = Partial<AuthorLedgerRow> & {readonly id: string; readonly name: string; readonly nodes: readonly AuthorLedgerNode[]};
const row = (seed: RowSeed): AuthorLedgerRow => {
    const written = seed.nodes.filter((item) => item.written);
    return {
        kind: "setupPayoff",
        importance: "main",
        stage: written.length === 0 ? "unplanted" : written.some((item) => item.role === "payoff") ? "paidOff" : written.length > 1 ? "echoing" : "planted",
        dropped: false,
        answer: null,
        objects: [],
        related: [],
        interval: null,
        lastMentioned: written.at(-1)?.chapter ?? null,
        silence: null,
        next: null,
        unplanned: false,
        ...seed,
    };
};

const NAMES: Record<string, AuthorName> = {
    "fs-ledger": {name: "旧账本里的匿名签字", type: "伏笔"},
    "fs-bell": {name: "钟楼十一点未响", type: "伏笔"},
    "fs-scar": {name: "星瑕左腕旧疤", type: "伏笔"},
    "fs-ticket": {name: "第三份车票存根", type: "伏笔"},
    "fs-whisper": {name: "停电夜门缝里的低语", type: "伏笔"},
    "fs-badge": {name: "母亲留下的半枚铜徽", type: "伏笔"},
    "fs-chest": {name: "沉船底舱的编号铁箱", type: "伏笔"},
    "fs-return": {name: "亲戚误传的归期", type: "伏笔"},
    "fs-letter": {name: "未寄出的第七封信", type: "伏笔"},
    shen: {name: "沈砚", type: "人物"},
    mother: {name: "母亲（林疏月）", type: "人物"},
    zhou: {name: "周伯", type: "人物"},
    keeper: {name: "守钟人", type: "知识点"},
    pin: {name: "钟摆黄铜插销", type: "物品"},
    stub: {name: "车票存根", type: "物品"},
    badge: {name: "半枚铜徽", type: "物品"},
    tower: {name: "南城旧钟楼", type: "地点"},
};

/** 120 章、三卷，所选位置第 42 章。 */
export function longSample(): ForeshadowSample {
    mark = 0;
    const rows: AuthorLedgerRow[] = [
        row({id: "fs-ledger", name: "旧账本里的匿名签字", nodes: [node("plant", 4, true), node("echo", 16, true), node("echo", 16, true, "账房先生翻到那一页停了一下", "reveal"), node("mislead", 29, true)], interval: 12, silence: {chapters: 13, long: true}, unplanned: true, related: [{id: "shen", note: null}, {id: "mother", note: null}, {id: "zhou", note: null}]}),
        row({id: "fs-bell", name: "钟楼十一点未响", kind: "mystery", nodes: [node("plant", 8, true), node("echo", 19, true), node("partial", 38, true), node("payoff", 56, false, "守钟人坦白停摆当夜")], interval: 12, answer: "keeper", objects: ["pin"], related: [{id: "tower", note: "停摆当夜雾气最浓"}]}),
        row({id: "fs-scar", name: "星瑕左腕旧疤", kind: "motif", nodes: [node("plant", 2, true), node("echo", 14, true), node("echo", 34, true)], unplanned: true, related: [{id: "shen", note: null}, {id: "mother", note: null}]}),
        row({id: "fs-ticket", name: "第三份车票存根", kind: "mystery", importance: "side", nodes: [node("plant", 11, true), node("echo", 21, true)], interval: 10, silence: {chapters: 21, long: true}, unplanned: true, objects: ["stub"], related: [{id: "shen", note: null}]}),
        row({id: "fs-whisper", name: "停电夜门缝里的低语", kind: "prophecy", importance: "side", nodes: [node("plant", 18, true), node("mislead", 31, true), node("partial", 40, true), node("payoff", 74, false)]}),
        row({id: "fs-badge", name: "母亲留下的半枚铜徽", nodes: [node("plant", 1, true), node("echo", 15, true), node("partial", 33, true), node("payoff", 41, true)], objects: ["badge"], related: [{id: "mother", note: null}]}),
        row({id: "fs-chest", name: "沉船底舱的编号铁箱", nodes: [node("plant", 26, true), node("echo", 88, false), node("payoff", 112, false)], related: [{id: "mother", note: null}]}),
        row({id: "fs-return", name: "亲戚误传的归期", importance: "minor", dropped: true, nodes: [node("plant", 6, true), node("echo", 12, true)], related: [{id: "zhou", note: null}]}),
        row({id: "fs-letter", name: "未寄出的第七封信", kind: "setupPayoff", importance: "side", nodes: []}),
    ];
    return {rows, names: NAMES, chapters: chaptersOf(120), binder: volumesOf([["第一卷 · 雾港起风", 1, 30], ["第二卷 · 钟楼静默", 31, 64], ["第三卷 · 航运底单", 65, 120]]), now: 42};
}

/** 章节编排样本（`beat-sample.ts` 的四章两卷，写到第 3 章）上的五条伏笔：在途、久没提、收了、只有打算。 */
export function arrangeSample(): ForeshadowSample {
    mark = 0;
    const at = (index: number) => `c${String(index)}`;
    const onChapter = (item: AuthorLedgerNode): AuthorLedgerNode => ({...item, chapter: at(Number(item.chapter.slice(3)))});
    const short = (seed: RowSeed): AuthorLedgerRow => row({...seed, nodes: seed.nodes.map(onChapter)});
    const rows = [
        short({id: "fs-bell", name: "钟楼十一点未响", kind: "mystery", nodes: [node("plant", 1, true), node("echo", 3, true), node("payoff", 4, false)]}),
        short({id: "fs-ledger", name: "旧账本里的匿名签字", nodes: [node("plant", 2, true)], silence: {chapters: 1, long: true}, unplanned: true}),
        short({id: "fs-badge", name: "母亲留下的半枚铜徽", nodes: [node("plant", 1, true), node("payoff", 3, true)]}),
        short({id: "fs-ticket", name: "第三份车票存根", importance: "side", nodes: [node("plant", 2, true), node("mislead", 3, true), node("payoff", 4, false)]}),
        short({id: "fs-whisper", name: "停电夜门缝里的低语", importance: "minor", nodes: [node("plant", 4, false)]}),
        short({id: "fs-letter", name: "未寄出的第七封信", importance: "side", nodes: []}),
    ];
    return {rows, names: NAMES, chapters: [1, 2, 3, 4].map((index) => ({id: at(index), index, title: null, lines: []})), binder: [], now: 3};
}

/** 千章十卷：每章 8 像素也装不下，脉络轴横向滚动，打开时把所选位置滚进视野。 */
export function thousandSample(): ForeshadowSample {
    const base = longSample();
    mark = 100;
    const spread = (seed: AuthorLedgerRow, factor: number): AuthorLedgerRow => ({
        ...seed,
        nodes: seed.nodes.map((item) => ({...item, chapter: chapterId(Math.min(1000, Number(item.chapter.slice(3)) * factor))})),
        lastMentioned: seed.lastMentioned === null ? null : chapterId(Math.min(1000, Number(seed.lastMentioned.slice(3)) * factor)),
    });
    return {
        rows: base.rows.map((item) => spread(item, 8)),
        names: base.names,
        chapters: chaptersOf(1000),
        binder: volumesOf(Array.from({length: 10}, (_, at) => [`第${"一二三四五六七八九十"[at]!}卷`, at * 100 + 1, at * 100 + 100] as const)),
        now: 336,
    };
}
