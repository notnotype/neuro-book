/**
 * 叠页标签怎么摆（docs/specs/workbench/editor.md 输出 76、77）：给一行的宽度与每个标签的全宽，算出哪些露面、各多宽、从哪里开始。
 * 纯计算，不碰 DOM；画法与动效在 `vue/TabStack.vue`。
 *
 * 依次试：都按全宽；选中的保持全宽、别的一起收窄；还放不下就只摆选中的与它附近的，其余收进左右两摞；
 * 窄到两摞夹不下一张时只摆选中的，别的全收进右边一摞。
 */

/** 第一张（或左边那摞）离行首的距离；行尾留同样多给最后一张的脚与圆角。 */
export const TAB_STACK_LEAD = 20;
/** 一摞的宽度。 */
export const TAB_STACK_PILE = 44;
/** 没选中的标签最窄收到这么宽。 */
export const TAB_STACK_MIN = 104;
/** 一张标签的全宽上限。 */
export const TAB_STACK_MAX = 224;
/** 可用宽度不到它，两摞之间夹不下一张标签。 */
const LONE_BELOW = 180;
/** 选中的标签再窄也要这么宽：图标、关闭按钮与一个字。 */
const ACTIVE_MIN = 72;
/** 连续关闭时前一张临时加宽的上限。 */
const HOLD_MAX = 320;

export interface TabStackItem {
    readonly id: string;
    /** 名字全显示时的宽度（已按 `TAB_STACK_MAX` 封顶）。 */
    readonly full: number;
}

/**
 * 用指针关掉一张之后暂时冻住的宽度（输出 77）：补上来的那张右边对齐刚关掉的那张，关闭按钮留在指针下面。
 * `lead`：左边那摞的位置留着，哪怕它刚空了，否则整行往左移一摞，按钮就从指针下跑了。
 */
export interface TabStackHold {
    readonly widths: ReadonlyMap<string, number>;
    readonly lead: boolean;
}

/** 上一次摆的结果里要记住的：选中的没换、标签没变，只是宽度变了时，从 `base` 那个窗口重新算，收起再放回来标签不挪地方。 */
export interface TabStackMemory {
    readonly signature: string;
    readonly base: number;
    readonly from: number;
}

export interface TabStackPlacement {
    readonly id: string;
    /** 收进了哪一摞；露面的是 null。 */
    readonly tucked: "before" | "after" | null;
    /** 左缘，从这一行的左端量。收起来的落在它那一摞上。 */
    readonly x: number;
    readonly width: number;
    readonly full: number;
    /** 在选中的前面、后面，还是它自己：决定压在谁下面。 */
    readonly side: "before" | "active" | "after";
}

export interface TabStackPile {
    readonly count: number;
    readonly x: number;
}

export interface TabStackLayout {
    readonly placements: ReadonlyArray<TabStackPlacement>;
    readonly before: TabStackPile | null;
    readonly after: TabStackPile | null;
    /** 露面的标签与两摞到哪里为止。 */
    readonly end: number;
    readonly memory: TabStackMemory;
}

export interface TabStackInput {
    readonly items: ReadonlyArray<TabStackItem>;
    readonly active: string | null;
    /** 这一行的宽度（已经去掉右边的按钮）。 */
    readonly width: number;
    readonly memory: TabStackMemory | null;
    readonly hold: TabStackHold | null;
}

const sum = (values: ReadonlyArray<number>): number => values.reduce((total, value) => total + value, 0);

export function layoutTabStack({items, active, width, memory, hold}: TabStackInput): TabStackLayout {
    const count = items.length;
    const signature = JSON.stringify([items.map((item) => item.id), active]);
    if (count === 0) return {placements: [], before: null, after: null, end: TAB_STACK_LEAD, memory: {signature, base: 0, from: 0}};
    const selected = Math.max(0, items.findIndex((item) => item.id === active));
    const room = Math.max(0, width - 2 * TAB_STACK_LEAD);
    const full = items.map((item) => item.full);

    if (count > 1 && room < LONE_BELOW) {
        const only = Math.max(ACTIVE_MIN, Math.min(full[selected] as number, room - TAB_STACK_PILE));
        const end = TAB_STACK_LEAD + only;
        return {
            placements: items.map((item, at) => ({
                id: item.id, full: item.full, side: sideOf(at, selected),
                ...(at === selected ? {tucked: null, x: TAB_STACK_LEAD, width: only} : {tucked: "after" as const, x: end, width: TAB_STACK_PILE}),
            })),
            before: null,
            after: {count: count - 1, x: end},
            end: end + TAB_STACK_PILE,
            memory: {signature, base: selected, from: selected},
        };
    }

    /** 选中的最宽能到多少：给两侧各留一摞；只有一张时没有摞。 */
    const widest = count === 1 ? room : room - 2 * TAB_STACK_PILE;
    /** 这一张至少要多宽：冻着的按冻着的，选中的尽量全宽，别的收到下限。 */
    const least = items.map((item, at) => hold?.widths.get(item.id) ?? (at === selected ? Math.max(ACTIVE_MIN, Math.min(item.full, widest)) : Math.min(item.full, TAB_STACK_MIN)));
    const held = hold?.lead === true;
    const need = (from: number, to: number): number => sum(least.slice(from, to));
    const space = (from: number, to: number): number => room - (from > 0 || held ? TAB_STACK_PILE : 0) - (to < count ? TAB_STACK_PILE : 0);
    const fits = (from: number, to: number): boolean => need(from, to) <= space(from, to);

    let from = 0;
    let to = count;
    if (!fits(0, count)) {
        const extend = (start: number): number => {
            let end = start + 1;
            while (end < count && fits(start, end + 1)) end += 1;
            return end;
        };
        const start = memory === null ? 0 : memory.signature === signature ? memory.base : memory.from;
        from = Math.min(start, selected);
        to = extend(from);
        while (selected >= to) {
            from += 1;
            to = extend(from);
        }
        while (from > 0 && fits(from - 1, to)) from -= 1;
    }

    if (hold === null) {
        // `widest` 按两侧都有摞留的位置；最后只有一摞时，多出来的先还给选中的，名字能显示全就不截断。
        least[selected] = Math.min(full[selected] as number, (least[selected] as number) + Math.max(0, space(from, to) - need(from, to)));
    }
    const widths = [...least];
    if (hold === null) {
        // 剩下的宽度平分给没显示全的：找一个共同的上限，让它们加起来刚好填满。
        const capped = (cap: number): number[] => items.map((item, at) => (at === selected ? (least[at] as number) : Math.min(item.full, cap)));
        let low = TAB_STACK_MIN;
        let high = TAB_STACK_MAX;
        for (let step = 0; step < 12; step += 1) {
            const middle = (low + high) / 2;
            if (sum(capped(middle).slice(from, to)) <= space(from, to)) low = middle;
            else high = middle;
        }
        capped(low).forEach((value, at) => {
            widths[at] = Math.max(widths[at] as number, Math.floor(value));
        });
    }

    let x = TAB_STACK_LEAD + (from > 0 || held ? TAB_STACK_PILE : 0);
    const end = x + sum(widths.slice(from, to));
    const placements = items.map((item, at): TabStackPlacement => {
        const base = {id: item.id, full: item.full, side: sideOf(at, selected)};
        if (at < from) return {...base, tucked: "before", x: TAB_STACK_LEAD, width: TAB_STACK_PILE};
        if (at >= to) return {...base, tucked: "after", x: end, width: TAB_STACK_PILE};
        const placed = {...base, tucked: null, x, width: widths[at] as number};
        x += placed.width;
        return placed;
    });
    return {
        placements,
        before: from > 0 ? {count: from, x: TAB_STACK_LEAD} : null,
        after: to < count ? {count: count - to, x: end} : null,
        end: end + (to < count ? TAB_STACK_PILE : 0),
        memory: {signature, base: memory?.signature === signature ? memory.base : from, from},
    };
}

const sideOf = (at: number, selected: number): TabStackPlacement["side"] => (at === selected ? "active" : at < selected ? "before" : "after");

/**
 * 拖着标签换序时怎么摆：露面的还是那几张、宽度都不变，只按 `ids` 的新顺序排。插到哪是按拿起时量的几何判的，这时重新收窄会和判定对不上。
 * `ids` 里有这份摆法没有的标签（从别的组拖来的）时返回 null，由调用方重新摆。
 */
export function reorderTabStack(layout: TabStackLayout, ids: ReadonlyArray<string>): TabStackLayout | null {
    const known = new Map(layout.placements.map((placement) => [placement.id, placement] as const));
    const ordered = ids.map((id) => known.get(id));
    if (!ordered.every((placement) => placement !== undefined)) return null;
    const selected = Math.max(0, ordered.findIndex((placement) => placement.side === "active"));
    let x = TAB_STACK_LEAD + (layout.before === null ? 0 : TAB_STACK_PILE);
    const end = x + sum(ordered.map((placement) => (placement.tucked === null ? placement.width : 0)));
    const placements = ordered.map((placement, at): TabStackPlacement => {
        const side = sideOf(at, selected);
        if (placement.tucked !== null) return {...placement, side, x: placement.tucked === "before" ? TAB_STACK_LEAD : end};
        const placed = {...placement, side, x};
        x += placement.width;
        return placed;
    });
    return {...layout, placements, after: layout.after === null ? null : {...layout.after, x: end}, end: end + (layout.after === null ? 0 : TAB_STACK_PILE)};
}

/**
 * 用指针关掉 `id` 时要冻住的宽度；在它还在标签条里时算。没露面的标签没有指针能点，返回 null。
 * `edge`：它画出来的右边，展开着（`widenedTab`）时和摆的不一样，关闭按钮跟着展开后的右边。
 */
export function holdTabStack(layout: TabStackLayout, id: string, previous: TabStackHold | null, edge?: number): TabStackHold | null {
    const at = layout.placements.findIndex((placement) => placement.id === id);
    const closed = layout.placements[at];
    if (closed === undefined || closed.tucked !== null) return null;
    const right = edge ?? closed.x + closed.width;
    const widths = new Map(layout.placements.flatMap((placement) => (placement.tucked === null && placement.id !== id ? [[placement.id, placement.width] as const] : [])));
    const next = layout.placements[at + 1];
    const before = layout.placements[at - 1];
    const lastTucked = layout.placements.findLast((placement) => placement.tucked === "before");
    if (next !== undefined) widths.set(next.id, right - closed.x);
    else if (lastTucked !== undefined) widths.set(lastTucked.id, closed.width);
    else if (before !== undefined) widths.set(before.id, Math.min(HOLD_MAX, right - before.x));
    return {widths, lead: layout.before !== null || previous?.lead === true};
}

/** 停在名字没显示全的标签上时它展开到哪里（输出 76）：右边不够就往左挪，别的标签不动。 */
export function widenedTab(placement: TabStackPlacement, end: number): {readonly x: number; readonly width: number} {
    const right = Math.max(end, placement.x + placement.width);
    return {x: Math.max(TAB_STACK_LEAD, Math.min(placement.x, right - placement.full)), width: placement.full};
}
