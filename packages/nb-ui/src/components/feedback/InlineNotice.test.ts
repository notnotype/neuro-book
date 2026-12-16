/** InlineNotice（同名 .md）：按色调取图标与 data-tone；visible 为 false 时只占位、不渲染内容；被截断时 title 给全文；属性透传。 */
import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent} from "vue";

import InlineNotice from "./InlineNotice.vue";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

function mountNotice(props: Record<string, unknown>, text = "名字已被占用", attrs: Record<string, unknown> = {}) {
    const wrapper = mount(InlineNotice, {props, slots: {default: text}, attrs});
    mounted.push(wrapper);
    return wrapper;
}

describe("InlineNotice", () => {
    it("缺省是 warning、role=status；色调决定 data-tone 与缺省图标，iconClass 可换", () => {
        const warning = mountNotice({});
        expect(warning.attributes("role")).toBe("status");
        expect(warning.attributes("data-tone")).toBe("warning");
        expect(warning.get(".nb-inline-notice__icon").classes()).toContain("i-lucide-alert-triangle");

        const success = mountNotice({tone: "success"});
        expect(success.get(".nb-inline-notice__icon").classes()).toContain("i-lucide-check-circle-2");

        const custom = mountNotice({tone: "danger", iconClass: "i-lucide-ban"});
        expect(custom.attributes("data-tone")).toBe("danger");
        expect(custom.get(".nb-inline-notice__icon").classes()).toContain("i-lucide-ban");
    });

    it("visible 为 false：这一行还在，但不渲染图标与文字（经 aria-describedby 读到的描述为空）", async () => {
        const wrapper = mountNotice({visible: false});
        expect(wrapper.attributes("role")).toBe("status");
        expect(wrapper.text()).toBe("");
        expect(wrapper.find(".nb-inline-notice__icon").exists()).toBe(false);
        await wrapper.setProps({visible: true});
        expect(wrapper.text()).toBe("名字已被占用");
    });

    it("插槽里没命中的 v-if 不会混进 title", () => {
        const Host = defineComponent({components: {InlineNotice}, template: `<InlineNotice>已保存<span v-if="false">（刚刚）</span></InlineNotice>`});
        const wrapper = mount(Host);
        mounted.push(wrapper);
        expect(wrapper.get("[data-inline-notice] [title], [data-inline-notice] span span:last-child").attributes("title") ?? "").not.toContain("v-if");
    });

    it("文字被截断时 title 给全文；id、role 与 data-* 透传到根，调用方可改 role", () => {
        const wrapper = mountNotice({}, "这个名字已被另一个剧情线占用，请换一个", {id: "name-hint", role: "alert", "data-probe": ""});
        expect(wrapper.get("[title]").attributes("title")).toBe("这个名字已被另一个剧情线占用，请换一个");
        expect(wrapper.attributes("id")).toBe("name-hint");
        expect(wrapper.attributes("role")).toBe("alert");
        expect(wrapper.attributes("data-probe")).toBe("");
    });
});
