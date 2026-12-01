/**
 * 管理面板的结果页（`SurveyResultsPage.vue`）：装起整个站点（`testing/site-harness.ts`），以管理员身份打开一份已发布或已关闭的问卷，
 * 反馈接口由 `testing/feedback-answers.ts` 的假接口回答。断言概览、每题汇总的分母与均分、逐份答卷展开才取、删除一份之后重取与
 * 翻过头退回最后一页、关闭、改截止与上限只发改过的项、关闭与改上限的失败码说明状态过时时重读、改上限按点保存的那一刻判截止，
 * 以及草稿打开结果页换成出题页。真实布局在 `e2e/surveys.e2e.ts`。
 */

import {CLOSES_WITHIN_DAYS} from "@notnotype/nb-site-feedback-contract/constants";
import type {AdminResponseItem} from "@notnotype/nb-site-feedback-contract/constants";
import {afterEach, describe, expect, it, vi} from "vitest";

import zhCN from "../../locales/zh-CN.json";
import {closesAfter, feedbackHandlers, FEEDBACK_ANCHOR, FEEDBACK_URLS, isoAfter, publishedDetail, responseItem, surveyDetail} from "../../testing/feedback-answers";
import type {FakeSurvey, FeedbackServer} from "../../testing/feedback-answers";
import {cleanUp, nextTask, openMenu, SETTLE_TIMEOUT_MS, settledAt, startAt, type} from "../../testing/site-harness";
import type {Harness} from "../../testing/site-harness";
import adminZhCN from "./locales/zh-CN.json";
import {localDay} from "./surveys/model";

const text = adminZhCN.admin.surveys;
const results = text.results;
const ID = "live-1";

afterEach(cleanUp);

const fill = (template: string, values: Readonly<Record<string, string | number>>): string => template.replace(/\{\{(\w+)\}\}/gu, (_match, key: string) => String(values[key]));

/** `count` 份答卷：第 1 题轮流选 o1、o2、o3，评分轮流 5、4、3，每第 3 份答了选答的文字题（带一段标记，要当纯文字显示）。 */
function answers(count: number): AdminResponseItem[] {
    return Array.from({length: count}, (_, index) => {
        const base: AdminResponseItem["answers"] = {q1: `o${(index % 3) + 1}`, q2: 5 - (index % 3)};
        return responseItem(index, index % 3 === 0 ? {...base, q3: "<b>粗体</b>"} : base);
    });
}

async function openResults(survey: FakeSurvey): Promise<{harness: Harness; survey: FakeSurvey}> {
    const fake: FeedbackServer = {surveys: [survey], otherPublished: 0};
    const harness = startAt(`/admin/surveys/${survey.detail.id}`, {session: {role: "admin", consentRequired: false}, handlers: feedbackHandlers(fake)});
    await settledAt(harness, `/admin/surveys/${survey.detail.id}`, "admin-survey");
    await vi.waitFor(() => expect(overview(harness)).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
    return {harness, survey};
}

function published(count: number, overrides: Parameters<typeof publishedDetail>[1] = {}): FakeSurvey {
    return {detail: publishedDetail(ID, {responseCount: count, ...overrides}), responses: answers(count)};
}

function overview(harness: Harness): HTMLElement | null {
    return harness.target.querySelector<HTMLElement>("[data-survey-overview]");
}

function flat(element: Element | null | undefined): string {
    return element?.textContent?.replace(/\s+/gu, " ").trim() ?? "";
}

function tally(harness: Harness, id: string): HTMLElement {
    return harness.target.querySelector<HTMLElement>(`[data-survey-tally="${id}"]`)!;
}

/** 一道题汇总的分布行：选项文字（评分是分数）、次数、占比。 */
function bars(harness: Harness, id: string): string[][] {
    return [...tally(harness, id).querySelectorAll("dl > div")].map((row) => [flat(row.querySelector("dt > span")), ...[...row.querySelectorAll("dd")].slice(1).map(flat)]);
}

function section(harness: Harness): HTMLElement {
    return harness.target.querySelector<HTMLElement>("[data-survey-responses]")!;
}

function responseIds(harness: Harness): string[] {
    return [...harness.target.querySelectorAll<HTMLElement>("[data-survey-response]")].map((element) => element.dataset.surveyResponse ?? "");
}

function responseQueries(harness: Harness): Record<string, string>[] {
    return harness.requests.filter((request) => request.method === "GET" && request.path.startsWith(FEEDBACK_URLS.responses(ID))).map((request) => Object.fromEntries(new URL(request.path, "http://site.invalid").searchParams));
}

function headButton(harness: Harness, label: string): HTMLButtonElement | undefined {
    return [...harness.target.querySelectorAll<HTMLButtonElement>("header button")].find((element) => element.textContent?.trim() === label);
}

async function confirmDialog(): Promise<HTMLElement> {
    await vi.waitFor(() => expect(document.body.querySelector("[data-site-admin-confirm]")).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
    return document.body.querySelector<HTMLElement>("[data-site-admin-confirm]")!;
}

/** 打开“改截止与上限”，拿到对话框、上限的输入框与保存按钮。 */
async function openLimits(harness: Harness): Promise<{dialog: HTMLElement; max: HTMLInputElement; submit: HTMLButtonElement}> {
    headButton(harness, results.limits)!.click();
    await vi.waitFor(() => expect(document.body.querySelector("[data-survey-limits]")).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
    const dialog = document.body.querySelector<HTMLElement>("[data-survey-limits]")!;
    const label = [...dialog.querySelectorAll<HTMLLabelElement>("label[for]")].find((element) => element.textContent?.trim() === results.limitsDialog.maxResponses)!;
    const max = document.getElementById(label.htmlFor) as HTMLInputElement;
    const submit = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((element) => element.textContent?.trim() === results.limitsDialog.submit)!;
    return {dialog, max, submit};
}

async function expand(harness: Harness): Promise<void> {
    section(harness).querySelector<HTMLButtonElement>("button[aria-expanded]")!.click();
    await vi.waitFor(() => expect(responseIds(harness).length).toBeGreaterThan(0), {timeout: SETTLE_TIMEOUT_MS});
}

describe("概览与汇总", () => {
    it("概览写份数与上限、截止与还剩几天、逐份答卷结束后按保留天数删除", async () => {
        const {harness} = await openResults(published(23));
        expect(flat(overview(harness))).toContain("23");
        expect(flat(overview(harness))).toContain(fill(results.overview.of, {max: "5,000"}));
        expect(flat(overview(harness))).toContain(fill(results.overview.remaining, {days: 30}));
        expect(flat(overview(harness))).toContain(results.overview.retainAfterEnd);
    });

    it("每题汇总：分母是这道题作答的份数，评分给均分；选答的文字题只写作答份数", async () => {
        const {harness} = await openResults(published(6));
        // 6 份：o1、o2、o3 各 2 份，各占 33.3%。
        expect(bars(harness, "q1")).toEqual([["长篇", "2", "33.3%"], ["短篇", "2", "33.3%"], ["同人", "2", "33.3%"]]);
        // 评分 5、4、3 各 2 份：均分 4.0。
        expect(flat(tally(harness, "q2"))).toContain(fill(results.average, {value: "4.0"}));
        expect(flat(tally(harness, "q2"))).toContain("很不顺手");
        expect(bars(harness, "q2").map(([score, count]) => [score, count])).toEqual([["5", "2"], ["4", "2"], ["3", "2"], ["2", "0"], ["1", "0"]]);
        // 文字题只有第 1、4 份答了。
        expect(flat(tally(harness, "q3"))).toContain(fill(results.answered, {count: 2}));
        expect(flat(tally(harness, "q3"))).toContain(results.textNote);
        // 选项文字放不下时截断，悬停看全文；评分行的全文带上那一端的说明。
        expect([...tally(harness, "q1").querySelectorAll("dt")].map((element) => element.title)).toEqual(["长篇", "短篇", "同人"]);
        const ratingTitles = [...tally(harness, "q2").querySelectorAll("dt")].map((element) => element.title);
        expect([ratingTitles[0], ratingTitles.at(-1)]).toEqual(["5 很顺手", "1 很不顺手"]);
    });

    it("已关闭：概览写结束时刻与逐份答卷哪天删除，页头没有“改截止与上限”“关闭问卷”", async () => {
        const {harness} = await openResults(published(3, {state: "closed", endedAt: isoAfter(-1), responsesRetainUntil: isoAfter(179)}));
        expect(flat(overview(harness))).toContain(results.overview.closedEarly);
        expect(flat(overview(harness))).toContain(fill(results.overview.deleteOn, {date: localDay(isoAfter(179))}));
        expect(headButton(harness, results.limits)).toBeUndefined();
        expect(headButton(harness, results.close)).toBeUndefined();
    });

    it("逐份答卷已按保留天数删除：概览写“已删除”，汇总照旧，逐份答卷不能展开也不取", async () => {
        const {harness} = await openResults(published(3, {state: "closed", endedAt: isoAfter(-200), responsesDeletedAt: isoAfter(-20)}));
        expect(flat(overview(harness))).toContain(results.overview.deleted);
        expect(bars(harness, "q1")[0]).toEqual(["长篇", "1", "33.3%"]);
        expect(section(harness).dataset.surveyResponses).toBe("deleted");
        expect(section(harness).querySelector("button[aria-expanded]")).toBeNull();
        await nextTask();
        expect(responseQueries(harness)).toEqual([]);
    });
});

describe("逐份答卷", () => {
    it("默认收起、不取；展开才取第一页；答案里的标记当纯文字", async () => {
        const {harness} = await openResults(published(23));
        expect(section(harness).dataset.surveyResponses).toBe("collapsed");
        await nextTask();
        expect(responseQueries(harness)).toEqual([]);

        await expand(harness);
        expect(section(harness).dataset.surveyResponses).toBe("open");
        expect(responseQueries(harness)).toEqual([{page: "1", pageSize: "20"}]);
        expect(responseIds(harness)).toHaveLength(20);
        const first = harness.target.querySelector<HTMLElement>(`[data-survey-response="${responseItem(0, {}).responseId}"]`)!;
        expect(first.textContent).toContain("<b>粗体</b>");
        expect(first.querySelector("b")).toBeNull();
        expect(flat(first)).toContain(text.environment.oses.windows);
        expect(flat(first)).toContain(fill(results.responses.rating, {value: 5, max: 5}));
        // 20 份都是同一天的：菜单按钮的名字靠“第几份”分开。
        const menuNames = [...section(harness).querySelectorAll<HTMLElement>("[data-survey-response-menu]")].map((element) => element.getAttribute("aria-label"));
        expect(new Set(menuNames).size).toBe(20);
    });

    it("删除一份要确认；成功后份数、汇总与这一页都重取；最后一页删空了退回上一页", async () => {
        const {harness, survey} = await openResults(published(21));
        await expand(harness);
        // 翻到第 2 页：只有第 21 份。
        const pager = [...section(harness).querySelectorAll<HTMLButtonElement>("nav button")].find((element) => element.textContent?.trim() === "2")!;
        pager.click();
        await vi.waitFor(() => expect(responseIds(harness)).toEqual([responseItem(20, {}).responseId]));
        expect(responseQueries(harness).at(-1)).toEqual({page: "2", pageSize: "20", anchor: FEEDBACK_ANCHOR});

        const target = responseItem(20, {}).responseId;
        await openMenu(harness.target.querySelector<HTMLElement>(`[data-survey-response-menu="${target}"]`)!);
        document.body.querySelector<HTMLElement>('[role="menuitem"]')!.click();
        const dialog = await confirmDialog();
        expect(dialog.textContent).toContain(results.deleteResponse.title);
        dialog.querySelector<HTMLButtonElement>("[data-site-admin-confirm-button]")!.click();

        // 第 2 页空了：退回第 1 页再取。
        await vi.waitFor(() => expect(responseQueries(harness).at(-1)).toMatchObject({page: "1"}), {timeout: SETTLE_TIMEOUT_MS});
        await vi.waitFor(() => expect(responseIds(harness)).toHaveLength(20));
        expect(responseIds(harness)).not.toContain(target);
        expect(survey.responses).toHaveLength(20);
        await vi.waitFor(() => expect(flat(overview(harness))).toMatch(/^答卷20\/ /u));
        expect(harness.requests.filter((request) => request.method === "GET" && request.path === FEEDBACK_URLS.results(ID))).toHaveLength(2);
        // 第 21 份第 1 题选的是 o3（20 % 3 = 2）：同人从 7 减到 6。
        await vi.waitFor(() => expect(bars(harness, "q1")[2]).toEqual(["同人", "6", "30.0%"]));
    });
});

describe("关闭与改截止、上限", () => {
    it("关闭问卷要确认，成功后换成已关闭的样子", async () => {
        const {harness, survey} = await openResults(published(3));
        headButton(harness, results.close)!.click();
        const dialog = await confirmDialog();
        expect(dialog.textContent).toContain(fill(results.closeConfirm.title, {title: "写作习惯小调查"}));
        dialog.querySelector<HTMLButtonElement>("[data-site-admin-confirm-button]")!.click();
        await vi.waitFor(() => expect(headButton(harness, results.close)).toBeUndefined(), {timeout: SETTLE_TIMEOUT_MS});
        expect(headButton(harness, results.limits)).toBeUndefined();
        expect(survey.detail.state).toBe("closed");
        expect(flat(overview(harness))).toContain(fill(results.overview.deleteOn, {date: localDay(isoAfter(180))}));
    });

    it("改截止与上限：只发改过的项；上限少于已收的份数时不能保存；保存后概览写新的上限", async () => {
        const {harness, survey} = await openResults(published(30));
        headButton(harness, results.limits)!.click();
        await vi.waitFor(() => expect(document.body.querySelector("[data-survey-limits]")).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
        const dialog = document.body.querySelector<HTMLElement>("[data-survey-limits]")!;
        const label = [...dialog.querySelectorAll<HTMLLabelElement>("label[for]")].find((element) => element.textContent?.trim() === results.limitsDialog.maxResponses)!;
        const max = document.getElementById(label.htmlFor) as HTMLInputElement;
        const submit = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((element) => element.textContent?.trim() === results.limitsDialog.submit)!;

        type(max, "29");
        await vi.waitFor(() => expect(submit.disabled).toBe(true));
        expect(flat(dialog)).toContain(fill(results.limitsDialog.rules.maxResponses, {min: 30, max: "100,000"}));

        type(max, "6000");
        await vi.waitFor(() => expect(submit.disabled).toBe(false));
        submit.click();
        await vi.waitFor(() => expect(document.body.querySelector("[data-survey-limits]")).toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
        expect(harness.requests.filter((request) => request.method === "PATCH").map((request) => request.body)).toEqual([{maxResponses: 6000}]);
        expect(survey.detail.maxResponses).toBe(6000);
        await vi.waitFor(() => expect(flat(overview(harness))).toContain(fill(results.overview.of, {max: "6,000"})));
    });

    it("关闭时问卷已经不在发布中（not_published）：确认框写原因，页面重读，换成已关闭的样子", async () => {
        const {harness, survey} = await openResults(published(3));
        headButton(harness, results.close)!.click();
        const dialog = await confirmDialog();
        survey.detail = {...survey.detail, state: "closed", endedAt: isoAfter(0), responsesRetainUntil: isoAfter(180)};
        dialog.querySelector<HTMLButtonElement>("[data-site-admin-confirm-button]")!.click();
        await vi.waitFor(() => expect(dialog.textContent).toContain(zhCN.errors.feedback.not_published), {timeout: SETTLE_TIMEOUT_MS});
        await vi.waitFor(() => expect(headButton(harness, results.close)).toBeUndefined(), {timeout: SETTLE_TIMEOUT_MS});
        expect(headButton(harness, results.limits)).toBeUndefined();
        expect(flat(overview(harness))).toContain(fill(results.overview.deleteOn, {date: localDay(isoAfter(180))}));
    });

    it("改上限时问卷已经不在发布中（not_published）：页面重读，页头不再有“改截止与上限”", async () => {
        const {harness, survey} = await openResults(published(3));
        const {max, submit} = await openLimits(harness);
        survey.detail = {...survey.detail, state: "closed", endedAt: isoAfter(0), responsesRetainUntil: isoAfter(180)};
        type(max, "6000");
        await vi.waitFor(() => expect(submit.disabled).toBe(false));
        submit.click();
        await vi.waitFor(() => expect(headButton(harness, results.limits)).toBeUndefined(), {timeout: SETTLE_TIMEOUT_MS});
        expect(harness.requests.filter((request) => request.method === "PATCH").map((request) => request.body)).toEqual([{maxResponses: 6000}]);
        expect(survey.detail.maxResponses).toBe(5000);
    });

    it("改截止与上限的对话框开着过了截止时刻：按点保存的那一刻判，不发，写截止的规则", async () => {
        const {harness} = await openResults(published(3, {closesAt: closesAfter(5 / (24 * 60))}));
        const {dialog, max, submit} = await openLimits(harness);
        type(max, "6000");
        await vi.waitFor(() => expect(submit.disabled).toBe(false));
        harness.clock.advance(10 * 60_000);
        submit.click();
        await vi.waitFor(() => expect(flat(dialog)).toContain(fill(results.limitsDialog.rules.closesAt, {days: CLOSES_WITHIN_DAYS})));
        expect(submit.disabled).toBe(true);
        await nextTask();
        expect(harness.requests.filter((request) => request.method === "PATCH")).toEqual([]);
    });
});

describe("路由与状态对不上", () => {
    it("草稿打开结果页：换成出题页", async () => {
        const fake: FeedbackServer = {surveys: [{detail: surveyDetail("draft-1"), responses: []}], otherPublished: 0};
        const harness = startAt("/admin/surveys/draft-1", {session: {role: "admin", consentRequired: false}, handlers: feedbackHandlers(fake)});
        await settledAt(harness, "/admin/surveys/draft-1/edit", "admin-survey-edit");
    });

    it("删除问卷在页头的更多里，要确认，成功后回列表", async () => {
        const {harness, survey} = await openResults(published(0));
        await openMenu(harness.target.querySelector<HTMLElement>(`header [aria-label="${text.more}"]`)!);
        document.body.querySelector<HTMLElement>('[role="menuitem"]')!.click();
        const dialog = await confirmDialog();
        dialog.querySelector<HTMLButtonElement>("[data-site-admin-confirm-button]")!.click();
        await settledAt(harness, "/admin/surveys", "admin-surveys");
        expect(survey.deleted).toBe(true);
    });
});
