/** 设置里的外部程序子页（Codex / Antigravity，同名 .md）与额度弹层：7 态头部、启用总开关、受控官方登录、折叠程序位置、零横线模型清单（搜索/筛选/标星/思考档/单模型开关）。 */

import {NB_AGENT_UI_CATALOGS} from "@notnotype/nb-agent-ui/locales";
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {CodexOverview, ExternalRuntime} from "../../shared/external-chats";
import {agentSettings} from "../../shared/settings";
import {createCodexStatus} from "../codex-status";
import {codexOverviewSample} from "../lab/codex-samples";
import {createModelPicks} from "../model-picks";
import {agentCatalogs} from "../text";
import CodexPage from "./CodexPage.vue";
import CodexUsagePopover from "./CodexUsagePopover.vue";

const port = testTextPort("zh-CN", {
    "nbook.agent": agentCatalogs,
    "nbook.settings": settingsCatalogs,
    "nb-agent-ui": {source: "zh-CN", catalogs: NB_AGENT_UI_CATALOGS},
});
const {
    codexPath,
    codexEnabled,
    codexModels,
    codexModel,
    codexEffort,
    antigravityPath,
    antigravityEnabled,
    antigravityModels,
    antigravityModel,
    antigravityEffort,
} = agentSettings.settings;
const formatTime = (at: number): string => `@${String(at)}`;

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function open(
    first: CodexOverview | string,
    values: Record<string, unknown> = {},
    runtime: ExternalRuntime = "codex",
    onLogin?: () => CodexOverview | null,
) {
    let next = first;
    const asked: boolean[] = [];
    let loginCalls = 0;
    const picks = createModelPicks(async () => null, () => undefined);
    const codex = createCodexStatus({
        prepare: async () => ({ok: false, code: "agent-stopping"}) as never,
        login: async () => {
            loginCalls += 1;
            const after = onLogin?.() ?? null;
            if (after !== null) next = after;
            return {ok: true, value: {ok: true}} as never;
        },
        overview: async ({reconnect}) => {
            asked.push(reconnect);
            return (typeof next === "string" ? {ok: false, code: next} : {ok: true, value: next}) as never;
        },
    }, () => undefined, runtime);
    const defs = runtime === "antigravity"
        ? [antigravityPath, antigravityEnabled, antigravityModels, antigravityModel, antigravityEffort]
        : [codexPath, codexEnabled, codexModels, codexModel, codexEffort];
    const scene = createSettingsPageScene({
        plugin: "nbook.agent",
        settings: defs as unknown as ReadonlyArray<SettingDefinition<unknown>>,
        strict: true,
        user: {values},
    });
    const wrapper = mount(CodexPage, {
        props: {context: scene.context, settings: scene.settings, codex, picks, runtime, formatTime},
        global: {provide: provideText(port)},
        attachTo: document.body,
    });
    cleanup.push(() => {
        wrapper.unmount();
        scene.host.dispose();
    });
    await flushPromises();
    const choose = async (control: string, label: string): Promise<void> => {
        const trigger = wrapper.get(control);
        (trigger.element as HTMLElement).focus();
        await trigger.trigger("keydown", {key: "Enter"});
        await flushPromises();
        const option = [...document.querySelectorAll<HTMLElement>("[role='option']")].find((item) => item.textContent?.includes(label));
        if (option === undefined) throw new Error(`没有选项 ${label}：${[...document.querySelectorAll("[role='option']")].map((item) => item.textContent).join("、")}`);
        option.focus();
        option.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await flushPromises();
    };
    return {
        wrapper,
        asked,
        picks,
        loginCalls: () => loginCalls,
        choose,
        values: () => scene.host.user.values(),
        answer: (value: CodexOverview | string) => void (next = value),
    };
}

describe("CodexPage", () => {
    it("能用：显示正常可用、账号套餐、自动找到的版本与路径；重新检查重连进程，刷新清单不重连，且不重复放审批档位", async () => {
        const {wrapper, asked, values} = await open(codexOverviewSample());
        expect(wrapper.get("[data-codex-state]").text()).toContain("正常可用");
        expect(wrapper.get("[data-codex-account]").text()).toContain("writer@example.com");
        expect(wrapper.get("[data-codex-account]").text()).toContain("ChatGPT Plus");
        expect(wrapper.get("[data-codex-location]").text()).toContain("版本 0.166.0");
        expect(wrapper.get("[data-codex-location]").text()).toContain("/usr/local/bin/codex");
        // 全站只在「读写作品」留一处审批，程序页不放重复的四档/两档审批
        expect(wrapper.text()).not.toContain("执行前先问");

        await wrapper.get("[data-codex-recheck]").trigger("click");
        await flushPromises();
        await wrapper.get("[data-codex-refresh-models]").trigger("click");
        await flushPromises();
        expect(asked).toEqual([false, true, false]);

        // 停用总开关：持久化 codexEnabled=false，头部状态变为已停用
        await wrapper.get("[data-codex-enable-switch]").trigger("click");
        await flushPromises();
        expect(values()[codexEnabled.key]).toBe(false);
        expect(wrapper.get("[data-codex-state]").text()).toContain("已停用");
    });

    it("模型清单卡：支持搜索、无底槽筛选、标星常用、单模型思考档与单模型启用开关，不编造未上报的上下文窗口", async () => {
        const {wrapper, choose, picks, values} = await open(codexOverviewSample());
        expect(wrapper.findAll("[data-codex-model-row]")).toHaveLength(3);
        expect(wrapper.get("[data-codex-catalog]").text()).toContain("3/3 在用");
        // 协议未报上下文窗口时留空，绝不编造 400K / 1M
        expect(wrapper.get("[data-codex-catalog]").text()).not.toMatch(/\b(?:400K|1M|200K)\b/u);

        // 标星常用写入 ModelPicks
        await wrapper.get('[data-codex-star="gpt-6-luna"]').trigger("click");
        expect(picks.current().starred).toEqual(["external:codex/gpt-6-luna"]);

        // 单模型思考档写进 codexModels，无思考档模型显示“无思考档”
        expect(wrapper.find('[data-codex-model-effort="gpt-6-mini"]').exists()).toBe(false);
        expect(wrapper.get('[data-codex-model-row="gpt-6-mini"]').text()).toContain("无思考档");
        await choose('[data-codex-model-effort="gpt-6-luna"]', "思考 高");
        expect(values()[codexModels.key]).toEqual({"gpt-6-luna": {defaultEffort: "high"}});

        // 单模型启用开关写进 codexModels 并更新在用计数
        await wrapper.get('[data-codex-model-switch="gpt-6-sol"]').trigger("click");
        await flushPromises();
        expect(values()[codexModels.key]).toEqual({
            "gpt-6-luna": {defaultEffort: "high"},
            "gpt-6-sol": {enabled: false},
        });
        expect(wrapper.get("[data-codex-catalog]").text()).toContain("2/3 在用");

        // 搜索过滤与空结果一键清除筛选
        await wrapper.get("[data-codex-model-search]").setValue("non-existent-model");
        expect(wrapper.find("[data-codex-catalog-filtered-empty]").exists()).toBe(true);
        await wrapper.get("[data-codex-clear-filter]").trigger("click");
        expect(wrapper.findAll("[data-codex-model-row]")).toHaveLength(3);
    });

    it("未登录：提供官方受控登录按钮与命令参考；点击登录完成后自动重检并加载模型清单", async () => {
        const {wrapper, loginCalls} = await open(codexOverviewSample("logged-out"), {}, "codex", () => codexOverviewSample("ready"));
        expect(wrapper.get("[data-codex-state]").text()).toContain("未登录");
        expect(wrapper.get("[data-codex-login-row]").text()).toContain("codex login");
        expect(wrapper.find("[data-codex-catalog-unready]").exists()).toBe(true);

        await wrapper.get("[data-codex-login]").trigger("click");
        await flushPromises();
        expect(loginCalls()).toBe(1);
        expect(wrapper.get("[data-codex-state]").text()).toContain("正常可用");
        expect(wrapper.findAll("[data-codex-model-row]")).toHaveLength(3);
    });

    it("程序位置折叠编辑与无效路径：常态收起、点修改路径展开保存，无效路径自动展开并通过框内恢复自动重连", async () => {
        const normal = await open(codexOverviewSample("ready"));
        expect(normal.wrapper.find("[data-codex-path-editor]").exists()).toBe(false);
        await normal.wrapper.get("[data-codex-toggle-path]").trigger("click");
        await flushPromises();
        await normal.wrapper.get("[data-codex-path-input]").setValue("/bad/codex");
        normal.answer(codexOverviewSample("invalid-path"));
        await normal.wrapper.get("[data-codex-path-editor]").trigger("submit");
        await flushPromises();
        expect(normal.values()[codexPath.key]).toBe("/bad/codex");
        expect(normal.wrapper.get("[data-codex-state]").text()).toContain("自定义 Codex 路径无效");

        const {wrapper, values, answer} = await open(codexOverviewSample("invalid-path"), {[codexPath.key]: "/bad/codex"});
        expect(wrapper.get("[data-codex-state]").text()).toContain("自定义 Codex 路径无效");
        expect(wrapper.get("[data-codex-problem]").text()).toContain("检查路径，或还原成自动查找");
        expect(wrapper.find("[data-codex-guide]").exists()).toBe(false);

        // 无效路径自动展开编辑框，直接点框内「恢复自动」清空路径并重连
        answer(codexOverviewSample("ready"));
        await wrapper.get("[data-codex-reset-path]").trigger("click");
        await flushPromises();
        expect(values()[codexPath.key]).toBe("");
        expect(wrapper.get("[data-codex-state]").text()).toContain("正常可用");
    });

    it("未安装显示官方安装引导与命令；状态未查到时如实报告错误码", async () => {
        const missing = await open(codexOverviewSample("not-installed"));
        expect(missing.wrapper.find("[data-codex-not-installed]").exists()).toBe(true);
        await missing.wrapper.get("[data-codex-guide]").trigger("click");
        expect(missing.wrapper.emitted("guide")).toHaveLength(1);

        const {wrapper} = await open("connection-lost");
        expect(wrapper.get("[data-codex-problem]").text()).toContain("没有查到状态（connection-lost）");
    });

    it("引擎已停用时挂载不自动拉起外部进程；手动重新检查仍可查，把总开关重新拨开后自动补拉一次", async () => {
        const {wrapper, asked, values} = await open(codexOverviewSample("ready"), {[codexEnabled.key]: false});
        expect(asked).toEqual([]);
        expect(wrapper.get("[data-codex-state]").text()).toContain("已停用");

        await wrapper.get("[data-codex-recheck]").trigger("click");
        await flushPromises();
        expect(asked).toEqual([true]);

        await wrapper.get("[data-codex-enable-switch]").trigger("click");
        await flushPromises();
        expect(values()[codexEnabled.key]).toBe(true);
        expect(asked).toEqual([true, false]);
        expect(wrapper.get("[data-codex-state]").text()).toContain("正常可用");
    });
});

describe("CodexUsagePopover", () => {
    it("打开就取一次、焦点在弹层上；Esc 关上；焦点移到外面也关", async () => {
        const outside = document.body.appendChild(document.createElement("button"));
        const wrapper = mount(CodexUsagePopover, {props: {overview: null, loading: true, formatTime}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanup.push(() => wrapper.unmount());
        await flushPromises();
        expect(wrapper.emitted("refresh")).toHaveLength(1);
        expect(document.activeElement).toBe(wrapper.element);
        await wrapper.setProps({overview: codexOverviewSample(), loading: false});
        expect(wrapper.text()).toContain("已用 42%");
        await wrapper.trigger("keydown", {key: "Escape"});
        expect(wrapper.emitted("close")).toEqual([["escape"]]);
        wrapper.get<HTMLElement>("[data-codex-usage-refresh]").element.focus();
        expect(wrapper.emitted("close")).toHaveLength(1);
        outside.focus();
        expect(wrapper.emitted("close")).toEqual([["escape"], ["blur"]]);
    });

    it("runtime=antigravity：显示 Antigravity 额度标题与双模型组进度条", async () => {
        const wrapper = mount(CodexUsagePopover, {
            props: {overview: codexOverviewSample("antigravity-ready"), loading: false, runtime: "antigravity", formatTime},
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanup.push(() => wrapper.unmount());
        await flushPromises();
        expect(wrapper.text()).toContain("Antigravity 额度");
        expect(wrapper.findAll("[data-codex-usage-window]")).toHaveLength(4);
        expect(wrapper.text()).toContain("Gemini Models · 5 小时");
        expect(wrapper.text()).toContain("Claude and GPT models · 每周");
    });

    it("未登录或后端未连通时如实提示原因，不说成“没有给出额度”也不卡在骨架；load 与 prepare 交错时 loading 必归零", async () => {
        const loggedOutPopover = mount(CodexUsagePopover, {
            props: {overview: codexOverviewSample("logged-out"), loading: false, formatTime},
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanup.push(() => loggedOutPopover.unmount());
        await flushPromises();
        expect(loggedOutPopover.get("[data-codex-usage-note]").text()).toContain("codex login");
        expect(loggedOutPopover.text()).not.toContain("没有给出这个账号的额度");

        const unreachablePopover = mount(CodexUsagePopover, {
            props: {overview: null, loading: false, unreachable: "rpc-down", formatTime},
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanup.push(() => unreachablePopover.unmount());
        await flushPromises();
        expect(unreachablePopover.get("[data-codex-usage]").attributes("aria-busy")).toBe("false");
        expect(unreachablePopover.get("[data-codex-usage-note]").text()).toContain("没有查到状态（rpc-down）");

        let finishLoad: ((value: unknown) => void) | null = null;
        const status = createCodexStatus({
            prepare: async () => ({ok: true, value: {ok: true, catalog: codexOverviewSample().catalog}}) as never,
            overview: () => new Promise((resolve) => {
                finishLoad = resolve;
            }) as never,
        }, () => undefined, "codex");
        const pendingLoad = status.load();
        expect(status.loading.value).toBe(true);
        await status.prepare();
        finishLoad!({ok: true, value: codexOverviewSample()});
        await pendingLoad;
        expect(status.loading.value).toBe(false);
        expect(status.overview.value).not.toBeNull();
    });
});

describe("CodexPage (Antigravity 分区)", () => {
    it("展示 agy 版本、Google AI Ultra 套餐与 4 个模型清单；Orchestrator 无思考档，切换模型开关写入 antigravityModels；未登录展示 agy login", async () => {
        const {wrapper, values, answer} = await open(codexOverviewSample("antigravity-ready"), {}, "antigravity");
        expect(wrapper.attributes("data-codex-page")).toBe("antigravity");
        expect(wrapper.get("[data-codex-location]").text()).toContain("版本 1.6.4");
        expect(wrapper.get("[data-codex-account]").text()).toContain("Google AI Ultra");
        expect(wrapper.findAll("[data-codex-model-row]")).toHaveLength(4);
        expect(wrapper.get('[data-codex-model-row="gemini-pro-orchestrator-neon"]').text()).toContain("无思考档");

        await wrapper.get('[data-codex-model-switch="claude-opus-5-5"]').trigger("click");
        await flushPromises();
        expect(values()[antigravityModels.key]).toEqual({"claude-opus-5-5": {enabled: false}});

        answer(codexOverviewSample("antigravity-logged-out"));
        await wrapper.get("[data-codex-recheck]").trigger("click");
        await flushPromises();
        expect(wrapper.get("[data-codex-state]").text()).toContain("未登录");
        expect(wrapper.get("[data-codex-login-row]").text()).toContain("agy login");
    });
});
