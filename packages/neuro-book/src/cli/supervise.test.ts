/**
 * `nbook start` 父进程的监管规则（docs/specs/runtime/cli.md 输出 14）：用可控的子进程替身核对“记下要停之后不再拉起”“从不以
 * 77 结束”这类要掐准先后才能触发的规则，包括真实进程里很难掐准的重启空档。真实进程的信号、标准输入与端口交接见
 * `cli.test.ts`（场景 10）。
 */

import {describe, expect, it} from "bun:test";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createOutput} from "./output";
import {supervise} from "./supervise";
import type {ChildHandle, ReadyReport, SuperviseEnvironment, SuperviseOptions} from "./supervise";

const OPTIONS: SuperviseOptions = {stateRoot: "/state", json: true, port: 0, rpcPort: undefined, open: false, safeMode: true};

interface FakeChild extends ChildHandle {
    /** 子进程退出。`ready` 先于退出交来，与真实子进程一致。 */
    exit(code: number | null, ready?: ReadyReport, signal?: NodeJS.Signals): void;
    readonly stops: () => number;
}

function fakeChild(): FakeChild {
    const exited = Promise.withResolvers<number | null>();
    let ready: ReadyReport | null = null;
    let stops = 0;
    let signalCode: NodeJS.Signals | null = null;
    return {
        pid: 1,
        ready: () => ready,
        exited: exited.promise,
        get signalCode() {
            return signalCode;
        },
        requestStop: () => void (stops += 1),
        exit: (code, report, signal) => {
            if (report !== undefined) ready = report;
            signalCode = signal ?? null;
            exited.resolve(code);
        },
        stops: () => stops,
    };
}

const REPORT: ReadyReport = {url: "http://127.0.0.1:4217/", rpcUrl: "ws://127.0.0.1:4218/rpc", pid: 10};

function harness() {
    const spawned: Array<{readonly args: readonly string[]; readonly child: FakeChild}> = [];
    const hints: string[] = [];
    const log: string[] = [];
    let signal: () => void = () => undefined;
    let stdinEnd: () => void = () => undefined;
    const environment: SuperviseEnvironment = {
        spawn: (args) => {
            const child = fakeChild();
            spawned.push({args, child});
            log.push("spawn");
            return child;
        },
        onSignals: (handler) => {
            signal = handler;
            log.push("signals-installed");
            return () => void log.push("signals-removed");
        },
        onStdinEnd: (handler) => {
            stdinEnd = handler;
            log.push("stdin-installed");
            return () => void log.push("stdin-removed");
        },
    };
    const output = createOutput(true, {out: () => undefined, err: (text) => void hints.push(text)});
    return {
        spawned,
        hints,
        log,
        environment,
        output,
        deliverSignal: () => signal(),
        deliverStdinEnd: () => stdinEnd(),
        run: (options: SuperviseOptions = OPTIONS) => supervise(options, output, environment),
    };
}

function spawnedCount(world: ReturnType<typeof harness>, count: number): Promise<boolean> {
    return waitUntil(`拉起了第 ${String(count)} 个子进程`, () => (world.spawned.length === count ? true : undefined));
}

describe("父进程的监管规则", () => {
    it("退出码 77 才再拉起：用报来的实际端口、同样的安全模式与 --restarted；--json 只给第一轮；最后以子进程的退出码结束", async () => {
        const world = harness();
        const finished = world.run();
        world.spawned[0]!.child.exit(77, REPORT);
        await spawnedCount(world, 2);
        world.spawned[1]!.child.exit(77, {...REPORT, url: "http://127.0.0.1:4317/", rpcUrl: "ws://127.0.0.1:4318/rpc"});
        await spawnedCount(world, 3);
        world.spawned[2]!.child.exit(3, REPORT);
        expect(await finished).toBe(3);
        expect(world.spawned.map((entry) => entry.args)).toEqual([
            ["--state-root", "/state", "--json", "start", "--serve-child", "--port", "0", "--no-open", "--safe-mode"],
            ["--state-root", "/state", "start", "--serve-child", "--port", "4217", "--rpc-port", "4218", "--no-open", "--safe-mode", "--restarted"],
            ["--state-root", "/state", "start", "--serve-child", "--port", "4317", "--rpc-port", "4318", "--no-open", "--safe-mode", "--restarted"],
        ]);
    });

    it("信号处理器在第一个子进程拉起之后才装、只装一次；信号经子进程的标准输入转发给当前那一个；结束时撤掉", async () => {
        const world = harness();
        const finished = world.run();
        expect(world.log).toEqual(["spawn", "signals-installed"]);
        world.spawned[0]!.child.exit(77, REPORT);
        await spawnedCount(world, 2);
        expect(world.log).toEqual(["spawn", "signals-installed", "spawn"]);
        world.deliverSignal();
        expect(world.spawned.map((entry) => entry.child.stops())).toEqual([0, 1]);
        world.spawned[1]!.child.exit(0);
        expect(await finished).toBe(0);
        expect(world.log.at(-1)).toBe("signals-removed");
    });

    it("记下要停之后子进程以 77 结束：不再拉起，以 0 结束（重启排空中又要停）", async () => {
        const world = harness();
        const finished = world.run();
        world.spawned[0]!.child.exit(77, REPORT);
        await spawnedCount(world, 2);
        world.deliverSignal();
        world.spawned[1]!.child.exit(77, REPORT);
        expect(await finished).toBe(0);
        expect(world.spawned).toHaveLength(2);
    });

    it("重启空档（上一个已退出、下一个还没拉起）收到信号：不再拉起，以 0 结束", async () => {
        const world = harness();
        const finished = world.run();
        // 退出与信号落在同一个同步段里：父进程的续体还没跑到“拉起下一个”。
        world.spawned[0]!.child.exit(77, REPORT);
        world.deliverSignal();
        expect(await finished).toBe(0);
        expect(world.spawned).toHaveLength(1);
    });

    it("从不以 77 结束：没人要停时 77 却没有报告过就绪（不该出现）按 1；要停之后的 77 按 0", async () => {
        const stray = harness();
        const strayFinished = stray.run();
        stray.spawned[0]!.child.exit(77);
        expect(await strayFinished).toBe(1);

        const stopped = harness();
        const stoppedFinished = stopped.run();
        stopped.deliverSignal();
        stopped.spawned[0]!.child.exit(77, REPORT);
        expect(await stoppedFinished).toBe(0);
    });

    it("子进程被停止信号以外的信号结束：以 1 结束；子进程的其它退出码原样透传", async () => {
        const killed = harness();
        const killedFinished = killed.run();
        killed.spawned[0]!.child.exit(null, undefined, "SIGKILL");
        expect(await killedFinished).toBe(1);
        expect(killed.hints.join("")).toContain("被信号结束");

        for (const code of [0, 1, 78, 79]) {
            const world = harness();
            const finished = world.run();
            world.spawned[0]!.child.exit(code);
            expect(await finished).toBe(code);
        }
    });

    it("子进程被停止信号结束（终端 Ctrl-C 先于服务端装好处理器）：父进程先收到自己的信号、还是先看到子进程退出，都以 0 结束，不报意外；要停之后被别的信号结束仍是 1", async () => {
        for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
            for (const parentFirst of [true, false]) {
                const world = harness();
                const finished = world.run();
                if (parentFirst) world.deliverSignal();
                world.spawned[0]!.child.exit(null, undefined, signal);
                expect(await finished).toBe(0);
                expect(world.hints).toEqual([]);
            }
        }
        const killed = harness();
        const killedFinished = killed.run();
        killed.deliverSignal();
        killed.spawned[0]!.child.exit(null, undefined, "SIGKILL");
        expect(await killedFinished).toBe(1);
    });

    it("重新拉起失败（那一轮没有就绪就退出）：写原因与日志目录、以 1 结束，不重试", async () => {
        const world = harness();
        const finished = world.run();
        world.spawned[0]!.child.exit(77, REPORT);
        await spawnedCount(world, 2);
        world.spawned[1]!.child.exit(1);
        expect(await finished).toBe(1);
        expect(world.spawned).toHaveLength(2);
        expect(world.hints.join("")).toContain("NeuroBook 重启没有成功");
        expect(world.hints.join("")).toContain("/state/logs");
    });

    it("没能拉起子进程：写原因、以 1 结束", async () => {
        const world = harness();
        const output = createOutput(true, {out: () => undefined, err: (text) => void world.hints.push(text)});
        const code = await supervise(OPTIONS, output, {spawn: () => {
            throw new Error("ENOENT");
        }, onSignals: () => () => undefined});
        expect(code).toBe(1);
        expect(world.hints.join("")).toContain("没能拉起服务端子进程：ENOENT");
    });

    it("--watch-stdin：只在开启时监听父进程标准输入关闭；输入关闭后向当前子进程请求停止、不再因 77 重拉，结束时撤掉监听", async () => {
        const defaultWorld = harness();
        const defaultFinished = defaultWorld.run();
        expect(defaultWorld.log).toEqual(["spawn", "signals-installed"]);
        defaultWorld.spawned[0]!.child.exit(0);
        expect(await defaultFinished).toBe(0);

        const watched = harness();
        const watchedFinished = watched.run({...OPTIONS, watchStdin: true});
        expect(watched.log).toEqual(["spawn", "signals-installed", "stdin-installed"]);
        watched.deliverStdinEnd();
        expect(watched.spawned[0]!.child.stops()).toBe(1);
        // 即使子进程恰在重启排空中以 77 退出，父进程也不再重新拉起，并以 0 退出。
        watched.spawned[0]!.child.exit(77, REPORT);
        expect(await watchedFinished).toBe(0);
        expect(watched.spawned).toHaveLength(1);
        expect(watched.log.slice(-2)).toEqual(["signals-removed", "stdin-removed"]);
    });
});
