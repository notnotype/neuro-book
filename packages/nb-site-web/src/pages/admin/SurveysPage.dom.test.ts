/**
 * 管理面板的问卷列表（`SurveysPage.vue`）：装起整个站点（`testing/site-harness.ts`），以管理员身份打开 `/admin/surveys`，反馈接口由
 * `testing/feedback-answers.ts` 的假接口回答。断言已发布的计数、未命名的写法、点一行进哪一页、新建只发一次、删除要确认，与别的问卷页
 * 发现问卷不在了时页脚的那句话（只说一次）。版式与真实布局在 `e2e/surveys.e2e.ts`。
 */

import {afterEach, describe, expect, it, vi} from "vitest";

import zhCN from "../../locales/zh-CN.json";
import {feedbackFailure, feedbackHandlers, FEEDBACK_URLS, publishedDetail, surveyDetail} from "../../testing/feedback-answers";
import type {FeedbackServer} from "../../testing/feedback-answers";
import {cleanUp, held, nextTask, openMenu, SETTLE_TIMEOUT_MS, settledAt, startAt} from "../../testing/site-harness";
import type {Handler, Harness} from "../../testing/site-harness";
import adminZhCN from "./locales/zh-CN.json";
import {SURVEY_MISSING_STATE, surveyMissingIn} from "./surveys/missing-state";

const text = adminZhCN.admin.surveys;

afterEach(cleanUp);

function server(): FeedbackServer {
    return {
        surveys: [
            {detail: surveyDetail("draft-1"), responses: []},
            {detail: surveyDetail("blank-1", {title: ""}), responses: []},
            {detail: publishedDetail("live-1", {responseCount: 23}), responses: []},
            {detail: publishedDetail("closed-1", {state: "closed", endedAt: "2026-11-20T00:00:00.000Z"}), responses: []},
        ],
        otherPublished: 0,
    };
}

async function openList(fake: FeedbackServer = server(), handlers: Readonly<Record<string, Handler>> = {}): Promise<Harness> {
    const harness = startAt("/admin/surveys", {session: {role: "admin", consentRequired: false}, handlers: {...feedbackHandlers(fake), ...handlers}});
    await settledAt(harness, "/admin/surveys", "admin-surveys");
    await vi.waitFor(() => expect(rowIds(harness).length).toBeGreaterThan(0), {timeout: SETTLE_TIMEOUT_MS});
    return harness;
}

function rowIds(harness: Harness): string[] {
    return [...harness.target.querySelectorAll<HTMLElement>("[data-survey-row]")].map((row) => row.dataset.surveyRow ?? "");
}

function row(harness: Harness, id: string): HTMLElement {
    return harness.target.querySelector<HTMLElement>(`[data-survey-row="${id}"]`)!;
}

const fill = (template: string, values: Readonly<Record<string, string | number>>): string => template.replace(/\{\{(\w+)\}\}/gu, (_match, key: string) => String(values[key]));

describe("列表", () => {
    it("工具条写已发布几份；未命名的写“未命名问卷”；按服务端的先后一行一份", async () => {
        const harness = await openList();
        expect(rowIds(harness)).toEqual(["draft-1", "blank-1", "live-1", "closed-1"]);
        const quota = harness.target.querySelector<HTMLElement>("[data-survey-quota]")!;
        expect(quota.dataset.surveyQuota).toBe("1/5");
        expect(quota.textContent?.trim()).toBe(fill(text.list.quota, {count: 1, max: 5}));
        expect(quota.classList.contains("is-full")).toBe(false);
        expect(row(harness, "blank-1").textContent?.trim()).toBe(text.untitled);
    });

    it("满 5 份时计数标成满了，“新建问卷”照样能用", async () => {
        const fake = server();
        fake.otherPublished = 4;
        const harness = await openList(fake);
        const quota = harness.target.querySelector<HTMLElement>("[data-survey-quota]")!;
        expect(quota.dataset.surveyQuota).toBe("5/5");
        expect(quota.classList.contains("is-full")).toBe(true);
        expect(harness.target.querySelector<HTMLButtonElement>("[data-survey-new]")!.disabled).toBe(false);
    });

    it("点一行：草稿进出题页，已发布、已关闭进结果页", async () => {
        const harness = await openList();
        row(harness, "draft-1").closest("tr")!.querySelector("td")!.click();
        await settledAt(harness, "/admin/surveys/draft-1/edit", "admin-survey-edit");

        await harness.site.router.push("/admin/surveys");
        await settledAt(harness, "/admin/surveys", "admin-surveys");
        await vi.waitFor(() => expect(rowIds(harness)).toContain("closed-1"));
        row(harness, "closed-1").closest("tr")!.querySelector("td")!.click();
        await settledAt(harness, "/admin/surveys/closed-1", "admin-survey");
    });
});

describe("新建", () => {
    it("在途时再点不发第二次；成功后进新草稿的出题页", async () => {
        const fake = server();
        const create = held((_body, current) => {
            fake.surveys.push({detail: surveyDetail("new-1", {title: ""}), responses: []});
            // 新草稿的读与存：按加了它之后的问卷重新登记。
            for (const [key, handler] of Object.entries(feedbackHandlers(fake))) current.handlers.set(key, handler);
            return Response.json({id: "new-1"});
        });
        const harness = await openList(fake, {[`POST ${FEEDBACK_URLS.surveys}`]: create.handler});
        const button = harness.target.querySelector<HTMLButtonElement>("[data-survey-new]")!;
        button.click();
        await vi.waitFor(() => expect(create.asked).toBe(true));
        button.click();
        await nextTask();
        create.release();
        await settledAt(harness, "/admin/surveys/new-1/edit", "admin-survey-edit");
        expect(harness.requests.filter((request) => request.method === "POST")).toHaveLength(1);
    });

    it("新建失败：留在列表，页脚写原因，按钮恢复", async () => {
        const harness = await openList(server(), {[`POST ${FEEDBACK_URLS.surveys}`]: () => feedbackFailure({error: {code: "unavailable"}}, 503)});
        harness.target.querySelector<HTMLButtonElement>("[data-survey-new]")!.click();
        await vi.waitFor(() => expect(harness.target.querySelector("[data-site-form-status-text]")?.textContent?.trim()).toBe(zhCN.errors.feedback.unavailable));
        expect(harness.site.router.currentRoute.value.fullPath).toBe("/admin/surveys");
        expect(harness.target.querySelector<HTMLButtonElement>("[data-survey-new]")!.disabled).toBe(false);
    });
});

describe("删除与不在了", () => {
    it("“…”里删除要确认；确认后发 DELETE 并重取列表", async () => {
        const harness = await openList();
        const trigger = row(harness, "draft-1").closest("tr")!.querySelector<HTMLElement>("[aria-haspopup]")!;
        await openMenu(trigger);
        document.body.querySelector<HTMLElement>('[role="menuitem"]')!.click();
        await vi.waitFor(() => expect(document.body.querySelector("[data-site-admin-confirm]")).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
        const dialog = document.body.querySelector<HTMLElement>("[data-site-admin-confirm]")!;
        expect(dialog.textContent).toContain(fill(text.delete.title, {title: "写作习惯小调查"}));
        expect(harness.requests.filter((request) => request.method === "DELETE")).toEqual([]);
        dialog.querySelector<HTMLButtonElement>("[data-site-admin-confirm-button]")!.click();
        await vi.waitFor(() => expect(rowIds(harness)).not.toContain("draft-1"), {timeout: SETTLE_TIMEOUT_MS});
        expect(harness.requests.filter((request) => request.method === "DELETE").map((request) => request.path)).toEqual([FEEDBACK_URLS.survey("draft-1")]);
    });

    it("别的问卷页带着“不在了”的导航状态换过来：页脚写“这份问卷已经不在了”；直接打开列表不写", async () => {
        const harness = await openList();
        expect(harness.target.textContent).not.toContain(text.list.missing);
        await harness.site.router.push({name: "admin-dashboard"});
        await settledAt(harness, "/admin", "admin-dashboard");
        await harness.site.router.replace({name: "admin-surveys", state: SURVEY_MISSING_STATE});
        await settledAt(harness, "/admin/surveys", "admin-surveys");
        await vi.waitFor(() => expect(harness.target.textContent).toContain(text.list.missing));
    });

    it("“这份问卷已经不在了”只说一次：写过之后从这一条历史记录里清掉，走开再后退回来不再写", async () => {
        const harness = await openList();
        await harness.site.router.push({name: "admin-dashboard"});
        await settledAt(harness, "/admin", "admin-dashboard");
        await harness.site.router.replace({name: "admin-surveys", state: SURVEY_MISSING_STATE});
        await settledAt(harness, "/admin/surveys", "admin-surveys");
        await vi.waitFor(() => expect(harness.target.textContent).toContain(text.list.missing));
        expect(surveyMissingIn(harness.site.router.options.history.state)).toBe(false);

        await harness.site.router.push({name: "admin-dashboard"});
        await settledAt(harness, "/admin", "admin-dashboard");
        harness.site.router.back();
        await settledAt(harness, "/admin/surveys", "admin-surveys");
        await vi.waitFor(() => expect(rowIds(harness).length).toBeGreaterThan(0), {timeout: SETTLE_TIMEOUT_MS});
        expect(harness.target.textContent).not.toContain(text.list.missing);
    });
});
