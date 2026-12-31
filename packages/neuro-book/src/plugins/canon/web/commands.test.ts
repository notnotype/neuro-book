/**
 * 显示两个底部视图的命令（commands.ts；docs/specs/canon/author-ui.md 命令表、输出 25、33）：`show-pending` 先展开“待处理”一组、
 * 选回它的第一条，再显示视图；`show-revisions` 只显示视图。命令服务换成记下调用的一份（只用到 `execute`），视图状态用真的。
 */

import {describe, expect, it} from "bun:test";

import {OPEN_VIEW_COMMAND} from "nbook/plugins/workbench/shared/contracts";

import {CANON_OPEN_CHAPTER_COMMAND, canonCommands, NEXT_CHAPTER_COMMAND, PENDING_VIEW, PREVIOUS_CHAPTER_COMMAND, REVISIONS_VIEW, SHOW_PENDING_COMMAND, SHOW_REVISIONS_COMMAND} from "./commands";
import {neighbourChapter} from "./chapter-step";
import {pendingViewState, pickFirstPending} from "./pending-view";

function recording() {
    const executed: Array<{readonly id: string; readonly args: unknown}> = [];
    return {executed, commands: {execute: async (id: string, args: unknown) => {
        executed.push({id, args});
        return {ok: true as const, value: null};
    }}};
}

describe("显示底部视图的命令", () => {
    it("show-pending：收起的“待处理”一组展开、下一次读到时选回第一条，再显示待处理视图", async () => {
        const state = pendingViewState();
        state.expanded.value = ["hints"];
        state.pickFirst.value = false;
        state.selected.value = {group: "hints", key: "x", index: 0};
        const {executed, commands} = recording();
        const implementations = canonCommands(commands, {newEntry: () => undefined, pendingShown: () => pickFirstPending(state), pickLine: async () => ({ok: true, value: null}), unpinLine: () => undefined});
        expect(await implementations[SHOW_PENDING_COMMAND]!.run({})).toEqual({ok: true, value: null});
        expect(state.expanded.value).toEqual(["pending", "hints"]);
        expect(state.pickFirst.value).toBe(true);
        expect(executed).toEqual([{id: OPEN_VIEW_COMMAND, args: {viewId: PENDING_VIEW}}]);
    });

    it("show-revisions 显示改动记录视图；窗口里没有命令服务时两条都得到 unavailable", async () => {
        const {executed, commands} = recording();
        const implementations = canonCommands(commands, {newEntry: () => undefined, pendingShown: () => undefined, pickLine: async () => ({ok: true, value: null}), unpinLine: () => undefined});
        await implementations[SHOW_REVISIONS_COMMAND]!.run({});
        expect(executed).toEqual([{id: OPEN_VIEW_COMMAND, args: {viewId: REVISIONS_VIEW}}]);

        const bare = canonCommands(null, {newEntry: () => undefined, pendingShown: () => undefined, pickLine: async () => ({ok: true, value: null}), unpinLine: () => undefined});
        expect(await bare[SHOW_PENDING_COMMAND]!.run({})).toMatchObject({ok: false, code: "unavailable"});
        expect(await bare[SHOW_REVISIONS_COMMAND]!.run({})).toMatchObject({ok: false, code: "unavailable"});
    });
});

describe("上一章、下一章", () => {
    const book = ["1", "4", "2", "3"];

    it("按目录的次序找，不按编号；到头、开着的不是章节时没有", () => {
        expect(neighbourChapter(book, "4", -1)).toBe("1");
        expect(neighbourChapter(book, "4", 1)).toBe("2");
        expect(neighbourChapter(book, "1", -1)).toBeNull();
        expect(neighbourChapter(book, "3", 1)).toBeNull();
        expect(neighbourChapter(book, null, 1)).toBeNull();
        expect(neighbourChapter(book, "9", 1)).toBeNull();
    });

    it("打开找到的那一章；没有就什么都不打开，正文文件找不到时说打不开", async () => {
        const opened: string[] = [];
        const {commands} = recording();
        const at = (active: string, found = true) => canonCommands(commands, {
            newEntry: () => undefined, pendingShown: () => undefined, pickLine: async () => ({ok: true, value: null}), unpinLine: () => undefined,
            neighbour: (step) => neighbourChapter(book, active, step),
            openChapter: async (chapter) => { opened.push(chapter); return found; },
        });
        expect(await at("4")[NEXT_CHAPTER_COMMAND]!.run({})).toEqual({ok: true, value: {opened: true}});
        expect(await at("4")[PREVIOUS_CHAPTER_COMMAND]!.run({})).toEqual({ok: true, value: {opened: true}});
        expect(opened).toEqual(["2", "1"]);
        expect(await at("3")[NEXT_CHAPTER_COMMAND]!.run({})).toMatchObject({ok: true, value: {opened: false}});
        expect(opened).toEqual(["2", "1"]);
        expect(await at("4", false)[NEXT_CHAPTER_COMMAND]!.run({})).toMatchObject({ok: false, code: "execution-error"});
    });

    it("按 id 打开一章：给了正文里的一句时一起交过去", async () => {
        const opened: unknown[] = [];
        const {commands} = recording();
        const open = canonCommands(commands, {newEntry: () => undefined, pendingShown: () => undefined, pickLine: async () => ({ok: true, value: null}), unpinLine: () => undefined, openChapter: async (...given) => { opened.push(given); return true; }})[CANON_OPEN_CHAPTER_COMMAND]!;
        const spot = {paragraph: 3, offset: 0, quote: "钟停了"};
        expect(await open.run({chapter: "2", spot})).toEqual({ok: true, value: {opened: true}});
        await open.run({chapter: "2"});
        expect(opened).toEqual([["2", spot], ["2", undefined]]);
    });
});
