import type {Database} from "bun:sqlite";

/**
 * 清掉过期的会话与登录中间状态。accounts 的两个凭证列不再写入（封禁复核改按用户 id 问账号站）；这条 UPDATE 只清旧版本留下的
 * 凭证，等没有旧行以后连同备份里那一句一起删。
 */
export function purgeMarket(db: Database, nowMs: number): void {
    db.transaction(() => {
        db.query(`DELETE FROM bff_sessions WHERE expires_at <= ?`).run(nowMs);
        db.query(`DELETE FROM oidc_states WHERE expires_at <= ?`).run(nowMs);
        db.query(`UPDATE accounts SET grant_id = NULL, grant_expires_at = NULL WHERE grant_expires_at <= ?`).run(nowMs - 24 * 3_600_000);
    })();
}
