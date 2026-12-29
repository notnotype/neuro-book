import {afterEach, describe, expect, test} from "bun:test";
import {randomBytes} from "node:crypto";
import {existsSync} from "node:fs";
import {chmod, mkdir, readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {cleanupFixtures, createFixture, git, panelEnv, type Fixture} from "../../tests/git-fixture.js";
import {isResidualRun} from "../core/activity.js";
import {locateRepository} from "../core/repo.js";
import {createLoginTicket} from "./auth.js";
import type {DiffStat} from "./live-views.js";
import type {NowCounts, NowData} from "./now-view.js";
import {startPanelServer} from "./serve.js";

/** `/api/now` 一组接口：真的面板服务、真的临时 Git 仓库，`orca` 换成回固定 JSON 的脚本。 */

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
    await cleanupFixtures();
});

async function startPanel(fixture: Fixture) {
    const orca = join(fixture.root, "orca");
    const calls = join(fixture.root, "orca-calls");
    const body = join(fixture.root, "orca-body");
    await writeFile(orca, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${calls}'\n[ "$1" = agent ] && exec cat '${body}-tail'\nexec cat '${body}'\n`);
    await chmod(orca, 0o755);
    const token = randomBytes(32).toString("hex");
    const server = await startPanelServer({
        context: await locateRepository(fixture.main), host: "127.0.0.1", port: 0, artifactPort: 0, herdr: null, token, log: () => undefined,
        env: {...panelEnv(fixture), ORCA_CLI_COMMAND: orca, PATH: "/usr/bin:/bin"},
    });
    closers.push(() => server.stop());
    await server.warm();
    const cookie = `nbdev_panel_${server.port}=${server.auth.redeem(createLoginTicket(token))!}`;
    return {
        server, cookie,
        get: async <T>(path: string) => {
            const response = await fetch(`${server.url}${path}`, {headers: {Cookie: cookie}});
            return {status: response.status, data: ((await response.json()) as {data: T}).data};
        },
        sessions: (rows: Array<{path: string; id: string; state?: string}>) => writeFile(body, JSON.stringify({ok: true, result: {worktrees: rows.map((row) => ({
            hostId: "local", path: row.path, branch: null,
            agents: [{orcaSessionId: row.id, state: row.state ?? "working", agentType: "claude", taskTitle: `标题 ${row.id}`, prompt: "PROMPT-LEAK", toolName: "Bash", toolInput: "TOOLINPUT-LEAK", stateStartedAt: Date.now() - 600_000, updatedAt: Date.now() - 300_000}],
        }))}})),
        breakOrca: () => writeFile(body, "oops"),
        tailBody: (value: unknown) => writeFile(`${body}-tail`, JSON.stringify(value)),
        calls: async () => (existsSync(calls) ? (await readFile(calls, "utf8")).trim().split("\n") : []),
    };
}

describe("此刻", () => {
    test("在干活的归到 Task 并带时长，等人的进等你拍板；计数与列表一致，陌生会话的尾巴 404", async () => {
        const fixture = await createFixture("now-agents");
        await fixture.addWork("w00076-ui", ["t05-workflow"]);
        await fixture.commit("works");
        const worktree = await fixture.addWorktree("w76-t05-wf", "me/w76-t05-wf");
        const panel = await startPanel(fixture);
        await panel.server.state.records.run();
        await panel.sessions([{path: worktree, id: "busy"}, {path: fixture.main, id: "asks", state: "blocked"}, {path: "/somewhere/else", id: "foreign"}]);
        await panel.tailBody({ok: true, result: {entries: [{kind: "message", role: "user", text: "PROMPT-LEAK"}, {kind: "message", role: "assistant", text: "快好了"}]}});

        const {data} = await panel.get<NowData>("/api/now");
        expect(data.workingNow).toHaveLength(1);
        expect(data.workingNow[0]).toMatchObject({sessionId: "busy", workId: "w00076-ui", taskId: "t05-workflow", checkoutKey: "w76-t05-wf", action: "在跑命令", quietMinutes: 5, runningMinutes: 10});
        expect(data.waitingForOwner).toEqual([{kind: "agent", agent: expect.objectContaining({sessionId: "asks", rule: "unassigned"})}]);
        expect(data.sources).toMatchObject({orca: {available: true, error: null}, git: {available: true}});
        expect(JSON.stringify(data)).not.toMatch(/LEAK|foreign/u);

        const overview = await panel.get<{nowCounts: NowCounts; works: Array<{workId: string; liveAgents: unknown}>}>("/api/overview");
        expect(overview.data.nowCounts).toEqual({workingCount: 1, waitingTotal: 1, orcaAvailable: true});
        expect(overview.data.works.find((work) => work.workId === "w00076-ui")?.liveAgents).toEqual({inSwarm: 0, outside: 1});

        expect((await panel.get<{entries: unknown[]}>("/api/now/agents/busy/tail")).data.entries).toEqual([{kind: "message", text: "快好了"}]);
        const before = (await panel.calls()).length;
        expect((await panel.get("/api/now/agents/foreign/tail")).status).toBe(404);
        expect(await panel.calls()).toHaveLength(before);
    });

    test("首屏的几个请求与浏览器连上同时到时，只问一次 Orca", async () => {
        const fixture = await createFixture("now-single-flight");
        const panel = await startPanel(fixture);
        await panel.sessions([{path: fixture.main, id: "busy"}]);
        const {state} = panel.server;
        const first = state.freshNow();
        state.clientConnected();
        const [left, right] = await Promise.all([first, state.freshNow()]);
        state.clientDisconnected();
        expect(left.agents.map((agent) => agent.sessionId)).toEqual(["busy"]);
        expect(right).toBe(left);
        // 再明确要一轮并等它完成：前面要是多排了一轮，这里数到的会是三次。
        await state.now.run();
        expect(await panel.calls()).toHaveLength(2);
    });

    test("没有浏览器连着就不问 Orca；连上后读一次并推送 now；读不到时留着上一份并说明", async () => {
        const fixture = await createFixture("now-polling");
        const panel = await startPanel(fixture);
        await panel.sessions([{path: fixture.main, id: "busy"}]);
        expect((await panel.get<{nowCounts: NowCounts}>("/api/overview")).data.nowCounts.orcaAvailable).toBe(false);
        expect(await panel.calls()).toEqual([]);

        const parts: string[] = [];
        const socket = new WebSocket(`${panel.server.url.replace("http", "ws")}/ws`, {headers: {Cookie: panel.cookie, Origin: panel.server.url}} as unknown as string[]);
        closers.push(async () => socket.close());
        socket.addEventListener("message", (event) => parts.push(...((JSON.parse(String(event.data)) as {parts?: string[]}).parts ?? [])));
        await waitUntil("推送 now", () => parts.includes("now"), {timeoutMs: 10_000});

        await panel.breakOrca();
        await panel.server.state.now.run();
        const {data} = await panel.get<NowData>("/api/now");
        expect(data.sources.orca.available).toBe(false);
        expect(data.sources.orca.error).not.toBeNull();
        expect(data.workingNow.map((agent) => agent.sessionId)).toEqual(["busy"]);
    }, 20_000);

    test("刚交付：近一天的分支带是否已合入；刚从 master 开的空分支不算；末端是合并 master 时给它自己的提交", async () => {
        const fixture = await createFixture("now-delivered");
        const open = await fixture.addWorktree("w1-t01-open", "me/w1-t01-open");
        const done = await fixture.addWorktree("done", "me/done");
        await fixture.addWorktree("empty", "me/empty");
        await fixture.commit("还没合的活", open);
        await fixture.commit("合掉的活", done);
        await git(fixture.main, "merge", "--quiet", "--no-ff", "-m", "Merge me/done", "me/done");
        await git(open, "merge", "--quiet", "--no-ff", "-m", "Merge branch 'master' into me/w1-t01-open", "master");
        const panel = await startPanel(fixture);
        const {data} = await panel.get<NowData>("/api/now");
        const branches = Object.fromEntries(data.recentDelivered.flatMap((item) => (item.kind === "branch" ? [[item.branch, [item.subject, item.merged, item.taskId]]] : [])));
        expect(branches).toEqual({master: ["Merge me/done", true, null], "me/done": ["合掉的活", true, null], "me/w1-t01-open": ["还没合的活", false, "t01-seed"]});
        // 没有 orca 的回复也照样给出 Git 的部分。
        expect(data.sources.orca.available).toBe(false);
    });

    test("改动统计只算这个 checkout 自己的提交，未提交的分已跟踪与未跟踪；不认识的 key 404", async () => {
        const fixture = await createFixture("now-diff");
        const worktree = await fixture.addWorktree("lane", "me/lane");
        await fixture.write("notes.txt", "一\n二\n", worktree);
        await fixture.commit("加笔记", worktree);
        await fixture.write("elsewhere.txt", "master 后来的改动\n");
        await fixture.commit("master 往前走");
        await fixture.write("notes.txt", "一\n", worktree);
        await fixture.write("scratch.txt", "x\n", worktree);
        const panel = await startPanel(fixture);
        const {data} = await panel.get<DiffStat>("/api/now/checkouts/lane/diff-stat");
        expect(data).toMatchObject({files: [{path: "notes.txt", added: 2, removed: 0}], fileCount: 1, added: 2, removed: 0, tracked: 1, untracked: 1, error: null, timedOut: false});
        expect((await panel.get("/api/now/checkouts/nope/diff-stat")).status).toBe(404);
    });

    test("checkout 列表不等状态算完就回，随后补齐", async () => {
        const fixture = await createFixture("now-checkouts");
        await mkdir(join(fixture.main, "dirty"));
        await writeFile(join(fixture.main, "dirty", "x"), "x");
        const panel = await startPanel(fixture);
        type Rows = {pending: number; checkouts: Array<{key: string; untracked: number | null; at: string | null}>};
        const first = await panel.get<Rows>("/api/checkouts?wait=0");
        expect(first.data).toMatchObject({pending: 1, checkouts: [{key: "main", untracked: null, at: null}]});
        await waitUntil("状态补齐", async () => (await panel.get<Rows>("/api/checkouts?wait=0")).data.pending === 0);
        expect((await panel.get<Rows>("/api/checkouts?wait=0")).data.checkouts[0]).toMatchObject({key: "main", untracked: 1});
    });
});

describe("残留旧进程", () => {
    const now = Date.parse("2026-12-29T12:00:00Z");
    test.each([
        ["刚起的无主运行", {startedAt: "2026-12-29T11:00:00Z", sessionAlive: null}, false],
        ["会话已不在", {startedAt: "2026-12-29T11:00:00Z", sessionAlive: false}, true],
        ["跑了一天以上", {startedAt: "2026-12-28T11:00:00Z", sessionAlive: null}, true],
    ])("%s", (_name, run, expected) => {
        expect(isResidualRun(run, now)).toBe(expected);
    });
});
