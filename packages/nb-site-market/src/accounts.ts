/**
 * 账号站身份在市场里的投影，与账号被封禁时的处理（`site.market` 输出 4）。
 */

import type {Database} from "bun:sqlite";

import type {Bff, BffUser} from "@notnotype/nb-site-bff";

import {appendAudit} from "./audit";
import type {MarketLog} from "./log";

export function readAccount(db: Database, userId: number): Omit<BffUser, "id"> | null {
    const row = db
        .query<{username: string; display_name: string; role: "user" | "admin"}, [number]>(`SELECT username, display_name, role FROM accounts WHERE user_id = ?`)
        .get(userId);
    return row === null ? null : {username: row.username, displayName: row.display_name, role: row.role};
}

/** 登录与会话复核成功时调用，把账号站给的用户名、显示名与角色写进投影。 */
export function writeAccount(db: Database, user: BffUser, nowMs: number): void {
    db.query(
        `INSERT INTO accounts (user_id, username, display_name, role, last_checked_at, last_status)
         VALUES (?, ?, ?, ?, ?, 'active')
         ON CONFLICT(user_id) DO UPDATE SET
            username = excluded.username,
            display_name = excluded.display_name,
            role = excluded.role,
            last_checked_at = excluded.last_checked_at,
            last_status = excluded.last_status`,
    ).run(user.id, user.username, user.displayName, user.role, nowMs);
}

/** 一次问账号站的人数上限（账号站的 `FIRST_PARTY_USER_STATUS_MAX`）。 */
const USER_STATUS_BATCH = 100;

export interface AccountsCheck {
    readonly db: Database;
    readonly bff: Pick<Bff, "checkUsers">;
    readonly clock: {now(): number};
    readonly log: MarketLog;
}

/**
 * 定时问账号站每个发布者属主是否被封（`site.market` 输出 4）：封禁的冻结其发布者名；没被封的把 `last_status` 刷回 active
 * （冻结之后又解封的属主靠这一步重新能被转让）；账号站不认得的（备份恢复前登录的、账号站回退期间登录的）记 unknown，
 * 既不冻结也不覆盖已有的 banned。属主范围是名下有发布者名的人（含已冻结的），不看登录时间：覆盖不再受凭证寿命限制。
 * 账号站问不到时这一轮到此为止。
 */
export async function recheckAccounts(check: AccountsCheck): Promise<void> {
    const {db, bff, clock, log} = check;
    const owners = db
        .query<{user_id: number}, []>(`SELECT DISTINCT a.user_id FROM accounts a JOIN publishers q ON q.owner_user_id = a.user_id ORDER BY a.user_id`)
        .all()
        .map((row) => row.user_id);
    let asked = 0;
    let unknown = 0;
    for (let start = 0; start < owners.length; start += USER_STATUS_BATCH) {
        const batch = owners.slice(start, start + USER_STATUS_BATCH);
        let answer: Awaited<ReturnType<Bff["checkUsers"]>>;
        try {
            answer = await bff.checkUsers(batch);
        } catch {
            log.warn("market.accounts_unavailable", "identity service unavailable; checking accounts again next round");
            return;
        }
        const now = clock.now();
        for (const userId of batch) {
            const status = answer.get(userId);
            asked += 1;
            if (status === undefined || !status.known) {
                unknown += 1;
                db.query(`UPDATE accounts SET last_status = 'unknown', last_checked_at = ? WHERE user_id = ? AND last_status <> 'banned'`).run(now, userId);
            } else if (status.banned) markAccountBanned(db, userId, now);
            else db.query(`UPDATE accounts SET last_status = 'active', last_checked_at = ? WHERE user_id = ?`).run(now, userId);
        }
    }
    // 账号站不认得的占一半以上多半是数据或配置出了错（换了客户端 id、用户集缺失、账号库换了），封禁复核等于停摆，要报 error。
    if (unknown > 0) {
        const message = "identity service does not know some publisher owners; their bans cannot be detected until they log in again";
        if (unknown * 2 >= asked) log.error("market.accounts_unknown", message, {unknown, asked});
        else log.warn("market.accounts_unknown", message, {unknown, asked});
    }
}

/** 复核得知账号被封禁：冻结它名下还没冻结的发布者名，每个记一条审计。可以重复调用。 */
export function markAccountBanned(db: Database, userId: number, nowMs: number): void {
    db.transaction(() => {
        db.query(`UPDATE accounts SET last_status = 'banned', last_checked_at = ? WHERE user_id = ?`).run(nowMs, userId);
        const frozen = db
            .query<{name: string}, [number]>(
                `UPDATE publishers SET state = 'frozen', frozen_reason = 'account_banned', frozen_by = NULL
                 WHERE owner_user_id = ? AND state = 'active' RETURNING name`,
            )
            .all(userId);
        for (const {name} of frozen) {
            appendAudit(db, {actor: {kind: "system"}, action: "freeze_publisher", object: name, reason: "account_banned", at: nowMs});
        }
    })();
}
