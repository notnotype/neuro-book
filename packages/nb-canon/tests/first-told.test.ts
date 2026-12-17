/**
 * 第一次讲到时排先后（docs/specs/canon/revisions.md 输出 27、场景 10）：写入让一条变更有了第一条正文或细纲讲述、
 * 它没有先后时，排在所在线讲述主序上前一条讲述所讲变更的紧后面，再按前因、后果夹到合法范围里。
 */

import {createHash} from "node:crypto";

import fc from "fast-check";
import {describe, expect, test} from "bun:test";

import {buildRegistry, ChapterOrder, type StoryChange, type StoryChangeDraft, type Telling, type WriteRequest} from "../src/index";
import type {WorldData} from "../src/engine/types";
import {placeFirstTold, placeFirstToldNaive} from "../src/world/first-told";
import {World} from "../src/world/world";
import {keyAt, PANEL, PERSON} from "./fixtures/world";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const registry = buildRegistry([PANEL, PERSON]);

function freshWorld(chapters = ["ch1", "ch2", "ch3"]): World {
    return World.empty({order: new ChapterOrder(chapters), registry, chapterText: () => "", digest, reductions: () => undefined});
}

type Told = {chapter: string; order?: number};

/** 细纲讲述（读取位置“这一章末尾”靠它换算）；`order` 不给时由写入排进章里。 */
const outline = ({chapter, order}: Told): Omit<Telling, "id"> => ({source: "outline", chapter, anchor: "测试", ...(order === undefined ? {} : {order})});

const draft = (id: string, told: readonly Told[], extra: Partial<StoryChangeDraft> = {}): StoryChangeDraft => ({
    id,
    text: id.replace(/^tmp:/u, ""),
    told: told.map(outline) as StoryChangeDraft["told"],
    involves: [],
    patches: [],
    status: "active",
    by: {kind: "author"},
    ...extra,
});

let seq = 0;
function publish(world: World, puts: WriteRequest["puts"], title = "写入") {
    const result = world.publish({requestId: `ft-${String(++seq)}`, by: {kind: "author"}, what: "edit", title, baseVersion: world.version, puts}, "2026-12-16T00:00:00.000Z");
    if (!result.ok) throw new Error(`publish failed: ${JSON.stringify(result.failure)}`);
    return result;
}

const put = (change: StoryChangeDraft | StoryChange) => ({ref: {kind: "change" as const, id: change.id}, after: change});
const keyOf = (world: World, id: string): string | undefined => world.data.changes.get(id)?.at;

describe("canon.revisions 输出 27、场景 10：第一次讲到时排先后", () => {
    test("三拍先建、没有先后：第一拍讲进第 1 章排在最前，第二拍讲进第 2 章排在它紧后面，第三拍是第二拍的前因、讲进第 1 章第一拍之前：夹不出范围的拍留空并记下原因，改章序不动已排的先后", () => {
        const world0 = freshWorld();
        const created = publish(world0, [
            put(draft("tmp:b1", [])),
            put(draft("tmp:b2", [])),
            put(draft("tmp:b3", [])),
        ]);
        const [b1, b2, b3] = [created.ids["tmp:b1"]!, created.ids["tmp:b2"]!, created.ids["tmp:b3"]!];
        let world = created.world;
        expect([b1, b2, b3].map((id) => keyOf(world, id))).toEqual([undefined, undefined, undefined]);

        // 第二拍以第三拍为前因（第三拍是第二拍的前因 = 第二拍的后果列表里有它）。
        world = publish(world, [put({...world.data.changes.get(b2)!, causedBy: [{change: b3}]})]).world;

        const first = publish(world, [put({...world.data.changes.get(b1)!, told: [outline({chapter: "ch1", order: 2}) as never]})]);
        world = first.world;
        const k1 = keyOf(world, b1)!;
        expect(k1).toBeDefined();
        expect(first.revision.impact.unplaced).toBeUndefined();

        world = publish(world, [put({...world.data.changes.get(b2)!, told: [outline({chapter: "ch2"}) as never]})]).world;
        const k2 = keyOf(world, b2)!;
        expect(k2 > k1).toBe(true);

        // 第三拍讲进第 1 章、`order` 在第一拍之前：首选位置是视图最前面，早于上界（第二拍），用它。
        world = publish(world, [put({...world.data.changes.get(b3)!, told: [outline({chapter: "ch1", order: 1}) as never]})]).world;
        const k3 = keyOf(world, b3)!;
        expect(k3 < k1).toBe(true);
        expect(k3 < k2).toBe(true);

        // D：前因是第二拍、后果是第一拍、讲进第 3 章：下界（第二拍）不早于上界（第一拍）。
        const withD = publish(world, [
            put(draft("tmp:d", [{chapter: "ch3"}], {causedBy: [{change: b2}]})),
            put({...world.data.changes.get(b1)!, causedBy: [{change: "tmp:d"}]}),
        ]);
        const d = withD.ids["tmp:d"]!;
        world = withD.world;
        expect(keyOf(world, d)).toBeUndefined();
        expect(withD.revision.impact.unplaced).toEqual([{change: d, reason: "no-legal-position"}]);
        expect(world.data.changes.get(d)!.told).toHaveLength(1);

        // 把第 3 章挪到第 1 章之前：已排的先后都不变。
        const before = [b1, b2, b3].map((id) => keyOf(world, id));
        const reordered = world.reorder(new ChapterOrder(["ch3", "ch1", "ch2"]), "2026-12-16T00:00:00.000Z", "ft-reorder");
        expect(reordered?.ok).toBe(true);
        if (reordered?.ok !== true) return;
        expect([b1, b2, b3].map((id) => keyOf(reordered.world, id))).toEqual(before);
        expect(keyOf(reordered.world, d)).toBeUndefined();
    });

    test("一次写入里几条都是第一次讲到：按各自新讲述的讲述顺序依次排，与它们在请求里的先后无关", () => {
        const result = publish(freshWorld(), [
            put(draft("tmp:late", [{chapter: "ch2"}])),
            put(draft("tmp:early", [{chapter: "ch1"}])),
            put(draft("tmp:last", [{chapter: "ch3"}])),
        ]);
        const key = (id: string) => keyOf(result.world, result.ids[id]!)!;
        expect(key("tmp:early") < key("tmp:late")).toBe(true);
        expect(key("tmp:late") < key("tmp:last")).toBe(true);
        expect(result.revision.impact.unplaced).toBeUndefined();
    });

    test("夹到上界：前因在后的拍已排在前面时，新拍首选位置晚于它的后果，排在后果紧前面", () => {
        let world = publish(freshWorld(), [put(draft("tmp:a", [{chapter: "ch1"}])), put(draft("tmp:z", [{chapter: "ch2"}]))]).world;
        const [a, z] = [...world.data.changes.keys()];
        // 新拍 X 讲进第 3 章（首选在 z 之后），但它是 a 的前因：a 是第 1 章最早的一拍，X 必须早于 a。
        const result = publish(world, [
            put(draft("tmp:x", [{chapter: "ch3"}])),
            put({...world.data.changes.get(a!)!, causedBy: [{change: "tmp:x"}]}),
        ]);
        world = result.world;
        const x = result.ids["tmp:x"]!;
        expect(keyOf(world, x)! < keyOf(world, a!)!).toBe(true);
        expect(keyOf(world, a!)! < keyOf(world, z!)!).toBe(true);
        expect(result.revision.impact.unplaced).toBeUndefined();
    });

    test("夹到下界：新拍首选在最前面，但它的前因排得靠后：排在前因紧后面", () => {
        const world = publish(freshWorld(), [put(draft("tmp:c1", [{chapter: "ch1"}])), put(draft("tmp:c2", [{chapter: "ch2"}]))]).world;
        const [c1, c2] = [...world.data.changes.keys()];
        // 新拍讲进第 1 章第一条之前（order 0 不合法，用已有拍的 order 顺延：给 order 1，c1 是 1，同 order 按 id 排在后面时首选在 c1 之后）。
        const result = publish(world, [put(draft("tmp:y", [{chapter: "ch1", order: 1}], {causedBy: [{change: c2!}]}))]);
        const y = result.ids["tmp:y"]!;
        expect(keyOf(result.world, y)! > keyOf(result.world, c2!)!).toBe(true);
        expect(keyOf(result.world, c1!)! < keyOf(result.world, c2!)!).toBe(true);
    });

    test("章不在章序里的第一条讲述不排，原因是 chapter-not-in-order；请求给了 at 的不排", () => {
        const given = publish(freshWorld(), [put(draft("tmp:given", [{chapter: "ch1"}], {at: "a1"}))]);
        expect(keyOf(given.world, given.ids["tmp:given"]!)).toBe("a1");
        expect(given.revision.impact.unplaced).toBeUndefined();

        const lost = World.empty({order: new ChapterOrder(["ch1"]), registry, chapterText: () => "", digest, reductions: () => undefined});
        const result = lost.publish({requestId: "ft-lost", by: {kind: "author"}, what: "edit", title: "章不在章序里", baseVersion: 0, puts: [put(draft("tmp:lost", [{chapter: "ch9"}]))]}, "2026-12-16T00:00:00.000Z");
        if (!result.ok) throw new Error(JSON.stringify(result.failure));
        const id = result.ids["tmp:lost"]!;
        expect(keyOf(result.world, id)).toBeUndefined();
        expect(result.revision.impact.unplaced).toEqual([{change: id, reason: "chapter-not-in-order"}]);
    });

    test("子线上的拍：下界含子线的切口，讲述顺序落在切口之前也排在切口之后；同样的讲述在主线上排在切口之前", () => {
        const first = publish(freshWorld(), [put(draft("tmp:c0", [{chapter: "ch1", order: 2}])), put(draft("tmp:c1", [{chapter: "ch1", order: 6}]))]);
        const [c0, c1] = [first.ids["tmp:c0"]!, first.ids["tmp:c1"]!];
        const forked = publish(first.world, [put(draft("tmp:f", [], {at: keyAt(3, 5), nature: "fork", fork: {line: "tmp:l", name: "分支", parent: "main", cut: c1, type: "branch"}} as Partial<StoryChangeDraft>))]);
        const line = forked.ids["tmp:l"]!;
        // 讲述顺序在 c0 与 c1 之间的新拍：主线上排在 c0 紧后面（切口之前），子线上被切口 c1 托到它之后。
        const onMain = publish(forked.world, [put(draft("tmp:onMain", [{chapter: "ch1", order: 4}]))]);
        const onLine = publish(forked.world, [put(draft("tmp:onLine", [{chapter: "ch1", order: 4}], {line}))]);
        const mainKey = keyOf(onMain.world, onMain.ids["tmp:onMain"]!)!;
        expect([mainKey > keyOf(onMain.world, c0)!, mainKey < keyOf(onMain.world, c1)!]).toEqual([true, true]);
        expect(keyOf(onLine.world, onLine.ids["tmp:onLine"]!)! > keyOf(onLine.world, c1)!).toBe(true);
        expect(onLine.revision.impact.unplaced).toBeUndefined();
    });

    test("只排这一次：已经排过的拍再讲一次、改讲述都不改先后", () => {
        const first = publish(freshWorld(), [put(draft("tmp:a", [{chapter: "ch1"}])), put(draft("tmp:b", [{chapter: "ch2"}]))]);
        const [a, b] = [first.ids["tmp:a"]!, first.ids["tmp:b"]!];
        const before = [keyOf(first.world, a), keyOf(first.world, b)];
        const retold = publish(first.world, [put({...first.world.data.changes.get(a)!, told: [...first.world.data.changes.get(a)!.told, outline({chapter: "ch3"}) as never]})]);
        expect([keyOf(retold.world, a), keyOf(retold.world, b)]).toEqual(before);
    });
});

/** 直接造一份候选世界：已有变更带键与讲述，待排的没有键；给 `placeFirstTold` 与朴素实现对照用。 */
describe("canon.revisions 输出 27：对朴素实现的核对", () => {
    const CHAPTERS = 3;
    const chapterOrder = new ChapterOrder(["ch1", "ch2", "ch3"]);
    const KEYS = ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8"];

    const scene = fc.record({
        existing: fc.array(fc.record({key: fc.integer({min: 0, max: KEYS.length - 1}), chapter: fc.integer({min: 0, max: CHAPTERS - 1}), order: fc.integer({min: 1, max: 3})}), {minLength: 0, maxLength: 5}),
        pending: fc.array(fc.record({chapter: fc.integer({min: 0, max: CHAPTERS - 1}), order: fc.integer({min: 1, max: 3}), causes: fc.array(fc.nat(9), {maxLength: 2}), consequents: fc.array(fc.nat(9), {maxLength: 2})}), {minLength: 1, maxLength: 4}),
    }).map(({existing, pending}) => {
        const used = new Set<number>();
        const changes = new Map<string, StoryChange>();
        const make = (id: string, told: Telling[], extra: Partial<StoryChange> = {}): StoryChange => ({id, text: id, booked: true, told, involves: [], patches: [], status: "active", by: {kind: "author"}, ...extra});
        const existingIds: string[] = [];
        for (const [index, item] of existing.entries()) {
            // 键不重复：重复的丢掉。
            if (used.has(item.key)) continue;
            used.add(item.key);
            const id = `e${String(index + 1)}`;
            existingIds.push(id);
            changes.set(id, make(id, [{id: `te${String(index + 1)}`, source: "outline", chapter: `ch${String(item.chapter + 1)}`, order: item.order, anchor: "测试"}], {at: KEYS[item.key]!}));
        }
        const ids = pending.map((_, index) => `p${String(index + 1)}`);
        for (const [index, item] of pending.entries()) {
            const id = ids[index]!;
            // 前因取已有的拍，后果是已有的拍把待排的拍当前因；不与别的待排的拍连边，免得成环。
            const causes = [...new Set(item.causes.map((n) => existingIds[n % Math.max(existingIds.length, 1)]).filter((x): x is string => x !== undefined))];
            changes.set(id, make(id, [{id: `tp${String(index + 1)}`, source: "outline", chapter: `ch${String(item.chapter + 1)}`, order: item.order, anchor: "测试"}], causes.length === 0 ? {} : {causedBy: causes.map((change) => ({change}))}));
        }
        for (const [index, item] of pending.entries()) {
            for (const n of item.consequents) {
                const target = existingIds[n % Math.max(existingIds.length, 1)];
                if (target === undefined) continue;
                const owner = changes.get(target)!;
                // 已有的拍把这一拍当前因；已有的拍的前因里已有同一条时不重复加。
                if ((owner.causedBy ?? []).some((cause) => cause.change === ids[index])) continue;
                changes.set(target, {...owner, causedBy: [...(owner.causedBy ?? []), {change: ids[index]!}]});
            }
        }
        // 已有的拍之间没有边，已有的拍与待排的拍之间的边不成环：待排的拍的前因只在已有的拍里，已有的拍的前因里的待排拍没有前因指回它们。
        for (const [id, change] of changes) {
            if (!id.startsWith("p")) continue;
            const causes = (change.causedBy ?? []).filter((cause) => !changes.get(cause.change)?.causedBy?.some((back) => back.change === id));
            changes.set(id, {...change, ...(causes.length === 0 ? {causedBy: undefined} : {causedBy: causes})});
        }
        for (const [id, change] of changes) if (change.causedBy === undefined) changes.set(id, (({causedBy: _causedBy, ...rest}) => rest)(change) as StoryChange);
        const data: WorldData = {version: 0, entries: new Map(), changes, checks: new Map(), decisions: new Map(), suggestions: new Map(), records: new Map(), createdAt: new Map()};
        return {data, pending: ids};
    });

    test("每一拍的键、重键、没排上的与原因都与每排一拍就整份重算主序的朴素实现一致", () => {
        fc.assert(
            fc.property(scene, ({data, pending}) => {
                const fast = placeFirstTold({data, order: chapterOrder, pending, changed: 0});
                const naive = placeFirstToldNaive({data, order: chapterOrder, pending, changed: 0});
                expect([...fast.keys]).toEqual([...naive.keys]);
                expect(fast.rekeyed).toEqual(naive.rekeyed);
                expect(fast.unplaced).toEqual(naive.unplaced);
                expect(fast.exhausted).toBe(naive.exhausted);
            }),
            {seed: 20261216, numRuns: 300},
        );
    });
});
