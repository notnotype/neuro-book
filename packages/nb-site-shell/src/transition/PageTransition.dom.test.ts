/**
 * 这里用真的 `<Transition>`：test-utils 缺省的替身直接换内容，离开的钩子一个都不跑。happy-dom 没有样式，过渡在两帧内结束；
 * 时长、延迟、容器高度与减弱动效在这里量不到。
 */
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {enableAutoUnmount, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, nextTick, shallowRef} from "vue";

import PageTransition from "./PageTransition.vue";

enableAutoUnmount(afterEach);

/** 一个按 key 换页的父组件；`seen` 记下每次 `after-leave` 那一刻容器里有哪几页、各自是不是 `inert`。 */
function mountPages() {
    const page = shallowRef("甲");
    const note = shallowRef("");
    const seen: {page: string; inert: boolean}[][] = [];
    const Host = defineComponent(() => () => h(
        PageTransition,
        {onAfterLeave: () => seen.push(state())},
        {default: () => (page.value === "" ? [] : [h("section", {key: page.value, "data-page": page.value}, `${page.value}页${note.value}`)])},
    ));
    const wrapper = mount(Host, {attachTo: document.body, global: {stubs: {transition: false}}});
    const container = (): HTMLElement => wrapper.element as HTMLElement;
    const pages = (): HTMLElement[] => [...container().children] as HTMLElement[];
    const state = (): {page: string; inert: boolean}[] => pages().map((element) => ({page: element.dataset.page!, inert: element.hasAttribute("inert")}));
    const running = (): boolean => container().hasAttribute("data-nb-site-transitioning");
    const show = async (next: string): Promise<void> => {
        page.value = next;
        await nextTick();
    };
    const settled = async (): Promise<void> => {
        await waitUntil("过渡落定", () => !running());
    };
    return {note, seen, pages, running, show, settled, state};
}

describe("PageTransition", () => {
    it("首次挂载与同一页里的内容更新都不过渡", async () => {
        const host = mountPages();
        expect(host.running()).toBe(false);

        host.note.value = "（已保存）";
        await nextTick();
        expect(host.pages().map((element) => element.textContent)).toEqual(["甲页（已保存）"]);
        expect(host.running()).toBe(false);
        expect(host.seen).toEqual([]);
    });

    it("插槽变空时旧页照样淡出，走完后不再标着过渡中", async () => {
        const host = mountPages();
        await host.show("");
        expect(host.state()).toEqual([{page: "甲", inert: true}]);
        expect(host.running()).toBe(true);

        await host.settled();
        expect(host.state()).toEqual([]);
        expect(host.seen).toEqual([[]]);
    });

    it("换页时两页并存，旧页在场时两页都是 inert，过渡类挂在插槽根上；旧页一走新页就能操作，落定后只剩新页", async () => {
        const host = mountPages();
        await host.show("乙");

        expect(host.state()).toEqual([{page: "甲", inert: true}, {page: "乙", inert: true}]);
        expect(host.running()).toBe(true);
        const [leaving, entering] = host.pages();
        expect(leaving!.classList.contains("nb-site-page-leave-active")).toBe(true);
        expect(entering!.classList.contains("nb-site-page-enter-active")).toBe(true);

        await host.settled();
        expect(host.state()).toEqual([{page: "乙", inert: false}]);
        expect([...host.pages()[0]!.classList]).toEqual([]);
        // 发事件那一刻旧页已经不在了、新页已经不是 inert：调用方在这里回到顶部。
        expect(host.seen).toEqual([[{page: "乙", inert: false}]]);
    });

    it("插槽从空变成有内容时没有旧页可挡，新页一开始就能操作", async () => {
        const host = mountPages();
        await host.show("");
        await host.settled();

        await host.show("乙");
        expect(host.state()).toEqual([{page: "乙", inert: false}]);
        await host.settled();
    });

    it("还没过渡完又换页，after-leave 只在最后一个旧页离开后发一次", async () => {
        const host = mountPages();
        await host.show("乙");
        await host.show("丙");
        expect(host.state()).toEqual([{page: "甲", inert: true}, {page: "乙", inert: true}, {page: "丙", inert: true}]);

        await host.settled();
        expect(host.state()).toEqual([{page: "丙", inert: false}]);
        expect(host.seen).toEqual([[{page: "丙", inert: false}]]);
    });

    it("还没过渡完又换回原来那页，落定后只有它、可以操作", async () => {
        const host = mountPages();
        await host.show("乙");
        await host.show("甲");

        await host.settled();
        expect(host.state()).toEqual([{page: "甲", inert: false}]);
        expect(host.seen).toEqual([[{page: "甲", inert: false}]]);
    });
});
