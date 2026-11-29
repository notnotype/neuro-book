/**
 * 当前对话的位置（docs/specs/workbench/files-explorer.md 的当前会话；`nbook.agent/focusedSession` 据此发布）：画出、获得焦点、
 * 卸载的先后决定哪个位置是当前对话。纯逻辑，插件把三个对话位置的挂载与焦点事件接到这里。
 */

import {describe, expect, it} from "bun:test";

import {createConversationFocus} from "./web/conversation-focus";

type Position = "view" | "page" | "desk";

describe("当前对话的位置", () => {
    it("第一个画出来的位置是当前的；后画出来的不抢，获得焦点才换过去", () => {
        const focus = createConversationFocus<Position>();
        expect(focus.current.value).toBeNull();
        focus.show("view");
        expect(focus.current.value).toBe("view");
        focus.show("page");
        expect(focus.current.value).toBe("view");
        focus.focus("page");
        expect(focus.current.value).toBe("page");
    });

    it("当前的位置卸掉时退回最近获得过焦点、还画着的那个；都没了为 null", () => {
        const focus = createConversationFocus<Position>();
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
        const focus = createConversationFocus<Position>();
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
        const focus = createConversationFocus<Position>();
        focus.show("view");
        const page = focus.show("page");
        focus.focus("view");
        page();
        expect(focus.current.value).toBe("view");
    });
});
