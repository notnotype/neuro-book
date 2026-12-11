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

    it("一个仓库只归一个验证过的登记；没验证过的占不住", () => {
        const db = openMarketDb();
        for (const id of ["a.one", "b.two", "c.three"]) insertPlugin(db, id);
        db.exec(`UPDATE plugins SET repo_id = 7`);
        db.exec(`UPDATE plugins SET verified = 1 WHERE id = 'a.one'`);
        expect(() => db.exec(`UPDATE plugins SET verified = 1 WHERE id = 'b.two'`)).toThrow(/UNIQUE/u);
        db.close();
    });
});
