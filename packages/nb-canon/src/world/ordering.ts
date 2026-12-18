/**
 * 写入请求里的先后位置（docs/specs/canon/revisions.md 输出 26）：把 `at` 的相对写法（`{after}`、`{before}`、`{edge}`）在形状校验之前
 * 换成键。这一步不碰世界：产出换过键的请求，以及局部重键让哪些别的变更换了键（`rekeyed`）。
 *
 * 邻居在全书键序里找（键空间是全书一个，见 `order/key-index.ts`）；`{edge}` 按变更所在线的视图取最前、最后。同一个空隙里的几项
 * 按 `puts` 的先后一起生成：先写的在前。生成走 `order/rekey.ts`，同一空隙一再插入导致键变长时，那里局部重键。
 */

import {lineTable, MAIN_LINE} from "../lines/table";
import type {ChapterOrder} from "../core/position";
import type {RelativeAt, WriteRequest} from "../core/schema";
import type {WorldData} from "../engine/types";
import {isValidKey} from "../order/key-format";
import {KeyIndex} from "../order/key-index";
import {placeInGap, type Rekeyed} from "../order/rekey";
import {MAX_REQUEST_OBJECTS} from "../core/limits";
import {keyIndexOf} from "./landing";
import type {Problem} from "./world";

export interface Preresolved {
    readonly request: WriteRequest;
    /** 局部重键改到的、不在这次请求里的已有变更（同一条只记一次，`from` 是写入前的键，`to` 是最后的键）。 */
    readonly rekeyed: readonly Rekeyed[];
}

type Gap = {readonly lo: string | null; readonly hi: string | null};

interface Pending {
    readonly putIndex: number;
    readonly id: string;
    readonly line: string;
    readonly spec: RelativeAt;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 请求里这个 put 写的变更；删除（`after` 为 null）与不是变更的返回 undefined。 */
function writtenChange(put: WriteRequest["puts"][number]): Record<string, unknown> | undefined {
    return put.ref.kind === "change" && isRecord(put.after) ? put.after : undefined;
}

function relativeProblem(spec: unknown): string | null {
    if (!isRecord(spec)) return "at must be an order key or one of {after}, {before}, {edge}";
    const keys = Object.keys(spec);
    if (keys.length !== 1) return "a relative at has exactly one of after, before, edge";
    if (keys[0] === "edge") return spec.edge === "start" || spec.edge === "end" ? null : 'edge must be "start" or "end"';
    if ((keys[0] === "after" || keys[0] === "before") && typeof spec[keys[0]] === "string") return null;
    return "a relative at has exactly one of after, before, edge";
}

/**
 * `ids` 是临时 id 到正式 id 的对照；`data` 是写入前的世界。请求里没有相对写法时原样返回（热路径）。
 * 失败给校验问题：`invalid-at`（写法不对、锚点没有先后或不存在、成环）与 `order-exhausted`（键用尽，或重键会让修订超出对象上限）。
 */
export function preresolveOrder(data: WorldData, order: ChapterOrder, request: WriteRequest, ids: Readonly<Record<string, string>>): Preresolved | {readonly problems: Problem[]} {
    const pending: Pending[] = [];
    const problems: Problem[] = [];
    for (const [putIndex, put] of request.puts.entries()) {
        const change = writtenChange(put);
        if (change === undefined || change.at === undefined || typeof change.at === "string") continue;
        const reason = relativeProblem(change.at);
        if (reason !== null) {
            problems.push({code: "invalid-at", ref: put.ref, path: "at", message: reason});
            continue;
        }
        pending.push({putIndex, id: put.ref.id, line: typeof change.line === "string" ? change.line : MAIN_LINE, spec: change.at as RelativeAt});
    }
    if (problems.length > 0) return {problems};
    if (pending.length === 0) return {request, rekeyed: []};

    const resolver = new Resolver(data, order, request, ids, pending);
    const failure = resolver.run();
    if (failure !== null) return {problems: failure};
    return resolver.result();
}

class Resolver {
    #index: KeyIndex;
    /** 变更 id 现在的键（含这次请求里写的、已排好的）；没有先后的不在里面。 */
    readonly #keys = new Map<string, string>();
    /** 这次请求里写的变更 id：它们的键直接换在请求里，不算“别的变更被重键”。 */
    readonly #written = new Set<string>();
    readonly #rekeyed = new Map<string, {from: string; to: string}>();
    #renames = new Map<string, string>();
    /** 这次修订改到的对象个数（请求里的 + 被重键的），传给 `placeInGap` 判 2000 的上限。 */
    #touched: number;
    readonly #extents = new Map<string, {readonly min: string; readonly max: string} | null>();

    constructor(
        private readonly data: WorldData,
        private readonly order: ChapterOrder,
        private readonly request: WriteRequest,
        private readonly ids: Readonly<Record<string, string>>,
        private readonly pending: readonly Pending[],
    ) {
        this.#index = keyIndexOf(data);
        for (const [id, change] of data.changes) if (change.at !== undefined) this.#keys.set(id, change.at);
        for (const put of request.puts) if (put.ref.kind === "change") this.#written.add(put.ref.id);
        this.#touched = request.puts.length;
        // 请求里直接写了键的变更先并进键序：它们是别的项的锚点，也占着它们的键。
        const removed: [string, string][] = [];
        const added: [string, string][] = [];
        for (const put of request.puts) {
            const change = writtenChange(put);
            if (change === undefined) continue;
            const id = put.ref.id;
            const old = this.#keys.get(id);
            const next = typeof change.at === "string" ? change.at : undefined;
            if (old === next) continue;
            if (old !== undefined) {
                removed.push([old, id]);
                this.#keys.delete(id);
            }
            if (next !== undefined) {
                added.push([next, id]);
                this.#keys.set(id, next);
            }
        }
        this.#index = this.#index.updated(removed, added);
    }

    /** 逐轮解析；返回 null 是成功。 */
    run(): Problem[] | null {
        const waiting = [...this.pending];
        const bad: Problem[] = [];
        // 请求里写了键、但键格式不对或被别的变更占着的：先后的计算看不了，直接报，不往下算。
        for (const put of this.request.puts) {
            const change = writtenChange(put);
            if (change === undefined || typeof change.at !== "string") continue;
            const key = change.at;
            const ref = put.ref;
            if (!isValidKey(key)) bad.push({code: "invalid-at", ref, path: "at", message: `"${key}" is not a valid order key`});
            else {
                const holder = this.#index.holder(key);
                if (holder !== undefined && holder !== put.ref.id) bad.push({code: "order-taken", ref, path: "at", message: `order key "${key}" is held by another change`});
            }
        }
        if (bad.length > 0) return bad;

        while (waiting.length > 0) {
            const ready: {item: Pending; gap: Gap; gapKey: string}[] = [];
            const rest: Pending[] = [];
            for (const item of waiting) {
                const gap = this.#gapOf(item);
                if (typeof gap === "string") return [{code: "invalid-at", ref: this.request.puts[item.putIndex]!.ref, path: "at", message: gap}];
                if (gap === null) rest.push(item);
                else ready.push({item, gap, gapKey: `${gap.lo ?? "\u0000"}|${gap.hi ?? "\u0000"}`});
            }
            if (ready.length === 0) {
                const first = rest[0]!;
                return [{code: "invalid-at", ref: this.request.puts[first.putIndex]!.ref, path: "at", message: "relative positions refer to each other in a cycle"}];
            }
            const groups = new Map<string, typeof ready>();
            for (const entry of ready) {
                const group = groups.get(entry.gapKey);
                if (group === undefined) groups.set(entry.gapKey, [entry]);
                else group.push(entry);
            }
            this.#renames = new Map();
            for (const group of groups.values()) {
                const failure = this.#place(group.map((entry) => entry.item), group[0]!.gap);
                if (failure !== null) return [failure];
            }
            waiting.length = 0;
            waiting.push(...rest);
        }
        return null;
    }

    /** 这一项现在放得下吗：返回空隙；锚点还在等别的项时为 null；锚点没有先后或不存在时给原因文字。 */
    #gapOf(item: Pending): Gap | string | null {
        const spec = item.spec;
        if ("edge" in spec) return this.#edgeGap(item.line, spec.edge);
        const target = "after" in spec ? spec.after : spec.before;
        const anchor = this.ids[target] ?? target;
        const key = this.#keys.get(anchor);
        if (key === undefined) {
            if (this.pending.some((other) => other.id === anchor)) return null;
            if (this.data.changes.has(anchor) || this.request.puts.some((put) => put.ref.kind === "change" && put.ref.id === anchor)) return `"${target}" has no order key to place relative to`;
            return `"${target}" does not exist`;
        }
        return "after" in spec ? {lo: key, hi: this.#index.next(key)} : {lo: this.#index.prev(key), hi: key};
    }

    /** 一条线最前、最后的键（线视图里的）；没有变更时为 null。 */
    #extent(line: string): {readonly min: string; readonly max: string} | null {
        const cached = this.#extents.get(line);
        if (cached !== undefined) return cached;
        const table = lineTable(this.data, this.order);
        let min: string | undefined;
        let max: string | undefined;
        for (const [id, key] of this.#keys) {
            if (!this.data.changes.has(id) || !table.visible(line, id)) continue;
            if (min === undefined || key < min) min = key;
            if (max === undefined || key > max) max = key;
        }
        const extent = min === undefined || max === undefined ? null : {min, max};
        this.#extents.set(line, extent);
        return extent;
    }

    #edgeGap(line: string, edge: "start" | "end"): Gap | string {
        const table = lineTable(this.data, this.order);
        if (line !== MAIN_LINE) {
            const entry = table.lines.get(line);
            if (entry === undefined) return `line "${line}" does not exist`;
            const cut = this.data.changes.get(entry.fork.fork.cut)?.at;
            if (cut === undefined) return `the cut of line "${line}" has no order key`;
            // 子线最前是切口之后；最后是这条线自己记录里最晚的，没有时也是切口之后。
            const own = this.#extent(line);
            const lo = edge === "start" || own === null || own.max < cut ? cut : own.max;
            return {lo, hi: this.#index.next(lo)};
        }
        const extent = this.#extent(MAIN_LINE);
        if (extent === null) {
            const last = this.#index.size === 0 ? null : this.#index.at(this.#index.size - 1)![0];
            return {lo: last, hi: null};
        }
        return edge === "start" ? {lo: this.#index.prev(extent.min), hi: extent.min} : {lo: extent.max, hi: this.#index.next(extent.max)};
    }

    #rename(key: string | null): string | null {
        let current = key;
        while (current !== null && this.#renames.has(current)) current = this.#renames.get(current)!;
        return current;
    }

    #place(items: readonly Pending[], gap: Gap): Problem | null {
        const lo = this.#rename(gap.lo);
        const hi = this.#rename(gap.hi);
        const placed = placeInGap(this.#index, lo, hi, items.length, {changed: this.#touched});
        const ref = this.request.puts[items[0]!.putIndex]!.ref;
        if (placed === "order-exhausted") return {code: "order-exhausted", ref, path: "at", message: "no room left between the neighbouring order keys"};
        const removed: [string, string][] = [];
        const added: [string, string][] = [];
        for (const item of placed.rekeyed) {
            removed.push([item.from, item.id]);
            added.push([item.to, item.id]);
            this.#renames.set(item.from, item.to);
            this.#keys.set(item.id, item.to);
            if (!this.#written.has(item.id)) {
                const known = this.#rekeyed.get(item.id);
                if (known === undefined) this.#touched += 1;
                this.#rekeyed.set(item.id, {from: known?.from ?? item.from, to: item.to});
            }
        }
        for (const [position, item] of items.entries()) {
            const key = placed.keys[position]!;
            added.push([key, item.id]);
            this.#keys.set(item.id, key);
        }
        this.#index = this.#index.updated(removed, added);
        if (this.#touched > MAX_REQUEST_OBJECTS) return {code: "order-exhausted", ref, path: "at", message: "re-keying would change too many objects in one revision"};
        return null;
    }

    result(): Preresolved {
        const puts = this.request.puts.map((put) => {
            const change = writtenChange(put);
            if (change === undefined) return put;
            const key = this.#keys.get(put.ref.id);
            const relative = typeof change.at !== "string" && change.at !== undefined;
            // 相对写法换成键；写了键的变更若被重键挪过，换成新的。
            if (!relative && (key === undefined || key === change.at)) return put;
            return {...put, after: {...change, ...(key === undefined ? {} : {at: key})}};
        });
        const rekeyed: Rekeyed[] = [];
        for (const [id, {from, to}] of this.#rekeyed) if (from !== to) rekeyed.push({id, from, to});
        return {request: {...this.request, puts}, rekeyed};
    }
}
