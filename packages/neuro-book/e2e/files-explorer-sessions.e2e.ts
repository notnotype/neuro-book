/**
 * 资源管理器的会话视图在真实 Chrome 中的验收（docs/specs/workbench/files-explorer.md）：生产构建的后端与前端。
 * 分批、范围、搜索、失败与重试用事先造好的会话（`support/seed-sessions.ts`，经产品自己的会话存储）；开着的对话、
 * 展开后的结构与新建文件经界面和本机模型端点建真的会话。
 */

import {execFile, spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {lstat, mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {choosePickedProfile, endpointControl, newAgentSession, openConversationAt, sendMessage, sessionIdsIn} from "./agent-chat";
import {enterIdeMode, PACKAGE_ROOT, startProductServer, track} from "./fixtures";
import type {ProcessHandle, ProductServer} from "./fixtures";
import {collapseAllButton, collapseSection, expandRow, explorerRow, sectionTitle, viewTree, widenSidebar} from "./support/explorer";
import type {SeededSession} from "./support/seed-sessions";
import {sessionMark, sessionRow, sessionSearch, sessionsAction, sessionsButton, sessionsEmpty, sessionsError, sessionsFooter, sessionsView, setSessionLog, setSessionScope, shownSessions, WHEEL_TO_END, wheelSessions} from "./support/sessions-view";

const run = promisify(execFile);

const MINUTE = 60_000;
/** 造出来的会话都在三十天前：经界面新建的总排在它们前面。 */
const BASE = Date.now() - 30 * 24 * 60 * MINUTE;

test.use({viewport: {width: 1440, height: 900}});

/** 一个状态根：作品 `book` 与另一个作品 `other` 登记好，会话事先写进去。 */
async function buildState(root: string, sessions: (book: string, other: string) => readonly SeededSession[] = () => []): Promise<string> {
    const stateRoot = join(root, "state");
    const projects = [];
    const ids: string[] = [];
    for (const name of ["book", "other"]) {
        const id = randomUUID();
        const path = join(root, name);
        await mkdir(join(path, ".nbook"), {recursive: true});
        await writeFile(join(path, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
        await writeFile(join(path, "a.md"), "甲\n");
        ids.push(id);
        projects.push({id, name, path});
    }
    await mkdir(stateRoot, {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects}));
    const spec = join(root, "seed.json");
    await writeFile(spec, JSON.stringify({root: join(stateRoot, "agent/sessions"), sessions: sessions(ids[0]!, ids[1]!)}));
    await run("bun", [join("e2e", "support", "seed-sessions.ts"), spec], {cwd: PACKAGE_ROOT});
    return stateRoot;
}

/** 打开作品，等会话视图画出来。 */
async function openBook(page: Page, url: string): Promise<void> {
    await page.goto(new URL("/?project=book", url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(viewTree(page, "files")).toBeVisible();
    await expect(sessionsView(page)).toHaveAttribute("data-session-scope", /^(open|all)$/u);
    await widenSidebar(page);
}

/** 打开作品，并保证这一页是在“开着的”下载入的：上一例留下“全部”时切回来再重新载入，分批从没取过开始。 */
async function openAtOpenScope(page: Page, url: string): Promise<void> {
    await openBook(page, url);
    if (await sessionsView(page).getAttribute("data-session-scope") === "open") return;
    await setSessionScope(page, "open");
    await page.reload();
    await enterIdeMode(page);
    await expect(sessionsView(page)).toHaveAttribute("data-session-scope", "open");
}

const sectionLabel = (page: Page): Locator => sectionTitle(page, "sessions").locator(".workbench-panel-head__label");

const exists = (path: string): Promise<boolean> => lstat(path).then(() => true, () => false);

/** 元素实际看得到的不透明度：自己与各级祖先相乘。 */
const opacityOf = (locator: Locator): Promise<number> => locator.evaluate((element) => {
    let opacity = 1;
    for (let node: Element | null = element; node !== null; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
    return opacity;
});

const SEEDED = 45;
const seededId = (index: number): string => `seed-${String(index).padStart(2, "0")}`;
/** 第 30 个有一个刚活动过的子会话，所以排第一；其余按编号从新到旧。 */
const SEEDED_ORDER = [seededId(30), ...Array.from({length: SEEDED}, (_, index) => seededId(index + 1)).filter((id) => id !== seededId(30))];
/** 都比上面的新、都不该出现在“全部”里。 */
const HIDDEN_TITLES = ["归档的旧稿", "后台整理", "归属的值班会话", "别的作品的会话", "子会话回音"];

function batchSessions(book: string, other: string): SeededSession[] {
    const titles: Readonly<Record<number, string>> = {7: "蓝鲸笔记", 18: "Draft ABC"};
    const visible = Array.from({length: SEEDED}, (_, offset): SeededSession => {
        const index = offset + 1;
        return {
            id: seededId(index),
            title: titles[index] ?? `批量会话 ${String(index).padStart(2, "0")}`,
            ...(index === 12 ? {description: "写到鲸落那一段"} : {}),
            project: book,
            at: BASE - index * MINUTE,
        };
    });
    return [
        ...visible,
        {id: "x-archived", title: HIDDEN_TITLES[0]!, project: book, at: BASE + 2 * MINUTE, archived: true},
        {id: "x-background", title: HIDDEN_TITLES[1]!, project: book, at: BASE + 3 * MINUTE, background: true},
        {id: "x-owned", title: HIDDEN_TITLES[2]!, project: book, at: BASE + 4 * MINUTE, owned: true},
        {id: "x-other", title: HIDDEN_TITLES[3]!, project: other, at: BASE + 5 * MINUTE},
        {id: "x-child", title: HIDDEN_TITLES[4]!, project: book, at: BASE + MINUTE, parent: seededId(30)},
    ];
}

test.describe("全部会话：范围、分批、搜索、失败与重试", () => {
    let tmp = "";
    let server: ProductServer;

    test.beforeAll(async () => {
        tmp = await createTestTmpRoot("neuro-book-e2e", "files-explorer-sessions");
        server = await startProductServer(await buildState(tmp, batchSessions));
    });

    test.afterAll(async () => {
        expect(await server.stop()).toBe(0);
        if (tmp !== "") await rm(tmp, {recursive: true, force: true});
    });

    test("缺省只列开着的对话：有会话也不列，给“新对话”“查看全部”；会话日志开关缺省关着；“查看全部”切到全部、标题写“会话（全部）”", async ({page}) => {
        await openBook(page, server.url);
        await expect(sessionsView(page)).toHaveAttribute("data-session-scope", "open");
        await expect(sectionLabel(page)).toHaveText("会话");
        await expect(sessionsEmpty(page, "open")).toContainText("没有开着的对话");
        await expect(sessionsButton(page, "new")).toBeVisible();
        await expect(sessionsButton(page, "view-all")).toBeVisible();
        await expect(sessionsView(page).locator("[data-explorer-row]")).toHaveCount(0);
        await expect(sessionsAction(page, "toggle-all-sessions")).toHaveAttribute("aria-pressed", "false");
        await expect(sessionsAction(page, "toggle-session-log")).toHaveAttribute("aria-pressed", "false");

        await sessionsButton(page, "view-all").click();
        await expect(sessionsView(page)).toHaveAttribute("data-session-scope", "all");
        await expect(sessionsAction(page, "toggle-all-sessions")).toHaveAttribute("aria-pressed", "true");
        await expect(sectionLabel(page)).toHaveText("会话（全部）");
        await expect(sessionRow(page, seededId(30))).toBeVisible();
    });

    test("按下的“查看全部会话”在鼠标移开、焦点离开后仍显示，同组没按下的按钮隐去", async ({page}) => {
        await openBook(page, server.url);
        await setSessionLog(page, false);
        await setSessionScope(page, "all");
        // 焦点与指针都离开会话分节的头：点文件视图里的一行。
        await explorerRow(page, "project://a.md").click();
        await page.mouse.move(900, 500);
        await expect.poll(() => opacityOf(sessionsAction(page, "toggle-all-sessions"))).toBe(1);
        await expect.poll(() => opacityOf(sessionsAction(page, "new-conversation"))).toBe(0);

        // 对照：放开按下之后它和别的按钮一样隐去。
        await setSessionScope(page, "open");
        await explorerRow(page, "project://a.md").click();
        await page.mouse.move(900, 500);
        await expect.poll(() => opacityOf(sessionsAction(page, "toggle-all-sessions"))).toBe(0);
    });

    test("“全部”按最近活动排（子会话的活动算在父会话上），只列当前作品的顶层会话；内容不够一屏时不用滚就接着取到底", async ({page}) => {
        // 四十多行都放得下的高度，再收起文件分节把高度让给会话。
        await page.setViewportSize({width: 1440, height: 2200});
        await openAtOpenScope(page, server.url);
        await collapseSection(page, "files");
        await setSessionScope(page, "all");
        await expect(sessionsFooter(page)).toHaveAttribute("data-session-footer", "done");
        await expect(sessionsFooter(page)).toHaveText(`已显示全部 ${String(SEEDED)} 个会话`);
        await expect.poll(() => shownSessions(page)).toEqual(SEEDED_ORDER);
        // 每行行尾有相对时间。
        await expect(sessionRow(page, seededId(1)).locator("[data-explorer-meta]")).toHaveText(/\S/u);
    });

    test("超过一批时滚到底自动加载下一批，底栏写进度", async ({page}) => {
        await openAtOpenScope(page, server.url);
        await setSessionScope(page, "all");
        await expect(sessionsFooter(page)).toHaveAttribute("data-session-footer", "progress");
        await expect(sessionsFooter(page)).toHaveText(`已显示 20 / ${String(SEEDED)}`);
        await expect(sessionRow(page, seededId(30))).toBeVisible();

        await wheelSessions(page, WHEEL_TO_END);
        await expect(sessionsFooter(page)).toHaveText(`已显示 40 / ${String(SEEDED)}`);
        await wheelSessions(page, WHEEL_TO_END);
        await expect(sessionsFooter(page)).toHaveAttribute("data-session-footer", "done");
        await expect(sessionsFooter(page)).toHaveText(`已显示全部 ${String(SEEDED)} 个会话`);
        await wheelSessions(page, WHEEL_TO_END);
        await expect(sessionRow(page, seededId(SEEDED))).toBeVisible();
    });

    test("搜索匹配标题与说明、不分大小写，标题里的命中字标出；不该列的会话搜不到，“清除搜索”回到全部；切到开着的再回来搜索词还在", async ({page}) => {
        await openBook(page, server.url);
        await setSessionScope(page, "all");
        const search = sessionSearch(page);

        await search.fill("蓝鲸");
        await expect.poll(() => shownSessions(page)).toEqual([seededId(7)]);
        await expect(sessionRow(page, seededId(7)).locator("mark")).toHaveText("蓝鲸");
        // 只在说明里的词。
        await search.fill("鲸落");
        await expect.poll(() => shownSessions(page)).toEqual([seededId(12)]);
        await search.fill("draft abc");
        await expect.poll(() => shownSessions(page)).toEqual([seededId(18)]);
        await expect(sessionRow(page, seededId(18)).locator("mark")).toHaveText("Draft ABC");
        // 还没加载到的那一批里的也搜得到。
        await search.fill(`批量会话 ${String(SEEDED)}`);
        await expect.poll(() => shownSessions(page)).toEqual([seededId(SEEDED)]);

        for (const title of HIDDEN_TITLES) {
            // 先搜一个有结果的，下面的“没有结果”才是这一次搜索的结果。
            await search.fill("蓝鲸");
            await expect.poll(() => shownSessions(page)).toEqual([seededId(7)]);
            await search.fill(title);
            await expect(sessionsEmpty(page, "search")).toContainText("没有匹配的会话");
            await expect(sessionsView(page).locator("[data-explorer-row]")).toHaveCount(0);
        }

        await sessionsButton(page, "clear-search").click();
        await expect(search).toHaveValue("");
        await expect(sessionsEmpty(page, "search")).toHaveCount(0);
        await expect(sessionRow(page, seededId(30))).toBeVisible();

        await search.fill("蓝鲸");
        await expect.poll(() => shownSessions(page)).toEqual([seededId(7)]);
        await setSessionScope(page, "open");
        await expect(sessionsEmpty(page, "open")).toBeVisible();
        await setSessionScope(page, "all");
        await expect(search).toHaveValue("蓝鲸");
        await expect.poll(() => shownSessions(page)).toEqual([seededId(7)]);
    });

    test("“全部”与“显示会话日志”两个开关重新载入后保留", async ({page}) => {
        await openBook(page, server.url);
        await setSessionScope(page, "all");
        await setSessionLog(page, true);
        await page.reload();
        await enterIdeMode(page);
        await expect(sessionsView(page)).toHaveAttribute("data-session-scope", "all");
        await expect(sessionsAction(page, "toggle-all-sessions")).toHaveAttribute("aria-pressed", "true");
        await expect(sessionsAction(page, "toggle-session-log")).toHaveAttribute("aria-pressed", "true");
        await expect(sectionLabel(page)).toHaveText("会话（全部）");

        await setSessionLog(page, false);
        await setSessionScope(page, "open");
        await page.reload();
        await enterIdeMode(page);
        await expect(sessionsView(page)).toHaveAttribute("data-session-scope", "open");
        await expect(sessionsAction(page, "toggle-session-log")).toHaveAttribute("aria-pressed", "false");
    });

    /**
     * 拦在页面与服务端之间的链路上：分批取会话的请求（不带 `ids`、`tree`）记次数，`failing` 时不转给服务端、直接回一个失败的结果。
     * 别的帧原样转发。要在打开页面之前装。
     */
    async function gateSessionPages(page: Page): Promise<{failing: boolean; attempts: number}> {
        const gate = {failing: false, attempts: 0};
        await page.routeWebSocket(() => true, (route) => {
            const upstream = route.connectToServer();
            route.onMessage((message) => {
                const frame = JSON.parse(String(message)) as {type?: string; id?: string; contract?: string; method?: string; input?: {ids?: unknown; tree?: unknown}};
                if (frame.type === "request" && frame.contract === "nbook.agent/sessions" && frame.method === "page" && frame.input?.ids === undefined && frame.input?.tree === undefined) {
                    gate.attempts += 1;
                    if (gate.failing) {
                        route.send(JSON.stringify({type: "result", id: frame.id, outcome: {ok: false, code: "storage-failed"}}));
                        return;
                    }
                }
                upstream.send(message);
            });
        });
        return gate;
    }

    test("首次加载失败：自动再试两次后才显示“重试”，点它取回来", async ({page}) => {
        const gate = await gateSessionPages(page);
        gate.failing = true;
        await openBook(page, server.url);
        await setSessionScope(page, "all");
        await expect(sessionsError(page, "initial")).toBeVisible();
        // 首次加两次自动重试。
        expect(gate.attempts).toBe(3);
        await expect(sessionsView(page).locator("[data-explorer-row]")).toHaveCount(0);

        gate.failing = false;
        await sessionsButton(page, "retry").click();
        await expect(sessionsFooter(page)).toHaveText(`已显示 20 / ${String(SEEDED)}`);
        await expect(sessionsError(page, "initial")).toHaveCount(0);
        expect(gate.attempts).toBe(4);
    });

    test("下一批加载失败：已有的行不动，底栏给“重试”；点重试、或滚开一段再滚到底都能取回来", async ({page}) => {
        const gate = await gateSessionPages(page);
        await openAtOpenScope(page, server.url);
        await setSessionScope(page, "all");
        await expect(sessionsFooter(page)).toHaveText(`已显示 20 / ${String(SEEDED)}`);

        gate.attempts = 0;
        gate.failing = true;
        await wheelSessions(page, WHEEL_TO_END);
        await expect(sessionsError(page, "more")).toBeVisible();
        await expect(sessionsFooter(page)).toHaveAttribute("data-session-footer", "error");
        expect(gate.attempts).toBe(3);
        // 第一批的最后一行还在。
        await expect(sessionRow(page, seededId(19))).toBeVisible();
        gate.failing = false;
        await sessionsButton(page, "retry").click();
        await expect(sessionsFooter(page)).toHaveText(`已显示 40 / ${String(SEEDED)}`);

        gate.attempts = 0;
        gate.failing = true;
        await wheelSessions(page, WHEEL_TO_END);
        await expect(sessionsError(page, "more")).toBeVisible();
        expect(gate.attempts).toBe(3);
        gate.failing = false;
        await wheelSessions(page, -400);
        await wheelSessions(page, WHEEL_TO_END);
        await expect(sessionsFooter(page)).toHaveText(`已显示全部 ${String(SEEDED)} 个会话`);
    });

    test("搜索失败：同样自动再试两次后显示“重试”", async ({page}) => {
        const gate = await gateSessionPages(page);
        await openBook(page, server.url);
        await setSessionScope(page, "all");
        await expect(sessionRow(page, seededId(30))).toBeVisible();

        gate.attempts = 0;
        gate.failing = true;
        await sessionSearch(page).fill("蓝鲸");
        await expect(sessionsError(page, "search")).toBeVisible();
        expect(gate.attempts).toBe(3);
        gate.failing = false;
        await sessionsButton(page, "retry").click();
        await expect.poll(() => shownSessions(page)).toEqual([seededId(7)]);
        await expect(sessionsError(page, "search")).toHaveCount(0);
    });
});

const MANY = 215;
const manyId = (index: number): string => `many-${String(index).padStart(3, "0")}`;

test.describe("超过 200 个会话", () => {
    let tmp = "";
    let stateRoot = "";
    let server: ProductServer;
    const home = (id: string): string => join(stateRoot, "agent/sessions", id, "home");

    test.beforeAll(async () => {
        tmp = await createTestTmpRoot("neuro-book-e2e", "files-explorer-sessions-many");
        stateRoot = await buildState(tmp, (book) => Array.from({length: MANY}, (_, offset) => ({
            id: manyId(offset + 1),
            title: `旧会话 ${String(offset + 1).padStart(3, "0")}`,
            project: book,
            at: BASE - offset * MINUTE,
        })));
        for (const [id, name] of [[manyId(210), "deep.md"], [manyId(211), "near.md"]] as const) {
            await mkdir(home(id), {recursive: true});
            await writeFile(join(home(id), name), "旧\n");
        }
        server = await startProductServer(stateRoot);
    });

    test.afterAll(async () => {
        expect(await server.stop()).toBe(0);
        if (tmp !== "") await rm(tmp, {recursive: true, force: true});
    });

    test("一直滚能取到底；第 200 个之后的会话展开后不会被收起，它的目录照常跟着变", async ({page}) => {
        test.slow();
        await openBook(page, server.url);
        await setSessionScope(page, "all");
        for (let shown = 20; shown < MANY; shown += 20) {
            await expect(sessionsFooter(page)).toHaveText(`已显示 ${String(shown)} / ${String(MANY)}`);
            await wheelSessions(page, WHEEL_TO_END);
        }
        await expect(sessionsFooter(page)).toHaveText(`已显示全部 ${String(MANY)} 个会话`);
        await wheelSessions(page, WHEEL_TO_END);

        const deep = manyId(210);
        await expandRow(page, `sessions://${deep}`);
        await expect(explorerRow(page, `sessions://${deep}/home/deep.md`)).toBeVisible();
        // 之后树上再发生别的事：它的目录里多一个文件，旁边的会话也展开。
        await writeFile(join(home(deep), "later.md"), "新\n");
        await expect(explorerRow(page, `sessions://${deep}/home/later.md`)).toBeVisible();
        await expandRow(page, `sessions://${manyId(211)}`);
        await expect(explorerRow(page, `sessions://${manyId(211)}/home/near.md`)).toBeVisible();
        await expect(sessionRow(page, deep)).toHaveAttribute("aria-expanded", "true");
        await expect(explorerRow(page, `sessions://${deep}/home/deep.md`)).toBeVisible();
    });
});

test.describe("开着的对话与会话的内容", () => {
    // 后面的用例用前面建出来的会话，按顺序跑。
    test.describe.configure({mode: "serial"});
    test.use({viewport: {width: 1440, height: 1100}});

    let tmp = "";
    let stateRoot = "";
    let server: ProductServer;
    let endpoint: ProcessHandle & {child: ReturnType<typeof spawn>};
    let model: ReturnType<typeof endpointControl>;
    /** 有临时文件的会话与没有的会话。 */
    let withTemps = "";
    let withoutTemps = "";

    test.beforeAll(async () => {
        tmp = await createTestTmpRoot("neuro-book-e2e", "files-explorer-sessions-agent");
        stateRoot = await buildState(tmp);
        const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
        const handle = track(child);
        const [, baseUrl, controlUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
        endpoint = {...handle, child};
        model = endpointControl(controlUrl!);
        await writeFile(join(stateRoot, "settings.json"), JSON.stringify(localModelSettings(baseUrl!, {compactionRole: true})));
        // 会话的临时目录建在系统临时目录下：指进场地，跑完一起删。
        const temporary = join(tmp, "tmp");
        await mkdir(temporary, {recursive: true});
        server = await startProductServer(stateRoot, {env: {TMPDIR: temporary}});
    });

    test.afterAll(async () => {
        expect(await server.stop()).toBe(0);
        endpoint.child.stdin?.end();
        await endpoint.exit;
        if (tmp !== "") await rm(tmp, {recursive: true, force: true});
    });

    /** 做一件会新建会话的事，返回新会话的 id。 */
    async function createdBy(action: () => Promise<void>): Promise<string> {
        const before = await sessionIdsIn(stateRoot);
        await action();
        await expect.poll(async () => (await sessionIdsIn(stateRoot)).filter((id) => !before.includes(id)).length).toBe(1);
        return (await sessionIdsIn(stateRoot)).find((id) => !before.includes(id)) as string;
    }

    /** 在右栏的对话里说一句并等回复。 */
    async function say(page: Page, text: string, ...replies: unknown[]): Promise<void> {
        await model.script(...replies);
        await sendMessage(page, text);
        await expect(page.getByText(replies.at(-1) as string)).toBeVisible();
    }

    test("空态的“新对话”与标题行的“新对话”都开出一个新会话，它排在开着的里、带当前圆点", async ({page}) => {
        await openBook(page, server.url);
        await setSessionScope(page, "open");
        await expect(sessionsEmpty(page, "open")).toBeVisible();
        await setSessionScope(page, "all");
        await expect(sessionsEmpty(page, "all")).toContainText("还没有会话");
        await expect(sessionsButton(page, "new")).toBeVisible();
        await setSessionScope(page, "open");

        const first = await createdBy(async () => {
            await sessionsButton(page, "new").click();
            await choosePickedProfile(page);
        });
        await expect.poll(() => shownSessions(page)).toEqual([first]);
        await expect(sessionMark(page, first, "data-explorer-current").first()).toBeVisible();

        const second = await createdBy(async () => {
            await sessionsAction(page, "new-conversation").click();
            await choosePickedProfile(page);
        });
        // 右栏换到了新会话：原来那个不再开着。
        await expect.poll(() => shownSessions(page)).toEqual([second]);
    });

    test("开着的：右栏与编辑区对话页各一个，当前的排第一带圆点；换到另一处输入框，当前跟着换；“全部”里开着但不是当前的带淡圆点", async ({page}) => {
        await openConversationAt(page, server.url);
        await setSessionScope(page, "open");
        const side = page.locator("[data-content=\"view:nbook.agent.conversation\"]").getByRole("textbox", {name: "消息输入框"});
        const inEditor = page.locator("[data-editor-page=\"nbook.agent.conversation\"]").getByRole("textbox", {name: "消息输入框"});

        const first = await createdBy(async () => {
            await newAgentSession(page);
            await say(page, "甲对话", "甲的回复");
        });
        await expect.poll(() => shownSessions(page)).toEqual([first]);
        await expect(sessionRow(page, first).locator("[data-explorer-label]")).toHaveText("甲对话");
        await expect(sessionRow(page, first).locator("[data-explorer-meta]")).toHaveText(/\S/u);
        await expect(sessionMark(page, first, "data-explorer-current").first()).toBeVisible();

        await page.keyboard.press("Control+Shift+P");
        await page.keyboard.type("在编辑区打开对话");
        await page.keyboard.press("Enter");
        await expect(inEditor).toBeVisible();
        await inEditor.click();
        const second = await createdBy(async () => {
            await newAgentSession(page);
            await model.script("乙的回复");
            await inEditor.click();
            await page.keyboard.type("乙对话");
            await page.keyboard.press("Enter");
            await expect(page.getByText("乙的回复")).toBeVisible();
        });
        await expect.poll(() => shownSessions(page)).toEqual([second, first]);
        await expect(sessionMark(page, second, "data-explorer-current").first()).toBeVisible();
        await expect(sessionMark(page, first, "data-explorer-current")).toHaveCount(0);

        await side.click();
        await expect.poll(() => shownSessions(page)).toEqual([first, second]);
        await expect(sessionMark(page, first, "data-explorer-current").first()).toBeVisible();
        await expect(sessionMark(page, second, "data-explorer-current")).toHaveCount(0);

        await setSessionScope(page, "all");
        // “全部”按最近活动排，不把当前的提到前面。
        await expect.poll(async () => (await shownSessions(page)).slice(0, 2)).toEqual([second, first]);
        await expect(sessionMark(page, second, "data-explorer-open").first()).toBeVisible();
        await expect(sessionMark(page, first, "data-explorer-current").first()).toBeVisible();
        await expect(sessionMark(page, first, "data-explorer-open")).toHaveCount(0);
        await setSessionScope(page, "open");
    });

    test("展开会话：home/ 的内容直接列在会话下，有临时文件时末尾一个“临时文件”；会话日志缺省藏起，打开开关后排在最后且只读", async ({page}) => {
        await openConversationAt(page, server.url);
        withTemps = await createdBy(async () => {
            await newAgentSession(page);
            await say(page, "写稿子与草稿", {tool: "write", args: {path: "session://plan.md", content: "# 计划\n"}}, {tool: "write", args: {path: "tmp://scratch.txt", content: "草稿\n"}}, "稿子写好了");
        });
        withoutTemps = await createdBy(async () => {
            await newAgentSession(page);
            await say(page, "只写稿子", {tool: "write", args: {path: "session://t.md", content: "# 稿\n"}}, "只写好了");
        });
        await setSessionLog(page, false);
        await setSessionScope(page, "all");

        const mount = `sessions://${withTemps}`;
        const temps = explorerRow(page, `temps://${withTemps}`);
        const log = explorerRow(page, `${mount}/session.jsonl`);
        const topOf = async (row: Locator): Promise<number> => (await row.boundingBox())!.y;
        await expandRow(page, mount);
        await expect(explorerRow(page, `${mount}/home/plan.md`)).toBeVisible();
        await expect(explorerRow(page, `${mount}/home`)).toHaveCount(0);
        await expect(temps.locator("[data-explorer-label]")).toHaveText("临时文件");
        expect(await topOf(temps)).toBeGreaterThan(await topOf(explorerRow(page, `${mount}/home/plan.md`)));
        await expect(log).toHaveCount(0);
        await expandRow(page, `temps://${withTemps}`);
        await expect(explorerRow(page, `temps://${withTemps}/scratch.txt`)).toBeVisible();

        await setSessionLog(page, true);
        await expect(log).toBeVisible();
        await expect(log).toHaveAttribute("data-explorer-readonly");
        expect(await topOf(log)).toBeGreaterThan(await topOf(explorerRow(page, `temps://${withTemps}/scratch.txt`)));
        await setSessionLog(page, false);
        await expect(log).toHaveCount(0);

        // 没写过临时文件的会话没有那一行。
        await expandRow(page, `sessions://${withoutTemps}`);
        await expect(explorerRow(page, `sessions://${withoutTemps}/home/t.md`)).toBeVisible();
        await expect(explorerRow(page, `temps://${withoutTemps}`)).toHaveCount(0);

        await collapseAllButton(page, "sessions").click();
        await expect(sessionRow(page, withTemps)).toHaveAttribute("aria-expanded", "false");
        await expect(sessionRow(page, withoutTemps)).toHaveAttribute("aria-expanded", "false");
        await setSessionScope(page, "open");
    });

    test("会话行代表它的 home/：右键“新建文件”落进 home/，会话行不能改名删除", async ({page}) => {
        await openBook(page, server.url);
        await setSessionScope(page, "all");
        const mount = `sessions://${withTemps}`;
        const menu = page.getByRole("menu");
        const menuItems = async (row: Locator): Promise<string[]> => {
            await expect(menu).toHaveCount(0);
            await row.click({button: "right"});
            await expect(menu).toBeVisible();
            const names = await menu.getByRole("menuitem").evaluateAll((nodes) => nodes.map((node) => (node.textContent ?? "").trim()));
            await page.keyboard.press("Escape");
            await expect(menu).toHaveCount(0);
            return names;
        };
        const has = (names: string[], name: string): boolean => names.some((entry) => entry.startsWith(name));

        await expandRow(page, mount);
        // 对照：会话里的文件能改名删除，下面的“没有”才不是空过。
        const fileMenu = await menuItems(explorerRow(page, `${mount}/home/plan.md`));
        for (const name of ["重命名", "删除"]) expect(has(fileMenu, name)).toBe(true);
        const rowMenu = await menuItems(sessionRow(page, withTemps));
        expect(has(rowMenu, "新建文件")).toBe(true);
        for (const name of ["重命名", "删除", "剪切"]) expect(has(rowMenu, name)).toBe(false);

        await sessionRow(page, withTemps).click({button: "right"});
        await page.getByRole("menuitem", {name: /^新建文件(?!夹)/u}).click();
        await expect(sessionsView(page).locator("[data-explorer-edit] input")).toBeFocused();
        await page.keyboard.type("from-row.md");
        await page.keyboard.press("Enter");
        await expect.poll(() => exists(join(stateRoot, "agent/sessions", withTemps, "home", "from-row.md"))).toBe(true);
        await expect(explorerRow(page, `${mount}/home/from-row.md`)).toBeVisible();
        expect(await exists(join(stateRoot, "agent/sessions", withTemps, "from-row.md"))).toBe(false);
        await setSessionScope(page, "open");
    });

    test("会话行右键“打开对话”：那个会话进了开着的、成为当前", async ({page}) => {
        await openBook(page, server.url);
        await setSessionScope(page, "all");
        // 刚打开的页面没有开着的对话。
        await expect(sessionRow(page, withTemps)).toBeVisible();
        await expect(sessionMark(page, withTemps, "data-explorer-current")).toHaveCount(0);
        await sessionRow(page, withTemps).click({button: "right"});
        await page.getByRole("menu").getByRole("menuitem", {name: "打开对话"}).click();
        await expect(sessionMark(page, withTemps, "data-explorer-current").first()).toBeVisible();
        await setSessionScope(page, "open");
        await expect.poll(() => shownSessions(page)).toEqual([withTemps]);
    });
});

test.describe("子会话分组", () => {
    let tmp = "";
    let server: ProductServer;

    test.beforeAll(async () => {
        tmp = await createTestTmpRoot("neuro-book-e2e", "files-explorer-child-sessions");
        server = await startProductServer(await buildState(tmp, (book) => [
            {id: "main", title: "主会话", project: book, at: BASE},
            {id: "child", title: "子会话甲", project: book, at: BASE + MINUTE, parent: "main"},
            {id: "grand", title: "孙会话", project: book, at: BASE + 2 * MINUTE, parent: "child"},
            {id: "alone", title: "没有子会话的", project: book, at: BASE - MINUTE},
        ]));
    });

    test.afterAll(async () => {
        expect(await server.stop()).toBe(0);
        if (tmp !== "") await rm(tmp, {recursive: true, force: true});
    });

    test("主会话下的分组缺省收着、能用键盘逐级展开到孙会话；切到孙会话后列表里是主会话，换走再换回来时自动展开并滚到它", async ({page}) => {
        const group = (id: string): Locator => explorerRow(page, `sessions://${id}#children`);
        const twisty = (row: Locator): Locator => row.locator("[data-explorer-twisty]");
        await openBook(page, server.url);
        await setSessionScope(page, "all");
        await expect.poll(() => shownSessions(page)).toEqual(["main", "alone"]);

        await twisty(sessionRow(page, "main")).click();
        await expect(group("main")).toHaveText("子会话");
        await expect(group("main")).toHaveAttribute("aria-expanded", "false");
        await twisty(sessionRow(page, "alone")).click();
        await expect(sessionRow(page, "alone")).toHaveAttribute("aria-expanded", "true");
        await expect(group("alone")).toHaveCount(0);

        await group("main").click();
        await expect(sessionRow(page, "child")).toHaveAttribute("aria-level", "3");
        for (const key of ["ArrowDown", "ArrowRight", "ArrowDown", "Enter"]) await page.keyboard.press(key);
        await expect(sessionRow(page, "grand")).toHaveAttribute("aria-level", "5");
        await expect(group("child")).toHaveAttribute("data-active", "true");

        await sessionRow(page, "grand").dblclick();
        await expect(sessionMark(page, "grand", "data-explorer-current").first()).toBeVisible();
        await setSessionScope(page, "open");
        await expect.poll(() => shownSessions(page)).toEqual(["main", "child", "grand"]);

        await setSessionScope(page, "all");
        await sessionRow(page, "alone").dblclick();
        await expect(sessionMark(page, "alone", "data-explorer-current").first()).toBeVisible();
        await collapseAllButton(page, "sessions").click();
        await expect.poll(() => shownSessions(page)).toEqual(["main", "alone"]);
        // 收着的时候从别处切回孙会话：这里先展开到它、打开、再收起重来，走的是同一个“当前对话换了”。
        await twisty(sessionRow(page, "main")).click();
        await group("main").click();
        await twisty(sessionRow(page, "child")).click();
        await group("child").click();
        await sessionRow(page, "grand").dblclick();
        await expect(sessionMark(page, "grand", "data-explorer-current").first()).toBeVisible();
        await collapseAllButton(page, "sessions").click();
        await expect.poll(() => shownSessions(page)).toEqual(["main", "alone"]);
        await page.reload();
        await enterIdeMode(page);
        await expect(sessionRow(page, "grand")).toBeInViewport();
    });
});
