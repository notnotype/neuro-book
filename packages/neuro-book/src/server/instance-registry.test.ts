/**
 * 本机同用户跨状态根的活跃实例发现表测试：核验登记写入、主动释放清理、进程崩溃后残留文件的 `hello` 验活清理，
 * 以及同一状态根换代重启后陈旧 `runId` 登记文件的自动回收。全部目录位于测试临时根下，不碰真实用户目录。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {EventEmitter} from "node:events";
import {mkdir, readdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {PROJECT_LIMIT_DEFAULTS} from "./config";
import {claimNeuroBook, queryNeuroBook} from "./instance";
import {discoverLocalInstances, INSTANCES_DIR_ENV, registerActiveInstance, resolveInstancesDirectory} from "./instance-registry";
import {manifestServerPlugins} from "./plugins";
import type {RunningServer} from "./start";
import {startClaimedServer} from "./testing/claimed-server";

let tmp = "";
let sequence = 0;
const servers: RunningServer[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-instances", "registry");
});

afterEach(async () => {
    for (const srv of servers.splice(0)) {
        srv.requestStop("test:cleanup");
        await srv.stopped;
    }
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

function nextCase(): {instancesDir: string; rootA: string; rootB: string} {
    sequence += 1;
    const base = join(tmp, `case-${String(sequence)}`);
    return {
        instancesDir: join(base, "instances"),
        rootA: join(base, "state-a"),
        rootB: join(base, "state-b"),
    };
}

describe("resolveInstancesDirectory", () => {
    it("优先使用 NBOOK_INSTANCES_DIR，未设置时落在平台缺省状态根的 instances 子目录", () => {
        expect(
            resolveInstancesDirectory({
                platform: "linux",
                env: {[INSTANCES_DIR_ENV]: "custom-instances"},
                home: "/home/writer",
                cwd: "/workspace/demo",
            }),
        ).toBe("/workspace/demo/custom-instances");

        expect(
            resolveInstancesDirectory({
                platform: "linux",
                env: {},
                home: "/home/writer",
                cwd: "/workspace/demo",
            }),
        ).toBe("/home/writer/.local/share/neuro-book/instances");
    });
});

describe("registerActiveInstance 与 discoverLocalInstances", () => {
    it("跨两个状态根同时发现活跃实例，按启动时间排序；一个放下认领并注销后只剩另一个", async () => {
        const {instancesDir, rootA, rootB} = nextCase();
        const claimA = await claimNeuroBook({stateRoot: rootA, kind: "product", report: () => undefined});
        const claimB = await claimNeuroBook({stateRoot: rootB, kind: "product", report: () => undefined});
        if (!claimA.ok || !claimB.ok) throw new Error("认领失败");
        try {
            claimA.claim.publish({
                url: "http://127.0.0.1:4217/",
                rpcUrl: "ws://127.0.0.1:4218/",
                extra: {plugins: {safeMode: false, items: []}, runId: "run-desktop", runForm: "desktop", startedAt: 1_000, supervisorPid: 101},
            });
            claimB.claim.publish({
                url: "http://127.0.0.1:4317/",
                rpcUrl: "ws://127.0.0.1:4318/",
                extra: {plugins: {safeMode: false, items: []}, runId: "run-cli", runForm: "cli", startedAt: 2_000, supervisorPid: 202},
            });
            const unregisterA = await registerActiveInstance(instancesDir, {
                runId: "run-desktop",
                stateRoot: rootA,
                pid: process.pid,
                supervisorPid: 101,
                version: "0.21.4",
                kind: "product",
                runForm: "desktop",
                startedAt: 1_000,
                url: "http://127.0.0.1:4217/",
                rpcUrl: "ws://127.0.0.1:4218/",
            });
            const unregisterB = await registerActiveInstance(instancesDir, {
                runId: "run-cli",
                stateRoot: rootB,
                pid: process.pid,
                supervisorPid: 202,
                version: "0.21.4",
                kind: "product",
                runForm: "cli",
                startedAt: 2_000,
                url: "http://127.0.0.1:4317/",
                rpcUrl: "ws://127.0.0.1:4318/",
            });

            const both = await discoverLocalInstances({instancesDir});
            expect(both.map((item) => ({runId: item.runId, runForm: item.runForm, url: item.url, supervisorPid: item.supervisorPid}))).toEqual([
                {runId: "run-desktop", runForm: "desktop", url: "http://127.0.0.1:4217/", supervisorPid: 101},
                {runId: "run-cli", runForm: "cli", url: "http://127.0.0.1:4317/", supervisorPid: 202},
            ]);

            await unregisterB();
            await claimB.claim.release();

            const remaining = await discoverLocalInstances({instancesDir});
            expect(remaining.map((item) => item.runId)).toEqual(["run-desktop"]);
            await unregisterA();
        } finally {
            await claimA.claim.release();
            await claimB.claim.release();
        }
    });

    it("进程崩溃未注销、状态根已换上新 runId 或目录混入坏 JSON 时，discoverLocalInstances 当场静默清理死文件", async () => {
        const {instancesDir, rootA, rootB} = nextCase();
        await mkdir(instancesDir, {recursive: true});
        // rootA 上残留旧崩溃文件，无进程监听 server.sock
        await registerActiveInstance(instancesDir, {
            runId: "dead-crash-run",
            stateRoot: rootA,
            pid: 99999,
            supervisorPid: null,
            version: "0.21.4",
            kind: "product",
            runForm: "cli",
            startedAt: 500,
            url: "http://127.0.0.1:4217/",
            rpcUrl: "ws://127.0.0.1:4218/",
        });
        // 损坏的 JSON 文件
        await writeFile(join(instancesDir, "corrupted.json"), "{not-json");

        // rootB 上曾有 stale-run，现在已是 current-run
        await registerActiveInstance(instancesDir, {
            runId: "stale-run",
            stateRoot: rootB,
            pid: 88888,
            supervisorPid: null,
            version: "0.21.4",
            kind: "product",
            runForm: "cli",
            startedAt: 600,
            url: "http://127.0.0.1:4317/",
            rpcUrl: "ws://127.0.0.1:4318/",
        });
        const claimB = await claimNeuroBook({stateRoot: rootB, kind: "product", report: () => undefined});
        if (!claimB.ok) throw new Error(claimB.reason);
        try {
            claimB.claim.publish({
                url: "http://127.0.0.1:4317/",
                rpcUrl: "ws://127.0.0.1:4318/",
                extra: {plugins: {safeMode: false, items: []}, runId: "current-run", runForm: "service", startedAt: 1_500, supervisorPid: null},
            });
            await registerActiveInstance(instancesDir, {
                runId: "current-run",
                stateRoot: rootB,
                pid: process.pid,
                supervisorPid: null,
                version: "0.21.4",
                kind: "product",
                runForm: "service",
                startedAt: 1_500,
                url: "http://127.0.0.1:4317/",
                rpcUrl: "ws://127.0.0.1:4318/",
            });

            const live = await discoverLocalInstances({instancesDir});
            expect(live).toHaveLength(1);
            expect(live[0]).toMatchObject({runId: "current-run", stateRoot: rootB, runForm: "service", startedAt: 1_500});

            const filesAfter = await readdir(instancesDir);
            expect(filesAfter).toEqual(["current-run.json"]);
        } finally {
            await claimB.claim.release();
        }
    });

    it("startServer 生命周期与发现登记原子对齐：ready 后立即停止零残留；慢排空期间保持 stopping 可发现，放下认领才注销；探测抛临时异常不误删活文件", async () => {
        const {instancesDir, rootA, rootB} = nextCase();

        // 1) ready 返回当刻登记文件已落盘，紧接着立即 requestStop，stopped 后目录零残留
        const fast = await startClaimedServer({
            kind: "product",
            instancesDir,
            config: {
                host: "127.0.0.1",
                port: 0,
                stateRoot: rootA,
                logDirectory: join(rootA, "logs"),
                webRoot: null,
                stopStdin: false,
                rpcPort: 0,
                shiftPorts: false,
                allowedOrigins: [],
                restartSupervised: false,
                restarted: false,
                projects: PROJECT_LIMIT_DEFAULTS,
            },
            plugins: (ctx) => [ctx.hostPlugins.diagnostics, ctx.hostPlugins.http],
            process: new EventEmitter(),
            writeFatal: () => undefined,
        });
        servers.push(fast);
        await fast.ready;
        expect((await readdir(instancesDir)).filter((f) => f.endsWith(".json"))).toHaveLength(1);
        fast.requestStop("test:immediate");
        expect(await fast.stopped).toMatchObject({exitCode: 0});
        servers.pop();
        expect(await queryNeuroBook(rootA)).toEqual({state: "none"});
        expect(await readdir(instancesDir)).toEqual([]);

        // 2) 探测抛非 ENOENT 的临时异常（例如描述符耗尽）：不误删活实例的登记文件，异常恢复后仍可发现
        const drainGate = Promise.withResolvers<void>();
        const enteredStop = Promise.withResolvers<void>();
        const slowStopPlugin: PluginDefinition = {
            id: "test.slow-stop",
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
        const slow = await startClaimedServer({
            kind: "product",
            instancesDir,
            config: {
                host: "127.0.0.1",
                port: 0,
                stateRoot: rootB,
                logDirectory: join(rootB, "logs"),
                webRoot: null,
                stopStdin: false,
                rpcPort: 0,
                shiftPorts: false,
                allowedOrigins: [],
                restartSupervised: false,
                restarted: false,
                projects: PROJECT_LIMIT_DEFAULTS,
            },
            plugins: (ctx) => [ctx.hostPlugins.diagnostics, ctx.hostPlugins.http, slowStopPlugin],
            process: new EventEmitter(),
            writeFatal: () => undefined,
        });
        servers.push(slow);
        await slow.ready;

        const duringTransientError = await discoverLocalInstances({
            instancesDir,
            query: async () => {
                throw Object.assign(new Error("EMFILE: too many open files"), {code: "EMFILE"});
            },
        });
        expect(duringTransientError).toEqual([]);
        expect((await readdir(instancesDir)).filter((f) => f.endsWith(".json"))).toHaveLength(1);
        const recovered = await discoverLocalInstances({instancesDir});
        expect(recovered).toHaveLength(1);
        expect(recovered[0]?.status).toBe("ready");

        // 3) 正常慢排空期间（hello 仍答 stopping）：发现表仍可见该实例为 stopping，直到放下认领才删除 JSON
        slow.requestStop("test:slow");
        await enteredStop.promise;
        await waitUntil("认领进入 stopping", async () => {
            const q = await queryNeuroBook(rootB);
            return q.state === "running" && q.instance.status === "stopping" ? true : undefined;
        });
        const whileStopping = await discoverLocalInstances({instancesDir});
        expect(whileStopping).toHaveLength(1);
        expect(whileStopping[0]?.status).toBe("stopping");

        drainGate.resolve();
        expect(await slow.stopped).toMatchObject({exitCode: 0});
        servers.pop();
        expect(await readdir(instancesDir)).toEqual([]);
    }, 30_000);
});
