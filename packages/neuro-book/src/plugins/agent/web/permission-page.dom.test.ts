/**
 * “动手前先问”页与规则写入（docs/specs/agent/permissions.md 输出 22、23）：配置是设置场景的局部宿主（产品里同一个配置实例），用户层的拥有者在内存里。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {readonly, ref} from "vue";
import type {Ref} from "vue";

import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingsService} from "nbook/shared/settings";
import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import type {Rule} from "../shared/permissions";
import {agentSettings} from "../shared/settings";
import {agentCatalogs} from "./text";
import PermissionRulesPage from "./components/PermissionRulesPage.vue";
import {permissionsPage} from "./permission-page";
import {createRulesWriter} from "./permission-writes";
import {createSettingWriter} from "./setting-writes";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

const rule = (pattern: string, action: Rule["action"] = "allow"): Rule => ({tool: "shell", when: {type: "command", pattern}, action});
const RULES_KEY = agentSettings.settings.permissionRules.key;

function settingsWith(rules: readonly Rule[]) {
    const settings = Object.values(agentSettings.settings).map((definition) => ({plugin: "nbook.agent", definition}));
    const host = createSettingsHost({settings, sections: [], user: {values: rules.length === 0 ? {} : {[RULES_KEY]: rules}}, notify: () => undefined, report: () => undefined});
    cleanup.push(() => host.dispose());
    return host.service("nbook.agent");
}

describe("规则写入", () => {
    it("同一拍追加两次，两条都存下，先后不变", async () => {
        const settings = settingsWith([rule("git *", "deny")]);
        const writer = createRulesWriter(settings);
        const results = await Promise.all([writer.append([rule("touch *")]), writer.append([rule("mkdir *")])]);
        expect(results.every((result) => result.ok)).toBe(true);
        expect(settings.get(agentSettings.settings.permissionRules)).toEqual([rule("git *", "deny"), rule("touch *"), rule("mkdir *")]);
    });

    it("键还不在用户层时也能写", async () => {
        const settings = settingsWith([]);
        expect(await createRulesWriter(settings).append([rule("touch *")])).toEqual({ok: true});
        expect(settings.get(agentSettings.settings.permissionRules)).toEqual([rule("touch *")]);
    });
});

describe("写入队列（别处抢先写了）", () => {
    /** 这个写入发出之前，另一个窗口抢先写了 `other`：比较的值已经过时。只抢前 `times` 次。 */
    const raced = (settings: SettingsService, other: () => Rule[], times = 1): SettingsService => {
        let left = times;
        return {
            ...settings,
            inspect: settings.inspect.bind(settings),
            get: settings.get.bind(settings),
            update: (async (setting: never, value: never, options: never) => {
                if (left > 0) {
                    left -= 1;
                    await settings.update(agentSettings.settings.permissionRules, other());
                }
                return settings.update(setting, value, options);
            }) as SettingsService["update"],
        };
    };

    it("edit 按新值再求一次，两边的都留下", async () => {
        const settings = settingsWith([]);
        const writer = createSettingWriter(raced(settings, () => [rule("别处 *")]), agentSettings.settings.permissionRules);
        expect(await writer.edit((current) => [...current, rule("这里 *")])).toEqual({ok: true});
        expect(settings.get(agentSettings.settings.permissionRules)).toEqual([rule("别处 *"), rule("这里 *")]);
    });

    it("edit 重试一次后还冲突就交回 conflict，不再写", async () => {
        const settings = settingsWith([]);
        let counter = 0;
        const writer = createSettingWriter(raced(settings, () => [rule(`别处 ${String((counter += 1))}`)], 2), agentSettings.settings.permissionRules);
        expect(await writer.edit((current) => [...current, rule("这里 *")])).toMatchObject({ok: false, code: "conflict"});
        expect(settings.get(agentSettings.settings.permissionRules)).toEqual([rule("别处 2")]);
    });

    it("replace 不重试：得 conflict，别处的改动留着", async () => {
        const settings = settingsWith([]);
        const writer = createSettingWriter(raced(settings, () => [rule("别处 *")]), agentSettings.settings.permissionRules);
        expect(await writer.replace([rule("这里 *")])).toMatchObject({ok: false, code: "conflict"});
        expect(settings.get(agentSettings.settings.permissionRules)).toEqual([rule("别处 *")]);
    });

    it("连着 edit 两次不等结算，都在上一次的结果上求", async () => {
        const settings = settingsWith([]);
        const writer = createSettingWriter(settings, agentSettings.settings.permissionRules);
        const results = await Promise.all([writer.edit((current) => [...current, rule("一 *")]), writer.edit((current) => [...current, rule("二 *")])]);
        expect(results.every((result) => result.ok)).toBe(true);
        expect(settings.get(agentSettings.settings.permissionRules)).toEqual([rule("一 *"), rule("二 *")]);
    });
});

function open(options: {readonly rules?: readonly Rule[]; readonly project?: string | null; readonly projectResult?: unknown; readonly writable?: boolean; readonly layer?: "user" | "project"; readonly openBots?: () => void; readonly opens?: boolean} = {}) {
    const text = createHostTextEngine({locale: "zh-CN", strict: true});
    text.register("nbook.agent", agentCatalogs.catalogs, agentCatalogs.source);
    text.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
    const settings = settingsWith(options.rules ?? []);
    const failures: string[] = [];
    const reports: string[] = [];
    const files: string[] = [];
    let left = 0;
    const page = permissionsPage(PermissionRulesPage, {
        settings,
        remote: {projectPermissionRules: async () => (options.projectResult ?? {ok: true, value: []}) as never},
        project: options.project ?? null,
        text: text.port,
        writer: createRulesWriter(settings),
        report: (code) => void reports.push(code),
        hasBots: () => options.openBots !== undefined,
        openBots: () => options.openBots?.(),
        openFile: async (address) => {
            files.push(address);
            return options.opens !== false;
        },
    });
    const context = {
        id: "nbook.agent.permissions",
        layer: readonly(ref(options.layer ?? "user")) as Readonly<Ref<"user" | "project">>,
        projectTitle: readonly(ref("雨夜")),
        writable: readonly(ref(options.writable ?? true)),
        options: {},
        reportWriteFailure: (subject: string) => void failures.push(subject),
        leave: () => void (left += 1),
    } as unknown as SettingsPageContext;
    const wrapper = mount(page, {global: {provide: provideText(text.port)}, props: {context}, attachTo: document.body});
    cleanup.push(() => wrapper.unmount());
    return {settings, wrapper, failures, reports, files, left: () => left};
}
const stored = (settings: ReturnType<typeof settingsWith>) => settings.get(agentSettings.settings.permissionRules);

/** 像用户那样打开一个下拉菜单（焦点在按钮上按↓，菜单画在 body 下），点名字对得上的那一项。 */
async function pick(trigger: Element, label: string): Promise<void> {
    const button = trigger.matches("button") ? trigger : trigger.querySelector("button")!;
    (button as HTMLElement).focus();
    button.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true, cancelable: true}));
    const item = await vi.waitFor(() => {
        const items = [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")];
        const found = items.find((node) => node.textContent?.trim() === label);
        if (found === undefined) throw new Error(`菜单里没有“${label}”，有：${items.map((node) => node.textContent?.trim()).join("、")}`);
        return found;
    });
    item.click();
    await flushPromises();
    await vi.waitFor(() => expect(document.body.querySelector("[role='menu']")).toBeNull());
}

describe("动手前先问页", () => {
    const row = (wrapper: ReturnType<typeof open>["wrapper"], id: string) => wrapper.get(`[data-permission-deed='${id}']`);
    const cell = (wrapper: ReturnType<typeof open>["wrapper"], id: string, action: string) => row(wrapper, id).get(`[data-permission-choice='${action}']`);
    const mode = (settings: ReturnType<typeof settingsWith>) => settings.get(agentSettings.settings.approvalMode);

    it("新对话的松紧：上面的分段与矩阵里的线是同一项，改哪边都写下，各行跟着变", async () => {
        const {settings, wrapper} = open();
        await flushPromises();
        expect(row(wrapper, "edit").attributes("data-action")).toBe("ask");
        const line = wrapper.get("[data-permission-line]");
        expect(line.attributes("aria-valuenow")).toBe("0");
        await line.trigger("keydown", {key: "ArrowDown"});
        await flushPromises();
        expect(mode(settings)).toBe("allow-writes");
        expect(row(wrapper, "edit").attributes("data-action")).toBe("allow");
        expect(row(wrapper, "command").attributes("data-action")).toBe("ask");

        await wrapper.get("[data-approval-mode]").findAll("[role='radio']").at(-1)!.trigger("click");
        await flushPromises();
        expect(mode(settings)).toBe("yolo");
        expect(line.attributes("aria-valuetext")).toBe("都放手");
        // 全部放行时“先问我”不起作用，挑不了。
        expect(cell(wrapper, "command", "ask").attributes("disabled")).toBeDefined();
    });

    it("挑一格写成规则，右边举的例子跟着换；挑回这一档本来的做法、点“还原”都不留规则", async () => {
        const {settings, wrapper} = open({rules: [rule("git push *", "deny")]});
        await flushPromises();
        const talk = () => wrapper.get("[data-permission-talk]").text();
        await cell(wrapper, "command", "deny").trigger("click");
        await flushPromises();
        expect(stored(settings).filter((item) => item.when === undefined)).toEqual([{tool: "nbook.agent.shell", action: "deny"}, {tool: "nbook.agent.eval", action: "deny"}]);
        expect(stored(settings)[0]).toEqual(rule("git push *", "deny"));
        expect(row(wrapper, "command").attributes("data-action")).toBe("deny");
        // 矩阵写的不在下面的规矩里再列一遍。
        expect(wrapper.findAll("[data-permission-own] [data-permission-rule]")).toHaveLength(1);

        await row(wrapper, "command").trigger("click");
        expect(talk()).toContain("没跑命令。");
        await cell(wrapper, "command", "ask").trigger("click");
        await flushPromises();
        expect(stored(settings)).toEqual([rule("git push *", "deny")]);

        await cell(wrapper, "command", "allow").trigger("click");
        await flushPromises();
        expect(stored(settings)).toHaveLength(3);
        await row(wrapper, "command").get("[data-permission-reset]").trigger("click");
        await flushPromises();
        expect(stored(settings)).toEqual([rule("git push *", "deny")]);
    });

    it("例子里的“以后都不用问”把这一类放开", async () => {
        const {settings, wrapper} = open();
        await flushPromises();
        await wrapper.get("[data-permission-always]").trigger("click");
        await flushPromises();
        expect(stored(settings).map((item) => item.tool)).toEqual(["nbook.agent.write", "nbook.agent.edit", "nbook.agent.edit-replace"]);
        expect(stored(settings).every((item) => item.action === "allow" && item.when !== undefined)).toBe(true);
        expect(wrapper.find("[data-permission-always]").exists()).toBe(false);
    });

    it("加一条规矩：先出一行空的，填了才写，写在矩阵那些前面；不填就不留", async () => {
        const {settings, wrapper} = open({rules: [{tool: "nbook.agent.shell", action: "allow"}]});
        await flushPromises();
        await pick(wrapper.get("[data-permission-add]").element, "跑这条命令");
        const value = () => wrapper.get<HTMLInputElement>("[data-permission-own] [data-permission-line-value] input, [data-permission-own] input[data-permission-line-value]");
        await value().trigger("keydown", {key: "Enter"});
        await flushPromises();
        expect(stored(settings)).toHaveLength(1);
        await value().setValue("rm *");
        await value().trigger("keydown", {key: "Enter"});
        await flushPromises();
        expect(stored(settings)).toEqual([rule("rm *", "deny"), {tool: "nbook.agent.shell", action: "allow"}]);
        expect(wrapper.findAll("[data-permission-own] [data-permission-rule]")).toHaveLength(1);
    });

    it("在行里改内容，离开输入框时写下，理由留着；清空后离开回到原来的", async () => {
        const kept: Rule = {...rule("git push *", "deny"), reason: "先让我看"};
        const {settings, wrapper} = open({rules: [kept]});
        await flushPromises();
        const value = wrapper.get<HTMLInputElement>("[data-permission-line-value] input, input[data-permission-line-value]");
        await value.setValue("git push --force *");
        await value.trigger("focusout");
        await flushPromises();
        expect(stored(settings)).toEqual([{...rule("git push --force *", "deny"), reason: "先让我看"}]);
        await value.setValue("");
        await value.trigger("focusout");
        await flushPromises();
        expect(value.element.value).toBe("git push --force *");
        expect(stored(settings)).toHaveLength(1);
    });

    it("看着一本书：矩阵只读，算上这本书更严的规则，放行不算；没有加规矩的地方", async () => {
        const {wrapper} = open({project: "p", layer: "project", projectResult: {ok: true, value: [{tool: "web_search", action: "deny"}, {tool: "shell", action: "allow"}]}});
        await flushPromises();
        expect(row(wrapper, "web").attributes("data-action")).toBe("deny");
        expect(row(wrapper, "command").attributes("data-action")).toBe("ask");
        expect(cell(wrapper, "web", "allow").attributes("disabled")).toBeDefined();
        expect(wrapper.find("[data-permission-add]").exists()).toBe(false);
        expect(wrapper.get("[data-permission-note]").text()).toContain("雨夜");
    });

    it("装着 Bot 插件才有去 Bot 页的一行", async () => {
        const without = open();
        await flushPromises();
        expect(without.wrapper.find("[data-permission-bots]").exists()).toBe(false);
        const opened: string[] = [];
        const {wrapper} = open({openBots: () => void opened.push("bots")});
        await flushPromises();
        await wrapper.get("[data-permission-bots]").trigger("click");
        expect(opened).toEqual(["bots"]);
    });

    it("连点两下删除：第二下在第一下的结果上算，不会把删掉的写回来", async () => {
        const {settings, wrapper} = open({rules: [rule("a *"), rule("b *"), rule("c *")]});
        await flushPromises();
        const removeFirst = () => wrapper.findAll("[data-permission-rule]")[0]!.findAll("button").at(-1)!;
        await removeFirst().trigger("click");
        expect(wrapper.findAll("[data-permission-rule]")).toHaveLength(2);
        await removeFirst().trigger("click");
        await flushPromises();
        expect(stored(settings)).toEqual([rule("c *")]);
    });

    it("编辑窗口里改过表单再点别的规则：先问“放弃没保存的修改？”，选“继续编辑”留着，选“放弃”才换（FloatingWindow 的 confirmDiscard）", async () => {
        const {wrapper} = open({rules: [rule("a *"), rule("b *")]});
        await flushPromises();
        const edit = (index: number) => pick(wrapper.findAll("[data-permission-more]")[index]!.element, "写得更细");
        const field = () => document.body.querySelector<HTMLInputElement>("[data-permission-dialog] [data-permission-field='value'] input, [data-permission-dialog] input[data-permission-field='value']");
        const confirm = () => document.body.querySelector<HTMLElement>("[role=alertdialog]");
        const button = (name: string) => [...(confirm()?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find((node) => node.textContent?.trim() === name);
        await edit(0);
        await flushPromises();
        expect(field()?.value).toBe("a *");
        field()!.value = "a b *";
        field()!.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();

        await edit(1);
        await vi.waitFor(() => expect(confirm()).not.toBeNull());
        button("继续编辑")!.click();
        await vi.waitFor(() => expect(confirm()).toBeNull());
        expect(field()?.value).toBe("a b *");

        await edit(1);
        await vi.waitFor(() => expect(confirm()).not.toBeNull());
        button("放弃")!.click();
        await vi.waitFor(() => expect(field()?.value).toBe("b *"));
    });

    it("上移：顺序写回；不能写时按钮都停用", async () => {
        const {settings, wrapper} = open({rules: [rule("a *"), rule("b *")]});
        await flushPromises();
        await pick(wrapper.findAll("[data-permission-more]")[1]!.element, "往前挪");
        expect(stored(settings)).toEqual([rule("b *"), rule("a *")]);
        const barred = open({rules: [rule("a *")], writable: false});
        await flushPromises();
        expect(barred.wrapper.get("[data-permission-add]").attributes("disabled")).toBeDefined();
        expect(barred.wrapper.get("[data-permission-rule]").findAll("button").every((button) => button.attributes("disabled") !== undefined)).toBe(true);
    });

    it("这本书的规则：只读列出，放行标不生效；文件坏了、请求失败都写明，不当成没有规则", async () => {
        const listed = open({project: "p", projectResult: {ok: true, value: [rule("git push *", "deny"), rule("touch *")]}});
        await flushPromises();
        const section = listed.wrapper.get("[data-permission-project]");
        expect(section.text()).toContain("git push *");
        expect(section.findAll(".is-ignored")).toHaveLength(1);
        // 规则在作品的文件里，这里只列出；要改就去打开那个文件，设置窗口让开。
        expect(section.findAll("[data-permission-rule] button")).toHaveLength(0);
        await section.get("[data-permission-project-open]").trigger("click");
        await flushPromises();
        expect(listed.files).toEqual(["projects://p/.nbook/permissions.json"]);
        expect(listed.left()).toBe(1);

        const empty = open({project: "p", projectResult: {ok: true, value: []}});
        await flushPromises();
        expect(empty.wrapper.find("[data-permission-project]").exists()).toBe(false);

        const invalid = open({project: "p", projectResult: {ok: true, value: "invalid"}});
        await flushPromises();
        expect(invalid.wrapper.find("[data-permission-project] [role='status']").exists()).toBe(true);

        const failed = open({project: "p", projectResult: {ok: false, code: "unavailable"}});
        await flushPromises();
        expect(failed.wrapper.find("[data-permission-project] [role='status']").exists()).toBe(true);
        expect(failed.reports).toEqual(["project-rules-unavailable"]);

        const unbound = open();
        await flushPromises();
        expect(unbound.wrapper.find("[data-permission-project]").exists()).toBe(false);
    });
});
