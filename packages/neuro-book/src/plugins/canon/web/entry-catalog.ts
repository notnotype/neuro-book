/**
 * 条目目录：左栏“按分类”、搜索与筛选、图鉴墙共用的一份平铺表（docs/specs/canon/author-ui.md 的“设定目录”“图鉴墙”）。由条目表、
 * 剧情变更与活页夹的卷折成，都是纯函数；读取在 `use-entry-catalog.ts`。
 *
 * “变过几次”只数已经发生的剧情变更（没撤销、记了账），与时光书签带同一个口径；一条变更涉及的条目是它写明牵涉的、出场的和改到的。
 */

import type {BinderNode, StoryChange} from "@notnotype/nb-canon/schema";

import type {EntriesItem} from "../shared/contracts";
import {happened, volumeSets} from "./components/entry-page/timeline-band";
import type {EntryTreeItem, EntryTreeLayer} from "./components/entries/entry-tree";
import {FOLDER_PREFIX, ROOT_LAYER} from "./components/entries/entry-tree";

export interface CatalogItem {
    readonly id: string;
    readonly name: string;
    readonly aliases: readonly string[];
    readonly summary: string;
    /** 种类；空串是没定。 */
    readonly kind: string;
    readonly parent: string | null;
    readonly appeared: boolean;
    /** 已经发生的剧情变更里牵涉它的条数。 */
    readonly changes: number;
    /** 第一条、最近一条牵涉它的变更讲在哪一章；讲述里没有时为 null。 */
    readonly first: string | null;
    readonly latest: string | null;
    /** 有变更讲在哪几卷（`volumeSets` 的下标）。 */
    readonly volumes: ReadonlySet<number>;
    /** 每一卷里牵涉它的变更条数，按卷的先后；没有分卷时是空的。 */
    readonly perVolume: readonly number[];
    /** 常在同一条变更里出现的条目，次数多的在前，至多 `COMPANIONS` 个。 */
    readonly companions: readonly string[];
}

/** `changes` 读取的一项里用得到的部分。 */
export interface CatalogChange {
    readonly change: Pick<StoryChange, "text" | "status" | "involves" | "cast" | "patches"> & {readonly booked?: true; readonly certainty?: "idea"};
    readonly chapter?: string;
}

export interface CatalogInput {
    readonly entries: readonly Pick<EntriesItem, "id" | "name" | "kind" | "parent" | "aliases" | "summary" | "appeared">[];
    readonly changes: readonly CatalogChange[];
    readonly chapters: readonly {readonly id: string}[];
    readonly groups: readonly BinderNode[];
    /** 不列的种类（`hiddenEntryKinds`，同设定树）。 */
    readonly hiddenKinds: readonly string[];
}

const COMPANIONS = 3;
/** 牵涉太多条目的一条变更（大场面）不拿来算“常同场”：两两配对没有意义，还慢。 */
const CROWD = 24;

/** 一条变更牵涉的条目，去重。 */
export function entriesOf(change: CatalogChange["change"]): ReadonlySet<string> {
    return new Set([
        ...change.involves,
        ...(change.cast ?? []).flatMap((member) => [member.who, member.as].filter((id) => id !== undefined)),
        ...change.patches.map((patch) => patch.at.entry),
    ]);
}

export function buildCatalog(input: CatalogInput): readonly CatalogItem[] {
    const order = new Map(input.chapters.map((chapter, index) => [chapter.id, index]));
    const volumes = volumeSets(input.groups);
    const hidden = new Set(input.hiddenKinds);
    const listed = new Set(input.entries.filter((entry) => !hidden.has(entry.kind.trim())).map((entry) => entry.id));
    const seen = new Map<string, {count: number; first: number; latest: number; perVolume: number[]; near: Map<string, number>}>();
    for (const item of input.changes) {
        if (!happened(item)) continue;
        const at = item.chapter === undefined ? undefined : order.get(item.chapter);
        const volume = item.chapter === undefined ? -1 : volumes.findIndex((candidate) => candidate.ids.has(item.chapter!));
        const involved = [...entriesOf(item.change)].filter((id) => listed.has(id));
        for (const id of involved) {
            const bucket = seen.get(id) ?? {count: 0, first: Infinity, latest: -1, perVolume: volumes.map(() => 0), near: new Map<string, number>()};
            bucket.count += 1;
            if (at !== undefined) {
                bucket.first = Math.min(bucket.first, at);
                bucket.latest = Math.max(bucket.latest, at);
            }
            if (volume >= 0) bucket.perVolume[volume]! += 1;
            if (involved.length <= CROWD) for (const other of involved) if (other !== id) bucket.near.set(other, (bucket.near.get(other) ?? 0) + 1);
            seen.set(id, bucket);
        }
    }
    return input.entries.filter((entry) => listed.has(entry.id)).map((entry): CatalogItem => {
        const bucket = seen.get(entry.id);
        return {
            id: entry.id,
            name: entry.name,
            aliases: entry.aliases,
            summary: entry.summary,
            kind: entry.kind.trim(),
            parent: entry.parent,
            appeared: entry.appeared,
            changes: bucket?.count ?? 0,
            first: bucket === undefined || bucket.first === Infinity ? null : input.chapters[bucket.first]!.id,
            latest: bucket === undefined || bucket.latest < 0 ? null : input.chapters[bucket.latest]!.id,
            volumes: new Set((bucket?.perVolume ?? []).flatMap((count, index) => (count > 0 ? [index] : []))),
            perVolume: bucket?.perVolume ?? volumes.map(() => 0),
            companions: [...(bucket?.near ?? [])].sort((a, b) => b[1] - a[1]).slice(0, COMPANIONS).map(([id]) => id),
        };
    });
}

/** 目录里有的种类与各几个：登记的种类按登记的先后在前，其余按第一次出现；没定种类的（空串）在最后。 */
export function catalogKinds(items: readonly Pick<CatalogItem, "kind">[], registered: readonly string[]): readonly {readonly kind: string; readonly count: number}[] {
    const counts = new Map<string, number>();
    for (const item of items) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
    const order = [...registered.filter((kind) => counts.has(kind)), ...[...counts.keys()].filter((kind) => kind !== "" && !registered.includes(kind)), ...(counts.has("") ? [""] : [])];
    return [...new Set(order)].map((kind) => ({kind, count: counts.get(kind)!}));
}

/* ---------- 搜索与筛选 ---------- */

/** 设定目录的两种看法：作者的文件夹、条目的种类。 */
export type EntriesMode = "tree" | "kind";

export interface EntryFilter {
    /** null 是不限。 */
    readonly kind: string | null;
    readonly volume: number | null;
    readonly appeared: boolean | null;
    /** 只看牵着伏笔的。 */
    readonly foreshadowed: boolean;
}

export const NO_FILTER: EntryFilter = {kind: null, volume: null, appeared: null, foreshadowed: false};

/** 用了几项条件：按钮上的数与“清掉”出不出。 */
export const filterCount = (filter: EntryFilter): number => [filter.kind !== null, filter.volume !== null, filter.appeared !== null, filter.foreshadowed].filter(Boolean).length;

/** 名字、别名、简介里带这几个字（不分大小写），并且满足筛选。 */
export function matchCatalog(items: readonly CatalogItem[], query: string, filter: EntryFilter, foreshadows: ReadonlyMap<string, number> | null): readonly CatalogItem[] {
    const wanted = query.trim().toLocaleLowerCase();
    return items.filter((item) => (wanted === "" || [item.name, ...item.aliases, item.summary].some((value) => value.toLocaleLowerCase().includes(wanted)))
        && (filter.kind === null || item.kind === filter.kind)
        && (filter.volume === null || item.volumes.has(filter.volume))
        && (filter.appeared === null || item.appeared === filter.appeared)
        && (!filter.foreshadowed || (foreshadows?.get(item.id) ?? 0) > 0));
}

/* ---------- 折成设定树的层 ---------- */

/** 一份折好的树：各层、展开的行。都是读全了的，没有“再显示”。 */
export interface CatalogTree {
    readonly layers: Readonly<Record<string, EntryTreeLayer>>;
    readonly expanded: readonly string[];
}

const layer = (items: readonly EntryTreeItem[]): EntryTreeLayer => ({items, remaining: 0, loading: false});
const treeItem = (item: CatalogItem, folder: string, hasChildren: boolean): EntryTreeItem => ({id: item.id, name: item.name, type: item.kind, folder, hasChildren, appeared: item.appeared, deleted: false, ...(item.summary === "" ? {} : {brief: item.summary})});

/** 按分类平铺：一个种类一组，组里不分上下级；`collapsed` 是收起的种类。 */
export function kindTree(items: readonly CatalogItem[], registered: readonly string[], collapsed: readonly string[], unsorted: string): CatalogTree {
    const kinds = catalogKinds(items, registered).map(({kind}) => kind);
    const nameOf = (kind: string): string => (kind === "" ? unsorted : kind);
    return {
        layers: {[ROOT_LAYER]: layer(kinds.flatMap((kind) => items.filter((item) => item.kind === kind).map((item) => treeItem(item, nameOf(kind), false))))},
        expanded: kinds.map(nameOf).filter((name) => !collapsed.includes(name)).map((name) => `${FOLDER_PREFIX}${name}`),
    };
}

/**
 * 树里只留命中的与它们的上级，全部展开，看得见每一条在哪。`rootFolder` 给最上面一层各条目的分组（设定树已经读到的）；没读到时按
 * 种类分。上级被隐藏或不在表里时，命中的那一条直接排在最上面一层。
 */
export function hitTree(items: readonly CatalogItem[], hits: readonly CatalogItem[], rootFolder: ReadonlyMap<string, string>): CatalogTree {
    const byId = new Map(items.map((item) => [item.id, item]));
    const kept = new Set<string>();
    for (const hit of hits) {
        for (let item: CatalogItem | undefined = hit; item !== undefined && !kept.has(item.id); item = item.parent === null ? undefined : byId.get(item.parent)) kept.add(item.id);
    }
    const children = new Map<string, CatalogItem[]>();
    for (const item of items) {
        if (!kept.has(item.id)) continue;
        const parent = item.parent !== null && kept.has(item.parent) ? item.parent : ROOT_LAYER;
        children.set(parent, [...(children.get(parent) ?? []), item]);
    }
    // 最上面一层照设定树读到的先后；没读到的排在后面。
    const rank = new Map([...rootFolder.keys()].map((id, index) => [id, index]));
    const roots = (children.get(ROOT_LAYER) ?? []).sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || 0);
    const layers: Record<string, EntryTreeLayer> = {[ROOT_LAYER]: layer(roots.map((item) => treeItem(item, rootFolder.get(item.id) ?? item.kind, children.has(item.id))))};
    for (const [parent, members] of children) if (parent !== ROOT_LAYER) layers[parent] = layer(members.map((item) => treeItem(item, "", children.has(item.id))));
    return {layers, expanded: [...new Set(roots.map((item) => rootFolder.get(item.id) ?? item.kind).filter((folder) => folder !== "").map((folder) => `${FOLDER_PREFIX}${folder}`)), ...[...children.keys()].filter((id) => id !== ROOT_LAYER)]};
}
