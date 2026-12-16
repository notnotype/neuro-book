import {generateKeyBetween, generateNKeysBetween} from "fractional-indexing";
import {describe, expect, test} from "bun:test";

import {MAX_KEY_LENGTH, REKEY_TARGET, REKEY_TRIGGER} from "../src/core/limits";
import {KeyIndex} from "../src/order/key-index";
import {keysBetween} from "../src/order/keys";
import {placeInGap, type Placed, type PlaceOptions} from "../src/order/rekey";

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
    });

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
