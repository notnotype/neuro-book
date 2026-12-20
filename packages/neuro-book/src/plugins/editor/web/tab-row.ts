/**
 * 一行标签各多宽（docs/specs/workbench/editor.md 输出 76、77）：给标签栏的宽度与每个标签的全宽，算出宽度、要不要滚动、固定标签停不停在左边。
 * 纯计算，不碰 DOM；画在 `EditorTabBar`，滚动在 `TabStrip`。
 *
 * 依次试：都按全宽；选中的保持全宽、别的一起收窄到下限；再放不下就滚动，右端让出“全部标签”按钮的位置。
 */

/** 行首行尾的留白，也给选中那张的两脚留位。 */
export const TAB_ROW_LEAD = 20;
/** 固定标签与普通标签之间：普通标签从这里开始滚，选中那张的脚不被滚动区裁掉。 */
export const TAB_ROW_PIN_GAP = 8;
/** 一张标签的全宽上限。 */
export const TAB_ROW_MAX = 224;
/** 没选中的最窄收到这么宽：图标与约五个汉字；名字本来就短的按全宽。 */
export const TAB_ROW_MIN = 120;
/** 右端“全部标签”按钮占的宽度。 */
export const TAB_ROW_LIST_BUTTON = 36;
/** 选中的标签再窄也要这么宽：图标、关闭按钮与一个字。 */
export const TAB_ROW_ACTIVE_MIN = 72;
/** 停在左边不滚的固定标签最多占标签区的几成，再多就整排一起滚。 */
const PINNED_SHARE = 0.4;

export interface TabRowItem {
    readonly id: string;
    /** 名字全显示时的宽度（已按 `TAB_ROW_MAX` 封顶）。 */
    readonly full: number;
    readonly pinned: boolean;
}

export interface TabRowLayout {
    readonly widths: ReadonlyMap<string, number>;
    /** 收到下限还放不下：要滚动，“全部标签”按钮出现。 */
    readonly overflow: boolean;
    /** 滚动时固定标签停在左边不动；否则整排一起滚。 */
    readonly pinsStay: boolean;
    /** 连续关闭时行尾补的空白，见 `holdTabRow`。 */
    readonly slack: number;
}

const sum = (values: ReadonlyArray<number>): number => values.reduce((total, value) => total + value, 0);

/** 全部标签按全名摆要多宽，含行首行尾。 */
export function tabRowWants(items: ReadonlyArray<TabRowItem>): number {
    return sum(items.map((item) => item.full)) + 2 * TAB_ROW_LEAD + gapOf(items);
}

/** 两种标签都有时中间才有间隔。 */
const gapOf = (items: ReadonlyArray<TabRowItem>): number => (items.some((item) => item.pinned) && items.some((item) => !item.pinned) ? TAB_ROW_PIN_GAP : 0);

/** `width` 是标签栏整条的宽度，含“全部标签”按钮的位置。 */
export function layoutTabRow({items, active, width}: {readonly items: ReadonlyArray<TabRowItem>; readonly active: string | null; readonly width: number}): TabRowLayout {
    const gap = gapOf(items);
    const room = width - 2 * TAB_ROW_LEAD - gap;
    const least = (item: TabRowItem): number => Math.min(item.full, TAB_ROW_MIN);
    /** 没选中的最宽到 `cap` 时各多宽。 */
    const capped = (cap: number): number[] => items.map((item) => (item.id === active ? item.full : Math.min(item.full, cap)));
    const result = (widths: ReadonlyArray<number>, overflow: boolean, pinsStay: boolean): TabRowLayout => ({widths: new Map(items.map((item, at) => [item.id, widths[at] as number] as const)), overflow, pinsStay, slack: 0});

    if (sum(capped(TAB_ROW_MAX)) <= room) return result(capped(TAB_ROW_MAX), false, true);
    if (sum(capped(TAB_ROW_MIN)) <= room) {
        // 找一个共同的上限，让它们加起来刚好填满。
        let low = TAB_ROW_MIN;
        let high = TAB_ROW_MAX;
        for (let step = 0; step < 12; step += 1) {
            const middle = (low + high) / 2;
            if (sum(capped(middle)) <= room) low = middle;
            else high = middle;
        }
        return result(capped(low).map((value, at) => (items[at]?.id === active ? value : Math.max(least(items[at] as TabRowItem), Math.floor(value)))), false, true);
    }

    // 只有一张：名单帮不上忙，不为它摆按钮，把地方留给标签自己。
    if (items.length === 1) return result(items.map((item) => Math.max(TAB_ROW_ACTIVE_MIN, Math.min(item.full, room))), false, true);

    const view = width - TAB_ROW_LIST_BUTTON - 2 * TAB_ROW_LEAD;
    const pins = items.filter((item) => item.pinned);
    const normals = items.filter((item) => !item.pinned);
    // 两个条件都不看此刻选中的是谁，换标签时固定标签不会一会儿停住一会儿跟着滚：占几成按都收窄时算，剩下的地方按最长的固定标签被选中时算。
    const widest = (group: ReadonlyArray<TabRowItem>): number => Math.max(0, ...group.map((item) => item.full));
    const pinned = sum(pins.map(least));
    const grown = pinned + Math.max(0, ...pins.map((item) => item.full - least(item)));
    const pinsStay = pins.length === 0 || (normals.length > 0 && pinned <= width * PINNED_SHARE && view - gap - grown >= widest(normals));
    const widths = items.map((item) => (item.id === active ? Math.max(TAB_ROW_ACTIVE_MIN, Math.min(item.full, view)) : least(item)));
    return result(widths, true, pinsStay);
}

/**
 * 用指针关掉 `closed` 之后先不重排（输出 77）：同一段里补上来的那张换成刚关掉的那张的宽度，关闭按钮就留在指针下面，其余宽度不变。
 * 行尾补上少掉的宽度：滚到底时关一张，浏览器会把滚动位置往回夹，标签会从指针下跑掉。最后一张后面没有补上来的，不强求。
 * `items` 是关掉之前的。
 */
export function holdTabRow(layout: TabRowLayout, items: ReadonlyArray<TabRowItem>, closed: string): TabRowLayout {
    const at = items.findIndex((item) => item.id === closed);
    const width = layout.widths.get(closed);
    if (at < 0 || width === undefined) return layout;
    const widths = new Map(layout.widths);
    widths.delete(closed);
    const next = items[at + 1];
    if (next === undefined || next.pinned !== items[at]?.pinned) return {...layout, widths, slack: layout.slack + width};
    const lost = layout.widths.get(next.id) ?? 0;
    widths.set(next.id, width);
    return {...layout, widths, slack: layout.slack + lost};
}
