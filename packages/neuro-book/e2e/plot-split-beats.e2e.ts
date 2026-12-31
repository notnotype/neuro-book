/**
 * 粗纲拆成节拍（docs/specs/plot/split.md）在真实 Chrome 与真实服务端上：样例作品《星瑕》，模型是本机的假端点，答案照真实提示词里的代号写。
 * 只看接起来才看得到的：刷新以后接着拆、两个窗口只写一份、后台任务里有这一行、写进真实的世界再一步撤回。各种失败的说法、停下、只回一半在
 * `src/plugins/plot/web/beats/chapter-split.dom.test.ts`，拆与核对在 `src/plugins/plot/core/split/split.test.ts`。
 *
 * 跑的是开发会话，不用先构建。
 */

import {execFile, spawn} from "node:child_process";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {enterIdeMode, PACKAGE_ROOT, startDevSession, track} from "./fixtures";
import type {DevSession, ProcessHandle} from "./fixtures";

// 开发会话第一次打开页面要现转换源码。
test.describe.configure({mode: "serial", timeout: 240_000});
test.use({viewport: {width: 1440, height: 900}});

const DRAFT = "放学以后星瑕一个人去了车站，最后把三百块钱塞给了星瑾，说是学校退的。星瑾没信，晚上翻了她的书包。";
const GONE = "星瑕一个人去了车站";
const PAID = "星瑕把三百块钱塞给星瑾，说是学校退的";
const DOUBT = "星瑾没信，晚上翻了星瑕的书包";

let tmp = "";
let endpoint: ProcessHandle & {readonly control: string; readonly child: ReturnType<typeof spawn>};
let session: DevSession;
const control = async (path: string, body: unknown = {}): Promise<unknown> => (await fetch(`${endpoint.control}${path}`, {method: "POST", body: JSON.stringify(body)})).json();

test.beforeAll(async () => {
    test.setTimeout(180_000);
    tmp = await createTestTmpRoot("neuro-book-e2e", "plot-split-beats");
    const book = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", book], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle = track(child);
    const [, baseUrl, controlUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
    endpoint = {...handle, control: controlUrl!, child};
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: book}]}));
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...localModelSettings(baseUrl!), "nbook.onboarding/aiAssist": "light"}));
    session = await startDevSession(stateRoot);
});

test.afterAll(async () => {
    session.child.kill("SIGTERM");
    await session.exit;
    endpoint.child.stdin?.end();
    await endpoint.exit;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

test.afterEach(async () => {
    await control("/reset");
});

/** 开着第 2 章和它的“本章剧情”，翻到粗纲。 */
async function openDraft(page: Page): Promise<Locator> {
    await page.goto(new URL("/?project=book", session.pageUrl).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true", {timeout: 90_000});
    const cheat = page.locator("[data-plot-chapter-cheat]:visible");
    await page.locator("[data-workbench-shell]").getByText("用钱说话").first().click();
    await expect(page.locator("[data-editor-prose]:visible").first()).toContainText("星瑕");
    if (await cheat.count() === 0) await page.locator('[data-titlebar-scene-action="cheat"]').click();
    await expect(cheat).toHaveAttribute("data-cheat-chapter", "2");
    await expect(cheat.locator("[data-cheat-leaf]")).toBeVisible();
    if (await cheat.locator('[data-cheat-turn="draft"]').count() > 0) await cheat.locator('[data-cheat-turn="draft"]').click();
    await expect(cheat.locator("[data-cheat-draft-text]")).toBeEnabled();
    return cheat;
}

/** 等这次请求到了端点，照它给的代号写出答案；端点还压着不回。 */
async function answerFor(): Promise<string[]> {
    await control("/hold/arrived");
    const requests = await (await fetch(`${endpoint.control}/requests`)).json() as Array<{messages: Array<{role: string; content: unknown}>}>;
    const asked = JSON.stringify(requests.at(-1)!.messages.findLast((message) => message.role === "user")!.content);
    const code = (name: string): string => new RegExp(String.raw`(e\d+) ${name}：`, "u").exec(asked)![1]!;
    const [xia, jin] = [code("星瑕"), code("星瑾")];
    return [
        {from: [1, 1], text: GONE, people: [xia], place: "车站"},
        {from: [2, 3], text: PAID, people: [xia, jin], because: ["#1"], change: [{who: xia, field: "panel.存款", add: -300}]},
        {from: [4, 5], text: DOUBT, people: [jin], because: ["#2"]},
        {done: true},
    ].map((line) => `${JSON.stringify(line)}\n`);
}

const beats = (cheat: Locator): Locator => cheat.locator("[data-cheat-beat] [data-cheat-toggle]");

test("拆到一半刷新：接着拆、写进去，说清改了什么；去掉一处以后仍是一步撤回，粗纲一字不动", async ({page}) => {
    let cheat = await openDraft(page);
    await cheat.locator('[data-cheat-turn="items"]').click();
    const before = await beats(cheat).allInnerTexts();
    await cheat.locator('[data-cheat-turn="draft"]').click();
    await cheat.locator("[data-cheat-draft-text]").fill(DRAFT);
    await control("/hold");
    // 双击的第二下落在换上来的“停下”上，不能停掉刚开始的这次。
    await cheat.locator('[data-cheat-split="split"]').dblclick();
    await expect(cheat.locator('[data-cheat-split="stop"]')).toBeVisible();
    const reply = await answerFor();

    // 后台任务里有这一行，停止和打开都在。
    await enterIdeMode(page);
    await page.locator('[data-workbench-item="nbook.tasks.status"]').click();
    await expect(page.locator("[data-tasks-view]")).toContainText("粗纲拆成节拍");
    await page.locator('[data-titlebar-mode-switch] [data-value="scene"]').click();

    cheat = await openDraft(page);
    await expect(cheat.locator("[data-cheat-draft-state]")).toContainText("正在拆");
    await control("/script", [{chunks: reply}]);
    await control("/hold/release");
    const done = cheat.locator("[data-cheat-split-done]");
    await expect(done).toContainText("拆出 3 条，其中 1 条会改设定");
    if (await cheat.locator('[data-cheat-turn="items"]').count() > 0) await cheat.locator('[data-cheat-turn="items"]').click();
    await expect(beats(cheat)).toHaveText([...before, GONE, PAID, DOUBT]);

    await done.click();
    await expect(cheat.locator("[data-cheat-split-setting]")).toContainText("存款 1.15万 → 1.12万");
    await cheat.locator("[data-cheat-split-drop]").click();
    await expect(cheat.locator("[data-cheat-split-setting]")).toHaveCount(0);
    await expect(done).toHaveText("拆出 3 条");
    await cheat.locator("[data-cheat-split-undo]").click();
    await expect(beats(cheat)).toHaveText(before);
    await cheat.locator('[data-cheat-turn="draft"]').click();
    await expect(cheat.locator("[data-cheat-draft-text]")).toHaveValue(DRAFT);
    await expect(cheat.locator('[data-cheat-split="split"]')).toBeEnabled();
});

test("两个窗口开着同一章：都看得到在拆，只写一份；再加一句，插在原话的位置，别的不动", async ({page, context}) => {
    const cheat = await openDraft(page);
    const second = await context.newPage();
    const other = await openDraft(second);
    await cheat.locator("[data-cheat-draft-text]").fill(DRAFT);
    await control("/hold");
    await cheat.locator("[data-cheat-draft-text]").press("Control+Enter");
    const reply = await answerFor();
    await expect(other.locator("[data-cheat-draft-state]")).toContainText("正在拆");
    await control("/script", [{chunks: reply}]);
    await control("/hold/release");
    await expect(cheat.locator("[data-cheat-split-done]")).toContainText("拆出 3 条");
    await expect(other.locator("[data-cheat-draft-state]")).toContainText("已与节拍同步");
    await expect(beats(cheat).filter({hasText: PAID})).toHaveCount(1);
    const kept = await cheat.locator("[data-cheat-beat]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-cheat-beat")!));

    await cheat.locator('[data-cheat-turn="draft"]').click();
    await cheat.locator("[data-cheat-draft-text]").fill(DRAFT.replace("星瑾没信", "夜里下起了雨。星瑾没信"));
    await control("/script", [{chunks: [`${JSON.stringify({from: [4, 4], text: "夜里下起了雨"})}\n`, '{"done":true}\n']}]);
    await cheat.locator('[data-cheat-split="split"]').click();
    await expect(cheat.locator("[data-cheat-split-done]")).toHaveText("拆出 1 条");
    await expect.poll(() => beats(cheat).allInnerTexts().then((all) => all.slice(-4))).toEqual([GONE, PAID, "夜里下起了雨", DOUBT]);
    const now = await cheat.locator("[data-cheat-beat]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-cheat-beat")!));
    // 只多了那一条：另一个窗口没有再写一份，原来的几条身份与先后都没变。
    expect(now).toHaveLength(kept.length + 1);
    expect(now.filter((id) => kept.includes(id))).toEqual(kept);
    await second.close();
});
