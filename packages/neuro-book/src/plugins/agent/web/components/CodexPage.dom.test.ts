/** 设置里的 Codex 一段与额度弹层（同名 .md）：各种状态写什么、默认模型与思考等级写进设置、额度的降级说法。 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import {NB_AGENT_UI_CATALOGS} from "@notnotype/nb-agent-ui/locales";

import type {CodexOverview, ExternalRuntime} from "../../shared/external-chats";
import {agentSettings} from "../../shared/settings";
import {createCodexStatus} from "../codex-status";
import {codexOverviewSample} from "../lab/codex-samples";
import {agentCatalogs} from "../text";
import CodexPage from "./CodexPage.vue";
import CodexUsagePopover from "./CodexUsagePopover.vue";

const port = testTextPort("zh-CN", {"nbook.agent": agentCatalogs, "nbook.settings": settingsCatalogs, "nb-agent-ui": {source: "zh-CN", catalogs: NB_AGENT_UI_CATALOGS}});
const {codexPath, codexModel, codexEffort, antigravityPath, antigravityModel, antigravityEffort} = agentSettings.settings;
const formatTime = (at: number): string => `@${String(at)}`;

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function open(first: CodexOverview | string, values: Record<string, unknown> = {}, runtime: ExternalRuntime = "codex") {
    let next = first;
    const asked: boolean[] = [];
    // 服务端是边界：这里按合同交回全貌，真实的一侧见 `external-chats-view.test.ts`。
    const codex = createCodexStatus({
        prepare: async () => ({ok: false, code: "agent-stopping"}) as never,
        overview: async ({reconnect}) => {
            asked.push(reconnect);
            return (typeof next === "string" ? {ok: false, code: next} : {ok: true, value: next}) as never;
        },
    }, () => undefined, runtime);
    const defs = runtime === "antigravity" ? [antigravityPath, antigravityModel, antigravityEffort] : [codexPath, codexModel, codexEffort];
    const scene = createSettingsPageScene({plugin: "nbook.agent", settings: defs as unknown as ReadonlyArray<SettingDefinition<unknown>>, strict: true, user: {values}});
    const wrapper = mount(CodexPage, {props: {context: scene.context, settings: scene.settings, codex, runtime, formatTime}, global: {provide: provideText(port)}, attachTo: document.body});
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
    return {wrapper, asked, choose, values: () => scene.host.user.values(), answer: (value: CodexOverview | string) => void (next = value)};
}

describe("CodexPage", () => {
    it("能用：版本、账号与套餐、额度窗口；重新检查要重启 Codex，刷新额度不要", async () => {
        const {wrapper, asked} = await open(codexOverviewSample());
        expect(wrapper.get("[data-codex-state]").text()).toBe("可以使用");
        expect(wrapper.get("[data-codex-program]").text()).toContain("版本 0.166.0");
        expect(wrapper.get("[data-codex-account]").text()).toContain("ChatGPT Plus");
        expect(wrapper.findAll("[data-codex-usage-window]").map((item) => item.text())).toEqual([expect.stringMatching(/5 小时.*已用 42%/su), expect.stringMatching(/每周.*已用 86%/su)]);
        await wrapper.get("[data-codex-recheck]").trigger("click");
        await flushPromises();
        await wrapper.get("[data-codex-usage-refresh]").trigger("click");
        await flushPromises();
        expect(asked).toEqual([false, true, false]);
    });

    it("默认模型与思考等级写进设置；选了没有思考等级的模型，等级停用、存着的不动", async () => {
        const {wrapper, choose, values} = await open(codexOverviewSample());
        expect(wrapper.get("[data-codex-model]").text()).toContain("跟随 Codex（GPT-6 Luna）");
        expect(wrapper.get("[data-codex-effort]").text()).toContain("跟随 Codex（中）");
        await choose("[data-codex-effort]", "高");
        await choose("[data-codex-model]", "GPT-6 Mini");
        expect(values()).toEqual({[codexEffort.key]: "high", [codexModel.key]: "gpt-6-mini"});
        expect(wrapper.get("[data-codex-effort]").attributes("disabled")).toBeDefined();
        expect(wrapper.get("[data-codex-model]").attributes("disabled")).toBeUndefined();
    });

    it("存着的模型用不了了：仍写着它，说明新对话实际用哪个", async () => {
        const {wrapper} = await open(codexOverviewSample(), {[codexModel.key]: "gpt-4-old"});
        expect(wrapper.get("[data-codex-model]").text()).toContain("gpt-4-old");
        expect(wrapper.get("[data-codex-page]").text()).toContain("新对话会用 GPT-6 Luna");
    });

    it("没登录：写怎么办，不画账号与额度，默认值停用；登录后重新检查就有了", async () => {
        const {wrapper, answer} = await open(codexOverviewSample("logged-out"));
        expect(wrapper.get("[data-codex-program]").text()).toContain("codex login");
        expect(wrapper.find("[data-codex-account]").exists()).toBe(false);
        expect(wrapper.find("[data-codex-usage]").exists()).toBe(false);
        expect(wrapper.get("[data-codex-model]").attributes("disabled")).toBeDefined();
        answer(codexOverviewSample());
        await wrapper.get("[data-codex-recheck]").trigger("click");
        await flushPromises();
        expect(wrapper.find("[data-codex-usage]").exists()).toBe(true);
        expect(wrapper.get("[data-codex-model]").attributes("disabled")).toBeUndefined();
    });

    it("自己填的位置无效：点明是这条路径的问题、怎么改，不叫用户去安装；默认模型停用", async () => {
        const {wrapper} = await open(codexOverviewSample("invalid-path"));
        expect(wrapper.get("[data-codex-state]").text()).toBe("自定义 Codex 路径无效");
        expect(wrapper.get("[data-codex-program]").text()).toContain("检查路径，或还原成自动查找");
        expect(wrapper.find("[data-codex-guide]").exists()).toBe(false);
        expect(wrapper.get("[data-codex-model]").attributes("disabled")).toBeDefined();
    });

    it("没装有安装说明；连状态都没查到时照实说", async () => {
        const missing = await open(codexOverviewSample("not-installed"));
        await missing.wrapper.get("[data-codex-guide]").trigger("click");
        expect(missing.wrapper.emitted("guide")).toHaveLength(1);
        const {wrapper} = await open("connection-lost");
        expect(wrapper.get("[data-codex-program]").text()).toContain("没有查到状态（connection-lost）");
    });

    it.each([["usage-failed", "这次没有取到额度"], ["api-key", "API 密钥按用量计费"], ["no-limits", "没有给出这个账号的额度"]] as const)("额度 %s：写一句话，不画条", async (scene, note) => {
        const {wrapper} = await open(codexOverviewSample(scene));
        expect(wrapper.get("[data-codex-usage-note]").text()).toContain(note);
        expect(wrapper.findAll("[data-codex-usage-window]")).toHaveLength(0);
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
    it("展示 agy 版本、Google AI Ultra 套餐、双组额度；选 Orchestrator 停用思考等级并写入 antigravity* 设置；未登录提示 agy login", async () => {
        const {wrapper, choose, values, answer} = await open(codexOverviewSample("antigravity-ready"), {}, "antigravity");
        expect(wrapper.attributes("data-codex-page")).toBe("antigravity");
        expect(wrapper.get("[data-codex-program]").text()).toContain("版本 1.6.4");
        expect(wrapper.get("[data-codex-account]").text()).toContain("Google AI Ultra");
        expect(wrapper.findAll("[data-codex-usage-window]")).toHaveLength(4);
        expect(wrapper.get("[data-codex-model]").text()).toContain("跟随 Antigravity（Gemini Neon）");

        await choose("[data-codex-model]", "Orchestrator (Neon)");
        expect(values()).toEqual({[antigravityModel.key]: "gemini-pro-orchestrator-neon"});
        expect(wrapper.get("[data-codex-effort]").attributes("disabled")).toBeDefined();

        answer(codexOverviewSample("antigravity-logged-out"));
        await wrapper.get("[data-codex-recheck]").trigger("click");
        await flushPromises();
        expect(wrapper.get("[data-codex-state]").text()).toBe("Antigravity 还没有登录");
        expect(wrapper.get("[data-codex-program]").text()).toContain("agy login");
    });
});
