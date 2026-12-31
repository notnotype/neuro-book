/**
 * 一份只读视图上变更与讲述的索引（目标检查、写作指示检查、简报与伏笔共用）：按章分组、按条目分组、讲述主序的一拍的章。
 * 输入一变就是新的视图对象，索引随它释放（缓存见 `view-cache.ts`）。
 */

import {isLost} from "@notnotype/nb-canon/schema";
import type {CanonReadView, EventKey, Finding, Mode, Point, PositionFailure, ReadPosition, StoryChange, Telling, TellingItem} from "@notnotype/nb-canon/schema";

import {MARK_IDS} from "../shared/declarations";
import {perViewCache} from "./view-cache";

export interface ChangeIndex {
    /** 在这一章有正文或细纲讲述（不含读取位置讲述）的生效变更，按章；不含分叉。 */
    readonly byChapter: ReadonlyMap<string, readonly StoryChange[]>;
    /** 在这一章有任意讲述（含读取位置讲述）的生效变更，按章；不含分叉。 */
    readonly byTold: ReadonlyMap<string, readonly StoryChange[]>;
    /** 补丁改了这个条目的 `goal` 命名空间的生效变更。 */
    readonly goalTouches: ReadonlyMap<string, readonly StoryChange[]>;
    /** 涉及这个条目的生效变更（`involves` 或补丁地址里有它）。 */
    readonly involving: ReadonlyMap<string, readonly StoryChange[]>;
}

export const isPositionFailure = (value: unknown): value is PositionFailure => value === "chapter-not-found" || value === "position-invalid";

/** 读取位置换算成先后键；换不出时为 null。 */
export function positionKeyOf(view: CanonReadView, position: ReadPosition): EventKey | null {
    const key = view.positionKey(position);
    return isPositionFailure(key) ? null : key;
}

/** 这一条变更是这个模式的成员吗（canon.model 输出 40）：实际模式定了且已记账；按计划模式定了即可；设想、待定、撤销与落选不算。 */
export function isModeMember(change: StoryChange, mode: Mode): boolean {
    if (change.status !== "active" || change.certainty === "idea") return false;
    return mode === "planned" || change.booked === true;
}

/** 正文或细纲讲述（不含读取位置的讲述，canon.model 输出 43）。 */
export function isStoryTelling(telling: Telling): boolean {
    return telling.edge === undefined && (telling.source === "chapter" || telling.source === "outline");
}

/** 写到过、后来那一句从正文里没了，退回了细纲：句子回来就又标上（docs/specs/writing/record.md 输出 5）。 */
export function isRetired(telling: Telling): boolean {
    return telling.source === "outline" && (telling.marks ?? []).some((mark) => mark.kind === MARK_IDS.matched && mark.off !== undefined);
}

/** 写到了，挂着的设定变化有的还没生效：对上正文时世界不收（docs/specs/writing/record.md 输出 3）。 */
export function isStuckTelling(telling: Pick<Telling, "source"> & {readonly marks?: Telling["marks"]}): boolean {
    return telling.source === "chapter" && (telling.marks ?? []).some((mark) => mark.kind === MARK_IDS.matched && (mark.held === true || mark.dropped !== undefined));
}

/** 程序对上正文的讲述（`nbook.plot.matched`）。 */
export function isMatched(telling: Telling): boolean {
    return (telling.marks ?? []).some((mark) => mark.kind === MARK_IDS.matched);
}

/**
 * 这条讲述算不算写进了正文。程序对上的那些，原句一时找不到也照旧算：作者正改着那句、剪切了还没粘贴；停下来以后由跟随正文的那一步
 * （`core/record/compose.ts` 的 `composeFollow`）换成新的原句或退回细纲，界面不来回闪。别的只看此刻找不找得到。
 */
export function isWrittenTelling({telling, located}: Pick<TellingItem, "telling" | "located">): boolean {
    if (telling.source !== "chapter") return false;
    return located.kind === "found" || (located.kind === "lost" && located.reason !== "chapter-missing" && isMatched(telling));
}

/** 诊断发现的位置：有先后键的拍给 `{kind: "placement", placement: at}`，没有先后的不给。 */
export function findingAtOf(view: CanonReadView, changeId: string | undefined): Finding["at"] | undefined {
    if (changeId === undefined) return undefined;
    const stored = view.object({kind: "change", id: changeId}) as StoryChange | undefined;
    return stored?.at === undefined ? undefined : {kind: "placement", placement: stored.at};
}

const allTellingsCache = perViewCache<readonly TellingItem[]>();
/** 这张视图上的全部讲述（含未落到正文的细纲、失联与读取位置讲述）。 */
export function allTellings(view: CanonReadView): readonly TellingItem[] {
    return allTellingsCache(view, "", () => view.tellings());
}

const effectiveCache = perViewCache<readonly TellingItem[]>();
/** 这张视图上全部生效的讲述（整本书扫一遍要十几毫秒，每个读取位置都用它）。 */
export function effectiveTellings(view: CanonReadView): readonly TellingItem[] {
    return effectiveCache(view, "", () => view.tellings({effective: true}));
}

const byChapterCache = perViewCache<ReadonlyMap<string, readonly TellingItem[]>>();
/** 生效的讲述按发生点所在的章。 */
export function effectiveTellingsByChapter(view: CanonReadView): ReadonlyMap<string, readonly TellingItem[]> {
    return byChapterCache(view, "", () => {
        const found = new Map<string, TellingItem[]>();
        for (const item of effectiveTellings(view)) {
            if (item.located.kind !== "found") continue;
            const chapter = item.located.occurrence.chapter;
            const list = found.get(chapter);
            if (list === undefined) found.set(chapter, [item]);
            else list.push(item);
        }
        return found;
    });
}

const beatChapterCache = perViewCache<ReadonlyMap<string, string>>();
/**
 * 一拍的章（canon.author-ui 术语）：这条线视图里，在讲述主序（含并入的读取位置讲述）上第一次讲到的那一章。
 * 主序上没讲过的拍不在表里。
 */
export function beatChapters(view: CanonReadView): ReadonlyMap<string, string> {
    return beatChapterCache(view, "", () => {
        const order = new Map(view.chapters.map((id, index) => [id, index] as const));
        const best = new Map<string, {chapter: string; index: number; order: number}>();
        for (const item of allTellings(view)) {
            if (item.owner.kind !== "change" || item.telling.chapter === undefined) continue;
            if (item.class !== "main" && item.class !== "merged") continue;
            const index = order.get(item.telling.chapter);
            if (index === undefined) continue;
            const tellingOrder = item.telling.order ?? Number.MAX_SAFE_INTEGER;
            const current = best.get(item.owner.id);
            if (current === undefined || index < current.index || (index === current.index && tellingOrder < current.order)) {
                best.set(item.owner.id, {chapter: item.telling.chapter, index, order: tellingOrder});
            }
        }
        return new Map([...best].map(([id, item]) => [id, item.chapter]));
    });
}

const chapterEndKeysCache = perViewCache<readonly {readonly chapter: string; readonly start: EventKey; readonly end: EventKey}[]>();
function chapterBounds(view: CanonReadView) {
    return chapterEndKeysCache(view, "", () => view.chapters.flatMap((chapter) => {
        const start = positionKeyOf(view, {kind: "chapter", chapter, edge: "start"});
        const end = positionKeyOf(view, {kind: "chapter", chapter, edge: "end"});
        return start === null || end === null ? [] : [{chapter, start, end}];
    }));
}

/** 先后上的某个键落进哪一章（暗线拍、出场点用）：找第一个章末不早于它的章；早于第一章开头时为 null。 */
export function chapterOfKey(view: CanonReadView, key: EventKey): string | null {
    const bounds = chapterBounds(view);
    if (bounds.length === 0) return null;
    if (view.compareKeys(key, bounds[0]!.start) < 0) return null;
    for (const bound of bounds) {
        if (view.compareKeys(key, bound.end) <= 0) return bound.chapter;
    }
    return bounds.at(-1)!.chapter;
}

/** 一拍所属的章（goals.md 输出 6）：主序上有讲到取一拍的章，暗线拍取先后落进的章。 */
export function chapterOfBeat(view: CanonReadView, change: StoryChange, mode: Mode): string | null {
    const main = beatChapters(view).get(change.id);
    if (main !== undefined) return main;
    const key = view.eventKey(change.id, mode);
    return key === null ? null : chapterOfKey(view, key);
}

/** 先后上的点落进哪一章（条目出场点用）：初值或早于第一章开头为 null。 */
export function chapterOfPoint(view: CanonReadView, point: Point | undefined): string | null {
    if (point === undefined || point.kind === "initial") return null;
    const main = beatChapters(view).get(point.change);
    if (main !== undefined) return main;
    const resolved = view.pointKey(point);
    return isLost(resolved) ? null : chapterOfKey(view, resolved);
}

/** 读取位置所在的章：初值为 null，章位置取那一章，拍前拍后取那一拍的章或落进的章。 */
export function chapterOfPosition(view: CanonReadView, position: ReadPosition, mode: Mode): string | null {
    if (position.kind === "initial") return null;
    if (position.kind === "chapter") return position.chapter;
    const main = beatChapters(view).get(position.change);
    if (main !== undefined) return main;
    const key = positionKeyOf(view, position);
    return key === null ? null : chapterOfKey(view, key);
}

const indexes = perViewCache<ChangeIndex>();

export function changeIndex(view: CanonReadView): ChangeIndex {
    return indexes(view, "", () => {
        const byChapter = new Map<string, StoryChange[]>();
        const byTold = new Map<string, StoryChange[]>();
        const goalTouches = new Map<string, StoryChange[]>();
        const involving = new Map<string, StoryChange[]>();
        const add = (map: Map<string, StoryChange[]>, key: string, change: StoryChange) => {
            const list = map.get(key);
            if (list === undefined) map.set(key, [change]);
            else if (list.at(-1) !== change) list.push(change);
        };
        for (const change of view.changes({discarded: false})) {
            if (change.status !== "active" || change.nature === "fork") continue;
            for (const telling of change.told) {
                if (telling.chapter === undefined) continue;
                add(byTold, telling.chapter, change);
                if (isStoryTelling(telling)) add(byChapter, telling.chapter, change);
            }
            for (const id of change.involves) add(involving, id, change);
            for (const patch of change.patches) {
                add(involving, patch.at.entry, change);
                if (patch.at.path.startsWith("goal.")) add(goalTouches, patch.at.entry, change);
            }
        }
        return {byChapter, byTold, goalTouches, involving};
    });
}
