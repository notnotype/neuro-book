/**
 * 设定侧栏（EntriesPanel.md；docs/specs/canon/author-ui.md 输出 63）：
 * 顶栏看法切换为无底槽浮纸 ViewSwitch，筛选浮层里分类与出场为单行带图标 FilterBar，卷次为 Select 下拉。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {NO_FILTER} from "../../entry-catalog";
import {canonCatalogs} from "../../text";
import EntriesPanel from "./EntriesPanel.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const cleanups: Array<() => void> = [];

afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    document.body.innerHTML = "";
});

describe("EntriesPanel 看法切换与筛选浮层", () => {
    it("顶栏采用无底槽浮纸看法切换并带图标；筛选浮层内分类/出场带线条图标且卷次为下拉选单", async () => {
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
        expect(modes.classes()).not.toContain("nb-ui-trough");
        const modeButtons = modes.findAll("[role='radio']");
        expect(modeButtons).toHaveLength(2);
        expect(modeButtons[0]!.find(".i-lucide-folder-tree").exists()).toBe(true);
        expect(modeButtons[1]!.find(".i-lucide-layers").exists()).toBe(true);
        await modeButtons[1]!.trigger("click");
        expect(wrapper.emitted("update:mode")).toEqual([["kind"]]);

        // 打开筛选浮层。
        await wrapper.get("[data-entries-filter]").trigger("click");
        await waitUntil("筛选浮层打开", () => document.body.querySelector("[data-entries-filters]") !== null);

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
    });
});
