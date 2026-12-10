import {Database} from "bun:sqlite";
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

    it("0002 给已有作者投影补笔名与简介的缺省值，并建好书架表与索引", () => {
        const [init, readerAndAuthor] = novelsMigrations;
        const db = new Database(":memory:");
        db.exec(init!.sql);
        db.query(`INSERT INTO author_profiles (user_id, username, display_name, role, updated_at) VALUES (1, 'old', '旧作者', 'user', 0)`).run();
        db.exec(readerAndAuthor!.sql);

        // 升级前就有的行：没有笔名，简介是空串
        expect(db.query(`SELECT pen_name, bio FROM author_profiles WHERE user_id = 1`).get()).toEqual({pen_name: null, bio: ""});

        const columns = db.query<{name: string; notnull: number}, []>(`PRAGMA table_info(bookshelf_items)`).all();
        expect(columns.map((c) => c.name)).toEqual(["user_id", "work_id", "added_at"]);
        const indexes = db.query<{name: string}, []>(`PRAGMA index_list(bookshelf_items)`).all().map((i) => i.name);
        expect(indexes).toContain("idx_bookshelf_user_added");

        // 主键是 (user_id, work_id)：同一人同一部作品只能有一条
        db.query(`INSERT INTO works (id, author_id, title, ai_disclosure, serial_status, visibility, created_at, updated_at) VALUES ('w1', 1, 't', 'human', 'ongoing', 'public', 0, 0)`).run();
        db.query(`INSERT INTO bookshelf_items (user_id, work_id, added_at) VALUES (7, 'w1', 1)`).run();
        expect(() => db.query(`INSERT INTO bookshelf_items (user_id, work_id, added_at) VALUES (7, 'w1', 2)`).run()).toThrow();
        db.close();
    });

    it("0003 建好阅读位置与偏好表：主键、索引，以及“有效记录必有章、标记必没有章”的约束", () => {
        const db = new Database(":memory:");
        for (const migration of novelsMigrations.slice(0, 3)) db.exec(migration.sql);

        const columns = db.query<{name: string}, []>(`PRAGMA table_info(reading_positions)`).all();
        expect(columns.map((c) => c.name)).toEqual(["user_id", "work_id", "chapter_id", "paragraph_key", "block_index", "updated_at", "deleted_at"]);
        const indexes = db.query<{name: string}, []>(`PRAGMA index_list(reading_positions)`).all().map((i) => i.name);
        expect(indexes).toContain("idx_reading_positions_user_updated");
        expect(db.query<{name: string}, []>(`PRAGMA table_info(reader_prefs)`).all().map((c) => c.name)).toEqual(["user_id", "prefs", "updated_at"]);

        const insert = (workId: string, chapterId: string | null, deletedAt: number | null): void => {
            db.query(`INSERT INTO reading_positions (user_id, work_id, chapter_id, updated_at, deleted_at) VALUES (1, ?, ?, 10, ?)`).run(workId, chapterId, deletedAt);
        };
        insert("w1", "c1", null);
        insert("w2", null, 20);
        // 主键 (user_id, work_id)；有效记录没有章与标记带着章都被拒
        expect(() => insert("w1", "c2", null)).toThrow();
        expect(() => insert("w3", null, null)).toThrow();
        expect(() => insert("w4", "c4", 20)).toThrow();
        // 作品 id 不要求在 works 里：标记可以指向服务端不认识的作品
        expect(() => insert("w_unknown", null, 30)).not.toThrow();
        db.close();
    });
});
