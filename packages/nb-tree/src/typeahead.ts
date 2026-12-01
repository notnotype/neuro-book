/**
 * 按字母跳转（docs/specs/ui/virtual-tree.md 的“按键”，同 WAI-ARIA 树的 type-ahead）：打一个或连着打几个字，焦点跳到下一个
 * 名字以它们开头的行。连打的间隔由宿主计时（`TYPEAHEAD_RESET` 内算同一串），这里只按给的前缀找。
 */

import {isFocusable} from "./rows";
import type {TreeRow} from "./rows";

/** 两次按键相隔超过这么多毫秒，重新开始一串。 */
export const TYPEAHEAD_RESET = 500;

/**
 * 从焦点行的下一行起（到底了绕回顶上）找第一个名字以 `prefix` 开头的能聚焦的行，不分大小写；同一个字连打（“aaa”）时只按
 * 一个字找下一个，在同字头的几行之间轮着走。找不到为 null。
 */
export function findByPrefix<Row extends TreeRow>(rows: ReadonlyArray<Row>, focus: string | null, prefix: string, labelOf: (row: Row) => string): string | null {
    const typed = prefix.toLocaleLowerCase();
    if (typed === "") return null;
    const repeated = [...typed].every((char) => char === typed[0]);
    const wanted = repeated ? typed[0]! : typed;
    const order = rows.filter(isFocusable);
    const at = focus === null ? -1 : order.findIndex((row) => row.id === focus);
    // 一串的第一个字从下一行找；接着打的字（不重复）先看当前行还对不对得上。
    const start = repeated || typed.length === 1 ? at + 1 : Math.max(at, 0);
    for (let step = 0; step < order.length; step += 1) {
        const row = order[(start + step) % order.length]!;
        if (labelOf(row).toLocaleLowerCase().startsWith(wanted)) return row.id;
    }
    return null;
}
