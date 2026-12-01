/**
 * 导入命令（`legacy-import.ts`；`site.legacy-import` 输出 9 与失败表；w00037 t12 计划第 6 节）：日志里没有密码哈希与注册码；读不了
 * 的快照得 `snapshot_unreadable`。两个命令经真实进程的行为（预检失败、目标不空、导入后登录）在合同测试 `legacy-import.test.ts`。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {join} from "node:path";

import {IdentityConnection} from "../db/connection";
import {createTestDbRoot, type TestDbRoot} from "../testing/db";
import {writeLegacySnapshot} from "../testing/legacy-snapshot";
import {recordingLog} from "../testing/library";
import {runLegacyCommand, type LegacyCommandOptions} from "./legacy-import";

const T = Date.UTC(2026, 6, 31, 12, 0, 0, 0);
const HASHES = ["scrypt:0123456789abcdef0123456789abcdef:" + "ab".repeat(64), "scrypt:fedcba9876543210fedcba9876543210:" + "cd".repeat(64)];
const CODES = ["OLD-SECRET-CODE-1", "OLD-SECRET-CODE-2"];

let root: TestDbRoot;

beforeEach(async () => {
    root = await createTestDbRoot("legacy-command");
});

afterEach(async () => {
    await root.cleanup();
});

function options(mode: LegacyCommandOptions["mode"], snapshotPath: string, log = recordingLog()): LegacyCommandOptions {
    return {mode, conn: new IdentityConnection(root.open(), {log: recordingLog()}), log, clock: {now: () => T}, snapshotPath, signal: new AbortController().signal};
}

describe("runLegacyCommand", () => {
    it("导入成功：日志是条数与完成两行，搜不到夹具的密码哈希与注册码", async () => {
        const path = join(root.dir, "snapshot.db");
        writeLegacySnapshot(path, {
            users: [
                {id: 1, username: "founder", passwordHash: HASHES[0]!, role: "admin", createdAt: T},
                {id: 2, username: "alice", passwordHash: HASHES[1]!, createdAt: T, registrationCodeId: 1},
            ],
            registrationCodes: [
                {id: 1, code: CODES[0]!, maxUses: null, usedCount: 1, createdById: 1, createdAt: T},
                {id: 2, code: CODES[1]!, maxUses: 3, usedCount: 0, createdById: 1, createdAt: T},
            ],
        });
        const log = recordingLog();
        expect(await runLegacyCommand(options("import", path, log))).toBeUndefined();

        expect(log.lines.map((line) => line.event)).toEqual(["legacy_import.counts", "legacy_import.done"]);
        const text = JSON.stringify(log.lines);
        for (const secret of [...HASHES, ...CODES]) expect(text).not.toContain(secret);
    });

    it("随机字节的快照：两个命令都得 snapshot_unreadable", async () => {
        const path = join(root.dir, "garbage.db");
        await Bun.write(path, crypto.getRandomValues(new Uint8Array(4096)));
        expect((await runLegacyCommand(options("precheck", path)))?.code).toBe("snapshot_unreadable");
        expect((await runLegacyCommand(options("import", path)))?.code).toBe("snapshot_unreadable");
    });
});
