/**
 * 设定侧栏（EntriesPanel.md；docs/specs/canon/author-ui.md 输出 63）：
 * 头是一行：标题、一排字的看法切换、三枚按钮；图鉴墙入口在树上面；筛选浮层里分类与出场为单行带图标 FilterBar，卷次为 Select 下拉。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, nextTick, shallowRef} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import WorkbenchPanelHead from "nbook/plugins/workbench/web/components/WorkbenchPanelHead.vue";
import type {PanelHeadSlots} from "nbook/plugins/workbench/web/views/view-head";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {NO_FILTER} from "../../entry-catalog";
import {canonCatalogs} from "../../text";
import EntriesPanel from "./EntriesPanel.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const cleanups: Array<() => void> = [];

/** happy-dom 不排版，测窄栏的用例自己报宽度；每条用例之后还原。 */
const clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth") ?? {configurable: true, get: () => 0};

afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    Object.defineProperty(HTMLElement.prototype, "clientWidth", clientWidth);
});

describe("EntriesPanel 看法切换与筛选浮层", () => {
    it("头上是一排字的看法切换，方向键也能换；筛选浮层内分类/出场带线条图标且卷次为下拉选单", async () => {
        const wrapper = mount(EntriesPanel, {
            attachTo: document.body,
            props: {
                mode: "tree",
                finding: false,
                query: "",
                filter: NO_FILTER,
                kinds: [
                    {kind: "人物", count: 6, iconClass: "i-lucide-user-round"},
                    {kind: "组织", count: 3, iconClass: "i-lucide-building-2"},
                    {kind: "", count: 1},
                    {kind: "民俗", count: 0},
                ],
                volumes: [{title: "第一卷 伪装日常"}, {title: "第二卷 穹顶之下"}],
                hits: null,
                total: 10,
                linkable: true,
                creatable: true,
            },
            global: {provide: provideText(port)},
        });
        cleanups.push(() => wrapper.unmount());

        const modes = wrapper.get("[data-entries-modes]");
        expect(modes.attributes("role")).toBe("radiogroup");
        // 未接管面板头（回退到独立头）时，右端三枚操作按钮成组包裹，不拆散换行。
        const actions = wrapper.get("[data-entries-actions]");
        expect(actions.find("[data-entries-find]").exists()).toBe(true);
        expect(actions.find("[data-entries-filter]").exists()).toBe(true);
        expect(actions.find("[data-entries-create]").exists()).toBe(true);
        const modeButtons = modes.findAll("[role='radio']");
        expect(modeButtons).toHaveLength(2);
        expect(modeButtons.map((button) => [button.text(), button.attributes("aria-checked")])).toEqual([["目录树", "true"], ["按分类", "false"]]);
        await modeButtons[1]!.trigger("click");
        await modeButtons[0]!.trigger("keydown", {key: "ArrowRight"});
        expect(wrapper.emitted("update:mode")).toEqual([["kind"], ["kind"]]);

        // 打开筛选浮层：触发按钮自身作为 PopoverTrigger 顶层元素承载 aria-haspopup 与 aria-expanded。
        const filterBtn = wrapper.get("[data-entries-filter]");
        expect(filterBtn.attributes("aria-haspopup")).toBe("dialog");
        expect(filterBtn.attributes("aria-expanded")).toBe("false");
        await filterBtn.trigger("click");
        await waitUntil("筛选浮层打开", () => document.body.querySelector("[data-entries-filters]") !== null);
        expect(filterBtn.attributes("aria-expanded")).toBe("true");

        const filters = document.body.querySelector("[data-entries-filters]");
        expect(filters).not.toBeNull();

        // 分类筛选：带线条图标、隐藏 0 条项（民俗），未分类自动配 inbox 图标。
        const kindButtons = Array.from(filters!.querySelectorAll<HTMLButtonElement>("[data-filter='kind'] button[data-filter-value]"));
        expect(kindButtons.map((button) => button.getAttribute("aria-label"))).toEqual(["全部", "人物", "组织", "未分类"]);
        expect(kindButtons[0]!.querySelector(".i-lucide-layout-grid")).not.toBeNull();
        expect(kindButtons[3]!.querySelector(".i-lucide-inbox")).not.toBeNull();
        kindButtons[1]!.click();
        await nextTick();
        expect(wrapper.emitted("update:filter")?.[0]).toEqual([{...NO_FILTER, kind: "人物"}]);

        // 卷次筛选：Select 组合框，不是分段切换条。
        const volumeSelect = filters!.querySelector("[data-filter='volume']");
        expect(volumeSelect?.getAttribute("role")).toBe("combobox");
        expect(volumeSelect?.textContent).toContain("全部");

        // 出场筛选：单行带图标筛选条。
        const appearedButtons = Array.from(filters!.querySelectorAll<HTMLButtonElement>("[data-filter='appeared'] button[data-filter-value]"));
        expect(appearedButtons.map((button) => button.getAttribute("aria-label"))).toEqual(["全部", "已出场", "未出场"]);
        expect(appearedButtons[1]!.querySelector(".i-lucide-eye")).not.toBeNull();
        expect(appearedButtons[2]!.querySelector(".i-lucide-eye-off")).not.toBeNull();
        appearedButtons[2]!.click();
        await nextTick();
        expect(wrapper.emitted("update:filter")?.[1]).toEqual([{...NO_FILTER, appeared: false}]);

        // 按 Escape 关闭浮层后，aria-expanded 回到 false 且焦点归还到筛选按钮自身。
        filters!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await waitUntil("Escape 关闭筛选浮层并归还焦点", () => filterBtn.attributes("aria-expanded") === "false" && document.activeElement === filterBtn.element);
    });

    it("窄栏：三枚按钮收进“更多”，从菜单里能搜索、打开筛选浮层、新建；关掉浮层焦点回到“更多”", async () => {
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {configurable: true, get: () => 220});
        const wrapper = mount(EntriesPanel, {attachTo: document.body, props: {mode: "tree", finding: false, query: "", filter: NO_FILTER, kinds: [], volumes: [], hits: null, total: 3, creatable: true}, global: {provide: provideText(port)}});
        cleanups.push(() => wrapper.unmount());
        await nextTick();
        expect(["find", "filter", "create"].map((name) => wrapper.find(`[data-entries-${name}]`).exists())).toEqual([false, false, false]);
        const more = wrapper.get("[data-entries-more]");
        const choose = async (at: number): Promise<void> => {
            await more.trigger("click");
            document.querySelectorAll<HTMLElement>("[role='menuitem']")[at]!.click();
            await nextTick();
            await nextTick();
        };
        await choose(0);
        expect(wrapper.emitted("update:finding")).toEqual([[true]]);
        await choose(2);
        expect(wrapper.emitted("create")).toHaveLength(1);
        await choose(1);
        await waitUntil("筛选浮层打开", () => document.querySelector("[data-entries-filters]") !== null);
        document.querySelector("[data-entries-filters]")!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await waitUntil("焦点回到更多", () => document.querySelector("[data-entries-filters]") === null && document.activeElement === more.element);
    });

    it("接管 align=start 面板头时：标题在标题按钮里，看法切换紧跟标题，三枚按钮在右端；不重复显示独立头，切换选项保留完整名称提示", async () => {
        const slots = shallowRef<PanelHeadSlots | null>(null);
        const modeUpdates: string[] = [];
        const findingUpdates: boolean[] = [];
        const Host = defineComponent({
            setup: () => () => [
                h(WorkbenchPanelHead, {
                    panelId: "sidebar",
                    label: "设定",
                    tabs: [{id: "view:nbook.canon.entries", label: "设定", icon: "i-lucide-book-open"}],
                    active: "view:nbook.canon.entries",
                    moreLabel: "更多",
                    titleOnly: true,
                    viewHead: {key: "nbook.canon.entries:1", popup: null, align: "start"},
                    onHeadSlots: (next: PanelHeadSlots | null) => { slots.value = next; },
                }),
                h(EntriesPanel, {
                    mode: "tree",
                    finding: false,
                    query: "",
                    filter: NO_FILTER,
                    kinds: [],
                    volumes: [],
                    hits: null,
                    total: 0,
                    creatable: true,
                    headSlots: slots.value,
                    "onUpdate:mode": (value: string) => modeUpdates.push(value),
                    "onUpdate:finding": (value: boolean) => findingUpdates.push(value),
                }),
            ],
        });

        const wrapper = mount(Host, {
            attachTo: document.body,
            global: {provide: provideText(port)},
        });
        cleanups.push(() => wrapper.unmount());

        await waitUntil("面板头槽位就绪并承接切换与操作按钮", () => document.querySelector("[data-panel-head-after] [data-entries-modes]") !== null);

        const head = document.querySelector<HTMLElement>(".workbench-panel-head--view-start")!;
        const viewStart = head.querySelector<HTMLElement>("[data-panel-head-after]")!;
        const modes = viewStart.querySelector<HTMLElement>("[data-entries-modes]")!;
        const viewEnd = head.querySelector<HTMLElement>("[data-panel-head-end]")!;
        const ownHeader = document.querySelector<HTMLElement>(".entries-panel__head")!;

        // 接管后独立头隐藏，控件完整落入面板头左右槽位。
        expect(ownHeader.style.display).toBe("none");
        expect(head.querySelector("[data-panel-head-title]")?.textContent).toBe("设定");
        expect(modes.closest("button")).toBeNull();
        expect(viewEnd.querySelector("[data-entries-find]")).not.toBeNull();
        expect(viewEnd.querySelector("[data-entries-filter]")).not.toBeNull();
        expect(viewEnd.querySelector("[data-entries-create]")).not.toBeNull();

        // 切换按钮保留完整 title 与 aria-label（窄侧栏隐藏图标或截断文字时仍可读全名），点击正常切换。
        const radios = Array.from(modes.querySelectorAll<HTMLButtonElement>("[role='radio']"));
        expect(radios.map((radio) => [radio.getAttribute("title"), radio.getAttribute("aria-label")])).toEqual([
            ["目录树", "目录树"],
            ["按分类", "按分类"],
        ]);
        radios[1]!.click();
        await nextTick();
        expect(modeUpdates).toEqual(["kind"]);

        // 末端搜索按钮在 Teleport 到面板头后仍正常触发。
        viewEnd.querySelector<HTMLButtonElement>("[data-entries-find]")!.click();
        await nextTick();
        expect(findingUpdates).toEqual([true]);
    });

    it("激活筛选时漏斗右上角显出圆点并在树下面写出已选条件，点清掉条件一键还原并将焦点归还筛选按钮；0 命中时不重复画摘要条", async () => {
        const wrapper = mount(EntriesPanel, {
            attachTo: document.body,
            props: {
                mode: "tree",
                finding: false,
                query: "",
                filter: {...NO_FILTER, kind: "人物", appeared: true},
                kinds: [{kind: "人物", count: 6, iconClass: "i-lucide-user-round"}],
                volumes: [{title: "第一卷 伪装日常"}],
                hits: 4,
                total: 10,
                gallery: {active: false},
            },
            global: {provide: provideText(port)},
        });
        cleanups.push(() => wrapper.unmount());

        expect(wrapper.find(".entries-panel__filter-dot[data-active]").exists()).toBe(true);
        const strip = wrapper.get("[data-entries-active-filter]");
        expect(strip.text()).toContain("人物 · 已出场");
        expect(strip.text()).toContain("4 / 10");
        expect(wrapper.get("[data-entries-gallery]").text()).toContain("10 条设定");
        // 入口卡在树前面，条件条在树后面：条件条出现时树的上边不动。
        const body = wrapper.get(".entries-panel__body").element;
        expect(wrapper.get("[data-entries-gallery]").element.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(body.compareDocumentPosition(strip.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        const resetButton = wrapper.get("[data-entries-filter-reset]").element as HTMLButtonElement;
        resetButton.focus();
        await wrapper.get("[data-entries-filter-reset]").trigger("click");
        expect(wrapper.emitted("update:filter")).toEqual([[NO_FILTER]]);
        await wrapper.setProps({filter: NO_FILTER, hits: null});
        await nextTick();
        expect(document.activeElement).toBe(wrapper.get("[data-entries-filter]").element);

        await wrapper.setProps({filter: {...NO_FILTER, kind: "人物"}, hits: 0});
        expect(wrapper.find("[data-entries-active-filter]").exists()).toBe(false);
        expect(wrapper.find("[data-entries-none]").exists()).toBe(true);
    });
});
