/**
 * 宿主本窗口提交的结构变化的预告（docs/specs/ui/virtual-tree.md 的“动画”）：宿主在提交之前发出，树在之后的刷新里认出这些行 id
 * 才放动画。其它原因的刷新（外部改动、别的窗口）没有预告，也就没有动画。
 */
export interface MotionNote {
    /** 每份预告不同：同样内容的两次提交也要各认一次。 */
    readonly id: number;
    /** 移动、放到指定位置与调整顺序：原 id → 新 id（调整顺序两者相同）。 */
    readonly moves: ReadonlyArray<{readonly from: string; readonly to: string}>;
    /** 新建与粘贴出来的行。 */
    readonly arrivals: ReadonlyArray<string>;
    /** 要删除的行。 */
    readonly departures: ReadonlyArray<string>;
}
