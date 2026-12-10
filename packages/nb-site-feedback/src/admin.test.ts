/**
 * 管理接口里问身份的两句（docs/specs/site/feedback.md 输出 1）：账号模块不可用时回 `unavailable`、不当作匿名放行；
 * 改状态的操作在写入之前再问一次身份。经 HTTP 的黑盒用例在 `nb-site-contract-tests/src/feedback-admin.test.ts`，
 * 那里没法让账号库不可读、也没法在两次问身份之间插入动作，所以这两句在这里测。
 *
 * 模块用真实的 `createFeedbackModule`、真的 SQLite 文件。问身份的实现是测试给的：入口交给模块的 `whoami` 是
 * `(request) => Promise<Response>`（`ModuleContext.whoami`，回账号模块原样的回答，或 503 `unavailable`），
 * 这里按“第几次被问”给出预设的回答，类型与它相同；预设之外的次数沿用最后一条。
 */

import type {Database} from "bun:sqlite";
import {afterEach, beforeEach, describe, expect, it} from "bun:test";

import {FEEDBACK_ADMIN_PATHS} from "@notnotype/nb-site-feedback-contract";

import {createFeedbackModule, DEFAULT_FEEDBACK_CONFIG, type FeedbackLog, type FeedbackModule} from "./index";
import {createFeedbackStore, type FeedbackStore} from "./store";
import {createTestDbRoot, type TestDbRoot} from "./testing/db";
import {answerBody, content, NOW} from "./testing/samples";

const SITE_ORIGIN = "https://site.example";

type WhoamiAnswer = () => Response;

const admin: WhoamiAnswer = () => Response.json({state: "authenticated", user: {id: "u1", username: "root", role: "admin"}});
const ordinaryUser: WhoamiAnswer = () => Response.json({state: "authenticated", user: {id: "u2", username: "writer", role: "user"}});
const anonymous: WhoamiAnswer = () => Response.json({state: "anonymous"});
/** 账号模块读不了账号库、或入口的转接没接上（`nb-site-server/src/whoami.ts`）时的回答。 */
const accountsDown: WhoamiAnswer = () => Response.json({error: {code: "unavailable"}}, {status: 503});

/** 账号模块这一侧的各种“读不懂”：状态码是 200，但内容不是 `site.accounts` 输出 7 写的两种形状。 */
const UNREADABLE: readonly [string, WhoamiAnswer][] = [
    ["200 但不是 JSON", () => new Response("<html>bad gateway</html>", {status: 200, headers: {"content-type": "text/html"}})],
    ["200 但是 JSON 的 null", () => Response.json(null)],
    ["200 但没有 state", () => Response.json({})],
    ["200 但 state 不认识", () => Response.json({state: "weird"})],
    ["authenticated 却没有 user", () => Response.json({state: "authenticated"})],
    ["500", () => new Response("boom", {status: 500})],
];

let root: TestDbRoot;
let db: Database;
let store: FeedbackStore;
let module: FeedbackModule;
/** 每次被问身份记一笔（按顺序）；`plan` 是第几次问给什么。 */
let asked: number;
let plan: readonly WhoamiAnswer[];

const log: FeedbackLog = {info: () => undefined, warn: () => undefined, error: () => undefined};

beforeEach(async () => {
    root = await createTestDbRoot("admin");
    db = root.open();
    store = createFeedbackStore(db);
    asked = 0;
    plan = [admin];
    module = createFeedbackModule({
        db,
        config: {...DEFAULT_FEEDBACK_CONFIG, retentionDays: 180, surveysLimit: 1000, postLimit: 1000, submitLimit: 1000, defaultMaxResponses: 5000},
        log,
        siteUrl: SITE_ORIGIN,
        clock: {now: () => NOW},
        jobs: {register: () => undefined},
        clientAddress: () => "198.51.100.1",
        whoami: async () => {
            const answer = plan[Math.min(asked, plan.length - 1)]!;
            asked += 1;
            return answer();
        },
    });
});

afterEach(async () => {
    await module.close();
    await root.cleanup();
});

function surveyCount(): number {
    return db.query<{found: number}, []>("SELECT count(*) AS found FROM feedback_survey").get()!.found;
}

function call(method: string, path: string, body?: unknown): Promise<Response> {
    const headers = new Headers({Origin: SITE_ORIGIN});
    if (body !== undefined) headers.set("Content-Type", "application/json");
    return Promise.resolve(module.site.request(path, {method, headers, ...(body === undefined ? {} : {body: JSON.stringify(body)})}));
}

async function errorCode(response: Response): Promise<string> {
    return ((await response.json()) as {error: {code: string}}).error.code;
}

describe("账号模块不可用时管理接口回 unavailable（输出 1）", () => {
    const cases: readonly [string, WhoamiAnswer][] = [["503 unavailable", accountsDown], ...UNREADABLE];

    for (const [name, answer] of cases) {
        it(`问身份的回答是${name}：读与写都回 503 unavailable，不放行`, async () => {
            plan = [answer];
            const read = await call("GET", FEEDBACK_ADMIN_PATHS.surveys);
            expect({status: read.status, code: await errorCode(read)}).toEqual({status: 503, code: "unavailable"});
            // 写：请求体合格，若被当作匿名或管理员放行就会建出一份草稿。
            const write = await call("POST", FEEDBACK_ADMIN_PATHS.surveys, content());
            expect({status: write.status, code: await errorCode(write)}).toEqual({status: 503, code: "unavailable"});
            expect(write.headers.get("cache-control")).toBe("no-store");
            expect(surveyCount()).toBe(0);
        });
    }

    it("匿名与普通用户照常分别回 unauthenticated 与 forbidden，不与 unavailable 混", async () => {
        plan = [anonymous];
        expect(await errorCode(await call("GET", FEEDBACK_ADMIN_PATHS.surveys))).toBe("unauthenticated");
        plan = [ordinaryUser];
        expect(await errorCode(await call("GET", FEEDBACK_ADMIN_PATHS.surveys))).toBe("forbidden");
    });
});

describe("改状态的操作在写入之前再问一次身份（输出 1）", () => {
    /** 发布并记入一份答卷的问卷，供每条写路由有东西可写。 */
    function seed(): {id: string; responseId: string} {
        const id = store.create(content(), 5000, NOW);
        store.publish(id, 1, NOW);
        const body = answerBody(id);
        const outcome = store.record({surveyId: id, responseId: body.responseId}, body, NOW, () => ({ok: true as const, commit: () => undefined}));
        expect(outcome.kind).toBe("accepted");
        return {id, responseId: body.responseId};
    }

    /** 七个改状态的路由：请求，与“库里没被动过”的快照。 */
    function writes(id: string, responseId: string): readonly {name: string; send: () => Promise<Response>}[] {
        const path = (key: keyof typeof FEEDBACK_ADMIN_PATHS): string => FEEDBACK_ADMIN_PATHS[key].replace(":id", id).replace(":responseId", responseId);
        // 每条都是合格的请求：若第二次问身份没拦住，就会改动上面的问卷或答卷。
        const draft = store.create(content(), 5000, NOW);
        // 发布与整份替换各用一份草稿：前者成功之后后者的版本号就对不上了。
        const toPublish = store.create(content(), 5000, NOW);
        return [
            {name: "新建草稿", send: () => call("POST", path("surveys"), content())},
            {name: "整份替换草稿", send: () => call("PUT", FEEDBACK_ADMIN_PATHS.survey.replace(":id", draft), {...content({title: "改过"}), revision: 1})},
            {name: "发布", send: () => call("POST", path("publish").replace(id, toPublish), {revision: 1})},
            {name: "改截止与上限", send: () => call("PATCH", path("survey"), {maxResponses: 4000})},
            {name: "关闭", send: () => call("POST", path("close"))},
            {name: "删除答卷", send: () => call("DELETE", path("response"))},
            {name: "删除问卷", send: () => call("DELETE", path("survey"))},
        ];
    }

    function snapshot(): unknown {
        return {
            surveys: db.query("SELECT id, state, revision, max_responses, response_count, content FROM feedback_survey ORDER BY id").all(),
            responses: db.query("SELECT survey_id, response_id FROM feedback_response ORDER BY response_id").all(),
        };
    }

    for (const [becomes, answer, code, status] of [
        ["普通用户", ordinaryUser, "forbidden", 403],
        ["匿名", anonymous, "unauthenticated", 401],
        ["账号模块不可用", accountsDown, "unavailable", 503],
    ] as const) {
        it(`第一次问是管理员、写入前再问时是${becomes}：七个改状态的路由都不写`, async () => {
            const {id, responseId} = seed();
            const routes = writes(id, responseId);
            for (const route of routes) {
                const before = snapshot();
                asked = 0;
                plan = [admin, answer];
                const response = await route.send();
                expect({route: route.name, status: response.status, code: await errorCode(response)}).toEqual({route: route.name, status, code});
                // 确实问了两次：第一次过了门、第二次在写入之前。
                expect({route: route.name, asked}).toEqual({route: route.name, asked: 2});
                expect({route: route.name, same: snapshot()}).toEqual({route: route.name, same: before});
            }
        });
    }

    it("两次问都是管理员时照常写入（对照：上面的不写不是因为请求本身不合格）", async () => {
        const {id, responseId} = seed();
        for (const route of writes(id, responseId)) {
            asked = 0;
            plan = [admin];
            const response = await route.send();
            expect({route: route.name, status: response.status}).toEqual({route: route.name, status: 200});
            expect({route: route.name, asked}).toEqual({route: route.name, asked: 2});
        }
        // 最后两个是删答卷与删问卷：问卷已没有。
        expect(store.get(id)).toBeNull();
    });

    it("读请求只问一次身份", async () => {
        plan = [admin];
        const response = await call("GET", FEEDBACK_ADMIN_PATHS.surveys);
        expect({status: response.status, asked}).toEqual({status: 200, asked: 1});
    });
});
