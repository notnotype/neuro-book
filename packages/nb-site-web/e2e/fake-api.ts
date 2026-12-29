/**
 * 假接口（t10 计划 3.10）：`page.route` 截下页面发往 `/api/` 的请求，按合同的形状回答，数据取 `fixtures/`。
 * 会话像 Cookie 那样记在这里：登录、注册成功时建起，登出时结束，`whoami`、`me` 按它回答。没准备的请求记进 `unexpected`，用例结束时断言为空，
 * 免得页面多发了请求而场景照样通过。各片接上新接口时在 `answer` 里加一支，不另写一份。
 *
 * 看板的接口（统计模块的查询接口）按路径连同查询串回答（`dashboard`），只答管理员的会话；数据取 `fixtures/dashboard.ts`。
 * 管理接口（`site.admin`）也只答管理员的会话：五个列表按查询参数从整张表里筛、切页，处置改表里的那一条，下一次 `GET` 按改过的回答。
 *
 * 反馈模块的管理接口（`site.feedback`，问卷三页用）也只答管理员的会话：问卷记在 `surveys` 里，新建、保存、发布、关闭、改上限、删除都改它，
 * 下一次 `GET` 按改过的回答。每个回应与每个请求体都按合同包的 schema 核对，对不上记进 `contractViolations`（用例结束时断言为空）。
 * 同一个模块的报告、反馈与用量接口（“Agent 的报告”“用户反馈”两页用，`inboxRoute`）记在 `reports`、`messages` 里：筛选、分页、汇总、批量与单份删除、
 * 改已读都改它，查询串也按合同包的查询 schema 核对；数据在 `fixtures/reports-messages.ts`。
 *
 * 授权确认页的两个接口按 `oauth` 回答；浏览器整页去授权端点（登录续接的继续地址）时回一页写着“授权端点”的 HTML，记进 `authorizeVisits`。
 */

import {IDENTITY_API_PREFIX, IDENTITY_PATHS, OAUTH_ENDPOINT_PATHS, SOCIAL_PROVIDERS, identityPath} from "@notnotype/nb-site-identity-contract";
import type {
    AdminInviteCodeItem,
    AdminUserItem,
    AuditItem,
    ConsentRequest,
    ConsentResponse,
    CreateOAuthClientRequest,
    ErrorBody,
    GrantItem,
    IdentityItem,
    InviteCodeItem,
    LoginRequest,
    MeResponse,
    MetaResponse,
    OAuthClientItem,
    OAuthDecisionRequest,
    PatchMeRequest,
    PatchOAuthClientRequest,
    RegisterRequest,
    RegistrationCodeItem,
    SessionItem,
    SocialProvider,
    SocialStartRequest,
} from "@notnotype/nb-site-identity-contract";
import {
    AdminErrorBody,
    CLOSES_WITHIN_DAYS,
    CreateSurveyRequest,
    CreateSurveyResponse,
    DeleteReportsRequest,
    DeleteReportsResponse,
    EmptyResponse,
    FEEDBACK_ADMIN_PATHS,
    FEEDBACK_API_PREFIX,
    MAX_PUBLISHED,
    MessageListResponse,
    MessageQuery,
    PatchMessageRequest,
    PatchSurveyRequest,
    PublishSurveyRequest,
    REPORT_EXPORT_LIMIT,
    ReplaceSurveyRequest,
    ReplaceSurveyResponse,
    ReportExportResponse,
    ReportListResponse,
    ReportQuery,
    ReportSummary,
    ReportSummaryQuery,
    ResponseListResponse,
    SurveyDetail,
    SurveyListResponse,
    SurveyResults,
    UsageResponse,
    draftContent,
    surveyIssues,
} from "@notnotype/nb-site-feedback-contract";
import type {AdminMessageItem, AdminReportItem, AdminSurveyItem, SurveyContent} from "@notnotype/nb-site-feedback-contract";
import {TELEMETRY_API_PREFIX} from "@notnotype/nb-site-telemetry-contract";
import type {BrowserContext, Page, Route} from "@playwright/test";
import type {TSchema} from "typebox";
import {Value} from "typebox/value";

import {DASHBOARD_REQUESTS} from "../src/pages/admin/dashboard/source";
import {
    dashboardActive,
    dashboardEmpty,
    dashboardOnline,
    dashboardProblems,
    dashboardRetention,
    dashboardSystems,
    dashboardOverview,
    dashboardVersions,
} from "./fixtures/dashboard";

import {feedbackSurveys} from "./fixtures/feedback";
import type {FakeSurvey} from "./fixtures/feedback";
import {TABLE_LIMITS, feedbackMessages, feedbackReports} from "./fixtures/reports-messages";
import {
    adminInviteCodeItems,
    adminMe,
    adminUserItems,
    anonymousWhoami,
    auditItems,
    grantList,
    identityList,
    inviteCodeList,
    meta,
    oauthAllowed,
    oauthAuthorization,
    oauthClientItems,
    oauthDenied,
    registerResponse,
    registrationCodeItems,
    resetPasswordResponse,
    rotateSecretResponse,
    selfForbidden,
    sessionList,
    socialStartResponse,
    unauthenticated,
    userLogin,
    userMe,
} from "./fixtures/identity";

export interface FakeAnswer {
    readonly status: number;
    readonly body: unknown;
    readonly headers?: Readonly<Record<string, string>>;
}

export type FakeRole = "user" | "admin";

export interface FakeIdentity {
    /** 浏览器带着的会话；`undefined` 是匿名。 */
    session: FakeRole | undefined;
    /** 会话还缺同意（`me` 的 `consentRequired`，只对普通用户的会话）。 */
    consentRequired: boolean;
    /** 普通用户会话的 `me`（`consentRequired` 另由上一项决定）。账号页改资料、设密码时跟着改。 */
    me: MeResponse;
    /** 账号页的四份列表；结束会话、解绑、生成与停用邀请码、撤销授权时跟着改，下一次 `GET` 按改过的回答。 */
    sessions: SessionItem[];
    identities: IdentityItem[];
    invites: InviteCodeItem[];
    grants: GrantItem[];
    /** 改资料的回答。缺省是成功：把请求体并进 `me`。 */
    patchMe: (body: PatchMeRequest, fake: FakeIdentity) => FakeAnswer;
    /** 解绑的回答。缺省是成功：从列表里去掉。 */
    unlink: (id: number, fake: FakeIdentity) => FakeAnswer;
    /** `GET meta` 的回答。 */
    meta: MetaResponse;
    /** 设了就等它完成再答 `GET meta`：`meta` 晚到的场景。 */
    metaArrives: Promise<void> | undefined;
    /** 登录请求的回答。缺省是成功，以普通用户登录。 */
    login: (body: LoginRequest, fake: FakeIdentity) => FakeAnswer;
    /** 注册请求的回答。缺省是成功，建起普通用户的会话。 */
    register: (body: RegisterRequest, fake: FakeIdentity) => FakeAnswer;
    /** 社交发起的回答。缺省回上游地址。 */
    socialStart: (provider: SocialProvider, body: SocialStartRequest, fake: FakeIdentity) => FakeAnswer;
    /** 收到的登录请求体，按先后。 */
    readonly logins: LoginRequest[];
    readonly registers: RegisterRequest[];
    readonly consents: ConsentRequest[];
    readonly socialStarts: {readonly provider: SocialProvider; readonly body: SocialStartRequest}[];
    /** 账号页发出的改动请求（不含读列表），`方法 路径` 与请求体，按先后。 */
    readonly accountChanges: {readonly request: string; readonly body: unknown}[];
    /**
     * 看板的接口的回答，`path` 连同查询串（`/api/telemetry/v1/series/active?days=28`）；回 `undefined` 记为没准备的请求。
     * 缺省按 `fixtures/dashboard.ts` 回答（`dashboardSucceeds`）。只在管理员的会话里调用：别的会话由假接口先回 401、403。
     */
    dashboard: (path: string, fake: FakeIdentity) => FakeAnswer | Promise<FakeAnswer> | undefined;
    /** 看板发出的请求（路径连同查询串），按先后。 */
    readonly dashboardRequests: string[];
    /** 管理面板的五张表；处置、发放与登记跟着改。缺省是 `fixtures/identity.ts` 的那几份的副本。 */
    adminUsers: AdminUserItem[];
    registrationCodes: RegistrationCodeItem[];
    adminInvites: AdminInviteCodeItem[];
    audit: AuditItem[];
    oauthClients: OAuthClientItem[];
    /**
     * 管理接口的回答先问它（`request` 是 `方法 路径`，不带查询串）：回 `undefined` 时照表回答。用例在这里让某个处置失败、让列表晚到。
     */
    admin: (request: string, fake: FakeIdentity) => FakeAnswer | Promise<FakeAnswer> | undefined;
    /** 管理接口收到的请求（`方法 路径` 连同查询串）与请求体，按先后。 */
    readonly adminRequests: {readonly request: string; readonly body: unknown}[];
    /**
     * 授权确认页两个接口的回答（`request` 是 `GET` 时查询串里的标识或 `POST` 请求体里的那个）。缺省是 `oauthSucceeds`：取数回
     * `fixtures/identity.ts` 的那次请求，同意、拒绝回各自的跳回地址。只在有会话时调用。
     */
    oauth: (method: "GET" | "POST", request: string, body: OAuthDecisionRequest | undefined, fake: FakeIdentity) => FakeAnswer;
    /** 授权确认页发出的 `POST`，按先后。 */
    readonly oauthDecisions: OAuthDecisionRequest[];
    /** 浏览器整页去过的授权端点地址（路径连同查询串），按先后。 */
    readonly authorizeVisits: string[];
    /** 反馈模块的问卷（管理面板的问卷三页）；按创建时间倒序，新建的放在最前。缺省是 `fixtures/feedback.ts` 的 `feedbackSurveys()`。 */
    surveys: FakeSurvey[];
    /**
     * 反馈管理接口的回答先问它（`request` 是 `方法 路径`，路径用 `feedbackPath` 拼）：回 `undefined` 时照 `surveys` 回答。用例在这里让保存失败、
     * 把保存拦在半路（返回一个等放行才完成的 Promise，放行后给 `undefined`，请求才按表生效）。
     */
    feedback: (request: string, fake: FakeIdentity) => FakeAnswer | Promise<FakeAnswer | undefined> | undefined;
    /** 反馈管理接口收到的请求（`方法 路径` 连同查询串）与请求体，按先后。 */
    readonly feedbackRequests: {readonly request: string; readonly body: unknown}[];
    /** `PUT` 保存的同时在途数：假接口收到到答复之间算在途；`max` 大于 1 说明页面没有把保存排成队。 */
    readonly feedbackPuts: {inFlight: number; max: number};
    /** 新建过几份问卷（给新问卷编号）。 */
    createdSurveys: number;
    /** 反馈模块收到的报告与反馈（管理面板的“Agent 的报告”“用户反馈”两页）；缺省是 `fixtures/reports-messages.ts` 的副本。删除、改已读跟着改。 */
    reports: AdminReportItem[];
    messages: AdminMessageItem[];
    /** 请求体或回应对不上合同包的 schema 的记录（`方法 路径：原因`）。 */
    readonly contractViolations: string[];
    /** 没准备的请求（`方法 路径`）。 */
    readonly unexpected: string[];
}

const path = (relative: string): string => `${IDENTITY_API_PREFIX}${relative}`;

/** 登录成功：建起会话。 */
export function loginSucceeds(role: FakeRole): FakeIdentity["login"] {
    return (_body, fake) => {
        fake.session = role;
        const user = role === "admin" ? {...userLogin.user, id: adminMe.id, username: adminMe.username, displayName: adminMe.displayName, role: adminMe.role} : userLogin.user;
        return {status: 200, body: {user}};
    };
}

/** 请求失败，回这个错误体；登录、注册、社交发起都能用。 */
export function fails(status: number, body: ErrorBody, headers?: Readonly<Record<string, string>>): () => FakeAnswer {
    return () => ({status, body, ...(headers === undefined ? {} : {headers})});
}

/** 登录失败，回这个错误体。 */
export const loginFails: (status: number, body: ErrorBody, headers?: Readonly<Record<string, string>>) => FakeIdentity["login"] = fails;

/** 注册成功：建起普通用户的会话（新账号的同意已交齐）。 */
export function registerSucceeds(): FakeIdentity["register"] {
    return (_body, fake) => {
        fake.session = "user";
        fake.consentRequired = false;
        return {status: 200, body: registerResponse};
    };
}

const SOCIAL_START = new Map(SOCIAL_PROVIDERS.map((provider) => [path(identityPath.socialStart(provider)), provider]));

/** 改资料成功：请求体并进 `me`，回新的 `me`。 */
export function patchMeSucceeds(): FakeIdentity["patchMe"] {
    return (body, fake) => {
        fake.me = {...fake.me, ...body} as MeResponse;
        return {status: 200, body: fake.me};
    };
}

/** 解绑成功：从列表里去掉。 */
export function unlinkSucceeds(): FakeIdentity["unlink"] {
    return (id, fake) => {
        fake.identities = fake.identities.filter((item) => item.id !== id);
        return {status: 200, body: {}};
    };
}

const notFound = {status: 404, body: {error: {code: "not_found"}} satisfies ErrorBody};

/** 授权确认页的接口照常回答：取数回那次请求，同意与拒绝回各自的跳回地址。 */
export function oauthSucceeds(): FakeIdentity["oauth"] {
    return (method, _request, body) => (method === "GET" ? {status: 200, body: oauthAuthorization} : {status: 200, body: body?.accept === true ? oauthAllowed : oauthDenied});
}

/** 看板每条请求的路径与它的回答：统计合同包的响应形状（数据取 `fixtures/dashboard.ts`）。 */
export const DASHBOARD_BODIES: ReadonlyMap<string, unknown> = new Map<string, unknown>([
    [DASHBOARD_REQUESTS.today, dashboardOverview],
    [DASHBOARD_REQUESTS.active(7), dashboardActive[7]],
    [DASHBOARD_REQUESTS.active(28), dashboardActive[28]],
    [DASHBOARD_REQUESTS.active(90), dashboardActive[90]],
    [DASHBOARD_REQUESTS.online, dashboardOnline],
    [DASHBOARD_REQUESTS.breakdown("version"), dashboardVersions],
    [DASHBOARD_REQUESTS.breakdown("os"), dashboardSystems],
    [DASHBOARD_REQUESTS.retention, dashboardRetention],
    [DASHBOARD_REQUESTS.problems, dashboardProblems],
]);

/** 还没有任何上报的看板。 */
export const EMPTY_DASHBOARD_BODIES: ReadonlyMap<string, unknown> = new Map<string, unknown>([
    [DASHBOARD_REQUESTS.today, dashboardEmpty.overview],
    [DASHBOARD_REQUESTS.active(7), dashboardEmpty.active],
    [DASHBOARD_REQUESTS.active(28), dashboardEmpty.active],
    [DASHBOARD_REQUESTS.active(90), dashboardEmpty.active],
    [DASHBOARD_REQUESTS.online, dashboardEmpty.online],
    [DASHBOARD_REQUESTS.breakdown("version"), dashboardEmpty.versions],
    [DASHBOARD_REQUESTS.breakdown("os"), dashboardEmpty.systems],
    [DASHBOARD_REQUESTS.retention, dashboardEmpty.retention],
    [DASHBOARD_REQUESTS.problems, dashboardEmpty.problems],
]);

/** 看板的接口按 `bodies` 回答；缺省是 `fixtures/dashboard.ts` 的那一份。 */
export function dashboardSucceeds(bodies: ReadonlyMap<string, unknown> = DASHBOARD_BODIES): FakeIdentity["dashboard"] {
    return (path) => {
        const body = bodies.get(path);
        return body === undefined ? undefined : {status: 200, body};
    };
}

/** 看板的接口要在会话之后判断：统计模块先问身份（`site.telemetry-dashboard` 输出 1）。 */
function answerDashboard(fake: FakeIdentity, path: string): FakeAnswer | Promise<FakeAnswer> | undefined {
    if (fake.session === undefined) return {status: 401, body: unauthenticated};
    if (fake.session !== "admin") return {status: 403, body: {error: {code: "forbidden"}} satisfies ErrorBody};
    fake.dashboardRequests.push(path);
    return fake.dashboard(path, fake);
}

/** 列表的一页（`site.admin` 分页参数表之后一段）：按 `page`、`pageSize` 切，带回请求的基准，没带时给一个。 */
function pageOf<Item>(items: readonly Item[], query: URLSearchParams): {items: Item[]; total: number; page: number; pageSize: number; anchor: string} {
    const page = Number(query.get("page") ?? 1);
    const pageSize = Number(query.get("pageSize") ?? 20);
    return {items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pageSize, anchor: query.get("anchor") ?? "t1764151200000"};
}

const USER_FILTERS: Readonly<Record<string, (user: AdminUserItem) => boolean>> = {
    all: () => true,
    admin: (user) => user.role === "admin",
    banned: (user) => user.banned,
    email_pending: (user) => user.emailPending,
};

const CODE_FILTERS: Readonly<Record<string, (item: RegistrationCodeItem) => boolean>> = {
    all: () => true,
    usable: (item) => item.usable,
    exhausted_or_expired: (item) => !item.disabled && !item.usable,
    disabled: (item) => item.disabled,
};

function countsOf<Item>(items: readonly Item[], filters: Readonly<Record<string, (item: Item) => boolean>>): Record<string, number> {
    return Object.fromEntries(Object.entries(filters).map(([name, matches]) => [name, items.filter(matches).length]));
}

/** 管理接口（`site.admin` 的接口表）。不是管理接口时回 `undefined`。 */
async function answerAdmin(fake: FakeIdentity, method: string, pathname: string, query: URLSearchParams, body: unknown): Promise<FakeAnswer | undefined> {
    if (!pathname.startsWith(path("/admin/"))) return undefined;
    if (fake.session === undefined) return {status: 401, body: unauthenticated};
    if (fake.session !== "admin") return {status: 403, body: {error: {code: "forbidden"}} satisfies ErrorBody};
    const request = `${method} ${pathname}`;
    const search = query.toString();
    fake.adminRequests.push({request: search === "" ? request : `${request}?${search}`, body});
    const override = await fake.admin(request, fake);
    if (override !== undefined) return override;

    if (method === "GET" && pathname === path(IDENTITY_PATHS.adminUsers)) {
        const q = query.get("q")?.toLowerCase() ?? "";
        const searched = fake.adminUsers.filter((user) => q === "" || [user.username, user.displayName, user.email ?? ""].some((value) => value.toLowerCase().startsWith(q)));
        const matches = USER_FILTERS[query.get("filter") ?? "all"] ?? USER_FILTERS.all!;
        return {status: 200, body: {...pageOf(searched.filter(matches), query), counts: countsOf(searched, USER_FILTERS)}};
    }
    if (method === "GET" && pathname === path(IDENTITY_PATHS.adminRegistrationCodes)) {
        const matches = CODE_FILTERS[query.get("filter") ?? "all"] ?? CODE_FILTERS.all!;
        return {status: 200, body: {...pageOf(fake.registrationCodes.filter(matches), query), counts: countsOf(fake.registrationCodes, CODE_FILTERS)}};
    }
    if (method === "GET" && pathname === path(IDENTITY_PATHS.adminInviteCodes)) return {status: 200, body: pageOf(fake.adminInvites, query)};
    if (method === "GET" && pathname === path(IDENTITY_PATHS.adminAudit)) {
        const actor = query.get("actorId");
        const matches = (item: AuditItem): boolean =>
            (actor === null || (actor === "cli" ? item.actor === null : item.actor?.id === Number(actor)))
            && (query.get("targetType") === null || item.target.type === query.get("targetType"))
            && (query.get("targetId") === null || item.target.id === Number(query.get("targetId")))
            && (query.get("action") === null || item.action === query.get("action"));
        return {status: 200, body: pageOf(fake.audit.filter(matches), query)};
    }

    const userAction = new RegExp(`^${path("/admin/users")}/(\\d+)/([a-z-]+)$`, "u").exec(pathname);
    if (method === "POST" && userAction !== null) {
        const id = Number(userAction[1]);
        const index = fake.adminUsers.findIndex((user) => user.id === id);
        if (index < 0) return notFound;
        const action = userAction[2];
        if ((action === "ban" || action === "role") && id === adminMe.id) return {status: 409, body: selfForbidden};
        if (action === "reset-password") return {status: 200, body: resetPasswordResponse};
        const user = fake.adminUsers[index]!;
        const changed: AdminUserItem = action === "ban" ? {...user, banned: true} : action === "unban" ? {...user, banned: false} : action === "role" ? {...user, role: (body as {role: AdminUserItem["role"]}).role} : user;
        fake.adminUsers[index] = changed;
        return {status: 200, body: changed};
    }
    if (method === "POST" && pathname === path(IDENTITY_PATHS.adminRegistrationCodes)) {
        const request = body as {maxUses: number | null; expiresAt?: string | null; note?: string};
        const id = Math.max(0, ...fake.registrationCodes.map((item) => item.id)) + 1;
        const created: RegistrationCodeItem = {
            id,
            code: `NB-REG-NEW-${id}`,
            maxUses: request.maxUses,
            usedCount: 0,
            expiresAt: request.expiresAt ?? null,
            note: request.note ?? null,
            disabled: false,
            usable: true,
            createdAt: new Date().toISOString(),
            createdBy: {id: adminMe.id, username: adminMe.username},
        };
        fake.registrationCodes = [created, ...fake.registrationCodes];
        return {status: 200, body: created};
    }
    if (method === "GET" && pathname === path(IDENTITY_PATHS.adminOAuthClients)) return {status: 200, body: pageOf(fake.oauthClients, query)};
    if (method === "POST" && pathname === path(IDENTITY_PATHS.adminOAuthClients)) {
        const request = body as CreateOAuthClientRequest;
        const id = Math.max(0, ...fake.oauthClients.map((item) => item.id)) + 1;
        const client: OAuthClientItem = {id, clientId: `newClient${id}AbCdEfGhIjKlMnOpQrStUv`, ...request, firstPartySessionIntrospect: request.firstPartySessionIntrospect === true, disabled: false, createdAt: new Date().toISOString()};
        fake.oauthClients = [client, ...fake.oauthClients];
        return {status: 200, body: {client, clientSecret: request.type === "confidential" ? `nbs_new_${id}_Xy7Qm2Lp9Kt4` : null}};
    }
    const clientAction = new RegExp(`^${path("/admin/oauth-clients")}/([A-Za-z0-9_-]+)(/rotate-secret)?$`, "u").exec(pathname);
    if (clientAction !== null) {
        const index = fake.oauthClients.findIndex((item) => item.clientId === clientAction[1]);
        if (index < 0) return notFound;
        const client = fake.oauthClients[index]!;
        if (method === "POST" && clientAction[2] !== undefined) {
            if (client.type === "public") return {status: 409, body: {error: {code: "client_public"}} satisfies ErrorBody};
            return {status: 200, body: rotateSecretResponse};
        }
        if (method === "PATCH" && clientAction[2] === undefined) {
            const changed: OAuthClientItem = {...client, ...(body as PatchOAuthClientRequest)};
            fake.oauthClients[index] = changed;
            return {status: 200, body: changed};
        }
    }
    const codeId = idAfter(pathname, IDENTITY_PATHS.adminRegistrationCodes);
    if (method === "PATCH" && codeId !== undefined) {
        const index = fake.registrationCodes.findIndex((item) => item.id === codeId);
        if (index < 0) return notFound;
        const disabled = {...fake.registrationCodes[index]!, disabled: true, usable: false};
        fake.registrationCodes[index] = disabled;
        return {status: 200, body: disabled};
    }
    return undefined;
}

/** 反馈管理接口的路径；`rest` 是 `/<id>`、`/<id>/publish` 这样接在 `/admin/surveys` 后面的部分。 */
export function feedbackPath(rest = ""): string {
    return `${FEEDBACK_API_PREFIX}/admin/surveys${rest}`;
}

const FEEDBACK_ROUTE = new RegExp(`^${feedbackPath()}(?:/([^/]+)(?:/(publish|close|results|responses)(?:/([^/]+))?)?)?$`, "u");
const DAY_MS = 86_400_000;
/** 答卷的保留天数缺省（`NB_SITE_FEEDBACK_RESPONSE_RETENTION_DAYS`）。 */
const RETENTION_DAYS = 180;

/** 已发布且没结束的份数（`publishedActive`）。 */
export function publishedActiveOf(surveys: readonly FakeSurvey[], now = Date.now()): number {
    return surveys.filter((survey) => survey.state === "published" && survey.endedAt === null && survey.closesAt !== null && Date.parse(survey.closesAt) > now).length;
}

export function surveyItemOf(survey: FakeSurvey): AdminSurveyItem {
    const {id, title, state, createdAt, publishedAt, closesAt, endedAt, responseCount, maxResponses} = survey;
    return {id, title, state, createdAt, publishedAt, closesAt, endedAt, responseCount, maxResponses};
}

export function surveyDetailOf(survey: FakeSurvey, publishedActive: number): SurveyDetail {
    const {responses: _responses, tallies: _tallies, ...detail} = survey;
    return {...detail, publishedActive};
}

/** 汇总（Spec 输出 7）：每题按问卷里的顺序；单选、多选是每个选项的次数，评分是 `"1"` 到 `"5"`，文字题没有 `counts` 的键。 */
export function resultsOf(survey: FakeSurvey): SurveyResults {
    if (survey.tallies !== undefined) return survey.tallies;
    return {
        responseCount: survey.responseCount,
        questions: survey.questions.map((question) => {
            const given = survey.responses.map((response) => response.answers[question.id]).filter((answer) => answer !== undefined);
            const counts: Record<string, number> = {};
            if (question.kind === "single" || question.kind === "multi") for (const option of question.options) counts[option.id] = 0;
            if (question.kind === "rating") for (const score of [1, 2, 3, 4, 5]) counts[String(score)] = 0;
            if (question.kind !== "text") for (const answer of given.flat()) counts[String(answer)] = (counts[String(answer)] ?? 0) + 1;
            return {id: question.id, answered: given.length, counts};
        }),
    };
}

function adminError(status: number, code: string, fields?: readonly string[]): FakeAnswer {
    return {status, body: {error: fields === undefined ? {code} : {code, fields}}};
}

/** 草稿内容（去掉 `revision`）。 */
function contentOf(survey: FakeSurvey): SurveyContent {
    const {title, intro, closesAt, audience, questions} = survey;
    return {title, intro, closesAt, audience, questions} as SurveyContent;
}

/** 各路由请求体与回应的 schema；`request` 为 `undefined` 表示不带请求体（或不核对）。 */
interface FeedbackSchemas {
    readonly request?: TSchema;
    readonly response: TSchema;
}

/** 反馈管理接口（`site.feedback` 的接口表）。不是这些接口时回 `undefined`。 */
async function answerFeedback(fake: FakeIdentity, method: string, pathname: string, query: URLSearchParams, body: unknown): Promise<FakeAnswer | undefined> {
    const match = FEEDBACK_ROUTE.exec(pathname);
    const inbox = INBOX_ROUTE.exec(pathname);
    if (match === null && inbox === null) return undefined;
    if (fake.session === undefined) return {status: 401, body: unauthenticated};
    if (fake.session !== "admin") return {status: 403, body: {error: {code: "forbidden"}} satisfies ErrorBody};
    const request = `${method} ${pathname}`;
    const search = query.toString();
    fake.feedbackRequests.push({request: search === "" ? request : `${request}?${search}`, body});

    const counting = method === "PUT";
    if (counting) fake.feedbackPuts.max = Math.max(fake.feedbackPuts.max, ++fake.feedbackPuts.inFlight);
    try {
        const override = await fake.feedback(request, fake);
        const [, id, action, responseId] = match ?? [];
        const routed = override !== undefined
            ? {answer: override, schemas: undefined}
            : inbox !== null ? inboxRoute(fake, method, inbox[1]!, inbox[2], query, body) : feedbackRoute(fake, method, id, action, responseId, query, body);
        if (routed === undefined) return undefined;
        const violation = contractViolation(routed.answer, routed.schemas);
        if (violation !== undefined) fake.contractViolations.push(`${request}：${violation}`);
        const requestViolation = body !== undefined && routed.schemas?.request !== undefined && !Value.Check(routed.schemas.request, body);
        if (requestViolation) fake.contractViolations.push(`${request}：请求体不合合同 ${JSON.stringify(Value.Errors(routed.schemas!.request!, body)[0])}`);
        return routed.answer;
    } finally {
        if (counting) fake.feedbackPuts.inFlight -= 1;
    }
}

/** 回应对不上合同时的原因：失败的看错误体，成功的看这条路由的回应 schema（没有 schema 的，例如用例直接给的回应，只看错误体）。 */
function contractViolation(answer: FakeAnswer, schemas: FeedbackSchemas | undefined): string | undefined {
    const schema = answer.status >= 400 ? AdminErrorBody : schemas?.response;
    if (schema === undefined || Value.Check(schema, answer.body)) return undefined;
    return `回应不合合同 ${JSON.stringify(Value.Errors(schema, answer.body)[0])}`;
}

/** 报告、反馈与用量的路径；`rest` 是 `/summary`、`/delete`、`/<id>` 这样接在集合名后面的部分。 */
export function reportsPath(rest = ""): string {
    return `${FEEDBACK_API_PREFIX}${FEEDBACK_ADMIN_PATHS.reports}${rest}`;
}

export function messagesPath(rest = ""): string {
    return `${FEEDBACK_API_PREFIX}${FEEDBACK_ADMIN_PATHS.messages}${rest}`;
}

export function usagePath(): string {
    return `${FEEDBACK_API_PREFIX}${FEEDBACK_ADMIN_PATHS.usage}`;
}

const INBOX_ROUTE = new RegExp(`^${FEEDBACK_API_PREFIX}/admin/(reports|messages|usage)(?:/([^/]+))?$`, "u");
/** 假接口里“现在”的服务端日：夹具里的日子都不晚于它。 */
const FAKE_TODAY = "20261210";

interface InboxItem {
    readonly day: string;
    readonly reportId?: string;
    readonly messageId?: string;
}

/** 报告与反馈共有的筛选：日期范围（含两端，服务端日按字符串比）与基准日（`anchor` 之后记入的不算）。 */
function inRange(item: InboxItem, filter: {readonly from?: string | undefined; readonly to?: string | undefined}, anchor: string): boolean {
    return (filter.from === undefined || item.day >= filter.from) && (filter.to === undefined || item.day <= filter.to) && item.day.replaceAll("-", "") <= anchor.slice(1);
}

/** 服务端日倒序、同一天按编号排（Spec 接口表）。 */
function byDayThenId<Item extends InboxItem>(items: readonly Item[]): Item[] {
    const id = (item: Item): string => item.reportId ?? item.messageId ?? "";
    return [...items].sort((a, b) => (a.day === b.day ? id(a).localeCompare(id(b)) : b.day.localeCompare(a.day)));
}

/** 查询串的值（都是字符串），用来对合同里的查询 schema。 */
function queryRecord(query: URLSearchParams): Record<string, string> {
    return Object.fromEntries(query.entries());
}

type ReportFilter = {readonly tool?: string | undefined; readonly category?: string | undefined; readonly appVersion?: string | undefined; readonly from?: string | undefined; readonly to?: string | undefined};

function reportFilterOf(query: URLSearchParams): ReportFilter {
    return {
        tool: query.get("tool") ?? undefined,
        category: query.get("category") ?? undefined,
        appVersion: query.get("appVersion") ?? undefined,
        from: query.get("from") ?? undefined,
        to: query.get("to") ?? undefined,
    };
}

function reportsMatching(fake: FakeIdentity, filter: ReportFilter, anchor = `d${FAKE_TODAY}`): AdminReportItem[] {
    return byDayThenId(fake.reports.filter((item) =>
        (filter.tool === undefined || item.tool === filter.tool)
        && (filter.category === undefined || item.category === filter.category)
        && (filter.appVersion === undefined || item.environment.appVersion === filter.appVersion)
        && inRange(item, filter, anchor)));
}

/** 报告、反馈与用量的管理接口（`site.feedback` 接口表的 planned 部分）。 */
function inboxRoute(
    fake: FakeIdentity,
    method: string,
    collection: string,
    rest: string | undefined,
    query: URLSearchParams,
    body: unknown,
): {answer: FakeAnswer; schemas: FeedbackSchemas | undefined} | undefined {
    const done = (answer: FakeAnswer, schemas?: FeedbackSchemas) => ({answer, schemas});
    const ok = (response: TSchema, value: unknown, request?: TSchema) => done({status: 200, body: value}, {response, ...(request === undefined ? {} : {request})});
    const notFound = () => done(adminError(404, "not_found"));
    /** 查询串不合合同：真实服务端回 `validation_failed`，假接口同样回，并记下来让用例失败。 */
    const badQuery = (schema: TSchema) => {
        if (Value.Check(schema, queryRecord(query))) return undefined;
        fake.contractViolations.push(`${method} ${collection}：查询串不合合同 ${JSON.stringify(Value.Errors(schema, queryRecord(query))[0])}`);
        return done(adminError(400, "validation_failed", []));
    };
    const anchor = query.get("anchor") ?? `d${FAKE_TODAY}`;

    if (collection === "usage") {
        if (method !== "GET" || rest !== undefined) return undefined;
        // 每份按固定大小记字节：用量的数字随份数变，具体数值不重要。
        return ok(UsageResponse, {
            issues: {rows: fake.reports.length, bytes: fake.reports.length * 700, ...TABLE_LIMITS.issues},
            messages: {rows: fake.messages.length, bytes: fake.messages.length * 1200, ...TABLE_LIMITS.messages},
        });
    }

    if (collection === "reports") {
        if (rest === undefined && method === "GET") {
            const invalid = badQuery(ReportQuery);
            if (invalid !== undefined) return invalid;
            return ok(ReportListResponse, {...pageOf(reportsMatching(fake, reportFilterOf(query), anchor), query), anchor});
        }
        if (rest === "summary" && method === "GET") {
            const invalid = badQuery(ReportSummaryQuery);
            if (invalid !== undefined) return invalid;
            const counts = new Map<string, number>();
            for (const item of reportsMatching(fake, reportFilterOf(query))) counts.set(item.tool, (counts.get(item.tool) ?? 0) + 1);
            const tools = [...counts].map(([tool, count]) => ({tool, count})).sort((a, b) => b.count - a.count || a.tool.localeCompare(b.tool));
            return ok(ReportSummary, {tools});
        }
        if (rest === "export" && method === "GET") {
            const invalid = badQuery(ReportSummaryQuery);
            if (invalid !== undefined) return invalid;
            const matching = reportsMatching(fake, reportFilterOf(query));
            const items = matching.slice(0, REPORT_EXPORT_LIMIT);
            return ok(ReportExportResponse, {items, total: matching.length, truncated: matching.length > REPORT_EXPORT_LIMIT, limit: REPORT_EXPORT_LIMIT});
        }
        if (rest === "delete" && method === "POST") {
            // 没有筛选项不删（Spec 输出 22）：回 `validation_failed`。
            const filter = (typeof body === "object" && body !== null ? body : {}) as ReportFilter;
            if (Object.keys(filter).length === 0) return done(adminError(400, "validation_failed", []));
            const doomed = new Set(reportsMatching(fake, filter));
            fake.reports = fake.reports.filter((item) => !doomed.has(item));
            return ok(DeleteReportsResponse, {deleted: doomed.size}, DeleteReportsRequest);
        }
        if (rest !== undefined && rest !== "summary" && rest !== "export" && rest !== "delete" && method === "DELETE") {
            const index = fake.reports.findIndex((item) => item.reportId === rest);
            if (index < 0) return notFound();
            fake.reports.splice(index, 1);
            return ok(EmptyResponse, {});
        }
        return undefined;
    }

    // collection === "messages"
    if (rest === undefined && method === "GET") {
        const invalid = badQuery(MessageQuery);
        if (invalid !== undefined) return invalid;
        const category = query.get("category");
        const contact = query.get("contact")?.toLowerCase();
        const range = {from: query.get("from") ?? undefined, to: query.get("to") ?? undefined};
        const matching = byDayThenId(fake.messages.filter((item) =>
            (category === null || item.category === category)
            && (contact === undefined || (item.contact ?? "").toLowerCase().includes(contact))
            && (query.get("unread") !== "true" || !item.read)
            && inRange(item, range, anchor)));
        return ok(MessageListResponse, {...pageOf(matching, query), anchor});
    }
    if (rest === undefined) return undefined;
    const message = fake.messages.find((item) => item.messageId === rest);
    if (method === "PATCH") {
        if (message === undefined) return notFound();
        message.read = (body as {read: boolean}).read;
        return ok(EmptyResponse, {}, PatchMessageRequest);
    }
    if (method === "DELETE") {
        if (message === undefined) return notFound();
        fake.messages = fake.messages.filter((item) => item !== message);
        return ok(EmptyResponse, {});
    }
    return undefined;
}

function feedbackRoute(
    fake: FakeIdentity,
    method: string,
    id: string | undefined,
    action: string | undefined,
    responseId: string | undefined,
    query: URLSearchParams,
    body: unknown,
): {answer: FakeAnswer; schemas: FeedbackSchemas | undefined} | undefined {
    const now = Date.now();
    const done = (answer: FakeAnswer, schemas?: FeedbackSchemas) => ({answer, schemas});
    const ok = (response: TSchema, value: unknown, request?: TSchema) => done({status: 200, body: value}, {response, ...(request === undefined ? {} : {request})});
    const notFound = () => done(adminError(404, "not_found"));

    if (id === undefined) {
        if (method === "GET") {
            const items = fake.surveys.map(surveyItemOf);
            return ok(SurveyListResponse, {...pageOf(items, query), counts: {publishedActive: publishedActiveOf(fake.surveys, now)}});
        }
        if (method === "POST") {
            const issues = surveyIssues(body ?? {}, "draft");
            if (issues.length > 0) return done(adminError(400, "validation_failed", issues.map((issue) => issue.path)));
            fake.createdSurveys += 1;
            const created: FakeSurvey = {
                id: `new-draft-${fake.createdSurveys}`,
                ...draftContent((body ?? {}) as Partial<SurveyContent>),
                state: "draft",
                revision: 1,
                createdAt: new Date(now).toISOString(),
                publishedAt: null,
                endedAt: null,
                responseCount: 0,
                maxResponses: 5000,
                responsesDeletedAt: null,
                responsesRetainUntil: null,
                responses: [],
            } as unknown as FakeSurvey;
            fake.surveys = [created, ...fake.surveys];
            return ok(CreateSurveyResponse, {id: created.id}, CreateSurveyRequest);
        }
        return undefined;
    }

    const survey = fake.surveys.find((candidate) => candidate.id === id);
    if (survey === undefined) return notFound();

    if (action === undefined) {
        if (method === "GET") return ok(SurveyDetail, surveyDetailOf(survey, publishedActiveOf(fake.surveys, now)));
        if (method === "DELETE") {
            fake.surveys = fake.surveys.filter((candidate) => candidate !== survey);
            return ok(EmptyResponse, {});
        }
        if (method === "PUT") {
            if (survey.state !== "draft") return done(adminError(409, "not_draft"));
            const {revision, ...content} = body as {revision: number} & Partial<SurveyContent>;
            if (revision !== survey.revision) return done(adminError(409, "stale_revision"));
            const issues = surveyIssues(content, "draft");
            if (issues.length > 0) return done(adminError(400, "validation_failed", issues.map((issue) => issue.path)));
            Object.assign(survey, draftContent(content));
            survey.revision += 1;
            return ok(ReplaceSurveyResponse, {revision: survey.revision}, ReplaceSurveyRequest);
        }
        if (method === "PATCH") {
            if (survey.state !== "published") return done(adminError(409, "not_published"));
            const patch = body as {closesAt?: string; maxResponses?: number};
            const fields: string[] = [];
            const publishedAt = Date.parse(survey.publishedAt ?? "");
            if (patch.closesAt !== undefined && !(Date.parse(patch.closesAt) > now && Date.parse(patch.closesAt) <= publishedAt + CLOSES_WITHIN_DAYS * DAY_MS)) fields.push("closesAt");
            if (patch.maxResponses !== undefined && patch.maxResponses < survey.responseCount) fields.push("maxResponses");
            if (fields.length > 0) return done(adminError(400, "validation_failed", fields));
            if (patch.closesAt !== undefined) survey.closesAt = patch.closesAt;
            if (patch.maxResponses !== undefined) survey.maxResponses = patch.maxResponses;
            return ok(EmptyResponse, {}, PatchSurveyRequest);
        }
        return undefined;
    }

    if (action === "publish" && method === "POST") {
        if (survey.state !== "draft") return done(adminError(409, "not_draft"));
        if ((body as {revision: number}).revision !== survey.revision) return done(adminError(409, "stale_revision"));
        const issues = surveyIssues({id: survey.id, ...contentOf(survey)}, "publish", now);
        if (issues.length > 0) return done(adminError(400, "validation_failed", [...new Set(issues.map((issue) => issue.path))]));
        if (publishedActiveOf(fake.surveys, now) >= MAX_PUBLISHED) return done(adminError(409, "too_many_published"));
        survey.state = "published";
        survey.publishedAt = new Date(now).toISOString();
        return ok(EmptyResponse, {}, PublishSurveyRequest);
    }
    if (action === "close" && method === "POST") {
        if (survey.state !== "published") return done(adminError(409, "not_published"));
        survey.state = "closed";
        survey.endedAt = new Date(now).toISOString();
        survey.responsesRetainUntil = new Date(now + RETENTION_DAYS * DAY_MS).toISOString();
        return ok(EmptyResponse, {});
    }
    if (action === "results" && method === "GET") return ok(SurveyResults, resultsOf(survey));
    if (action === "responses" && responseId === undefined && method === "GET") {
        // 服务端日倒序，同一天按编号（Spec 输出 8）；已按保留天数删除时给空列表并写明删除的时刻（输出 9）。
        const sorted = [...survey.responses].sort((a, b) => (a.day === b.day ? a.responseId.localeCompare(b.responseId) : b.day.localeCompare(a.day)));
        const page = pageOf(sorted, query);
        return ok(ResponseListResponse, {...page, anchor: query.get("anchor") ?? "d20261130", responsesDeletedAt: survey.responsesDeletedAt});
    }
    if (action === "responses" && responseId !== undefined && method === "DELETE") {
        const index = survey.responses.findIndex((candidate) => candidate.responseId === responseId);
        if (survey.responsesDeletedAt !== null || index < 0) return notFound();
        survey.responses.splice(index, 1);
        survey.responseCount -= 1;
        return ok(EmptyResponse, {});
    }
    return undefined;
}

/** 路径末尾的数字 id：`prefix` 是 `/me/sessions` 这样不带 id 的那段。 */
function idAfter(pathname: string, prefix: string): number | undefined {
    const match = new RegExp(`^${path(prefix)}/(\\d+)$`, "u").exec(pathname);
    return match === null ? undefined : Number(match[1]);
}

/** 账号页的接口（`site.accounts` 输出 8、9、17、18、24）。只对普通用户的会话；匿名回 401。 */
function answerAccount(fake: FakeIdentity, method: string, pathname: string, body: unknown): FakeAnswer | undefined {
    const listed: Readonly<Record<string, () => unknown>> = {
        [path(IDENTITY_PATHS.meSessions)]: () => ({items: fake.sessions}),
        [path(IDENTITY_PATHS.meIdentities)]: () => ({items: fake.identities}),
        [path(IDENTITY_PATHS.meInviteCodes)]: () => ({items: fake.invites}),
        [path(IDENTITY_PATHS.meGrants)]: () => ({items: fake.grants}),
    };
    const list = listed[pathname];
    const sessionId = idAfter(pathname, IDENTITY_PATHS.meSessions);
    const identityId = idAfter(pathname, IDENTITY_PATHS.meIdentities);
    const inviteId = idAfter(pathname, IDENTITY_PATHS.meInviteCodes);
    const grantId = idAfter(pathname, IDENTITY_PATHS.meGrants);
    const isAccount = list !== undefined || sessionId !== undefined || identityId !== undefined || inviteId !== undefined || grantId !== undefined
        || pathname === path(IDENTITY_PATHS.mePassword) || (method === "PATCH" && pathname === path(IDENTITY_PATHS.me));
    if (!isAccount) return undefined;
    if (fake.session === undefined) return {status: 401, body: unauthenticated};
    if (method === "GET" && list !== undefined) return {status: 200, body: list()};
    fake.accountChanges.push({request: `${method} ${pathname}`, body});
    if (method === "PATCH" && pathname === path(IDENTITY_PATHS.me)) return fake.patchMe(body as PatchMeRequest, fake);
    if (method === "POST" && pathname === path(IDENTITY_PATHS.mePassword)) {
        fake.me = {...fake.me, hasPassword: true};
        return {status: 200, body: {}};
    }
    if (method === "DELETE" && sessionId !== undefined) {
        if (!fake.sessions.some((item) => item.id === sessionId)) return notFound;
        fake.sessions = fake.sessions.filter((item) => item.id !== sessionId);
        return {status: 200, body: {}};
    }
    if (method === "DELETE" && identityId !== undefined) return fake.unlink(identityId, fake);
    if (method === "DELETE" && grantId !== undefined) {
        if (!fake.grants.some((item) => item.id === grantId)) return notFound;
        fake.grants = fake.grants.filter((item) => item.id !== grantId);
        return {status: 200, body: {}};
    }
    if (method === "POST" && pathname === path(IDENTITY_PATHS.meInviteCodes)) {
        const id = Math.max(0, ...fake.invites.map((item) => item.id)) + 1;
        const created: InviteCodeItem = {id, code: `NB-NEW-${id}`, createdAt: new Date().toISOString(), usedCount: 0, maxUses: null, expiresAt: null, usable: true};
        fake.invites = [...fake.invites, created];
        return {status: 200, body: created};
    }
    if (method === "PATCH" && inviteId !== undefined) {
        const found = fake.invites.find((item) => item.id === inviteId);
        if (found === undefined) return notFound;
        const disabled = {...found, usable: false};
        fake.invites = fake.invites.map((item) => (item.id === inviteId ? disabled : item));
        return {status: 200, body: disabled};
    }
    return undefined;
}

function answer(fake: FakeIdentity, method: string, pathname: string, query: URLSearchParams, body: unknown): FakeAnswer | undefined {
    if (pathname === path(IDENTITY_PATHS.oauthAuthorization) && (method === "GET" || method === "POST")) {
        if (fake.session === undefined) return {status: 401, body: unauthenticated};
        if (method === "GET") return fake.oauth("GET", query.get("request") ?? "", undefined, fake);
        const decision = body as OAuthDecisionRequest;
        fake.oauthDecisions.push(decision);
        return fake.oauth("POST", decision.request, decision, fake);
    }
    if (method === "GET" && pathname === path(IDENTITY_PATHS.whoami)) {
        if (fake.session === undefined) return {status: 200, body: anonymousWhoami};
        const me = fake.session === "admin" ? adminMe : fake.me;
        return {status: 200, body: {state: "authenticated", user: {id: me.id, username: me.username, role: me.role}}};
    }
    if (method === "GET" && pathname === path(IDENTITY_PATHS.me)) {
        if (fake.session === undefined) return {status: 401, body: unauthenticated};
        if (fake.session === "admin") return {status: 200, body: adminMe};
        return {status: 200, body: {...fake.me, consentRequired: fake.consentRequired}};
    }
    if (method === "GET" && pathname === path(IDENTITY_PATHS.meta)) return {status: 200, body: fake.meta};
    if (method === "POST" && pathname === path(IDENTITY_PATHS.register)) {
        const request = body as RegisterRequest;
        fake.registers.push(request);
        return fake.register(request, fake);
    }
    if (method === "POST" && pathname === path(IDENTITY_PATHS.meConsent)) {
        if (fake.session === undefined) return {status: 401, body: unauthenticated};
        fake.consents.push(body as ConsentRequest);
        fake.consentRequired = false;
        return {status: 200, body: {...fake.me, consentRequired: false} satisfies ConsentResponse};
    }
    if (method === "POST" && pathname === path(IDENTITY_PATHS.logout)) {
        fake.session = undefined;
        return {status: 200, body: {}};
    }
    const account = answerAccount(fake, method, pathname, body);
    if (account !== undefined) return account;
    const provider = SOCIAL_START.get(pathname);
    if (method === "POST" && provider !== undefined) {
        const request = body as SocialStartRequest;
        fake.socialStarts.push({provider, body: request});
        return fake.socialStart(provider, request, fake);
    }
    if (method === "POST" && pathname === path(IDENTITY_PATHS.login)) {
        const request = body as LoginRequest;
        fake.logins.push(request);
        return fake.login(request, fake);
    }
    return undefined;
}

/**
 * 给这一页装上假接口。要在 `page.goto` 之前调用：第一个请求（`whoami`）在页面一加载就发出。传浏览器上下文时装在整个上下文上，
 * 页面里点链接新开的标签页（同意页的条款链接）也由同一份假接口回答。
 */
export async function installFakeIdentity(
    page: Page | BrowserContext,
    initial: Partial<Pick<
        FakeIdentity,
        "session" | "consentRequired" | "me" | "meta" | "metaArrives" | "login" | "register" | "socialStart" | "sessions" | "identities" | "invites" | "grants" | "patchMe" | "unlink"
        | "dashboard" | "adminUsers" | "registrationCodes" | "adminInvites" | "audit" | "oauthClients" | "admin" | "oauth" | "surveys" | "feedback" | "reports" | "messages"
    >> = {},
): Promise<FakeIdentity> {
    const fake: FakeIdentity = {
        session: initial.session,
        consentRequired: initial.consentRequired ?? false,
        me: initial.me ?? userMe,
        sessions: initial.sessions ?? [...sessionList.items],
        identities: initial.identities ?? [...identityList.items],
        invites: initial.invites ?? [...inviteCodeList.items],
        grants: initial.grants ?? [...grantList.items],
        patchMe: initial.patchMe ?? patchMeSucceeds(),
        unlink: initial.unlink ?? unlinkSucceeds(),
        meta: initial.meta ?? meta,
        metaArrives: initial.metaArrives,
        login: initial.login ?? loginSucceeds("user"),
        register: initial.register ?? registerSucceeds(),
        socialStart: initial.socialStart ?? (() => ({status: 200, body: socialStartResponse})),
        logins: [],
        registers: [],
        consents: [],
        socialStarts: [],
        accountChanges: [],
        dashboard: initial.dashboard ?? dashboardSucceeds(),
        dashboardRequests: [],
        adminUsers: initial.adminUsers ?? [...adminUserItems],
        registrationCodes: initial.registrationCodes ?? [...registrationCodeItems],
        adminInvites: initial.adminInvites ?? [...adminInviteCodeItems],
        audit: initial.audit ?? [...auditItems],
        oauthClients: initial.oauthClients ?? [...oauthClientItems],
        admin: initial.admin ?? (() => undefined),
        adminRequests: [],
        surveys: initial.surveys ?? feedbackSurveys(),
        feedback: initial.feedback ?? (() => undefined),
        feedbackRequests: [],
        feedbackPuts: {inFlight: 0, max: 0},
        createdSurveys: 0,
        reports: initial.reports ?? feedbackReports(),
        messages: initial.messages ?? feedbackMessages(),
        contractViolations: [],
        oauth: initial.oauth ?? oauthSucceeds(),
        oauthDecisions: [],
        authorizeVisits: [],
        unexpected: [],
    };
    await page.route((url) => url.pathname.startsWith("/api/"), async (route: Route) => {
        const request = route.request();
        const {pathname, search} = new URL(request.url());
        if (request.method() === "GET" && pathname === OAUTH_ENDPOINT_PATHS.authorize && request.resourceType() === "document") {
            fake.authorizeVisits.push(`${pathname}${search}`);
            await route.fulfill({status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>authorize</title><h1>授权端点</h1>"});
            return;
        }
        const body = request.postData() === null ? undefined : request.postDataJSON();
        if (request.method() === "GET" && pathname === path(IDENTITY_PATHS.meta) && fake.metaArrives !== undefined) await fake.metaArrives;
        const dashboard = request.method() === "GET" && pathname.startsWith(`${TELEMETRY_API_PREFIX}/`);
        const reply = dashboard
            ? await answerDashboard(fake, `${pathname}${search}`)
            : ((await answerFeedback(fake, request.method(), pathname, new URLSearchParams(search), body))
                ?? (await answerAdmin(fake, request.method(), pathname, new URLSearchParams(search), body))
                ?? answer(fake, request.method(), pathname, new URLSearchParams(search), body));
        if (reply === undefined) {
            fake.unexpected.push(`${request.method()} ${pathname}${search}`);
            await route.fulfill({status: 404, json: {error: {code: "not_found"}} satisfies ErrorBody});
            return;
        }
        await route.fulfill({status: reply.status, json: reply.body, headers: {"Cache-Control": "no-store", ...reply.headers}});
    });
    return fake;
}
