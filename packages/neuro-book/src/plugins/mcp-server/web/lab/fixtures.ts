/**
 * `nbook.mcp-server` 的 Lab 场景（docs/specs/agent/mcp-server.md）：
 * - `LocalServicePage`：设置窗口“外部 Agent”页首屏的本地服务与多实例管理总控台；
 * - `McpServerPage`：同一页下半段的 Codex / Claude Code MCP 接法。
 */

import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type LocalServicePage from "nbook/plugins/mcp-server/web/components/LocalServicePage.vue";
import type McpServerPage from "nbook/plugins/mcp-server/web/components/McpServerPage.vue";
import type {CurrentLocalService, OtherLocalInstance} from "nbook/plugins/mcp-server/shared/contracts";

const XINGXIA = {id: "0b7c2f4e-8d51-4a8e-9f3a-2c6d1e5b7a90", title: "星瑕"};
const ORIGIN = "http://127.0.0.1:4217";
const SHIFTED_ORIGIN = "http://127.0.0.1:4317";
const NOW = 1_760_000_000_000;

const DESKTOP_CURRENT: CurrentLocalService = {
    runId: "desktop-main",
    pid: 18420,
    supervisorPid: 18392,
    version: "0.21.4",
    kind: "product",
    runForm: "desktop",
    startedAt: NOW - 47 * 60_000,
    url: "http://127.0.0.1:4217/",
    httpPort: 4217,
    rpcPort: 4218,
    portShifted: false,
    defaultStateRoot: true,
    stateRootLabel: "~/.local/share/NeuroBook",
    restartAvailable: true,
    restartUnavailableReason: null,
};

const CLI_CURRENT: CurrentLocalService = {
    ...DESKTOP_CURRENT,
    runId: "cli-attached",
    pid: 26104,
    supervisorPid: 26088,
    runForm: "cli",
    startedAt: NOW - 135 * 60_000,
};

const SHIFTED_CURRENT: CurrentLocalService = {
    ...DESKTOP_CURRENT,
    runId: "desktop-shifted",
    pid: 31205,
    url: "http://127.0.0.1:4317/",
    httpPort: 4317,
    rpcPort: 4318,
    portShifted: true,
};

const OTHER_INSTANCES: OtherLocalInstance[] = [
    {
        runId: "cli-busy",
        pid: 24910,
        supervisorPid: 24895,
        version: "0.21.4",
        kind: "product",
        runForm: "cli",
        startedAt: NOW - 190 * 60_000,
        status: "ready",
        url: "http://127.0.0.1:4217/",
        httpPort: 4217,
        rpcPort: 4218,
        stateRootLabel: "~/books/.nbook-cli",
    },
    {
        runId: "dev-other",
        pid: 29801,
        supervisorPid: null,
        version: "0.21.3",
        kind: "development",
        runForm: "development",
        startedAt: NOW - 12 * 60_000,
        status: "ready",
        url: null,
        httpPort: null,
        rpcPort: 4418,
        stateRootLabel: "neuro-book/.dev-state",
    },
];

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof LocalServicePage>({
        component: "LocalServicePage",
        scenes: [
            {
                id: "desktop-single",
                label: "桌面版托管单实例（其它实例收起隐藏）",
                input: {props: {overview: {current: DESKTOP_CURRENT, others: []}, now: NOW, desktop: {inDesktop: true, serverOwned: true}}},
            },
            {
                id: "external-cli-busy",
                label: "桌面窗口连着命令行服务（点“切换为桌面托管”看在途工作确认）",
                input: {props: {overview: {current: CLI_CURRENT, others: []}, now: NOW, desktop: {inDesktop: true, serverOwned: false}}},
            },
            {
                id: "multi-instance",
                label: "多实例与端口顺延：展开其它活跃实例（含在途工作停止门禁）",
                input: {props: {overview: {current: SHIFTED_CURRENT, others: OTHER_INSTANCES}, now: NOW, desktop: {inDesktop: true, serverOwned: true}}},
            },
            {
                id: "browser-unsupervised",
                label: "浏览器连着直接启动的无监督进程：重启停用并写明原因，可停止服务",
                input: {
                    props: {
                        overview: {
                            current: {...CLI_CURRENT, restartAvailable: false, restartUnavailableReason: "not-supervised"},
                            others: [],
                        },
                        now: NOW,
                        desktop: {inDesktop: false, serverOwned: null},
                    },
                },
            },
            {
                id: "loading",
                label: "读取中",
                input: {props: {overview: null, now: NOW, desktop: {inDesktop: true, serverOwned: true}}},
            },
            {
                id: "failed",
                label: "读取失败：可重试",
                input: {props: {overview: null, loadError: "service-unavailable", now: NOW, desktop: {inDesktop: true, serverOwned: true}}},
            },
            {
                id: "english",
                label: "英文界面（多实例与外部 CLI 态，按 390 宽看换行）",
                input: {props: {overview: {current: CLI_CURRENT, others: OTHER_INSTANCES}, now: NOW, desktop: {inDesktop: true, serverOwned: false}}},
            },
        ],
        load: async () => (await import("./LocalServicePageFixture.vue")).default,
    }),
    defineLabFixture<typeof McpServerPage>({
        component: "McpServerPage",
        scenes: [
            {id: "default", label: "绑窗口打开的作品", input: {props: {enabled: true, origin: ORIGIN, current: XINGXIA, serviceLabel: "桌面版托管服务 · 127.0.0.1:4217"}}},
            {id: "prefer-command", label: "终端 nbook 可用：默认推荐 nbook 命令", input: {props: {enabled: true, origin: ORIGIN, current: XINGXIA, preferCommand: true}}},
            {id: "custom-state-root", label: "独立数据目录：命令自动带上 --state-root", input: {props: {enabled: true, origin: SHIFTED_ORIGIN, current: XINGXIA, defaultStateRoot: false, commandStateRoot: "/home/writer/books/.nbook-alt", portShifted: true}}},
            {id: "port-shifted", label: "地址档遇到端口顺延：提醒改选 nbook 命令", input: {props: {enabled: true, origin: SHIFTED_ORIGIN, current: XINGXIA, portShifted: true}}},
            {id: "off", label: "总开关关着：整段收起", input: {props: {enabled: false, origin: ORIGIN, current: XINGXIA}}},
            {id: "no-project", label: "窗口没打开作品：配置不带作品", input: {props: {enabled: true, origin: ORIGIN, current: null}}},
            {id: "projects-failed", label: "读不到书架：行下写出来", input: {props: {enabled: true, origin: ORIGIN, current: XINGXIA}}},
            {id: "copy-failed", label: "复制失败（点复制看提示）", input: {props: {enabled: true, origin: ORIGIN, current: XINGXIA}}},
            {id: "english", label: "英文界面（按 390 宽看换行）", input: {props: {enabled: true, origin: SHIFTED_ORIGIN, current: XINGXIA, portShifted: true}}},
        ],
        load: async () => (await import("./McpServerPageFixture.vue")).default,
    }),
];
