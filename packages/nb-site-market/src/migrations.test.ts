import {Database} from "bun:sqlite";
import {describe, expect, it} from "bun:test";
import {readdirSync} from "node:fs";
import {join} from "node:path";

import {marketMigrations} from "./migrations";
import {insertPlugin, openMarketDb} from "./testing/db";

describe("nb-site-market migrations", () => {
    it("迁移清单与 migrations/ 目录严格一一对应且不含禁止语句", () => {
        const files = readdirSync(join(import.meta.dir, "..", "migrations"))
            .filter((name) => name.endsWith(".sql"))
            .sort()
            .map((name) => name.slice(0, -4));
        expect(marketMigrations.map((migration) => migration.id)).toEqual(files);
        for (const migration of marketMigrations) expect(migration.sql).not.toMatch(/\b(?:PRAGMA|ATTACH|DETACH|VACUUM)\b/iu);
    });

    it("0002 只加列与表：之前下架的插件、之前记下的副本问题，新列是 NULL，精选表是空的", () => {
        const db = new Database(":memory:");
        db.exec(marketMigrations[0]!.sql);
        db.exec(`INSERT INTO publishers (name, owner_user_id, state, created_at) VALUES ('acme', 1, 'active', 0)`);
        db.exec(`INSERT INTO plugins (id, publisher, repo_input, repo_key, next_check_at, first_included_at, created_at, delisted) VALUES ('acme.old', 'acme', 'o/r', 'o/r', 0, 0, 0, 1)`);
        db.exec(`INSERT INTO versions (plugin_id, version, tag, state, hosted_problem) VALUES ('acme.old', '1.0.0', 'v1.0.0', 'included', 'checksum-mismatch')`);
        db.exec(marketMigrations[1]!.sql);
        expect(db.query(`SELECT delisted, delisted_at, delisted_by_kind, delisted_by_user, delisted_reason FROM plugins`).get()).toEqual({delisted: 1, delisted_at: null, delisted_by_kind: null, delisted_by_user: null, delisted_reason: null});
        expect(db.query(`SELECT hosted_problem, hosted_problem_at FROM versions`).get()).toEqual({hosted_problem: "checksum-mismatch", hosted_problem_at: null});
        expect(db.query(`SELECT COUNT(*) AS n FROM featured`).get()).toEqual({n: 0});
        expect(() => db.exec(`INSERT INTO featured (position, plugin_id, created_at, created_by) VALUES (4, 'a.b', 0, 1)`)).toThrow();
        db.close();
    });

    it("一个仓库只归一个验证过的登记；没验证过的占不住", () => {
        const db = openMarketDb();
        for (const id of ["a.one", "b.two", "c.three"]) insertPlugin(db, id);
        db.exec(`UPDATE plugins SET repo_id = 7`);
        db.exec(`UPDATE plugins SET verified = 1 WHERE id = 'a.one'`);
        expect(() => db.exec(`UPDATE plugins SET verified = 1 WHERE id = 'b.two'`)).toThrow(/UNIQUE/u);
        db.close();
    });
});
