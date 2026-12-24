/** 扮演的界面零件（docs/specs/roleplay/trial.md 输出 1、6、7、10、14）：外来文字只当文字画，以及发出、改写、收拢时交出去的内容。 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, nextTick} from "vue";
import type {Component} from "vue";

import {roleplayCatalogs} from "nbook/plugins/roleplay/web/text";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {CANDIDATES, GAME, PICKS, PREVIEW, REPLY, SAID} from "../lab/samples";
import HarvestDialog from "./HarvestDialog.vue";
import ImportDialog from "./ImportDialog.vue";
import RoleplayStage from "./RoleplayStage.vue";
import StageComposer from "./StageComposer.vue";
import StageTurn from "./StageTurn.vue";

const opened: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of opened.splice(0)) wrapper.unmount();
});

function show(component: Component, props: Record<string, unknown>) {
    const wrapper = mount(defineComponent({setup() {
        const engine = createHostTextEngine({locale: "zh-CN"});
        engine.register("nbook.roleplay", roleplayCatalogs.catalogs, roleplayCatalogs.source);
        provideHostText(engine.port);
        return () => h(component, props);
    }}), {attachTo: document.body});
    opened.push(wrapper);
    return wrapper.findComponent(component);
}
const HOSTILE = "<img src=x onerror=alert(1)><script>alert(2)</script> [链接](https://evil.example)";

describe("外来文字只当文字画", () => {
    it("舞台上的一段：标记与链接原样显示，不生成元素", () => {
        const turn = show(StageTurn, {node: {...REPLY, text: HOSTILE}, speaker: HOSTILE});
        expect(turn.text()).toContain(HOSTILE);
        expect(turn.element.querySelectorAll("img, script, a")).toHaveLength(0);
    });

    it("导入预览：卡名、去掉的原文、条目名都不生成元素", async () => {
        show(ImportDialog, {state: {step: "review", busy: false, error: "", preview: {...PREVIEW, name: HOSTILE, creator: HOSTILE, entryNames: [HOSTILE], report: {...PREVIEW.report, sample: {removed: HOSTILE, kept: HOSTILE}, unknownFields: [HOSTILE]}}}});
        await nextTick();
        const dialog = document.querySelector("[role=dialog]")!;
        expect(dialog.textContent).toContain(HOSTILE);
        expect(dialog.querySelectorAll("img, script, a")).toHaveLength(0);
    });
});

describe("执笔台", () => {
    it("回车发出；Shift 加回车、输入法组字、空白与主持在写时都不发", async () => {
        const composer = show(StageComposer, {modelValue: "我推门。", as: "user", player: "林砚"});
        const box = composer.find("textarea");
        await box.trigger("keydown", {key: "Enter", shiftKey: true});
        await box.trigger("keydown", {key: "Enter", isComposing: true});
        expect(composer.emitted("send")).toBeUndefined();
        await box.trigger("keydown", {key: "Enter"});
        expect(composer.emitted("send")).toHaveLength(1);
        for (const props of [{modelValue: "  "}, {modelValue: "我推门。", running: true}, {modelValue: "我推门。", problem: "还没有选模型"}]) {
            const other = show(StageComposer, {as: "user", player: "林砚", ...props});
            await other.find("textarea").trigger("keydown", {key: "Enter"});
            expect(other.emitted("send")).toBeUndefined();
        }
    });
});

describe("改写一段", () => {
    it("Esc 不保存；没改过不发；改了交出新的文字", async () => {
        const turn = show(StageTurn, {node: SAID, speaker: "林砚"});
        const edit = async (value: string | null, key: Record<string, unknown>): Promise<void> => {
            await turn.find("[data-rp-edit]").trigger("click");
            const box = turn.find("textarea");
            if (value !== null) await box.setValue(value);
            await box.trigger("keydown", key);
        };
        await edit("改了", {key: "Escape"});
        await edit(null, {key: "Enter", ctrlKey: true});
        expect(turn.emitted("rewrite")).toBeUndefined();
        await edit("我坐下。", {key: "Enter", ctrlKey: true});
        expect(turn.emitted("rewrite")).toEqual([["我坐下。"]]);
        expect(turn.find("textarea").exists()).toBe(false);
    });
});

describe("换版本", () => {
    const stage = (props: Record<string, unknown> = {}) => show(RoleplayStage, {game: GAME, nodes: GAME.nodes, compose: "", as: "user", ...props});

    it("← → 翻末尾那一段；写着字、按着组合键、主持在写时不翻", async () => {
        const free = stage();
        await free.find("[data-rp-node]").trigger("keydown", {key: "ArrowLeft"});
        await free.find("[data-rp-composer] textarea").trigger("keydown", {key: "ArrowRight"});
        await free.find("[data-rp-node]").trigger("keydown", {key: "ArrowRight", ctrlKey: true});
        expect(free.emitted("turn")).toEqual([[REPLY.previous], [REPLY.next]]);
        const typing = stage({compose: "我推门。"});
        await typing.find("[data-rp-composer] textarea").trigger("keydown", {key: "ArrowLeft"});
        const writing = stage({game: {...GAME, run: {kind: "retry", text: "", folding: false}}});
        await writing.find("[data-rp-node]").trigger("keydown", {key: "ArrowLeft"});
        expect([typing.emitted("turn"), writing.emitted("turn")]).toEqual([undefined, undefined]);
    });

    it("带一句要求重来：交出要求，空着不能交", async () => {
        const turn = show(StageTurn, {node: REPLY, speaker: "沈砚", here: true});
        await turn.find("[data-rp-retry]").trigger("click");
        await turn.find("[data-rp-retry-with]").trigger("click");
        await vi.waitFor(() => expect(document.querySelector("[data-rp-hint]")).not.toBeNull());
        const box = document.querySelector<HTMLInputElement>("input[data-rp-hint], [data-rp-hint] input")!;
        expect(document.querySelector<HTMLButtonElement>("[data-rp-retry-hinted]")!.disabled).toBe(true);
        box.value = "他更冷淡一点";
        box.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        document.querySelector<HTMLElement>("[data-rp-retry-hinted]")!.click();
        await nextTick();
        expect(turn.emitted("retry")).toEqual([[""], ["他更冷淡一点"]]);
    });
});

describe("收拢入书", () => {
    const press = async (selector: string): Promise<void> => {
        document.querySelector<HTMLElement>(selector)!.click();
        await nextTick();
    };
    const confirm = async (title: string): Promise<void> => {
        [...document.querySelectorAll<HTMLElement>("[role=dialog] button")].find((button) => button.textContent?.trim() === title)!.click();
        await nextTick();
    };

    it("确认时交出改过的正文与勾着的设定；去掉勾的不写", async () => {
        const dialog = show(HarvestDialog, {picks: PICKS, name: "沈砚", target: "星瑕", kinds: ["人物", "地点"], candidates: CANDIDATES});
        await nextTick();
        const draft = document.querySelector<HTMLTextAreaElement>("textarea[data-rp-draft], [data-rp-draft] textarea")!;
        expect(draft.value).not.toContain("让灯在这一段里灭一次");
        draft.value = "改过的正文";
        draft.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        // 改过正文以后再动来源，不盖掉改动。
        await press("[data-rp-source='n-1'] input");
        await press("[data-rp-candidate='沈砚'] input");
        expect(document.querySelector("[data-rp-will-write]")!.textContent).toBe("将新建 1 章、1 条设定");
        await confirm("写进《星瑕》");
        const [plan] = dialog.emitted("confirm")![0] as [{chapter: {title: string; text: string}; entries: Array<{name: string}>}];
        expect(plan.chapter).toEqual({title: "沈砚 · 选段", text: "改过的正文"});
        expect(plan.entries.map((entry) => entry.name)).toEqual(["雾港灯塔"]);
    });

    it("没动过直接关；有候选或改过时先问，放弃了才关", async () => {
        const untouched = show(HarvestDialog, {picks: PICKS, name: "沈砚", target: "星瑕"});
        await nextTick();
        await confirm("取消");
        expect(untouched.emitted("close")).toHaveLength(1);
        opened.pop()!.unmount();

        const dialog = show(HarvestDialog, {picks: PICKS, name: "沈砚", target: "星瑕", candidates: CANDIDATES});
        await nextTick();
        await confirm("取消");
        expect(dialog.emitted("close")).toBeUndefined();
        await vi.waitFor(() => expect(document.querySelector("[role=alertdialog]")).not.toBeNull());
        [...document.querySelectorAll<HTMLElement>("[role=alertdialog] button")].find((button) => button.textContent?.trim() === "放弃")!.click();
        await vi.waitFor(() => expect(dialog.emitted("close")).toHaveLength(1));
    });

    it("没有打开作品时只能复制正文", async () => {
        const dialog = show(HarvestDialog, {picks: PICKS, name: "沈砚"});
        await nextTick();
        await confirm("复制正文");
        expect(dialog.emitted("copy")![0]![0]).toContain("灯灭了一瞬");
        expect(dialog.emitted("confirm")).toBeUndefined();
    });
});
