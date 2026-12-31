/** 运行图里的候选稿与动作（docs/specs/writing/pipeline.md 的“窗口里的写作”）：会话是真的，运行与远程用 Lab 场景的那份内存样本。 */

import {flushPromises, mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import type {Component} from "vue";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {sampleWriting} from "../lab/sample-run";
import type {SampleOptions} from "../lab/sample-run";
import {writingCatalogs} from "../text";
import DraftActions from "./DraftActions.vue";
import DraftArtifact from "./DraftArtifact.vue";

const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

function scene(options: Partial<SampleOptions> = {}) {
    const log: string[] = [];
    return {log, ...sampleWriting({tier: "quality", state: "completed", versions: ["v0", "v1", "v2"], record: (name) => log.push(name), ...options})};
}
async function show(component: Component, props: Record<string, unknown>): Promise<VueWrapper> {
    const wrapper = mount(component, {props, attachTo: document.body, global: {provide: provideText(testTextPort("zh-CN", {"nbook.writing": writingCatalogs}))}});
    mounted.push(wrapper);
    await flushPromises();
    return wrapper;
}
const body = (selector: string): HTMLElement => {
    const found = document.body.querySelector<HTMLElement>(selector);
    if (found === null) throw new Error(`没有 ${selector}`);
    return found;
};

describe("候选稿", () => {
    it("缺省看最后一稿和它上一稿的对照：删掉的划掉、补上的标出、留住的原句带小印；换到初稿整篇照写", async () => {
        const {session, handle} = scene();
        const wrapper = await show(DraftArtifact, {session, handle});
        expect(wrapper.get("[data-writing-draft]").attributes("data-version")).toBe("v2");
        expect(wrapper.findAll("del").map((item) => item.text())).toContain("，过不去");
        expect(wrapper.findAll("ins").map((item) => item.text()).join("")).toContain("没有移开眼睛");
        expect(wrapper.findAll(".draft__seal").length).toBeGreaterThan(0);

        session.draft(handle).show(handle.summary.value!.snapshots[0]!.snapshotId);
        await flushPromises();
        expect(wrapper.get("[data-writing-draft]").attributes("data-version")).toBe("v0");
        expect(wrapper.findAll("del, ins")).toHaveLength(0);
        expect(wrapper.findAll("p").some((item) => item.text().includes("难以言喻的不安"))).toBe(true);
    });

    it("没审完的一稿写明要作者过目，它前面的稿子不写", async () => {
        const {session, handle} = scene({needsReview: true});
        const wrapper = await show(DraftArtifact, {session, handle});
        expect(wrapper.get(".draft__facts").text()).toContain("要你过目");
        session.draft(handle).show(handle.summary.value!.snapshots[0]!.snapshotId);
        await flushPromises();
        expect(wrapper.get(".draft__facts").text()).not.toContain("要你过目");
    });

    it("还没有任何一稿时跟着模型出字", async () => {
        const {session, handle} = scene({tier: "fast", state: "running", versions: [], live: "雨是在戌时落下来的。\n\n沈砚赶到"});
        const wrapper = await show(DraftArtifact, {session, handle});
        expect(wrapper.get("[data-writing-live]").findAll("p").map((item) => item.text())).toEqual(["雨是在戌时落下来的。", "沈砚赶到"]);
    });
});

describe("动作", () => {
    it("收下一次后写“已收下”且不能再点；回到初稿只换画面、不动正文", async () => {
        const {session, handle, log} = scene();
        const wrapper = await show(DraftActions, {session, handle});
        await wrapper.get("[data-writing-restore]").trigger("click");
        expect(session.draft(handle).shown.value?.label).toBe("v0");
        expect(wrapper.find("[data-writing-restore]").exists()).toBe(false);
        expect(log).toEqual([]);
        await wrapper.get("[data-writing-adopt]").trigger("click");
        await flushPromises();
        expect(log).toEqual(["commit", "adopted"]);
        expect(wrapper.get("[data-writing-adopt]").text()).toBe("已收下");
        expect(wrapper.get("[data-writing-adopt]").attributes("disabled")).toBeDefined();
    });

    it("重载后：选定了却没写进正文的一稿仍写“收下”，点一下接着写", async () => {
        const {session, handle, log} = scene({lockedOnly: true});
        const wrapper = await show(DraftActions, {session, handle});
        const adopt = wrapper.get("[data-writing-adopt]");
        expect(adopt.text()).toBe("收下这一稿");
        expect(adopt.attributes("disabled")).toBeUndefined();
        await adopt.trigger("click");
        await flushPromises();
        expect(log).toEqual(["commit", "adopted"]);
        expect(adopt.text()).toBe("已收下");
    });

    it("还在审修时，收下的按钮写明是哪一稿、收下后不再审修", async () => {
        const {session, handle} = scene({state: "running", versions: ["v0", "v1"]});
        const wrapper = await show(DraftActions, {session, handle});
        expect(wrapper.get("[data-writing-adopt]").text()).toBe("收下第 1 稿，不再审修");
        await wrapper.get("[data-writing-restore]").trigger("click");
        expect(wrapper.get("[data-writing-adopt]").text()).toBe("收下初稿，不再审修");
    });

    it("正文在写稿期间改过：先问；点了确认才写", async () => {
        const {session, handle, log} = scene({changed: true});
        const wrapper = await show(DraftActions, {session, handle});
        await wrapper.get("[data-writing-adopt]").trigger("click");
        await flushPromises();
        const dialog = body('[role="alertdialog"]');
        expect(dialog.textContent).toContain("版本历史");
        expect(log).toEqual([]);
        [...dialog.querySelectorAll("button")].find((button) => button.textContent?.includes("换成这一稿"))!.click();
        await flushPromises();
        expect(log).toEqual(["commit", "adopted"]);
    });
});
