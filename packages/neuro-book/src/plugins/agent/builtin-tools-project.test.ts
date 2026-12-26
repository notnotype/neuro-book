/**
 * 内置工具在 `project://` 上（docs/specs/agent/builtin-tools.md；验收的项目部分）：项目跑在真实子进程里，文件服务是真实的。这里没有
 * 整个 `nbook.agent`（真实项目与它的模型链路分别在别的测试里），工具的实现与资源视图是产品代码，由测试以 `nbook.agent` 的身份直接调用。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import type {ToolContext, ToolImplementation, ToolResult, ToolSessionContext, ToolCall, ToolEffect, ToolInfo} from "@notnotype/nb-harness/kernel/contracts";
import {createTestClock} from "@notnotype/nb-harness/kernel/testing";
import {createDialects} from "@notnotype/nb-harness/kit/commands";
import type {SessionFiles} from "@notnotype/nb-harness/kit/files";
import {SessionEditStores} from "@notnotype/nb-harness/kit/tools";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {definitionAt} from "nbook/manifest";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor} from "nbook/plugins/files/plugin";
import {SCHEMES_POINT, workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {createProjectRegistry} from "nbook/server/projects/registry";
import {killSpawnedProjects, projectHarness} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {projectsKey} from "nbook/shared/projects";
import type {ProjectsService} from "nbook/shared/projects";

import {builtinTools} from "./backend/builtin";
import {approvalPreview} from "./backend/builtin/preview";
import {shellBackground} from "./backend/builtin/shell-background";
import {JobCenter} from "./backend/jobs/center";
import {agentSchemes} from "./backend/schemes";
import {SessionRelations} from "./backend/subagents/relations";
import {createPermissionHook} from "./backend/permissions";
import {ProjectNameTable} from "./backend/project-names";
import {filesFor, sessionArtifacts, sessionResources} from "./backend/resources";
import type {OwnerRoots} from "./shared/owner-roots";

let tmp = "";
/** 这份文件里的会话都没有归属：没有归属插件登记的单数地址。 */
const NO_OWNER_ROOTS: OwnerRoots = new Map();
const harnesses: ProjectHarness[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-agent", "builtin-tools-project");
});
afterEach(async () => {
    try {
        for (const harness of harnesses.splice(0)) expect(await harness.parent.stop()).toMatchObject({status: "closed"});
    } finally {
        killSpawnedProjects();
    }
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/**
 * 会话的主项目是场地里真实登记的项目，按 id 给（与产品的会话头一样，不是短名）。`preview` 走审批向导的试算，与工具共用行锚快照。
 * 主项目的短名从场地真实的项目管理取（`names`），与 `nbook.agent` 一样。
 */
async function scene(): Promise<{readonly files: WorkspaceFiles; readonly names: ProjectNameTable; readonly book: string; readonly project: string; readonly other: {readonly id: string; readonly name: string}; readonly otherRoot: string; readonly session: SessionFiles; readonly loose: SessionFiles; run(tool: string, args: Readonly<Record<string, unknown>>): Promise<ToolResult>; runLoose(tool: string, args: Readonly<Record<string, unknown>>): Promise<ToolResult>; preview(tool: string, args: Readonly<Record<string, unknown>>): Promise<unknown>}> {
    const held: {files: WorkspaceFiles | null; projects: ProjectsService | null} = {files: null, projects: null};
    const consumer: PluginDefinition = {id: "nbook.agent", entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: workspaceFilesKey}, {key: projectsKey}],
        activate: (context) => {
            held.files = context.services.require(workspaceFilesKey);
            held.projects = context.services.require(projectsKey);
            return {};
        },
    })]};
    const silent = {error: () => undefined};
    // 真实的 `sessions://` 方案（没有作品的会话的工作目录 `session://` 改写到它）：会话目录由内核建，这里替 s2 先建好。
    const sessionsRoot = await mkdtemp(join(tmp, "sessions-"));
    await mkdir(join(sessionsRoot, "s2"));
    const none = () => () => undefined;
    const {sessions} = agentSchemes({
        sessionsRoot, profilesRoot: join(sessionsRoot, "..", "profiles"), tempContainer: null, docsRoot: null,
        evalDocs: {container: join(sessionsRoot, "..", "eval"), names: () => []},
        listSessions: () => Promise.resolve([]), onSessionsChanged: none, onProfilesChanged: none, report: () => undefined,
        profiles: () => [], relations: new SessionRelations(),
        activity: () => [], allowedAgents: () => [],
        skills: {userRoot: join(sessionsRoot, "..", "skills"), list: () => [], item: () => undefined, onChanged: none, allowed: () => new Set()},
    });
    const sessionsPlugin: PluginDefinition = {id: "nbook.test-sessions", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], contributions: [{capability: SCHEMES_POINT, id: "sessions", declaration: {}}], activate: () => ({contributions: {[SCHEMES_POINT]: {sessions}}})})]};
    // 场地里另有一部作品：根列表里它不是会话的主项目。
    const other = {id: "", name: ""};
    const h = await projectHarness(tmp, {prepare: async ({root, stateRoot, home}) => {
        await mkdir(join(root, "Other"), {recursive: true});
        const registered = await createProjectRegistry({stateRoot, cwd: root, home}).register("Other");
        if (!registered.ok) throw new Error(registered.detail);
        other.id = registered.project.id;
        other.name = registered.project.name;
    }, plugins: [
        createDiagnosticsPlugin({location: "server", store: createDiagnosticsStore({identity: {location: "server", instanceId: "hub"}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
        definitionAt("server", descriptor, filesBackendPlugin),
        sessionsPlugin,
        consumer,
    ]});
    harnesses.push(h);
    const files = held.files as WorkspaceFiles | null;
    if (files === null || held.projects === null) throw new Error("测试插件没有激活");
    const names = new ProjectNameTable(held.projects, () => undefined);
    await names.refresh();
    const context = {sessionId: "s1", profile: "p", project: h.project.id} as ToolSessionContext;
    const jobs = new JobCenter({clock: createTestClock(), limits: () => ({perSession: 8, global: 16}), newId: () => crypto.randomUUID()});
    const stores = new SessionEditStores();
    const tools = builtinTools(stores, NO_OWNER_ROOTS, async () => ({ok: true}), shellBackground(jobs, {now: () => 0}));
    /** 没有主项目的会话（bot 会话一类）：不带 `project`，只能经 `projects://` 碰作品。 */
    const looseContext = {sessionId: "s2", profile: "p"} as ToolSessionContext;
    /** 按会话上下文造一个“按工具名执行”的函数；每个会话各自缓存工具实例（编辑快照在实例里，跨会话不共用）。 */
    const runnerFor = (session: ToolSessionContext): ((tool: string, args: Readonly<Record<string, unknown>>) => Promise<ToolResult>) => {
        const built = new Map<string, ToolImplementation>();
        return async (tool, args) => {
            let implementation = built.get(tool);
            if (implementation === undefined) {
                // 内置工具不登记任务：给一个总是交回 unavailable 的。
                const services = {resources: sessionResources(files, session, tool, NO_OWNER_ROOTS, names), artifacts: sessionArtifacts(files, session), jobs: {begin: () => ({ok: false as const, code: "unavailable" as const})}};
                implementation = await tools[tool]!.create(session, services);
                built.set(tool, implementation);
            }
            const call = {signal: new AbortController().signal, callId: "call-1", invocation: "invocation-1", sessionId: session.sessionId, initial: undefined, read: () => undefined} as unknown as ToolContext;
            return await implementation.execute(args, call) as ToolResult;
        };
    };
    return {
        files,
        names,
        book: join(h.root, "Book"),
        project: h.project.id,
        other,
        otherRoot: join(h.root, "Other"),
        // 没有主项目的会话（bot 会话一类）。
        loose: filesFor(files, NO_OWNER_ROOTS, names)(looseContext, null),
        session: filesFor(files, NO_OWNER_ROOTS, names)(context, null),
        preview: (tool, args) => approvalPreview(tool, args, filesFor(files, NO_OWNER_ROOTS, names)(context, tool), stores, context.sessionId, new AbortController().signal),
        run: runnerFor(context),
        runLoose: runnerFor(looseContext),
    };
}

describe("项目规则文件（docs/specs/agent/permissions.md 输出 6）", () => {
    /** 真实文件服务与项目目录上问一次钩子。 */
    async function asker() {
        const {files, names, book} = await scene();
        const reported: string[] = [];
        const hook = createPermissionHook({
            files,
            userRules: () => [],
            dialects: createDialects(),
            modeWriteAction: () => "deny",
            subjectsOf: async () => [],
            modeOf: () => "normal",
            report: (code) => reported.push(code),
            ownerRoots: NO_OWNER_ROOTS,
            projectNames: names,
        });
        const ask = async (tool: string, effect: ToolEffect) => hook(
            {id: "c", tool, args: {}} as ToolCall,
            {tool: {id: tool} as ToolInfo, effect, mode: "allow-writes", readOnly: false, remembered: [], rememberedRules: []},
            {signal: new AbortController().signal, sessionId: "s1", context: {sessionId: "s1", profile: "p", project: "book"}, model: (() => undefined) as never, read: () => undefined},
        );
        return {book, reported, ask};
    }
    const rules = async (book: string, text: string): Promise<void> => {
        await mkdir(join(book, ".nbook"), {recursive: true});
        await writeFile(join(book, ".nbook", "permissions.json"), text);
    };

    it("没有文件：按审批模式；改了下一次就生效", async () => {
        const {book, ask} = await asker();
        expect((await ask("t", "write")).verdict).toBe("allow");
        await rules(book, JSON.stringify([{tool: "t", action: "deny"}]));
        expect(await ask("t", "write")).toMatchObject({verdict: "deny", rejection: {code: "rule-denied"}});
        await rules(book, JSON.stringify([{tool: "t", action: "ask"}]));
        expect(await ask("t", "write")).toMatchObject({verdict: "ask", cause: {kind: "rule", layer: "project"}});
    });

    it("permissions.md 验收 14：第一条是不生效的放行、第二条是询问时，命中的来源是作品层的询问", async () => {
        const {book, ask} = await asker();
        await rules(book, JSON.stringify([{tool: "t", action: "allow"}, {tool: "t", action: "ask"}]));
        const verdict = await ask("t", "write");
        expect(verdict).toMatchObject({verdict: "ask", cause: {kind: "rule", layer: "project"}});
    });

    it("放行规则不生效，写诊断", async () => {
        const {book, ask, reported} = await asker();
        await rules(book, JSON.stringify([{tool: "t", action: "allow"}]));
        expect((await ask("t", "exec")).verdict).toBe("ask");
        expect(reported).toContain("permission-allow-ignored");
    });

    it("文件坏了：写与执行都问，读不受影响，写诊断", async () => {
        const {book, ask, reported} = await asker();
        await rules(book, "这不是 JSON");
        // 来源 `rules-invalid`，这次询问不能记住（permissions.md 输出 27、28，验收 13）。
        expect(await ask("t", "write")).toMatchObject({verdict: "ask", cause: {kind: "rules-invalid"}, remember: false});
        expect((await ask("t", "read")).verdict).toBe("allow");
        expect(reported).toContain("permission-rules-invalid");
        await rules(book, JSON.stringify([{tool: "t", action: "没有这种"}]));
        expect((await ask("t", "write")).verdict).toBe("ask");
    });
});

describe("内置工具在 project:// 上", () => {
    it("builtin-tools.md 输出 1、9、14，resources.md 输出 21、23：读写改搜与审批预览的结果、失败文字与 projects:// 的根都把主项目写成 project://，不露出项目 id；.nbook 不露出；shell 的工作目录与 $NBOOK_PROJECT 是项目目录", async () => {
        const {book, project, other, session, loose, run, preview} = await scene();
        const realBook = await realpath(book);
        await writeFile(join(book, "a.md"), "一\n二\n");
        /** 交给模型的文字与结构化值里都不该有项目 id。 */
        const noId = (result: unknown): void => expect(JSON.stringify(result)).not.toContain(project);

        const read = await run("nbook.agent.read", {path: "project://a.md"});
        expect(read.text.split("\n")[0]).toMatch(/^\[project:\/\/a\.md#[0-9A-F]{4}\]$/u);
        noId(read);
        // 用全局地址读，结果同样写单数地址。
        expect((await run("nbook.agent.read", {path: `projects://${project}/a.md`})).text.split("\n")[0]).toMatch(/^\[project:\/\/a\.md#[0-9A-F]{4}\]$/u);
        const tag = /#([0-9A-F]{4})\]/u.exec(read.text)![1]!;

        // 审批预览：按全局地址试算，地址写单数。
        expect(await preview("nbook.agent.edit", {input: `[project://a.md#${tag}]\nPUT 2.=2:\n+贰\n`})).toEqual({files: [{address: "project://a.md", kind: "diff", before: "一\n二\n", after: "一\n贰\n"}]});
        expect(await preview("nbook.agent.write", {path: "project://新/章.md", content: "贰\n"})).toEqual({files: [{address: "project://新/章.md", kind: "diff", before: "", after: "贰\n"}]});

        const edited = await run("nbook.agent.edit", {input: `[project://a.md#${tag}]\nPUT 2.=2:\n+贰\n`});
        expect(edited).not.toMatchObject({status: "error"});
        expect(edited.text).toContain("[project://a.md#");
        expect(edited.details).toEqual({mode: "hashline", files: [{address: "project://a.md", status: "written"}]});
        noId(edited);
        expect(await readFile(join(book, "a.md"), "utf8")).toBe("一\n贰\n");
        const written = await run("nbook.agent.write", {path: "project://新/章.md", content: "贰\n"});
        expect(written.text).toMatch(/^\[project:\/\/新\/章\.md#[0-9A-F]{4}\] 已写入/u);
        expect(written.details).toEqual({files: [{address: "project://新/章.md", status: "written"}]});
        expect(await readFile(join(book, "新/章.md"), "utf8")).toBe("贰\n");

        // `.nbook/project.json` 里有项目名：要是扫了又没过滤，这里会露出来。
        const grep = await run("nbook.agent.grep", {pattern: "贰|\"id\""});
        expect(grep.text).toContain("project://a.md");
        expect(grep.text).toContain("project://新/章.md");
        expect(grep.text).not.toContain(".nbook");
        noId(grep);
        const glob = await run("nbook.agent.glob", {pattern: "**/*"});
        expect(glob.text).toContain("project://a.md");
        expect(glob.text).not.toContain(".nbook");
        noId(glob);

        // 失败文字同样写单数地址。文件服务对项目里文件的失败说明只写项目内的路径，没有地址可换，只核对不露出 id。
        const missing = await run("nbook.agent.read", {path: "project://不存在.md"});
        expect(missing).toMatchObject({status: "error", code: "not-found"});
        noId(missing);
        const hidden = await run("nbook.agent.read", {path: "project://.nbook/project.json"});
        expect(hidden).toMatchObject({code: "protected-path"});
        noId(hidden);
        const absent = await run("nbook.agent.edit", {input: "[project://没有.md#ABCD]\nPUT 1.=1:\n+x\n"});
        expect(absent).toMatchObject({status: "error", code: "not-found"});
        expect(absent.text).toContain("project://没有.md 不存在");
        noId(absent);

        const shell = await run("nbook.agent.shell", {command: 'pwd; echo "$NBOOK_PROJECT"; cat project://a.md; echo 写 > project://新文件.md'});
        expect(shell.text.split("\n").slice(0, 4)).toEqual([realBook, realBook, "一", "贰"]);
        expect(await readFile(join(book, "新文件.md"), "utf8")).toBe("写\n");
        const refused = await run("nbook.agent.shell", {command: "cat project://.nbook/project.json"});
        expect(refused).toMatchObject({code: "protected-path"});
        expect(refused.text).toContain("project://.nbook/project.json");
        noId(refused);

        // projects:// 的根：主项目一行写 project://，各项不带 id；工具列出的与经资源视图读根得到的文字都是这样。项目的状态随租约变，不比。
        const own = /^- project:\/\/（state: [a-z-]+）$/u;
        const roots = await run("nbook.agent.read", {path: "projects://"});
        expect(roots.text.split("\n").filter((line) => own.test(line))).toHaveLength(1);
        noId(roots);
        const rootRead = await session.read("projects://");
        if (!rootRead.ok) throw new Error(rootRead.code);
        const rootText = new TextDecoder().decode(rootRead.value.bytes);
        expect(rootText.split("\n").filter((line) => own.test(line))).toHaveLength(1);
        expect(rootText).not.toContain(project);

        // 另一部作品照旧写 projects://<短名>，不带 id；没有主项目的会话读根时各项都是这样写法，没有 project://。
        const theirs = new RegExp(`^- projects://${other.name}（state: [a-z-]+）$`, "u");
        expect(roots.text.split("\n").filter((line) => theirs.test(line))).toHaveLength(1);
        expect(rootText.split("\n").filter((line) => theirs.test(line))).toHaveLength(1);
        expect(rootText).not.toContain(other.id);
        const looseRead = await loose.read("projects://");
        if (!looseRead.ok) throw new Error(looseRead.code);
        const looseText = new TextDecoder().decode(looseRead.value.bytes);
        // 表头是文件服务自己的说明，写着“也可以写成 project://”；这里只看列出的各项。
        const items = looseText.split("\n").filter((line) => line.startsWith("- "));
        expect(items.filter((line) => /^- projects:\/\/book（state: [a-z-]+）$/u.test(line))).toHaveLength(1);
        expect(items.filter((line) => line.startsWith("- project://"))).toEqual([]);
        expect(looseText).not.toContain(project);
        expect(looseText).not.toContain(other.id);
        expect(looseText.split("\n").filter((line) => theirs.test(line))).toHaveLength(1);
    }, 30_000);
});

describe("本机绝对路径（resources.md 输出 25、builtin-tools.md 输出 18）", () => {
    it("作品以外的文件：write、read、edit、grep、glob 都用绝对路径，结果里写的也是绝对路径", async () => {
        const {run} = await scene();
        const outside = await realpath(await mkdtemp(join(tmp, "outside-")));
        const file = join(outside, "src", "a.ts");
        const written = await run("nbook.agent.write", {path: file, content: "const a = 1;\n"});
        expect(written.details).toEqual({files: [{address: file, status: "written"}]});
        const read = await run("nbook.agent.read", {path: file});
        expect(read.text).toStartWith(`[${file}#`);
        const tag = /#([0-9A-F]{4})\]/u.exec(read.text)![1]!;
        expect(await run("nbook.agent.edit", {input: `[${file}#${tag}]\nPUT 1.=1:\n+const a = 2;\n`})).not.toMatchObject({status: "error"});
        expect(await run("nbook.agent.edit-replace", {path: file, old_string: "a = 2", new_string: "a = 3"})).not.toMatchObject({status: "error"});
        expect(await readFile(file, "utf8")).toBe("const a = 3;\n");
        expect((await run("nbook.agent.grep", {pattern: "a = 3", path: outside})).text).toContain(file);
        expect((await run("nbook.agent.glob", {pattern: "**/*.ts", path: outside})).text).toContain(file);
        for (const path of ["src/a.ts", "./a.ts", "~/a.ts"]) expect([path, await run("nbook.agent.write", {path, content: "x"})]).toMatchObject([path, {status: "error", code: "invalid-address"}]);
    }, 30_000);

    it("指向作品里的绝对路径就是那部作品的地址，主项目写成 project://", async () => {
        const {book, other, otherRoot, run} = await scene();
        expect((await run("nbook.agent.write", {path: join(book, "章.md"), content: "一\n"})).details).toEqual({files: [{address: "project://章.md", status: "written"}]});
        expect(await readFile(join(book, "章.md"), "utf8")).toBe("一\n");
        expect((await run("nbook.agent.write", {path: join(otherRoot, "章.md"), content: "二\n"})).details).toEqual({files: [{address: `projects://${other.id}/章.md`, status: "written"}]});
    }, 30_000);

    it("作品的 .nbook/ 仍然受保护：两部作品的绝对路径、大小写、从外面链进来的目录与文件都读写不了，文件不变", async () => {
        const {book, otherRoot, run} = await scene();
        const outside = await realpath(await mkdtemp(join(tmp, "linked-")));
        const control = join(book, ".nbook", "project.json");
        const before = await readFile(control, "utf8");
        await symlink(join(book, ".nbook"), join(outside, "dir"));
        await symlink(control, join(outside, "file.json"));
        for (const path of [control, join(otherRoot, ".nbook", "project.json"), join(book, ".NBOOK", "new.json"), `${book}/x/../.nbook/new.json`, join(outside, "dir", "new.json"), join(outside, "file.json")]) {
            expect([path, await run("nbook.agent.write", {path, content: "{}"})]).toMatchObject([path, {status: "error", code: "protected-path"}]);
        }
        for (const path of [control, join(outside, "file.json")]) {
            expect([path, await run("nbook.agent.read", {path})]).toMatchObject([path, {status: "error", code: "protected-path"}]);
            expect([path, await run("nbook.agent.edit-replace", {path, old_string: "{", new_string: "["})]).toMatchObject([path, {status: "error", code: "protected-path"}]);
        }
        expect(await readFile(control, "utf8")).toBe(before);
        expect(await readdir(join(book, ".nbook"))).not.toContain("new.json");
    }, 30_000);

    it("shell 的 cwd 收绝对路径与资源地址，不写时是作品目录", async () => {
        const {book, run} = await scene();
        const outside = await realpath(await mkdtemp(join(tmp, "cwd-")));
        await mkdir(join(book, "子目录"));
        const pwd = async (args: object) => (await run("nbook.agent.shell", {command: "pwd", ...args})).text.split("\n")[0];
        expect([await pwd({cwd: outside}), await pwd({cwd: "project://子目录"}), await pwd({})]).toEqual([outside, await realpath(join(book, "子目录")), await realpath(book)]);
    }, 30_000);
});

describe("没有作品的会话经 projects://<短名或 id>/… 用文件类内置工具（w00043 t34 切片 1 的核对：断言现状，不改产品）", () => {
    /** 同一组操作，按短名与按 id 各做一遍；每遍用自己的文件，互不影响。会话没有主项目，地址原样写在工具结果里。 */
    const forms = (other: {readonly id: string; readonly name: string}) => [{form: "短名", ref: other.name, file: "short"}, {form: "id", ref: other.id, file: "byid"}] as const;

    it("read、glob、grep、edit、write 对另一部作品的两种写法都读得到、写得进；结果里的地址是调用方写的那一种，短名写法不露出项目 id", async () => {
        const {other, otherRoot, runLoose} = await scene();
        for (const {ref, file} of forms(other)) {
            const base = `projects://${ref}`;
            const address = `${base}/${file}.md`;
            await writeFile(join(otherRoot, `${file}.md`), "甲\n乙\n");
            /** 短名写法的结果里不该出现项目 id（写成 id 时地址本身就带着它）。 */
            const noId = (result: unknown): void => {
                if (ref !== other.id) expect(JSON.stringify(result)).not.toContain(other.id);
            };

            const read = await runLoose("nbook.agent.read", {path: address});
            expect(read).not.toMatchObject({status: "error"});
            const [header, ...body] = read.text.split("\n");
            expect(header).toMatch(/^\[.+#[0-9A-F]{4}\]$/u);
            expect(header!.startsWith(`[${address}#`)).toBe(true);
            expect(body).toEqual(["1:甲", "2:乙"]);
            noId(read);
            const tag = /#([0-9A-F]{4})\]/u.exec(read.text)![1]!;

            // 搜索的范围用 `path` 给：没有主项目时缺省范围是会话目录。`.nbook/project.json` 里有项目 id：要是扫了又没过滤，这里会露出来。
            const glob = await runLoose("nbook.agent.glob", {pattern: "**/*", path: base});
            expect(glob.text.split("\n")).toContain(address);
            expect(glob.text).not.toContain(".nbook");
            noId(glob);
            const grep = await runLoose("nbook.agent.grep", {pattern: "乙|\"id\"", path: base});
            expect(grep.text.split("\n")).toEqual([address, "2:乙"]);
            expect(grep.text).not.toContain(".nbook");
            noId(grep);

            const edited = await runLoose("nbook.agent.edit", {input: `[${address}#${tag}]\nPUT 2.=2:\n+丙\n`});
            expect(edited).not.toMatchObject({status: "error"});
            expect(edited.details).toEqual({mode: "hashline", files: [{address, status: "written"}]});
            noId(edited);
            expect(await readFile(join(otherRoot, `${file}.md`), "utf8")).toBe("甲\n丙\n");

            const created = await runLoose("nbook.agent.write", {path: `${base}/新/${file}.md`, content: "新\n"});
            expect(created.text).toContain(`${base}/新/${file}.md`);
            expect(created.details).toEqual({files: [{address: `${base}/新/${file}.md`, status: "written"}]});
            noId(created);
            expect(await readFile(join(otherRoot, "新", `${file}.md`), "utf8")).toBe("新\n");
        }
    }, 60_000);

    it("shell 里 cat、重定向写、grep -r 都认 projects://<短名或 id>/…；没有主项目时工作目录是会话目录，不是那部作品", async () => {
        const {other, otherRoot, runLoose} = await scene();
        const sessionHome = /\/sessions-[^/]+\/s2\/home$/u;
        for (const {ref, file} of forms(other)) {
            const base = `projects://${ref}`;
            await writeFile(join(otherRoot, `${file}.md`), "甲\n乙\n");
            const shell = await runLoose("nbook.agent.shell", {command: `pwd; cat ${base}/${file}.md; echo 壳 > ${base}/shell-${file}.md; grep -r 乙 ${base}`});
            expect(shell).not.toMatchObject({status: "error"});
            expect(shell.details).toMatchObject({exitCode: 0});
            const lines = shell.text.split("\n");
            expect(lines[0]).toMatch(sessionHome);
            expect(lines.slice(1, 3)).toEqual(["甲", "乙"]);
            // 现状：shell 把地址换成真实路径交给命令，grep -r 输出的是作品目录的本机路径，不是地址（主项目的 pwd 同样是本机路径）。
            expect(lines[3]).toBe(`${await realpath(otherRoot)}/${file}.md:乙`);
            expect(await readFile(join(otherRoot, `shell-${file}.md`), "utf8")).toBe("壳\n");
        }
        // 受保护目录同样不露出。
        const refused = await runLoose("nbook.agent.shell", {command: `cat projects://${other.name}/.nbook/project.json`});
        expect(refused).toMatchObject({status: "error", code: "protected-path"});
        expect(refused.text).toContain(`projects://${other.name}/.nbook/project.json`);
        expect(refused.text).not.toContain(other.id);
    }, 60_000);

    it("失败文字：没登记的短名是 not-found，项目控制目录是 protected-path，project:// 是 no-project；glob 把地址写进 pattern 不报错、只是没有匹配（范围要用 path 给）", async () => {
        const {other, otherRoot, runLoose} = await scene();
        await writeFile(join(otherRoot, "a.md"), "甲\n");
        const base = `projects://${other.name}`;
        expect(await runLoose("nbook.agent.read", {path: "projects://nope/a.md"})).toMatchObject({status: "error", code: "not-found", text: "not-found: 没有登记项目 nope"});
        expect(await runLoose("nbook.agent.read", {path: `${base}/.nbook/project.json`})).toMatchObject({status: "error", code: "protected-path"});
        expect(await runLoose("nbook.agent.write", {path: `${base}/.nbook/x.json`, content: "x"})).toMatchObject({status: "error", code: "protected-path"});
        expect(await runLoose("nbook.agent.read", {path: "project://a.md"})).toMatchObject({status: "error", code: "no-project", text: "no-project: 这个会话不属于任何作品，project:// 不可用"});
        expect(await runLoose("nbook.agent.write", {path: "project://a.md", content: "x"})).toMatchObject({status: "error", code: "no-project"});
        // 现状：模式里带地址时按相对模式搜会话目录，什么也搜不到，也不提示。
        expect(await runLoose("nbook.agent.glob", {pattern: `${base}/*.md`})).toMatchObject({text: "没有匹配", details: {matches: 0}});
        expect(await runLoose("nbook.agent.grep", {pattern: "甲"})).toMatchObject({text: "没有匹配"});
    }, 60_000);
});

describe("本书的短名写法（docs/specs/agent/resources.md 输出 1）", () => {
    it("审批预览与内核资源接口对 projects://<短名>/a.md 的呈现，与 project://、projects://<id> 相同", async () => {
        const {book, project, session, preview} = await scene();
        await writeFile(join(book, "a.md"), "一\n二\n");
        const forms = {single: "project://a.md", short: "projects://book/a.md", id: `projects://${project}/a.md`};

        // 预览：地址都写成 project://a.md，试算的前后内容一致。
        const previews: Record<string, unknown> = {};
        for (const [form, path] of Object.entries(forms)) previews[form] = await preview("nbook.agent.write", {path, content: "贰\n"});
        const wanted = {files: [{address: "project://a.md", kind: "diff", before: "一\n二\n", after: "贰\n"}]};
        expect(previews).toEqual({single: wanted, short: wanted, id: wanted});

        // 内核资源接口（filesFor 交出的 session）：三种写法改写成同一个全局地址，读到同一份内容。
        const expanded: Record<string, unknown> = {};
        const read: Record<string, unknown> = {};
        for (const [form, path] of Object.entries(forms)) {
            expanded[form] = session.expand(path);
            const result = await session.read(path);
            if (!result.ok) throw new Error(`${form}: ${result.code}`);
            read[form] = new TextDecoder().decode(result.value.bytes);
        }
        const global = {ok: true, address: `projects://${project}/a.md`};
        expect(expanded).toEqual({single: global, short: global, id: global});
        expect(read).toEqual({single: "一\n二\n", short: "一\n二\n", id: "一\n二\n"});
    }, 30_000);

    it("短名按字面精确比较：projects://Book/x、projects://bo%6Fk/x 不改写（落到找不到项目）；无斜杠的 projects://book 改写成 projects://<id>", async () => {
        const {project, session} = await scene();
        for (const address of ["projects://Book/x.md", "projects://bo%6Fk/x.md"]) {
            expect(session.expand(address)).toEqual({ok: true, address});
            const read = await session.read(address);
            expect({address, ok: read.ok, code: read.ok ? null : read.code}).toEqual({address, ok: false, code: "not-found"});
        }
        expect(session.expand("projects://book")).toEqual({ok: true, address: `projects://${project}`});
        expect(session.expand("projects://book/x.md")).toEqual({ok: true, address: `projects://${project}/x.md`});
    }, 30_000);
});
