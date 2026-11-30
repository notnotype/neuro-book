/**
 * 问卷的管理接口（docs/specs/site/feedback.md 输入与前置条件的接口表；w00053 t04 计划 3.4）：列表、新建、读一份、整份替换草稿、发布、
 * 改截止与上限、关闭、删除、汇总、逐份答卷与删除一份。建在接口层的核心上，路径与类型都取反馈合同包的 `./constants`（不带 TypeBox）；
 * 页面只拿 `Result`。失败码的文案归 `feedback`（`failure-text.ts`）。
 *
 * 同 `admin.ts`：不进应用根的上下文，问卷各页用 `createFeedbackAdminApi(useSite().api)` 自己建一份，跟着各页的块走；
 * `forbidden` 与 `unauthenticated` 走统一处理（`site.ts`），这里不声明 `handles`。
 */

import {FEEDBACK_ADMIN_PATHS, FEEDBACK_API_PREFIX} from "@notnotype/nb-site-feedback-contract/constants";
import type {
    CreateSurveyRequest,
    PageQuery,
    PatchSurveyRequest,
    ResponseListResponse,
    SurveyContent,
    SurveyDetail,
    SurveyListResponse,
    SurveyResults,
} from "@notnotype/nb-site-feedback-contract/constants";

import type {ApiCore, Result} from "./core";

/**
 * 没有内容可回的成功（`{}`）。合同包的 `./constants` 只把 `EmptyResponse` 当 schema 的值转出、没有同名的类型，这里照它的形状写一份。
 */
type EmptyResponse = Readonly<Record<string, never>>;

/**
 * `PUT` 的请求体：草稿内容（字段都可以省）加读到的 `revision`。内容取格式规则那一侧的 `SurveyContent`（只读、邀请条件的取值是
 * `string`），与出题页的草稿同一个类型；schema 推出来的 `ReplaceSurveyRequest` 是可写数组与字面量取值，草稿递不进去。
 * 形状一样，服务端照 schema 再判一遍。
 */
export type ReplaceSurveyBody = Partial<SurveyContent> & {readonly revision: number};

export interface FeedbackAdminApi {
    listSurveys(query: PageQuery): Promise<Result<SurveyListResponse>>;
    /** 新建一份草稿（`POST surveys`）；不带内容时得到一份空草稿。成功回新问卷的 `id`。 */
    createSurvey(body?: CreateSurveyRequest): Promise<Result<{readonly id: string}>>;
    getSurvey(id: string): Promise<Result<SurveyDetail>>;
    /** 整份替换草稿（`PUT`）：带读到的 `revision`，成功回新的 `revision`；不是现在的版本时回 `stale_revision`。 */
    replaceSurvey(id: string, body: ReplaceSurveyBody): Promise<Result<{readonly revision: number}>>;
    publishSurvey(id: string, revision: number): Promise<Result<EmptyResponse>>;
    /** 改已发布问卷的截止时刻或答卷上限（`PATCH`），至少给一项。 */
    patchSurvey(id: string, body: PatchSurveyRequest): Promise<Result<EmptyResponse>>;
    closeSurvey(id: string): Promise<Result<EmptyResponse>>;
    deleteSurvey(id: string): Promise<Result<EmptyResponse>>;
    getResults(id: string): Promise<Result<SurveyResults>>;
    listResponses(id: string, query: PageQuery): Promise<Result<ResponseListResponse>>;
    deleteResponse(id: string, responseId: string): Promise<Result<EmptyResponse>>;
}

/** 合同里的路径参数换成值。`id` 是问卷 id（小写字母、数字与连字符），答卷编号是 base64url 的字母表；仍按路径段编码，不信任它们的写法。 */
function at(template: string, params: Readonly<Record<string, string>>): string {
    const filled = template.replace(/:(\w+)/gu, (_match, name: string) => encodeURIComponent(params[name] ?? ""));
    return `${FEEDBACK_API_PREFIX}${filled}`;
}

/** 查询串：没给的参数不写；参数的先后按调用方给的键序（同 `admin.ts`）。 */
function withQuery(path: string, query: PageQuery): string {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined) search.set(key, value);
    const text = search.toString();
    return text === "" ? path : `${path}?${text}`;
}

export function createFeedbackAdminApi(core: ApiCore): FeedbackAdminApi {
    return {
        listSurveys: (query) => core.request<SurveyListResponse>({method: "GET", path: withQuery(at(FEEDBACK_ADMIN_PATHS.surveys, {}), query)}),
        // 空草稿不带请求体（接口表：请求体可以不带）。
        createSurvey: (body) => core.request<{readonly id: string}>({method: "POST", path: at(FEEDBACK_ADMIN_PATHS.surveys, {}), ...(body === undefined ? {} : {body})}),
        getSurvey: (id) => core.request<SurveyDetail>({method: "GET", path: at(FEEDBACK_ADMIN_PATHS.survey, {id})}),
        replaceSurvey: (id, body) => core.request<{readonly revision: number}>({method: "PUT", path: at(FEEDBACK_ADMIN_PATHS.survey, {id}), body}),
        publishSurvey: (id, revision) => core.request<EmptyResponse>({method: "POST", path: at(FEEDBACK_ADMIN_PATHS.publish, {id}), body: {revision}}),
        patchSurvey: (id, body) => core.request<EmptyResponse>({method: "PATCH", path: at(FEEDBACK_ADMIN_PATHS.survey, {id}), body}),
        closeSurvey: (id) => core.request<EmptyResponse>({method: "POST", path: at(FEEDBACK_ADMIN_PATHS.close, {id})}),
        deleteSurvey: (id) => core.request<EmptyResponse>({method: "DELETE", path: at(FEEDBACK_ADMIN_PATHS.survey, {id})}),
        getResults: (id) => core.request<SurveyResults>({method: "GET", path: at(FEEDBACK_ADMIN_PATHS.results, {id})}),
        listResponses: (id, query) => core.request<ResponseListResponse>({method: "GET", path: withQuery(at(FEEDBACK_ADMIN_PATHS.responses, {id}), query)}),
        deleteResponse: (id, responseId) => core.request<EmptyResponse>({method: "DELETE", path: at(FEEDBACK_ADMIN_PATHS.response, {id, responseId})}),
    };
}
