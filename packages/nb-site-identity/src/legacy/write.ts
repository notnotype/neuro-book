/**
 * 把预检转换好的行写进账号库（`site.legacy-import` 输出 2、3、7、9；w00037 t12 计划 3.3）。整个写入是调用方的一个写事务
 * （`IdentityConnection.write` 的回调）：这里任何一处抛错，事务回滚，库保持导入之前的样子，可以直接重跑。
 *
 * - 先查 `user` 表为空，不为空抛 `LegacyTargetNotEmptyError`。只查这一张表：建过账号又删掉、只留下审计记录或序号的库不会被拦
 *   （计划第 9 节的已知限制）。
 * - 照外键的先后插入：账号、注册码（`created_by` 指向账号）、资料（`registration_code_id` 指向注册码）、密码登录方式。
 * - id 都显式写原值，表的 AUTOINCREMENT 自己把序号提到最大的 id，不另改序号：旧站若删过最新的一行，那个 id 会再发一次（已知限制）。
 * - 写完按快照在旧表上数的条数（`SourceCounts`）逐项核对新表，任一项不等就抛错回滚：转换漏了或多了行时不留下半份数据。
 */

import type {IdentityTx} from "../db/connection";
import {insertCredentialRow, insertImportedUserRow} from "../db/library-rows";
import type {ImportPlan} from "./precheck";
import type {SourceCounts} from "./snapshot";

/** 账号库里已有账号；命令换成 `target_not_empty`。抛出时没有写入任何东西。 */
export class LegacyTargetNotEmptyError extends Error {
    override readonly name = "LegacyTargetNotEmptyError";
}

/** 写入之后新表的条数与快照不等；事务随之回滚，命令按没预料到的错误收口（`internal`）。 */
export class LegacyCountMismatchError extends Error {
    override readonly name = "LegacyCountMismatchError";
}

export interface LegacyWriteHooks {
    /** 插完账号行之后调用一次。产品不传；包内测试在这里抛错，核对中途失败时什么都没留下。 */
    readonly afterUsers?: () => void;
}

function count(tx: IdentityTx, sql: string): number {
    return tx.query<{n: number}, []>(sql).get()!.n;
}

/** 在调用方的写事务里导入。`nowMs` 是密码登录方式那一行的建立时间（旧库没有这一列）。 */
export function writeLegacyImport(tx: IdentityTx, plan: ImportPlan, sourceCounts: SourceCounts, nowMs: number, hooks?: LegacyWriteHooks): void {
    if (tx.query(`SELECT 1 FROM "user" LIMIT 1`).get() !== null) throw new LegacyTargetNotEmptyError("the identity database already has accounts");

    for (const user of plan.users) insertImportedUserRow(tx, user.row);
    hooks?.afterUsers?.();

    const insertCode = tx.query(
        `INSERT INTO identity_registration_code (id, code, max_uses, used_count, expires_at, disabled_at, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const code of plan.registrationCodes) {
        insertCode.run(code.id, code.code, code.maxUses, code.usedCount, code.expiresAt, code.disabledAt, code.note, code.createdBy, code.createdAt);
    }

    // 导入的账号都用占位邮箱：邮箱待补（`site.accounts` 输出 4、8）。
    const insertProfile = tx.query(`INSERT INTO identity_profile (user_id, website, bio, email_pending, last_login_at, registration_code_id) VALUES (?, ?, ?, 1, ?, ?)`);
    for (const user of plan.users) {
        insertProfile.run(user.row.id, user.profile.website, user.profile.bio, user.profile.lastLoginAt, user.profile.registrationCodeId);
    }
    for (const user of plan.users) {
        if (user.passwordHash !== null) insertCredentialRow(tx, {userId: user.row.id, passwordHash: user.passwordHash, now: nowMs});
    }

    const written: SourceCounts = {
        users: count(tx, `SELECT COUNT(*) AS n FROM "user"`),
        usersWithPassword: count(tx, `SELECT COUNT(*) AS n FROM "account" WHERE "providerId" = 'credential'`),
        registrationCodes: count(tx, `SELECT COUNT(*) AS n FROM identity_registration_code`),
        usersWithRegistrationCode: count(tx, `SELECT COUNT(*) AS n FROM identity_profile WHERE registration_code_id IS NOT NULL`),
    };
    const profiles = count(tx, `SELECT COUNT(*) AS n FROM identity_profile`);
    const mismatched = (Object.keys(sourceCounts) as (keyof SourceCounts)[]).filter((key) => written[key] !== sourceCounts[key]);
    if (profiles !== sourceCounts.users) mismatched.push("users");
    if (mismatched.length > 0) throw new LegacyCountMismatchError(`imported row counts differ from the snapshot: ${mismatched.join(", ")}`);
}
