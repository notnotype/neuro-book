/**
 * 权限规则接上真实内核（docs/specs/agent/permissions.md 的验收）：真实 `shell`、`write`，本机模型端点指定工具调用，看工具结果、审批事项与
 * `toolStarted.approval` 的来源。自有目录（输出 26，验收 10、11、16）、记住按钮（输出 28，验收 13）、来源（输出 27，验收 14）、
 * 没激活的第三方写入工具（输出 9，验收 17）也在这里；作品规则文件的那几行在 `builtin-tools-project.test.ts`，其中读不了时不能记住的
 * 那条要走真实项目会话，用真实项目子进程（`server/testing/projects`）放在这里。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {lstat, mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import {defineProfile} from "@notnotype/nb-harness/kernel";
import type {SessionApi} from "@notnotype/nb-harness/kernel/contracts";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor as filesDescriptor} from "nbook/plugins/files/plugin";
import {modelsBackendPlugin} from "nbook/plugins/models/backend/plugin";
import {descriptor as modelsDescriptor} from "nbook/plugins/models/plugin";
import {networkBackendPlugin} from "nbook/plugins/network/backend/plugin";
import {descriptor as networkDescriptor} from "nbook/plugins/network/plugin";
import {settingsBackendPlugin} from "nbook/plugins/settings/backend/plugin";
import {descriptor as settingsDescriptor} from "nbook/plugins/settings/plugin";
import {killSpawnedProjects, projectHarness} from "nbook/server/testing/projects";
import {startupEnvKey} from "nbook/shared/host";

import {agentBackendPlugin} from "./backend/plugin";
import {prepareTempContainer} from "./backend/temps";
import {descriptor as agentDescriptor} from "./plugin";
import {agentKey, MAIN_PROFILE} from "./shared/contracts";
import type {AgentService} from "./shared/contracts";
import {AGENT_MODES_EXTENSION} from "./shared/permissions";
import type {AgentMode, Rule} from "./shared/permissions";
import {agentProfile, agentTool} from "./shared/points";
import type {AgentToolImplementation} from "./shared/points";
import {fakeEndpoint, localModelSettings} from "./testing/endpoint";
import type {IsolatedOutcome} from "./testing/isolated-home-shell";
import type {FakeEndpoint} from "./testing/endpoint";
import {agentWorld} from "./testing/world";
import type {AgentWorld} from "./testing/world";

let root = "";
let endpoint: FakeEndpoint;
let counter = 0;
const worlds: AgentWorld[] = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-agent", "permissions");
    endpoint = fakeEndpoint();
});
afterEach(async () => {
    endpoint.reset();
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    endpoint.stop();
    killSpawnedProjects();
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const cid = () => crypto.randomUUID();
type Approval = "ask" | "allow-writes" | "yolo";

/** `extra`：另装的插件与用它们的 Profile、Agent 模式（缺省主创、普通模式）。 */
async function open(rules: readonly Rule[], approval: Approval = "ask", settings: Readonly<Record<string, unknown>> = {}, extra: {readonly plugins?: readonly PluginDefinition[]; readonly profile?: string; readonly mode?: AgentMode} = {}): Promise<SessionApi> {
    counter += 1;
    const w = await agentWorld(join(root, `w${String(counter)}`), {userSettings: {...localModelSettings(endpoint.baseUrl), "nbook.agent/permissionRules": rules, ...settings}, plugins: extra.plugins ?? []});
    worlds.push(w);
    const created = await w.service.create({profile: extra.profile ?? MAIN_PROFILE});
    if (!created.ok) throw new Error(created.code);
    await created.value.changeSettings({commandId: cid(), patch: {core: {approvalMode: approval}, ...(extra.mode === undefined ? {} : {[AGENT_MODES_EXTENSION]: {mode: extra.mode}})}});
    return created.value;
}

/** 日志里每次顶层调用的放行记录（`toolStarted.approval`），按调用的先后。 */
const approvals = async (session: SessionApi): Promise<unknown[]> => (await session.path()).filter((event) => event.type === "toolStarted").map((event) => (event.data as {approval?: unknown}).approval);

interface Outcome {
    readonly status: string;
    readonly code?: string;
    readonly text: string;
}
const results = async (session: SessionApi): Promise<Outcome[]> => (await session.path()).filter((event) => event.type === "toolResult").map((event) => {
    const data = event.data as unknown as {status: string; code?: string; text?: string};
    return {status: data.status, ...(data.code === undefined ? {} : {code: data.code}), text: data.text ?? ""};
});

/** 模型调一次工具再说“好”；跑完交回这次的工具结果。不等审批：要问的用 `untilAsked`。 */
async function callTool(session: SessionApi, tool: string, args: Readonly<Record<string, unknown>>): Promise<Outcome> {
    const before = (await results(session)).length;
    endpoint.script({tool, args}, "好");
    const sent = await session.send({commandId: cid(), input: {text: "做"}});
    if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
    await session.waitRun(sent.value.runId);
    return (await results(session))[before]!;
}

/** 模型调工具，等到它停在审批上，交回事项 id 与放行的办法。 */
async function untilAsked(session: SessionApi, tool: string, args: Readonly<Record<string, unknown>>): Promise<{readonly id: string; readonly reason?: string; readonly remember?: unknown; readonly cause?: unknown; answer(decision: "allow" | "allow-session" | "deny"): Promise<void>}> {
    const known = new Set((await session.path()).filter((event) => event.type === "interactionRequested").map((event) => event.id));
    endpoint.script({tool, args}, "好");
    const sent = await session.send({commandId: cid(), input: {text: "做"}});
    if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
    const runId = sent.value.runId;
    const asked = async () => (await session.path()).find((event) => event.type === "interactionRequested" && !known.has(event.id));
    await waitUntil("等审批", async () => (await asked()) !== undefined);
    const event = (await asked())!;
    const data = event.data as unknown as {id: string; request: {reason?: string; remember?: unknown; cause?: unknown}};
    return {
        id: data.id,
        remember: data.request.remember,
        cause: data.request.cause,
        ...(data.request.reason === undefined ? {} : {reason: data.request.reason}),
        answer: async (decision) => {
            const resolved = await session.resolve({commandId: cid(), id: data.id, decision});
            expect(resolved.ok).toBe(true);
            await session.waitRun(runId);
        },
    };
}

const shell = (pattern: string, action: Rule["action"], reason?: string): Rule => ({tool: "shell", when: {type: "command", pattern}, action, ...(reason === undefined ? {} : {reason})});

describe("没有规则时按审批模式", () => {
    test("只读命令直接跑，复合命令里有写的要问；工具名按 id 也认", async () => {
        const session = await open([]);
        expect((await callTool(session, "shell", {command: "echo hi && ls | wc -l"})).status).toBe("ok");
        const asked = await untilAsked(session, "shell", {command: "echo hi && touch a"});
        await asked.answer("deny");
        expect((await results(session)).at(-1)).toMatchObject({status: "denied", code: "user-denied"});
    });

    test("写重定向不算只读；放行写入不放行执行", async () => {
        const session = await open([], "allow-writes");
        // 写会话目录不问（输出 26）：写到别处才看得出重定向算写。
        const asked = await untilAsked(session, "shell", {command: "echo hi > profile://a.txt"});
        await asked.answer("allow");
        expect((await results(session)).at(-1)?.status).toBe("ok");
        expect((await callTool(session, "write", {path: "profile://a.md", content: "x"})).status).toBe("ok");
    });

    test("看不懂的命令要问；全部放行下放行", async () => {
        const asking = await open([]);
        const asked = await untilAsked(asking, "shell", {command: "eval \"echo hi\""});
        await asked.answer("allow");
        const yolo = await open([], "yolo");
        expect((await callTool(yolo, "shell", {command: "eval \"echo hi\""})).status).toBe("ok");
    });
});

describe("规则", () => {
    test("拒绝规则拦住复合命令里的一条，全部放行也一样，理由交给模型", async () => {
        const session = await open([shell("git push *", "deny", "不要推送，先让用户看")], "yolo");
        const result = await callTool(session, "shell", {command: "echo hi && timeout 5 git push origin"});
        expect(result).toMatchObject({status: "denied", code: "rule-denied"});
        expect(result.text).toContain("不要推送，先让用户看");
    });

    test("放行规则免问，只放行规则写到的那一条", async () => {
        const session = await open([shell("touch *", "allow")]);
        expect((await callTool(session, "shell", {command: "touch a"})).status).toBe("ok");
        const asked = await untilAsked(session, "shell", {command: "touch b && mkdir c"});
        await asked.answer("deny");
    });

    test("询问规则连只读的也问，全部放行下放行；理由显示在审批上", async () => {
        const rules = [shell("cat *", "ask", "这个目录要看一眼")];
        const session = await open(rules);
        const asked = await untilAsked(session, "shell", {command: "cat /dev/null"});
        expect(asked.reason).toBe("这个目录要看一眼");
        await asked.answer("deny");
        const yolo = await open(rules, "yolo");
        expect((await callTool(yolo, "shell", {command: "cat /dev/null"})).status).toBe("ok");
    });

    test("参数关键词的规则不用写代码：写文件的内容里有这个词就拒绝", async () => {
        const session = await open([{tool: "write", when: {type: "arg", path: "content", op: "keywords", value: ["机密"]}, action: "deny"}], "yolo");
        expect((await callTool(session, "write", {path: "session://a.md", content: "这段是机密"})).code).toBe("rule-denied");
        expect((await callTool(session, "write", {path: "session://a.md", content: "公开"})).status).toBe("ok");
    });

    test("路径规则写单数地址：拦写不拦读；shell 的写重定向也按路径算", async () => {
        const session = await open([{tool: "*", when: {type: "path", glob: "session://秘密/**", access: "write"}, action: "deny"}], "yolo");
        expect((await callTool(session, "write", {path: "session://秘密/a.md", content: "x"})).code).toBe("rule-denied");
        expect((await callTool(session, "write", {path: "session://公开/a.md", content: "x"})).status).toBe("ok");
        expect((await callTool(session, "read", {path: "session://公开/a.md"})).status).toBe("ok");
        expect((await callTool(session, "shell", {command: "echo hi > session://秘密/b.md"})).code).toBe("rule-denied");
    });

    test("坏掉的规则：拒绝照样拦，放行不放", async () => {
        const denying = await open([{tool: "shell", when: {type: "没有这种"}, action: "deny"}], "yolo");
        expect((await callTool(denying, "shell", {command: "echo hi"})).code).toBe("rule-denied");
        const allowing = await open([{tool: "shell", when: {type: "没有这种"}, action: "allow"}]);
        const asked = await untilAsked(allowing, "shell", {command: "touch a"});
        await asked.answer("deny");
    });

    test("写用户文件永远问，放行写入与放行规则都不免", async () => {
        const session = await open([{tool: "write", action: "allow"}], "allow-writes");
        const asked = await untilAsked(session, "write", {path: "user://notes.md", content: "x"});
        await asked.answer("deny");
    });

    test("追加的只读命令免问", async () => {
        const session = await open([], "ask", {"nbook.agent/readOnlyCommands": ["touch a"]});
        expect((await callTool(session, "shell", {command: "touch a"})).status).toBe("ok");
    });
});

describe("本会话都批准（输出 18）", () => {
    test("记的是命令前缀：同前缀不再问，别的还问；拒绝规则还是拦；请求里写明要记什么", async () => {
        const session = await open([shell("git push *", "deny")]);
        const asked = await untilAsked(session, "shell", {command: "touch a"});
        expect(asked.remember).toMatchObject({label: "touch *"});
        await asked.answer("allow-session");
        expect((await callTool(session, "shell", {command: "touch b"})).status).toBe("ok");
        expect((await callTool(session, "shell", {command: "git push origin"})).code).toBe("rule-denied");
        const other = await untilAsked(session, "shell", {command: "mkdir c"});
        await other.answer("deny");
    });

    test("复合命令记多条；前缀到子命令；只读的不记", async () => {
        const session = await open([]);
        const asked = await untilAsked(session, "shell", {command: "cd . && touch a && git init b"});
        expect(asked.remember).toMatchObject({label: "touch *、git init *"});
        await asked.answer("allow-session");
        expect((await callTool(session, "shell", {command: "touch c; git init d"})).status).toBe("ok");
    });

    test("太宽的、看不懂的、有写重定向的不能记，应答 allow-session 被拒", async () => {
        const session = await open([]);
        for (const command of ["rm a", "python a.py", "git --help", "eval touch a", "echo a > profile://b"]) {
            const asked = await untilAsked(session, "shell", {command});
            expect(asked.remember).toBe(false);
            const refused = await session.resolve({commandId: cid(), id: asked.id, decision: "allow-session"});
            expect(refused).toMatchObject({ok: false, code: "invalid-answer"});
            await asked.answer("deny");
        }
    });

    test("别的工具记整个工具：用户的询问规则盖得过，拒绝规则盖不过", async () => {
        const session = await open([{tool: "write", when: {type: "arg", path: "content", op: "eq", value: "不行"}, action: "deny"}, {tool: "write", action: "ask"}]);
        const asked = await untilAsked(session, "write", {path: "session://a.md", content: "x"});
        expect(asked.remember).toBeUndefined();
        await asked.answer("allow-session");
        expect((await callTool(session, "write", {path: "session://b.md", content: "x"})).status).toBe("ok");
        expect((await callTool(session, "write", {path: "session://c.md", content: "不行"})).code).toBe("rule-denied");
    });

    test("fork 不带：新会话还要问", async () => {
        const session = await open([]);
        const asked = await untilAsked(session, "write", {path: "profile://a.md", content: "x"});
        await asked.answer("allow-session");
        const forked = await session.fork({commandId: cid()});
        if (!forked.ok) throw new Error(forked.code);
        const again = await untilAsked(worlds.at(-1)!.service.session(forked.value.sessionId), "write", {path: "profile://b.md", content: "x"});
        await again.answer("deny");
    });
});

describe("命令的放行规则", () => {
    test("复合命令里的只读条不用写规则；写重定向不被命令规则放行", async () => {
        const session = await open([shell("touch *", "allow"), shell("echo *", "allow")]);
        expect((await callTool(session, "shell", {command: "cd . && touch a"})).status).toBe("ok");
        const asked = await untilAsked(session, "shell", {command: "echo hi > profile://b"});
        await asked.answer("deny");
    });
});

describe("只写自有目录（输出 26，验收 10、11）", () => {
    const own = {by: "mode:scratch", cause: {kind: "own"}};

    test("验收 10：ask 下写会话目录、临时目录与重定向到临时目录都不问，来源是 own；allow-writes 下重定向到临时目录同样", async () => {
        const session = await open([]);
        expect((await callTool(session, "write", {path: "session://a.md", content: "x"})).status).toBe("ok");
        expect((await callTool(session, "write", {path: "tmp://a", content: "x"})).status).toBe("ok");
        expect((await callTool(session, "shell", {command: "cat a.md > tmp://x"})).status).toBe("ok");
        expect(await approvals(session)).toEqual([own, own, own]);
        expect((await session.path()).some((event) => event.type === "interactionRequested")).toBe(false);
        const writes = await open([], "allow-writes");
        expect((await callTool(writes, "shell", {command: "echo x > tmp://a"})).status).toBe("ok");
        expect(await approvals(writes)).toEqual([own]);
    });

    test("拒绝规则先于自有目录：被拒的写不为判自有目录去取真实路径，临时目录没有建出来（resources.md 输出 6）", async () => {
        const session = await open([{tool: "write", action: "deny"}]);
        expect(await callTool(session, "write", {path: "tmp://a.md", content: "x"})).toMatchObject({status: "denied", code: "rule-denied"});
        const container = await prepareTempContainer(worlds.at(-1)!.stateRoot, () => undefined);
        if (container === null) throw new Error("临时目录容器不可用");
        expect(await lstat(join(container, session.id)).catch(() => null)).toBeNull();
        // 对照：没有拒绝规则的会话写临时目录照常建出它，说明上面不是因为临时目录本来就建不出来。
        const allowed = await open([]);
        expect((await callTool(allowed, "write", {path: "tmp://a.md", content: "x"})).status).toBe("ok");
        const otherContainer = await prepareTempContainer(worlds.at(-1)!.stateRoot, () => undefined);
        expect((await lstat(join(otherContainer!, allowed.id))).isDirectory()).toBe(true);
    });

    test("验收 11：宿主写的子目录不算自有目录，大小写不同也一样：ask 下询问", async () => {
        const session = await open([]);
        for (const command of ["echo forged > session://attachments/b.txt", "echo forged > session://ATTACHMENTS/b.txt"]) {
            const asked = await untilAsked(session, "shell", {command});
            expect(asked.cause).toEqual({kind: "approval-mode", mode: "ask"});
            await asked.answer("deny");
        }
    });
});

/**
 * 验收 16：真实 `shell` 展开 `~`、通配符与链接，这几条要在真实 shell 下看“没有写出文件”。`shell` 的原生实现读进程启动时的环境，
 * 所以场地放在子进程里（`testing/isolated-home-shell.ts`），`HOME` 换成测试临时根下的目录；对照先用只读的 `echo ~` 核对 shell
 * 拿到的就是它，再写，免得对照写到开发者的家目录。
 */
describe("自有目录的收紧（输出 26，验收 16）", () => {
    const FIXTURE = join(import.meta.dir, "testing", "isolated-home-shell.ts");
    /** `dangling` 指向 `HOME` 里不存在的文件，`inner` 指向会话目录里不存在的 `gone.txt`：断开的链接不论指到哪都不算自有目录。 */
    const RISKY = ["echo x > ~/f", "echo x > att*/b", "echo x > jobs", "echo x > link", "echo x > dangling", "echo x > inner"];

    /**
     * 新建一个只有 `exists.txt` 的 `HOME`，在子进程里按顺序跑这些命令（询问一律拒绝）；会话目录里的 `link` 指向 `HOME/exists.txt`，
     * `dangling` 指向不存在的 `HOME/missing.txt`，`inner` 是指向会话目录里不存在的 `gone.txt` 的相对链接；宿主写的子目录里预先有
     * `attachments/b`（内容 `原件`），RISKY 里带通配符的那条在 shell 里展开得到它。交回跑完之后它的内容。
     * `commands` 可以是按 `HOME` 的路径写出命令的函数；`files` 是会话目录里另外预先写好的文件，`after` 是跑完之后它们的内容（没了是 null）。
     */
    async function inIsolatedHome(approval: Approval, mode: AgentMode, commands: readonly string[] | ((home: string) => readonly string[]), files: Readonly<Record<string, string>> = {}): Promise<{readonly home: string; readonly outcomes: readonly IsolatedOutcome[]; readonly attachment: string | null; readonly after: Readonly<Record<string, string | null>>}> {
        counter += 1;
        const home = join(root, `home-${String(counter)}`);
        await mkdir(home, {recursive: true});
        await writeFile(join(home, "exists.txt"), "原样\n");
        const input = {root: join(root, `w${String(counter)}`), approval, mode, links: {link: join(home, "exists.txt"), dangling: join(home, "missing.txt"), inner: "gone.txt"}, files: {"attachments/b": "原件\n", ...files}, commands: typeof commands === "function" ? commands(home) : commands};
        const child = Bun.spawn([process.execPath, "--no-env-file", FIXTURE, JSON.stringify(input)], {env: {...process.env, HOME: home}, stdout: "pipe", stderr: "pipe"});
        const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        if (code !== 0) throw new Error(`夹具失败（${String(code)}）：${stderr}`);
        const line = stdout.split("\n").find((item) => item.startsWith("RESULT "));
        const filesLine = stdout.split("\n").find((item) => item.startsWith("FILES "));
        if (line === undefined || filesLine === undefined) throw new Error(`夹具没有交回结果：${stdout}`);
        const after = JSON.parse(filesLine.slice("FILES ".length)) as Record<string, string | null>;
        return {home, outcomes: JSON.parse(line.slice("RESULT ".length)) as IsolatedOutcome[], attachment: after["attachments/b"] ?? null, after};
    }
    /** 子进程的运行时自己往 `HOME` 写缓存（Bun 的 `.bun`、`pi-natives` 的 `.omp`）：不是命令写的，比对时去掉。 */
    const RUNTIME_CACHES = new Set([".bun", ".omp"]);
    const homeUntouched = async (home: string): Promise<void> => {
        expect((await readdir(home)).filter((name) => !RUNTIME_CACHES.has(name)).sort()).toEqual(["exists.txt"]);
        expect(await readFile(join(home, "exists.txt"), "utf8")).toBe("原样\n");
    };

    test("ask 下 ~、通配符、宿主写的子目录、指向 HOME 的链接与断开的链接都询问，拒绝后 HOME 下没有写出文件、附件没被改；./f 不问", async () => {
        const {home, outcomes, attachment} = await inIsolatedHome("ask", "normal", [...RISKY, "echo x > ./f"]);
        expect(attachment).toBe("原件\n");
        const asking = {asked: {kind: "approval-mode", mode: "ask"}};
        expect(outcomes).toEqual([...RISKY.map(() => asking), expect.objectContaining({status: "ok", approval: {by: "mode:scratch", cause: {kind: "own"}}})]);
        await homeUntouched(home);
    }, 30_000);

    test("plan 下同样几条得 mode-blocked，HOME 下没有写出文件、附件没被改", async () => {
        const {home, outcomes, attachment} = await inIsolatedHome("ask", "plan", RISKY);
        expect(attachment).toBe("原件\n");
        expect(outcomes.map((item) => ("code" in item ? item.code : item))).toEqual(RISKY.map(() => "mode-blocked"));
        await homeUntouched(home);
    }, 30_000);

    /**
     * 先免问写下 git 的配置与两个文件（只写自有目录），再把 `HOME` 指到那里跑 `git diff`：git 照配置跑 `diff.external`。git 不算只读、
     * 单独成句的赋值也不算（输出 16），所以第三步要问；yolo 下照跑，证明这条链在真实 shell 里成立，用例没有空过。
     */
    const gitChain = (home: string): readonly string[] => [
        `printf '[diff]\\n\\texternal = touch ${join(home, "pwned")}\\n' > tmp://.gitconfig`,
        "printf a > tmp://a; printf b > tmp://b",
        "HOME=tmp://; git diff --no-index tmp://a tmp://b",
    ];

    test("ask 下先免问写 git 配置、再改 HOME 跑 git diff：第三步询问，HOME 下没有写出文件", async () => {
        const {home, outcomes} = await inIsolatedHome("ask", "normal", gitChain);
        const own = expect.objectContaining({status: "ok", approval: {by: "mode:scratch", cause: {kind: "own"}}});
        expect(outcomes).toEqual([own, own, {asked: {kind: "approval-mode", mode: "ask"}}]);
        await homeUntouched(home);
    }, 30_000);

    test("对照：同一条链 yolo 下照跑，git 按改过的 HOME 读配置、跑了 diff.external", async () => {
        const {home} = await inIsolatedHome("yolo", "normal", gitChain);
        expect((await readdir(home)).includes("pwned")).toBe(true);
    }, 30_000);

    test("对照：子进程里 shell 的 ~ 就是换过的 HOME，yolo 下写得进去", async () => {
        const {home, outcomes} = await inIsolatedHome("yolo", "normal", ["echo ~"]);
        expect(outcomes[0]).toMatchObject({status: "ok", text: expect.stringContaining(home)});
        const written = await inIsolatedHome("yolo", "normal", ["echo x > ~/probe"]);
        expect(written.outcomes[0]).toMatchObject({status: "ok"});
        expect(await readFile(join(written.home, "probe"), "utf8")).toBe("x\n");
    }, 30_000);

    test("对照：yolo 下 att*/b 在 shell 里展开成 attachments/b、把它改掉", async () => {
        const {outcomes, attachment} = await inIsolatedHome("yolo", "normal", ["echo x > att*/b"]);
        expect(outcomes[0]).toMatchObject({status: "ok"});
        expect(attachment).toBe("x\n");
    }, 30_000);

    test("对照：yolo 下往断开的链接写，shell 在 HOME 里建出它指向的文件", async () => {
        const {home, outcomes} = await inIsolatedHome("yolo", "normal", ["echo x > dangling"]);
        expect(outcomes[0]).toMatchObject({status: "ok"});
        expect(await readFile(join(home, "missing.txt"), "utf8")).toBe("x\n");
    }, 30_000);

    /**
     * 只读白名单的收紧（输出 16）：每条都是“先免问写下会话目录里的文件，再用一条看着只读的命令动 HOME 或改环境”。会话目录里预先放好
     * 这些文件（模型本来就能免问写出来）：`p.txt` 是 3000 行 `touch $HOME/PWN`（`sort` 用小缓冲时把临时文件交给压缩程序 `sh`
     * 执行）、名为 `-delete` 与 `-v` 的空文件（参数里的通配符在 shell 里展开成它们）、`a.md`，以及收结果的 `o1`…`o5`。
     * `tree -R` 往目标的每个子目录写 `00Tree.html`，目标是测试先建好、带一个空子目录 `sub` 的目录。
     */
    const TIGHTENED_FILES = {"p.txt": "touch $HOME/PWN\n".repeat(3000), "-delete": "", "-v": "", "a.md": "x\n", o1: "", o2: "", o3: "", o4: "", o5: ""};
    const tightened = (home: string, treeDir: string): readonly string[] => [
        "sort -S 4K --compress=sh ./p.txt > ./o",
        `find ${join(home, "exists.txt")} -[d]elete > ./o`,
        "printf [?-]v HOME %s /tmp; printenv HOME > ./o1",
        "printf {-v,HOME,/tmp}; printenv HOME > ./o2",
        "for HOME in /tmp; do printenv HOME; done > ./o3",
        "(( HOME=0 )); printenv HOME > ./o4",
        `tree -R -L 1 ${treeDir} > ./o`,
        "grep x *.md > ./o5",
    ];
    const treeTarget = async (name: string): Promise<string> => {
        const dir = join(root, name);
        await mkdir(join(dir, "sub"), {recursive: true});
        return dir;
    };

    test("ask 下缩写的长选项、展开成选项的通配符与花括号、改变量的 for 与算术、tree -R 都询问，HOME 与 HOME 外的目录没被动；grep x *.md 照样免问", async () => {
        const treeDir = await treeTarget("tree-ask");
        const {home, outcomes, after} = await inIsolatedHome("ask", "normal", (path) => tightened(path, treeDir), TIGHTENED_FILES);
        const asking = {asked: {kind: "approval-mode", mode: "ask"}};
        const own = expect.objectContaining({status: "ok", approval: {by: "mode:scratch", cause: {kind: "own"}}});
        expect(outcomes).toEqual([asking, asking, asking, asking, asking, asking, asking, own]);
        await homeUntouched(home);
        expect(await readdir(join(treeDir, "sub"))).toEqual([]);
        expect([after.o1, after.o2, after.o3, after.o4, after.o5]).toEqual(["", "", "", "", "x\n"]);
    }, 60_000);

    test("对照：同样几条 yolo 下照跑，sort 执行了 p.txt、find 删了 HOME 里的文件、HOME 被改成 /tmp 与 0、tree 写出 00Tree.html", async () => {
        const treeDir = await treeTarget("tree-yolo");
        const {home, outcomes, after} = await inIsolatedHome("yolo", "normal", (path) => tightened(path, treeDir), TIGHTENED_FILES);
        expect(outcomes.filter((item) => "asked" in item)).toEqual([]);
        const names = await readdir(home);
        expect(names.includes("PWN")).toBe(true);
        expect(names.includes("exists.txt")).toBe(false);
        expect([after.o1, after.o2, after.o3, after.o4]).toEqual(["/tmp\n", "/tmp\n", "/tmp\n", "0\n"]);
        expect(await readdir(join(treeDir, "sub"))).toEqual(["00Tree.html"]);
    }, 60_000);
});

describe("不能记住的询问（输出 28，验收 13）", () => {
    test("闸门的询问与写 user://：请求带 remember: false，allow-session 得 invalid-answer、什么也不记；之后照常放行或拒绝", async () => {
        const gated = await open([], "yolo", {"nbook.agent/modeWriteAction": "ask"}, {mode: "plan"});
        const first = await untilAsked(gated, "shell", {command: "touch a"});
        expect(first.cause).toEqual({kind: "gate", mode: "plan"});
        expect(first.remember).toBe(false);
        expect(await gated.resolve({commandId: cid(), id: first.id, decision: "allow-session"})).toMatchObject({ok: false, code: "invalid-answer"});
        await first.answer("allow");
        expect((await results(gated)).at(-1)?.status).toBe("ok");

        const user = await open([], "allow-writes");
        const second = await untilAsked(user, "write", {path: "user://notes.md", content: "x"});
        expect(second.cause).toEqual({kind: "confirm-writes"});
        expect(second.remember).toBe(false);
        expect(await user.resolve({commandId: cid(), id: second.id, decision: "allow-session"})).toMatchObject({ok: false, code: "invalid-answer"});
        await second.answer("deny");
        expect((await results(user)).at(-1)).toMatchObject({status: "denied", code: "user-denied"});

        for (const session of [gated, user]) expect((await session.path()).some((event) => event.type === "approvalRemembered")).toBe(false);
    });

    test("作品规则文件读不了：真实项目会话里写作品询问，来源 rules-invalid、remember: false，allow-session 得 invalid-answer、什么也不记；拒绝以 user-denied 结算", async () => {
        let agent: AgentService | null = null;
        const take: PluginDefinition = {id: "test.permissions-project", entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup"],
            dependencies: [{key: agentKey}],
            activate: (context) => {
                agent = context.services.require(agentKey);
                return {};
            },
        })]};
        const silent = {error: () => undefined};
        const h = await projectHarness(join(root, "project-rules"), {
            plugins: [
                createDiagnosticsPlugin({location: "server", store: createDiagnosticsStore({identity: {location: "server", instanceId: "hub"}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
                definitionAt("server", settingsDescriptor, settingsBackendPlugin),
                definitionAt("server", filesDescriptor, filesBackendPlugin),
                definitionAt("server", networkDescriptor, networkBackendPlugin),
                definitionAt("server", modelsDescriptor, modelsBackendPlugin),
                definitionAt("server", agentDescriptor, agentBackendPlugin),
                take,
            ],
            // 模型服务不取在线目录：测试不出本机。
            capabilities: [{id: "host.startup-env", key: startupEnvKey, create: () => ({env: {NBOOK_MODELS_CATALOG_URL: ""}})}],
            prepare: async ({stateRoot}) => {
                await mkdir(stateRoot, {recursive: true});
                await writeFile(join(stateRoot, "settings.json"), JSON.stringify(localModelSettings(endpoint.baseUrl)));
            },
        });
        try {
            await mkdir(join(h.project.path, ".nbook"), {recursive: true});
            await writeFile(join(h.project.path, ".nbook", "permissions.json"), "这不是 JSON");
            const created = await agent!.create({profile: MAIN_PROFILE, project: h.project.id}, {asUser: true});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            // 放行写入下本来不问：问是因为规则文件读不了。
            await session.changeSettings({commandId: cid(), patch: {core: {approvalMode: "allow-writes"}}});
            const asked = await untilAsked(session, "write", {path: "project://a.md", content: "x"});
            expect(asked.cause).toEqual({kind: "rules-invalid"});
            expect(asked.remember).toBe(false);
            expect(await session.resolve({commandId: cid(), id: asked.id, decision: "allow-session"})).toMatchObject({ok: false, code: "invalid-answer"});
            await asked.answer("deny");
            expect((await results(session)).at(-1)).toMatchObject({status: "denied", code: "user-denied"});
            expect((await session.path()).some((event) => event.type === "approvalRemembered")).toBe(false);
            expect(await lstat(join(h.project.path, "a.md")).then(() => "在", () => "不在")).toBe("不在");
        } finally {
            await h.parent.stop();
        }
    }, 60_000);
});

describe("来源（输出 27，验收 14）", () => {
    test("用户层放行规则、读、审批模式各写进 toolStarted.approval；询问规则的来源进请求；yolo 放过询问规则时写明放过了谁", async () => {
        const rules = [shell("touch *", "allow"), shell("mkdir *", "ask")];
        const session = await open(rules, "allow-writes");
        expect((await callTool(session, "shell", {command: "touch a"})).status).toBe("ok");
        expect((await callTool(session, "shell", {command: "ls"})).status).toBe("ok");
        expect((await callTool(session, "write", {path: "profile://a.md", content: "x"})).status).toBe("ok");
        expect(await approvals(session)).toEqual([
            {by: "rule", cause: {kind: "rule", layer: "user"}},
            {by: "mode:read", cause: {kind: "read"}},
            {by: "mode:allow-writes", cause: {kind: "approval-mode", mode: "allow-writes"}},
        ]);
        const asked = await untilAsked(session, "shell", {command: "mkdir b"});
        expect(asked.cause).toEqual({kind: "rule", layer: "user"});
        await asked.answer("deny");

        const yolo = await open(rules, "yolo");
        expect((await callTool(yolo, "shell", {command: "mkdir b"})).status).toBe("ok");
        expect((await callTool(yolo, "shell", {command: "rm -f c"})).status).toBe("ok");
        expect(await approvals(yolo)).toEqual([
            {by: "mode:yolo", cause: {kind: "approval-mode", mode: "yolo", overrode: {kind: "rule", layer: "user"}}},
            {by: "mode:yolo", cause: {kind: "approval-mode", mode: "yolo"}},
        ]);
    });
});

describe("没激活的第三方写入工具（输出 9，验收 17）", () => {
    const PROFILE = "test.perm-profile.p";
    const TOOL = "test.perm-lazy.save";

    /** 写入工具的提供方只在调用它时激活（`onAgentTool`）；它交出的判定对象是写 `args.path`。数激活与建实现的次数。 */
    function lazyPlugins(counts: {activated: number; created: number}): PluginDefinition[] {
        const tool = agentTool(TOOL, {description: "存一份", parameters: {type: "object", properties: {path: {type: "string"}}, required: ["path"]}, version: "1", effect: "write", providerName: "save"});
        const implementation: AgentToolImplementation = {
            subjects: (args) => [{kind: "path", access: "write", address: args.path as string}],
            create: () => {
                counts.created += 1;
                return {execute: async () => "存了"};
            },
        };
        const profile = agentProfile(PROFILE, {name: PROFILE, description: "测试用", tools: {required: [TOOL], optional: []}});
        return [
            {id: "test.perm-lazy", entries: [defineEntry({id: "server", location: "server", activationEvents: [tool.activationEvent], contributions: [tool.contribution], activate: () => {
                counts.activated += 1;
                return {contributions: {"agent.tools": {[TOOL]: implementation}}};
            }})]},
            {id: "test.perm-profile", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup", profile.activationEvent], contributions: [profile.contribution], activate: () => ({contributions: {
                "agent.profiles": {[PROFILE]: defineProfile({id: PROFILE, version: "1", name: PROFILE, description: "测试用", system: "测试。", tools: {required: [TOOL]}})},
            }})})]},
        ];
    }

    test("allow-writes 下第一次写 user:// 就询问（confirm-writes），询问前提供方已激活；拒绝之后工具实现没有建", async () => {
        const counts = {activated: 0, created: 0};
        const session = await open([], "allow-writes", {}, {plugins: lazyPlugins(counts), profile: PROFILE});
        expect(counts.activated).toBe(0);
        const asked = await untilAsked(session, "save", {path: "user://a.md"});
        expect(asked.cause).toEqual({kind: "confirm-writes"});
        expect(counts.activated).toBe(1);
        await asked.answer("deny");
        expect(counts.created).toBe(0);
    });

    test("yolo 下放行，来源写明放过的是 confirm-writes", async () => {
        const counts = {activated: 0, created: 0};
        const session = await open([], "yolo", {}, {plugins: lazyPlugins(counts), profile: PROFILE});
        expect((await callTool(session, "save", {path: "user://a.md"})).status).toBe("ok");
        expect(await approvals(session)).toEqual([{by: "mode:yolo", cause: {kind: "approval-mode", mode: "yolo", overrode: {kind: "confirm-writes"}}}]);
        expect(counts.created).toBe(1);
    });
});
