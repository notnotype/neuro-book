import {describe, expect, it} from "bun:test";
import {readdirSync} from "node:fs";
import {join} from "node:path";

import {novelsMigrations} from "./migrations";

describe("nb-site-novels migrations", () => {
    it("迁移清单与 migrations/ 目录严格一一对应且不含禁止语句", () => {
        const dir = join(import.meta.dir, "..", "migrations");
        const files = readdirSync(dir)
            .filter((name) => name.endsWith(".sql"))
            .sort()
            .map((name) => name.slice(0, -4));
        expect(novelsMigrations.map((m) => m.id)).toEqual(files);
        for (const migration of novelsMigrations) {
            expect(migration.sql).not.toMatch(/\b(?:PRAGMA|ATTACH|DETACH|VACUUM)\b/iu);
        }
    });
});
