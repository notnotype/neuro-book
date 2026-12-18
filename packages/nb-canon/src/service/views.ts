/**
 * 视图（docs/specs/canon/project.md 输出 24）：一张令牌绑定看的人、线与位置上限。带令牌的读取只看得到上限之前的东西：
 * 读取位置不写时夹到上限，写了晚于上限的位置或范围得到 `view-denied`；列表只返回安放（讲述位置）不晚于上限的。
 * 视图只管线与位置，不按知情过滤内容（那是剧情插件在视图之上做的）。
 *
 * 令牌的寿命由调用方的那一层管：远程调用方断开、进程内的插件入口停止时，那一层调 `closeView`。被拒的读取每次记一条，
 * 每个项目实例只在内存里留最近 500 条，实例停止时丢弃。
 */

import {changeRank, rankBefore, type ChapterOrder, type Rank} from "../core/position";
import type {BinderNode, ObjectRef, ReadPosition, StoryChange} from "../core/schema";
import type {ChangeOutcome, EntryView, Mode, PositionFailure} from "../engine/types";
import type {AgentBlock, AuthorBlock} from "../render/render";
import type {TimeAnswer, TimeQuery} from "../time/queries";
import {readBy, type TellingPosition} from "../world/tellings";
import type {ChangeFilter, PresenceFilter, ReadStamp, TellingFilter, TellingItem} from "./reads";

export interface ViewGrant {
    /** 看的人（条目 id）；写手的视图可以没有。 */
    readonly viewer: string | null;
    readonly line: string;
    /** 位置上限：读到这里为止。 */
    readonly until: ReadPosition;
    /** 用途：`writer`、`character` 或别的文字，进审计。 */
    readonly purpose: string;
}

export interface ViewDenial {
    /** 序号：审计的游标按它（单调增加，不复用）。 */
    readonly seq: number;
    readonly time: string;
    readonly viewer: string | null;
    readonly purpose: string;
    readonly method: string;
    /** `denied`：内核拒了这次读取；`placeholder`：插件在视图之上把一些对象换成了占位。 */
    readonly kind: "denied" | "placeholder";
    /** 被挡的对象（插件记的占位带它）。 */
    readonly blocked?: readonly ObjectRef[];
    /** 要读的位置、范围或讲述位置；读了不许带令牌的方法时没有。 */
    readonly position?: unknown;
}

export const VIEW_AUDIT_KEPT = 500;

/** 章表的一项（project.md 输出 28）：序号从 1 起；标题是宿主给的，没有时为 null；`lines` 是这一章各段讲的线。 */
export interface ChapterItem {
    readonly id: string;
    readonly index: number;
    readonly title: string | null;
    readonly lines: readonly {readonly from: number; readonly line: string}[];
}

/** 条目树的一项（方法表 `tree`）；`name` 是初值里的名字。 */
export interface TreeItem {
    readonly id: string;
    readonly name: string;
    readonly type: string;
    readonly folder: string;
    readonly deleted: boolean;
    readonly hasChildren: boolean;
}

/** 给了读取位置时的一项（project.md 输出 30）：这个位置上的名字、是否已出场、它是谁的马甲。 */
export interface TreeItemAt extends TreeItem {
    readonly nameAt: string;
    readonly appeared: boolean;
    readonly sameAs: string | null;
}

/** `remaining` 是这一层在这一页之后还会列出几项。 */
export interface TreePage<T> {
    readonly items: readonly T[];
    readonly remaining: number;
    readonly cursor?: string;
}

/** 带视图令牌的一页。 */
export type ViewedPage<T> = ReadStamp & {readonly items: readonly T[]; readonly cursor?: string};

/** 带视图令牌的读取（`WorldService.viewed`、项目内快照的 `viewed`）：方法表里允许带令牌的几种，越界的得到 `view-denied`。 */
export interface ViewedReads {
    entry(id: string, position: ReadPosition | undefined, mode?: Mode): (ReadStamp & {readonly view: EntryView | null; readonly origins?: Readonly<Record<string, unknown>>}) | PositionFailure | "line-not-found" | "view-denied";
    render(entry: string, position: ReadPosition | undefined, mode: Mode, audience: "author" | "agent", block?: string): (ReadStamp & {readonly position: ReadPosition; readonly mode: Mode; readonly blocks: readonly (AuthorBlock | AgentBlock)[]}) | null | PositionFailure | "line-not-found" | "view-denied";
    lookup(names: readonly string[], position: ReadPosition | undefined): (ReadStamp & {readonly found: Readonly<Record<string, readonly string[]>>}) | PositionFailure | "line-not-found" | "view-denied";
    presence(person: string, filter?: PresenceFilter, cursor?: string, limit?: number): (ViewedPage<{readonly change: StoryChange}> & {readonly uncast: number}) | PositionFailure | "line-not-found" | "cursor-stale" | "view-denied";
    changes(filter?: ChangeFilter, cursor?: string, limit?: number): ViewedPage<{readonly change: StoryChange; readonly outcome: ChangeOutcome | null; readonly chapter?: string}> | "cursor-stale" | "view-denied";
    tellings(filter?: TellingFilter, cursor?: string, limit?: number): ViewedPage<TellingItem> | "cursor-stale" | "view-denied";
    /** 时间的查询（canon.time 输出 15）：网络只用上限之前安放的事；点名上限之后的事或章得到 `view-denied` 并记审计。 */
    /** 列表（一段时间里的事、浏览的这一级里的事）分页，同不带令牌的 `time`。 */
    time(query: TimeQuery, mode?: Mode, cursor?: string, limit?: number): (ReadStamp & {readonly answer: TimeAnswer; readonly cursor?: string}) | "view-denied" | "cursor-stale";
    /** 章表（project.md 输出 28）：只到位置上限所在的章，并按同一可见章集自底向上裁剪 `groups`；上限是初值时一章也没有。 */
    chapters(): (ReadStamp & {readonly items: readonly ChapterItem[]; readonly groups: readonly BinderNode[]}) | "view-denied";
    /** 带令牌调了表里不许带令牌的方法（`object`、`pending`、写入……）：记一条审计并拒。 */
    deny(method: string): "view-denied";
}

/** 读取位置换算成先后上的点（读取那条线的引擎的 `resolve`）。 */
export type ResolvePosition = (position: ReadPosition) => Rank | PositionFailure;

/** 上限的先后；章不在序里或某一拍没有先后时为 null（打开视图时就拒）。 */
export function boundRank(resolve: ResolvePosition, grant: ViewGrant): Rank | null {
    const rank = resolve(grant.until);
    return typeof rank === "string" ? null : rank;
}

/**
 * 读取位置不晚于上限（读取位置是“读到这里为止”，相等就是同一处）。先后上比一次；上限与读取位置都是章位置时另要求章序与边
 * 也不晚：空书或这几章还没有主序讲述时，不同章的开头与末尾换算到同一个先后点，只比先后会把“第 3 章末尾”放进截到“第 2 章开头”
 * 的视图（project 输出 24、场景 8）。
 */
export function positionWithin(resolve: ResolvePosition, order: ChapterOrder, grant: ViewGrant, position: ReadPosition): boolean {
    const bound = boundRank(resolve, grant);
    const rank = resolve(position);
    if (bound === null || typeof rank === "string") return false;
    if (rankBefore(bound, rank)) return false;
    return position.kind !== "chapter" || grant.until.kind !== "chapter" || tellingPositionWithin(order, grant, position);
}

/** 变更的先后在上限之前（没有先后的不在任何视图里）。 */
export function changeWithin(resolve: ResolvePosition, grant: ViewGrant, change: Pick<StoryChange, "id" | "at">): boolean {
    const bound = boundRank(resolve, grant);
    return bound !== null && change.at !== undefined && rankBefore(changeRank(change.id, change.at), bound);
}

/**
 * 上限在哪一章的哪一边。上限写成某一拍之前、之后或初值时，没有“读到哪一章”可说：按什么都没读算，讲述与章的范围都不在视图里
 * （只放行先后上不晚于上限的变更与读取位置）。
 */
function boundChapter(grant: ViewGrant): {readonly chapter: string; readonly edge: "start" | "end"} | null {
    return grant.until.kind === "chapter" ? {chapter: grant.until.chapter, edge: grant.until.edge} : null;
}

/** 上限写成讲述位置：章首、章末；初值与某一拍之前、之后时为 null（那时什么都没读）。 */
export function boundTellingPosition(grant: ViewGrant): TellingPosition | null {
    return boundChapter(grant);
}

/** 讲述读过（发生点不晚于上限）；正文以外的与失联的都没有发生点，不在视图里。 */
export function tellingWithin(order: ChapterOrder, grant: ViewGrant, item: TellingItem): boolean {
    const bound = boundTellingPosition(grant);
    return bound !== null && item.located.kind === "found" && readBy(order, item.located.occurrence, bound);
}

/**
 * 讲述位置（`tellings` 的 `until`）不晚于上限：早于上限所在的章，或在同一章而上限是章末、或两者都是章首。上限是初值时，
 * 任何讲述位置都晚于它。
 */
export function tellingPositionWithin(order: ChapterOrder, grant: ViewGrant, position: TellingPosition): boolean {
    const upper = boundChapter(grant);
    if (upper === null) return false;
    const bound = order.index(upper.chapter);
    const index = order.index(position.chapter);
    if (bound === undefined || index === undefined) return false;
    if (index !== bound) return index < bound;
    return upper.edge === "end" || ("edge" in position && position.edge === "start");
}

/** 章的范围（`presence` 的 `to`、`tellings` 的 `to`）晚于上限所在的章：拒。上限是初值时，任何章都晚于它。 */
export function chapterWithin(order: ChapterOrder, grant: ViewGrant, chapter: string): boolean {
    const upper = boundChapter(grant);
    if (upper === null) return false;
    const bound = order.index(upper.chapter);
    const index = order.index(chapter);
    return bound !== undefined && index !== undefined && index <= bound;
}

/** 按可见章 id 集自底向上递归裁剪活页夹分组：删掉不含可见章的分组，不泄露未来章与未来卷名（project.md 输出 28）。 */
export function pruneBinderGroups(nodes: readonly BinderNode[], visible: ReadonlySet<string>): BinderNode[] {
    const out: BinderNode[] = [];
    for (const node of nodes) {
        if (node.kind === "chapter") {
            if (visible.has(node.id)) out.push(node);
            continue;
        }
        const children = pruneBinderGroups(node.children, visible);
        if (children.length > 0) out.push({kind: "group", title: node.title, children});
    }
    return out;
}

/** 受限视图读取剧情变更时裁剪 `causedBy`：仅保留指向当前受限视图可见变更的端点 id（model.md 输出 39）。 */
export function projectViewedChange(change: StoryChange, isVisible: (id: string) => boolean): StoryChange {
    if (change.causedBy === undefined || change.causedBy.length === 0) return change;
    const filtered = change.causedBy.filter((cause) => isVisible(cause.change));
    if (filtered.length === change.causedBy.length) return change;
    return {...change, causedBy: filtered};
}

/** 被拒的读取的审计：只留最近的那些。 */
export class ViewAudit {
    readonly #entries: ViewDenial[] = [];
    #seq = 0;

    record(denial: Omit<ViewDenial, "seq">): void {
        this.#entries.push({seq: ++this.#seq, ...denial});
        if (this.#entries.length > VIEW_AUDIT_KEPT) this.#entries.splice(0, this.#entries.length - VIEW_AUDIT_KEPT);
    }

    get entries(): readonly ViewDenial[] {
        return this.#entries;
    }
}
