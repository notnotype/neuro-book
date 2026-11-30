/**
 * 存储层的事务与边界（docs/specs/site/feedback.md 输出 2 到 5、9、10、14、15 与时序一节；docs/specs/feedback/protocol.md
 * 输出 3 到 7、12）。真的 SQLite 文件，按本包的迁移建表。经 HTTP 的黑盒用例在 `nb-site-contract-tests`。
 */

import type {Database} from "bun:sqlite";
import {afterEach, beforeEach, describe, expect, it} from "bun:test";

import {createRateLimiter} from "@notnotype/nb-site-rate-limit";

import {prepareFeedbackBackupCopy} from "./backup";
import {createFeedbackStore, effectiveState, endedAt, type FeedbackStore, type RecordOutcome} from "./store";
import {createTestDbRoot, type TestDbRoot} from "./testing/db";
import {answerBody, at, content, DAY, NOW} from "./testing/samples";

let root: TestDbRoot;
let db: Database;
let store: FeedbackStore;

beforeEach(async () => {
    root = await createTestDbRoot("store");
    db = root.open();
    store = createFeedbackStore(db);
});

afterEach(async () => {
    await root.cleanup();
});

/** 不设额度的每小时限流（总是过）。 */
const unlimited = () => ({ok: true as const, commit: () => undefined});

/** 新建并发布一份问卷，回 id。 */
function published(overrides: Parameters<typeof content>[0] = {}, max = 5000, now = NOW): string {
    const id = store.create(content(overrides), max, now);
    expect(store.publish(id, 1, now)).toEqual({kind: "published"});
    return id;
}

function record(id: string, body: unknown = answerBody(id), now = NOW): RecordOutcome {
    const identity = body as {surveyId: string; responseId: string};
    return store.record({surveyId: identity.surveyId, responseId: identity.responseId}, body, now, unlimited);
}

describe("草稿与发布", () => {
    it("新建的草稿版本是 1，id 是 12 个小写字母与数字", () => {
        const id = store.create(content(), 5000, NOW);
        expect(id).toMatch(/^[a-z0-9]{12}$/u);
        const row = store.get(id)!;
        expect({state: row.state, revision: row.revision, max: row.max_responses}).toEqual({state: "draft", revision: 1, max: 5000});
    });

    it("整份替换带旧的版本号回 stale_revision，不改动（输出 15）", () => {
        const id = store.create(content(), 5000, NOW);
        expect(store.replace(id, content({title: "改过"}), 1)).toEqual({kind: "replaced", revision: 2});
        expect(store.replace(id, content({title: "旧页面"}), 1)).toEqual({kind: "stale_revision"});
        expect(JSON.parse(store.get(id)!.content).title).toBe("改过");
        expect(store.publish(id, 1, NOW)).toEqual({kind: "stale_revision"});
    });

    it("发布按完整格式校验，带全部出问题的字段（输出 2）", () => {
        const id = store.create(content({title: "", closesAt: null, questions: []}), 5000, NOW);
        expect(store.publish(id, 1, NOW)).toEqual({kind: "validation_failed", fields: ["title", "closesAt", "questions"]});
        expect(store.get(id)!.state).toBe("draft");
    });

    it("已发布的不能整份替换、不能再发布（输出 3）", () => {
        const id = published();
        expect(store.replace(id, content(), 1)).toEqual({kind: "not_draft"});
        expect(store.publish(id, 1, NOW)).toEqual({kind: "not_draft"});
    });

    it("已发布且没结束的有 5 份时回 too_many_published；过了截止的不占名额（输出 2）", () => {
        for (let index = 0; index < 4; index += 1) published();
        published({closesAt: at(NOW + DAY)});
        const sixth = store.create(content(), 5000, NOW);
        expect(store.publish(sixth, 1, NOW)).toEqual({kind: "too_many_published"});
        // 一天后那份过了截止、算已结束，名额空出来。
        expect(store.publish(sixth, 1, NOW + DAY + 1000)).toEqual({kind: "published"});
    });
});

describe("截止、关闭与修改", () => {
    it("截止时刻一到按已关闭处理，结束时刻是截止时刻（输出 4）", () => {
        const id = published({closesAt: at(NOW + DAY)});
        const row = store.get(id)!;
        expect(effectiveState(row, NOW + DAY - 1)).toBe("published");
        expect(effectiveState(row, NOW + DAY)).toBe("closed");
        expect(endedAt(row, NOW + DAY)).toBe(NOW + DAY);
        expect(store.close(id, NOW + DAY)).toEqual({kind: "not_published"});
    });

    it("关闭之后结束时刻是关闭的时刻；草稿不能关闭（输出 4）", () => {
        const id = published();
        expect(store.close(id, NOW + 1000)).toEqual({kind: "closed"});
        expect(endedAt(store.get(id)!, NOW + 2000)).toBe(NOW + 1000);
        expect(store.close(store.create(content(), 5000, NOW), NOW)).toEqual({kind: "not_published"});
    });

    it("PATCH：截止时刻晚于此刻、不晚于发布后 90 天；上限不小于已记入的份数（输出 3）", () => {
        const id = published();
        expect(record(id).kind).toBe("accepted");
        expect(record(id).kind).toBe("accepted");
        expect(store.patch(id, {closesAt: at(NOW + 91 * DAY)}, NOW + 1000)).toEqual({kind: "validation_failed", fields: ["closesAt"]});
        expect(store.patch(id, {closesAt: at(NOW)}, NOW + 1000)).toEqual({kind: "validation_failed", fields: ["closesAt"]});
        expect(store.patch(id, {maxResponses: 1}, NOW)).toEqual({kind: "validation_failed", fields: ["maxResponses"]});
        expect(store.patch(id, {closesAt: at(NOW + 90 * DAY), maxResponses: 2}, NOW)).toEqual({kind: "patched"});
        const row = store.get(id)!;
        // 应用取到的那一份里的截止时刻跟着变。
        expect(JSON.parse(row.content).closesAt).toBe(at(NOW + 90 * DAY));
        expect(row.max_responses).toBe(2);
    });
});

describe("记入答卷（protocol 输出 2 到 7、12）", () => {
    it("合格的答卷记入：份数与汇总都加上，汇总每题另记作答份数", () => {
        const id = published();
        expect(record(id, answerBody(id, undefined, {genre: "long", features: ["editor", "agent"], overall: 5, wish: "多一点"})).kind).toBe("accepted");
        expect(record(id, answerBody(id, undefined, {genre: "short", overall: 5})).kind).toBe("accepted");
        const row = store.get(id)!;
        expect(row.response_count).toBe(2);
        expect(store.tally(row)).toEqual([
            {id: "genre", answered: 2, counts: {long: 1, short: 1}},
            {id: "features", answered: 1, counts: {editor: 1, agent: 1, canon: 0}},
            {id: "overall", answered: 2, counts: {"1": 0, "2": 0, "3": 0, "4": 0, "5": 2}},
            {id: "wish", answered: 1, counts: {}},
        ]);
    });

    it("同一个编号再到达是重发：不重复记入，记入的是第一次（输出 3）", () => {
        const id = published();
        const body = answerBody(id);
        expect(record(id, body).kind).toBe("accepted");
        expect(record(id, {...body, answers: {genre: "short", overall: 1}}).kind).toBe("duplicate");
        expect(store.get(id)!.response_count).toBe(1);
    });

    it("草稿与不存在的问卷回 not_found（输出 4）", () => {
        const draft = store.create(content(), 5000, NOW);
        expect(record(draft).kind).toBe("not_found");
        expect(record("nope", answerBody("nope")).kind).toBe("not_found");
    });

    it("问卷结束后新编号得 closed，已记入的编号重发仍得 duplicate（输出 5、12：重发排在已结束之前）", () => {
        const id = published();
        const body = answerBody(id);
        expect(record(id, body).kind).toBe("accepted");
        store.close(id, NOW + 1000);
        expect(record(id, body, NOW + 2000).kind).toBe("duplicate");
        expect(record(id, answerBody(id), NOW + 2000).kind).toBe("closed");
    });

    it("收满后新编号得 full，重发仍得 duplicate；不合格的答卷在收满之后才判（输出 6、12）", () => {
        const id = published({}, 1);
        const body = answerBody(id);
        expect(record(id, body).kind).toBe("accepted");
        expect(record(id, body).kind).toBe("duplicate");
        expect(record(id).kind).toBe("full");
        expect(record(id, answerBody(id, undefined, {genre: "x"})).kind).toBe("full");
    });

    it("不合格的答卷整份拒收，field 是第一处问题（输出 7）", () => {
        const id = published();
        expect(record(id, answerBody(id, undefined, {genre: "long"}))).toEqual({kind: "invalid", field: "answers.overall"});
        expect(store.get(id)!.response_count).toBe(0);
    });

    it("每小时额度在最后判，只判不计；被拒收与重发不用它（site.feedback 输出 12）", () => {
        const id = published();
        let now = NOW;
        const limiter = createRateLimiter({limit: 1, windowMs: 3_600_000, now: () => now});
        const take = (body: ReturnType<typeof answerBody>): RecordOutcome => {
            const outcome = store.record(body, body, now, () => limiter.check("192.0.2.1"));
            if (outcome.kind === "accepted") outcome.countQuota();
            return outcome;
        };
        expect(take(answerBody(id, undefined, {genre: "x", overall: 1})).kind).toBe("invalid");
        const first = answerBody(id);
        expect(take(first).kind).toBe("accepted");
        expect(take(first).kind).toBe("duplicate");
        // 额度用完：不合格的仍得 invalid（先判字段），合格的新答卷得 rate_limited。
        expect(take(answerBody(id, undefined, {genre: "x", overall: 1})).kind).toBe("invalid");
        expect(take(answerBody(id))).toMatchObject({kind: "rate_limited"});
        now += 3_600_000;
        expect(take(answerBody(id)).kind).toBe("accepted");
    });

    it("记入时不提交额度，直到调用方确认（countQuota）", () => {
        const id = published();
        const limiter = createRateLimiter({limit: 1, windowMs: 3_600_000, now: () => NOW});
        const body = answerBody(id);
        const outcome = store.record(body, body, NOW, () => limiter.check("192.0.2.1"));
        expect(outcome.kind).toBe("accepted");
        expect(limiter.check("192.0.2.1").ok).toBe(true);
        if (outcome.kind === "accepted") outcome.countQuota();
        expect(limiter.check("192.0.2.1").ok).toBe(false);
    });

    it("逐份答卷只记服务端日，表里没有按插入递增的行号（不承诺一节：不存到达先后）", () => {
        const id = published();
        record(id);
        expect(() => db.query("SELECT rowid FROM feedback_response").all()).toThrow();
    });
});

describe("删除与清理", () => {
    it("删除一份答卷：汇总与份数都减去它，收满的问卷回到清单里（输出 10、14）", () => {
        const id = published({}, 1);
        const body = answerBody(id);
        record(id, body);
        expect(store.surveysForClients(NOW).map((survey) => survey.id)).toEqual([]);
        expect(store.removeResponse(id, body.responseId)).toEqual({kind: "removed"});
        const row = store.get(id)!;
        expect(row.response_count).toBe(0);
        expect(store.tally(row)[0]).toEqual({id: "genre", answered: 0, counts: {long: 0, short: 0}});
        expect(store.surveysForClients(NOW).map((survey) => survey.id)).toEqual([id]);
        expect(store.removeResponse(id, body.responseId)).toEqual({kind: "not_found"});
        // 同一个编号再交按新的一份处理。
        expect(record(id, body).kind).toBe("accepted");
    });

    it("到期删除只删逐份答卷：汇总与份数不变，记下删除的时刻（输出 9）", () => {
        const id = published({closesAt: at(NOW + DAY)});
        const body = answerBody(id);
        record(id, body);
        const later = NOW + DAY + 7 * DAY;
        expect(store.expired(later - 1, 7).map((row) => row.id)).toEqual([]);
        expect(store.expired(later, 7).map((row) => row.id)).toEqual([id]);
        while (store.purgeBatch(id, 500) > 0);
        store.markResponsesDeleted(id, later);
        const row = store.get(id)!;
        expect({count: row.response_count, deletedAt: row.responses_deleted_at}).toEqual({count: 1, deletedAt: later});
        expect(store.tally(row)[0]).toEqual({id: "genre", answered: 1, counts: {long: 1, short: 0}});
        expect(store.responsesPage(id, Number.MAX_SAFE_INTEGER, 1, 20).total).toBe(0);
        expect(store.removeResponse(id, body.responseId)).toEqual({kind: "not_found"});
        expect(store.expired(later + DAY, 7)).toEqual([]);
    });

    it("删除问卷连同答卷与汇总；之后应用交它得 not_found（输出 5）", () => {
        const id = published();
        record(id);
        expect(store.remove(id)).toEqual({kind: "removed"});
        expect(store.get(id)).toBeNull();
        expect(db.query("SELECT count(*) AS n FROM feedback_tally").get()).toEqual({n: 0});
        expect(record(id).kind).toBe("not_found");
    });

    it("备份副本里没有逐份答卷，问卷与汇总留着（副作用一节）", () => {
        const id = published();
        record(id);
        expect(prepareFeedbackBackupCopy(db)).toBeUndefined();
        expect(db.query("SELECT count(*) AS n FROM feedback_response").get()).toEqual({n: 0});
        expect(store.get(id)!.response_count).toBe(1);
        expect(store.tally(store.get(id)!)[0]!.answered).toBe(1);
    });
});

describe("翻页", () => {
    it("问卷列表按创建倒序；带基准时看不到之后新建的", () => {
        const first = store.create(content(), 5000, NOW);
        const second = store.create(content(), 5000, NOW);
        const anchor = store.listAnchor();
        store.create(content(), 5000, NOW);
        const page = store.listPage(anchor, 1, 20);
        expect({ids: page.rows.map((row) => row.id), total: page.total}).toEqual({ids: [second, first], total: 2});
    });

    it("删掉最新的一份之后，之前的基准仍不早于此刻的基准（基准是分配过的最大序号）", () => {
        store.create(content(), 5000, NOW);
        const latest = store.create(content(), 5000, NOW);
        const anchor = store.listAnchor();
        store.remove(latest);
        expect(store.listAnchor()).toBe(anchor);
    });

    it("逐份答卷按服务端日倒序、同一天按编号；基准日之后的不进结果（输出 8）", () => {
        const id = published();
        record(id, answerBody(id, "b".repeat(22)), NOW);
        record(id, answerBody(id, "a".repeat(22)), NOW);
        record(id, answerBody(id, "c".repeat(22)), NOW + DAY);
        const today = Math.floor(NOW / DAY);
        expect(store.responsesPage(id, today + 1, 1, 20).rows.map((row) => row.response_id[0])).toEqual(["c", "a", "b"]);
        expect(store.responsesPage(id, today, 1, 20).rows.map((row) => row.response_id[0])).toEqual(["a", "b"]);
    });
});
