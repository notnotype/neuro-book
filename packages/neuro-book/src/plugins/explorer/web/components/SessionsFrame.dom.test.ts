/**
 * SessionsFrame（同名 .md）：两种范围的空态与按钮、取不到时的“重试”与播报、底栏的几种状态。取数时序在 `../sessions/session-list.test.ts`。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {SessionsViewState} from "../sessions/view-state";
import {explorerCatalogs} from "../text";
import SessionsFrame from "./SessionsFrame.vue";

const port = testTextPort("zh-CN", {"nbook.explorer": explorerCatalogs});

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const state = (extra: Partial<SessionsViewState> = {}): SessionsViewState => ({scope: "all", available: true, count: 0, status: "ready", context: "initial", total: 0, hasMore: false, settled: true, query: "", now: 0, ...extra});

function frame(initial: SessionsViewState) {
    const wrapper = mount(SessionsFrame, {props: {state: initial}, slots: {default: "<div data-test-tree>树</div>"}, attachTo: document.body, global: {provide: provideText(port), stubs: {Transition: false}}});
    mounted.push(wrapper);
    const action = (name: string) => wrapper.find(`[data-session-action="${name}"]`);
    const show = async (next: Partial<SessionsViewState>) => {
        await wrapper.setProps({state: state(next)});
        await flushPromises();
        // 换状态时旧的先淡出、新的才进来。
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    };
    return {wrapper, action, show};
}

describe("SessionsFrame", () => {
    it("“开着的”没有会话：新对话与查看全部各发事件；没有来源时只有句子", async () => {
        const {wrapper, action, show} = frame(state({scope: "open"}));
        expect(wrapper.find("[data-session-empty='open']").text()).toContain("没有开着的对话");
        expect(wrapper.find("[data-session-search]").exists()).toBe(false);
        await action("new").trigger("click");
        await action("view-all").trigger("click");
        expect(Object.keys(wrapper.emitted())).toEqual(expect.arrayContaining(["new-conversation", "view-all"]));
        await show({scope: "open", available: false});
        expect(action("new").exists()).toBe(false);
    });

    it("首批没取成：居中一行加“重试”，并播报；底栏的下一批失败同样可重试", async () => {
        const {wrapper, action, show} = frame(state({status: "loading", settled: false}));
        expect(wrapper.text()).toContain("正在加载会话");
        await show({status: "failed", settled: false});
        expect(wrapper.find("[data-session-error='initial']").text()).toContain("未能加载会话");
        expect(wrapper.find("[role='alert']").text()).toBe("未能加载会话");
        await action("retry").trigger("click");
        expect(wrapper.emitted("retry")).toHaveLength(1);

        await show({count: 20, total: 45, hasMore: true, context: "more", status: "failed"});
        expect(wrapper.find("[data-test-tree]").exists()).toBe(true);
        expect(wrapper.find("[data-session-footer='error']").text()).toContain("未能加载更多会话");
        await action("retry").trigger("click");
        expect(wrapper.emitted("retry")).toHaveLength(2);
        await show({count: 40, total: 45, hasMore: true, context: "more"});
        expect(wrapper.find("[data-session-footer='progress']").text()).toBe("已显示 40 / 45");
        expect(wrapper.find("[role='status']").text()).toBe("已加载");
        expect(wrapper.find("[role='alert']").text()).toBe("");
    });

    it("到底写总数；搜索没结果能清除搜索", async () => {
        const {wrapper, action, show} = frame(state({count: 3, total: 3}));
        expect(wrapper.find("[data-session-footer='done']").text()).toBe("已显示全部 3 个会话");
        await show({query: "没有这个", context: "search"});
        expect(wrapper.find("[data-session-empty='search']").text()).toContain("没有匹配的会话");
        await action("clear-search").trigger("click");
        expect(wrapper.emitted("search")?.at(-1)).toEqual([""]);
    });
});
