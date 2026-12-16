/**
 * 待处理、提示与已处理三组（docs/specs/canon/model.md 输出 16、34、35）：内核自己的待处理与提示，加上插件诊断的发现，
 * 按同一个全序排。
 *
 * 全序：先按项的排序位置——前史在前，再按章序；同一章里，带安放的项按排序键在前，带讲述发生点的项按段与偏移在后——
 * 没有排序位置的排在最后；同一位置按种类，再按项的排序 id，最后按整项的规范 JSON。世界线与时间的种类随阶段 C、D 加。
 */

import {EMPTY_MARK_REGISTRY, markStatus} from "../components/marks";
import {EMPTY_RECORD_REGISTRY, recordStatus} from "../components/records";
import {changeRank, compareRanks, type ChapterOrder, type Rank} from "../core/position";
import type {ObjectRef, Telling} from "../core/schema";
import {stableStringify} from "../core/stable-json";
import type {PendingItem} from "../engine/types";
import {timeItemChanges, timeItemKey, type TimePendingItem} from "../time/state";
import type {LinePendingItem} from "../lines/pending";
import {effectiveLine, lineTable, MAIN_LINE, recordLine} from "../lines/table";
import {checkPlace, isLost} from "../engine/events";
import {namespaceAvailability} from "../model/apply";
import {marksIn} from "../world/references";
import type {LostReason, Occurrence, TellingLocator} from "../world/tellings";
import type {World} from "../world/world";
import type {Finding} from "./diagnostics";

/** 内核自己的提示（model.md 输出 16、26、28、34）。 */
export type CanonHint =
    | {readonly code: "telling-lost"; readonly telling: string; readonly owner: ObjectRef; readonly reason: LostReason}
    | {readonly code: "duplicate-quote"; readonly telling: string; readonly owner: ObjectRef; readonly count: number}
    | {readonly code: "mark-kind-unknown" | "mark-version-unsupported"; readonly owner: ObjectRef; readonly path: string; readonly kind: string}
    | {readonly code: "component-unknown" | "component-version-unsupported"; readonly entry: string; readonly namespace: string}
    /** 插件记录的种类没有登记、或版本与登记的不同；记录只读（model.md 输出 47）。 */
    | {readonly code: "record-kind-unknown" | "record-version-unsupported"; readonly record: string; readonly kind: string}
    | {readonly code: "diagnostic-duplicate-key"; readonly diagnostic: string; readonly key: string}
    /** 活页夹的一段讲计划线（输出 12）、或讲已结束的线而这一章晚于它的 `endAt` 所在章（输出 16）。 */
    | {readonly code: "binder-line-planned" | "binder-line-ended"; readonly chapter: string; readonly from: number; readonly line: string}
    /** 正文讲述所在的段讲的线看不到这条记录（输出 13）。 */
    | {readonly code: "telling-line-mismatch"; readonly telling: string; readonly owner: ObjectRef; readonly line: string};

/** 三组里的一项。插件的发现带诊断 id 与级别；已处理组里的带处理它的决策，旧版本的决策放在 `earlierDecision`。 */
export type GroupItem =
    | {readonly kind: "canon"; readonly item: PendingItem | TimePendingItem | LinePendingItem}
    | {readonly kind: "hint"; readonly hint: CanonHint}
    | {
          readonly kind: "finding";
          readonly diagnostic: string;
          readonly level: "pending" | "hint";
          readonly finding: Finding;
          /** 发现挂在讲述上、讲述能定位时的发生点。 */
          readonly occurrence?: Occurrence;
          readonly earlierDecision?: string;
          readonly handledBy?: string;
      };

/** `pending` 的一页（project.md 方法表）：这一组的项、完整与否、没算出与被截断的诊断、因插件停用而未计算的诊断、各组总数。 */
export interface PendingPage {
    readonly version: number;
    readonly textDigest: string;
    readonly inputDigest: string;
    readonly group: "pending" | "hints" | "handled";
    readonly items: readonly GroupItem[];
    readonly complete: boolean;
    readonly unavailable: readonly {readonly diagnostic: string; readonly reason: string}[];
    readonly truncated: readonly string[];
    readonly disabled: readonly string[];
    /**
     * 这一页提到的插件诊断（这一页的发现与重复键的提示、没算出的、被截断的）的显示名，即声明的 `label`：界面不读别的插件的
     * 声明，按它写诊断的名字。停用的诊断声明已经不在，没有显示名。显示名是读取时的显示数据，不属于读取输入（model.md 输出 36）：
     * 插件只改显示名、不升版本时，同一串游标的前后两页可以给出不同的名字。
     */
    readonly labels: Readonly<Record<string, string>>;
    readonly counts: {readonly pending: number; readonly hints: number; readonly handled: number};
    readonly decisionsPending: number;
    readonly suggestionsOpen: number;
    readonly cursor?: string;
}

/**
 * 排序位置分两层（model.md 输出 16 的 planned 句）：带先后的项在前，按先后的全序排（点“某一拍之前”排在那一拍前、之后排在后）；
 * 带讲述发生点的项其后，按章序、段、段内偏移排；没有排序位置的为 null，排在最后。
 */
export type SortPosition =
    | {readonly layer: 0; readonly rank: Rank}
    | {readonly layer: 1; readonly chapter: number; readonly paragraph: number; readonly offset: number}
    | null;

/** 一条变更的排序位置；没有先后键为 null。 */
export function changePosition(world: World, id: string): SortPosition {
    const at = world.data.changes.get(id)?.at;
    return at === undefined ? null : {layer: 0, rank: changeRank(id, at)};
}

/** 一个核对点的排序位置：它的点所指的先后；点落空为 null。 */
export function checkPosition(world: World, id: string): SortPosition {
    const check = world.data.checks.get(id);
    if (check === undefined) return null;
    const rank = checkPlace(world.data, check);
    return isLost(rank) ? null : {layer: 0, rank};
}

export function occurrencePosition(order: ChapterOrder, occurrence: Occurrence): SortPosition {
    const index = order.index(occurrence.chapter);
    return index === undefined ? null : {layer: 1, chapter: index, paragraph: occurrence.paragraph, offset: occurrence.offset};
}

export interface Sortable {
    readonly position: SortPosition;
    /** 同一位置上种类的先后（各组自己的表）。 */
    readonly kindOrder: number;
    readonly sortId: string;
    readonly item: GroupItem;
}

function comparePositions(a: SortPosition, b: SortPosition): number {
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
    if (a.layer !== b.layer) return a.layer - b.layer;
    if (a.layer === 0 && b.layer === 0) return compareRanks(a.rank, b.rank);
    if (a.layer === 1 && b.layer === 1) return a.chapter - b.chapter || a.paragraph - b.paragraph || a.offset - b.offset;
    return 0;
}

const earliest = (positions: readonly SortPosition[]): SortPosition => positions.reduce<SortPosition>((first, next) => (comparePositions(next, first) < 0 ? next : first), null);

export function sortGroup(items: Sortable[]): GroupItem[] {
    // 最后一级按整项的规范 JSON：项都是 JSON 值，stableStringify 与 RFC 8785 的键序相同。
    const keyed = items.map((entry) => ({entry, json: stableStringify(entry.item)}));
    keyed.sort((a, b) => comparePositions(a.entry.position, b.entry.position) || a.entry.kindOrder - b.entry.kindOrder || (a.entry.sortId < b.entry.sortId ? -1 : a.entry.sortId > b.entry.sortId ? 1 : 0) || (a.json < b.json ? -1 : a.json > b.json ? 1 : 0));
    return keyed.map(({entry}) => entry.item);
}

/** 待处理组里内核各种项的先后；插件的发现排在最后（输出 16）。 */
export const PENDING_GROUP_ORDER = {"check-mismatch": 0, "cannot-apply": 1, held: 2, "point-lost": 3, "line-out-of-bounds": 4, "line-missing": 4, "line-planned": 4, "time-conflict": 5, "time-invalid": 5, "time-placement-mismatch": 5, "fork-time-mismatch": 5, finding: 6} as const;
/** 提示组里的先后：讲述失联、原句重复、标注与 Component 的版本与类型不在、插件的诊断。 */
export const HINT_GROUP_ORDER = {"telling-lost": 0, "duplicate-quote": 1, mark: 2, "binder-line-planned": 3, "binder-line-ended": 3, "telling-line-mismatch": 4, finding: 5} as const;

/** 内核自己的待处理项的排序位置与排序 id（输出 16：核对点取比较时点，按根因合并的取最早那条的安放）。 */
export function sortableCanonItem(world: World, item: PendingItem | TimePendingItem | LinePendingItem): Sortable {
    let position: SortPosition = null;
    let sortId = "";
    if (item.kind === "check-mismatch") {
        const check = world.data.checks.get(item.check);
        // 比较时点（model.md 输出 11）：挂靠的变更套上了取它的先后，否则回到核对点的点。
        const anchorApplied = check?.anchor !== undefined && world.line(recordLine(world.data, check.id) ?? MAIN_LINE)?.engine.detail(check.anchor.change)?.applied === true;
        position = anchorApplied ? changePosition(world, check!.anchor!.change) : checkPosition(world, item.check);
        sortId = item.check;
    } else if (item.kind === "cannot-apply") {
        position = earliest(item.changes.map((id) => changePosition(world, id)));
        sortId = item.root;
    } else if (item.kind === "held") {
        position = changePosition(world, item.change);
        sortId = item.change;
    } else if (item.kind === "time-conflict" || item.kind === "time-invalid" || item.kind === "time-placement-mismatch" || item.kind === "fork-time-mismatch") {
        // 涉及几件事的取其中最早的安放（输出 16）；排序 id 是项的键。
        position = earliest(timeItemChanges(item).map((id) => changePosition(world, id)));
        sortId = timeItemKey(item);
    } else if (item.kind === "line-out-of-bounds" || item.kind === "line-planned") {
        // 世界线的几种排在记录的安放上；“线不存在”的没有排序位置（model.md 输出 16）。
        position = item.ref.kind === "change" ? changePosition(world, item.ref.id) : checkPosition(world, item.ref.id);
        sortId = item.ref.id;
    } else {
        // 点落空的项没有排序位置（输出 45）。
        sortId = item.ref.id;
    }
    return {position, kindOrder: PENDING_GROUP_ORDER[item.kind], sortId, item: {kind: "canon", item}};
}

/**
 * 内核自己的提示（输出 16、26、28、34）：讲述失联、原句重复、只读的标注、条目上类型不在或版本对不上的 Component。
 * 失联的讲述排在它所在对象的安放上；标注排在它挂的讲述的发生点（或对象的安放）上；Component 的没有排序位置。
 */
export function canonHints(world: World, locator: TellingLocator): Sortable[] {
    const order = world.options.order;
    const marks = world.options.marks ?? EMPTY_MARK_REGISTRY;
    const found: Sortable[] = [];
    const ownerPosition = (owner: ObjectRef): SortPosition => (owner.kind === "change" ? changePosition(world, owner.id) : owner.kind === "check" ? checkPosition(world, owner.id) : null);
    const tellingPositions = new Map<string, SortPosition>();
    const lineTableOf = lineTable(world.data, order);
    const chapterLines = world.options.chapterLines;
    // 一处讲述所在的段讲哪条线（实际模式下读的那条）。
    const lineOfParagraph = (chapter: string, paragraph: number): string => {
        const segments = chapterLines?.get(chapter);
        const told = segments?.filter((segment) => segment.from <= paragraph).at(-1)?.line ?? segments?.[0]?.line ?? MAIN_LINE;
        return effectiveLine(lineTableOf, told, "actual");
    };
    const visitTellings = (owner: ObjectRef, tellings: readonly Telling[]) => {
        for (const telling of tellings) {
            const located = locator.locate(telling);
            const position = located.kind === "found" ? occurrencePosition(order, located.occurrence) : ownerPosition(owner);
            tellingPositions.set(`${owner.kind}:${owner.id}:${telling.id}`, position);
            if (located.kind === "lost") found.push({position, kindOrder: HINT_GROUP_ORDER["telling-lost"], sortId: telling.id, item: {kind: "hint", hint: {code: "telling-lost", telling: telling.id, owner, reason: located.reason}}});
            if (located.kind === "found" && located.count > 1 && telling.nth === undefined) found.push({position, kindOrder: HINT_GROUP_ORDER["duplicate-quote"], sortId: telling.id, item: {kind: "hint", hint: {code: "duplicate-quote", telling: telling.id, owner, count: located.count}}});
            // 生效的正文讲述，所在的段讲的线既不是这条记录所在的线、也看不到它（输出 13）。
            if (located.kind === "found" && chapterLines !== undefined && chapterLines.size > 0 && (owner.kind === "check" || (owner.kind === "change" && world.data.changes.get(owner.id)?.status === "active"))) {
                const told = lineOfParagraph(located.occurrence.chapter, located.occurrence.paragraph);
                const ownerLine = recordLine(world.data, owner.id);
                if (ownerLine !== undefined && told !== ownerLine && !lineTableOf.visible(told, owner.id)) found.push({position, kindOrder: HINT_GROUP_ORDER["telling-line-mismatch"], sortId: telling.id, item: {kind: "hint", hint: {code: "telling-line-mismatch", telling: telling.id, owner, line: told}}});
            }
        }
    };
    for (const change of world.data.changes.values()) visitTellings({kind: "change", id: change.id}, change.told);
    for (const check of world.data.checks.values()) visitTellings({kind: "check", id: check.id}, [check.told]);
    for (const entry of world.data.entries.values()) for (const tellings of Object.values(entry.retold ?? {})) visitTellings({kind: "entry", id: entry.id}, tellings);

    // 活页夹讲到的线：计划线只按祖先线算（输出 12）、已结束的线后面还有章讲它（输出 16）。
    for (const [chapter, segments] of chapterLines ?? []) {
        const index = order.index(chapter);
        if (index === undefined) continue;
        for (const segment of segments) {
            const entry = lineTableOf.lines.get(segment.line);
            if (entry === undefined) continue;
            const position: SortPosition = {layer: 1, chapter: index, paragraph: segment.from, offset: 0};
            if (!entry.exists.actual && entry.exists.planned) found.push({position, kindOrder: HINT_GROUP_ORDER["binder-line-planned"], sortId: `${chapter}:${String(segment.from)}`, item: {kind: "hint", hint: {code: "binder-line-planned", chapter, from: segment.from, line: segment.line}}});
            const {end, endAt} = entry.fork.fork;
            // 结束点所在的章：它的讲述所在章里最靠前的那一章。
            const endTold = endAt === undefined ? [] : world.data.changes.get(endAt)?.told ?? (world.data.checks.has(endAt) ? [world.data.checks.get(endAt)!.told] : []);
            const endChapters = endTold.flatMap((telling) => {
                const at = telling.chapter === undefined ? undefined : order.index(telling.chapter);
                return at === undefined ? [] : [at];
            });
            const lastIndex = endChapters.length === 0 ? undefined : Math.min(...endChapters);
            if ((end === "return" || end === "stop") && lastIndex !== undefined && index > lastIndex) found.push({position, kindOrder: HINT_GROUP_ORDER["binder-line-ended"], sortId: `${chapter}:${String(segment.from)}`, item: {kind: "hint", hint: {code: "binder-line-ended", chapter, from: segment.from, line: segment.line}}});
        }
    }

    const markOwners: Array<[ObjectRef["kind"], Iterable<{readonly id: string}>]> = [["change", world.data.changes.values()], ["check", world.data.checks.values()], ["entry", world.data.entries.values()], ["decision", world.data.decisions.values()]];
    for (const [kind, objects] of markOwners) {
        for (const object of objects) {
            const owner: ObjectRef = {kind, id: object.id};
            for (const location of marksIn(kind, object)) {
                const position = location.telling === undefined ? ownerPosition(owner) : (tellingPositions.get(`${kind}:${object.id}:${location.telling}`) ?? null);
                for (const [index, mark] of location.marks.entries()) {
                    const code = markStatus(marks, mark);
                    if (code !== null) found.push({position, kindOrder: HINT_GROUP_ORDER.mark, sortId: object.id, item: {kind: "hint", hint: {code, owner, path: `${location.path}[${String(index)}]`, kind: mark.kind}}});
                }
            }
        }
    }
    const records = world.options.records ?? EMPTY_RECORD_REGISTRY;
    for (const record of world.data.records.values()) {
        const code = recordStatus(records, record);
        if (code !== null) found.push({position: null, kindOrder: HINT_GROUP_ORDER.mark, sortId: record.id, item: {kind: "hint", hint: {code, record: record.id, kind: record.kind}}});
    }
    for (const entry of world.data.entries.values()) {
        if (entry.deleted === true) continue;
        for (const [namespace, data] of Object.entries(entry.init.data)) {
            if (data.removed === true) continue;
            const availability = namespaceAvailability(world.options.registry, namespace, data);
            if (availability !== "ok") found.push({position: null, kindOrder: HINT_GROUP_ORDER.mark, sortId: entry.id, item: {kind: "hint", hint: {code: availability, entry: entry.id, namespace}}});
        }
    }
    return found;
}
