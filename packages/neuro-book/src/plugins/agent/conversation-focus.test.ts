/**
 * 当前对话的位置（docs/specs/workbench/files-explorer.md 的当前会话；`nbook.agent/focusedSession` 据此发布）：画出、获得焦点、
 * 卸载的先后决定哪个位置是当前对话。纯逻辑，插件把三个对话位置的挂载与焦点事件接到这里。
 */

import {describe, expect, it} from "bun:test";

import {createConversationFocus, openConversations} from "./web/conversation-focus";

type Position = "view" | "page" | "desk";

/** 卸载立即认定，下面的换手用例另用缺省的推迟。 */
const now = (task: () => void): void => task();

describe("当前对话的位置", () => {
    it("第一个画出来的位置是当前的；后画出来的不抢，获得焦点才换过去", () => {
        const focus = createConversationFocus<Position>(now);
        expect(focus.current.value).toBeNull();
        focus.show("view");
        expect(focus.current.value).toBe("view");
        focus.show("page");
        expect(focus.current.value).toBe("view");
        focus.focus("page");
        expect(focus.current.value).toBe("page");
    });

    it("当前的位置卸掉时退回最近获得过焦点、还画着的那个；都没了为 null", () => {
        const focus = createConversationFocus<Position>(now);
        const view = focus.show("view");
        const desk = focus.show("desk");
        const page = focus.show("page");
        focus.focus("desk");
        focus.focus("page");
        page();
        expect(focus.current.value).toBe("desk");
        desk();
        expect(focus.current.value).toBe("view");
        view();
        expect(focus.current.value).toBeNull();
    });

    it("同一位置画着几个实例时按实例计：卸掉一个不算这个位置不在了；撤回函数重复调用无事", () => {
        const focus = createConversationFocus<Position>(now);
        focus.show("view");
        const first = focus.show("page");
        const second = focus.show("page");
        focus.focus("page");
        first();
        first();
        expect(focus.current.value).toBe("page");
        second();
        expect(focus.current.value).toBe("view");
    });

    it("卸掉的不是当前的位置：当前对话不变", () => {
        const focus = createConversationFocus<Position>(now);
        focus.show("view");
        const page = focus.show("page");
        focus.focus("view");
        page();
        expect(focus.current.value).toBe("view");
    });
});

describe("换手与清单", () => {
    it("同一轮里先卸旧实例、后挂新实例：当前对话还在这个位置", async () => {
        const focus = createConversationFocus<Position>();
        const view = focus.show("view");
        focus.show("page");
        focus.focus("view");
        view();
        const again = focus.show("view");
        await Promise.resolve();
        expect(focus.current.value).toBe("view");
        expect(focus.positions.value).toEqual(["view", "page"]);
        again();
        await Promise.resolve();
        expect(focus.current.value).toBe("page");
        expect(focus.positions.value).toEqual(["page"]);
    });

    it("先挂新实例、后卸旧实例：同样不动", async () => {
        const focus = createConversationFocus<Position>();
        const view = focus.show("view");
        focus.show("page");
        focus.show("view");
        view();
        await Promise.resolve();
        expect(focus.current.value).toBe("view");
        expect(focus.positions.value).toEqual(["view", "page"]);
    });

    it("从没获得焦点的位置按画出的先后排在当过当前的后面", () => {
        const focus = createConversationFocus<Position>(now);
        focus.show("view");
        focus.show("desk");
        focus.show("page");
        expect(focus.positions.value).toEqual(["view", "desk", "page"]);
        focus.focus("page");
        expect(focus.positions.value).toEqual(["page", "view", "desk"]);
    });

    it("开着的对话按会话去重、当前的排第一；当前位置没开会话时没有当前的", () => {
        const sessions: Record<Position, string | null> = {view: "a", page: "b", desk: "a"};
        const at = (position: Position) => sessions[position];
        expect(openConversations<Position>(["desk", "page", "view"], "page", at)).toEqual([{sessionId: "b", current: true}, {sessionId: "a", current: false}]);
        sessions.page = null;
        expect(openConversations<Position>(["desk", "page", "view"], "page", at)).toEqual([{sessionId: "a", current: false}]);
        expect(openConversations<Position>([], null, at)).toEqual([]);
    });
});
