/** LyraDesk（同名 .md）：没答成时写明原因、把作者的话放回输入框，再试一次与去设置各走各的路。 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {FailureReason, OpeningHost} from "../opening";
import {createOpening} from "../opening";
import {bookOpeningCatalogs} from "../text";
import LyraDesk from "./LyraDesk.vue";

const text = testTextPort("zh-CN", {"nbook.book-opening": bookOpeningCatalogs});
const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

/** 空白手稿的题名那一幕；`reason` 改成 null 之后答得成。 */
async function desk(reason: string) {
    const answers: {reason: string | null} = {reason};
    const said: string[] = [];
    const opened: Array<string | null> = [];
    const opening = createOpening({
        remote: {
            available: async () => ({ok: true, value: {problem: null}}),
            compose: async ({say}: {readonly say: string}) => {
                said.push(say);
                return answers.reason === null
                    ? {ok: true, value: {echo: "听见了。", question: null}}
                    : {ok: false, code: "model-failed", detail: {kind: answers.reason, retryable: false, provider: "deepseek"}};
            },
        } as unknown as OpeningHost["remote"],
        text,
        clock: new ManualClock(),
        saved: Promise.resolve(null),
        save: () => undefined,
        openModels: (provider) => opened.push(provider),
        report: () => undefined,
    });
    await opening.refreshModel();
    opening.startBlank();
    const wrapper = mount(LyraDesk, {props: {opening, collapsed: false}, global: {provide: provideText(text)}, attachTo: document.body});
    mounted.push(wrapper);
    const input = wrapper.get<HTMLTextAreaElement>("textarea[data-lyra-input], [data-lyra-input] textarea");
    const speak = async (words: string): Promise<void> => {
        await input.setValue(words);
        await input.trigger("keydown", {key: "Enter"});
        await flushPromises();
    };
    return {answers, said, opened, opening, wrapper, input, speak};
}

describe("没答成", () => {
    it.each([["auth", "密钥无效", "去改密钥"], ["quota", "额度用完", "去改密钥"], ["rate_limit", "太忙", "检查模型设置"], ["network", "连不上", "检查模型设置"], ["shapeless", "没接上话", "检查模型设置"]] as const)("%s：写明原因，给去设置的入口，停在那一家", async (reason, words, action) => {
        const {wrapper, opened, speak} = await desk(reason);
        await speak("主角能不能是个老人？");
        const shown: FailureReason = reason === "shapeless" ? "other" : reason;
        expect(wrapper.get("[data-lyra-failed]").attributes("data-lyra-failed")).toBe(shown);
        expect(wrapper.get("[data-lyra-failed]").text()).toContain(words);
        expect(wrapper.get("[data-lyra-fix]").text()).toBe(action);
        await wrapper.get("[data-lyra-fix]").trigger("click");
        expect(opened).toEqual(["deepseek"]);
    });

    it("说的话回到输入框；再试一次原样再说，答成后输入框空了", async () => {
        const {answers, said, opening, wrapper, input, speak} = await desk("auth");
        await speak("主角能不能是个老人？");
        expect(input.element.value).toBe("主角能不能是个老人？");
        expect(opening.draft.fields.hero).toEqual({text: "", by: "ai", offer: null});
        answers.reason = null;
        await wrapper.get("[data-lyra-retry]").trigger("click");
        await flushPromises();
        expect(said).toEqual(["主角能不能是个老人？", "主角能不能是个老人？"]);
        expect(input.element.value).toBe("");
        expect(wrapper.get("[data-lyra-echo]").text()).toBe("听见了。");
        expect(wrapper.find("[data-lyra-failed]").exists()).toBe(false);
    });

    it("改过再说是新的一句；再试一次时输入框里另写的一句留着", async () => {
        const {said, input, speak, wrapper} = await desk("network");
        await speak("第一句");
        await speak("改过的一句");
        expect(said).toEqual(["第一句", "改过的一句"]);
        await input.setValue("另写的一句");
        await wrapper.get("[data-lyra-retry]").trigger("click");
        await flushPromises();
        expect(said.at(-1)).toBe("改过的一句");
        expect(input.element.value).toBe("另写的一句");
    });

    it("收起成一行时也说得出原因", async () => {
        const {wrapper, speak} = await desk("auth");
        await speak("一句话");
        await wrapper.setProps({collapsed: true});
        expect(wrapper.get("[data-lyra-folded]").text()).toContain("密钥无效");
    });
});
