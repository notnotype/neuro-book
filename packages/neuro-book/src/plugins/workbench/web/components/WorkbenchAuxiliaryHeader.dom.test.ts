/**
 * WorkbenchAuxiliaryHeader（同名 .md，docs/specs/ui/workbench-layout.md 输出 50 的“右栏的顶头”）：
 * 多视图两层分离态的第一层区域切换栏（只显示容器/工具名，零 Bot 人名或头像混排）、双容器无“更多”直排、三容器以上“更多”收纳、
 * 窄栏换短名与极窄纯图标、粗体预留宽与角标提醒零挪位。
 */

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import type {AuxiliaryHeaderEntry, AuxiliaryRole} from "../auxiliary-header";
import WorkbenchAuxiliaryHeader from "./WorkbenchAuxiliaryHeader.vue";

const entry = (id: string, label: string, role: AuxiliaryRole, over: Partial<AuxiliaryHeaderEntry> = {}): AuxiliaryHeaderEntry => ({
    id,
    label,
    icon: "i-lucide-square",
    tooltip: label,
    viewId: id,
    current: false,
    pressed: false,
    role,
    detail: null,
    waiting: 0,
    external: false,
    pinned: false,
    ...over,
});
const CHAT = entry("chat", "对话", "chat", {pressed: true});
const PLOT = entry("plot", "本章剧情", "plot", {shortLabel: "剧情"});
const CANON = entry("canon", "此刻与设定", "tool");
const FLOW = entry("flow", "工作流", "tool");
const STATS = entry("acme.stats", "字数统计", "tool", {external: true});
const LABELS = {
    group: "右栏的视图",
    more: "更多",
    moreCurrent: (name: string) => `${name}，更多视图`,
    moreWaiting: "更多，有事等你处理",
    waiting: (name: string, count: number) => `${name}，${String(count)} 件等你处理`,
    menu: "更多视图",
    search: "筛选",
    clear: "清除筛选",
    builtin: "内置工具",
    plugins: "扩展插件",
    empty: "没有",
    pin: "钉到顶头",
    unpin: "取消钉住",
    rowMenu: (name: string) => name,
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
    await nextTick();
    observed.get(root)!([{target: root, contentRect: new DOMRect(0, 0, width, 36)} as unknown as ResizeObserverEntry], {} as ResizeObserver);
    await nextTick();
    await nextTick();
}
const tabs = (wrapper: ReturnType<typeof mountHeader>) => wrapper.findAll("[data-auxiliary-role]");
const shown = (wrapper: ReturnType<typeof mountHeader>) => tabs(wrapper).map((tab) => [tab.attributes("data-region-entry"), tab.text(), tab.attributes("aria-pressed")]);

describe("WorkbenchAuxiliaryHeader", () => {
    it("只显示容器/工具名、不画 Bot 头像：两个容器时直排无“更多”，三个以上其余收进“更多”", async () => {
        const wrapper = mountHeader();
        await resize(wrapper, 380);
        expect(shown(wrapper)).toEqual([["chat", "对话", "true"], ["plot", "本章剧情", "false"]]);
        expect(wrapper.get("[data-auxiliary-more]").attributes("aria-label")).toBe("更多");
        expect(wrapper.find("img").exists()).toBe(false);

        const twoOnly = mountHeader([CHAT, CANON]);
        await resize(twoOnly, 380);
        expect(shown(twoOnly)).toEqual([["chat", "对话", "true"], ["canon", "此刻与设定", "false"]]);
        expect(twoOnly.find("[data-auxiliary-more]").exists()).toBe(false);
    });

    it("右栏窄于 336 换短名，正好 336 不换，窄于 264 进纯图标紧凑态；收起过渡宽为 0 时保持原态", async () => {
        const wrapper = mountHeader();
        const plot = () => wrapper.get("[data-auxiliary-role='plot']").text();
        await resize(wrapper, 335);
        expect(plot()).toBe("剧情");
        expect(wrapper.get("[data-auxiliary-role='plot']").attributes("aria-label")).toBe("本章剧情");
        await resize(wrapper, 260);
        expect(wrapper.get("[data-auxiliary-header]").attributes("data-compact")).toBe("");
        await resize(wrapper, 336);
        expect(plot()).toBe("本章剧情");
        expect(wrapper.get("[data-auxiliary-header]").attributes("data-compact")).toBeUndefined();
        await resize(wrapper, 0);
        expect(plot()).toBe("本章剧情");
    });

    it("切换与待处理变化不改各格留位：粗体按同一文字预留宽，提醒点挂在图标角上不挤占行宽", async () => {
        const wrapper = mountHeader();
        await resize(wrapper, 380);
        const slots = () => tabs(wrapper).map((tab) => [...tab.element.children].map((child) => `${child.className}|${child.getAttribute("data-label") ?? ""}`));
        const before = slots();
        await wrapper.setProps({entries: [{...CHAT, pressed: false, waiting: 12}, {...PLOT, pressed: true}, FLOW, STATS]});
        expect(slots()).toEqual(before);
        expect(before.flat().filter((slot) => slot.endsWith("|对话") || slot.endsWith("|本章剧情"))).toHaveLength(2);
        const corner = wrapper.get("[data-auxiliary-waiting]");
        expect(corner.element.parentElement?.className).toContain("workbench-auxiliary-header__mark");
        expect(wrapper.get("[data-auxiliary-role='chat']").attributes("aria-label")).toBe("对话，12 件等你处理");
    });

    it("看着“更多”里的视图：那一格写它的名字并可拖、可右键；点“对话”直接切回", async () => {
        const wrapper = mountHeader([{...CHAT, pressed: false}, PLOT, {...FLOW, pressed: true}, STATS]);
        await resize(wrapper, 380);
        const more = wrapper.get("[data-auxiliary-more]");
        expect([more.text(), more.attributes("data-tool-entry"), more.attributes("data-tool-view"), more.attributes("aria-pressed")]).toEqual(["工作流", "flow", "flow", "true"]);
        await more.trigger("contextmenu", {button: 2, clientX: 12, clientY: 20});
        expect(wrapper.emitted("context-menu")).toEqual([["flow", {x: 12, y: 20}]]);
        await wrapper.get("[data-auxiliary-role='chat']").trigger("click");
        expect(wrapper.emitted("select")).toEqual([["chat"]]);
        await wrapper.setProps({entries: [CHAT, PLOT, FLOW, STATS]});
        expect(more.attributes("data-tool-entry")).toBeUndefined();
    });

    it("藏着的视图有事等处理：“更多”亮提醒点，读屏名称说得出", async () => {
        const wrapper = mountHeader();
        expect(wrapper.find("[data-auxiliary-more-waiting]").exists()).toBe(false);
        await wrapper.setProps({entries: [CHAT, PLOT, {...FLOW, waiting: 1}, STATS]});
        expect(wrapper.find("[data-auxiliary-more-waiting]").exists()).toBe(true);
        expect(wrapper.get("[data-auxiliary-more]").attributes("aria-label")).toBe("更多，有事等你处理");
    });

    it("钉着的露在第一层，仍在“更多”里能取消；窄栏自动收回", async () => {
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

    it("点未激活的格发 select，点当前已按下的格不收起右栏也不重复发 select", async () => {
        const wrapper = mountHeader();
        const chat = wrapper.get("[data-auxiliary-role='chat']");
        expect(chat.attributes("aria-haspopup")).toBeUndefined();
        await chat.trigger("click");
        expect(wrapper.emitted("select")).toBeUndefined();
        await wrapper.get("[data-auxiliary-role='plot']").trigger("click");
        expect(wrapper.emitted("select")).toEqual([["plot"]]);
    });

    it("左右方向键与 Home、End 在各格之间走，Tab 照旧逐个停", async () => {
        const wrapper = mountHeader();
        const at = () => (document.activeElement as HTMLElement).dataset;
        const press = async (key: string) => wrapper.get("[data-auxiliary-tab]:focus").trigger("keydown", {key});
        wrapper.get<HTMLElement>("[data-auxiliary-role='chat']").element.focus();
        await press("ArrowRight");
        expect(at().auxiliaryRole).toBe("plot");
        await press("End");
        expect(at().auxiliaryMore).toBe("");
        await press("Home");
        expect(at().auxiliaryRole).toBe("chat");
        expect(wrapper.findAll("[data-auxiliary-tab]").every((tab) => tab.attributes("tabindex") === undefined)).toBe(true);
    });

    it("拿起一格：它留着位置看不见，打开的“更多”菜单收起；并入的落点高亮", async () => {
        const wrapper = mountHeader([CHAT, PLOT, FLOW]);
        await wrapper.get("[data-auxiliary-more]").trigger("click");
        await waitUntil("菜单画出来", () => document.querySelector("[data-auxiliary-menu]") !== null);
        await wrapper.setProps({placeholder: "plot", highlighted: "chat"});
        await waitUntil("菜单收起", () => document.querySelector("[data-auxiliary-menu]") === null);
        expect(wrapper.get("[data-auxiliary-role='plot']").element.closest("[data-entry-frame]")?.getAttribute("aria-hidden")).toBe("true");
        expect(wrapper.findAll("[data-tool-merge]").map((tab) => tab.attributes("data-tool-entry"))).toEqual(["chat"]);
    });
});
