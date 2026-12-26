/**
 * 本地服务管理远程合同测试（`localServiceContract`）：
 * 两个真实认领并共享用户级 `instancesDir` 的服务端实例并存时，浏览器窗口经 RPC 读取 `overview`（`current` + `others`），
 * 通过 `stopInstance` 有序停止另一个实例（含在途工作 `work-running` 门禁与 `force: true` 放行），停止后再次查询即已从列表消失。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {EventEmitter} from "node:events";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {PROJECT_LIMIT_DEFAULTS} from "nbook/server/config";
import {queryNeuroBook} from "nbook/server/instance";
import {manifestServerPlugins} from "nbook/server/plugins";
import type {RunningServer} from "nbook/server/start";
import {startClaimedServer} from "nbook/server/testing/claimed-server";
import {openTestWindow} from "nbook/server/testing/window-client";
import type {TestWindowClient} from "nbook/server/testing/window-client";
import {runningWorkKey} from "nbook/shared/host";
import type {RunningWorkItem} from "nbook/shared/host";

import {localServiceContract} from "./shared/contracts";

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

async function bootServer(instancesDir: string, options: {readonly runForm?: string; readonly extraPlugins?: ReadonlyArray<PluginDefinition>} = {}): Promise<{readonly server: RunningServer; readonly stateRoot: string}> {
    sequence += 1;
    const stateRoot = join(tmp, `state-${String(sequence)}`);
    const server = await startClaimedServer({
        kind: "product",
        instancesDir,
        startupEnv: options.runForm === undefined ? {} : {NBOOK_RUN_FORM: options.runForm},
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
            restartSupervised: false,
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
});
