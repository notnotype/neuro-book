/**
 * 写作搭子的承载组件（`workbench.companions`，w00066/t05）：加载完才出现、属性与三个事件原样转给贡献方的组件；`load()`
 * 失败与渲染出错只让搭子不显示并记诊断；撤下后迟到的加载结果不挂、不记失败。交付与撤回走真实内核的部分在 `companions.test.ts`。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, shallowRef} from "vue";
import type {Component} from "vue";

import type {CompanionMode, CompanionPosition} from "../shared/companions";
import {createCompanionHost} from "./companions";
import type {CompanionProvider} from "./companions";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

/** 把收到的属性写在元素上，三个按钮各发一个事件：测的是承载组件交了什么、转回了什么。 */
const Buddy = defineComponent({
    name: "Buddy",
    props: {mode: {type: String, required: true}, position: {type: Object, default: null}, topInset: {type: Number, default: 0}, active: {type: Boolean, default: true}},
    emits: ["expand", "update:mode", "update:position", "update:dockedWidth"],
    setup: (props, {emit}) => () => h("div", {"data-test-buddy": "", "data-mode": props.mode, "data-top-inset": String(props.topInset), "data-active": String(props.active), "data-position": props.position === null ? "none" : JSON.stringify(props.position)}, [
        h("button", {"data-test-mode": "", onClick: () => emit("update:mode", "dock")}),
        h("button", {"data-test-position": "", onClick: () => emit("update:position", {x: 30, y: 40})}),
        h("button", {"data-test-docked": "", onClick: () => emit("update:dockedWidth", 400)}),
        h("button", {"data-test-expand": "", onClick: () => emit("expand")}),
    ]),
});

function host(provider: CompanionProvider | null, props: {mode?: CompanionMode; position?: CompanionPosition | null; active?: boolean} = {}) {
    const current = shallowRef<CompanionProvider | null>(provider);
    const reports: string[] = [];
    const events: Array<[string, unknown]> = [];
    const broken: string[] = [];
    const Host = createCompanionHost({current, markBroken: (id) => broken.push(id)}, (message) => reports.push(message));
    const wrapper = mount(defineComponent({render: () => h(Host, {
        mode: props.mode ?? "float",
        position: props.position ?? null,
        topInset: 36,
        ...(props.active === undefined ? {} : {active: props.active}),
        "onUpdate:mode": (value: CompanionMode) => events.push(["mode", value]),
        "onUpdate:position": (value: CompanionPosition) => events.push(["position", value]),
        "onUpdate:dockedWidth": (value: number) => events.push(["docked", value]),
        onExpand: () => events.push(["expand", null]),
    })}));
    mounted.push(wrapper);
    return {current, reports, events, wrapper, broken};
}

const ready = (id: string, component: Component): CompanionProvider => ({id, load: async () => component});

describe("写作搭子承载组件", () => {
    it("加载完才出现；形态、位置、标题栏高度与激活态原样交给搭子，搭子的事件原样转回", async () => {
        const {wrapper, events} = host(ready("test.a.buddy", Buddy), {mode: "dock", position: {x: 10, y: 20}, active: false});
        expect(wrapper.find("[data-test-buddy]").exists()).toBe(false);
        await flushPromises();
        const buddy = wrapper.get("[data-test-buddy]");
        expect(buddy.attributes()).toMatchObject({"data-mode": "dock", "data-top-inset": "36", "data-active": "false", "data-position": JSON.stringify({x: 10, y: 20})});
        await wrapper.get("[data-test-mode]").trigger("click");
        await wrapper.get("[data-test-position]").trigger("click");
        await wrapper.get("[data-test-docked]").trigger("click");
        await wrapper.get("[data-test-expand]").trigger("click");
        expect(events).toEqual([["mode", "dock"], ["position", {x: 30, y: 40}], ["docked", 400], ["expand", null]]);
    });

    it("没有搭子时什么也不画；搭子交付后出现、撤下后卸载", async () => {
        const {current, wrapper} = host(null);
        await flushPromises();
        expect(wrapper.find("[data-test-buddy]").exists()).toBe(false);
        current.value = ready("test.a.buddy", Buddy);
        await flushPromises();
        expect(wrapper.find("[data-test-buddy]").exists()).toBe(true);
        current.value = null;
        await flushPromises();
        expect(wrapper.find("[data-test-buddy]").exists()).toBe(false);
    });

    it("load() 失败只让搭子不显示并记诊断", async () => {
        const {reports, wrapper, broken} = host({id: "test.broken.buddy", load: async () => {
            throw new Error("模块下载失败");
        }});
        await flushPromises();
        expect(wrapper.find("[data-test-buddy]").exists()).toBe(false);
        expect(reports).toEqual(["搭子 test.broken.buddy 加载失败：模块下载失败"]);
        expect(broken).toEqual(["test.broken.buddy"]);
    });

    it("组件渲染出错只卸下搭子并记诊断，外壳照常", async () => {
        const Broken = defineComponent({name: "Broken", render: () => {
            throw new Error("算不出来");
        }});
        const {reports, wrapper, events, broken} = host(ready("test.broken.buddy", Broken));
        await flushPromises();
        // 停靠占的宽度还给画布。
        expect(events).toContainEqual(["docked", 0]);
        expect(wrapper.find("[data-test-buddy]").exists()).toBe(false);
        expect(reports).toEqual(["搭子 test.broken.buddy 出错，已卸下：算不出来"]);
        expect(broken).toEqual(["test.broken.buddy"]);
        expect(wrapper.exists()).toBe(true);
    });

    it("撤下之后才回来的加载结果不挂，也不记失败", async () => {
        const pending: {resolve: ((component: Component) => void) | null} = {resolve: null};
        const late: CompanionProvider = {id: "test.late.buddy", load: () => new Promise<Component>((resolve) => {
            pending.resolve = resolve;
        })};
        const {current, reports, wrapper} = host(late);
        await flushPromises();
        current.value = null;
        await flushPromises();
        pending.resolve!(Buddy);
        await flushPromises();
        expect(wrapper.find("[data-test-buddy]").exists()).toBe(false);
        expect(reports).toEqual([]);
    });
});
