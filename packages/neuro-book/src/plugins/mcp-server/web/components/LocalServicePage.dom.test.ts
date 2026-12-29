/**
 * LocalServicePage（同名 .md）：
 * - 单实例桌面托管时不显示“本机其它运行中的实例”；
 * - 桌面窗口连着外部 CLI 服务时可一键“切换为桌面托管”（有在跑工作时弹确认框列出）；
 * - 多实例时展开其它运行中实例列表，空闲实例一键停止，有在跑工作时先确认再带 force 停止；
 * - 浏览器无监督进程时“重启服务”停用并经 aria-describedby 指向可见原因。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import type {AdoptServerResult} from "nbook/shared/desktop-bridge";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import type {
    CurrentLocalService,
    LocalServiceOverview,
    OtherLocalInstance,
    RestartCurrentResult,
    StopCurrentResult,
    StopOtherInstanceResult,
} from "../../shared/contracts";
import {mcpServerCatalogs} from "../text";
import LocalServicePage from "./LocalServicePage.vue";
import type {LocalServiceDesktopBridge} from "./LocalServicePage.vue";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const NOW = 1_760_000_000_000;

const BASE_CURRENT: CurrentLocalService = {
    runId: "run-desktop",
    pid: 18420,
    supervisorPid: 18392,
    version: "0.21.4",
    kind: "product",
    runForm: "desktop",
    startedAt: NOW - 25 * 60_000,
    url: "http://127.0.0.1:4217/",
    httpPort: 4217,
    rpcPort: 4218,
    portShifted: false,
    defaultStateRoot: true,
    stateRootLabel: "~/.local/share/NeuroBook",
    restartAvailable: true,
    restartUnavailableReason: null,
};

const OTHER_IDLE: OtherLocalInstance = {
    runId: "run-cli-idle",
    pid: 22100,
    supervisorPid: 22080,
    version: "0.21.4",
    kind: "product",
    runForm: "cli",
    startedAt: NOW - 10 * 60_000,
    status: "ready",
    url: "http://127.0.0.1:4317/",
    httpPort: 4317,
    rpcPort: 4318,
    stateRootLabel: "~/books/.nbook-cli",
};

const OTHER_BUSY: OtherLocalInstance = {
    ...OTHER_IDLE,
    runId: "run-cli-busy",
    pid: 24910,
    httpPort: 4417,
    url: "http://127.0.0.1:4417/",
};

function renderPage(options: {
    overview: LocalServiceOverview | null;
    loadError?: string | null;
    defaultExpanded?: boolean;
    desktop: LocalServiceDesktopBridge;
    onRefresh?: () => Promise<void>;
    onRestartCurrent?: (input: {readonly force: boolean}) => Promise<RestartCurrentResult>;
    onStopCurrent?: (input: {readonly force: boolean}) => Promise<StopCurrentResult>;
    onStopInstance?: (input: {readonly runId: string; readonly force: boolean}) => Promise<StopOtherInstanceResult>;
}) {
    const engine = createHostTextEngine({locale: "zh-CN"});
    engine.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
    engine.register("nbook.mcp-server", mcpServerCatalogs.catalogs, mcpServerCatalogs.source);
    const wrapper = mount(LocalServicePage, {
        global: {provide: provideText(engine.port)},
        attachTo: document.body,
        props: {
            overview: options.overview,
            loadError: options.loadError ?? null,
            now: NOW,
            defaultExpanded: options.defaultExpanded ?? true,
            desktop: options.desktop,
            onRefresh: options.onRefresh,
            onRestartCurrent: options.onRestartCurrent,
            onStopCurrent: options.onStopCurrent,
            onStopInstance: options.onStopInstance,
        },
    });
    mounted.push(wrapper);
    return wrapper;
}

describe("LocalServicePage", () => {
    it("常态默认安静收成一行摘要，点“详情 / 收起详情”切换展开完整排障明细", async () => {
        const wrapper = renderPage({
            overview: {current: BASE_CURRENT, others: []},
            defaultExpanded: false,
            desktop: {inDesktop: true, serverOwned: true},
        });
        const toggle = wrapper.get("[data-local-service-toggle-details]");
        expect(toggle.attributes("aria-expanded")).toBe("false");
        expect(wrapper.get("[data-local-service-summary]").text()).toContain("桌面版托管服务");
        expect(wrapper.get("[data-local-service-summary]").text()).toContain("已运行 25 分钟");
        expect(wrapper.get("[data-local-service-summary]").text()).not.toContain("PID 18420");

        await toggle.trigger("click");
        await flushPromises();
        expect(toggle.attributes("aria-expanded")).toBe("true");
        expect(wrapper.get("[data-local-service-current]").text()).toContain("127.0.0.1:4217");
        expect(wrapper.get("[data-local-service-current]").text()).toContain("PID 18420");

        await toggle.trigger("click");
        await flushPromises();
        expect(toggle.attributes("aria-expanded")).toBe("false");
    });

    it("桌面版自有托管单实例：展示身份、地址与运行时长，不渲染其它实例卡片，也不出现停止服务按钮", () => {
        const wrapper = renderPage({
            overview: {current: BASE_CURRENT, others: []},
            desktop: {inDesktop: true, serverOwned: true},
        });
        expect(wrapper.get("[data-local-service-current]").text()).toContain("桌面版托管服务");
        expect(wrapper.get("[data-local-service-current]").text()).toContain("127.0.0.1:4217");
        expect(wrapper.get("[data-local-service-current]").text()).toContain("PID 18420");
        expect(wrapper.find("[data-local-service-restart]").exists()).toBe(true);
        expect(wrapper.find("[data-local-service-stop]").exists()).toBe(false);
        expect(wrapper.find("[data-local-service-others]").exists()).toBe(false);
    });

    it("桌面窗口连着外部 CLI 服务：提供“切换为桌面托管”；遇到 work-running 时弹确认框列出在跑工作，确认后带 force 切换", async () => {
        const calls: boolean[] = [];
        const adoptServer = async ({force}: {readonly force: boolean}): Promise<AdoptServerResult> => {
            calls.push(force);
            if (!force) {
                return {
                    ok: false,
                    code: "work-running",
                    work: {items: [{plugin: "nbook.agent", project: "雾港", text: "外部会话正在整理第三章"}], failed: []},
                };
            }
            return {ok: true};
        };
        const wrapper = renderPage({
            overview: {current: {...BASE_CURRENT, runForm: "cli", pid: 26104}, others: []},
            desktop: {inDesktop: true, serverOwned: false, adoptServer},
        });

        expect(wrapper.get("[data-local-service-current]").text()).toContain("命令行启动的服务");
        expect(wrapper.get("[data-local-service-current]").text()).toContain("关闭桌面窗口不会自动停止此服务");

        await wrapper.get("[data-local-service-adopt]").trigger("click");
        await flushPromises();
        expect(calls).toEqual([false]);

        const dialog = document.querySelector("[role='alertdialog']");
        expect(dialog?.textContent).toContain("切换为桌面托管？");
        expect(dialog?.textContent).toContain("外部会话正在整理第三章");

        const confirmBtn = [...(dialog?.querySelectorAll("button") ?? [])].find((btn) => btn.textContent?.includes("仍然切换"));
        expect(confirmBtn).toBeDefined();
        confirmBtn!.click();
        await flushPromises();
        expect(calls).toEqual([false, true]);
    });

    it("多实例列表：空闲实例一键停止不弹窗；有在跑工作的实例先弹确认框，确认后以 force 停止", async () => {
        const stopCalls: Array<{runId: string; force: boolean}> = [];
        let refreshCount = 0;
        const wrapper = renderPage({
            overview: {current: {...BASE_CURRENT, portShifted: true, httpPort: 4517}, others: [OTHER_IDLE, OTHER_BUSY]},
            desktop: {inDesktop: true, serverOwned: true},
            onRefresh: async () => {
                refreshCount += 1;
            },
            onStopInstance: async ({runId, force}) => {
                stopCalls.push({runId, force});
                if (runId === OTHER_BUSY.runId && !force) {
                    return {
                        ok: false,
                        code: "work-running",
                        work: {items: [{plugin: "nbook.agent", project: "星瑕", text: "Claude Code 正在修订设定"}], failed: []},
                    };
                }
                return {ok: true};
            },
        });

        expect(wrapper.get("[data-local-service-current]").text()).toContain("默认端口组（4217/4218）被占用，已顺延");
        expect(wrapper.find("[data-local-service-others]").exists()).toBe(true);

        // 空闲实例：一键直接停止
        await wrapper.get(`[data-local-service-other="${OTHER_IDLE.runId}"] [data-local-service-stop-other]`).trigger("click");
        await flushPromises();
        expect(stopCalls).toEqual([{runId: OTHER_IDLE.runId, force: false}]);
        expect(refreshCount).toBe(1);
        expect(document.querySelector("[role='alertdialog']")).toBeNull();

        // 忙碌实例：弹出在途工作确认框，点“仍然停止”后带 force=true
        await wrapper.get(`[data-local-service-other="${OTHER_BUSY.runId}"] [data-local-service-stop-other]`).trigger("click");
        await flushPromises();
        expect(stopCalls).toEqual([
            {runId: OTHER_IDLE.runId, force: false},
            {runId: OTHER_BUSY.runId, force: false},
        ]);
        const dialog = document.querySelector("[role='alertdialog']");
        expect(dialog?.textContent).toContain("4417");
        expect(dialog?.textContent).toContain("Claude Code 正在修订设定");

        const forceBtn = [...(dialog?.querySelectorAll("button") ?? [])].find((btn) => btn.textContent?.includes("仍然停止"));
        expect(forceBtn).toBeDefined();
        forceBtn!.click();
        await flushPromises();
        expect(stopCalls).toEqual([
            {runId: OTHER_IDLE.runId, force: false},
            {runId: OTHER_BUSY.runId, force: false},
            {runId: OTHER_BUSY.runId, force: true},
        ]);
        expect(refreshCount).toBe(2);
    });

    it("浏览器连着无监督进程：重启按钮停用且 aria-describedby 指向同行可见原因", () => {
        const wrapper = renderPage({
            overview: {
                current: {...BASE_CURRENT, runForm: "cli", restartAvailable: false, restartUnavailableReason: "not-supervised"},
                others: [],
            },
            desktop: {inDesktop: false, serverOwned: null},
        });
        const restartBtn = wrapper.get("[data-local-service-restart]");
        expect(restartBtn.attributes("disabled")).toBeDefined();
        const reasonId = restartBtn.attributes("aria-describedby");
        expect(reasonId).toBeTruthy();
        expect(document.getElementById(reasonId!)?.textContent).toContain("不支持原地重启");
    });

    it("单实例常驻刷新入口、后续刷新失败提示旧状态、实际 URL 主机名显示、外部受监督实例同时有重启按钮、崩溃放弃态与系统服务确认区分、在途操作互斥", async () => {
        let refreshes = 0;
        const adoptGate = Promise.withResolvers<AdoptServerResult>();
        const adoptInputs: Array<{force: boolean; expectedRunId?: string}> = [];

        const wrapper = renderPage({
            overview: {
                current: {
                    ...BASE_CURRENT,
                    runId: "svc-run-1",
                    runForm: "service",
                    url: "http://localhost:4517/",
                    httpPort: 4517,
                    restartAvailable: true,
                    restartUnavailableReason: null,
                },
                others: [],
            },
            loadError: "service-unavailable",
            desktop: {
                inDesktop: true,
                serverOwned: false,
                ownershipMode: "external",
                targetRunId: "svc-run-1",
                adoptServer: (opts) => {
                    adoptInputs.push(opts);
                    return adoptGate.promise;
                },
            },
            onRefresh: async () => {
                refreshes += 1;
            },
            onStopCurrent: async () => ({ok: true}),
        });

        // 1) 单实例模式下也有可见的刷新按钮，且已有旧数据时后续 loadError 显示在 staleError 行而不遮蔽当前状态
        expect(wrapper.find("[data-local-service-refresh]").exists()).toBe(true);
        expect(wrapper.find("[data-local-service-stale-error]").exists()).toBe(true);
        expect(wrapper.get("[data-local-service-current]").text()).toContain("localhost:4517");
        expect(wrapper.get("[data-local-service-current]").text()).not.toContain("127.0.0.1:4517");

        // 2) 外部受监督服务同时提供“切换为桌面托管”“重启服务”（可用）与“停止服务”
        expect(wrapper.find("[data-local-service-adopt]").exists()).toBe(true);
        expect(wrapper.get("[data-local-service-restart]").attributes("disabled")).toBeUndefined();
        expect(wrapper.find("[data-local-service-stop]").exists()).toBe(true);

        await wrapper.get("[data-local-service-refresh]").trigger("click");
        await flushPromises();
        expect(refreshes).toBe(1);

        // 3) 接管请求在途期间操作锁生效：停止与重启按钮禁用，点击停止不会闯入确认框；且 adoptServer 带上 expectedRunId
        await wrapper.get("[data-local-service-adopt]").trigger("click");
        expect(adoptInputs).toEqual([{force: false, expectedRunId: "svc-run-1"}]);
        expect(wrapper.get("[data-local-service-stop]").attributes("disabled")).toBeDefined();
        expect(wrapper.get("[data-local-service-restart]").attributes("disabled")).toBeDefined();
        await wrapper.get("[data-local-service-stop]").trigger("click");
        expect(document.querySelector("[role='alertdialog']")).toBeNull();

        // 目标已换代时刷新并显示换代提示
        adoptGate.resolve({ok: false, code: "instance-changed"});
        await flushPromises();
        expect(refreshes).toBe(2);
        expect(wrapper.get("[data-local-service-status]").text()).toContain("目标服务已变更");

        // 4) 系统后台服务停止确认框标题写“停止当前系统后台服务？”，不误写命令行服务
        await wrapper.get("[data-local-service-stop]").trigger("click");
        await flushPromises();
        expect(document.querySelector("[role='alertdialog']")?.textContent).toContain("停止当前系统后台服务？");

        // 5) 桌面自有服务崩溃后选“稍后”（abandoned 态）：不当作外部 CLI 展示接管按钮
        mounted.splice(0).forEach((w) => w.unmount());
        document.body.innerHTML = "";
        const abandoned = renderPage({
            overview: {current: BASE_CURRENT, others: []},
            desktop: {inDesktop: true, serverOwned: false, ownershipMode: "abandoned", adoptServer: async () => ({ok: true})},
        });
        expect(abandoned.find("[data-local-service-adopt]").exists()).toBe(false);
    });
});
