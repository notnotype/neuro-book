/**
 * EditorGroupHead（同名 .md）的组顶部提示（docs/specs/workbench/editor.md 输出 61）：编辑器区交出的提示是文字值，组件经窗口的翻译
 * 端口显示，切换显示语言后已显示的提示原地换成新语言。编辑器区是真实的，文件客户端是与真实 Files 对过契约的内存适配器
 * （Lab 的 `memory-files.ts`）；这里不打开文件，只看提示一行。
 */

import {mount} from "@vue/test-utils";
import {h, markRaw, nextTick} from "vue";
import {afterEach, describe, expect, it} from "vitest";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {TEXT_PORT_KEY} from "@notnotype/nb-ui/text-port";

import {createMemoryFiles} from "nbook/plugins/explorer/web/lab/memory-files";
import {createMemoryEditorPanels} from "nbook/plugins/workbench/shared/editor-panels";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import type {EditorFileTitleSource} from "../../shared/contracts";
import {editorText} from "../../shared/text";
import {createFileTitles} from "../file-titles";
import {createEditorArea} from "../area";
import {editorCatalogs} from "../text";
import EditorGroupHead from "./EditorGroupHead.vue";

const cleanups: Array<() => void> = [];
afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

function mounted(options: {readonly fileTitle?: EditorFileTitleSource} = {}) {
    const memory = createMemoryFiles({project: [], user: []});
    const area = createEditorArea({files: memory.files, clock: systemClock, panels: createMemoryEditorPanels(), workspaceKey: "test", generation: 1, initial: null, ...options, report: (error) => {
        throw error;
    }});
    const text = createHostTextEngine({locale: "zh-CN", strict: true});
    text.register("nbook.editor", editorCatalogs.catalogs, editorCatalogs.source);
    const wrapper = mount(EditorGroupHead, {props: {area, groupId: area.groups.activeGroup.value}, attachTo: document.body, global: {provide: {[TEXT_PORT_KEY as symbol]: text.port}}});
    cleanups.push(() => memory.dispose(), () => area.dispose(), () => wrapper.unmount());
    return {area, text, wrapper};
}

describe("EditorGroupHead 的标签名字（输出 56、78）", () => {
    it("有来源认得的文件写它给的名字，重名时附它给的小字；悬停提示仍是完整地址；来源晚登记、撤掉时跟着变", async () => {
        const titles = createFileTitles();
        const {area, wrapper} = mounted({fileTitle: titles.of});
        for (const name of ["00003-雨.md", "00007-雨.md"]) area.open(`project://book/${name}`, {mode: "permanent"});
        await nextTick();
        const tabs = () => wrapper.findAll("[data-editor-tab]").map((tab) => tab.attributes("title"));
        const labels = () => wrapper.findAll("[data-editor-tab-label]").map((label) => label.text());
        const hints = () => wrapper.findAll("[data-editor-tab-hint]").map((hint) => hint.text());
        expect(labels()).toEqual(["00003-雨.md", "00007-雨.md"]);
        const unregister = titles.register((address) => (address.startsWith("project://book/") ? {title: "雨", detail: `第 ${String(Number(address.slice(15, 20)))} 章`} : null));
        await nextTick();
        expect(labels()).toEqual(["雨", "雨"]);
        expect(hints()).toEqual(["第 3 章", "第 7 章"]);
        expect(tabs()).toEqual(["project://book/00003-雨.md", "project://book/00007-雨.md"]);
        expect(wrapper.findAll("[data-editor-tab-close]").map((button) => button.attributes("aria-label"))).toEqual(["关闭 雨", "关闭 雨"]);
        unregister();
        await nextTick();
        expect(labels()).toEqual(["00003-雨.md", "00007-雨.md"]);
        expect(hints()).toEqual([]);
    });
});

describe("EditorGroupHead 的控件按钮（输出 34）", () => {
    it("控件交出组件时画在标签条右侧，收回时没有；沉浸时（没有标题动作）照样画", async () => {
        const {wrapper} = mounted();
        expect(wrapper.find("[data-editor-title-tool]").exists()).toBe(false);
        await wrapper.setProps({titleTool: markRaw({render: () => h("button", "标记")}), titleActions: null});
        expect(wrapper.get("[data-editor-title-tool]").text()).toBe("标记");
        await wrapper.setProps({titleTool: null});
        expect(wrapper.find("[data-editor-title-tool]").exists()).toBe(false);
    });
});

describe("EditorGroupHead 的组顶部提示", () => {
    it("提示是文字值：按当前语言显示整句，切换语言后原地换成英文", async () => {
        const {area, text, wrapper} = mounted();
        expect(wrapper.find("[data-editor-notice]").exists()).toBe(false);
        area.notify(editorText("notice.continueOutsideProject", {address: "user://x.md"}));
        await nextTick();
        const notice = wrapper.get("[data-editor-notice]");
        expect(notice.get("span").text()).toBe("不能打开 user://x.md：继续写作只能打开项目里的文件");
        text.setLocale("en-US");
        await nextTick();
        expect(wrapper.get("[data-editor-notice] span").text()).toBe("Cannot open user://x.md: only files in the project can be opened to continue writing");
    });
});

describe("EditorGroupHead 的场景动作承接位（workbench-shell 输出 46）", () => {
    it("场景模式把场景动作画在标签栏最右端，点击发出 scene-action；未传 sceneActions 时不渲染，不改动 IDE 结构", async () => {
        const {wrapper} = mounted();
        expect(wrapper.find("[data-scene-action]").exists()).toBe(false);
        await wrapper.setProps({
            sceneMode: true,
            sceneActions: [{
                id: "cheat",
                title: "本章剧情",
                icon: "i-lucide-panel-right",
                pressed: false,
                floating: false,
                badge: null,
                dot: true,
                disabledReason: null,
                ariaLabel: "本章剧情，有新稿子待挑",
            }],
        });
        const btn = wrapper.get('[data-scene-action="cheat"]');
        expect(btn.attributes("aria-label")).toBe("本章剧情，有新稿子待挑");
        expect(btn.find("[data-scene-action-dot]").exists()).toBe(true);
        await btn.trigger("click");
        expect(wrapper.emitted("scene-action")).toEqual([["cheat"]]);
    });
});
