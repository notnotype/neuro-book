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

function show(code: string, given: {extra?: string} = {}) {
    const choices = reactive({extra: "", ...given});
    let split = 0;
    let role = 0;
    const wrapper = mount(ChapterSplitStrip, {props: {code, onDraft: true}, global: {provide: {...provideText(port), [SPLIT_PLACE as symbol]: {choices: () => choices, open: () => void (split += 1), openRole: () => void (role += 1)}}}});
    cleanup.push(() => wrapper.unmount());
    const settings = () => wrapper.find("[data-cheat-split-models]");
    /** 点一次“去设置”，说出到了哪儿；没有这枚按钮时为 null。 */
    const goes = async (): Promise<"models" | "role" | "split" | null> => {
        if (!settings().exists()) return null;
        const beforeSplit = split;
        const beforeRole = role;
        await settings().trigger("click");
        return split > beforeSplit ? "split" : role > beforeRole ? "role" : "models";
    };
    return {wrapper, choices, goes, models: () => wrapper.emitted("models")?.length ?? 0};
}

it.each(["split-model", "model-quota", "model-context-overflow"])("%s：去默认模型页并停在“剧情整理”", async (code) => {
    expect(await show(code).goes()).toBe("role");
});

it.each(["model-auth", "no-credentials", "unconfigured"])("%s：去服务商页", async (code) => {
    const {goes, models} = show(code);
    expect([await goes(), models()]).toEqual(["models", 1]);
});

it("“剧情整理”选的模型用不了：文案指出剧情整理并给改回跟主力的提示", () => {
    const {wrapper} = show("split-model");
    expect(wrapper.text()).toContain("剧情整理");
    expect(wrapper.text()).toContain("跟主力");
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

it("节拍页拆失败时在“回到粗纲修改”旁边给出次按钮“再试一次”，点击发出 retry", async () => {
    const wrapper = mount(ChapterSplitStrip, {props: {code: "model-provider", onDraft: false}, global: {provide: provideText(port)}});
    cleanup.push(() => wrapper.unmount());
    const buttons = wrapper.findAll("button.css-act");
    expect(buttons.map((btn) => btn.text())).toEqual(["回到粗纲修改", "再试一次"]);
    expect(buttons.every((btn) => btn.attributes("data-primary") === undefined)).toBe(true);
    await wrapper.get("[data-cheat-split-retry]").trigger("click");
    expect(wrapper.emitted("retry")).toHaveLength(1);
});
