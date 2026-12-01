/**
 * 写入（`write.ts`；`site.legacy-import` 去向表、输出 2、3、9；w00037 t12 计划第 6 节）。合成快照经真实的读与预检，写进迁移好的
 * 账号库，再用另一条连接逐表读原始行：账号行的列与库自己写的一致由 `library-rows.test.ts` 的存法契约管，这里核对每一列从旧站的
 * 哪一列来、换成了什么写法。中途失败与条数不等都要让几张表一行不剩，同一个库还能再导一次。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {join} from "node:path";

import {IdentityConnection} from "../db/connection";
import {createTestDbRoot, type TestDbRoot} from "../testing/db";
import {writeLegacySnapshot} from "../testing/legacy-snapshot";
import {recordingLog} from "../testing/library";
import {precheckLegacy, type PrecheckResult} from "./precheck";
import {readLegacySnapshot} from "./snapshot";
import {LegacyCountMismatchError, writeLegacyImport} from "./write";

/** 毫秒不为零，看得出时间换写法时没丢毫秒。 */
const T = Date.UTC(2026, 6, 31, 12, 34, 56, 789);
const NOW = Date.UTC(2026, 11, 1, 9, 0, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

let root: TestDbRoot;
let conn: IdentityConnection;
let prechecked: PrecheckResult;

beforeEach(async () => {
    root = await createTestDbRoot("legacy-write");
    conn = new IdentityConnection(root.open(), {log: recordingLog()});
    const path = join(root.dir, "snapshot.db");
    writeLegacySnapshot(path, {
        users: [
            {
                id: 1,
                username: "Founder",
                displayName: "创始人",
                passwordHash: "scrypt:aa:bb",
                avatarUrl: "https://example.com/f.png",
                bio: "写小说的人",
                websiteUrl: "https://example.com",
                role: "admin",
                lastLoginAt: T + 5000,
                createdAt: T,
                updatedAt: T + 1000,
            },
            {id: 3, username: "Carol_X", passwordHash: "", status: "disabled", createdAt: T + 2000, registrationCodeId: 2},
            {id: 6, username: "dave", passwordHash: null, createdAt: T + 3000, registrationCodeId: 2},
        ],
        registrationCodes: [
            {id: 2, code: "OLD-OPEN", maxUses: null, usedCount: 2, createdById: 1, createdAt: T},
            {id: 4, code: "OLD-LIMITED", note: "给朋友", maxUses: 5, usedCount: 0, expiresAt: T + DAY, disabledAt: T + 100, createdById: 1, createdAt: T + 10},
        ],
    });
    const read = readLegacySnapshot(path);
    if (read.kind !== "ok") throw new Error("expected the snapshot to be readable");
    prechecked = precheckLegacy(read.snapshot);
});

afterEach(async () => {
    await root.cleanup();
});

function rows(sql: string): unknown[] {
    return root.openOther().query(sql).all();
}

function plan() {
    if (prechecked.plan === null) throw new Error("expected the fixture to pass the precheck");
    return prechecked.plan;
}

function tableCounts(): Record<string, number> {
    const db = root.openOther();
    const n = (table: string): number => (db.query(`SELECT COUNT(*) AS n FROM ${table}`).get() as {n: number}).n;
    return {user: n(`"user"`), account: n(`"account"`), profile: n("identity_profile"), codes: n("identity_registration_code")};
}

describe("writeLegacyImport", () => {
    it("逐表的去向：id 原样，时间换成库的写法，空显示名取用户名，空串存空，停用即封禁，没有密码不建登录方式", async () => {
        await conn.write((tx) => writeLegacyImport(tx, plan(), prechecked.counts, NOW));

        expect(rows(`SELECT "id", "name", "email", "emailVerified", "image", "createdAt", "updatedAt", "username", "displayUsername", "role", "banned" FROM "user" ORDER BY "id"`)).toEqual([
            {
                id: 1,
                name: "创始人",
                email: "u1@placeholder.invalid",
                emailVerified: 0,
                image: "https://example.com/f.png",
                createdAt: "2026-07-31T12:34:56.789Z",
                updatedAt: "2026-07-31T12:34:57.789Z",
                username: "founder",
                displayUsername: "Founder",
                role: "admin",
                banned: 0,
            },
            {
                id: 3,
                name: "Carol_X",
                email: "u3@placeholder.invalid",
                emailVerified: 0,
                image: null,
                createdAt: "2026-07-31T12:34:58.789Z",
                updatedAt: "2026-07-31T12:34:58.789Z",
                username: "carol_x",
                displayUsername: "Carol_X",
                role: "user",
                banned: 1,
            },
            {
                id: 6,
                name: "dave",
                email: "u6@placeholder.invalid",
                emailVerified: 0,
                image: null,
                createdAt: "2026-07-31T12:34:59.789Z",
                updatedAt: "2026-07-31T12:34:59.789Z",
                username: "dave",
                displayUsername: "dave",
                role: "user",
                banned: 0,
            },
        ]);
        expect(rows(`SELECT * FROM identity_profile ORDER BY user_id`)).toEqual([
            {user_id: 1, website: "https://example.com", bio: "写小说的人", email_pending: 1, last_login_at: "2026-07-31T12:35:01.789Z", registration_code_id: null, invite_code_id: null, inviter_id: null},
            {user_id: 3, website: null, bio: null, email_pending: 1, last_login_at: null, registration_code_id: 2, invite_code_id: null, inviter_id: null},
            {user_id: 6, website: null, bio: null, email_pending: 1, last_login_at: null, registration_code_id: 2, invite_code_id: null, inviter_id: null},
        ]);
        expect(rows(`SELECT "userId", "accountId", "providerId", "password", "createdAt" FROM "account"`)).toEqual([
            {userId: 1, accountId: "1", providerId: "credential", password: "scrypt:aa:bb", createdAt: "2026-12-01T09:00:00.000Z"},
        ]);
        expect(rows(`SELECT * FROM identity_registration_code ORDER BY id`)).toEqual([
            {id: 2, code: "OLD-OPEN", max_uses: null, used_count: 2, expires_at: null, disabled_at: null, note: null, created_by: 1, created_at: "2026-07-31T12:34:56.789Z"},
            {
                id: 4,
                code: "OLD-LIMITED",
                max_uses: 5,
                used_count: 0,
                expires_at: "2026-08-01T12:34:56.789Z",
                disabled_at: "2026-07-31T12:34:56.889Z",
                note: "给朋友",
                created_by: 1,
                created_at: "2026-07-31T12:34:56.799Z",
            },
        ]);
    });

    it("写完账号行后出错：几张表都没有行，同一个库再导一次成功", async () => {
        // 注册码在账号行之后写；可用次数 0 违反表的 CHECK，让写入在中途真实地失败。
        const good = plan();
        const broken = {...good, registrationCodes: good.registrationCodes.map((code, index) => (index === 0 ? {...code, maxUses: 0} : code))};
        await expect(conn.write((tx) => writeLegacyImport(tx, broken, prechecked.counts, NOW))).rejects.toThrow(/CHECK constraint failed/);
        expect(tableCounts()).toEqual({user: 0, account: 0, profile: 0, codes: 0});

        await conn.write((tx) => writeLegacyImport(tx, plan(), prechecked.counts, NOW));
        expect(tableCounts()).toEqual({user: 3, account: 1, profile: 3, codes: 2});
    });

    it("写完的条数与快照不等：抛 LegacyCountMismatchError，几张表都没有行", async () => {
        const counts = {...prechecked.counts, usersWithRegistrationCode: prechecked.counts.usersWithRegistrationCode + 1};
        await expect(conn.write((tx) => writeLegacyImport(tx, plan(), counts, NOW))).rejects.toBeInstanceOf(LegacyCountMismatchError);
        expect(tableCounts()).toEqual({user: 0, account: 0, profile: 0, codes: 0});
    });
});
