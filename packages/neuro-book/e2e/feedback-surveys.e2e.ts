/**
 * 应用里的问卷界面（docs/specs/feedback/surveys.md 输出 5 到 13，验收 2）：探针服务端装配时注入发行标记与收件地址，收件端是测试进程
 * 之外 Bun 子进程里的真实反馈模块（`support/feedback-ingest.ts`）；生产构建的前端（e2e 外壳），本机 Chrome，浏览器形态。
 *
 * 邀请（验收 2）要“告知记录在之前的运行写下”：先起一次不带问卷收件地址的运行，在里面关掉遥测的告知通知、停掉，再起带收件地址的那一次。
 * 别的用例直接从设置里的问卷入口作答：手动取清单只要求联网的前提成立（输出 2），与告知、基础统计无关。
 * 每个用例一个新的状态根与一个新的收件端库。
 */

import {rm} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {ProbeServer} from "./fixtures";
import {
    acknowledgeTelemetryNotice,
    activateWindow,
    answerAll,
    answerRequired,
    cancelButton,
    choose,
    entryNotice,
    envBlock,
    envToggle,
    finishButton,
    inviteNotice,
    nextButton,
    openSurveyEntry,
    openWorkbench,
    question,
    rawBody,
    startFeedbackApp,
    startFeedbackIngest,
    statusLine,
    submitButton,
    summary,
    summaryRows,
    surveyDialog,
    surveyDialogIn,
    surveyRow,
    winterSurvey,
} from "./support/feedback";
import type {FeedbackIngest} from "./support/feedback";

// 设置窗口与通知栈同屏：窗口默认 1280 宽时工作台落到窄版，1440 起版式稳定。
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let server: ProbeServer | null = null;
let ingest: FeedbackIngest | null = null;

test.beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "feedback-surveys");
});

test.afterEach(async () => {
    if (server !== null) expect(await server.stop()).toBe(0);
    server = null;
    if (ingest !== null) await ingest.shutdown();
    ingest = null;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const stateRoot = (): string => join(tmp, "state");

/** 起收件端并发布一份合适的问卷，交回收件端与问卷 id。 */
async function publishedSurvey(): Promise<{readonly ingest: FeedbackIngest; readonly surveyId: string}> {
    ingest = await startFeedbackIngest(join(tmp, "ingest"));
    return {ingest, surveyId: await ingest.publish(winterSurvey())};
}

test("验收 2：弹出邀请，参加、作答、勾上环境并提交；收件端连不上时标“待发送”，取消发送后回到可以作答", async ({page, browser}) => {
    // 两次服务端启动加一整条作答流程，机器忙时超过缺省的 60 秒。
    test.setTimeout(120_000);
    const {ingest: remote, surveyId} = await publishedSurvey();

    // 之前的运行：看过告知（输出“自动取清单与邀请的前提”）。
    const before = await startFeedbackApp(stateRoot(), tmp);
    await acknowledgeTelemetryNotice(browser, before.url);
    expect(await before.stop()).toBe(0);

    // 这一次运行：发行构建加收件地址，基础统计缺省开着。启动后自动取到清单，窗口在前台且有过操作时发邀请（输出 1、5）。
    server = await startFeedbackApp(stateRoot(), tmp, {origin: remote.origin});
    await openWorkbench(page, server.url);
    await activateWindow(page);

    const invite = inviteNotice(page);
    await expect(invite).toBeVisible();
    await expect(invite).toContainText("4");
    await expect(invite).toContainText("标识");
    await invite.getByRole("button", {name: "参加"}).click();

    await expect(surveyDialogIn(page, "answer")).toBeVisible();
    await answerAll(page);
    await expect(statusLine(page)).toContainText(/已答\s*4/u);
    await nextButton(page).click();

    // 看将要发送的内容：对照与全文；环境初值不勾（输出 8）。
    await expect(surveyDialogIn(page, "preview")).toBeVisible();
    await expect(summary(page)).toContainText("长篇");
    await expect(summaryRows(page)).toHaveCount(4);
    await expect(envBlock(page)).not.toHaveAttribute("data-open");
    await expect(rawBody(page)).toContainText(surveyId);
    await expect(rawBody(page)).not.toContainText("environment");

    await envToggle(page).click();
    await expect(envBlock(page)).toHaveAttribute("data-open");
    await expect(rawBody(page)).toContainText("environment");
    await expect(rawBody(page)).toContainText("appVersion");
    // 对照里多出环境的几项（协议里环境有五项，行数随之增加）。
    await expect.poll(() => summaryRows(page).count()).toBeGreaterThan(4);

    // 取消勾选：展开的环境与全文同时收回；再勾上。
    await envToggle(page).click();
    await expect(envBlock(page)).not.toHaveAttribute("data-open");
    await expect(rawBody(page)).not.toContainText("environment");
    await expect(summaryRows(page)).toHaveCount(4);
    await envToggle(page).click();
    await expect(envBlock(page)).toHaveAttribute("data-open");
    await expect(rawBody(page)).toContainText("environment");

    // 停掉收件端：这次提交在建立连接之前失败，答卷保持可取消（输出 11、12）。
    await remote.stop();
    await submitButton(page).click();
    await expect(surveyDialogIn(page, "pending")).toBeVisible();
    await finishButton(page).click();
    await expect(surveyDialog(page)).toHaveCount(0);

    await openSurveyEntry(page);
    const row = surveyRow(page, surveyId);
    await expect(row).toHaveAttribute("data-state", "pending");
    await expect(cancelButton(row)).toBeVisible();

    await cancelButton(row).click();
    await expect(row).toHaveAttribute("data-state", "open");
    await expect(cancelButton(row)).toHaveCount(0);
    // 答卷没有到过收件端：收件端停着，没有任何一次提交的请求落到它上面。
    expect((await remote.requests()).filter((request) => request.method === "POST")).toHaveLength(0);
});

test("输出 7：必答题没答就点“下一步”：没答的题标出漏答，对话框停在作答；答完才能进入下一步", async ({page}) => {
    const {ingest: remote, surveyId} = await publishedSurvey();
    server = await startFeedbackApp(stateRoot(), tmp, {origin: remote.origin});
    await openWorkbench(page, server.url);
    await openSurveyEntry(page);

    const row = surveyRow(page, surveyId);
    await expect(row).toHaveAttribute("data-state", "open");
    await row.getByRole("button", {name: "参加"}).click();
    await expect(surveyDialogIn(page, "answer")).toBeVisible();

    // 只答选答题：两道必答题（genre、overall）没答。
    await choose(page, "features", "编辑");
    await nextButton(page).click();
    await expect(question(page, "genre")).toHaveAttribute("data-missing");
    await expect(question(page, "overall")).toHaveAttribute("data-missing");
    await expect(question(page, "features")).not.toHaveAttribute("data-missing");
    await expect(question(page, "wish")).not.toHaveAttribute("data-missing");
    await expect(statusLine(page)).toBeVisible();
    await expect(surveyDialogIn(page, "answer")).toBeVisible();
    await expect(surveyDialogIn(page, "preview")).toHaveCount(0);

    // 答完以后可以进入下一步。
    await answerRequired(page);
    await nextButton(page).click();
    await expect(surveyDialogIn(page, "preview")).toBeVisible();
});

test("输出 9、10、13：收件端正常时提交：对话框到“已提交”，收件端记下一份，问卷入口里那一行已提交、不能再作答", async ({page}) => {
    const {ingest: remote, surveyId} = await publishedSurvey();
    server = await startFeedbackApp(stateRoot(), tmp, {origin: remote.origin});
    await openWorkbench(page, server.url);
    await openSurveyEntry(page);

    const row = surveyRow(page, surveyId);
    await expect(row).toHaveAttribute("data-state", "open");
    await row.getByRole("button", {name: "参加"}).click();
    await expect(surveyDialogIn(page, "answer")).toBeVisible();
    await answerAll(page);
    await nextButton(page).click();
    await expect(surveyDialogIn(page, "preview")).toBeVisible();
    await submitButton(page).click();

    await expect(surveyDialogIn(page, "done")).toBeVisible();
    await expect.poll(async () => (await remote.storedResponseIds(surveyId)).length).toBe(1);
    await finishButton(page).click();
    await expect(surveyDialog(page)).toHaveCount(0);

    await expect(row).toHaveAttribute("data-state", "done");
    await expect(row.getByRole("button", {name: "参加"})).toHaveCount(0);
});

test("输出 6：不注入收件地址（开发构建）时，问卷入口写明“此构建不取问卷”", async ({page}) => {
    server = await startFeedbackApp(stateRoot(), tmp);
    await openWorkbench(page, server.url);
    await openSurveyEntry(page);

    await expect(entryNotice(page)).toHaveAttribute("data-feedback-notice", "dev");
    await expect(entryNotice(page)).toContainText("此构建不取问卷");
});

test("输出 6：环境变量 NBOOK_TELEMETRY=off 时，问卷入口写明“已关闭（环境变量）”", async ({page}) => {
    const {ingest: remote} = await publishedSurvey();
    server = await startFeedbackApp(stateRoot(), tmp, {origin: remote.origin, telemetry: "off"});
    await openWorkbench(page, server.url);
    await openSurveyEntry(page);

    await expect(entryNotice(page)).toHaveAttribute("data-feedback-notice", "env");
    await expect(entryNotice(page)).toContainText("已关闭（环境变量）");
});
