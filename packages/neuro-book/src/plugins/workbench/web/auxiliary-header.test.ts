/** 右栏第一层区域切换栏排什么（docs/specs/ui/workbench-layout.md 输出 50 的“右栏的顶头”）：仅 ≥2 容器时出现，哪些露在第一层、哪些收进“更多”，提醒点何时亮。 */

import {describe, expect, it} from "bun:test";

import {auxiliaryRoleOf, fitPinned, planAuxiliaryHeader} from "./auxiliary-header";
import type {AuxiliaryHeaderEntry, AuxiliaryRole} from "./auxiliary-header";

const entry = (id: string, role: AuxiliaryRole, over: Partial<AuxiliaryHeaderEntry> = {}): AuxiliaryHeaderEntry => ({
    id,
    label: id,
    icon: null,
    tooltip: id,
    viewId: id,
    current: false,
    pressed: false,
    role,
    detail: null,
    waiting: 0,
    external: false,
    pinned: false,
    ...over,
});
const ids = (entries: ReadonlyArray<AuxiliaryHeaderEntry>): string[] => entries.map((item) => item.id);

describe("右栏第一层区域切换栏排什么", () => {
    it("只有两个容器时两项都直接露在第一层，不画“更多”菜单", () => {
        const plan = planAuxiliaryHeader([entry("chat", "chat", {pressed: true}), entry("canon", "tool")], 0);
        expect(ids(plan.tabs)).toEqual(["chat", "canon"]);
        expect(plan.menuEntries).toEqual([]);
        expect(plan.current).toBeNull();
        expect(plan.waiting).toBe(false);
    });

    it("三个及以上容器时基础两席直接露出，其余工具容器收进“更多”", () => {
        const plan = planAuxiliaryHeader(
            [entry("chat", "chat", {pressed: true}), entry("plot", "plot"), entry("canon", "tool"), entry("acme.stats", "tool", {external: true})],
            9,
        );
        expect(ids(plan.tabs)).toEqual(["chat", "plot"]);
        expect(ids(plan.menuEntries)).toEqual(["canon", "acme.stats"]);
        expect(plan.current).toBeNull();
        expect(plan.waiting).toBe(false);
    });

    it("钉着的按入口顺序露出来，放不下的留在“更多”里", () => {
        const entries = [entry("chat", "chat"), entry("a", "tool", {pinned: true}), entry("plot", "plot"), entry("b", "tool", {pinned: true, pressed: true}), entry("c", "tool")];
        expect(ids(planAuxiliaryHeader(entries, 2).tabs)).toEqual(["chat", "a", "plot", "b"]);
        const tight = planAuxiliaryHeader(entries, 1);
        expect(ids(tight.tabs)).toEqual(["chat", "a", "plot"]);
        expect(tight.current?.id).toBe("b");
        expect(ids(planAuxiliaryHeader(entries, 0).tabs)).toEqual(["chat", "plot"]);
    });

    it("藏在“更多”里的视图有事等用户处理才亮提醒点：只有计数、正看着的、已露在第一层的都不亮", () => {
        const waitingOf = (over: Partial<AuxiliaryHeaderEntry>, room = 0): boolean =>
            planAuxiliaryHeader([entry("chat", "chat", {waiting: 3}), entry("canon", "tool"), entry("flow", "tool", over)], room).waiting;
        expect(waitingOf({waiting: 1})).toBe(true);
        expect(waitingOf({count: 5})).toBe(false);
        expect(waitingOf({waiting: 1, pressed: true})).toBe(false);
        expect(waitingOf({waiting: 1, pinned: true}, 1)).toBe(false);
    });

    it("槽位角色按容器里的视图定：只识别区域容器角色，不绑具体 Bot 人名", () => {
        expect(auxiliaryRoleOf(["acme.notes", "nbook.agent.conversation"])).toBe("chat");
        expect(auxiliaryRoleOf(["nbook.plot.chapter-cheat"])).toBe("plot");
        expect(auxiliaryRoleOf(["nbook.workflow.runs"])).toBe("tool");
        expect(auxiliaryRoleOf([])).toBe("tool");
    });

    it("钉着的放得下几个：空间够紧凑“更多”时放得下并收成图标，宽裕时“更多”展开写当前名，不够时不挤进去", () => {
        expect(fitPinned([77], 172, 3)).toEqual({count: 1, tight: true});
        expect(fitPinned([77, 77], 172, 3)).toEqual({count: 1, tight: true});
        expect(fitPinned([140], 172, 3)).toEqual({count: 0, tight: false});
        expect(fitPinned([77], 270, 3)).toEqual({count: 1, tight: false});
        expect(fitPinned([], 172, 3)).toEqual({count: 0, tight: false});
    });
});
