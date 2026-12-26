/**
 * 本机同用户跨状态根的活跃实例发现表测试：核验登记写入、主动释放清理、进程崩溃后残留文件的 `hello` 验活清理，
 * 以及同一状态根换代重启后陈旧 `runId` 登记文件的自动回收。全部目录位于测试临时根下，不碰真实用户目录。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, readdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {claimNeuroBook} from "./instance";
import {discoverLocalInstances, INSTANCES_DIR_ENV, registerActiveInstance, resolveInstancesDirectory} from "./instance-registry";

let tmp = "";
let sequence = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-instances", "registry");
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
});
