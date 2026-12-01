/**
 * 模块用自己的 SQL 写库的表（`user`、`account`、`session`）时的存法。库 1.7.27 经 Kysely 的 SQLite 方言写这几张表：时间是
 * `Date.toISOString()` 的文本（到毫秒、UTC、带 `Z`），布尔是 0 与 1，id 由表的 AUTOINCREMENT 发号。模块写的行要与库自己写的
 * 逐列一样，库读回来才不会出错：`library-rows.test.ts` 的存法契约用例（包说明 `AGENTS.md` 升级清单“存法”一行）把同一份账号
 * 分别经库与经这里写入，逐列比原始行，再经库读回。
 *
 * 这里的函数都在调用方的写事务里执行（`IdentityConnection.write` 的回调），参数 `tx` 就是那个回调拿到的句柄。
 */

import type {IdentityTx} from "./connection";

/** 库存时间的写法。 */
export function libDate(ms: number): string {
    return new Date(ms).toISOString();
}

/** 库的时间列读成毫秒；不是库的写法时抛错（数据被别的写法改过，是程序错误）。 */
export function libDateMs(text: string): number {
    const ms = Date.parse(text);
    if (!Number.isFinite(ms) || libDate(ms) !== text) throw new Error("a library date column is not in the library's ISO format");
    return ms;
}

export interface NewUserRow {
    /** 小写的登录名。 */
    readonly username: string;
    /** 原样的写法（只存不对外）。 */
    readonly displayUsername: string;
    /** 显示名。 */
    readonly name: string;
    /** 小写的邮箱，或占位邮箱。 */
    readonly email: string;
    readonly role: "user" | "admin";
    readonly now: number;
}

/**
 * 插入一个账号，回它的 id。库的列照库建账号时写的：`emailVerified` 0、`image` 空、`banned` 0、`banReason` 与 `banExpires` 空
 * （`admin` 插件建账号时把 `banned` 写成 0、`role` 写成 `user`）。
 */
export function insertUserRow(tx: IdentityTx, row: NewUserRow): number {
    const at = libDate(row.now);
    const result = tx
        .query(
            `INSERT INTO "user" ("name", "email", "emailVerified", "image", "createdAt", "updatedAt", "username", "displayUsername", "role", "banned", "banReason", "banExpires")
             VALUES (?, ?, 0, NULL, ?, ?, ?, ?, ?, 0, NULL, NULL)`,
        )
        .run(row.name, row.email, at, at, row.username, row.displayUsername, row.role);
    return Number(result.lastInsertRowid);
}

/**
 * 旧站导入的一个账号（`site.legacy-import` 去向表；`legacy/write.ts`）：比新建的多给 id、头像、封禁与两个时间，其余列照
 * `insertUserRow`。id 显式写原值，表的 AUTOINCREMENT 随之把序号提到最大的 id，之后新建的账号接着往上发。
 */
export interface ImportedUserRow extends Omit<NewUserRow, "now"> {
    readonly id: number;
    readonly image: string | null;
    readonly banned: boolean;
    readonly createdAtMs: number;
    readonly updatedAtMs: number;
}

/** 插入一个导入的账号。封禁的写法照库的 admin 插件建封禁账号时的列：`banned` 1，`banReason`、`banExpires` 空。 */
export function insertImportedUserRow(tx: IdentityTx, row: ImportedUserRow): void {
    tx.query(
        `INSERT INTO "user" ("id", "name", "email", "emailVerified", "image", "createdAt", "updatedAt", "username", "displayUsername", "role", "banned", "banReason", "banExpires")
         VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
    ).run(row.id, row.name, row.email, row.image, libDate(row.createdAtMs), libDate(row.updatedAtMs), row.username, row.displayUsername, row.role, row.banned ? 1 : 0);
}

/**
 * 插入账号的密码登录方式：库的写法是 `providerId = 'credential'`、`accountId` 是账号 id 的文字、`password` 是哈希，令牌列都空。
 */
export function insertCredentialRow(tx: IdentityTx, row: {readonly userId: number; readonly passwordHash: string; readonly now: number}): number {
    const at = libDate(row.now);
    const result = tx
        .query(
            `INSERT INTO "account" ("accountId", "providerId", "userId", "accessToken", "refreshToken", "idToken", "accessTokenExpiresAt", "refreshTokenExpiresAt", "scope", "password", "createdAt", "updatedAt")
             VALUES (?, 'credential', ?, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, ?)`,
        )
        .run(String(row.userId), row.userId, row.passwordHash, at, at);
    return Number(result.lastInsertRowid);
}
