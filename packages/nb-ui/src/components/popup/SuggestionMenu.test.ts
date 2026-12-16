import {flushPromises, mount, type VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {h} from "vue";
import SuggestionMenu from "./SuggestionMenu.vue";
import {suggestionMenuOptions, suggestionOptionId, type SuggestionMenuGroup} from "./suggestion-menu";

/**
 * 宿主按 `suggestionMenuOptions` 的扁平顺序移动当前项，用 `suggestionOptionId` 写 `aria-activedescendant`；这里验两边对得上：
 * 多组、同名组标题、禁用项、过滤后下标变化时，宿主算出的 id 指向的就是挂高亮的那一项。布局与指针在 e2e/suggestion-menu.spec.ts。
 */

const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const GROUPS: SuggestionMenuGroup[] = [
    {id: "a", label: "文件", items: [{id: "a1", label: "甲"}, {id: "a2", label: "乙", disabled: true}, {id: "a3", label: "丙"}]},
    {id: "b", label: "文件", items: [{id: "b1", label: "丁"}]},
    {id: "c", items: [{id: "c1", label: "戊"}]},
];

async function mountMenu(groups: readonly SuggestionMenuGroup[], activeId: string | null): Promise<VueWrapper> {
    const anchor = document.createElement("div");
    document.body.append(anchor);
    const wrapper = mount(SuggestionMenu, {props: {id: "menu", groups, activeId, anchor}, attachTo: document.body});
    mounted.push(wrapper);
    await flushPromises();
    return wrapper;
}

/** 宿主的做法：当前项在扁平顺序里的下标，换成选项 id。 */
function hostDescendant(groups: readonly SuggestionMenuGroup[], activeId: string): string {
    return suggestionOptionId("menu", suggestionMenuOptions(groups).findIndex((item) => item.id === activeId));
}

describe("SuggestionMenu 的选项 id", () => {
    it("跨组累计、跳过禁用项：每个可选项的 id 与宿主按扁平顺序算出的一致", async () => {
        await mountMenu(GROUPS, "b1");
        const options = [...document.querySelectorAll<HTMLElement>("[role='option']")];
        expect(options.map((option) => [option.textContent?.trim(), option.id || null])).toEqual([
            ["甲", "menu-option-0"],
            ["乙", null],
            ["丙", "menu-option-1"],
            ["丁", "menu-option-2"],
            ["戊", "menu-option-3"],
        ]);
        const highlighted = document.querySelectorAll("[data-highlighted]");
        expect(highlighted).toHaveLength(1);
        expect(highlighted[0]!.id).toBe(hostDescendant(GROUPS, "b1"));
        expect(highlighted[0]!.getAttribute("aria-selected")).toBe("true");
    });

    it("同名的两个组标题各自关联到自己的组；没有标题的组不画标题行", async () => {
        await mountMenu(GROUPS, null);
        const groups = [...document.querySelectorAll<HTMLElement>("[role='group']")];
        expect(groups).toHaveLength(2);
        const labels = groups.map((group) => document.getElementById(group.getAttribute("aria-labelledby")!));
        expect(labels.map((label) => label?.textContent)).toEqual(["文件", "文件"]);
        expect(labels[0]).not.toBe(labels[1]);
        expect(groups.every((group, index) => group.contains(labels[index]!))).toBe(true);
    });

    it("过滤后下标变化，id 跟着扁平顺序重排；当前项是禁用项或不在列表里时不挂高亮", async () => {
        const wrapper = await mountMenu(GROUPS, "c1");
        const filtered: SuggestionMenuGroup[] = [GROUPS[1]!, GROUPS[2]!];
        await wrapper.setProps({groups: filtered});
        await flushPromises();
        expect(document.querySelector("[data-highlighted]")?.id).toBe(hostDescendant(filtered, "c1"));
        expect(hostDescendant(filtered, "c1")).toBe("menu-option-1");

        await wrapper.setProps({activeId: "a2"});
        await flushPromises();
        expect(document.querySelectorAll("[data-highlighted]")).toHaveLength(0);
        await wrapper.setProps({groups: GROUPS, activeId: "a2"});
        await flushPromises();
        expect(document.querySelectorAll("[data-highlighted]"), "禁用项不挂高亮").toHaveLength(0);
    });

    it("外框不是对话框：没有 role、悬空的 aria-labelledby 与 tabindex，组改了也不写回；可访问的结构是里面的 listbox", async () => {
        const wrapper = await mountMenu(GROUPS, "a1");
        const surface = (): HTMLElement => document.querySelector<HTMLElement>("[data-suggestion-menu]")!;
        const leftover = (): (string | null)[] => ["role", "aria-labelledby", "tabindex"].map((name) => surface().getAttribute(name));
        expect(leftover()).toEqual([null, null, null]);
        await wrapper.setProps({groups: GROUPS.slice(0, 1), activeId: "a3"});
        await flushPromises();
        expect(leftover()).toEqual([null, null, null]);
        expect(surface().querySelector("[role='listbox']")?.id).toBe("menu");
    });

    it("点禁用项不发 select；点可用项发它的 id", async () => {
        const wrapper = await mountMenu(GROUPS, null);
        const byText = (text: string): HTMLElement => [...document.querySelectorAll<HTMLElement>("[role='option']")].find((option) => option.textContent?.trim() === text)!;
        byText("乙").click();
        byText("丙").click();
        expect(wrapper.emitted("select")).toEqual([["a3"]]);
    });

    it("有一项带状态时每行都留出状态列；状态的意思跟在名称后面读出，转圈的进行中也一样", async () => {
        const groups: SuggestionMenuGroup[] = [{id: "skills", items: [
            {id: "style-guide", label: "style-guide", hint: "按本书的文风规则改写一段"},
            {id: "epub-export", label: "epub-export", hint: "把选中的章节导成 EPUB", status: {label: "未初始化", iconClass: "i-lucide-download", tone: "warning"}},
            {id: "tts-preview", label: "tts-preview", status: {label: "正在初始化", busy: true}},
        ]}];
        await mountMenu(groups, null);
        const options = [...document.querySelectorAll<HTMLElement>("[role='option']")];
        expect(options.map((option) => option.querySelectorAll("[data-suggestion-menu-status]").length)).toEqual([1, 1, 1]);
        // 几格是弹性布局的子项，浏览器算名字时各格之间有空隔；这里的 textContent 直接相连，只核对先后。
        expect(options.map((option) => option.textContent?.replace(/\s+/g, ""))).toEqual([
            "style-guide按本书的文风规则改写一段",
            "epub-export把选中的章节导成EPUB未初始化",
            "tts-preview正在初始化",
        ]);
    });

    it("都不带状态时不留状态列", async () => {
        await mountMenu(GROUPS, null);
        expect(document.querySelectorAll("[data-suggestion-menu-status]")).toHaveLength(0);
    });

    it("带小图的项把图画在图标列，名称与提示照常；整个菜单有一项带图时每行都留出放宽的图标列", async () => {
        const groups: SuggestionMenuGroup[] = [{id: "stickers", items: [
            {id: "lyra/开心", label: "开心", imageUrl: "/img/happy.png", hint: "星璃"},
            {id: "plain", label: "没有图"},
        ]}];
        await mountMenu(groups, null);
        const options = [...document.querySelectorAll<HTMLElement>("[role='option']")];
        expect(options.map((option) => option.querySelector<HTMLImageElement>("[data-suggestion-menu-image]")?.getAttribute("src") ?? null)).toEqual(["/img/happy.png", null]);
        expect(options.map((option) => option.classList.contains("nb-ui-menu-item--image"))).toEqual([true, true]);
        expect(options.map((option) => option.querySelectorAll(".nb-ui-menu-item__icon").length)).toEqual([1, 1]);
        expect(options[0]?.textContent?.replace(/\s+/g, "")).toBe("开心星璃");
    });
});

describe("SuggestionMenu 的属性与碰撞边界", () => {
    const rectOf = (element: Element, top: number, bottom: number): void => {
        element.getBoundingClientRect = () => new DOMRect(0, top, 400, bottom - top);
    };

    it("class、data-* 与监听落在外框上，组件自己的按下处理照常", async () => {
        const anchor = document.createElement("div");
        document.body.append(anchor);
        let pressed = 0;
        mounted.push(mount(SuggestionMenu, {
            props: {id: "menu", groups: GROUPS, activeId: null, anchor},
            attrs: {"class": "host-menu", "data-host-menu": "slash", "onMousedown": () => (pressed += 1)},
            attachTo: document.body,
        }));
        await flushPromises();
        const frame = document.querySelector<HTMLElement>("[data-suggestion-menu]")!;
        expect(frame.getAttribute("data-host-menu")).toBe("slash");
        expect(frame.classList).toContain("host-menu");
        expect(frame.classList).toContain("nb-ui-menu-surface");
        const down = new MouseEvent("mousedown", {bubbles: true, cancelable: true});
        frame.dispatchEvent(down);
        expect(pressed).toBe(1);
        expect(down.defaultPrevented, "按在外框上不夺走输入处的焦点").toBe(true);
    });

    it("auto 方向按边界的上下沿翻转，不按整个窗口", async () => {
        const anchor = document.createElement("div");
        const boundary = document.createElement("div");
        document.body.append(anchor, boundary);
        // 窗口里锚点下方还很宽，边界里只剩 40px、上方有 260px。
        rectOf(anchor, 300, 320);
        rectOf(boundary, 40, 360);
        const wrapper = mount(SuggestionMenu, {props: {id: "menu", groups: GROUPS, activeId: null, anchor}, attachTo: document.body});
        mounted.push(wrapper);
        const side = (): string | null => document.querySelector("[data-suggestion-menu]")?.getAttribute("data-side") ?? null;
        await vi.waitFor(() => expect(side()).toBe("bottom"));
        await wrapper.setProps({collisionBoundary: boundary});
        await vi.waitFor(() => expect(side()).toBe("top"));
    });
});

describe("SuggestionMenu 行的结构", () => {
    const TIMES: SuggestionMenuGroup[] = [{id: "t", items: [
        {id: "t1", label: "之后 · 某一拍", description: "第 3 章 · 星瑾回到家", activeHint: "↵"},
        {id: "t2", label: "同一天", description: "与前一拍同日"},
        {id: "t3", label: "禁用项", description: "没有可参照的拍", disabled: true},
    ]}];

    async function mountWith(groups: readonly SuggestionMenuGroup[], activeId: string | null, slots: Record<string, unknown> = {}): Promise<VueWrapper> {
        const anchor = document.createElement("div");
        document.body.append(anchor);
        const wrapper = mount(SuggestionMenu, {props: {id: "menu", groups, activeId, anchor}, slots: slots as never, attachTo: document.body});
        mounted.push(wrapper);
        await flushPromises();
        return wrapper;
    }

    it("说明画在名称下面，选项用 aria-describedby 指向它，禁用项也有", async () => {
        await mountWith(TIMES, "t1");
        for (const option of document.querySelectorAll<HTMLElement>("[role='option']")) {
            const describedBy = option.getAttribute("aria-describedby");
            expect(describedBy, option.textContent ?? "").not.toBeNull();
            const description = document.getElementById(describedBy!);
            expect(description?.textContent).toBe(option.textContent?.includes("之后") ? "第 3 章 · 星瑾回到家" : option.textContent?.includes("同一天") ? "与前一拍同日" : "没有可参照的拍");
        }
    });

    it("项 id 带空格时，aria-describedby 仍指得到说明", async () => {
        const groups = [{id: "g", items: [{id: "正文/第 1 章.md", label: "第 1 章", description: "开场"}]}];
        const anchor = document.createElement("div");
        document.body.append(anchor);
        mounted.push(mount(SuggestionMenu, {props: {id: "menu", groups, activeId: null, anchor}, attachTo: document.body}));
        await flushPromises();
        const describedBy = document.querySelector("[role='option']")!.getAttribute("aria-describedby")!;
        expect(document.getElementById(describedBy)?.textContent).toBe("开场");
    });

    it("没有说明的项不写 aria-describedby", async () => {
        await mountWith(GROUPS, "a1");
        expect(document.querySelector("[role='option'][aria-describedby]")).toBeNull();
    });

    it("键帽只在当前行画，每行都留着这一列，读屏不读", async () => {
        const wrapper = await mountWith(TIMES, "t1");
        const columns = [...document.querySelectorAll<HTMLElement>("[data-suggestion-menu-active-hint]")];
        expect(columns).toHaveLength(3);
        expect(columns.every((column) => column.getAttribute("aria-hidden") === "true")).toBe(true);
        // 每行都有键帽占宽度，只有当前行看得见。
        const shown = () => columns.map((column) => (column.querySelector<HTMLElement>("kbd")!.style.visibility === "hidden" ? "" : column.textContent?.trim()));
        expect(shown()).toEqual(["↵", "", ""]);
        await wrapper.setProps({activeId: "t2"});
        expect(shown()).toEqual(["", "", ""]);
    });

    it("没有项带 activeHint 时不留这一列", async () => {
        await mountWith(GROUPS, "a1");
        expect(document.querySelector("[data-suggestion-menu-active-hint]")).toBeNull();
    });

    it("item-label 插槽替换名称格，拿到项与是否当前行", async () => {
        await mountWith(TIMES, "t2", {"item-label": (scope: {item: {label: string}; active: boolean}) => `<<${scope.item.label}${scope.active ? "·当前" : ""}>>`});
        const texts = [...document.querySelectorAll("[role='option']")].map((option) => option.textContent ?? "");
        expect(texts[0]).toContain("<<之后 · 某一拍>>");
        expect(texts[1]).toContain("<<同一天·当前>>");
    });

    it("行内插槽里的按钮按下不移走输入处的焦点，header 里的照常接收", async () => {
        await mountWith(TIMES, "t1", {
            "item-label": () => h("button", {"data-in-row": ""}, "开始"),
            header: () => h("input", {"data-in-header": ""}),
        });
        const inRow = new MouseEvent("mousedown", {bubbles: true, cancelable: true});
        document.querySelector("[data-in-row]")!.dispatchEvent(inRow);
        expect(inRow.defaultPrevented).toBe(true);
        const inHeader = new MouseEvent("mousedown", {bubbles: true, cancelable: true});
        document.querySelector("[data-in-header]")!.dispatchEvent(inHeader);
        expect(inHeader.defaultPrevented).toBe(false);
    });
});
