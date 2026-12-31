/**
 * 拍写入组合的共用纯函数：暂存表、写前引用清理、线拓扑与切口、因果闭包与先后边界、同时组离组、一场戏离场与散场。
 */

import {changeLine, compareIds, MAIN_LINE, resolveRecord, timeGroups} from "@notnotype/nb-canon/schema";
import type {CanonReadView, Decision, Entry, Mark, ObjectRef, PluginRecord, StoryChange, StoryChangeDraft, TellingDraft, WriteRequest} from "@notnotype/nb-canon/schema";

import {MARK_IDS, PALETTE_COLORS, RECORD_IDS} from "../../shared/declarations";
import type {PaletteColor} from "../../shared/declarations";
import {beatSceneIdOf, discardedBeatIds, tellingPerspectiveIdOf} from "./checks";
import {compareBeats, findOuterChain, recordMapOf, sceneSpansOnLine} from "./read";
import type {BeatComposeFailure, BeatComposeErrorCode, BeatPlace, BeatStatement, BeatWriteContext, LabelData, PerspectiveData, SimultaneousChangeNote} from "./types";

export const failCompose = (code: BeatComposeErrorCode | string, params?: Readonly<Record<string, unknown>>, kernelFailure?: unknown): BeatComposeFailure => ({
    ok: false,
    code,
    ...(params === undefined ? {} : {params}),
    ...(kernelFailure === undefined ? {} : {kernelFailure}),
});

/** UTF-16 码元截断（Spec 的长度限制均以 UTF-16 码元计）。 */
export function truncateUtf16(text: string, max: number): string {
    return text.length <= max ? text : text.slice(0, max);
}

/** 构造一条“同时”时间说法（起点对起点、间隔恰为零的 `after`；canon.model 输出 42）。 */
export function simultaneousStatement(ofId: string, quote?: string): BeatStatement {
    return {
        kind: "after",
        of: ofId,
        gap: {min: 0, max: 0, unit: "day"},
        ...(quote === undefined ? {} : {quote}),
        basis: {kind: "author"},
    };
}

/** 判断一条时间说法是否是“同时”说法（与内核 `order/groups.ts` 同判据）。 */
export function isSimultaneousStatement(stmt: BeatStatement): stmt is Extract<BeatStatement, {readonly of: string}> {
    if (stmt.kind !== "after") return false;
    if (stmt.edge !== undefined && stmt.edge !== "start") return false;
    const gap = stmt.gap;
    return gap !== undefined && !("word" in gap) && gap.min === 0 && gap.max === 0;
}

/** 从视图取某条剧情变更（不在或已删/不存在返回 null）。 */
export function getChange(view: CanonReadView, id: string): StoryChange | null {
    const obj = view.object({kind: "change", id}) as StoryChange | undefined;
    return obj ?? null;
}

/** 深拷贝一个可编辑的对象。 */
export function clone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}

/** 把 `StoryChange` 转为可编辑的 `StoryChangeDraft` 拷贝。 */
export function toChangeDraft(change: StoryChange): StoryChangeDraft {
    return clone(change) as unknown as StoryChangeDraft;
}

/**
 * 一次写入组合里的暂存表：多步逻辑（例如删拍同时退同时组、散场、清理待定决策）共用同一份暂存表，
 * 最后一次性输出去重且顺序稳定的 `WriteRequest["puts"]`。
 */
export class WriteStage {
    readonly #items = new Map<string, {readonly ref: ObjectRef; after: unknown}>();

    constructor(private readonly view: CanonReadView) {}

    private key(ref: ObjectRef): string {
        return `${ref.kind}:${ref.id}`;
    }

    change(id: string): StoryChangeDraft | null {
        const k = this.key({kind: "change", id});
        const hit = this.#items.get(k);
        if (hit !== undefined) return hit.after as StoryChangeDraft;
        const stored = getChange(this.view, id);
        if (stored === null) return null;
        const draft = toChangeDraft(stored);
        this.#items.set(k, {ref: {kind: "change", id}, after: draft});
        return draft;
    }

    putChange(id: string, draft: StoryChangeDraft): void {
        this.#items.set(this.key({kind: "change", id}), {ref: {kind: "change", id}, after: draft});
    }

    record(id: string): PluginRecord | null {
        const k = this.key({kind: "record", id});
        const hit = this.#items.get(k);
        if (hit !== undefined) return hit.after as PluginRecord;
        const stored = this.view.object({kind: "record", id}) as PluginRecord | undefined;
        if (stored === undefined) return null;
        const copy = clone(stored);
        this.#items.set(k, {ref: {kind: "record", id}, after: copy});
        return copy;
    }

    putRecord(id: string, record: PluginRecord): void {
        this.#items.set(this.key({kind: "record", id}), {ref: {kind: "record", id}, after: record});
    }

    decision(id: string): Decision | null {
        const k = this.key({kind: "decision", id});
        const hit = this.#items.get(k);
        if (hit !== undefined) return hit.after as Decision;
        const stored = this.view.object({kind: "decision", id}) as Decision | undefined;
        if (stored === undefined) return null;
        const copy = clone(stored);
        this.#items.set(k, {ref: {kind: "decision", id}, after: copy});
        return copy;
    }

    putDecision(id: string, decision: Decision): void {
        this.#items.set(this.key({kind: "decision", id}), {ref: {kind: "decision", id}, after: decision});
    }

    puts(): WriteRequest["puts"] {
        return [...this.#items.values()];
    }

    /** 正在改成什么样；还没动过它时为 null。只看不改：`change()` 会把它算进要写的里面。 */
    peek(id: string): StoryChangeDraft | null {
        return (this.#items.get(this.key({kind: "change", id}))?.after as StoryChangeDraft | undefined) ?? null;
    }

    /** 收下另一个组合函数算好的写入。里面有这里已经在改的对象时一样都不收，返回 false：两边都从库里那份改起，合不到一起。 */
    adopt(puts: WriteRequest["puts"]): boolean {
        if (puts.some((put) => this.#items.has(this.key(put.ref)))) return false;
        for (const put of puts) this.#items.set(this.key(put.ref), {ref: put.ref, after: put.after});
        return true;
    }
}

/* ---------- 写前引用清理（沿 mergedInto 解析并丢弃已删记录与已删条目） ---------- */

/** 检查一个条目在当前世界里是否存在且未删除。 */
export function isLiveEntry(view: CanonReadView, entryId: string): boolean {
    const entry = view.object({kind: "entry", id: entryId}) as Entry | undefined;
    return entry !== undefined && entry.deleted !== true;
}

/** 写前清理地点引用：条目不存在或已删除时返回 null。 */
export function cleanPlaceForWrite(view: CanonReadView, place: BeatPlace | null | undefined): BeatPlace | null {
    if (place === null || place === undefined) return null;
    if ("entry" in place) return isLiveEntry(view, place.entry) ? {entry: place.entry} : null;
    const trimmed = place.label.trim();
    return trimmed === "" ? null : {label: truncateUtf16(trimmed, 200)};
}

/** 写前解析单个记录引用（沿 `mergedInto`）；指向已删或不存在返回 null。支持同批临时 id（`tmp:` 直接保留）。 */
export function resolveLiveRecordId(view: CanonReadView, kind: string, id: string | null | undefined): string | null {
    if (id === null || id === undefined) return null;
    if (id.startsWith("tmp:")) return id;
    const map = recordMapOf(view, kind);
    const resolved = resolveRecord(map, id);
    return resolved.state !== "deleted" ? resolved.record.id : null;
}

/** 写前解析并去重标签 id 列表（丢弃已删标签）。 */
export function cleanLabelIdsForWrite(view: CanonReadView, ids: readonly string[]): string[] {
    const map = recordMapOf(view, RECORD_IDS.label);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const id of ids) {
        if (id.startsWith("tmp:")) {
            if (!seen.has(id)) {
                seen.add(id);
                out.push(id);
            }
            continue;
        }
        const resolved = resolveRecord(map, id);
        if (resolved.state === "deleted" || seen.has(resolved.record.id)) continue;
        seen.add(resolved.record.id);
        out.push(resolved.record.id);
    }
    return out;
}

/**
 * 写前清理一组拍标注（用于复制拍、重排/修改标注等）：
 * 沿 `mergedInto` 解析 `inScene`、`labels` 并丢弃已删记录；丢弃指向已删条目的 `where`。
 */
export function cleanBeatMarksForWrite(view: CanonReadView, marks: readonly Mark[] | undefined, options: {readonly dropInScene?: boolean} = {}): Mark[] {
    const out: Mark[] = [];
    for (const mark of marks ?? []) {
        if (mark.kind === MARK_IDS.inScene) {
            if (options.dropInScene === true) continue;
            const live = resolveLiveRecordId(view, RECORD_IDS.beatScene, typeof mark.scene === "string" ? mark.scene : null);
            if (live !== null) out.push({kind: MARK_IDS.inScene, version: 1, scene: live});
            continue;
        }
        if (mark.kind === MARK_IDS.labels) {
            const raw = Array.isArray(mark.labels) ? (mark.labels as unknown[]).filter((item): item is string => typeof item === "string") : [];
            const cleaned = cleanLabelIdsForWrite(view, raw);
            if (cleaned.length > 0) out.push({kind: MARK_IDS.labels, version: 1, labels: cleaned.slice(0, 20)});
            continue;
        }
        if (mark.kind === MARK_IDS.where) {
            const place = typeof mark.entry === "string" ? {entry: mark.entry} : typeof mark.label === "string" ? {label: mark.label} : null;
            const cleaned = cleanPlaceForWrite(view, place);
            if (cleaned !== null) out.push({kind: MARK_IDS.where, version: 1, ...cleaned});
            continue;
        }
        out.push(clone(mark));
    }
    return out;
}

/** 写前清理一条讲述的标注：把 `tellingPerspective` 沿 `mergedInto` 解析，已删则去掉。 */
export function cleanTellingMarksForWrite(view: CanonReadView, marks: readonly Mark[] | undefined): Mark[] {
    const out: Mark[] = [];
    for (const mark of marks ?? []) {
        if (mark.kind === MARK_IDS.tellingPerspective) {
            const live = resolveLiveRecordId(view, RECORD_IDS.perspective, typeof mark.perspective === "string" ? mark.perspective : null);
            if (live !== null) out.push({kind: MARK_IDS.tellingPerspective, version: 1, perspective: live});
            continue;
        }
        out.push(clone(mark));
    }
    return out;
}

/** 替换或删除某类标注（保留其余标注顺序）。 */
export function replaceMark(marks: readonly Mark[] | undefined, kind: string, next: Mark | null): Mark[] {
    const filtered = (marks ?? []).filter((mark) => mark.kind !== kind);
    if (next !== null) filtered.push(next);
    return filtered;
}

/** 设置草稿上的 `marks`（空数组时去掉字段以免多余空数组）。 */
export function setDraftMarks(target: {marks?: Mark[]}, marks: Mark[]): void {
    if (marks.length === 0) delete target.marks;
    else target.marks = marks;
}

/* ---------- 世界线拓扑与切口 ---------- */

/** 从 `line` 沿 `parent` 走到主线的路径（含自身与 `MAIN_LINE`）。 */
export function linePathToMain(view: CanonReadView, line: string): string[] {
    const byId = new Map(view.lines().map((item) => [item.id, item] as const));
    const path: string[] = [line];
    let current = line;
    const seen = new Set<string>([line]);
    while (current !== MAIN_LINE) {
        const info = byId.get(current);
        if (info === undefined || seen.has(info.parent)) break;
        seen.add(info.parent);
        path.push(info.parent);
        current = info.parent;
    }
    return path;
}

/** 获取某条子线自身的切口拍先后键（主线返回 null）。 */
export function lineCutKey(view: CanonReadView, line: string): string | null {
    if (line === MAIN_LINE) return null;
    const info = view.lines().find((item) => item.id === line);
    if (info === undefined) return null;
    const cut = getChange(view, info.cut);
    return cut?.at ?? null;
}

/** 检查一拍是不是任何一条线的切口、触发处或结束点（输出 5）。 */
export function isForkAnchorBeat(view: CanonReadView, beatId: string): boolean {
    for (const line of view.lines()) {
        if (line.cut === beatId || line.trigger === beatId) return true;
        const forkChange = getChange(view, line.fork);
        if (forkChange?.fork?.end === beatId) return true;
    }
    return false;
}

/**
 * 新建拍的归属线（输出 2）：
 * - 没给参照拍 -> 当前所看的线 `view.line`；
 * - 给参照拍 `anchor` -> 缺省归 `changeLine(anchor)`；
 * - 唯一例外：紧接在分叉切口之后建拍（`relation === "after"`），若从 `view.line` 通往主线的路径上有一条子线 `child`
 *   的切口正是 `anchor.id`，则新拍归那条 `child` 线。
 */
export function lineForNewBeat(view: CanonReadView, anchor: StoryChange | null, relation: "after" | "before" | "none"): string {
    if (anchor === null) return view.line;
    if (relation === "after") {
        const path = new Set(linePathToMain(view, view.line));
        const matchingChild = view.lines().find((item) => path.has(item.id) && item.cut === anchor.id);
        if (matchingChild !== undefined) return matchingChild.id;
    }
    return changeLine(anchor);
}

/** 找出父线上的拍从 `oldKey` 挪到 `newKey` 时跨越了哪些子线的切口（输出 7 回执）。 */
export function crossedForkCuts(view: CanonReadView, beatLine: string, oldKey: string | undefined, newKey: string | undefined): {readonly line: string; readonly direction: "entered" | "left"}[] {
    if (oldKey === undefined || newKey === undefined || oldKey === newKey) return [];
    const out: {line: string; direction: "entered" | "left"}[] = [];
    for (const child of view.lines()) {
        if (child.parent !== beatLine) continue;
        const cut = getChange(view, child.cut);
        if (cut?.at === undefined) continue;
        const wasIn = oldKey <= cut.at;
        const nowIn = newKey <= cut.at;
        if (wasIn && !nowIn) out.push({line: child.id, direction: "left"});
        else if (!wasIn && nowIn) out.push({line: child.id, direction: "entered"});
    }
    return out;
}

/* ---------- 因果上下游与先后边界 ---------- */

/** 取当前线视图内全部未撤销、非落选的拍列表（按 id 索引）。 */
export function liveViewBeats(view: CanonReadView): {readonly list: readonly StoryChange[]; readonly byId: ReadonlyMap<string, StoryChange>} {
    const discarded = discardedBeatIds(view);
    const list = view.changes({inView: view.line, discarded: false}).filter((beat) => beat.status !== "undone" && !discarded.has(beat.id));
    return {list, byId: new Map(list.map((beat) => [beat.id, beat] as const))};
}

/**
 * 收集一拍（或一组拍）在当前线视图里的普通前因与后果（同一条线视图、非跨线；输出 7、9）：
 * `excludeIds` 排除组内成员（如整场移动时只看场外前因/后果）。
 */
export function ordinaryNeighbors(
    view: CanonReadView,
    memberIds: ReadonlySet<string>,
    beatLine: string,
): {readonly causes: readonly StoryChange[]; readonly effects: readonly StoryChange[]} {
    const {list, byId} = liveViewBeats(view);
    const causes: StoryChange[] = [];
    const seenCause = new Set<string>();
    const effects: StoryChange[] = [];
    const seenEffect = new Set<string>();

    for (const id of memberIds) {
        const beat = byId.get(id);
        if (beat === undefined) continue;
        for (const cause of beat.causedBy ?? []) {
            if (memberIds.has(cause.change) || seenCause.has(cause.change)) continue;
            const target = byId.get(cause.change);
            if (target === undefined) continue;
            // 跨世界线的前因不挡改先后（输出 7、9）。
            if (changeLine(target) !== beatLine) continue;
            seenCause.add(target.id);
            causes.push(target);
        }
    }
    for (const beat of list) {
        if (memberIds.has(beat.id) || seenEffect.has(beat.id)) continue;
        if (changeLine(beat) !== beatLine) continue;
        if ((beat.causedBy ?? []).some((cause) => memberIds.has(cause.change))) {
            seenEffect.add(beat.id);
            effects.push(beat);
        }
    }
    return {causes, effects};
}

/** 沿当前线视图的前因或后果走到全部上游/下游 id 集合（输出 8 判 `simultaneous-linked`）。 */
export function causalClosure(view: CanonReadView, startIds: ReadonlySet<string>, direction: "upstream" | "downstream"): Set<string> {
    const {list, byId} = liveViewBeats(view);
    const adj = new Map<string, string[]>();
    if (direction === "upstream") {
        for (const beat of list) {
            adj.set(beat.id, (beat.causedBy ?? []).map((cause) => cause.change));
        }
    } else {
        for (const beat of list) {
            for (const cause of beat.causedBy ?? []) {
                const arr = adj.get(cause.change);
                if (arr === undefined) adj.set(cause.change, [beat.id]);
                else arr.push(beat.id);
            }
        }
    }
    const visited = new Set<string>();
    const queue = [...startIds];
    while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const next of adj.get(cur) ?? []) {
            if (visited.has(next) || !byId.has(next)) continue;
            visited.add(next);
            queue.push(next);
        }
    }
    return visited;
}

/**
 * 检查把一个位置落在 `anchor` 的 `direction`（紧前面 / 紧后面）时，是否会越过给定的普通前因或后果。
 * 返回挡着的那一拍 id，合法时返回 null。
 */
export function orderBlockedBy(
    causes: readonly StoryChange[],
    effects: readonly StoryChange[],
    placement: {readonly kind: "after"; readonly key: string} | {readonly kind: "before"; readonly key: string} | {readonly kind: "edge"; readonly edge: "start" | "end"},
    orderedBeats: readonly StoryChange[],
): string | null {
    // 算出紧跟在某键之后 / 之前的新键相对已有键的序关系：
    // - after(K)：新键严格大于 K，严格小于 K 之后最近的那个键（若存在）
    // - before(K)：新键严格小于 K，严格大于 K 之前最近的那个键（若存在）
    // - edge("start")：小于全部已有键
    // - edge("end")：大于全部已有键
    const isNewBefore = (otherKey: string): boolean => {
        if (placement.kind === "edge") return placement.edge === "start";
        if (placement.kind === "after") return otherKey > placement.key;
        return otherKey >= placement.key;
    };
    const isNewAfter = (otherKey: string): boolean => {
        if (placement.kind === "edge") return placement.edge === "end";
        if (placement.kind === "after") return otherKey <= placement.key;
        return otherKey < placement.key;
    };
    void orderedBeats;
    for (const cause of causes) {
        if (cause.at === undefined) continue;
        // 前因必须早于新位置（即 new 必须严格在 cause 之后）
        if (!isNewAfter(cause.at)) return cause.id;
    }
    for (const effect of effects) {
        if (effect.at === undefined) continue;
        // 后果必须晚于新位置（即 new 必须严格在 effect 之前）
        if (!isNewBefore(effect.at)) return effect.id;
    }
    return null;
}

/**
 * 解析“在某一拍之后 / 之前”落点，若锚点落在某一场戏跨度内且不进该场，按输出 7/9 挪到整串之外。
 */
export function resolveAvoidingScene(
    view: CanonReadView,
    anchor: StoryChange,
    direction: "after" | "before",
    excludeSceneIds: ReadonlySet<string> = new Set(),
): {
    readonly anchorId: string;
    readonly anchorKey: string;
    readonly avoidedScene?: {readonly anchor: string; readonly scene: string; readonly direction: "after" | "before"};
} {
    const key = anchor.at!;
    const spans = sceneSpansOnLine(view, view.line);
    const chain = findOuterChain(spans, key, direction, excludeSceneIds);
    if (chain === null) {
        return {anchorId: anchor.id, anchorKey: key};
    }
    return {
        anchorId: chain.anchorBeatId,
        anchorKey: chain.boundaryKey,
        avoidedScene: {anchor: anchor.id, scene: chain.firstScene.sceneId, direction},
    };
}

/* ---------- 同时组离组计划（输出 8） ---------- */

/**
 * 把 `leavingIds` 从它们所在的同时组中挪出：
 * - 去掉离组拍自己指向组外留存拍的“同时”说法（单拍离组时去掉它全部同时说法）；
 * - 组里留存的拍按先后排序取最早的 F：指向 `leavingIds` 的“同时”说法在 F 上直接去掉，在其余留存拍上改指 F（原话不动）。
 */
export function applyLeaveSimultaneous(
    view: CanonReadView,
    stage: WriteStage,
    leavingIds: ReadonlySet<string>,
    options: {readonly keepInternal?: boolean} = {},
): SimultaneousChangeNote[] {
    const {list} = liveViewBeats(view);
    const ordered = list.filter((beat) => beat.at !== undefined).sort(compareBeats);
    const groups = timeGroups(new Map(ordered.map((beat) => [beat.id, beat] as const)));
    const notes: SimultaneousChangeNote[] = [];

    // 找出受影响的同时组
    const affectedGroups = new Set<string>();
    for (const id of leavingIds) {
        const g = groups.groupOf(id);
        if (g !== undefined) affectedGroups.add(g);
    }

    // 1. 清理离组拍自己的同时说法
    for (const id of leavingIds) {
        const draft = stage.change(id);
        if (draft === null || draft.when === undefined || draft.when.length === 0) continue;
        const kept: BeatStatement[] = [];
        let changed = false;
        for (const stmt of draft.when) {
            if (isSimultaneousStatement(stmt) && !(options.keepInternal === true && leavingIds.has(stmt.of))) {
                changed = true;
                notes.push({change: id, action: "removed"});
                continue;
            }
            kept.push(stmt);
        }
        if (changed) {
            if (kept.length === 0) delete draft.when;
            else draft.when = kept;
        }
    }

    // 2. 针对每个受影响的组，改指或去掉留存成员指向离组拍的同时说法
    for (const group of affectedGroups) {
        const remaining = ordered.filter((beat) => groups.groupOf(beat.id) === group && !leavingIds.has(beat.id));
        if (remaining.length === 0) continue;
        const earliest = remaining[0]!;
        for (const member of remaining) {
            const stored = member.when ?? [];
            if (!stored.some((stmt) => isSimultaneousStatement(stmt) && leavingIds.has(stmt.of))) continue;
            const draft = stage.change(member.id);
            if (draft === null || draft.when === undefined) continue;
            const nextWhen: BeatStatement[] = [];
            let changed = false;
            for (const stmt of draft.when) {
                if (isSimultaneousStatement(stmt) && leavingIds.has(stmt.of)) {
                    changed = true;
                    if (member.id === earliest.id) {
                        notes.push({change: member.id, action: "removed"});
                    } else {
                        nextWhen.push({...stmt, of: earliest.id});
                        notes.push({change: member.id, action: "retargeted", to: earliest.id});
                    }
                    continue;
                }
                nextWhen.push(stmt);
            }
            if (changed) {
                if (nextWhen.length === 0) delete draft.when;
                else draft.when = nextWhen;
            }
        }
    }
    return notes;
}

/* ---------- 一场戏离场与散场计划（输出 9） ---------- */

/**
 * 让 `leavingIds` 离开它们所属的一场戏；若某场剩余有效成员少于 2 拍，在同一次写入里删掉该场记录并去掉剩下那一拍的 `inScene`。
 */
export function applyLeaveScenes(
    view: CanonReadView,
    stage: WriteStage,
    leavingIds: ReadonlySet<string>,
    options: {readonly alsoRemovedBeatIds?: ReadonlySet<string>} = {},
): {readonly leftScenes: {readonly change: string; readonly scene: string}[]; readonly dissolvedScenes: string[]} {
    const discarded = discardedBeatIds(view);
    const liveSceneIds = new Set(view.records(RECORD_IDS.beatScene, false).map((record) => record.id));
    const allLive = view.allChanges().filter((beat) => beat.status !== "undone" && !discarded.has(beat.id));

    const leftByScene = new Map<string, Set<string>>();
    const leftScenes: {change: string; scene: string}[] = [];

    for (const id of leavingIds) {
        const stored = getChange(view, id);
        if (stored === null) continue;
        const sceneId = beatSceneIdOf(stored);
        if (sceneId === null) continue;
        const draft = stage.change(id);
        if (draft !== null) {
            setDraftMarks(draft, replaceMark(draft.marks, MARK_IDS.inScene, null));
        }
        if (liveSceneIds.has(sceneId)) {
            leftScenes.push({change: id, scene: sceneId});
            const set = leftByScene.get(sceneId) ?? new Set<string>();
            set.add(id);
            leftByScene.set(sceneId, set);
        }
    }

    const dissolvedScenes: string[] = [];
    for (const [sceneId, left] of leftByScene) {
        const remaining = allLive.filter((beat) => {
            if (left.has(beat.id) || options.alsoRemovedBeatIds?.has(beat.id) === true) return false;
            return beatSceneIdOf(beat) === sceneId;
        });
        if (remaining.length >= 2) continue;
        const record = stage.record(sceneId);
        if (record !== null && record.deleted !== true) {
            stage.putRecord(sceneId, {...record, deleted: true});
            dissolvedScenes.push(sceneId);
        }
        for (const lone of remaining) {
            const draft = stage.change(lone.id);
            if (draft !== null) {
                setDraftMarks(draft, replaceMark(draft.marks, MARK_IDS.inScene, null));
            }
        }
    }

    return {leftScenes, dissolvedScenes};
}

/** 选调色板里还没被 `usedColors` 用过的第一格；都用过时取第一格（输出 18、21）。 */
export function nextPaletteColor(usedColors: ReadonlySet<string>): PaletteColor {
    return PALETTE_COLORS.find((color) => !usedColors.has(color)) ?? PALETTE_COLORS[0];
}

/** 校验视角/标签重名（去掉首尾空白后与别的未删除记录重名；输出 18、21）。 */
export function isRecordNameTaken(view: CanonReadView, kind: typeof RECORD_IDS.perspective | typeof RECORD_IDS.label, name: string, excludeId?: string): boolean {
    const trimmed = name.trim();
    return view.records(kind, false).some((record) => {
        if (record.id === excludeId) return false;
        const data = record.data as PerspectiveData | LabelData;
        return data.name.trim() === trimmed;
    });
}

/** 把同章某条讲述的 `sceneBreak` 标注去掉（供输出 12 接缝清理用）。 */
export function clearTellingSceneBreak(stage: WriteStage, changeId: string, tellingId: string): void {
    const draft = stage.change(changeId);
    if (draft === null) return;
    const index = draft.told.findIndex((telling) => telling.id === tellingId);
    if (index < 0) return;
    const target = draft.told[index]!;
    if (!(target.marks ?? []).some((mark) => mark.kind === MARK_IDS.sceneBreak)) return;
    const nextMarks = (target.marks ?? []).filter((mark) => mark.kind !== MARK_IDS.sceneBreak);
    const updated: TellingDraft = {...target};
    if (nextMarks.length === 0) delete updated.marks;
    else updated.marks = nextMarks;
    draft.told = draft.told.map((item, i) => (i === index ? updated : item));
}

/** 获取 `view` 的章序（优先使用调用方显式传入的 `chapters`）。 */
export function chaptersOf(ctx: BeatWriteContext): readonly string[] {
    return ctx.chapters ?? ctx.view.chapters;
}

/** 找出用着某视角的全部讲述（含已撤销拍与落选备选，沿 `mergedInto` 解析；输出 18）。 */
export function tellingsUsingPerspective(view: CanonReadView, perspectiveId: string, chapters: readonly string[]): {readonly count: number; readonly earliestChapter: string | null} {
    const map = recordMapOf(view, RECORD_IDS.perspective);
    const chapterIndex = new Map(chapters.map((chapter, index) => [chapter, index] as const));
    let count = 0;
    let bestIndex = Number.POSITIVE_INFINITY;
    let earliestChapter: string | null = null;

    for (const beat of view.allChanges()) {
        for (const telling of beat.told) {
            const raw = tellingPerspectiveIdOf(telling);
            if (raw === null) continue;
            const resolved = resolveRecord(map, raw);
            if (resolved.state === "deleted" || resolved.record.id !== perspectiveId) continue;
            count += 1;
            if (telling.chapter !== undefined) {
                const idx = chapterIndex.get(telling.chapter);
                if (idx !== undefined && idx < bestIndex) {
                    bestIndex = idx;
                    earliestChapter = telling.chapter;
                }
            }
        }
    }
    return {count, earliestChapter};
}

/** 给同批临时 id 排序稳定比较。 */
export {compareIds};

/** 从修订 `ops` 里读某条变更写后的 `at` 先后键（同时兼容 `create` 与 `modify`）。 */
export function changeAtFromRevision(revision: {readonly ops: readonly unknown[]}, changeId: string): string | undefined {
    for (const raw of revision.ops) {
        const op = raw as {kind?: string; ref?: {kind?: string; id?: string}; after?: unknown; fields?: readonly {path?: string; after?: unknown}[]};
        if (op.ref?.kind !== "change" || op.ref.id !== changeId) continue;
        if (op.kind === "create") {
            const at = (op.after as {at?: unknown} | undefined)?.at;
            if (typeof at === "string") return at;
        } else if (op.kind === "modify" && Array.isArray(op.fields)) {
            const field = op.fields.find((item) => item.path === "at");
            if (typeof field?.after === "string") return field.after;
        }
    }
    return undefined;
}
