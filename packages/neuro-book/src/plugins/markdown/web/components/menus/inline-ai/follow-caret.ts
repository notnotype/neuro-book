const AHEAD_LINES = 1.6;

/**
 * 稿子快写到框、底缘那里了：稿面往下走剩下的一小截，一帧调一次，看着是滑过去的。提前一行多就开始走，折行、另起一段时新的一行一出来就在框上面；
 * 来得太快、已经被挡住的那一截当即补上。走了时返回走之前停在哪；不用走、到底了没得再走时为 null。
 */
export function stepToCaret(prose: HTMLElement | undefined, scroller: HTMLElement | null, float: {hiddenBelow(bottom: number): number} | null): number | null {
    const caret = prose?.querySelector(".nb-inline-draft-caret");
    if (scroller === null || float === null || caret == null) return null;
    const {bottom} = caret.getBoundingClientRect();
    const line = Number.parseFloat(getComputedStyle(caret).lineHeight);
    const rest = float.hiddenBelow(bottom + (Number.isFinite(line) ? line * AHEAD_LINES : 0));
    if (rest < 1) return null;
    const before = scroller.scrollTop;
    scroller.scrollTop = before + Math.max(1, float.hiddenBelow(bottom), rest * 0.18);
    return scroller.scrollTop === before ? null : before;
}
