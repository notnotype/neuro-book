import {Database} from "bun:sqlite";
import {mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {afterEach, describe, expect, it} from "bun:test";

import {insertBan, insertPlugin, openMarketDb} from "../testing/db";
import {seedVersion} from "../testing/catalog";
import {CatalogCache} from "./snapshot";

const ids = (map: ReadonlyMap<string, unknown>): string[] => [...map.keys()].sort();

describe("公开可见与详情可读（site.market 输出 22、24）", () => {
    it("未验证、只有待批准或检查不通过的版本、已下架的，既不公开可见也不详情可读", () => {
        const db = openMarketDb();
        insertPlugin(db, "a.unverified", {visible: false});
        seedVersion(db, "a.unverified", "1.0.0");
        insertPlugin(db, "a.pending", {visible: true});
        seedVersion(db, "a.pending", "1.0.0", {state: "pending"});
        insertPlugin(db, "a.failed", {visible: true});
        seedVersion(db, "a.failed", "1.0.0", {state: "check_failed"});
        insertPlugin(db, "a.delisted", {visible: true});
        seedVersion(db, "a.delisted", "1.0.0");
        db.query(`UPDATE plugins SET delisted = 1 WHERE id = 'a.delisted'`).run();
        insertPlugin(db, "a.ok", {visible: true});
        seedVersion(db, "a.ok", "1.0.0");
        const snapshot = new CatalogCache(db).current();
        expect(ids(snapshot.entries)).toEqual(["a.ok"]);
        expect(ids(snapshot.detailOnly)).toEqual([]);
    });

    it("版本全被撤下：不在 entries，在 detailOnly，代表版本是最高的已撤下版本", () => {
        const db = openMarketDb();
        insertPlugin(db, "a.gone", {visible: true});
        seedVersion(db, "a.gone", "1.0.0", {state: "withdrawn", includedAt: 3000});
        seedVersion(db, "a.gone", "1.10.0", {state: "withdrawn", includedAt: 2000});
        const snapshot = new CatalogCache(db).current();
        expect(ids(snapshot.entries)).toEqual([]);
        const entry = snapshot.detailOnly.get("a.gone")!;
        expect(entry.version).toBe("1.10.0");
        expect(entry.installable).toBe(false);
        expect(entry.updatedAt).toBe(3000);
    });

    it("全被封禁（用 * 与 >=1.0.0 去封预发布）：不在 entries，在 detailOnly，代表版本是最高的已收录版本", () => {
        const db = openMarketDb();
        insertPlugin(db, "a.all", {visible: true});
        seedVersion(db, "a.all", "1.0.0");
        insertPlugin(db, "a.pre", {visible: true});
        seedVersion(db, "a.pre", "2.0.0-beta.1");
        insertBan(db, "a.all", "*");
        insertBan(db, "a.pre", ">=1.0.0");
        const snapshot = new CatalogCache(db).current();
        expect(ids(snapshot.entries)).toEqual([]);
        expect(ids(snapshot.detailOnly)).toEqual(["a.all", "a.pre"]);
        expect(snapshot.detailOnly.get("a.pre")!.version).toBe("2.0.0-beta.1");
    });

    it("最高版本被封禁时代表版本换成次高的，最近更新也随之变", () => {
        const db = openMarketDb();
        insertPlugin(db, "a.one", {visible: true});
        seedVersion(db, "a.one", "1.0.0", {includedAt: 1000});
        seedVersion(db, "a.one", "2.0.0", {includedAt: 5000});
        insertBan(db, "a.one", "2.0.0");
        const entry = new CatalogCache(db).current().entries.get("a.one")!;
        expect(entry.version).toBe("1.0.0");
        expect(entry.updatedAt).toBe(1000);
        expect(entry.installable).toBe(true);
    });

    it("发布者冻结时仍可见，已撤销的封禁不算", () => {
        const db = openMarketDb();
        insertPlugin(db, "a.one", {visible: true});
        seedVersion(db, "a.one", "1.0.0");
        db.query(`UPDATE publishers SET state = 'frozen' WHERE name = 'a'`).run();
        insertBan(db, "a.one", "*");
        db.query(`UPDATE bans SET revoked_at = 1`).run();
        expect(ids(new CatalogCache(db).current().entries)).toEqual(["a.one"]);
    });

    it("分类计数含 0，只数公开可见的", () => {
        const db = openMarketDb();
        insertPlugin(db, "a.one", {visible: true});
        seedVersion(db, "a.one", "1.0.0", {info: {categories: ["writing", "nope"]}});
        insertPlugin(db, "a.two", {visible: true});
        seedVersion(db, "a.two", "1.0.0", {info: {categories: ["writing"]}});
        insertBan(db, "a.two", "*");
        const {categoryCounts, visibleByPublisher} = new CatalogCache(db).current();
        expect(categoryCounts.get("writing")).toBe(1);
        expect(categoryCounts.get("research")).toBe(0);
        expect(categoryCounts.size).toBe(14);
        expect(visibleByPublisher.get("a")).toBe(1);
    });
});

describe("缓存与变化令牌（site.market 状态与转换）", () => {
    const dirs: string[] = [];
    afterEach(() => {
        for (const dir of dirs.splice(0)) rmSync(dir, {recursive: true, force: true});
    });

    it("本连接的写入与另一个连接（应急命令行）的写入，下一次 current() 都看得到", () => {
        const dir = mkdtempSync(join(tmpdir(), "nb-catalog-"));
        dirs.push(dir);
        const path = join(dir, "market.db");
        const db = openMarketDb(path);
        const cache = new CatalogCache(db);
        expect(ids(cache.current().entries)).toEqual([]);
        expect(cache.current()).toBe(cache.current());

        insertPlugin(db, "a.one", {visible: true});
        seedVersion(db, "a.one", "1.0.0");
        expect(ids(cache.current().entries)).toEqual(["a.one"]);

        const other = new Database(path);
        other.query(`INSERT INTO bans (plugin_id, versions, reason, at, created_by_kind) VALUES ('a.one', '*', 'x', 1, 'cli')`).run();
        other.close();
        expect(ids(cache.current().entries)).toEqual([]);
        db.close();
    });

    it("事务里现建一份、不存缓存：回滚之后看不到事务里写的插件", () => {
        const db = openMarketDb();
        const cache = new CatalogCache(db);
        cache.current();
        const attempt = db.transaction(() => {
            insertPlugin(db, "a.one", {visible: true});
            seedVersion(db, "a.one", "1.0.0");
            expect(ids(cache.current().entries)).toEqual(["a.one"]);
            throw new Error("rollback");
        });
        expect(() => attempt()).toThrow("rollback");
        expect(ids(cache.current().entries)).toEqual([]);
    });
});
