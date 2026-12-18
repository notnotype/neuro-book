/**
 * 先后键的格式判定（docs/specs/canon/model.md 输出 41）。单独一个文件、不引生成用的库：前端与 `./schema` 只要判格式，
 * 不该为它带上 `fractional-indexing`（`architecture.test.ts` 检查 `./schema` 的依赖闭包）。
 */

import {MAX_KEY_LENGTH} from "../core/limits";

const KEY_CHARS = /^[0-9A-Za-z]+$/u;

/** 头定整数部分的字符数（含头）：`a`…`z` 是 2…27，`Z`…`A` 也是 2…27；不是字母时返回 null。 */
function integerLength(head: string): number | null {
    if (head >= "a" && head <= "z") return head.charCodeAt(0) - 97 + 2;
    if (head >= "A" && head <= "Z") return 90 - head.charCodeAt(0) + 2;
    return null;
}

/** 最小的整数部分：不能单独作键，否则它之前就没有键了；后面带小数部分时可以。 */
export const SMALLEST_INTEGER = `A${"0".repeat(26)}`;

/** 按 model.md 输出 41 逐条判一个字符串是不是合法的先后键。 */
export function isValidKey(key: string): boolean {
    if (key.length === 0 || key.length > MAX_KEY_LENGTH || !KEY_CHARS.test(key)) return false;
    const integer = integerLength(key[0]!);
    if (integer === null || key.length < integer) return false;
    if (key === SMALLEST_INTEGER) return false;
    return key.length === integer || key[key.length - 1] !== "0";
}
