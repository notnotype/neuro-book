/**
 * AgentChatTree（同名 .md）与它在名单里的入口：聊天与活全部列出、未读与状态怎么写、开着的那一场；改名存与不存、删除先确认再等宿主的结果；
 * 联系人行的箭头只展开不打开聊天。菜单在真实浏览器里的开合与行尾按钮的露出在 e2e 与 Lab 里看。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import type {AgentWorkView, MessagesChat, MessagesChatTree, MessagesContactSection, MessagesMemoryList, MessagesTreeAction} from "../../types";
import AgentChatTree from "./AgentChatTree.vue";
import AgentMessagesList from "./AgentMessagesList.vue";

afterEach(() => {
    document.body.innerHTML = "";
});

const NOW = Date.parse("2026-12-20T10:00:00Z");
const work = (id: string, state: AgentWorkView["state"]): AgentWorkView => ({id, title: `活 ${id}`, state, line: "", time: "2 分钟前"});
const chat = (sessionId: string, patch: Partial<MessagesChat> = {}): MessagesChat => ({sessionId, main: false, title: sessionId, at: NOW - 60_000, unread: 0, activity: "idle", unavailable: null, works: [], open: false, ...patch});
const MAIN = chat("main", {main: true, title: "主聊天", unread: 3, works: [work("a", "run"), work("b", "done")]});
const tree = (patch: Partial<MessagesChatTree> = {}): MessagesChatTree => ({open: true, state: {kind: "ready"}, chats: [MAIN, chat("side", {title: "第二卷大纲", unread: 2})], creating: false, problem: null, files: {open: false, attention: null, memory: {open: false, state: {kind: "loading"}}}, ...patch});

function mountTree(initial: MessagesChatTree, selectedSession: string | null = "side") {
    return mount(AgentChatTree, {props: {name: "星璃", tree: initial, selectedSession, now: NOW, locale: "zh-CN"}, attachTo: document.body});
}
const actionsOf = (view: ReturnType<typeof mountTree>): MessagesTreeAction[] => (view.emitted("action") ?? []).map((args) => args[0] as MessagesTreeAction);
/** 菜单渲染到 body：打开一行的菜单，点名字是 `label` 的一项。 */
async function pick(view: ReturnType<typeof mountTree>, sessionId: string, label: string): Promise<void> {
    await view.get(`[data-chat-more="${sessionId}"]`).trigger("click");
    await flushPromises();
    const item = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find((element) => element.textContent?.trim() === label);
    if (item === undefined) throw new Error(`菜单里没有“${label}”`);
    item.click();
    await flushPromises();
}

describe("AgentChatTree 列出什么", () => {
    it("副聊天再多也全部列出，主聊天不另占一行；未读只画一点；开着的那一场是当前", () => {
        const many = Array.from({length: 24}, (_, index) => chat(`s${index}`));
        const view = mountTree(tree({chats: [MAIN, chat("side", {unread: 87}), ...many]}));
        expect(view.findAll("[data-chat]")).toHaveLength(25);
        expect(view.find("[data-chat='main']").exists()).toBe(false);
        expect(view.get("[data-chat='side']").attributes("data-chat-unread")).toBe("");
        expect(view.get("[data-chat='side']").text()).not.toContain("87");
        expect(view.get("[data-chat='side']").attributes("aria-label")).toContain("有新话");
        expect(view.findAll("[aria-current]").map((row) => row.attributes("data-chat"))).toEqual(["side"]);
    });

    it("记忆就地展开：每份一行点了打开它，最下面到资源管理器；一份都没有时写出来；读不到写原因、能重试", async () => {
        const files = (state: MessagesMemoryList["state"]): Partial<MessagesChatTree> => ({files: {open: true, attention: null, memory: {open: true, state}}});
        const view = mountTree(tree(files({kind: "ready", files: ["偏好.md", "第一卷/伏笔.md"]})));
        await flushPromises();
        await view.get("[data-tree-memory='第一卷/伏笔.md']").trigger("click");
        await view.get("[data-tree-memory-reveal]").trigger("click");
        await view.get("[data-tree-file='memory']").trigger("click");
        expect(actionsOf(view)).toEqual([{type: "memory.open", path: "第一卷/伏笔.md"}, {type: "files.open", file: "memory"}, {type: "memory.toggle", open: false}]);
        await view.setProps({tree: tree(files({kind: "ready", files: []}))});
        expect(view.get("[data-tree-memory-empty]").text()).toBe("还没有记忆");
        await view.setProps({tree: tree(files({kind: "failed", message: "读不到记忆"}))});
        expect(view.get("[data-tree-memory-failed]").text()).toContain("读不到记忆");
        await view.get("[data-tree-memory-failed] button").trigger("click");
        expect(actionsOf(view).at(-1)).toEqual({type: "memory.retry"});
    });

    it("主聊天派出去的：在跑的一直列着、能停，做完的收在一行后面，展开才列出、没有停", async () => {
        const view = mountTree(tree());
        expect(view.findAll("[data-tree-work]").map((row) => row.attributes("data-tree-work"))).toEqual(["a"]);
        expect(view.get("[data-chat-toggle='main']").text()).toBe("做完的 1 件");
        await view.get("[data-chat-toggle='main']").trigger("click");
        expect(actionsOf(view)).toEqual([{type: "chat.toggle", sessionId: "main", open: true}]);
        await view.setProps({tree: tree({chats: [{...MAIN, open: true}]})});
        await flushPromises();
        expect(view.findAll("[data-tree-work]").map((row) => row.attributes("data-tree-work"))).toEqual(["a", "b"]);
        expect(view.findAll("[data-tree-stop]").map((row) => row.attributes("data-tree-stop"))).toEqual(["a"]);
        await view.get("[data-tree-stop='a']").trigger("click");
        await view.get("[data-tree-work='b']").trigger("click");
        expect(actionsOf(view).slice(1)).toEqual([{type: "work.stop", sessionId: "main", id: "a"}, {type: "work.show", sessionId: "main", id: "b"}]);
    });

    it("宿主要标出的那一件在它展开时标出、滚进可见处，别的不标", async () => {
        const scrolled: (string | undefined)[] = [];
        const original = HTMLElement.prototype.scrollIntoView;
        HTMLElement.prototype.scrollIntoView = function scroll(this: HTMLElement) {
            scrolled.push(this.outerHTML.match(/data-tree-work="([^"]*)"/u)?.[1]);
        };
        try {
            const view = mountTree(tree());
            await view.setProps({highlightWork: {sessionId: "main", workId: "b"}, tree: tree({chats: [{...MAIN, open: true}]})});
            await flushPromises();
            expect(view.findAll("[data-work-highlight]").map((row) => row.html().match(/data-tree-work="([^"]*)"/u)?.[1])).toEqual(["b"]);
            expect(scrolled).toEqual(["b"]);
            await view.setProps({highlightWork: null});
            expect(view.find("[data-work-highlight]").exists()).toBe(false);
        } finally {
            HTMLElement.prototype.scrollIntoView = original;
        }
    });

    it("读失败写原因与重试，上次读到的照列；树底部不再画独占一行的“+ 新聊天”，错误原因仍显示", async () => {
        const view = mountTree(tree({state: {kind: "failed", message: "读不到聊天（disconnected）。"}}));
        expect(view.get("[data-chat-tree-failed]").text()).toContain("读不到聊天");
        expect(view.findAll("[data-chat]")).toHaveLength(1);
        await view.get("[data-chat-tree-failed] button").trigger("click");
        expect(actionsOf(view)).toEqual([{type: "tree.retry"}]);

        const withProblem = mountTree(tree({creating: true, problem: "最多 100 场"}));
        expect(withProblem.find("[data-chat-new]").exists()).toBe(false);
        expect(withProblem.get("[data-chat-tree-problem]").text()).toBe("最多 100 场");
    });
});

describe("AgentChatTree 改名与删除", () => {
    it("改名按 Enter 存下、按 Esc 与没改过都不发，焦点回到那一行", async () => {
        const view = mountTree(tree());
        const input = () => document.querySelector<HTMLInputElement>("[data-chat-rename] input, input[data-chat-rename]")!;
        const type = async (text: string, key: string): Promise<void> => {
            await pick(view, "side", "改名");
            input().value = text;
            input().dispatchEvent(new Event("input", {bubbles: true}));
            await nextTick();
            input().dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true}));
            await flushPromises();
        };
        await type("第三卷", "Escape");
        await type("   ", "Enter");
        await type("第二卷大纲", "Enter");
        expect(actionsOf(view)).toEqual([]);
        await type("  第三卷  ", "Enter");
        expect(actionsOf(view)).toEqual([{type: "chat.rename", sessionId: "side", title: "第三卷"}]);
        expect(document.activeElement).toBe(view.get("[data-chat='side']").element);
    });

    it("删除先确认：确认前什么都不发；没成时原因写在框里、框还在，成了才关", async () => {
        const view = mountTree(tree());
        await pick(view, "side", "删除聊天…");
        const dialog = () => document.querySelector<HTMLElement>("[role='alertdialog']");
        expect(dialog()?.textContent).toContain("第二卷大纲");
        expect(document.querySelectorAll("[data-chat-remove-points] li").length).toBeGreaterThan(0);
        expect(actionsOf(view)).toEqual([]);
        const confirm = async (): Promise<Extract<MessagesTreeAction, {type: "chat.remove"}>> => {
            [...dialog()!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "删除聊天")!.click();
            await flushPromises();
            return actionsOf(view).at(-1) as Extract<MessagesTreeAction, {type: "chat.remove"}>;
        };
        const first = await confirm();
        expect([first.type, first.sessionId]).toEqual(["chat.remove", "side"]);
        first.settled("没有保存成功");
        await flushPromises();
        expect(dialog()?.textContent).toContain("没有保存成功");
        (await confirm()).settled(null);
        await flushPromises();
        expect(dialog() === null || dialog()!.getAttribute("data-state") === "closed").toBe(true);
    });

    it("不能用的一场：原因写在读屏名里，只能删", async () => {
        const view = mountTree(tree({chats: [MAIN, chat("side", {unavailable: "这场聊天的记录读不懂"})]}));
        expect(view.get("[data-chat='side']").attributes("aria-label")).toContain("这场聊天的记录读不懂");
        await view.get("[data-chat-more='side']").trigger("click");
        await flushPromises();
        expect([...document.querySelectorAll("[role='menuitem']")].map((item) => item.textContent?.trim())).toEqual(["删除聊天…"]);
    });
});

describe("名单里的入口", () => {
    it("有一场在等用户：收着时 Bot 那一行亮；展开后只亮那一场，再展开它派出去的活就只亮在等的那一件", async () => {
        const waiting = (open: boolean, worksOpen: boolean): MessagesContactSection[] => [{key: "nbook.bots", state: {kind: "ready"}, contacts: [
            {key: "nbook.bots/lyra", name: "星璃", unread: 0, activity: "waiting", status: {kind: "waiting", text: "想改一处"}, last: null, tree: tree({open, chats: [chat("main", {main: true, title: "主聊天"}), chat("side", {activity: "waiting", open: worksOpen, works: [work("a", "wait"), work("b", "done")]})]})},
        ]}];
        const view = mount(AgentMessagesList, {props: {sections: waiting(false, false), selectedContact: null, now: NOW, locale: "zh-CN"}, attachTo: document.body});
        const lit = (): string[] => view.findAll(".is-waiting :is([data-messages-contact], [data-chat], [data-tree-work])").map((row) => row.attributes("data-messages-contact") ?? row.attributes("data-chat") ?? row.attributes("data-tree-work")!);
        expect(lit()).toEqual(["nbook.bots/lyra"]);
        await view.setProps({sections: waiting(true, false)});
        await flushPromises();
        expect(lit()).toEqual(["side"]);
        await view.setProps({sections: waiting(true, true)});
        await flushPromises();
        expect(lit()).toEqual(["a"]);
        view.unmount();
    });

    const sections = (open: boolean): MessagesContactSection[] => [{key: "nbook.bots", state: {kind: "ready"}, contacts: [
        {key: "nbook.bots/lyra", name: "星璃", unread: 0, activity: "idle", last: null, othersUnread: true, tree: tree({open})},
        {key: "nbook.bots/vega", name: "织女", unread: 0, activity: "idle", last: null, tree: null},
    ]}];

    it("箭头只展开、不打开聊天；展开后当前标在里面那一场，主聊天开着时当前是联系人行；没有几场聊天的没有箭头", async () => {
        const view = mount(AgentMessagesList, {props: {sections: sections(false), selectedContact: "nbook.bots/lyra", selectedSession: "side", now: NOW, locale: "zh-CN"}, attachTo: document.body});
        expect(view.findAll("[data-messages-tree-toggle]").map((button) => button.attributes("data-messages-tree-toggle"))).toEqual(["nbook.bots/lyra"]);
        expect(view.find("[data-row-unread]").exists()).toBe(true);
        await view.get("[data-messages-tree-toggle]").trigger("click");
        expect(view.emitted("tree")).toEqual([["nbook.bots/lyra", {type: "tree.toggle", open: true}]]);
        expect(view.emitted("open-contact")).toBeUndefined();
        await view.setProps({sections: sections(true)});
        await flushPromises();
        expect(view.get("[data-chat='side']").attributes("aria-current")).toBe("true");
        const currents = () => view.findAll("[aria-current]").map((row) => row.attributes("data-chat") ?? row.attributes("data-messages-contact"));
        expect(currents()).toEqual(["side"]);
        await view.setProps({selectedSession: "main"});
        expect(currents()).toEqual(["nbook.bots/lyra"]);
        await view.get("[data-messages-contact='nbook.bots/lyra']").trigger("click");
        expect(view.emitted("open-contact")).toEqual([["nbook.bots/lyra"]]);
    });

    it("只看一位：她收着也列出名下的聊天，别人不列，没有展开箭头", () => {
        const view = mount(AgentMessagesList, {props: {sections: sections(false), embedded: true, focus: "nbook.bots/lyra", selectedContact: null, now: NOW, locale: "zh-CN"}, attachTo: document.body});
        expect(view.findAll("[data-messages-contact]").map((row) => row.attributes("data-messages-contact"))).toEqual(["nbook.bots/lyra"]);
        expect(view.find("[data-chat='side']").exists()).toBe(true);
        expect(view.find("[data-messages-tree-toggle], [data-section-toggle], [data-messages-search]").exists()).toBe(false);
    });

    it("嵌着时是可收起的一段，标题后写几位；搜索时写命中的几位", async () => {
        const view = mount(AgentMessagesList, {props: {sections: sections(false), embedded: true, botQuery: "", selectedContact: null, now: NOW, locale: "zh-CN"}, attachTo: document.body});
        const count = () => /\d+$/u.exec(view.get("[data-section-toggle]").text().trim())?.[0];
        const all = view.findAll("[data-messages-contact]").length;
        expect(count()).toBe(String(all));
        await view.setProps({botQuery: "没有这个名字"});
        expect([view.findAll("[data-messages-contact]").length, count()]).toEqual([0, undefined]);
        await view.get("[data-section-toggle]").trigger("click");
        expect(view.emitted("update:sectionOpen")).toEqual([[false]]);
    });

    it("Bot 行右端轻量“+”新建聊天按钮发 chat.create；正在新开时禁点不重复发，且树内没有独占行", async () => {
        const view = mount(AgentMessagesList, {props: {sections: sections(true), selectedContact: "nbook.bots/lyra", selectedSession: "main", now: NOW, locale: "zh-CN"}, attachTo: document.body});
        expect(view.find("[data-chat-tree] [data-chat-new]").exists()).toBe(false);
        const addBtn = view.get("[data-messages-contact-new-chat='nbook.bots/lyra']");
        expect(addBtn.attributes("aria-label")).toContain("新建聊天");
        await addBtn.trigger("click");
        expect(view.emitted("tree")).toEqual([["nbook.bots/lyra", {type: "chat.create"}]]);

        await view.setProps({
            sections: [{key: "nbook.bots", state: {kind: "ready"}, contacts: [
                {key: "nbook.bots/lyra", name: "星璃", unread: 0, activity: "idle", last: null, tree: tree({open: true, creating: true, problem: "最多 100 场"})},
            ]}],
        });
        await flushPromises();
        const creatingBtn = view.get("[data-messages-contact-new-chat='nbook.bots/lyra']");
        expect(creatingBtn.attributes("disabled")).toBeDefined();
        await creatingBtn.trigger("click");
        expect(view.emitted("tree")).toHaveLength(1);
        expect(view.get("[data-chat-tree-problem]").text()).toBe("最多 100 场");
    });
});
