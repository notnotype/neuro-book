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

/** 一组走到此刻各样东西最后一次写明的值：没写的拍沿用前面的，不当成换了。 */
interface Known {
    place: BeatPlace | null;
    perspective: string | null;
    time: OutlineTime | null;
    present: readonly string[];
}

function changed(known: Known, item: OutlineItem): boolean {
    const place = explicitBeatPlaceOf(item.change);
    const present = presentKeys(item.change);
    return (known.place !== null && place !== null && !sameJson(known.place, place))
        || (known.perspective !== null && item.first.perspectiveId !== null && known.perspective !== item.first.perspectiveId)
        || (known.time !== null && item.time !== null && known.time !== item.time)
        || (known.present.length > 0 && present.length > 0 && !present.some((who) => known.present.includes(who)));
}

function learn(known: Known, item: OutlineItem): Known {
    const present = presentKeys(item.change);
    return {
        place: explicitBeatPlaceOf(item.change) ?? known.place,
        perspective: item.first.perspectiveId ?? known.perspective,
        time: item.time ?? known.time,
        present: present.length > 0 ? present : known.present,
    };
}

const NOTHING: Known = {place: null, perspective: null, time: null, present: []};

/** 一章的几组，按讲述次序；空章是空的。 */
export function outlineGroups(view: CanonReadView, chapter: string): readonly ItemGroup[] {
    const groups: {readonly scene: string | null; readonly items: OutlineItem[]}[] = [];
    let known = NOTHING;
    for (const item of outlineItems(view, chapter)) {
        const group = groups.at(-1);
        const before = group?.items.at(-1);
        const scene = item.first.sceneId;
        const breaks = group === undefined || before === undefined || item.first.explicitBreak || (group.scene === null && scene === null
            ? changed(known, item) || certainlyDaysApart(view, before.change, item.change)
            : defaultSceneBreakBetween(before.first.sceneId, before.first.perspectiveId, scene, item.first.perspectiveId));
        if (breaks) {
            groups.push({scene, items: [item]});
            known = learn(NOTHING, item);
        } else {
            group.items.push(item);
            known = learn(known, item);
        }
    }
    return groups;
}
