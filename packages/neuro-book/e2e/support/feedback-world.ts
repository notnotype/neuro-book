/**
 * 主动反馈 e2e 的场地（docs/specs/feedback/messages.md、issue-reports.md 的验收）：一个新的状态根，里面有一个作品“book”与指向本机
 * 模型端点的设置；测试进程之外的真实收件端（`feedback-ingest.ts`）；带发行标记与收件地址的探针服务端。
 *
 * Agent 工具（`feedback_draft`、`report_issue`）不伪造调用方：模型端点（`agent-endpoint.ts`）排一条“调这个工具”的脚本回复，真实的
 * Agent 会话去调，工具的结果、对话里的卡片与服务端插件的状态都走真实路径。
 *
 * 两种服务端入口：缺省是探针入口（`fixture-entry.ts`，系统时钟）；`clock: true` 是 `feedback-clock-entry.ts`，时刻可推、
 * Agent 报告发送前的随机延迟缩短（见那个文件的头注释）。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect} from "@playwright/test";
import type {Browser, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {PACKAGE_ROOT, startProbeServer, track} from "../fixtures";
import type {ProbeServer, ProcessHandle} from "../fixtures";
import {acknowledgeTelemetryNotice, startFeedbackIngest} from "./feedback";
import type {FeedbackIngest} from "./feedback";

export interface FeedbackWorldOptions {
    /** 用例名，进临时根的名字。 */
    readonly name: string;
    /** 用可推时钟的入口（`feedback-clock-entry.ts`）。 */
    readonly clock?: boolean;
    /** 第一次启动之前先起一次不带收件地址的运行并关掉遥测告知（报告的前提要告知写在这次运行之前）。 */
    readonly acknowledged?: boolean;
    /** 写进用户设置文件的别的项（例如 `{"nbook.telemetry/basic": false}`）。 */
    readonly settings?: Readonly<Record<string, unknown>>;
    /** 要加进收件端的问卷（在服务端启动之前发布）。 */
    readonly survey?: Parameters<FeedbackIngest["publish"]>[0];
}

export interface FeedbackWorld {
    readonly tmp: string;
    readonly stateRoot: string;
    readonly ingest: FeedbackIngest;
    /** 问卷的 id（给了 `survey` 时）。 */
    readonly surveyId: string | null;
    /** 当前服务端的地址；重启之后端口不变。 */
    readonly url: string;
    /** 模型端点排脚本回复：每个元素是文字，或 `{tool, args}`（见 `agent-endpoint.ts`）。 */
    script(...replies: ReadonlyArray<unknown>): Promise<void>;
    /** 停掉服务端（核对正常退出）再按同一个端口起一次：状态根与收件端不变，页面刷新即可重连。 */
    restart(): Promise<void>;
    /** 时刻往后推 `ms` 毫秒（只有 `clock: true` 的入口认）。累计，不是设定。 */
    advanceClock(ms: number): Promise<void>;
    stop(): Promise<void>;
}

const NO_ONLINE_CATALOG = {NBOOK_MODELS_CATALOG_URL: "", NBOOK_NETWORK_TEST_URL: "http://127.0.0.1:9/cdn-cgi/trace"};

/** 起 `feedback-clock-entry.ts`：环境同 `startProbeServer`，只是入口不同。 */
async function startClockedServer(stateRoot: string, env: Readonly<Record<string, string>>, port: number): Promise<ProbeServer> {
    const child = spawn("bun", [join("e2e", "support", "feedback-clock-entry.ts"), "--stop-stdin"], {
        cwd: PACKAGE_ROOT,
        env: {...process.env, NBOOK_STATE_ROOT: stateRoot, NBOOK_PORT: String(port), NBOOK_RPC_PORT: "0", NBOOK_WEB_ROOT: join("dist", "e2e", "web"), NBOOK_TEST_PLUGINS: "test.remote-probe", ...NO_ONLINE_CATALOG, ...env},
    });
    const handle = track(child);
    const rpcUrl = (await handle.waitFor(/RPC listening on (\S+)/u))[1] as string;
    const url = (await handle.waitFor(/Listening on (\S+)/u))[1] as string;
    return {
        ...handle,
        url,
        rpcPort: Number(new URL(rpcUrl).port),
        async stop() {
            child.stdin.end("stop\n");
            return handle.exit;
        },
    };
}

export async function startFeedbackWorld(browser: Browser | null, options: FeedbackWorldOptions): Promise<FeedbackWorld> {
    const tmp = await createTestTmpRoot("neuro-book-e2e", options.name);
    const stateRoot = join(tmp, "state");
    const projectDir = join(tmp, "Book");
    const clockFile = join(tmp, "clock-offset");
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await mkdir(join(stateRoot, "user"), {recursive: true});
    const projectId = randomUUID();
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id: projectId}));
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: projectDir}]}));
    await writeFile(clockFile, "0");

    const endpointChild = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const endpoint: ProcessHandle = track(endpointChild);
    const [, baseUrl, controlUrl] = await endpoint.waitFor(/READY (\S+) (\S+)/u);
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...localModelSettings(baseUrl as string), ...options.settings}));

    const ingest = await startFeedbackIngest(join(tmp, "ingest"));
    const surveyId = options.survey === undefined ? null : await ingest.publish(options.survey);

    if (options.acknowledged === true) {
        if (browser === null) throw new Error("acknowledged 要给浏览器");
        const before = await startProbeServer(stateRoot, {env: {HOME: tmp, NBOOK_TELEMETRY: ""}});
        await acknowledgeTelemetryNotice(browser, before.url);
        expect(await before.stop()).toBe(0);
    }

    const env = {HOME: tmp, NBOOK_TELEMETRY: "", NBOOK_TEST_FEEDBACK_ORIGIN: ingest.origin, NBOOK_E2E_CLOCK_FILE: clockFile};
    const startServer = (port: number): Promise<ProbeServer> => options.clock === true ? startClockedServer(stateRoot, env, port) : startProbeServer(stateRoot, {port, env});
    let server = await startServer(0);
    const port = Number(new URL(server.url).port);
    let offset = 0;

    return {
        tmp,
        stateRoot,
        ingest,
        surveyId,
        get url() {
            return server.url;
        },
        script: async (...replies) => {
            await fetch(`${controlUrl as string}/script`, {method: "POST", body: JSON.stringify(replies)});
        },
        restart: async () => {
            expect(await server.stop()).toBe(0);
            server = await startServer(port);
        },
        advanceClock: async (ms) => {
            offset += ms;
            await writeFile(clockFile, String(offset));
        },
        stop: async () => {
            expect(await server.stop()).toBe(0);
            endpointChild.stdin.end();
            await endpoint.exit;
            await ingest.shutdown();
            await rm(tmp, {recursive: true, force: true});
        },
    };
}

/**
 * 真实的 Agent 会话里让模型调一次工具：模型端点排“调这个工具、之后说一句话”的脚本，用户发一条消息，等那句话出现在对话里
 * （工具已经执行完、结果已交回模型）。不伪造调用方：工具经会话的工具集、权限与存储走真实路径。
 *
 * 常驻通知在右下角，会盖住对话输入框：不点它，焦点直接放进去再打字。
 */
export async function modelCalls(world: FeedbackWorld, page: Page, tool: string, args: Readonly<Record<string, unknown>>, userText: string, reply: string): Promise<void> {
    await world.script({tool, args}, reply);
    const input = page.getByRole("textbox", {name: "消息输入框"});
    // 编辑器刚挂上或界面刚重排时，前几个字符会落空（只留下半句）：清空重打，直到整句进了输入框再发。
    await expect(async () => {
        await input.focus();
        await page.keyboard.press("Control+A");
        await page.keyboard.press("Backspace");
        await page.keyboard.type(userText);
        await expect(input).toContainText(userText, {timeout: 2000});
    }).toPass();
    await page.keyboard.press("Enter");
    await expect(page.getByText(reply, {exact: true})).toBeVisible();
}
