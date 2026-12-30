import {afterEach, describe, expect, test} from "bun:test";
import {chmod, mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {homedir} from "node:os";
import {join} from "node:path";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import type {CheckoutInfo} from "../core/repo.js";
import {createOrcaLive, describeAction, parseTail} from "./orca-live.js";
import {publicText} from "./redact.js";

/** 用一个真的子进程当 `orca`：它回什么由旁边的文件决定，收到的参数记进日志。 */

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const checkout = (root: string, over: Partial<CheckoutInfo> = {}): CheckoutInfo => ({root, branch: "x", head: "0".repeat(40), isMain: false, prunable: false, ...over});
const agent = (id: string, over: Record<string, unknown> = {}) => ({
    orcaSessionId: id, state: "working", agentType: "claude", taskTitle: `标题 ${id}`, prompt: "PROMPT-LEAK", lastAssistantMessage: "MESSAGE-LEAK",
    botLatestRequest: {text: "REQUEST-LEAK"}, toolName: "Bash", toolInput: "curl -H TOOLINPUT-LEAK", stateStartedAt: 1_798_555_000_000, updatedAt: 1_798_556_000_000, ...over,
});

async function world(options: {timeoutMs?: number} = {}) {
    const root = await createTestTmpRoot("dev-panel-orca-live", "dev-panel fake orca");
    cleanups.push(() => rm(root, {recursive: true, force: true}));
    const script = join(root, "orca");
    await writeFile(script, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${root}/args'\n. '${root}/behaviour'\n`);
    await chmod(script, 0o755);
    const repo = join(root, "ws", "w76-t05-wf");
    await mkdir(repo, {recursive: true});
    const live = createOrcaLive({ORCA_CLI_COMMAND: script, PATH: "/usr/bin:/bin"}, options);
    cleanups.push(() => live.stop());
    return {
        root, repo, live,
        reply: async (body: unknown) => {
            await writeFile(join(root, "body"), typeof body === "string" ? body : JSON.stringify(body));
            await writeFile(join(root, "behaviour"), `cat '${root}/body'\n`);
        },
        behave: (shell: string) => writeFile(join(root, "behaviour"), `${shell}\n`),
        args: async () => (await readFile(join(root, "args"), "utf8")).trim().split("\n"),
    };
}
const ps = (...worktrees: unknown[]) => ({ok: true, result: {worktrees}});

describe("Orca 实时会话", () => {
    test("只留本仓库 checkout 里的会话：别的仓库、嵌在里面的目录、别的主机、已清理的 checkout 都不下发", async () => {
        const w = await world();
        const inner = join(w.repo, "nested-repo");
        const gone = join(w.root, "gone");
        await mkdir(inner);
        await mkdir(gone);
        await w.reply(ps(
            {hostId: "local", path: w.repo, branch: "refs/heads/me/w76-t05-wf", agents: [agent("mine")]},
            {hostId: "local", path: "/ws/other-repo", agents: [agent("other")]},
            {hostId: "local", path: inner, agents: [agent("nested")]},
            {hostId: "ssh-box", path: w.repo, agents: [agent("remote")]},
            {hostId: "local", path: gone, agents: [agent("pruned")]},
        ));
        const sample = await w.live.sample([checkout(w.repo), checkout(gone, {prunable: true})]);
        expect(sample).toMatchObject({available: true, error: null});
        expect(sample.agents.map((item) => item.sessionId)).toEqual(["mine"]);
        expect(sample.agents[0]).toMatchObject({title: "标题 mine", state: "working", action: "在跑命令", branch: "me/w76-t05-wf", checkoutRoot: w.repo});
        expect(await w.args()).toEqual(["worktree ps --since 3h --json"]);
    });

    test("提示词、回复、命令行不出现在快照的任何字段里；拿提示词当名字的会话按没有标题处理", async () => {
        const w = await world();
        await w.reply(ps({hostId: "local", path: w.repo, agents: [
            agent("a"),
            agent("b", {taskTitle: null, conversationName: "PROMPT-LE…", toolName: "Edit", toolInput: "TOKEN=TOOLINPUT-LEAK"}),
        ]}));
        const sample = await w.live.sample([checkout(w.repo)]);
        expect(sample.agents).toHaveLength(2);
        expect(JSON.stringify(sample)).not.toMatch(/LEAK|PROMPT/u);
        expect(sample.agents.find((item) => item.sessionId === "b")).toMatchObject({title: null, action: "在改文件"});
    });

    test("提示词里有换行与连续空格时，压成一行的名字照样认得出；`-` 开头的会话 id 不收", async () => {
        const w = await world();
        await w.reply(ps({hostId: "local", path: w.repo, agents: [
            agent("a", {prompt: "修  面板\n\n的脱敏规则", taskTitle: null, conversationName: "修 面板 的脱敏…"}),
            agent("--help"),
        ]}));
        const {agents} = await w.live.sample([checkout(w.repo)]);
        expect(agents.map((item) => [item.sessionId, item.title])).toEqual([["a", null]]);
    });

    test("等人的会话标成 waiting，做完的标成 idle 且没有当前动作；白名单提取 model 并过滤非法值", async () => {
        const w = await world();
        await w.reply(ps({hostId: "local", path: w.repo, agents: [
            agent("blocked", {state: "blocked", model: "claude-sonnet-5-6"}),
            agent("asks", {activity: {status: "waiting"}, mainAgent: {model: "gemini-4-carbon"}}),
            agent("done", {state: "done", model: "sk-ant-secretkey1234567890"}),
        ]}));
        const {agents} = await w.live.sample([checkout(w.repo)]);
        expect(Object.fromEntries(agents.map((item) => [item.sessionId, item.state]))).toEqual({blocked: "waiting", asks: "waiting", done: "idle"});
        expect(agents.find((item) => item.sessionId === "done")!.action).toBeNull();
        expect(agents.find((item) => item.sessionId === "blocked")!.model).toBe("claude-sonnet-5-6");
        expect(agents.find((item) => item.sessionId === "asks")!.model).toBe("gemini-4-carbon");
        expect(agents.find((item) => item.sessionId === "done")!.model).toBeNull();
    });

    test("Orca 失败、回了坏数据时保留上一份并说明原因，恢复后清掉；原因里没有输出原文", async () => {
        const w = await world();
        await w.reply(ps({hostId: "local", path: w.repo, agents: [agent("a")]}));
        const first = await w.live.sample([checkout(w.repo)]);
        await w.behave("echo SECRET-OUTPUT; exit 7");
        const failed = await w.live.sample([checkout(w.repo)]);
        expect(failed).toEqual({...first, available: false, error: "orca 退出码 7"});
        await w.reply("SECRET-OUTPUT 不是 JSON");
        const broken = await w.live.sample([checkout(w.repo)]);
        expect(broken).toMatchObject({available: false, fetchedAt: first.fetchedAt, agents: first.agents});
        expect(broken.error).not.toContain("SECRET-OUTPUT");
        await w.reply(ps());
        expect(await w.live.sample([checkout(w.repo)])).toMatchObject({available: true, error: null, agents: []});
    });

    test("超时时结束包装脚本拉起的子进程，标成不可用", async () => {
        const w = await world({timeoutMs: 300});
        await w.behave(`sleep 30 & echo $! > '${w.root}/child'; wait`);
        const sample = await w.live.sample([checkout(w.repo)]);
        expect(sample).toMatchObject({available: false, fetchedAt: null, agents: []});
        expect(sample.error).toContain("没有回应");
        const child = Number(await readFile(join(w.root, "child"), "utf8"));
        // 刚被 SIGKILL 的进程可能还没被回收，僵尸也算结束。
        await waitUntil("子进程结束", async () => {
            const stat = await readFile(`/proc/${child}/stat`, "utf8").catch(() => null);
            return stat === null || / Z /u.test(stat);
        });
    });

    test("找不到 orca 时说明原因，不当作没人在干活", async () => {
        const live = createOrcaLive({});
        expect(await live.sample([])).toEqual({available: false, error: "找不到 orca 命令", fetchedAt: null, agents: []});
    });

    test("尾巴只有代理的话与工具名；短时间内重复看同一个会话只问一次 Orca", async () => {
        const w = await world();
        await w.reply({ok: true, result: {entries: [
            {kind: "message", role: "user", text: "PROMPT-LEAK"},
            {kind: "message", role: "system", text: "STDOUT-LEAK"},
            {kind: "tool", name: "Bash", state: "completed", input: "INPUT-LEAK"},
            {kind: "message", role: "assistant", text: "改好了"},
        ]}});
        const [left, right] = await Promise.all([w.live.tail("a"), w.live.tail("a")]);
        expect(left).toMatchObject({available: true, entries: [{kind: "tool", name: "Bash", state: "completed"}, {kind: "message", text: "改好了"}]});
        expect(right).toEqual(left);
        expect(await w.args()).toEqual(["agent read a --limit 12 --json"]);
    });
});

describe("动作与脱敏", () => {
    test.each([
        ["Read", "/home/me/secret-dir/App.vue", "在读 App.vue"],
        ["edit_file", "…/src/web/App.vue", "在改 App.vue"],
        ["execute", "export TOKEN=abc", "在跑命令"],
        ["Grep", "password", "在搜代码"],
        ["Edit", "/home/me/very-long-pa…", "在改文件"],
        ["Read", "sed -i s x", "在读文件"],
        ["Edit", "cat /etc/passwd", "在改文件"],
        ["mcp__x__send", "hello", "在用 mcp__x__send"],
        ["<img src=x>", "hello", "在用工具"],
        [null, "x", null],
    ])("%s %s", (name, input, expected) => {
        expect(describeAction(name, input)).toBe(expected);
    });

    test.each([
        ["key sk-ant-abcdefghijkl0123", "sk-ant"],
        ["Authorization: Bearer abcdefghijklmnop", "abcdefgh"],
        ["DB_PASSWORD='hunter2 plus'", "hunter2"],
        ["\"api_key\": \"zzz999\"", "zzz999"],
        ["git clone https://bob:hunter2@host/x", "hunter2"],
        ["```\nexport A=visible-code\n```", "visible-code"],
        ["```\nunclosed visible-code", "visible-code"],
        [`看 ${homedir()}/x`, homedir()],
        ["串 aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC1dE3", "aB3dE5"],
    ])("隐去 %s", (input, leaked) => {
        expect(publicText(input, 500)).not.toContain(leaked);
    });

    test("密钥跨过截断点时也整个隐去；提交号与普通的话不动", () => {
        expect(publicText(`${"字".repeat(20)} sk-abcdefghijklmnop`, 28)).not.toContain("sk-");
        const plain = "改了 tokenizer.ts，提交 f9a232692a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d";
        expect(publicText(plain, 200)).toBe(plain);
    });

    test("尾巴的形状不对时抛错，由调用方标成不可用", () => {
        expect(() => parseTail(JSON.stringify({ok: false, error: {code: "agent_unknown"}}))).toThrow();
    });
});
