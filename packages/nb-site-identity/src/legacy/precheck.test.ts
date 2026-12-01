/**
 * 预检（`precheck.ts`；`site.legacy-import` 输出 1；w00037 t12 计划第 6 节）：三种问题各一条，干净的快照没有问题。快照经真实的
 * `readLegacySnapshot` 读出来，与命令走同一条路。转换出的行在 `write.test.ts` 里按写进库的样子核对。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {join} from "node:path";

import {createTestDbRoot, type TestDbRoot} from "../testing/db";
import {writeLegacySnapshot, type LegacySnapshotContent} from "../testing/legacy-snapshot";
import {precheckLegacy} from "./precheck";
import {readLegacySnapshot, type LegacySnapshot} from "./snapshot";

const T = Date.UTC(2026, 6, 31, 12, 0, 0, 0);

let root: TestDbRoot;

beforeEach(async () => {
    root = await createTestDbRoot("legacy-precheck");
});

afterEach(async () => {
    await root.cleanup();
});

function snapshotOf(content: LegacySnapshotContent): LegacySnapshot {
    const path = join(root.dir, "snapshot.db");
    writeLegacySnapshot(path, content);
    const read = readLegacySnapshot(path);
    if (read.kind !== "ok") throw new Error("expected the snapshot to be readable");
    return read.snapshot;
}

describe("precheckLegacy", () => {
    it("干净的快照：没有问题，每个用户与注册码都有一行要写", () => {
        const result = precheckLegacy(
            snapshotOf({
                users: [
                    {id: 1, username: "Founder", passwordHash: "scrypt:aa:bb", role: "admin", createdAt: T},
                    {id: 3, username: "carol.x", passwordHash: null, createdAt: T},
                ],
                registrationCodes: [{id: 1, code: "OLD-A", maxUses: null, usedCount: 0, createdById: 1, createdAt: T}],
            }),
        );
        expect(result.issues).toEqual([]);
        expect(result.plan?.users.map((user) => user.row.username)).toEqual(["founder", "carol.x"]);
        expect(result.plan?.registrationCodes.map((code) => code.id)).toEqual([1]);
    });

    it("不合新规则的用户名：带 id 与原样的用户名，不出要写的行", () => {
        const result = precheckLegacy(
            snapshotOf({
                users: [
                    {id: 1, username: "fine_name", passwordHash: null, createdAt: T},
                    {id: 2, username: "bad-name", passwordHash: null, createdAt: T},
                ],
            }),
        );
        expect(result.issues).toEqual([{kind: "username_invalid", id: 2, username: "bad-name"}]);
        expect(result.plan).toBeNull();
    });

    it("转小写后重名：同组的每个人各一条", () => {
        const result = precheckLegacy(
            snapshotOf({
                users: [
                    {id: 1, username: "Bob", passwordHash: null, createdAt: T},
                    {id: 2, username: "alice", passwordHash: null, createdAt: T},
                    {id: 3, username: "bob", passwordHash: null, createdAt: T},
                ],
            }),
        );
        expect(result.issues).toEqual([
            {kind: "username_duplicate", id: 1, username: "Bob"},
            {kind: "username_duplicate", id: 3, username: "bob"},
        ]);
        expect(result.plan).toBeNull();
    });

    it("有邀请码或 GitHub 身份：各报表名与行数", () => {
        const result = precheckLegacy(snapshotOf({users: [{id: 1, username: "founder", passwordHash: null, createdAt: T}], inviteCodes: 2, passportIdentities: 1}));
        expect(result.issues).toEqual([
            {kind: "unsupported_data", field: "InviteCode", rows: 2},
            {kind: "unsupported_data", field: "PassportIdentity", rows: 1},
        ]);
        expect(result.plan).toBeNull();
    });
});
