/** ObjectHeader（同名 .md）：不依赖对话框也能画；插槽不给就不画那一行；关闭键可禁用；拖动区域与留白由属性决定。 */
import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {h} from "vue";

import ObjectHeader from "./ObjectHeader.vue";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

function mountHeader(props: Record<string, unknown>, slots: Record<string, () => unknown> = {}) {
    const wrapper = mount(ObjectHeader, {props: {kind: "剧情线", ...props}, slots: slots as never});
    mounted.push(wrapper);
    return wrapper;
}

describe("ObjectHeader", () => {
    it("放在没有对话框的容器里也能画：种类、header-extra、关闭键、名字与一句话按先后排", () => {
        const wrapper = mountHeader({closable: true}, {
            "header-extra": () => h("button", {type: "button", "data-extra": ""}, "日常"),
            heading: () => h("span", {"data-name": ""}, "钟表铺"),
            subheading: () => h("span", {"data-intent": ""}, "一句话"),
        });
        expect(wrapper.get("[data-dialog-kind]").text()).toBe("剧情线");
        const order = [...wrapper.element.querySelectorAll("[data-dialog-kind], [data-extra], button[aria-label], [data-name], [data-intent]")]
            .map((node) => (node.hasAttribute("data-dialog-kind") ? "kind" : node.hasAttribute("data-extra") ? "extra" : node.hasAttribute("data-name") ? "name" : node.hasAttribute("data-intent") ? "intent" : "close"));
        expect(order).toEqual(["kind", "extra", "close", "name", "intent"]);
    });

    it("heading 与 subheading 不给就不画那一行（不留空行）", () => {
        const wrapper = mountHeader({});
        expect(wrapper.find("[data-dialog-heading]").exists()).toBe(false);
        expect(wrapper.find("[data-dialog-subheading]").exists()).toBe(false);
        expect(wrapper.find("button").exists()).toBe(false);
    });

    it("关闭键按 closeLabel 命名（缺省“关闭”）、点击发 close；closeDisabled 时不发", async () => {
        const named = mountHeader({closable: true, closeLabel: "收起"});
        expect(named.get("button").attributes("aria-label")).toBe("收起");
        await named.get("button").trigger("click");
        expect(named.emitted("close")).toHaveLength(1);

        const fallback = mountHeader({closable: true});
        expect(fallback.get("button").attributes("aria-label")).toBe("关闭");

        const busy = mountHeader({closable: true, closeDisabled: true});
        expect(busy.get("button").attributes("disabled")).toBeDefined();
        await busy.get("button").trigger("click");
        expect(busy.emitted("close")).toBeUndefined();
    });

    it("dragHandle 才把根标为拖动区域；class 与 data-* 透传到根", () => {
        const plain = mountHeader({}, {});
        expect(plain.attributes("data-dialog-drag")).toBeUndefined();
        const draggable = mount(ObjectHeader, {props: {kind: "场景", dragHandle: true}, attrs: {class: "probe", "data-dialog-object-header": ""}});
        mounted.push(draggable);
        expect(draggable.attributes("data-dialog-drag")).toBe("");
        expect(draggable.classes()).toContain("probe");
        expect(draggable.attributes("data-dialog-object-header")).toBe("");
        expect(draggable.element.tagName).toBe("HEADER");
    });
});
