/**
 * 先后键的格式与生成（docs/specs/canon/model.md 输出 41、revisions.md 输出 26）。
 *
 * 生成交给 `fractional-indexing` 4.0.0：键是整数头加小数部分，往后追加与往前插只让整数部分变长，生成只看相邻的两个键。
 * 库不管的三件事在这里补：字符集与格式的判定（库的校验不查字符集，也不导出）、颠倒或相等的邻居（库会悄悄交换或抛错，
 * 这里当程序错误抛出，调用方只传全书有序数组里相邻的两个键）、长度上限（库没有，超过 256 个字符返回 `order-exhausted`）。
 * 同一空隙里一再插入会让键线性变长，由 `rekey.ts` 的局部重键兜住，不在这里处理。
 */

import {generateKeyBetween, generateNKeysBetween} from "fractional-indexing";
import {MAX_KEY_LENGTH} from "../core/limits";
import {isValidKey, SMALLEST_INTEGER} from "./key-format";

export {isValidKey};

/** 键长超过上限：调用方给出 `order-exhausted`。 */
export type OrderExhausted = "order-exhausted";

function assertOrdered(a: string | null, b: string | null): void {
    if (a !== null && !isValidKey(a) && a !== SMALLEST_INTEGER) throw new Error(`invalid key ${a}`);
    if (b !== null && !isValidKey(b)) throw new Error(`invalid key ${b}`);
    if (a !== null && b !== null && !(a < b)) throw new Error(`keys out of order: ${a} >= ${b}`);
}

/** `a` 与 `b` 之间的一个键；`a` 为 null 是往最前插，`b` 为 null 是往最后追加。 */
export function keyBetween(a: string | null, b: string | null): string | OrderExhausted {
    assertOrdered(a, b);
    const key = generateKeyBetween(a, b);
    return key.length > MAX_KEY_LENGTH ? "order-exhausted" : key;
}

/** `a` 与 `b` 之间的 `n` 个严格递增的键；其中任何一个超过长度上限就整批 `order-exhausted`。 */
export function keysBetween(a: string | null, b: string | null, n: number): string[] | OrderExhausted {
    assertOrdered(a, b);
    if (n === 0) return [];
    const keys = generateNKeysBetween(a, b, n);
    return keys.some((key) => key.length > MAX_KEY_LENGTH) ? "order-exhausted" : keys;
}
