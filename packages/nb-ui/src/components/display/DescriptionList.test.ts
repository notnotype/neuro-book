/**
 * DescriptionList（同名 .md）：键值清单。调用方依赖的合同：`value` 插槽替换某一行的值的画法并拿到该行与序号；
 * `key` 让键相同或会随翻译变化的行有稳定身份；没给插槽时值按原文显示。
 */
import {mount} from "@vue/test-utils";
import {describe, expect, it} from "vitest";
import {h} from "vue";

import DescriptionList from "./DescriptionList.vue";

const items = [
    {key: "version", label: "版本", value: "1.2.0"},
    {label: "来源", value: "官方市场"},
    {label: "固定", value: "没有", empty: true},
];

describe("值的画法", () => {
    it("不给插槽时按原文显示每一行的值", () => {
        const wrapper = mount(DescriptionList, {props: {items}});
        expect(wrapper.findAll("dd").map((node) => node.text())).toEqual(["1.2.0", "官方市场", "没有"]);
    });

    it("value 插槽替换值的画法，并拿到该行与序号；没有别的行受影响", () => {
        const seen: Array<[string, number]> = [];
        const wrapper = mount(DescriptionList, {
            props: {items},
            slots: {
                value: ({item, index}: {item: {label: string; value: string}; index: number}) => {
                    seen.push([item.label, index]);
                    return item.label === "版本" ? h("span", {"data-badge": ""}, `v${item.value}`) : item.value;
                },
            },
        });
        expect(seen).toEqual([["版本", 0], ["来源", 1], ["固定", 2]]);
        expect(wrapper.findAll("dd").map((node) => node.text())).toEqual(["v1.2.0", "官方市场", "没有"]);
        expect(wrapper.find("[data-badge]").exists()).toBe(true);
    });
});

describe("key", () => {
    it("键相同的两行靠 key 区分：都画出来，改序后各自的节点跟着行走", async () => {
        const wrapper = mount(DescriptionList, {
            props: {items: [{key: "a", label: "来源", value: "甲"}, {key: "b", label: "来源", value: "乙"}]},
        });
        const first = wrapper.findAll("dd")[0]!.element;
        await wrapper.setProps({items: [{key: "b", label: "来源", value: "乙"}, {key: "a", label: "来源", value: "甲"}]});
        expect(wrapper.findAll("dd").map((node) => node.text())).toEqual(["乙", "甲"]);
        expect(wrapper.findAll("dd")[1]!.element).toBe(first);
    });
});
