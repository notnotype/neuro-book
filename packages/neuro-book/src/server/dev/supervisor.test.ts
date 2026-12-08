/**
 * 开发监督进程的后端状态机（runtime.server-host 场景 7）：真实后端子进程（宿主测试入口与测试插件）在固定端口上
 * 重启，去抖时钟由测试驱动。每个用例要启动两三个真实后端，超出快速层 200 ms 的预算：要验证的正是进程的先后
 * 与端口的交接，换成替身就验证不到。
 */

import {afterAll, beforeAll, beforeEach, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {join, resolve} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {BROWSER_BOOTSTRAP_PATH} from "../../shared/browser-bootstrap";
import {requestRestart} from "../testing/restart-client";
import {spawnBackend} from "./backend-process";
import type {BackendProcess} from "./backend-process";
import {createDevSupervisor} from "./supervisor";
import type {DevEvent, DevSupervisor, LaunchReason} from "./supervisor";

const PACKAGE_ROOT = resolve(import.meta.dir, "../../..");
const FIXTURE = join(PACKAGE_ROOT, "src/server/testing/fixture-entry.ts");

let tmp = "";
let port = 0;
/** 下一次启动的后端加载哪些测试插件：模拟“改了后端文件，新代码启动失败或会崩溃”。 */
let plugins = "";
let events: DevEvent[] = [];
/** 每次启动的由来，按先后。 */
let reasons: LaunchReason[] = [];
const backendOutput: string[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-dev", "dev-supervisor");
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

beforeEach(async () => {
    plugins = "";
    events = [];
    reasons = [];
    const probe = Bun.serve({hostname: "127.0.0.1", port: 0, fetch: () => new Response()});
    port = probe.port as number;
    await probe.stop(true);
});

/** 测试驱动的去抖时钟：只保留最近一次安排的任务，`fire()` 立即执行它。 */
function manualClock() {
    let pending: (() => void) | null = null;
    return {
        get pending() {
            return pending;
        },
        schedule(task: () => void) {
            pending = task;
            return () => {
                if (pending === task) pending = null;
            };
        },
        fire() {
            const task = pending;
            pending = null;
            task?.();
        },
    };
}

function supervisorWith(clock: ReturnType<typeof manualClock>): DevSupervisor {
    return createDevSupervisor({
        clock,
        onEvent: (event) => events.push(event),
        launch: (reason) => {
            reasons.push(reason);
            return spawnBackend({
                command: [process.execPath, FIXTURE, "--stop-stdin"],
                cwd: PACKAGE_ROOT,
                env: {...process.env, NBOOK_STATE_ROOT: join(tmp, "state"), NBOOK_PORT: String(port), NBOOK_RPC_PORT: "0", NBOOK_WEB_ROOT: "", NBOOK_TEST_PLUGINS: plugins},
                output: (line) => backendOutput.push(line),
            }, reason);
        },
    });
}

const types = (): string[] => events.map((event) => event.type);
const count = (type: DevEvent["type"]): number => events.filter((event) => event.type === type).length;
const untilCount = (type: DevEvent["type"], expected: number) => waitUntil(`${type} 出现 ${String(expected)} 次`, () => count(type) >= expected, {timeoutMs: 15_000});

describe("样例结果行的先后", () => {
    it("样例结果行在就绪探测返回之前就到：等就绪结算后再转发，排在 backend-ready 之后", async () => {
        const lines: string[] = [];
        let backendUrl = "";
        const supervisor = createDevSupervisor({
            clock: manualClock(),
            onEvent: (event) => lines.push(`[dev] ${event.type}`),
            launch: () => spawnBackend({
                command: [process.execPath, join(PACKAGE_ROOT, "src/server/dev/testing/sample-race-backend.ts")],
                cwd: PACKAGE_ROOT,
                env: process.env,
                output: (line) => {
                    lines.push(line);
                    backendUrl = /^Listening on (\S+)/u.exec(line)?.[1] ?? backendUrl;
                },
            }),
        });
        supervisor.start();
        // 后端先打样例结果行、再打 health-held；等看到后者，样例结果行已经到过监督进程这边。
        await waitUntil("后端挂住就绪探测", () => lines.includes("health-held"), {timeoutMs: 15_000});
        expect(lines).not.toContain("[dev] open-path /?project=sample");
        await (await fetch(new URL("/release", backendUrl))).text();
        await waitUntil("样例结果行转发出来", () => lines.includes("[dev] open-path /?project=sample"), {timeoutMs: 15_000});
        expect(lines.filter((line) => line.startsWith("[dev] ")).slice(-2)).toEqual(["[dev] backend-ready", "[dev] open-path /?project=sample"]);
        expect(await supervisor.stop()).toBe(0);
    }, 30_000);
});

describe("开发监督进程：后端重启", () => {
    it("改动去抖后有序重启：旧进程经标准输入停止并以 0 退出之后，新进程才在同一端口启动", async () => {
        const clock = manualClock();
        const supervisor = supervisorWith(clock);
        supervisor.start();
        await untilCount("backend-ready", 1);
        supervisor.notifyChange("server/a.ts");
        supervisor.notifyChange("server/b.ts");
        clock.fire();
        await untilCount("backend-ready", 2);
        expect(types()).toEqual(["backend-starting", "backend-ready", "change", "change", "backend-exited", "backend-starting", "backend-ready"]);
        expect(events[4]).toMatchObject({type: "backend-exited", exitCode: 0, expected: true});
        expect(await supervisor.admit()).toBe("open");
        expect(await supervisor.stop()).toBe(0);
    }, 30_000);

    it("重启中的请求等新进程就绪；重启中的新改动不追加重启", async () => {
        const clock = manualClock();
        const supervisor = supervisorWith(clock);
        supervisor.start();
        await untilCount("backend-ready", 1);
        supervisor.notifyChange("server/a.ts");
        clock.fire();
        expect(supervisor.phase).toBe("restarting");
        const gate = supervisor.admit().then((decision) => ({decision, readyCount: count("backend-ready")}));
        supervisor.notifyChange("server/b.ts");
        clock.fire();
        expect(await gate).toEqual({decision: "open", readyCount: 2});
        expect(count("backend-starting")).toBe(2);
        expect(clock.pending).toBeNull();
        expect(await supervisor.stop()).toBe(0);
    }, 30_000);

    it("新进程启动失败：报告后等待改动，不循环重启，门直接给不可用；再次改动后恢复", async () => {
        const clock = manualClock();
        const supervisor = supervisorWith(clock);
        supervisor.start();
        await untilCount("backend-ready", 1);
        plugins = "test.fail-activate";
        supervisor.notifyChange("server/a.ts");
        clock.fire();
        await untilCount("backend-start-failed", 1);
        expect(events.find((event) => event.type === "backend-start-failed")).toMatchObject({exitCode: 1});
        expect(supervisor.phase).toBe("waiting");
        expect(clock.pending).toBeNull();
        expect(count("backend-starting")).toBe(2);
        expect(await supervisor.admit()).toBe("unavailable");

        plugins = "";
        supervisor.notifyChange("server/a.ts");
        clock.fire();
        await untilCount("backend-ready", 2);
        expect(await supervisor.admit()).toBe("open");
        expect(await supervisor.stop()).toBe(0);
    }, 30_000);

    it("后端在运行中自行退出：只报告并等待改动，不自动重启；此时结束会话，结果为 1", async () => {
        plugins = "test.throw-later";
        const supervisor = supervisorWith(manualClock());
        supervisor.start();
        await untilCount("backend-ready", 1);
        const ready = events.find((event) => event.type === "backend-ready");
        await fetch(`${ready?.type === "backend-ready" ? ready.url : ""}api/test.throw-later/throw`);
        await untilCount("backend-exited", 1);
        expect(events.at(-1)).toMatchObject({type: "backend-exited", exitCode: 1, expected: false});
        expect(supervisor.phase).toBe("waiting");
        expect(await supervisor.admit()).toBe("unavailable");
        expect(await supervisor.stop()).toBe(1);
    }, 30_000);

    it("结束会话：后端有序停止，结果为 0；之后的改动不再触发重启，门给出正在关闭", async () => {
        const clock = manualClock();
        const supervisor = supervisorWith(clock);
        supervisor.start();
        await untilCount("backend-ready", 1);
        expect(await supervisor.stop()).toBe(0);
        expect(events.at(-1)).toMatchObject({type: "backend-exited", exitCode: 0, expected: true});
        supervisor.notifyChange("server/a.ts");
        expect(clock.pending).toBeNull();
        expect(await supervisor.admit()).toBe("stopping");
        expect(supervisor.phase).toBe("stopped");
    }, 30_000);
});

/** 页面引导里的上一次运行 id（`--restarted` 带来的 `restartedFrom`），即后端是否知道自己是被说好的重启接上的。 */
async function restartedFrom(url: string): Promise<string | null> {
    const body = await (await fetch(new URL(BROWSER_BOOTSTRAP_PATH, url))).json() as {restartedFrom?: string | null};
    return body.restartedFrom ?? null;
}

describe("开发监督进程：后端说好的重启（退出码 77）", () => {
    it("插件管理请求立即重启：不进等待改动，立即再启动一个带 --restarted 的后端接上同一端口；文件改动的重启不带", async () => {
        const clock = manualClock();
        const supervisor = supervisorWith(clock);
        supervisor.start();
        await untilCount("backend-ready", 1);
        const first = events.find((event) => event.type === "backend-ready");
        const firstUrl = first?.type === "backend-ready" ? first.url : "";
        const firstRun = await runIdOf(firstUrl);
        expect(await restartedFrom(firstUrl)).toBeNull();

        expect((await requestRestart(firstUrl)).ok).toBe(true);
        await untilCount("backend-ready", 2);
        expect(types()).toEqual(["backend-starting", "backend-ready", "backend-exited", "backend-starting", "backend-ready"]);
        expect(events[2]).toMatchObject({type: "backend-exited", exitCode: 77, expected: true});
        expect(reasons).toEqual(["start", "restart"]);
        expect(await supervisor.admit()).toBe("open");
        const second = events.filter((event) => event.type === "backend-ready")[1];
        const secondUrl = second?.type === "backend-ready" ? second.url : "";
        expect(secondUrl).toBe(firstUrl);
        expect(await restartedFrom(secondUrl)).toBe(firstRun);

        supervisor.notifyChange("server/a.ts");
        clock.fire();
        await untilCount("backend-ready", 3);
        expect(reasons).toEqual(["start", "restart", "change"]);
        expect(await restartedFrom(secondUrl)).toBeNull();
        expect(await supervisor.stop()).toBe(0);
    }, 60_000);

    it("重启之后结束会话：有序停止，结果为 0，不再启动", async () => {
        const supervisor = supervisorWith(manualClock());
        supervisor.start();
        await untilCount("backend-ready", 1);
        const first = events.find((event) => event.type === "backend-ready");
        expect((await requestRestart(first?.type === "backend-ready" ? first.url : "")).ok).toBe(true);
        await untilCount("backend-starting", 2);
        // 新后端还在启动时停止请求到了：它照常有序停止，之后不会有第三个。
        expect(await supervisor.stop()).toBe(0);
        expect(count("backend-starting")).toBe(2);
        expect(supervisor.phase).toBe("stopped");
    }, 60_000);
});

async function runIdOf(url: string): Promise<string> {
    const body = await (await fetch(new URL(BROWSER_BOOTSTRAP_PATH, url))).json() as {runId: string};
    return body.runId;
}

/** 手动结算的后端替身：测退出码在各状态下的归类，不用起真进程。 */
function fakeBackend(pid: number) {
    const ready = Promise.withResolvers<string>();
    const exited = Promise.withResolvers<number | null>();
    ready.promise.catch(() => undefined);
    let stops = 0;
    const backend: BackendProcess = {
        pid,
        ready: ready.promise,
        exited: exited.promise,
        requestStop: () => void (stops += 1),
        kill: () => exited.resolve(null),
    };
    return {backend, becomeReady: () => ready.resolve("http://127.0.0.1:1/"), exit: (code: number | null) => exited.resolve(code), stops: () => stops};
}

describe("开发监督进程：退出码 77 在各状态下的归类（替身后端）", () => {
    function withFakes() {
        const fakes: Array<ReturnType<typeof fakeBackend>> = [];
        const launched: LaunchReason[] = [];
        const log: DevEvent[] = [];
        const clock = manualClock();
        const supervisor = createDevSupervisor({
            clock,
            onEvent: (event) => log.push(event),
            launch: (reason) => {
                launched.push(reason);
                const fake = fakeBackend(100 + fakes.length);
                fakes.push(fake);
                return fake.backend;
            },
        });
        return {supervisor, clock, fakes, launched, log};
    }

    it("重启（文件改动）期间旧后端以 77 退出：与 0 相同，新后端不带 --restarted", async () => {
        const {supervisor, clock, fakes, launched} = withFakes();
        supervisor.start();
        fakes[0]?.becomeReady();
        await waitUntil("运行中", () => supervisor.phase === "running", {timeoutMs: 5_000});
        supervisor.notifyChange("a.ts");
        clock.fire();
        expect(supervisor.phase).toBe("restarting");
        fakes[0]?.exit(77);
        await waitUntil("新后端启动", () => fakes.length === 2, {timeoutMs: 5_000});
        expect(launched).toEqual(["start", "change"]);
    });

    it("启动中（就绪前）以 77 退出：算启动失败，等待改动，不重启", async () => {
        const {supervisor, fakes, launched, log} = withFakes();
        supervisor.start();
        fakes[0]?.exit(77);
        await waitUntil("进入等待", () => supervisor.phase === "waiting", {timeoutMs: 5_000});
        expect(log.at(-1)).toMatchObject({type: "backend-start-failed", exitCode: 77});
        expect(launched).toEqual(["start"]);
    });

    it("结束会话时后端以 77 退出（撞在自己的重启上）：结果为 0；重启后的新后端被停止时同样不再启动", async () => {
        const {supervisor, fakes, launched} = withFakes();
        supervisor.start();
        fakes[0]?.becomeReady();
        await waitUntil("运行中", () => supervisor.phase === "running", {timeoutMs: 5_000});
        fakes[0]?.exit(77);
        await waitUntil("以重启为由再启动", () => fakes.length === 2, {timeoutMs: 5_000});
        expect(launched).toEqual(["start", "restart"]);
        const stopped = supervisor.stop();
        expect(fakes[1]?.stops()).toBe(1);
        fakes[1]?.exit(77);
        expect(await stopped).toBe(0);
        expect(fakes.length).toBe(2);
    });

    it("停止中旧后端以 77 退出：不再启动，结果为 0", async () => {
        const {supervisor, fakes, launched} = withFakes();
        supervisor.start();
        fakes[0]?.becomeReady();
        await waitUntil("运行中", () => supervisor.phase === "running", {timeoutMs: 5_000});
        const stopped = supervisor.stop();
        fakes[0]?.exit(77);
        expect(await stopped).toBe(0);
        expect(launched).toEqual(["start"]);
    });
});
