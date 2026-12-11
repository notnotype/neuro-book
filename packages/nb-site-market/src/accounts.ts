/**
 * 账号站身份在市场里的投影，与账号被封禁时的处理（`site.market` 输出 4）。
 */

import type {Database} from "bun:sqlite";

import type {Bff, BffUser} from "@notnotype/nb-site-bff";

import {appendAudit} from "./audit";
import type {MarketLog} from "./log";

/** 账号侧给一方会话的寿命（`nb-site-identity` 的 `oauth/first-party.ts`）；过了它凭证问不出结果。 */
export const GRANT_LIFETIME_MS = 14 * 24 * 3_600_000;

export function readAccount(db: Database, userId: number): Omit<BffUser, "id"> | null {
    const row = db
        .query<{username: string; display_name: string; role: "user" | "admin"}, [number]>(`SELECT username, display_name, role FROM accounts WHERE user_id = ?`)
        .get(userId);
    return row === null ? null : {username: row.username, displayName: row.display_name, role: row.role};
}

/** 登录与每次复核成功时调用。不碰 grant_id：它只在登录时换。 */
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

export function recordGrant(db: Database, login: {readonly userId: number; readonly grantId: string; readonly issuedAt: number}): void {
    db.query(`UPDATE accounts SET grant_id = ?, grant_expires_at = ? WHERE user_id = ?`).run(login.grantId, login.issuedAt + GRANT_LIFETIME_MS, login.userId);
}

/** 凭证过期这么久以后不再拿它去问。 */
const GRANT_STALE_MS = 24 * 3_600_000;

export interface AccountsCheck {
    readonly db: Database;
    readonly bff: Pick<Bff, "checkGrant">;
    readonly clock: {now(): number};
    readonly log: MarketLog;
}

/**
 * 定时问账号站每个发布者属主的状态（`site.market` 输出 4）：封禁的冻结其发布者名。别的失效原因（撤销、过期、要重新同意）
 * 只记下来，账号本身还正常。账号站问不到时这一轮到此为止。
 */
export async function recheckAccounts(check: AccountsCheck): Promise<void> {
    const {db, bff, clock, log} = check;
    const owners = db
        .query<{user_id: number; grant_id: string}, [number]>(
            `SELECT DISTINCT a.user_id, a.grant_id FROM accounts a JOIN publishers q ON q.owner_user_id = a.user_id
             WHERE a.grant_id IS NOT NULL AND a.grant_expires_at > ? ORDER BY a.user_id`,
        )
        .all(clock.now() - GRANT_STALE_MS);
    for (const owner of owners) {
        let answer: Awaited<ReturnType<Bff["checkGrant"]>>;
        try {
            answer = await bff.checkGrant(owner.grant_id);
        } catch {
            log.warn("market.accounts_unavailable", "identity service unavailable; checking accounts again next round");
            return;
        }
        if (answer.active) writeAccount(db, {id: owner.user_id, username: answer.user.username, displayName: answer.user.displayName, role: answer.user.role}, clock.now());
        else if (answer.reason === "banned") markAccountBanned(db, owner.user_id, clock.now());
        else db.query(`UPDATE accounts SET last_status = ?, last_checked_at = ? WHERE user_id = ?`).run(answer.reason, clock.now(), owner.user_id);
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
