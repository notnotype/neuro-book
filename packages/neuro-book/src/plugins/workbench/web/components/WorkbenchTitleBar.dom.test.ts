/**
 * WorkbenchTitleBar（同名 .md）：菜单选择发 run（禁用项不发）、搜索、布局按钮、项目切换；F10 聚焦菜单入口，菜单关着时
 * Escape 把焦点还给之前的位置。真实的 nb-ui 菜单组件；浮层与键盘漫游在真实 Chrome 里由 `e2e/workbench-shell.e2e.ts` 验收。
 */

import {mount} from "@vue/test-utils";
import {describe, expect, it, vi} from "vitest";
import {defineComponent, h, markRaw, nextTick} from "vue";

import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {workbenchTestText} from "../../testing/text";
import {workbenchCatalogs} from "../text";

import type {StripEntry} from "../items/registry";
import type {MenuGroup} from "../titlebar/menu-model";
import WorkbenchTitleBar from "./WorkbenchTitleBar.vue";

const menus: MenuGroup[] = [
    {id: "edit", label: "编辑", sections: [[
        {id: "nbook.edit.undo", command: "nbook.edit.undo", args: {}, label: "撤销", enabled: true, reason: null, shortcut: null, checked: null, context: null, icon: null, placement: "inline"},
        {id: "nbook.edit.redo", command: "nbook.edit.redo", args: {}, label: "重做", enabled: false, reason: "没有活动的编辑器", shortcut: null, checked: null, context: null, icon: null, placement: "inline"},
    ]]},
    {id: "view", label: "视图", sections: [[{id: "nbook.view.set-part-hidden sidebar", command: "nbook.view.set-part-hidden", args: {part: "sidebar"}, label: "侧栏", enabled: true, reason: null, shortcut: null, checked: true, context: null, icon: null, placement: "inline"}]]},
];
const layout = {sidebar: {pressed: true, disabled: false}, panel: {pressed: false, disabled: false}, auxiliarybar: {pressed: false, disabled: true}};

/** 测量层之外每个能点的元素都在某个 `data-desktop-nodrag` 组里，组不超过三个。 */
function expectGrouped(root: Element): void {
    const controls = [...root.querySelectorAll("button, [role=menuitem], [role=radio]")].filter((element) => element.closest("[inert]") === null);
    expect(controls.length).toBeGreaterThan(0);
    expect(controls.filter((element) => element.closest("[data-desktop-nodrag]") === null)).toEqual([]);
    expect(root.querySelectorAll("[data-desktop-nodrag]").length).toBeLessThanOrEqual(3);
}

function mountBar(project: string | null = "雾港", shelf: string | null = null) {
    return mount(WorkbenchTitleBar, {props: {project, menus, searchShortcut: "Ctrl+Shift+P", layout, items: [], shelf}, global: {provide: provideText(workbenchTestText("zh-CN"))}, attachTo: document.body});
}

describe("WorkbenchTitleBar", () => {
    it("搜索按钮名字带快捷键并发 search；布局按钮带按下态与禁用，点击发 toggle-part", async () => {
        const wrapper = mountBar();
        const search = wrapper.get("[data-titlebar-search]");
        expect(search.attributes("aria-label")).toBe("搜索命令（Ctrl+Shift+P）");
        await search.trigger("click");
        expect(wrapper.emitted("search")).toHaveLength(1);
        expect(wrapper.get('[data-titlebar-layout="sidebar"]').attributes("aria-pressed")).toBe("true");
        expect(wrapper.get('[data-titlebar-layout="panel"]').attributes("aria-pressed")).toBe("false");
        expect(wrapper.get('[data-titlebar-layout="auxiliarybar"]').attributes("disabled")).toBeDefined();
        await wrapper.get('[data-titlebar-layout="panel"]').trigger("click");
        expect(wrapper.emitted("toggle-part")).toEqual([["panel"]]);
        wrapper.unmount();
    });

    it("搜索与项目切换的名字是整句：中文用全角标点，英文用半角；切换语言后原地换", async () => {
        const engine = createHostTextEngine({locale: "zh-CN", strict: true});
        engine.register("nbook.workbench", workbenchCatalogs.catalogs, workbenchCatalogs.source);
        const wrapper = mount(WorkbenchTitleBar, {props: {project: "雾港", menus, searchShortcut: "Ctrl+Shift+P", layout, items: []}, global: {provide: provideText(engine.port)}, attachTo: document.body});
        expect(wrapper.get("[data-titlebar-search]").attributes("aria-label")).toBe("搜索命令（Ctrl+Shift+P）");
        expect(wrapper.get("[data-titlebar-project]").attributes("aria-label")).toBe("项目：雾港");
        engine.setLocale("en-US");
        await nextTick();
        expect(wrapper.get("[data-titlebar-search]").attributes("aria-label")).toBe("Search commands (Ctrl+Shift+P)");
        expect(wrapper.get("[data-titlebar-project]").attributes("aria-label")).toBe("Project: 雾港");
        await wrapper.setProps({searchShortcut: null});
        expect(wrapper.get("[data-titlebar-search]").attributes("aria-label")).toBe("Search commands");
        wrapper.unmount();
    });

    it("左组依次是横排标志、书名、短分隔与菜单入口；书名按钮带一本小书", () => {
        const wrapper = mountBar();
        const start = wrapper.get(".workbench-titlebar__start").element;
        const order = [...start.querySelectorAll("[role=img][aria-label=NeuroBook], [data-titlebar-project], .workbench-titlebar__divider, [data-titlebar-menu-entry]")];
        expect(order.map((element) => element.getAttribute("data-titlebar-project") !== null ? "project" : element.classList.contains("workbench-titlebar__divider") ? "divider" : element.hasAttribute("data-titlebar-menu-entry") ? "menu" : "brand")).toEqual(["brand", "project", "divider", "menu"]);
        expect(wrapper.get("[data-titlebar-project]").text()).toBe("雾港");
        expect(wrapper.find("[data-titlebar-project] [data-titlebar-book]").exists()).toBe(true);
        expect(wrapper.get(".workbench-titlebar__end").find("[data-titlebar-project]").exists()).toBe(false);
        wrapper.unmount();
    });

    it("根上声明它就是页面自己的标题栏（桌面窗口外框的合同，宿主据此不画后备标题栏）", () => {
        const wrapper = mountBar();
        expect(wrapper.get("[data-workbench-titlebar]").attributes()).toHaveProperty("data-desktop-titlebar");
        wrapper.unmount();
    });

    it.each(["scene", "ide"] as const)("%s 模式：点书名发 open-book，不出菜单；书名、颜色与窗口开合取贡献方交来的，书取出去时小书的位置空着", async (mode) => {
        const wrapper = mountBar();
        await wrapper.setProps({mode, book: {title: "雾港旧事", color: "#b8423a", open: false, out: false}});
        const button = wrapper.get("[data-titlebar-project]");
        expect(button.text()).toBe("雾港旧事");
        expect(button.attributes("aria-expanded")).toBe("false");
        await button.trigger("click");
        expect(wrapper.emitted("open-book")).toHaveLength(1);
        expect(document.querySelector("[role=menu]")).toBeNull();
        await wrapper.setProps({book: {title: "雾港旧事", color: "#b8423a", open: true, out: true}});
        expect(button.attributes("aria-expanded")).toBe("true");
        expect(button.get("[data-titlebar-book]").classes()).toContain("titlebar-book__cover--out");
        wrapper.unmount();
    });

    it.each(["scene", "ide"] as const)("%s 模式没有打开作品：左上角是“打开项目…”，点了发 open-project", async (mode) => {
        const wrapper = mountBar(null);
        await wrapper.setProps({mode});
        const button = wrapper.get("[data-titlebar-project]");
        expect(button.text()).toBe("打开项目…");
        await button.trigger("click");
        expect(wrapper.emitted("open-project")).toHaveLength(1);
        expect(wrapper.emitted("open-book")).toBeUndefined();
        wrapper.unmount();
    });

    it("有“回到书架”命令时标志是可聚焦的按钮，名字是命令标题，点了发 back-to-shelf；按下后挪开超过 4px 再松开不算点击", async () => {
        const wrapper = mountBar("雾港", "回到书架");
        const brand = wrapper.get("button[data-titlebar-brand]");
        expect(brand.attributes("aria-label")).toBe("回到书架");
        expect(brand.attributes("tabindex")).toBeUndefined();
        await brand.trigger("pointerdown", {clientX: 10, clientY: 10});
        await brand.trigger("click", {clientX: 11, clientY: 12, detail: 1});
        expect(wrapper.emitted("back-to-shelf")).toHaveLength(1);
        await brand.trigger("pointerdown", {clientX: 10, clientY: 10});
        await brand.trigger("click", {clientX: 30, clientY: 10, detail: 1});
        expect(wrapper.emitted("back-to-shelf")).toHaveLength(1);
        // 键盘触发的点击（detail 为 0）照常。
        await brand.trigger("click", {detail: 0});
        expect(wrapper.emitted("back-to-shelf")).toHaveLength(2);
        wrapper.unmount();
    });

    it("没有作品但有“回到书架”命令：项目切换仍是单个“打开项目…”按钮，回书架经标志", async () => {
        const wrapper = mountBar(null, "回到书架");
        await wrapper.get("[data-titlebar-project]").trigger("click");
        expect(wrapper.emitted("open-project")).toHaveLength(1);
        await wrapper.get("button[data-titlebar-brand]").trigger("click", {detail: 0});
        expect(wrapper.emitted("back-to-shelf")).toHaveLength(1);
        wrapper.unmount();
    });

    it("没有“回到书架”命令（没装书架插件）时标志只是图案，不是按钮", () => {
        const wrapper = mountBar("雾港", null);
        expect(wrapper.find("button[data-titlebar-brand]").exists()).toBe(false);
        expect(wrapper.find("[data-titlebar-brand]").exists()).toBe(true);
        wrapper.unmount();
    });

    it("控件都收在至多三组里：桌面窗口一组只划一个不可拖动矩形（browser-host 的“窗口外框”）", () => {
        const wrapper = mountBar("雾港", "回到书架");
        expectGrouped(wrapper.element);
        wrapper.unmount();
    });

    it("F10 聚焦第一组菜单；菜单关着时 Escape 把焦点还给按 F10 之前的元素；Alt 与别的键一起按不算", async () => {
        const outside = document.createElement("button");
        document.body.append(outside);
        outside.focus();
        const wrapper = mountBar();
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "F10", bubbles: true}));
        await nextTick();
        expect(document.activeElement?.textContent?.trim()).toBe("编辑");
        (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await nextTick();
        await nextTick();
        expect(document.activeElement).toBe(outside);

        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Alt", altKey: true, bubbles: true}));
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowUp", altKey: true, bubbles: true}));
        window.dispatchEvent(new KeyboardEvent("keyup", {key: "Alt", bubbles: true}));
        expect(document.activeElement).toBe(outside);
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Alt", altKey: true, bubbles: true}));
        window.dispatchEvent(new KeyboardEvent("keyup", {key: "Alt", bubbles: true}));
        expect(document.activeElement?.textContent?.trim()).toBe("编辑");
        wrapper.unmount();
        outside.remove();
    });

    it("选中菜单项：命令等菜单收完、焦点交还之后才执行，命令里放焦点不会被菜单的善后抢走", async () => {
        const outside = document.createElement("button");
        document.body.append(outside);
        outside.focus();
        const ran: Array<{command: string; focus: Element | null}> = [];
        const wrapper = mount(WorkbenchTitleBar, {
            props: {project: "雾港", menus, searchShortcut: null, layout, items: [], onRun: (command: string) => void ran.push({command, focus: document.activeElement})},
            global: {provide: provideText(workbenchTestText("zh-CN"))},
            attachTo: document.body,
        });
        const trigger = [...document.querySelectorAll<HTMLElement>("[data-workbench-titlebar] [role='menuitem']")].find((node) => node.textContent?.trim() === "编辑")!;
        trigger.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0, pointerType: "mouse"}));
        await vi.waitFor(() => expect(document.querySelector("[role='menu'] [role='menuitem']")).not.toBeNull());
        const item = (label: string): HTMLElement => [...document.querySelectorAll<HTMLElement>("[role='menu'] [role='menuitem']")].find((node) => node.textContent?.includes(label) === true)!;
        item("撤销").click();
        await vi.waitFor(() => expect(ran).toHaveLength(1));
        // 执行时菜单已收、焦点已回到菜单入口（不在菜单项上）：命令里再放焦点，没有后续的善后来抢。
        expect(ran[0]!.command).toBe("nbook.edit.undo");
        expect(ran[0]!.focus).toBe(trigger);
        expect(document.querySelector("[role='menu']")).toBeNull();
        wrapper.unmount();
        outside.remove();
    });

    it("F10 之后焦点挪到搜索按钮再按 Escape：不还焦点；点了标题栏之外的地方后会话结束，回到入口按 Escape 也不还", async () => {
        const outside = document.createElement("button");
        const elsewhere = document.createElement("button");
        document.body.append(outside, elsewhere);
        outside.focus();
        const wrapper = mountBar();
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "F10", bubbles: true}));
        await nextTick();
        const search = wrapper.get("[data-titlebar-search]").element as HTMLElement;
        search.focus();
        search.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await nextTick();
        await nextTick();
        expect(document.activeElement).toBe(search);

        window.dispatchEvent(new KeyboardEvent("keydown", {key: "F10", bubbles: true}));
        await nextTick();
        elsewhere.focus();
        (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        const entry = wrapper.get("[data-titlebar-menu-entry]").element.querySelector<HTMLElement>("[role='menuitem']");
        entry?.focus();
        entry?.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await nextTick();
        await nextTick();
        expect(document.activeElement).toBe(entry);
        wrapper.unmount();
        outside.remove();
        elsewhere.remove();
    });

    it("会话开始时焦点在原生输入框：根上带 data-titlebar-native-editing；编辑器区里的 textarea 不算；会话结束后去掉", async () => {
        const input = document.createElement("input");
        const area = document.createElement("div");
        area.setAttribute("data-editor-group", "");
        const inner = document.createElement("textarea");
        area.append(inner);
        document.body.append(input, area);
        const wrapper = mountBar();
        input.focus();
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "F10", bubbles: true}));
        await nextTick();
        expect(wrapper.get("[data-workbench-titlebar]").attributes("data-titlebar-native-editing")).toBe("");
        (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await nextTick();
        await nextTick();
        expect(document.activeElement).toBe(input);
        expect(wrapper.get("[data-workbench-titlebar]").attributes("data-titlebar-native-editing")).toBeUndefined();

        inner.focus();
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "F10", bubbles: true}));
        await nextTick();
        expect(wrapper.get("[data-workbench-titlebar]").attributes("data-titlebar-native-editing")).toBeUndefined();
        wrapper.unmount();
        input.remove();
        area.remove();
    });

    describe("场景模式（顶栏方案 A + 无底槽浮纸 ViewSwitch + 6 景全展/整收下拉）", () => {
        const scenes = [
            {id: "nbook.scene.writing", title: "写作", icon: "i-lucide-feather"},
            {id: "nbook.scene.canon", title: "设定", icon: "i-lucide-book-marked"},
            {id: "nbook.scene.causal", title: "因果", icon: "i-lucide-network"},
            {id: "nbook.scene.arrange", title: "编排", icon: "i-lucide-columns-3"},
            {id: "nbook.scene.agent", title: "Agent", icon: "i-lucide-sparkles"},
            {id: "nbook.scene.roleplay", title: "扮演", icon: "i-lucide-drama"},
        ];
        const action = {id: "pending", title: "待处理", icon: "i-lucide-circle-alert", pressed: false, badge: 3, dot: false, disabledReason: null};
        const line: StripEntry = {id: "nbook.canon.pinned-line", title: "故事线", alignment: "left", order: 10, priority: 50, command: {id: "nbook.canon.unpin-line", args: {}}, dismisses: true, text: "在看「回溯以后」", tooltip: null, state: "warning", icon: {name: "i-lucide-git-branch", spin: false, muted: false}, hover: null, disabledReason: null};
        const MockAvatar = markRaw(defineComponent({
            name: "MockAccountAvatar",
            props: {placement: {type: String, default: "header"}},
            setup: (props) => () => h("button", {type: "button", "data-account-avatar": "", "data-placement": props.placement, "aria-label": "登录 NeuroBook"}, "夏"),
        }));
        const mountScene = (extra: Record<string, unknown> = {}) => mount(WorkbenchTitleBar, {
            props: {project: "星瑕", menus, searchShortcut: null, layout, items: [line], shelf: "回到书架", mode: "scene" as const, scenes, activeSceneId: "nbook.scene.writing", sceneActions: [action], appearance: "light" as const, settings: {open: false}, account: MockAvatar, ...extra},
            global: {provide: provideText(workbenchTestText("zh-CN"))},
            attachTo: document.body,
        });

        it("场景模式的控件也都收在至多三组里，且使用无底槽 ViewSwitch（0 处 SegmentedControl）", () => {
            const wrapper = mountScene();
            expectGrouped(wrapper.element);
            // 选中项挂无底槽浮纸 `.nb-ui-plate`，标签带 `.nb-ui-bold-stable` 预占粗体宽
            const activeScene = wrapper.get('[data-testid="scene-nbook.scene.writing"]');
            expect(activeScene.classes()).toContain("nb-ui-plate");
            expect(activeScene.find(".nb-ui-bold-stable").exists()).toBe(true);
            const activeMode = wrapper.get('[data-testid="mode-scene"]');
            expect(activeMode.classes()).toContain("nb-ui-plate");
            expect(activeMode.find(".nb-ui-bold-stable").exists()).toBe(true);
            wrapper.unmount();
        });

        it("场景顶栏右端次序为「动作｜场景/IDE｜日夜、齿轮、头像」，齿轮紧挨头像左边，头像在 nodrag 组内；账户未启用时照常无头像", async () => {
            const wrapper = mountScene();
            expect(wrapper.find("[data-titlebar-scene-sidebar]").exists()).toBe(false);
            expectGrouped(wrapper.element);
            const end = wrapper.get(".scene-bar__end").element;
            const ordered = [...end.querySelectorAll("[data-titlebar-scene-action], [data-titlebar-mode-switch], [data-titlebar-appearance], [data-titlebar-settings], [data-account-avatar]")].map((el) =>
                el.hasAttribute("data-titlebar-scene-action") ? "action"
                    : el.hasAttribute("data-titlebar-mode-switch") ? "mode"
                        : el.hasAttribute("data-titlebar-appearance") ? "appearance"
                            : el.hasAttribute("data-titlebar-settings") ? "settings"
                                : "avatar",
            );
            expect(ordered).toEqual(["action", "mode", "appearance", "settings", "avatar"]);
            const gear = wrapper.get("[data-titlebar-settings]");
            expect(wrapper.get("[data-titlebar-appearance]").element.nextElementSibling).toBe(gear.element);
            expect(gear.element.nextElementSibling?.querySelector("[data-account-avatar]")).not.toBeNull();
            expect(wrapper.get("[data-account-avatar]").attributes("data-placement")).toBe("titlebar");
            expect(gear.attributes()).toMatchObject({"aria-label": "软件设置", "aria-pressed": "false", "data-nb-target": "workbench.titlebar", "data-nb-key": "settings"});
            await gear.trigger("click");
            expect(wrapper.emitted("toggle-settings")).toHaveLength(1);
            await wrapper.setProps({settings: {open: true}});
            expect(gear.attributes("aria-pressed")).toBe("true");
            const entry = wrapper.get("[data-titlebar-menu-entry]");
            await entry.trigger("keydown", {key: "Enter"});
            await vi.waitFor(() => expect(document.querySelector("[role=menu]")).not.toBeNull());
            const items = [...document.querySelectorAll<HTMLElement>("[role=menu] [role=menuitem]")];
            expect(items.map((item) => item.textContent?.trim())).toEqual(["编辑", "视图", "软件设置"]);
            items.find((item) => item.textContent?.trim() === "软件设置")!.click();
            await vi.waitFor(() => expect(wrapper.emitted("toggle-settings")).toHaveLength(2));

            await wrapper.setProps({account: null});
            expect(wrapper.find("[data-account-avatar]").exists()).toBe(false);
            expect(wrapper.find("[data-titlebar-settings]").exists()).toBe(true);
            wrapper.unmount();
        });

        it("IDE 模式的标题栏右端次序为「布局｜场景/IDE｜日夜、齿轮（及隐藏活动栏时传入的头像）」；未传头像时不画；没有设置插件时没有齿轮", async () => {
            const wrapper = mountScene({mode: "ide", account: null});
            expect(wrapper.find("[data-account-avatar]").exists()).toBe(false);
            const end = wrapper.get(".workbench-titlebar__end").element;
            const ordered = [...end.querySelectorAll("[data-titlebar-layout='sidebar'], [data-titlebar-mode-switch], [data-titlebar-appearance], [data-titlebar-settings]")].map((el) =>
                el.hasAttribute("data-titlebar-layout") ? "layout"
                    : el.hasAttribute("data-titlebar-mode-switch") ? "mode"
                        : el.hasAttribute("data-titlebar-appearance") ? "appearance"
                            : "settings",
            );
            expect(ordered).toEqual(["layout", "mode", "appearance", "settings"]);
            const gear = wrapper.get("[data-titlebar-settings]");
            expect(wrapper.get("[data-titlebar-appearance]").element.nextElementSibling).toBe(gear.element);
            await gear.trigger("click");
            expect(wrapper.emitted("toggle-settings")).toHaveLength(1);
            await wrapper.get("[data-titlebar-appearance]").trigger("click");
            expect(wrapper.emitted("set-appearance")).toEqual([["dark"]]);

            // IDE 活动栏隐藏时由宿主传入 account：头像画在齿轮右边最右端。
            await wrapper.setProps({account: MockAvatar});
            expect(gear.element.nextElementSibling?.querySelector("[data-account-avatar]")).not.toBeNull();
            expect(wrapper.get("[data-account-avatar]").attributes("data-placement")).toBe("titlebar");
            expectGrouped(wrapper.element);

            for (const mode of ["ide", "scene"] as const) {
                await wrapper.setProps({mode, settings: null});
                expect(wrapper.find("[data-titlebar-settings]").exists()).toBe(false);
            }
            wrapper.unmount();
        });

        it("最窄档（390px）先收作品名、前置条目与场景动作进 ☰，设置齿轮与头像都留着", async () => {
            const WorkbenchSceneBar = (await import("./WorkbenchSceneBar.vue")).default;
            const wrapper = mount(WorkbenchSceneBar, {
                props: {width: 390, project: "星瑕", scenes, activeSceneId: "nbook.scene.writing", actions: [action], leading: [line], appearance: "light", settings: {open: false}, account: MockAvatar, menuItems: [{id: "settings", label: "软件设置"}]},
                global: {provide: provideText(workbenchTestText("zh-CN"))},
                attachTo: document.body,
            });
            expect(wrapper.get("[data-scene-tier]").attributes("data-scene-tier")).toBe("narrow");
            expect(wrapper.find("[data-titlebar-scene-action]").exists()).toBe(false);
            expect(wrapper.find("[data-titlebar-appearance]").exists()).toBe(true);
            expect(wrapper.find("[data-titlebar-settings]").exists()).toBe(true);
            expect(wrapper.find("[data-account-avatar]").exists()).toBe(true);
            wrapper.unmount();
        });

        it("6 景（含扮演）宽够时全部平铺展开，不再把第 6 景孤零零藏进“更多”", async () => {
            const wrapper = mountScene();
            expect(wrapper.findAll("[data-titlebar-scene-switch] [role=radio]").map((item) => item.text())).toEqual(["写作", "设定", "因果", "编排", "Agent", "扮演"]);
            expect(wrapper.find("[data-titlebar-scenes-more]").exists()).toBe(false);
            await wrapper.get('[data-testid="scene-nbook.scene.roleplay"]').trigger("click");
            expect(wrapper.emitted("select-scene")).toEqual([["nbook.scene.roleplay"]]);
            // 再加第 7 景（未测量宽按宽屏画）：依然完整平铺，无“...”溢出按钮
            await wrapper.setProps({scenes: [...scenes, {id: "acme.scene.timeline", title: "时间线", icon: "i-lucide-clock"}]});
            expect(wrapper.findAll("[data-titlebar-scene-switch] [role=radio]")).toHaveLength(7);
            expect(wrapper.find("[data-titlebar-scenes-more]").exists()).toBe(false);
            wrapper.unmount();
        });

        it("窄于 1020px 时整排场景优雅收敛为单个「当前场景 ▾」下拉选择器，选中场景发 select-scene", async () => {
            const WorkbenchSceneBar = (await import("./WorkbenchSceneBar.vue")).default;
            const wrapper = mount(WorkbenchSceneBar, {
                props: {width: 920, project: "星瑕", scenes, activeSceneId: "nbook.scene.writing", actions: [action], leading: [line], appearance: "light", menuItems: [{id: "settings", label: "软件设置"}]},
                global: {provide: provideText(workbenchTestText("zh-CN"))},
                attachTo: document.body,
            });
            expect(wrapper.find("[data-titlebar-scene-switch]").exists()).toBe(false);
            const dropdown = wrapper.get("[data-titlebar-scene-dropdown]");
            expect(dropdown.text()).toContain("写作");
            expect(wrapper.get("[data-titlebar-project]").text()).toContain("星瑕");
            expect(wrapper.get('[data-titlebar-leading="nbook.canon.pinned-line"]').text()).toContain("回溯以后");

            // 放宽到 1020px：6 景完整平铺展开
            await wrapper.setProps({width: 1020});
            expect(wrapper.find("[data-titlebar-scene-dropdown]").exists()).toBe(false);
            expect(wrapper.findAll("[data-titlebar-scene-switch] [role=radio]").map((item) => item.text())).toEqual(["写作", "设定", "因果", "编排", "Agent", "扮演"]);
            wrapper.unmount();
        });

        it("右侧：动作带计数与按下态，不可用时写原因；明暗按钮发相反的那一个；“IDE”发 set-mode 且 IDE 模式同样用 ViewSwitch", async () => {
            const wrapper = mountScene();
            const button = wrapper.get('[data-titlebar-scene-action="pending"]');
            expect(button.attributes("aria-label")).toBe("待处理 3");
            expect(button.attributes("aria-pressed")).toBe("false");
            expect(button.get("[data-scene-action-badge]").text()).toBe("3");
            await button.trigger("click");
            expect(wrapper.emitted("run-scene-action")).toEqual([["pending"]]);
            await wrapper.setProps({sceneActions: [{...action, pressed: null, badge: null, dot: true, disabledReason: "还没打开作品"}]});
            const disabled = wrapper.get('[data-titlebar-scene-action="pending"]');
            expect(disabled.attributes("disabled")).toBeDefined();
            expect(disabled.attributes("title")).toBe("还没打开作品");
            expect(disabled.attributes("aria-pressed")).toBeUndefined();
            expect(disabled.find("[data-scene-action-dot]").exists()).toBe(true);

            await wrapper.get("[data-titlebar-appearance]").trigger("click");
            await wrapper.setProps({appearance: "dark"});
            await wrapper.get("[data-titlebar-appearance]").trigger("click");
            expect(wrapper.emitted("set-appearance")).toEqual([["dark"], ["light"]]);
            await wrapper.get('[data-testid="mode-ide"]').trigger("click");
            expect(wrapper.emitted("set-mode")).toEqual([["ide"]]);

            // 切到 IDE 模式：模式切换仍为无底槽 ViewSwitch，且 `IDE` 挂 `.nb-ui-plate`
            await wrapper.setProps({mode: "ide"});
            expect(wrapper.get('[data-testid="mode-ide"]').classes()).toContain("nb-ui-plate");
            wrapper.unmount();
        });

        it("左侧：作品名干净置首，固定看着的线写出线名、点了发 run-item，换到 IDE 模式后不画", async () => {
            const wrapper = mountScene();
            const capsule = wrapper.get('[data-titlebar-leading="nbook.canon.pinned-line"]');
            expect(capsule.attributes("aria-label")).toBe("故事线：在看「回溯以后」");
            await capsule.trigger("click");
            expect(wrapper.emitted("run-item")).toEqual([["nbook.canon.pinned-line"]]);
            await wrapper.setProps({mode: "ide"});
            expect(wrapper.find("[data-titlebar-leading]").exists()).toBe(false);
            expect(wrapper.text()).not.toContain("回溯以后");
            wrapper.unmount();
        });

        it("☰ 是场景模式的菜单入口：F10 聚焦它，打开后是各组菜单与软件设置", async () => {
            const wrapper = mountScene();
            window.dispatchEvent(new KeyboardEvent("keydown", {key: "F10", bubbles: true}));
            await nextTick();
            const entry = wrapper.get("[data-titlebar-menu-entry]");
            expect(document.activeElement).toBe(entry.element);
            await entry.trigger("keydown", {key: "Enter"});
            await vi.waitFor(() => expect(document.querySelector("[role=menu]")).not.toBeNull());
            expect([...document.querySelectorAll("[role=menu] [role=menuitem]")].map((item) => item.textContent?.trim())).toEqual(["编辑", "视图", "软件设置"]);
            wrapper.unmount();
        });

        it("别的 Bot 等你处理时顶栏只亮一枚安静的状态点，不写 Bot 名，点击发 focus-waiting-bot，且落在不可拖动控件组内", async () => {
            const wrapper = mountScene();
            expect(wrapper.find("[data-titlebar-bot-waiting]").exists()).toBe(false);
            await wrapper.setProps({botWaiting: true});
            const dot = wrapper.get("[data-titlebar-bot-waiting]");
            expect(dot.attributes("aria-label")).toBe("有别的 Bot 在等你处理");
            expect(dot.text().trim()).toBe("");
            expectGrouped(wrapper.element);
            await dot.trigger("click");
            expect(wrapper.emitted("focus-waiting-bot")).toHaveLength(1);
            await wrapper.setProps({mode: "ide"});
            const ideDot = wrapper.get("[data-titlebar-bot-waiting]");
            expectGrouped(wrapper.element);
            await ideDot.trigger("click");
            expect(wrapper.emitted("focus-waiting-bot")).toHaveLength(2);
            wrapper.unmount();
        });
    });
});
