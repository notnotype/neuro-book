/**
 * 问卷 e2e 共用的收件端、探针服务端装配与定位（docs/specs/feedback/surveys.md 输出 5 到 13，验收 2）。
 *
 * 收件端是官方站反馈模块的真实实现，由 Bun 子进程跑（`feedback-ingest.ts`，Playwright 在 Node 里跑不了 `Bun.serve`）。探针服务端装配问卷时
 * 注入发行标记与收件地址：环境变量 `NBOOK_TEST_FEEDBACK_ORIGIN` 给了地址就用它换掉问卷的产品定义（`plugins/feedback/testing/probe.ts`，
 * 由 `src/server/testing/fixture-entry.ts` 接上），同时把自动取清单的延迟缩短；不给时是产品装配（非发行构建，问卷入口写“此构建不取问卷”）。
 *
 * 属性是 w00053 t04 计划第 8 节“测试分工”约定的：通知按通知栈与标题定位（通知不加测试属性），其余在 `data-feedback-*` 上。
 * 按钮与题目里的选项没有属性，按可见文字与角色定位（“参加”“下一步”“提交”“完成”）。
 */

import {spawn} from "node:child_process";
import {mkdir} from "node:fs/promises";
import {join} from "node:path";

import {expect} from "@playwright/test";
import type {Browser, Locator, Page} from "@playwright/test";
import type {SurveyContent} from "@notnotype/nb-site-feedback-contract";

import {PACKAGE_ROOT, startProbeServer, track} from "../fixtures";
import type {ProbeServer, ProcessHandle} from "../fixtures";
import {openWorkbench, telemetryNotice} from "./telemetry";

export {openWorkbench};

/** 探针服务端读的环境变量：问卷收件地址（见文件头）。与 `plugins/feedback/testing/probe.ts` 的 `FEEDBACK_PROBE_ORIGIN_ENV` 同值。 */
const PROBE_ORIGIN_ENV = "NBOOK_TEST_FEEDBACK_ORIGIN";

/** 收件端收到的一个请求（同 `plugins/feedback/testing/ingest.ts` 的 `ReceivedRequest`）。 */
export interface IngestRequest {
    readonly method: string;
    readonly path: string;
    readonly body: string;
    readonly at: number;
}

export interface FeedbackIngest {
    /** 交给问卷插件的收件地址。 */
    readonly origin: string;
    publish(content: SurveyContent): Promise<string>;
    /** 停止监听：之后的请求在建立连接之前就失败。 */
    stop(): Promise<void>;
    listen(): Promise<void>;
    requests(): Promise<ReadonlyArray<IngestRequest>>;
    /** 收件端的库里记下的这份问卷的答卷编号。 */
    storedResponseIds(surveyId: string): Promise<ReadonlyArray<string>>;
    /** 关掉收件端进程，核对正常退出。 */
    shutdown(): Promise<void>;
}

/** 起一个收件端，库放在 `dir`（要已存在或可新建）。 */
export async function startFeedbackIngest(dir: string): Promise<FeedbackIngest> {
    await mkdir(dir, {recursive: true});
    const child = spawn("bun", [join("e2e", "support", "feedback-ingest.ts"), dir], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle: ProcessHandle = track(child);
    const [, origin, control] = await handle.waitFor(/READY (\S+) (\S+)/u);
    const call = async <Result>(path: string, body?: unknown): Promise<Result> => {
        const response = await fetch(new URL(path, control), body === undefined ? {} : {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(body)});
        if (!response.ok) throw new Error(`feedback ingest control ${path} answered ${String(response.status)}`);
        return await response.json() as Result;
    };
    return {
        origin: origin as string,
        publish: async (content) => (await call<{id: string}>("/publish", content)).id,
        stop: async () => {
            await call("/stop", {});
        },
        listen: async () => {
            await call("/listen", {});
        },
        requests: () => call<IngestRequest[]>("/requests"),
        storedResponseIds: (surveyId) => call<string[]>(`/stored?surveyId=${encodeURIComponent(surveyId)}`),
        shutdown: async () => {
            child.stdin.end();
            expect(await handle.exit).toBe(0);
        },
    };
}

export const SURVEY_TITLE = "冬季调查";

/** 一份合适的问卷（没有邀请条件）：必答的单选与评分，选答的多选与文字；截止在 30 天后。 */
export function winterSurvey(): SurveyContent {
    return {
        title: SURVEY_TITLE,
        intro: "",
        closesAt: `${new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 19)}Z`,
        audience: {},
        questions: [
            {id: "genre", kind: "single", prompt: "写什么？", required: true, options: [{id: "long", label: "长篇"}, {id: "short", label: "短篇"}]},
            {id: "features", kind: "multi", prompt: "用什么？", required: false, maxChoices: 2, options: [{id: "editor", label: "编辑"}, {id: "agent", label: "对话"}]},
            {id: "overall", kind: "rating", prompt: "怎么样？", required: true, lowLabel: "", highLabel: ""},
            {id: "wish", kind: "text", prompt: "说说看", required: false, maxLength: 100},
        ],
    };
}

export interface FeedbackAppOptions {
    /** 收件地址；不给时是产品装配（非发行构建）。 */
    readonly origin?: string;
    /** `NBOOK_TELEMETRY` 的值：空串是开（不是 `off`），`off` 是关；缺省空串。 */
    readonly telemetry?: "" | "off";
}

/** 起探针服务端（状态根 `stateRoot` 下的 `user/` 先建好）。 */
export async function startFeedbackApp(stateRoot: string, home: string, options: FeedbackAppOptions = {}): Promise<ProbeServer> {
    await mkdir(join(stateRoot, "user"), {recursive: true});
    return startProbeServer(stateRoot, {env: {HOME: home, NBOOK_TELEMETRY: options.telemetry ?? "", ...(options.origin === undefined ? {} : {[PROBE_ORIGIN_ENV]: options.origin})}});
}

/**
 * 让“告知在之前的运行写下”成立：开两个窗口，在一个里关掉遥测的告知通知，另一个里它随之撤掉，说明告知记录已经写下
 * （同 `telemetry-notice.e2e.ts`）。之后停掉服务端、再起问卷的那一次运行就是“之后的运行”。
 */
export async function acknowledgeTelemetryNotice(browser: Browser, url: string): Promise<void> {
    const first = await browser.newPage({viewport: {width: 1440, height: 900}, reducedMotion: "reduce"});
    const second = await browser.newPage({viewport: {width: 1440, height: 900}, reducedMotion: "reduce"});
    try {
        await openWorkbench(first, url);
        await openWorkbench(second, url);
        await expect(telemetryNotice(first)).toBeVisible();
        await expect(telemetryNotice(second)).toBeVisible();
        await telemetryNotice(first).getByRole("button", {name: "关闭"}).click();
        await expect(telemetryNotice(second)).toHaveCount(0);
    } finally {
        await first.close();
        await second.close();
    }
}

/**
 * 让这个窗口满足“在前台、最近有过用户操作”（surveys.md 输出 5）：前台靠 `bringToFront`，用户操作靠一次真实的点击
 * （页面的左上角，落在工作台的空白处）。
 */
export async function activateWindow(page: Page): Promise<void> {
    await page.bringToFront();
    await page.mouse.click(2, 2);
}

/** 邀请通知：按通知栈与问卷标题定位（同遥测的告知通知）。 */
export const inviteNotice = (page: Page, title: string = SURVEY_TITLE): Locator => page.locator("[data-notification-stack] [role='status']").filter({hasText: title});

/** 作答对话框（任一状态）与某个状态的对话框。 */
export const surveyDialog = (page: Page): Locator => page.locator("[data-feedback-dialog]");
export const surveyDialogIn = (page: Page, state: "answer" | "preview" | "submitting" | "done" | "pending" | "ended" | "full" | "failed"): Locator => page.locator(`[data-feedback-dialog='${state}']`);

export const question = (page: Page, id: string): Locator => page.locator(`[data-feedback-question='${id}']`);
export const statusLine = (page: Page): Locator => page.locator("[data-feedback-dialog] [data-dialog-status]");
export const summary = (page: Page): Locator => page.locator("[data-feedback-summary]");
export const summaryRows = (page: Page): Locator => page.locator("[data-feedback-summary-row]");
export const envToggle = (page: Page): Locator => page.locator("[data-feedback-env-toggle]");
export const envBlock = (page: Page): Locator => page.locator("[data-feedback-env]");
export const rawBody = (page: Page): Locator => page.locator("[data-feedback-raw]");

/** 设置窗口里“问卷”页的根、其中一份问卷的行与行里的取消按钮。 */
export const surveyPage = (page: Page): Locator => page.locator("[data-feedback-settings]");
export const surveyRow = (page: Page, surveyId: string): Locator => surveyPage(page).locator(`[data-feedback-survey='${surveyId}']`);
export const cancelButton = (row: Locator): Locator => row.locator("[data-feedback-cancel]");
export const entryNotice = (page: Page): Locator => surveyPage(page).locator("[data-feedback-notice]");

/** 打开设置窗口并进“反馈”页（原“问卷”页，按页的分区 id 找，不依赖标题文字）。 */
export async function openSurveyEntry(page: Page): Promise<void> {
    await page.locator("[data-shelf-settings], [data-activity-item='nbook.settings']").first().click();
    await page.locator("[data-settings-nav='nbook.feedback']").click();
    await expect(surveyPage(page)).toBeVisible();
}

/** 对话框里点题目里的一个选项（单选、多选、评分），按选项的可见文字。 */
export async function choose(page: Page, questionId: string, label: string): Promise<void> {
    await question(page, questionId).getByText(label, {exact: true}).click();
}

/** 答完必答题（单选“长篇”、评分 4）。 */
export async function answerRequired(page: Page): Promise<void> {
    await choose(page, "genre", "长篇");
    await choose(page, "overall", "4");
}

/** 答完全部四题：必答题加多选“编辑”与文字。 */
export async function answerAll(page: Page): Promise<void> {
    await answerRequired(page);
    await choose(page, "features", "编辑");
    await question(page, "wish").getByRole("textbox").fill("希望更快");
}

export const nextButton = (page: Page): Locator => surveyDialog(page).getByRole("button", {name: "下一步"});
export const submitButton = (page: Page): Locator => surveyDialog(page).getByRole("button", {name: "提交"});
export const finishButton = (page: Page): Locator => surveyDialog(page).getByRole("button", {name: "完成"});
