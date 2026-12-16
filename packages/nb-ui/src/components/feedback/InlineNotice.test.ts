/** InlineNotice（同名 .md）：按色调取图标与 data-tone；visible 为 false 时占位但移出读屏；被截断时 title 给全文；属性透传。 */
import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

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

    it("visible 为 false：仍在文档流里占着这一行，但标为 aria-hidden 且带隐藏类；为 true 时没有", () => {
        const shown = mountNotice({});
        expect(shown.attributes("aria-hidden")).toBeUndefined();
        expect(shown.classes()).not.toContain("is-hidden");

        const hidden = mountNotice({visible: false});
        expect(hidden.attributes("aria-hidden")).toBe("true");
        expect(hidden.classes()).toContain("is-hidden");
    });

    it("文字被截断时 title 给全文；id、role 与 data-* 透传到根，调用方可改 role", () => {
        const wrapper = mountNotice({}, "这个名字已被另一个剧情线占用，请换一个", {id: "name-hint", role: "alert", "data-probe": ""});
        expect(wrapper.get("[title]").attributes("title")).toBe("这个名字已被另一个剧情线占用，请换一个");
        expect(wrapper.attributes("id")).toBe("name-hint");
        expect(wrapper.attributes("role")).toBe("alert");
        expect(wrapper.attributes("data-probe")).toBe("");
    });
});
