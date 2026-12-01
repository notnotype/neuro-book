/**
 * 读旧站的快照（`site.legacy-import`；w00037 t12 计划 3.3）。快照是旧站 SQLite 库的一份拷贝，只读打开，只读导入用到的两张表
 * （`User`、`RegistrationCode`），另数两张不导入的表（`InviteCode`、`PassportIdentity`）的行数，交给预检判断。
 *
 * 值按旧站写进去的样子取，不核对存储类型：旧站的结构没有约束角色、状态与时间的写法，旧站的代码只写过 `admin`、`user` 两种角色
 * 与 `2026-07-31T12:34:56.789+00:00` 这样的时间文字（计划第 1 节核实过快照）。写法不对的值在写入时出错、整个事务回滚（计划第 9 节
 * 的已知限制）。
 *
 * 写完以后要核对的条数（`SourceCounts`）直接在旧表上数，不由转换代码算：转换漏掉一行时，写入后的核对能看出来。
 */

import {Database, SQLiteError} from "bun:sqlite";

/** `User` 表里导入用到的列；时间是旧站的文字。 */
export interface LegacyUser {
    readonly id: number;
    readonly username: string;
    readonly displayName: string;
    /** 旧站格式的哈希；null 或空串是没有密码。 */
    readonly passwordHash: string | null;
    readonly avatarUrl: string;
    readonly bio: string;
    readonly websiteUrl: string;
    readonly role: "admin" | "user";
    /** `active` 或 `disabled`。 */
    readonly status: string;
    readonly lastLoginAt: string | null;
    readonly createdAt: string;
    readonly updatedAt: string;
    readonly registrationCodeId: number | null;
}

/** `RegistrationCode` 表里导入用到的列；时间是旧站的文字。 */
export interface LegacyRegistrationCode {
    readonly id: number;
    readonly code: string;
    readonly note: string;
    readonly maxUses: number | null;
    readonly usedCount: number;
    readonly expiresAt: string | null;
    readonly disabledAt: string | null;
    readonly createdById: number;
    readonly createdAt: string;
}

/** 在旧表上直接数的条数；写入之后新表的条数要与它们逐项相等。 */
export interface SourceCounts {
    readonly users: number;
    /** `passwordHash` 不为空、也不是空串的用户。 */
    readonly usersWithPassword: number;
    readonly registrationCodes: number;
    /** 记着用了哪个注册码的用户。 */
    readonly usersWithRegistrationCode: number;
}

export interface LegacySnapshot {
    /** 按 id 升序。 */
    readonly users: readonly LegacyUser[];
    readonly registrationCodes: readonly LegacyRegistrationCode[];
    /** 不导入的两张表的行数：不为 0 是预检问题。 */
    readonly inviteCodes: number;
    readonly passportIdentities: number;
    readonly sourceCounts: SourceCounts;
}

export type SnapshotRead = {readonly kind: "ok"; readonly snapshot: LegacySnapshot} | {readonly kind: "unreadable"};

function count(db: Database, sql: string): number {
    return (db.query(sql).get() as {n: number}).n;
}

/**
 * 读快照。打不开、不是 SQLite、缺表或缺列都是 `SQLiteError`，回 `unreadable`；别的错误照常抛出。读完关库。
 */
export function readLegacySnapshot(path: string): SnapshotRead {
    let db: Database;
    try {
        db = new Database(path, {readonly: true});
    } catch (error) {
        if (error instanceof SQLiteError) return {kind: "unreadable"};
        throw error;
    }
    try {
        const users = db
            .query(
                `SELECT "id", "username", "displayName", "passwordHash", "avatarUrl", "bio", "websiteUrl", "role", "status", "lastLoginAt", "createdAt", "updatedAt", "registrationCodeId"
                 FROM "User" ORDER BY "id"`,
            )
            .all() as LegacyUser[];
        const registrationCodes = db
            .query(`SELECT "id", "code", "note", "maxUses", "usedCount", "expiresAt", "disabledAt", "createdById", "createdAt" FROM "RegistrationCode" ORDER BY "id"`)
            .all() as LegacyRegistrationCode[];
        const snapshot: LegacySnapshot = {
            users,
            registrationCodes,
            inviteCodes: count(db, `SELECT COUNT(*) AS n FROM "InviteCode"`),
            passportIdentities: count(db, `SELECT COUNT(*) AS n FROM "PassportIdentity"`),
            sourceCounts: {
                users: count(db, `SELECT COUNT(*) AS n FROM "User"`),
                usersWithPassword: count(db, `SELECT COUNT(*) AS n FROM "User" WHERE "passwordHash" IS NOT NULL AND "passwordHash" <> ''`),
                registrationCodes: count(db, `SELECT COUNT(*) AS n FROM "RegistrationCode"`),
                usersWithRegistrationCode: count(db, `SELECT COUNT(*) AS n FROM "User" WHERE "registrationCodeId" IS NOT NULL`),
            },
        };
        return {kind: "ok", snapshot};
    } catch (error) {
        if (error instanceof SQLiteError) return {kind: "unreadable"};
        throw error;
    } finally {
        db.close();
    }
}
