/** AgentSessionHub（同名 .md）：窄轨换看哪些、灯写进名字、搜索从放大镜里打开、标题与操作送进宿主给的头。滑动与放大镜的过渡在 Lab 里看。 */
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {h} from "vue";

import type {AgentHubScope, MessagesContact} from "../types";
import AgentSessionHub from "./AgentSessionHub.vue";

afterEach(() => {
    document.body.innerHTML = "";
});

const contact = (key: string, name: string, patch: Partial<MessagesContact> = {}): MessagesContact => ({key, name, unread: 0, activity: "idle", last: null, tree: null, ...patch});
const CONTACTS = [contact("lyra", "星璃"), contact("ayan", "阿砚", {activity: "waiting", unread: 2}), contact("man", "小满", {othersUnread: true})];

function mountHub(props: Record<string, unknown> = {}) {
    return mount(AgentSessionHub, {
        props: {contacts: CONTACTS, plain: {waiting: false, unread: true}, locale: "zh-CN", ...props},
        slots: {default: ({scope}: {scope: AgentHubScope}) => h("p", {"data-shown": scope.kind === "bot" ? scope.key : scope.kind})},
        attachTo: document.body,
    });
}
const stop = (view: ReturnType<typeof mountHub>, id: string) => view.get(`[data-hub-stop="${id}"]`);

describe("AgentSessionHub", () => {
    it("窄轨：全部、普通会话、每位 Bot；等用户的与没看过的写在名字里，两样都有时写等用户的", () => {
        const view = mountHub();
        expect(view.findAll("[data-hub-stop]").map((item) => item.attributes("aria-label"))).toEqual(["全部会话", "普通会话，有未读", "星璃", "阿砚，等你处理", "小满，有未读"]);
    });

    it("点一格换看哪些、标题跟着变，再点“全部”回来；上下键也能走", async () => {
        const view = mountHub();
        await flushPromises();
        const shown = () => [view.get("[data-shown]").attributes("data-shown"), view.get("[data-hub-title]").text(), view.findAll("[aria-selected='true']").map((item) => item.attributes("data-hub-stop"))];
        expect(shown()).toEqual(["all", "全部会话", ["all"]]);
        await stop(view, "bot:ayan").trigger("click");
        expect(shown()).toEqual(["ayan", "阿砚", ["bot:ayan"]]);
        await stop(view, "all").trigger("click");
        await stop(view, "all").trigger("keydown", {key: "ArrowDown"});
        await flushPromises();
        expect(shown()).toEqual(["plain", "普通会话", ["plain"]]);
        expect(document.activeElement).toBe(stop(view, "plain").element);
    });

    it("正看着的 Bot 没了就回到全部；名单还没读到时不算没了", async () => {
        const view = mountHub({scope: {kind: "bot", key: "ayan"}, contacts: []});
        await flushPromises();
        expect(view.emitted("update:scope")).toBeUndefined();
        await view.setProps({contacts: CONTACTS});
        await view.setProps({contacts: [CONTACTS[0]!]});
        expect(view.emitted("update:scope")).toEqual([[{kind: "all"}]]);
    });

    it("平时只有放大镜；点开后聚焦，Esc 先清词、再收起，焦点回到放大镜", async () => {
        const view = mountHub();
        await flushPromises();
        expect(view.find("[data-hub-search]").exists()).toBe(false);
        await view.get("[data-hub-search-open]").trigger("click");
        await flushPromises();
        const input = view.get<HTMLInputElement>("[data-hub-search] input");
        expect(document.activeElement).toBe(input.element);
        await input.setValue("渡口");
        expect(view.emitted("update:query")).toEqual([["渡口"]]);
        await input.trigger("keydown", {key: "Escape"});
        expect([input.element.value, view.get("[data-hub-search-open]").attributes("aria-expanded")]).toEqual(["", "true"]);
        await input.trigger("keydown", {key: "Escape"});
        await flushPromises();
        expect(view.get("[data-hub-search-open]").attributes("aria-expanded")).toBe("false");
        expect(document.activeElement).toBe(view.get("[data-hub-search-open]").element);
    });

    it("有面板头时标题与放大镜画在那里，自己不再画一行", () => {
        const title = document.body.appendChild(document.createElement("span"));
        const end = document.body.appendChild(document.createElement("span"));
        const view = mountHub({head: {title, end}});
        expect([title.textContent, end.querySelector("[data-hub-search-open]") !== null, view.find("[data-hub-title]").exists()]).toEqual(["全部会话", true, false]);
    });

    it("“新建”里：能添 Bot 才有那一项，看着一位有名下聊天的 Bot 时头一项是和她开新聊天", async () => {
        const tree = {open: false, state: {kind: "ready" as const}, chats: [], creating: false, problem: null, files: null};
        const view = mountHub({canAddBot: true, scope: {kind: "bot", key: "lyra"}, contacts: [contact("lyra", "星璃", {tree})]});
        await view.get("[data-hub-create]").trigger("click");
        await flushPromises();
        const items = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")];
        expect(items.map((item) => item.textContent?.trim())).toEqual(["和星璃开新聊天", "新会话", "添一位 Bot"]);
        items[0]!.click();
        await flushPromises();
        expect(view.emitted("new-chat")).toEqual([["lyra"]]);
    });
});
