import type {Database} from "bun:sqlite";

/** 清掉过期的会话与登录中间状态。复核凭证过期一天后账号侧也清掉了，这里同样丢掉。 */
export function purgeMarket(db: Database, nowMs: number): void {
    db.transaction(() => {
        db.query(`DELETE FROM bff_sessions WHERE expires_at <= ?`).run(nowMs);
        db.query(`DELETE FROM oidc_states WHERE expires_at <= ?`).run(nowMs);
        db.query(`UPDATE accounts SET grant_id = NULL, grant_expires_at = NULL WHERE grant_expires_at <= ?`).run(nowMs - 24 * 3_600_000);
    })();
}
