/**
 * “Profile”页（docs/specs/agent/profile-settings.md）：配置是设置场景的局部宿主（产品里同一个配置实例），远程是脚本化的替身：形状与
 * `sessions.md` 的合同一致，真实的目录、事件与新建在 `profiles.test.ts` 经真实服务端测。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {readonly, ref, shallowRef} from "vue";
import type {Ref} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import {modelsCatalogs} from "nbook/plugins/models/web/text";
import {pluginsCatalogs} from "nbook/plugins/plugins/web/text";
import type {ModelsSnapshot} from "nbook/plugins/models/shared/contracts";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import type {ProfileEntry, ToolCatalogEntry} from "../shared/contracts";
import type {SkillEntry} from "../shared/skills";
import {agentSettings} from "../shared/settings";
import ProfileDetail from "./components/ProfileDetail.vue";
import ProfileSettingsPage from "./components/ProfileSettingsPage.vue";
import {createProfileWriters, profilesPage} from "./profile-page";
import type {SkillsClient} from "./skills";
import type {StickerPacksClient} from "./sticker-packs";
import type {StickerPackSummary} from "nbook/plugins/stickers/shared/contracts";
import {agentCatalogs} from "./text";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

const MAIN: ProfileEntry = {key: "nbook.agent.main", name: "写作助手", description: "和作者一起写", source: "nbook.agent", status: "ok", tools: {required: ["nbook.agent.read"], optional: ["nbook.agent.edit"]}, role: "main"};
const MINE: ProfileEntry = {key: "user.mine", name: "我的", description: "", source: "user", status: "ok", tools: {required: [], optional: []}};
const TITLE: ProfileEntry = {key: "nbook.agent.session-title", name: "会话标题", description: "", source: "nbook.agent", status: "ok", hidden: true, tools: {required: [], optional: []}, role: "tiny"};
const TOOLS: readonly ToolCatalogEntry[] = [
    {id: "nbook.agent.read", description: "读", providerName: "read", effect: "read", plugin: "nbook.agent"},
    {id: "nbook.agent.edit", description: "改", providerName: "edit", effect: "write", plugin: "nbook.agent"},
    {id: "nbook.agent.edit-replace", description: "换", providerName: "edit", effect: "write", plugin: "nbook.agent"},
    {id: "plot.search", description: "查\n第二行", providerName: "plot_search", effect: "read", plugin: "nbook.plot"},
];
const ROW_A = {id: "a", name: "模型 A", group: "g", enabled: true, origin: "source", contextWindow: 100_000, maxOutput: null, vision: false, reasoning: false, efforts: [], thinking: {kind: "none"}, compaction: null, price: null, headers: {}, status: "ok", usable: true, overridden: [], source: null};
const SNAPSHOT = {
    providers: [{id: "p", template: "deepseek", region: null, name: "P", icon: null, baseUrl: null, templateBaseUrl: null, api: null, templateApi: null, key: {kind: "stored"}, followSource: true, source: {kind: "packaged"}, modelCount: 1, enabledCount: 1, excludedCount: 0, modelsRevision: "r"}],
    roles: [{id: "main", axis: "gradient", builtin: false, name: "主力", description: "", model: "p/a", status: "ok"}],
} as unknown as ModelsSnapshot;

/** 脚本化的远程：`profiles` 交回 `listed`，可以按次挂起；记下调用先后。`catalog` 换掉工具目录。 */
function fakeRemote(options: {readonly listed?: () => readonly ProfileEntry[]; readonly failList?: () => string | null; readonly catalog?: readonly ToolCatalogEntry[]} = {}) {
    const calls: string[] = [];
    let onEvent: (() => void) | null = null;
    let onResync: (() => void) | null = null;
    let released = 0;
    const gates: Array<() => void> = [];
    let hold = false;
    const remote = {
        profiles: async () => {
            calls.push("profiles");
            const snapshot = options.listed?.() ?? [MAIN, MINE, TITLE];
            if (hold) await new Promise<void>((resolve) => gates.push(resolve));
            const failed = options.failList?.() ?? null;
            return failed === null ? {ok: true as const, value: snapshot} : {ok: false as const, code: failed};
        },
        toolCatalog: async () => ({ok: true as const, value: options.catalog ?? TOOLS}),
        createUserProfile: async () => ({ok: true as const, value: {key: "user.new", address: "user://profiles/new.profile.tsx"}}),
        deleteUserProfile: async () => ({ok: true as const, value: {}}),
        events: {
            profileCatalogChanged: {
                subscribe: async (_filter: unknown, next: () => void, handlers?: {onResync?: () => void}) => {
                    calls.push("subscribe");
                    onEvent = next;
                    onResync = handlers?.onResync ?? null;
                    return {ok: true as const, value: {release: () => void (released += 1)}};
                },
            },
        },
    };
    return {
        remote: remote as never,
        calls,
        fire: () => onEvent?.(),
        resync: () => onResync?.(),
        released: () => released,
        hold: () => void (hold = true),
        releaseOne: () => gates.shift()?.(),
        resume: () => {
            hold = false;
            for (const gate of gates.splice(0)) gate();
        },
    };
}

function open(options: {readonly remote?: ReturnType<typeof fakeRemote>; readonly writable?: boolean; readonly values?: Readonly<Record<string, unknown>>; readonly snapshot?: ModelsSnapshot | null; readonly openFile?: (address: string) => boolean; readonly skills?: SkillsClient; readonly stickerPacks?: StickerPacksClient; readonly focus?: string | null} = {}) {
    const text = createHostTextEngine({locale: "zh-CN", strict: true});
    text.register("nbook.agent", agentCatalogs.catalogs, agentCatalogs.source);
    text.register("nbook.models", modelsCatalogs.catalogs, modelsCatalogs.source);
    text.register("nbook.plugins", pluginsCatalogs.catalogs, pluginsCatalogs.source);
    text.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
    const definitions = Object.values(agentSettings.settings).map((definition) => ({plugin: "nbook.agent", definition}));
    const host = createSettingsHost({settings: definitions, sections: [], user: {values: {...options.values}}, notify: () => undefined, text: text.port} as never);
    cleanup.push(() => host.dispose());
    const settings = host.service("nbook.agent");
    const remote = options.remote ?? fakeRemote();
    const failures: string[] = [];
    /** 像设置窗口那样：等着的定位是一个值，取走即清空。 */
    const focus = ref<string | null>(options.focus ?? null);
    const page = profilesPage(ProfileSettingsPage, {
        settings,
        remote: remote.remote,
        pluginNames: async () => new Map(),
        models: {snapshot: shallowRef(options.snapshot === undefined ? SNAPSHOT : options.snapshot), failed: shallowRef(false), ensure: () => undefined, rows: shallowRef([{...ROW_A, provider: "p"}] as never), lookup: shallowRef(new Map([["p/a", ROW_A]]) as never), want: () => undefined},
        writers: createProfileWriters(settings),
        text: text.port,
        openFile: async (address) => options.openFile?.(address) ?? true,
        report: () => undefined,
        ...(options.skills === undefined ? {} : {skills: options.skills}),
        ...(options.stickerPacks === undefined ? {} : {stickerPacks: options.stickerPacks}),
    });
    const left: string[] = [];
    const context = {
        id: "nbook.agent.profiles",
        layer: readonly(ref("user")) as Readonly<Ref<"user">>,
        projectTitle: readonly(ref(null)),
        writable: readonly(ref(options.writable ?? true)),
        reportWriteFailure: (subject: string) => void failures.push(subject),
        dirty: () => undefined,
        options: {},
        focus,
        takeFocus: () => {
            const value = focus.value;
            focus.value = null;
            return value;
        },
        leave: () => void left.push("leave"),
    } as unknown as SettingsPageContext;
    const wrapper = mount(page, {props: {context}, attachTo: document.body, global: {provide: provideText(text.port)}});
    cleanup.push(() => wrapper.unmount());
    return {wrapper, settings, remote, failures, focus, left};
}

type Wrapper = ReturnType<typeof open>["wrapper"];
const listed = async (wrapper: Wrapper) => waitUntil("页面取到目录", () => wrapper.find("[data-profile-item]").exists(), {timeoutMs: 20_000});
/** 点开着的是哪几个；收起的那个要等它的内容撤掉才不算。 */
const details = (wrapper: Wrapper) => wrapper.findAll("[data-profile-detail]").map((detail) => detail.attributes("data-profile-detail"));
/** 点开一个岗位，等页面上只剩它的内容。 */
async function openRow(wrapper: Wrapper, key: string): Promise<void> {
    await wrapper.get(`[data-profile-item='${key}']`).trigger("click");
    await waitUntil(`点开 ${key}`, () => details(wrapper).join() === key);
}
/** 取到目录，点开内置的那个：下面的用例多半从它的内容开始。 */
async function ready(wrapper: Wrapper): Promise<void> {
    await listed(wrapper);
    await openRow(wrapper, "nbook.agent.main");
}

describe("目录", () => {
    it("先订阅再取；事件和重连都重取，晚到的旧结果不盖新的", async () => {
        let list: readonly ProfileEntry[] = [MAIN];
        const remote = fakeRemote({listed: () => list});
        const {wrapper} = open({remote});
        await ready(wrapper);
        expect(remote.calls.slice(0, 2)).toEqual(["subscribe", "profiles"]);

        list = [MAIN, MINE];
        remote.fire();
        await waitUntil("事件后重取", () => wrapper.find("[data-profile-item='user.mine']").exists());

        list = [MAIN];
        remote.resync();
        await waitUntil("重连后重取", () => !wrapper.find("[data-profile-item='user.mine']").exists());

        // 第一次重取挂着时列表又变了、又来一个事件：先发出去的结果不算。
        remote.hold();
        list = [MAIN, MINE];
        remote.fire();
        await flushPromises();
        list = [MAIN];
        remote.fire();
        await flushPromises();
        remote.resume();
        await flushPromises();
        expect(wrapper.find("[data-profile-item='user.mine']").exists()).toBe(false);
    });

    it("读失败显示原因与重试，重试成功后显示列表；已经显示着时重取失败不换成失败态", async () => {
        let failing: string | null = "unavailable";
        const remote = fakeRemote({failList: () => failing});
        const {wrapper} = open({remote});
        await waitUntil("失败态", () => wrapper.find("[data-profile-load-failed]").exists(), {timeoutMs: 20_000});
        expect(wrapper.find("[data-profile-load-failed]").attributes("role")).toBe("alert");
        failing = null;
        await wrapper.get("[data-profile-retry]").trigger("click");
        await ready(wrapper);
        failing = "unavailable";
        remote.fire();
        await flushPromises();
        expect(wrapper.find("[data-profile-item]").exists()).toBe(true);
    });

    it("关页面时释放订阅", async () => {
        const remote = fakeRemote();
        const {wrapper} = open({remote});
        await ready(wrapper);
        wrapper.unmount();
        cleanup.pop();
        expect(remote.released()).toBe(1);
    });

    it("点开着的岗位消失时那一行跟着没了，别的不点开", async () => {
        let list: readonly ProfileEntry[] = [MAIN, MINE];
        const remote = fakeRemote({listed: () => list});
        const {wrapper} = open({remote});
        await listed(wrapper);
        await openRow(wrapper, "user.mine");
        list = [MAIN];
        remote.fire();
        await waitUntil("行没了", () => !wrapper.find("[data-profile-item='user.mine']").exists());
        expect(details(wrapper)).toEqual([]);
        expect(wrapper.get("[data-profile-item='nbook.agent.main']").attributes("aria-expanded")).toBe("false");
    });
});

describe("列表", () => {
    it("进来时都收着，后台的排在最后并带标记；点一行就地展开，同时只开一个，再点收起", async () => {
        const {wrapper} = open();
        await listed(wrapper);
        const items = () => wrapper.findAll("[data-profile-item]");
        expect(items().map((item) => item.attributes("data-profile-item"))).toEqual(["nbook.agent.main", "user.mine", "nbook.agent.session-title"]);
        expect(items().map((item) => item.attributes("aria-expanded"))).toEqual(["false", "false", "false"]);
        expect(items().map((item) => item.text().includes("后台"))).toEqual([false, false, true]);
        await openRow(wrapper, "nbook.agent.main");
        await openRow(wrapper, "user.mine");
        expect(items().map((item) => item.attributes("aria-expanded"))).toEqual(["false", "true", "false"]);
        await items()[1]!.trigger("click");
        await waitUntil("收起", () => details(wrapper).length === 0);
    });

    it("名字下面写用什么模型、几件工具；跟随默认时写跟到的角色；有问题的写问题，行尾写状态", async () => {
        const lacking: ProfileEntry = {...MINE, key: "user.lacking", name: "缺工具", status: "unavailable", problem: {code: "tools-missing", tools: ["web_search"]}};
        const broken: ProfileEntry = {...MINE, key: "user.broken", name: "坏的", status: "error", problem: {code: "load-failed", file: "broken.profile.tsx", message: "x 没有定义"}};
        const {wrapper} = open({remote: fakeRemote({listed: () => [MAIN, lacking, broken]}), values: {[agentSettings.settings.profileSettings.key]: {"user.lacking": {role: "main"}}}});
        await listed(wrapper);
        const main = wrapper.get("[data-profile-item='nbook.agent.main']");
        expect(main.text()).toContain("用主力，2 件工具");
        expect(main.find("[data-settings-disclosure-status]").exists()).toBe(false);
        expect(main.attributes("aria-describedby")).toBeUndefined();
        const statusOf = (key: string) => {
            const item = wrapper.get(`[data-profile-item='${key}']`);
            return {text: item.text(), said: document.getElementById(item.attributes("aria-describedby") ?? "")?.textContent, tone: item.get("[data-settings-disclosure-status]").attributes("data-tone")};
        };
        // 缺工具的不可用是警示色。
        expect(statusOf("user.lacking")).toMatchObject({said: "不可用", tone: "warning"});
        expect(statusOf("user.lacking").text).toContain("缺少必需工具 web_search");
        expect(statusOf("user.broken")).toMatchObject({said: "有错误", tone: "error"});
        expect(statusOf("user.broken").text).toContain("x 没有定义");
    });

    it("模型还没取到时不写用什么模型", async () => {
        const {wrapper} = open({snapshot: null});
        await listed(wrapper);
        const row = wrapper.get("[data-profile-item='nbook.agent.main']").text();
        expect(row).toContain("2 件工具");
        expect(row).not.toContain("用");
    });

    it("后台的岗位照样能选模型", async () => {
        const {wrapper} = open();
        await listed(wrapper);
        await openRow(wrapper, "nbook.agent.session-title");
        expect(wrapper.find("[data-profile-model]").exists()).toBe(true);
    });
});

describe("打开时定位（输出 30）", () => {
    const current = () => document.querySelector("[data-profile-item][aria-expanded='true']")?.getAttribute("data-profile-item") ?? null;

    it("列表到了才取走；后台的 Profile 照样点开，并滚进视野", async () => {
        const remote = fakeRemote();
        remote.hold();
        const scrolled: string[] = [];
        const original = Element.prototype.scrollIntoView;
        Element.prototype.scrollIntoView = function (this: Element) {
            scrolled.push(this.getAttribute("data-profile-item") ?? this.tagName);
        };
        cleanup.push(() => void (Element.prototype.scrollIntoView = original));
        const {focus} = open({remote, focus: TITLE.key});
        await waitUntil("开始取目录", () => remote.calls.includes("profiles"));
        expect(focus.value).toBe(TITLE.key);
        remote.resume();
        await waitUntil("点开后台的那个", () => current() === TITLE.key, {timeoutMs: 20_000});
        expect(focus.value).toBeNull();
        await waitUntil("内容出来", () => document.querySelector(`[data-profile-detail='${TITLE.key}']`) !== null);
        await waitUntil("滚进视野", () => scrolled.includes(TITLE.key));
    });

    it("认不出的 key 取走后忽略，一个都不点开", async () => {
        const {wrapper, focus} = open({focus: "user.nowhere"});
        await listed(wrapper);
        await waitUntil("取走", () => focus.value === null);
        await flushPromises();
        expect(current()).toBeNull();
    });

    it("页面开着时来的定位也生效", async () => {
        const {wrapper, focus} = open();
        await ready(wrapper);
        expect(current()).toBe(MAIN.key);
        focus.value = MINE.key;
        await waitUntil("选中", () => current() === MINE.key);
        expect(focus.value).toBeNull();
    });
});

describe("模型的写入", () => {
    const settingsValue = (settings: ReturnType<typeof open>["settings"]) => settings.get(agentSettings.settings.profileSettings);

    it("选模型、选角色、跟随默认写回设置，回执前页面已经显示新值", async () => {
        const {wrapper, settings} = open();
        await ready(wrapper);
        const detail = wrapper.findComponent(ProfileDetail);
        detail.vm.$emit("model", "p/a");
        await wrapper.vm.$nextTick();
        expect(wrapper.findComponent(ProfileDetail).props("profile").model.value).toBe("p/a");
        await waitUntil("写进设置", () => settingsValue(settings)["nbook.agent.main"]?.model === "p/a");

        wrapper.findComponent(ProfileDetail).vm.$emit("model", "role:main");
        await waitUntil("换成角色", () => settingsValue(settings)["nbook.agent.main"]?.role === "main");
        expect(settingsValue(settings)["nbook.agent.main"]?.model).toBeUndefined();

        wrapper.findComponent(ProfileDetail).vm.$emit("model", "");
        await waitUntil("跟随默认时不留 key", () => settingsValue(settings)["nbook.agent.main"] === undefined);
    });

    it("连着改两个 Profile 不等结算，两个都存下；旧文件里不再生效的审批模式在写这个 Profile 时去掉", async () => {
        const {wrapper, settings} = open({values: {[agentSettings.settings.profileSettings.key]: {"nbook.agent.main": {approvalMode: "yolo"}}}});
        await ready(wrapper);
        // 从页面组件发：等第二行点开的工夫里，第一次写入可能已经结算。
        const page = wrapper.findComponent(ProfileSettingsPage);
        page.vm.$emit("model", "nbook.agent.main", "p/a");
        page.vm.$emit("model", "user.mine", "role:main");
        await waitUntil("都存下", () => settingsValue(settings)["user.mine"]?.role === "main");
        expect(settingsValue(settings)).toEqual({"nbook.agent.main": {model: "p/a"}, "user.mine": {role: "main"}});
    });

    it("写失败走窗口通知，页面回到设置里的实际值", async () => {
        const {wrapper, settings, failures} = open();
        await ready(wrapper);
        const update = settings.update.bind(settings);
        settings.update = (async () => ({ok: false, code: "unavailable", detail: ""})) as never;
        wrapper.findComponent(ProfileDetail).vm.$emit("model", "p/a");
        await waitUntil("通知", () => failures.length === 1);
        await flushPromises();
        expect(wrapper.findComponent(ProfileDetail).props("profile").model.value).toBe("");
        settings.update = update;
    });
});

describe("工具", () => {
    const bindings = (settings: ReturnType<typeof open>["settings"]) => settings.get(agentSettings.settings.toolBindings);
    const removeButton = (wrapper: ReturnType<typeof open>["wrapper"], id: string) => wrapper.get(`[data-profile-tool="${id}"] [data-profile-tool-remove]`);
    const addDialog = () => document.body.querySelector("[data-profile-add-tools]")!;
    const click = (element: Element | null | undefined) => (element as HTMLElement).click();
    const confirmAdd = () => click([...addDialog().querySelectorAll("button")].find((button) => button.textContent?.trim() === "完成"));

    it("必需的标必需、没有去掉按钮；可访问名称分得清同名工具", async () => {
        const {wrapper} = open({values: {[agentSettings.settings.toolBindings.key]: {"nbook.agent.main": {added: ["plot.search"], removed: []}}}});
        await ready(wrapper);
        expect(wrapper.get("[data-profile-tool='nbook.agent.read']").find("[data-profile-tool-remove]").exists()).toBe(false);
        expect(removeButton(wrapper, "nbook.agent.edit").attributes("aria-label")).toContain("nbook.agent.edit");
        expect(wrapper.findAll("[data-profile-tool-group]").map((group) => group.attributes("data-profile-tool-group"))).toEqual(["nbook.agent", "nbook.plot"]);
    });

    it("去掉写进 removed；连点两个不等结算，两个都生效；页面立刻不再列", async () => {
        const remote = fakeRemote({listed: () => [{...MAIN, tools: {required: ["nbook.agent.read"], optional: ["nbook.agent.edit", "plot.search"]}}]});
        const {wrapper, settings} = open({remote});
        await ready(wrapper);
        await removeButton(wrapper, "nbook.agent.edit").trigger("click");
        await removeButton(wrapper, "plot.search").trigger("click");
        expect(wrapper.find("[data-profile-tool='nbook.agent.edit']").exists()).toBe(false);
        expect(wrapper.find("[data-profile-tool='plot.search']").exists()).toBe(false);
        await waitUntil("两个都写下", () => bindings(settings)["nbook.agent.main"]?.removed.length === 2);
        expect(bindings(settings)["nbook.agent.main"]).toEqual({added: [], removed: ["nbook.agent.edit", "plot.search"]});
    });

    it("全局对象一行（输出 28、29）：带对象标记；“×”按对象写进 objects.removed，方法的旧条目一并删掉；对话框里按对象加回", async () => {
        const ui = (method: string): ToolCatalogEntry => ({id: `nbook.page-agent.${method}`, description: method, providerName: `ui_${method}`, effect: "read", plugin: "nbook.page-agent", defaultForAll: true, object: {name: "ui", method, description: "看懂并引导界面"}});
        const remote = fakeRemote({catalog: [...TOOLS, {id: "nbook.agent.eval", description: "跑代码", providerName: "eval", effect: "exec", plugin: "nbook.agent"}, ui("snapshot"), ui("highlight")], listed: () => [{...MAIN, tools: {required: ["nbook.agent.read"], optional: ["nbook.agent.eval"]}}]});
        const {wrapper, settings} = open({remote, values: {[agentSettings.settings.toolBindings.key]: {"nbook.agent.main": {added: [], removed: ["nbook.page-agent.snapshot"]}}}});
        await ready(wrapper);
        const row = wrapper.get("[data-profile-tool-object='ui']");
        expect(row.attributes("data-profile-tool")).toBe("object:ui");
        // 读屏名字写对象的方法（`ui.*`），不写页面内部的行 id。
        expect(row.get("[data-profile-tool-remove]").attributes("aria-label")).toBe("去掉 ui（ui.*）");
        await row.get("[data-profile-tool-remove]").trigger("click");
        await waitUntil("按对象写下", () => bindings(settings)["nbook.agent.main"]?.objects?.removed.length === 1 || null);
        expect(bindings(settings)["nbook.agent.main"]).toEqual({added: [], removed: [], objects: {added: [], removed: ["ui"]}});
        expect(wrapper.find("[data-profile-tool-object='ui']").exists()).toBe(false);

        await wrapper.get("[data-profile-tools-add]").trigger("click");
        await waitUntil("对话框", () => addDialog() !== null);
        click(addDialog().querySelector("[data-add-tool='object:ui'] [data-add-tool-toggle]"));
        await flushPromises();
        confirmAdd();
        await waitUntil("加回后清掉这一项", () => bindings(settings)["nbook.agent.main"] === undefined || null);
        expect(wrapper.find("[data-profile-tool-object='ui']").exists()).toBe(true);
    });

    it("恢复默认删掉这个 key，别的 Profile 不动", async () => {
        const other = {added: ["plot.search"], removed: []};
        const {wrapper, settings} = open({values: {[agentSettings.settings.toolBindings.key]: {"nbook.agent.main": {added: [], removed: ["nbook.agent.edit"]}, "user.mine": other}}});
        await ready(wrapper);
        await wrapper.get("[data-profile-tools-restore]").trigger("click");
        await waitUntil("删掉", () => bindings(settings)["nbook.agent.main"] === undefined);
        expect(bindings(settings)).toEqual({"user.mine": other});
        expect(wrapper.find("[data-profile-tools-restore]").exists()).toBe(false);
    });

    it("添加：一次写入多项，同名的同一次换掉，取消不写，没改动直接关", async () => {
        const {wrapper, settings} = open();
        await ready(wrapper);
        await wrapper.get("[data-profile-tools-add]").trigger("click");
        await waitUntil("对话框", () => addDialog() !== null);
        const toggle = (id: string) => click(addDialog().querySelector(`[data-add-tool="${id}"] [data-add-tool-toggle]`));
        expect(addDialog().querySelector("[data-add-tool='nbook.agent.edit-replace'] [data-add-tool-replaces]")).not.toBeNull();
        toggle("plot.search");
        toggle("nbook.agent.edit-replace");
        await flushPromises();
        confirmAdd();
        await waitUntil("写下", () => bindings(settings)["nbook.agent.main"] !== undefined);
        expect(bindings(settings)["nbook.agent.main"]).toEqual({added: ["nbook.agent.edit-replace", "plot.search"], removed: ["nbook.agent.edit"]});
        await waitUntil("完成后关掉", () => document.body.querySelector("[data-profile-add-tools]") === null || wrapper.findComponent({name: "AddToolsDialog"}).props("open") === false);
    });

    it("添加：必需的同名工具换不了，按钮停用并写原因", async () => {
        const remote = fakeRemote({listed: () => [{...MAIN, tools: {required: ["nbook.agent.edit"], optional: []}}]});
        const {wrapper} = open({remote});
        await ready(wrapper);
        await wrapper.get("[data-profile-tools-add]").trigger("click");
        await waitUntil("对话框", () => addDialog() !== null);
        const row = addDialog().querySelector("[data-add-tool='nbook.agent.edit-replace']")!;
        expect((row.querySelector("[data-add-tool-toggle]") as HTMLButtonElement).disabled).toBe(true);
        expect(row.textContent).toContain("必需");
    });

    it("添加：写失败留在对话框并写原因，不走窗口通知", async () => {
        const {wrapper, settings, failures} = open();
        await ready(wrapper);
        settings.update = (async () => ({ok: false, code: "unavailable", detail: ""})) as never;
        await wrapper.get("[data-profile-tools-add]").trigger("click");
        await waitUntil("对话框", () => addDialog() !== null);
        click(addDialog().querySelector("[data-add-tool='plot.search'] [data-add-tool-toggle]"));
        await flushPromises();
        confirmAdd();
        await waitUntil("写出原因", () => wrapper.findComponent({name: "AddToolsDialog"}).props("status") !== "");
        expect(wrapper.findComponent({name: "AddToolsDialog"}).props("open")).toBe(true);
        expect(failures).toEqual([]);
    });

    it("添加：打开期间目录变了，候选不刷新；完成时按当时的设置值写，别处的改动留着", async () => {
        let list: readonly ProfileEntry[] = [MAIN];
        const remote = fakeRemote({listed: () => list});
        const {wrapper, settings} = open({remote});
        await ready(wrapper);
        await wrapper.get("[data-profile-tools-add]").trigger("click");
        await waitUntil("对话框", () => addDialog() !== null);
        const rows = () => [...addDialog().querySelectorAll("[data-add-tool]")].map((row) => row.getAttribute("data-add-tool"));
        const before = rows();
        // 候选里的工具变成 Profile 本来就有的；别处同时改了另一个 Profile 的绑定。
        list = [{...MAIN, tools: {required: ["nbook.agent.read"], optional: ["nbook.agent.edit", "plot.search"]}}];
        remote.fire();
        await flushPromises();
        expect(rows()).toEqual(before);
        await settings.update(agentSettings.settings.toolBindings, {"user.mine": {added: ["plot.search"], removed: []}});
        click(addDialog().querySelector("[data-add-tool='nbook.agent.edit-replace'] [data-add-tool-toggle]"));
        await flushPromises();
        confirmAdd();
        await waitUntil("写下", () => bindings(settings)["nbook.agent.main"] !== undefined);
        expect(bindings(settings)["user.mine"]).toEqual({added: ["plot.search"], removed: []});
    });

    it("点开的岗位变了，对话框关掉", async () => {
        const {wrapper} = open();
        await ready(wrapper);
        await wrapper.get("[data-profile-tools-add]").trigger("click");
        await waitUntil("对话框", () => addDialog() !== null);
        await openRow(wrapper, "user.mine");
        await waitUntil("关掉", () => addDialog() === null);
    });
});

describe("Skill（skills.md 的白名单）", () => {
    const skill = (name: string): SkillEntry => ({id: `user.${name}`, name, description: `${name} 的说明`, source: "user", location: `skills://user.${name}/SKILL.md`, status: "ready"});
    /** 窗口的 Skill 目录：页面只读它的条目。 */
    const skillsClient = (entries: readonly SkillEntry[]): SkillsClient => ({entries: shallowRef(entries), recent: shallowRef([]), ensure: () => undefined, touch: () => undefined});
    const profileSettings = (settings: ReturnType<typeof open>["settings"]) => settings.get(agentSettings.settings.profileSettings);

    it("声明全部的 Profile：去掉的写进 removed、收进“已去掉”；加回清掉这一项；工具一节不受影响", async () => {
        const remote = fakeRemote({listed: () => [{...MAIN, skills: {allowed: "all"}}]});
        const {wrapper, settings} = open({remote, skills: skillsClient([skill("style-guide"), skill("tts-preview")])});
        await ready(wrapper);
        const section = () => wrapper.get("[data-profile-skills]");
        expect(section().findAll("[data-profile-tool]").map((row) => row.attributes("data-profile-tool"))).toEqual(["user.style-guide", "user.tts-preview"]);

        await section().get("[data-profile-tool='user.tts-preview'] [data-profile-tool-remove]").trigger("click");
        await waitUntil("写下 removed", () => profileSettings(settings)["nbook.agent.main"]?.skills !== undefined);
        expect(profileSettings(settings)["nbook.agent.main"]?.skills).toEqual({added: [], removed: ["user.tts-preview"]});
        expect(section().get("[data-profile-tool-group='removed'] [data-profile-tool-add-back]").text()).toBe("加回");

        await section().get("[data-profile-tool-add-back]").trigger("click");
        await waitUntil("加回后清掉", () => profileSettings(settings)["nbook.agent.main"]?.skills === undefined);
        expect(section().find("[data-profile-tool-group='removed']").exists()).toBe(false);
        expect(settings.get(agentSettings.settings.toolBindings)).toEqual({});
    });

    it("没有 Skill 目录时没有这一节", async () => {
        const {wrapper} = open();
        await ready(wrapper);
        expect(wrapper.find("[data-profile-skills]").exists()).toBe(false);
    });
});

describe("表情包（stickers.md 输出 19、profile-settings.md 输出 27）", () => {
    const summary = (folder: string, extra: Partial<StickerPackSummary> = {}): StickerPackSummary => ({id: `user.${folder}`, folder, source: "user", title: folder, status: "ok", count: 3, thumbnail: `/api/nbook.stickers/image/user.${folder}/a.png?v=1-1`, unrecognized: 0, unlisted: 0, ...extra});
    const packsClient = (entries: readonly StickerPackSummary[]): StickerPacksClient => ({entries: shallowRef(entries), ensure: () => undefined});
    const profileSettings = (settings: ReturnType<typeof open>["settings"]) => settings.get(agentSettings.settings.profileSettings);

    it("没有声明的 Profile：添加写进 added；行带显示名、表情数与缩略图，插件的一组按插件名、内置的在最后；恢复默认清掉这一项", async () => {
        // 内置的一组在最后（输出 19），排在列表最前也一样。
        const {wrapper, settings} = open({stickerPacks: packsClient([summary("lyra-chibi", {id: "builtin.lyra-chibi", source: "builtin"}), summary("lyra", {title: "星璃", description: "星璃的表情"}), summary("cats", {id: "acme.cute.cats", source: "plugin", plugin: {id: "acme.cute", title: "可爱表情"}, thumbnail: null})])});
        await ready(wrapper);
        const section = () => wrapper.get("[data-profile-stickers]");
        expect(section().findAll("[data-profile-tool]")).toHaveLength(0);
        await section().get("[data-profile-tools-add]").trigger("click");
        // 页面上每一节都有自己的“添加”对话框：取表情包这一节的。
        const dialog = section().findComponent({name: "AddToolsDialog"});
        await waitUntil("对话框", () => dialog.props("open") === true || null);
        expect(dialog.props("candidates").map((group: {provider: string}) => group.provider)).toEqual(["我的表情包", "可爱表情", "内置表情包"]);
        // 对话框的“完成”交出选中的项（选项的点选另有工具一节的用例）。
        dialog.vm.$emit("done", {add: ["user.lyra"]});
        await waitUntil("写下 added", () => profileSettings(settings)["nbook.agent.main"]?.stickers !== undefined || null);
        expect(profileSettings(settings)["nbook.agent.main"]?.stickers).toEqual({added: ["user.lyra"], removed: []});
        await waitUntil("列出星璃", () => section().find("[data-profile-tool='user.lyra']").exists() || null);
        const row = section().get("[data-profile-tool='user.lyra']");
        expect(row.text()).toContain("星璃");
        expect(row.text()).toContain("3 个表情 · 星璃的表情");
        expect(row.get("img").attributes("src")).toBe("/api/nbook.stickers/image/user.lyra/a.png?v=1-1");
        await section().get("[data-profile-tools-restore]").trigger("click");
        await waitUntil("恢复默认后清掉", () => profileSettings(settings)["nbook.agent.main"]?.stickers === undefined || null);
    });

    it("声明了表情包的 Profile：去掉的写进 removed、收进“已去掉”，加回清掉这一项", async () => {
        const remote = fakeRemote({listed: () => [{...MAIN, stickers: {allowed: ["user.lyra"]}}]});
        const {wrapper, settings} = open({remote, stickerPacks: packsClient([summary("lyra")])});
        await ready(wrapper);
        const section = () => wrapper.get("[data-profile-stickers]");
        await section().get("[data-profile-tool='user.lyra'] [data-profile-tool-remove]").trigger("click");
        await waitUntil("写下 removed", () => profileSettings(settings)["nbook.agent.main"]?.stickers !== undefined || null);
        expect(profileSettings(settings)["nbook.agent.main"]?.stickers).toEqual({added: [], removed: ["user.lyra"]});
        await section().get("[data-profile-tool-group='removed'] [data-profile-tool-add-back]").trigger("click");
        await waitUntil("加回后清掉", () => profileSettings(settings)["nbook.agent.main"]?.stickers === undefined || null);
        expect(profileSettings(settings)["nbook.agent.main"]?.skills).toBeUndefined();
    });

    it("表情包都删光了：白名单里的列在“已删除或不可用”；从来没有过表情包、也没有设置的 Profile 没有这一节", async () => {
        const remote = fakeRemote({listed: () => [{...MAIN, stickers: {allowed: ["user.lyra"]}}, MINE]});
        const {wrapper} = open({remote, stickerPacks: packsClient([])});
        await ready(wrapper);
        expect(wrapper.get("[data-profile-stickers] [data-profile-tool-group='gone'] [data-profile-tool='user.lyra']").text()).toContain("user.lyra");
        await openRow(wrapper, "user.mine");
        expect(wrapper.find("[data-profile-stickers]").exists()).toBe(false);
    });
});

describe("用户级 Profile", () => {
    const dialog = () => document.body.querySelector("[data-profile-new]");
    const buttonIn = (root: Element, label: string) => [...root.querySelectorAll("button")].find((button) => button.textContent?.trim() === label) as HTMLButtonElement;
    const typeName = async (value: string) => {
        const input = dialog()!.querySelector("input")!;
        input.value = value;
        input.dispatchEvent(new Event("input"));
        await flushPromises();
    };

    it("新建：名字原样交给服务端，出现在列表里并选中；“打开文件”打开之后设置窗口让开，没打开就留着", async () => {
        let list: readonly ProfileEntry[] = [MAIN];
        const remote = fakeRemote({listed: () => list});
        (remote.remote as {createUserProfile: unknown}).createUserProfile = async (input: {name: string}) => {
            list = [MAIN, {...MINE, key: "user.jiao-dui-yuan", name: input.name}];
            return {ok: true, value: {key: "user.jiao-dui-yuan", address: "user://profiles/jiao-dui-yuan.profile.tsx"}};
        };
        const opened: string[] = [];
        let opens = false;
        const {wrapper, left} = open({remote, openFile: (address) => {
            opened.push(address);
            return opens;
        }});
        await ready(wrapper);
        await wrapper.get("[data-profile-create]").trigger("click");
        await waitUntil("对话框", () => dialog() !== null);
        await typeName("  校对员 ");
        buttonIn(dialog()!, "新建").click();
        await waitUntil("选中新的", () => wrapper.find("[data-profile-detail='user.jiao-dui-yuan']").exists());
        expect(wrapper.get("[data-profile-item='user.jiao-dui-yuan']").text()).toContain("校对员");
        expect(opened).toEqual([]);
        await wrapper.get("[data-profile-open-file]").trigger("click");
        await flushPromises();
        expect(opened).toEqual(["user://profiles/jiao-dui-yuan.profile.tsx"]);
        expect(left).toEqual([]);
        opens = true;
        await wrapper.get("[data-profile-open-file]").trigger("click");
        await flushPromises();
        expect(left).toEqual(["leave"]);
    });

    it("新建：目录事件接连来、重取被顶掉时，照样选中新的", async () => {
        let list: readonly ProfileEntry[] = [MAIN, MINE];
        const remote = fakeRemote({listed: () => list});
        (remote.remote as {createUserProfile: unknown}).createUserProfile = async (input: {name: string}) => {
            list = [MAIN, MINE, {...MINE, key: `user.${input.name}`, name: input.name}];
            // 建好之后、页面重取挂着时，服务端的目录事件也到了。
            remote.hold();
            void (async () => {
                await flushPromises();
                remote.fire();
                // 先放行被顶掉的那次，等页面处理完，才放行最新的：`await load()` 要等到最新的才算数。
                remote.releaseOne();
                await flushPromises();
                remote.resume();
            })();
            return {ok: true, value: {key: `user.${input.name}`, address: `user://profiles/${input.name}.profile.tsx`}};
        };
        const {wrapper} = open({remote});
        await listed(wrapper);
        await openRow(wrapper, "user.mine");
        await wrapper.get("[data-profile-create]").trigger("click");
        await waitUntil("对话框", () => dialog() !== null);
        await typeName("racing");
        buttonIn(dialog()!, "新建").click();
        await waitUntil("选中新的", () => wrapper.find("[data-profile-detail='user.racing']").exists());
        await flushPromises();
        expect(wrapper.find("[data-profile-detail='user.racing']").exists()).toBe(true);
    });

    it("新建：名字不合规则不发请求；同名留在对话框写原因", async () => {
        const names: string[] = [];
        const remote = fakeRemote();
        (remote.remote as {createUserProfile: unknown}).createUserProfile = async (input: {name: string}) => {
            names.push(input.name);
            return {ok: false, code: "exists"};
        };
        const {wrapper} = open({remote});
        await ready(wrapper);
        await wrapper.get("[data-profile-create]").trigger("click");
        await waitUntil("对话框", () => dialog() !== null);
        buttonIn(dialog()!, "新建").click();
        await flushPromises();
        expect(dialog()!.textContent).toContain("先给岗位起个名字");
        await typeName("校".repeat(41));
        await flushPromises();
        expect(dialog()!.textContent).toContain("名字最多 40 个字");
        expect(names).toEqual([]);
        await typeName("mine");
        buttonIn(dialog()!, "新建").click();
        await waitUntil("写出原因", () => dialog()!.textContent?.includes("已经有叫这个名字的岗位") === true);
        expect(names).toEqual(["mine"]);
    });

    it("删除：确认文字写明不能恢复、会话变只读；确认后都收着，焦点到补位的那一行；取消不删", async () => {
        let list: readonly ProfileEntry[] = [MAIN, MINE, TITLE];
        const remote = fakeRemote({listed: () => list});
        const deleted: string[] = [];
        (remote.remote as {deleteUserProfile: unknown}).deleteUserProfile = async (input: {key: string}) => {
            deleted.push(input.key);
            list = [MAIN, TITLE];
            return {ok: true, value: {}};
        };
        const {wrapper} = open({remote});
        await listed(wrapper);
        await openRow(wrapper, "user.mine");
        await wrapper.get("[data-profile-delete]").trigger("click");
        const alert = () => document.body.querySelector("[role='alertdialog']");
        await waitUntil("确认框", () => alert() !== null);
        expect(alert()!.textContent).toContain("不能恢复");
        expect(alert()!.textContent).toContain("只读");
        buttonIn(alert()!, "取消").click();
        await waitUntil("确认框关掉", () => alert() === null);
        expect(deleted).toEqual([]);

        await wrapper.get("[data-profile-delete]").trigger("click");
        await waitUntil("确认框", () => alert() !== null);
        buttonIn(alert()!, "删除").click();
        await waitUntil("焦点到下一行", () => document.activeElement?.getAttribute("data-profile-item") === TITLE.key);
        expect(details(wrapper)).toEqual([]);
        expect(deleted).toEqual(["user.mine"]);
    });

    it("删除失败走窗口通知，Profile 还在", async () => {
        const remote = fakeRemote({listed: () => [MAIN, MINE]});
        (remote.remote as {deleteUserProfile: unknown}).deleteUserProfile = async () => ({ok: false, code: "unavailable"});
        const {wrapper, failures} = open({remote});
        await listed(wrapper);
        await openRow(wrapper, "user.mine");
        await wrapper.get("[data-profile-delete]").trigger("click");
        const alert = () => document.body.querySelector("[role='alertdialog']");
        await waitUntil("确认框", () => alert() !== null);
        buttonIn(alert()!, "删除").click();
        await waitUntil("通知", () => failures.length === 1);
        expect(wrapper.find("[data-profile-item='user.mine']").exists()).toBe(true);
    });
});

describe("别处抢先写了（设置项是一整份 Record）", () => {
    /** 这次写入发出之前，另一个窗口抢先写了别的 key：比较的值已经过时。只抢一次。 */
    function racing(settings: ReturnType<typeof open>["settings"], other: () => Promise<unknown>): void {
        const update = settings.update.bind(settings);
        settings.update = (async (setting: never, value: never, options: never) => {
            settings.update = update;
            await other();
            return update(setting, value, options);
        }) as never;
    }

    it("模型：重算后两边的 key 和同一 Profile 的别的字段都留着", async () => {
        const {wrapper, settings} = open();
        await ready(wrapper);
        const setting = agentSettings.settings.profileSettings;
        const skills = {added: [], removed: ["user.outline"]};
        racing(settings, () => settings.update(setting, {"nbook.agent.main": {skills}, "user.mine": {role: "main"}}));
        wrapper.findComponent(ProfileDetail).vm.$emit("model", "p/a");
        await waitUntil("写下", () => settings.get(setting)["nbook.agent.main"]?.model === "p/a");
        expect(settings.get(setting)).toEqual({"nbook.agent.main": {skills, model: "p/a"}, "user.mine": {role: "main"}});
    });

    it("工具：重算后别的 Profile 的绑定留着，这个 Profile 也按新值算", async () => {
        const {wrapper, settings} = open();
        await ready(wrapper);
        const setting = agentSettings.settings.toolBindings;
        const other = {added: ["plot.search"], removed: []};
        racing(settings, () => settings.update(setting, {"user.mine": other, "nbook.agent.main": {added: ["plot.search"], removed: []}}));
        await wrapper.get("[data-profile-tool='nbook.agent.edit'] [data-profile-tool-remove]").trigger("click");
        await waitUntil("写下", () => settings.get(setting)["nbook.agent.main"]?.removed.length === 1);
        expect(settings.get(setting)).toEqual({"user.mine": other, "nbook.agent.main": {added: ["plot.search"], removed: ["nbook.agent.edit"]}});
    });

    it("重试后还冲突：走窗口通知，页面回到设置里的实际值", async () => {
        const {wrapper, settings, failures} = open();
        await ready(wrapper);
        const setting = agentSettings.settings.profileSettings;
        const update = settings.update.bind(settings);
        let counter = 0;
        settings.update = (async (definition: never, value: never, options: never) => {
            counter += 1;
            await update(setting, {"user.mine": {role: `r${String(counter)}`}});
            return update(definition, value, options);
        }) as never;
        wrapper.findComponent(ProfileDetail).vm.$emit("model", "p/a");
        await waitUntil("通知", () => failures.length === 1);
        await flushPromises();
        expect(counter).toBe(2);
        expect(wrapper.findComponent(ProfileDetail).props("profile").model.value).toBe("");
    });

    it("前一次写失败、后一次还在队里：后一次照常生效，失败的不留在页面上", async () => {
        const {wrapper, settings, failures} = open();
        await ready(wrapper);
        const setting = agentSettings.settings.profileSettings;
        const update = settings.update.bind(settings);
        let first = true;
        settings.update = (async (definition: never, value: never, options: never) => {
            if (first) {
                first = false;
                return {ok: false, code: "unavailable", detail: ""};
            }
            return update(definition, value, options);
        }) as never;
        const page = wrapper.findComponent(ProfileSettingsPage);
        page.vm.$emit("model", "nbook.agent.main", "p/a");
        page.vm.$emit("model", "user.mine", "role:main");
        await waitUntil("通知", () => failures.length === 1);
        await waitUntil("后一次写下", () => settings.get(setting)["user.mine"]?.role === "main");
        await flushPromises();
        expect(settings.get(setting)["nbook.agent.main"]).toBeUndefined();
        expect(wrapper.findComponent(ProfileDetail).props("profile").model.value).toBe("");
    });
});

describe("只读", () => {
    it("这一层不能写时写入控件停用，“打开文件”照常", async () => {
        const opened: string[] = [];
        const {wrapper} = open({writable: false, openFile: (address) => opened.push(address) > 0});
        await listed(wrapper);
        await openRow(wrapper, "user.mine");
        expect(wrapper.get("[data-profile-delete]").attributes("disabled")).toBeDefined();
        expect(wrapper.get("[data-profile-model] input").attributes("disabled")).toBeDefined();
        expect(wrapper.get("[data-profile-create]").attributes("disabled")).toBeDefined();
        await wrapper.get("[data-profile-open-file]").trigger("click");
        expect(opened).toEqual(["user://profiles/mine.profile.tsx"]);
    });
});
