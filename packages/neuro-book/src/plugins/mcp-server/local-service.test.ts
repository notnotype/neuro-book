/**
 * 本地服务管理远程合同测试（`localServiceContract`）：
 * 两个真实认领并共享用户级 `instancesDir` 的服务端实例并存时，浏览器窗口经 RPC 读取 `overview`（`current` + `others`），
 * 通过 `stopInstance` 有序停止另一个实例（含在途工作 `work-running` 门禁与 `force: true` 放行），停止后再次查询即已从列表消失。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {EventEmitter} from "node:events";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";
import {prepareInstalledPlugins} from "nbook/plugin-platform/backend/startup";
import {createLocalServiceStatus} from "nbook/plugins/workbench/web/local-service-status";
import {PROJECT_LIMIT_DEFAULTS} from "nbook/server/config";
import {queryNeuroBook} from "nbook/server/instance";
import {manifestServerPlugins} from "nbook/server/plugins";
import type {RunningServer} from "nbook/server/start";
import {startClaimedServer} from "nbook/server/testing/claimed-server";
import {openTestWindow} from "nbook/server/testing/window-client";
import type {TestWindowClient} from "nbook/server/testing/window-client";
import type {ServerOwnershipInfo} from "nbook/shared/desktop-bridge";
import {runningWorkKey} from "nbook/shared/host";
import type {RunningWorkItem, WindowDesktop} from "nbook/shared/host";

import {localServiceContract} from "./shared/contracts";
import {createLocalServiceBrowserState} from "./web/browser-state";

let tmp = "";
let sequence = 0;
const running: RunningServer[] = [];
const windows: TestWindowClient[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-local-service", "rpc");
});

afterEach(async () => {
    for (const win of windows.splice(0)) win.close();
    for (const srv of running.splice(0)) {
        srv.requestStop("test:cleanup");
        await srv.stopped;
    }
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

function workReporterPlugin(items: () => ReadonlyArray<RunningWorkItem>): PluginDefinition {
    return {
        id: "test.running-work",
        entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup"],
            dependencies: [{key: runningWorkKey}],
            activate: (context) => {
                const release = context.services.require(runningWorkKey).register(items);
                context.signal.addEventListener("abort", release, {once: true});
                return {};
            },
        })],
    };
}

async function bootServer(
    instancesDir: string,
    options: {
        readonly runForm?: string;
        readonly stateRoot?: string;
        readonly restartSupervised?: boolean;
        readonly safeMode?: boolean;
        readonly startupEnv?: Readonly<Record<string, string | undefined>>;
        readonly pluginClock?: RuntimeClock;
        readonly extraPlugins?: ReadonlyArray<PluginDefinition>;
    } = {},
): Promise<{readonly server: RunningServer; readonly stateRoot: string}> {
    sequence += 1;
    const stateRoot = options.stateRoot ?? join(tmp, `state-${String(sequence)}`);
    const startupEnv = {
        ...(options.startupEnv ?? {}),
        ...(options.runForm === undefined ? {} : {NBOOK_RUN_FORM: options.runForm}),
    };
    const prepared = options.safeMode === true
        ? await prepareInstalledPlugins({root: join(stateRoot, "plugins"), profile: NEUROBOOK_PROFILE, safeMode: true})
        : undefined;
    const server = await startClaimedServer({
        kind: "product",
        instancesDir,
        startupEnv,
        ...(options.pluginClock === undefined ? {} : {pluginClock: options.pluginClock}),
        ...(prepared === undefined ? {} : {prepared}),
        config: {
            host: "127.0.0.1",
            port: 0,
            stateRoot,
            logDirectory: join(stateRoot, "logs"),
            webRoot: null,
            stopStdin: false,
            rpcPort: 0,
            shiftPorts: false,
            allowedOrigins: [],
            restartSupervised: options.restartSupervised ?? false,
            restarted: false,
            projects: PROJECT_LIMIT_DEFAULTS,
        },
        plugins: (context) => [...manifestServerPlugins(context), ...(options.extraPlugins ?? [])],
        process: new EventEmitter(),
        writeFatal: () => undefined,
    });
    running.push(server);
    await server.ready;
    return {server, stateRoot};
}

describe("localServiceContract：本地服务总览与跨实例有序停止", () => {
    it("overview 列出当前服务与另一状态根上的活跃 CLI 实例；stopInstance 遵守在跑工作门禁，确认后有序停止对方并从列表移除", async () => {
        const instancesDir = join(tmp, "instances-1");
        let workActive = true;
        const primary = await bootServer(instancesDir, {runForm: "desktop"});
        const secondary = await bootServer(instancesDir, {
            runForm: "cli",
            extraPlugins: [workReporterPlugin(() => (workActive ? [{text: "外部会话正在整理大纲"}] : []))],
        });

        const win = await openTestWindow(`${new URL(primary.server.url!).origin}/`, "local-service-client");
        windows.push(win);
        const client = win.remote.use(localServiceContract);

        const firstOverview = await client.overview({});
        expect(firstOverview.ok).toBe(true);
        if (!firstOverview.ok) throw new Error(firstOverview.code);
        expect(firstOverview.value.current.runForm).toBe("desktop");
        expect(firstOverview.value.current.httpPort).toBe(Number(new URL(primary.server.url!).port));
        expect(firstOverview.value.others).toHaveLength(1);
        const other = firstOverview.value.others[0]!;
        expect(other.runForm).toBe("cli");
        expect(other.httpPort).toBe(Number(new URL(secondary.server.url!).port));

        // 拒绝通过 stopInstance 停止当前实例自身
        const stopSelf = await client.stopInstance({runId: firstOverview.value.current.runId, force: true});
        expect(stopSelf).toEqual({ok: true, value: {ok: false, code: "cannot-stop-self"}});

        // 对方有在跑的工作且 force=false：返回 work-running，对方继续运行
        const blocked = await client.stopInstance({runId: other.runId, force: false});
        expect(blocked.ok).toBe(true);
        if (!blocked.ok) throw new Error(blocked.code);
        expect(blocked.value).toEqual({
            ok: false,
            code: "work-running",
            work: {items: [{plugin: "test.running-work", project: null, text: "外部会话正在整理大纲"}], failed: []},
        });
        expect((await queryNeuroBook(secondary.stateRoot)).state).toBe("running");

        // force=true：经对方 server.sock 有序停止并等待释放认领，再次 overview 时 others 为空
        workActive = true;
        const forced = await client.stopInstance({runId: other.runId, force: true});
        expect(forced).toEqual({ok: true, value: {ok: true}});
        expect(await secondary.server.stopped).toMatchObject({exitCode: 0});
        expect((await queryNeuroBook(secondary.stateRoot)).state).toBe("none");

        const afterOverview = await client.overview({});
        expect(afterOverview.ok).toBe(true);
        if (!afterOverview.ok) throw new Error(afterOverview.code);
        expect(afterOverview.value.others).toEqual([]);
    }, 30_000);

    it("restartAvailable 与 restartUnavailableReason 三态严格成对：受监督为 (true, null)，无监督为 (false, 'not-supervised')，安全模式为 (false, 'safe-mode')", async () => {
        const instancesDir = join(tmp, "instances-restart-triples");
        const supervised = await bootServer(instancesDir, {runForm: "cli", restartSupervised: true});
        const unsupervised = await bootServer(instancesDir, {runForm: "cli", restartSupervised: false});
        const safe = await bootServer(instancesDir, {runForm: "cli", restartSupervised: true, safeMode: true});

        for (const [srv, expected] of [
            [supervised, {restartAvailable: true, restartUnavailableReason: null}],
            [unsupervised, {restartAvailable: false, restartUnavailableReason: "not-supervised"}],
            [safe, {restartAvailable: false, restartUnavailableReason: "safe-mode"}],
        ] as const) {
            const win = await openTestWindow(`${new URL(srv.server.url!).origin}/`, "restart-triple");
            windows.push(win);
            const res = await win.remote.use(localServiceContract).overview({});
            expect(res.ok).toBe(true);
            if (!res.ok) throw new Error(res.code);
            expect({
                restartAvailable: res.value.current.restartAvailable,
                restartUnavailableReason: res.value.current.restartUnavailableReason,
            }).toEqual(expected);
        }
    }, 30_000);

    it("目标实例排空超过等待预算时 stopInstance 返回 stop-timeout（不虚报成功），且在放下认领前仍显示为 stopping", async () => {
        const instancesDir = join(tmp, "instances-stop-timeout");
        const clock = new ManualClock();
        const primary = await bootServer(instancesDir, {runForm: "desktop", pluginClock: clock});

        const drainGate = Promise.withResolvers<void>();
        const enteredStop = Promise.withResolvers<void>();
        const slowStopPlugin: PluginDefinition = {
            id: "test.slow-drain",
            entries: [defineEntry({
                id: "server",
                location: "server",
                activationEvents: ["onStartup"],
                activate: (context) => {
                    context.onStop(async () => {
                        enteredStop.resolve();
                        await drainGate.promise;
                    });
                    return {};
                },
            })],
        };
        try {
            const secondary = await bootServer(instancesDir, {runForm: "cli", extraPlugins: [slowStopPlugin]});

            const win = await openTestWindow(`${new URL(primary.server.url!).origin}/`, "timeout-client");
            windows.push(win);
            const client = win.remote.use(localServiceContract);
            const before = await client.overview({});
            if (!before.ok) throw new Error(before.code);
            const otherRunId = before.value.others[0]!.runId;

            const stopTask = client.stopInstance({runId: otherRunId, force: false});
            await enteredStop.promise;
            let settled = false;
            void stopTask.then(() => {
                settled = true;
            });
            await waitUntil("手动时钟推进至超过 10 秒等待预算", () => {
                if (!settled) clock.advance(500);
                return settled ? true : undefined;
            }, {timeoutMs: 15_000});

            const stopResult = await stopTask;
            expect(stopResult.ok).toBe(true);
            if (!stopResult.ok) throw new Error(stopResult.code);
            expect(stopResult.value).toMatchObject({ok: false, code: "stop-timeout"});

            // 返回 stop-timeout 当刻对方仍在排空（status === stopping），且发现表仍列出该实例而非静默消失
            const liveB = await queryNeuroBook(secondary.stateRoot);
            expect(liveB).toMatchObject({state: "running", instance: {runId: otherRunId, status: "stopping"}});
            const duringDrain = await client.overview({});
            if (!duringDrain.ok) throw new Error(duringDrain.code);
            expect(duringDrain.value.others).toHaveLength(1);
            expect(duringDrain.value.others[0]?.status).toBe("stopping");

            drainGate.resolve();
            expect(await secondary.server.stopped).toMatchObject({exitCode: 0});
            const afterDrain = await client.overview({});
            if (!afterDrain.ok) throw new Error(afterDrain.code);
            expect(afterDrain.value.others).toEqual([]);
        } finally {
            drainGate.resolve();
        }
    }, 30_000);

    it("窗口级单一状态源：普通浏览器单实例→多实例→stopInstance 停掉 B 后状态栏胶囊立即收起；系统后台服务与崩溃放弃态准确区分", async () => {
        const instancesDir = join(tmp, "instances-shared-store");
        const primary = await bootServer(instancesDir, {runForm: "service"});
        const win = await openTestWindow(`${new URL(primary.server.url!).origin}/`, "shared-store-window");
        windows.push(win);

        const controller = new AbortController();
        try {
            // 1) 普通浏览器（desktop = null）：初始单实例胶囊为 null；起第二个实例刷新后为 multi-instance；经 serviceState.stopInstance 停止后无需归属事件即回 null
            const serviceState = createLocalServiceBrowserState({
                remote: win.remote,
                desktop: null,
                connection: null,
                signal: controller.signal,
                autoRefresh: false,
            });
            const statusBar = createLocalServiceStatus({
                remote: win.remote,
                serviceState,
                desktop: null,
                connection: null,
                currentUrl: () => primary.server.url!,
                hasProject: false,
                translate: (key, params) => `${key}:${JSON.stringify(params ?? {})}`,
                openSettings: () => undefined,
                signal: controller.signal,
            });

            await serviceState.refresh();
            expect(statusBar.state.value).toBeNull();

            const secondary = await bootServer(instancesDir, {runForm: "cli"});
            await serviceState.refresh();
            expect(statusBar.state.value?.kind).toBe("multi-instance");
            const bRunId = serviceState.snapshot().overview!.others[0]!.runId;

            const stoppedB = await serviceState.stopInstance({runId: bRunId, force: false});
            expect(stoppedB).toEqual({ok: true});
            expect(await secondary.server.stopped).toMatchObject({exitCode: 0});
            expect(serviceState.snapshot().overview?.others).toEqual([]);
            expect(statusBar.state.value).toBeNull();

            // 2) 桌面窗口附着系统后台服务（runForm === 'service'）显示 external-service；切换为崩溃放弃态（mode === 'abandoned'）时不冒充外部 CLI
            let currentOwnership: ServerOwnershipInfo = {owned: false, mode: "external", targetRunId: serviceState.snapshot().overview!.current.runId};
            const ownershipListeners = new Set<(info: ServerOwnershipInfo) => void>();
            const fakeDesktop: WindowDesktop = {
                available: true,
                reportSettings: () => undefined,
                facts: () => null,
                onFacts: () => () => undefined,
                onUpdateOutcome: () => () => undefined,
                openStateRoot: () => undefined,
                onLink: () => () => undefined,
                serverOwned: () => currentOwnership.owned,
                onServerOwned: () => () => undefined,
                serverOwnership: () => currentOwnership,
                onServerOwnership: (listener) => {
                    ownershipListeners.add(listener);
                    return () => ownershipListeners.delete(listener);
                },
                adoptServer: async () => ({ok: true}),
            };
            const desktopState = createLocalServiceBrowserState({
                remote: win.remote,
                desktop: fakeDesktop,
                connection: null,
                signal: controller.signal,
                autoRefresh: false,
            });
            const desktopStatusBar = createLocalServiceStatus({
                remote: win.remote,
                serviceState: desktopState,
                desktop: fakeDesktop,
                connection: null,
                currentUrl: () => primary.server.url!,
                hasProject: false,
                translate: (key, params) => `${key}:${JSON.stringify(params ?? {})}`,
                openSettings: () => undefined,
                signal: controller.signal,
            });
            await desktopState.refresh();
            expect(desktopStatusBar.state.value?.kind).toBe("external-service");

            currentOwnership = {owned: false, mode: "abandoned", targetRunId: null};
            for (const listener of ownershipListeners) listener(currentOwnership);
            expect(desktopStatusBar.state.value).toBeNull();
        } finally {
            controller.abort();
        }
    }, 30_000);
});
