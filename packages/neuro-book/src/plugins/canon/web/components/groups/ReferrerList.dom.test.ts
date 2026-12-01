/**
 * ReferrerList（同名 .md，docs/specs/canon/author-ui.md 输出 60）：四态（读到之前、空、读失败、有内容），点名字发 open-entry，副信息，
 * “显示更多”与“重试”。
 */

import {mount, type VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {canonCatalogs} from "../../text";
import ReferrerList from "./ReferrerList.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});
const list = (props: Record<string, unknown>): VueWrapper => {
    const wrapper = mount(ReferrerList, {props: {items: [], state: "ready", ...props}, global: {provide: provideText(port)}});
    mounted.push(wrapper);
    return wrapper;
};

describe("ReferrerList", () => {
    it("有内容：一行一个名字，点名字发 open-entry；有副信息时写在后面；后面还有页时有“显示更多”，在途时不可用", async () => {
        const wrapper = list({items: [{id: "e1", name: "星瑕", detail: "高中生"}, {id: "e2", name: "星瑾"}], more: true});
        expect(wrapper.attributes("data-referrers-state")).toBe("ready");
        expect(wrapper.findAll("[data-referrer]").map((row) => row.attributes("data-referrer"))).toEqual(["e1", "e2"]);
        expect(wrapper.get("[data-referrer='e1'] [data-referrer-detail]").text()).toBe("高中生");
        expect(wrapper.find("[data-referrer='e2'] [data-referrer-detail]").exists()).toBe(false);
        await wrapper.get("[data-open-entry='e2']").trigger("click");
        expect(wrapper.emitted("open-entry")).toEqual([["e2"]]);
        await wrapper.get("[data-referrers-more]").trigger("click");
        expect(wrapper.emitted("more")).toHaveLength(1);
        const busy = list({items: [{id: "e1", name: "星瑕"}], more: true, loadingMore: true});
        expect(busy.get("[data-referrers-more]").attributes("disabled")).toBeDefined();
        expect(list({items: [{id: "e1", name: "星瑕"}]}).find("[data-referrers-more]").exists()).toBe(false);
    });

    it("读到过的项留着时又失败：项照画，下面写原因与“重试”；“重试”在途时不可用", async () => {
        const wrapper = list({items: [{id: "e1", name: "星瑕"}], reason: "世界没有打开", more: true});
        expect(wrapper.attributes("data-referrers-state")).toBe("ready");
        expect(wrapper.find("[data-referrer='e1']").exists()).toBe(true);
        expect(wrapper.get("[role='alert']").text()).toBe("世界没有打开");
        await wrapper.get("[data-referrers-retry]").trigger("click");
        expect(wrapper.emitted("retry")).toHaveLength(1);
        expect(list({items: [], state: "failed", reason: "x", retrying: true}).get("[data-referrers-retry]").attributes("disabled")).toBeDefined();
        expect(list({items: [{id: "e1", name: "星瑕"}]}).find("[role='alert']").exists()).toBe(false);
    });

    it("空着写“还没有”；读到之前是一行占位、没有行；读失败写原因与“重试”，点了发 retry", async () => {
        expect(list({}).get("[data-referrers-empty]").text()).toBe("还没有");
        const loading = list({state: "loading"});
        expect([loading.attributes("data-referrers-state"), loading.find("[data-referrers-loading]").exists(), loading.find("[data-referrers-empty]").exists()]).toEqual(["loading", true, false]);
        const failed = list({state: "failed", reason: "世界没有打开"});
        expect(failed.get("[role='alert']").text()).toContain("世界没有打开");
        await failed.get("[data-referrers-retry]").trigger("click");
        expect(failed.emitted("retry")).toHaveLength(1);
    });
});
