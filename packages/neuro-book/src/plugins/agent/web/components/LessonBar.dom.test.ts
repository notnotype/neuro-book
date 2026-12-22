/**
 * “学一遍”的那一条（同名 .md，conversation.md 输出 80）：步数与圆点、读屏的名字与换步播报、跳过与关掉、最后一步的开场白。
 * 步骤怎么走在 lesson.test.ts 里测。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {AGENT_TEXT_NAMESPACE} from "../../shared/text";
import {agentCatalogs} from "../text";
import LessonBar from "./LessonBar.vue";
import type {LessonState} from "../lesson";

const chinese = {provide: provideText(testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs}))};
const english = {provide: provideText(testTextPort("en-US", {[AGENT_TEXT_NAMESPACE]: agentCatalogs}))};

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

function show(state: Exclude<LessonState, {kind: "off"}>, global = chinese) {
    const wrapper = mount(LessonBar, {props: {state}, global, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}

describe("学一遍的那一条", () => {
    it("第 2 步：几步几个圆点、走到的亮；区域的名字写第几步，这一句是 status；“跳过”发 skip", async () => {
        const wrapper = show({kind: "on", step: "approve", index: 2, total: 3});
        const pips = wrapper.findAll(".lesson-bar__pips i");
        expect(pips.map((pip) => pip.classes().includes("is-on"))).toEqual([true, true, false]);
        expect(wrapper.get("[data-lesson-step]").attributes("aria-label")).toBe("学一遍，第 2 步，共 3 步");
        expect(wrapper.get("[role='status']").text()).toBe("你点“批准”，稿子才会动");
        expect(wrapper.find("[data-lesson-starter]").exists()).toBe(false);
        await wrapper.get("[data-lesson-skip]").trigger("click");
        expect(wrapper.emitted("skip")).toHaveLength(1);
    });

    it("最后一步：没有“跳过”，有“关掉”；三句开场白点了带这句话", async () => {
        const wrapper = show({kind: "on", step: "next", index: 3, total: 3}, english);
        expect(wrapper.find("[data-lesson-skip]").exists()).toBe(false);
        expect(wrapper.findAll("[data-lesson-starter]").map((button) => button.text())).toEqual(["Look for anything that doesn't line up", "Help me think through the next chapter", "List everyone who appears"]);
        await wrapper.get("[data-lesson-starter='cast']").trigger("click");
        expect(wrapper.emitted("starter")).toEqual([["List everyone who appears"]]);
        await wrapper.get("[data-lesson-close]").trigger("click");
        expect(wrapper.emitted("close")).toHaveLength(1);
    });

    it("跳过之后：一行“在帮助里”，关掉发 close", async () => {
        const wrapper = show({kind: "skipped"});
        expect(wrapper.get("[data-lesson-skipped]").text()).toContain("想再学一遍，在“帮助”里");
        await wrapper.get("[data-lesson-close]").trigger("click");
        expect(wrapper.emitted("close")).toHaveLength(1);
    });
});
