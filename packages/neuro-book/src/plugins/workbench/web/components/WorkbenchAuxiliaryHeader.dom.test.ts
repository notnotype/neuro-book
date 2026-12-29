/**
 * WorkbenchAuxiliaryHeader（同名 .md，docs/specs/ui/workbench-layout.md 输出 50 的“右栏的顶头”）：三格的内容与事件、窄栏换短名、
 * “更多”写着当前视图、名单浮层。切换时各格不挪位要真实字宽，在 Lab 与 e2e 里量；这里查它依赖的两件事：粗体的宽预先留着，件数不进这一行。
 */

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import type {AuxiliaryHeaderEntry, AuxiliaryRole} from "../auxiliary-header";
import WorkbenchAuxiliaryHeader from "./WorkbenchAuxiliaryHeader.vue";

const entry = (id: string, label: string, role: AuxiliaryRole, over: Partial<AuxiliaryHeaderEntry> = {}): AuxiliaryHeaderEntry => ({id, label, icon: "i-lucide-square", tooltip: label, viewId: id, current: false, pressed: false, role, avatar: null, detail: null, waiting: 0, external: false, pinned: false, ...over});
const CHAT = entry("chat", "星璃", "bot", {avatar: "/avatar.png", pressed: true});
const PLOT = entry("plot", "本章剧情", "plot", {shortLabel: "剧情"});
const FLOW = entry("flow", "工作流", "tool");
const STATS = entry("acme.stats", "字数统计", "tool", {external: true});
const LABELS = {
    group: "右栏的视图", more: "更多", moreCurrent: (name: string) => `${name}，更多视图`, moreWaiting: "更多，有事等你处理", waiting: (name: string, count: number) => `${name}，${String(count)} 件等你处理`,
    roster: "打开全部 Bot 与会话", backToChat: "回到对话", menu: "更多视图", search: "筛选", clear: "清除筛选", builtin: "内置工具", plugins: "扩展插件", empty: "没有", pin: "钉到顶头", unpin: "取消钉住", rowMenu: (name: string) => name,
};

/** happy-dom 不排版：尺寸观察由用例报宽。 */
const observed = new Map<Element, ResizeObserverCallback>();
const OriginalResizeObserver = globalThis.ResizeObserver;
beforeEach(() => {
    globalThis.ResizeObserver = class implements ResizeObserver {
        readonly #callback: ResizeObserverCallback;
        constructor(callback: ResizeObserverCallback) {
            this.#callback = callback;
        }
        observe(target: Element): void {
            observed.set(target, this.#callback);
        }
        unobserve(target: Element): void {
            observed.delete(target);
        }
        disconnect(): void {
            for (const [target, callback] of [...observed]) if (callback === this.#callback) observed.delete(target);
        }
    };
});
const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
    observed.clear();
    globalThis.ResizeObserver = OriginalResizeObserver;
});

function mountHeader(entries: AuxiliaryHeaderEntry[] = [CHAT, PLOT, FLOW, STATS], over: Record<string, unknown> = {}) {
    const wrapper = mount(WorkbenchAuxiliaryHeader, {props: {entries, labels: LABELS, ...over}, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}
async function resize(wrapper: ReturnType<typeof mountHeader>, width: number): Promise<void> {
    const root = wrapper.get("[data-auxiliary-header]").element;
    // 挂上之后的下一轮才开始观察。
    await nextTick();
    observed.get(root)!([{target: root, contentRect: new DOMRect(0, 0, width, 48)} as unknown as ResizeObserverEntry], {} as ResizeObserver);
    await nextTick();
    await nextTick();
}
const tabs = (wrapper: ReturnType<typeof mountHeader>) => wrapper.findAll("[data-auxiliary-role]");
const shown = (wrapper: ReturnType<typeof mountHeader>) => tabs(wrapper).map((tab) => [tab.attributes("data-region-entry"), tab.text(), tab.attributes("aria-pressed")]);

describe("WorkbenchAuxiliaryHeader", () => {
    it("露着对话与本章剧情，别的只在“更多”里；没有工具时没有“更多”", async () => {
        const wrapper = mountHeader();
        await resize(wrapper, 380);
        expect(shown(wrapper)).toEqual([["chat", "星璃", "true"], ["plot", "本章剧情", "false"]]);
        expect(wrapper.get("[data-auxiliary-more]").attributes("aria-label")).toBe("更多");
        expect(wrapper.get("[data-auxiliary-role='bot'] img").attributes("src")).toBe("/avatar.png");
        expect(mountHeader([CHAT, PLOT]).find("[data-auxiliary-more]").exists()).toBe(false);
    });

    it("右栏窄于 336 换短名，正好 336 不换；再宽回来写回全名", async () => {
        const wrapper = mountHeader();
        const plot = () => wrapper.get("[data-auxiliary-role='plot']").text();
        await resize(wrapper, 335);
        expect(plot()).toBe("剧情");
        expect(wrapper.get("[data-auxiliary-role='plot']").attributes("aria-label")).toBe("本章剧情");
        await resize(wrapper, 336);
        expect(plot()).toBe("本章剧情");
        // 右栏收起的过渡里宽是 0：照收起前的画。
        await resize(wrapper, 0);
        expect(plot()).toBe("本章剧情");
    });

    it("切换与件数变化不改各格留的位置：粗体的宽按同一个字预先留着，件数挂在头像里、不排进这一行", async () => {
        const wrapper = mountHeader();
        await resize(wrapper, 380);
        const slots = () => tabs(wrapper).map((tab) => [...tab.element.children].map((child) => `${child.className}|${child.getAttribute("data-label") ?? ""}`));
        const before = slots();
        await wrapper.setProps({entries: [{...CHAT, pressed: false, waiting: 12}, {...PLOT, pressed: true}, FLOW, STATS]});
        expect(slots()).toEqual(before);
        expect(before.flat().filter((slot) => slot.endsWith("|星璃") || slot.endsWith("|本章剧情"))).toHaveLength(2);
        const badge = wrapper.get("[data-auxiliary-waiting]");
        expect(badge.text()).toBe("12");
        expect(badge.element.parentElement?.className).toContain("mark--avatar");
        expect(wrapper.get("[data-auxiliary-role='bot']").attributes("aria-label")).toBe("星璃，12 件等你处理");
    });

    it("看着“更多”里的视图：那一格写它的名字、就是它的入口（能拖、能右键），右端能回到对话", async () => {
        const wrapper = mountHeader([{...CHAT, pressed: false}, PLOT, {...FLOW, pressed: true}, STATS]);
        await resize(wrapper, 380);
        const more = wrapper.get("[data-auxiliary-more]");
        expect([more.text(), more.attributes("data-tool-entry"), more.attributes("data-tool-view"), more.attributes("aria-pressed")]).toEqual(["工作流", "flow", "flow", "true"]);
        await more.trigger("contextmenu", {button: 2, clientX: 12, clientY: 20});
        expect(wrapper.emitted("context-menu")).toEqual([["flow", {x: 12, y: 20}]]);
        await wrapper.get("[data-auxiliary-back]").trigger("click");
        expect(wrapper.emitted("select")).toEqual([["chat"]]);
        await wrapper.setProps({entries: [CHAT, PLOT, FLOW, STATS]});
        expect(more.attributes("data-tool-entry")).toBeUndefined();
        expect(wrapper.find("[data-auxiliary-back]").exists()).toBe(false);
    });

    it("藏着的视图有事等处理：“更多”亮提醒点，读屏名称说得出", async () => {
        const wrapper = mountHeader();
        expect(wrapper.find("[data-auxiliary-more-waiting]").exists()).toBe(false);
        await wrapper.setProps({entries: [CHAT, PLOT, {...FLOW, waiting: 1}, STATS]});
        expect(wrapper.find("[data-auxiliary-more-waiting]").exists()).toBe(true);
        expect(wrapper.get("[data-auxiliary-more]").attributes("aria-label")).toBe("更多，有事等你处理");
    });

    it("钉着的露在顶头，仍在“更多”里能取消；窄栏收回去", async () => {
        const wrapper = mountHeader([CHAT, PLOT, {...FLOW, pinned: true}, STATS]);
        await resize(wrapper, 480);
        expect(shown(wrapper).map(([id]) => id)).toEqual(["chat", "plot", "flow"]);
        await wrapper.get("[data-auxiliary-more]").trigger("click");
        await waitUntil("菜单画出来", () => document.querySelector("[data-view-pin='flow']") !== null);
        document.querySelector<HTMLElement>("[data-view-pin='flow']")!.click();
        expect(wrapper.emitted("pin")).toEqual([["flow", false]]);
        await resize(wrapper, 320);
        expect(shown(wrapper).map(([id]) => id)).toEqual(["chat", "plot"]);
    });

    it("点别的格切过去；点当前 Bot 开合名单，名单借不出来时不当成能展开的", async () => {
        const wrapper = mountHeader();
        const bot = wrapper.get("[data-auxiliary-role='bot']");
        expect(bot.attributes("aria-haspopup")).toBeUndefined();
        await wrapper.get("[data-auxiliary-role='plot']").trigger("click");
        expect(wrapper.emitted("select")).toEqual([["plot"]]);
        await wrapper.setProps({roster: true});
        expect(bot.attributes("aria-expanded")).toBe("false");
        await bot.trigger("click");
        expect(wrapper.emitted("update:roster-open")).toEqual([[true]]);
        await wrapper.setProps({rosterOpen: true});
        await waitUntil("名单的位置交出去", () => wrapper.emitted("roster-elements")?.at(-1)?.[0] != null);
        await bot.trigger("click");
        expect(wrapper.emitted("update:roster-open")!.at(-1)).toEqual([false]);
        expect(wrapper.emitted("select")).toHaveLength(1);
    });

    it("左右方向键与 Home、End 在各格之间走，Tab 照旧逐个停", async () => {
        const wrapper = mountHeader();
        const at = () => (document.activeElement as HTMLElement).dataset;
        const press = async (key: string) => wrapper.get(`[data-auxiliary-tab]:focus`).trigger("keydown", {key});
        wrapper.get<HTMLElement>("[data-auxiliary-role='bot']").element.focus();
        await press("ArrowRight");
        expect(at().auxiliaryRole).toBe("plot");
        await press("End");
        expect(at().auxiliaryMore).toBe("");
        await press("Home");
        expect(at().auxiliaryRole).toBe("bot");
        expect(wrapper.findAll("[data-auxiliary-tab]").every((tab) => tab.attributes("tabindex") === undefined)).toBe(true);
    });

    it("拿起一格：它留着位置看不见，浮层收起；并入的落点高亮", async () => {
        const wrapper = mountHeader([CHAT, PLOT, FLOW], {roster: true, rosterOpen: true});
        await wrapper.setProps({placeholder: "plot", highlighted: "chat"});
        expect(wrapper.emitted("update:roster-open")).toEqual([[false]]);
        expect(wrapper.get("[data-auxiliary-role='plot']").element.closest("[data-entry-frame]")?.getAttribute("aria-hidden")).toBe("true");
        expect(wrapper.findAll("[data-tool-merge]").map((tab) => tab.attributes("data-tool-entry"))).toEqual(["chat"]);
    });
});
