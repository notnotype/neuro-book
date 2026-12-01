/**
 * 读快照（`snapshot.ts`；w00037 t12 计划第 6 节）：写入后要核对的条数是在旧表上数的，夹具的每一项都不为 0，能看出哪一句数错了。
 * 读不了的快照经命令得 `snapshot_unreadable`，在 `commands/legacy-import.test.ts`。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {join} from "node:path";

import {createTestDbRoot, type TestDbRoot} from "../testing/db";
import {writeLegacySnapshot} from "../testing/legacy-snapshot";
import {readLegacySnapshot} from "./snapshot";

const T = Date.UTC(2026, 6, 31, 12, 0, 0, 0);

let root: TestDbRoot;

beforeEach(async () => {
    root = await createTestDbRoot("legacy-snapshot");
});

afterEach(async () => {
    await root.cleanup();
});

describe("readLegacySnapshot", () => {
    it("条数在旧表上数：没有密码的（null 与空串）不算有密码，没记注册码的不算用了码", () => {
        const path = join(root.dir, "snapshot.db");
        writeLegacySnapshot(path, {
            users: [
                {id: 1, username: "founder", passwordHash: "scrypt:aa:bb", createdAt: T},
                {id: 2, username: "alice", passwordHash: "scrypt:cc:dd", createdAt: T, registrationCodeId: 1},
                {id: 4, username: "carol", passwordHash: "", createdAt: T, registrationCodeId: 1},
                {id: 5, username: "dave", passwordHash: null, createdAt: T},
            ],
            registrationCodes: [
                {id: 1, code: "OLD-A", maxUses: null, usedCount: 2, createdById: 1, createdAt: T},
                {id: 3, code: "OLD-B", maxUses: 1, usedCount: 0, createdById: 1, createdAt: T},
            ],
            inviteCodes: 2,
            passportIdentities: 1,
        });

        const read = readLegacySnapshot(path);
        if (read.kind !== "ok") throw new Error("expected the snapshot to be readable");
        expect(read.snapshot.sourceCounts).toEqual({users: 4, usersWithPassword: 2, registrationCodes: 2, usersWithRegistrationCode: 2});
        expect(read.snapshot.inviteCodes).toBe(2);
        expect(read.snapshot.passportIdentities).toBe(1);
        expect(read.snapshot.users.map((user) => user.id)).toEqual([1, 2, 4, 5]);
        expect(read.snapshot.registrationCodes.map((code) => code.code)).toEqual(["OLD-A", "OLD-B"]);
    });

    it("随机字节的文件与不存在的文件都是 unreadable", async () => {
        const garbage = join(root.dir, "garbage.db");
        await Bun.write(garbage, crypto.getRandomValues(new Uint8Array(4096)));
        expect(readLegacySnapshot(garbage)).toEqual({kind: "unreadable"});
        expect(readLegacySnapshot(join(root.dir, "missing.db"))).toEqual({kind: "unreadable"});
    });
});
