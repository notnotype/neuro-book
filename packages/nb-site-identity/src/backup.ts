import type {Database} from "bun:sqlite";

/**
 * 供 `nb-site-server` 备份时脱敏账号库副本（`site.operations`、gpt-6.2-sol #14）：
 * 清空副本中的在线会话与短期一次性校验态（`session`、`verification`、`oauthAccessToken`、`oauthRefreshToken`、`identity_first_party_grant`），
 * 保证每日备份不含可直接重放的在线登录会话或短期凭据，不影响在线运行库，还原后用户可重新登录。
 */
export function prepareIdentityBackupCopy(copy: Database): undefined {
    copy.transaction(() => {
        copy.exec(`DELETE FROM "session"`);
        copy.exec(`DELETE FROM "verification"`);
        copy.exec(`DELETE FROM "oauthAccessToken"`);
        copy.exec(`DELETE FROM "oauthRefreshToken"`);
        copy.exec(`DELETE FROM identity_first_party_grant`);
    })();
    return undefined;
}
