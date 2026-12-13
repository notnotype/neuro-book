import {enableAutoUnmount, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import DiscoverSummaryRow from "./DiscoverSummaryRow.vue";

enableAutoUnmount(afterEach);

const props = {
    summary: "共 8 个插件",
    chips: [
        {id: "category", label: "写作", removeLabel: "移除分类：写作"},
        {id: "tag", label: "大纲", removeLabel: "移除标签：大纲"},
    ],
    clearable: true,
    chipsLabel: "已选条件",
    clearLabel: "清除筛选",
};

describe("DiscoverSummaryRow", () => {
    it("结果数在状态区里，每枚芯片点击时把自己的 id 原样交回，“清除筛选”发出 clear", async () => {
        const wrapper = mount(DiscoverSummaryRow, {props});
        expect(wrapper.get("[role=status]").text()).toBe("共 8 个插件");
        await wrapper.get('[data-discover-chip="tag"]').trigger("click");
        expect(wrapper.emitted("remove")).toEqual([["tag"]]);
        await wrapper.get("[data-discover-clear]").trigger("click");
        expect(wrapper.emitted("clear")).toHaveLength(1);
    });

    it("没有条件时只剩结果数：没有芯片组，也没有“清除筛选”", () => {
        const wrapper = mount(DiscoverSummaryRow, {props: {...props, chips: [], clearable: false}});
        expect(wrapper.find("[role=group]").exists()).toBe(false);
        expect(wrapper.find("[data-discover-clear]").exists()).toBe(false);
    });

    it("只有搜索词时（芯片为空、可清除）仍给“清除筛选”，文字取自属性", () => {
        const wrapper = mount(DiscoverSummaryRow, {props: {...props, chips: []}});
        expect(wrapper.get("[data-discover-clear]").text()).toBe("清除筛选");
    });
});
