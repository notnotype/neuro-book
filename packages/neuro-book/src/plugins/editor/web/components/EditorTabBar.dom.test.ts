/**
 * EditorTabBar（同名 .md）：标签的角色与状态、单击激活、双击转正、中键与 Delete 关闭、方向键切换（循环）与 Alt+方向键
 * 移动、固定标签的图钉、同名提示、右键与 Shift+F10 打开菜单，多行与一行现场切换。外观、滚动、连续关闭、按几何的 ↑/↓ 与动效在 e2e 里验。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {nextTick} from "vue";

import EditorTabBar from "./EditorTabBar.vue";
import type {TabItem} from "./EditorTabBar.vue";
import {watchSizeKey} from "../use-tab-row";
import type {WatchSize} from "../use-tab-row";

const item = (id: string, label: string, extra: Partial<TabItem> = {}): TabItem => ({id, label, title: `project://${label}`, preview: false, dirty: false, active: false, pinned: false, icon: "markdown", hint: null, ...extra});
const TABS: TabItem[] = [item("t1", "a.md", {dirty: true}), item("t2", "b.md", {preview: true, active: true}), item("t3", "c.md")];

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

/** 标签栏的大小由测试给：happy-dom 不排版。 */
const sized = new Map<Element, () => void>();
const watchSize: WatchSize = ([root], changed) => {
    if (root !== undefined) sized.set(root, changed);
    return () => {
        if (root !== undefined) sized.delete(root);
    };
};

function bar(tabs: TabItem[] = TABS, wrap = false) {
    const wrapper = mount(EditorTabBar, {props: {tabs, label: "打开的编辑器", closeLabel: (name: string) => `关闭 ${name}`, unpinLabel: (name: string) => `取消固定 ${name}`, unsavedLabel: "未保存", pinnedLabel: "已固定", allTabsLabel: "全部标签", wrap}, global: {provide: {[watchSizeKey as symbol]: watchSize}}, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}

const tab = (wrapper: ReturnType<typeof bar>, id: string) => wrapper.get<HTMLElement>(`[data-editor-tab="${id}"]`);

async function widthTo(wrapper: ReturnType<typeof bar>, width: number): Promise<void> {
    Object.defineProperty(wrapper.element, "clientWidth", {configurable: true, value: width});
    sized.get(wrapper.element)?.();
    await nextTick();
}

describe("EditorTabBar", () => {
    it("一行放不下：没选中的收到 120，行尾出现“全部标签”，名单写全名、同名提示、固定与未保存，当前项打勾，选一个就切过去；放得下时没有这个按钮", async () => {
        const many = Array.from({length: 12}, (_unused, at) => item(`t${String(at)}`, `第${String(at)}章 一个很长的标题`, {active: at === 3, pinned: at === 0, dirty: at === 1, hint: at === 2 ? "作品/notes" : null}));
        const wrapper = bar(many);
        await widthTo(wrapper, 4000);
        expect(wrapper.find("[data-editor-all-tabs]").exists()).toBe(false);
        await widthTo(wrapper, 700);
        expect(wrapper.findAll<HTMLElement>(".nb-tab-frame").filter((frame) => frame.element.style.width === "120px").length).toBe(11);
        const button = wrapper.get("[data-editor-all-tabs]");
        expect(button.attributes("aria-label")).toBe("全部标签");
        await button.trigger("keydown", {key: "Enter"});
        await vi.waitFor(() => expect(document.querySelectorAll("[role=menuitemradio]").length).toBe(12));
        const entries = [...document.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
        expect(entries.map((entry) => entry.getAttribute("aria-checked"))).toEqual(many.map((tab) => String(tab.active)));
        expect(entries[0]?.textContent).toContain("已固定");
        expect(entries[1]?.textContent).toContain("未保存");
        expect(entries[2]?.textContent).toContain("第2章 一个很长的标题 · 作品/notes");
        entries[9]?.click();
        await vi.waitFor(() => expect(wrapper.emitted("activate")).toEqual([["t9"]]));
    });

    it("用指针连着关：指针没离开时补上来的那张换成刚关掉的宽度，离开后重新排匀；用键盘关的立刻排匀", async () => {
        const many = Array.from({length: 12}, (_unused, at) => item(`t${String(at)}`, `第${String(at)}章 一个很长的标题`, {active: at === 3}));
        const wrapper = bar(many);
        await widthTo(wrapper, 700);
        const width = (id: string) => (tab(wrapper, id).element.parentElement as HTMLElement).style.width;
        const full = width("t3");
        await wrapper.trigger("pointerenter");
        await wrapper.get('[data-editor-tab-close="t3"]').trigger("click");
        const left = many.filter((entry) => entry.id !== "t3").map((entry) => ({...entry, active: entry.id === "t2"}));
        await wrapper.setProps({tabs: left});
        expect([width("t4"), width("t2")]).toEqual([full, "120px"]);
        await wrapper.trigger("pointerleave");
        expect([width("t4"), width("t2")]).toEqual(["120px", full]);

        await tab(wrapper, "t2").trigger("keydown", {key: "Delete"});
        await wrapper.setProps({tabs: left.filter((entry) => entry.id !== "t2").map((entry) => ({...entry, active: entry.id === "t4"}))});
        expect([width("t4"), width("t5")]).toEqual([full, "120px"]);
    });

    it("tablist 与 tab 的角色；只有活动标签在 Tab 顺序里；preview 与未保存标出", () => {
        const wrapper = bar();
        expect(wrapper.get("[role=tablist]").attributes("aria-label")).toBe("打开的编辑器");
        expect(TABS.map((item) => tab(wrapper, item.id).attributes("aria-selected"))).toEqual(["false", "true", "false"]);
        expect(TABS.map((item) => tab(wrapper, item.id).attributes("tabindex"))).toEqual(["-1", "0", "-1"]);
        expect(tab(wrapper, "t2").attributes("data-editor-tab-preview")).toBeDefined();
        expect(tab(wrapper, "t1").text()).toBe("a.md（未保存）");
        expect(wrapper.get("[data-editor-tab-close=\"t1\"]").attributes("aria-label")).toBe("关闭 a.md");
    });

    it("页面标签画它的 lucide 图标（输出 53），文件标签画文件图标；两者不同时出现", () => {
        const wrapper = bar([item("t1", "a.md"), item("p1", "星瑕", {icon: null, iconClass: "i-lucide-user-round", active: true})]);
        expect(tab(wrapper, "p1").get("[data-editor-tab-icon]").classes()).toContain("i-lucide-user-round");
        expect(tab(wrapper, "t1").find("[data-editor-tab-icon]").exists()).toBe(false);
    });

    it("单击激活、双击转正、点关闭按钮与中键关闭", async () => {
        const wrapper = bar();
        await tab(wrapper, "t1").trigger("click");
        await tab(wrapper, "t2").trigger("dblclick");
        await wrapper.get("[data-editor-tab-close=\"t3\"]").trigger("click");
        await tab(wrapper, "t1").trigger("auxclick", {button: 1});
        expect(wrapper.emitted("activate")).toEqual([["t1"]]);
        expect(wrapper.emitted("keep")).toEqual([["t2"]]);
        expect(wrapper.emitted("close")).toEqual([["t3"], ["t1"]]);
    });

    it("方向键循环切换并激活，Home/End 到首末，Delete 关闭，Alt+方向键移动", async () => {
        const wrapper = bar();
        await tab(wrapper, "t2").trigger("keydown", {key: "ArrowRight"});
        await tab(wrapper, "t3").trigger("keydown", {key: "ArrowRight"});
        await tab(wrapper, "t1").trigger("keydown", {key: "ArrowLeft"});
        await tab(wrapper, "t2").trigger("keydown", {key: "Home"});
        await tab(wrapper, "t2").trigger("keydown", {key: "End"});
        expect(wrapper.emitted("activate")).toEqual([["t3"], ["t1"], ["t3"], ["t1"], ["t3"]]);
        await tab(wrapper, "t2").trigger("keydown", {key: "Delete"});
        expect(wrapper.emitted("close")).toEqual([["t2"]]);
        await tab(wrapper, "t2").trigger("keydown", {key: "ArrowLeft", altKey: true});
        expect(wrapper.emitted("move")).toEqual([["t2", -1]]);
    });

    it("固定标签：状态位是图钉，点它取消固定；与别的标签同在一行、排在最前；同名提示跟在名字后面", async () => {
        const tabs = [item("p1", "大纲.md", {pinned: true}), item("t1", "README.md", {hint: "notes", active: true}), item("t2", "README.md", {hint: "drafts"})];
        const wrapper = bar(tabs);
        expect(wrapper.findAll("[data-tab-row]").map((row) => row.attributes("data-tab-row"))).toEqual(["pinned", "normal"]);
        expect(wrapper.findAll("[data-editor-tab]").map((node) => node.attributes("data-editor-tab"))).toEqual(["p1", "t1", "t2"]);
        expect(wrapper.find("[data-editor-tab-close=\"p1\"]").exists()).toBe(false);
        await wrapper.get("[data-editor-tab-unpin=\"p1\"]").trigger("click");
        expect(wrapper.emitted("unpin")).toEqual([["p1"]]);
        expect(wrapper.get("[data-editor-tab-unpin=\"p1\"]").attributes("aria-label")).toBe("取消固定 大纲.md");
        expect(wrapper.findAll("[data-editor-tab-hint]").map((hint) => hint.text())).toEqual(["notes", "drafts"]);
        // 固定状态读屏器也听得到。
        expect(tab(wrapper, "p1").text()).toBe("大纲.md（已固定）");
    });

    it("多行：固定标签排在最前、普通标签接着排；没有固定标签时只有普通的；关闭、图钉与键盘照旧", async () => {
        const tabs = [item("p1", "大纲.md", {pinned: true}), item("t1", "a.md", {active: true}), item("t2", "b.md")];
        const wrapper = bar(tabs, true);
        const rows = () => wrapper.findAll("[data-tab-row]").map((row) => [row.attributes("data-tab-row"), row.findAll("[data-editor-tab]").map((node) => node.attributes("data-editor-tab"))]);
        expect(rows()).toEqual([["pinned", ["p1"]], ["normal", ["t1", "t2"]]]);
        expect(wrapper.attributes("data-tab-flow")).toBe("");
        await wrapper.get("[data-editor-tab-unpin=\"p1\"]").trigger("click");
        await wrapper.get("[data-editor-tab-close=\"t2\"]").trigger("click");
        await tab(wrapper, "t1").trigger("keydown", {key: "ArrowRight"});
        expect(wrapper.emitted("unpin")).toEqual([["p1"]]);
        expect(wrapper.emitted("close")).toEqual([["t2"]]);
        expect(wrapper.emitted("activate")).toEqual([["t2"]]);
        await wrapper.setProps({tabs: tabs.slice(1)});
        expect(rows()).toEqual([["normal", ["t1", "t2"]]]);
    });

    it("多行：每行打头的标签标出行首（不画它左边的竖线），换行位置变了跟着重标；换回一行后不标", async () => {
        const wrapper = bar(TABS, true);
        const starts = () => wrapper.findAll(".nb-tab-frame").map((frame) => frame.attributes("data-line-start") !== undefined);
        /** happy-dom 不排版：直接给每张外框所在的行高。 */
        const lines = async (tops: ReadonlyArray<number>) => {
            wrapper.findAll<HTMLElement>(".nb-tab-frame").forEach((frame, at) => Object.defineProperty(frame.element, "offsetTop", {configurable: true, value: tops[at]}));
            sized.get(wrapper.element)?.();
            await nextTick();
        };
        await lines([7, 7, 40]);
        expect(starts()).toEqual([true, false, true]);
        await lines([7, 40, 40]);
        expect(starts()).toEqual([true, true, false]);
        await wrapper.setProps({wrap: false});
        expect(starts()).toEqual([false, false, false]);
    });

    it("现场换成多行再换回来：标签与选中的不变，焦点留在原来的标签上；焦点在别处时不抢", async () => {
        const wrapper = bar();
        const state = () => wrapper.findAll("[data-editor-tab]").map((node) => [node.attributes("data-editor-tab"), node.attributes("aria-selected")]);
        const before = state();
        tab(wrapper, "t2").element.focus();
        for (const wrap of [true, false]) {
            await wrapper.setProps({wrap});
            await nextTick();
            expect(wrapper.get("[data-editor-tabs]").attributes("data-wrap")).toBe(wrap ? "" : undefined);
            expect(state()).toEqual(before);
            expect(document.activeElement).toBe(tab(wrapper, "t2").element);
        }
        tab(wrapper, "t2").element.blur();
        await wrapper.setProps({wrap: true});
        await nextTick();
        expect(document.activeElement).toBe(document.body);
    });

    it("右键与 Shift+F10、菜单键打开这个标签的菜单，不激活它", async () => {
        const wrapper = bar();
        await tab(wrapper, "t3").trigger("contextmenu", {clientX: 40, clientY: 12});
        await tab(wrapper, "t1").trigger("keydown", {key: "F10", shiftKey: true});
        await tab(wrapper, "t1").trigger("keydown", {key: "ContextMenu"});
        expect(wrapper.emitted("menu")?.map(([id]) => id)).toEqual(["t3", "t1", "t1"]);
        expect(wrapper.emitted("menu")?.[0]).toEqual(["t3", 40, 12]);
        expect(wrapper.emitted("activate")).toBeUndefined();
    });
});
