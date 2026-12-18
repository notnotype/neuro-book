/**
 * 线层的差分（canon.worldlines 输出 8、9、17）：在 `World` 上经真实的发布路径随机写入（含分叉、子线上的记录、改与挪记录、撤销与
 * 恢复、条目的初值、章序调整、还原），每一步之后：
 * 1. 每条线上的读取结果与从日志重放出的世界逐字相同（增量更新、当场建与淘汰都不改结果）；
 * 2. 存下的 `broken` 与 `brokenOn` 与“改前、改后各自从头算出的结果逐条线比较”的参照相同——这也断言了受影响的线的集合没有漏掉
 *    实际结果变了的线（`brokenOn` 只在受影响的线上算）。
 * 同一串操作在几种淘汰参数下结果与日志都相同。种子固定，失败时打印种子、步数与操作。
 */

import {createHash} from "node:crypto";

import {describe, expect, test} from "bun:test";

import {buildRegistry, ChapterOrder, type ComponentDeclaration, type Entry, type Fork, type Patch, type WriteRequest} from "../src/index";
import {compareIds} from "../src/core/ids";
import {lineTable} from "../src/lines/table";
import {World, type WorldOptions, type WriteResult} from "../src/world/world";
import {PANEL, PERSON, placementKey, planned, written} from "./fixtures/world";

const ROLLBACK: ComponentDeclaration = {id: "test.rollback", label: "回溯", namespace: "rb", version: 1, fields: [{id: "次数", label: "次数", kind: "number", carry: true}, {id: "别的", label: "别的", kind: "number"}]};
const CHAPTERS = ["ch1", "ch2", "ch3", "ch4"];
/** 先后键里的 base62 位（fixtures/world.ts 的 keyAt）：从键里读回章内序号，把记录挪到切口的这一侧或那一侧。 */
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const orderOf = (key: string): number => [...key.slice(2).padEnd(3, "0")].reduce((sum, digit) => sum * 62 + DIGITS.indexOf(digit), 0);

function random(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function options(residentLines: number): WorldOptions {
    return {order: new ChapterOrder(CHAPTERS), registry: buildRegistry([PANEL, PERSON, ROLLBACK]), reductions: () => undefined, chapterText: () => "", digest: (text) => createHash("sha256").update(text).digest("hex"), residentLines};
}

const person = (id: string): Entry => ({id, type: "人物", parent: null, folder: "人物", order: 0, init: {name: "星瑕", aliases: [], summary: "", text: [], data: {panel: {type: "canon.panel", version: 1, enabled: true, fields: {存款: 20000, 魔力上限: null, 魔力: null, 物品: []}}, rb: {type: "test.rollback", version: 1, enabled: true, fields: {次数: 1, 别的: 0}}}}});

interface Stats {
    steps: number;
    accepted: number;
    forks: number;
    childRecords: number;
    brokenOn: number;
    ideaForks: number;
    crossings: number;
    forkToggles: number;
    reasons: Set<string>;
}

/** 一个世界上各条线的读取结果：两种模式、每章开头与末尾、待处理、每条记录套没套上。 */
function snapshot(world: World, lines: readonly string[]): string[] {
    return lines.map((line) => {
        const view = world.line(line);
        if (view === undefined) return "absent";
        const out: unknown[] = [];
        for (const entry of world.data.entries.keys()) {
            for (const chapter of world.options.order.ids) {
                for (const edge of ["start", "end"] as const) {
                    for (const mode of ["actual", "planned"] as const) out.push(view.engine.entry(entry, {kind: "chapter", chapter, edge, line}, mode));
                }
            }
        }
        const last = world.options.order.ids.at(-1)!;
        out.push(view.engine.pending({kind: "chapter", chapter: last, edge: "end", line}));
        // 世界层的待处理（线的三种待处理与根因）与这条线的时间项，两种模式。
        for (const mode of ["actual", "planned"] as const) out.push(world.pending({kind: "chapter", chapter: last, edge: "end", line}, mode), world.time(mode, line).items);
        for (const id of [...view.records.changes.keys()].sort()) out.push([id, view.engine.outcome(id)]);
        return JSON.stringify(out);
    });
}

/** 参照：这次让哪些记录套不上，按改前、改后各自从头重放出的世界逐线逐条比。 */
function brokenReference(before: World, after: World): {broken: string[]; brokenOn: {line: string; change: string}[]} {
    const [old, now] = [World.replay(before.revisions, before.options), World.replay(after.revisions, after.options)];
    const broken: string[] = [];
    for (const change of after.data.changes.values()) {
        if (old.line().engine.outcome(change.id)?.applied === true && now.line().engine.outcome(change.id)?.applied === false) broken.push(change.id);
    }
    const brokenOn: {line: string; change: string}[] = [];
    // 只比改前改后都存在的线：改前不存在的线没有“套上过”的记录可比（worldlines 输出 17）。
    const [oldTable, newTable] = [lineTable(before.data, before.options.order), lineTable(after.data, after.options.order)];
    for (const line of newTable.lines.keys()) {
        if (oldTable.lines.get(line)?.exists !== true || newTable.lines.get(line)?.exists !== true) continue;
        const [was, is] = [old.line(line), now.line(line)];
        if (was === undefined || is === undefined) continue;
        for (const change of is.records.changes.keys()) if (was.engine.outcome(change)?.applied === true && is.engine.outcome(change)?.applied === false) brokenOn.push({line, change});
    }
    return {broken: broken.sort(compareIds), brokenOn: brokenOn.sort((a, b) => compareIds(a.line, b.line) || compareIds(a.change, b.change))};
}

/**
 * 一条线视图里的变更，按 id 排：视图里记录的迭代顺序随增量更新还是从头建而不同（挪进视图的记录接在后面），
 * 生成器按随机数从里面挑，不排序时同一个种子在不同的淘汰参数下会挑到不同的记录。
 */
const viewChanges = (view: ReturnType<World["line"]>) => [...(view?.records.changes.values() ?? [])].sort((a, b) => compareIds(a.id, b.id));

function run(seed: number, steps: number, residentLines: number, stats?: Stats): {log: string; trace: string[]} {
    const rng = random(seed);
    const int = (low: number, high: number) => low + Math.floor(rng() * (high - low + 1));
    const pick = <T>(items: readonly T[]): T => items[int(0, items.length - 1)]!;
    const trace: string[] = [];
    let counter = 0;
    const request = (puts: WriteRequest["puts"], world: World, what: WriteRequest["what"] = "edit"): WriteRequest => ({requestId: `ld-${String(seed)}-${String(++counter)}`, by: {kind: "author"}, what, title: "线", baseVersion: world.version, puts});
    /** 随机的章内序号：范围大，全书的先后键同在一个空间里，撞键（`order-taken`）的写入被拒收，是少数。 */
    const anyKey = () => int(1, 3000);
    /** 分叉的位置取在所有记录之后，免得挡住别的写入。 */
    const forkKey = () => int(3001, 9000);
    const patchOf = (xia: string): Patch[] => {
        const roll = rng();
        if (roll < 0.3) return [];
        if (roll < 0.75) return [{op: "add", at: {entry: xia, path: "panel.存款"}, value: -pick([100, 500, 1500, 4000, 9000, 14000])}];
        return [{op: "set", at: {entry: xia, path: "rb.次数"}, value: int(0, 3)}];
    };

    let world = World.empty(options(residentLines));
    const opened = world.publish(request([{ref: {kind: "entry", id: "tmp:xia"}, after: person("tmp:xia")}], world), "t");
    if (!opened.ok) throw new Error("opening failed");
    world = opened.world;
    const xia = opened.ids["tmp:xia"]!;
    const lines: string[] = ["main"];

    for (let step = 1; step <= steps; step += 1) {
        if (stats) stats.steps += 1;
        const before = world;
        let result: WriteResult | {readonly ok: false} | null = null;
        let label = "";
        const roll = rng();
        const changes = [...world.data.changes.values()];
        if (roll < 0.34) {
            // 新记录：落在随机一条线上，章与键常常取在切口之后。
            const line = pick(lines);
            const view = world.line(line);
            const cut = line === "main" ? undefined : lineTable(world.data, world.options.order).lines.get(line)?.fork.fork.cut;
            const cutAt = cut === undefined ? undefined : world.data.changes.get(cut)?.at;
            // 先后键里第二个字符是章号（fixtures/world.ts 的 keyAt）：从切口所在的章往后取。
            const floor = cutAt === undefined ? 0 : Math.max(0, Number(cutAt[1]) - 1);
            const chapter = view === undefined ? pick(CHAPTERS) : CHAPTERS[int(floor, CHAPTERS.length - 1)]!;
            const placement = {kind: "chapter" as const, chapter, key: anyKey(), ...(line === "main" ? {} : {line})};
            const unbooked = rng() < 0.15;
            label = `record ${line} ${chapter}:${String(placement.key)} ${unbooked ? "unbooked" : "booked"}`;
            result = world.publish(request([{ref: {kind: "change", id: "tmp:n"}, after: unbooked ? planned("tmp:n", placement) : written("tmp:n", placement, patchOf(xia))}], world), "t");
            if (result.ok && line !== "main" && stats) stats.childRecords += 1;
        } else if (roll < 0.5) {
            // 改一条已有的变更：换补丁、挪位置或撤销与恢复。
            // 常常去动某条回溯线的触发处：带过去的值变了，而子线的记录没变（“carry”这种更新原因）。
            const triggers = [...lineTable(world.data, world.options.order).lines.values()].flatMap((entry) => (entry.fork.fork.trigger === undefined ? [] : [entry.fork.fork.trigger]));
            const tweak = triggers.length > 0 && rng() < 0.4 ? world.data.changes.get(pick(triggers)) : undefined;
            // 父线上的一条记录把先后键挪到某条子线的切口另一侧：它进出子线的视图，子线的结果跟着变（worldlines 输出 3、17）。
            const cuts = [...lineTable(world.data, world.options.order).lines.values()].flatMap((entry) => {
                const cutKey = world.data.changes.get(entry.fork.fork.cut)?.at;
                return cutKey === undefined ? [] : [{line: entry.fork.fork.parent, cutKey}];
            });
            const crossing = tweak === undefined && cuts.length > 0 && rng() < 0.25 ? pick(cuts) : undefined;
            const target = crossing === undefined ? tweak ?? (changes.length === 0 ? undefined : pick(changes)) : pick(changes.filter((change) => (change.line ?? "main") === crossing.line && change.at !== undefined && change.nature !== "fork"));
            if (target !== undefined) {
                const next = structuredClone(target);
                const how = tweak === undefined ? rng() : 0;
                if (crossing !== undefined) {
                    const head = DIGITS.indexOf(crossing.cutKey[1]!);
                    if (head > 0) next.at = placementKey({kind: "chapter", chapter: `ch${String(head)}`, key: Math.max(1, orderOf(crossing.cutKey) + pick([-5, -1, 1, 5]))});
                    if (stats && target.at !== undefined && next.at !== undefined && target.at <= crossing.cutKey !== next.at <= crossing.cutKey) stats.crossings += 1;
                } else if (tweak !== undefined) next.patches = [{op: "set", at: {entry: xia, path: "rb.次数"}, value: int(0, 5)}];
                else if (how < 0.4) next.patches = patchOf(xia);
                else if (how < 0.75) {
                    next.at = placementKey({kind: "chapter", chapter: pick(CHAPTERS), key: anyKey()});
                } else next.status = next.status === "undone" ? "active" : "undone";
                label = crossing === undefined ? `edit ${target.id} ${how < 0.4 ? "patches" : how < 0.75 ? "move" : "status"}${tweak === undefined ? "" : " trigger"}` : `edit ${target.id} move across cut`;
                result = world.publish(request([{ref: {kind: "change", id: target.id}, after: next}], world), "t");
            }
        } else if (roll < 0.66) {
            // 分叉：父线随机，切口是父线视图里一条已写的变更；有更晚的已写变更时一半开回溯。
            const parent = pick(lines);
            const view = world.line(parent);
            if (view !== undefined) {
                const candidates = viewChanges(view).filter((change) => change.booked === true && change.certainty === undefined && change.status === "active" && change.nature !== "fork" && change.at !== undefined);
                if (candidates.length > 0) {
                    const cut = pick(candidates);
                    const later = candidates.filter((change) => change.at! > cut.at!);
                    const rollback = later.length > 0 && rng() < 0.5;
                    const trigger = rollback ? pick(later) : undefined;
                    const fork = {line: "tmp:l", name: `线${String(step)}`, parent, cut: cut.id, type: rollback ? "rollback" : "branch", ...(trigger === undefined ? {} : {trigger: trigger.id}), ...(rollback ? {who: xia} : {})} as Fork;
                    label = `fork ${parent} cut ${cut.id}${trigger === undefined ? "" : ` trigger ${trigger.id}`}`;
                    result = world.publish(request([{ref: {kind: "change", id: "tmp:f"}, after: written("tmp:f", {kind: "chapter", chapter: CHAPTERS.at(-1)!, key: forkKey(), ...(parent === "main" ? {} : {line: parent})}, [], {nature: "fork", fork})}], world), "t");
                    if (result.ok) {
                        lines.push(result.ids["tmp:l"]!);
                        if (stats) stats.forks += 1;
                    }
                }
            }
        } else if (roll < 0.74) {
            const entry = structuredClone(world.data.entries.get(xia)!);
            if (rng() < 0.5) entry.init.data.panel!.fields.存款 = pick([200, 3000, 6000, 12000, 20000, 30000]);
            else entry.init.summary = `摘要${String(step)}`;
            label = "entry init";
            result = world.publish(request([{ref: {kind: "entry", id: xia}, after: entry}], world), "t");
        } else if (roll < 0.8) {
            const order = [...world.options.order.ids].sort(() => rng() - 0.5);
            label = `reorder ${order.join(",")}`;
            result = world.reorder(new ChapterOrder(order), "t", `ro-${String(seed)}-${String(++counter)}`);
        } else if (roll < 0.88) {
            // 开头那次修订建了条目，不还原它（后面的写入都要用这个条目）。
            const target = world.revisions.length <= 1 ? undefined : pick(world.revisions.slice(1));
            if (target !== undefined) {
                label = `revert ${target.id}`;
                try {
                    result = world.revert(target.id, true, {requestId: `rv-${String(seed)}-${String(++counter)}`, by: {kind: "author"}}, "t");
                } catch (caught) {
                    throw new Error(`${String(caught)}\ndependents ${JSON.stringify(world.dependents(target.id))}\n${caught instanceof Error ? caught.stack : ""}\nrevert ${target.id}: ${JSON.stringify(world.revisions.map((revision) => [revision.id, revision.what, revision.ops.map((op) => (op.kind === "chapters" ? "chapters" : `${op.kind}:${op.ref.id}`))]))}`);
                }
            }
        } else if (roll < 0.91) {
            // 核对点：落在随机一条线上某条变更之后（那条线视图里没有变更时落在初值），值常常对不上（进待处理），也可能是对得上的读数。
            const line = pick(lines);
            const onLine = viewChanges(world.line(line)).filter((change) => change.at !== undefined);
            const anchor = onLine.length === 0 ? undefined : pick(onLine);
            const linePart = line === "main" ? {} : {line};
            label = `check ${line} ${anchor === undefined ? "initial" : `after ${anchor.id}`}`;
            const check = {id: "tmp:k", at: {entry: xia, path: "panel.存款"}, value: pick([200, 3000, 6000, 12000, 14000, 20000]), told: {source: "none" as const}, place: anchor === undefined ? {kind: "initial" as const, ...linePart} : {kind: "after" as const, change: anchor.id, ...linePart}};
            result = world.publish(request([{ref: {kind: "check", id: "tmp:k"}, after: check as never}], world), "t");
        } else if (roll < 0.94) {
            // 把一条记录挪到另一条线上再（下次）挪回去：记录换线。
            const target = changes.length === 0 ? undefined : pick(changes.filter((change) => change.nature !== "fork"));
            if (target !== undefined) {
                const line = pick(lines);
                const next = structuredClone(target);
                if (line === "main") delete next.line;
                else next.line = line;
                label = `relocate ${target.id} to ${line}`;
                result = world.publish(request([{ref: {kind: "change", id: target.id}, after: next}], world), "t");
            }
        } else if (roll < 0.96) {
            // 改分叉本身：切口换成父线视图里另一条已写变更，或去掉、补上带过去的列表。
            const forks = changes.filter((change) => change.fork !== undefined);
            if (forks.length > 0) {
                const target = pick(forks);
                const next = structuredClone(target);
                const parentView = world.line(next.fork!.parent);
                const options_ = viewChanges(parentView).filter((change) => change.booked === true && change.certainty === undefined && change.nature !== "fork" && change.at !== undefined);
                if (rng() < 0.6 && options_.length > 0) next.fork!.cut = pick(options_).id;
                else next.fork!.carry = rng() < 0.5 ? [] : [{at: {entry: xia, path: "panel.存款"}}] as never;
                label = `edit fork ${target.id}`;
                result = world.publish(request([{ref: {kind: "change", id: target.id}, after: next}], world), "t");
            }
        } else if (roll < 0.97) {
            // 想法分叉：它不定义线（worldlines 输出 3）；之后常被改成已定的、再改回想法，线随之出现与消失。
            const view = world.line("main");
            const cuts = viewChanges(view).filter((change) => change.booked === true && change.certainty === undefined && change.nature !== "fork" && change.at !== undefined && change.status === "active");
            if (cuts.length > 0) {
                label = "idea fork";
                result = world.publish(request([{ref: {kind: "change", id: "tmp:q"}, after: planned("tmp:q", {kind: "chapter", chapter: CHAPTERS.at(-1)!, key: forkKey()}, [], {certainty: "idea", nature: "fork", fork: {line: "tmp:pl", name: `想法${String(step)}`, parent: "main", cut: pick(cuts).id, type: "if"} as Fork})}], world), "t");
                if (result.ok && stats) stats.ideaForks += 1;
            }
        } else if (roll < 0.98) {
            // 已有的分叉在已定与想法之间切换：线随之出现与消失，线上的记录成“线不存在”或回来。
            const forks = changes.filter((change) => change.fork !== undefined);
            if (forks.length > 0) {
                const target = pick(forks);
                const next = structuredClone(target);
                if (next.certainty === "idea") delete next.certainty;
                else next.certainty = "idea";
                label = `fork ${target.id} ${next.certainty === "idea" ? "to idea" : "to settled"}`;
                result = world.publish(request([{ref: {kind: "change", id: target.id}, after: next}], world), "t");
                if (result.ok && stats) stats.forkToggles += 1;
            }
        } else {
            // 只读：读一条线，让它建起来（或被淘汰）。
            const line = pick(lines);
            label = `read ${line}`;
            world.line(line);
        }
        trace.push(`${String(step)} ${label}`);
        if (result === null || !result.ok) continue;
        world = result.world;
        if (stats) stats.accepted += 1;
        for (const update of world.lines.updates) for (const reason of update.reasons) stats?.reasons.add(reason);
        const known = [...new Set([...lines, ...lineTable(world.data, world.options.order).lines.keys()])];
        const [live, replayed] = [snapshot(world, known), snapshot(World.replay(world.revisions, world.options), known)];
        const differing = known.filter((_, index) => live[index] !== replayed[index]);
        expect(differing, `种子 ${String(seed)} 第 ${String(step)} 步 ${label}（线与重放不同）\n${trace.join("\n")}`).toEqual([]);
        const impact = world.revisions.at(-1)!.impact;
        const expected = brokenReference(before, world);
        expect({broken: impact.broken, brokenOn: impact.brokenOn ?? []}, `种子 ${String(seed)} 第 ${String(step)} 步 ${label}\n${trace.join("\n")}`).toEqual(expected);
        if (stats) stats.brokenOn += expected.brokenOn.length;
    }
    return {log: JSON.stringify(world.revisions), trace};
}

/** 一个种子平时两三秒；别的进程占着 CPU 时能超过缺省的 5 秒（这条用例在负载 19 时失败过，单独跑通过）。 */
const BUSY_MACHINE_TIMEOUT = 30_000;

describe("线层的差分：写入以后与从头重放一致，受影响的线不漏", () => {
    const seeds = Array.from({length: Number(process.env.CANON_LINE_SEEDS ?? 16)}, (_, index) => index + 1);
    const steps = Number(process.env.CANON_LINE_STEPS ?? 60);
    const stats: Stats = {steps: 0, accepted: 0, forks: 0, childRecords: 0, brokenOn: 0, ideaForks: 0, crossings: 0, forkToggles: 0, reasons: new Set()};
    test.each(seeds)(`种子 %d，${String(steps)} 步，常驻 3 条`, (seed) => {
        run(seed, steps, 3, stats);
    }, BUSY_MACHINE_TIMEOUT);
    test.each(seeds.slice(0, 3))(`种子 %d：常驻 1 条、全部淘汰时结果与日志与常驻 3 条的相同`, (seed) => {
        const reference = run(seed, steps, 3);
        for (const limit of [1, 0]) expect(run(seed, steps, limit).log).toBe(reference.log);
    }, BUSY_MACHINE_TIMEOUT);
    test("各类情形都走到：分叉、子线上的记录、子线上套不上的、几种更新原因", () => {
        expect(stats.forks).toBeGreaterThanOrEqual(seeds.length);
        expect(stats.childRecords).toBeGreaterThanOrEqual(seeds.length);
        expect(stats.brokenOn).toBeGreaterThan(0);
        expect(stats.ideaForks).toBeGreaterThan(0);
        expect(stats.crossings).toBeGreaterThan(0);
        expect(stats.forkToggles).toBeGreaterThan(0);
        expect([...stats.reasons].sort()).toEqual(["built", "carry", "entries", "records", "structural"]);
    });
});
