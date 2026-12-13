import {describe, expect, it} from "bun:test";

import type {Operator} from "../moderation";
import {insertPlugin, openMarketDb} from "../testing/db";
import {seedVersion} from "../testing/catalog";
import {publicFeatured, readFeatured, replaceFeatured} from "./featured";
import {CatalogCache} from "./snapshot";

function world() {
    const db = openMarketDb();
    db.query(`INSERT INTO accounts (user_id, username, display_name, role, last_checked_at, last_status) VALUES (1, 'root', 'Root', 'admin', 0, 'ok')`).run();
    db.query(`INSERT INTO accounts (user_id, username, display_name, role, last_checked_at, last_status) VALUES (2, 'second', 'Second', 'admin', 0, 'ok')`).run();
    for (const id of ["a.one", "a.two", "a.three"]) {
        insertPlugin(db, id, {visible: true});
        seedVersion(db, id, "1.0.0", {info: {displayName: id.toUpperCase()}});
    }
    const cache = new CatalogCache(db);
    let time = 1000;
    const operator = (userId = 1): Operator => ({db, now: time, actor: {kind: "admin", userId}, confirm: () => {}});
    return {db, cache, operator, tick: (ms: number) => void (time = ms)};
}

const put = (w: ReturnType<typeof world>, revision: number, items: {pluginId: string; note?: string}[], userId = 1) => replaceFeatured(w.operator(userId), w.cache, {revision, items});

describe("精选的整表替换（输出 28）", () => {
    it("修订号过时回 review_stale，什么都不改；同一个修订号连调两次，第二次被拒", () => {
        const w = world();
        const first = put(w, 0, [{pluginId: "a.one"}]);
        expect(first.revision).toBe(1);
        expect(() => put(w, 0, [{pluginId: "a.two"}])).toThrow("featured list changed");
        expect(readFeatured(w.db, w.cache.current()).items.map((item) => item.pluginId)).toEqual(["a.one"]);
    });

    it("id 重复、编辑语超长或含换行回 bad_request；空白编辑语存 null", () => {
        const w = world();
        expect(() => put(w, 0, [{pluginId: "a.one"}, {pluginId: "a.one"}])).toThrow("duplicate");
        expect(() => put(w, 0, [{pluginId: "a.one", note: "x".repeat(41)}])).toThrow("invalid note");
        expect(() => put(w, 0, [{pluginId: "a.one", note: "a\nb"}])).toThrow("invalid note");
        expect(() => put(w, 0, [{pluginId: "a.one", note: "a\u2028b"}])).toThrow("invalid note");
        // 按码位计：40 个四字节字符放得下，41 个不行。
        expect(() => put(w, 0, [{pluginId: "a.one", note: "𠮷".repeat(41)}])).toThrow("invalid note");
        expect(put(w, 0, [{pluginId: "a.one", note: "𠮷".repeat(40)}]).items).toHaveLength(1);
        expect(put(w, 1, [{pluginId: "a.one", note: "x".repeat(40)}]).items[0]!.note).toBe("x".repeat(40));
        expect(put(w, 2, [{pluginId: "a.one", note: "   "}]).items[0]!.note).toBeNull();
    });

    it("新加的必须公开可见，留着已失效的项照样能保存", () => {
        const w = world();
        insertPlugin(w.db, "a.hidden", {visible: true});
        seedVersion(w.db, "a.hidden", "1.0.0", {state: "pending"});
        expect(() => put(w, 0, [{pluginId: "a.hidden"}])).toThrow("not public");
        expect(() => put(w, 0, [{pluginId: "a.none"}])).toThrow("not public");
        put(w, 0, [{pluginId: "a.one"}]);
        w.db.query(`INSERT INTO bans (plugin_id, versions, reason, at, created_by_kind) VALUES ('a.one', '*', 'x', 1, 'cli')`).run();
        const saved = put(w, 1, [{pluginId: "a.one", note: "still here"}]);
        expect(saved.items[0]).toMatchObject({visible: false, displayName: null, note: "still here"});
    });

    it("被封禁、已撤下的项在公开接口里跳过、不补位；恢复后自动回来", () => {
        const w = world();
        put(w, 0, [{pluginId: "a.one"}, {pluginId: "a.two", note: "hi"}, {pluginId: "a.three"}]);
        const ban = w.db.query(`INSERT INTO bans (plugin_id, versions, reason, at, created_by_kind) VALUES ('a.two', '*', 'x', 1, 'cli')`).run();
        expect(publicFeatured(w.db, w.cache.current()).items.map((item) => item.id)).toEqual(["a.one", "a.three"]);
        w.db.query(`UPDATE bans SET revoked_at = 2 WHERE id = ?`).run(Number(ban.lastInsertRowid));
        const back = publicFeatured(w.db, w.cache.current()).items;
        expect(back.map((item) => [item.id, item.note])).toEqual([["a.one", null], ["a.two", "hi"], ["a.three", null]]);
    });

    it("只调换顺序时创建时刻与创建者不变，新加的记这次的时刻与管理员", () => {
        const w = world();
        put(w, 0, [{pluginId: "a.one"}, {pluginId: "a.two"}]);
        w.tick(9000);
        const next = put(w, 1, [{pluginId: "a.two"}, {pluginId: "a.one"}, {pluginId: "a.three"}], 2);
        expect(next.items.map((item) => [item.pluginId, item.createdAt, item.createdBy.username])).toEqual([
            ["a.two", "1970-01-01T00:00:01.000Z", "root"],
            ["a.one", "1970-01-01T00:00:01.000Z", "root"],
            ["a.three", "1970-01-01T00:00:09.000Z", "second"],
        ]);
    });

    it("审计的对象是新表里依次的插件 id，清空时写 -", () => {
        const w = world();
        put(w, 0, [{pluginId: "a.two"}, {pluginId: "a.one"}]);
        put(w, 1, []);
        const rows = w.db.query<{action: string; object: string}, []>(`SELECT action, object FROM audit ORDER BY id`).all();
        expect(rows).toEqual([{action: "replace_featured", object: "a.two a.one"}, {action: "replace_featured", object: "-"}]);
    });

    it("管理员复核失败时整表不变、修订号不加", () => {
        const w = world();
        put(w, 0, [{pluginId: "a.one"}]);
        const refusing: Operator = {...w.operator(), confirm: () => {
            throw new Error("stale session");
        }};
        expect(() => replaceFeatured(refusing, w.cache, {revision: 1, items: []})).toThrow("stale session");
        expect(readFeatured(w.db, w.cache.current())).toMatchObject({revision: 1, items: [{pluginId: "a.one"}]});
    });

    it("写到一半失败（审计写不进去）时整个事务回滚：旧表、修订号都不变", () => {
        const w = world();
        put(w, 0, [{pluginId: "a.one", note: "keep"}]);
        w.db.exec(`CREATE TRIGGER fail_audit BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT, 'audit down'); END`);
        expect(() => put(w, 1, [{pluginId: "a.two"}, {pluginId: "a.three"}])).toThrow("audit down");
        w.db.exec(`DROP TRIGGER fail_audit`);
        expect(readFeatured(w.db, w.cache.current())).toMatchObject({revision: 1, items: [{pluginId: "a.one", note: "keep"}]});
    });
});
