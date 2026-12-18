/**
 * 先后键的格式与生成（docs/specs/canon/model.md 输出 41、revisions.md 输出 26）：`isValidKey` 与键库的取舍一致，
 * 生成的键严格落在邻居之间，往头尾追加几乎不增长，同一空隙里一再插入时的上限，邻居太长时的 `order-exhausted`。
 */

import {generateKeyBetween} from "fractional-indexing";
import {describe, expect, test} from "bun:test";
import fc from "fast-check";

import {isValidKey, keyBetween, keysBetween} from "../src/order/keys";

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const unit = fc.constantFrom(...ALPHABET.split(""));
/** 随机串：头多半是字母，长度跨过整数部分，末尾常是 0，让合法与不合法各占一部分。 */
const word = fc.oneof(fc.string({unit, minLength: 1, maxLength: 30}), fc.tuple(fc.constantFrom("a", "b", "c", "Z", "Y"), fc.string({unit, minLength: 0, maxLength: 6})).map(([head, rest]) => `${head}${rest}`), fc.string({unit: fc.constantFrom("0", "1", "V"), minLength: 1, maxLength: 5}).map((rest) => `a${rest}`));
/** 合法的键：头定整数部分的长度，小数部分不以 0 结尾。 */
const validKey = fc
    .tuple(fc.constantFrom("a", "b", "c", "Z", "Y"), fc.string({unit, minLength: 1, maxLength: 3}), fc.string({unit, minLength: 0, maxLength: 5}))
    .map(([head, integer, fraction]) => {
        const length = head >= "a" ? head.charCodeAt(0) - 97 + 2 : 90 - head.charCodeAt(0) + 2;
        const body = integer.padEnd(length - 1, "V").slice(0, length - 1);
        return `${head}${body}${fraction.replace(/0+$/u, "")}`;
    })
    .filter(isValidKey);

/** 键库收不收这个键当邻居：键库不查字符集，所以这里的输入都取自 62 个字符。 */
function libraryAccepts(key: string): boolean {
    try {
        generateKeyBetween(key, null);
        return true;
    } catch {
        return false;
    }
}

const valid = (key: string | "order-exhausted"): string => {
    if (key === "order-exhausted" || !isValidKey(key)) throw new Error(`不是合法的键：${key}`);
    return key;
};

describe("canon.model 输出 41：先后键的格式", () => {
    test("Spec 里的例子：合法与不合法的各逐个照对", () => {
        for (const key of ["a0", "a1", "az", "b00", "Zz", "a0V"]) expect(isValidKey(key)).toBe(true);
        // 短于整数部分、小数部分以 0 结尾、头不是字母、空串、最小的整数部分不能单独作键、带非法字符。
        for (const key of ["a", "b0", "a0V0", "0a", "", `A${"0".repeat(26)}`, "a0-", "a0 V"]) expect(isValidKey(key)).toBe(false);
        // 最小的整数部分后面带小数部分时可以。
        expect(isValidKey(`A${"0".repeat(26)}V`)).toBe(true);
        expect(isValidKey("a0".padEnd(257, "V"))).toBe(false);
        expect(isValidKey("a0".padEnd(256, "V"))).toBe(true);
    });

    test("在 62 个字符组成的随机串上，isValidKey 与键库收不收它作邻居一致", () => {
        fc.assert(
            fc.property(word, (key) => {
                expect(isValidKey(key)).toBe(libraryAccepts(key));
            }),
            {seed: 20261216, numRuns: 500},
        );
    });
});

describe("canon.revisions 输出 26：先后键的生成", () => {
    test("随机两个合法键之间生成的键严格在中间且合法；上界或下界缺省时落在一侧", () => {
        fc.assert(
            fc.property(validKey, validKey, (x, y) => {
                if (x === y) return;
                const [low, high] = x < y ? [x, y] : [y, x];
                const middle = valid(keyBetween(low, high));
                expect(middle > low && middle < high).toBe(true);
                expect(valid(keyBetween(low, null)) > low).toBe(true);
                expect(valid(keyBetween(null, high)) < high).toBe(true);
            }),
            {seed: 20261217, numRuns: 500},
        );
    });

    test("keysBetween 给出 n 个严格递增、都在两个键之间的合法键；空区间不生成", () => {
        const made = keysBetween("a0", "a1", 50);
        if (made === "order-exhausted") throw new Error("不该用完");
        expect(made).toHaveLength(50);
        for (const [index, key] of made.entries()) {
            expect(isValidKey(key)).toBe(true);
            expect(key > (made[index - 1] ?? "a0") && key < "a1").toBe(true);
        }
        expect(keysBetween("a0", "a1", 0)).toEqual([]);
        expect(keysBetween(null, null, 3)).toEqual(["a0", "a1", "a2"]);
    });

    test("例子逐个照对：头尾与相邻整数之间", () => {
        expect(keyBetween(null, null)).toBe("a0");
        expect(keyBetween("a0", null)).toBe("a1");
        expect(keyBetween(null, "a0")).toBe("Zz");
        expect(keyBetween("a0", "a1")).toBe("a0V");
        expect(keysBetween("a0", "a1", 3)).toEqual(["a0G", "a0V", "a0l"]);
    });

    test("颠倒、相等的邻居与不合法的邻居是程序错误，抛出，不悄悄交换", () => {
        expect(() => keyBetween("a1", "a0")).toThrow();
        expect(() => keyBetween("a0", "a0")).toThrow();
        expect(() => keyBetween("a0V0", null)).toThrow();
    });

    test("往后追加、往前插各两万次，键最长 4 个字符，始终合法", () => {
        let tail = "a0";
        let head = "a0";
        let longest = 0;
        for (let count = 0; count < 20_000; count += 1) {
            tail = valid(keyBetween(tail, null));
            head = valid(keyBetween(null, head));
            longest = Math.max(longest, tail.length, head.length);
        }
        expect(longest).toBe(4);
    });

    test("同一个空隙里一再插入：上邻居不变时 1270 次、下邻居不变时 1524 次以内不超过 256 个字符，再往后是 order-exhausted", () => {
        // 这里只测键库层面的两个下限；经 World 写入时由局部重键兜住，有界性在写入层的用例里测。
        let low = "a0";
        let upperFixed = 0;
        for (let next = keyBetween(low, "a1"); next !== "order-exhausted"; next = keyBetween(low, "a1")) {
            low = next;
            upperFixed += 1;
        }
        let high = "a1";
        let lowerFixed = 0;
        for (let next = keyBetween("a0", high); next !== "order-exhausted"; next = keyBetween("a0", high)) {
            high = next;
            lowerFixed += 1;
        }
        expect({upperFixed, lowerFixed}).toEqual({upperFixed: 1270, lowerFixed: 1524});
        expect(Math.max(low.length, high.length)).toBeLessThanOrEqual(256);
    });

    test("邻居长到上限附近时再往它旁边生成得 order-exhausted，不返回超长的键", () => {
        let low = "a0";
        for (;;) {
            const next = keyBetween(low, "a1");
            if (next === "order-exhausted") break;
            low = next;
        }
        expect(low.length).toBeLessThanOrEqual(256);
        expect(keyBetween(low, "a1")).toBe("order-exhausted");
        expect(keysBetween(low, "a1", 2)).toBe("order-exhausted");
        // 另一侧不受影响：往最前、最后加仍然短。
        expect(valid(keyBetween(null, low)).length).toBeLessThan(10);
    });
});
