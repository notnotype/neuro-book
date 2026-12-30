/**
 * 设置“Bot”页里“岗位”一组在真实 Chrome 里的验收（docs/specs/agent/profile-settings.md“验收与 Smoke”）：生产构建的后端与前端，设置与用户级 Profile 的文件都是真的，模型是
 * Bun 子进程里的本机端点。等页面上可观察的变化，不按时长等待。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {parse as parseJsonc} from "jsonc-parser";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {choosePickedProfile, openConversationAt, openSessionsView, sessionIdsIn, sessionsHead} from "./agent-chat";
import {PACKAGE_ROOT, startProductServer, track} from "./fixtures";
import type {ProcessHandle, ProductServer} from "./fixtures";
import {openProfile, openProfiles, profileRow} from "./support/profiles";
import {openSettingsAt} from "./support/settings";

let tmp = "";
let stateRoot = "";
let server: ProductServer;
let endpoint: ProcessHandle & {control: string; child: ReturnType<typeof spawn>};

async function control(path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(`${endpoint.control}${path}`, body === undefined ? {} : {method: "POST", body: JSON.stringify(body)});
    return response.json();
}
const requests = async () => await control("/requests") as {messages: unknown[]; tools: string[]}[];

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "agent-profiles");
    const projectDir = join(tmp, "Book");
    stateRoot = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(join(projectDir, "说明.md"), "一本书。\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle = track(child);
    const [, baseUrl, controlUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
    endpoint = {...handle, control: controlUrl!, child};
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify(localModelSettings(baseUrl!, {compactionRole: true})));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    endpoint.child.stdin?.end();
    await endpoint.exit;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const settingsFile = async () => parseJsonc(await readFile(join(stateRoot, "settings.json"), "utf8")) as Record<string, Record<string, {added?: string[]; removed?: string[]; model?: string}> | undefined>;
const profileFile = (name: string) => join(stateRoot, "user", "profiles", `${name}.profile.tsx`);

test("验收：用中文名新建，点“打开文件”才离开设置；去掉工具、绑模型；改坏时标有错误，修好恢复；删除后焦点到补位的一行，不替用户点开它", async ({page}) => {
    await openProfiles(page, server.url);

    // 新建：新的那一行点开着，设置窗口还在，不在它背后打开文件。
    await page.locator("[data-profile-create]").click();
    await page.locator("[data-profile-new] input").fill("lore-check");
    await page.getByRole("button", {name: "新建", exact: true}).click();
    await expect(page.locator("[data-profile-detail='user.lore-check']")).toBeVisible();
    expect(await readFile(profileFile("lore-check"), "utf8")).toContain("defineProfile");
    const tab = page.getByRole("tab", {name: /lore-check\.profile\.tsx/u});
    await expect(page.locator("[data-settings-window]")).toBeVisible();
    await expect(tab).toHaveCount(0);
    // “打开文件”：设置窗口关上，文件就在眼前。
    await page.locator("[data-profile-open-file]").click();
    await expect(page.locator("[data-settings-window]")).toHaveCount(0);
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await openSettingsAt(page, "bots");
    await openProfile(page, "user.lore-check");
    await expect(page.locator("[data-profile-notice]")).toHaveCount(0);

    // 去掉一个工具：写进绑定，页面不再列。
    await page.locator("[data-profile-tool='nbook.agent.grep'] [data-profile-tool-remove]").click();
    await expect(page.locator("[data-profile-tool='nbook.agent.grep']")).toHaveCount(0);
    await expect.poll(async () => (await settingsFile())["nbook.agent/toolBindings"]?.["user.lore-check"]?.removed).toEqual(["nbook.agent.grep"]);

    // 选一个模型：写进 Profile 设置。
    await page.locator("[data-profile-model] input").click();
    await page.getByRole("option", {name: /本机/u}).first().click();
    await expect.poll(async () => (await settingsFile())["nbook.agent/profileSettings"]?.["user.lore-check"]?.model).toBeTruthy();

    // 改坏：这一行标错误，详情里写全文。
    const row = page.locator("[data-settings-disclosure]").filter({has: profileRow(page, "user.lore-check")});
    await expect(row).not.toContainText("有错误");
    const source = await readFile(profileFile("lore-check"), "utf8");
    await writeFile(profileFile("lore-check"), `${source}\nconst = ;\n`);
    await expect(page.locator("[data-profile-notice]")).toBeVisible();
    await expect(row).toContainText("有错误");
    // 上一次成功的还在用：工具一节还在。
    await expect(page.locator("[data-profile-tool='nbook.agent.read']")).toBeVisible();

    // 修好恢复。
    await writeFile(profileFile("lore-check"), source);
    await expect(page.locator("[data-profile-notice]")).toHaveCount(0);

    // 删除：确认后这一行没了，焦点落在补位的那一行，它还收着；文件没了。
    await page.locator("[data-profile-delete]").click();
    await expect(page.getByRole("alertdialog")).toContainText("不能恢复");
    await page.getByRole("alertdialog").getByRole("button", {name: "删除"}).click();
    await expect(profileRow(page, "user.lore-check")).toHaveCount(0);
    await expect(page.locator("[data-profile-item]:focus")).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("[data-profile-detail]")).toHaveCount(0);
    await expect.poll(async () => readFile(profileFile("lore-check"), "utf8").then(() => true, () => false)).toBe(false);
});

test("验收：新建的 Profile 给新会话用，去掉的工具不在请求里", async ({page}) => {
    await openProfiles(page, server.url);
    await page.locator("[data-profile-create]").click();
    await page.locator("[data-profile-new] input").fill("for-session");
    await page.getByRole("button", {name: "新建", exact: true}).click();
    await expect(page.locator("[data-profile-detail='user.for-session']")).toBeVisible();
    await page.locator("[data-profile-tool='nbook.agent.glob'] [data-profile-tool-remove]").click();
    await expect.poll(async () => (await settingsFile())["nbook.agent/toolBindings"]?.["user.for-session"]?.removed).toEqual(["nbook.agent.glob"]);
    await page.locator("[data-dialog-surface]:has([data-settings-window])").getByRole("button", {name: "关闭"}).click();
    await expect(page.locator("[data-settings-window]")).toHaveCount(0);

    await control("/script", ["好的。"]);
    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type("新建 Agent 会话");
    await page.keyboard.press("Enter");
    await choosePickedProfile(page, "for-session");
    const input = page.getByRole("textbox", {name: "消息输入框"});
    await input.click();
    const sent = (await requests()).length;
    await page.keyboard.type("你好");
    await page.keyboard.press("Enter");
    await expect(page.getByText("好的。")).toBeVisible();
    const request = (await requests())[sent]!;
    expect(request.tools).toContain("read");
    expect(request.tools).not.toContain("glob");
});

test("验收：星璃在可选的里面，标“后台”的只有临时帮手、外部 Agent 与会话标题，排在最后", async ({page}) => {
    await openProfiles(page, server.url);
    const rows = await page.locator("[data-settings-disclosure]:has([data-profile-item])").evaluateAll((elements) => elements.map((element) => ({
        key: element.querySelector("[data-profile-item]")!.getAttribute("data-profile-item")!,
        background: element.textContent!.includes("后台"),
    })));
    const keys = rows.map((row) => row.key);
    expect(keys.slice(0, 2)).toEqual(["nbook.agent.main", "nbook.bots.companion"]);
    expect(rows.filter((row) => row.background).map((row) => row.key).sort()).toEqual(["nbook.agent.adhoc", "nbook.agent.external", "nbook.agent.session-title"]);
    expect(rows.slice(-3).every((row) => row.background)).toBe(true);
    // 通用助手（bots.md 输出 30）与星璃同是可选的、各出现一次。
    expect(keys.filter((key) => key === "nbook.bots.general")).toHaveLength(1);
    await expect(profileRow(page, "nbook.bots.general")).toContainText("通用助手");
    await expect(profileRow(page, "nbook.bots.companion")).toContainText("星璃");
    await expect(profileRow(page, "nbook.agent.adhoc")).toContainText("临时帮手");
    await expect(profileRow(page, "nbook.agent.session-title")).toContainText("会话标题");
});

test("验收：新建会话先弹选择框（conversation.md 输出 1）：写作助手排第一、星璃与通用助手在列、后台的不列，直接回车选到写作助手", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await openConversationAt(page, server.url);
    const entries: [string, () => Promise<void>][] = [
        ["命令面板", async () => {
            await page.keyboard.press("Control+Shift+P");
            await page.keyboard.type("新建 Agent 会话");
            await page.keyboard.press("Enter");
        }],
        ["“会话”视图的新对话", async () => {
            await openSessionsView(page);
            await sessionsHead(page).locator("[data-panel-create]").click();
        }],
    ];
    for (const [entry, open] of entries) {
        await control("/script", ["好的。"]);
        const before = await sessionIdsIn(stateRoot);
        await open();
        await expect(page.getByRole("combobox", {name: "选择 Profile"}), entry).toBeVisible();
        const options = page.getByRole("option");
        await expect(options.nth(0), entry).toContainText("写作助手");
        await expect(page.getByRole("option", {name: /星璃/u}), entry).toHaveCount(1);
        await expect(page.getByRole("option", {name: /通用助手/u}), entry).toHaveCount(1);
        await expect(page.getByRole("option", {name: /临时帮手|会话标题/u}), entry).toHaveCount(0);
        await page.keyboard.press("Enter");
        await expect(page.locator("[data-agent-welcome]"), entry).toBeVisible();
        await page.getByRole("textbox", {name: "消息输入框"}).click();
        await page.keyboard.type("你好");
        await page.keyboard.press("Enter");
        await expect(page.getByText("好的。"), entry).toBeVisible();
        // 新会话用的是写作助手：会话日志第一行（会话头）记的 Profile。
        let created: string | undefined;
        await expect.poll(async () => (created = (await sessionIdsIn(stateRoot)).find((id) => !before.includes(id))), {message: entry}).toBeDefined();
        const log = await readFile(join(stateRoot, "agent/sessions", created!, "session.jsonl"), "utf8");
        expect((JSON.parse(log.split("\n")[0]!) as {profile: string}).profile, entry).toBe("nbook.agent.main");
    }
});

test("验收：两个窗口同时改不同岗位的模型、同一个岗位的工具与模型，都不丢", async ({browser}) => {
    const first = await (await browser.newContext()).newPage();
    const second = await (await browser.newContext()).newPage();
    await openProfiles(first, server.url, "nbook.agent.main");
    await openProfiles(second, server.url, "nbook.agent.main");
    const bindLocalModel = async (page: Page) => {
        await page.locator("[data-profile-model] input").click();
        await page.getByRole("option", {name: /本机/u}).first().click();
    };
    const modelOf = async (key: string) => (await settingsFile())["nbook.agent/profileSettings"]?.[key]?.model;
    const removedOf = async (key: string) => (await settingsFile())["nbook.agent/toolBindings"]?.[key]?.removed;
    // 同一个岗位：一边去掉工具（jobs 不是必需的，去得掉），一边绑模型。
    await Promise.all([
        first.locator("[data-profile-tool='nbook.agent.jobs'] [data-profile-tool-remove]").click(),
        bindLocalModel(second),
    ]);
    await expect.poll(() => modelOf("nbook.agent.main")).toBeTruthy();
    await expect.poll(() => removedOf("nbook.agent.main")).toEqual(["nbook.agent.jobs"]);

    // 不同岗位的同一项设置：两边各绑一个，先前的也都在。
    await openProfile(first, "nbook.bots.general");
    await openProfile(second, "nbook.agent.session-title");
    await Promise.all([bindLocalModel(first), bindLocalModel(second)]);
    await expect.poll(async () => [Boolean(await modelOf("nbook.bots.general")), Boolean(await modelOf("nbook.agent.session-title")), Boolean(await modelOf("nbook.agent.main"))]).toEqual([true, true, true]);
    expect(await removedOf("nbook.agent.main")).toEqual(["nbook.agent.jobs"]);
});
