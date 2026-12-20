/**
 * `nbook tool|session|context|path|docs`（docs/specs/runtime/cli.md 输出 18 到 22，验收 12、13、14）：真实的命令行进程连真实的服务端。
 *
 * 两个服务端：`main` 是构建出的 `nbook start`（完整产品插件、真实项目子进程，应用旁有一份文档目录），其余用例都在它上面；`hang`
 * 是测试夹具入口加测试插件 `test.external-tools`（一个永不返回的外部写工具），只给 `--timeout` 不重发的用例。断链的用例在命令行与
 * `main` 之间放一个转发 RPC 的代理：它扣下 `call` 的结果帧再断开链路，造出“写进去了、结果没到”。
 *
 * 放在 `cli.test.ts` 之外：S4 的作品管理别名也在那里加用例，两边各自一个文件，合并时不抢同一段末尾。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import type {Subprocess} from "bun";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {claimNeuroBook, queryNeuroBook} from "nbook/server/instance";
import {createProjectRegistry} from "nbook/server/projects/registry";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {buildCli} from "./testing/build-cli";
import {callExample} from "./tool";

const FIXTURE = join(import.meta.dir, "..", "server", "testing", "fixture-entry.ts");
const BINDER = `<binder><chapter id="1"/><chapter id="2"/></binder>`;

let tmp = "";
let nbook = "";
let web = "";
let sequence = 0;
const children = new Set<Subprocess>();

interface Server {
    readonly stateRoot: string;
    readonly rpcUrl: string;
}

let main: Server;
let hang: Server;
let hangLog = "";
/** `main` 上登记的作品：目录、id 与短名。 */
let book = {path: "", id: "", name: ""};

function nextRoot(): string {
    sequence += 1;
    return join(tmp, `state-${String(sequence)}`);
}

/** 去掉会改变客户端识别与作品取法的外部变量，主目录换成临时目录。 */
function cleanEnv(extra: Record<string, string | undefined> = {}): Record<string, string> {
    const env: Record<string, string | undefined> = {...process.env};
    for (const name of Object.keys(env)) {
        if (name.startsWith("NBOOK_") || name.startsWith("CLAUDE") || name.startsWith("CODEX_") || name === "XDG_DATA_HOME") delete env[name];
    }
    Object.assign(env, {HOME: join(tmp, "home"), NBOOK_WEB_ROOT: web}, extra);
    return Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined));
}

interface Finished {
    readonly exit: number;
    readonly stdout: string;
    readonly stderr: string;
    /** `--json` 时标准输出的结果对象。 */
    readonly result: Record<string, unknown>;
}

interface NbookOptions {
    readonly env?: Record<string, string | undefined>;
    readonly cwd?: string;
    readonly stdin?: string;
}

/** 跑一次 `nbook`，等它结束。 */
async function nbookRun(args: readonly string[], options: NbookOptions = {}): Promise<Finished> {
    const child = Bun.spawn(["bun", nbook, ...args], {env: cleanEnv(options.env), cwd: options.cwd, stdin: options.stdin === undefined ? "ignore" : new Blob([options.stdin]), stdout: "pipe", stderr: "pipe"});
    children.add(child);
    const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    children.delete(child);
    const first = stdout.split("\n")[0] ?? "";
    return {exit, stdout, stderr, result: first.startsWith("{") ? (JSON.parse(first) as Record<string, unknown>) : {}};
}

/** 在 `server` 上跑连接类命令，带 `--json`、固定的客户端名与作品。 */
function onServer(server: Server, args: readonly string[], options: NbookOptions & {readonly project?: string | null; readonly client?: string} = {}): Promise<Finished> {
    const project = options.project === undefined ? book.name : options.project;
    return nbookRun([...args, "--json", "--state-root", server.stateRoot, "--client", options.client ?? "claude-code", ...(project === null ? [] : ["--project", project])], options);
}

function waitReady(stateRoot: string) {
    return waitUntil("服务端就绪", async () => {
        const found = await queryNeuroBook(stateRoot);
        return found.state === "running" && found.instance.status === "ready" && found.instance.rpcUrl !== null ? found.instance : undefined;
    }, {timeoutMs: 60_000, intervalMs: 100});
}

/** 在状态根里登记作品 `Book`（短名由目录名转成小写，取登记返回的），交回作品目录与 id。 */
async function registerBook(stateRoot: string, directory: string): Promise<{readonly path: string; readonly id: string; readonly name: string}> {
    await mkdir(join(directory, "manuscripts.binder"), {recursive: true});
    await writeFile(join(directory, "manuscripts.binder", "binder.xml"), BINDER);
    await mkdir(stateRoot, {recursive: true});
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({"nbook.network/catalogAutoUpdate": false, "nbook.agent/externalApprovalMode": "allow-writes"}));
    const registered = await createProjectRegistry({stateRoot, cwd: tmp, home: join(tmp, "home")}).register(directory);
    if (!registered.ok) throw new Error(registered.detail);
    return {path: registered.project.path, id: registered.project.id, name: registered.project.name};
}

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-cli", "external");
    ({nbook, web} = await buildCli(tmp));
    // 应用旁的文档目录：`docs://` 读它（agent/ 与 builtin/ 两个目录有一个就算有）。
    await mkdir(join(tmp, "app", "docs", "agent"), {recursive: true});
    await writeFile(join(tmp, "app", "docs", "agent", "hello.md"), "# 你好\n\n这是一份测试文档。\n");

    const mainRoot = nextRoot();
    book = {...book, ...(await registerBook(mainRoot, join(tmp, "Book")))};
    const server = Bun.spawn(["bun", nbook, "start", "--state-root", mainRoot, "--port", "0", "--no-open", "--json"], {env: cleanEnv(), stdin: "ignore", stdout: "pipe", stderr: "ignore"});
    children.add(server);
    const mainInstance = await waitReady(mainRoot);
    main = {stateRoot: mainRoot, rpcUrl: mainInstance.rpcUrl as string};

    const hangRoot = nextRoot();
    await mkdir(hangRoot, {recursive: true});
    await writeFile(join(hangRoot, "settings.json"), JSON.stringify({"nbook.network/catalogAutoUpdate": false, "nbook.agent/externalApprovalMode": "allow-writes"}));
    hangLog = join(tmp, "hang.log");
    const fixture = Bun.spawn(["bun", FIXTURE, "--stop-stdin"], {env: cleanEnv({NBOOK_STATE_ROOT: hangRoot, NBOOK_PORT: "0", NBOOK_RPC_PORT: "0", NBOOK_TEST_PLUGINS: "test.external-tools", NBOOK_TEST_CALL_LOG: hangLog}), stdin: "pipe", stdout: "ignore", stderr: "ignore"});
    children.add(fixture);
    hang = {stateRoot: hangRoot, rpcUrl: (await waitReady(hangRoot)).rpcUrl as string};
}, 120_000);

afterAll(async () => {
    for (const child of children) {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGINT");
    }
    for (const child of children) await child.exited;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
}, 60_000);

const person = (name: string) => ({title: `建${name}`, edits: [{op: "create", name, kind: "人物"}]});

describe("连接类命令：没有实例、实例不可用", () => {
    it("状态根上没有实例：tool list、session、context、path、docs 都以 1 退出、码 no-instance", async () => {
        const root = nextRoot();
        for (const args of [["tool", "list"], ["session"], ["context"], ["path", "project://"], ["docs"]]) {
            const finished = await nbookRun([...args, "--json", "--state-root", root]);
            expect({args, exit: finished.exit, code: finished.result.code}).toEqual({args, exit: 1, code: "no-instance"});
        }
    }, 60_000);
});

describe("nbook session（cli.md 输出 20、22）", () => {
    it("按作品建会话并打印会话 id、作品与是否新建；再运行得到同一个会话；文本模式也写出这三样", async () => {
        const first = await onServer(main, ["session"], {client: "client-a"});
        expect(first).toMatchObject({exit: 0, result: {ok: true, created: true, project: {id: book.id, name: book.name}}});
        const session = first.result.session as string;
        expect(session).toMatch(/^external-[0-9a-f]{16}$/u);
        const again = await onServer(main, ["session"], {client: "client-a"});
        expect(again.result).toMatchObject({session, created: false});
        // 另一个客户端是另一个会话。
        expect((await onServer(main, ["session"], {client: "client-b"})).result.session).not.toBe(session);

        const text = await nbookRun(["session", "--state-root", main.stateRoot, "--client", "client-a", "--project", book.name]);
        expect(text.exit).toBe(0);
        expect(text.stdout).toContain(session);
        expect(text.stdout).toContain(book.path);
        expect(text.stdout).toContain("新建：否");
    }, 60_000);

    it("作品的取法：--project、NBOOK_PROJECT、当前目录向上找；没登记的发现不算失败，按工作目录建会话", async () => {
        const byFlag = (await onServer(main, ["session"], {client: "client-c"})).result;
        // 作品目录与里面的子目录：不写 --project 也认出同一本书，会话同一个。
        const root = await onServer(main, ["session"], {client: "client-c", project: null, cwd: book.path});
        const sub = await onServer(main, ["session"], {client: "client-c", project: null, cwd: join(book.path, "manuscripts.binder")});
        expect(root.result).toMatchObject({session: byFlag.session, created: false, project: {id: book.id}});
        expect(sub.result.session).toBe(byFlag.session);
        // 环境变量与 --project 同样。
        expect((await onServer(main, ["session"], {client: "client-c", project: null, env: {NBOOK_PROJECT: book.id}})).result.session).toBe(byFlag.session);

        // 目录里有身份文件但这个实例没登记它：不绑定作品，按工作目录建会话。
        const stranger = join(tmp, "Stranger");
        await mkdir(join(stranger, ".nbook"), {recursive: true});
        await writeFile(join(stranger, ".nbook", "project.json"), JSON.stringify({schema: 1, id: "not-registered-id", title: "陌生"}));
        const unbound = await onServer(main, ["session"], {client: "client-c", project: null, cwd: stranger});
        expect(unbound).toMatchObject({exit: 0, result: {ok: true, project: null, created: true}});
        expect(unbound.result.session).not.toBe(byFlag.session);

        // 明确写的作品找不到才是失败。
        expect(await onServer(main, ["session"], {project: "没有这本"})).toMatchObject({exit: 1, result: {ok: false, code: "project-not-found"}});
    }, 60_000);

    it("--project 与 NBOOK_PROJECT 写 ~ 开头的目录：原样交给服务端展开，不被拼成“当前目录/~/…”", async () => {
        const cwd = join(tmp, "tilde-cwd");
        await mkdir(cwd, {recursive: true});
        const flag = await nbookRun(["session", "--json", "--state-root", main.stateRoot, "--client", "tilde", "--project", "~/nowhere-tilde"], {cwd});
        expect(flag).toMatchObject({exit: 1, result: {ok: false, code: "project-not-found", project: "~/nowhere-tilde"}});
        const env = await nbookRun(["session", "--json", "--state-root", main.stateRoot, "--client", "tilde"], {cwd, env: {NBOOK_PROJECT: "~/nowhere-tilde"}});
        expect(env).toMatchObject({exit: 1, result: {ok: false, code: "project-not-found", project: "~/nowhere-tilde"}});
        // 相对目录仍按命令行的工作目录换成绝对路径。
        expect((await nbookRun(["session", "--json", "--state-root", main.stateRoot, "--client", "tilde", "--project", "./nowhere"], {cwd})).result).toMatchObject({project: join(cwd, "nowhere")});
    }, 60_000);

    it("给了会话又给 --project：指向同一本作品（短名、id、作品目录、里面的子目录）照常，指向别的作品或没有作品的会话得 usage、退出 2", async () => {
        const made = (await onServer(main, ["session"], {client: "client-g"})).result.session as string;
        const base = ["session", "--json", "--state-root", main.stateRoot, "--session", made];
        for (const same of [book.name, book.id, book.path, join(book.path, "manuscripts.binder")]) {
            expect(await nbookRun([...base, "--project", same]), same).toMatchObject({exit: 0, result: {ok: true, session: made}});
        }
        expect(await nbookRun([...base, "--project", "别的作品"])).toMatchObject({exit: 2, result: {ok: false, code: "usage"}});
        expect(await nbookRun(base, {env: {NBOOK_PROJECT: join(tmp, "Elsewhere")}})).toMatchObject({exit: 2, result: {ok: false, code: "usage"}});
        // 会话没有绑定作品时，指明作品同样是冲突。
        const stranger = join(tmp, "Unbound");
        await mkdir(stranger, {recursive: true});
        const unbound = (await onServer(main, ["session"], {client: "client-g", project: null, cwd: stranger})).result.session as string;
        expect(await nbookRun(["session", "--json", "--state-root", main.stateRoot, "--session", unbound, "--project", book.name])).toMatchObject({exit: 2, result: {ok: false, code: "usage"}});
        // 不给 --project 时只认会话。
        expect(await nbookRun(base)).toMatchObject({exit: 0, result: {session: made}});
    }, 90_000);

    it("--session 与 NBOOK_SESSION 沿用已有的外部会话；不是外部会话得 not-external-session", async () => {
        const made = (await onServer(main, ["session"], {client: "client-d"})).result.session as string;
        const byFlag = await nbookRun(["session", "--json", "--state-root", main.stateRoot, "--session", made]);
        expect(byFlag).toMatchObject({exit: 0, result: {ok: true, session: made, created: false, project: {id: book.id}}});
        const byEnv = await nbookRun(["session", "--json", "--state-root", main.stateRoot], {env: {NBOOK_SESSION: made}});
        expect(byEnv.result.session).toBe(made);
        expect(await nbookRun(["session", "--json", "--state-root", main.stateRoot, "--session", "external-0000000000000000"])).toMatchObject({exit: 1, result: {ok: false, code: "not-external-session"}});
        expect(await nbookRun(["session", "--json", "--state-root", main.stateRoot, "--session", "ordinary-session"])).toMatchObject({exit: 1, result: {ok: false, code: "not-external-session"}});
    }, 60_000);

    it("客户端名：--client、NBOOK_CLIENT、Claude Code 与 Codex 的环境变量，认不出记 shell；各是各的会话", async () => {
        const ids = new Map<string, string>();
        const probe = async (label: string, env: Record<string, string>, flag: readonly string[] = []) => {
            const finished = await nbookRun(["session", "--json", "--state-root", main.stateRoot, "--project", book.name, ...flag], {env});
            expect(finished.exit).toBe(0);
            ids.set(label, finished.result.session as string);
        };
        await probe("claude", {CLAUDECODE: "1"});
        await probe("codex", {CODEX_THREAD_ID: "thread-1"});
        await probe("shell", {});
        await probe("env", {NBOOK_CLIENT: "my-agent"});
        await probe("flag", {NBOOK_CLIENT: "ignored"}, ["--client", "my-agent"]);
        expect(new Set([ids.get("claude"), ids.get("codex"), ids.get("shell"), ids.get("env")]).size).toBe(4);
        // --client 压过环境变量。
        expect(ids.get("flag")).toBe(ids.get("env"));
        expect((await onServer(main, ["session"], {client: "claude-code"})).result.session).toBe(ids.get("claude"));
    }, 90_000);
});

describe("nbook tool（cli.md 输出 21，验收 13）", () => {
    it("tool list 列出开放的工具，带读写等级与所属插件；--group 过滤；describe 给出 schema 与用 --args-file - 写的示例", async () => {
        const listed = await onServer(main, ["tool", "list"]);
        expect(listed.exit).toBe(0);
        const tools = listed.result.tools as Array<{name: string; id: string; effect: string; plugin: string; group?: string}>;
        expect(tools.find((tool) => tool.name === "canon_write")).toMatchObject({effect: "write", plugin: "nbook.canon"});
        expect(tools.find((tool) => tool.name === "canon_read")).toMatchObject({effect: "read"});
        const grouped = await onServer(main, ["tool", "list", "--group", "设定"]);
        expect((grouped.result.tools as Array<{group?: string}>).every((tool) => tool.group === "设定")).toBe(true);
        expect(await onServer(main, ["tool", "list", "--group", "不存在的组"])).toMatchObject({exit: 0, result: {tools: []}});
        const text = await nbookRun(["tool", "list", "--state-root", main.stateRoot, "--project", book.name]);
        expect(text.stdout).toContain("canon_write");

        const described = await onServer(main, ["tool", "describe", "canon_read"]);
        expect(described).toMatchObject({exit: 0, result: {ok: true, tool: {name: "canon_read"}}});
        expect(described.result.example).toBe(`echo '{"entry":"…"}' | nbook tool call canon_read --args-file -`);
        expect(await onServer(main, ["tool", "describe", "没有这个工具"])).toMatchObject({exit: 1, result: {ok: false, code: "not-external-tool"}});
    }, 60_000);

    it("调用示例按系统写：POSIX 用 echo 并转义单引号，Windows 用 PowerShell 管道字符串", () => {
        expect(callExample("t", {a: "it's"}, "linux")).toBe(`echo '{"a":"it'\\''s"}' | nbook tool call t --args-file -`);
        expect(callExample("t", {a: "it's"}, "win32")).toBe(`'{"a":"it''s"}' | nbook tool call t --args-file -`);
    });

    it("经 --args-file - 调 canon_write 写一条设定，再用 canon_read 读回；完整 id、服务商名两种写法调到同一个工具", async () => {
        const written = await onServer(main, ["tool", "call", "canon_write", "--args-file", "-"], {stdin: JSON.stringify(person("星瑕"))});
        expect(written).toMatchObject({exit: 0, result: {ok: true, tool: "canon_write", status: "ok", effect: "write", project: {id: book.id}}});
        expect(written.result.callId).toMatch(/^[0-9a-f-]{36}$/u);
        expect(written.result.text as string).toStartWith(`作品：${book.name}｜已写入：`);

        const byName = await onServer(main, ["tool", "call", "canon_read", "--args-file", "-"], {stdin: JSON.stringify({entry: "星瑕"})});
        expect(byName).toMatchObject({exit: 0, result: {status: "ok", effect: "read"}});
        expect(byName.result.text as string).toContain("星瑕");

        const listed = (await onServer(main, ["tool", "list"])).result.tools as Array<{name: string; id: string}>;
        const id = listed.find((tool) => tool.name === "canon_read")!.id;
        // 位置参数 JSON，工具名写完整 id。
        const byId = await onServer(main, ["tool", "call", id, JSON.stringify({entry: "星瑕"})]);
        expect(byId).toMatchObject({exit: 0, result: {status: "ok"}});
        expect(byId.result.text).toBe(byName.result.text);

        // 参数来自文件。
        const file = join(tmp, "args.json");
        await writeFile(file, JSON.stringify({entry: "星瑕"}));
        expect((await onServer(main, ["tool", "call", "canon_read", "--args-file", file])).result.text).toBe(byName.result.text);

        // 文本模式：标准输出就是工具回话的文字。
        const text = await nbookRun(["tool", "call", "canon_read", JSON.stringify({entry: "星瑕"}), "--state-root", main.stateRoot, "--project", book.name, "--client", "claude-code"]);
        expect(text).toMatchObject({exit: 0});
        expect(text.stdout.trimEnd()).toBe(byName.result.text as string);
    }, 90_000);

    it("参数问题：形如 {key: 提示改用 --args-file -（退出 2）；不是对象、不是 JSON、两处都给也是用法错误；不符合 schema 得 invalid-arguments（退出 1）", async () => {
        const swallowed = await onServer(main, ["tool", "call", "canon_read", "{entry:星瑕}"]);
        expect(swallowed).toMatchObject({exit: 2, result: {ok: false, code: "usage"}});
        expect(swallowed.result.message).toContain("--args-file -");
        expect(await onServer(main, ["tool", "call", "canon_read", "[1]"])).toMatchObject({exit: 2, result: {code: "usage"}});
        expect(await onServer(main, ["tool", "call", "canon_read", "{\"entry\":"])).toMatchObject({exit: 2, result: {code: "usage"}});
        expect(await onServer(main, ["tool", "call", "canon_read", "{}", "--args-file", "-"], {stdin: "{}"})).toMatchObject({exit: 2, result: {code: "usage"}});
        expect(await onServer(main, ["tool", "call", "canon_read", "--call-id", "短"])).toMatchObject({exit: 2, result: {code: "usage"}});
        expect(await onServer(main, ["tool", "call", "canon_read", "--timeout", "0"])).toMatchObject({exit: 2, result: {code: "usage"}});

        const invalid = await onServer(main, ["tool", "call", "canon_read", "{}"]);
        expect(invalid).toMatchObject({exit: 1, result: {ok: false, code: "invalid-arguments", status: "error"}});
        expect(invalid.stderr).toContain("invalid-arguments");
        // 没有这个工具、没有开放的工具：服务端的码。
        expect(await onServer(main, ["tool", "call", "no_such_tool", "{}"])).toMatchObject({exit: 1, result: {code: "not-external-tool"}});
        // 没有作品的会话：设定工具要求写明 project。
        expect(await onServer(main, ["tool", "call", "canon_read", JSON.stringify({entry: "星瑕"})], {project: null, cwd: tmp})).toMatchObject({exit: 1, result: {ok: false, code: "invalid-arguments"}});
    }, 90_000);

    it("对象方法写法 canon.<方法>：list 里按这个名字列出，describe 与 call 认它；canon.edit 写、canon.query 读回，与 canon_read 读到同一条（验收 13）", async () => {
        const listed = (await onServer(main, ["tool", "list"])).result.tools as Array<{name: string; id: string; effect: string}>;
        expect(listed.find((tool) => tool.name === "canon.edit")).toMatchObject({id: "nbook.canon.edit", effect: "write"});
        expect(listed.find((tool) => tool.name === "canon.query")).toMatchObject({id: "nbook.canon.query", effect: "read"});
        expect(await onServer(main, ["tool", "describe", "canon.edit"])).toMatchObject({exit: 0, result: {ok: true, tool: {name: "canon.edit", id: "nbook.canon.edit"}}});

        const written = await onServer(main, ["tool", "call", "canon.edit", "--args-file", "-"], {stdin: JSON.stringify(person("丁"))});
        expect(written).toMatchObject({exit: 0, result: {ok: true, tool: "canon.edit", status: "ok", effect: "write", project: {id: book.id}}});
        const queried = await onServer(main, ["tool", "call", "canon.query", JSON.stringify({name: "丁"})]);
        expect(queried).toMatchObject({exit: 0, result: {ok: true, tool: "canon.query", status: "ok", effect: "read"}});
        expect(JSON.stringify(queried.result.details)).toContain("丁");
        // 完整 id 也是同一个方法。
        const byId = await onServer(main, ["tool", "call", "nbook.canon.query", JSON.stringify({name: "丁"})]);
        expect(byId).toMatchObject({exit: 0, result: {status: "ok", effect: "read"}});
        const history = await onServer(main, ["tool", "call", "canon_read", "--args-file", "-"], {stdin: JSON.stringify({entry: "丁", show: ["history"]})});
        expect((history.result.text as string).match(/建丁/gu)).toHaveLength(1);
    }, 90_000);

    it("同一个调用号发两次不重复写入；换了内容重发得第一次的结果", async () => {
        const callId = "same-call-0001";
        const first = await onServer(main, ["tool", "call", "canon_write", "--args-file", "-", "--call-id", callId], {stdin: JSON.stringify(person("甲"))});
        const second = await onServer(main, ["tool", "call", "canon_write", "--args-file", "-", "--call-id", callId], {stdin: JSON.stringify(person("甲"))});
        expect(first.result).toMatchObject({status: "ok", callId});
        expect((second.result.details as {revision: string}).revision).toBe((first.result.details as {revision: string}).revision);
        const history = await onServer(main, ["tool", "call", "canon_read", "--args-file", "-"], {stdin: JSON.stringify({entry: "甲", show: ["history"]})});
        expect((history.result.text as string).match(/建甲/gu)).toHaveLength(1);
    }, 90_000);
});

/** 在 `upstream` 与命令行之间转发 RPC 的代理：扣下前 `drop` 个 `call` 的结果帧、断开链路；其余原样转发。 */
function dropResultProxy(upstream: string, drop: number) {
    const state = {callRequests: 0, dropped: 0};
    interface Pair {
        up: WebSocket;
        queued: string[];
        watching: Set<string>;
    }
    const server = Bun.serve<Pair>({
        port: 0,
        hostname: "127.0.0.1",
        fetch: (request, self) => (self.upgrade(request, {data: {up: new WebSocket(upstream), queued: [], watching: new Set()}}) ? undefined : new Response("upgrade required", {status: 426})),
        websocket: {
            open(ws) {
                const {up, queued} = ws.data;
                up.addEventListener("open", () => {
                    for (const text of queued.splice(0)) up.send(text);
                });
                up.addEventListener("message", (event) => {
                    const text = String(event.data);
                    const frame = JSON.parse(text) as {type: string; id?: string};
                    if (frame.type === "result" && frame.id !== undefined && ws.data.watching.has(frame.id)) {
                        state.dropped += 1;
                        ws.close();
                        up.close();
                        return;
                    }
                    ws.send(text);
                });
                up.addEventListener("close", () => ws.close());
            },
            message(ws, message) {
                const text = String(message);
                const frame = JSON.parse(text) as {type: string; id?: string; method?: string; contract?: string};
                if (frame.type === "request" && frame.contract === "nbook.agent/external" && frame.method === "call") {
                    state.callRequests += 1;
                    if (state.dropped < drop) ws.data.watching.add(frame.id as string);
                }
                if (ws.data.up.readyState === WebSocket.OPEN) ws.data.up.send(text);
                else ws.data.queued.push(text);
            },
            close(ws) {
                ws.data.up.close();
            },
        },
    });
    return {url: `ws://127.0.0.1:${String(server.port)}/`, state, stop: () => server.stop(true)};
}

describe("断链与重发（cli.md 输出 21，验收 14）", () => {
    const proxies: Array<{stop(): unknown}> = [];
    const claims: Array<{release(): Promise<void>}> = [];
    afterEach(async () => {
        for (const proxy of proxies.splice(0)) proxy.stop();
        for (const claim of claims.splice(0)) await claim.release();
    });

    /** 状态根上认领一个假实例，公布 `rpcUrl`：命令行问 hello 得到它，连的是代理。 */
    async function viaProxy(drop: number) {
        const proxy = dropResultProxy(main.rpcUrl, drop);
        proxies.push(proxy);
        const stateRoot = nextRoot();
        const claimed = await claimNeuroBook({stateRoot, kind: "product", version: PRODUCT_VERSION, report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        claims.push(claimed.claim);
        claimed.claim.publish({url: "http://127.0.0.1:1/", rpcUrl: proxy.url, extra: {plugins: {safeMode: false, items: []}}});
        return {proxy, server: {stateRoot, rpcUrl: proxy.url}};
    }

    it("写进去了、结果在链路上丢了：命令行用同一个调用号重发一次，作品里只多一条修订，结果仍是成功", async () => {
        const {proxy, server} = await viaProxy(1);
        const finished = await onServer(server, ["tool", "call", "canon_write", "--args-file", "-", "--call-id", "retry-call-0001"], {stdin: JSON.stringify(person("乙"))});
        expect(finished).toMatchObject({exit: 0, result: {ok: true, status: "ok", callId: "retry-call-0001"}});
        // 代理看到两次 call：第一次的结果被扣下，第二次重发成功。
        expect(proxy.state).toEqual({callRequests: 2, dropped: 1});
        expect(finished.stderr).toContain("retry-call-0001");
        const history = await onServer(main, ["tool", "call", "canon_read", "--args-file", "-"], {stdin: JSON.stringify({entry: "乙", show: ["history"]})});
        expect((history.result.text as string).match(/建乙/gu)).toHaveLength(1);
    }, 90_000);

    it("重发后仍没有结果：以 1 退出、码 unknown-outcome，说明里写出调用号；写入仍只有一次", async () => {
        const {proxy, server} = await viaProxy(2);
        const finished = await onServer(server, ["tool", "call", "canon_write", "--args-file", "-", "--call-id", "retry-call-0002"], {stdin: JSON.stringify(person("丙"))});
        expect(finished).toMatchObject({exit: 1, result: {ok: false, code: "unknown-outcome", callId: "retry-call-0002"}});
        expect(finished.result.message as string).toContain("retry-call-0002");
        expect(proxy.state).toEqual({callRequests: 2, dropped: 2});
        // 按说明用同一个调用号再试：写入已经发生过，得到的是第一次的结果，不重复。
        const retried = await onServer(main, ["tool", "call", "canon_write", "--args-file", "-", "--call-id", "retry-call-0002"], {stdin: JSON.stringify(person("丙"))});
        expect(retried).toMatchObject({exit: 0, result: {status: "ok"}});
        const history = await onServer(main, ["tool", "call", "canon_read", "--args-file", "-"], {stdin: JSON.stringify({entry: "丙", show: ["history"]})});
        expect((history.result.text as string).match(/建丙/gu)).toHaveLength(1);
    }, 90_000);
});

describe("write 与 edit 不能重发（cli.md 输出 28）", () => {
    it("edit 写进去了、结果丢了：重发不执行，以 1 退出、码 resend-refused，文件只改了一次；去掉调用号重新调用照常", async () => {
        const note = join(book.path, "notes.md");
        await writeFile(note, "甲\n");
        const edit = {path: "project://notes.md", old_string: "甲", new_string: "甲乙"};
        const proxy = dropResultProxy(main.rpcUrl, 1);
        const stateRoot = nextRoot();
        const claimed = await claimNeuroBook({stateRoot, kind: "product", version: PRODUCT_VERSION, report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        try {
            claimed.claim.publish({url: "http://127.0.0.1:1/", rpcUrl: proxy.url, extra: {plugins: {safeMode: false, items: []}}});
            const lost = await onServer({stateRoot, rpcUrl: proxy.url}, ["tool", "call", "edit", "--args-file", "-"], {stdin: JSON.stringify(edit)});
            expect(lost).toMatchObject({exit: 1, result: {ok: false, code: "resend-refused"}});
            expect(proxy.state).toEqual({callRequests: 2, dropped: 1});
            expect(await readFile(note, "utf8")).toBe("甲乙\n");
        } finally {
            proxy.stop();
            await claimed.claim.release();
        }
        const again = await onServer(main, ["tool", "call", "edit", "--args-file", "-"], {stdin: JSON.stringify({...edit, old_string: "甲乙", new_string: "丙"})});
        expect(again).toMatchObject({exit: 0, result: {ok: true, status: "ok", effect: "write"}});
        expect(await readFile(note, "utf8")).toBe("丙\n");
    }, 90_000);
});

describe("--timeout 不重发（cli.md 输出 21，验收 14）", () => {
    it("到点取消：以 1 退出、码 unknown-outcome 并给出调用号；服务端只收到一次调用，没有重发", async () => {
        const finished = await onServer(hang, ["tool", "call", "test.external-tools.hang", "{}", "--call-id", "hang-call-0001", "--timeout", "2"], {project: null, cwd: tmp});
        expect(finished).toMatchObject({exit: 1, result: {ok: false, code: "unknown-outcome", callId: "hang-call-0001"}});
        expect(finished.result.message as string).toContain("hang-call-0001");
        // 服务端收到调用并开始执行了一次；命令行取消后没有再发。执行的取消是异步的，等它的会话锁放开：随后的读调用能立刻通过。
        expect(await readFile(hangLog, "utf8")).toBe("hang\n");
        const after = await onServer(hang, ["tool", "list"], {project: null, cwd: tmp});
        expect(after.exit).toBe(0);
        expect(await readFile(hangLog, "utf8")).toBe("hang\n");
    }, 60_000);
});

describe("nbook context、path、docs（cli.md 输出 22）", () => {
    it("context：作品、规则文件与写作指引；用户规则文件存在时带内容", async () => {
        const finished = await onServer(main, ["context"]);
        expect(finished).toMatchObject({exit: 0, result: {ok: true, project: {id: book.id, path: book.path}}});
        const result = finished.result as {rules: Array<{address: string}>; guide: {work: string; writing: string}};
        expect(result.rules.map((rule) => rule.address)).toEqual(["user://AGENTS.md", "project://AGENTS.md"]);
        expect(result.guide.work.length).toBeGreaterThan(0);
        expect(result.guide.writing.length).toBeGreaterThan(0);

        const text = await nbookRun(["context", "--state-root", main.stateRoot, "--client", "claude-code", "--project", book.name]);
        expect(text.exit).toBe(0);
        expect(text.stdout).toContain(book.path);
        expect(text.stdout).toContain("nbook path");
        expect(text.stdout).toContain("project://AGENTS.md");
    }, 60_000);

    it("path：把 project:// 与 projects:// 地址换成本机路径；写不出的地址以 1 退出并给出原因码", async () => {
        const root = await onServer(main, ["path", "project://"]);
        expect(root).toMatchObject({exit: 0, result: {ok: true, address: "project://", path: book.path}});
        const binder = await onServer(main, ["path", "project://manuscripts.binder"]);
        expect(binder.result.path).toBe(join(book.path, "manuscripts.binder"));
        // 带作品短名的写法与 project:// 指向同一处。
        expect((await onServer(main, ["path", `projects://${book.name}/manuscripts.binder`])).result.path).toBe(join(book.path, "manuscripts.binder"));
        const text = await nbookRun(["path", "project://manuscripts.binder", "--state-root", main.stateRoot, "--client", "claude-code", "--project", book.name]);
        expect(text.stdout.trimEnd()).toBe(join(book.path, "manuscripts.binder"));

        expect(await onServer(main, ["path", "not an address"])).toMatchObject({exit: 1, result: {ok: false, code: "invalid-address"}});
        expect(await onServer(main, ["path", "project://"], {project: null, cwd: tmp})).toMatchObject({exit: 1, result: {ok: false, code: "no-project"}});
    }, 60_000);

    it("docs：不给地址列出文档目录，给目录地址列出目录，给文件地址打印正文；找不到、不是 docs:// 的地址", async () => {
        const root = await nbookRun(["docs", "--json", "--state-root", main.stateRoot]);
        expect(root).toMatchObject({exit: 0, result: {ok: true, address: "docs://"}});
        expect((root.result.entries as Array<{address: string}>).map((entry) => entry.address)).toContain("docs://agent");
        const directory = await nbookRun(["docs", "docs://agent", "--json", "--state-root", main.stateRoot]);
        expect((directory.result.entries as Array<{name: string}>).map((entry) => entry.name)).toContain("hello.md");
        const file = await nbookRun(["docs", "docs://agent/hello.md", "--state-root", main.stateRoot]);
        expect(file).toMatchObject({exit: 0});
        expect(file.stdout).toContain("这是一份测试文档。");
        expect(await nbookRun(["docs", "docs://agent/nothing.md", "--json", "--state-root", main.stateRoot])).toMatchObject({exit: 1, result: {ok: false, code: "not-found"}});
        expect(await nbookRun(["docs", "project://", "--json", "--state-root", main.stateRoot])).toMatchObject({exit: 2, result: {code: "usage"}});
    }, 60_000);
});
