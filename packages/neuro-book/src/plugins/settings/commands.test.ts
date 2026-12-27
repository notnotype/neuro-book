/**
 * 设置命令与按界面语言给出的文字（docs/specs/workbench/commands.md 的“命令目录（设置）”与“可用性求值”，
 * docs/specs/settings/configuration.md 输出 11）：真实的命令系统、公开状态与 `nbook.settings`，多实例场地。
 * 选择服务在这里由测试按请求作答（产品里是工作台的命令面板，面板本身由组件测试覆盖）。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition, PluginEntryDefinition} from "@notnotype/nb-runtime/plugins";
import {Type} from "typebox";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {COMMANDS_POINT, commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import {commandsPlugin} from "nbook/plugins/commands/shared/plugin";
import {publicStateKey} from "nbook/plugins/state/shared/contracts";
import type {PublicStateService} from "nbook/plugins/state/shared/contracts";
import {statePlugin} from "nbook/plugins/state/shared/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";
import {storageBrowserPlugin} from "nbook/plugins/storage/web/plugin";
import {descriptor as workbenchDescriptor} from "nbook/plugins/workbench/plugin";
import {appearanceSetting, THEME_SETTINGS_PAGE, themeSetting} from "nbook/plugins/workbench/shared/contracts";
import {SWITCH_APPEARANCE_COMMAND, SWITCH_THEME_COMMAND} from "nbook/plugins/workbench/web/commands/theme-commands";
import {workbenchBrowserPlugin} from "nbook/plugins/workbench/web/plugin";
import {quickPickKey} from "nbook/plugins/workbench/shared/contracts";
import type {QuickPick, QuickPickRequest, QuickPickResult} from "nbook/plugins/workbench/shared/contracts";
import {definitionAt} from "nbook/manifest";
import {textOf} from "nbook/shared/localized-text";

import {RELOAD_DELAY_MS} from "./backend/layer-owner";
import {ABOUT_SECTION, displayLocale, OPEN_ABOUT_COMMAND, OPEN_SETTINGS_COMMAND, SETTINGS_WINDOW_OPEN_KEY, settingsCatalogKey, settingsKey} from "./shared/contracts";
import type {SettingsCatalog} from "./shared/contracts";
import type {SettingsService} from "nbook/shared/settings";
import {settingsTestText} from "./testing/text";
import {settingsWorld} from "./testing/world";
import type {SettingsWorld} from "./testing/world";
import {settingsText} from "./shared/text";
import {settingsAboutEntry, settingsWindowEntry, settingsWindowState, SWITCH_LOCALE_COMMAND} from "./web/plugin";
import {settingsCatalogs} from "./web/text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

/** 断言用的目录文字：与窗口引擎同一份 `nbook.settings` 目录。 */
const texts = settingsTestText("zh-CN");

let tmp = "";
let counter = 0;
const worlds: SettingsWorld[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-settings", "settings-commands");
});

afterEach(async () => {
    const results = [];
    for (const world of worlds.splice(0)) results.push(...(await world.close()));
    for (const result of results) expect(result).toMatchObject({status: "closed"});
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 按请求作答的选择服务：记下收到的请求，用给定的作答函数回答。 */
function picker(answer: (request: QuickPickRequest) => QuickPickResult): QuickPick & {readonly requests: QuickPickRequest[]} {
    const requests: QuickPickRequest[] = [];
    return {requests, pick: async (request) => {
        requests.push(request);
        return answer(request);
    }};
}

interface Reader {
    commands: CommandService | null;
    settings: SettingsService | null;
    state: PublicStateService | null;
}

/** 读出命令服务与配置服务；另贡献一条 `when` 引用未声明公开键的命令，用来看不满足的原因。 */
function reader(target: Reader): PluginDefinition {
    return {
        id: "x.reader",
        entries: [defineEntry({
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [{key: commandServiceKey}, {key: settingsKey}, {key: publicStateKey}],
            contributions: [{capability: COMMANDS_POINT, id: "x.reader.guarded", declaration: {title: {"zh-CN": "受限", "en-US": "Guarded"}, description: "guarded", args: Type.Object({}, {additionalProperties: false}), effect: "read", when: {requires: ["x.reader/missing"]}}}],
            activate: (context) => {
                target.commands = context.services.require(commandServiceKey);
                target.settings = context.services.require(settingsKey);
                target.state = context.services.require(publicStateKey);
                return {contributions: {[COMMANDS_POINT]: {"x.reader.guarded": {run: () => ({ok: true, value: null})}}}};
            },
        })],
    };
}

async function world(user?: string): Promise<SettingsWorld> {
    counter += 1;
    const root = join(tmp, `world-${String(counter)}`);
    if (user !== undefined) {
        await mkdir(join(root, "state"), {recursive: true});
        await writeFile(join(root, "state", "settings.json"), user);
    }
    const created = await settingsWorld(root, []);
    worlds.push(created);
    return created;
}

async function window(created: SettingsWorld, id: string, quickPick: QuickPick): Promise<Reader> {
    const target: Reader = {commands: null, settings: null, state: null};
    // 窗口的翻译引擎登记 `nbook.settings` 的目录：命令失败原因等经它解析，与产品里宿主给的一样。
    const text = createHostTextEngine({locale: "zh-CN", strict: true});
    text.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
    await created.window(id, [statePlugin, commandsPlugin, reader(target)], {bound: false, quickPick, text});
    return target;
}

describe("切换界面语言", () => {
    it("Agent 带参数：直接写用户层，不打开选择；所有窗口与命令的不满足原因换成英文；非法参数为 invalid-args 且不写", async () => {
        const created = await world();
        const pick = picker(() => ({kind: "cancelled"}));
        const a = await window(created, "w-a", pick);
        const b = await window(created, "w-b", picker(() => ({kind: "cancelled"})));
        expect(a.commands!.isEnabled("x.reader.guarded")).toEqual({ok: false, code: "unavailable", reason: "when 引用的 x.reader/missing 不是本运行位置声明的公开键"});

        // 只读模式按 effect 拒绝写入（命令系统的测试覆盖）；这里核对这条命令登记为写入、Agent 自动可用。
        expect(a.commands!.get(SWITCH_LOCALE_COMMAND)).toMatchObject({ok: true, value: {effect: "write", expose: {agent: "auto"}}});
        const switched = await a.commands!.execute(SWITCH_LOCALE_COMMAND, {locale: "en-US"}, {source: "agent", callerId: "x.agent"});
        expect(switched).toEqual({ok: true, value: null});
        expect(pick.requests).toEqual([]);
        expect(displayLocale(a.settings!)).toBe("en-US");
        await waitUntil("另一个窗口换成英文", () => displayLocale(b.settings!) === "en-US");
        expect(b.commands!.isEnabled("x.reader.guarded")).toEqual({ok: false, code: "unavailable", reason: "x.reader/missing in when is not a public key declared at this location"});
        expect(JSON.parse(await readFile(created.userFile, "utf8"))).toEqual({"nbook.settings/locale": "en-US"});

        expect(await a.commands!.execute(SWITCH_LOCALE_COMMAND, {locale: "fr-FR"}, {source: "agent", callerId: "x.agent"})).toMatchObject({ok: false, code: "invalid-args"});
        expect(JSON.parse(await readFile(created.userFile, "utf8"))).toEqual({"nbook.settings/locale": "en-US"});
    });

    it("不带参数：经选择列出两种语言并标出当前；选中即写，取消为成功且不写", async () => {
        const created = await world();
        const choose = picker((request) => (request.items.some((item) => item.id === "en-US") ? {kind: "item", id: "en-US"} : {kind: "cancelled"}));
        const a = await window(created, "w-a", choose);
        expect(await a.commands!.execute(SWITCH_LOCALE_COMMAND, {}, {source: "user"})).toEqual({ok: true, value: null});
        const request = choose.requests[0]!;
        expect(texts.resolver.t(request.title)).toBe(texts.t("commands.switch-locale.title"));
        expect(request.items.map((item) => [item.id, item.label, item.detail === undefined ? null : texts.resolver.t(item.detail)])).toEqual([["zh-CN", "简体中文", texts.t("switch.current")], ["en-US", "English", null]]);
        expect(displayLocale(a.settings!)).toBe("en-US");

        const cancelled = await world();
        const b = await window(cancelled, "w-b", picker(() => ({kind: "cancelled"})));
        expect(await b.commands!.execute(SWITCH_LOCALE_COMMAND, {}, {source: "user"})).toEqual({ok: true, value: null});
        await expect(readFile(cancelled.userFile, "utf8")).rejects.toThrow();
    });

    it("配置写入失败转换为命令失败：文件当前无效为 execution-error，原因按配置的失败码取文字", async () => {
        const created = await world("{\"nbook.settings/locale\": ");
        const a = await window(created, "w-a", picker(() => ({kind: "cancelled"})));
        const result = await a.commands!.execute(SWITCH_LOCALE_COMMAND, {locale: "en-US"}, {source: "user"});
        expect(result).toMatchObject({ok: false, code: "execution-error"});
        expect(result.ok ? "" : result.reason).toContain(texts.t("writeFailure.layer-invalid"));
        await writeFile(created.userFile, "{}");
        await waitUntil("文件修好后可写", async () => {
            created.clock.advance(RELOAD_DELAY_MS);
            return (await a.commands!.execute(SWITCH_LOCALE_COMMAND, {locale: "en-US"}, {source: "user"})).ok;
        });
    });
});

/**
 * 服务端与项目实例只登记工作台描述里的声明；窗口装真实的工作台（选择服务由它的命令面板提供，这里没挂页面）与它依赖
 * 的 Storage 浏览器入口（没挂外壳页面，布局 store 不会创建，服务端不需要 Storage）。
 */
async function themeWorld(files: {readonly user?: string; readonly project?: string}): Promise<SettingsWorld> {
    counter += 1;
    const root = join(tmp, `theme-${String(counter)}`);
    for (const [path, text] of [[join(root, "state", "settings.json"), files.user], [join(root, "Book", ".nbook", "settings.json"), files.project]] as const) {
        if (text === undefined) continue;
        await mkdir(join(path, ".."), {recursive: true});
        await writeFile(path, text);
    }
    await mkdir(join(root, "Book"), {recursive: true});
    const created = await settingsWorld(root, [definitionAt("server", workbenchDescriptor, undefined)]);
    worlds.push(created);
    await created.project(1, [definitionAt("project", workbenchDescriptor, undefined)]);
    return created;
}

async function workbenchWindow(created: SettingsWorld, id: string, bound: boolean, settingsEntries: ReadonlyArray<PluginEntryDefinition> = [], extra: ReadonlyArray<PluginDefinition> = []): Promise<Reader> {
    const target: Reader = {commands: null, settings: null, state: null};
    // 产品窗口里工作台是必需插件、启动即激活；这里由一个依赖选择服务的插件把它拉起来。
    const activator: PluginDefinition = {id: "x.activator", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: quickPickKey}], activate: () => ({})})]};
    await created.window(id, [statePlugin, commandsPlugin, definitionAt("browser", storageDescriptor, storageBrowserPlugin), definitionAt("browser", workbenchDescriptor, workbenchBrowserPlugin), activator, reader(target), ...extra], {bound, settingsEntries});
    return target;
}

/** 别的插件经 `settingsCatalogKey` 读设置窗口的落位（settings-window.md 输出 24）。 */
function catalogReader(target: {catalog: SettingsCatalog | null}): PluginDefinition {
    return {
        id: "x.catalog-reader",
        entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: settingsCatalogKey}], activate: (context) => {
            target.catalog = context.services.require(settingsCatalogKey);
            return {};
        }})],
    };
}

describe("切换主题与明暗（工作台贡献）", () => {
    it("项目层覆盖着主题时，绑定项目的窗口里切换主题写项目层；未绑定的窗口写用户层；明暗同样；非法参数不写", async () => {
        const created = await themeWorld({project: "{\"nbook.workbench/theme\": \"macos\"}"});
        const bound = await workbenchWindow(created, "w-bound", true);
        const free = await workbenchWindow(created, "w-free", false);
        expect(bound.settings!.get(themeSetting)).toBe("macos");
        expect(free.settings!.get(themeSetting)).toBe("nbook");

        for (const id of [SWITCH_THEME_COMMAND, SWITCH_APPEARANCE_COMMAND]) expect(bound.commands!.get(id)).toMatchObject({ok: true, value: {effect: "write", expose: {agent: "auto"}}});
        expect(await bound.commands!.execute(SWITCH_THEME_COMMAND, {theme: "nbook"}, {source: "agent", callerId: "x.agent"})).toEqual({ok: true, value: null});
        expect(JSON.parse(await readFile(join(created.projectFile), "utf8"))).toEqual({"nbook.workbench/theme": "nbook"});
        expect(await free.commands!.execute(SWITCH_THEME_COMMAND, {theme: "macos"}, {source: "user"})).toEqual({ok: true, value: null});
        expect(JSON.parse(await readFile(created.userFile, "utf8"))).toEqual({"nbook.workbench/theme": "macos"});
        // 绑定窗口仍按项目层：用户层的改动不覆盖项目的选择。
        await waitUntil("用户层的写入到达绑定窗口", () => {
            const user = bound.settings!.inspect(themeSetting).user;
            return user.status === "ok" && user.value === "macos";
        });
        expect(bound.settings!.get(themeSetting)).toBe("nbook");

        expect(await free.commands!.execute(SWITCH_APPEARANCE_COMMAND, {appearance: "system"}, {source: "user"})).toEqual({ok: true, value: null});
        expect(free.settings!.get(appearanceSetting)).toBe("system");
        expect(await free.commands!.execute(SWITCH_THEME_COMMAND, {theme: "solarized"}, {source: "user"})).toMatchObject({ok: false, code: "invalid-args"});
        // 没给参数时经命令面板选择；这个窗口没有挂页面，选择不可用。
        expect(await free.commands!.execute(SWITCH_THEME_COMMAND, {}, {source: "user"})).toMatchObject({ok: false, code: "unavailable"});
    });
});

describe("打开设置窗口（settings-window.md 输出 15）", () => {
    it("命令登记为只读、不对 Agent 开放、默认键位 Mod+,；公开键的限定名与合同常量一致", async () => {
        const created = await themeWorld({});
        const window = await workbenchWindow(created, "w-open", false, [settingsWindowEntry]);
        expect(window.commands!.get(OPEN_SETTINGS_COMMAND)).toMatchObject({ok: true, value: {effect: "read", keybinding: "Mod+,", expose: {agent: "never"}, title: settingsText("commands.open.title")}});
        expect(settingsWindowState.key("windowOpen")).toBe(SETTINGS_WINDOW_OPEN_KEY);
        expect(window.state!.read(SETTINGS_WINDOW_OPEN_KEY)).toEqual({status: "ready", value: false});
    });

    it("分区不在左栏里为 invalid-args，未绑定作品要本作品标签为 unavailable，都不打开；合法的打开后公开键为真；Agent 调用为 not-exposed", async () => {
        const created = await themeWorld({});
        const window = await workbenchWindow(created, "w-open", false, [settingsWindowEntry]);
        expect(await window.commands!.execute(OPEN_SETTINGS_COMMAND, {section: "x.nowhere"}, {source: "user"})).toMatchObject({ok: false, code: "invalid-args"});
        expect(await window.commands!.execute(OPEN_SETTINGS_COMMAND, {layer: "project"}, {source: "user"})).toMatchObject({ok: false, code: "unavailable"});
        expect(await window.commands!.execute(OPEN_SETTINGS_COMMAND, {layer: "book"}, {source: "user"})).toMatchObject({ok: false, code: "invalid-args"});
        expect(window.state!.read(SETTINGS_WINDOW_OPEN_KEY)).toEqual({status: "ready", value: false});
        expect(await window.commands!.execute(OPEN_SETTINGS_COMMAND, {}, {source: "agent", callerId: "x.agent"})).toMatchObject({ok: false, code: "not-exposed"});
        expect(await window.commands!.execute(OPEN_SETTINGS_COMMAND, {section: "nbook.appearance"}, {source: "user"})).toEqual({ok: true, value: null});
        expect(window.state!.read(SETTINGS_WINDOW_OPEN_KEY)).toEqual({status: "ready", value: true});
    });

    it("设置窗口的入口给别的插件提供只读目录：主题一行在“外观”页里，绑定作品的窗口 bound 为真（输出 24）", async () => {
        const created = await themeWorld({});
        const holder: {catalog: SettingsCatalog | null} = {catalog: null};
        await workbenchWindow(created, "w-catalog", true, [settingsWindowEntry], [catalogReader(holder)]);
        const view = holder.catalog!.read();
        expect(view.bound).toBe(true);
        expect(view.sections.find((section) => section.id === "nbook.appearance")).toMatchObject({kind: "list"});
        // 主题那一页自己画它的行（`settingRows`），目录里照样写在哪一节。
        expect(view.sections.find((section) => section.id === THEME_SETTINGS_PAGE)).toMatchObject({kind: "page", nav: "appearance"});
        expect(view.settings.find((setting) => setting.key === themeSetting.key)).toMatchObject({section: THEME_SETTINGS_PAGE});
    });

    it("绑定作品的窗口可以直接打开本作品标签", async () => {
        const created = await themeWorld({});
        const window = await workbenchWindow(created, "w-open", true, [settingsWindowEntry]);
        expect(await window.commands!.execute(OPEN_SETTINGS_COMMAND, {layer: "project"}, {source: "user"})).toEqual({ok: true, value: null});
        expect(window.state!.read(SETTINGS_WINDOW_OPEN_KEY)).toEqual({status: "ready", value: true});
    });

    it("关于命令 nbook.help.about：只读、不对 Agent 开放，一步打开设置窗口到左栏最底部的关于页", async () => {
        const created = await themeWorld({});
        const holder: {catalog: SettingsCatalog | null} = {catalog: null};
        const window = await workbenchWindow(created, "w-about", false, [settingsWindowEntry, settingsAboutEntry], [catalogReader(holder)]);
        expect(window.commands!.get(OPEN_ABOUT_COMMAND)).toMatchObject({ok: true, value: {effect: "read", expose: {agent: "never"}, title: settingsText("commands.about.title")}});
        expect(await window.commands!.execute(OPEN_ABOUT_COMMAND, {}, {source: "agent", callerId: "x.agent"})).toMatchObject({ok: false, code: "not-exposed"});

        const view = holder.catalog!.read();
        expect(view.sections.at(-1)).toMatchObject({id: ABOUT_SECTION, nav: "about", kind: "page"});

        expect(await window.commands!.execute(OPEN_ABOUT_COMMAND, {}, {source: "user"})).toEqual({ok: true, value: null});
        expect(window.state!.read(SETTINGS_WINDOW_OPEN_KEY)).toEqual({status: "ready", value: true});
    });
});
