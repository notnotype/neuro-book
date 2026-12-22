/**
 * TimelineBand（同名 .md）：节点是单选组，点了、方向键发出新位置；选着的节点居中；锁着时不能换；卷次快跳只滚不选。
 * 滚动的量在 happy-dom 里没有布局，只断言发出的值、焦点与读屏属性；滚到中间与羽化在开发服务的真实页面上看。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {canonCatalogs} from "../../text";
import TimelineBand from "./TimelineBand.vue";
import type {BandNode} from "./timeline-band";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const node = (value: string, label: string, extra: Partial<BandNode> = {}): BandNode => ({value, chapter: value === "initial" ? null : value.split(":")[0]!, label, note: "", count: 0, planned: false, volume: -1, ...extra});
const NODES = [
    node("initial", "最初"),
    node("c3:end", "第 3 章", {count: 2, note: "钟楼停摆", volume: 0}),
    node("c8:end", "第 8 章", {count: 1, note: "拆穿假印泥", volume: 1}),
    node("c10:end", "第 10 章", {count: 1, note: "父母早归", planned: true, volume: 1}),
    node("c12:end", "第 12 章", {volume: 1}),
];
const band = (props: Record<string, unknown> = {}) => {
    const wrapper = mount(TimelineBand, {props: {nodes: NODES, modelValue: "c8:start", ...props}, global: {provide: provideText(port)}, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
};
const radios = (wrapper: ReturnType<typeof band>) => wrapper.findAll("[role='radio']");

describe("TimelineBand", () => {
    it("节点是单选组：选着的那一章（开头或末尾都算）勾上、只有它能 Tab 到；读屏名有章、条数与那一句", () => {
        const wrapper = band();
        expect(wrapper.get("[role='radiogroup']").attributes("aria-label")).toBe("时光书签");
        expect(radios(wrapper).map((radio) => radio.attributes("aria-checked"))).toEqual(["false", "false", "true", "false", "false"]);
        expect(radios(wrapper).map((radio) => radio.attributes("tabindex"))).toEqual(["-1", "-1", "0", "-1", "-1"]);
        expect(radios(wrapper)[1]!.attributes("aria-label")).toBe("第 3 章，2 处变动，钟楼停摆");
        expect(radios(wrapper)[3]!.attributes("aria-label")).toBe("第 10 章，计划中，父母早归");
        expect(radios(wrapper)[3]!.text()).toContain("计划中");
        // 合计只算已经发生的变动，不算计划。
        expect(wrapper.get("[data-band-total]").text()).toBe("共 3 处变动");
    });

    it("点一个节点发出它的位置；点选着的那个不发", async () => {
        const wrapper = band();
        await radios(wrapper)[1]!.trigger("click");
        await radios(wrapper)[2]!.trigger("click");
        expect(wrapper.emitted("update:modelValue")).toEqual([["c3:end"]]);
    });

    it("方向键、Home、End 在节点之间移并选上，焦点跟着走", async () => {
        const wrapper = band();
        const group = wrapper.get("[role='radiogroup']");
        await group.trigger("keydown", {key: "ArrowRight"});
        await nextTick();
        expect(wrapper.emitted("update:modelValue")!.at(-1)).toEqual(["c10:end"]);
        expect(document.activeElement?.getAttribute("data-band-value")).toBe("c10:end");
        await wrapper.setProps({modelValue: "c10:end"});
        await group.trigger("keydown", {key: "Home"});
        expect(wrapper.emitted("update:modelValue")!.at(-1)).toEqual(["initial"]);
        await wrapper.setProps({modelValue: "initial"});
        await group.trigger("keydown", {key: "ArrowLeft"});
        // 已经在第一个：不再发。
        expect(wrapper.emitted("update:modelValue")!.length).toBe(2);
        await group.trigger("keydown", {key: "End"});
        expect(wrapper.emitted("update:modelValue")!.at(-1)).toEqual(["c12:end"]);
    });

    it("锁着（有没提交的主文字）时节点不可用、悬停写原因，点了与方向键都不发", async () => {
        const wrapper = band({locked: "先提交或放弃主文字"});
        expect(radios(wrapper).every((radio) => radio.attributes("disabled") !== undefined && radio.attributes("title") === "先提交或放弃主文字")).toBe(true);
        await radios(wrapper)[1]!.trigger("click");
        await wrapper.get("[role='radiogroup']").trigger("keydown", {key: "ArrowRight"});
        expect(wrapper.emitted("update:modelValue")).toBeUndefined();
    });

    it("卷次快跳只在给了卷时出，高亮选着的节点所在的那一卷；点了只滚、不换位置", async () => {
        expect(band().find("[data-band-volumes]").exists()).toBe(false);
        const wrapper = band({volumes: [{title: "卷一", first: "c3:end"}, {title: "卷二", first: "c8:end"}]});
        const volumes = wrapper.findAll("[data-band-volume]");
        expect(volumes.map((volume) => volume.text())).toEqual(["卷一", "卷二"]);
        expect(volumes.map((volume) => volume.classes().includes("timeline-band__volume--active"))).toEqual([false, true]);
        await volumes[0]!.trigger("click");
        expect(wrapper.emitted("update:modelValue")).toBeUndefined();
    });

    it("两头的步进按钮在放得下、不用滚时不可用", () => {
        const wrapper = band();
        expect(wrapper.get("[data-band-back]").attributes("disabled")).toBeDefined();
        expect(wrapper.get("[data-band-forward]").attributes("disabled")).toBeDefined();
    });
});
