/**
 * 本包的结构守卫：账号库的连接只经 `db/connection.ts` 用（那里文件头的约束 3）。入口交进来的连接（`IdentityModuleOptions.db`，
 * 入口那边是 `ModuleContext.db`）只许模块入口 `index.ts` 取出来交给 `IdentityConnection`，别的源码要读写库都经它的 `read`、`write`、
 * `withLibTransaction`。直接用连接的代码会绕过队列：语句落进库正开着的事务、随它回滚（计划 3.3）。
 * 守卫按源码文字找对 `db` 属性的读取（`x.db`、`x?.db`）与解构（`{db}`、`{db: d}`）；`#db` 私有字段不算。规则带反例，证明它拦得下。
 * 文件后半另两条守卫：删会话只在 `session.ts` 里；撤令牌、删授权码只在 `oauth/revoke.ts` 里。
 */

import {describe, expect, it} from "bun:test";
import {readdirSync, readFileSync} from "node:fs";
import {join} from "node:path";

const SRC = import.meta.dir;
const ALLOWED = ["db/connection.ts", "index.ts"];

/** 去掉 `//` 与块注释：注释里提到的不算。 */
function withoutComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/\/\/.*$/gmu, "");
}

/** 读取或解构 `db` 属性的地方。 */
function dbPropertyUses(source: string): number {
    const code = withoutComments(source);
    const member = [...code.matchAll(/(?:\?\.|\.)\s*db\b/gu)].length;
    const destructured = [...code.matchAll(/[{,]\s*db\s*(?=[,}:])/gu)].length;
    return member + destructured;
}

/** 本包的产品源码：`src` 下除测试与 `testing/` 以外的 `.ts`，路径相对 `src`。 */
function productSources(): string[] {
    return readdirSync(SRC, {recursive: true, encoding: "utf8"})
        .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.startsWith("testing/"))
        .sort();
}

describe("账号库的连接只经 db/connection.ts 用", () => {
    it("只有 db/connection.ts 与 index.ts 读取或解构 db 属性", () => {
        const users = productSources().filter((file) => dbPropertyUses(readFileSync(join(SRC, file), "utf8")) > 0);
        expect(users.filter((file) => !ALLOWED.includes(file))).toEqual([]);
    });

    it("反例：读取与解构会被找到，私有字段、别的名字与注释里的提及不会", () => {
        expect(dbPropertyUses("new IdentityConnection(options.db, {log});")).toBe(1);
        expect(dbPropertyUses("const conn = context?.db;")).toBe(1);
        expect(dbPropertyUses("const {db, log} = options;")).toBe(1);
        expect(dbPropertyUses("function start({log, db: database}: Options) {}")).toBe(1);
        expect(dbPropertyUses("return this.#db.inTransaction;")).toBe(0);
        expect(dbPropertyUses("const dbName = options.dbName;")).toBe(0);
        expect(dbPropertyUses("conn.write((db) => db.query('SELECT 1').get());")).toBe(0);
        expect(dbPropertyUses("// options.db\n/* const {db} = options; */")).toBe(0);
    });
});

/**
 * 删会话只经 `session.ts` 的“结束会话”一组函数（omp 设计审查第 16 条、实现审查第 7 条）：那组函数先撤对外 OAuth 令牌与
 * 授权码再删会话，别处直接删会话行就漏了撤销。这条守卫只按源码文字找 `DELETE FROM session`（大小写、引号与空白的写法都认）与库的
 * `deleteSession`、`deleteSessions` 调用，是提醒，拦不住拼出来的 SQL；真正的防线是 `oauth/revoke.test.ts` 的用例（每种结束会话的
 * 操作之后令牌都失效）。
 */
// `backup.ts` 清的是每日备份的脱敏副本，不是在线库：在线登录会话与短期凭据不进备份。
const SESSION_DELETERS = ["session.ts", "backup.ts"];

function sessionDeletes(source: string): number {
    const code = withoutComments(source);
    // 引号前可以有反斜杠：写在双引号字符串里的 SQL 是 `"DELETE FROM \"session\""`。
    const sql = [...code.matchAll(/\bDELETE\s+FROM\s+(?:\\?"session\\?"|`session`|\[session\]|\\?'session\\?'|session)(?![\w.])/giu)].length;
    const library = [...code.matchAll(/\.\s*deleteSessions?\s*\(/gu)].length;
    return sql + library;
}

describe("删会话只经 session.ts 的一组函数", () => {
    it("只有 session.ts 写 DELETE FROM session 或调库的 deleteSession、deleteSessions", () => {
        const deleters = productSources().filter((file) => sessionDeletes(readFileSync(join(SRC, file), "utf8")) > 0);
        expect(deleters.filter((file) => !SESSION_DELETERS.includes(file))).toEqual([]);
    });

    it("反例：各种写法的删除与库的调用会被找到，别的表、读会话与注释里的提及不会", () => {
        expect(sessionDeletes('tx.query(`DELETE FROM "session" WHERE "id" = ?`).run(id);')).toBe(1);
        expect(sessionDeletes("tx.query('delete from session where id = ?')")).toBe(1);
        expect(sessionDeletes("DELETE\n  FROM `session`")).toBe(1);
        expect(sessionDeletes('const sql = "DELETE FROM \\"session\\" WHERE id = ?";')).toBe(1);
        expect(sessionDeletes("await ctx.context.internalAdapter.deleteSession(token);")).toBe(1);
        expect(sessionDeletes("await adapter.deleteSessions(userId);")).toBe(1);
        expect(sessionDeletes('DELETE FROM "session_audit"')).toBe(0);
        expect(sessionDeletes('SELECT "expiresAt" FROM "session"')).toBe(0);
        expect(sessionDeletes('// DELETE FROM "session"\n/* deleteSession(token) */')).toBe(0);
    });
});

/**
 * 改访问令牌表、删 `verification` 的行只在 `oauth/revoke.ts`（w00037 t08 计划 3.5）：撤令牌、删授权码要与删会话同一个事务、
 * 先撤后删，写法与依赖的库存法（码的 JSON 字段）集中在一处，升级清单对着它的用例。别处另写一份，`session.ts` 的先后与用例
 * 就管不到它。范围比“写 `revoked`、按 `authorization_code` 删”宽：清理任务删过期行也在那里，这样守卫只认表名，不认 SQL 里的
 * 列名与字面值。与上一条一样只按源码文字找，是提醒；防线是 `oauth/revoke.test.ts` 的用例。
 */
// `backup.ts` 同上：只删备份副本里的短期凭据行。
const OAUTH_ROW_WRITERS = ["backup.ts", "oauth/revoke.ts"];

/** 表名的各种引法：双引号（可带反斜杠）、反引号、方括号、单引号、不加引号。 */
function quotedTable(table: string): string {
    return `(?:\\\\?"${table}\\\\?"|\`${table}\`|\\[${table}\\]|\\\\?'${table}\\\\?'|${table})(?![\\w.])`;
}

function oauthRowWrites(source: string): number {
    const code = withoutComments(source);
    const tokens = [...code.matchAll(new RegExp(`\\b(?:UPDATE|DELETE\\s+FROM)\\s+${quotedTable("oauthAccessToken")}`, "giu"))].length;
    const verifications = [...code.matchAll(new RegExp(`\\bDELETE\\s+FROM\\s+${quotedTable("verification")}`, "giu"))].length;
    const firstPartyGrants = [...code.matchAll(new RegExp(`\\b(?:UPDATE|DELETE\\s+FROM)\\s+${quotedTable("identity_first_party_grant")}`, "giu"))].length;
    const revocationLogs = [...code.matchAll(new RegExp(`\\b(?:INSERT\\s+INTO|UPDATE|DELETE\\s+FROM)\\s+${quotedTable("identity_first_party_revocation_log")}`, "giu"))].length;
    return tokens + verifications + firstPartyGrants + revocationLogs;
}

describe("撤令牌、删授权码、撤一方凭证与写撤权水位只在 oauth/revoke.ts", () => {
    it("只有 oauth/revoke.ts 改 oauthAccessToken / identity_first_party_grant、删 verification 或写 identity_first_party_revocation_log", () => {
        const writers = productSources().filter((file) => oauthRowWrites(readFileSync(join(SRC, file), "utf8")) > 0);
        expect(writers.filter((file) => !OAUTH_ROW_WRITERS.includes(file))).toEqual([]);
        expect(writers).toEqual(OAUTH_ROW_WRITERS);
    });

    it("反例：各种写法的改与删会被找到，读、插入 grant、别的表与注释里的提及不会", () => {
        expect(oauthRowWrites('tx.query(`UPDATE "oauthAccessToken" SET "revoked" = ?`)')).toBe(1);
        expect(oauthRowWrites("tx.query('update oauthAccessToken set revoked = ?')")).toBe(1);
        expect(oauthRowWrites('const sql = "DELETE FROM \\"oauthAccessToken\\" WHERE id = ?";')).toBe(1);
        expect(oauthRowWrites("DELETE\n  FROM `verification` WHERE 1")).toBe(1);
        expect(oauthRowWrites('tx.query(`DELETE FROM "verification" WHERE ${IS_CODE}`)')).toBe(1);
        expect(oauthRowWrites('tx.query(`UPDATE identity_first_party_grant SET revoked_at = ?`)')).toBe(1);
        expect(oauthRowWrites('tx.query(`DELETE FROM identity_first_party_grant WHERE expires_at <= ?`)')).toBe(1);
        expect(oauthRowWrites('tx.query(`INSERT INTO identity_first_party_revocation_log (user_id) VALUES (?)`)')).toBe(1);
        expect(oauthRowWrites('SELECT "revoked" FROM "oauthAccessToken"')).toBe(0);
        expect(oauthRowWrites('INSERT INTO identity_first_party_grant (grant_hash) VALUES (?)')).toBe(0);
        expect(oauthRowWrites('INSERT INTO "verification" ("value") VALUES (?)')).toBe(0);
        expect(oauthRowWrites('DELETE FROM "verification_backup"')).toBe(0);
        expect(oauthRowWrites('UPDATE "oauthAccessTokenArchive" SET x = 1')).toBe(0);
        expect(oauthRowWrites('// UPDATE "oauthAccessToken"\n/* DELETE FROM "verification" */')).toBe(0);
    });
});

describe("一方客户端的用户集只增不删，只在换码签发 grant 的地方写入", () => {
    function subjectWrites(source: string): {inserts: number; others: number} {
        const code = withoutComments(source);
        const table = quotedTable("identity_first_party_subject");
        return {
            inserts: [...code.matchAll(new RegExp(`\\bINSERT\\s+(?:OR\\s+\\w+\\s+)?INTO\\s+${table}`, "giu"))].length,
            others: [...code.matchAll(new RegExp(`\\b(?:UPDATE|DELETE\\s+FROM)\\s+${table}`, "giu"))].length,
        };
    }

    it("产品代码里没有改或删，插入只在 oauth/first-party.ts", () => {
        const writers = productSources().map((file) => ({file, ...subjectWrites(readFileSync(join(SRC, file), "utf8"))}));
        expect(writers.filter((writer) => writer.others > 0)).toEqual([]);
        expect(writers.filter((writer) => writer.inserts > 0).map((writer) => writer.file)).toEqual(["oauth/first-party.ts"]);
    });

    it("反例：插入、改、删都被找到，读与注释里的提及不会", () => {
        expect(subjectWrites("INSERT OR IGNORE INTO identity_first_party_subject (client_id) VALUES (?)")).toEqual({inserts: 1, others: 0});
        expect(subjectWrites("DELETE FROM identity_first_party_subject WHERE 1")).toEqual({inserts: 0, others: 1});
        expect(subjectWrites("update identity_first_party_subject set client_id = ?")).toEqual({inserts: 0, others: 1});
        expect(subjectWrites("SELECT 1 FROM identity_first_party_subject // DELETE FROM identity_first_party_subject")).toEqual({inserts: 0, others: 0});
    });
});
