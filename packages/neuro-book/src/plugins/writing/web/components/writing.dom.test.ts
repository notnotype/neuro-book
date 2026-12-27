/** 写作在窗口里的四块（docs/specs/writing/pipeline.md 的“窗口里的写作”）：会话是真的，运行与远程用 Lab 场景的那份内存样本。 */

import {flushPromises, mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {shallowRef} from "vue";
import type {Component} from "vue";

import type {InlineChapterSource} from "nbook/plugins/inline-ai/shared/contracts";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {CHAPTER, sampleWriting} from "../lab/sample-run";
import type {SampleOptions} from "../lab/sample-run";
import {writingCatalogs} from "../text";
import DraftActions from "./DraftActions.vue";
import DraftArtifact from "./DraftArtifact.vue";
import DraftCapsule from "./DraftCapsule.vue";
import StartDraftDialog from "./StartDraftDialog.vue";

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
    it("采用一次后写“已采用”且不能再点；回到初稿只换画面、不动正文", async () => {
        const {session, handle, log} = scene();
        const wrapper = await show(DraftActions, {session, handle});
        await wrapper.get("[data-writing-restore]").trigger("click");
        expect(session.draft(handle).shown.value?.label).toBe("v0");
        expect(wrapper.find("[data-writing-restore]").exists()).toBe(false);
        expect(log).toEqual([]);
        await wrapper.get("[data-writing-adopt]").trigger("click");
        await flushPromises();
        expect(log).toEqual(["select", "commit", "adopted"]);
        expect(wrapper.get("[data-writing-adopt]").text()).toBe("已采用");
        expect(wrapper.get("[data-writing-adopt]").attributes("disabled")).toBeDefined();
    });

    it("重载后：选定了却没写进正文的一稿仍写“采用”，点一下接着写", async () => {
        const {session, handle, log} = scene({lockedOnly: true});
        const wrapper = await show(DraftActions, {session, handle});
        const adopt = wrapper.get("[data-writing-adopt]");
        expect(adopt.text()).toBe("采用当前稿");
        expect(adopt.attributes("disabled")).toBeUndefined();
        await adopt.trigger("click");
        await flushPromises();
        expect(log).toEqual(["select", "commit", "adopted"]);
        expect(adopt.text()).toBe("已采用");
    });

    it("还在审修时，采用按钮写明是哪一稿、采用后不再审修", async () => {
        const {session, handle} = scene({state: "running", versions: ["v0", "v1"]});
        const wrapper = await show(DraftActions, {session, handle});
        expect(wrapper.get("[data-writing-adopt]").text()).toBe("采用第 1 稿，不再审修");
        await wrapper.get("[data-writing-restore]").trigger("click");
        expect(wrapper.get("[data-writing-adopt]").text()).toBe("采用初稿，不再审修");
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
        expect(log).toEqual(["select", "commit", "adopted"]);
    });
});

describe("稿面上缘的胶囊", () => {
    it("在写时给停下与打开；写好后给看稿与收起，收起后什么都不画", async () => {
        const live = scene({state: "running", versions: ["v0"]});
        const running = await show(DraftCapsule, {session: live.session, address: CHAPTER.address});
        expect(running.get("[data-writing-capsule]").attributes("data-state")).toBe("running");
        expect(running.get("[data-tier]").text()).toBe("审修");
        await running.get("[data-writing-open]").trigger("click");
        expect(live.log).toEqual(["open"]);

        const done = scene({tier: "fast", versions: ["v0"]});
        const ready = await show(DraftCapsule, {session: done.session, address: CHAPTER.address});
        expect(ready.text()).toContain("稿子写好了");
        await ready.get("[data-writing-dismiss]").trigger("click");
        await vi.waitFor(() => expect(ready.find("[data-writing-capsule]").exists()).toBe(false));
    });

    it("还没有稿子时停止写“停下”，有了写“停在这一稿”；要作者过目的写出来", async () => {
        const stopText = async (versions: SampleOptions["versions"]): Promise<string> => (await show(DraftCapsule, {session: scene({state: "running", versions}).session, address: CHAPTER.address})).get("[data-workflow-stop]").text();
        expect(await stopText([])).toBe("停下");
        expect(await stopText(["v0"])).toBe("停在这一稿");
        const review = await show(DraftCapsule, {session: scene({needsReview: true}).session, address: CHAPTER.address});
        expect(review.text()).toContain("写好了，要你过目");
    });

    it("别的章、没有打开文件时不画", async () => {
        const {session} = scene();
        const wrapper = await show(DraftCapsule, {session, address: null});
        expect(wrapper.find("[data-writing-capsule]").exists()).toBe(false);
        await wrapper.setProps({address: "project://manuscripts.binder/013-上船.md"});
        expect(wrapper.find("[data-writing-capsule]").exists()).toBe(false);
    });
});

describe("“写这一章”窗口", () => {
    it("大纲取自还没写的拍，拍晚到也填上；作者动过就不再替他填；空大纲不能开始", async () => {
        const beats = shallowRef<unknown[]>([]);
        const source = {open: () => ({beats})} as unknown as InlineChapterSource;
        const {session, log} = scene({versions: []});
        await show(StartDraftDialog, {session, source});
        session.dialog.value = {target: CHAPTER, name: "第 12 章 渡口"};
        await flushPromises();
        const outline = (): HTMLTextAreaElement => body("[data-writing-start] textarea") as HTMLTextAreaElement;
        const submit = (): HTMLButtonElement => [...document.body.querySelectorAll("button")].find((button) => button.textContent?.trim() === "开始写")!;
        expect(submit().disabled).toBe(true);

        beats.value = [{detail: "船家不肯渡", written: false}, {detail: "已经写过的拍", written: true}, {detail: "他拿出铜符", written: false}];
        await flushPromises();
        expect(outline().value).toBe("船家不肯渡\n他拿出铜符");

        outline().value = "我自己写的大纲";
        outline().dispatchEvent(new Event("input", {bubbles: true}));
        beats.value = [{detail: "后来又加的一拍", written: false}];
        await flushPromises();
        expect(outline().value).toBe("我自己写的大纲");
        submit().click();
        await flushPromises();
        expect(log).toContain("start");
        expect(session.dialog.value).toBeNull();
    });

    it("一章没能开始时窗口已经切到别的章：原因不写到别人那里，换回来才写", async () => {
        const {session} = scene({versions: [], startFails: "no-model"});
        await show(StartDraftDialog, {session, source: null});
        const other = {address: "project://manuscripts.binder/013-上船.md", chapterId: "013", path: "manuscripts.binder/013-上船.md"};
        session.dialog.value = {target: CHAPTER, name: "渡口"};
        await flushPromises();
        const outline = body("[data-writing-start] textarea") as HTMLTextAreaElement;
        outline.value = "船家不肯渡";
        outline.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();
        [...document.body.querySelectorAll("button")].find((button) => button.textContent?.trim() === "开始写")!.click();
        session.dialog.value = {target: other, name: "上船"};
        await flushPromises();
        expect(session.dialog.value.target.address).toBe(other.address);
        expect(body("[data-writing-start]").textContent).not.toContain("还没有能用的模型");
        session.dialog.value = {target: CHAPTER, name: "渡口"};
        await flushPromises();
        expect(body("[data-writing-start]").textContent).toContain("还没有能用的模型");
    });

    it("写到一半去给另一章开窗口，换回来大纲还在；关掉就不留", async () => {
        const {session} = scene({versions: []});
        await show(StartDraftDialog, {session, source: null});
        const outline = (): HTMLTextAreaElement => body("[data-writing-start] textarea") as HTMLTextAreaElement;
        const other = {address: "project://manuscripts.binder/013-上船.md", chapterId: "013", path: "manuscripts.binder/013-上船.md"};
        const enter = async (target: typeof CHAPTER | typeof other | null): Promise<void> => {
            session.dialog.value = target === null ? null : {target, name: target.path};
            await flushPromises();
        };
        await enter(CHAPTER);
        outline().value = "写到一半";
        outline().dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();
        await enter(other);
        expect(outline().value).toBe("");
        await enter(CHAPTER);
        expect(outline().value).toBe("写到一半");
        await enter(null);
        await enter(CHAPTER);
        expect(outline().value).toBe("");
    });
});
