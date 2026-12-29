/** 右栏顶头排什么（docs/specs/ui/workbench-layout.md 输出 50 的“右栏的顶头”）：哪些露在顶头、哪些只在“更多”里，提醒点什么时候亮。 */

import {describe, expect, it} from "bun:test";

import {auxiliaryRoleOf, fitPinned, planAuxiliaryHeader} from "./auxiliary-header";
import type {AuxiliaryHeaderEntry, AuxiliaryRole} from "./auxiliary-header";

const entry = (id: string, role: AuxiliaryRole, over: Partial<AuxiliaryHeaderEntry> = {}): AuxiliaryHeaderEntry => ({id, label: id, icon: null, tooltip: id, viewId: id, current: false, pressed: false, role, avatar: null, detail: null, waiting: 0, external: false, pinned: false, ...over});
const ids = (entries: ReadonlyArray<AuxiliaryHeaderEntry>): string[] => entries.map((item) => item.id);

describe("顶头排什么", () => {
    it("对话与本章剧情总露着；别的视图不用声明什么就在“更多”里", () => {
        const plan = planAuxiliaryHeader([entry("chat", "bot", {pressed: true}), entry("plot", "plot"), entry("canon", "tool"), entry("acme.stats", "tool", {external: true})], 9);
        expect(ids(plan.tabs)).toEqual(["chat", "plot"]);
        expect(plan.current).toBeNull();
        expect(plan.waiting).toBe(false);
    });

    it("钉着的按入口顺序露出来，放不下的留在“更多”里", () => {
        const entries = [entry("chat", "bot"), entry("a", "tool", {pinned: true}), entry("plot", "plot"), entry("b", "tool", {pinned: true, pressed: true}), entry("c", "tool")];
        expect(ids(planAuxiliaryHeader(entries, 2).tabs)).toEqual(["chat", "a", "plot", "b"]);
        const tight = planAuxiliaryHeader(entries, 1);
        expect(ids(tight.tabs)).toEqual(["chat", "a", "plot"]);
        expect(tight.current?.id).toBe("b");
        expect(ids(planAuxiliaryHeader(entries, 0).tabs)).toEqual(["chat", "plot"]);
    });

    it("藏着的视图有事等用户处理才亮提醒点：只有新消息、正看着的、露在顶头的都不亮", () => {
        const waitingOf = (over: Partial<AuxiliaryHeaderEntry>, room = 0): boolean => planAuxiliaryHeader([entry("chat", "bot", {waiting: 3}), entry("flow", "tool", over)], room).waiting;
        expect(waitingOf({waiting: 1})).toBe(true);
        expect(waitingOf({count: 5})).toBe(false);
        expect(waitingOf({waiting: 1, pressed: true})).toBe(false);
        expect(waitingOf({waiting: 1, pinned: true}, 1)).toBe(false);
    });

    it("角色按容器里的视图定：别的视图并进对话的容器，它照旧是对话那一格", () => {
        expect(auxiliaryRoleOf(["acme.notes", "nbook.agent.conversation"])).toBe("bot");
        expect(auxiliaryRoleOf(["nbook.plot.chapter-cheat"])).toBe("plot");
        expect(auxiliaryRoleOf(["nbook.workflow.runs"])).toBe("tool");
        expect(auxiliaryRoleOf([])).toBe("tool");
    });

    it("钉着的放得下几个：默认 380 的右栏放得下一个短名字的，这时“更多”收成图标；宽了照常画；没钉时总是照常", () => {
        // 380 减两侧内边距 20，再减“星璃”“本章剧情”两格与缝 188。
        expect(fitPinned([77], 172, 3)).toEqual({count: 1, tight: true});
        expect(fitPinned([77, 77], 172, 3)).toEqual({count: 1, tight: true});
        expect(fitPinned([82], 172, 3)).toEqual({count: 0, tight: false});
        expect(fitPinned([77], 270, 3)).toEqual({count: 1, tight: false});
        expect(fitPinned([], 172, 3)).toEqual({count: 0, tight: false});
    });
});
