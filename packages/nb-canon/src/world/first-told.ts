/**
 * 第一次讲到时排先后（docs/specs/canon/revisions.md 输出 27，ADR 0073 决策 2）。
 *
 * 一次写入让一条变更有了第一条正文或细纲讲述、而它没有先后时，在这里排：首选位置是它所在线（L）的讲述主序上、讲述顺序排在这条
 * 新讲述之前的讲述所讲的变更里先后最晚那一条的紧后面；再按前因、参与者的出场点、子线切口（下界）与后果（上界）夹到合法范围里。
 *
 * 几条变更同一次排时按各自新讲述的讲述顺序依次排，后排的看得到先排的键。算法只在候选世界上算一次主序，再按讲述顺序扫一遍，
 * 维护“扫到此处为止主序讲述所讲变更里最晚的键”；先排的拍紧接在这个最大值之后，等于接在主序末尾，所以最大值直接换成它的键。
 * 夹到边界的拍可能不在主序上（或让主序换了一条最长串）：这时丢掉各线缓存的主序，对之后的部分重算（少见，不进热路径）。
 * `placeFirstToldNaive` 是“每排一拍就整份重算主序”的朴素实现，性质测试拿它对照；两者不同时以朴素实现为准。
 */

import {compareIds} from "../core/ids";
import {MAX_REQUEST_OBJECTS} from "../core/limits";
import type {ChapterOrder} from "../core/position";
import type {StoryChange, Telling, WriteRequest} from "../core/schema";
import type {WorldData} from "../engine/types";
import {involvedEntries} from "../engine/events";
import {lineTable, MAIN_LINE, type LineTable} from "../lines/table";
import {KeyIndex} from "../order/key-index";
import {timeGroups} from "../order/groups";
import {mainOrder} from "../order/main-order";
import {placeInGap, type Rekeyed} from "../order/rekey";
import {otherGroupOfSameDecision} from "./certainty";
import {keyIndexOf} from "./landing";

export interface FirstToldInput {
    /** 候选世界：这次请求写好、待排的拍还没有键。 */
    readonly data: WorldData;
    readonly order: ChapterOrder;
    /** 待排的变更 id（有第一条讲述、没有先后的）。 */
    readonly pending: readonly string[];
    /** 这次修订已改的对象数：重键要改的条数加上它不能超过 `MAX_REQUEST_OBJECTS`。 */
    readonly changed: number;
}

export interface FirstToldResult {
    /** 排上的变更 → 最终的键（后来被别的排位重键过的取最后的）。 */
    readonly keys: ReadonlyMap<string, string>;
    /** 别的已有变更（不是待排的）换了键：`from` 是排之前的键，`to` 是最后的键。 */
    readonly rekeyed: readonly Rekeyed[];
    readonly unplaced: readonly {readonly change: string; readonly reason: "no-legal-position" | "chapter-not-in-order"}[];
    /** 键用尽、或重键会让修订超出对象上限。 */
    readonly exhausted: string | null;
}

/** 一条讲述在讲述顺序里的位置。 */
interface Tuple {
    readonly chapter: number;
    readonly order: number;
    readonly id: string;
}

const compareTuples = (a: Tuple, b: Tuple): number => a.chapter - b.chapter || a.order - b.order || compareIds(a.id, b.id);

const counts = (telling: Telling): boolean => (telling.source === "chapter" || telling.source === "outline") && telling.edge === undefined && telling.chapter !== undefined;

/** 一条线的讲述主序扫描用的数据：主序上的讲述（按讲述顺序）与到每一条为止键最晚的变更。 */
interface LineState {
    readonly tuples: readonly Tuple[];
    readonly latest: readonly string[];
    /** 这条线视图里最小的键所属的变更（线视图的最前面）；视图里没有键时为 undefined。 */
    readonly first: string | undefined;
    /** 排在这条线上的拍已经排上的键里最晚的变更（按讲述顺序，它们都在后面要排的讲述之前）。 */
    placedLatest: string | undefined;
}

/**
 * 这次请求写的、要排先后的变更：写完以后没有先后，有第一条正文或细纲讲述（读取位置讲述不算），而写入前一条也没有。
 * 请求给了 `at`（预解析换成的键也一样）的不排。
 */
export function firstToldPending(before: WorldData, after: WorldData, request: WriteRequest): string[] {
    const pending: string[] = [];
    for (const put of request.puts) {
        if (put.ref.kind !== "change" || put.after === null) continue;
        const change = after.changes.get(put.ref.id);
        if (change === undefined || change.at !== undefined || !change.told.some(counts)) continue;
        if (before.changes.get(put.ref.id)?.told.some(counts) === true) continue;
        pending.push(put.ref.id);
    }
    return pending;
}

class Placer {
    readonly #data: WorldData;
    readonly #order: ChapterOrder;
    readonly #table: LineTable;
    #index: KeyIndex;
    /** 已排上的与被重键的变更的当前键；其余取数据里的。 */
    readonly #keys = new Map<string, string>();
    readonly #placed = new Set<string>();
    readonly #rekeyed = new Map<string, {from: string; to: string}>();
    readonly #states = new Map<string, LineState>();
    readonly #consequents = new Map<string, string[]>();
    #changed: number;

    constructor(input: FirstToldInput, private readonly naive: boolean) {
        this.#data = input.data;
        this.#order = input.order;
        this.#table = lineTable(input.data, input.order);
        this.#index = keyIndexOf(input.data);
        this.#changed = input.changed;
        for (const change of input.data.changes.values()) for (const cause of change.causedBy ?? []) {
            const list = this.#consequents.get(cause.change);
            if (list === undefined) this.#consequents.set(cause.change, [change.id]);
            else list.push(change.id);
        }
    }

    keyOf(id: string): string | undefined {
        return this.#keys.get(id) ?? this.#data.changes.get(id)?.at;
    }

    lineOf(change: StoryChange): string {
        return change.line ?? MAIN_LINE;
    }

    /** 这条变更第一条讲述在讲述顺序里的位置；章都不在章序里时为 null。 */
    #firstTelling(change: StoryChange): Tuple | null {
        let best: Tuple | null = null;
        for (const telling of change.told) {
            if (!counts(telling)) continue;
            const chapter = this.#order.index(telling.chapter!);
            if (chapter === undefined) continue;
            const tuple = {chapter, order: telling.order ?? 0, id: telling.id};
            if (best === null || compareTuples(tuple, best) < 0) best = tuple;
        }
        return best;
    }

    /** 线 L 视图里的变更（带上已排上的键）。 */
    #view(line: string): Map<string, StoryChange> {
        const view = new Map<string, StoryChange>();
        for (const [id, change] of this.#data.changes) {
            if (!this.#table.visible(line, id)) continue;
            const key = this.#keys.get(id);
            view.set(id, key === undefined || key === change.at ? change : {...change, at: key});
        }
        return view;
    }

    #stateOf(line: string): LineState {
        const cached = this.#states.get(line);
        if (cached !== undefined) return cached;
        const view = this.#view(line);
        const main = mainOrder(view, this.#order, timeGroups(view));
        const owners = new Map<string, StoryChange>();
        for (const change of view.values()) for (const telling of change.told) owners.set(telling.id, change);
        const tuples: Tuple[] = [];
        const latest: string[] = [];
        let best: StoryChange | undefined;
        for (const tellingId of main.main) {
            const change = owners.get(tellingId)!;
            const telling = change.told.find((candidate) => candidate.id === tellingId)!;
            tuples.push({chapter: this.#order.index(telling.chapter!)!, order: telling.order ?? 0, id: telling.id});
            if (best === undefined || change.at! > best.at!) best = change;
            latest.push(best.id);
        }
        let first: StoryChange | undefined;
        for (const change of view.values()) if (change.at !== undefined && (first === undefined || change.at < first.at!)) first = change;
        const state: LineState = {tuples, latest, first: first?.id, placedLatest: undefined};
        this.#states.set(line, state);
        return state;
    }

    /** 首选位置的“前一拍”：主序上、讲述顺序在 `tuple` 之前的讲述所讲变更里键最晚的；没有时为 undefined（线视图的最前面）。 */
    #preferredAfter(line: string, tuple: Tuple): string | undefined {
        const state = this.#stateOf(line);
        let low = 0;
        let high = state.tuples.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (compareTuples(state.tuples[middle]!, tuple) < 0) low = middle + 1;
            else high = middle;
        }
        const fromMain = low === 0 ? undefined : state.latest[low - 1];
        const placed = state.placedLatest;
        if (fromMain === undefined) return placed;
        if (placed === undefined) return fromMain;
        return this.keyOf(placed)! > this.keyOf(fromMain)! ? placed : fromMain;
    }

    /** 范围的下界与上界：键（当前的）；没有时为 undefined。 */
    #bounds(change: StoryChange, line: string): {lower: string | undefined; upper: string | undefined} {
        let lower: string | undefined;
        const raise = (key: string | undefined) => {
            if (key !== undefined && (lower === undefined || key > lower)) lower = key;
        };
        // 同一条决策里不同组的候选之间不比先后（model.md 输出 48）。
        for (const cause of change.causedBy ?? []) if (this.#table.visible(line, cause.change) && !otherGroupOfSameDecision(this.#data.decisions, cause.change, change.id)) raise(this.keyOf(cause.change));
        for (const entryId of involvedEntries(change)) {
            const appears = this.#data.entries.get(entryId)?.appears;
            if (appears !== undefined && appears.kind !== "initial") raise(this.keyOf(appears.change));
        }
        if (line !== MAIN_LINE) {
            const cut = this.#table.lines.get(line)?.fork.fork.cut;
            if (cut !== undefined) raise(this.keyOf(cut));
        }
        let upper: string | undefined;
        for (const id of this.#consequents.get(change.id) ?? []) {
            if (!this.#table.visible(line, id) || otherGroupOfSameDecision(this.#data.decisions, change.id, id)) continue;
            const key = this.keyOf(id);
            if (key !== undefined && (upper === undefined || key < upper)) upper = key;
        }
        return {lower, upper};
    }

    /** 线视图的最前面的空隙：全书里排在它最小键之前；视图里没有键时，主线排在全书最后，子线排在切口之后。 */
    #frontGap(line: string): {lo: string | null; hi: string | null} {
        const state = this.#stateOf(line);
        if (line !== MAIN_LINE) {
            const cut = this.#table.lines.get(line)?.fork.fork.cut;
            const key = cut === undefined ? undefined : this.keyOf(cut);
            if (key !== undefined) return {lo: key, hi: this.#index.next(key)};
        }
        const first = state.first === undefined ? undefined : this.keyOf(state.first);
        if (first !== undefined) return {lo: this.#index.prev(first), hi: first};
        const last = this.#index.size === 0 ? null : this.#index.at(this.#index.size - 1)![0];
        return {lo: last, hi: null};
    }

    /** 先排一条变更：返回 null 成功，或没排上的原因、或键用尽。 */
    place(id: string): {unplaced: "no-legal-position" | "chapter-not-in-order"} | {exhausted: string} | null {
        const change = this.#data.changes.get(id)!;
        const tuple = this.#firstTelling(change);
        if (tuple === null) return {unplaced: "chapter-not-in-order"};
        const line = this.lineOf(change);
        if (this.naive) this.#states.clear();
        const {lower, upper} = this.#bounds(change, line);
        if (lower !== undefined && upper !== undefined && lower >= upper) return {unplaced: "no-legal-position"};
        const before = this.#preferredAfter(line, tuple);
        const anchor = before === undefined ? undefined : this.keyOf(before);
        let gap: {lo: string | null; hi: string | null};
        let clamped = false;
        if (upper !== undefined && anchor !== undefined && anchor >= upper) {
            gap = {lo: this.#index.prev(upper), hi: upper};
            clamped = true;
        } else if (lower !== undefined && (anchor === undefined || anchor < lower)) {
            gap = {lo: lower, hi: this.#index.next(lower)};
            clamped = true;
        } else if (anchor !== undefined) gap = {lo: anchor, hi: this.#index.next(anchor)};
        else gap = this.#frontGap(line);
        const placed = placeInGap(this.#index, gap.lo, gap.hi, 1, {changed: this.#changed});
        if (placed === "order-exhausted") return {exhausted: "no room left between the neighbouring order keys"};
        const removed: [string, string][] = [];
        const added: [string, string][] = [];
        for (const item of placed.rekeyed) {
            removed.push([item.from, item.id]);
            added.push([item.to, item.id]);
            this.#keys.set(item.id, item.to);
            if (!this.#placed.has(item.id)) {
                const known = this.#rekeyed.get(item.id);
                if (known === undefined) this.#changed += 1;
                this.#rekeyed.set(item.id, {from: known?.from ?? item.from, to: item.to});
            }
        }
        const key = placed.keys[0]!;
        added.push([key, id]);
        this.#keys.set(id, key);
        this.#placed.add(id);
        this.#index = this.#index.updated(removed, added);
        this.#changed += 1;
        if (this.#changed > MAX_REQUEST_OBJECTS) return {exhausted: "re-keying would change too many objects in one revision"};
        const state = this.#states.get(line);
        if (clamped) this.#states.clear();
        else if (state !== undefined) state.placedLatest = id;
        // 别的线的视图里可能也有这一拍：它们的缓存不再可信。
        for (const other of [...this.#states.keys()]) if (other !== line) this.#states.delete(other);
        return null;
    }

    result(unplaced: FirstToldResult["unplaced"], exhausted: string | null): FirstToldResult {
        const keys = new Map<string, string>();
        for (const id of this.#placed) keys.set(id, this.#keys.get(id)!);
        const rekeyed: Rekeyed[] = [];
        for (const [id, {from, to}] of this.#rekeyed) if (from !== to) rekeyed.push({id, from, to});
        return {keys, rekeyed, unplaced, exhausted};
    }

    /** 待排的变更按各自新讲述的讲述顺序排好。 */
    orderOf(pending: readonly string[]): string[] {
        const items = pending.map((id) => ({id, tuple: this.#firstTelling(this.#data.changes.get(id)!)}));
        // 章不在章序里的排不上，放在最后一起报。
        return items.sort((a, b) => (a.tuple === null ? 1 : b.tuple === null ? -1 : compareTuples(a.tuple, b.tuple)) || compareIds(a.id, b.id)).map((item) => item.id);
    }
}

function run(input: FirstToldInput, naive: boolean): FirstToldResult {
    const placer = new Placer(input, naive);
    const unplaced: {change: string; reason: "no-legal-position" | "chapter-not-in-order"}[] = [];
    for (const id of placer.orderOf(input.pending)) {
        const outcome = placer.place(id);
        if (outcome === null) continue;
        if ("exhausted" in outcome) return placer.result(unplaced, outcome.exhausted);
        unplaced.push({change: id, reason: outcome.unplaced});
    }
    return placer.result(unplaced, null);
}

export function placeFirstTold(input: FirstToldInput): FirstToldResult {
    return run(input, false);
}

/** 朴素实现：每排一拍就整份重算主序。只给性质测试对照用。 */
export function placeFirstToldNaive(input: FirstToldInput): FirstToldResult {
    return run(input, true);
}
