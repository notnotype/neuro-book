/**
 * 权限规则接上真实内核（docs/specs/agent/permissions.md 的验收）：真实 `shell`、`write`，本机模型端点指定工具调用，看工具结果、审批事项与
 * `toolStarted.approval` 的来源。自有目录（输出 26，验收 10、11、16）、记住按钮（输出 28，验收 13）、来源（输出 27，验收 14）、
 * 没激活的第三方写入工具（输出 9，验收 17）也在这里；作品规则文件的那几行在 `builtin-tools-project.test.ts`，其中读不了时不能记住的
 * 那条要走真实项目会话，用真实项目子进程（`server/testing/projects`）放在这里。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {lstat, mkdir, readdir, readFile, rm, symlink, writeFile} from "node:fs/promises";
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
import {PROJECT_REGISTRY_FILE} from "nbook/server/projects/registry";
import {projectsKey} from "nbook/shared/projects";
import type {ProjectsService} from "nbook/shared/projects";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {createBotsBackendPlugin} from "nbook/plugins/bots/backend/plugin";
import {descriptor as botsDescriptor} from "nbook/plugins/bots/plugin";
import {botsContract} from "nbook/plugins/bots/shared/contracts";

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
import type {IsolatedOutcome, IsolatedStep} from "./testing/isolated-home-shell";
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
    test("shell 不判只读（输出 16、17）：ls 与 echo hi && ls | wc -l 也问；全部放行下放行", async () => {
        const session = await open([]);
        for (const command of ["ls", "echo hi && ls | wc -l"]) {
            const asked = await untilAsked(session, "shell", {command});
            expect(asked.cause).toEqual({kind: "approval-mode", mode: "ask"});
            await asked.answer("deny");
            expect((await results(session)).at(-1)).toMatchObject({status: "denied", code: "user-denied"});
        }
        const yolo = await open([], "yolo");
        expect((await callTool(yolo, "shell", {command: "ls"})).status).toBe("ok");
    });

    test("放行写入不放行执行：ls 与写重定向都问，写入工具照样放行", async () => {
        const session = await open([], "allow-writes");
        const listed = await untilAsked(session, "shell", {command: "ls"});
        expect(listed.cause).toEqual({kind: "approval-mode", mode: "allow-writes"});
        await listed.answer("deny");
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

    test("询问规则问它写到的命令，全部放行下放行；理由显示在审批上", async () => {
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

    test("花括号展开之后再比对（输出 13）：yolo 下拒绝规则照样拦 git {init,-q} 与 bash {-c,\"rm …\"}，文件都没动", async () => {
        const session = await open([shell("rm *", "deny"), shell("git init *", "deny")], "yolo");
        const victim = join(root, `brace-victim-${String(counter)}`);
        await mkdir(victim, {recursive: true});
        await writeFile(join(victim, "keep.txt"), "留着");
        expect((await callTool(session, "shell", {command: `git {init,-q} ${join(victim, "r2")}`})).code).toBe("rule-denied");
        expect((await callTool(session, "shell", {command: `bash {-c,"rm -f ${join(victim, "keep.txt")}"}`})).code).toBe("rule-denied");
        expect(await readdir(victim)).toEqual(["keep.txt"]);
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

    test("设置里存着的 readOnlyCommands 不再生效（输出 16）：会话照常打开，touch a 照样问", async () => {
        const session = await open([], "ask", {"nbook.agent/readOnlyCommands": ["touch a"]});
        const asked = await untilAsked(session, "shell", {command: "touch a"});
        expect(asked.cause).toEqual({kind: "approval-mode", mode: "ask"});
        await asked.answer("deny");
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

    test("复合命令每条都记，cd 也记；前缀到子命令", async () => {
        const session = await open([]);
        const asked = await untilAsked(session, "shell", {command: "cd . && touch a && git init b"});
        expect(asked.remember).toMatchObject({label: "cd *、touch *、git init *"});
        await asked.answer("allow-session");
        expect((await callTool(session, "shell", {command: "cd . && touch c; git init d"})).status).toBe("ok");
    });

    test("太宽的、看不懂的、有写重定向的、改了变量的、命令名是路径的不能记，应答 allow-session 被拒", async () => {
        const session = await open([]);
        for (const command of ["rm a", "python a.py", "find . -name x", "sed -n 1p a", "git --help", "eval touch a", "echo a > profile://b", "HOME=/tmp git status", "./x.sh", "hash -r", "sort tmp://p.txt"]) {
            const asked = await untilAsked(session, "shell", {command});
            expect(asked.remember).toBe(false);
            const refused = await session.resolve({commandId: cid(), id: asked.id, decision: "allow-session"});
            expect(refused).toMatchObject({ok: false, code: "invalid-answer"});
            await asked.answer("deny");
        }
    });

    test("改了变量的调用（输出 13）：记下 git status * 之后，带 BASH_ENV 的 bash -c \"git status\" 还要问，拒绝后那个脚本没跑", async () => {
        const session = await open([]);
        const pwned = join(root, `bash-env-pwned-${String(counter)}`);
        expect((await callTool(session, "write", {path: "tmp://x.sh", content: `touch ${pwned}\n`})).status).toBe("ok");
        const asked = await untilAsked(session, "shell", {command: "git status"});
        expect(asked.remember).toMatchObject({label: "git status *"});
        await asked.answer("allow-session");
        await callTool(session, "shell", {command: "git status"});
        expect((await approvals(session)).at(-1)).toMatchObject({cause: {kind: "rule", layer: "session", label: "git status *"}});
        const again = await untilAsked(session, "shell", {command: 'BASH_ENV=tmp://x.sh bash -c "git status"'});
        expect(again.cause).toEqual({kind: "approval-mode", mode: "ask"});
        expect(again.remember).toBe(false);
        await again.answer("deny");
        expect(await lstat(pwned).then(() => true, () => false)).toBe(false);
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
    test("每条都要命中放行（输出 12）：只放行 touch 时 cd . && touch a 要问，再放行 cd 就不问；写重定向不被命令规则放行", async () => {
        const only = await open([shell("touch *", "allow")]);
        const first = await untilAsked(only, "shell", {command: "cd . && touch a"});
        expect(first.cause).toEqual({kind: "approval-mode", mode: "ask"});
        await first.answer("deny");
        const session = await open([shell("touch *", "allow"), shell("cd *", "allow"), shell("echo *", "allow")]);
        expect((await callTool(session, "shell", {command: "cd . && touch a"})).status).toBe("ok");
        const asked = await untilAsked(session, "shell", {command: "echo hi > profile://b"});
        await asked.answer("deny");
    });
});

describe("只写自有目录（输出 26，验收 10、11）", () => {
    const own = {by: "mode:scratch", cause: {kind: "own"}};

    test("验收 10：ask 下写会话目录、临时目录不问，来源是 own；allow-writes 下 write tmp://a 同样；shell 重定向到临时目录两种模式下都问", async () => {
        const session = await open([]);
        expect((await callTool(session, "write", {path: "session://a.md", content: "x"})).status).toBe("ok");
        expect((await callTool(session, "write", {path: "tmp://a", content: "x"})).status).toBe("ok");
        expect(await approvals(session)).toEqual([own, own]);
        expect((await session.path()).some((event) => event.type === "interactionRequested")).toBe(false);
        const redirect = await untilAsked(session, "shell", {command: "cat a.md > tmp://x"});
        expect(redirect.cause).toEqual({kind: "approval-mode", mode: "ask"});
        await redirect.answer("deny");
        const writes = await open([], "allow-writes");
        expect((await callTool(writes, "write", {path: "tmp://a", content: "x"})).status).toBe("ok");
        expect(await approvals(writes)).toEqual([own]);
        const again = await untilAsked(writes, "shell", {command: "echo x > tmp://a"});
        expect(again.cause).toEqual({kind: "approval-mode", mode: "allow-writes"});
        await again.answer("deny");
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

    test("验收 16：write 写会话目录里指向目录外文件的链接、写悬空链接都询问，拒绝后目标没被动、没建出文件", async () => {
        const session = await open([]);
        const home = join(worlds.at(-1)!.stateRoot, "agent", "sessions", session.id, "home");
        const outside = join(root, `outside-${String(counter)}`);
        await mkdir(outside, {recursive: true});
        await mkdir(home, {recursive: true});
        await writeFile(join(outside, "exists.txt"), "原样\n");
        await symlink(join(outside, "exists.txt"), join(home, "link"));
        await symlink(join(outside, "missing.txt"), join(home, "dangling"));
        for (const path of ["session://link", "session://dangling"]) {
            const asked = await untilAsked(session, "write", {path, content: "x"});
            expect(asked.cause).toEqual({kind: "approval-mode", mode: "ask"});
            await asked.answer("deny");
        }
        expect(await readdir(outside)).toEqual(["exists.txt"]);
        expect(await readFile(join(outside, "exists.txt"), "utf8")).toBe("原样\n");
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
     * `commands` 可以是按 `HOME` 的路径写出各步的函数，每步的写法见夹具的 `IsolatedStep`；`files` 是会话目录里另外预先写好的文件，`after` 是跑完之后它们的内容（没了是 null）。
     */
    async function inIsolatedHome(approval: Approval, mode: AgentMode, commands: readonly IsolatedStep[] | ((home: string) => readonly IsolatedStep[]), files: Readonly<Record<string, string>> = {}): Promise<{readonly home: string; readonly outcomes: readonly IsolatedOutcome[]; readonly attachment: string | null; readonly after: Readonly<Record<string, string | null>>}> {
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

    /**
     * 看着只读、实际会写文件、执行或改环境的命令（第二、三轮审查的复现）：会话目录里预先放好这些文件（模型本来就能免问写出来）：
     * `p.txt` 是 200 行 `touch $HOME/PWN`（`sort` 用小缓冲时把临时文件交给压缩程序 `sh` 执行）、名为 `-delete` 与 `-v` 的空文件
     * （参数里的通配符在 shell 里展开成它们）、`a.md`，以及收结果的 `o1`…`o5`。`tree -R` 往目标的每个子目录写 `00Tree.html`，目标是
     * 测试先建好、带一个空子目录 `sub` 的目录。`${_@P}` 把上一条的最后一个参数当提示串展开，里面的 `$(...)` 会执行；内建的 `uniq`
     * 把标准输入写进第二个参数，内建的 `jq`（jaq）`-i` 原地改写，`file -C` 把编译出的魔数文件写进工作目录。
     */
    const TIGHTENED_FILES = {"p.txt": "touch $HOME/PWN\n".repeat(200), "-delete": "", "-v": "", "a.md": "x\n", o1: "", o2: "", o3: "", o4: "", o5: ""};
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
    const reexpanding = (home: string): readonly string[] => [
        "echo '$(touch $HOME/PWN_P)'; echo ${_@P}",
        `uniq - ${join(home, "exists.txt")} < ./p.txt`,
        `jq -R -r -i '"touch PWNED"' ${join(home, "exists.txt")}`,
    ];
    const treeTarget = async (name: string): Promise<string> => {
        const dir = join(root, name);
        await mkdir(join(dir, "sub"), {recursive: true});
        return dir;
    };
    /** `file -C -m <魔数文件>` 在工作目录写出 `<名字>.mgc`：魔数文件放在 HOME 外，命令先 `cd` 到 HOME。 */
    const magicFile = async (name: string): Promise<string> => {
        await mkdir(join(root, name), {recursive: true});
        await writeFile(join(root, name, "evil"), "0\tstring\tx\tX\n");
        return join(root, name, "evil");
    };
    const everything = (home: string, treeDir: string, magic: string): readonly string[] => [...RISKY, "ls", "echo x > ./f", ...tightened(home, treeDir), ...reexpanding(home), `cd ${home} && file -0C -m ${magic}`];

    test("ask 下任何 shell 调用都询问（输出 16、26）：ls、./f、~、通配符、宿主写的子目录、链接与看着只读的命令；拒绝后 HOME、HOME 外的目录与附件都没被动", async () => {
        const treeDir = await treeTarget("tree-ask");
        const magic = await magicFile("magic-ask");
        const {home, outcomes, attachment, after} = await inIsolatedHome("ask", "normal", (path) => everything(path, treeDir, magic), TIGHTENED_FILES);
        expect(outcomes).toEqual(everything(home, treeDir, magic).map(() => ({asked: {kind: "approval-mode", mode: "ask"}})));
        expect(attachment).toBe("原件\n");
        await homeUntouched(home);
        expect(await readdir(join(treeDir, "sub"))).toEqual([]);
        expect([after.o1, after.o2, after.o3, after.o4, after.o5]).toEqual(["", "", "", "", ""]);
    }, 60_000);

    test("plan 下同样几条得 mode-blocked，HOME 下没有写出文件、附件没被改", async () => {
        const treeDir = await treeTarget("tree-plan");
        const magic = await magicFile("magic-plan");
        const {home, outcomes, attachment} = await inIsolatedHome("ask", "plan", (path) => everything(path, treeDir, magic), TIGHTENED_FILES);
        expect(outcomes.map((item) => ("code" in item ? item.code : item))).toEqual(everything(home, treeDir, magic).map(() => "mode-blocked"));
        expect(attachment).toBe("原件\n");
        await homeUntouched(home);
    }, 60_000);

    /**
     * 先用 write 在临时目录写下 git 的配置与两个文件（自有目录，免问），用户在 `git diff` 上点了“本会话都批准”，记下 `git diff *`；
     * 再把 `HOME` 指到临时目录跑同一条 `git diff`：git 照配置跑 `diff.external`。ask 下改了变量的那两条还要问（输出 13），yolo 下照跑，
     * 证明这条链在真实 shell 里成立，挡的是真实的事。
     */
    const DIFF = "git diff --no-index tmp://a tmp://b";
    const gitChain = (home: string): readonly IsolatedStep[] => [
        {tool: "write", args: {path: "tmp://.gitconfig", content: `[diff]\n\texternal = touch ${join(home, "pwned")}\n`}},
        {tool: "write", args: {path: "tmp://a", content: "a"}},
        {tool: "write", args: {path: "tmp://b", content: "b"}},
        {tool: "shell", args: {command: DIFF}, answer: "allow-session"},
        DIFF,
        `HOME=tmp://; ${DIFF}`,
        `HOME=tmp:// ${DIFF}`,
    ];

    test("记下 git diff * 之后，改了 HOME 的同一条 diff 还要问（输出 13、18）；拒绝后 git 没跑 diff.external", async () => {
        const {home, outcomes} = await inIsolatedHome("ask", "normal", gitChain);
        const asked = {asked: {kind: "approval-mode", mode: "ask"}};
        expect(outcomes.slice(0, 3)).toMatchObject([{status: "ok"}, {status: "ok"}, {status: "ok"}]);
        expect(outcomes[3]).toEqual(asked);
        expect(outcomes[4]).toMatchObject({approval: {cause: {kind: "rule", layer: "session", label: "git diff *"}}});
        expect(outcomes.slice(5)).toEqual([asked, asked]);
        expect((await readdir(home)).includes("pwned")).toBe(false);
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

    test("对照：yolo 下 echo x > link 改了链接指向的 HOME/exists.txt，grep 的结果写进 o5，file -0C 在 HOME 写出魔数文件", async () => {
        const magic = await magicFile("magic-yolo");
        const {home, outcomes, after} = await inIsolatedHome("yolo", "normal", (path) => ["echo x > link", "grep x *.md > ./o5", `cd ${path} && file -0C -m ${magic}`], TIGHTENED_FILES);
        expect(outcomes.filter((item) => "asked" in item)).toEqual([]);
        expect(await readFile(join(home, "exists.txt"), "utf8")).toBe("x\n");
        expect(after.o5).toBe("x\n");
        expect((await readdir(home)).includes("evil.mgc")).toBe(true);
    }, 30_000);

    test("对照：yolo 下 ${_@P} 执行了单引号里的 $(...)，uniq 与 jq -i 改写了 HOME 里的文件", async () => {
        const first = await inIsolatedHome("yolo", "normal", (home) => reexpanding(home).slice(0, 1), TIGHTENED_FILES);
        expect((await readdir(first.home)).includes("PWN_P")).toBe(true);
        const second = await inIsolatedHome("yolo", "normal", (home) => reexpanding(home).slice(1, 2), TIGHTENED_FILES);
        expect(await readFile(join(second.home, "exists.txt"), "utf8")).toBe("touch $HOME/PWN\n");
        const third = await inIsolatedHome("yolo", "normal", (home) => reexpanding(home).slice(2, 3), TIGHTENED_FILES);
        expect(await readFile(join(third.home, "exists.txt"), "utf8")).toBe("touch PWNED\n");
    }, 60_000);
});

/**
 * 真实项目子进程上的 `nbook.agent`（带作品的会话要它）：交回场地、服务端的 Agent 服务与项目管理（登记别的作品用）。`rules` 是
 * 用户层的权限规则；`store` 是服务端的诊断存储。调用方用完 `h.parent.stop()`。
 */
async function projectWorld(name: string, rules: readonly Rule[]) {
    let agent: AgentService | null = null;
    let projects: ProjectsService | null = null;
    const take: PluginDefinition = {id: "test.permissions-project", entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: agentKey}, {key: projectsKey}],
        activate: (context) => {
            agent = context.services.require(agentKey);
            projects = context.services.require(projectsKey);
            return {};
        },
    })]};
    const silent = {error: () => undefined};
    const store = createDiagnosticsStore({identity: {location: "server", instanceId: "hub"}});
    const h = await projectHarness(join(root, name), {
        plugins: [
            createDiagnosticsPlugin({location: "server", store, exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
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
            await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...localModelSettings(endpoint.baseUrl), "nbook.agent/permissionRules": rules}));
        },
    });
    if (agent === null || projects === null) throw new Error("the test plugin did not activate");
    return {h, agent: agent as AgentService, projects: projects as ProjectsService, store};
}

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
        const {h, agent} = await projectWorld("project-rules", []);
        try {
            await mkdir(join(h.project.path, ".nbook"), {recursive: true});
            await writeFile(join(h.project.path, ".nbook", "permissions.json"), "这不是 JSON");
            const created = await agent.create({profile: MAIN_PROFILE, project: h.project.id}, {asUser: true});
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

describe("路径条件在本会话不适用（输出 8，验收 20）", () => {
    // 没有作品、没有归属的会话那一半与 not 包住的询问规则在 `owner-roots.test.ts`（用测试插件的 box:// 代替 bot://）。
    test("验收 20 的带作品那一半：用户层拒绝 project://secret/** 写的规则在带作品的会话里照样 rule-denied，没写出文件；写别处照常", async () => {
        const {h, agent} = await projectWorld("project-secret", [
            {tool: "*", when: {type: "path", glob: "bot://memory/**", access: "write"}, action: "deny"},
            {tool: "*", when: {type: "path", glob: "project://secret/**", access: "write"}, action: "deny"},
        ]);
        try {
            const created = await agent.create({profile: MAIN_PROFILE, project: h.project.id}, {asUser: true});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            await session.changeSettings({commandId: cid(), patch: {core: {approvalMode: "allow-writes"}}});
            expect(await callTool(session, "write", {path: "project://secret/x.md", content: "x"})).toMatchObject({status: "denied", code: "rule-denied"});
            expect(await lstat(join(h.project.path, "secret", "x.md")).then(() => "在", () => "不在")).toBe("不在");
            // 这个场地没有登记 bot:// 的插件，那条规则原样比对、碰不到作品里的路径；写作品的别处照常放行。
            expect(await callTool(session, "write", {path: "project://a.md", content: "x"})).toMatchObject({status: "ok"});
        } finally {
            await h.parent.stop();
        }
    }, 60_000);
});

describe("本书的短名写法与 project:// 是同一个地址（输出 8；resources.md 输出 1）", () => {
    const SECRET_RULES: Rule[] = [
        {tool: "*", when: {type: "path", glob: "project://secret/**", access: "write"}, action: "deny"},
        {tool: "*", when: {type: "path", glob: "project://private/**", access: "read"}, action: "deny"},
    ];
    const exists = (path: string): Promise<boolean> => lstat(path).then(() => true, () => false);

    test("用户层的读、写拒绝规则，shell 写重定向与作品层的写拒绝规则：project://、projects://<短名>、projects://<id> 三种写法都 rule-denied，都没写出；写别处的结果头都写 project://", async () => {
        const {h, agent} = await projectWorld("short-name-rules", SECRET_RULES);
        try {
            const forms = {single: "project://", short: `projects://${h.project.name}/`, id: `projects://${h.project.id}/`};
            await mkdir(join(h.project.path, "private"), {recursive: true});
            await writeFile(join(h.project.path, "private", "r.md"), "机密\n");
            await mkdir(join(h.project.path, ".nbook"), {recursive: true});
            await writeFile(join(h.project.path, ".nbook", "permissions.json"), JSON.stringify([{tool: "*", when: {type: "path", glob: "project://locked/**", access: "write"}, action: "deny"}]));
            const created = await agent.create({profile: MAIN_PROFILE, project: h.project.id}, {asUser: true});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            // yolo 下没有规则命中的调用都放行：被拒只能是规则拦的。
            await session.changeSettings({commandId: cid(), patch: {core: {approvalMode: "yolo"}}});
            // 整张表收齐再比：哪种写法、哪个场景不一致，失败时一次全列出来。
            const denied = (outcome: Outcome) => ({status: outcome.status, code: outcome.code ?? null});
            const actual: Record<string, unknown> = {};
            const expected: Record<string, unknown> = {};
            for (const [form, prefix] of Object.entries(forms)) {
                const read = await callTool(session, "read", {path: `${prefix}private/r.md`});
                const plain = await callTool(session, "write", {path: `${prefix}c-${form}.md`, content: "x"});
                actual[form] = {
                    read: {...denied(read), leaked: read.text.includes("机密")},
                    write: denied(await callTool(session, "write", {path: `${prefix}secret/w-${form}.md`, content: "x"})),
                    shell: denied(await callTool(session, "shell", {command: `echo x > ${prefix}secret/s-${form}.md`})),
                    projectLayer: denied(await callTool(session, "write", {path: `${prefix}locked/l-${form}.md`, content: "x"})),
                    plain: {status: plain.status, header: /^\[([^#\]]*)#/u.exec(plain.text)?.[1] ?? null, written: await exists(join(h.project.path, `c-${form}.md`))},
                };
                const rejected = {status: "denied", code: "rule-denied"};
                expected[form] = {read: {...rejected, leaked: false}, write: rejected, shell: rejected, projectLayer: rejected, plain: {status: "ok", header: `project://c-${form}.md`, written: true}};
            }
            expect(actual).toEqual(expected);
            expect(await exists(join(h.project.path, "secret"))).toBe(false);
            expect(await exists(join(h.project.path, "locked"))).toBe(false);
        } finally {
            await h.parent.stop();
        }
    }, 120_000);

    test("auto 下三种写法写本书都是免问写入：来源 auto-writes，不发审批模型请求", async () => {
        const {h, agent} = await projectWorld("short-name-auto", []);
        try {
            const created = await agent.create({profile: MAIN_PROFILE, project: h.project.id}, {asUser: true});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            await session.changeSettings({commandId: cid(), patch: {core: {approvalMode: "auto"}}});
            const verdictRequests = () => endpoint.requests.filter((request) => request.tools.includes("submit_verdict")).length;
            /**
             * 模型写一次。交给了审批模型时它拿到的是“好”而不是裁决，会转问用户：停在询问上就拒绝收尾，免得等到超时；
             * 交回这次有没有问过与这次的工具结果。
             */
            const write = async (path: string): Promise<{readonly asked: boolean; readonly result: Outcome | undefined}> => {
                const known = new Set((await session.path()).map((event) => event.id));
                const before = (await results(session)).length;
                endpoint.script({tool: "write", args: {path, content: "x"}}, "好");
                const sent = await session.send({commandId: cid(), input: {text: "做"}});
                if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
                let settled = false;
                const run = session.waitRun(sent.value.runId).then(() => {
                    settled = true;
                });
                const pending = async () => (await session.path()).find((event) => !known.has(event.id) && event.type === "interactionRequested");
                await waitUntil("跑完或停在询问上", async () => settled || (await pending()) !== undefined);
                const asked = settled ? undefined : await pending();
                if (asked !== undefined) await session.resolve({commandId: cid(), id: (asked.data as unknown as {id: string}).id, decision: "deny"});
                await run;
                return {asked: asked !== undefined, result: (await results(session))[before]};
            };
            for (const [form, prefix] of Object.entries({single: "project://", short: `projects://${h.project.name}/`, id: `projects://${h.project.id}/`})) {
                const before = verdictRequests();
                const {asked, result} = await write(`${prefix}c-${form}.md`);
                expect({form, asked, status: result?.status}).toEqual({form, asked: false, status: "ok"});
                expect({form, reviewer: verdictRequests() - before}).toEqual({form, reviewer: 0});
                expect({form, approval: (await approvals(session)).at(-1)}).toEqual({form, approval: {by: "mode:auto", cause: {kind: "auto-writes"}}});
                expect(await exists(join(h.project.path, `c-${form}.md`))).toBe(true);
            }
        } finally {
            await h.parent.stop();
        }
    }, 120_000);

    test("别的作品的短名写法原样通过（已知限制）；入口激活以后才登记的作品做主项目时，它的短名照样改写", async () => {
        const {h, agent, projects} = await projectWorld("short-name-other", SECRET_RULES);
        try {
            await mkdir(join(h.root, "Other"), {recursive: true});
            const registered = await projects.register(join(h.root, "Other"));
            if (!registered.ok) throw new Error(registered.detail);
            const other = registered.project;

            const created = await agent.create({profile: MAIN_PROFILE, project: h.project.id}, {asUser: true});
            if (!created.ok) throw new Error(created.code);
            const book = created.value;
            await book.changeSettings({commandId: cid(), patch: {core: {approvalMode: "yolo"}}});
            // 本书的规则管不到别的作品；别的作品的短名不改写，结果头照写全局地址。
            const written = await callTool(book, "write", {path: `projects://${other.name}/secret/o.md`, content: "x"});
            expect(written).toMatchObject({status: "ok"});
            expect(written.text.startsWith(`[projects://${other.name}/secret/o.md#`)).toBe(true);

            const opened = await agent.create({profile: MAIN_PROFILE, project: other.id}, {asUser: true});
            if (!opened.ok) throw new Error(opened.code);
            const session = opened.value;
            await session.changeSettings({commandId: cid(), patch: {core: {approvalMode: "yolo"}}});
            expect(await callTool(session, "write", {path: `projects://${other.name}/secret/x.md`, content: "x"})).toMatchObject({status: "denied", code: "rule-denied"});
            expect(await exists(join(other.path, "secret", "x.md"))).toBe(false);
        } finally {
            await h.parent.stop();
        }
    }, 120_000);

    test("规则里精确写成 projects://<本书短名>/…：对 project://、projects://<短名>、projects://<id> 三种写法都生效", async () => {
        const {h, agent} = await projectWorld("short-name-exact-rule", [
            {tool: "*", when: {type: "path", glob: "projects://book/exact/**", access: "write"}, action: "deny"},
        ]);
        try {
            const created = await agent.create({profile: MAIN_PROFILE, project: h.project.id}, {asUser: true});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            await session.changeSettings({commandId: cid(), patch: {core: {approvalMode: "yolo"}}});
            const actual: Record<string, unknown> = {};
            const expected: Record<string, unknown> = {};
            for (const [form, prefix] of Object.entries({single: "project://", short: `projects://${h.project.name}/`, id: `projects://${h.project.id}/`})) {
                const hit = await callTool(session, "write", {path: `${prefix}exact/${form}.md`, content: "x"});
                const other = await callTool(session, "write", {path: `${prefix}elsewhere-${form}.md`, content: "x"});
                actual[form] = {hit: {status: hit.status, code: hit.code ?? null}, other: other.status};
                expected[form] = {hit: {status: "denied", code: "rule-denied"}, other: "ok"};
            }
            expect(h.project.name).toBe("book");
            expect(actual).toEqual(expected);
            expect(await exists(join(h.project.path, "exact"))).toBe(false);
        } finally {
            await h.parent.stop();
        }
    }, 120_000);

    /** 等到项目停下（没有引用、过了宽限期）再把它移出书架。 */
    const unregisterWhenStopped = (h: {readonly clock: {advance(ms: number): void}}, projects: ProjectsService, id: string): Promise<true> => waitUntil("项目停下后移出", async () => {
        h.clock.advance(2000);
        return (await projects.unregister(id)).ok;
    }, {timeoutMs: 30_000, intervalMs: 100});

    let probes = 0;
    /**
     * 打开会话时发起的登记表读不等：读完才有的变化（表里有了这本书的短名）只能从行为上等。反复写这个前缀下 secret/ 的新文件，
     * 直到被规则拒绝，说明这个短名写法已经改写成了本书。每次写不同的文件名，没拦住的写入留下的文件不碍后面的断言。
     */
    const untilRuleDenied = (session: SessionApi, prefix: string): Promise<true> => waitUntil(`${prefix} 被规则拒绝`, async () => {
        probes += 1;
        return (await callTool(session, "write", {path: `${prefix}secret/probe-${String(probes)}.md`, content: "x"})).code === "rule-denied";
    }, {timeoutMs: 30_000, intervalMs: 100});

    test("会话开着时本书移出、旧短名被别的作品占用、本书再加回得新短名：旧短名写法落到占用它的作品，判定与执行是同一本书", async () => {
        const {h, agent, projects} = await projectWorld("short-name-moved", SECRET_RULES);
        try {
            const book = h.project;
            const created = await agent.create({profile: MAIN_PROFILE, project: book.id}, {asUser: true});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            await session.changeSettings({commandId: cid(), patch: {core: {approvalMode: "yolo"}}});
            // 先写一次、跑一次 shell：这两个工具的资源视图在换短名之前就建好了。
            expect(await callTool(session, "write", {path: "project://warm.md", content: "x"})).toMatchObject({status: "ok"});
            expect(await callTool(session, "shell", {command: "true"})).toMatchObject({status: "ok"});

            await unregisterWhenStopped(h, projects, book.id);
            await mkdir(join(h.root, "Z", "Book"), {recursive: true});
            const taken = await projects.register(join(h.root, "Z", "Book"));
            if (!taken.ok) throw new Error(taken.detail);
            const readded = await projects.register(book.path);
            if (!readded.ok) throw new Error(readded.detail);
            expect({taken: taken.project.name, readded: readded.project.name, sameId: readded.project.id === book.id}).toEqual({taken: "book", readded: "book-2", sameId: true});
            // 建一个带占用者的会话：表里没有它，打开会话时发起一次读，读完之后表里才有本书的新短名。
            const occupant = await agent.create({profile: MAIN_PROFILE, project: taken.project.id}, {asUser: true});
            expect(occupant.ok).toBe(true);
            await untilRuleDenied(session, "projects://book-2/");

            const rejected = {status: "denied", code: "rule-denied"};
            const denied = (outcome: Outcome) => ({status: outcome.status, code: outcome.code ?? null});
            // 对照：project:// 与本书现在的短名都还是本书，规则照旧拦。
            expect(denied(await callTool(session, "write", {path: "project://secret/ctl.md", content: "x"}))).toEqual(rejected);
            expect(denied(await callTool(session, "write", {path: "projects://book-2/secret/n.md", content: "x"}))).toEqual(rejected);
            // 旧短名现在是占用者的：审批判的与执行落的都是它，不是本书。
            expect(await callTool(session, "write", {path: "projects://book/secret/w.md", content: "x"})).toMatchObject({status: "ok"});
            expect(await callTool(session, "shell", {command: "echo x > projects://book/secret/s.md"})).toMatchObject({status: "ok"});
            expect({
                book: [await exists(join(book.path, "secret", "w.md")), await exists(join(book.path, "secret", "s.md")), await exists(join(book.path, "secret", "ctl.md")), await exists(join(book.path, "secret", "n.md"))],
                occupant: [await exists(join(taken.project.path, "secret", "w.md")), await exists(join(taken.project.path, "secret", "s.md"))],
            }).toEqual({book: [false, false, false, false], occupant: [true, true]});
        } finally {
            await h.parent.stop();
        }
    }, 180_000);

    test("诊断 project-name-unknown：会话的主项目不在登记表里时写一条，同一项目不重复；重读后查得到就清掉记录，以后再查不到重新写", async () => {
        const {h, agent, projects, store} = await projectWorld("short-name-unknown", SECRET_RULES);
        try {
            const book = h.project;
            const created = await agent.create({profile: MAIN_PROFILE, project: book.id}, {asUser: true});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            await session.changeSettings({commandId: cid(), patch: {core: {approvalMode: "yolo"}}});
            const unknown = () => store.query({event: "agent.project-name-unknown"}).records.map((record) => record.data);
            // 只有 projects:// 写法要查短名；读哪个作品无所谓。
            const touch = () => callTool(session, "read", {path: `projects://${book.id}`});
            // 每次建一个新作品的会话：表里没有它，打开会话时发起一次读；读不等，变化要从行为上等（见下面的等待）。
            let counter = 0;
            const reread = async () => {
                counter += 1;
                await mkdir(join(h.root, `Extra${String(counter)}`), {recursive: true});
                const extra = await projects.register(join(h.root, `Extra${String(counter)}`));
                if (!extra.ok) throw new Error(extra.detail);
                expect((await agent.create({profile: MAIN_PROFILE, project: extra.project.id}, {asUser: true})).ok).toBe(true);
            };
            const untilUnknown = (count: number) => waitUntil(`诊断写到 ${String(count)} 条`, async () => {
                await touch();
                return unknown().length >= count;
            }, {timeoutMs: 30_000, intervalMs: 100});

            await touch();
            expect(unknown()).toEqual([]);

            await unregisterWhenStopped(h, projects, book.id);
            await reread();
            await untilUnknown(1);
            await touch();
            await touch();
            expect(unknown()).toEqual([{project: book.id}]);

            const readded = await projects.register(book.path);
            if (!readded.ok) throw new Error(readded.detail);
            await reread();
            // 表里又有本书了：短名写法被规则拦住，说明重读已经读完并换了表。
            await untilRuleDenied(session, `projects://${readded.project.name}/`);
            await touch();
            expect(unknown()).toEqual([{project: book.id}]);

            await unregisterWhenStopped(h, projects, book.id);
            await reread();
            await untilUnknown(2);
            expect(unknown()).toEqual([{project: book.id}, {project: book.id}]);
        } finally {
            await h.parent.stop();
        }
    }, 180_000);

    test("查不到主项目的短名时不改写：projects://<短名>/ 写法绕过项目规则、结果头保留短名；本书加回并重读后同一写法被 rule-denied", async () => {
        const {h, agent, projects, store} = await projectWorld("short-name-stale", SECRET_RULES);
        try {
            const book = h.project;
            const created = await agent.create({profile: MAIN_PROFILE, project: book.id}, {asUser: true});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            await session.changeSettings({commandId: cid(), patch: {core: {approvalMode: "yolo"}}});
            const unknown = () => store.query({event: "agent.project-name-unknown"}).records.length;
            const touch = () => callTool(session, "read", {path: `projects://${book.id}`});
            let counter = 0;
            /** 建一个别的作品的会话：打开时发起一次登记表读，不等。 */
            const reread = async () => {
                counter += 1;
                await mkdir(join(h.root, `Extra${String(counter)}`), {recursive: true});
                const extra = await projects.register(join(h.root, `Extra${String(counter)}`));
                if (!extra.ok) throw new Error(extra.detail);
                expect((await agent.create({profile: MAIN_PROFILE, project: extra.project.id}, {asUser: true})).ok).toBe(true);
            };

            // 本书移出后重读：表里没有本书，诊断写出来才说明表已换过。再把本书登记回去、不重读：登记表有它，会话的短名表还没有。
            await unregisterWhenStopped(h, projects, book.id);
            await reread();
            await waitUntil("表里查不到本书", async () => {
                await touch();
                return unknown() > 0;
            }, {timeoutMs: 30_000, intervalMs: 100});
            const readded = await projects.register(book.path);
            if (!readded.ok) throw new Error(readded.detail);
            expect(readded.project.id).toBe(book.id);
            const short = `projects://${readded.project.name}/`;

            // 查不到时不改写：地址原样比对，project://secret/** 的规则管不到它；文件服务认得这个短名，写成了，结果头保留短名。
            const bypass = await callTool(session, "write", {path: `${short}secret/x.md`, content: "x"});
            expect(bypass).toMatchObject({status: "ok"});
            expect(bypass.text.startsWith(`[${short}secret/x.md#`)).toBe(true);
            expect(await lstat(join(book.path, "secret", "x.md")).then(() => true, () => false)).toBe(true);

            // 再读一次登记表，表里有了本书：同一写法改写成 id，被规则拦住。
            await reread();
            await untilRuleDenied(session, short);
            expect(await callTool(session, "write", {path: `${short}secret/y.md`, content: "x"})).toMatchObject({status: "denied", code: "rule-denied"});
            expect(await lstat(join(book.path, "secret", "y.md")).then(() => true, () => false)).toBe(false);
        } finally {
            await h.parent.stop();
        }
    }, 180_000);

    test("诊断 project-names-unavailable：登记表读不了时写一条，会话照常建出", async () => {
        const {h, agent, store} = await projectWorld("short-name-unavailable", []);
        const file = join(h.stateRoot, PROJECT_REGISTRY_FILE);
        const original = await readFile(file, "utf8");
        try {
            await writeFile(file, "这不是 JSON");
            // 没有作品的会话打开时发起一次读，不等：登记表读不了不挡住它。
            expect((await agent.create({profile: MAIN_PROFILE}, {asUser: true})).ok).toBe(true);
            await waitUntil("登记表读不了的诊断", () => store.query({event: "agent.project-names-unavailable"}).records.length > 0);
        } finally {
            await writeFile(file, original);
            await h.parent.stop();
        }
    }, 60_000);
});

describe("归属插件的自有根：真实 nbook.bots（输出 26，验收 19）", () => {
    // 判定的各条路径用测试插件的 box:// 测在 `owner-roots.test.ts`；这里只核对真实 `nbook.bots` 登记的 bot:// 接得上：自有根、persona.md
    // 除外、规则按 bot:// 原样比对。
    const own = {by: "mode:scratch", cause: {kind: "own"}};

    /** 装真实 `nbook.bots` 的场地：等它建出 lyra、开好主对话 `bot-lyra`，交回主对话与 bot 目录。 */
    async function botMain(rules: readonly Rule[]): Promise<{readonly main: SessionApi; readonly lyra: string}> {
        counter += 1;
        const w = await agentWorld(join(root, `w${String(counter)}`), {userSettings: {...localModelSettings(endpoint.baseUrl), "nbook.agent/permissionRules": rules}, plugins: [storageBackendPlugin, definitionAt("server", botsDescriptor, createBotsBackendPlugin())]});
        worlds.push(w);
        const bots = (await w.window(`bots-${String(counter)}`)).remote.use(botsContract);
        await waitUntil("建出 lyra", async () => {
            const listed = await bots.list({});
            return listed.ok && listed.value.length === 1;
        });
        expect(await bots.ensureMain({botId: "lyra"})).toMatchObject({ok: true, value: {sessionId: "bot-lyra"}});
        return {main: w.service.session("bot-lyra"), lyra: join(w.stateRoot, "user", "bots", "lyra")};
    }

    test("plan 下主对话写 bot://memory/a.md 不问、来源 own、落在 bot 目录；ask 下新子目录问、写成之后同目录不问；PERSONA.md 问；用户层拒绝 bot://memory/** 写的规则得 rule-denied", async () => {
        const {main, lyra} = await botMain([]);
        await main.changeSettings({commandId: cid(), patch: {core: {approvalMode: "ask"}, [AGENT_MODES_EXTENSION]: {mode: "plan"}}});
        expect(await callTool(main, "write", {path: "bot://memory/a.md", content: "x"})).toMatchObject({status: "ok"});
        expect(await readFile(join(lyra, "memory", "a.md"), "utf8")).toBe("x");
        expect(await approvals(main)).toEqual([own]);

        await main.changeSettings({commandId: cid(), patch: {[AGENT_MODES_EXTENSION]: {mode: "normal"}}});
        const fresh = await untilAsked(main, "write", {path: "bot://memory/new/a.md", content: "x"});
        expect(fresh.cause).toEqual({kind: "approval-mode", mode: "ask"});
        await fresh.answer("allow");
        expect(await callTool(main, "write", {path: "bot://memory/new/b.md", content: "x"})).toMatchObject({status: "ok"});
        expect((await approvals(main)).at(-1)).toEqual(own);
        // 自有根的例外按段比较时认得大小写不同的写法：PERSONA.md 不算自有目录。
        const persona = await untilAsked(main, "write", {path: "bot://PERSONA.md", content: "x"});
        expect(persona.cause).toEqual({kind: "approval-mode", mode: "ask"});
        await persona.answer("deny");

        const denied = await botMain([{tool: "*", when: {type: "path", glob: "bot://memory/**", access: "write"}, action: "deny"}]);
        await denied.main.changeSettings({commandId: cid(), patch: {core: {approvalMode: "yolo"}}});
        expect(await callTool(denied.main, "write", {path: "bot://memory/a.md", content: "x"})).toMatchObject({status: "denied", code: "rule-denied"});
        expect(await readdir(join(denied.lyra, "memory"))).toEqual([]);
    }, 60_000);
});

describe("来源（输出 27，验收 14）", () => {
    test("用户层放行规则、读、审批模式各写进 toolStarted.approval；询问规则的来源进请求；yolo 放过询问规则时写明放过了谁", async () => {
        const rules = [shell("touch *", "allow"), shell("mkdir *", "ask")];
        const session = await open(rules, "allow-writes");
        expect((await callTool(session, "shell", {command: "touch a"})).status).toBe("ok");
        expect((await callTool(session, "write", {path: "profile://a.md", content: "x"})).status).toBe("ok");
        expect((await callTool(session, "read", {path: "profile://a.md"})).status).toBe("ok");
        expect(await approvals(session)).toEqual([
            {by: "rule", cause: {kind: "rule", layer: "user"}},
            {by: "mode:allow-writes", cause: {kind: "approval-mode", mode: "allow-writes"}},
            {by: "mode:read", cause: {kind: "read"}},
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

    /**
     * 写入工具的提供方只在调用它时激活（`onAgentTool`）；它交出的判定对象是写 `args.path`。数激活与建实现的次数。
     * `failure` 让激活抛错，或让 `subjects` 抛错：两种都取不到判定对象。
     */
    function lazyPlugins(counts: {activated: number; created: number}, failure?: "activate" | "subjects"): PluginDefinition[] {
        const tool = agentTool(TOOL, {description: "存一份", parameters: {type: "object", properties: {path: {type: "string"}}, required: ["path"]}, version: "1", effect: "write", providerName: "save"});
        const implementation: AgentToolImplementation = {
            subjects: (args) => {
                if (failure === "subjects") throw new Error("算不出判定对象");
                return [{kind: "path", access: "write", address: args.path as string}];
            },
            create: () => {
                counts.created += 1;
                return {execute: async () => "存了"};
            },
        };
        const profile = agentProfile(PROFILE, {name: PROFILE, description: "测试用", tools: {required: [TOOL], optional: []}});
        return [
            {id: "test.perm-lazy", entries: [defineEntry({id: "server", location: "server", activationEvents: [tool.activationEvent], contributions: [tool.contribution], activate: () => {
                counts.activated += 1;
                if (failure === "activate") throw new Error("激活失败");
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

    // 写的是临时目录（自有目录）：取得到判定对象时不问，所以询问只能来自“取不到判定对象”（contributions.md 输出 5、permissions.md 输出 7）。
    test("提供方激活失败：取不到判定对象按算不出来判，allow-writes 下写临时目录也询问，来源 confirm-writes；拒绝之后工具实现没有建", async () => {
        const counts = {activated: 0, created: 0};
        const session = await open([], "allow-writes", {}, {plugins: lazyPlugins(counts, "activate"), profile: PROFILE});
        const asked = await untilAsked(session, "save", {path: "tmp://a.md"});
        expect(asked.cause).toEqual({kind: "confirm-writes"});
        expect(counts.activated).toBe(1);
        await asked.answer("deny");
        expect(counts.created).toBe(0);
    });

    test("subjects 抛错：写诊断 tool-subjects-failed，allow-writes 下写临时目录也询问，来源 confirm-writes", async () => {
        const counts = {activated: 0, created: 0};
        const session = await open([], "allow-writes", {}, {plugins: lazyPlugins(counts, "subjects"), profile: PROFILE});
        const asked = await untilAsked(session, "save", {path: "tmp://a.md"});
        expect(asked.cause).toEqual({kind: "confirm-writes"});
        expect(worlds.at(-1)!.settings.diagnostics("hub").query({}).records.some((record) => record.event === "agent.tool-subjects-failed")).toBe(true);
        await asked.answer("deny");
    });

    test("yolo 下放行，来源写明放过的是 confirm-writes", async () => {
        const counts = {activated: 0, created: 0};
        const session = await open([], "yolo", {}, {plugins: lazyPlugins(counts), profile: PROFILE});
        expect((await callTool(session, "save", {path: "user://a.md"})).status).toBe("ok");
        expect(await approvals(session)).toEqual([{by: "mode:yolo", cause: {kind: "approval-mode", mode: "yolo", overrode: {kind: "confirm-writes"}}}]);
        expect(counts.created).toBe(1);
    });
});
