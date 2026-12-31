/**
 * 拍、一场戏、视角与标签的纯读取推导（docs/specs/plot/beats.md 输出 1、10、11、12、18、21）。
 *
 * 浏览器与后端共用，只依赖 `@notnotype/nb-canon/schema` 与 `../change-index`，不依赖 Node、DOM 或 `@notnotype/nb-canon` 主入口。
 */

import {changeLine, compareIds, resolveRecord, sameJson, timeGroups} from "@notnotype/nb-canon/schema";
import type {CanonReadView, PluginRecord, StoryChange, Telling} from "@notnotype/nb-canon/schema";
import type {Calendar} from "@notnotype/nb-time";

import {MARK_IDS, PALETTE_COLORS, RECORD_IDS} from "../../shared/declarations";
import type {PaletteColor} from "../../shared/declarations";
import {effectiveTellings, isStoryTelling} from "../change-index";
import {beatSceneIdOf, discardedBeatIds, tellingPerspectiveIdOf} from "./checks";
import {asPaletteColor} from "./types";
import type {BeatGap, BeatPlace, BeatSceneData, BeatStatement, LabelData, PerspectiveData} from "./types";

/** 拍在界面上的样子（术语表）。 */
export type BeatLookKind = "idea" | "written" | "unwritten" | "untold";

export interface BeatLook {
    readonly look: BeatLookKind;
    /** `status === "held"`：另带待定记号。 */
    readonly held: boolean;
    /** 正文与细纲讲述的条数（不含读取位置的讲述）。 */
    readonly toldCount: number;
}

/** 一拍的地点（输出 11）。 */
export interface DerivedBeatPlace {
    readonly place: BeatPlace | null;
    /** 为真表示拍自己没写地点、跟着所属一场戏的地点。 */
    readonly inherited: boolean;
    /** 所属未删除一场戏的 id（无归场或场已删除时为 null）。 */
    readonly sceneId: string | null;
}

/** 沿 `mergedInto` 解析后的视角。 */
export interface ResolvedPerspective {
    readonly id: string;
    readonly data: PerspectiveData;
    /** 识别出来的调色板格名；不认识的格名归 null（按中性色画）。 */
    readonly paletteColor: PaletteColor | null;
}

/** 沿 `mergedInto` 解析后的标签。 */
export interface ResolvedLabel {
    readonly id: string;
    readonly data: LabelData;
    readonly paletteColor: PaletteColor | null;
}

/** 一场戏在先后上的跨度信息（用于跨度判定、整串计算与界面绘制）。 */
export interface SceneSpan {
    readonly sceneId: string;
    readonly title: string;
    readonly place?: BeatPlace;
    readonly line: string;
    readonly members: readonly StoryChange[];
    readonly ordered: readonly StoryChange[];
    readonly minAt: string;
    readonly maxAt: string;
    readonly firstBeatId: string;
    readonly lastBeatId: string;
}

/** 章节编排里一条讲述推导出的分场与视角结果（输出 12）。 */
export interface ChapterTellingView {
    readonly changeId: string;
    readonly telling: Telling;
    readonly sceneId: string | null;
    readonly perspectiveId: string | null;
    readonly perspective: ResolvedPerspective | null;
    /** 缺省是否断开（章首恒为 false）。 */
    readonly defaultBreak: boolean;
    /** 是否存了显式 `{before: true}` 标注。 */
    readonly explicitBreak: boolean;
    /** 实际是否断开（章首恒为 false；缺省断开处恒为 true；缺省不断开处取决于显式标注）。 */
    readonly effectiveBreak: boolean;
}

/** 合成一场的提示链（输出 10）。 */
export interface JoinSceneHint {
    readonly line: string;
    readonly beats: readonly string[];
}

/** 按先后再按 id 比较两拍（有先后的排在前面）。 */
export function compareBeats(left: StoryChange, right: StoryChange): number {
    if (left.at !== undefined && right.at !== undefined) {
        if (left.at !== right.at) return left.at < right.at ? -1 : 1;
    } else if (left.at !== undefined) {
        return -1;
    } else if (right.at !== undefined) {
        return 1;
    }
    return compareIds(left.id, right.id);
}

/** 一个种类的全部记录（含墓碑）映射成 id -> PluginRecord。 */
export function recordMapOf(view: CanonReadView, kind: string): Map<string, PluginRecord> {
    return new Map(view.records(kind, true).map((record) => [record.id, record] as const));
}

/** 一拍上显式写的地点标注（`nbook.plot.where`）；没写时为 null。 */
export function explicitBeatPlaceOf(beat: StoryChange): BeatPlace | null {
    const mark = (beat.marks ?? []).find((item) => item.kind === MARK_IDS.where);
    if (mark === undefined) return null;
    if (typeof mark.entry === "string") return {entry: mark.entry};
    if (typeof mark.label === "string") return {label: mark.label};
    return null;
}

/** 一拍上原始写的标签 id 列表（`nbook.plot.labels`）。 */
export function rawBeatLabelIdsOf(beat: StoryChange): readonly string[] {
    const mark = (beat.marks ?? []).find((item) => item.kind === MARK_IDS.labels && Array.isArray(item.labels));
    if (mark === undefined) return [];
    return (mark.labels as unknown[]).filter((item): item is string => typeof item === "string");
}

/** 一条讲述上是否存了显式分场 `{before: true}`。 */
export function explicitSceneBreakOf(telling: Telling): boolean {
    return (telling.marks ?? []).some((mark) => mark.kind === MARK_IDS.sceneBreak && mark.before === true);
}

/** 视图里所有生效定位的正文讲述所属的拍 id 集合。 */
export function writtenBeatIdSet(view: CanonReadView): Set<string> {
    const written = new Set<string>();
    for (const item of effectiveTellings(view)) {
        if (item.owner.kind === "change" && item.telling.source === "chapter" && item.located.kind === "found") {
            written.add(item.owner.id);
        }
    }
    return written;
}

/** 推导一拍在界面上的样子、待定标记与讲 N 次（术语表）。 */
export function beatLook(view: CanonReadView, beat: StoryChange, writtenIds: ReadonlySet<string> = writtenBeatIdSet(view)): BeatLook {
    const storyTellings = beat.told.filter(isStoryTelling);
    const held = beat.status === "held";
    if (beat.certainty === "idea") {
        return {look: "idea", held, toldCount: storyTellings.length};
    }
    if (writtenIds.has(beat.id)) {
        return {look: "written", held, toldCount: storyTellings.length};
    }
    if (storyTellings.length > 0) {
        return {look: "unwritten", held, toldCount: storyTellings.length};
    }
    return {look: "untold", held, toldCount: 0};
}

/** 读取未删除的一场戏记录；已删或不存在返回 null。 */
export function liveSceneOf(view: CanonReadView, sceneId: string | null): {readonly id: string; readonly data: BeatSceneData} | null {
    if (sceneId === null) return null;
    const map = recordMapOf(view, RECORD_IDS.beatScene);
    const resolved = resolveRecord(map, sceneId);
    if (resolved.state === "deleted") return null;
    return {id: resolved.record.id, data: resolved.record.data as BeatSceneData};
}

/** 推导一拍的地点：显式 `where` 优先，否则继承所属未删除一场戏的 `place`（输出 11）。 */
export function beatPlace(view: CanonReadView, beat: StoryChange): DerivedBeatPlace {
    const scene = liveSceneOf(view, beatSceneIdOf(beat));
    const explicit = explicitBeatPlaceOf(beat);
    if (explicit !== null) {
        return {place: explicit, inherited: false, sceneId: scene?.id ?? null};
    }
    if (scene?.data.place !== undefined) {
        return {place: scene.data.place, inherited: true, sceneId: scene.id};
    }
    return {place: null, inherited: false, sceneId: scene?.id ?? null};
}

/** 沿 `mergedInto` 解析一个视角记录；指向已删除或不存在时返回 null（输出 18）。 */
export function resolvePerspective(view: CanonReadView, id: string | null, map?: ReadonlyMap<string, PluginRecord>): ResolvedPerspective | null {
    if (id === null) return null;
    const records = map ?? recordMapOf(view, RECORD_IDS.perspective);
    const resolved = resolveRecord(records, id);
    if (resolved.state === "deleted") return null;
    const data = resolved.record.data as PerspectiveData;
    return {id: resolved.record.id, data, paletteColor: asPaletteColor(data.color, PALETTE_COLORS)};
}

/** 列出全部未删除的视角，按 `order` 再按 id 排序（输入表）。 */
export function listPerspectives(view: CanonReadView): ResolvedPerspective[] {
    return view.records(RECORD_IDS.perspective, false)
        .map((record) => {
            const data = record.data as PerspectiveData;
            return {id: record.id, data, paletteColor: asPaletteColor(data.color, PALETTE_COLORS)};
        })
        .sort((left, right) => left.data.order - right.data.order || compareIds(left.id, right.id));
}

/** 沿 `mergedInto` 解析一个标签记录；指向已删除或不存在时返回 null（输出 21）。 */
export function resolveLabel(view: CanonReadView, id: string, map?: ReadonlyMap<string, PluginRecord>): ResolvedLabel | null {
    const records = map ?? recordMapOf(view, RECORD_IDS.label);
    const resolved = resolveRecord(records, id);
    if (resolved.state === "deleted") return null;
    const data = resolved.record.data as LabelData;
    return {id: resolved.record.id, data, paletteColor: asPaletteColor(data.color, PALETTE_COLORS)};
}

/** 列出全部未删除的标签（按 id 排序）。 */
export function listLabels(view: CanonReadView): ResolvedLabel[] {
    return view.records(RECORD_IDS.label, false).map((record) => {
        const data = record.data as LabelData;
        return {id: record.id, data, paletteColor: asPaletteColor(data.color, PALETTE_COLORS)};
    });
}

/** 读取一拍解析后的标签列表：沿 `mergedInto` 解析，去掉已删与重复（留先出现的；输出 21）。 */
export function beatLabels(view: CanonReadView, beat: StoryChange): ResolvedLabel[] {
    const raw = rawBeatLabelIdsOf(beat);
    if (raw.length === 0) return [];
    const map = recordMapOf(view, RECORD_IDS.label);
    const seen = new Set<string>();
    const out: ResolvedLabel[] = [];
    for (const id of raw) {
        const resolved = resolveLabel(view, id, map);
        if (resolved === null || seen.has(resolved.id)) continue;
        seen.add(resolved.id);
        out.push(resolved);
    }
    return out;
}

/** 拍的标签圆点颜色：第一个没隐藏的解析后标签的调色板格名；没有或不认识时返回 null（中性色；输出 21）。 */
export function beatCardColor(view: CanonReadView, beat: StoryChange): PaletteColor | null {
    const visible = beatLabels(view, beat).find((label) => !label.data.hidden);
    return visible?.paletteColor ?? null;
}

/** 比较同章两条讲述的章内次序。 */
export function compareChapterTellings(left: {readonly telling: Telling}, right: {readonly telling: Telling}): number {
    const lo = left.telling.order ?? Number.MAX_SAFE_INTEGER;
    const ro = right.telling.order ?? Number.MAX_SAFE_INTEGER;
    if (lo !== ro) return lo - ro;
    return compareIds(left.telling.id, right.telling.id);
}

/** 两条相邻故事讲述之间缺省是否断开（输出 12）：同归未删除一场戏且解析后视角相同时不断开，否则断开。 */
export function defaultSceneBreakBetween(
    prevSceneId: string | null,
    prevPerspectiveId: string | null,
    nextSceneId: string | null,
    nextPerspectiveId: string | null,
): boolean {
    if (prevSceneId === null || nextSceneId === null) return true;
    return !(prevSceneId === nextSceneId && prevPerspectiveId === nextPerspectiveId);
}

/**
 * 推导某一章在当前线视图里的全部故事讲述及其视角与分场状态（输出 12）。
 * 跳过已撤销、落选备选上的拍、分叉与读取位置讲述；章首第一条讲述恒不断开。
 *
 * 一章讲到哪些拍、按什么次序，以这里为准：“本章剧情”（`web/beats/chapter-items.ts`）与细纲（`core/outline`）列的必须是同一批、同一个次序
 * （`web/beats/outline-items.test.ts` 守着）。
 */
export function chapterTellingsView(view: CanonReadView, chapter: string): ChapterTellingView[] {
    const discarded = discardedBeatIds(view);
    const perspectives = recordMapOf(view, RECORD_IDS.perspective);
    const scenes = recordMapOf(view, RECORD_IDS.beatScene);
    const liveScene = (sceneId: string | null): string | null => {
        if (sceneId === null) return null;
        const resolved = resolveRecord(scenes, sceneId);
        return resolved.state !== "deleted" ? resolved.record.id : null;
    };

    const raw: {change: StoryChange; telling: Telling}[] = [];
    for (const beat of view.changes({inView: view.line, discarded: false})) {
        // 分叉可以有讲述，但它是线的岔口，不是一拍，两个界面都不列。
        if (beat.status === "undone" || beat.nature === "fork" || discarded.has(beat.id)) continue;
        for (const telling of beat.told) {
            if (!isStoryTelling(telling) || telling.chapter !== chapter) continue;
            raw.push({change: beat, telling});
        }
    }
    raw.sort(compareChapterTellings);

    const out: ChapterTellingView[] = [];
    for (let index = 0; index < raw.length; index += 1) {
        const {change, telling} = raw[index]!;
        const sceneId = liveScene(beatSceneIdOf(change));
        const perspective = resolvePerspective(view, tellingPerspectiveIdOf(telling), perspectives);
        const perspectiveId = perspective?.id ?? null;
        const explicitBreak = index > 0 && explicitSceneBreakOf(telling);
        const prev = out[index - 1];
        const defaultBreak = prev === undefined ? false : defaultSceneBreakBetween(prev.sceneId, prev.perspectiveId, sceneId, perspectiveId);
        const effectiveBreak = index === 0 ? false : defaultBreak || explicitBreak;
        out.push({changeId: change.id, telling, sceneId, perspectiveId, perspective, defaultBreak, explicitBreak, effectiveBreak});
    }
    return out;
}

/** 收集所看线上所有未删除且有先后成员的一场戏跨度（按先后起止排序）。 */
export function sceneSpansOnLine(view: CanonReadView, line: string = view.line): SceneSpan[] {
    const discarded = discardedBeatIds(view);
    const scenes = view.records(RECORD_IDS.beatScene, false);
    if (scenes.length === 0) return [];
    const liveIds = new Set(scenes.map((record) => record.id));
    const beats = view.changes({inView: line, discarded: false}).filter((beat) => beat.status !== "undone" && !discarded.has(beat.id));
    const byScene = new Map<string, StoryChange[]>();
    for (const beat of beats) {
        const sceneId = beatSceneIdOf(beat);
        if (sceneId === null || !liveIds.has(sceneId)) continue;
        const list = byScene.get(sceneId);
        if (list === undefined) byScene.set(sceneId, [beat]);
        else list.push(beat);
    }
    const spans: SceneSpan[] = [];
    for (const record of scenes) {
        const members = (byScene.get(record.id) ?? []).sort(compareBeats);
        const ordered = members.filter((beat) => beat.at !== undefined);
        if (ordered.length === 0) continue;
        const data = record.data as BeatSceneData;
        spans.push({
            sceneId: record.id,
            title: data.title,
            ...(data.place === undefined ? {} : {place: data.place}),
            line: changeLine(members[0]!),
            members,
            ordered,
            minAt: ordered[0]!.at!,
            maxAt: ordered.at(-1)!.at!,
            firstBeatId: ordered[0]!.id,
            lastBeatId: ordered.at(-1)!.id,
        });
    }
    return spans.sort((left, right) => (left.minAt < right.minAt ? -1 : left.minAt > right.minAt ? 1 : compareIds(left.sceneId, right.sceneId)));
}

/**
 * 整串计算（术语表）：一个先后键 `key` 落在某些一场戏跨度（闭区间 `[minAt, maxAt]`，可排除自身所属场）里时，
 * 沿 `direction` 反复跨过交叠的一场戏，返回整串末端的锚点拍与最先挡到的那一场；没落在任何一场跨度里时返回 null。
 */
export function findOuterChain(
    spans: readonly SceneSpan[],
    key: string,
    direction: "after" | "before",
    excludeSceneIds: ReadonlySet<string> = new Set(),
): {readonly firstScene: SceneSpan; readonly boundaryScene: SceneSpan; readonly anchorBeatId: string; readonly boundaryKey: string} | null {
    const candidates = spans.filter((span) => !excludeSceneIds.has(span.sceneId));
    const covering = candidates.filter((span) => span.minAt <= key && key <= span.maxAt);
    if (covering.length === 0) return null;
    const firstScene = covering[0]!;
    let current = direction === "after"
        ? covering.reduce((best, span) => (span.maxAt > best.maxAt ? span : best))
        : covering.reduce((best, span) => (span.minAt < best.minAt ? span : best));
    const visited = new Set<string>(covering.map((span) => span.sceneId));
    while (true) {
        const next = candidates.filter((span) => !visited.has(span.sceneId) && (
            direction === "after"
                ? span.minAt <= current.maxAt && span.maxAt > current.maxAt
                : span.maxAt >= current.minAt && span.minAt < current.minAt
        ));
        if (next.length === 0) break;
        for (const span of next) visited.add(span.sceneId);
        current = direction === "after"
            ? next.reduce((best, span) => (span.maxAt > best.maxAt ? span : best))
            : next.reduce((best, span) => (span.minAt < best.minAt ? span : best));
    }
    return {
        firstScene,
        boundaryScene: current,
        anchorBeatId: direction === "after" ? current.lastBeatId : current.firstBeatId,
        boundaryKey: direction === "after" ? current.maxAt : current.minAt,
    };
}

/** 无序拍对的规范键（供输出 10“不再提示合成”的拍对集合使用）。 */
export function beatPairKey(a: string, b: string): string {
    return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

/** 粗判天数用的历法长度：都按作品的历法，一天 48 小时的历法里 30 小时不到一天。 */
interface CalendarLengths {
    readonly hoursPerDay: number;
    readonly minutesPerHour: number;
    readonly months: readonly {readonly id: string; readonly days: number}[];
}

/** 作品的完整历法：每日小时数只在它里面，简表的几项里没有。没有它的只读视图（测试里的最小替身）按公历的一天算。 */
function calendarOf(view: CanonReadView): Partial<Calendar> {
    const answer = view.time({kind: "calendar"}, "planned") as Partial<Calendar> & {readonly calendar?: Calendar};
    return answer.calendar ?? answer;
}

function calendarLengthsOf(view: CanonReadView): CalendarLengths {
    const cal = calendarOf(view);
    return {hoursPerDay: cal.hoursPerDay ?? 24, minutesPerHour: cal.minutesPerHour ?? 60, months: cal.months ?? []};
}

/** 换算一条 `Gap` 的最小天数（只对写明数值的间隔有效；词表模糊间隔返回 null）。月与年按最短的算，得出的是下限。 */
function minDaysOfGap(gap: BeatGap | undefined, lengths: CalendarLengths): number | null {
    if (gap === undefined || "word" in gap) return null;
    const min = gap.min ?? 0;
    if (min <= 0) return 0;
    switch (gap.unit) {
        case "minute": return min / (lengths.hoursPerDay * lengths.minutesPerHour);
        case "hour": return min / lengths.hoursPerDay;
        case "day": return min;
        case "month": return lengths.months.length === 0 ? null : min * Math.min(...lengths.months.map((month) => month.days));
        case "year": return lengths.months.length === 0 ? null : min * lengths.months.reduce((sum, month) => sum + month.days, 0);
        default: return null;
    }
}

/** 某拍自身时间说法里是否写明持续时间一定超过一天。 */
function lastsMoreThanOneDay(beat: StoryChange, lengths: CalendarLengths): boolean {
    for (const stmt of beat.when ?? []) {
        if (stmt.kind !== "lasts") continue;
        const days = minDaysOfGap(stmt.lasts, lengths);
        if (days !== null && days > 1) return true;
    }
    return false;
}

/** 两拍之间的直接 `after`/`before` 说法里是否写明间隔一定超过一天。 */
function explicitGapMoreThanOneDay(a: StoryChange, b: StoryChange, lengths: CalendarLengths): boolean {
    const check = (from: StoryChange, targetId: string): boolean => {
        for (const stmt of from.when ?? []) {
            if ((stmt.kind === "after" || stmt.kind === "before") && stmt.of === targetId) {
                const days = minDaysOfGap(stmt.gap, lengths);
                if (days !== null && days > 1) return true;
            }
        }
        return false;
    };
    return check(a, b.id) || check(b, a.id);
}

/** 一天有多少 tick：作品历法的最小单位可以是天、小时或分钟。 */
function ticksPerDayOf(view: CanonReadView): number {
    const cal = calendarOf(view);
    if (cal.unit === "day") return 1;
    if (cal.unit === "hour") return cal.hoursPerDay ?? 24;
    return (cal.hoursPerDay ?? 24) * (cal.minutesPerHour ?? 60);
}

/** 根据历法月份表把一个 `date` 说法转成 `[earliestDay, latestDay]`（只用于同纪元两拍写明日期时的粗判，供设想/待定拍不进时间网络时兜底）。 */
function dateDayRange(stmt: Extract<BeatStatement, {kind: "date"}>, months: readonly {readonly id: string; readonly days: number}[]): {readonly era: string; readonly lo: number; readonly hi: number} | null {
    const yearDays = months.reduce((sum, month) => sum + month.days, 0);
    if (yearDays <= 0) return null;
    const baseYear = stmt.year * yearDays;
    const era = stmt.era ?? "";
    if (stmt.month === undefined) return {era, lo: baseYear, hi: baseYear + yearDays - 1};
    let offset = 0;
    let found: {readonly id: string; readonly days: number} | undefined;
    for (const month of months) {
        if (month.id === stmt.month) {
            found = month;
            break;
        }
        offset += month.days;
    }
    if (found === undefined) return null;
    if (stmt.day === undefined) return {era, lo: baseYear + offset, hi: baseYear + offset + found.days - 1};
    const day = baseYear + offset + (stmt.day - 1);
    return {era, lo: day, hi: day};
}

/** 两拍都写明了日期说法时，它们是否一定相差一天以上。 */
function explicitDatesMoreThanOneDayApart(a: StoryChange, b: StoryChange, months: readonly {readonly id: string; readonly days: number}[]): boolean {
    const aDates = (a.when ?? []).filter((stmt): stmt is Extract<BeatStatement, {kind: "date"}> => stmt.kind === "date");
    const bDates = (b.when ?? []).filter((stmt): stmt is Extract<BeatStatement, {kind: "date"}> => stmt.kind === "date");
    if (aDates.length === 0 || bDates.length === 0) return false;
    for (const left of aDates) {
        const lr = dateDayRange(left, months);
        if (lr === null) continue;
        for (const right of bDates) {
            const rr = dateDayRange(right, months);
            if (rr === null || lr.era !== rr.era) continue;
            if (rr.lo - lr.hi > 1 || lr.lo - rr.hi > 1) return true;
        }
    }
    return false;
}

/** 判断相邻两拍是否满足输出 10“时间一定相差一天以上或持续时间超过一天”的排除条件。 */
function timeSeparatesBeats(
    view: CanonReadView,
    a: StoryChange,
    b: StoryChange,
    ticksPerDay: number,
    months: readonly {readonly id: string; readonly days: number}[],
): boolean {
    const lengths = calendarLengthsOf(view);
    if (lastsMoreThanOneDay(a, lengths) || lastsMoreThanOneDay(b, lengths)) return true;
    if (explicitGapMoreThanOneDay(a, b, lengths)) return true;
    if (explicitDatesMoreThanOneDayApart(a, b, months)) return true;
    // 设想与待定的拍不进内核时间网络，只在两拍都进网络时查网络范围。
    const between = view.time({kind: "between", a: a.id, b: b.id}, "planned") as {state?: string; lo?: number; hi?: number};
    if (between.state === "ok" && typeof between.lo === "number" && typeof between.hi === "number") {
        if (between.lo > ticksPerDay || between.hi < -ticksPerDay) return true;
    }
    const evA = view.time({kind: "event", change: a.id}, "planned") as {start?: {state?: string; lo?: number; hi?: number}; end?: {state?: string; lo?: number; hi?: number}};
    const evB = view.time({kind: "event", change: b.id}, "planned") as {start?: {state?: string; lo?: number; hi?: number}; end?: {state?: string; lo?: number; hi?: number}};
    if (evA.start?.state === "ok" && evA.end?.state === "ok" && evB.start?.state === "ok" && evB.end?.state === "ok") {
        const aEndHi = evA.end.hi!;
        const bStartLo = evB.start.lo!;
        const bEndHi = evB.end.hi!;
        const aStartLo = evA.start.lo!;
        if (bStartLo - aEndHi > ticksPerDay || aStartLo - bEndHi > ticksPerDay) return true;
    }
    return false;
}

/** 两拍一定不在一天之内（输出 10 的时间条件）：细纲给没归场的拍分组时与“合成一场”的提示用同一条判据。 */
export function certainlyDaysApart(view: CanonReadView, a: StoryChange, b: StoryChange): boolean {
    return timeSeparatesBeats(view, a, b, ticksPerDayOf(view), calendarLengthsOf(view).months);
}

/**
 * 判断有序的候选两拍 `(prev, next)` 是否满足输出 10 的单步首尾相接条件（同时被 `joinSceneHints` 与 `composeJoinScene` 共用）。
 * 返回 null 表示满足，否则返回不满足的原因代码。
 */
export function joinPairProblem(
    view: CanonReadView,
    prev: StoryChange,
    next: StoryChange,
    orderedOnLine: readonly StoryChange[],
    indexById: ReadonlyMap<string, number>,
    groups: ReturnType<typeof timeGroups>,
    effectsByBeat: ReadonlyMap<string, readonly string[]>,
    liveSceneIds: ReadonlySet<string>,
    options: {readonly checkHintFilters?: boolean; readonly dismissedPairs?: ReadonlySet<string>; readonly ticksPerDay?: number; readonly months?: readonly {readonly id: string; readonly days: number}[]} = {},
): string | null {
    if (prev.at === undefined || next.at === undefined) return "unordered";
    if (changeLine(prev) !== changeLine(next)) return "different-line";
    const prevScene = beatSceneIdOf(prev);
    const nextScene = beatSceneIdOf(next);
    if ((prevScene !== null && liveSceneIds.has(prevScene)) || (nextScene !== null && liveSceneIds.has(nextScene))) return "already-in-scene";
    const prevIndex = indexById.get(prev.id);
    const nextIndex = indexById.get(next.id);
    if (prevIndex === undefined || nextIndex === undefined || prevIndex >= nextIndex) return "not-adjacent";
    const prevGroup = groups.groupOf(prev.id);
    const nextGroup = groups.groupOf(next.id);
    for (let i = prevIndex + 1; i < nextIndex; i += 1) {
        const mid = orderedOnLine[i]!;
        const mg = groups.groupOf(mid.id);
        if (mg === undefined || (mg !== prevGroup && mg !== nextGroup)) return "intervening-beat";
    }
    const prevEffects = effectsByBeat.get(prev.id) ?? [];
    if (prevEffects.length !== 1 || prevEffects[0] !== next.id) return "not-linear-chain";
    const nextActiveCauses = (next.causedBy ?? []).filter((cause) => {
        const target = view.object({kind: "change", id: cause.change}) as StoryChange | undefined;
        return target !== undefined && target.status !== "undone";
    });
    if (nextActiveCauses.length !== 1 || nextActiveCauses[0]!.change !== prev.id) return "not-linear-chain";
    if (options.checkHintFilters === true) {
        if (options.dismissedPairs?.has(beatPairKey(prev.id, next.id)) === true) return "dismissed";
        const prevPlace = explicitBeatPlaceOf(prev);
        const nextPlace = explicitBeatPlaceOf(next);
        if (prevPlace !== null && nextPlace !== null && !sameJson(prevPlace, nextPlace)) return "place-conflict";
        const ticksPerDay = options.ticksPerDay ?? ticksPerDayOf(view);
        const months = options.months ?? ((view.time({kind: "calendar"}, "planned") as {months?: readonly {readonly id: string; readonly days: number}[]}).months ?? []);
        if (timeSeparatesBeats(view, prev, next, ticksPerDay, months)) return "time-separated";
    }
    return null;
}

/** 构造当前线视图的顺序表、同时组与后果表（供提示与合成一场共用）。 */
export function lineChainIndex(view: CanonReadView) {
    const discarded = discardedBeatIds(view);
    const live = view.changes({inView: view.line, discarded: false}).filter((beat) => beat.status !== "undone" && !discarded.has(beat.id));
    const orderedOnLine = live.filter((beat) => beat.at !== undefined).sort(compareBeats);
    const indexById = new Map(orderedOnLine.map((beat, index) => [beat.id, index] as const));
    const groups = timeGroups(new Map(orderedOnLine.map((beat) => [beat.id, beat] as const)));
    const effectsByBeat = new Map<string, string[]>();
    for (const beat of live) {
        for (const cause of beat.causedBy ?? []) {
            const list = effectsByBeat.get(cause.change);
            if (list === undefined) effectsByBeat.set(cause.change, [beat.id]);
            else if (!list.includes(beat.id)) list.push(beat.id);
        }
    }
    const liveSceneIds = new Set(view.records(RECORD_IDS.beatScene, false).map((record) => record.id));
    return {orderedOnLine, indexById, groups, effectsByBeat, liveSceneIds};
}

/** 计算当前线视图上“合成一场”的提示列表（输出 10）。 */
export function joinSceneHints(view: CanonReadView, dismissedPairs: ReadonlySet<string> = new Set()): JoinSceneHint[] {
    const {orderedOnLine, indexById, groups, effectsByBeat, liveSceneIds} = lineChainIndex(view);
    if (orderedOnLine.length < 2) return [];
    const ticksPerDay = ticksPerDayOf(view);
    const months = (view.time({kind: "calendar"}, "planned") as {months?: readonly {readonly id: string; readonly days: number}[]}).months ?? [];
    const nextLink = new Map<string, string>();
    const hasPrev = new Set<string>();
    for (const prev of orderedOnLine) {
        const effects = effectsByBeat.get(prev.id);
        if (effects === undefined || effects.length !== 1) continue;
        const nextId = effects[0]!;
        const nextIndex = indexById.get(nextId);
        if (nextIndex === undefined) continue;
        const next = orderedOnLine[nextIndex]!;
        const problem = joinPairProblem(view, prev, next, orderedOnLine, indexById, groups, effectsByBeat, liveSceneIds, {
            checkHintFilters: true,
            dismissedPairs,
            ticksPerDay,
            months,
        });
        if (problem === null) {
            nextLink.set(prev.id, next.id);
            hasPrev.add(next.id);
        }
    }
    const hints: JoinSceneHint[] = [];
    for (const beat of orderedOnLine) {
        if (!nextLink.has(beat.id) || hasPrev.has(beat.id)) continue;
        const chain: string[] = [beat.id];
        let cursor = nextLink.get(beat.id);
        while (cursor !== undefined) {
            chain.push(cursor);
            cursor = nextLink.get(cursor);
        }
        if (chain.length >= 2) hints.push({line: changeLine(beat), beats: chain});
    }
    return hints;
}
