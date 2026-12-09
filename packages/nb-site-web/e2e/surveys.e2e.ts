/**
 * 管理面板问卷三页的浏览器场景（w00053 t04 计划 3.4 与第 8 节“测试分工”第 3 段；`site.feedback` 输出 16 到 18）：列表、出题、结果。
 * 构建产物加假接口（`fake-api.ts` 的反馈部分，数据在 `fixtures/feedback.ts`），以管理员的会话打开；1440 与 1024 两个桌面宽各跑一遍。
 * 只量 happy-dom 量不了的：真实布局、保存队列的先后、路由换页、窄窗口里预览收进抽屉。各页的筛选与文案键在组件测试里。
 *
 * 这些用例先于实现写成，只照 Spec 与计划的属性表定位：表里有的用 `data-survey-*`，没有的（题干输入框、各按钮、菜单项）按角色与文字找。
 * 等的都是可观察的状态（属性、请求记录、地址），不按固定时长等；保存的先后用假接口里“拦在半路”的请求排出来。
 *
 * 看不出的几件事（变异检查在实现之后做）：保存期间的改动是否合进下一次，靠假接口数 `PUT` 同时在途的最大数（`feedbackPuts.max`）；
 * 冲突后不再自动保存，靠“重新读出”之前没有第二个 `PUT`。
 */

import {
    AdminResponseItem,
    AdminSurveyItem,
    ResponseListResponse,
    SurveyDetail,
    SurveyResults,
    surveyIssues,
} from "@notnotype/nb-site-feedback-contract";
import type {SurveyContent} from "@notnotype/nb-site-feedback-contract";
import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {Value} from "typebox/value";

import {feedbackPath, installFakeIdentity, publishedActiveOf, resultsOf, surveyDetailOf, surveyItemOf} from "./fake-api";
import type {FakeIdentity} from "./fake-api";
import {
    BLANK_ID,
    CLOSED_ID,
    DRAFT_ID,
    INVALID_ID,
    INVALID_PATHS,
    PUBLISHED_ID,
    PURGED_ID,
    feedbackSurveys,
    fullQuotaSurveys,
    responseId,
} from "./fixtures/feedback";
import type {FakeSurvey} from "./fixtures/feedback";
import {box} from "./geometry";

/** 1440 是定稿的宽度；1024 时主区窄于 1100 像素，出题页的预览收进抽屉（计划 3.4 窄窗口）。 */
const VIEWPORTS = [{name: "1440", width: 1440, height: 900}, {name: "1024", width: 1024, height: 768}] as const;

let fake: FakeIdentity;

test.afterEach(() => {
    expect(fake.unexpected).toEqual([]);
    expect(fake.contractViolations).toEqual([]);
});

const pageOf = (name: "admin-surveys" | "admin-survey-edit" | "admin-survey"): string => `[data-site-page="${name}"]`;
const card = (page: Page, id: string): Locator => page.locator(`[data-survey-question-card="${id}"]`);
const saveState = (page: Page): Locator => page.locator("[data-survey-save-state]");
const titleInput = (page: Page): Locator => page.getByLabel("标题", {exact: true});
const record = (id: string): FakeSurvey => {
    const found = fake.surveys.find((survey) => survey.id === id);
    if (found === undefined) throw new Error(`假接口里没有问卷 ${id}`);
    return found;
};
/** 地址以 `/admin/surveys/<id>` 加后缀结束（`/edit` 或没有）。 */
const urlOf = (id: string, suffix = ""): RegExp => new RegExp(`/admin/surveys/${id}${suffix}$`, "u");

/** 假接口收到的某类请求（`方法 路径前缀`），按先后。 */
function requests(prefix: string): {readonly request: string; readonly body: unknown}[] {
    return fake.feedbackRequests.filter((entry) => entry.request.startsWith(prefix));
}

/**
 * 把第一个满足条件的请求拦在半路，直到 `release()`；放行后它才按表生效，之后的请求照常。用来排出“保存中”的那一段时间，
 * 免得靠掐表去撞。
 */
function hold(identity: FakeIdentity, matches: (request: string) => boolean): {readonly release: () => void} {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    let taken = false;
    identity.feedback = async (request) => {
        if (taken || !matches(request)) return undefined;
        taken = true;
        await gate;
        return undefined;
    };
    return {release};
}

/** 确认类对话框的确认按钮：页脚两个按钮，取消在前、确认在后。 */
/** 管理面板的确认框（`AdminConfirmDialog`，建在 `AlertDialog` 上，角色是 alertdialog）里最后一颗按钮：确认。 */
const confirmButton = (page: Page): Locator => page.getByRole("alertdialog").getByRole("button").last();

async function pageOverflowX(page: Page): Promise<number> {
    return page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
}

/**
 * 一道题的汇总里，按先后出现的 (文字, 数字) 对：文字之后出现这个数字。拿去比 innerText（按版式分行）：选项、份数与比例各在一格
 * （`dt`、`dd`），textContent 会把它们连成一串（“1252.2%”）。
 */
function inOrder(...pairs: readonly (readonly [string, string])[]): RegExp {
    return new RegExp(pairs.map(([label, count]) => `${label}[\\s\\S]*?(?<![\\d.])${count}(?![\\d])`).join("[\\s\\S]*?"), "u");
}

async function openEditor(page: Page, id: string): Promise<void> {
    await page.goto(`/admin/surveys/${id}/edit`);
    await expect(page.locator(pageOf("admin-survey-edit"))).toBeVisible();
    await expect(titleInput(page)).toBeVisible();
}

async function openResults(page: Page, id: string): Promise<void> {
    await page.goto(`/admin/surveys/${id}`);
    await expect(page.locator(pageOf("admin-survey"))).toBeVisible();
    await expect(page.locator("[data-survey-overview]")).toBeVisible();
}

test("夹具与合同对过：每份问卷的内容、详情、列表项、汇总与逐份答卷都合 schema，草稿合草稿的规则，能发布的合发布的规则", async ({page}) => {
    fake = await installFakeIdentity(page, {session: "admin"});
    const all = [...feedbackSurveys(), ...fullQuotaSurveys()];
    for (const survey of all) {
        const content = {title: survey.title, intro: survey.intro, closesAt: survey.closesAt, audience: survey.audience, questions: survey.questions} satisfies Record<keyof SurveyContent, unknown>;
        expect({id: survey.id, draftIssues: surveyIssues(content, "draft")}).toEqual({id: survey.id, draftIssues: []});
        expect({id: survey.id, detail: Value.Check(SurveyDetail, surveyDetailOf(survey, publishedActiveOf(all)))}).toEqual({id: survey.id, detail: true});
        expect({id: survey.id, item: Value.Check(AdminSurveyItem, surveyItemOf(survey))}).toEqual({id: survey.id, item: true});
        expect({id: survey.id, results: Value.Check(SurveyResults, resultsOf(survey))}).toEqual({id: survey.id, results: true});
        for (const response of survey.responses) expect(Value.Check(AdminResponseItem, response)).toBe(true);
    }
    const sample = {items: record(PUBLISHED_ID).responses.slice(0, 20), total: 23, page: 1, pageSize: 20, anchor: "d20261130", responsesDeletedAt: null};
    expect(Value.Check(ResponseListResponse, sample)).toBe(true);
    for (const id of [DRAFT_ID, PUBLISHED_ID]) {
        const survey = record(id);
        expect(surveyIssues({id, title: survey.title, intro: survey.intro, closesAt: survey.closesAt, audience: survey.audience, questions: survey.questions}, "publish", Date.now())).toEqual([]);
    }
    const invalid = record(INVALID_ID);
    const issues = surveyIssues({id: invalid.id, title: invalid.title, intro: invalid.intro, closesAt: invalid.closesAt, audience: invalid.audience, questions: invalid.questions}, "publish", Date.now());
    expect(issues.map((issue) => issue.path)).toEqual([...INVALID_PATHS]);
});

for (const viewport of VIEWPORTS) {
    test.describe(viewport.name, () => {
        test.use({viewport: {width: viewport.width, height: viewport.height}});

        // ---- 列表（site.feedback 输出 16） ----

        test("列表：工具条写“已发布 1 / 5”，空标题写“未命名问卷”，点草稿进出题页、点已发布与已关闭进结果页；没有页面级横向滚动", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            await page.goto("/admin/surveys");
            await expect(page.locator(pageOf("admin-surveys"))).toBeVisible();
            await expect(page.locator("[data-survey-row]")).toHaveCount(6);

            const quota = page.locator("[data-survey-quota]");
            await expect(quota).toHaveAttribute("data-survey-quota", "1/5");
            await expect(quota).toHaveText("已发布 1 / 5");
            await expect(page.locator(`[data-survey-row="${BLANK_ID}"]`)).toContainText("未命名问卷");
            await expect(page.locator(`[data-survey-row="${DRAFT_ID}"]`)).toContainText("第一次打开时卡在哪里");
            expect(await pageOverflowX(page)).toBe(0);

            // 不满 5 份时计数不是警告色（满了的那一格在下一条用例里与警告色对照）。
            const colors = await quota.evaluate((element) => {
                const probe = document.createElement("span");
                probe.style.color = "var(--status-warning)";
                element.append(probe);
                const warning = getComputedStyle(probe).color;
                probe.remove();
                return {quota: getComputedStyle(element).color, warning};
            });
            expect(colors.quota).not.toBe(colors.warning);

            await page.locator(`[data-survey-row="${DRAFT_ID}"]`).click();
            await expect(page).toHaveURL(urlOf(DRAFT_ID, "/edit"));
            await expect(page.locator(pageOf("admin-survey-edit"))).toBeVisible();
            await page.goBack();
            await expect(page.locator(pageOf("admin-surveys"))).toBeVisible();

            await page.locator(`[data-survey-row="${PUBLISHED_ID}"]`).click();
            await expect(page).toHaveURL(urlOf(PUBLISHED_ID));
            await expect(page.locator(pageOf("admin-survey"))).toBeVisible();
            await page.goBack();
            await expect(page.locator(pageOf("admin-surveys"))).toBeVisible();

            await page.locator(`[data-survey-row="${CLOSED_ID}"]`).click();
            await expect(page).toHaveURL(urlOf(CLOSED_ID));
            await expect(page.locator(pageOf("admin-survey"))).toBeVisible();
        });

        test("列表：已发布满 5 份时计数换成警告色，“新建问卷”照样能用（新建的是草稿）", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin", surveys: fullQuotaSurveys()});
            await page.goto("/admin/surveys");
            const quota = page.locator("[data-survey-quota]");
            await expect(quota).toHaveAttribute("data-survey-quota", "5/5");
            await expect(quota).toHaveText("已发布 5 / 5");
            const colors = await quota.evaluate((element) => {
                const probe = document.createElement("span");
                probe.style.color = "var(--status-warning)";
                element.append(probe);
                const warning = getComputedStyle(probe).color;
                probe.remove();
                return {quota: getComputedStyle(element).color, warning};
            });
            expect(colors.quota).toBe(colors.warning);
            await expect(page.locator("[data-survey-new]")).toBeEnabled();
        });

        test("列表：新建问卷连点只发一次请求，成功后进出题页，新草稿显示“未命名问卷”", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            const gate = hold(fake, (request) => request === `POST ${feedbackPath()}`);
            await page.goto("/admin/surveys");
            const button = page.locator("[data-survey-new]");
            await expect(button).toBeVisible();
            await button.click();
            await expect.poll(() => requests(`POST ${feedbackPath()}`).length).toBe(1);
            // 第一次的请求还在途中：再点一次（按钮停用时点不动，没停用时页面要自己拦下）。
            await button.evaluate((element) => (element as HTMLButtonElement).click());
            gate.release();
            await expect(page).toHaveURL(urlOf("new-draft-1", "/edit"));
            await expect(page.locator(pageOf("admin-survey-edit"))).toBeVisible();
            await expect(page.locator(`${pageOf("admin-survey-edit")} h1`)).toHaveText("未命名问卷");
            expect(requests(`POST ${feedbackPath()}`)).toHaveLength(1);
            expect(fake.surveys).toHaveLength(7);
        });

        test("列表：新建失败时留在列表，按钮恢复可点，没有多出问卷", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin", feedback: (request) => (request === `POST ${feedbackPath()}` ? {status: 503, body: {error: {code: "unavailable"}}} : undefined)});
            await page.goto("/admin/surveys");
            await page.locator("[data-survey-new]").click();
            await expect.poll(() => requests(`POST ${feedbackPath()}`).length).toBe(1);
            await expect(page.locator("[data-survey-new]")).toBeEnabled();
            await expect(page).toHaveURL(/\/admin\/surveys$/u);
            await expect(page.locator(pageOf("admin-surveys"))).toBeVisible();
            expect(fake.surveys).toHaveLength(6);
        });

        // ---- 路由与状态对不上（计划 3.4） ----

        test("路由对不上：已发布与已关闭的问卷打开出题页，换成结果页", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            await page.goto(`/admin/surveys/${PUBLISHED_ID}/edit`);
            await expect(page).toHaveURL(urlOf(PUBLISHED_ID));
            await expect(page.locator(pageOf("admin-survey"))).toBeVisible();
            await page.goto(`/admin/surveys/${CLOSED_ID}/edit`);
            await expect(page).toHaveURL(urlOf(CLOSED_ID));
            await expect(page.locator(pageOf("admin-survey"))).toBeVisible();
            await expect(page.locator(pageOf("admin-survey-edit"))).toHaveCount(0);
        });

        test("路由对不上：草稿打开结果页，换成出题页", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            await page.goto(`/admin/surveys/${DRAFT_ID}`);
            await expect(page).toHaveURL(urlOf(DRAFT_ID, "/edit"));
            await expect(page.locator(pageOf("admin-survey-edit"))).toBeVisible();
            await expect(page.locator(pageOf("admin-survey"))).toHaveCount(0);
        });

        test("路由对不上：问卷已经不在了，回列表并在页脚写“这份问卷已经不在了”", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            await page.goto("/admin/surveys/gone-survey/edit");
            await expect(page).toHaveURL(/\/admin\/surveys$/u);
            await expect(page.locator(pageOf("admin-surveys"))).toBeVisible();
            await expect(page.getByText("这份问卷已经不在了")).toBeVisible();
        });

        // ---- 出题（site.feedback 输出 17） ----

        test("出题：改了停顿后自动保存，保存期间的改动合进下一次，用上一次回应的 revision；状态格经过 saving 到 saved", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            const gate = hold(fake, (request) => request.startsWith("PUT "));
            await openEditor(page, DRAFT_ID);
            const base = record(DRAFT_ID).revision;

            await titleInput(page).fill("新标题 A");
            await expect(saveState(page)).toHaveAttribute("data-survey-save-state", "saving");
            // 第一次保存还没回：再改一处，失焦触发的保存要排在它后面。
            await page.getByLabel("说明", {exact: true}).fill("第二处改动");
            await page.keyboard.press("Tab");
            gate.release();

            await expect.poll(() => record(DRAFT_ID).revision).toBe(base + 2);
            await expect(saveState(page)).toHaveAttribute("data-survey-save-state", "saved");
            expect({title: record(DRAFT_ID).title, intro: record(DRAFT_ID).intro}).toEqual({title: "新标题 A", intro: "第二处改动"});
            const puts = requests("PUT ");
            expect(puts).toHaveLength(2);
            expect((puts[0]!.body as {revision: number}).revision).toBe(base);
            expect((puts[1]!.body as {revision: number}).revision).toBe(base + 1);
            expect(fake.feedbackPuts.max).toBe(1);
            await expect(page.locator(`${pageOf("admin-survey-edit")} h1`)).toHaveText("新标题 A");
        });

        test("出题：新加的题与选项编号取这份草稿里已用过的最大号加一（选项整份草稿共用一个计数），Ctrl+S 立即保存", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            await openEditor(page, DRAFT_ID);
            await page.getByRole("button", {name: "添加题目"}).click();
            await expect(card(page, "q6")).toBeVisible();
            await page.keyboard.press("Control+s");
            await expect.poll(() => record(DRAFT_ID).questions.map((question) => question.id)).toEqual(["q1", "q2", "q3", "q4", "q5", "q6"]);
            await expect(saveState(page)).toHaveAttribute("data-survey-save-state", "saved");

            // 新题若带着选项，也从整份草稿的计数里取号；q1 新加的选项接在它们之后。
            const usedMax = Math.max(...record(DRAFT_ID).questions.flatMap((question) => ("options" in question ? question.options : []).map((option) => Number(option.id.slice(1)))));
            await card(page, "q1").getByRole("button", {name: "添加选项"}).click();
            await page.keyboard.press("Control+s");
            await expect.poll(() => {
                const first = record(DRAFT_ID).questions[0];
                return first?.kind === "single" ? first.options.map((option) => option.id) : [];
            }).toEqual(["o1", "o2", "o3", "o4", `o${String(usedMax + 1)}`]);
        });

        test("出题：版本冲突后状态格写 stale，发布不可用，不再自动保存，编辑区仍可用；重新读出先确认再取回服务端那一份", async ({page}) => {
            fake = await installFakeIdentity(page, {
                session: "admin",
                feedback: (request) => (request.startsWith("PUT ") ? {status: 409, body: {error: {code: "stale_revision"}}} : undefined),
            });
            await openEditor(page, DRAFT_ID);
            await titleInput(page).fill("我的改动");
            await page.keyboard.press("Tab");
            await expect(saveState(page)).toHaveAttribute("data-survey-save-state", "stale");
            await expect(page.locator("[data-survey-publish]")).toBeDisabled();
            await expect(titleInput(page)).toBeEnabled();

            // 冲突之后再改：不再发保存。
            await page.getByLabel("说明", {exact: true}).fill("后来的改动");
            await page.keyboard.press("Tab");
            await expect(saveState(page)).toHaveAttribute("data-survey-save-state", "stale");

            // 服务端那一份已经被别人改过。
            const server = record(DRAFT_ID);
            server.title = "别人改的标题";
            server.revision += 1;
            fake.feedback = () => undefined;
            await page.getByRole("button", {name: "重新读出"}).click();
            // 本地有没存上的改动，先确认。
            await confirmButton(page).click();
            await expect(titleInput(page)).toHaveValue("别人改的标题");
            await expect(saveState(page)).toHaveAttribute("data-survey-save-state", "saved");
            await expect(page.locator("[data-survey-publish]")).toBeEnabled();
            expect(requests("PUT ")).toHaveLength(1);
        });

        test("出题：点发布时校验出错，摘要计数写在状态格里，错误写在各自控件下预留的一行，不推动编辑区，也不弹确认框", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            await openEditor(page, INVALID_ID);
            const layout = async () => ({title: await titleInput(page).boundingBox(), first: await box(page, '[data-survey-question-card="q1"]'), second: await box(page, '[data-survey-question-card="q2"]')});
            const before = await layout();
            await page.locator("[data-survey-publish]").click();
            await expect(page.locator("[data-survey-issues]")).toHaveAttribute("data-survey-issues", String(INVALID_PATHS.length));
            for (const path of INVALID_PATHS) {
                const line = page.locator(`[data-survey-error="${path}"]`);
                await expect(line).toBeVisible();
                await expect(line).toHaveText(/\S/u);
            }
            expect(await layout()).toEqual(before);
            await expect(page.getByRole("alertdialog")).toHaveCount(0);
            expect(requests("POST " + feedbackPath(`/${INVALID_ID}/publish`))).toHaveLength(0);
        });

        test("出题：发布先等在途的保存完成，通过校验后确认，发布成功换成结果页，后退不回到出题页", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            const gate = hold(fake, (request) => request.startsWith("PUT "));
            await page.goto("/admin/surveys");
            await page.locator(`[data-survey-row="${DRAFT_ID}"]`).click();
            await expect(page.locator(pageOf("admin-survey-edit"))).toBeVisible();
            const base = record(DRAFT_ID).revision;

            await titleInput(page).fill("改过的标题");
            await page.locator("[data-survey-publish]").click();
            await expect(saveState(page)).toHaveAttribute("data-survey-save-state", "saving");
            gate.release();

            const dialog = page.getByRole("alertdialog");
            await expect(dialog).toBeVisible();
            await expect(dialog).toContainText("改过的标题");
            await expect(dialog).toContainText("不能改题目");
            await confirmButton(page).click();

            await expect(page).toHaveURL(urlOf(DRAFT_ID));
            await expect(page.locator(pageOf("admin-survey"))).toBeVisible();
            expect(record(DRAFT_ID).state).toBe("published");
            expect(record(DRAFT_ID).title).toBe("改过的标题");
            // 保存先于发布，发布带的是保存回应里的 revision。
            const order = fake.feedbackRequests.map((entry) => entry.request);
            const publishPath = `POST ${feedbackPath(`/${DRAFT_ID}/publish`)}`;
            expect(order.findIndex((request) => request.startsWith("PUT "))).toBeLessThan(order.indexOf(publishPath));
            expect(requests(publishPath)[0]!.body).toEqual({revision: base + 1});

            await page.goBack();
            await expect(page.locator(pageOf("admin-surveys"))).toBeVisible();
        });

        test("出题：已发布且没结束的已有 5 份时，发布不可用并写原因", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin", surveys: fullQuotaSurveys()});
            await openEditor(page, DRAFT_ID);
            await expect(page.locator("[data-survey-publish]")).toBeDisabled();
            await expect(page.locator(pageOf("admin-survey-edit"))).toContainText(/已发布 5 \/ 5/u);
        });

        if (viewport.width >= 1440) {
            test("出题：宽窗口里预览与编辑并排，预览不可操作、随编辑实时变，没有“预览”按钮与页面级横向滚动", async ({page}) => {
                fake = await installFakeIdentity(page, {session: "admin"});
                await openEditor(page, DRAFT_ID);
                const preview = page.locator("[inert]");
                await expect(preview.getByText("你现在主要在写什么？")).toBeVisible();
                await expect(page.getByRole("button", {name: "预览", exact: true})).toHaveCount(0);
                expect(await pageOverflowX(page)).toBe(0);

                await titleInput(page).fill("实时变的标题");
                await expect(preview.getByText("实时变的标题")).toBeVisible();
                await card(page, "q1").locator("input").first().fill("改过的第一题");
                await expect(preview.getByText("改过的第一题")).toBeVisible();
                // 预览里只有页头那一个真的“发布”按钮。
                await expect(page.locator("[data-survey-publish]")).toHaveCount(1);
            });
        } else {
            test("出题：窄窗口里预览收进抽屉，页头有“预览”按钮，点开能看到、按 Esc 收回；没有页面级横向滚动", async ({page}) => {
                fake = await installFakeIdentity(page, {session: "admin"});
                await openEditor(page, DRAFT_ID);
                const prompt = page.locator("[inert]").getByText("你现在主要在写什么？");
                await expect(prompt).toBeHidden();
                expect(await pageOverflowX(page)).toBe(0);

                await page.getByRole("button", {name: "预览", exact: true}).click();
                await expect(prompt).toBeVisible();
                await page.keyboard.press("Escape");
                await expect(prompt).toBeHidden();
            });
        }

        // ---- 结果（site.feedback 输出 18） ----

        test("结果：概览写份数与上限、每题汇总的分母是这道题作答的份数，评分给均分，文字题只给作答份数", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            await openResults(page, PUBLISHED_ID);
            const overview = page.locator("[data-survey-overview]");
            await expect(overview).toContainText("23");
            await expect(overview).toContainText(/5[, ]?000/u);
            expect(await pageOverflowX(page)).toBe(0);

            const tally = (id: string): Locator => page.locator(`[data-survey-tally="${id}"]`);
            await expect.poll(() => tally("q1").innerText()).toMatch(inOrder(["长篇小说", "12"], ["短篇或中篇", "6"], ["同人", "3"], ["别的", "2"]));
            await expect.poll(() => tally("q2").innerText()).toMatch(inOrder(["正文编辑", "23"], ["Agent 对话", "12"], ["设定与世界", "8"], ["剧情与伏笔", "0"]));
            await expect(tally("q3")).toContainText("3.6");
            await expect(tally("q3")).toContainText("很不顺手");
            await expect(tally("q3")).toContainText("很顺手");
            await expect(tally("q4")).toContainText("15");
            // 选答题：分母是 18 份作答，不是 23 份答卷。
            await expect.poll(() => tally("q5").innerText()).toMatch(inOrder(["起草段落", "9"], ["挑问题", "5"], ["查设定", "3"], ["基本不用", "1"]));
            await expect(tally("q5")).toContainText(/50(\.0)?\s*%/u);
            await expect(tally("q5")).not.toContainText("39.1");
        });

        test("结果：已关闭的概览写逐份答卷留到哪天；已按保留天数删除的写“已删除”，汇总照旧，逐份答卷不能展开也不取", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            await openResults(page, CLOSED_ID);
            await expect(page.locator("[data-survey-overview]")).toContainText(/\d{4}\s*[-/.年]\s*\d{1,2}/u);
            await expect(page.locator("[data-survey-responses]")).toHaveAttribute("data-survey-responses", "collapsed");

            await openResults(page, PURGED_ID);
            await expect(page.locator("[data-survey-overview]")).toContainText("已删除");
            await expect.poll(() => page.locator(`[data-survey-tally="q1"]`).innerText()).toMatch(inOrder(["顺手", "25"], ["还行", "10"]));
            const section = page.locator("[data-survey-responses]");
            await expect(section).toHaveAttribute("data-survey-responses", "deleted");
            await expect(section.locator("button[aria-expanded]")).toHaveCount(0);
            expect(requests("GET ").filter((entry) => entry.request.includes(`/${PURGED_ID}/responses`))).toHaveLength(0);
        });

        test("结果：逐份答卷默认收起、展开时才取第一页，文字当纯文字显示；删除一份要确认，成功后份数与汇总重取", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            await openResults(page, PUBLISHED_ID);
            await expect(page.locator(`[data-survey-tally="q1"]`)).toBeVisible();
            const section = page.locator("[data-survey-responses]");
            const responsesPath = `GET ${feedbackPath(`/${PUBLISHED_ID}/responses`)}`;
            await expect(section).toHaveAttribute("data-survey-responses", "collapsed");
            await expect(page.locator("[data-survey-response]")).toHaveCount(0);
            expect(requests(responsesPath)).toHaveLength(0);

            await section.locator("button[aria-expanded]").first().click();
            await expect(section).toHaveAttribute("data-survey-responses", "open");
            const first = page.locator(`[data-survey-response="${responseId(0)}"]`);
            await expect(first).toBeVisible();
            expect(requests(responsesPath).length).toBeGreaterThan(0);
            // 答案里的标记原样显示成文字，不被当作 HTML。
            await expect(first).toContainText("<b>粗体</b>");
            await expect(first.locator("b, img")).toHaveCount(0);

            // 删除第 2 份（第 1 题选了“长篇小说”）：汇总里它的计数少一。
            const target = responseId(1);
            await page.locator(`[data-survey-response-menu="${target}"]`).click();
            await page.getByRole("menuitem", {name: /删除/u}).click();
            await confirmButton(page).click();
            await expect(page.locator(`[data-survey-response="${target}"]`)).toHaveCount(0);
            expect(requests(`DELETE ${feedbackPath(`/${PUBLISHED_ID}/responses/${target}`)}`)).toHaveLength(1);
            await expect(page.locator("[data-survey-overview]")).toContainText("22");
            await expect.poll(() => page.locator(`[data-survey-tally="q1"]`).innerText()).toMatch(inOrder(["长篇小说", "11"], ["短篇或中篇", "6"]));
            expect(requests(`GET ${feedbackPath(`/${PUBLISHED_ID}/results`)}`).length).toBeGreaterThanOrEqual(2);
        });

        test("结果：改截止与上限的对话框，保存后概览写新的上限", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            await openResults(page, PUBLISHED_ID);
            await page.getByRole("button", {name: "改截止与上限"}).click();
            await expect(page.locator("[data-survey-limits]")).toBeVisible();
            const limits = page.getByRole("dialog");
            await limits.getByLabel("答卷上限").fill("6000");
            await limits.getByRole("button").last().click();
            await expect(page.locator("[data-survey-limits]")).toBeHidden();
            await expect(page.locator("[data-survey-overview]")).toContainText(/6[, ]?000/u);
            const patches = requests(`PATCH ${feedbackPath(`/${PUBLISHED_ID}`)}`);
            expect(patches).toHaveLength(1);
            expect((patches[0]!.body as {maxResponses?: number}).maxResponses).toBe(6000);
            expect(record(PUBLISHED_ID).maxResponses).toBe(6000);
        });

        test("结果：关闭问卷要确认，成功后换成已关闭的样子（没有“改截止与上限”“关闭问卷”）", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            await openResults(page, PUBLISHED_ID);
            await page.getByRole("button", {name: "关闭问卷"}).click();
            await expect(page.getByRole("alertdialog")).toBeVisible();
            await confirmButton(page).click();
            await expect(page.getByRole("button", {name: "关闭问卷"})).toHaveCount(0);
            await expect(page.getByRole("button", {name: "改截止与上限"})).toHaveCount(0);
            expect(requests(`POST ${feedbackPath(`/${PUBLISHED_ID}/close`)}`)).toHaveLength(1);
            expect(record(PUBLISHED_ID).state).toBe("closed");
        });

        test("结果：删除问卷在页头的更多里，要确认，成功后回列表，列表里没有它", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            await openResults(page, CLOSED_ID);
            await page.getByRole("button", {name: "更多", exact: true}).click();
            await page.getByRole("menuitem", {name: /删除/u}).click();
            await expect(page.getByRole("alertdialog")).toBeVisible();
            await confirmButton(page).click();
            await expect(page).toHaveURL(/\/admin\/surveys$/u);
            await expect(page.locator(pageOf("admin-surveys"))).toBeVisible();
            await expect(page.locator("[data-survey-row]")).toHaveCount(5);
            await expect(page.locator(`[data-survey-row="${CLOSED_ID}"]`)).toHaveCount(0);
            expect(requests(`DELETE ${feedbackPath(`/${CLOSED_ID}`)}`)).toHaveLength(1);
        });
    });
}

// 1009：经典滚动条占掉 15 像素时，1024 宽的窗口里内容区就只剩这么宽。
test("1024 宽的结果页（含滚动条占宽）：概览三格里的数与说明各占一行", async ({page}) => {
    fake = await installFakeIdentity(page, {session: "admin"});
    await page.setViewportSize(VIEWPORTS[1]);
    await openResults(page, PUBLISHED_ID);
    await expect(page.locator("[data-nb-site-transitioning]")).toHaveCount(0);
    for (const width of [VIEWPORTS[1].width, VIEWPORTS[1].width - 15]) {
        await page.setViewportSize({width, height: VIEWPORTS[1].height});
        const overview = await page.locator("[data-survey-overview]").evaluate((element) => ({
            overflow: element.scrollWidth - element.clientWidth,
            wrapped: [...element.querySelectorAll(":scope > div > span")].flatMap((span) => {
                const range = document.createRange();
                range.selectNodeContents(span);
                // 同一行里字号不同的两段（“23”与“/ 500 份”）顶边不一样高：按有没有整段落到另一段下面判折行。
                const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
                const folded = rects.some((rect) => rects.some((other) => rect.top >= other.bottom - 1));
                return folded ? [span.textContent] : [];
            }),
        }));
        expect(overview, `${width}`).toEqual({overflow: 0, wrapped: []});
    }
});

// 不写死某个宽度的版式：1024 与 1280 的主区都比“标题 + 状态格预留的宽度 + 右侧按钮”要的窄，状态格必须让位给标题。
// 1024 还多一颗“预览”按钮，所以标题短一些；两个标题取各自宽度下常见的长度，不是夹具里最短的那份。
for (const {width, title} of [{width: 1024, title: "第一次打开时卡在哪里，以及之后每一步"}, {width: 1280, title: "第一次打开时卡在哪里，以及之后每一步想做什么"}]) {
    test(`${width} 宽的出题页：标题完整显示，状态格出现与换字都不推动标题和右侧按钮`, async ({page}) => {
        fake = await installFakeIdentity(page, {session: "admin", surveys: feedbackSurveys().map((survey) => survey.id === DRAFT_ID ? {...survey, title} : survey)});
        await page.setViewportSize({width, height: 800});
        await openEditor(page, DRAFT_ID);
        const heading = page.locator(`${pageOf("admin-survey-edit")} h1`);
        await expect(heading).toHaveText(title);
        const truncated = (): Promise<number> => heading.evaluate((element) => element.scrollWidth - element.clientWidth);
        const placement = async () => ({title: await box(page, `${pageOf("admin-survey-edit")} h1`), publish: await box(page, "[data-survey-publish]")});
        expect(await truncated()).toBeLessThanOrEqual(0);
        const before = await placement();

        // 把保存拦在半路，状态格才停在“保存中”那一格上量；放行后换成“已保存”再量一遍。
        const gate = hold(fake, (request) => request.startsWith("PUT "));
        await page.getByLabel("说明", {exact: true}).fill("改一句说明，让状态格走一轮。");
        await expect(saveState(page)).toHaveAttribute("data-survey-save-state", "saving");
        expect(await placement()).toEqual(before);
        expect(await truncated()).toBeLessThanOrEqual(0);
        gate.release();
        await expect(saveState(page)).toHaveAttribute("data-survey-save-state", "saved");
        expect(await placement()).toEqual(before);
        expect(await truncated()).toBeLessThanOrEqual(0);
    });
}

// 窄于 1024 时状态格换到标题下面整行：冲突与保存失败的提示是写作数据的风险点，文字与按钮不能被裁掉，标题也不被压成省略号。
for (const width of [390, 768]) {
    for (const {name, feedback, button} of [
        {name: "版本冲突", feedback: {status: 409, body: {error: {code: "stale_revision"}}}, button: "重新读出"},
        {name: "保存失败", feedback: {status: 503, body: {error: {code: "unavailable"}}}, button: "重试"},
    ] as const) {
        test(`${String(width)} 宽的出题页：${name}时状态提示的文字与“${button}”按钮完整看得见，标题完整`, async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin", feedback: (request) => (request.startsWith("PUT ") ? feedback : undefined)});
            await page.setViewportSize({width, height: 900});
            await openEditor(page, DRAFT_ID);
            await titleInput(page).fill("我的改动");
            await page.keyboard.press("Tab");

            const status = page.locator("[data-survey-save-state]");
            await expect(status).toHaveAttribute("data-survey-save-state", name === "版本冲突" ? "stale" : "failed");
            const action = status.getByRole("button", {name: button});
            await expect(action).toBeVisible();
            const text = status.locator(".survey-edit__status-text > span");
            await expect(text).toHaveText(name === "版本冲突" ? "别人改过这份草稿，这里的改动没存上" : /^没存上：/u);

            // 文字没有被省略、状态格没有裁掉内容，整块落在视口里（按钮也是）。
            const clipped = await status.evaluate((element) => ({
                status: element.scrollWidth - element.clientWidth,
                text: [...element.querySelectorAll<HTMLElement>(".survey-edit__status-text > span")].map((span) => span.scrollWidth - span.clientWidth),
            }));
            expect(clipped.status).toBeLessThanOrEqual(0);
            expect(clipped.text.every((over) => over <= 0)).toBe(true);
            for (const target of [await action.boundingBox(), await text.boundingBox(), await status.boundingBox()]) {
                expect(target).not.toBeNull();
                expect(target!.x).toBeGreaterThanOrEqual(0);
                expect(target!.x + target!.width).toBeLessThanOrEqual(width);
            }

            const heading = page.locator(`${pageOf("admin-survey-edit")} h1`);
            await expect(heading).toHaveText("我的改动");
            expect(await heading.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
            // 状态在标题下面，不与标题同一行。
            const headBox = await heading.boundingBox();
            const statusBox = await status.boundingBox();
            expect(statusBox!.y).toBeGreaterThanOrEqual(headBox!.y + headBox!.height - 1);
        });
    }
}
