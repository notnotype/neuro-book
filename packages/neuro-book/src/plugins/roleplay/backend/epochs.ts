/**
 * 分块前情（docs/specs/roleplay/trial.md 输出 20）：历史长到高水位时，把最旧的一整块折成一份冻结的前情，压到低水位；两次之间一段也
 * 不丢，请求的前缀才保持不变。前情记着它收到哪一段为止，只有走过那一段的走向才用它，所以分支之间不串。纯函数。
 */

import {excerptOf} from "./tree";
import type {Epoch, Game, GameNode} from "./store";

export interface Watermarks {
    readonly high: number;
    readonly low: number;
}

const HIGH = 56_000;
const LOW_SHARE = 3 / 7;
export const RECAP_MAX = 6000;

/** `room` 是这个模型留给历史的字数；一个汉字约一个 token。 */
export function watermarksFor(room: number): Watermarks {
    const high = Math.min(HIGH, room);
    return {high, low: Math.floor(high * LOW_SHARE)};
}

export interface Span {
    readonly epoch: Epoch | null;
    /** 前情之后的原文。 */
    readonly rest: readonly GameNode[];
}

/** 这条走向用哪份前情：收得最靠后的一份。 */
export function spanOf(game: Game, path: readonly GameNode[]): Span {
    const at = new Map(path.map((node, index) => [node.id, index]));
    let best: {readonly epoch: Epoch; readonly index: number} | null = null;
    for (const epoch of game.epochs ?? []) {
        const index = at.get(epoch.upTo);
        if (index !== undefined && (best === null || index >= best.index)) best = {epoch, index};
    }
    return best === null ? {epoch: null, rest: path} : {epoch: best.epoch, rest: path.slice(best.index + 1)};
}

/** 要折起的段数；没到高水位是 0。最后一段总留着：它是这一轮要回应的。 */
export function foldCount(rest: readonly GameNode[], sizeOf: (node: GameNode) => number, marks: Watermarks): number {
    let left = rest.reduce((sum, node) => sum + sizeOf(node), 0);
    if (left <= marks.high) return 0;
    let count = 0;
    while (count < rest.length - 1 && (left > marks.low || rest[count - 1]?.kind !== "host")) {
        left -= sizeOf(rest[count]!);
        count += 1;
    }
    return count;
}

/** 摘要请求没成时的前情：旧前情加每段的头一句，超长时先去掉最旧的。 */
export function digest(previous: string, nodes: readonly GameNode[]): string {
    const lines = [...previous.split("\n").filter((line) => line.trim() !== ""), ...nodes.filter((node) => node.kind !== "director").map((node) => excerptOf(node.text, 60))];
    let chars = lines.reduce((sum, line) => sum + line.length + 1, 0);
    while (lines.length > 1 && chars > RECAP_MAX) chars -= lines.shift()!.length + 1;
    return lines.join("\n").slice(0, RECAP_MAX);
}
