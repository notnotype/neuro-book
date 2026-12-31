/**
 * 禅模式顶上那一条（WorkbenchZenBar.md）：什么时候在、什么时候让开，没有登记的命令不画，版面弹层改的是哪三项。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, markRaw, nextTick} from "vue";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";

import {provideText} from "nbook/shared/testing/text-port";

import {workbenchTestText} from "../../testing/text";
import WorkbenchZenBar from "./WorkbenchZenBar.vue";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const command = (title: string, disabled = false) => ({title, disabled});

function open(props: Record<string, unknown> = {}) {
    // 挂载时属性会被深度代理，时钟的私有字段从代理上读不到。
    const clock = markRaw(new ManualClock());
    const wrapper = mount(WorkbenchZenBar, {
        props: {
            clock,
            chapter: "第 2 章 · 雪夜", directoryOpen: false, previous: command("上一章"), next: command("下一章", true), find: command("查找"), counts: {chapter: 335, session: 0, today: 0}, actions: [],
            companion: false, marksHidden: false, marksTitle: "收起正文标记", exitTitle: "退出禅模式 (F9)", paper: "standard", focusParagraph: false, centerLine: false, appearance: "light",
            ...props,
        },
        global: {provide: provideText(workbenchTestText("zh-CN"))},
        attachTo: document.body,
    });
    mounted.push(wrapper);
    const shown = (): boolean => wrapper.get("[data-zen-bar]").attributes("data-shown") === "";
    const pointer = async (clientY: number, type = "pointermove", init: PointerEventInit = {}): Promise<void> => {
        window.dispatchEvent(new PointerEvent(type, {clientX: 300, clientY, ...init}));
        await nextTick();
    };
    const wait = async (ms: number): Promise<void> => {
        clock.advance(ms);
        await nextTick();
    };
    return {wrapper, shown, pointer, wait};
}

describe("禅模式的顶条", () => {
    it("进来时亮相一会儿就收；指针到顶边浮现，离开停一下再收，拖着选字划过不算", async () => {
        const {shown, pointer, wait} = open();
        expect(shown()).toBe(true);
        await wait(2600);
        expect(shown()).toBe(false);
        await pointer(20, "pointermove", {buttons: 1});
        expect(shown()).toBe(false);
        await pointer(20);
        expect(shown()).toBe(true);
        await pointer(400);
        await wait(500);
        expect(shown()).toBe(true);
        await wait(300);
        expect(shown()).toBe(false);
    });

    it("在稿纸上打字马上让开；目录开着时一直在", async () => {
        const {wrapper, shown, pointer, wait} = open();
        const paper = document.body.appendChild(document.createElement("div"));
        Object.defineProperty(paper, "isContentEditable", {value: true});
        await pointer(20);
        paper.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        expect(shown()).toBe(false);
        await wrapper.setProps({directoryOpen: true});
        expect(shown()).toBe(true);
        await wait(5000);
        expect(shown()).toBe(true);
    });

    it("焦点走进来就浮现，焦点在里面时不收", async () => {
        const {wrapper, shown, wait} = open();
        await wait(2600);
        wrapper.get<HTMLElement>("[data-zen-exit]").element.focus();
        await nextTick();
        await wait(5000);
        expect(shown()).toBe(true);
        wrapper.get<HTMLElement>("[data-zen-exit]").element.blur();
        await wait(800);
        expect(shown()).toBe(false);
    });

    it("指针还停在条上时，焦点回到正文也不收", async () => {
        const {wrapper, shown, pointer, wait} = open();
        await pointer(20);
        wrapper.get<HTMLElement>("[data-zen-exit]").element.focus();
        wrapper.get<HTMLElement>("[data-zen-exit]").element.blur();
        await wait(5000);
        expect(shown()).toBe(true);
    });

    it("命令没有登记的那一枚不画，到头的按不动；收起标记时写出来", async () => {
        const {wrapper} = open({find: null, previous: null, companion: null, marksHidden: true});
        for (const missing of ["find", "previous", "companion"]) expect(wrapper.find(`[data-zen-${missing}]`).exists()).toBe(false);
        expect(wrapper.get("[data-zen-next]").attributes("disabled")).toBeDefined();
        expect(wrapper.get("[data-zen-marks]").attributes("aria-pressed")).toBe("true");
        expect(wrapper.get("[data-zen-marks]").text()).toBe("已收起标记");
    });

    it("字数写“本章 N 字 · 今日 N”；这次写过才多出“本次”，删得多写负数；没有统计时不写今日，正文没读到时不写本章", async () => {
        const {wrapper} = open();
        const status = (): string => wrapper.get("[data-zen-status]").text().replaceAll(/\s+/gu, " ");
        expect(wrapper.get("[data-zen-directory-toggle]").text()).toBe("第 2 章 · 雪夜");
        expect(status()).toBe("本章 335 字 · 今日 0");
        await wrapper.setProps({counts: {chapter: 339, session: 4, today: 4}});
        expect(status()).toBe("本章 339 字本次 +4 · 今日 4");
        await wrapper.setProps({counts: {chapter: 330, session: -5, today: null}});
        expect(status()).toBe("本章 330 字本次 −5");
        await wrapper.setProps({counts: {chapter: null, session: 0, today: null}});
        expect(wrapper.find("[data-zen-status]").exists()).toBe(false);
    });

    it("标记：没有弹层可借时按钮直接收起或恢复", async () => {
        const {wrapper} = open({marksHidden: false});
        await wrapper.get("[data-zen-marks]").trigger("click");
        expect(wrapper.emitted("toggle-marks")).toHaveLength(1);
    });

    it("标记：稿纸有自己的弹层时，按钮去开它；弹层里请求收起才切换，开着时顶条不收，关了请外壳接回正文", async () => {
        const tool = defineComponent({
            props: {panelId: {type: String, required: true}, hidden: {type: Boolean, required: true}},
            emits: ["update:hidden", "update:open"],
            setup: (props, {slots, emit}) => () => h("div", {"data-tool": props.panelId, "data-hidden": String(props.hidden)}, [
                slots.trigger?.({menu: true}),
                h("button", {"data-tool-hide": "", onClick: () => emit("update:hidden", true)}),
                h("button", {"data-tool-show": "", onClick: () => emit("update:hidden", false)}),
                h("button", {"data-tool-open": "", onClick: () => emit("update:open", true)}),
                h("button", {"data-tool-close": "", onClick: () => emit("update:open", false)}),
            ]),
        });
        const {wrapper, shown, pointer, wait} = open({marksTool: {component: markRaw(tool), panelId: "main"}});
        expect(wrapper.get("[data-tool]").attributes()).toMatchObject({"data-tool": "main", "data-hidden": "false"});
        await wrapper.get("[data-zen-marks]").trigger("click");
        // 已经是这个样子的请求不再切一次。
        await wrapper.get("[data-tool-show]").trigger("click");
        expect(wrapper.emitted("toggle-marks")).toBeUndefined();
        await wrapper.get("[data-tool-hide]").trigger("click");
        expect(wrapper.emitted("toggle-marks")).toHaveLength(1);

        await wrapper.get("[data-tool-open]").trigger("click");
        await pointer(400);
        await wait(5000);
        expect(shown()).toBe(true);
        await wrapper.get("[data-tool-close]").trigger("click");
        expect(wrapper.emitted("layout-closed")).toHaveLength(1);
    });

    it("版面弹层：纸宽、明暗与两个小开关各发各的；开着时顶条不收", async () => {
        const {wrapper, shown} = open();
        await wrapper.get("[data-zen-layout]").trigger("click");
        await vi.waitFor(() => expect(document.querySelector("[data-zen-paper]")).not.toBeNull());
        const radio = (group: string, name: string): HTMLElement => [...document.querySelectorAll<HTMLElement>(`[${group}] [role="radio"]`)].find((item) => item.textContent?.includes(name))!;
        radio("data-zen-paper", "宽").click();
        radio("data-zen-tone", "柔炭").click();
        for (const name of ["data-zen-focus-paragraph", "data-zen-center-line"]) document.querySelector<HTMLElement>(`[${name}] [role="switch"], [${name}][role="switch"]`)!.click();
        expect([wrapper.emitted("update:paper"), wrapper.emitted("set-appearance"), wrapper.emitted("update:focusParagraph"), wrapper.emitted("update:centerLine")]).toEqual([[["wide"]], [["dark"]], [[true]], [[true]]]);
        expect(shown()).toBe(true);
        expect(wrapper.emitted("layout-closed")).toBeUndefined();
        await wrapper.get("[data-zen-layout]").trigger("click");
        expect(wrapper.emitted("layout-closed")).toHaveLength(1);
    });
});
