/** 稿子一个字一个字出来的快慢（docs/specs/workbench/inline-ai.md 输出 5）：行内的改稿与整章的稿同一套。 */

/** 出字至少这么快（字每秒），比默读稍快；来得多了就加快，积着的半秒放完，看着不断不冲。 */
const TYPE_RATE = 45;
const CATCH_UP_S = 0.5;
/** 整篇都到了以后，剩下的最多再打这么久。 */
const TAIL_S = 0.9;

/**
 * 隔了 `elapsed` 毫秒的一帧里往外放几个字（可以是小数，由调用方累加）。`rest` 是还没放的；`tail` 是整篇到齐时剩下的，还在来时为 null。
 * 标签页藏着时两帧隔得很久，也只当过了一小会儿，回来不会忽然冲出一大段。
 */
export function typed(elapsed: number, rest: number, tail: number | null): number {
    return Math.max(TYPE_RATE, tail === null ? rest / CATCH_UP_S : tail / TAIL_S) * Math.max(0, Math.min(elapsed, 100)) / 1000;
}
