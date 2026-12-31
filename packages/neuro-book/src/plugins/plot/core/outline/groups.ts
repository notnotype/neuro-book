/**
 * 细纲的分场（docs/specs/plot/outline.md 输出 2、3）：一章讲到的拍按讲述次序排开，切成几组。只读视图，不写任何标注：
 * 归了场的照作者的“一场戏”，没归场的只在数据写明换了时断开。
 */

import {sameJson} from "@notnotype/nb-canon/schema";
import type {CanonReadView, EventKey, StoryChange, TellingItem} from "@notnotype/nb-canon/schema";

import {allTellings} from "../change-index";
import {certainlyDaysApart, chapterTellingsView, compareChapterTellings, defaultSceneBreakBetween, explicitBeatPlaceOf} from "../beats/read";
import type {ChapterTellingView} from "../beats/read";
import type {BeatPlace} from "../beats/types";
import {perViewCache} from "../view-cache";

/** 这一拍讲到时故事走到哪：顺着讲、补叙、预叙。没有先后的拍与设想分不出，为 null。 */
export type OutlineTime = "main" | "flashback" | "foreshadow";

/** 一章里的一拍：同一拍讲几次只算一条，排在第一次讲到的地方。 */
export interface OutlineItem {
    readonly change: StoryChange;
    readonly first: ChapterTellingView;
    /** 在这一章的全部讲述，第一项就是 `first` 的那条。 */
    readonly tellings: readonly TellingItem[];
    readonly time: OutlineTime | null;
}

export interface ItemGroup {
    /** 作者定的一场戏；临时归在一起的为 null。 */
    readonly scene: string | null;
    readonly items: readonly OutlineItem[];
    /** 挂在这一组里讲、自己看不出场面的拍。 */
    readonly asides: ReadonlySet<string>;
}

function outlineItems(view: CanonReadView, chapter: string): OutlineItem[] {
    const located = new Map(allTellings(view).map((item) => [item.telling.id, item]));
    const byBeat = new Map<string, {readonly first: ChapterTellingView; readonly tellings: TellingItem[]}>();
    for (const told of chapterTellingsView(view, chapter)) {
        const item = located.get(told.telling.id);
        if (item === undefined) continue;
        const known = byBeat.get(told.changeId);
        if (known === undefined) byBeat.set(told.changeId, {first: told, tellings: [item]});
        else known.tellings.push(item);
    }
    return [...byBeat].map(([id, {first, tellings}]): OutlineItem => {
        const time = tellings[0]!.class;
        return {
            change: view.object({kind: "change", id}) as StoryChange,
            first,
            tellings,
            time: time === "foreshadow" ? (tellsAhead(view, id) ? time : "main") : time === "main" || time === "flashback" ? time : null,
        };
    });
}

const firstTellings = perViewCache<readonly {readonly beat: string; readonly key: EventKey}[]>();
/** 排了先后的拍，按第一次讲到的次序。 */
function beatsAsTold(view: CanonReadView): readonly {readonly beat: string; readonly key: EventKey}[] {
    return firstTellings(view, "", () => {
        const chapters = new Map(view.chapters.map((id, at) => [id, at]));
        const told = allTellings(view).flatMap((item) => (item.owner.kind === "change" && (item.class === "main" || item.class === "flashback" || item.class === "foreshadow") ? [{beat: item.owner.id, telling: item.telling, at: chapters.get(item.telling.chapter ?? "") ?? -1}] : []));
        told.sort((a, b) => a.at - b.at || compareChapterTellings(a, b));
        return [...new Set(told.map((item) => item.beat))].flatMap((beat) => {
            const key = view.eventKey(beat, "planned");
            return key === null ? [] : [{beat, key}];
        });
    });
}

/**
 * 真的讲早了：后面还有第一次才讲到、却发生在它之前的拍。内核按每一次讲述判，前面一拍后来又提一次，也会把夹在中间、本来顺着讲的拍
 * 挤成预叙；细纲一拍只算一次，不能跟着断开。
 */
function tellsAhead(view: CanonReadView, beat: string): boolean {
    const told = beatsAsTold(view);
    const at = told.findIndex((item) => item.beat === beat);
    return at >= 0 && told.slice(at + 1).some((later) => view.compareKeys(later.key, told[at]!.key) < 0);
}

/** 在场的人，没建条目的按作者写的称呼认；马甲存成本体加 `as`，同一个人换了马甲仍是同一个人。 */
const presentKeys = (change: StoryChange): readonly string[] =>
    (change.cast ?? []).flatMap((member) => (member.role !== "present" ? [] : member.who !== undefined ? [member.who] : member.label !== undefined ? [`label:${member.label}`] : []));

/**
 * 没有人在场、也没写地点的拍：多半是伏笔、氛围这类挂在别处讲的，看不出换了一场。它不断开，也不参与判断后面断不断；归了场的照作者的场。
 */
const isAside = (item: OutlineItem): boolean => item.first.sceneId === null && presentKeys(item.change).length === 0 && explicitBeatPlaceOf(item.change) === null;

/** 一组走到此刻各样东西最后一次写明的值：没写的拍沿用前面的，不当成换了。 */
interface Known {
    readonly place: BeatPlace | null;
    readonly perspective: string | null;
    readonly present: readonly string[];
    /** 这一组讲的是正叙还是补叙、预叙：第一条分得出的拍定，后面夹进来的不改。 */
    readonly time: OutlineTime | null;
    /** 这一组里出现过的全部在场的人。 */
    readonly people: ReadonlySet<string>;
}

function changed(known: Known, item: OutlineItem): boolean {
    const place = explicitBeatPlaceOf(item.change);
    const present = presentKeys(item.change);
    return (known.place !== null && place !== null && !sameJson(known.place, place))
        || (known.perspective !== null && item.first.perspectiveId !== null && known.perspective !== item.first.perspectiveId)
        || (known.present.length > 0 && present.length > 0 && !present.some((who) => known.present.includes(who)));
}

function learn(known: Known, item: OutlineItem): Known {
    const present = presentKeys(item.change);
    return {
        place: explicitBeatPlaceOf(item.change) ?? known.place,
        perspective: item.first.perspectiveId ?? known.perspective,
        present: present.length > 0 ? present : known.present,
        time: known.time ?? item.time,
        people: new Set([...known.people, ...present]),
    };
}

const NOTHING: Known = {place: null, perspective: null, present: [], time: null, people: new Set()};

/**
 * 正叙与补叙、预叙交界，而且来了组里没有的人。同一晚同样的人，只因先后推出补叙，读起来仍是一场，只在那一拍上标明
 * （`OutlineItem.time`）。
 */
const crossesTime = (known: Known, item: OutlineItem): boolean => known.time !== null && item.time !== null && known.time !== item.time && presentKeys(item.change).some((who) => !known.people.has(who));

/** 正在往里放拍的一组。 */
interface OpenGroup {
    readonly items: OutlineItem[];
    readonly asides: Set<string>;
    /** 组里最后一条看得出场面的拍；还只有挂着讲的拍时为 null，后面来的那一条不断开，由它定这一组是哪一场。 */
    last: OutlineItem | null;
    known: Known;
    /** 因为来了新人物而单独成组的补叙、预叙：讲完回到正叙时断开，哪怕在场的人都见过。 */
    readonly apart: boolean;
}

function staysIn(view: CanonReadView, group: OpenGroup, item: OutlineItem): boolean {
    if (item.first.explicitBreak) return false;
    if (group.last === null || isAside(item)) return true;
    const {first} = group.last;
    if (first.sceneId === null && item.first.sceneId === null) return !(group.apart && item.time === "main") && !crossesTime(group.known, item) && !changed(group.known, item) && !certainlyDaysApart(view, group.last.change, item.change);
    return !defaultSceneBreakBetween(first.sceneId, first.perspectiveId, item.first.sceneId, item.first.perspectiveId);
}

/** 一章的几组，按讲述次序；空章是空的。 */
export function outlineGroups(view: CanonReadView, chapter: string): readonly ItemGroup[] {
    const groups: OpenGroup[] = [];
    for (const item of outlineItems(view, chapter)) {
        let group = groups.at(-1);
        if (group === undefined || !staysIn(view, group, item)) {
            const apart = group !== undefined && item.time !== "main" && !isAside(item) && crossesTime(group.known, item);
            group = {items: [], asides: new Set(), last: null, known: NOTHING, apart};
            groups.push(group);
        }
        group.items.push(item);
        if (isAside(item)) {
            group.asides.add(item.change.id);
        } else {
            group.last = item;
            group.known = learn(group.known, item);
        }
    }
    return groups.map(({items, asides, last}) => ({scene: last?.first.sceneId ?? null, items, asides}));
}
