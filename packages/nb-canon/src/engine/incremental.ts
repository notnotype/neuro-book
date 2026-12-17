/**
 * 增量引擎（docs/specs/canon/model.md；速度要求见 project.md 输出 14）。回答与参照实现（reference.ts）逐字相同，
 * 由 tests/differential.test.ts 守住。
 *
 * 做法：
 * - 一条变更套没套上只取决于它之前的状态（model.md 输出 7），所以整本前向遍历一次就得到每条变更的结果。遍历时
 *   给每个条目记一条**时间线**：按全序列出碰到它的事件（变更、语义档的核对点）与那条变更套没套上，每 8 个事件
 *   存一份这个条目的折叠结果。读第 N 章的一个条目：二分找到位置，从最近的一份往后回放最多 7 个事件。
 * - 发布：改到的对象让一些条目从某个位置起“变脏”。只重算碰到脏条目的事件；一条变更的结果与上一版不同时，
 *   它碰到的干净条目也从这里起变脏。干净条目在这一点之前的状态直接从上一版的时间线取。每次更新得到一份新的
 *   快照，整体换上，旧快照不改，所以读取总是看到某一个版本。
 * - 按计划模式（model.md 输出 40）：成员是定了的变更，包括没记账的；位置不再改变成员，所以只有一份覆盖层：把没记账的成员当作插入的
 *   事件、以它们碰到的条目为脏条目，在实际模式的快照上跑同一个重算，第一次按计划读时建，之后沿用。
 * - 精确档的核对点不改状态，在快照上按时间线求值，结果按快照缓存。
 *
 * 登记的 Component 类型变了时整本重建（project.md 输出 9，components.md 的登记变化）。章序变了不用重建：事件的先后是全书键，
 * 与章序无关，只有读取位置的换算（讲述主序）随章序，那份按引擎实例懒建。
 *
 * 点（核对点的 `place`、条目的 `appears`）指向的变更换了键、不再有键、离开视图或变成设想时，指向它的核对点要跟着重算
 * （`update` 里的“所指变更改动”一段，model.md 输出 45）。
 */

import type {ComponentRegistry} from "../components/registry";
import {semanticText} from "../components/values";
import {addressKey, addressesOverlap, fieldPath} from "../core/address";
import {deepFreeze} from "../core/freeze";
import {compareIds} from "../core/ids";
import {ENABLE_FIELD} from "../core/identifiers";
import {compareRanks, INITIAL_RANK, rankBefore, type Rank} from "../core/position";
import type {Address, Check, Entry, EntryState, FieldDeclaration, StoryChange} from "../core/schema";
import {sameJson} from "../core/stable-json";
import {applyChange, incompleteAt, isCarry, replayAnchor, replayChangeOnEntry, type ChangeResult, type FoldState, type IncompleteEvent} from "../model/apply";
import {checkPlace, countsAsTold, createResolver, eventRank, involvedEntries, isLost, isMember, lostPointItems, pointOf, stepAt} from "./events";
import {fieldOf, originsPageOf, reductionFieldId} from "./reference";
import {sortPending, type RankedPending} from "./pending";
import type {ChangeOutcome, Engine, EngineInputs, EntryView, Mode, OriginsPage, OriginStep, PendingItem, PositionFailure, TouchedBy, WorldData} from "./types";
import {buildEntryView, carrySlotOf, readEntryAddress, type EntryFold} from "./views";

const SNAPSHOT_EVERY = 8;

type Ev =
    | {readonly kind: "change"; readonly rank: Rank; readonly change: StoryChange; readonly entries: readonly string[]}
    | {readonly kind: "anchor"; readonly rank: Rank; readonly check: Check; readonly field: FieldDeclaration; readonly entries: readonly string[]};

interface Point {
    readonly rank: Rank;
    /** 同一个先后上的点里的次序：核对点的 id（事件没有，为空串）。 */
    readonly tie: string;
    /** 为真时比较点在这个事件之后（含它），否则在它之前。 */
    readonly inclusive: boolean;
}

/** 从头起：比任何事件都早（事件的先后键都不是空串）。 */
const FROM_START: Point = {rank: INITIAL_RANK, tie: "", inclusive: false};
const isFromStart = (point: Point) => point.rank[0] === "";

interface MutableFold {
    state: EntryState;
    events: Map<string, string[]>;
}

interface Item {
    readonly ev: Ev;
    readonly applied: boolean;
}

interface Timeline {
    readonly items: Item[];
    /** 上一次只读折叠的结果：同一个条目在两次事件之间的各个位置读到的相同，连读时不用再回放。折叠结果是深冻结的。 */
    lastRead?: {readonly entry: Entry; readonly count: number; readonly fold: Pick<MutableFold, "state" | "events">};
    /** `snapshots[k]` 是套完第 `(k + 1) * 8 - 1` 个事件之后的折叠结果。 */
    readonly snapshots: MutableFold[];
    /** 不完整的标记与解除，带它发生在第几个事件。 */
    readonly incomplete: Array<{readonly item: number; readonly event: IncompleteEvent}>;
}

interface Snapshot {
    readonly events: readonly Ev[];
    readonly outcomes: ReadonlyMap<string, ChangeResult>;
    readonly timelines: ReadonlyMap<string, Timeline>;
}

/** 一次更新改到了哪些对象（按 id）；`structural` 为真时整本重建。 */
export interface ChangedRefs {
    readonly entries?: Iterable<string>;
    readonly changes?: Iterable<string>;
    readonly checks?: Iterable<string>;
    readonly structural?: boolean;
}

export interface IncrementalEngine extends Engine {
    readonly inputs: EngineInputs;
    /** 用新的世界与上一版的结果算出新引擎；本引擎不变。 */
    update(inputs: EngineInputs, changed: ChangedRefs): IncrementalEngine;
    /** 上一次构建或更新重算了几条事件（进 status 的诊断，project.md 方法表）。 */
    readonly recomputed: number;
    /** 实际模式下一条变更的详细结果（含每个补丁套上与否、不适用的原因）；写入时校验用。 */
    detail(change: string): ChangeResult | undefined;
    /** 实际模式下，一条变更之前那一刻某个地址的值（“由核对点推出的差额”的复算用）。 */
    valueBefore(change: string, at: Address): unknown;
}

/** 事件与点只按先后比：同一个先后上，事件没有次序（核对点的 id 只在点与点之间比）。 */
const compareEvents = (a: {rank: Rank}, b: {rank: Rank}) => compareRanks(a.rank, b.rank);
const comparePoints = (a: {rank: Rank; tie: string}, b: {rank: Rank; tie: string}) => compareRanks(a.rank, b.rank) || compareIds(a.tie, b.tie);


export function createIncrementalEngine(inputs: EngineInputs): IncrementalEngine {
    const events = eventsOf(inputs, "actual");
    const {snapshot, recomputed} = recompute(inputs, null, events, null, new Set(inputs.world.entries.keys()));
    return engineFrom(inputs, snapshot, recomputed);
}

/**
 * 上一个版本的核对结果，交给新引擎沿用（只在非结构性的更新里给）。新引擎建好时就把还能用的逐条拷进自己的缓存，
 * 不留着对旧引擎的引用：否则每个版本都拉住上一个版本，世界的历史版本一直留在内存里。
 */
interface InheritedChecks {
    readonly results: ReadonlyMap<string, CheckResult | null>;
    readonly checks: WorldData["checks"];
    readonly dirtiedAt: ReadonlyMap<string, Point | null>;
    /** 点所指的变更改动了的核对点：位置变了，旧结果不能沿用。 */
    readonly repointed: ReadonlySet<string>;
}

type CheckResult = {readonly check: Check; readonly point: Point; readonly computed: unknown; readonly result: "ok" | "mismatch" | "skipped"};

function engineFrom(inputs: EngineInputs, actual: Snapshot, recomputed: number, inherited?: InheritedChecks): IncrementalEngine {
    const {world, registry} = inputs;
    const {resolve, classify, mainOrder} = createResolver(inputs);
    /** 按计划模式的覆盖层：实际模式的事件加没记账的成员；没有没记账的成员时就是实际模式的快照。 */
    let plannedSnapshot: Snapshot | undefined;
    const checkCache = new Map<string, CheckResult | null>();
    // 核对结果只取决于核对点本身与它所在条目在比较时点之前的时间线：核对点没换、没挂靠变更（挂靠的时点随那条变更变），
    // 条目没重算或只从比较时点之后重算的，结果不变（model.md 输出 11）。
    if (inherited !== undefined) {
        for (const [id, result] of inherited.results) {
            if (result === null || result === undefined) continue;
            const check = world.checks.get(id);
            if (check === undefined || check !== inherited.checks.get(id) || check.anchor !== undefined || inherited.repointed.has(id)) continue;
            if (inherited.dirtiedAt.has(check.at.entry)) {
                const from = inherited.dirtiedAt.get(check.at.entry)!;
                if (from === null || compareEvents(result.point, from) >= 0) continue;
            }
            checkCache.set(id, result);
        }
    }
    /**
     * 待处理按读取位置缓存：引擎实例对应一个版本、不再变，同一位置的结果不变。发布时比较前后两份（revisions.md 输出 6）
     * 与读取都在同一个位置上反复算，核对点不符多时一次要几十毫秒。调用方不得改返回的数组。
     */
    const pendingCache = new Map<string, readonly PendingItem[]>();

    function checkPoint(check: Check): Point | null {
        if (check.anchor !== undefined) {
            const anchor = actual.events.find((event) => event.kind === "change" && event.change.id === check.anchor!.change);
            if (anchor !== undefined && actual.outcomes.get(check.anchor.change)?.applied === true) return {rank: anchor.rank, tie: "", inclusive: check.anchor.side === "after"};
        }
        const place = checkPlace(world, check);
        return isLost(place) ? null : {rank: place, tie: check.id, inclusive: false};
    }

    let exactChecksCache: Array<{check: Check; point: Point}> | undefined;
    function exactChecks(): Array<{check: Check; point: Point}> {
        if (exactChecksCache !== undefined) return exactChecksCache;
        const points: Array<{check: Check; point: Point}> = [];
        for (const check of world.checks.values()) {
            const owner = world.entries.get(check.at.entry);
            // 条目已删除时不比较（model.md 输出 11）。
            if (owner === undefined || owner.deleted === true) continue;
            const field = fieldOf(registry, owner, check.at);
            if (field === undefined || field.precision === "semantic") continue;
            const point = checkPoint(check);
            if (point !== null) points.push({check, point});
        }
        return (exactChecksCache = points.sort((a, b) => comparePoints(a.point, b.point)));
    }

    /** 按计划模式的覆盖层上的核对结果，按覆盖层各存一份（覆盖层本身按计入的计划集合缓存）。 */
    const overlayChecks = new WeakMap<Snapshot, Map<string, CheckResult>>();

    /** 核对点在一份快照上比较：实际模式的结果跨版本沿用（见上），覆盖层上的只在这个引擎实例里缓存。 */
    function evaluate(item: {check: Check; point: Point}, snapshot: Snapshot = actual): CheckResult {
        const cache = snapshot === actual ? checkCache : (overlayChecks.get(snapshot) ?? (overlayChecks.set(snapshot, new Map()), overlayChecks.get(snapshot)!));
        const cached = cache.get(item.check.id);
        if (cached !== undefined && cached !== null) return cached;
        const fold = foldAtPoint(snapshot, world, registry, item.check.at.entry, item.point);
        const computed = readEntryAddress(fold?.state, item.check.at.path);
        const skipped = fold !== undefined && incompleteAt(fold.incomplete, item.check.at.path) !== undefined;
        const result: CheckResult = {check: item.check, point: item.point, computed, result: skipped ? "skipped" : computed === item.check.value ? "ok" : "mismatch"};
        cache.set(item.check.id, result);
        return result;
    }

    const checksBefore = (rank: Rank, snapshot: Snapshot = actual) => exactChecks().filter((item) => rankBefore(item.point.rank, rank)).map((item) => evaluate(item, snapshot));

    interface ChapterEntryIndex {
        /** 章 id 到这一章有讲述、属于这个模式的成员的变更涉及的条目。 */
        readonly byMode: Readonly<Record<Mode, ReadonlyMap<string, ReadonlySet<string>>>>;
        /** 章 id 到讲述在这一章的核对点的条目。 */
        readonly checks: ReadonlyMap<string, ReadonlySet<string>>;
    }
    let chapterEntryCache: ChapterEntryIndex | undefined;
    /** 每章涉及的条目（model.md 输出 20）：一份世界建一次，不是每一章扫一遍全部变更。 */
    function chapterEntryIndex(): ChapterEntryIndex {
        if (chapterEntryCache !== undefined) return chapterEntryCache;
        const byMode: Record<Mode, Map<string, Set<string>>> = {actual: new Map(), planned: new Map()};
        const add = (map: Map<string, Set<string>>, chapterId: string, id: string) => {
            const known = map.get(chapterId);
            if (known === undefined) map.set(chapterId, new Set([id]));
            else known.add(id);
        };
        for (const change of world.changes.values()) {
            const modes = (["actual", "planned"] as const).filter((mode) => isMember(change, mode));
            if (modes.length === 0) continue;
            const chapters = new Set<string>();
            for (const telling of change.told) if (countsAsTold(telling) && telling.chapter !== undefined) chapters.add(telling.chapter);
            if (chapters.size === 0) continue;
            const involved = involvedEntries(change);
            for (const mode of modes) for (const chapterId of chapters) for (const id of involved) add(byMode[mode], chapterId, id);
        }
        const checks = new Map<string, Set<string>>();
        for (const check of world.checks.values()) if (check.told.chapter !== undefined) add(checks, check.told.chapter, check.at.entry);
        return (chapterEntryCache = {byMode, checks});
    }

    /** 读取位置上的快照：实际模式就是 actual；按计划模式取（或建）那份覆盖层。 */
    function snapshotFor(mode: Mode): Snapshot {
        if (mode === "actual") return actual;
        if (plannedSnapshot !== undefined) return plannedSnapshot;
        const merged = eventsOf(inputs, "planned");
        const extra = merged.filter((event) => event.kind === "change" && event.change.booked !== true);
        if (extra.length === 0) return (plannedSnapshot = actual);
        const dirty = new Set<string>();
        for (const event of extra) for (const entry of event.entries) dirty.add(entry);
        const from = extra.reduce((earliest, event) => (compareEvents(event, earliest) < 0 ? event : earliest));
        return (plannedSnapshot = recompute(inputs, actual, merged, {rank: from.rank, tie: "", inclusive: false}, dirty).snapshot);
    }

    function upcoming(entryId: string, namespace: string, rank: Rank) {
        const timeline = actual.timelines.get(entryId);
        if (timeline === undefined) return null;
        for (let index = 0; index < timeline.items.length; index += 1) {
            const item = timeline.items[index]!;
            if (item.ev.kind !== "change" || rankBefore(item.ev.rank, rank) || !item.applied) continue;
            const enables = item.ev.change.patches.some((patch) => patch.at.entry === entryId && patch.at.path === `${namespace}.${ENABLE_FIELD}` && patch.value === true);
            if (!enables) continue;
            const fold = foldThrough(timeline, world.entries.get(entryId)!, registry, index);
            const data = fold.state.data[namespace];
            const change = item.ev.change;
            return data === undefined ? null : {from: {change: change.id, key: change.at!, ...(change.line === undefined ? {} : {line: change.line})}, fields: structuredClone(data.fields)};
        }
        return null;
    }

    let checksByAddress: Map<string, Array<{check: Check; point: Point}>> | undefined;
    /** 一个地址自己的精确档核对点：`exactChecks` 按先后排好，按地址分出来的每一组也是有序的，排在某个位置之前的是一段前缀。 */
    function checksAt(at: Address): ReadonlyArray<{check: Check; point: Point}> {
        if (checksByAddress === undefined) {
            checksByAddress = new Map();
            for (const item of exactChecks()) {
                const key = addressKey(item.check.at);
                const list = checksByAddress.get(key);
                if (list === undefined) checksByAddress.set(key, [item]);
                else list.push(item);
            }
        }
        return checksByAddress.get(addressKey(at)) ?? [];
    }

    /**
     * 这个位置之前对这个地址最近一次核对不符时正文写的数（model.md 输出 11）。只求这个地址自己的核对点：读一个条目时不必把全书的
     * 核对点都求一遍。
     */
    function textSaysAt(rank: Rank, at: Address): number | undefined {
        const list = checksAt(at);
        for (let index = list.length - 1; index >= 0; index -= 1) {
            if (!rankBefore(list[index]!.point.rank, rank)) continue;
            return evaluate(list[index]!).result === "mismatch" ? list[index]!.check.value : undefined;
        }
        return undefined;
    }

    /** 时间线里第一个不早于 `point` 的位置（按事件先后二分）。 */
    function firstNotBefore(items: readonly Item[], point: Point): number {
        let low = 0;
        let high = items.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            const compared = compareEvents(items[middle]!.ev, point);
            if (point.inclusive ? compared <= 0 : compared < 0) low = middle + 1;
            else high = middle;
        }
        return low;
    }

    /** 每个地址上套上了的 `set`（路径不比地址深）在时间线里的位置，按先后；一次 `pending` 里按地址算一次。 */
    function setIndices(items: readonly Item[], at: Address): number[] {
        const found: number[] = [];
        for (const [index, item] of items.entries()) {
            if (item.ev.kind !== "change" || !item.applied) continue;
            if (item.ev.change.patches.some((patch) => patch.op === "set" && addressesOverlap(patch.at, at) && patch.at.path.length <= at.path.length)) found.push(index);
        }
        return found;
    }

    /**
     * 嫌疑区间（model.md 输出 12）：从“上一个比较过的核对点”与“最后一次赋值”中较晚的一个起，到这个核对点为止。
     * `previous` 由调用方按核对点的先后一遍算出；`sets` 是这个地址上赋值的位置。只扫区间本身，不从头扫时间线。
     */
    function suspects(result: CheckResult, previous: Point | undefined, sets: readonly number[], snapshot: Snapshot): string[] {
        const at = result.check.at;
        const items = snapshot.timelines.get(at.entry)?.items ?? [];
        const end = firstNotBefore(items, result.point);
        let lastSet = -1;
        for (let low = 0, high = sets.length; low < high;) {
            const middle = (low + high) >>> 1;
            if (sets[middle]! < end) {
                lastSet = sets[middle]!;
                low = middle + 1;
            } else high = middle;
        }
        // 区间起点：赋值那条本身在区间里；上一个核对点之前的记录（按它的比较时点算）不在区间里。
        let begin = lastSet;
        if (previous !== undefined) {
            const afterPrevious = firstNotBefore(items, previous);
            if (afterPrevious > begin) begin = afterPrevious;
        }
        const list: Array<{id: string; estimate: boolean}> = [];
        if (begin < 0) {
            list.push({id: "init", estimate: world.entries.get(at.entry)?.initBasis?.[at.path]?.kind === "estimate"});
            begin = 0;
        }
        for (let index = begin; index < end; index += 1) {
            const event = items[index]!.ev;
            if (event.kind !== "change") continue;
            const touching = event.change.patches.filter((patch) => addressesOverlap(patch.at, at));
            if (touching.length === 0) continue;
            list.push({id: event.change.id, estimate: touching.some((patch) => patch.basis?.kind === "estimate")});
        }
        return list.sort((a, b) => Number(b.estimate) - Number(a.estimate)).map((item) => item.id);
    }

    /** 一个地址到某一刻为止的来历：`include` 按全序给出这一刻之前（含）的事件，`checks` 是这一刻之前的精确档核对点。 */
    function originsUpTo(at: Address, snapshot: Snapshot, include: (event: {readonly rank: Rank}) => boolean, checks: readonly CheckResult[]): readonly OriginStep[] {
        const entry = world.entries.get(at.entry);
        if (entry === undefined) return [];
        type Keyed = {rank: Rank; tie: string; step: OriginStep};
        const steps: Keyed[] = [];
        const fold: MutableFold = {state: structuredClone(entry.init), events: new Map()};
        // 别名与列表在重放时就地增删，这里要留一份当时的值，否则初值一步会跟着后面的补丁变。
        const initValue = entry.deleted === true ? undefined : structuredClone(readEntryAddress(fold.state, at.path));
        const basis = entry.initBasis?.[at.path];
        const initStep: OriginStep = {kind: "init", value: initValue, ...(basis === undefined ? {} : {basis})};
        const timeline = snapshot.timelines.get(at.entry);
        for (const item of timeline?.items ?? []) {
            if (!include(item.ev)) break;
            if (item.ev.kind === "anchor") {
                replayAnchor(fold.state, fold.events, item.ev.check.at.path, item.ev.check.value, item.ev.field);
                if (item.ev.check.at.path === at.path) steps.push({rank: item.ev.rank, tie: "", step: {kind: "check", check: item.ev.check.id, written: item.ev.check.value, result: "anchor", point: item.ev.check.place}});
                continue;
            }
            if (!item.applied) continue;
            replayChangeOnEntry(fold.state, fold.events, item.ev.change, at.entry, registry);
            const value = readEntryAddress(fold.state, at.path);
            for (const patch of item.ev.change.patches) {
                if (!addressesOverlap(patch.at, at)) continue;
                steps.push({rank: item.ev.rank, tie: "", step: {kind: "patch", change: item.ev.change.id, op: patch.op, result: structuredClone(value), ...(patch.basis === undefined ? {} : {basis: patch.basis}), ...stepAt(item.ev.change)}});
            }
        }
        for (const result of checks) {
            if (result.check.at.entry !== at.entry || result.check.at.path !== at.path) continue;
            steps.push({rank: result.point.rank, tie: result.point.tie, step: {kind: "check", check: result.check.id, written: result.check.value, result: result.result, point: result.check.place}});
        }
        steps.sort(comparePoints);
        const ordered = [initStep, ...steps.map((item) => item.step)];
        const reduced = reduceStep(entry, at, fold);
        if (reduced !== null) ordered.push(reduced);
        return ordered;
    }

    /** 来历末尾的归纳一步（model.md 输出 15）：语义档、到这一刻有过事件时才有；`fold` 是这一刻的折叠结果。 */
    function reduceStep(entry: Entry, at: Address, fold: {readonly state: EntryState; readonly events: ReadonlyMap<string, readonly string[]>}): OriginStep | null {
        const field = fieldOf(registry, entry, at);
        if (field?.precision !== "semantic") return null;
        const events = fold.events.get(at.path) ?? [];
        if (events.length === 0) return null;
        const raw = readEntryAddress(fold.state, at.path);
        const anchor = raw === null || raw === undefined ? null : semanticText(field, raw as string | number);
        const namespace = at.path.split(".")[0]!;
        const data = fold.state.data[namespace];
        const reduced = data === undefined ? undefined : inputs.reductions({type: data.type, field: reductionFieldId(at), label: field.label, kind: field.kind, ...(field.unit === undefined ? {} : {unit: field.unit}), anchor, events});
        return {kind: "reduce", anchor, events: [...events], cached: reduced !== undefined};
    }

    /**
     * 来历的一页（`originsPage`）。先只数步、不重放：时间线上到位置为止碰到这个地址的事件（语义档核对点一步，套上了的变更每个相交的
     * 补丁一步），与这个地址的精确档核对点，按全序合并；同一点上时间线的在前，与 `originsUpTo` 里稳定排序的结果相同。再只为这一页的
     * 补丁取值：相邻两步之间隔的事件不多时接着重放，隔得多时改从下一步之前最近的那份快照起，所以稀疏的地址翻一页不会重放整条时间线。
     */
    function originsWindow(at: Address, entry: Entry, snapshot: Snapshot, timeline: Timeline, rank: Rank, offset: number, limit: number): OriginsPage {
        const point: Point = {rank, tie: "", inclusive: false};
        const count = countBefore(timeline, point);
        type Slot = {readonly item: number; readonly patch?: StoryChange["patches"][number]} | {readonly check: {check: Check; point: Point}};
        const slots: Slot[] = [];
        const checks = checksAt(at).filter((item) => rankBefore(item.point.rank, rank));
        let nextCheck = 0;
        const checksBeforeEvent = (event?: {readonly rank: Rank}) => {
            while (nextCheck < checks.length && (event === undefined || compareEvents(checks[nextCheck]!.point, event) < 0)) slots.push({check: checks[nextCheck++]!});
        };
        for (let index = 0; index < count; index += 1) {
            const item = timeline.items[index]!;
            if (item.ev.kind === "anchor") {
                if (item.ev.check.at.path !== at.path) continue;
                checksBeforeEvent(item.ev);
                slots.push({item: index});
                continue;
            }
            if (!item.applied) continue;
            for (const patch of item.ev.change.patches) {
                if (!addressesOverlap(patch.at, at)) continue;
                checksBeforeEvent(item.ev);
                slots.push({item: index, patch});
            }
        }
        checksBeforeEvent();

        const end = Math.max(0, slots.length - offset);
        let fold: MutableFold | undefined;
        let foldIndex = -1;
        const valueAfter = (index: number): unknown => {
            if (fold === undefined || index - foldIndex > SNAPSHOT_EVERY * 2) fold = foldThrough(timeline, entry, registry, index);
            else for (let next = foldIndex + 1; next <= index; next += 1) replayItem(fold, timeline.items[next]!, entry.id, registry);
            foldIndex = index;
            return readEntryAddress(fold.state, at.path);
        };
        const steps = slots.slice(Math.max(0, end - limit), end).map((slot): OriginStep => {
            if ("check" in slot) {
                const result = evaluate(slot.check);
                return {kind: "check", check: result.check.id, written: result.check.value, result: result.result, point: result.check.place};
            }
            const ev = timeline.items[slot.item]!.ev;
            if (ev.kind === "anchor") return {kind: "check", check: ev.check.id, written: ev.check.value, result: "anchor", point: ev.check.place};
            const value = valueAfter(slot.item);
            const patch = slot.patch!;
            return {kind: "patch", change: ev.change.id, op: patch.op, result: structuredClone(value), ...(patch.basis === undefined ? {} : {basis: patch.basis}), ...stepAt(ev.change)};
        });
        const basis = entry.initBasis?.[at.path];
        const atPoint = foldAtPoint(snapshot, world, registry, at.entry, point);
        return {
            steps: steps.reverse(),
            total: slots.length,
            initial: {kind: "init", value: structuredClone(readEntryAddress(entry.init, at.path)), ...(basis === undefined ? {} : {basis})},
            reduced: atPoint === undefined ? null : reduceStep(entry, at, atPoint),
        };
    }

    return {
        inputs,
        recomputed,
        resolve,
        classify,
        mainOrder,

        update(next, changed) {
            const structural = changed.structural === true || next.registry.digest !== registry.digest;
            const nextEvents = eventsOf(next, "actual");
            if (structural) {
                const rebuilt = recompute(next, null, nextEvents, null, new Set(next.world.entries.keys()));
                return engineFrom(next, rebuilt.snapshot, rebuilt.recomputed);
            }
            const dirty = new Set<string>();
            let from: Point | null = null;
            const earlier = (point: Point) => {
                if (from === null || compareEvents(point, from) < 0) from = point;
            };
            // 没有补丁的变更不弄脏条目，但它的结果要记下或删掉（总是套上；不生效了就没有结果），所以也要走一遍重算。
            let outcomesOnly = false;
            for (const id of changed.entries ?? []) {
                dirty.add(id);
                earlier(FROM_START);
            }
            for (const id of changed.changes ?? []) {
                for (const [source, worldOf] of [[world.changes.get(id), world], [next.world.changes.get(id), next.world]] as const) {
                    if (source === undefined || !isMember(source, "actual")) continue;
                    const rank = eventRank(worldOf, source);
                    if (rank === null) continue;
                    for (const entry of patchEntries(source)) dirty.add(entry);
                    if (source.patches.length === 0) outcomesOnly = true;
                    earlier({rank, tie: "", inclusive: false});
                }
            }
            for (const id of changed.checks ?? []) {
                for (const [check, worldOf] of [[world.checks.get(id), world], [next.world.checks.get(id), next.world]] as const) {
                    if (check === undefined) continue;
                    const anchor = anchorEvent(next.registry, worldOf, check);
                    if (anchor === null) continue;
                    dirty.add(check.at.entry);
                    earlier({rank: anchor, tie: "", inclusive: false});
                }
            }
            // 所指变更改动（model.md 输出 45）：核对点的 `place` 指向的变更换了键、没了键、离开视图或变成设想时，核对点的位置跟着变。
            // 语义档的核对点是折叠里的起点，从旧、新两个位置里较早的一个起重算；精确档的核对点旧结果不能沿用。
            const repointed = new Set<string>();
            const moved = new Set(changed.changes ?? []);
            if (moved.size > 0) {
                for (const worldOf of [world, next.world]) {
                    for (const check of worldOf.checks.values()) {
                        if (!(check.place.kind !== "initial" && moved.has(check.place.change)) && !(check.anchor !== undefined && moved.has(check.anchor.change))) continue;
                        repointed.add(check.id);
                        const anchor = anchorEvent(next.registry, worldOf, check);
                        if (anchor === null) continue;
                        dirty.add(check.at.entry);
                        earlier({rank: anchor, tie: "", inclusive: false});
                    }
                }
            }
            if (dirty.size === 0 && !outcomesOnly) return engineFrom(next, {...actual, events: nextEvents}, 0, {results: checkCache, checks: world.checks, dirtiedAt: new Map(), repointed});
            const result = recompute(next, actual, nextEvents, from, dirty);
            return engineFrom(next, result.snapshot, result.recomputed, {results: checkCache, checks: world.checks, dirtiedAt: result.dirtiedAt, repointed});
        },

        entry(id, position, mode): EntryView | null | PositionFailure {
            const rank = resolve(position);
            if (typeof rank === "string") return rank;
            const entry = world.entries.get(id);
            if (entry === undefined) return null;
            const snapshot = snapshotFor(mode);
            const point: Point = {rank, tie: "", inclusive: false};
            const fold = foldAtPoint(snapshot, world, registry, id, point);
            const nameOf = (other: string) => {
                const referenced = world.entries.get(other);
                if (referenced === undefined) return undefined;
                if (referenced.deleted === true) return {name: referenced.init.name, deleted: true};
                return {name: foldAtPoint(snapshot, world, registry, other, point)?.state.name ?? referenced.init.name, deleted: false};
            };
            return buildEntryView(entry, fold, rank, {pointRank: (point) => pointOf(world, point), registry, reductions: inputs.reductions, textSays: (at) => textSaysAt(rank, at), upcoming: (namespace) => upcoming(id, namespace, rank), nameOf});
        },

        origins(at, position, mode) {
            const rank = resolve(position);
            if (typeof rank === "string") return rank;
            return originsUpTo(at, snapshotFor(mode), (event) => rankBefore(event.rank, rank), checksBefore(rank));
        },

        originsPage(at, position, mode, offset, limit) {
            const rank = resolve(position);
            if (typeof rank === "string") return rank;
            const snapshot = snapshotFor(mode);
            const entry = world.entries.get(at.entry);
            const timeline = snapshot.timelines.get(at.entry);
            // 条目不在、已删除或没有时间线（没有事件碰过它）：没有几步，整条算再切。
            if (entry === undefined || entry.deleted === true || timeline === undefined) {
                return originsPageOf(originsUpTo(at, snapshot, (event) => rankBefore(event.rank, rank), checksBefore(rank)), offset, limit);
            }
            return originsWindow(at, entry, snapshot, timeline, rank, offset, limit);
        },

        lastTouched(id, position, mode) {
            const rank = resolve(position);
            if (typeof rank === "string") return rank;
            const touched: Record<string, TouchedBy> = {};
            const timeline = snapshotFor(mode).timelines.get(id);
            if (timeline === undefined) return touched;
            // 从这个位置往前扫：每个字段第一次遇到的就是最近的一步。多数字段只由初值给出，常出场的条目每次都要扫到头，所以每个事件
            // 碰到哪些字段按事件缓存（`touchesOf`），扫的时候不再解路径。
            for (let index = countBefore(timeline, {rank, tie: "", inclusive: false}) - 1; index >= 0; index -= 1) {
                for (const [key, by] of touchesOf(timeline.items[index]!, id)) touched[key] ??= by;
            }
            return touched;
        },

        originsAfter(change, at) {
            const placed = world.changes.get(change);
            const rank = placed === undefined ? null : eventRank(world, placed);
            if (rank === null) return null;
            const point: Point = {rank, tie: "", inclusive: true};
            return originsUpTo(at, actual, (event) => compareEvents(event, point) <= 0, exactChecks().filter((item) => comparePoints(item.point, point) <= 0).map((item) => evaluate(item)));
        },


        detail: (id) => actual.outcomes.get(id),

        slotAfter(id, at) {
            const change = world.changes.get(id);
            const rank = change === undefined ? null : eventRank(world, change);
            if (rank === null) return null;
            return carrySlotOf(foldAtPoint(actual, world, registry, at.entry, {rank, tie: "", inclusive: true}), at);
        },

        valueBefore(id, at) {
            const event = actual.events.find((candidate) => candidate.kind === "change" && candidate.change.id === id);
            if (event === undefined) return undefined;
            const fold = foldAtPoint(actual, world, registry, at.entry, {rank: event.rank, tie: "", inclusive: false});
            return readEntryAddress(fold?.state, at.path);
        },

        outcome(id): ChangeOutcome | undefined {
            const result = actual.outcomes.get(id);
            if (result === undefined) return undefined;
            return result.applied ? {applied: true} : {applied: false, reason: result.reason, failedPatch: result.failedPatch};
        },

        eventKey(changeId, mode) {
            const change = world.changes.get(changeId);
            if (change === undefined || !isMember(change, mode)) return null;
            return eventRank(world, change);
        },

        pending(position, mode = "actual") {
            const rank = resolve(position);
            if (typeof rank === "string") return rank;
            const cacheKey = `${mode}:${rank.join(",")}`;
            const cached = pendingCache.get(cacheKey);
            if (cached !== undefined) return cached;
            // 按计划模式：核对点、套不上与嫌疑区间都在这个位置的覆盖层上算（model.md 输出 16）。
            const snapshot = snapshotFor(mode);
            const items: RankedPending[] = [];
            // 核对点按先后排好：一遍走下来就知道每个核对点之前、同一地址上最后一个比较过的是哪个。
            // 比较时点相同的两个核对点（挂在同一条变更的同一侧）互不算“之前”，所以从后往前找第一个严格更早的。
            const compared = new Map<string, Point[]>();
            const sets = new Map<string, number[]>();
            for (const result of checksBefore(rank, snapshot)) {
                if (result.result === "skipped") continue;
                const key = addressKey(result.check.at);
                let earlier = compared.get(key);
                if (earlier === undefined) compared.set(key, (earlier = []));
                if (result.result === "mismatch") {
                    let previous: Point | undefined;
                    for (let index = earlier.length - 1; index >= 0 && previous === undefined; index -= 1) if (comparePoints(earlier[index]!, result.point) < 0) previous = earlier[index];
                    let addressSets = sets.get(key);
                    if (addressSets === undefined) sets.set(key, (addressSets = setIndices(snapshot.timelines.get(result.check.at.entry)?.items ?? [], result.check.at)));
                    items.push({rank: result.point.rank, id: result.check.id, item: {kind: "check-mismatch", check: result.check.id, at: result.check.at, computed: result.computed as number, written: result.check.value, suspects: suspects(result, previous, addressSets, snapshot)}});
                }
                earlier.push(result.point);
            }
            for (const event of snapshot.events) {
                if (!rankBefore(event.rank, rank)) break;
                if (event.kind !== "change") continue;
                const result = snapshot.outcomes.get(event.change.id);
                if (result === undefined || result.applied) continue;
                items.push({rank: event.rank, id: event.change.id, item: {kind: "cannot-apply", root: event.change.id, changes: [event.change.id]}});
            }
            for (const change of world.changes.values()) {
                if (change.status === "held") items.push({rank: eventRank(world, change), id: change.id, item: {kind: "held", change: change.id, reason: change.held?.reason ?? "unsure"}});
            }
            items.push(...lostPointItems(world));
            const result = sortPending(items);
            pendingCache.set(cacheKey, result);
            return result;
        },

        chapterEntries(chapterId, mode = "actual") {
            const index = chapterEntryIndex();
            const ids = new Set(index.byMode[mode].get(chapterId));
            for (const id of index.checks.get(chapterId) ?? []) ids.add(id);
            return [...ids].sort(compareIds);
        },
    };
}

function patchEntries(change: StoryChange): string[] {
    return [...new Set(change.patches.map((patch) => patch.at.entry))];
}

/** 一个模式的事件：成员里有先后的变更，加语义档的核对点（作为起点，点落空的没有），按全序排好。 */
function eventsOf(inputs: EngineInputs, mode: Mode): Ev[] {
    const {world, registry} = inputs;
    const events: Ev[] = [];
    for (const change of world.changes.values()) {
        if (!isMember(change, mode)) continue;
        const rank = eventRank(world, change);
        if (rank !== null) events.push({kind: "change", rank, change, entries: patchEntries(change)});
    }
    for (const check of world.checks.values()) {
        const field = fieldOf(registry, world.entries.get(check.at.entry), check.at);
        if (field?.precision !== "semantic") continue;
        const rank = anchorRank(world, check);
        if (rank !== null) events.push({kind: "anchor", rank, check, field, entries: [check.at.entry]});
    }
    return events.sort(compareEvents);
}

/** 语义档核对点作为起点的事件位置：它的 `place` 加上自己的 id（同一个点上的起点按 id 排）；点落空为 null。 */
function anchorRank(world: WorldData, check: Check): Rank | null {
    const place = checkPlace(world, check);
    return isLost(place) ? null : [place[0], place[1], place[2], check.id];
}

/** 一个世界里语义档核对点的起点位置；不是语义档、点落空为 null。 */
function anchorEvent(registry: ComponentRegistry, world: WorldData, check: Check): Rank | null {
    if (fieldOf(registry, world.entries.get(check.at.entry), check.at)?.precision !== "semantic") return null;
    return anchorRank(world, check);
}

function initialFold(entry: Entry): MutableFold {
    return {state: structuredClone(entry.init), events: new Map()};
}

function cloneFold(fold: MutableFold): MutableFold {
    return {state: structuredClone(fold.state), events: new Map([...fold.events].map(([path, list]) => [path, [...list]]))};
}

/** 时间线里前 `count` 个事件之后的折叠结果（`count` 为 0 是初值）。 */
function foldThrough(timeline: Timeline, entry: Entry, registry: ComponentRegistry, lastIndex: number): MutableFold {
    const snapshotIndex = Math.floor((lastIndex + 1) / SNAPSHOT_EVERY) - 1;
    let fold: MutableFold;
    let next: number;
    if (snapshotIndex >= 0 && timeline.snapshots[snapshotIndex] !== undefined) {
        fold = cloneFold(timeline.snapshots[snapshotIndex]!);
        next = (snapshotIndex + 1) * SNAPSHOT_EVERY;
    } else {
        fold = initialFold(entry);
        next = 0;
    }
    for (let index = next; index <= lastIndex; index += 1) replayItem(fold, timeline.items[index]!, entry.id, registry);
    return fold;
}

function replayItem(fold: MutableFold, item: Item, entryId: string, registry: ComponentRegistry): void {
    if (item.ev.kind === "anchor") replayAnchor(fold.state, fold.events, item.ev.check.at.path, item.ev.check.value, item.ev.field);
    else if (item.applied) replayChangeOnEntry(fold.state, fold.events, item.ev.change, entryId, registry);
}

/** 时间线里排在 `point` 之前（`inclusive` 时含它）的事件个数。 */
function countBefore(timeline: Timeline, point: Point): number {
    let low = 0;
    let high = timeline.items.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        const compared = compareEvents(timeline.items[middle]!.ev, point);
        if (point.inclusive ? compared <= 0 : compared < 0) low = middle + 1;
        else high = middle;
    }
    return low;
}

/** 一个条目在 `point` 上的折叠结果；条目已删除或不存在时为 undefined。 */
function foldAtPoint(snapshot: Snapshot, world: EngineInputs["world"], registry: ComponentRegistry, entryId: string, point: Point): EntryFold | undefined {
    const entry = world.entries.get(entryId);
    const timeline = snapshot.timelines.get(entryId);
    if (entry === undefined || entry.deleted === true || timeline === undefined) return undefined;
    const count = countBefore(timeline, point);
    const incomplete = timeline.incomplete.filter((mark) => mark.item < count).map((mark) => mark.event);
    // 没有事件时就是初值：世界表里的对象已经冻结，只读共用，不用克隆。
    if (count === 0) return {state: entry.init, events: NO_EVENTS, incomplete};
    if (timeline.lastRead?.entry === entry && timeline.lastRead.count === count) return {...timeline.lastRead.fold, incomplete};
    const fold = foldThrough(timeline, entry, registry, count - 1);
    deepFreeze(fold.state);
    timeline.lastRead = {entry, count, fold};
    return {state: fold.state, events: fold.events, incomplete};
}

const NO_EVENTS: ReadonlyMap<string, string[]> = new Map();

/**
 * 一个时间线事件定下了它所在条目的哪些字段（键见 `fieldPath`）、算谁的：`lastTouched` 的口径，套上了的变更按补丁、语义档的核对点按
 * 它的地址。按事件对象缓存：每个事件只属于一个条目的时间线；发布时 `recompute` 为改到的条目换新的时间线，但切出来的前缀沿用旧的
 * 事件对象，所以缓存跨版本有效，只有发布点之后新加的事件要现算。
 */
const itemTouches = new WeakMap<Item, readonly (readonly [string, TouchedBy])[]>();

function touchesOf(item: Item, entryId: string): readonly (readonly [string, TouchedBy])[] {
    const cached = itemTouches.get(item);
    if (cached !== undefined) return cached;
    const touches: Array<readonly [string, TouchedBy]> = [];
    if (item.ev.kind === "anchor") {
        const key = fieldPath(item.ev.check.at.path);
        if (key !== null) touches.push([key, Object.freeze({kind: "check", check: item.ev.check.id})]);
    } else if (item.applied) {
        for (const patch of item.ev.change.patches) {
            const key = patch.at.entry === entryId ? fieldPath(patch.at.path) : null;
            if (key !== null) touches.push([key, Object.freeze({kind: "patch", change: item.ev.change.id})]);
        }
    }
    itemTouches.set(item, touches);
    return touches;
}

/**
 * 从 `from` 起重算：`dirty` 里的条目从 `from` 的状态（取自 `base`，没有 base 时从初值）开始，按全序处理碰到脏条目的
 * 事件。一条变更的结果与 base 里的不同时，它碰到的干净条目也从这里起变脏。返回新快照；`base` 不变。
 */
function recompute(inputs: EngineInputs, base: Snapshot | null, events: readonly Ev[], from: Point | null, dirtyStart: ReadonlySet<string>): {snapshot: Snapshot; recomputed: number; dirtiedAt: ReadonlyMap<string, Point | null>} {
    const {world, registry} = inputs;
    const context = {registry, entry: (id: string) => world.entries.get(id)};
    const dirty = new Set<string>();
    /** 每个重算了的条目从哪一点起重算（null 是从头）：这一点之前的时间线与 base 的相同。 */
    const dirtiedAt = new Map<string, Point | null>();
    const running = new Map<string, MutableFold>();
    const timelines = new Map<string, Timeline>(base === null ? [] : [...base.timelines]);
    const outcomes = new Map<string, ChangeResult>(base?.outcomes ?? []);
    let recomputed = 0;

    /** 把一个条目接成脏条目：时间线截到 `point` 之前，状态取它在 `point` 上的样子。 */
    const makeDirty = (id: string, point: Point | null) => {
        if (dirty.has(id)) return;
        const entry = world.entries.get(id);
        if (entry === undefined || entry.deleted === true) {
            timelines.delete(id);
            return;
        }
        dirty.add(id);
        const old = base?.timelines.get(id);
        const fromStart = old === undefined || point === null || isFromStart(point);
        dirtiedAt.set(id, fromStart ? null : point);
        if (fromStart) {
            timelines.set(id, {items: [], snapshots: [], incomplete: []});
            running.set(id, initialFold(entry));
            return;
        }
        const keep = countBefore(old, point);
        const keptSnapshots = Math.floor(keep / SNAPSHOT_EVERY);
        timelines.set(id, {
            items: old.items.slice(0, keep),
            snapshots: old.snapshots.slice(0, keptSnapshots),
            incomplete: old.incomplete.filter((mark) => mark.item < keep),
        });
        running.set(id, keep === 0 ? initialFold(entry) : foldThrough(old, entry, registry, keep - 1));
    };

    for (const id of dirtyStart) makeDirty(id, from);
    for (const id of [...timelines.keys()]) if (!world.entries.has(id) || world.entries.get(id)!.deleted === true) timelines.delete(id);

    const append = (id: string, item: Item, marks: readonly IncompleteEvent[]) => {
        const timeline = timelines.get(id)!;
        const index = timeline.items.length;
        timeline.items.push(item);
        for (const event of marks) timeline.incomplete.push({item: index, event});
        if ((index + 1) % SNAPSHOT_EVERY === 0) timeline.snapshots.push(cloneFold(running.get(id)!));
    };

    const live = new Set(events.filter((event) => event.kind === "change").map((event) => (event as {change: StoryChange}).change.id));
    for (const id of [...outcomes.keys()]) if (!live.has(id)) outcomes.delete(id);

    // 改到的条目即使已删除也要处理碰到它的事件：那些变更的结果会变成“条目不存在”。整本重建时每条变更都处理。
    const forced = new Set(dirtyStart);
    for (const event of events) {
        if (from !== null && compareEvents(event, from) < 0) continue;
        // 没有补丁的变更不碰任何条目，但它的结果（总是套上）要记下：计划进展与在场都按结果判断（model.md 输出 13、29）。
        const touchesNothing = event.kind === "change" && event.entries.length === 0;
        if (base !== null && !touchesNothing && !event.entries.some((id) => dirty.has(id) || forced.has(id))) continue;
        recomputed += 1;
        if (event.kind === "anchor") {
            const id = event.entries[0]!;
            const fold = running.get(id);
            if (fold === undefined) continue;
            replayAnchor(fold.state, fold.events, event.check.at.path, event.check.value, event.field);
            append(id, {ev: event, applied: true}, []);
            continue;
        }
        const point: Point = {rank: event.rank, tie: "", inclusive: false};
        const clean = event.entries.filter((id) => !dirty.has(id) && world.entries.get(id)?.deleted !== true && world.entries.has(id));
        const state: FoldState = {entries: new Map(), events: new Map(), incomplete: new Map()};
        for (const id of event.entries) {
            const fold = dirty.has(id) ? running.get(id) : base === null ? undefined : foldBefore(base, world, registry, id, point);
            if (fold === undefined) continue;
            state.entries.set(id, fold.state);
            for (const [path, list] of fold.events) state.events.set(addressKey({entry: id, path}), [...list]);
        }
        const result = applyChange(state, event.change, context);
        const previous = base?.outcomes.get(event.change.id);
        if (clean.length > 0 && !sameJson(result, previous)) {
            // 结果变了：干净条目在这条变更之前的状态没变，从这里起把它们接成脏条目。
            for (const id of clean) makeDirty(id, point);
        }
        outcomes.set(event.change.id, result);
        for (const id of event.entries) {
            if (!dirty.has(id)) continue;
            const fold = running.get(id)!;
            const next = state.entries.get(id);
            if (next !== undefined) fold.state = next;
            const prefix = `${id}\u0000`;
            for (const [key, list] of state.events) if (key.startsWith(prefix)) fold.events.set(key.slice(prefix.length), list);
            append(id, {ev: event, applied: result.applied}, state.incomplete.get(id) ?? []);
        }
    }
    return {snapshot: {events, outcomes, timelines}, recomputed, dirtiedAt};
}

function foldBefore(snapshot: Snapshot, world: EngineInputs["world"], registry: ComponentRegistry, id: string, point: Point): MutableFold | undefined {
    const entry = world.entries.get(id);
    const timeline = snapshot.timelines.get(id);
    if (entry === undefined || entry.deleted === true) return undefined;
    if (timeline === undefined) return initialFold(entry);
    const count = countBefore(timeline, point);
    return count === 0 ? initialFold(entry) : foldThrough(timeline, entry, registry, count - 1);
}
