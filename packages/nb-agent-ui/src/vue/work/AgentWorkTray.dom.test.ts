/**
 * AgentWorkTray 与 AgentWorkGroups（同名 .md）：汇总按等你、在做、没成计数，都完了时写“N 件都完了”和“收走”；清单里做完的多于 2 件收起；
 * 看一件的经过、结果与按钮发出的动作，进出时焦点去处；“会话”视图的组头计数、做完的折叠、要标的那一行所在组收着时请宿主展开。
 * 宿主怎样把会话树写成这些字在 neuro-book 的 work-tray.test.ts；真实的限高、过渡与在聊天里的位置在 e2e 与 Lab 里看。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import type {AgentWorkDetailView, AgentWorkGroup, AgentWorkTrayView, AgentWorkView} from "../../types";
import AgentWorkGroups from "./AgentWorkGroups.vue";
import AgentWorkTray from "./AgentWorkTray.vue";

afterEach(() => {
    document.body.innerHTML = "";
});

const work = (id: string, state: AgentWorkView["state"], title = `活 ${id}`): AgentWorkView => ({id, title, state, line: state === "done" ? "" : `${id} 的近况`, time: "2 分钟前"});
const WORKS: AgentWorkView[] = [work("a", "wait"), work("b", "run"), work("c", "run"), work("d", "fail"), work("e", "done"), work("f", "done"), work("g", "done")];
const tray = (patch: Partial<AgentWorkTrayView> = {}): AgentWorkTrayView => ({works: WORKS, dismissed: false, open: false, detail: null, ...patch});
const detail = (patch: Partial<AgentWorkDetailView> = {}): AgentWorkDetailView => ({
    id: "b",
    steps: [{id: "s1", kind: "tool", text: "读了《第一章》", now: false, failed: false}, {id: "s2", kind: "tool", text: "在上网搜“霜降”", now: true, failed: false}],
    result: null,
    actions: {stop: true, again: null, viewInSessions: true, openSession: true},
    busy: false,
    problem: null,
    ...patch,
});

function mountTray(initial: AgentWorkTrayView) {
    return mount(AgentWorkTray, {props: {tray: initial, locale: "zh-CN"}, attachTo: document.body, slots: {dock: () => "停靠区"}});
}
const actionsOf = (view: ReturnType<typeof mountTray>) => (view.emitted("action") ?? []).map((args) => args[0]);

describe("AgentWorkTray 汇总", () => {
    it("按等你、在做、没成计数，点了发 work.toggle；停靠区排在汇总下面", async () => {
        const view = mountTray(tray());
        const summary = view.get("[data-work-summary]");
        expect(view.findAll("[data-work-count]").map((part) => part.text())).toEqual(["1 件等你", "2 件在做", "1 件没成"]);
        expect(view.find("[data-work-dismiss]").exists()).toBe(false);
        expect(view.text()).toContain("停靠区");
        await summary.trigger("click");
        expect(actionsOf(view)).toEqual([{type: "work.toggle", open: true}]);
        expect(view.get("[data-work-tray]").attributes("data-work-tray-state")).toBe("summary");
    });

    it("不在等、不在做时写“N 件都完了”和“收走”；没成的照样计数；收走了不画汇总", async () => {
        const settled = mountTray(tray({works: [work("d", "fail"), work("e", "done"), work("s", "stop")]}));
        expect(settled.get("[data-work-summary]").text()).toContain("3 件都完了");
        expect(settled.findAll("[data-work-count]").map((part) => part.text())).toEqual(["1 件没成"]);
        await settled.get("[data-work-dismiss]").trigger("click");
        expect(actionsOf(settled)).toEqual([{type: "work.dismiss"}]);

        const dismissed = mountTray(tray({dismissed: true}));
        expect(dismissed.find("[data-work-summary]").exists()).toBe(false);
    });
});

describe("AgentWorkTray 清单与看一件", () => {
    it("没完的在前；做完的多于 2 件收成一行，点开后都列出", async () => {
        const view = mountTray(tray({open: true}));
        expect(view.findAll("[data-work-row]").map((row) => row.attributes("data-work-row"))).toEqual(["a", "b", "c", "d"]);
        await view.get("[data-work-done-more]").trigger("click");
        expect(view.findAll("[data-work-row]").map((row) => row.attributes("data-work-row"))).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
        expect(view.find("[data-work-done-more]").exists()).toBe(false);
    });

    it("点一行发 work.show；看一件时焦点在返回，回到清单时焦点回那一行", async () => {
        const view = mountTray(tray({open: true}));
        await view.get("[data-work-row='b']").trigger("click");
        expect(actionsOf(view)).toEqual([{type: "work.show", id: "b"}]);
        await view.setProps({tray: tray({open: true, detail: detail()})});
        await nextTick();
        await nextTick();
        expect(document.activeElement?.hasAttribute("data-work-back")).toBe(true);
        await view.get("[data-work-back]").trigger("click");
        expect(actionsOf(view).at(-1)).toEqual({type: "work.show", id: null});
        await view.setProps({tray: tray({open: true})});
        // 清单经 out-in 过渡回来：等它挂上。
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        await nextTick();
        expect(document.activeElement?.getAttribute("data-work-row")).toBe("b");
    });

    it("看一件：经过标出在做的一步，按钮发出停掉、在会话里看、打开会话；没有的按钮不画", async () => {
        const view = mountTray(tray({open: true, detail: detail()}));
        await nextTick();
        expect(view.findAll("[data-work-steps] li").map((step) => step.text())).toEqual(["读了《第一章》", "在上网搜“霜降”"]);
        expect(view.get("[data-step-now]").text()).toBe("在上网搜“霜降”");
        await view.get("[data-work-stop]").trigger("click");
        await view.get("[data-work-view-in-sessions]").trigger("click");
        await view.get("[data-work-open-session]").trigger("click");
        expect(actionsOf(view)).toEqual([{type: "work.stop", id: "b"}, {type: "work.viewInSessions", id: "b"}, {type: "work.openSession", id: "b"}]);
        expect(view.find("[data-work-again]").exists()).toBe(false);

        await view.setProps({tray: tray({open: true, detail: detail({id: "d", steps: [], result: "模型不可用", actions: {stop: false, again: "retry", viewInSessions: false, openSession: true}, problem: "接不上：会话已删除"})})});
        expect(view.get("[data-work-result]").text()).toBe("模型不可用");
        expect(view.get("[data-work-problem]").text()).toBe("接不上：会话已删除");
        expect(view.find("[data-work-stop]").exists()).toBe(false);
        expect(view.find("[data-work-view-in-sessions]").exists()).toBe(false);
        expect(view.get("[data-work-again]").text()).toBe("再试一次");
        await view.get("[data-work-again]").trigger("click");
        expect(actionsOf(view).at(-1)).toEqual({type: "work.again", id: "d"});
    });

    it("看一件时停靠区让开，看的是等你的那件时留着；汇总的“等你”一直在", async () => {
        const view = mountTray(tray({open: true, detail: detail()}));
        expect(view.text()).not.toContain("停靠区");
        expect(view.get("[data-work-count='wait']").text()).toBe("1 件等你");
        await view.setProps({tray: tray({open: true, detail: detail({id: "a"})})});
        expect(view.text()).toContain("停靠区");
        await view.setProps({tray: tray({open: true})});
        expect(view.text()).toContain("停靠区");
    });

    it("经过还在读时写“正在读经过…”", () => {
        const view = mountTray(tray({open: true, detail: detail({steps: null})}));
        expect(view.find("[data-work-steps-loading]").exists()).toBe(true);
    });
});

describe("AgentWorkGroups", () => {
    const group = (patch: Partial<AgentWorkGroup> = {}): AgentWorkGroup => ({key: "nbook.bots/lyra", name: "星璃", state: {kind: "ready"}, works: WORKS, expanded: true, ...patch});
    const mountGroups = (groups: AgentWorkGroup[], highlight: {groupKey: string; workId: string} | null = null) => mount(AgentWorkGroups, {props: {groups, highlight, locale: "zh-CN"}, attachTo: document.body});

    it("收着的组头写没完的件数，点了请宿主展开；在做的行有停掉", async () => {
        const collapsed = mountGroups([group({expanded: false})]);
        expect(collapsed.get("[data-work-group-count]").text()).toBe("4 件没完");
        await collapsed.get("[data-work-group]").trigger("click");
        expect(collapsed.emitted("toggle-group")).toEqual([["nbook.bots/lyra", true]]);

        const open = mountGroups([group()]);
        expect(open.find("[data-work-group-count]").exists()).toBe(false);
        await open.get("[data-work-row='b']").trigger("click");
        await open.get("[data-work-row-stop]").trigger("click");
        expect(open.emitted("show-work")).toEqual([["nbook.bots/lyra", "b"]]);
        expect(open.emitted("stop-work")).toEqual([["nbook.bots/lyra", "b"]]);
    });

    it("做完的多于 4 件只露 3 件；要标的那一行藏在折叠里时整组露出", async () => {
        const many = [...WORKS, work("h", "done"), work("i", "done")];
        const view = mountGroups([group({works: many})]);
        expect(view.findAll("[data-work-row]").map((row) => row.attributes("data-work-row"))).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
        await view.get("[data-work-done-more]").trigger("click");
        expect(view.findAll("[data-work-row]")).toHaveLength(9);

        const highlighted = mountGroups([group({works: many})], {groupKey: "nbook.bots/lyra", workId: "i"});
        expect(highlighted.findAll("[data-work-row]")).toHaveLength(9);
        expect(highlighted.get("[data-work-highlight]").attributes("data-work-row")).toBe("i");
    });

    it("要标的那一行所在的组收着时请宿主展开；读失败的组有重试", async () => {
        const view = mountGroups([group({expanded: false})], {groupKey: "nbook.bots/lyra", workId: "b"});
        expect(view.emitted("toggle-group")).toEqual([["nbook.bots/lyra", true]]);

        const failed = mountGroups([group({state: {kind: "failed", message: "读不到"}, works: []})]);
        await failed.get("[data-work-group-retry]").trigger("click");
        expect(failed.emitted("retry-group")).toEqual([["nbook.bots/lyra"]]);
    });
});
