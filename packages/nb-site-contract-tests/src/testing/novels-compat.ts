/**
 * 小说站会话与登录流程在库里的现行格式。线上已登录的会话与进行到一半的登录在升级后还要认得（相邻版本规则），
 * 所以这里按现在的表、列、哈希写法与 Cookie 名直接写库：服务端改了任何一项，用例就失败。
 */

import {Database} from "bun:sqlite";
import {createHash} from "node:crypto";
import {join} from "node:path";

export const NOVELS_SESSION_COOKIE = "__Host-nbnovels.session_token";
export const NOVELS_BIND_COOKIE = "__Host-nbnovels.oidc_bind";

function hash(domain: "session" | "oidc-state" | "oidc-bind", value: string): string {
    return createHash("sha256").update(`nb-site-novels/${domain}/v1`, "utf8").update("\0", "utf8").update(value, "utf8").digest("base64url");
}

function withDb<T>(dataDir: string, run: (db: Database) => T): T {
    const db = new Database(join(dataDir, "novels.db"), {readwrite: true, create: false});
    try {
        db.exec("PRAGMA busy_timeout = 5000");
        return run(db);
    } finally {
        db.close();
    }
}

/** 这个账号某个现有会话用的一方授权。 */
export function grantOf(dataDir: string, userId: number): string {
    return withDb(dataDir, (db) => db.query<{grant_id: string}, [number]>(`SELECT grant_id FROM bff_sessions WHERE user_id = ? LIMIT 1`).get(userId)!.grant_id);
}

export function seedSession(dataDir: string, row: {readonly token: string; readonly userId: number; readonly grantId: string; readonly now: number}): void {
    withDb(dataDir, (db) =>
        db
            .query(`INSERT INTO bff_sessions (session_hash, user_id, grant_id, last_checked_at, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)`)
            .run(hash("session", row.token), row.userId, row.grantId, row.now, row.now, row.now + 14 * 86_400_000),
    );
}

export function seedOidcFlow(
    dataDir: string,
    row: {readonly state: string; readonly bind: string; readonly nonce: string; readonly verifier: string; readonly nextPath: string; readonly now: number},
): void {
    withDb(dataDir, (db) =>
        db
            .query(`INSERT INTO oidc_states (state_hash, browser_bind_hash, nonce, code_verifier, next_path, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
            .run(hash("oidc-state", row.state), hash("oidc-bind", row.bind), row.nonce, row.verifier, row.nextPath, row.now, row.now + 30 * 60_000),
    );
}

/** 改掉进行中的登录记着的 nonce，让随后换到的 `id_token` 对不上。 */
export function replaceFlowNonce(dataDir: string, state: string, nonce: string): void {
    const changes = withDb(dataDir, (db) => db.query(`UPDATE oidc_states SET nonce = ? WHERE state_hash = ?`).run(nonce, hash("oidc-state", state)).changes);
    if (changes !== 1) throw new Error("no such login flow");
}
