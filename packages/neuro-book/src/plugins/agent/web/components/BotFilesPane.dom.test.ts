import {mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {AGENT_TEXT_NAMESPACE} from "../../shared/text";
import type {BotFileEdit, BotFileEntry, BotFilesAction, BotFilesView} from "../bot-files";
import {agentCatalogs} from "../text";
import BotFilesPane from "./BotFilesPane.vue";

const port = testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs});
let wrapper: VueWrapper | null = null;

afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
});

const file = (id: string, text: string): BotFileEntry => ({
    kind: id === "persona" ? "persona" : "memory-file",
    id,
    title: id === "persona" ? "人设" : id.replace(".md", ""),
    path: id === "persona" ? "persona.md" : `memory/${id}`,
    address: id === "persona" ? "bots://lyra/persona.md" : `bots://lyra/memory/${id}`,
    content: {kind: "ready", text, excerpt: text, words: text.length, updated: "昨天"},
    unsaved: false,
});
const PERSONA = file("persona", "克制、白描");
const VOICE = file("口吻.md", "沈砚句子短");
const CLUES = file("伏笔.md", "残炉的铁印");
const EDIT: BotFileEdit = {text: "沈砚句子短", dirty: false, saving: false, problem: null, leaving: false};

const makeView = (patch: Partial<BotFilesView> = {}): BotFilesView => ({
    bot: {name: "星璃", avatar: null},
    persona: PERSONA,
    memoriesState: {kind: "ready", files: [VOICE, CLUES]},
    open: null,
    edit: null,
    saved: null,
    reminders: [],
    ...patch,
});
function mountPane(patch: Partial<BotFilesView> = {}): VueWrapper {
    wrapper = mount(BotFilesPane, {global: {provide: provideText(port)}, props: {view: makeView(patch)}, attachTo: document.body}) as unknown as VueWrapper;
    return wrapper;
}
const actions = (pane: VueWrapper): BotFilesAction[] => (pane.emitted("action") ?? []).map((args) => args[0] as BotFilesAction);

describe("BotFilesPane", () => {
    it("检索按篇名与正文筛，命中处标出来；都没有时能清掉", async () => {
        const pane = mountPane();
        const input = pane.get("[data-bot-files-search] input");
        await input.setValue("铁印");
        expect(pane.findAll("[data-bot-file-item]").map((row) => row.attributes("data-bot-file-item"))).toEqual(["伏笔.md"]);
        expect(pane.get("mark").text()).toBe("铁印");
        await input.setValue("没有这个");
        await pane.get("[data-bot-files-no-match] button").trigger("click");
        expect(pane.findAll("[data-bot-file-item]")).toHaveLength(3);
    });

    it("开着一页时目录不能聚焦；↑↓ 换篇、E 编辑、Esc 与点暗处回目录，回去后焦点在原来那一行", async () => {
        const pane = mountPane({open: VOICE});
        await nextTick();
        const sheet = pane.get("[data-bot-files-sheet]");
        expect(document.activeElement).toBe(sheet.element);
        expect(pane.get(".bf-pane__list").attributes("inert")).toBeDefined();
        for (const key of ["ArrowUp", "ArrowDown", "e", "Escape"]) await sheet.trigger("keydown", {key});
        await pane.get("[data-bot-files-scrim]").trigger("click");
        expect(actions(pane)).toEqual([
            {type: "open", address: PERSONA.address},
            {type: "open", address: CLUES.address},
            {type: "edit"},
            {type: "open", address: null},
            {type: "open", address: null},
        ]);
        await pane.setProps({view: makeView()});
        await nextTick();
        expect(document.activeElement).toBe(pane.get("[data-bot-file-item='口吻.md']").element);
    });

    it("编辑里打字不触发快捷键；Ctrl+S 保存；没改过时 Esc 退出编辑、保存不可点", async () => {
        const pane = mountPane({open: VOICE, edit: EDIT});
        const area = pane.get("textarea");
        await area.trigger("keydown", {key: "e"});
        await area.trigger("keydown", {key: "ArrowDown"});
        expect(actions(pane)).toEqual([]);
        expect(pane.get("[data-bot-files-save]").attributes("disabled")).toBeDefined();
        await area.trigger("keydown", {key: "Escape"});
        await pane.setProps({view: makeView({open: VOICE, edit: {...EDIT, text: "改了", dirty: true}})});
        expect(pane.get("[data-bot-files-save]").attributes("disabled")).toBeUndefined();
        await area.trigger("keydown", {key: "s", ctrlKey: true});
        await area.trigger("keydown", {key: "Escape"});
        expect(actions(pane)).toEqual([{type: "discard"}, {type: "save"}, {type: "open", address: null}]);
    });

    it("保存中两个按钮都不可点、输入框只读；冲突给“用我的覆盖”；要走时给三个去处", async () => {
        const pane = mountPane({open: VOICE, edit: {...EDIT, dirty: true, saving: true}});
        expect(pane.get("[data-bot-files-save]").attributes("disabled")).toBeDefined();
        expect(pane.get("[data-bot-files-cancel]").attributes("disabled")).toBeDefined();
        expect(pane.get("textarea").attributes("readonly")).toBeDefined();
        await pane.setProps({view: makeView({open: VOICE, edit: {...EDIT, dirty: true, problem: {text: "别处改过了", conflict: true}}})});
        await pane.get("[data-bot-files-overwrite]").trigger("click");
        await pane.setProps({view: makeView({open: VOICE, edit: {...EDIT, dirty: true, leaving: true}})});
        for (const choice of ["stay", "discard", "save"]) await pane.get(`[data-leave='${choice}']`).trigger("click");
        expect(actions(pane)).toEqual([
            {type: "save", overwrite: true},
            {type: "leave", choice: "stay"},
            {type: "leave", choice: "discard"},
            {type: "leave", choice: "save"},
        ]);
    });

    it("没有记忆时写说明并能定位目录；没写过人设的给“写人设”", async () => {
        const pane = mountPane({persona: {...PERSONA, content: {kind: "missing"}}, memoriesState: {kind: "ready", files: []}});
        expect(pane.find("[data-bot-files-search]").exists()).toBe(false);
        expect(pane.get("[data-bot-files-empty]").text()).toContain("星璃还没有共享记忆");
        await pane.get("[data-bot-files-reveal]").trigger("click");
        await pane.get("[data-bot-files-edit-persona]").trigger("click");
        expect(actions(pane)).toEqual([{type: "reveal"}, {type: "open", address: PERSONA.address}, {type: "edit"}]);
    });
});
