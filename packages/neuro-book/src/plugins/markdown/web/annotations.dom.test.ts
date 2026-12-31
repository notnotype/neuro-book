/**
 * 正文标记从贡献到稿面（docs/specs/workbench/prose-marks.md）：真实内核的浏览器实例装着产品的 `nbook.markdown` 与 `nbook.settings`，
 * 第三方标记由测试插件经贡献点交来，控件挂在真实的编辑器区与文档模型上，设置写进真实的设置文件。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {dirname} from "node:path";

import {mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {afterEach, beforeAll, beforeEach, describe, expect, it} from "vitest";
import {h, nextTick, reactive, shallowRef} from "vue";
import type {Component, ShallowRef} from "vue";
import type {Editor} from "@tiptap/core";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import {createEditorArea} from "nbook/plugins/editor/web/area";
import type {EditorArea} from "nbook/plugins/editor/web/area";
import {editorZenKey, MARKDOWN_EDITOR} from "nbook/plugins/editor/shared/contracts";
import type {EditorControlHandle, EditorZen} from "nbook/plugins/editor/shared/contracts";
import {createMemoryFiles} from "nbook/plugins/explorer/web/lab/memory-files";
import {filesKey} from "nbook/plugins/files/shared/contracts";
import {OPEN_SETTINGS_COMMAND, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {settingsWorld} from "nbook/plugins/settings/testing/world";
import type {SettingsWorld, WorldWindow} from "nbook/plugins/settings/testing/world";
import {createMemoryEditorPanels} from "nbook/plugins/workbench/shared/editor-panels";
import type {SettingsService} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {descriptor} from "../plugin";
import {ANNOTATIONS_SECTION, defineAnnotationKind, markdownKey, MARKDOWN_ANNOTATIONS_POINT, turnOnAnnotation} from "../shared/contracts";
import type {MarkdownComponents} from "../shared/contracts";
import {annotationSettings, dialogueKind} from "../shared/settings";
import type {AnnotationProvider} from "./contracts";
import {markdownBrowserPlugin} from "./plugin";
import {markdownCatalogs} from "./text";

const port = testTextPort("zh-CN", {"nbook.markdown": markdownCatalogs});
const PROJECT = [["a.md", "临渊说：“三更到。”\n\n影税到了三更\n"], ["b.md", "三更的钟\n"]] as const;

/** 第三方的一种标记：把“三更”标成时间词。 */
const timeKind = defineAnnotationKind({plugin: "test.time", name: "time", channel: "wash", order: 300, title: "时间词", sample: {text: "三更", tone: "quiet"}, toggle: {name: "marks.time", default: true, title: "标出时间词"}});
const seen: string[] = [];
const timeScan: AnnotationProvider = {scan: async ({address, blocks}) => {
    seen.push(address);
    return {ok: true, value: blocks.flatMap(({key, text}) => [...text.matchAll(/三更/gu)].map((match) => ({block: key, from: match.index, to: match.index + 2, tone: "quiet" as const})))};
}};
/** `enable: false`：不给 `enable` 的第三方。 */
const timePlugin = ({contributions = [timeKind.settingContribution], enable = true}: {readonly contributions?: ReadonlyArray<typeof timeKind.settingContribution>; readonly enable?: boolean} = {}): PluginDefinition => ({
    id: "test.time",
    contributions,
    entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: settingsKey}], contributions: [timeKind.contribution], activate: (context) => {
        own = context.services.require(settingsKey);
        const settings = own;
        return {contributions: {[MARKDOWN_ANNOTATIONS_POINT]: {[timeKind.id]: {...timeScan, ...(enable ? {enable: () => turnOnAnnotation(settings, timeKind.setting)} : {})}}}};
    }})],
});
/** `test.time` 自己的设置服务：别的插件写不了它的开关。 */
let own: SettingsService;

// 编辑器的模块第一次由 Vitest 转换要几十秒，不算进某一条用例。
beforeAll(async () => void (await import("./components/MarkdownControl.vue")), 180_000);

let tmp: string;
let world: SettingsWorld;
const cleanups: Array<() => void | Promise<void>> = [];
beforeEach(async () => {
    seen.length = 0;
    tmp = await createTestTmpRoot("neuro-book-markdown", "annotations");
    // 写设置时由那一层的拥有者核对声明，所以服务端与项目实例也要有这两个插件的描述。
    const declared: ReadonlyArray<PluginDefinition> = [definitionAt("server", descriptor, undefined), {id: "test.time", contributions: [timeKind.settingContribution], entries: []}];
    world = await settingsWorld(tmp, declared);
    await world.project(1, declared);
});
afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
    await world.close();
    await rm(tmp, {recursive: true, force: true});
});

interface Venue {
    readonly window: WorldWindow;
    readonly components: MarkdownComponents;
    readonly settings: SettingsService;
    readonly area: EditorArea;
}

async function start(plugins: ReadonlyArray<PluginDefinition> = []): Promise<Venue> {
    const memory = createMemoryFiles({project: PROJECT.map(([name, text]) => [name, text]), user: []});
    cleanups.push(() => memory.dispose());
    let components: MarkdownComponents | null = null;
    let settings: SettingsService | null = null;
    const files: PluginDefinition = {id: "nbook.files", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], provides: [filesKey], activate: () => ({services: [provideService(filesKey, memory.files)]})})]};
    const probe: PluginDefinition = {id: "test.probe", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: markdownKey}, {key: settingsKey}], activate: (context) => {
        components = context.services.require(markdownKey).components;
        settings = context.services.require(settingsKey);
        return {};
    }})]};
    const window = await world.window("w", [files, definitionAt("browser", descriptor, markdownBrowserPlugin), ...plugins, probe]);
    const area = createEditorArea({files: memory.files, clock: systemClock, panels: createMemoryEditorPanels(), workspaceKey: "test", generation: 1, initial: null, report: (error) => {
        throw error;
    }});
    cleanups.push(() => area.dispose());
    return {window, components: components!, settings: settings!, area};
}

interface Shown {
    /** 控件的属性，改了就生效。 */
    readonly props: {readonly: boolean; visible: boolean};
    readonly tool: () => VueWrapper;
    /** 控件交出来的按钮，由别的地方（禅模式的顶条）来画。 */
    readonly titleTool: () => Component;
    readonly editor: Editor;
    marked(channel?: "wash" | "speech"): readonly string[];
    settledTo(expected: readonly string[], channel?: "wash" | "speech"): Promise<unknown>;
}

/** 在活动组里打开 `name` 并挂上控件，外加编辑组头上的那个按钮。 */
async function show({components, area}: Venue, name: string, readonly = false, zen: ShallowRef<EditorZen | null> = shallowRef(null)): Promise<Shown> {
    area.open(`project://${name}`, {mode: "permanent", editor: MARKDOWN_EDITOR});
    const groupId = area.groups.activeGroup.value;
    const binding = await waitUntil("文档读到", () => {
        const found = area.binding(groupId);
        return found?.kind === "text" && area.documentOf(groupId)?.status.value === "ready" ? found : null;
    });
    let handle: EditorControlHandle | null = null;
    const host = area.tabControlSlot(binding.tabId, MARKDOWN_EDITOR);
    const props = reactive({readonly, visible: true});
    const wrapper = mount({render: () => h(components.MarkdownControl, {binding, host, ...props, label: name, onReady: (ready: EditorControlHandle | null) => {
        handle = ready;
    }})}, {attachTo: document.body, global: {provide: {...provideText(port), [editorZenKey as symbol]: zen}}});
    cleanups.push(() => wrapper.unmount());
    // 第一次挂载要等 Vitest 转换编辑器的模块。
    await waitUntil("控件就绪", () => (handle !== null && wrapper.find(".ProseMirror").exists() ? true : null), {timeoutMs: 30_000});
    let tool: VueWrapper | null = null;
    const marked = (channel: "wash" | "speech" = "wash"): readonly string[] => channel === "speech" ? wrapper.findAll(".nb-mark-speech").reduce<string[]>((all, {element}) => {
        // 一句话切成几片，中间的字又有里外两层：只看最外一层，从开引号起并成一处。
        if (element.parentElement?.closest(".nb-mark-speech")) return all;
        if (element.classList.contains("nb-mark-speech-open")) all.push("");
        all.push(`${all.pop()!}${element.textContent}`);
        return all;
    }, []) : wrapper.findAll(`.nb-mark-${channel}`).reduce<string[]>((all, {element}) => {
        // 两种画法叠着时一处会切成挨着的几片，并回一处。
        if (element.previousSibling instanceof HTMLElement && element.previousSibling.classList.contains(`nb-mark-${channel}`)) all.push(`${all.pop() ?? ""}${element.textContent}`);
        else all.push(element.textContent);
        return all;
    }, []);
    return {
        props,
        editor: (host.state as {editor: Editor}).editor,
        tool: () => {
            tool ??= mount({render: () => h(handle!.titleTool!)}, {attachTo: document.body, global: {provide: provideText(port)}});
            cleanups.push(() => tool!.unmount());
            return tool;
        },
        titleTool: () => handle!.titleTool!,
        marked,
        settledTo: (expected, channel = "wash") => waitUntil(`画成 ${expected.join("、")}`, () => (JSON.stringify(marked(channel)) === JSON.stringify(expected) ? true : null), {timeoutMs: 5000}),
    };
}

const menu = (selector: string): HTMLElement | null => document.querySelector(`[data-annotations-menu] ${selector}`);
async function openMenu(shown: Shown): Promise<void> {
    await shown.tool().get("[data-annotations-button]").trigger("click");
    await waitUntil("弹层打开", () => (menu("[data-annotation-row]") === null ? null : true));
}
const state = (kind: string): string | undefined => menu(`[data-annotation-row="${kind}"] [data-annotation-state]`)?.textContent ?? undefined;
const zenMenu = (selector: string): HTMLElement | null => document.querySelector(`[data-zen-marks-menu] ${selector}`);
const click = (selector: string): void => menu(selector)!.click();

describe("贡献与撤下", () => {
    it("第三方的标记和内置的走同一条路：都画上，随手开关多一行；停用那个插件，当场只撤掉它的", async () => {
        const venue = await start();
        const scope = venue.window.app.root.createChild("test.time");
        scope.open();
        expect(venue.window.app.plugins.register(timePlugin(), {scope})).toMatchObject({status: "accepted"});
        await venue.window.app.plugins.activate({plugin: "test.time", entry: "browser"});
        const shown = await show(venue, "a.md");
        await shown.settledTo(["三更", "三更"]);
        await shown.settledTo(["“三更到。”"], "speech");
        await openMenu(shown);
        expect([state(dialogueKind.id), state(timeKind.id)]).toEqual(["1 处", "2 处"]);

        await scope.close();
        expect(shown.marked()).toEqual([]);
        expect(shown.marked("speech")).toEqual(["“三更到。”"]);
        await waitUntil("少一行", () => (menu(`[data-annotation-row="${timeKind.id}"]`) === null ? true : null));
    });

    it("开关对不上自己声明的布尔设置项的标记不生效，记一条诊断", async () => {
        const venue = await start([timePlugin({contributions: []})]);
        const shown = await show(venue, "a.md");
        await shown.settledTo(["“三更到。”"], "speech");
        expect(shown.marked()).toEqual([]);
        expect(world.diagnostics("w").query({}).records.filter((record) => record.event === "markdown.annotations.failed").map((record) => record.data)).toEqual([{kind: timeKind.id, code: "setting-missing"}]);
    });
});

describe("什么时候不标", () => {
    it("只读的正文不标，也不把字交给贡献方；转成可写才标，再转回去就撤", async () => {
        const venue = await start([timePlugin()]);
        const shown = await show(venue, "a.md", true);
        expect(shown.tool().find("[data-annotations-button]").exists()).toBe(false);
        expect(seen).toEqual([]);
        shown.props.readonly = false;
        await nextTick();
        await shown.settledTo(["三更", "三更"]);
        expect(shown.tool().find("[data-annotations-button]").exists()).toBe(true);
        shown.props.readonly = true;
        await nextTick();
        expect(shown.marked()).toEqual([]);
    });

    it("看不见的标签撤下，回来再标；标记不让文件变脏", async () => {
        const venue = await start([timePlugin()]);
        const shown = await show(venue, "a.md");
        await shown.settledTo(["三更", "三更"]);
        shown.props.visible = false;
        await nextTick();
        expect(shown.marked()).toEqual([]);
        shown.props.visible = true;
        await nextTick();
        await shown.settledTo(["三更", "三更"]);
        expect(venue.area.documentOf(venue.area.groups.activeGroup.value)?.dirty.value).toBe(false);
    });
});

describe("随手开关与设置", () => {
    it("藏一类、只看一类、恢复，只影响这个标签页；另一个分屏照旧", async () => {
        const venue = await start([timePlugin()]);
        const left = await show(venue, "a.md");
        venue.area.groups.split(venue.area.groups.activeGroup.value, "right");
        const right = await show(venue, "b.md");
        await left.settledTo(["三更", "三更"]);
        await right.settledTo(["三更"]);

        await openMenu(left);
        click(`[data-annotation-row="${timeKind.id}"] button`);
        await left.settledTo([]);
        expect(state(timeKind.id)).toBe("已隐藏");
        expect(left.marked("speech")).toEqual(["“三更到。”"]);
        expect(right.marked()).toEqual(["三更"]);

        click(`[data-annotation-row="${timeKind.id}"] [data-annotation-only]`);
        await left.settledTo(["三更", "三更"]);
        expect(left.marked("speech")).toEqual([]);

        click("[data-annotations-reset]");
        await left.settledTo(["“三更到。”"], "speech");
        expect(menu("[data-annotations-reset]")).toBeNull();
    });

    it("禅模式的弹层：总开关只在这一次里收着全部标记；下面每类的开关写的是设置，批注也是；藏在标签页里的一类在这里打开就露出来", async () => {
        const venue = await start([timePlugin()]);
        const zen = shallowRef<EditorZen | null>(null);
        const shown = await show(venue, "a.md", false, zen);
        await shown.settledTo(["三更", "三更"]);
        await openMenu(shown);
        click(`[data-annotation-row="${timeKind.id}"] button`);
        await shown.settledTo([]);
        const page: EditorZen = {paper: "standard", chars: null, setWidth: () => undefined, focusParagraph: false, centerLine: false, marksHidden: true, lead: 84};
        zen.value = page;
        await nextTick();
        expect([shown.marked(), shown.marked("speech")]).toEqual([[], []]);

        const bar = mount({render: () => h(shown.titleTool(), {
            hidden: zen.value?.marksHidden,
            "onUpdate:hidden": (hidden: boolean) => {
                zen.value = {...page, marksHidden: hidden};
            },
        }, {trigger: ({menu: has}: {menu: boolean}) => h("button", {"data-bar-marks": String(has)})})}, {attachTo: document.body, global: {provide: provideText(port)}});
        cleanups.push(() => bar.unmount());
        await bar.get("[data-bar-marks=\"true\"]").trigger("click");
        const row = (key: string): HTMLElement => zenMenu(`[data-zen-marks-row="${key}"] [role="switch"]`)!;
        const checked = (key: string): string | null => row(key).getAttribute("aria-checked");
        await waitUntil("弹层打开", () => (document.querySelector("[data-zen-marks-menu]") === null ? null : true));
        // 收着的是这一次，下面几行照旧说平时的样子。
        expect([checked(timeKind.id), checked("nbook.markdown.dialogue"), checked("comments")]).toEqual(["false", "true", "true"]);
        zenMenu("[data-zen-marks-all] [role=\"switch\"]")!.click();
        await shown.settledTo(["“三更到。”"], "speech");
        expect(venue.settings.get(timeKind.setting)).toBe(true);

        row(timeKind.id).click();
        await shown.settledTo(["三更", "三更"]);
        row("nbook.markdown.dialogue").click();
        await waitUntil("设置里关掉对话", () => (venue.settings.get(dialogueKind.setting) ? null : true));
        await shown.settledTo([], "speech");
        row("comments").click();
        await waitUntil("设置里关掉批注", () => (venue.settings.get(annotationSettings.settings["marks.comments"]) ? null : true));
        expect(checked("comments")).toBe("false");
        // 贡献方没有给关掉的办法：只在这个标签页里藏，设置不动。
        row(timeKind.id).click();
        await shown.settledTo([]);
        expect([checked(timeKind.id), venue.settings.get(timeKind.setting)]).toEqual(["false", true]);
    });

    it("设置里关掉一类就撤下；在随手开关里点它，写回设置并标上", async () => {
        const venue = await start([timePlugin()]);
        const shown = await show(venue, "a.md");
        await shown.settledTo(["三更", "三更"]);
        expect(await own.update(timeKind.setting, false)).toMatchObject({ok: true});
        await shown.settledTo([]);
        await openMenu(shown);
        expect(state(timeKind.id)).toBe("没有打开");
        click(`[data-annotation-row="${timeKind.id}"] button`);
        await shown.settledTo(["三更", "三更"]);
        expect(venue.settings.get(timeKind.setting)).toBe(true);
    });

    it("没给 enable 的第三方：点它打开设置窗口的“正文标记”，不去写别人的开关", async () => {
        const executed: unknown[] = [];
        const commands: PluginDefinition = {id: "nbook.commands", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], provides: [commandServiceKey], activate: () => ({services: [provideService(commandServiceKey, {execute: async (id: string, args: unknown) => {
            executed.push([id, args]);
            return {ok: true, value: null};
        }} as unknown as CommandService)]})})]};
        const venue = await start([commands, timePlugin({enable: false})]);
        const shown = await show(venue, "a.md");
        expect(await own.update(timeKind.setting, false)).toMatchObject({ok: true});
        await openMenu(shown);
        click(`[data-annotation-row="${timeKind.id}"] button`);
        await waitUntil("去了设置窗口", () => executed.length > 0);
        expect(executed).toEqual([[OPEN_SETTINGS_COMMAND, {section: ANNOTATIONS_SECTION}]]);
        expect(venue.settings.get(timeKind.setting)).toBe(false);
    });

    it("这本书单独关着的一类，点开写在这本书上；总开关一关全撤，弹层里打开写回设置", async () => {
        const venue = await start([timePlugin()]);
        const shown = await show(venue, "a.md");
        expect(await own.update(timeKind.setting, false, {layer: "project"})).toMatchObject({ok: true});
        await shown.settledTo(["“三更到。”"], "speech");
        await shown.settledTo([]);
        await openMenu(shown);
        click(`[data-annotation-row="${timeKind.id}"] button`);
        await shown.settledTo(["三更", "三更"]);
        expect(venue.settings.inspect(timeKind.setting)).toMatchObject({source: "project"});

        const master = annotationSettings.settings["marks.enabled"];
        await mkdir(dirname(world.userFile), {recursive: true});
        await writeFile(world.userFile, JSON.stringify({[master.key]: false}));
        await waitUntil("总开关关上", () => {
            world.clock.advance(200);
            return venue.settings.get(master) ? null : true;
        });
        await shown.settledTo([]);
        expect(shown.marked("speech")).toEqual([]);
        click("[data-annotations-all]");
        await shown.settledTo(["三更", "三更"]);
        expect(venue.settings.get(master)).toBe(true);
    });
});
