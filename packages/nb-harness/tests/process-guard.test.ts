/**
 * 进程级处理归谁（docs/specs/harness/runtime.md 输出 142、143；src/process-guard.ts）：真实子进程里导入 OMP、给自己发信号，看收尾
 * 有没有跑完、以什么退出。
 */

import {describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

const HOST = join(import.meta.dir, "fixtures", "omp-host.ts");

async function run(...args: string[]): Promise<{code: number | null; stdout: string}> {
    const child = Bun.spawn(["bun", HOST, ...args], {stdout: "pipe", stderr: "pipe"});
    const [code, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()]);
    return {code, stdout};
}

describe("宿主自己管停止", () => {
    // `plain` 靠 OMP 求值时不挂处理（18.15.0 起）；它失败说明 OMP 又开始抢信号，没有接管的宿主会受影响。
    test.each(["guard", "plain"])("%s：未处理的 rejection 交给宿主、进程不退出；SIGTERM 时宿主的有序停止跑完、以宿主给的 0 退出", async (mode) => {
        const {code, stdout} = await run(mode);
        expect(stdout).toContain("host saw rejection: Error: stray");
        expect(stdout).toContain("host stopped cleanly");
        expect(code).toBe(0);
    }, 20_000);

    test("OMP 求值时就挂上处理（18.14 及之前）：接管把它们全摘掉，有序停止照样跑完", async () => {
        const {code, stdout} = await run("guard-eager");
        expect(JSON.parse(/detached (.*)/u.exec(stdout)![1]!)).toEqual({SIGINT: 1, SIGTERM: 1, SIGHUP: 1, uncaughtException: 1, unhandledRejection: 1});
        expect(stdout).toContain("host saw rejection: Error: stray");
        expect(stdout).toContain("host stopped cleanly");
        expect(code).toBe(0);
    }, 20_000);
});

describe("宿主自己的 SQLite 库", () => {
    test("接管之后开的库，OMP 随后开了它的库，关掉时照样把 WAL 合回去、不留 -wal 文件", async () => {
        const directory = await createTestTmpRoot("nb-harness", "sqlite-locks");
        try {
            const {code, stdout} = await run("sqlite", directory);
            expect(stdout).toContain("wal left: false");
            expect(code).toBe(0);
        } finally {
            await rm(directory, {recursive: true, force: true});
        }
    }, 20_000);
});

describe("经 nb-harness 登记收尾", () => {
    test("输出 142：SIGINT 时等 onProcessInterrupt 的回调做完，以 130 退出", async () => {
        const {code, stdout} = await run("interrupt");
        expect(stdout).toContain("cleanup finished");
        expect(code).toBe(130);
    }, 20_000);

    test.each(["SIGINT", "SIGTERM", "SIGHUP"])("输出 143：%s 时等 onProcessTermination 的回调做完，以它给的退出码退出", async (signal) => {
        const {code, stdout} = await run("termination", signal);
        expect(stdout).toContain(`cleanup finished: ${signal}`);
        expect(code).toBe(7);
    }, 20_000);
});
