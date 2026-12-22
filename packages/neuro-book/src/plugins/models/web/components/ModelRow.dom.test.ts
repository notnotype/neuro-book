/**
 * ModelRow（同名 .md）缺上下文窗口的行：“缺上下文窗口”是按钮，点了发 `edit`（settings-pages.md 输出 22）；可访问名称带模型名；
 * 只读时停用；有窗口的行没有这个按钮。
 */

import type {ModelRow as ModelRowData} from "@notnotype/nb-models/contract";
import {mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {MODELS_TEXT_NAMESPACE} from "../../shared/text";
import {modelsCatalogs} from "../text";
import ModelRow from "./ModelRow.vue";

const global = {provide: provideText(testTextPort("zh-CN", {[MODELS_TEXT_NAMESPACE]: modelsCatalogs}))};
const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const row = (patch: Partial<ModelRowData> = {}): ModelRowData => ({id: "qwen3:8b", name: "qwen3:8b", group: null, enabled: false, origin: "source", kind: "unknown", contextWindow: null, maxOutput: null, vision: false, reasoning: false, efforts: [], thinking: {kind: "none"}, compaction: null, price: null, headers: {}, status: "incomplete", usable: false, unlisted: false, overridden: [], source: null, ...patch}) as ModelRowData;

function render(model: ModelRowData, disabled = false) {
    const wrapper = mount(ModelRow, {global, props: {model, disabled}, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}

describe("缺上下文窗口", () => {
    it("是按钮：可访问名称带模型名，点了发 edit；开关仍停用", async () => {
        const wrapper = render(row());
        const button = wrapper.get("[data-model-fill-window]");
        expect(button.element.tagName).toBe("BUTTON");
        expect(button.text()).toBe("缺上下文窗口");
        expect(button.attributes("aria-label")).toBe("缺上下文窗口：qwen3:8b");
        await button.trigger("click");
        expect(wrapper.emitted("edit")).toHaveLength(1);
        expect(wrapper.get("input[type='checkbox']").attributes("disabled")).toBeDefined();
    });

    it("只读时按钮停用、点不出 edit；有窗口的行没有这个按钮", async () => {
        const readonly = render(row(), true);
        expect(readonly.get("[data-model-fill-window]").attributes("disabled")).toBeDefined();
        await readonly.get("[data-model-fill-window]").trigger("click");
        expect(readonly.emitted("edit")).toBeUndefined();
        const complete = render(row({contextWindow: 8192, status: "ok", usable: true}));
        expect(complete.find("[data-model-fill-window]").exists()).toBe(false);
    });
});
