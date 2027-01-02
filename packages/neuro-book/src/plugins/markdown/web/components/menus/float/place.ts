/**
 * 选区菜单与改写框那块浮层摆在哪（docs/specs/workbench/markdown-editing.md 输出 7、docs/specs/workbench/inline-ai.md 输出 3）。只算数，坐标都从稿面
 * 露出来的那一块（滚动容器，不含滚动条）的左上角起。
 */

export interface Area {
    readonly width: number;
    readonly height: number;
}
/** 浮层不能盖住的那几行：选中的字，写新稿时是光标所在的一段。上下可以超出露出来的那一块。 */
export interface Anchor {
    readonly left: number;
    readonly top: number;
    readonly bottom: number;
}
export type Side = "above" | "below";

/** 离稿面左右边缘至少这么远。 */
export const EDGE = 12;
/** 上下贴边时留的一点；比左右小，窄的一条菜单不必让出一整档。 */
const EDGE_BLOCK = 6;
const MENU_GAP = 8;
const CARD_GAP = 10;
/** 改写框比版心两边各宽这么多：框里的字与稿子左右大致对齐。 */
const CARD_OVERHANG = 12;
/** 版心放得很宽时改写框不跟着拉长：一行字太长不好读，按钮也离得太远。 */
export const CARD_MAX_WIDTH = 680;
/** 下面少于这么高、上面又更宽裕时，改写框放到选区上面。够画写要求的一行加一段对照。 */
const CARD_COMFORT = 260;
/** 上下都不到这么高时先把稿面滚开一点再打开。 */
const CARD_NEED = 200;
/** 再挤也留这么高，里面自己滚。 */
const CARD_MIN = 120;

/** 行下的小字贴着哪一行，差这么多以内都算。 */
const NOTE_REACH = 14;

/** 把紧挨着的行下小字算进要让开的范围：最后一行下面的，与第一行上面那一行的。 */
export function clearOf(rows: Pick<Anchor, "top" | "bottom">, notes: ReadonlyArray<{readonly top: number; readonly bottom: number}>): Pick<Anchor, "top" | "bottom"> {
    let {top, bottom} = rows;
    for (const note of notes) {
        if (note.bottom <= note.top) continue;
        if (Math.abs(note.top - rows.bottom) <= NOTE_REACH) bottom = Math.max(bottom, note.bottom);
        else if (Math.abs(note.bottom - rows.top) <= NOTE_REACH) top = Math.min(top, note.top);
    }
    return {top, bottom};
}

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));
const inset = (left: number, width: number, area: Area): number => Math.round(clamp(left, EDGE, area.width - width - EDGE));

/** 停着的一块，小按钮不压在它上面。 */
export interface Obstacle {
    readonly top: number;
    readonly bottom: number;
}
/** “也说说这几个字”的小按钮：摆法同菜单，但不压着改写框。选区紧挨着框、那一边放不下时换另一边；两边都不行时越过框，放在框的外面。 */
export function placePill(anchor: Anchor, area: Area, size: {readonly width: number; readonly height: number}, card: Obstacle | null): {readonly left: number; readonly top: number} {
    const {left, top} = placeMenu(anchor, area, size);
    const free = (at: number): boolean => at >= EDGE_BLOCK && at + size.height <= area.height - EDGE_BLOCK && (card === null || at + size.height <= card.top || at >= card.bottom);
    if (card === null) return {left, top};
    const spots = [anchor.top - size.height - MENU_GAP, anchor.bottom + MENU_GAP, card.top - size.height - EDGE_BLOCK, card.bottom + EDGE_BLOCK];
    return {left, top: Math.round(spots.find(free) ?? top)};
}

/** 菜单：放得下就在选区上面，否则在下面；选区把上下都占满时贴着露出来的顶边。 */
export function placeMenu(anchor: Anchor, area: Area, size: {readonly width: number; readonly height: number}): {readonly left: number; readonly top: number; readonly side: Side} {
    const left = inset(anchor.left - 8, size.width, area);
    const above = anchor.top - size.height - MENU_GAP;
    if (above >= EDGE_BLOCK && anchor.top <= area.height) return {left, top: Math.round(above), side: "above"};
    const below = anchor.bottom + MENU_GAP;
    if (below >= EDGE_BLOCK && below + size.height <= area.height - EDGE_BLOCK) return {left, top: Math.round(below), side: "below"};
    return {left, top: MENU_GAP, side: "above"};
}

const above = (anchor: Anchor): number => anchor.top - CARD_GAP - EDGE_BLOCK;
const below = (anchor: Anchor, area: Area): number => area.height - anchor.bottom - CARD_GAP - EDGE_BLOCK;

/** 打开改写框之前要把稿面往下滚多少（负数是往上）；用不着滚时为 0。 */
export function scrollForCard(anchor: Anchor, area: Area): number {
    const seen = anchor.bottom > 0 && anchor.top < area.height;
    // 窗口很矮时不强求：滚到选区下面留出半个窗口。
    const need = Math.min(CARD_NEED, area.height / 2);
    if (seen && Math.max(above(anchor), below(anchor, area)) >= need) return 0;
    return Math.round(anchor.bottom - (area.height - Math.min(CARD_COMFORT + CARD_GAP + EDGE_BLOCK, area.height / 2)));
}

/** 改写框放在选区哪一边：缺省在下面，稿往下长不用回头；只在打开时定，之后不换边。 */
export function cardSide(anchor: Anchor, area: Area): Side {
    return below(anchor, area) < CARD_COMFORT && above(anchor) > below(anchor, area) ? "above" : "below";
}

export function cardSpan(anchor: Anchor, column: {readonly left: number; readonly width: number}, area: Area): {readonly left: number; readonly width: number} {
    const width = Math.round(Math.min(column.width + CARD_OVERHANG * 2, area.width - EDGE * 2, CARD_MAX_WIDTH));
    // 版心比框宽时不靠版心的左缘：跟着选中的字，免得离得太远。
    const left = column.width > width ? anchor.left : column.left;
    return {left: inset(left - CARD_OVERHANG, width, area), width};
}

export const cardRoom = (anchor: Anchor, area: Area, side: Side): number => Math.max(CARD_MIN, Math.floor(side === "above" ? above(anchor) : below(anchor, area)));

/** 放在上面时底边对着选区不动、往上长；放在下面时顶边不动。挤得只剩最矮一档时不伸出露出来的那一块。 */
export function cardTop(anchor: Anchor, area: Area, side: Side, height: number): number {
    const top = side === "above" ? Math.max(EDGE_BLOCK, anchor.top - CARD_GAP - height) : Math.min(area.height - EDGE_BLOCK - height, anchor.bottom + CARD_GAP);
    return Math.round(top);
}

/** 那一段一点都看不见了：改写框收起来，换成稿纸底缘的一条提醒。露出不到半行也算看不见。稿面还没排出高度时说不上。 */
export const outOfSight = (anchor: Pick<Anchor, "top" | "bottom">, area: Area): boolean => area.height > 0 && (anchor.bottom < EDGE || anchor.top > area.height - EDGE);

type Rows = Pick<Anchor, "top" | "bottom">;
/** 这几行里有没有一行露在 `gaps` 的某一截里；露出不到半行不算。 */
export const inSight = (rows: readonly Rows[], gaps: readonly Rows[]): boolean => rows.some((row) => gaps.some((gap) => Math.min(row.bottom, gap.bottom) - Math.max(row.top, gap.top) >= Math.min(EDGE, row.bottom - row.top)));

/** 滚回来时给看哪一截：那一处放得下就是整个一处；放不下时只看改动，免得滚到了那一处、改动还在外面。 */
export function rowsToShow(place: Rows, changes: readonly Rows[], room: number): Rows {
    if (changes.length === 0 || place.bottom - place.top <= room - EDGE) return place;
    return {top: Math.min(...changes.map((row) => row.top)), bottom: Math.max(...changes.map((row) => row.bottom))};
}

/** 正在写的那一行要露在改写框（放在下面、停在底部时）与底缘之上：还要往下滚多少，不用滚时为 0。 */
export function scrollForCaret(bottom: number, area: Area, side: Side | "docked", height: number): number {
    const limit = side === "docked" ? dockClear(area, height).height : area.height - EDGE_BLOCK - (side === "below" ? height + CARD_GAP : CARD_GAP);
    return Math.max(0, bottom - limit);
}

/** 停在底部时离稿面底缘多远：与松烟墨底条、撤回条同一条基线。 */
const DOCK_GAP = 14;
/** 停在底部轻舱上缘与目标改稿末行之间的安全余量（≥30px，确保 0px 遮挡改稿末行）。 */
const DOCK_CLEAR_GAP = 34;
/** 停在底部时离稿面左右边缘的对称安全内距（星璃悬浮球支持自动让位，轻舱不再偏左挤压）。 */
export const DOCK_EDGE = 14;

/**
 * 停在底部时始终在稿面与版心中水平居中、左右对称；宽稿面延展至 CARD_MAX_WIDTH（680px），中窄稿面左右对称保留 DOCK_EDGE（14px）安全内距。
 */
export function dockSpan(column: {readonly left: number; readonly width: number}, area: Area): {readonly left: number; readonly width: number} {
    const maxWidth = Math.max(0, area.width - DOCK_EDGE * 2);
    const width = Math.round(Math.min(CARD_MAX_WIDTH, maxWidth));
    const centered = column.left + (column.width - width) / 2;
    const left = Math.round(clamp(centered, DOCK_EDGE, Math.max(DOCK_EDGE, area.width - DOCK_EDGE - width)));
    return {left, width};
}
export const dockTop = (area: Area, height: number): number => Math.round(area.height - DOCK_GAP - height);
/** 抽屉或大编辑框展开时也留出上面一截正文。 */
export const dockRoom = (area: Area): number => Math.max(CARD_MIN, Math.floor(area.height * 0.68));
/** 停在底部的框上面还露着多少安全稿面（扣掉 DOCK_CLEAR_GAP 确保改稿末行 0px 遮挡）。 */
export const dockClear = (area: Area, height: number): Area => ({width: area.width, height: Math.max(0, dockTop(area, height) - DOCK_CLEAR_GAP)});

/**
 * 把那一处整个露出来要往下滚多少（负数是往上），已经露全时为 0。只差末尾几行时滚到刚好露全，不大动；整个在外面时放到上部三分之一；比露出来的
 * 还高时从头看起。
 */
export function scrollToShow(anchor: Rows, area: Area): number {
    if (anchor.top >= EDGE && anchor.bottom <= area.height) return 0;
    const fits = anchor.bottom - anchor.top <= area.height - EDGE;
    if (fits && anchor.top >= EDGE && anchor.top < area.height) return Math.round(anchor.bottom - area.height);
    const third = Math.round(area.height / 3);
    return Math.round(anchor.top - Math.max(EDGE, Math.min(third, area.height - (anchor.bottom - anchor.top))));
}
