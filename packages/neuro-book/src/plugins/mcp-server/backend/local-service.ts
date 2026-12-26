/**
 * 本地服务与活跃实例管理后端实现（`localServiceContract`，`callers: ["browser"]`）：
 *
 * - 只经内核 RPC WebSocket（握手阶段已由 `nb-host` 核对同源回环 `Origin`）向前端暴露；
 * - 读取本机发现目录时逐个用 `queryNeuroBook(stateRoot)`（`server.sock` `hello`）验活并清理崩溃残留；
 * - 停止其它实例只按 `runId` 在服务端已验活的发现结果中查找对应 `stateRoot`，经 `0o600` 的 `server.sock` 发送
 *   `{"type": "stop", "runId": ...}`，绝不从浏览器接收任意文件路径或数字 PID 去调 `process.kill(pid)`。
 */

import {basename, dirname, relative, resolve, sep} from "node:path";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {provideRemote} from "@notnotype/nb-runtime/remote";
import {Value} from "typebox/value";

import {queryNeuroBook, requestNeuroBookStop} from "nbook/server/instance";
import {discoverLocalInstances} from "nbook/server/instance-registry";
import type {DiscoveredInstance} from "nbook/server/instance-registry";
import type {ServerInstanceHost, ServerRestart, UserDirectories} from "nbook/shared/host";
import {RunningWorkReportSchema} from "nbook/shared/running-work";

import {localServiceContract} from "../shared/contracts";
import type {CurrentLocalService, OtherLocalInstance} from "../shared/contracts";

export interface LocalServiceDeps {
    readonly instance: ServerInstanceHost | null;
    readonly restart: ServerRestart | null;
    readonly userDirs: UserDirectories | null;
    readonly clock: RuntimeClock;
    readonly signal: AbortSignal;
}

const STOP_WAIT_MS = 10_000;
const STOP_POLL_MS = 100;

export function createLocalServiceRemote(deps: LocalServiceDeps) {
    return provideRemote(localServiceContract, () => ({
        methods: {
            overview: async (_input, call) => {
                const host = deps.instance;
                if (host === null) return call.fail("service-unavailable", {});
                const url = host.url();
                const rpcUrl = host.rpcUrl();
                const current: CurrentLocalService = {
                    runId: host.runId,
                    pid: host.pid,
                    supervisorPid: host.supervisorPid,
                    version: host.version,
                    kind: host.kind,
                    runForm: host.runForm,
                    startedAt: host.startedAt,
                    url,
                    httpPort: portOf(url),
                    rpcPort: portOf(rpcUrl),
                    portShifted: host.portShifted(),
                    defaultStateRoot: host.defaultStateRoot,
                    stateRootLabel: formatStateRootLabel(host.stateRoot, deps.userDirs?.home ?? null),
                    restartAvailable: deps.restart?.available ?? false,
                    restartUnavailableReason: deps.restart === null ? "not-supervised" : deps.restart.unavailableReason,
                };
                if (host.instancesDir === null) return call.ok({current, others: []});
                const discovered = await discoverLocalInstances({
                    instancesDir: host.instancesDir,
                    includeStateRoots: [host.stateRoot],
                });
                const currentRoot = resolve(host.stateRoot);
                const others: OtherLocalInstance[] = discovered
                    .filter((item): item is DiscoveredInstance & {readonly runId: string} => item.runId !== null && item.runId !== host.runId && resolve(item.stateRoot) !== currentRoot)
                    .map((item) => ({
                        runId: item.runId,
                        pid: item.pid,
                        supervisorPid: item.supervisorPid,
                        version: item.version,
                        kind: item.kind,
                        runForm: item.runForm,
                        startedAt: item.startedAt,
                        status: item.status,
                        url: item.url,
                        httpPort: portOf(item.url),
                        rpcPort: portOf(item.rpcUrl),
                        stateRootLabel: formatStateRootLabel(item.stateRoot, deps.userDirs?.home ?? null),
                    }));
                return call.ok({current, others});
            },
            commandTarget: (_input, call) => {
                const host = deps.instance;
                if (host === null) return call.fail("service-unavailable", {});
                return call.ok({
                    defaultStateRoot: host.defaultStateRoot,
                    stateRoot: host.defaultStateRoot ? null : resolve(host.stateRoot),
                });
            },
            restartCurrent: async ({force}, call) => {
                const restart = deps.restart;
                if (restart === null || !restart.available) {
                    return call.ok({
                        ok: false,
                        code: "restart-unavailable",
                        reason: restart?.unavailableReason ?? "not-supervised",
                    });
                }
                const outcome = await restart.request({force});
                if (outcome.ok) return call.ok({ok: true});
                if (outcome.code === "work-running") return call.ok({ok: false, code: "work-running", work: outcome.work});
                return call.ok({ok: false, code: "restart-unavailable", reason: restart.unavailableReason});
            },
            stopCurrent: async ({force}, call) => {
                const host = deps.instance;
                if (host === null) return call.ok({ok: false, code: "unavailable"});
                const outcome = await host.requestStop({force});
                return call.ok(outcome);
            },
            stopInstance: async ({runId, force}, call) => {
                const host = deps.instance;
                if (host === null || host.instancesDir === null) {
                    return call.ok({ok: false, code: "not-found"});
                }
                if (runId === host.runId) {
                    return call.ok({ok: false, code: "cannot-stop-self"});
                }
                const discovered = await discoverLocalInstances({
                    instancesDir: host.instancesDir,
                    includeStateRoots: [host.stateRoot],
                });
                const target = discovered.find((item) => item.runId === runId && resolve(item.stateRoot) !== resolve(host.stateRoot));
                if (target === undefined) {
                    return call.ok({ok: false, code: "not-found"});
                }
                const stopped = await requestNeuroBookStop(target.stateRoot, {force, runId});
                if (stopped.state === "none") return call.ok({ok: true});
                if (stopped.state === "unresponsive") {
                    return call.ok({ok: false, code: "failed", detail: stopped.detail});
                }
                const reply = stopped.reply;
                if (typeof reply === "object" && reply !== null) {
                    const record = reply as Record<string, unknown>;
                    if (record.ok === false && record.code === "instance-changed") {
                        // 目标 runId 已不在该状态根上（已被新实例接替）：不追停继任者，按原目标已结束返回。
                        return call.ok({ok: true});
                    }
                    if (record.ok === true) {
                        const outcome = await waitForStopped(target.stateRoot, runId, deps.clock, deps.signal);
                        if (outcome === "stopped") return call.ok({ok: true});
                        return call.ok({
                            ok: false,
                            code: "stop-timeout",
                            detail: `instance ${runId} is still draining after ${String(STOP_WAIT_MS)}ms`,
                        });
                    }
                    if (record.ok === false && record.code === "work-running" && Value.Check(RunningWorkReportSchema, record.work)) {
                        return call.ok({ok: false, code: "work-running", work: record.work});
                    }
                    if (record.error === "unknown-request") {
                        return call.ok({ok: false, code: "stop-unsupported"});
                    }
                }
                return call.ok({ok: false, code: "failed", detail: "stop request was rejected"});
            },
        },
    }));
}

async function waitForStopped(stateRoot: string, targetRunId: string, clock: RuntimeClock, signal: AbortSignal): Promise<"stopped" | "timeout"> {
    const started = clock.now();
    while (!signal.aborted && clock.now() - started < STOP_WAIT_MS) {
        const current = await queryNeuroBook(stateRoot);
        if (current.state === "none") return "stopped";
        if (current.state === "running" && typeof current.instance.runId === "string" && current.instance.runId !== targetRunId) {
            return "stopped";
        }
        await sleepWithClock(clock, STOP_POLL_MS, signal);
    }
    const finalState = signal.aborted ? null : await queryNeuroBook(stateRoot);
    if (finalState !== null) {
        if (finalState.state === "none") return "stopped";
        if (finalState.state === "running" && typeof finalState.instance.runId === "string" && finalState.instance.runId !== targetRunId) {
            return "stopped";
        }
    }
    return "timeout";
}

function sleepWithClock(clock: RuntimeClock, ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolvePromise) => {
        if (signal.aborted) {
            resolvePromise();
            return;
        }
        const onAbort = (): void => {
            cancel();
            resolvePromise();
        };
        const cancel = clock.schedule(() => {
            signal.removeEventListener("abort", onAbort);
            resolvePromise();
        }, ms);
        signal.addEventListener("abort", onAbort, {once: true});
    });
}

function portOf(rawUrl: string | null): number | null {
    if (rawUrl === null) return null;
    try {
        const port = Number(new URL(rawUrl).port);
        return Number.isInteger(port) && port > 0 ? port : null;
    } catch {
        return null;
    }
}

export function formatStateRootLabel(stateRoot: string, home: string | null): string {
    const resolved = resolve(stateRoot);
    if (home !== null && home.length > 0) {
        const resolvedHome = resolve(home);
        if (resolved === resolvedHome) return "~";
        const rel = relative(resolvedHome, resolved);
        if (rel !== "" && !rel.startsWith("..") && !rel.includes(`..${sep}`)) {
            return `~/${rel.split(sep).join("/")}`;
        }
    }
    const leaf = basename(resolved);
    const parent = basename(dirname(resolved));
    if (parent !== "" && parent !== sep && parent !== ".") return `${parent}/${leaf}`;
    return leaf || resolved;
}
