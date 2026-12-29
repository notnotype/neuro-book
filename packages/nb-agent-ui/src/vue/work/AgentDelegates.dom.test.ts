/**
 * AgentDelegates（同名 .md）：按状态分三组、哪一场派的；钻进去与返回时焦点去处；确认卡的答复带着事项所在的会话；追问发出去才清空。
 * 宿主怎样凑出这份数据在 neuro-book 的 delegates.test.ts；过渡与真实尺寸在 e2e 与 Lab 里看。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";

import type {AgentDelegatesAction, AgentDelegatesView, AgentDelegateView, PendingInputView} from "../../types";
import AgentDelegates from "./AgentDelegates.vue";

afterEach(() => {
    document.body.innerHTML = "";
});

const work = (id: string, state: AgentDelegateView["state"], chat = "主聊天"): AgentDelegateView => ({id, title: `活 ${id}`, state, line: `${id} 的近况`, time: "2 分钟前", chat: {sessionId: `chat-${chat}`, title: chat}});
const WORKS = [work("a", "wait", "第二卷大纲"), work("b", "run"), work("c", "fail"), work("d", "stop"), work("e", "done")];
const ask = (id: string): PendingInputView => ({kind: "approval", id, toolCallId: id, tool: "write", args: {}, preview: {state: "ready", files: []}, source: {sessionId: "child-1", name: "资料员", icon: "i-lucide-bot"}});
type Detail = NonNullable<AgentDelegatesView["detail"]>;
const detail = (patch: Partial<Detail> = {}): Detail => ({id: "a", steps: [{id: "s1", kind: "tool", text: "读了《第一章》", now: false, failed: false}], result: null, actions: {stop: true, again: null, viewInSessions: false, openSession: true}, busy: false, problem: null, asks: [], ...patch});
const list: AgentDelegatesView = {state: {kind: "ready"}, works: WORKS, detail: null};

function mountDelegates(initial: AgentDelegatesView) {
    // 焦点在换面的过渡里交接：用真的 Transition，不用测试库的替身。
    return mount(AgentDelegates, {props: {view: initial, locale: "zh-CN"}, attachTo: document.body, global: {stubs: {transition: false}}});
}
const actionsOf = (view: ReturnType<typeof mountDelegates>): AgentDelegatesAction[] => (view.emitted("action") ?? []).map((args) => args[0] as AgentDelegatesAction);

describe("AgentDelegates 清单", () => {
    it("没成的归在进行中；空的组不画；只有等你的写“去处理”；写明哪一场派的", () => {
        const view = mountDelegates(list);
        const groups = view.findAll("[data-delegates-group]").map((group) => [group.attributes("data-delegates-group"), group.findAll("[data-delegate]").map((row) => row.attributes("data-delegate"))]);
        expect(groups).toEqual([["wait", ["a"]], ["active", ["b", "c"]], ["closed", ["d", "e"]]]);
        expect(view.findAll("[data-delegate-handle]")).toHaveLength(1);
        expect(view.get("[data-delegate='a']").text()).toContain("第二卷大纲");
        expect(mountDelegates({...list, works: [work("e", "done")]}).findAll("[data-delegates-group]").map((group) => group.attributes("data-delegates-group"))).toEqual(["closed"]);
    });

    it("空、在读、读不到各写各的；读不到时能重试、已经读到的照列", async () => {
        expect(mountDelegates({...list, works: []}).find("[data-delegates-empty]").exists()).toBe(true);
        expect(mountDelegates({...list, state: {kind: "loading"}, works: []}).find("[data-delegates-loading]").exists()).toBe(true);
        const failed = mountDelegates({...list, state: {kind: "failed", message: "读不到委托单"}});
        expect(failed.findAll("[data-delegate]")).toHaveLength(5);
        await failed.get("[data-delegates-failed] button").trigger("click");
        expect(actionsOf(failed)).toEqual([{type: "delegates.retry"}]);
    });
});

describe("AgentDelegates 看一件", () => {
    it("点一行请宿主换过去，顶部展示“委托单 / 任务标题”面包屑且焦点到返回；点“委托单”返回并把焦点放回那一行", async () => {
        const view = mountDelegates(list);
        const row = view.get<HTMLElement>("[data-delegate='b']");
        row.element.focus();
        await row.trigger("click");
        expect(actionsOf(view)).toEqual([{type: "work.show", id: "b"}]);
        await view.setProps({view: {...list, detail: detail({id: "b"})}});
        await vi.waitFor(() => expect(document.activeElement).toBe(view.get("[data-delegate-back]").element));
        const crumb = view.get("[data-delegate-breadcrumb]");
        expect(crumb.text()).toContain("委托单");
        expect(crumb.text()).toContain("活 b");
        expect(crumb.get("[aria-current='page']").text()).toBe("活 b");
        await view.get("[data-delegate-back]").trigger("click");
        expect(actionsOf(view).at(-1)).toEqual({type: "work.show", id: null});
        await view.setProps({view: list});
        await vi.waitFor(() => expect(document.activeElement).toBe(view.get("[data-delegate='b']").element));
    });

    it("确认卡在这里答：答复带着事项所在的会话；最后一张答完焦点到追问", async () => {
        const view = mountDelegates({...list, detail: detail({asks: [ask("p1")]})});
        const allow = view.get<HTMLElement>("[data-delegate-asks] [data-approval-decision='allow']");
        allow.element.focus();
        await allow.trigger("click");
        expect(actionsOf(view).filter((action) => action.type === "input.submit")).toEqual([{type: "input.submit", batchKey: "p1", sessionId: "child-1", resolutions: {kind: "approval", decision: "allow"}}]);
        await view.setProps({view: {...list, detail: detail()}});
        await flushPromises();
        await vi.waitFor(() => expect(view.find("[data-delegate-asks]").exists()).toBe(false));
        expect(view.get("[data-delegate-reply]").element.contains(document.activeElement)).toBe(true);
    });

    it("停掉、再试、在会话里看、打开会话、去那场聊天都按这一件发；宿主没给的动作不画", async () => {
        const view = mountDelegates({...list, detail: detail({actions: {stop: true, again: "retry", viewInSessions: true, openSession: true}})});
        for (const button of ["stop", "again", "view-in-sessions", "open-session", "chat"]) await view.get(`[data-delegate-${button}]`).trigger("click");
        expect(actionsOf(view)).toEqual([{type: "work.stop", id: "a"}, {type: "work.again", id: "a"}, {type: "work.viewInSessions", id: "a"}, {type: "work.openSession", id: "a"}, {type: "delegates.openChat", sessionId: "chat-第二卷大纲"}]);
        const none = mountDelegates({...list, detail: detail({actions: {stop: false, again: null, viewInSessions: false, openSession: false}})});
        expect(none.find("[data-delegate-stop], [data-delegate-again], [data-delegate-view-in-sessions], [data-delegate-open-session]").exists()).toBe(false);
    });

    it("追问：Enter 发、换行与组字时不发；发出去了清空，没成时原话留着、写原因", async () => {
        const view = mountDelegates({...list, detail: detail()});
        const box = () => view.get<HTMLTextAreaElement>("textarea[data-delegate-reply], [data-delegate-reply] textarea");
        await box().setValue("只看第二卷");
        await box().trigger("keydown", {key: "Enter", shiftKey: true});
        await box().trigger("keydown", {key: "Enter", isComposing: true});
        expect(actionsOf(view)).toEqual([]);
        await box().trigger("keydown", {key: "Enter"});
        expect(actionsOf(view)).toEqual([{type: "work.followUp", text: "只看第二卷"}]);
        await view.setProps({view: {...list, detail: detail({busy: true})}});
        await view.setProps({view: {...list, detail: detail({problem: "没发出去（disconnected）"})}});
        expect(box().element.value).toBe("只看第二卷");
        expect(view.get("[data-delegate-problem]").text()).toContain("没发出去");
        await box().trigger("keydown", {key: "Enter"});
        await view.setProps({view: {...list, detail: detail({busy: true})}});
        await view.setProps({view: {...list, detail: detail()}});
        expect(box().element.value).toBe("");
    });

    it("已完成项的结果卡与末条步骤同文时自动去重，不复读两遍结论", () => {
        const conclusion = "已整理 6 条口吻准则，建议删去直白心理抒情并压短台词。";
        const view = mountDelegates({
            ...list,
            detail: detail({
                id: "e",
                steps: [
                    {id: "s1", kind: "tool", text: "抽样前 40 章对白", now: false, failed: false},
                    {id: "s2", kind: "reply", text: conclusion, now: false, failed: false},
                ],
                result: conclusion,
            }),
        });
        expect(view.findAll("[data-delegate-steps] li")).toHaveLength(1);
        expect(view.get("[data-delegate-steps]").text()).toContain("抽样前 40 章对白");
        expect(view.get("[data-delegate-steps]").text()).not.toContain(conclusion);
        expect(view.get("[data-delegate-result]").text()).toBe(conclusion);
    });
});
