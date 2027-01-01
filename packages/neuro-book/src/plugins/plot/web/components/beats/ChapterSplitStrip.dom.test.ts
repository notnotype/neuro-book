/** “去设置”到哪儿、额外要求什么时候提（docs/specs/plot/split.md 的“失败与恢复”）。别的说法与按钮在 `web/beats/chapter-split.dom.test.ts`。 */

import {mount} from "@vue/test-utils";
import {afterEach, expect, it} from "vitest";
import {nextTick, reactive} from "vue";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {SPLIT_PLACE} from "../../beats/split-place";
import {plotCatalogs} from "../../text";
import ChapterSplitStrip from "./ChapterSplitStrip.vue";

const port = testTextPort("zh-CN", {"nbook.plot": plotCatalogs});
const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
});

function show(code: string, given: {model?: string; extra?: string} = {}) {
    const choices = reactive({model: "", extra: "", ...given});
    let split = 0;
    const wrapper = mount(ChapterSplitStrip, {props: {code, onDraft: true}, global: {provide: {...provideText(port), [SPLIT_PLACE as symbol]: {choices: () => choices, open: () => void (split += 1)}}}});
    cleanup.push(() => wrapper.unmount());
    const settings = () => wrapper.find("[data-cheat-split-models]");
    /** 点一次“去设置”，说出到了哪儿；没有这枚按钮时为 null。 */
    const goes = async (): Promise<"models" | "split" | null> => {
        if (!settings().exists()) return null;
        const before = split;
        await settings().trigger("click");
        return split > before ? "split" : "models";
    };
    return {wrapper, choices, goes, models: () => wrapper.emitted("models")?.length ?? 0};
}

it.each(["model-quota", "model-auth", "no-credentials", "model-context-overflow"])("%s：没单独选模型去服务商页，单独选了去“拆节拍”那一处", async (code) => {
    const {goes, choices, models} = show(code);
    expect([await goes(), models()]).toEqual(["models", 1]);
    choices.model = "deepseek/chat";
    await nextTick();
    expect([await goes(), models()]).toEqual(["split", 1]);
});

it("单独选的用不了：总是去“拆节拍”那一处；没接模型的照旧去服务商页", async () => {
    expect(await show("split-model", {model: "role:fast"}).goes()).toBe("split");
    expect(await show("unconfigured").goes()).toBe("models");
});

it("认不出来时写了额外要求才说可能是它引起的，并能点过去改；只有空白的不算，别的失败不提", async () => {
    const {wrapper, choices, goes} = show("split-unreadable");
    expect(wrapper.text()).not.toContain("额外要求");
    expect(await goes()).toBeNull();
    choices.extra = " \n ";
    await nextTick();
    expect(wrapper.text()).not.toContain("额外要求");
    choices.extra = "用散文回答";
    await nextTick();
    expect(wrapper.text()).toContain("可能是额外要求");
    expect(await goes()).toBe("split");
    expect(show("model-network", {extra: "用散文回答"}).wrapper.text()).not.toContain("额外要求");
});
