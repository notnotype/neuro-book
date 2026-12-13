import type {Database} from "bun:sqlite";

/** 备份副本里清掉会话、登录中间状态与旧版本留下的复核凭证（`site.operations` 的备份）。 */
export function prepareMarketBackupCopy(copy: Database): undefined {
    copy.transaction(() => {
        copy.exec(`DELETE FROM bff_sessions`);
        copy.exec(`DELETE FROM oidc_states`);
        copy.exec(`UPDATE accounts SET grant_id = NULL, grant_expires_at = NULL`);
    })();
    return undefined;
}

/** 要随备份带走的不可变对象：下载副本，按内容哈希命名（相对 `<dataDir>/blobs/market/`）。 */
export function listMarketBackupBlobs(_dataDir: string, copy: Database): readonly string[] {
    return copy
        .query<{rel: string}, []>(`SELECT DISTINCT hosted_sha256 AS rel FROM versions WHERE hosted_sha256 IS NOT NULL`)
        .all()
        .map((row) => row.rel);
}
