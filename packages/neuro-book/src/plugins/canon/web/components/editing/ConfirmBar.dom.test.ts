/**
 * ConfirmBar（同名 .md，docs/specs/canon/author-ui.md 输出 16、29、30、51）：按字段的种类给输入控件、挂上时焦点进去；意图写成落点、
 * 只有一项时不显示；选着剧情里变了时有“发生了什么”；有别的变化才写一条提示；保存什么时候可用；回车、Ctrl+回车、Escape 与取消；“再查一次”。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {canonCatalogs} from "../../text";
import ConfirmBar from "./ConfirmBar.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const base = {label: "存款", kind: "number" as const, unit: "元", value: "900", intents: ["creative", "story"] as const, intent: "creative" as const};
function bar(props: Record<string, unknown> = {}) {
    const wrapper = mount(ConfirmBar, {props: {...base, ...props}, global: {provide: provideText(port)}, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}
const button = (wrapper: ReturnType<typeof mount>, label: string) => wrapper.findAll("button").find((item) => item.text() === label)!;

describe("ConfirmBar", () => {
    it("数用数字输入、带单位，挂上时焦点进去；改值发 update:value；页顶的确认条写回哪里、没有别的变化时不列变化，编辑卡里都不写；预览回来以后保存可用", async () => {
        const wrapper = bar({preview: {route: "改最初的值", impact: []}});
        await wrapper.vm.$nextTick();
        expect(document.activeElement).toBe(wrapper.get("input").element);
        expect(wrapper.text()).toContain("元");
        await wrapper.get("input").setValue("800");
        expect(wrapper.emitted("update:value")?.at(-1)).toEqual(["800"]);
        expect(wrapper.find("[data-edit-impact]").exists()).toBe(false);
        expect(wrapper.get("[data-confirm-preview]").text()).toBe("改最初的值");
        expect(wrapper.attributes("data-previewed")).toBe("");
        const card = bar({variant: "inline", preview: {route: "改最初的值", impact: []}});
        expect(card.text()).not.toContain("改最初的值");
        expect(card.find("[data-edit-impact]").exists()).toBe(false);
        expect(button(card, "保存").attributes("aria-label")).toBe("保存");
        expect(button(wrapper, "保存").attributes("disabled")).toBeUndefined();
        await button(wrapper, "保存").trigger("click");
        expect(wrapper.emitted("save")).toHaveLength(1);
    });

    it("没有预览、预览中、保存中、锁住、填的值没变（pristine）时保存不可用；原因不锁保存", () => {
        expect(button(bar(), "保存").attributes("disabled")).toBeDefined();
        expect(button(bar({preview: {route: "改最初的值", impact: []}, pristine: true}), "保存").attributes("disabled")).toBeDefined();
        expect(button(bar({variant: "inline", preview: {route: "改最初的值", impact: []}, pristine: true}), "保存").attributes("disabled")).toBeDefined();
        expect(button(bar({preview: {route: "改最初的值", impact: []}, previewing: true}), "保存").attributes("disabled")).toBeDefined();
        expect(button(bar({preview: {route: "改最初的值", impact: []}, locked: true, error: "这个数是几笔累出来的"}), "保存").attributes("disabled")).toBeDefined();
        const conflict = bar({preview: {route: "改最初的值", impact: []}, error: "这个值刚刚变了"});
        expect(conflict.get("[role='alert']").text()).toBe("这个值刚刚变了");
        expect(button(conflict, "保存").attributes("disabled")).toBeUndefined();
    });

    it("意图只有一项时不显示；文字用多行输入；Escape 与取消发 cancel；结局不明时有“再查一次”", async () => {
        const wrapper = bar({kind: "text", value: "黑发", intents: ["creative"], error: "不确定这次改动有没有写进去", recheck: true});
        expect(wrapper.find("textarea").exists()).toBe(true);
        expect(wrapper.find("[data-edit-intent]").exists()).toBe(false);
        await wrapper.get("[data-confirm-bar]").trigger("keydown", {key: "Escape"});
        await button(wrapper, "取消").trigger("click");
        expect(wrapper.emitted("cancel")).toHaveLength(2);
        await button(wrapper, "再查一次").trigger("click");
        expect(wrapper.emitted("recheck")).toHaveLength(1);
    });

    it("意图写成宿主给的落点，选另一项发 update:intent；没给时是“改设定”“剧情里变了”", async () => {
        const wrapper = bar({variant: "inline", intentLabels: {creative: "从最初起", story: "从第 3 章起"}});
        const segments = wrapper.get("[data-edit-intent]").findAll("button");
        expect(segments.map((item) => item.text())).toEqual(["从最初起", "从第 3 章起"]);
        await segments[1]!.trigger("click");
        expect(wrapper.emitted("update:intent")).toEqual([["story"]]);
        expect(bar().get("[data-edit-intent]").findAll("button").map((item) => item.text())).toEqual(["改设定", "剧情里变了"]);
    });

    it("选着剧情里变了时多一行“发生了什么”，占位写不填时的那一句，打字发 update:note；编辑卡里这一行一直占位、改设定时藏起来（两种意图一样高）；页顶的确认条与宿主不给（null）时没有这一行", async () => {
        const story = bar({variant: "inline", intent: "story", note: "", noteFallback: "存款变成 800 元"});
        const note = story.get("[data-edit-note] input");
        expect(note.attributes("placeholder")).toBe("发生了什么（选填，不填就写“存款变成 800 元”）");
        await note.setValue("交了学费");
        expect(story.emitted("update:note")).toEqual([["交了学费"]]);
        // 编辑卡：改设定时这一行还在（占位），只是藏起来、不进 Tab 顺序；换回剧情里变了时露出来，不另插一行。
        const creative = bar({variant: "inline", intent: "creative", note: ""});
        const slot = creative.get("[data-edit-note-slot]");
        expect(creative.find("[data-edit-note]").exists()).toBe(false);
        expect(slot.classes()).toContain("confirm-bar__note--hidden");
        expect((slot.element as HTMLElement).inert).toBe(true);
        await creative.setProps({intent: "story"});
        expect(creative.get("[data-edit-note-slot]").element).toBe(slot.element);
        expect(slot.classes()).not.toContain("confirm-bar__note--hidden");
        expect((slot.element as HTMLElement).inert).toBe(false);
        expect(slot.attributes("data-edit-note")).toBe("");
        // 只能改设定（看着最初）时没有这一行；页顶的确认条照旧按需出现；宿主不给时也没有。
        expect(bar({variant: "inline", intents: ["creative"], intent: "creative", note: ""}).find("[data-edit-note-slot]").exists()).toBe(false);
        expect(bar({intent: "creative", note: ""}).find("[data-edit-note-slot]").exists()).toBe(false);
        expect(bar({variant: "inline", intent: "story"}).find("[data-edit-note-slot]").exists()).toBe(false);
    });

    it("编辑卡里用指针点意图的一项以后，焦点回到值的输入框；键盘触发的（detail 为 0）不动焦点", async () => {
        const card = bar({variant: "inline", intentLabels: {creative: "从最初起", story: "从第 3 章起"}});
        const segments = card.get("[data-edit-intent]").findAll("button");
        (segments[1]!.element as HTMLElement).focus();
        await segments[1]!.trigger("click", {detail: 1});
        await card.vm.$nextTick();
        expect(document.activeElement).toBe(card.get("input").element);
        (segments[0]!.element as HTMLElement).focus();
        await segments[0]!.trigger("click", {detail: 0});
        await card.vm.$nextTick();
        expect(document.activeElement).toBe(segments[0]!.element);
    });

    it("有别的变化才写一条提示，多于一条收成“还有 N 项”、整句在悬停提示里；有原因时只写原因；“再查一次”在按钮那一行", async () => {
        const impact = ["少了 1 条待处理", "魔力跟着变成 3,000", "等级跟着变成 4"];
        const more = bar({variant: "inline", preview: {route: "改第 2 章那一笔", impact}});
        expect(more.find("[data-confirm-bar]").exists()).toBe(false);
        expect(more.get("[data-edit-impact]").text()).toBe("少了 1 条待处理，还有 2 项");
        expect(more.get("[data-edit-impact]").attributes("title")).toBe(impact.join("\n"));
        expect(more.text()).not.toContain("改第 2 章那一笔");

        const conflict = bar({variant: "inline", preview: {route: "改最初的值", impact}, error: "这个值刚刚变了"});
        expect(conflict.find("[data-edit-impact]").exists()).toBe(false);
        expect(conflict.get("[role='alert']").text()).toBe("这个值刚刚变了");
        expect(button(conflict, "保存").attributes("disabled")).toBeUndefined();

        const unknown = bar({variant: "inline", error: "不确定这次改动有没有写进去", recheck: true});
        expect(unknown.get("[role='alert']").text()).toBe("不确定这次改动有没有写进去");
        await button(unknown, "再查一次").trigger("click");
        expect(unknown.emitted("recheck")).toHaveLength(1);
    });

    it("就地改的单行输入：回车就是保存，预览还在等时也发出（宿主等预览回来再定存不存，输出 51）；保存在途、锁着时不发；多行的文字回车不保存、Ctrl+回车保存", async () => {
        const single = bar({variant: "inline", rows: 1, kind: "text", value: "十七", preview: {route: "改最初的值", impact: []}});
        expect(single.find("textarea").exists()).toBe(false);
        await single.get("input").trigger("keydown", {key: "Enter"});
        expect(single.emitted("save")).toHaveLength(1);
        await single.setProps({previewing: true, preview: null});
        await single.get("input").trigger("keydown", {key: "Enter"});
        expect(single.emitted("save")).toHaveLength(2);
        await single.setProps({saving: true});
        await single.get("input").trigger("keydown", {key: "Enter"});
        await single.setProps({saving: false, locked: true});
        await single.get("input").trigger("keydown", {key: "Enter"});
        await single.setProps({locked: false, previewing: false, preview: {route: "改最初的值", impact: []}, pristine: true});
        await single.get("input").trigger("keydown", {key: "Enter"});
        expect(single.emitted("save")).toHaveLength(2);

        const passage = bar({variant: "inline", kind: "text", value: "嘴硬心软", preview: {route: "改最初的值", impact: []}});
        await passage.get("textarea").trigger("keydown", {key: "Enter"});
        expect(passage.emitted("save")).toBeUndefined();
        // 成段的文字：Ctrl（或 ⌘）加回车保存。
        await passage.get("textarea").trigger("keydown", {key: "Enter", ctrlKey: true});
        await passage.get("textarea").trigger("keydown", {key: "Enter", metaKey: true});
        expect(passage.emitted("save")).toHaveLength(2);
        await passage.setProps({pristine: true});
        await passage.get("textarea").trigger("keydown", {key: "Enter", ctrlKey: true});
        expect(passage.emitted("save")).toHaveLength(2);
    });

    it("抽屉排法：意图、“发生了什么”，下面是预览槽；“发生了什么”的位置一直留着，切换意图时只换看不看得见；槽里写写到哪里、旧值与新值、别的变化，在途与有原因时换成那一句", async () => {
        const wrapper = bar({variant: "drawer", note: "", noteFallback: "存款变成 800 元", preview: {route: "改最初的值", impact: []}});
        const well = () => wrapper.get("[data-confirm-well]");
        expect(well().find("[data-edit-intent]").exists()).toBe(true);
        // 选着改设定：位置留着、藏起来、不进 Tab 顺序。
        expect(well().find("[data-edit-note-slot]").exists()).toBe(true);
        expect(well().find("[data-edit-note]").exists()).toBe(false);
        expect(well().get("[data-edit-note-slot]").attributes("inert")).toBeDefined();
        await wrapper.setProps({intent: "story"});
        expect(well().find("[data-edit-note]").exists()).toBe(true);
        expect(wrapper.get("[data-edit-route]").text()).toBe("改最初的值");
        expect(wrapper.get("[data-confirm-preview]").text()).toContain("别的都不变");
        await wrapper.setProps({change: {before: "900 元", after: "800 元", delta: "−100"}});
        expect(wrapper.get("[data-edit-change]").findAll("del, ins").map((part) => part.text())).toEqual(["900 元", "800 元"]);
        expect(wrapper.get("[data-edit-change]").text()).toContain("−100");
        expect(wrapper.find("[data-edit-impact]").exists()).toBe(false);
        await wrapper.setProps({preview: {route: "改最初的值", impact: ["多了一条待处理", "存款上限跟着变"]}});
        expect(wrapper.get("[data-edit-impact]").text()).toContain("多了一条待处理");
        await wrapper.setProps({previewing: true});
        expect(wrapper.get("[data-confirm-preview]").text()).toBe("正在预览…");
        await wrapper.setProps({error: "这个值刚刚变了"});
        expect(wrapper.get("[data-confirm-preview] [role='alert']").text()).toContain("这个值刚刚变了");
        // 抽屉里没有页顶确认条的标题（标题在抽屉头上），取消、保存在槽外。
        expect(wrapper.find("h3").exists()).toBe(false);
        expect(wrapper.attributes("data-confirm-drawer")).toBe("");
        await button(wrapper, "取消").trigger("click");
        expect(wrapper.emitted("cancel")).toHaveLength(1);
    });
});
