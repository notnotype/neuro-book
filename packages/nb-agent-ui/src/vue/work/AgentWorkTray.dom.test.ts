/**
 * AgentWorkTray 与 AgentWorkGroups（同名 .md）：
 * - AgentWorkTray 只留安静的一行汇总（“N 件等你 · N 件在做”），支持把主对话自身待处理并入计数、
 *   可就地答时发 work.toggle 展开停靠区、去委托单时发 work.show 直达目标项或清单，不再内置展开清单与看一件；
 * - AgentWorkGroups（“会话”视图）的组头计数、做完的折叠、要标的那一行所在组收着时请宿主展开。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import type {AgentWorkGroup, AgentWorkTrayView, AgentWorkView} from "../../types";
import AgentWorkGroups from "./AgentWorkGroups.vue";
import AgentWorkTray from "./AgentWorkTray.vue";

afterEach(() => {
    document.body.innerHTML = "";
});

const work = (id: string, state: AgentWorkView["state"], title = `活 ${id}`): AgentWorkView => ({id, title, state, line: state === "done" ? "" : `${id} 的近况`, time: "2 分钟前"});
const WORKS: AgentWorkView[] = [work("a", "wait"), work("b", "run"), work("c", "run"), work("d", "fail"), work("e", "done"), work("f", "done"), work("g", "done")];
const tray = (patch: Partial<AgentWorkTrayView> = {}): AgentWorkTrayView => ({works: WORKS, dismissed: false, open: false, detail: null, ...patch});

function mountTray(
    initial: AgentWorkTrayView,
    extra: {extraWaiting?: number; preview?: string; inlineExpandable?: boolean; inlineOpen?: boolean} = {},
) {
    return mount(AgentWorkTray, {
        props: {tray: initial, locale: "zh-CN", ...extra},
        attachTo: document.body,
        slots: {dock: () => "停靠区"},
    });
}
const actionsOf = (view: ReturnType<typeof mountTray>) => (view.emitted("action") ?? []).map((args) => args[0]);

describe("AgentWorkTray 一行汇总", () => {
    it("按等你、在做、没成合成安静的一行；不自带清单与看一件；进委托单时点一行发 work.show", async () => {
        const view = mountTray(tray(), {preview: "改稿：第二章.md"});
        const summary = view.get("[data-work-summary]");
        expect(view.findAll("[data-work-count]").map((part) => part.text())).toEqual(["1 件等你", "2 件在做", "1 件没成"]);
        expect(summary.text()).toContain("改稿：第二章.md");
        expect(view.find("[data-work-preview-sep]").exists()).toBe(true);
        expect(view.find("[data-work-dismiss]").exists()).toBe(false);
        expect(view.find("[data-work-list]").exists()).toBe(false);
        expect(view.find("[data-work-item]").exists()).toBe(false);
        expect(view.text()).not.toContain("停靠区");
        await summary.trigger("click");
        expect(actionsOf(view)).toEqual([{type: "work.show", id: "a"}]);
        expect(view.get("[data-work-tray]").attributes("data-work-tray-state")).toBe("summary");
    });

    it("主对话自身待处理并入“N 件等你”；可就地作答时点一行发 work.toggle，inlineOpen 为真时在下方展示停靠区", async () => {
        const view = mountTray(tray({works: [work("b", "run"), work("c", "run")]}), {
            extraWaiting: 1,
            preview: "确认主角动机",
            inlineExpandable: true,
            inlineOpen: false,
        });
        expect(view.findAll("[data-work-count]").map((part) => part.text())).toEqual(["1 件等你", "2 件在做"]);
        expect(view.text()).not.toContain("停靠区");
        await view.get("[data-work-summary]").trigger("click");
        expect(actionsOf(view)).toEqual([{type: "work.toggle", open: true}]);

        await view.setProps({inlineOpen: true});
        expect(view.get("[data-work-tray]").attributes("data-work-tray-state")).toBe("inline");
        expect(view.text()).toContain("停靠区");
        await view.get("[data-work-summary]").trigger("click");
        expect(actionsOf(view).at(-1)).toEqual({type: "work.toggle", open: false});
    });

    it("只有一件进行中或失败的活时点一行直达那一件；多件进行中时发 id: null 打开委托单清单", async () => {
        const single = mountTray(tray({works: [work("b", "run")]}));
        await single.get("[data-work-summary]").trigger("click");
        expect(actionsOf(single)).toEqual([{type: "work.show", id: "b"}]);

        const many = mountTray(tray({works: [work("b", "run"), work("c", "run")]}));
        await many.get("[data-work-summary]").trigger("click");
        expect(actionsOf(many)).toEqual([{type: "work.show", id: null}]);
    });

    it("不在等、不在做时写“N 件都完了”和“收走”；收走后不再画汇总，有新等待项时重新露出", async () => {
        const settled = mountTray(tray({works: [work("d", "fail"), work("e", "done"), work("s", "stop")]}));
        expect(settled.get("[data-work-summary]").text()).toContain("3 件都完了");
        expect(settled.findAll("[data-work-count]").map((part) => part.text())).toEqual(["1 件没成"]);
        await settled.get("[data-work-dismiss]").trigger("click");
        expect(actionsOf(settled)).toEqual([{type: "work.dismiss"}]);

        const dismissed = mountTray(tray({works: [work("e", "done")], dismissed: true}));
        expect(dismissed.find("[data-work-summary]").exists()).toBe(false);

        const revived = mountTray(tray({works: [work("e", "done")], dismissed: true}), {extraWaiting: 1, inlineExpandable: true});
        expect(revived.find("[data-work-summary]").exists()).toBe(true);
        expect(revived.get("[data-work-count='wait']").text()).toBe("1 件等你");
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
