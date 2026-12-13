import {describe, expect, it} from "bun:test";

import {listDelistedPlugins, listHostedProblems, listPublishers} from "./admin-lists";
import {CatalogCache} from "./catalog/snapshot";
import {seedVersion} from "./testing/catalog";
import {insertPlugin, openMarketDb} from "./testing/db";

const NOW = 100_000;

function world() {
    const db = openMarketDb();
    db.query(`INSERT INTO accounts (user_id, username, display_name, role, last_checked_at, last_status) VALUES (1, 'owner', 'Owner', 'user', 0, 'ok')`).run();
    return {db, cache: new CatalogCache(db)};
}

const delist = (db: ReturnType<typeof openMarketDb>, id: string, at: number | null, kind: string | null = "admin", user: number | null = 1, reason: string | null = "r") =>
    db.query(`UPDATE plugins SET delisted = 1, delisted_at = ?, delisted_by_kind = ?, delisted_by_user = ?, delisted_reason = ? WHERE id = ?`).run(at, kind, user, reason, id);

describe("发布者列表（输出 34）", () => {
    it("按占名时刻从新到旧，带名下插件数与公开可见数；q 不分大小写，state 筛选，counts 不看 state", () => {
        const {db, cache} = world();
        for (const [name, createdAt, state] of [["alpha", 10, "active"], ["alps", 30, "frozen"], ["beta", 20, "active"]] as const) {
            db.query(`INSERT INTO publishers (name, owner_user_id, state, created_at) VALUES (?, 1, ?, ?)`).run(name, state, createdAt);
        }
        insertPlugin(db, "alpha.one", {visible: true});
        seedVersion(db, "alpha.one", "1.0.0");
        insertPlugin(db, "alpha.two", {visible: true});
        const all = listPublishers(db, cache.current(), {}, NOW);
        expect(all.items.map((item) => [item.name, item.plugins, item.visiblePlugins])).toEqual([["alps", 0, 0], ["beta", 0, 0], ["alpha", 2, 1]]);
        expect(all.items[0]!.owner).toEqual({userId: 1, username: "owner"});
        expect(all.counts).toEqual({active: 2, frozen: 1});
        const narrowed = listPublishers(db, cache.current(), {q: " AL ", state: "frozen"}, NOW);
        expect(narrowed.items.map((item) => item.name)).toEqual(["alps"]);
        expect(narrowed.total).toBe(1);
        // counts 在同样的 q 下不看 state。
        expect(narrowed.counts).toEqual({active: 1, frozen: 1});
    });

    it("账号投影查不到时用户名是空串；q 超过 64 个码位回 bad_request", () => {
        const {db, cache} = world();
        db.query(`INSERT INTO publishers (name, owner_user_id, state, created_at) VALUES ('ghost', 99, 'active', 1)`).run();
        expect(listPublishers(db, cache.current(), {}, NOW).items[0]!.owner.username).toBe("");
        expect(() => listPublishers(db, cache.current(), {q: "x".repeat(65)}, NOW)).toThrow("q is too long");
    });
});

describe("翻页基准（输出 37）", () => {
    it("带上 anchor 之后再新增一条：不进 items 与 total，counts 也不变；基准大于现在或写法不对回 bad_request", () => {
        const {db, cache} = world();
        db.query(`INSERT INTO publishers (name, owner_user_id, state, created_at) VALUES ('one', 1, 'active', 5)`).run();
        const first = listPublishers(db, cache.current(), {}, NOW);
        expect(first.anchor).toBe(`t${String(NOW)}`);
        db.query(`INSERT INTO publishers (name, owner_user_id, state, created_at) VALUES ('two', 1, 'active', ?)`).run(NOW + 1);
        const again = listPublishers(db, cache.current(), {anchor: first.anchor}, NOW + 5);
        expect(again.items.map((item) => item.name)).toEqual(["one"]);
        expect([again.total, again.counts]).toEqual([1, {active: 1, frozen: 0}]);
        expect(listPublishers(db, cache.current(), {}, NOW + 5).total).toBe(2);
        expect(() => listPublishers(db, cache.current(), {anchor: `t${String(NOW + 6)}`}, NOW + 5)).toThrow("invalid anchor");
        expect(() => listPublishers(db, cache.current(), {anchor: "a5"}, NOW)).toThrow("invalid anchor");
        // 与基准同一毫秒的条目算在内。
        db.query(`UPDATE publishers SET created_at = ? WHERE name = 'two'`).run(NOW);
        expect(listPublishers(db, cache.current(), {anchor: first.anchor}, NOW + 5).total).toBe(2);
    });
});

describe("已下架的插件（输出 35）", () => {
    it("按下架时刻从新到旧、NULL 排最后；字段取下架信息；只按 delisted = 1 筛；翻页超过最后一页为空", () => {
        const {db} = world();
        for (const id of ["a.old", "a.new", "a.legacy", "a.restored"]) {
            insertPlugin(db, id, {visible: true});
            seedVersion(db, id, "1.0.0");
        }
        db.query(`UPDATE plugins SET repo_path = NULL WHERE id = 'a.legacy'`).run();
        delist(db, "a.old", 100);
        delist(db, "a.new", 500, "author", 1, null);
        delist(db, "a.legacy", null, null, null, null);
        // 回滚到旧程序期间恢复的插件：下架信息还在，delisted 为 0，不能留在列表里。
        db.query(`UPDATE plugins SET delisted_at = 50, delisted_by_kind = 'admin' WHERE id = 'a.restored'`).run();
        const list = listDelistedPlugins(db, {}, NOW);
        expect(list.items.map((item) => item.pluginId)).toEqual(["a.new", "a.old", "a.legacy"]);
        expect(list.items[0]).toMatchObject({delistedBy: {kind: "author", userId: 1}, reason: null, includedVersions: 1, delistedAt: "1970-01-01T00:00:00.500Z"});
        expect(list.items[2]).toMatchObject({delistedBy: null, delistedAt: null, repository: "o/r"});
        expect(listDelistedPlugins(db, {page: "2", pageSize: "2"}, NOW).items.map((item) => item.pluginId)).toEqual(["a.legacy"]);
        expect(listDelistedPlugins(db, {page: "3", pageSize: "2"}, NOW).items).toEqual([]);
    });

    it("条目在翻页期间离开列表（恢复下架），后面的页按新状态算；基准之后新下架的不进来", () => {
        const {db} = world();
        for (const id of ["a.one", "a.two"]) insertPlugin(db, id, {visible: true});
        delist(db, "a.one", 100);
        delist(db, "a.two", 200);
        const first = listDelistedPlugins(db, {pageSize: "1"}, NOW);
        expect(first.items.map((item) => item.pluginId)).toEqual(["a.two"]);
        db.query(`UPDATE plugins SET delisted = 0 WHERE id = 'a.two'`).run();
        insertPlugin(db, "a.late", {visible: true});
        delist(db, "a.late", NOW + 1);
        const next = listDelistedPlugins(db, {pageSize: "1", page: "2", anchor: first.anchor}, NOW + 2);
        expect(next.items).toEqual([]);
        expect(next.total).toBe(1);
    });
});

describe("副本有问题的版本（输出 36）", () => {
    it("同一毫秒记下的几个版本按 semver 从高到低，时刻为 NULL 的排最后，跨页时第 2 页接着第 1 页", () => {
        const {db} = world();
        insertPlugin(db, "a.one", {visible: true});
        insertPlugin(db, "a.two", {visible: true});
        for (const version of ["1.9.0", "1.10.0", "2.0.0-beta.1"]) {
            seedVersion(db, "a.one", version);
            db.query(`UPDATE versions SET hosted_problem = 'checksum-mismatch', hosted_problem_at = 900 WHERE plugin_id = 'a.one' AND version = ?`).run(version);
        }
        seedVersion(db, "a.two", "1.0.0");
        db.query(`UPDATE versions SET hosted_problem = 'source-unreachable', hosted_problem_at = 950 WHERE plugin_id = 'a.two'`).run();
        seedVersion(db, "a.one", "0.1.0");
        db.query(`UPDATE versions SET hosted_problem = 'source-unreachable' WHERE plugin_id = 'a.one' AND version = '0.1.0'`).run();
        const keys = (page: string) => listHostedProblems(db, {page, pageSize: "2"}, NOW).items.map((item) => `${item.pluginId}@${item.version}`);
        expect(keys("1")).toEqual(["a.two@1.0.0", "a.one@2.0.0-beta.1"]);
        expect(keys("2")).toEqual(["a.one@1.10.0", "a.one@1.9.0"]);
        expect(keys("3")).toEqual(["a.one@0.1.0"]);
        expect(keys("4")).toEqual([]);
        expect(listHostedProblems(db, {}, NOW)).toMatchObject({total: 5});
        expect(listHostedProblems(db, {}, NOW).items.at(-1)).toMatchObject({recordedAt: null, state: "included"});
    });

    it("清除问题后离开列表，基准之后记下的问题不进来", () => {
        const {db} = world();
        insertPlugin(db, "a.one", {visible: true});
        seedVersion(db, "a.one", "1.0.0");
        seedVersion(db, "a.one", "1.1.0");
        db.query(`UPDATE versions SET hosted_problem = 'checksum-mismatch', hosted_problem_at = 10`).run();
        const first = listHostedProblems(db, {pageSize: "1"}, NOW);
        db.query(`UPDATE versions SET hosted_problem = NULL, hosted_problem_at = NULL WHERE version = '1.1.0'`).run();
        db.query(`UPDATE versions SET hosted_problem = 'source-unreachable', hosted_problem_at = ? WHERE version = '1.0.0'`).run(NOW + 1);
        expect(listHostedProblems(db, {anchor: first.anchor}, NOW + 2).total).toBe(0);
    });
});
