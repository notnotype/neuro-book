/**
 * 因只能早于果（docs/specs/canon/revisions.md 输出 28）：写入以后，这次新写或改绑的因果边、或端点的先后、所在线、“同时”说法
 * 这次变了的因果边，前因的先后不早于后果就是倒置；本能力按“一个前因的挪动组”把后果一组整体挪到前因紧后面。
 *
 * 一次写入的步骤：先挪一遍（本能力的挪动），再按 `adjust.follow` 逐项挪，再挪一遍。两遍挪到的变更合起来是“本能力要挪的变更”，
 * 与写入者带的 `adjust.moves` 比；`follow` 挪的由写入者负责，不比。这里只算，不改世界：调用方拿结果再做拒收与落笔。
 *
 * 挪动只往后挪：组里收全了不晚于前因的后果，所以挪完不产生新的倒置，每一轮去掉一个前因的全部倒置，必然结束。
 */

import type {ChapterOrder} from "../core/position";
import type {StoryChange, WriteRequest} from "../core/schema";
import {sameJson} from "../core/stable-json";
import type {WorldData} from "../engine/types";
import {lineTable, MAIN_LINE, type LineTable} from "../lines/table";
import {timeGroups, type TimeGroups} from "../order/groups";
import type {KeyIndex} from "../order/key-index";
import {placeInGap, type Rekeyed} from "../order/rekey";
import {otherGroupOfSameDecision} from "./certainty";
import {keyIndexOf} from "./landing";
import type {Problem} from "./world";

export interface Edge {
    readonly cause: string;
    readonly effect: string;
}

export interface CausalOrderInput {
    /** 候选世界：这次请求写好、先后都排好。 */
    readonly data: WorldData;
    /** 写入前的世界。 */
    readonly before: WorldData;
    readonly order: ChapterOrder;
    /** 这次要校验的变更（请求写的、第一次讲到时排上的）：先后、线、说法、前因变了的由它们找出要查的边。 */
    readonly candidates: readonly string[];
    /** 这次修订已改的对象数：挪动与重键要改的条数加上它不能超过上限。 */
    readonly changed: number;
    readonly adjust: WriteRequest["adjust"];
}

export interface Moved {
    readonly change: string;
    readonly from: string | undefined;
    readonly to: string;
}

export interface CausalOrderResult {
    /** 第一遍挪动之前的倒置的边。 */
    readonly inversions: readonly Edge[];
    /** 本能力要挪的变更（两遍合起来），按最后的键排。 */
    readonly auto: readonly string[];
    /** 本能力挪的与 `follow` 挪的，最后的键。 */
    readonly moved: readonly Moved[];
    /** 只因挪动重键换了键的别的变更。 */
    readonly rekeyed: readonly Rekeyed[];
    /** `adjust.follow` 写得不对的地方（`invalid-at`）。 */
    readonly problems: readonly Problem[];
    /** 要挪的变更里分叉的切口、触发处或结束点。 */
    readonly forkAnchors: readonly string[];
    /** 键用尽、或会让修订超过对象上限。 */
    readonly exhausted: string | null;
}

class Mover {
    readonly data: WorldData;
    readonly before: WorldData;
    readonly table: LineTable;
    readonly groups: TimeGroups;
    index: KeyIndex;
    /** 挪过或重键过的变更的当前键。 */
    readonly keys = new Map<string, string>();
    /** 这些变更第一次被挪动前的键（没有键时不记）。 */
    readonly origin = new Map<string, string | undefined>();
    readonly auto = new Set<string>();
    readonly followed = new Set<string>();
    /** 已算进这次修订的对象数的变更（挪过的与重键的）。 */
    readonly counted = new Set<string>();
    changed: number;
    exhausted: string | null = null;
    #reverse: Map<string, string[]> | undefined;
    #members: Map<string, string[]> | undefined;

    constructor(private readonly input: CausalOrderInput) {
        this.data = input.data;
        this.before = input.before;
        this.table = lineTable(input.data, input.order);
        this.groups = timeGroups(input.data.changes);
        this.index = keyIndexOf(input.data);
        this.changed = input.changed;
    }

    keyOf(id: string): string | undefined {
        return this.keys.get(id) ?? this.data.changes.get(id)?.at;
    }

    lineOf(change: StoryChange): string {
        return change.line ?? MAIN_LINE;
    }

    /** 谁以它为前因：全书的反向表只在要找已有变更的后果时才扫一遍。 */
    consequentsOf(id: string): readonly string[] {
        if (this.before.changes.has(id)) {
            if (this.#reverse === undefined) {
                this.#reverse = new Map();
                for (const change of this.data.changes.values()) for (const cause of change.causedBy ?? []) {
                    const list = this.#reverse.get(cause.change);
                    if (list === undefined) this.#reverse.set(cause.change, [change.id]);
                    else list.push(change.id);
                }
            }
            return this.#reverse.get(id) ?? [];
        }
        // 新建的变更：只有这次写的变更能以它为前因。
        return this.input.candidates.filter((other) => this.data.changes.get(other)?.causedBy?.some((cause) => cause.change === id) === true);
    }

    membersOf(id: string): readonly string[] {
        const root = this.groups.groupOf(id);
        if (root === undefined) return [];
        if (this.#members === undefined) {
            this.#members = new Map();
            for (const change of this.data.changes.values()) {
                const group = this.groups.groupOf(change.id);
                if (group === undefined) continue;
                const list = this.#members.get(group);
                if (list === undefined) this.#members.set(group, [change.id]);
                else list.push(change.id);
            }
        }
        return this.#members.get(root) ?? [];
    }

    /** 普通的、先后可比的边：两端都有先后；前因在后果所在线的视图里；不在同一同时组。 */
    comparable(edge: Edge): boolean {
        const cause = this.data.changes.get(edge.cause);
        const effect = this.data.changes.get(edge.effect);
        if (cause === undefined || effect === undefined || this.keyOf(edge.cause) === undefined || this.keyOf(edge.effect) === undefined) return false;
        if (!this.table.visible(this.lineOf(effect), edge.cause)) return false;
        // 同一条决策里不同组的候选之间不比先后（model.md 输出 48）。
        if (otherGroupOfSameDecision(this.data.decisions, edge.cause, edge.effect)) return false;
        const group = this.groups.groupOf(edge.cause);
        return group === undefined || group !== this.groups.groupOf(edge.effect);
    }

    inverted(edge: Edge): boolean {
        return this.comparable(edge) && this.keyOf(edge.cause)! >= this.keyOf(edge.effect)!;
    }

    /** 这次要查的边：新写或改绑的边，与端点的先后、线、说法变了的变更的全部边。 */
    edgesToCheck(): Edge[] {
        const edges: Edge[] = [];
        const seen = new Set<string>();
        const add = (cause: string, effect: string) => {
            const key = `${cause}\u0000${effect}`;
            if (seen.has(key)) return;
            seen.add(key);
            edges.push({cause, effect});
        };
        for (const id of this.input.candidates) {
            const now = this.data.changes.get(id);
            if (now === undefined) continue;
            const was = this.before.changes.get(id);
            const moved = was === undefined || was.at !== now.at || was.line !== now.line || !sameJson(was.when, now.when);
            const kept = new Set((was?.causedBy ?? []).map((cause) => cause.change));
            for (const cause of now.causedBy ?? []) if (moved || !kept.has(cause.change)) add(cause.change, id);
            if (moved) for (const effect of this.consequentsOf(id)) add(id, effect);
        }
        return edges;
    }

    /** 与这些变更相连的全部边（挪过以后重新查，追加的挪动可能造成新的倒置）。 */
    edgesAround(ids: Iterable<string>): Edge[] {
        const edges: Edge[] = [];
        const seen = new Set<string>();
        for (const id of ids) {
            const change = this.data.changes.get(id);
            if (change === undefined) continue;
            const around: Edge[] = [...(change.causedBy ?? []).map((cause) => ({cause: cause.change, effect: id})), ...this.consequentsOf(id).map((effect) => ({cause: id, effect}))];
            for (const edge of around) {
                const key = `${edge.cause}\u0000${edge.effect}`;
                if (seen.has(key)) continue;
                seen.add(key);
                edges.push(edge);
            }
        }
        return edges;
    }

    /** 一个前因的挪动组：从倒置的后果起沿后果的方向走，带上同时组成员，只收先后不晚于前因的。 */
    #groupFor(cause: string, seeds: readonly string[]): string[] {
        const limit = this.keyOf(cause)!;
        const found = new Set<string>();
        const stack = [...seeds];
        while (stack.length > 0) {
            const id = stack.pop()!;
            if (found.has(id) || id === cause) continue;
            const key = this.keyOf(id);
            if (key === undefined || key > limit) continue;
            found.add(id);
            stack.push(...this.membersOf(id));
            for (const effect of this.consequentsOf(id)) {
                const target = this.data.changes.get(effect);
                if (target !== undefined && this.table.visible(this.lineOf(target), id)) stack.push(effect);
            }
        }
        return [...found].sort((a, b) => (this.keyOf(a)! < this.keyOf(b)! ? -1 : 1));
    }

    /** 全书里比 `key` 大、不在 `skip` 里的最小键。 */
    #nextOutside(key: string, skip: ReadonlySet<string>): string | null {
        let next = this.index.next(key);
        while (next !== null && skip.has(this.index.holder(next)!)) next = this.index.next(next);
        return next;
    }

    /** 把 `ids` 按给定的先后整体放到 `anchor` 紧后面。 */
    #place(ids: readonly string[], anchor: string): boolean {
        const skip = new Set(ids);
        const after = this.keyOf(anchor)!;
        const placed = placeInGap(this.index, after, this.#nextOutside(after, skip), ids.length, {exclude: skip, changed: this.changed});
        if (placed === "order-exhausted") {
            this.exhausted = "no room left between the neighbouring order keys, or the revision would change too many objects";
            return false;
        }
        const removed: [string, string][] = [];
        const added: [string, string][] = [];
        const count = (id: string) => {
            if (this.counted.has(id)) return;
            this.counted.add(id);
            this.changed += 1;
        };
        for (const item of placed.rekeyed) {
            removed.push([item.from, item.id]);
            added.push([item.to, item.id]);
            if (!this.origin.has(item.id)) this.origin.set(item.id, item.from);
            this.keys.set(item.id, item.to);
            count(item.id);
        }
        for (const [position, id] of ids.entries()) {
            const old = this.keyOf(id);
            if (old !== undefined) removed.push([old, id]);
            const key = placed.keys[position]!;
            added.push([key, id]);
            if (!this.origin.has(id)) this.origin.set(id, old);
            this.keys.set(id, key);
            count(id);
        }
        this.index = this.index.updated(removed, added);
        return true;
    }

    /** 挪一遍：反复取此刻还有倒置的前因里先后最早的，挪它的组。 */
    run(edges: readonly Edge[]): void {
        // 每一轮至少去掉一个前因的倒置，轮数不会超过边数；这里的上限只防坏数据让它不停。
        for (let round = 0; round <= edges.length; round += 1) {
            const bad = edges.filter((edge) => this.inverted(edge));
            if (bad.length === 0 || this.exhausted !== null) return;
            let first = bad[0]!.cause;
            for (const edge of bad) if (this.keyOf(edge.cause)! < this.keyOf(first)!) first = edge.cause;
            const group = this.#groupFor(first, bad.filter((edge) => edge.cause === first).map((edge) => edge.effect));
            if (group.length === 0 || !this.#place(group, first)) return;
            for (const id of group) this.auto.add(id);
        }
    }

    follow(ids: readonly string[], after: string): boolean {
        if (!this.#place(ids, after)) return false;
        for (const id of ids) this.followed.add(id);
        return true;
    }
}

export function planCausalOrder(input: CausalOrderInput): CausalOrderResult {
    const mover = new Mover(input);
    const edges = mover.edgesToCheck();
    const inversions = edges.filter((edge) => mover.inverted(edge));
    mover.run(edges);
    const problems: Problem[] = [];
    const follow = input.adjust?.follow ?? [];
    if (mover.exhausted === null && follow.length > 0) {
        for (const [index, item] of follow.entries()) {
            const path = `adjust.follow[${String(index)}]`;
            const bad = (id: string, message: string) => problems.push({code: "invalid-at", ref: {kind: "change", id}, path, message});
            if (new Set(item.changes).size !== item.changes.length) bad(item.after, "follow lists the same change twice");
            if (item.changes.includes(item.after)) bad(item.after, "follow places a change after itself");
            for (const id of [...item.changes, item.after]) if (mover.keyOf(id) === undefined) bad(id, `change "${id}" does not exist or has no order`);
        }
        if (problems.length === 0) {
            for (const item of follow) if (!mover.follow(item.changes, item.after)) break;
            if (mover.exhausted === null) mover.run(mover.edgesAround(mover.followed));
        }
    }
    const touched = [...mover.auto, ...mover.followed];
    const anchors = new Set<string>();
    if (touched.length > 0) {
        for (const change of input.data.changes.values()) {
            if (change.fork === undefined) continue;
            for (const id of [change.fork.cut, change.fork.trigger, change.fork.endAt]) if (id !== undefined) anchors.add(id);
        }
    }
    const final = (id: string): string => mover.keyOf(id)!;
    const moved: Moved[] = [...new Set(touched)].sort((a, b) => (final(a) < final(b) ? -1 : 1)).map((change) => ({change, from: mover.origin.get(change) ?? undefined, to: final(change)}));
    const rekeyed: Rekeyed[] = [];
    for (const [id, to] of mover.keys) {
        if (mover.auto.has(id) || mover.followed.has(id)) continue;
        const from = mover.origin.get(id);
        if (from !== undefined && from !== to) rekeyed.push({id, from, to});
    }
    return {
        inversions,
        auto: [...mover.auto].sort((a, b) => (final(a) < final(b) ? -1 : 1)),
        moved,
        rekeyed,
        problems,
        forkAnchors: [...new Set(touched)].filter((id) => anchors.has(id)),
        exhausted: mover.exhausted,
    };
}
