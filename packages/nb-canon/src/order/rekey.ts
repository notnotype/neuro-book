/**
 * 在全书键序的一个空隙里放一批新键，放不下时局部重键（docs/specs/canon/revisions.md 输出 26）。
 *
 * 为什么重键：同一空隙里一再插入，键每次多一两个字符（“结局先排、从头往后写”就是这样）。键长到 `REKEY_TRIGGER` 时，把空隙两侧
 * 各一段的变更连同新键一起重新生成，生成时的邻居是段外紧前、紧后的两个键，所以整段键又变短，段外的键与先后都不动。
 * 段从每侧 1 条起每次翻倍，取第一个让整段都不长于 `REKEY_TARGET` 的；这样重键的次数与条数都摊得很薄（规模在 `tests/rekey.test.ts`）。
 *
 * 调用方负责：把返回的 `rekeyed` 里已有变更的 `at` 改过去（走 `World.#derive`）、把新键与 `rekeyed` 的新键写进键序的写时副本
 * （`KeyIndex.updated`），后面的批才看得到。本函数不改传入的索引。
 */

import {MAX_REQUEST_OBJECTS, REKEY_SIDE_MAX, REKEY_TARGET, REKEY_TRIGGER} from "../core/limits";
import {keysBetween} from "./keys";
import type {KeyEntry, KeyIndex} from "./key-index";

export interface Rekeyed {
    readonly id: string;
    readonly from: string;
    readonly to: string;
}

export interface Placed {
    /** 这一批新键，按要排的先后。 */
    readonly keys: string[];
    /** 段里键变了的已有变更（键没变的不列）。 */
    readonly rekeyed: Rekeyed[];
}

export interface PlaceOptions {
    /** 要挪的一组变更的 id（revisions 输出 28）：先当作不在键序里，空隙与段都不算它们。 */
    readonly exclude?: ReadonlySet<string>;
    /** 这次修订里已经改了的对象数；加上段里的变更数超过 `MAX_REQUEST_OBJECTS` 时 `order-exhausted`（输出 33）。 */
    readonly changed?: number;
}

/** 每侧取到的段长依次是 1、2、4、…、256，最后是 `REKEY_SIDE_MAX`。 */
function sideWidths(): number[] {
    const widths: number[] = [];
    for (let width = 1; width < REKEY_SIDE_MAX; width *= 2) widths.push(width);
    widths.push(REKEY_SIDE_MAX);
    return widths;
}

const WIDTHS = sideWidths();

/** 空隙左边最近的几项，由近到远；多取一项当段外邻居。 */
function collectLeft(index: KeyIndex, after: string | null, exclude: ReadonlySet<string> | undefined): KeyEntry[] {
    const found: KeyEntry[] = [];
    let at = after === null ? 0 : index.upperBound(after);
    while (at > 0 && found.length <= REKEY_SIDE_MAX) {
        at -= 1;
        const entry = index.at(at)!;
        if (exclude?.has(entry[1]) !== true) found.push(entry);
    }
    return found;
}

/** 空隙右边最近的几项，由近到远；多取一项当段外邻居。 */
function collectRight(index: KeyIndex, before: string | null, exclude: ReadonlySet<string> | undefined): KeyEntry[] {
    const found: KeyEntry[] = [];
    let at = before === null ? index.size : index.lowerBound(before);
    while (at < index.size && found.length <= REKEY_SIDE_MAX) {
        const entry = index.at(at)!;
        at += 1;
        if (exclude?.has(entry[1]) !== true) found.push(entry);
    }
    return found;
}

/**
 * `after` 与 `before` 是空隙两侧的键（null 是最前、最后），两者之间（不算 `exclude`）没有别的键。放 `n` 个新键。
 * 失败只有一种：键长超过 `MAX_KEY_LENGTH`，或重键会让修订改的对象超过 `MAX_REQUEST_OBJECTS`，都是 `order-exhausted`。
 */
export function placeInGap(index: KeyIndex, after: string | null, before: string | null, n: number, options: PlaceOptions = {}): Placed | "order-exhausted" {
    if (n === 0) return {keys: [], rekeyed: []};
    const plain = keysBetween(after, before, n);
    if (plain !== "order-exhausted" && plain.every((key) => key.length <= REKEY_TRIGGER)) return {keys: plain, rekeyed: []};

    const left = collectLeft(index, after, options.exclude);
    const right = collectRight(index, before, options.exclude);
    // 两侧都不到最大段长就没东西可挪时，直接用原来的结果（不长于 256 才算数）。
    if (left.length === 0 && right.length === 0) return plain === "order-exhausted" ? plain : {keys: plain, rekeyed: []};

    let last: string[] | "order-exhausted" = "order-exhausted";
    let chosen = 0;
    for (const width of WIDTHS) {
        const takeLeft = Math.min(width, left.length);
        const takeRight = Math.min(width, right.length);
        // 段里的变更数与已改对象数加起来超过上限时不再往外扩；空隙里原本就放不下的算 `order-exhausted`。
        if (takeLeft + takeRight + (options.changed ?? 0) > MAX_REQUEST_OBJECTS) return "order-exhausted";
        const outerLeft = left[takeLeft]?.[0] ?? null;
        const outerRight = right[takeRight]?.[0] ?? null;
        const generated = keysBetween(outerLeft, outerRight, takeLeft + n + takeRight);
        last = generated;
        chosen = width;
        if (generated !== "order-exhausted") {
            const shortEnough = generated.every((key) => key.length <= REKEY_TARGET);
            const bothEnds = takeLeft === left.length && takeRight === right.length;
            if (shortEnough || bothEnds) break;
        } else if (takeLeft === left.length && takeRight === right.length) {
            break;
        }
    }
    if (last === "order-exhausted") return "order-exhausted";

    const takeLeft = Math.min(chosen, left.length);
    const takeRight = Math.min(chosen, right.length);
    // 左段由远到近排在最前，其后是新键，再后是右段由近到远。
    const leftSegment = left.slice(0, takeLeft).reverse();
    const rightSegment = right.slice(0, takeRight);
    const rekeyed: Rekeyed[] = [];
    leftSegment.forEach(([from, id], position) => {
        const to = last[position]!;
        if (to !== from) rekeyed.push({id, from, to});
    });
    const keys = last.slice(takeLeft, takeLeft + n);
    rightSegment.forEach(([from, id], position) => {
        const to = last[takeLeft + n + position]!;
        if (to !== from) rekeyed.push({id, from, to});
    });
    return {keys, rekeyed};
}
