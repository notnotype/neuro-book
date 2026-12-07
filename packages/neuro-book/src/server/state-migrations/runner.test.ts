/**
 * 迁移运行器与账本（docs/specs/runtime/state-migrations.md 输出 2、3、6 与“输入与前置条件”的读取表）：真实临时状态根上
 * 跑测试里定义的迁移，断言账本文件、迁移日志与迁移是否被执行。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {chmod, mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {migrateStateRoot, MigrationError} from "./runner";
import type {MigrateOptions, MigrationOutcome, StateMigration} from "./runner";

const VERSION = "9.9.9";
let tmp = "";
let sequence = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-state-migrations", "runner");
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

const ledgerFile = (root: string) => join(root, "state-migrations.json");
const logFile = (root: string) => join(root, "logs", "state-migrations.log");
const readText = (path: string) => readFile(path, "utf8").catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
});
const readLedgerJson = async (root: string) => JSON.parse((await readText(ledgerFile(root))) ?? "null") as {schema: number; writtenBy: string; migrations: Array<Record<string, unknown>>} | null;
const logEvents = async (root: string) => ((await readText(logFile(root))) ?? "").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);

function run(root: string, migrations: ReadonlyArray<StateMigration>, extra: Partial<MigrateOptions> = {}): Promise<MigrationOutcome> {
    const reported: unknown[] = [];
    return migrateStateRoot({stateRoot: root, version: VERSION, migrations, report: (event, error) => reported.push({event, error}), ...extra});
}

/** 记下被执行过的迁移 id。 */
function recorder() {
    const ran: string[] = [];
    const migration = (id: string, body?: (root: string) => Promise<void>): StateMigration => ({
        id,
        run: async (context) => {
            ran.push(id);
            await body?.(context.stateRoot);
        },
    });
    return {ran, migration};
}

describe("没有账本", () => {
    it("空清单：写出账本，交回令牌；再跑一次账本与日志一个字节都不变（输出 2、3）", async () => {
        const root = await nextRoot();
        const first = await run(root, []);
        expect(first).toMatchObject({ok: true, applied: [], leftData: []});
        if (!first.ok) throw new Error("unreachable");
        expect(first.migrated.stateRoot).toBe(root);
        expect(await readLedgerJson(root)).toEqual({schema: 1, writtenBy: VERSION, migrations: []});
        const ledgerBefore = await readText(ledgerFile(root));
        const logBefore = await readText(logFile(root));
        expect((await run(root, [])).ok).toBe(true);
        expect(await readText(ledgerFile(root))).toBe(ledgerBefore);
        expect(await readText(logFile(root))).toBe(logBefore);
    });

    it("按清单次序执行：每条在第一次改动之前账本里已是 running，做完改成 applied；日志记开始与完成", async () => {
        const root = await nextRoot();
        const seen: Array<{id: string; entries: Array<Record<string, unknown>>}> = [];
        const {ran, migration} = recorder();
        const look = (id: string) => async (stateRoot: string) => {
            seen.push({id, entries: (await readLedgerJson(stateRoot))?.migrations ?? []});
        };
        const outcome = await run(root, [migration("0001-first", look("0001-first")), migration("0002-second", look("0002-second"))], {now: () => new Date("2026-12-05T10:00:00.000Z")});
        expect(outcome).toMatchObject({ok: true, applied: ["0001-first", "0002-second"]});
        expect(ran).toEqual(["0001-first", "0002-second"]);
        expect(seen[0]?.entries).toEqual([{id: "0001-first", state: "running", version: VERSION, at: "2026-12-05T10:00:00.000Z"}]);
        expect(seen[1]?.entries.map(({id, state}) => ({id, state}))).toEqual([{id: "0001-first", state: "applied"}, {id: "0002-second", state: "running"}]);
        expect(await readLedgerJson(root)).toEqual({
            schema: 1,
            writtenBy: VERSION,
            migrations: [
                {id: "0001-first", state: "applied", version: VERSION, at: "2026-12-05T10:00:00.000Z"},
                {id: "0002-second", state: "applied", version: VERSION, at: "2026-12-05T10:00:00.000Z"},
            ],
        });
        expect((await logEvents(root)).map(({event, migration: id}) => `${String(event)} ${String(id)}`)).toEqual(["started 0001-first", "applied 0001-first", "started 0002-second", "applied 0002-second"]);
    });
});

describe("账本里已有记录", () => {
    it("applied 的跳过，running 的重跑；都 applied 之后再跑不执行任何迁移、账本与日志不变", async () => {
        const root = await nextRoot();
        await writeFile(ledgerFile(root), JSON.stringify({schema: 1, writtenBy: "0.20.0", migrations: [{id: "0001-first", state: "applied", version: "0.20.0", at: "x"}, {id: "0002-second", state: "running", version: "0.20.0", at: "y"}]}));
        const {ran, migration} = recorder();
        const list = [migration("0001-first"), migration("0002-second"), migration("0003-third")];
        expect(await run(root, list)).toMatchObject({ok: true, applied: ["0002-second", "0003-third"]});
        expect(ran).toEqual(["0002-second", "0003-third"]);
        expect((await readLedgerJson(root))?.migrations).toEqual([
            {id: "0001-first", state: "applied", version: "0.20.0", at: "x"},
            {id: "0002-second", state: "applied", version: VERSION, at: expect.any(String)},
            {id: "0003-third", state: "applied", version: VERSION, at: expect.any(String)},
        ]);
        const ledgerBefore = await readText(ledgerFile(root));
        const logBefore = await readText(logFile(root));
        ran.length = 0;
        expect(await run(root, list)).toMatchObject({ok: true, applied: []});
        expect(ran).toEqual([]);
        expect(await readText(ledgerFile(root))).toBe(ledgerBefore);
        expect(await readText(logFile(root))).toBe(logBefore);
    });

    it("账本里多出来的字段（顶层与每一项）原样带上", async () => {
        const root = await nextRoot();
        await writeFile(ledgerFile(root), JSON.stringify({schema: 1, writtenBy: "0.20.0", future: {keep: true}, migrations: [{id: "0001-first", state: "running", version: "0.20.0", at: "x", note: "kept"}]}));
        const {migration} = recorder();
        expect((await run(root, [migration("0001-first")])).ok).toBe(true);
        const ledger = await readLedgerJson(root);
        expect(ledger).toMatchObject({schema: 1, writtenBy: VERSION, future: {keep: true}});
        expect(ledger?.migrations).toEqual([{id: "0001-first", state: "applied", version: VERSION, at: expect.any(String), note: "kept"}]);
    });
});

describe("迁移失败", () => {
    it("失败的那条保持 running、之后的不执行，已 applied 的保留；交回失败码与说明，日志记失败（输出 2、4）", async () => {
        const root = await nextRoot();
        const {ran, migration} = recorder();
        const failing: StateMigration = {id: "0002-broken", run: () => Promise.reject(new MigrationError("both-present", "两处都有数据"))};
        const outcome = await run(root, [migration("0001-first"), failing, migration("0003-third")]);
        expect(outcome).toEqual({ok: false, reason: "failed", migration: "0002-broken", code: "both-present", detail: "两处都有数据"});
        expect(ran).toEqual(["0001-first"]);
        expect((await readLedgerJson(root))?.migrations.map(({id, state}) => ({id, state}))).toEqual([{id: "0001-first", state: "applied"}, {id: "0002-broken", state: "running"}]);
        expect(await logEvents(root)).toContainEqual(expect.objectContaining({event: "failed", migration: "0002-broken", code: "both-present"}));
    });

    it("迁移里的读写出错（不是 MigrationError）也算失败，说明带系统错误码", async () => {
        const root = await nextRoot();
        const failing: StateMigration = {id: "0001-reads", run: async (context) => {
            await readFile(join(context.stateRoot, "no-such-file"));
        }};
        const outcome = await run(root, [failing]);
        expect(outcome).toMatchObject({ok: false, reason: "failed", migration: "0001-reads", code: "io-failed", detail: expect.stringContaining("ENOENT")});
    });

    it("清单的 id 不合规则或重复：程序错误，直接抛出、不碰状态根", async () => {
        const root = await nextRoot();
        const {migration} = recorder();
        await expect(run(root, [migration("first")])).rejects.toThrow("id 不合规则");
        await expect(run(root, [migration("0001-a"), migration("0001-a")])).rejects.toThrow("重复");
        expect(await readText(ledgerFile(root))).toBeNull();
    });
});

describe("留下的数据", () => {
    it("note 同步写进日志（先于 applied），随结果交回；迁移照样算完成", async () => {
        const root = await nextRoot();
        let logged: Array<Record<string, unknown>> = [];
        const noting: StateMigration = {id: "0001-notes", run: async (context) => {
            context.note("avatar-dir-renamed", {from: "a", to: "b"});
            logged = await logEvents(context.stateRoot);
        }};
        const outcome = await run(root, [noting]);
        expect(outcome).toMatchObject({ok: true, applied: ["0001-notes"], leftData: [{id: "0001-notes", event: "avatar-dir-renamed", fields: {from: "a", to: "b"}}]});
        expect(logged).toContainEqual(expect.objectContaining({event: "left-data", migration: "0001-notes", note: "avatar-dir-renamed", from: "a", to: "b"}));
        expect((await logEvents(root)).map(({event}) => event)).toEqual(["started", "left-data", "applied"]);
    });
});

describe("日志与账本写不出（Spec 输出 6：留下的数据先于 applied 落盘，写不进去就不算完成）", () => {
    it("logs 是文件：开始就写不出日志，log-write-failed，迁移没有执行、账本里没有这一项", async () => {
        const root = await nextRoot();
        await writeFile(join(root, "logs"), "我是文件");
        const {ran, migration} = recorder();
        const outcome = await run(root, [migration("0001-first")]);
        expect(outcome).toMatchObject({ok: false, reason: "failed", migration: "0001-first", code: "log-write-failed", detail: expect.any(String)});
        expect(ran).toEqual([]);
        expect((await readLedgerJson(root))?.migrations ?? []).toEqual([]);
    });

    it("迁移做完之后日志写不进去（logs 被换成文件）：log-write-failed，账本停在 running，不算 applied", async () => {
        const root = await nextRoot();
        const breaking: StateMigration = {id: "0001-breaks-logs", run: async (context) => {
            await rm(join(context.stateRoot, "logs"), {recursive: true});
            await writeFile(join(context.stateRoot, "logs"), "我是文件");
        }};
        const outcome = await run(root, [breaking]);
        expect(outcome).toMatchObject({ok: false, reason: "failed", migration: "0001-breaks-logs", code: "log-write-failed"});
        expect((await readLedgerJson(root))?.migrations.map(({id, state}) => ({id, state}))).toEqual([{id: "0001-breaks-logs", state: "running"}]);
    });

    it("note 的日志写不进去：迁移算失败，不会把没记下的“留下的数据”当作完成", async () => {
        const root = await nextRoot();
        const noting: StateMigration = {id: "0001-notes", run: async (context) => {
            await rm(join(context.stateRoot, "logs"), {recursive: true});
            await writeFile(join(context.stateRoot, "logs"), "我是文件");
            try {
                context.note("something-left", {path: "a"});
            } finally {
                // 恢复日志目录：之后写 applied 的日志能成功，失败只能来自 note 自己。
                await rm(join(context.stateRoot, "logs"));
                await mkdir(join(context.stateRoot, "logs"));
            }
        }};
        const outcome = await run(root, [noting]);
        expect(outcome).toMatchObject({ok: false, reason: "failed", migration: "0001-notes", code: "log-write-failed"});
        expect((await readLedgerJson(root))?.migrations.map(({state}) => state)).toEqual(["running"]);
    });

    it.skipIf(process.getuid?.() === 0)("状态根不可写（日志目录已在）：写不出 running，ledger-write-failed，迁移没有执行", async () => {
        const root = await nextRoot();
        await mkdir(join(root, "logs"));
        const {ran, migration} = recorder();
        await chmod(root, 0o555);
        try {
            const outcome = await run(root, [migration("0001-first")]);
            expect(outcome).toMatchObject({ok: false, reason: "failed", migration: "0001-first", code: "ledger-write-failed", detail: expect.any(String)});
            expect(ran).toEqual([]);
        } finally {
            await chmod(root, 0o755);
        }
        expect(await readText(ledgerFile(root))).toBeNull();
    });

    it.skipIf(process.getuid?.() === 0)("没有要跑的迁移、第一次写账本失败：migration 为 null，ledger-write-failed", async () => {
        const root = await nextRoot();
        await chmod(root, 0o555);
        try {
            const outcome = await run(root, []);
            expect(outcome).toMatchObject({ok: false, reason: "failed", migration: null, code: "ledger-write-failed"});
        } finally {
            await chmod(root, 0o755);
        }
    });

    it("迁移做完之后写不出 applied（账本被换成目录）：ledger-write-failed，后面的迁移不执行", async () => {
        const root = await nextRoot();
        const {ran, migration} = recorder();
        const replacing = migration("0001-replaces-ledger", async (stateRoot) => {
            await rm(ledgerFile(stateRoot));
            await mkdir(ledgerFile(stateRoot));
        });
        const outcome = await run(root, [replacing, migration("0002-after")]);
        expect(outcome).toMatchObject({ok: false, reason: "failed", migration: "0001-replaces-ledger", code: "ledger-write-failed"});
        expect(ran).toEqual(["0001-replaces-ledger"]);
    });
});

describe("账本读不懂或来自更新的版本（读取表）", () => {
    const unreadable: ReadonlyArray<[string, string]> = [
        ["不是 JSON", "{schema: 1"],
        ["根是数组", "[]"],
        ["根是字符串", '"ledger"'],
        ["schema 缺失", JSON.stringify({writtenBy: "1.0.0", migrations: []})],
        ["schema 是字符串", JSON.stringify({schema: "1", writtenBy: "1.0.0", migrations: []})],
        ["schema 是 0", JSON.stringify({schema: 0, writtenBy: "1.0.0", migrations: []})],
        ["schema 是小数", JSON.stringify({schema: 1.5, writtenBy: "1.0.0", migrations: []})],
        ["migrations 不是数组", JSON.stringify({schema: 1, writtenBy: "1.0.0", migrations: {}})],
        ["项不是对象", JSON.stringify({schema: 1, writtenBy: "1.0.0", migrations: ["0001-first"]})],
        ["项缺 id", JSON.stringify({schema: 1, writtenBy: "1.0.0", migrations: [{state: "applied"}]})],
        ["项的 state 不认识", JSON.stringify({schema: 1, writtenBy: "1.0.0", migrations: [{id: "0001-first", state: "done"}]})],
    ];
    for (const [name, text] of unreadable) {
        it(`${name}：ledger-unreadable，不执行迁移、不改账本，日志记原因`, async () => {
            const root = await nextRoot();
            await writeFile(ledgerFile(root), text);
            const {ran, migration} = recorder();
            expect(await run(root, [migration("0001-first")])).toMatchObject({ok: false, reason: "ledger-unreadable", detail: expect.any(String)});
            expect(ran).toEqual([]);
            expect(await readText(ledgerFile(root))).toBe(text);
            expect(await logEvents(root)).toContainEqual(expect.objectContaining({event: "ledger-unreadable"}));
        });
    }

    it("schema 为 2：newer，带 writtenBy；其余字段不解释（migrations 形状不对也不算读不懂）", async () => {
        const root = await nextRoot();
        const text = JSON.stringify({schema: 2, writtenBy: "1.4.0", migrations: "whatever"});
        await writeFile(ledgerFile(root), text);
        const {ran, migration} = recorder();
        expect(await run(root, [migration("0001-first")])).toEqual({ok: false, reason: "newer", schema: 2, writtenBy: "1.4.0", unknown: []});
        expect(ran).toEqual([]);
        expect(await readText(ledgerFile(root))).toBe(text);
        expect(await logEvents(root)).toContainEqual(expect.objectContaining({event: "newer", schema: 2, writtenBy: "1.4.0"}));
    });

    for (const state of ["applied", "running"] as const) {
        it(`账本里有本版本不认识的迁移（${state}）：newer，带它的 id 与 version；不执行任何迁移、不改账本`, async () => {
            const root = await nextRoot();
            const text = JSON.stringify({schema: 1, writtenBy: "1.4.0", migrations: [{id: "0001-first", state: "applied", version: "1.0.0", at: "x"}, {id: "0002-later", state, version: "1.4.0", at: "y"}]});
            await writeFile(ledgerFile(root), text);
            const {ran, migration} = recorder();
            expect(await run(root, [migration("0001-first")])).toEqual({ok: false, reason: "newer", schema: 1, writtenBy: "1.4.0", unknown: [{id: "0002-later", version: "1.4.0"}]});
            expect(ran).toEqual([]);
            expect(await readText(ledgerFile(root))).toBe(text);
            expect(await logEvents(root)).toContainEqual(expect.objectContaining({event: "newer", unknown: [{id: "0002-later", version: "1.4.0"}]}));
        });
    }
});
