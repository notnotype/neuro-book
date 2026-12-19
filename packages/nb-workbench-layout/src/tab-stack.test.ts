/** 叠页标签的摆法（docs/specs/workbench/editor.md 输出 76、77）：放得下、收窄、收进两摞、只剩一张，宽度来回变，连续关闭。 */
import {describe, expect, test} from "bun:test";

import {holdTabStack, layoutTabStack, reorderTabStack, TAB_STACK_LEAD, TAB_STACK_MIN, TAB_STACK_PILE, widenedTab} from "./tab-stack";
import type {TabStackHold, TabStackLayout, TabStackMemory} from "./tab-stack";

const items = (count: number, full = 150) => Array.from({length: count}, (_, at) => ({id: `t${String(at)}`, full}));
const lay = (count: number, active: number, width: number, extra: {full?: number; memory?: TabStackMemory | null; hold?: TabStackHold | null} = {}): TabStackLayout =>
    layoutTabStack({items: items(count, extra.full), active: `t${String(active)}`, width, memory: extra.memory ?? null, hold: extra.hold ?? null});
const shown = (layout: TabStackLayout): string[] => layout.placements.filter((placement) => placement.tucked === null).map((placement) => placement.id);
const widthOf = (layout: TabStackLayout, id: string): number => layout.placements.find((placement) => placement.id === id)?.width ?? -1;

/** 露面的标签首尾相接，两摞加露面的正好是全部，选中的露面，不超出可用宽度。 */
function expectSound(layout: TabStackLayout, count: number, active: string, width: number): void {
    const visible = layout.placements.filter((placement) => placement.tucked === null);
    visible.forEach((placement, at) => {
        if (at > 0) expect(placement.x).toBe((visible[at - 1]?.x ?? 0) + (visible[at - 1]?.width ?? 0));
    });
    expect(visible.length + (layout.before?.count ?? 0) + (layout.after?.count ?? 0)).toBe(count);
    expect(visible.map((placement) => placement.id)).toContain(active);
    expect(layout.end).toBeLessThanOrEqual(width - TAB_STACK_LEAD);
}

describe("layoutTabStack", () => {
    test("都放得下时每张按全宽，没有摞", () => {
        const layout = lay(3, 1, 700);
        expect(layout.placements.map((placement) => [placement.x, placement.width])).toEqual([[20, 150], [170, 150], [320, 150]]);
        expect([layout.before, layout.after]).toEqual([null, null]);
        expect(layout.placements.map((placement) => placement.side)).toEqual(["before", "active", "after"]);
    });

    test("稍挤时选中的保持全宽，别的一起收窄、平分剩下的宽度", () => {
        const layout = lay(5, 2, 640);
        expect(widthOf(layout, "t2")).toBe(150);
        const others = ["t0", "t1", "t3", "t4"].map((id) => widthOf(layout, id));
        expect(new Set(others).size).toBe(1);
        expect(others[0]).toBeGreaterThanOrEqual(TAB_STACK_MIN);
        expect(others[0]).toBeLessThan(150);
        expect(shown(layout)).toHaveLength(5);
        expectSound(layout, 5, "t2", 640);
    });

    test("本来就短的标签不因别的收窄而变宽", () => {
        const layout = layoutTabStack({items: [{id: "short", full: 80}, {id: "a", full: 220}, {id: "b", full: 220}, {id: "c", full: 220}], active: "a", width: 640, memory: null, hold: null});
        expect(widthOf(layout, "short")).toBe(80);
        expectSound(layout, 4, "a", 640);
    });

    test("还放不下时收进两摞，选中的在中间也露面", () => {
        for (const active of [0, 7, 14]) {
            const layout = lay(15, active, 620);
            expectSound(layout, 15, `t${String(active)}`, 620);
            expect(shown(layout).length).toBeGreaterThan(1);
            expect(layout.before === null).toBe(active === 0);
            expect(layout.after === null).toBe(active === 14);
        }
    });

    test("只有一侧有摞时，另一侧省下的地方先给选中的：名字放得下就不截断", () => {
        const layout = lay(2, 1, 221, {full: 120});
        expect(shown(layout)).toEqual(["t1"]);
        expect([layout.before?.count, layout.after]).toEqual([1, null]);
        expect(widthOf(layout, "t1")).toBe(120);
        expectSound(layout, 2, "t1", 221);
    });

    test("选中的已经露面时窗口不动，没露面才挪到刚好露出", () => {
        const first = lay(15, 0, 620);
        const last = Number(shown(first).at(-1)?.slice(1));
        const within = lay(15, last, 620, {memory: first.memory});
        expect(shown(within)).toContain("t0");
        const beyond = lay(15, last + 1, 620, {memory: within.memory});
        expect(shown(beyond).at(-1)).toBe(`t${String(last + 1)}`);
    });

    test("只是宽度变了：收窄再变回来，露面的还是原来那些", () => {
        const wide = lay(15, 8, 900);
        const narrow = lay(15, 8, 500, {memory: wide.memory});
        expect(shown(narrow)).not.toEqual(shown(wide));
        expect(shown(lay(15, 8, 900, {memory: narrow.memory}))).toEqual(shown(wide));
    });

    test("只有一个标签时没有摞：窄到放不下全宽，就占满这一行", () => {
        expect(widthOf(lay(1, 0, 147), "t0")).toBe(147 - 2 * TAB_STACK_LEAD);
        expect(widthOf(lay(1, 0, 400), "t0")).toBe(150);
    });

    test("窄到两摞夹不下一张时只摆选中的，别的都在右边一摞", () => {
        const layout = lay(6, 3, 180);
        expect(shown(layout)).toEqual(["t3"]);
        expect([layout.before, layout.after?.count]).toEqual([null, 5]);
        expect(layout.after?.x).toBe(TAB_STACK_LEAD + widthOf(layout, "t3"));
        expect(layout.end).toBe((layout.after?.x ?? 0) + TAB_STACK_PILE);
        expect(shown(lay(1, 0, 180))).toEqual(["t0"]);
    });

    test("没有标签、没有选中的都有结果", () => {
        expect(lay(0, 0, 600).placements).toEqual([]);
        expect(layoutTabStack({items: items(3), active: null, width: 600, memory: null, hold: null}).placements.map((placement) => placement.side)).toEqual(["active", "after", "after"]);
    });
});

describe("holdTabStack", () => {
    /** 从 `ids` 里关掉 `id`、选中补到同一位置的那张之后的样子。 */
    function close(ids: ReadonlyArray<string>, layout: TabStackLayout, id: string, width: number, previous: TabStackHold | null) {
        const at = ids.indexOf(id);
        const rest = ids.filter((candidate) => candidate !== id);
        const hold = holdTabStack(layout, id, previous);
        const active = rest[at] ?? rest.at(-1) ?? null;
        return {rest, hold, active, layout: layoutTabStack({items: rest.map((item) => ({id: item, full: 150})), active, width, memory: layout.memory, hold})};
    }
    const rightOf = (layout: TabStackLayout, id: string): number => {
        const placement = layout.placements.find((candidate) => candidate.id === id);
        return (placement?.x ?? 0) + (placement?.width ?? 0);
    };

    test("连着关：补上来的那张右边一直对齐，关到右边没有标签、左摞也空了为止", () => {
        let ids = items(12).map((item) => item.id);
        const width = 620;
        let layout = layoutTabStack({items: items(12), active: "t6", width, memory: null, hold: null});
        let hold: TabStackHold | null = null;
        let current = "t6";
        const right = rightOf(layout, current);
        for (let step = 0; step < 6; step += 1) {
            const next = close(ids, layout, current, width, hold);
            expect(next.active).not.toBeNull();
            current = next.active as string;
            ({rest: ids, hold, layout} = next);
            expect(rightOf(layout, current)).toBe(right);
        }
    });

    test("关掉的是最后一张、左边没有收起来的：前一张加宽到同一右边，封顶 320", () => {
        const start = lay(3, 2, 900);
        const next = close(["t0", "t1", "t2"], start, "t2", 900, null);
        expect(next.active).toBe("t1");
        expect(rightOf(next.layout, "t1")).toBe(rightOf(start, "t2"));
        expect(holdTabStack(lay(2, 1, 900, {full: 224}), "t1", null)?.widths.get("t0")).toBe(320);
    });

    test("关掉的那张正展开着：补上来的右边对齐展开后的右边，关闭按钮在那里", () => {
        const start = lay(12, 6, 620);
        const visible = start.placements.filter((placement) => placement.tucked === null);
        const closed = visible.find((placement) => placement.side === "before") ?? visible[0];
        const edge = (closed?.x ?? 0) + (closed?.full ?? 0);
        const hold = holdTabStack(start, closed?.id ?? "", null, edge);
        expect(hold?.widths.get(`t${String(Number(closed?.id.slice(1)) + 1)}`)).toBe(edge - (closed?.x ?? 0));
    });

    test("松开之后重新摆匀；没露面的标签不冻", () => {
        const start = lay(12, 6, 620);
        const next = close(items(12).map((item) => item.id), start, "t6", 620, null);
        const settled = layoutTabStack({items: next.rest.map((id) => ({id, full: 150})), active: next.active, width: 620, memory: next.layout.memory, hold: null});
        expectSound(settled, 11, next.active as string, 620);
        const tucked = start.placements.find((placement) => placement.tucked !== null);
        expect(holdTabStack(start, tucked?.id ?? "", null)).toBeNull();
    });
});

describe("reorderTabStack", () => {
    const ids = (layout: TabStackLayout): string[] => layout.placements.map((placement) => placement.id);

    test("拖着换序：露面的还是那几张、宽度不变，首尾相接，摞不动", () => {
        const start = lay(15, 7, 620);
        const visible = shown(start);
        const order = ids(start);
        const [dragged, target] = [visible[0] as string, visible.at(-1) as string];
        const moved = order.filter((id) => id !== dragged);
        moved.splice(moved.indexOf(target) + 1, 0, dragged);
        const next = reorderTabStack(start, moved) as TabStackLayout;
        expect(shown(next)).toEqual([...visible.slice(1), dragged]);
        for (const id of visible) expect(widthOf(next, id)).toBe(widthOf(start, id));
        expect([next.before, next.after, next.end]).toEqual([start.before, start.after, start.end]);
        expectSound(next, 15, "t7", 620);
    });

    test("拖出去之后剩下的合拢；拖进来一张不认识的不归它管", () => {
        const start = lay(4, 1, 900);
        const next = reorderTabStack(start, ["t0", "t2", "t3"]) as TabStackLayout;
        expect(next.placements.map((placement) => placement.x)).toEqual([20, 170, 320]);
        expect(reorderTabStack(start, ["t0", "new", "t1", "t2", "t3"])).toBeNull();
    });
});

test("widenedTab：右边不够就往左挪，仍不越过行首", () => {
    const layout = lay(15, 7, 620);
    const visible = layout.placements.filter((placement) => placement.tucked === null);
    for (const placement of visible) {
        const wide = widenedTab(placement, layout.end);
        expect(wide.width).toBe(placement.full);
        expect(wide.x).toBeGreaterThanOrEqual(TAB_STACK_LEAD);
        expect(wide.x).toBeLessThanOrEqual(placement.x);
    }
});
