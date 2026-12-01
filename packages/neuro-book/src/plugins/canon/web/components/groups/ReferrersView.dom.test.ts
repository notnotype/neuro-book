/**
 * ReferrersView（同名 .md，docs/specs/canon/author-ui.md 输出 60）：把 `context.referrers` 的读取状态折成 `ReferrerList` 的四态与
 * 有项时的失败行，“显示更多”“重试”在途时不可用，点名字经 `context.open` 打开那个条目；整块只读。宿主的读取（`EntryPageHost` 的
 * `useWorldList`）真读世界的一路由条目页的“成员与反查”用例覆盖；这里给的是同一个 `ReferrersRead` 形状的读取，好让它失败。
 */

import {flushPromises, mount, type VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {computed, shallowRef} from "vue";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {ComponentViewContext, ReferrersRead} from "../../component-views";
import {canonCatalogs} from "../../text";
import ReferrersView from "./ReferrersView.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

type State = NonNullable<ReferrersRead["state"]["value"]>;
const LOCKED = "另一个 NeuroBook 正在用这部作品，稍后再试";

/** 一个读取：状态由测试改；`more`、`retry` 记下调用，返回的 Promise 由测试决定什么时候完成。 */
function reading(initial: Partial<State>) {
    const state = shallowRef<State>({data: undefined, error: null, loading: false, stale: false, items: [], more: false, ...initial} as State);
    const calls: {via: string; detail: string | undefined}[] = [];
    const pending: {more: (() => void)[]; retry: (() => void)[]} = {more: [], retry: []};
    const opened: unknown[] = [];
    const read: ReferrersRead = {
        state: computed(() => state.value),
        more: () => new Promise<void>((resolve) => pending.more.push(resolve)),
        retry: () => new Promise<void>((resolve) => pending.retry.push(resolve)),
    };
    const context = {
        namespace: "place",
        referrers: (via: string, detail?: string) => {
            calls.push({via, detail});
            return read;
        },
        open: (target: unknown) => opened.push(target),
    } as unknown as ComponentViewContext;
    return {state, calls, pending, opened, context};
}
const view = (context: ComponentViewContext, shape: "peopleHere" | "itemsHere" = "peopleHere"): VueWrapper => {
    const wrapper = mount(ReferrersView, {props: {context, shape}, global: {provide: provideText(port)}});
    mounted.push(wrapper);
    return wrapper;
};

describe("ReferrersView", () => {
    it("按形状读：在这里的人读人物的“现在在哪”、带身份；读到之前是占位，读到以后列出，点名字打开那个条目；整块只读", async () => {
        const {state, calls, opened, context} = reading({loading: true});
        const wrapper = view(context);
        expect(calls).toEqual([{via: "character.现在在哪", detail: "character.身份"}]);
        expect(wrapper.get("[data-referrers='PeopleHere'] [data-referrers-state]").attributes("data-referrers-state")).toBe("loading");
        state.value = {...state.value, loading: false, items: [{id: "e1", name: "星瑕", kind: "人物", detail: "高中生"}]};
        await wrapper.vm.$nextTick();
        expect(wrapper.get("[data-referrers-state]").attributes("data-referrers-state")).toBe("ready");
        await wrapper.get("[data-open-entry='e1']").trigger("click");
        expect(opened).toEqual([{kind: "entry", id: "e1"}]);
        expect(wrapper.findAll("[data-edit], [data-list-add], input, textarea").length).toBe(0);
    });

    it("什么也没读到就失败：写原因与“重试”；读到过的项留着时又失败：项照画，原因与“重试”写在下面", async () => {
        const failed = reading({error: {code: "world-locked"} as State["error"]});
        const empty = view(failed.context);
        expect(empty.get("[data-referrers-state]").attributes("data-referrers-state")).toBe("failed");
        expect(empty.get("[role='alert']").text()).toContain(LOCKED);
        expect(empty.find("[data-referrers-retry]").exists()).toBe(true);

        const kept = reading({items: [{id: "e1", name: "魔偶", kind: "物品"}], error: {code: "world-locked"} as State["error"]});
        const wrapper = view(kept.context, "itemsHere");
        expect(wrapper.get("[data-referrers-state]").attributes("data-referrers-state")).toBe("ready");
        expect(wrapper.find("[data-referrer='e1']").exists()).toBe(true);
        expect(wrapper.get("[role='alert']").text()).toBe(LOCKED);
    });

    it("点“重试”调读取的 retry，完成之前按钮不可用；“显示更多”同样", async () => {
        const {pending, context} = reading({items: [{id: "e1", name: "星瑕", kind: "人物"}], more: true, error: {code: "world-locked"} as State["error"]});
        const wrapper = view(context);
        await wrapper.get("[data-referrers-retry]").trigger("click");
        expect(pending.retry).toHaveLength(1);
        expect(wrapper.get("[data-referrers-retry]").attributes("disabled")).toBeDefined();
        await wrapper.get("[data-referrers-retry]").trigger("click");
        expect(pending.retry).toHaveLength(1);
        pending.retry[0]!();
        await flushPromises();
        expect(wrapper.get("[data-referrers-retry]").attributes("disabled")).toBeUndefined();

        await wrapper.get("[data-referrers-more]").trigger("click");
        expect(wrapper.get("[data-referrers-more]").attributes("disabled")).toBeDefined();
        pending.more[0]!();
        await flushPromises();
        expect(wrapper.get("[data-referrers-more]").attributes("disabled")).toBeUndefined();
    });

    it("宿主不给读取时当作读到了、空着，写“还没有”", () => {
        const wrapper = view({namespace: "place", open: () => undefined} as unknown as ComponentViewContext);
        expect(wrapper.get("[data-referrers-empty]").text()).toBe("还没有");
    });
});
