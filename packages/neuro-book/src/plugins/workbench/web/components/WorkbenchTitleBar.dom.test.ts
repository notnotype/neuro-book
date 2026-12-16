/**
 * WorkbenchTitleBar（同名 .md）：菜单选择发 run（禁用项不发）、搜索、布局按钮、项目切换；F10 聚焦菜单入口，菜单关着时
 * Escape 把焦点还给之前的位置。真实的 nb-ui 菜单组件；浮层与键盘漫游在真实 Chrome 里由 `e2e/workbench-shell.e2e.ts` 验收。
 */

import {mount} from "@vue/test-utils";
import {describe, expect, it, vi} from "vitest";
import {nextTick} from "vue";

import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {workbenchTestText} from "../../testing/text";
import {workbenchCatalogs} from "../text";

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

    it("左组依次是横排标志、项目切换、短分隔与菜单入口；项目切换带书本图标与显示名", () => {
        const wrapper = mountBar();
        const start = wrapper.get(".workbench-titlebar__start").element;
        const order = [...start.querySelectorAll("[role=img][aria-label=NeuroBook], [data-titlebar-project], .workbench-titlebar__divider, [data-titlebar-menu-entry]")];
        expect(order.map((element) => element.getAttribute("data-titlebar-project") !== null ? "project" : element.classList.contains("workbench-titlebar__divider") ? "divider" : element.hasAttribute("data-titlebar-menu-entry") ? "menu" : "brand")).toEqual(["brand", "project", "divider", "menu"]);
        expect(wrapper.get("[data-titlebar-project]").text()).toBe("雾港");
        expect(wrapper.find("[data-titlebar-project] .i-lucide-book-open").exists()).toBe(true);
        expect(wrapper.get(".workbench-titlebar__end").find("[data-titlebar-project]").exists()).toBe(false);
        wrapper.unmount();
    });

    it("根上声明它就是页面自己的标题栏（桌面窗口外框的合同，宿主据此不画后备标题栏）", () => {
        const wrapper = mountBar();
        expect(wrapper.get("[data-workbench-titlebar]").attributes()).toHaveProperty("data-desktop-titlebar");
        wrapper.unmount();
    });

    it("没有项目时项目切换直接发 open-project", async () => {
        const wrapper = mountBar(null);
        await wrapper.get("[data-titlebar-project]").trigger("click");
        expect(wrapper.emitted("open-project")).toHaveLength(1);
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

    it("场景模式渲染 workbench.scenes 场景条与右侧双维开关，点击发出 select-scene / set-mode 与场景快捷事件；超出 5 个自动收敛进溢出菜单", async () => {
        const scenes = [
            {id: "nbook.scene.writing", title: "写作", icon: "i-lucide-feather", description: "专注正文"},
            {id: "nbook.scene.canon", title: "设定", icon: "i-lucide-book-marked", description: "世界设定"},
            {id: "nbook.scene.agent", title: "Agent", icon: "i-lucide-sparkles", description: "对话舞台"},
            {id: "nbook.scene.plot", title: "编排", icon: "i-lucide-git-branch"},
            {id: "nbook.scene.roleplay", title: "扮演", icon: "i-lucide-drama"},
            {id: "acme.scene.timeline", title: "时间线", icon: "i-lucide-clock"},
        ];
        const wrapper = mount(WorkbenchTitleBar, {
            props: {
                project: "星瑕",
                menus,
                searchShortcut: "Ctrl+Shift+P",
                layout,
                items: [],
                mode: "scene",
                scenes,
                activeSceneId: "nbook.scene.writing",
                floatingAgent: {available: true, open: false},
                writingReference: {open: false},
                stageEditor: null,
                sceneSidebar: {open: true},
                scenePanel: {open: false},
            },
            global: {provide: provideText(workbenchTestText("zh-CN"))},
            attachTo: document.body,
        });
        expect(wrapper.get("[data-workbench-titlebar]").attributes("data-workbench-mode")).toBe("scene");
        // 前 5 个直接呈现在场景分段条中，第 6 个进入溢出菜单
        expect(wrapper.findAll("[data-titlebar-scene-switch] button[role='radio']")).toHaveLength(5);
        expect(wrapper.find("[data-titlebar-scenes-more]").exists()).toBe(true);

        // 点击“设定”场景发出 select-scene
        await wrapper.get('[data-testid="scene-nbook.scene.canon"]').trigger("click");
        expect(wrapper.emitted("select-scene")).toEqual([["nbook.scene.canon"]]);

        // 点击“AI 助手”、“设定参考”、场景侧栏与场景面板按钮发出对应快捷事件
        await wrapper.get("[data-titlebar-float-agent]").trigger("click");
        expect(wrapper.emitted("toggle-float-agent")).toHaveLength(1);
        await wrapper.get("[data-titlebar-writing-reference]").trigger("click");
        expect(wrapper.emitted("toggle-writing-reference")).toHaveLength(1);
        await wrapper.get("[data-titlebar-scene-sidebar]").trigger("click");
        await wrapper.get("[data-titlebar-scene-panel]").trigger("click");
        expect(wrapper.emitted("toggle-part")).toEqual([["sidebar"], ["panel"]]);

        // 点击右侧“IDE”双维开关发出 set-mode("ide")
        await wrapper.get('[data-testid="mode-ide"]').trigger("click");
        expect(wrapper.emitted("set-mode")).toEqual([["ide"]]);

        // 切到 IDE 模式后恢复完整布局按钮，同时保留双维切换回“场景”
        await wrapper.setProps({mode: "ide", floatingAgent: null, writingReference: null});
        expect(wrapper.find('[data-titlebar-layout="sidebar"]').exists()).toBe(true);
        await wrapper.get('[data-testid="mode-scene"]').trigger("click");
        expect(wrapper.emitted("set-mode")).toEqual([["ide"], ["scene"]]);
        wrapper.unmount();
    });
});
