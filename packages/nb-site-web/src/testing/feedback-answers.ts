/**
 * 组件测试里问卷各页的数据与一个按内存里的问卷回答的假接口（`feedbackHandlers`）。类型都取反馈合同包，写错形状类型检查不过。
 * 浏览器场景另有一份（`e2e/fixtures/feedback.ts` 与 `e2e/fake-api.ts` 的反馈部分），两边各自准备数据，页面不导入任何一份。
 *
 * 假接口照 `site.feedback` 的接口表：`PUT` 核对 `revision`（不是现在的版本回 `stale_revision`，不是草稿回 `not_draft`），发布核对
 * 状态、`revision` 与已发布的份数，`PATCH` 与关闭只收发布中的（否则 `not_published`），删除一份答卷后份数与汇总跟着减。
 * 只做页面用得到的部分；规则的全集在服务端与合同测试里。
 *
 * 只给测试导入；产品代码不导入它，所以不进构建产物。
 */

import {FEEDBACK_ADMIN_PATHS, FEEDBACK_API_PREFIX, MAX_PUBLISHED} from "@notnotype/nb-site-feedback-contract/constants";
import type {
    AdminErrorBody,
    AdminResponseItem,
    AdminSurveyItem,
    ResponseListResponse,
    SurveyDetail,
    SurveyListResponse,
    SurveyResults,
} from "@notnotype/nb-site-feedback-contract/constants";

import type {Handler} from "./site-harness";

/** 与 `site-harness.ts` 的 `NOW` 同一刻；这里不导入它，免得两个装置文件互相导入。 */
const NOW = Date.parse("2026-11-26T10:00:00Z");
const DAY_MS = 86_400_000;

/** 用例里服务端回的基准。 */
export const FEEDBACK_ANCHOR = "d20261126";

const at = (template: string, params: Readonly<Record<string, string>> = {}): string =>
    `${FEEDBACK_API_PREFIX}${template.replace(/:(\w+)/gu, (_match, name: string) => params[name] ?? "")}`;

export const FEEDBACK_URLS = {
    surveys: at(FEEDBACK_ADMIN_PATHS.surveys),
    survey: (id: string) => at(FEEDBACK_ADMIN_PATHS.survey, {id}),
    publish: (id: string) => at(FEEDBACK_ADMIN_PATHS.publish, {id}),
    close: (id: string) => at(FEEDBACK_ADMIN_PATHS.close, {id}),
    results: (id: string) => at(FEEDBACK_ADMIN_PATHS.results, {id}),
    responses: (id: string) => at(FEEDBACK_ADMIN_PATHS.responses, {id}),
    response: (id: string, responseId: string) => at(FEEDBACK_ADMIN_PATHS.response, {id, responseId}),
} as const;

/** 协议写法的截止时刻（到秒的 UTC）：`NOW` 之后 `days` 天。 */
export function closesAfter(days: number): string {
    return `${new Date(NOW + days * DAY_MS).toISOString().slice(0, 19)}Z`;
}

/** 管理接口的时刻（带毫秒的 ISO）：`NOW` 加 `days` 天。 */
export function isoAfter(days: number): string {
    return new Date(NOW + days * DAY_MS).toISOString();
}

/** 失败的回答，错误体按合同包的类型写。 */
export function feedbackFailure(body: AdminErrorBody, status: number): Response {
    return Response.json(body, {status});
}

/**
 * 一份合发布规则的问卷：单选（o1 到 o3）、评分、选答的文字题，截止在 30 天后。`overrides` 换掉其中几项（状态、内容、份数……）。
 */
export function surveyDetail(id: string, overrides: Partial<SurveyDetail> = {}): SurveyDetail {
    return {
        id,
        title: "写作习惯小调查",
        intro: "三道题，一分钟。",
        closesAt: closesAfter(30),
        audience: {},
        questions: [
            {id: "q1", kind: "single", prompt: "你现在主要写什么？", required: true, options: [{id: "o1", label: "长篇"}, {id: "o2", label: "短篇"}, {id: "o3", label: "同人"}]},
            {id: "q2", kind: "rating", prompt: "编辑器顺手吗？", required: true, lowLabel: "很不顺手", highLabel: "很顺手"},
            {id: "q3", kind: "text", prompt: "还想要什么？", required: false, maxLength: 500},
        ],
        state: "draft",
        revision: 3,
        createdAt: isoAfter(-10),
        publishedAt: null,
        endedAt: null,
        responseCount: 0,
        maxResponses: 5000,
        publishedActive: 1,
        responsesDeletedAt: null,
        responsesRetainUntil: null,
        ...overrides,
    };
}

/** 已发布的那一份：发布于 5 天前。 */
export function publishedDetail(id: string, overrides: Partial<SurveyDetail> = {}): SurveyDetail {
    return surveyDetail(id, {state: "published", publishedAt: isoAfter(-5), ...overrides});
}

export function surveyItem(detail: SurveyDetail): AdminSurveyItem {
    const {id, title, state, createdAt, publishedAt, closesAt, endedAt, responseCount, maxResponses} = detail;
    return {id, title, state, createdAt, publishedAt, closesAt, endedAt, responseCount, maxResponses};
}

/** 一份答卷。`index` 决定编号与日期（编号要合 22 到 64 个字符的写法）。 */
export function responseItem(index: number, answers: AdminResponseItem["answers"], overrides: Partial<AdminResponseItem> = {}): AdminResponseItem {
    return {
        responseId: `resp${String(index).padStart(18, "0")}`,
        day: "2026-11-25",
        answers,
        environment: {appVersion: "0.19.0", channel: "stable", form: "desktop", os: "windows", locale: "zh-CN"},
        ...overrides,
    };
}

/** 按答卷算的汇总：选择题按选项数，评分按分数，文字题只数作答的份数。 */
export function resultsOf(detail: SurveyDetail, responses: readonly AdminResponseItem[]): SurveyResults {
    return {
        responseCount: responses.length,
        questions: detail.questions.map((question) => {
            const counts: Record<string, number> = {};
            let answered = 0;
            for (const response of responses) {
                if (!Object.hasOwn(response.answers, question.id)) continue;
                const answer = response.answers[question.id];
                answered += 1;
                if (question.kind === "text") continue;
                for (const value of Array.isArray(answer) ? answer : [String(answer)]) counts[value] = (counts[value] ?? 0) + 1;
            }
            return {id: question.id, answered, counts};
        }),
    };
}

/** 假接口里的一份问卷：详情与答卷都可改，汇总按答卷现算。`deleted` 之后各个地址都回 `not_found`。 */
export interface FakeSurvey {
    detail: SurveyDetail;
    responses: AdminResponseItem[];
    deleted?: boolean;
}

export interface FeedbackServer {
    readonly surveys: FakeSurvey[];
    /** 列表里的已发布份数之外，另算进 `publishedActive` 的份数（满 5 份的用例用）。 */
    otherPublished: number;
}

function publishedActive(server: FeedbackServer): number {
    return server.otherPublished + server.surveys.filter((survey) => survey.deleted !== true && survey.detail.state === "published" && survey.detail.endedAt === null).length;
}

function pageOf<Item>(items: readonly Item[], query: URLSearchParams): {items: Item[]; total: number; page: number; pageSize: number; anchor: string} {
    const page = Number(query.get("page") ?? "1");
    const pageSize = Number(query.get("pageSize") ?? "20");
    return {items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pageSize, anchor: FEEDBACK_ANCHOR};
}

const NOT_FOUND = (): Response => feedbackFailure({error: {code: "not_found"}}, 404);
const NOT_PUBLISHED = (): Response => feedbackFailure({error: {code: "not_published"}}, 409);

/**
 * 按 `server` 里的问卷回答的处理器：列表、每份的读、`PUT`、发布、`PATCH`、关闭、删除、汇总、逐份答卷与删除一份。
 * 用例可以在展开之后覆盖其中某个键（让它失败、先不回答）。
 */
export function feedbackHandlers(server: FeedbackServer): Record<string, Handler> {
    const handlers: Record<string, Handler> = {
        [`GET ${FEEDBACK_URLS.surveys}`]: (_body, _server, query) =>
            Response.json({
                ...pageOf(server.surveys.filter((survey) => survey.deleted !== true).map((survey) => surveyItem(survey.detail)), query),
                counts: {publishedActive: publishedActive(server)},
            } satisfies SurveyListResponse),
    };
    for (const survey of server.surveys) {
        const id = survey.detail.id;
        const live = (answer: () => Response): Handler => () => (survey.deleted === true ? NOT_FOUND() : answer());
        handlers[`GET ${FEEDBACK_URLS.survey(id)}`] = live(() => Response.json({...survey.detail, publishedActive: publishedActive(server)} satisfies SurveyDetail));
        handlers[`PUT ${FEEDBACK_URLS.survey(id)}`] = (body) => {
            if (survey.deleted === true) return NOT_FOUND();
            if (survey.detail.state !== "draft") return feedbackFailure({error: {code: "not_draft"}}, 409);
            const {revision, ...content} = body as {revision: number} & Partial<SurveyDetail>;
            if (revision !== survey.detail.revision) return feedbackFailure({error: {code: "stale_revision"}}, 409);
            survey.detail = {...survey.detail, ...content, revision: revision + 1};
            return Response.json({revision: survey.detail.revision});
        };
        handlers[`POST ${FEEDBACK_URLS.publish(id)}`] = (body) => {
            if (survey.deleted === true) return NOT_FOUND();
            if (survey.detail.state !== "draft") return feedbackFailure({error: {code: "not_draft"}}, 409);
            if ((body as {revision: number}).revision !== survey.detail.revision) return feedbackFailure({error: {code: "stale_revision"}}, 409);
            if (publishedActive(server) >= MAX_PUBLISHED) return feedbackFailure({error: {code: "too_many_published"}}, 409);
            survey.detail = {...survey.detail, state: "published", publishedAt: new Date(NOW).toISOString()};
            return Response.json({});
        };
        handlers[`PATCH ${FEEDBACK_URLS.survey(id)}`] = (body) => {
            if (survey.deleted === true) return NOT_FOUND();
            if (survey.detail.state !== "published") return NOT_PUBLISHED();
            survey.detail = {...survey.detail, ...(body as Pick<Partial<SurveyDetail>, "closesAt" | "maxResponses">)};
            return Response.json({});
        };
        handlers[`POST ${FEEDBACK_URLS.close(id)}`] = live(() => {
            if (survey.detail.state !== "published") return NOT_PUBLISHED();
            survey.detail = {...survey.detail, state: "closed", endedAt: new Date(NOW).toISOString(), responsesRetainUntil: isoAfter(180)};
            return Response.json({});
        });
        handlers[`DELETE ${FEEDBACK_URLS.survey(id)}`] = live(() => {
            survey.deleted = true;
            return Response.json({});
        });
        handlers[`GET ${FEEDBACK_URLS.results(id)}`] = live(() => Response.json(resultsOf(survey.detail, survey.responses) satisfies SurveyResults));
        handlers[`GET ${FEEDBACK_URLS.responses(id)}`] = (_body, _server, query) => {
            if (survey.deleted === true) return NOT_FOUND();
            const deleted = survey.detail.responsesDeletedAt;
            return Response.json({...pageOf(deleted === null ? survey.responses : [], query), responsesDeletedAt: deleted} satisfies ResponseListResponse);
        };
        for (const response of survey.responses) {
            handlers[`DELETE ${FEEDBACK_URLS.response(id, response.responseId)}`] = () => {
                const index = survey.responses.findIndex((entry) => entry.responseId === response.responseId);
                if (survey.deleted === true || index < 0) return NOT_FOUND();
                survey.responses.splice(index, 1);
                survey.detail = {...survey.detail, responseCount: survey.responses.length};
                return Response.json({});
            };
        }
    }
    return handlers;
}

/** 管理员打开问卷列表、用例又不在乎列表时，装置回的空列表（`site-harness.ts`）。 */
export const EMPTY_SURVEY_LIST: SurveyListResponse = {items: [], total: 0, page: 1, pageSize: 20, anchor: FEEDBACK_ANCHOR, counts: {publishedActive: 0}};
