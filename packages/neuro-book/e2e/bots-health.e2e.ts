/**
 * bot 的人设与记忆的提醒（docs/specs/bots/memory.md 输出 11、验收 8，bots/view.md 输出 9、验收 8）：生产构建的后端与前端，状态根全新（首次启动
 * 建出星璃），模型是 Bun 子进程里的本机端点。文件都是真实写在 bot 目录里的；等页面上可观察的变化，不按时长等待。
 *
 * 用例串行共用一份状态根：前一个用例结束时把人设与记忆恢复成没有问题的样子，后一个用例的起点就是干净的。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {enterIdeMode, PACKAGE_ROOT, startProductServer, track} from "./fixtures";
import type {ProcessHandle, ProductServer} from "./fixtures";

test.describe.configure({mode: "serial"});

let tmp = "";
let stateRoot = "";
let server: ProductServer;
let endpoint: ProcessHandle & {control: string; child: ReturnType<typeof spawn>};

async function control(path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(`${endpoint.control}${path}`, body === undefined ? {} : {method: "POST", body: JSON.stringify(body)});
    return response.json();
}
const script = (...replies: unknown[]) => control("/script", replies);

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "bots-health");
    const projectDir = join(tmp, "Book");
    stateRoot = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(join(projectDir, "第一章.md"), "开头。\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle = track(child);
    const [, baseUrl, controlUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
    endpoint = {...handle, control: controlUrl!, child};
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...localModelSettings(baseUrl!), "nbook.agent/modelRetries": 1}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    endpoint.child.stdin?.end();
    await endpoint.exit;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const botDir = (): string => join(stateRoot, "bots", "lyra");
const contact = (page: Page) => page.locator("[data-rail=\"auxiliarybar\"] [data-strip-contact='nbook.bots/lyra']");
const chat = (page: Page) => page.locator("[data-messages-chat]");
const handle = (page: Page) => page.locator("[data-panel-tab=\"view:nbook.agent.conversation\"]");
const input = (page: Page) => chat(page).getByRole("textbox", {name: "消息输入框"});
const reminder = (page: Page, id: string) => page.locator(`[data-status-reminder="${id}"]`);
const reloadedLines = (page: Page) => chat(page).locator("[data-divider]", {hasText: "已重新读取人设与记忆"});

async function openBot(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    await contact(page).click();
    await expect(handle(page).locator("[data-header-title]")).toHaveText("星璃");
    await expect(input(page)).toBeVisible();
}

test("验收 8：主对话开着，改人设：提醒“人设已变”出现且带动作；改常驻记忆的正文不出现；点“应用”后提醒消失、对话里出“已重新读取”线", async ({page}) => {
    await openBot(page);
    await expect(reminder(page, "persona-changed")).toHaveCount(0);
    await expect(reminder(page, "memory-problem")).toHaveCount(0);

    // 记忆写在 memory/ 里（常驻），正文变化不催用户重新载入。
    await mkdir(join(botDir(), "memory"), {recursive: true});
    await writeFile(join(botDir(), "memory", "INDEX.md"), "---\nalwaysLoad: true\n---\n索引的正文\n");
    await writeFile(join(botDir(), "memory", "INDEX.md"), "---\nalwaysLoad: true\n---\nbot 自己改过的正文\n");
    const original = await readFile(join(botDir(), "persona.md"), "utf8");
    await writeFile(join(botDir(), "persona.md"), `${original}\n新增的一句人设。\n`);
    const persona = reminder(page, "persona-changed");
    await expect(persona).toBeVisible();
    await expect(persona.locator("[data-status-reminder-action]")).toBeVisible();
    await expect(reminder(page, "memory-problem")).toHaveCount(0);

    // “应用”不经输入框：输入框里写到一半、没发送的草稿原样留着（先写草稿，否则“草稿还在”对空输入框是空断言）。
    const draft = "写到一半的草稿";
    await input(page).click();
    await page.keyboard.type(draft);
    await expect(input(page)).toHaveText(draft);
    const before = await reloadedLines(page).count();
    await persona.locator("[data-status-reminder-action]").click();
    await expect(reloadedLines(page)).toHaveCount(before + 1);
    await expect(persona).toHaveCount(0);
    await expect(input(page)).toHaveText(draft);
    await input(page).click();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Delete");
    await expect(input(page)).toHaveText("");

    await writeFile(join(botDir(), "persona.md"), original);
    await expect(persona).toBeVisible();
    await persona.locator("[data-status-reminder-action]").click();
    await expect(persona).toHaveCount(0);
});

test("验收 8：记忆文件的 frontmatter 写坏：出现没有动作的记忆提醒；修好后消失；人设换成目录也是记忆提醒", async ({page}) => {
    await openBot(page);
    await mkdir(join(botDir(), "memory"), {recursive: true});
    await writeFile(join(botDir(), "memory", "broken.md"), "---\nalwaysLoad: [\n---\n正文\n");
    const memory = reminder(page, "memory-problem");
    await expect(memory).toBeVisible();
    await expect(memory.locator("[data-status-reminder-action]")).toHaveCount(0);
    await expect(reminder(page, "persona-changed")).toHaveCount(0);

    await rm(join(botDir(), "memory", "broken.md"));
    await expect(memory).toHaveCount(0);

    const original = await readFile(join(botDir(), "persona.md"), "utf8");
    await rm(join(botDir(), "persona.md"));
    await mkdir(join(botDir(), "persona.md"));
    await expect(memory).toBeVisible();
    await expect(memory.locator("[data-status-reminder-action]")).toHaveCount(0);
    await rm(join(botDir(), "persona.md"), {recursive: true});
    await writeFile(join(botDir(), "persona.md"), original);
    await expect(memory).toHaveCount(0);
});

test("验收 8：运行中提醒仍在、动作禁用，点它不重新载入；一轮结束后可点", async ({page}) => {
    await openBot(page);
    const original = await readFile(join(botDir(), "persona.md"), "utf8");
    await control("/hold");
    await script("这一轮结束了");
    await input(page).click();
    await page.keyboard.type("开一轮");
    await page.keyboard.press("Enter");
    await control("/hold/arrived");

    await writeFile(join(botDir(), "persona.md"), `${original}\n运行中改的。\n`);
    const action = reminder(page, "persona-changed").locator("[data-status-reminder-action]");
    await expect(action).toBeVisible();
    await expect(action).toHaveAttribute("aria-disabled", "true");
    const before = await reloadedLines(page).count();
    await action.click({force: true});
    await expect(reloadedLines(page)).toHaveCount(before);
    await expect(reminder(page, "persona-changed")).toBeVisible();

    await control("/hold/release");
    await expect(chat(page).getByText("这一轮结束了")).toBeVisible();
    await expect(action).not.toHaveAttribute("aria-disabled", "true");
    await action.click();
    await expect(reminder(page, "persona-changed")).toHaveCount(0);
    await writeFile(join(botDir(), "persona.md"), original);
    await action.click();
    await expect(reminder(page, "persona-changed")).toHaveCount(0);
});

test("验收 8：重启进程后打开已有主对话，改人设，提醒出现；点“应用”后消失", async ({page}) => {
    await openBot(page);
    // 先有一条消息，保证这是“已有会话”。
    await script("重启前的回复");
    await input(page).click();
    await page.keyboard.type("重启前说一句");
    await page.keyboard.press("Enter");
    await expect(chat(page).getByText("重启前的回复")).toBeVisible();
    expect(await server.stop()).toBe(0);
    server = await startProductServer(stateRoot);

    await openBot(page);
    await expect(chat(page).getByText("重启前的回复")).toBeVisible();
    await expect(reminder(page, "persona-changed")).toHaveCount(0);
    const original = await readFile(join(botDir(), "persona.md"), "utf8");
    await writeFile(join(botDir(), "persona.md"), `${original}\n重启之后改的一句。\n`);
    const persona = reminder(page, "persona-changed");
    await expect(persona).toBeVisible();
    await persona.locator("[data-status-reminder-action]").click();
    await expect(persona).toHaveCount(0);
    await writeFile(join(botDir(), "persona.md"), original);
    await expect(persona).toBeVisible();
    await persona.locator("[data-status-reminder-action]").click();
    await expect(persona).toHaveCount(0);
});
