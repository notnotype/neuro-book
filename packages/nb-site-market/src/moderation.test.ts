import {describe, expect, it} from "bun:test";

import {banEntry} from "./publish/index-file";
import {recheckAccounts, writeAccount} from "./accounts";
import {listAudit} from "./audit";
import {addBan, adminDelist, adminWithdraw, clearHostedProblem, delistPlugin, releasePlugin, restorePlugin, revokeBan, transferPublisher, type Operator} from "./moderation";
import {claimPublisher, readPublisher} from "./publishers";
import {includeVersion, insertBan, insertPlugin, openMarketDb} from "./testing/db";

const NOW = Date.parse("2026-12-11T00:00:00.000Z");
const LIMIT = 2 * 1024 * 1024;

const operator = (db: ReturnType<typeof openMarketDb>, overrides: Partial<Operator> = {}): Operator => ({db, actor: {kind: "admin", userId: 9}, now: NOW, confirm: () => {}, ...overrides});
const actions = (db: ReturnType<typeof openMarketDb>): string[] => listAudit(db, {}).items.map((item) => item.action);
const code = (value: string) => expect.objectContaining({code: value});

describe("处置（site.market 输出 18、19、21）", () => {
    it("生效中的封禁合计到上限时拒绝新增，撤销之后又能加；撤销过的不占额度", () => {
        const db = openMarketDb();
        const reason = "x".repeat(500);
        const bytes = Buffer.byteLength(JSON.stringify(banEntry({id: "a.b", versions: "*", reason, at: NOW}))) + 1;
        db.transaction(() => {
            for (let used = 0; used + bytes <= LIMIT; used += bytes) insertBan(db, "a.b", "*", reason, NOW);
        })();
        const input = {id: "c.d", versions: "<2.0.0", reason};
        expect(() => addBan(operator(db), input)).toThrow(code("ban_limit"));
        expect(actions(db)).toEqual([]);

        revokeBan(operator(db), 1, "解除");
        expect(addBan(operator(db), input)).toMatchObject({pluginId: "c.d", versions: "<2.0.0"});
        expect(actions(db)).toEqual(["add_ban", "revoke_ban"]);
    });

    it.each([
        ["插件 id", {id: "noDot", versions: "*", reason: "r"}],
        ["版本范围", {id: "a.b", versions: "latest", reason: "r"}],
        ["只有空白的范围", {id: "a.b", versions: " ", reason: "r"}],
    ])("写法不对的封禁不收：%s", (_name, input) => {
        expect(() => addBan(operator(openMarketDb()), input)).toThrow(code("bad_request"));
    });

    it("管理员的会话复核过期时整个操作不生效", () => {
        const db = openMarketDb();
        insertPlugin(db, "alice.demo");
        includeVersion(db, "alice.demo", "1.0.0");
        const stale = operator(db, {
            confirm: () => {
                throw new Error("stale");
            },
        });
        expect(() => adminWithdraw(stale, "alice.demo", "1.0.0", 9, "r")).toThrow("stale");
        expect(db.query(`SELECT state FROM versions`).get()).toEqual({state: "included"});
        expect(actions(db)).toEqual([]);
    });

    it("下架记下谁、何时、为什么（输出 35）：作者与管理员各记各的，再下架一次不改原记录，恢复后清空", () => {
        const db = openMarketDb();
        insertPlugin(db, "alice.demo");
        insertPlugin(db, "alice.other");
        const row = (id: string) => db.query(`SELECT delisted, delisted_at AS at, delisted_by_kind AS kind, delisted_by_user AS user, delisted_reason AS reason FROM plugins WHERE id = ?`).get(id);

        expect(delistPlugin(db, "alice.demo", {kind: "author", userId: 1, reason: "不再维护", at: 100})).toBe(true);
        expect(row("alice.demo")).toEqual({delisted: 1, at: 100, kind: "author", user: 1, reason: "不再维护"});
        expect(delistPlugin(db, "alice.demo", {kind: "admin", userId: 9, reason: "另一个理由", at: 200})).toBe(false);
        expect(row("alice.demo")).toEqual({delisted: 1, at: 100, kind: "author", user: 1, reason: "不再维护"});

        adminDelist(operator(db), "alice.other", "违规");
        expect(row("alice.other")).toEqual({delisted: 1, at: NOW, kind: "admin", user: 9, reason: "违规"});
        expect(actions(db)).toEqual(["delist_plugin"]);

        restorePlugin(operator(db), "alice.other");
        expect(row("alice.other")).toEqual({delisted: 0, at: null, kind: null, user: null, reason: null});
    });

    it("清除副本问题时一并清掉记下它的时刻", () => {
        const db = openMarketDb();
        insertPlugin(db, "alice.demo");
        includeVersion(db, "alice.demo", "1.0.0");
        db.query(`UPDATE versions SET hosted_problem = 'checksum-mismatch', hosted_problem_at = 5`).run();
        clearHostedProblem(operator(db), "alice.demo", "1.0.0");
        expect(db.query(`SELECT hosted_problem, hosted_problem_at FROM versions`).get()).toEqual({hosted_problem: null, hosted_problem_at: null});
    });

    it("撤下只对已收录的版本；验证过的登记释放不了", () => {
        const db = openMarketDb();
        insertPlugin(db, "alice.demo");
        includeVersion(db, "alice.demo", "1.0.0");
        adminWithdraw(operator(db), "alice.demo", "1.0.0", 9, "r");
        expect(() => adminWithdraw(operator(db), "alice.demo", "1.0.0", 9, "r")).toThrow(code("review_stale"));
        db.query(`UPDATE plugins SET verified = 1`).run();
        expect(() => releasePlugin(operator(db), "alice.demo")).toThrow(code("forbidden"));
    });

    it("转让要对方登录过、没被封禁、名下有空位；转让同时解冻", () => {
        const db = openMarketDb();
        claimPublisher(db, 1, "alice", NOW);
        db.query(`UPDATE publishers SET state = 'frozen'`).run();
        expect(() => transferPublisher(operator(db), "alice", "bob")).toThrow(code("not_found"));
        writeAccount(db, {id: 2, username: "bob", displayName: "Bob", role: "user"}, NOW);
        for (const name of ["one", "two", "three"]) claimPublisher(db, 2, name, NOW);
        expect(() => transferPublisher(operator(db), "alice", "bob")).toThrow(code("publisher_limit"));
        writeAccount(db, {id: 3, username: "carol", displayName: "Carol", role: "user"}, NOW);
        transferPublisher(operator(db), "alice", "Carol");
        expect(readPublisher(db, "alice")).toMatchObject({owner_user_id: 3, state: "active"});
    });
});

describe("账号复核（site.market 输出 4）", () => {
    type Answer = ReadonlyMap<number, {known: boolean; banned: boolean}>;

    function owners() {
        const db = openMarketDb();
        for (const [id, name] of [[1, "alice"], [2, "bob"]] as const) {
            writeAccount(db, {id, username: name, displayName: name, role: "user"}, NOW);
            claimPublisher(db, id, name, NOW);
        }
        return db;
    }
    const check = (db: ReturnType<typeof openMarketDb>, answer: (ids: readonly number[]) => Promise<Answer>) => {
        const asked: (readonly number[])[] = [];
        const logs: string[] = [];
        const done = recheckAccounts({
            db,
            clock: {now: () => NOW},
            log: {info: () => {}, warn: (event) => logs.push(`warn ${event}`), error: (event) => logs.push(`error ${event}`)},
            bff: {
                checkUsers: (ids) => {
                    asked.push(ids);
                    return answer(ids);
                },
            },
        });
        return done.then(() => ({asked, logs}));
    };
    const answerOf = (entries: Record<number, {known: boolean; banned: boolean}>): Answer => new Map(Object.entries(entries).map(([id, value]) => [Number(id), value]));
    const states = (db: ReturnType<typeof openMarketDb>) => [readPublisher(db, "alice")!.state, readPublisher(db, "bob")!.state];
    const lastStatus = (db: ReturnType<typeof openMarketDb>, id: number) => db.query<{last_status: string}, [number]>(`SELECT last_status FROM accounts WHERE user_id = ?`).get(id)!.last_status;
    const KNOWN = {known: true, banned: false};

    it("封禁的冻结发布者，没被封的不动并刷成 active", async () => {
        const db = owners();
        await check(db, async () => answerOf({1: {known: true, banned: true}, 2: KNOWN}));
        expect(states(db)).toEqual(["frozen", "active"]);
        expect(actions(db)).toEqual(["freeze_publisher"]);
        expect([lastStatus(db, 1), lastStatus(db, 2)]).toEqual(["banned", "active"]);
    });

    it("不看登录时间：从没有复核凭证的属主照样被问到", async () => {
        const db = owners();
        const {asked} = await check(db, async () => answerOf({1: KNOWN, 2: KNOWN}));
        expect(asked).toEqual([[1, 2]]);
    });

    it("已冻结的属主解封后，last_status 回到 active，不自动解冻", async () => {
        const db = owners();
        await check(db, async () => answerOf({1: {known: true, banned: true}, 2: KNOWN}));
        await check(db, async () => answerOf({1: KNOWN, 2: KNOWN}));
        expect(lastStatus(db, 1)).toBe("active");
        expect(states(db)).toEqual(["frozen", "active"]);
    });

    it("账号站不认得的属主：记 unknown，不冻结，不覆盖已有的 banned；一半以上不认得时记 error", async () => {
        const db = owners();
        await check(db, async () => answerOf({1: {known: true, banned: true}, 2: KNOWN}));
        const {logs} = await check(db, async () => answerOf({}));
        expect(states(db)).toEqual(["frozen", "active"]);
        expect([lastStatus(db, 1), lastStatus(db, 2)]).toEqual(["banned", "unknown"]);
        expect(logs).toEqual(["error market.accounts_unknown"]);
    });

    it("账号站回 known:false 与没回这个 id 一样当作不认得", async () => {
        const db = owners();
        await check(db, async () => answerOf({1: {known: false, banned: false}, 2: {known: false, banned: false}}));
        expect([lastStatus(db, 1), lastStatus(db, 2)]).toEqual(["unknown", "unknown"]);
    });

    it("少数不认得时只记 warn", async () => {
        const db = openMarketDb();
        for (const id of [1, 2, 3]) {
            writeAccount(db, {id, username: `u${id}`, displayName: `u${id}`, role: "user"}, NOW);
            claimPublisher(db, id, `pub${id}`, NOW);
        }
        const {logs} = await check(db, async () => answerOf({1: KNOWN, 3: KNOWN}));
        expect(logs).toEqual(["warn market.accounts_unknown"]);
    });

    it("账号站问不到时这一轮停下，谁都不冻结", async () => {
        const db = owners();
        const {asked} = await check(db, () => Promise.reject(new Error("down")));
        expect(asked).toHaveLength(1);
        expect(states(db)).toEqual(["active", "active"]);
    });

    it("属主多于 100 个时分批问，每批至多 100 个", async () => {
        const db = openMarketDb();
        for (let id = 1; id <= 101; id += 1) {
            writeAccount(db, {id, username: `u${id}`, displayName: `u${id}`, role: "user"}, NOW);
            claimPublisher(db, id, `pub${id}`, NOW);
        }
        const {asked} = await check(db, async (ids) => new Map(ids.map((id) => [id, KNOWN])));
        expect(asked.map((ids) => ids.length)).toEqual([100, 1]);
    });
});
