/**
 * 开发会话的真实子进程验收（runtime.server-host 场景 7、8）：Vite 页面服务、代理、前置门、文件监视与信号处理
 * 一起运行；后端是宿主测试入口，可加载测试插件。每个用例要起 Vite 与真实后端，超出快速层 200 ms 的预算：
 * 要验证的是进程之间的停止顺序与退出码，只有真实进程能给出。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";

import {upgradeStatus} from "@notnotype/nb-host/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

const PACKAGE_ROOT = resolve(import.meta.dir, "../../..");
const FIXTURE = join(PACKAGE_ROOT, "src/server/dev/testing/fixture-dev.ts");

let tmp = "";
let sequence = 0;
/** 本用例起的会话；用例中途失败时走不到发停止信号的那一步，由 afterEach 收口。 */
const running = new Set<{readonly exited: () => boolean; kill(): void; readonly exit: Promise<number | null>}>();

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-dev", "dev-run");
});

afterEach(async () => {
    // 监督进程没有停止通道（不读标准输入）：不结束它就一直活着。直接结束它，它的后端读到标准输入结束会自己有序停止。
    for (const session of running) {
        if (!session.exited()) session.kill();
        await session.exit;
    }
    running.clear();
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

interface DevSession {
    readonly watchRoot: string;
    readonly exit: Promise<number | null>;
    /** 监督进程输出中以 `[dev]` 开头的行，按出现顺序。 */
    devLines(): string[];
    waitFor(pattern: RegExp): Promise<RegExpExecArray>;
    signal(name: NodeJS.Signals): void;
}

async function startDev(env: Record<string, string> = {}): Promise<DevSession> {
    sequence += 1;
    const base = join(tmp, `session-${String(sequence)}`);
    const watchRoot = join(base, "watch");
    await mkdir(watchRoot, {recursive: true});
    const child = Bun.spawn([process.execPath, FIXTURE], {
        cwd: PACKAGE_ROOT,
        env: {...process.env, NBOOK_DEV_PORT: "0", NBOOK_DEV_BACKEND_PORT: "0", NBOOK_DEV_RPC_PORT: "0", NBOOK_STATE_ROOT: join(base, "state"), NBOOK_TEST_WATCH_ROOT: watchRoot, NBOOK_TEST_PLUGINS: "", ...env},
        stdout: "pipe",
        stderr: "pipe",
    });
    running.add({exited: () => child.exitCode !== null || child.signalCode !== null, kill: () => child.kill("SIGKILL"), exit: child.exited.then(() => child.exitCode)});
    let output = "";
    for (const stream of [child.stdout, child.stderr]) {
        void (async () => {
            for await (const chunk of stream.pipeThrough(new TextDecoderStream())) output += chunk;
        })();
    }
    return {
        watchRoot,
        exit: child.exited.then(() => child.exitCode),
        devLines: () => output.split("\n").filter((line) => line.startsWith("[dev]")),
        waitFor: (pattern) => waitUntil(`监督进程输出 ${String(pattern)}`, () => pattern.exec(output), {timeoutMs: 15_000}),
        signal: (name) => child.kill(name),
    };
}

/** `[dev]` 行里各事件第一次出现的位置，用于断言先后。 */
function order(lines: string[], ...events: string[]): number[] {
    return events.map((event) => lines.findIndex((line) => line.startsWith(`[dev] ${event}`)));
}

describe("开发会话（真实子进程）", () => {
    it("页面经 Vite 提供、API 经代理、页面直连后端 RPC 端口；改后端文件有序重启；SIGTERM 时先停后端再关页面，以 0 退出", async () => {
        const dev = await startDev();
        const page = (await dev.waitFor(/page-ready (\S+)/u))[1] as string;
        await dev.waitFor(/backend-ready/u);
        expect(await (await fetch(page)).text()).toContain("/@vite/client");
        expect((await fetch(`${page}api/runtime/health`)).status).toBe(200);
        // 页面经引导接口得知 RPC 端口；后端放行页面服务的来源（三个回环别名），其它来源 403。
        const rpcPort = async (): Promise<number> => ((await (await fetch(`${page}api/runtime/browser-bootstrap`)).json()) as {rpc: {port: number}}).rpc.port;
        const pagePort = new URL(page).port;
        const firstRpc = await rpcPort();
        for (const origin of [`http://127.0.0.1:${pagePort}`, `http://localhost:${pagePort}`, `http://[::1]:${pagePort}`]) {
            expect(await upgradeStatus(firstRpc, {origin}), origin).toBe(101);
        }
        expect(await upgradeStatus(firstRpc, {origin: "http://evil.example"})).toBe(403);

        await writeFile(join(dev.watchRoot, "plugin.ts"), "export {};\n");
        await dev.waitFor(/backend-ready[\s\S]*backend-ready/u);
        expect((await fetch(`${page}api/runtime/health`)).status).toBe(200);
        expect(await upgradeStatus(await rpcPort(), {origin: page.replace(/\/$/u, "")})).toBe(101);

        dev.signal("SIGTERM");
        expect(await dev.exit).toBe(0);
        const lines = dev.devLines();
        const [stopping, exited, stopped, closed] = order(lines.slice(lines.findIndex((line) => line.startsWith("[dev] stopping"))), "stopping", "backend-exited", "backend-stopped", "page-closed");
        expect([stopping, exited, stopped, closed]).toEqual([0, 1, 2, 3]);
        expect(lines.filter((line) => line.startsWith("[dev] backend-exited")).every((line) => line.includes("exit=0"))).toBe(true);
    }, 30_000);

    it("终端 Ctrl+C（监督进程与后端同时收到 SIGINT）：两个停止请求汇合，仍有序结束，以 0 退出", async () => {
        const dev = await startDev();
        const backendPid = Number((await dev.waitFor(/backend-ready pid=(\d+)/u))[1]);
        process.kill(backendPid, "SIGINT");
        dev.signal("SIGINT");
        expect(await dev.exit).toBe(0);
        expect(dev.devLines().some((line) => line.startsWith(`[dev] backend-exited pid=${String(backendPid)} exit=0`))).toBe(true);
    }, 30_000);

    it("第二个停止信号不等排空：在途请求拖住排空时直接结束后端，以 1 退出", async () => {
        const dev = await startDev({NBOOK_TEST_PLUGINS: "test.slow"});
        const page = (await dev.waitFor(/page-ready (\S+)/u))[1] as string;
        await dev.waitFor(/backend-ready/u);
        const held = await fetch(`${page}api/test.slow/hold`);
        expect(held.status).toBe(200);
        const heldBody = held.text().catch(() => "cut");
        dev.signal("SIGTERM");
        await dev.waitFor(/\[dev\] stopping/u);
        dev.signal("SIGTERM");
        expect(await dev.exit).toBe(1);
        expect(dev.devLines().some((line) => line.startsWith("[dev] force"))).toBe(true);
        expect(await heldBody).toBe("cut");
    }, 30_000);

    it("NBDEV_SAMPLE=1：每一代后端的样例结果行都排在它的 backend-ready 之后（nbdev 按最后一行 backend-ready 划代）", async () => {
        const sampleRoot = join(tmp, `sample-${String(sequence + 1)}`);
        await mkdir(sampleRoot, {recursive: true});
        const dev = await startDev({NBDEV_SAMPLE: "1", NBOOK_TEST_SAMPLE_ROOT: sampleRoot});
        await dev.waitFor(/open-path/u);
        await writeFile(join(dev.watchRoot, "plugin.ts"), "export {};\n");
        await dev.waitFor(/open-path[\s\S]*open-path/u);
        const events = dev.devLines().filter((line) => /^\[dev\] (?:backend-ready|open-path|sample-failed)\b/u.test(line)).map((line) => line.split(" ")[1]);
        expect(events).toEqual(["backend-ready", "open-path", "backend-ready", "open-path"]);
        expect(dev.devLines().filter((line) => line.startsWith("[dev] open-path")).every((line) => line === "[dev] open-path /?project=xingxia")).toBe(true);
        dev.signal("SIGTERM");
        expect(await dev.exit).toBe(0);
    }, 30_000);

    it("NBOOK_DEV_WEB_ONLY=1 纯前端轻模式：仅起 Vite 页面服务，打印 web-only 就绪行，不启后端且 SIGTERM 有序退出", async () => {
        const dev = await startDev({NBOOK_DEV_WEB_ONLY: "1"});
        const match = await dev.waitFor(/page-ready (\S+) web-only/u);
        const page = match[1] as string;
        expect(await (await fetch(page)).text()).toContain("/@vite/client");
        const apiRes = await fetch(`${page}api/runtime/health`);
        expect(apiRes.status).toBe(503);
        expect(dev.devLines().some((line) => line.startsWith("[dev] backend-starting"))).toBe(false);

        dev.signal("SIGTERM");
        expect(await dev.exit).toBe(0);
        expect(dev.devLines().some((line) => line.startsWith("[dev] page-closed"))).toBe(true);
    }, 30_000);

    it("页面端口被占用：以 1 退出，不启动后端", async () => {
        const occupant = Bun.serve({hostname: "127.0.0.1", port: 0, fetch: () => new Response()});
        try {
            const dev = await startDev({NBOOK_DEV_PORT: String(occupant.port)});
            expect(await dev.exit).toBe(1);
            expect(dev.devLines().some((line) => line.startsWith("[dev] page-failed"))).toBe(true);
            expect(dev.devLines().some((line) => line.startsWith("[dev] backend-starting"))).toBe(false);
        } finally {
            await occupant.stop(true);
        }
    }, 30_000);
});
