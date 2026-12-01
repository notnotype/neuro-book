/**
 * 合成的旧站快照（`site.legacy-import` 的输入）：按旧站最后一个版本的库结构建一个 SQLite 文件，写进编出来的账号与注册码。
 * 包内导入的用例（`legacy/*.test.ts`、`commands/legacy-import.test.ts`）用它。用户名、密码、码全是编的；真实快照不进测试。
 * 不含断言。
 *
 * 建表语句的来源：旧站 `notnotype/neuro-book-site@d1005bc4` 的 Prisma 迁移（`prisma/migrations/<目录>/migration.sql`，共 10 条），
 * 按目录名的先后在一个空的 SQLite 库上全部执行，再从 `sqlite_master` 取出导入读到的四张表（`User`、`RegistrationCode`、
 * `InviteCode`、`PassportIdentity`）与它们的索引，原样抄在 `LEGACY_SCHEMA` 里。`User` 那一句里的 `, "registrationCodeId" …`
 * 是迁移 `20260727113000_registration_and_invite_codes` 的 `ALTER TABLE … ADD COLUMN` 留下的写法。别的表（工坊、备份、OAuth、
 * 设备码）导入不读，不抄。合同测试包的 `src/testing/legacy-snapshot.ts` 是同一份结构的另一份拷贝（合同测试不能依赖模块包）。
 *
 * 旧站的写法：
 * - 密码哈希照抄旧站 `server/utils/password.ts` 的 `hashUserPassword`（同一提交）：16 字节随机盐的十六进制按字符串交给
 *   Node 缺省参数的 `scrypt`，派生 64 字节，存 `scrypt:<盐>:<十六进制>`。
 * - 时间列是文本，形如 `2026-07-31T12:34:56.789+00:00`（`legacyTime`）。
 */

import {Database} from "bun:sqlite";
import {randomBytes, scrypt} from "node:crypto";

/** 旧站库里导入读到的四张表与索引；来源见文件头。 */
export const LEGACY_SCHEMA = `
CREATE TABLE "PassportIdentity" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "provider" TEXT NOT NULL,
    "providerUserId" TEXT NOT NULL,
    "providerUsername" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PassportIdentity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE "User" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "username" TEXT NOT NULL,
    "displayName" TEXT NOT NULL DEFAULT '',
    "passwordHash" TEXT,
    "avatarUrl" TEXT NOT NULL DEFAULT '',
    "bio" TEXT NOT NULL DEFAULT '',
    "websiteUrl" TEXT NOT NULL DEFAULT '',
    "role" TEXT NOT NULL DEFAULT 'user',
    "status" TEXT NOT NULL DEFAULT 'active',
    "sessionVersion" INTEGER NOT NULL DEFAULT 1,
    "lastLoginAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
, "registrationCodeId" INTEGER REFERENCES "RegistrationCode"("id") ON DELETE SET NULL ON UPDATE CASCADE, "inviteCodeId" INTEGER REFERENCES "InviteCode"("id") ON DELETE SET NULL ON UPDATE CASCADE);
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
CREATE INDEX "User_role_status_idx" ON "User"("role", "status");
CREATE INDEX "User_updatedAt_idx" ON "User"("updatedAt");
CREATE INDEX "PassportIdentity_userId_idx" ON "PassportIdentity"("userId");
CREATE UNIQUE INDEX "PassportIdentity_provider_providerUserId_key" ON "PassportIdentity"("provider", "providerUserId");
CREATE TABLE "RegistrationCode" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "code" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "maxUses" INTEGER,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" DATETIME,
    "expiresAt" DATETIME,
    "disabledAt" DATETIME,
    "createdById" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RegistrationCode_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RegistrationCode_code_key" ON "RegistrationCode"("code");
CREATE INDEX "RegistrationCode_createdById_idx" ON "RegistrationCode"("createdById");
CREATE INDEX "RegistrationCode_disabledAt_expiresAt_idx" ON "RegistrationCode"("disabledAt", "expiresAt");
CREATE TABLE "InviteCode" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "code" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "maxUses" INTEGER,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" DATETIME,
    "expiresAt" DATETIME,
    "disabledAt" DATETIME,
    "ownerId" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InviteCode_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InviteCode_code_key" ON "InviteCode"("code");
CREATE INDEX "InviteCode_ownerId_createdAt_idx" ON "InviteCode"("ownerId", "createdAt");
CREATE INDEX "InviteCode_disabledAt_expiresAt_idx" ON "InviteCode"("disabledAt", "expiresAt");
CREATE INDEX "User_registrationCodeId_idx" ON "User"("registrationCodeId");
CREATE INDEX "User_inviteCodeId_idx" ON "User"("inviteCodeId");
`;

/** 旧站 `hashUserPassword` 的照抄（出处见文件头）：每次随机盐。 */
export function legacyHash(password: string): Promise<string> {
    const salt = randomBytes(16).toString("hex");
    return new Promise((resolve, reject) => {
        scrypt(password, salt, 64, (error, key) => (error ? reject(error) : resolve(`scrypt:${salt}:${key.toString("hex")}`)));
    });
}

/** 旧站存时间的写法：到毫秒、UTC、偏移写成 `+00:00`。 */
export function legacyTime(ms: number): string {
    return new Date(ms).toISOString().replace("Z", "+00:00");
}

/** 一个旧账号；没给的列取旧站建表时的缺省（空串、`user`、`active`）。时间是毫秒。 */
export interface LegacyUser {
    readonly id: number;
    readonly username: string;
    readonly displayName?: string;
    /** 旧站格式的哈希（`legacyHash`）；null 是没有密码的账号。 */
    readonly passwordHash: string | null;
    readonly avatarUrl?: string;
    readonly bio?: string;
    readonly websiteUrl?: string;
    readonly role?: "admin" | "user";
    readonly status?: "active" | "disabled";
    readonly lastLoginAt?: number | null;
    readonly createdAt: number;
    /** 缺省等于 `createdAt`。 */
    readonly updatedAt?: number;
    readonly registrationCodeId?: number | null;
}

/** 一个旧注册码；时间是毫秒，null 是没有。 */
export interface LegacyRegistrationCode {
    readonly id: number;
    readonly code: string;
    readonly note?: string;
    readonly maxUses: number | null;
    readonly usedCount: number;
    readonly expiresAt?: number | null;
    readonly disabledAt?: number | null;
    readonly createdById: number;
    readonly createdAt: number;
}

export interface LegacySnapshotContent {
    readonly users: readonly LegacyUser[];
    readonly registrationCodes?: readonly LegacyRegistrationCode[];
    /** 邀请码的行数；每行的主人是第一个账号。新站不导入它们。 */
    readonly inviteCodes?: number;
    /** GitHub 身份的行数；每行属于第一个账号。新站不导入它们。 */
    readonly passportIdentities?: number;
}

const time = (ms: number | null | undefined): string | null => (ms === null || ms === undefined ? null : legacyTime(ms));

/** 在 `path` 建一个旧站快照（文件不能已存在）。显式写入 id，SQLite 把 `sqlite_sequence` 提到各表的最大 id，与旧站一致。 */
export function writeLegacySnapshot(path: string, content: LegacySnapshotContent): void {
    const db = new Database(path, {create: true, readwrite: true, strict: true});
    try {
        db.exec(LEGACY_SCHEMA);
        db.transaction(() => {
            const insertUser = db.query(
                `INSERT INTO "User" ("id", "username", "displayName", "passwordHash", "avatarUrl", "bio", "websiteUrl", "role", "status", "lastLoginAt", "createdAt", "updatedAt", "registrationCodeId")
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            );
            for (const user of content.users) {
                insertUser.run(
                    user.id,
                    user.username,
                    user.displayName ?? "",
                    user.passwordHash,
                    user.avatarUrl ?? "",
                    user.bio ?? "",
                    user.websiteUrl ?? "",
                    user.role ?? "user",
                    user.status ?? "active",
                    time(user.lastLoginAt),
                    legacyTime(user.createdAt),
                    legacyTime(user.updatedAt ?? user.createdAt),
                    user.registrationCodeId ?? null,
                );
            }
            const insertCode = db.query(
                `INSERT INTO "RegistrationCode" ("id", "code", "note", "maxUses", "usedCount", "lastUsedAt", "expiresAt", "disabledAt", "createdById", "createdAt")
                 VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
            );
            for (const code of content.registrationCodes ?? []) {
                insertCode.run(code.id, code.code, code.note ?? "", code.maxUses, code.usedCount, time(code.expiresAt), time(code.disabledAt), code.createdById, legacyTime(code.createdAt));
            }
            const owner = content.users[0]?.id ?? 1;
            const at = legacyTime(Date.UTC(2026, 6, 1));
            for (let index = 1; index <= (content.inviteCodes ?? 0); index += 1) {
                db.query(`INSERT INTO "InviteCode" ("code", "ownerId", "createdAt") VALUES (?, ?, ?)`).run(`invite-${String(index)}`, owner, at);
            }
            for (let index = 1; index <= (content.passportIdentities ?? 0); index += 1) {
                db.query(`INSERT INTO "PassportIdentity" ("provider", "providerUserId", "providerUsername", "userId", "createdAt") VALUES ('github', ?, ?, ?, ?)`).run(String(9000 + index), `gh-${String(index)}`, owner, at);
            }
        })();
    } finally {
        db.close();
    }
}
