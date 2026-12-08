/**
 * 产品装配（docs/specs/stats/local.md 输出 16）：按产品清单起真实服务端（`manifestServerPlugins`），测试插件声明一个指标、记数；服务端
 * 正常停止后同一状态根再起，本进程里的浏览器内核实例经真实 WebSocket 连上 RPC 端口，调 `nbook.stats/read` 读到那次记的数。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {EventEmitter} from "node:events";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createSocketLink} from "@notnotype/nb-host/socket";
import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode} from "@notnotype/nb-runtime/remote";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {createApplication} from "nbook/application";
import {PROJECT_LIMIT_DEFAULTS} from "nbook/server/config";
import {manifestServerPlugins} from "nbook/server/plugins";
import {startClaimedServer} from "nbook/server/testing/claimed-server";
import type {RunningServer} from "nbook/server/start";
import {localDate} from "nbook/shared/local-date";
import {windowProjectKey} from "nbook/shared/projects";

import {METRICS_POINT, statsKey, statsReadContract} from "./shared/contracts";

let tmp = "";

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-stats", "产品装配");
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const recorder: PluginDefinition = {
    id: "test.stats-smoke",
    contributions: [{capability: METRICS_POINT, id: "test.stats-smoke.opened", declaration: {kind: "counter", title: {kind: "text", key: "t"}, description: {kind: "text", key: "d"}}}],
    entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: statsKey}], activate: (context) => {
        context.services.require(statsKey).count("test.stats-smoke.opened", 3);
        return {};
    }})],
};

async function start(stateRoot: string, extra: ReadonlyArray<PluginDefinition>): Promise<RunningServer> {
    const server = await startClaimedServer({
        config: {host: "127.0.0.1", port: 0, stateRoot, logDirectory: join(stateRoot, "logs"), webRoot: null, stopStdin: false, rpcPort: 0, shiftPorts: false, allowedOrigins: [], restartSupervised: false, restarted: false, projects: PROJECT_LIMIT_DEFAULTS},
        plugins: (context) => [...manifestServerPlugins(context), ...extra],
        process: new EventEmitter(),
        writeFatal: () => undefined,
    });
    await server.ready;
    return server;
}

async function stop(server: RunningServer): Promise<void> {
    server.requestStop("test");
    expect(await server.stopped).toMatchObject({exitCode: 0});
}

describe("产品装配", () => {
    it("smoke：记数后服务端正常停止，重启后窗口经真实 RPC 端口在只读接口读到", async () => {
        const stateRoot = join(tmp, "state");
        const before = Date.now();
        await stop(await start(stateRoot, [recorder]));
        const backend = await start(stateRoot, []);
        const socket = new WebSocket(backend.rpcUrl);
        const link = createSocketLink({send: (text) => socket.send(text), close: () => socket.close()});
        const closed = Promise.withResolvers<void>();
        socket.addEventListener("message", (event) => link.receive(event.data));
        socket.addEventListener("close", () => {
            link.closed();
            closed.resolve();
        });
        try {
            await new Promise<void>((resolve, reject) => {
                socket.addEventListener("open", () => resolve(), {once: true});
                socket.addEventListener("error", () => reject(new Error("RPC 端口连不上")), {once: true});
            });
            const node = createRemoteNode({instance: {id: "w", kind: "browser", role: "client", project: null, client: "client-w"}, bind: null});
            expect(await node.connect(link)).toEqual({ok: true});
            const silent = {error: () => undefined};
            let captured: ActivationContext | null = null;
            const app = createApplication(
                {identity: {location: "browser", instanceId: "w", client: "client-w"}, stopSignal: new AbortController().signal, emergency: () => undefined},
                {
                    capabilities: [{id: "window.project", key: windowProjectKey, create: () => ({project: null})}],
                    plugins: [
                        createDiagnosticsPlugin({location: "browser", store: createDiagnosticsStore({identity: {location: "browser", instanceId: "w"}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
                        {id: "test.stats-reader", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
                            captured = context;
                            return {};
                        }})]},
                    ],
                    gates: [],
                    remote: node,
                },
            );
            try {
                expect(await app.startup).toMatchObject({status: "available", failures: []});
                if (captured === null) throw new Error("the probe did not activate");
                const read = (captured as ActivationContext).remote.use(statsReadContract);
                // 记数那一刻的本机日；跑的时候正好跨过午夜也读得到。
                const range = await read.range({from: localDate(before), to: localDate(Date.now())});
                expect(range).toEqual({ok: true, value: [{day: localDate(before), metrics: {"test.stats-smoke.opened": {"": 3}}}]});
            } finally {
                await app.stop();
            }
        } finally {
            socket.close();
            await closed.promise;
            await stop(backend);
        }
    });
});
