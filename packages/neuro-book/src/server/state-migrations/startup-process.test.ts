/**
 * 状态迁移在真实服务端进程里的行为（docs/specs/runtime/state-migrations.md 输出 4、9，验收 4、5、6；server-host.md 验收 22）：
 * 子进程跑产品入口 `main.ts` 或测试入口 `testing/fixture-entry.ts`，测试入口用 `NBOOK_TEST_MIGRATIONS` 放假迁移
 * （`testing/`）。断言退出码、标准错误里的致命诊断、账本、认领是否放下（认领的套接字文件还在不在：正常放下会删掉它，
 * 被强制结束才留下）与 `plugins/` 有没有被写。用例失败时 `afterEach` 结束还活着的子进程。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import type {Subprocess} from "bun";
import {existsSync} from "node:fs";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {instanceAddress} from "@notnotype/nb-host/server";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {queryNeuroBook} from "../instance";
import {HELD_MIGRATION_ID} from "./testing/held-migration";
import {FAILING_MIGRATION_ID} from "./testing/failing-migration";

const MAIN = join(import.meta.dir, "..", "main.ts");
const FIXTURE = join(import.meta.dir, "..", "testing", "fixture-entry.ts");
const HELD = join(import.meta.dir, "testing", "held-migration.ts");
const FAILING = join(import.meta.dir, "testing", "failing-migration.ts");

let tmp = "";
let sequence = 0;
const spawned = new Set<Subprocess>();

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-state-migrations", "startup-process");
});

afterEach(async () => {
    for (const child of spawned) {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        await child.exited;
    }
    spawned.clear();
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

async function nextRoot(): Promise<string> {
    sequence += 1;
    const root = join(tmp, `state-${String(sequence)}`);
    await mkdir(root, {recursive: true});
    return root;
}

interface Server {
    readonly exit: Promise<{readonly code: number | null; readonly signal: string | null}>;
    readonly stdout: () => string;
    readonly stderr: () => string;
    stdin(text: string): void;
    endStdin(): void;
    signal(name: NodeJS.Signals): void;
}

function spawnServer(stateRoot: string, options: {readonly entry?: string; readonly env?: Record<string, string>} = {}): Server {
    const env: Record<string, string | undefined> = {...process.env, NBOOK_STATE_ROOT: stateRoot, NBOOK_PORT: "0", NBOOK_RPC_PORT: "0", NBOOK_TEST_PLUGINS: "", ...options.env};
    for (const name of ["NBOOK_TEST_MIGRATIONS", "NBOOK_TEST_MIGRATION_HOLD"]) if (options.env?.[name] === undefined) delete env[name];
    const child = Bun.spawn(["bun", options.entry ?? FIXTURE, "--stop-stdin"], {env, stdin: "pipe", stdout: "pipe", stderr: "pipe"});
    spawned.add(child);
    let stdout = "";
    let stderr = "";
    void (async () => {
        for await (const chunk of child.stdout.pipeThrough(new TextDecoderStream())) stdout += chunk;
    })();
    void (async () => {
        for await (const chunk of child.stderr.pipeThrough(new TextDecoderStream())) stderr += chunk;
    })();
    return {
        exit: child.exited.then(() => ({code: child.exitCode, signal: child.signalCode})),
        stdout: () => stdout,
        stderr: () => stderr,
        stdin: (text) => {
            child.stdin.write(text);
            child.stdin.flush();
        },
        endStdin: () => void child.stdin.end(),
        signal: (name) => child.kill(name),
    };
}

const ledgerFile = (root: string) => join(root, "state-migrations.json");
const ledgerEntries = async (root: string) => (JSON.parse(await readFile(ledgerFile(root), "utf8")) as {migrations: Array<{id: string; state: string}>}).migrations.map(({id, state}) => ({id, state}));
const fatalLines = (stderr: string) => stderr.split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as Record<string, unknown>).filter((line) => line.level === "fatal");
/** 认领的套接字文件；认领放下时被删掉。 */
const socketFile = (root: string) => instanceAddress(root, "nbook");

const UNKNOWN_LEDGER = JSON.stringify({schema: 1, writtenBy: "99.0.0", migrations: [{id: "9999-from-the-future", state: "applied", version: "99.0.0", at: "2099-01-01T00:00:00.000Z"}]});

describe("全新状态根上的真实启动（验收 2）", () => {
    it("产品入口起一次再停：账本里 0001 是 applied，缺省 bot 建在状态根的 bots/ 下，user/bots 不存在", async () => {
        const root = await nextRoot();
        const server = spawnServer(root, {entry: MAIN});
        await waitUntil("产品入口就绪", () => server.stdout().includes("Listening on"), {timeoutMs: 60_000});
        // bots 插件在监听之后才激活并建缺省 bot，停在它之前会让下面的断言读到半成品。
        await waitUntil("缺省 bot 建在 bots/ 下", () => existsSync(join(root, "bots", "lyra")), {timeoutMs: 30_000});
        server.stdin("stop\n");
        expect(await server.exit).toEqual({code: 0, signal: null});
        expect(await ledgerEntries(root)).toEqual([{id: "0001-bots-out-of-user", state: "applied"}, {id: "0002-plugin-registry-origin", state: "applied"}]);
        expect(existsSync(join(root, "bots", "lyra"))).toBe(true);
        expect(existsSync(join(root, "user", "bots"))).toBe(false);
    }, 90_000);
});

describe("迁移没有放行：不启动", () => {
    for (const entry of [MAIN, FIXTURE]) {
        it(`账本里有不认识的迁移（${entry === MAIN ? "产品入口" : "测试入口"}）：以 79 退出，写 runtime.state-migration.newer，认领已放下，plugins/ 与账本都没动`, async () => {
            const root = await nextRoot();
            await writeFile(ledgerFile(root), UNKNOWN_LEDGER);
            const server = spawnServer(root, {entry});
            expect(await server.exit).toEqual({code: 79, signal: null});
            expect(fatalLines(server.stderr())).toContainEqual(expect.objectContaining({event: "runtime.state-migration.newer", writtenBy: "99.0.0", unknown: [{id: "9999-from-the-future", version: "99.0.0"}]}));
            expect(server.stdout()).not.toContain("Listening on");
            expect(existsSync(await socketFile(root))).toBe(false);
            expect(existsSync(join(root, "plugins"))).toBe(false);
            expect(await readFile(ledgerFile(root), "utf8")).toBe(UNKNOWN_LEDGER);
            expect(await readFile(join(root, "logs", "state-migrations.log"), "utf8")).toContain("99.0.0");
        }, 30_000);
    }

    it("一条迁移失败：以 78 退出，写 runtime.state-migration.failed（带码、账本与日志路径），账本里它是 running，认领已放下、plugins/ 没被写", async () => {
        const root = await nextRoot();
        const server = spawnServer(root, {env: {NBOOK_TEST_MIGRATIONS: FAILING}});
        expect(await server.exit).toEqual({code: 78, signal: null});
        expect(fatalLines(server.stderr())).toContainEqual(expect.objectContaining({event: "runtime.state-migration.failed", migration: FAILING_MIGRATION_ID, code: "test-failure", ledger: ledgerFile(root), log: join(root, "logs", "state-migrations.log")}));
        expect(await ledgerEntries(root)).toEqual([{id: FAILING_MIGRATION_ID, state: "running"}]);
        expect(existsSync(await socketFile(root))).toBe(false);
        expect(existsSync(join(root, "plugins"))).toBe(false);
    }, 30_000);
});

describe("迁移期间的停止与信号（输出 9）", () => {
    /** 起一个卡在假迁移里的服务端：等它进到迁移里，此时认领应答是 starting、账本里这条是 running。 */
    async function heldServer(root: string): Promise<Server> {
        const server = spawnServer(root, {env: {NBOOK_TEST_MIGRATIONS: HELD, NBOOK_TEST_MIGRATION_HOLD: "1"}});
        await waitUntil("服务端进到假迁移里", () => existsSync(join(root, "migration-entered")), {timeoutMs: 20_000});
        expect(await queryNeuroBook(root)).toMatchObject({state: "running", instance: {status: "starting"}});
        expect(await ledgerEntries(root)).toEqual([{id: HELD_MIGRATION_ID, state: "running"}]);
        expect(existsSync(await socketFile(root))).toBe(true);
        return server;
    }
    const release = (root: string) => writeFile(join(root, "migration-release"), "go");

    for (const how of ["stop", "end"] as const) {
        it(`迁移中${how === "stop" ? "标准输入写 stop" : "标准输入结束"}：迁移做完、账本 applied，然后有序停止、以 0 退出`, async () => {
            const root = await nextRoot();
            const server = await heldServer(root);
            if (how === "stop") server.stdin("stop\n");
            else server.endStdin();
            await release(root);
            expect(await server.exit).toEqual({code: 0, signal: null});
            expect(existsSync(join(root, "migration-done"))).toBe(true);
            expect(await ledgerEntries(root)).toEqual([{id: HELD_MIGRATION_ID, state: "applied"}]);
            expect(existsSync(await socketFile(root))).toBe(false);
            // 没有进入就绪后的服务：HTTP 监听在插件激活时才开始，停止在挂上停止通道时就读到了。
            expect(server.stdout()).not.toContain("Listening on");
        }, 60_000);
    }

    // SIGINT、SIGHUP、SIGTERM 在迁移期间都是缺省动作（server-host.md 行 55）；Windows 没有 SIGHUP。
    for (const name of ["SIGINT", "SIGHUP", "SIGTERM"] as const) {
        it.skipIf(name === "SIGHUP" && process.platform === "win32")(`迁移中收到 ${name}：进程立即结束（缺省动作），账本留 running；再起一次迁移收敛、账本 applied，照常就绪`, async () => {
            const root = await nextRoot();
            const server = await heldServer(root);
            server.signal(name);
            expect(await server.exit).toEqual({code: null, signal: name});
            expect(existsSync(join(root, "migration-done"))).toBe(false);
            expect(await ledgerEntries(root)).toEqual([{id: HELD_MIGRATION_ID, state: "running"}]);

            const again = spawnServer(root, {env: {NBOOK_TEST_MIGRATIONS: HELD}});
            await waitUntil("再起的服务端就绪", () => again.stdout().includes("Listening on"), {timeoutMs: 30_000});
            expect(existsSync(join(root, "migration-done"))).toBe(true);
            expect(await ledgerEntries(root)).toEqual([{id: HELD_MIGRATION_ID, state: "applied"}]);
            // 插件准备在迁移之后照常进行（上面“plugins/ 没被写”的断言靠它才有意义）。
            expect(existsSync(join(root, "plugins"))).toBe(true);
            again.stdin("stop\n");
            expect(await again.exit).toEqual({code: 0, signal: null});
        }, 60_000);
    }
});
