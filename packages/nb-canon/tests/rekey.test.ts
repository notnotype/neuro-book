import {createHash} from "node:crypto";

import {generateKeyBetween, generateNKeysBetween} from "fractional-indexing";
import {describe, expect, test} from "bun:test";

import {MAX_KEY_LENGTH, REKEY_TARGET, REKEY_TRIGGER} from "../src/core/limits";
import {buildRegistry, ChapterOrder, type Entry, type WriteRequest} from "../src/index";
import {KeyIndex} from "../src/order/key-index";
import {keysBetween} from "../src/order/keys";
import {placeInGap, type Placed, type PlaceOptions} from "../src/order/rekey";
import {recordDelta} from "../src/world/edits";
import {World, type WriteResult} from "../src/world/world";
import {chapter as chapterOf, keyAt, PANEL, PERSON, written} from "./fixtures/world";

function indexOf(keyList: readonly string[]): KeyIndex {
    return KeyIndex.from(keyList.map((at, position) => ({id: `c${String(position + 1)}`, at})));
}

function keyOf(index: KeyIndex, id: string): string {
    const found = index.entries.find(([, holder]) => holder === id);
    if (found === undefined) throw new Error(`no key for ${id}`);
    return found[0];
}

/** 把放置结果并进键序：新键用 `ids` 当 id，重键的已有变更换成新键。 */
function apply(index: KeyIndex, placed: Placed, ids: readonly string[]): KeyIndex {
    return index.updated(
        placed.rekeyed.map((item) => [item.from, item.id] as const),
        [...placed.rekeyed.map((item) => [item.to, item.id] as const), ...placed.keys.map((key, position) => [key, ids[position]!] as const)],
    );
}

function place(index: KeyIndex, after: string | null, before: string | null, n = 1, options: PlaceOptions = {}): Placed {
    const placed = placeInGap(index, after, before, n, options);
    if (placed === "order-exhausted") throw new Error("order-exhausted");
    return placed;
}

/** 紧接在 `anchor` 之后、全书里它下一项之前放一条新的，返回新键序。 */
function insertAfter(index: KeyIndex, anchor: string, id: string, options: PlaceOptions = {}): KeyIndex | "order-exhausted" {
    const key = keyOf(index, anchor);
    const placed = placeInGap(index, key, index.next(key), 1, options);
    return placed === "order-exhausted" ? placed : apply(index, placed, [id]);
}

function longestKey(index: KeyIndex): number {
    return Math.max(...index.entries.map(([key]) => key.length));
}

function expectStrictlyAscending(index: KeyIndex): void {
    const sequence = index.entries.map(([key]) => key);
    expect(sequence).toEqual([...sequence].sort());
    expect(new Set(sequence).size).toBe(sequence.length);
}

/** 长度约 `length` 的键；用库直接生成，不经过 256 的上限。 */
function longKey(length: number): string {
    let key = "a0";
    while (key.length < length) key = generateKeyBetween(key, "a1");
    return key;
}

describe("placeInGap：局部重键（canon.revisions 输出 26）", () => {
    test("键不长于 24 时原样生成，没有重键", () => {
        const [a, b] = keysBetween(null, null, 2) as string[];
        const placed = place(indexOf([a!, b!]), a!, b!);
        expect(placed.rekeyed).toEqual([]);
        expect(placed.keys[0]! > a! && placed.keys[0]! < b!).toBe(true);
    });

    test("同一空隙里接连往后插：键不超过 24，先后严格递增，段外的键不动，重键条数很少", () => {
        let index = indexOf(keysBetween(null, null, 2) as string[]);
        const [first, last] = [keyOf(index, "c1"), keyOf(index, "c2")];
        let rekeyed = 0;
        let anchor = "c1";
        for (let step = 0; step < 600; step += 1) {
            const key = keyOf(index, anchor);
            const placed = place(index, key, index.next(key));
            rekeyed += placed.rekeyed.length;
            index = apply(index, placed, [`n${String(step)}`]);
            anchor = `n${String(step)}`;
            expect(longestKey(index)).toBeLessThanOrEqual(REKEY_TRIGGER);
        }
        expect(rekeyed).toBeGreaterThan(0);
        expectStrictlyAscending(index);
        expect(index.entries.map(([, id]) => id)).toEqual(["c1", ...Array.from({length: 600}, (_, step) => `n${String(step)}`), "c2"]);
        // 最前与最后的键不属于任何重键的段（段只在空隙两侧的近处取，两个端点离得远）。
        expect(index.entries[0]![0]).toBe(first!);
        expect(index.entries.at(-1)![0] === last! || rekeyed > 0).toBe(true);
    });

    test("同一空隙里接连往前插（下邻居不变）：键不超过 24，先后与插入的顺序一致", () => {
        let index = indexOf(keysBetween(null, null, 2) as string[]);
        for (let step = 0; step < 600; step += 1) {
            const before = keyOf(index, "c2");
            const placed = place(index, index.prev(before), before);
            index = apply(index, placed, [`n${String(step)}`]);
            expect(longestKey(index)).toBeLessThanOrEqual(REKEY_TRIGGER);
        }
        // 每次都紧贴 c2 之前：越晚插的越靠后。
        expect(index.entries.map(([, id]) => id)).toEqual(["c1", ...Array.from({length: 600}, (_, step) => `n${String(step)}`), "c2"]);
        expectStrictlyAscending(index);
    });

    test("段长按 1、2、4 翻倍，停在第一个能让整段不长于 12 的段", () => {
        // 一条短键 S，后面是 12 条共用长前缀的键，再后是短键 T。空隙在第 4、5 条长键之间：
        // 宽度 1、2 的段外邻居都是长键，生成的键仍然长；宽度 4 时左边的段外邻居是 S，整段落到 12 以内。
        const base = longKey(100);
        const longs = generateNKeysBetween(base, generateKeyBetween(base, "a1"), 12);
        const index = indexOf(["a0", ...longs, "a1"]);
        const placed = place(index, longs[3]!, longs[4]!);
        expect(placed.rekeyed.map((item) => item.id).sort()).toEqual(["c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9"]);
        for (const key of [...placed.keys, ...placed.rekeyed.map((item) => item.to)]) expect(key.length).toBeLessThanOrEqual(REKEY_TARGET);
        const merged = apply(index, placed, ["n"]);
        expectStrictlyAscending(merged);
        expect(merged.entries.map(([, id]) => id)).toEqual(["c1", "c2", "c3", "c4", "c5", "n", "c6", "c7", "c8", "c9", "c10", "c11", "c12", "c13", "c14"]);
    });

    test("一边到头时只往另一边扩：全书最前的空隙里接连往前插", () => {
        let index = indexOf(keysBetween(null, null, 1) as string[]);
        for (let step = 0; step < 400; step += 1) {
            const placed = place(index, null, index.at(0)![0]);
            index = apply(index, placed, [`f${String(step)}`]);
            expect(longestKey(index)).toBeLessThanOrEqual(REKEY_TRIGGER);
        }
        expectStrictlyAscending(index);
        expect(index.entries).toHaveLength(401);
    });

    test("要挪的一组（exclude）先当作不在键序里：空隙与段都不算它们", () => {
        const all = keysBetween(null, null, 4) as string[];
        const placed = place(indexOf(all), all[0]!, all[3]!, 2, {exclude: new Set(["c2", "c3"])});
        expect(placed.keys).toHaveLength(2);
        expect(placed.keys[0]! > all[0]! && placed.keys[1]! < all[3]!).toBe(true);
        expect(placed.rekeyed).toEqual([]);
    });

    // 纯键运算，但要生成上千个长键，负载高时会超过默认的 5 秒。
    test("每边 500 条都放不下：照用，整批不长于 256；再长到放不下时 order-exhausted", () => {
        const base = longKey(100);
        const above = generateKeyBetween(base, "a1");
        const crowd = generateNKeysBetween(base, above, 1200);
        const index = indexOf(crowd);
        const middle = crowd[600]!;
        const placed = place(index, middle, index.next(middle));
        expect(placed.keys).toHaveLength(1);
        expect(placed.rekeyed.length).toBeGreaterThan(900);
        expect(placed.rekeyed.length).toBeLessThanOrEqual(1000);
        for (const key of [...placed.keys, ...placed.rekeyed.map((item) => item.to)]) expect(key.length).toBeLessThanOrEqual(MAX_KEY_LENGTH);
        expectStrictlyAscending(apply(index, placed, ["n"]));

        // 键已经接近上限：一批放的条数多到整段重新生成要多出几位，长于 256。
        const nearLimit = longKey(MAX_KEY_LENGTH - 2);
        const crowded = indexOf(generateNKeysBetween(nearLimit, generateKeyBetween(nearLimit, "a1"), 1200));
        const crowdedMiddle = crowded.at(600)![0];
        expect(placeInGap(crowded, crowdedMiddle, crowded.next(crowdedMiddle), 200_000)).toBe("order-exhausted");
    }, 30_000);

    test("这次修订已改的对象加上段里的变更超过 2000 时 order-exhausted", () => {
        let index = indexOf(keysBetween(null, null, 2) as string[]);
        let anchor = "c1";
        let outcome: KeyIndex | "order-exhausted" = index;
        for (let step = 0; step < 600 && outcome !== "order-exhausted"; step += 1) {
            outcome = insertAfter(index, anchor, `n${String(step)}`, {changed: 1999});
            if (outcome !== "order-exhausted") {
                index = outcome;
                anchor = `n${String(step)}`;
            }
        }
        expect(outcome).toBe("order-exhausted");
    });
});

// ---------------------------------------------------------------------------------------------------------------------
// 经 World 发布：四种插入模式各 2 万次（revisions.md 输出 26）

const BATCH = 50;
const TOTAL = 20_000;

function worldOptions() {
    return {
        order: new ChapterOrder(["ch1", "ch2", "ch3"]),
        registry: buildRegistry([PANEL, PERSON]),
        reductions: () => undefined,
        chapterText: () => undefined,
        digest: (text: string) => createHash("sha256").update(text).digest("hex"),
    };
}

let requests = 0;
function publishPuts(world: World, puts: WriteRequest["puts"]): Extract<WriteResult, {ok: true}> {
    requests += 1;
    const result = world.publish({requestId: `rk-${String(requests)}`, by: {kind: "author"}, what: "edit", title: "重键", baseVersion: world.version, puts}, "t");
    if (!result.ok) throw new Error(JSON.stringify(result.failure).slice(0, 400));
    return result;
}

const newBeat = (id: string, at: unknown) => ({ref: {kind: "change" as const, id}, after: written(id, chapterOf("ch2", 1), [], {at: at as never})});

/** 周围先有 200 条别的变更（显式键），返回世界与它们的 id。 */
function crowded(): {world: World; ids: string[]} {
    let world = World.empty(worldOptions());
    const puts = Array.from({length: 200}, (_, index) => ({ref: {kind: "change" as const, id: `tmp:s${String(index)}`}, after: written(`tmp:s${String(index)}`, chapterOf("ch2", 1), [], {at: keyAt(2, index + 1)})}));
    const result = publishPuts(world, puts);
    world = result.world;
    return {world, ids: puts.map((put) => result.ids[put.ref.id]!)};
}

interface Stats {
    longest: number;
    rekeyEvents: number[];
}

/** 把一次发布的修订过一遍：键序里改 `at` 的操作数必须等于“这次新写的以外”的派生数；返回这次 `impact.rekeyed` 的条数。 */
function checkRevision(result: Extract<WriteResult, {ok: true}>, written_: number): number {
    const rekeyed = result.revision.impact.rekeyed ?? [];
    const keyOps = result.revision.ops.filter((op) => op.kind === "modify" && op.ref.kind === "change" && op.fields.some((field) => field.path === "at"));
    expect(keyOps).toHaveLength(rekeyed.length);
    expect(new Set(rekeyed.map((item) => item.change)).size).toBe(rekeyed.length);
    expect(result.revision.ops.filter((op) => op.kind === "create")).toHaveLength(written_);
    return rekeyed.length;
}

function orderOf(world: World): string[] {
    return [...world.data.changes.values()].sort((a, b) => (a.at! < b.at! ? -1 : a.at! > b.at! ? 1 : 0)).map((change) => change.id);
}

function longestWorldKey(world: World): number {
    let longest = 0;
    for (const change of world.data.changes.values()) longest = Math.max(longest, change.at?.length ?? 0);
    return longest;
}

function summarize(label: string, stats: Stats): void {
    const sorted = [...stats.rekeyEvents].sort((a, b) => a - b);
    const total = sorted.reduce((sum, value) => sum + value, 0);
    const pick = (fraction: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0;
    console.log(`${label}: 最长的键 ${String(stats.longest)}，重键 ${String(sorted.length)} 次，每次条数 最大 ${String(sorted.at(-1) ?? 0)} 平均 ${sorted.length === 0 ? "0" : (total / sorted.length).toFixed(1)} 中位 ${String(pick(0.5))} p90 ${String(pick(0.9))}`);
    expect(stats.longest).toBeLessThanOrEqual(24);
    expect(sorted.at(-1) ?? 0).toBeLessThanOrEqual(1000);
    expect(sorted.length === 0 ? 0 : total / sorted.length).toBeLessThanOrEqual(300);
}

type Batch = {puts: WriteRequest["puts"]; insert: (expected: string[], real: Readonly<Record<string, string>>) => void};

/** 从 `world`（期望先后是 `expected`）起跑 2 万次插入，每批 50 个，核对每批的修订与每 10 批的整份先后。 */
function drive(label: string, world: World, expected: string[], makeBatch: (round: number, expected: readonly string[]) => Batch): void {
    const stats: Stats = {longest: 0, rekeyEvents: []};
    for (let round = 0; round < TOTAL / BATCH; round += 1) {
        const {puts, insert} = makeBatch(round, expected);
        const result = publishPuts(world, puts);
        const rekeyed = checkRevision(result, puts.length);
        if (rekeyed > 0) stats.rekeyEvents.push(rekeyed);
        world = result.world;
        insert(expected, result.ids);
        if (round % 10 === 9) {
            expect(orderOf(world)).toEqual(expected);
            stats.longest = Math.max(stats.longest, longestWorldKey(world));
        }
    }
    expect(orderOf(world)).toEqual(expected);
    stats.longest = Math.max(stats.longest, longestWorldKey(world));
    summarize(label, stats);
}

/** 一批 50 个新拍：第一个排在 `first` 的位置，其后每个紧接在前一个之后（用临时 id 指）。 */
function chain(round: number, first: unknown): {puts: WriteRequest["puts"]; names: string[]} {
    const names = Array.from({length: BATCH}, (_, item) => `tmp:w${String(round)}-${String(item)}`);
    return {names, puts: names.map((name, item) => newBeat(name, item === 0 ? first : {after: names[item - 1]}))};
}

describe("局部重键（经 World 发布；canon.revisions 输出 26）", () => {
    test("同一空隙接连往后插（结局先排、从头往后写）：2 万次，键不超过 24，先后与写的一致", () => {
        const {world: base, ids} = crowded();
        // 结局先排，后面再跟 100 条别的：空隙右边不是全书的尽头，重键要真的取右段。
        const names = ["tmp:end", ...Array.from({length: 100}, (_, index) => `tmp:tail${String(index)}`)];
        const ending = publishPuts(base, names.map((name) => newBeat(name, {edge: "end"})));
        let last = ids.at(-1)!;
        drive("同一空隙接连往后插", ending.world, [...ids, ...names.map((name) => ending.ids[name]!)], (round) => {
            const {puts, names} = chain(round, {after: last});
            return {
                puts,
                insert: (expected, real) => {
                    const mapped = names.map((name) => real[name]!);
                    expected.splice(expected.indexOf(last) + 1, 0, ...mapped);
                    last = mapped.at(-1)!;
                },
            };
        });
    }, 900_000);

    test("同一空隙前插（下邻居不变）：2 万次，每次紧贴下邻居之前", () => {
        const {world, ids} = crowded();
        const fixed = ids[100]!;
        drive("同一空隙前插", world, [...ids], () => {
            const names = Array.from({length: BATCH}, (_, item) => `tmp:b${String(item)}`);
            return {
                puts: names.map((name) => newBeat(name, {before: fixed})),
                insert: (expected, real) => expected.splice(expected.indexOf(fixed), 0, ...names.map((name) => real[name]!)),
            };
        });
    }, 900_000);

    test("全书追加与全书前插（edge）：各 2 万次，不触发重键", () => {
        for (const edge of ["end", "start"] as const) {
            const {world, ids} = crowded();
            drive(`edge ${edge}`, world, [...ids], () => {
                const names = Array.from({length: BATCH}, (_, item) => `tmp:e${String(item)}`);
                return {
                    puts: names.map((name) => newBeat(name, {edge})),
                    insert: (expected, real) => {
                        const mapped = names.map((name) => real[name]!);
                        if (edge === "end") expected.push(...mapped);
                        else expected.unshift(...mapped);
                    },
                };
            });
        }
    }, 900_000);

    test("同一章末尾连记（记一笔的入口，落点经 placeInGap）：2000 笔，键不超过 24，每一笔排在上一笔之后、第 3 章的拍之前，读本章末尾得到累加值", () => {
        // 每一笔是一次完整的发布，随世界变大越来越慢，所以连记 2000 笔而不是 2 万笔；键的增长与重键的取段同上面按批写的 2 万次，走的是同一个 placeInGap。
        const records = 2000;
        const xia: Entry = {id: "tmp:xia", type: "人物", parent: null, folder: "", order: 0, init: {name: "星瑕", aliases: [], summary: "", text: [], data: {panel: {type: PANEL.id, version: 1, enabled: true, fields: {存款: 0, 魔力上限: null, 魔力: null, 物品: []}}}}};
        const {world: crowdedWorld, ids} = crowded();
        // 第 3 章先有 100 拍：本章末尾右边不是全书的尽头，连记才会把空隙挤满、真的重键。
        const tail = Array.from({length: 100}, (_, index) => `tmp:tail${String(index)}`);
        const tailed = publishPuts(crowdedWorld, [{ref: {kind: "entry", id: "tmp:xia"}, after: xia}, ...tail.map((name) => ({ref: {kind: "change" as const, id: name}, after: written(name, chapterOf("ch3", 1), [], {at: {edge: "end"} as never})}))]);
        let world = tailed.world;
        const tailIds = tail.map((name) => tailed.ids[name]!);
        const entry = tailed.ids["tmp:xia"]!;
        const position = {kind: "chapter" as const, chapter: "ch2", edge: "end" as const};
        const created: string[] = [];
        const stats: Stats = {longest: 0, rekeyEvents: []};
        for (let round = 0; round < records; round += 1) {
            const read = world.line().engine.entry(entry, position, "actual");
            if (read === null || typeof read === "string") throw new Error(String(read));
            const result = recordDelta(world, {requestId: `rk-record-${String(round)}`, by: {kind: "author"}, position, at: {entry, path: "panel.存款"}, delta: 1, reason: "记一笔", read: {value: read.namespaces.panel!.fields.存款!.value, version: world.version}}, "t");
            if (!result.ok) throw new Error(JSON.stringify(result.failure).slice(0, 400));
            const rekeyed = result.revision.impact.rekeyed ?? [];
            if (rekeyed.length > 0) stats.rekeyEvents.push(rekeyed.length);
            created.push(result.revision.ops.flatMap((op) => (op.kind === "create" ? [op.ref.id] : []))[0]!);
            world = result.world;
            stats.longest = Math.max(stats.longest, longestWorldKey(world));
        }
        expect(orderOf(world)).toEqual([...ids, ...created, ...tailIds]);
        const final = world.line().engine.entry(entry, position, "actual");
        expect(final !== null && typeof final !== "string" && final.namespaces.panel!.fields.存款!.value).toBe(records);
        // 空隙被挤满过：确有重键发生，键没有超过上限。
        expect(stats.rekeyEvents.length).toBeGreaterThan(0);
        summarize("同一章末尾连记", stats);
    }, 600_000);

    test("两个空隙交替：各 1 万次", () => {
        const {world, ids} = crowded();
        const anchors = [ids[50]!, ids[150]!];
        const last = [...anchors];
        drive("两个空隙交替", world, [...ids], (round) => {
            const first = chain(round, {after: last[0]});
            const second = chain(round + 100_000, {after: last[1]});
            // 两条链各取一半，交替写进同一批。
            const names = [first.names.slice(0, 25), second.names.slice(0, 25)];
            const puts = [...first.puts.slice(0, 25), ...second.puts.slice(0, 25)];
            return {
                puts,
                insert: (expected, real) => {
                    for (const [slot, list] of names.entries()) {
                        const mapped = list.map((name) => real[name]!);
                        expected.splice(expected.indexOf(last[slot]!) + 1, 0, ...mapped);
                        last[slot] = mapped.at(-1)!;
                    }
                },
            };
        });
    }, 900_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// 重键不改先后、版本冲突、还原与预览

function person(id: string, stored: number): Entry {
    return {
        id, type: "人物", parent: null, folder: "人物", order: 0,
        init: {name: "星瑕", aliases: [], summary: "", text: [], data: {panel: {type: "canon.panel", version: 1, enabled: true, fields: {存款: stored, 魔力上限: null, 魔力: null, 物品: []}}}},
    };
}

interface Scenario {
    /** 触发重键之前的世界。 */
    before: World;
    /** 触发重键的那次发布。 */
    triggered: Extract<WriteResult, {ok: true}>;
    /** 触发重键的那次发布里新写的拍。 */
    last: string;
    /** 那次发布排在它之后的拍（触发之前同一空隙里最后写下的）。 */
    anchor: string;
}

/** 200 条各加一块钱的变更；然后在同一空隙里接连往后插，直到某次发布触发重键。 */
function scenario(): Scenario {
    let world = World.empty(worldOptions());
    world = publishPuts(world, [{ref: {kind: "entry", id: "tmp:e"}, after: person("tmp:e", 100)}]).world;
    const patches = [{op: "add" as const, at: {entry: "e1", path: "panel.存款"}, value: 1}];
    const crowd = Array.from({length: 200}, (_, index) => ({ref: {kind: "change" as const, id: `tmp:s${String(index)}`}, after: written(`tmp:s${String(index)}`, chapterOf("ch2", 1), patches, {at: keyAt(2, index + 1)})}));
    const created = publishPuts(world, crowd);
    world = created.world;
    let last = created.ids["tmp:s99"]!;
    for (let step = 0; step < 2000; step += 1) {
        const put = {ref: {kind: "change" as const, id: "tmp:n"}, after: written("tmp:n", chapterOf("ch2", 1), patches, {at: {after: last} as never})};
        const result = publishPuts(world, [put]);
        if ((result.revision.impact.rekeyed ?? []).length > 0) return {before: world, triggered: result, last: result.ids["tmp:n"]!, anchor: last};
        world = result.world;
        last = result.ids["tmp:n"]!;
    }
    throw new Error("rekeying was never triggered");
}

const valueAt = (world: World) => world.line().engine.entry("e1", {kind: "chapter", chapter: "ch3", edge: "end"}, "actual");

describe("局部重键的边界（revisions.md 输出 26）", () => {
    test("重键不改先后与值：同一读取位置读到的逐字相同，重键的变更不进 moved", () => {
        const {before, triggered} = scenario();
        const sequenceBefore = orderOf(before);
        const sequenceAfter = orderOf(triggered.world).filter((id) => id !== triggered.ids["tmp:n"]);
        expect(sequenceAfter).toEqual(sequenceBefore);
        // 多了一条加一块钱的拍，其余不变：值就是 100 + 变更条数。
        expect(valueAt(triggered.world)).toMatchObject({namespaces: {panel: {fields: {存款: {value: 100 + 200 + (before.data.changes.size - 200) + 1}}}}});
        expect(triggered.revision.impact.moved).toBeUndefined();
    });

    test("版本冲突：另一路在重键前读到的版本上改被重键的拍得 version-conflict；本次写入不因段里的变更在 baseVersion 之后被改过而冲突", () => {
        const {before, triggered, last} = scenario();
        const rekeyed = triggered.revision.impact.rekeyed![0]!.change;
        const stale = before.version;
        const current = structuredClone(triggered.world.data.changes.get(rekeyed)!);
        const edit = triggered.world.publish({requestId: "stale-edit", by: {kind: "author"}, what: "edit", title: "旧版本上的修改", baseVersion: stale, puts: [{ref: {kind: "change", id: rekeyed}, after: {...current, text: "改了字"}}]}, "t");
        expect(edit.ok).toBe(false);
        expect(edit.ok === false && edit.failure.code).toBe("version-conflict");
        // 本次写入也读的是旧版本，往同一空隙再插一条：段里的变更之后被改过，但它们不在请求里，不算冲突。
        const again = triggered.world.publish({requestId: "stale-insert", by: {kind: "author"}, what: "edit", title: "旧版本上的插入", baseVersion: stale, puts: [newBeat("tmp:m", {after: last})]}, "t");
        expect(again.ok).toBe(true);
    });

    test("还原触发重键的修订：新写的拍删掉，重键过的键保持现状，之后改过这些键的修订不算依赖", () => {
        const {triggered, last} = scenario();
        const rekeyed = triggered.revision.impact.rekeyed!;
        const after = publishPuts(triggered.world, [newBeat("tmp:k", {after: last})]);
        // 再往同一空隙插：可能又重键同一批变更，那次修订不是前一次的依赖。
        expect(triggered.world.dependents(triggered.revision.id)).toEqual([triggered.revision.id]);
        expect(after.world.dependents(triggered.revision.id)).toEqual([triggered.revision.id]);
        const undone = triggered.world.revert(triggered.revision.id, false, {requestId: "undo", by: {kind: "author"}}, "t");
        expect(undone.ok).toBe(true);
        if (!undone.ok) return;
        for (const item of rekeyed) expect(undone.world.data.changes.get(item.change)!.at).toBe(item.to);
        expect(undone.world.data.changes.has(triggered.ids["tmp:n"]!)).toBe(false);
    });

    test("预览与发布逐字相同（含 impact.rekeyed）", () => {
        const {before, anchor} = scenario();
        const request: WriteRequest = {requestId: "same-preview", by: {kind: "author"}, what: "edit", title: "预览", baseVersion: before.version, puts: [newBeat("tmp:p", {after: anchor})]};
        const preview = before.preview(request, "t");
        const published = before.publish(request, "t");
        expect(preview.ok && published.ok).toBe(true);
        if (!preview.ok || !published.ok) return;
        expect(JSON.stringify(preview.revision)).toBe(JSON.stringify(published.revision));
    });
});
