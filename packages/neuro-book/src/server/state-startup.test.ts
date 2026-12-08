/**
 * 启动序列的前三步（认领、状态迁移、插件准备）与 `startServer` 的令牌核对，同进程跑在真实临时状态根上
 * （docs/specs/runtime/state-migrations.md 输出 1、4、5，server-host.md 的“状态迁移”）。迁移是测试里定义的；
 * 认领是否放下用 `queryNeuroBook` 看（同进程里没放下时认领仍在应答）。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {EventEmitter} from "node:events";
import {existsSync} from "node:fs";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {DiagnosticInput} from "@notnotype/nb-runtime/diagnostics";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {PROJECT_LIMIT_DEFAULTS} from "./config";
import type {ServerConfig} from "./config";
import {claimNeuroBook, queryNeuroBook} from "./instance";
import {startServer} from "./start";
import {MigrationError} from "./state-migrations/runner";
import type {StateMigration} from "./state-migrations/runner";
import {claimMigratePrepare} from "./state-startup";
import {freshMigrated} from "./testing/claimed-server";

let tmp = "";
let sequence = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-state-startup", "state-startup");
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

function nextConfig(): ServerConfig {
    sequence += 1;
    const stateRoot = join(tmp, `state-${String(sequence)}`);
    return {host: "127.0.0.1", port: 0, stateRoot, logDirectory: join(stateRoot, "logs"), webRoot: null, stopStdin: false, rpcPort: 0, shiftPorts: false, allowedOrigins: [], restartSupervised: false, restarted: false, projects: PROJECT_LIMIT_DEFAULTS};
}

/** 收集写到标准错误的行（致命诊断与警告）。 */
function lines() {
    const written: Array<Record<string, unknown>> = [];
    return {written, writeLine: (line: string) => void written.push(JSON.parse(line) as Record<string, unknown>)};
}

const failing = (code: string): StateMigration => ({id: "0001-fails", run: () => Promise.reject(new MigrationError(code, "做不完"))});

describe("顺序：认领、迁移、插件准备", () => {
    it("迁移时认领已在（应答 starting）、plugins/ 还没被写；之后插件准备照常，交回认领、令牌与插件集合", async () => {
        const config = nextConfig();
        const during: Array<{status: string | null; plugins: boolean}> = [];
        const looking: StateMigration = {id: "0001-looks", run: async (context) => {
            const found = await queryNeuroBook(context.stateRoot);
            during.push({status: found.state === "running" ? found.instance.status : null, plugins: existsSync(join(context.stateRoot, "plugins"))});
        }};
        const startup = await claimMigratePrepare({config, kind: "fixture", migrations: [looking], writeLine: lines().writeLine});
        if (!startup.ok) throw new Error(JSON.stringify(startup));
        try {
            expect(during).toEqual([{status: "starting", plugins: false}]);
            expect(startup.migrated.stateRoot).toBe(config.stateRoot);
            expect(existsSync(join(config.stateRoot, "plugins"))).toBe(true);
            expect(startup.prepared.startup.plugins).toEqual([]);
            expect(await queryNeuroBook(config.stateRoot)).toMatchObject({state: "running", instance: {status: "starting", pid: process.pid}});
        } finally {
            await startup.claim.release();
        }
    });

    it("迁移的记录先存着，接上诊断存储时交出，排在插件准备的记录之前（输出 5）", async () => {
        const config = nextConfig();
        // 读不懂的插件登记表让插件准备留下一条记录。
        await mkdir(join(config.stateRoot, "plugins"), {recursive: true});
        await writeFile(join(config.stateRoot, "plugins", "plugins.json"), "{not json");
        const noting: StateMigration = {id: "0001-notes", run: (context) => {
            context.note("odd-file", {path: "user/bots"});
            return Promise.resolve();
        }};
        const startup = await claimMigratePrepare({config, kind: "fixture", migrations: [noting], writeLine: lines().writeLine});
        if (!startup.ok) throw new Error(JSON.stringify(startup));
        try {
            const records: DiagnosticInput[] = [];
            startup.prepared.connectDiagnostics((record) => records.push(record));
            expect(records.map(({level, event}) => `${level} ${event}`)).toEqual([
                "info runtime.state-migration.applied",
                "warn runtime.state-migration.left-data",
                "warn plugins.registry.invalid",
            ]);
            expect(records[0]?.data).toEqual({id: "0001-notes"});
            expect(records[1]?.data).toEqual({id: "0001-notes", note: "odd-file", path: "user/bots"});
        } finally {
            await startup.claim.release();
        }
    });
});

describe("没有执行迁移时不留迁移的记录（输出 5）", () => {
    it("账本里该迁移已是 applied（第二次启动）：交出的记录里没有 runtime.state-migration.applied 与 left-data，只剩插件准备的", async () => {
        const config = nextConfig();
        const noting: StateMigration = {id: "0001-notes", run: (context) => {
            context.note("odd-file", {path: "user/bots"});
            return Promise.resolve();
        }};
        const first = await claimMigratePrepare({config, kind: "fixture", migrations: [noting], writeLine: lines().writeLine});
        if (!first.ok) throw new Error(JSON.stringify(first));
        const firstRecords: DiagnosticInput[] = [];
        first.prepared.connectDiagnostics((record) => firstRecords.push(record));
        await first.claim.release();
        // 第一次确实交出了迁移的两条记录，下面“没有”才不是空过。
        expect(firstRecords.map(({event}) => event)).toEqual(["runtime.state-migration.applied", "runtime.state-migration.left-data"]);

        // 让插件准备留下一条记录，证明交出的记录没有被整体清空。
        await writeFile(join(config.stateRoot, "plugins", "plugins.json"), "{not json");
        const second = await claimMigratePrepare({config, kind: "fixture", migrations: [noting], writeLine: lines().writeLine});
        if (!second.ok) throw new Error(JSON.stringify(second));
        try {
            const records: DiagnosticInput[] = [];
            second.prepared.connectDiagnostics((record) => records.push(record));
            expect(records.map(({level, event}) => `${level} ${event}`)).toEqual(["warn plugins.registry.invalid"]);
        } finally {
            await second.claim.release();
        }
    });
});

describe("迁移没有放行", () => {
    it("一条迁移失败：交回 78 与 state-migration 的失败摘要，写致命诊断，认领已放下，plugins/ 没被写", async () => {
        const config = nextConfig();
        const {written, writeLine} = lines();
        const startup = await claimMigratePrepare({config, kind: "fixture", migrations: [failing("both-present")], writeLine});
        expect(startup).toMatchObject({ok: false, exitCode: 78, failure: {causes: [{source: "state-migration", reason: "both-present"}]}});
        expect(written).toContainEqual(expect.objectContaining({level: "fatal", event: "runtime.state-migration.failed", migration: "0001-fails", code: "both-present"}));
        expect((await queryNeuroBook(config.stateRoot)).state).toBe("none");
        expect(existsSync(join(config.stateRoot, "plugins"))).toBe(false);
    });

    it("账本读不懂：78、ledger-unreadable；账本里有不认识的迁移：79、newer。两种都放下了调用方给的认领", async () => {
        for (const [ledger, exitCode, reason, event] of [["[]", 78, "ledger-unreadable", "runtime.state-migration.ledger-unreadable"], [JSON.stringify({schema: 1, writtenBy: "2.0.0", migrations: [{id: "0009-later", state: "running", version: "2.0.0"}]}), 79, "newer", "runtime.state-migration.newer"]] as const) {
            const config = nextConfig();
            await mkdir(config.stateRoot, {recursive: true});
            await writeFile(join(config.stateRoot, "state-migrations.json"), ledger);
            const claimed = await claimNeuroBook({stateRoot: config.stateRoot, kind: "product", report: () => undefined});
            if (!claimed.ok) throw new Error(claimed.reason);
            const {written, writeLine} = lines();
            const startup = await claimMigratePrepare({config, kind: "product", claim: claimed.claim, migrations: [], writeLine});
            expect(startup).toMatchObject({ok: false, exitCode, failure: {causes: [{source: "state-migration", reason}]}});
            expect(written).toContainEqual(expect.objectContaining({level: "fatal", event}));
            expect((await queryNeuroBook(config.stateRoot)).state).toBe("none");
        }
    });

    it("第一次写不出迁移账本（没有要跑的迁移，写账本的锁被占着）：78、ledger-write-failed，说明写“写不出迁移账本”，认领已放下", async () => {
        const config = nextConfig();
        await mkdir(join(config.stateRoot, ".state-migrations.json.lock"), {recursive: true});
        const {written, writeLine} = lines();
        const startup = await claimMigratePrepare({config, kind: "fixture", migrations: [], writeLine});
        expect(startup).toMatchObject({ok: false, exitCode: 78, failure: {message: expect.stringContaining("写不出迁移账本"), causes: [{source: "state-migration", reason: "ledger-write-failed"}]}});
        expect(written).toContainEqual(expect.objectContaining({level: "fatal", event: "runtime.state-migration.failed", migration: null, code: "ledger-write-failed", message: expect.stringContaining("写不出迁移账本")}));
        expect((await queryNeuroBook(config.stateRoot)).state).toBe("none");
        expect(existsSync(join(config.stateRoot, "plugins"))).toBe(false);
    });

    it("运行器自己抛出（清单写错）：放下认领再把错误抛给调用方", async () => {
        const config = nextConfig();
        const bad: StateMigration = {id: "not-numbered", run: () => Promise.resolve()};
        await expect(claimMigratePrepare({config, kind: "fixture", migrations: [bad], writeLine: lines().writeLine})).rejects.toThrow("id 不合规则");
        expect((await queryNeuroBook(config.stateRoot)).state).toBe("none");
    });

    it("认领不到：交回 1，写 runtime.state-root.busy，不跑迁移", async () => {
        const config = nextConfig();
        const other = await claimNeuroBook({stateRoot: config.stateRoot, kind: "product", report: () => undefined});
        if (!other.ok) throw new Error(other.reason);
        try {
            let ran = false;
            const {written, writeLine} = lines();
            const startup = await claimMigratePrepare({config, kind: "fixture", migrations: [{id: "0001-runs", run: () => Promise.resolve(void (ran = true))}], writeLine});
            expect(startup).toEqual({ok: false, exitCode: 1});
            expect(written).toContainEqual(expect.objectContaining({level: "fatal", event: "runtime.state-root.busy"}));
            expect(ran).toBe(false);
            expect(existsSync(join(config.stateRoot, "state-migrations.json"))).toBe(false);
        } finally {
            await other.claim.release();
        }
    });
});

describe("startServer 的令牌核对", () => {
    it("令牌属于别的状态根：抛错，并放下交给它的认领", async () => {
        const config = nextConfig();
        const claimed = await claimNeuroBook({stateRoot: config.stateRoot, kind: "fixture", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        expect(() => startServer({config, claim: claimed.claim, migrated: freshMigrated(join(tmp, "elsewhere")), process: new EventEmitter(), writeFatal: () => undefined})).toThrow("状态迁移的令牌");
        await waitUntil("认领被放下", async () => (await queryNeuroBook(config.stateRoot)).state === "none");
    });
});
