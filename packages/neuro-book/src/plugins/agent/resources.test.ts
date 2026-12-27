/**
 * Agent 的资源地址（docs/specs/agent/resources.md 输出 1–9、验收 1、3、4、11；docs/specs/workspace/resources.md 验收 24、25 的
 * Agent 方案部分）：真实服务端内核装 `nbook.files` 与 `nbook.agent`，
 * 资源视图从真实的工具工厂取得（`create(context, services)` 的 `services.resources`）：测试工具第一次执行时把它交给测试。
 * 模型是本机的 OpenAI 兼容端点，脚本化地调用这个工具。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {createHash} from "node:crypto";
import {symlinkSync} from "node:fs";
import {link, lstat, mkdir, readFile, realpath, rename, rm, rmdir, symlink, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {defineProfile} from "@notnotype/nb-harness/kernel";
import type {SessionApi} from "@notnotype/nb-harness/kernel/contracts";
import {kernelResources} from "@notnotype/nb-harness/kit/files";
import {sessionFilesContract} from "@notnotype/nb-harness/kit/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {ROOT_BATCH_MS} from "nbook/plugins/files/backend/mounted";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor as filesDescriptor} from "nbook/plugins/files/plugin";
import {schemesFilesContract, userFilesContract} from "nbook/plugins/files/shared/contracts";
import type {ChangesMessage, FileChange, RootsMessage} from "nbook/plugins/files/shared/contracts";
import {SCHEMES_POINT} from "nbook/plugins/files/shared/schemes";
import type {MountedSchemeSpec, SchemeOperation} from "nbook/plugins/files/shared/schemes";
import {workspaceFilesKey} from "nbook/plugins/files/shared/workspace-files";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/workspace-files";
import {settingsWorld} from "nbook/plugins/settings/testing/world";

import {buildAgentDocs} from "../../../scripts/agent-docs";
import {sessionFiles} from "./backend/resources";
import {agentSchemes} from "./backend/schemes";
import {SessionRelations} from "./backend/subagents/relations";
import {agentProfile, agentTool} from "./shared/points";
import type {AgentToolImplementation} from "./shared/points";
import type {SessionArtifacts, SessionResources} from "./shared/resources";
import {fakeEndpoint, localModelSettings} from "./testing/endpoint";
import type {FakeEndpoint} from "./testing/endpoint";
import {agentWorld} from "./testing/world";
import type {AgentWorld} from "./testing/world";

let root = "";
let counter = 0;
let commands = 0;
let endpoint: FakeEndpoint;
const worlds: AgentWorld[] = [];
/** 测试写进系统临时目录的分区：用例结束时删掉。 */
const partitions: string[] = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-agent", "resources");
    endpoint = fakeEndpoint();
    // `docs://` 读开发时的生成目录，与 `bun run build:agent-docs` 相同。
    await buildAgentDocs(fileURLToPath(new URL("../../../dist/docs", import.meta.url)));
});
afterEach(async () => {
    endpoint.reset();
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    endpoint.stop();
    for (const partition of partitions) await rm(partition, {recursive: true, force: true});
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const WRITER = "test.res.writer";
const EDITOR = "test.res.editor";
const GRAB = "test.res.grab";
const cid = () => `c-${String((commands += 1))}`;

/** 工具工厂最近一次拿到的资源视图与写全文的服务：用例里的会话依次调用工具，取完就清。 */
let grabbed: SessionResources | null = null;
let grabbedArtifacts: SessionArtifacts | null = null;
/** 服务端测试插件的远程入口：订阅 `user://` 的变更用。 */
let remote: ActivationContext["remote"] | null = null;

function plugins(): PluginDefinition[] {
    const profiles = [WRITER, EDITOR].map((key) => agentProfile(key, {name: key, description: "测试用", tools: {required: [GRAB], optional: []}}));
    const tool = agentTool(GRAB, {description: "交出资源视图", parameters: {type: "object", properties: {}}, version: "1", effect: "read"});
    return [
        {id: "test.watch", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], activate: (context) => {
            remote = context.remote;
            return {};
        }})]},
        {id: "test.res", entries: [defineEntry({id: "server", location: "server", activationEvents: [...profiles.map((item) => item.activationEvent), tool.activationEvent], contributions: [...profiles.map((item) => item.contribution), tool.contribution], activate: () => {
            const grab: AgentToolImplementation = {create: (context, services) => {
                void context;
                grabbed = services.resources;
                grabbedArtifacts = services.artifacts;
                return {execute: async () => "ok"};
            }};
            return {contributions: {
                "agent.profiles": Object.fromEntries([WRITER, EDITOR].map((key) => [key, defineProfile({id: key, version: "1", name: key, description: "测试用", system: "测试。"})])),
                "agent.tools": {[GRAB]: grab},
            }};
        }})]},
    ];
}

/** `keep`：不在每个用例之后关（合同测试的夹具跨用例用，由夹具自己关）。 */
async function world(at?: string, keep = false): Promise<AgentWorld> {
    counter += 1;
    const created = await agentWorld(at ?? join(root, `w${String(counter)}`), {plugins: plugins(), userSettings: localModelSettings(endpoint.baseUrl)});
    if (!keep) worlds.push(created);
    const marker = createHash("sha256").update(await realpath(created.stateRoot)).digest("hex").slice(0, 16);
    partitions.push(join(tmpdir(), "nbook", marker));
    return created;
}

/** 让会话调用一次测试工具，交回工具工厂拿到的资源视图。 */
async function resourcesOf(session: SessionApi): Promise<SessionResources> {
    grabbed = null;
    endpoint.script({tool: "test__res__grab", args: {}}, "好");
    const sent = await session.send({commandId: cid(), input: {text: "拿资源"}});
    if (!sent.ok || sent.value.runId === null) throw new Error(`send failed: ${JSON.stringify(sent)}`);
    await session.waitRun(sent.value.runId);
    const found = grabbed as SessionResources | null;
    if (found === null) throw new Error("工具没有拿到资源视图");
    return found;
}

async function open(w: AgentWorld, profile = WRITER, project?: string): Promise<{readonly session: SessionApi; readonly id: string; readonly resources: SessionResources}> {
    const created = await w.service.create({profile, ...(project === undefined ? {} : {project})});
    if (!created.ok) throw new Error(created.code);
    const session = created.value;
    const resources = await resourcesOf(session);
    const home = resources.expand("session://");
    if (!home.ok) throw new Error(home.code);
    return {session, id: /^sessions:\/\/([^/]+)\/home$/u.exec(home.address)?.[1] ?? "", resources};
}

/** 不论现状写入（写入接口按期望提交）。 */
function put(resources: SessionResources, address: string, text: string): Promise<unknown> {
    return resources.write(address, text, {expect: "any"});
}

/** 读到的文字；失败时为失败码。 */
async function textOf(read: ReturnType<SessionResources["read"]>): Promise<string> {
    const result = await read;
    return result.ok ? new TextDecoder().decode(result.value.bytes) : `失败：${result.code}`;
}

/**
 * `nbook.agent` 的真实 `sessions://` 声明（真实的授权规则），外面包一层：每次授权判断之前先调 `before`，给需要卡在
 * “判过、动磁盘之前”这个边界上的用例放故障。根列出要用的依赖换成空的（用例不列根）。
 */
function hookedSessions(sessionsRoot: string, before: (operation: SchemeOperation, path: string) => void): MountedSchemeSpec {
    const none = () => () => undefined;
    const {sessions} = agentSchemes({
        sessionsRoot, profilesRoot: join(sessionsRoot, "..", "profiles"), tempContainer: null, docsRoot: null,
        evalDocs: {container: join(sessionsRoot, "..", "eval"), names: () => []},
        listSessions: () => Promise.resolve([]), onSessionsChanged: none, onProfilesChanged: none, report: () => undefined,
        profiles: () => [], relations: new SessionRelations(),
        activity: () => [], allowedAgents: () => [],
        skills: {userRoot: join(sessionsRoot, "..", "skills"), list: () => [], item: () => undefined, onChanged: none, allowed: () => new Set()},
    });
    return {...sessions, authorize: (caller, mount, operation, path) => {
        before(operation, path);
        return sessions.authorize(caller, mount, operation, path);
    }};
}

/** 只装 `nbook.files` 与一个 `sessions://` 的场地（注册方案的插件要是内置的，id 带 `nbook.`）；取服务端文件服务的插件 id 是 `nbook.agent`，才能注明代哪个会话写。 */
async function sessionsOnly(at: string, spec: MountedSchemeSpec): Promise<{readonly files: WorkspaceFiles; readonly close: () => Promise<void>}> {
    const holder = {files: null as WorkspaceFiles | null};
    const settings = await settingsWorld(join(at, "world"), [
        definitionAt("server", filesDescriptor, filesBackendPlugin),
        {id: "nbook.test-sessions", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], contributions: [{capability: SCHEMES_POINT, id: "sessions", declaration: {}}], activate: () => ({contributions: {[SCHEMES_POINT]: {sessions: spec}}})})]},
        {id: "nbook.agent", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: workspaceFilesKey}], activate: (context) => {
            holder.files = context.services.require(workspaceFilesKey);
            return {};
        }})]},
    ]);
    if (holder.files === null) throw new Error("测试插件没有激活");
    return {files: holder.files, close: async () => {
        await settings.close();
    }};
}

describe("改写与分类", () => {
    test("输出 1：单数地址改写成全局地址，点段被拒，没有主项目时 project:// 不可用；权限与写法无关", async () => {
        const w = await world();
        const {id, resources} = await open(w);
        expect(resources.expand("session://plan.md")).toEqual({ok: true, address: `sessions://${id}/home/plan.md`});
        expect(resources.expand("session://")).toEqual({ok: true, address: `sessions://${id}/home`});
        expect(resources.expand("profile://notes.md")).toEqual({ok: true, address: `profiles://${WRITER}/notes.md`});
        expect(resources.expand("tmp://a/b")).toEqual({ok: true, address: `temps://${id}/a/b`});
        expect(resources.expand("docs://builtin")).toEqual({ok: true, address: "docs://builtin"});
        expect(resources.expand("session://../session.jsonl")).toMatchObject({ok: false, code: "invalid-address"});
        expect(resources.expand("project://x.md")).toMatchObject({ok: false, code: "no-project"});
        expect(await resources.read("project://x.md")).toMatchObject({ok: false, code: "no-project"});
        // 内核的资源接口抛出的错误带着同一个码（输出 9）。
        expect(await kernelResources(resources).read("project://x.md").catch((error: unknown) => error)).toMatchObject({name: "ResourceReadError", code: "no-project"});

        // 单数与全局写法写的是同一个文件，权限结果相同。
        expect(await put(resources, "session://plan.md", "单数")).toMatchObject({ok: true});
        expect(await textOf(resources.read(`sessions://${id}/home/plan.md`))).toBe("单数");
        expect(await put(resources, `sessions://${id}/home/plan.md`, "全局")).toMatchObject({ok: true});
        expect(await textOf(resources.read("session://plan.md"))).toBe("全局");
        expect(await put(resources, "session://attachments/a.png", "x")).toMatchObject({ok: false, code: "permission-denied"});
        expect(await put(resources, `sessions://${id}/home/attachments/a.png`, "x")).toMatchObject({ok: false, code: "permission-denied"});

        const withProject = await open(w, WRITER, "book");
        expect(withProject.resources.expand("project://设定/人物.md")).toEqual({ok: true, address: "projects://book/设定/人物.md"});
    });

    test("host-kit 输出 14、builtin-tools 输出 1：有主项目的会话，套件的文件访问把主项目写成 project://；没有主项目时没有这种写法", async () => {
        const w = await world();
        const withProject = await open(w, WRITER, "book");
        expect(sessionFiles(withProject.resources, {sessionId: withProject.id, profile: WRITER, project: "book"}, new Map()).present).toEqual({global: "projects://book", local: "project://"});
        const without = await open(w);
        expect(sessionFiles(without.resources, {sessionId: without.id, profile: WRITER}, new Map()).present).toBeUndefined();
    });
});

describe("各方案对 Agent 的权限", () => {
    test("验收 1：会话写自己的 home，经全局地址读到同样内容；不能写别人的 home 与日志，能读；附件只读；经链接写日志被拒；列出只露出日志与 home", async () => {
        const w = await world();
        const a = await open(w);
        const b = await open(w);
        expect(await put(a.resources, "session://plan.md", "计划")).toMatchObject({ok: true});
        expect(await textOf(b.resources.read(`sessions://${a.id}/home/plan.md`))).toBe("计划");
        expect(await b.resources.create(`sessions://${a.id}/home/x.md`, "file")).toMatchObject({ok: false, code: "permission-denied"});
        expect(await b.resources.read(`sessions://${a.id}/session.jsonl`)).toMatchObject({ok: true});
        expect(await a.resources.create("session://attachments/a.png", "file")).toMatchObject({ok: false, code: "permission-denied"});

        const home = join(w.stateRoot, "agent", "sessions", a.id, "home");
        await symlink(join(w.stateRoot, "agent", "sessions", a.id, "session.jsonl"), join(home, "log-alias"));
        const alias = await a.resources.read("session://log-alias");
        if (!alias.ok) throw new Error(alias.code);
        expect(await a.resources.write("session://log-alias", "改日志", {expect: alias.value.baseline})).toMatchObject({ok: false, code: "permission-denied"});

        const listed = await a.resources.list(`sessions://${a.id}`);
        expect(listed.ok && listed.value.entries.map((entry) => entry.name).sort()).toEqual(["home", "session.jsonl"]);
    });

    test("验收 11：宿主写的子目录按名字不分大小写，Windows 上可能是别名的段（短名、结尾的点或空格、含冒号的流名）也算：Agent 写为 permission-denied、磁盘上不留文件；浏览器调用方照常能写", async () => {
        const w = await world();
        const a = await open(w);
        const home = join(w.stateRoot, "agent", "sessions", a.id, "home");
        for (const address of ["session://Attachments/a.txt", "session://ARTIFACTS/x", "session://Jobs/y", "session://attachments/a.txt", "session://ATTACH~1/a.txt", "session://abcdef~2.txt", "session://chapter~2", "session://attachments./a.txt", "session://attachments /a.txt", "session://notes ", "session://attachments::$INDEX_ALLOCATION/a.txt", "session://notes:x.txt"]) {
            expect([address, await put(a.resources, address, "伪造")]).toMatchObject([address, {ok: false, code: "permission-denied"}]);
            expect([address, await a.resources.create(address, "file")]).toMatchObject([address, {ok: false, code: "permission-denied"}]);
        }
        expect(await a.resources.create("session://Attachments", "directory")).toMatchObject({ok: false, code: "permission-denied"});
        for (const name of ["Attachments", "ARTIFACTS", "Jobs", "ATTACH~1", "attachments.", "attachments ", "notes ", "attachments::$INDEX_ALLOCATION", "notes:x.txt"]) expect(await lstat(join(home, name)).then(() => "在", () => "不在")).toBe("不在");
        // 名字只是像的不受影响；长名里带 `~数字` 的不可能是短名，照常能写。
        for (const address of ["session://attachments-notes.md", "session://chapter~2-notes.md", "session://第3章~2.md"]) expect([address, await put(a.resources, address, "笔记")]).toMatchObject([address, {ok: true}]);

        const {remote: windowRemote} = await w.window("w-host-written");
        const files = windowRemote.use(schemesFilesContract);
        expect(await files.create({scheme: "sessions", path: `${a.id}/home/Attachments`, kind: "directory"})).toMatchObject({ok: true});
        expect(await files.create({scheme: "sessions", path: `${a.id}/home/Attachments/a.txt`, kind: "file"})).toMatchObject({ok: true});
        expect(await lstat(join(home, "Attachments", "a.txt"))).toBeTruthy();
    });

    test("workspace/resources 验收 24：经挂载点内的目录链接新建（与写工具同一调用，带建上级目录）按落点的真实位置判；指到挂载点外的仍 outside-root；profile://、tmp:// 不受影响", async () => {
        const w = await world();
        const a = await open(w);
        const other = await open(w);
        const write = (address: string) => a.resources.write(address, "x", {expect: "absent", createParents: true});
        const absent = async (path: string): Promise<boolean> => (await lstat(path).catch(() => null)) === null;
        const sessionDir = join(w.stateRoot, "agent", "sessions", a.id);
        const home = await a.resources.readPath("session://");
        if (!home.ok) throw new Error(home.code);
        await mkdir(join(home.value.path, "attachments"), {recursive: true});
        await symlink(sessionDir, join(home.value.path, "up"));
        const outside = join(root, `outside-${a.id}`);
        await mkdir(outside, {recursive: true});
        await symlink(outside, join(home.value.path, "out"));

        // 失败说明同时给出调用方写的地址与实际落点，调用方才看得出为什么一个 home 里的地址被拒。
        expect(await write("session://up/x.md")).toMatchObject({ok: false, code: "protected-path", detail: `sessions://${a.id}/home/up/x.md（实际位置 sessions://${a.id}/x.md）：protected-path`});
        expect(await absent(join(sessionDir, "x.md"))).toBe(true);
        expect(await write("session://up/new/x.md")).toMatchObject({ok: false, code: "protected-path"});
        expect(await absent(join(sessionDir, "new"))).toBe(true);
        expect(await write("session://up/home/attachments/y")).toMatchObject({ok: false, code: "permission-denied"});
        expect(await absent(join(home.value.path, "attachments", "y"))).toBe(true);
        expect(await write("session://out/x.md")).toMatchObject({ok: false, code: "outside-root"});
        expect(await absent(join(outside, "x.md"))).toBe(true);
        // 对照：正常的、要建上级目录的写。
        expect(await write("session://a/x.md")).toMatchObject({ok: true});
        expect(await readFile(join(home.value.path, "a", "x.md"), "utf8")).toBe("x");

        // profile://、temps:// 只按挂载点授权：挂载点内的链接照常写，指到别的挂载点的链接越出根。
        const profile = await a.resources.readPath("profile://");
        const temp = await a.resources.readPath("tmp://");
        const otherTemp = await other.resources.readPath("tmp://");
        if (!profile.ok || !temp.ok || !otherTemp.ok) throw new Error("取真实路径失败");
        await mkdir(join(w.stateRoot, "agent", "profiles", EDITOR), {recursive: true});
        for (const [scheme, dir, elsewhere] of [["profile", profile.value.path, join(w.stateRoot, "agent", "profiles", EDITOR)], ["tmp", temp.value.path, otherTemp.value.path]] as const) {
            await symlink(dir, join(dir, "up"));
            await symlink(elsewhere, join(dir, "away"));
            expect([scheme, await write(`${scheme}://up/x.md`)]).toMatchObject([scheme, {ok: true}]);
            expect(await readFile(join(dir, "x.md"), "utf8")).toBe("x");
            expect([scheme, await write(`${scheme}://away/x.md`)]).toMatchObject([scheme, {ok: false, code: "outside-root"}]);
            expect(await absent(join(elsewhere, "x.md"))).toBe(true);
        }
    });

    test("workspace/resources 验收 25：建上级目录时同名位置刚被换成指向会话目录根的链接，接着用它之后按落点判，得 protected-path", async () => {
        const sessionsRoot = join(root, `eexist-${String((counter += 1))}`, "sessions");
        const sessionDir = join(sessionsRoot, "s1");
        await mkdir(join(sessionDir, "home"), {recursive: true});
        await writeFile(join(sessionDir, "session.jsonl"), "{}\n");
        // 故障点放在“判过 home/new 可建、mkdir 之前”：真实 sessions:// 声明的授权在收到这一次判断时同步放下链接，其余都是真的。
        let fired = 0;
        const hooked = hookedSessions(sessionsRoot, (operation, path) => {
            if (operation !== "create" || path !== "home/new") return;
            fired += 1;
            symlinkSync(sessionDir, join(sessionDir, "home", "new"));
        });
        const {files, close} = await sessionsOnly(join(sessionsRoot, ".."), hooked);
        try {
            expect(await files.write("sessions://s1/home/new/x.md", "x", {expect: "absent", createParents: true, as: {agent: {session: "s1", profile: "p"}}})).toMatchObject({ok: false, code: "protected-path"});
            expect(fired).toBe(1);
            expect((await lstat(join(sessionDir, "home", "new"))).isSymbolicLink()).toBe(true);
            expect(await lstat(join(sessionDir, "x.md")).catch(() => null)).toBeNull();
        } finally {
            await close();
        }
    });

    test("验收 3：只能写当前 Profile 的笔记；会话换 Profile 后 profile:// 指向新的，旧的变成只读", async () => {
        const w = await world();
        const {session, resources} = await open(w);
        expect(await put(resources, "profile://preferences.md", "不喜欢破折号")).toMatchObject({ok: true});
        expect(await readFile(join(w.stateRoot, "agent", "profiles", WRITER, "preferences.md"), "utf8")).toBe("不喜欢破折号");
        expect(await resources.create(`profiles://${EDITOR}/x.md`, "file")).toMatchObject({ok: false, code: "permission-denied"});

        const changed = await session.changeProfile({commandId: cid(), profile: EDITOR});
        expect(changed.ok).toBe(true);
        const after = await resourcesOf(session);
        expect(after.expand("profile://x.md")).toEqual({ok: true, address: `profiles://${EDITOR}/x.md`});
        expect(await after.create("profile://x.md", "file")).toMatchObject({ok: true});
        expect(await after.create(`profiles://${WRITER}/y.md`, "file")).toMatchObject({ok: false, code: "permission-denied"});
    });

    test("输出 15：skills:// 的根列出 Skill 目录并标出能不能 $；挂载点是 Skill 的目录，能读、能列、能取真实路径，只读", async () => {
        const w = await world();
        const {resources} = await open(w);
        const name = "文风指南";
        const directory = join(w.stateRoot, "user", "skills", name);
        const address = `skills://user.${name}`;
        await mkdir(join(directory, "references"), {recursive: true});
        await writeFile(join(directory, "references", "对白.md"), "对白规范");
        await writeFile(join(directory, "SKILL.md"), `---\nname: ${name}\ndescription: 按本书的文风改写\n---\n\n正文\n`);
        // 目录的重扫按宿主时钟防抖，场地的时钟是手动的：等文件事件到的同时推时钟。
        const listed = await waitUntil("Skill 出现在根里", async () => {
            w.settings.clock.advance(1_000);
            const result = await resources.list("skills://");
            // 内置 Skill 一开始就在根里，要等到用户这一个出现。
            return result.ok && "kind" in result.value && result.value.entries.some((entry) => entry.address === address) ? result.value : undefined;
        }, {timeoutMs: 10_000});
        expect(listed.entries).toContainEqual({name: `user.${name}`, title: name, origin: "user", address, meta: {status: "可用", description: "按本书的文风改写", invoke: "不在白名单"}});
        // 内置 Skill 与用户的并列列出、同样标出能不能 $；清单随版本增减，这里只认形状。
        const others = listed.entries.filter((entry) => entry.address !== address);
        expect(others.length).toBeGreaterThan(0);
        for (const entry of others) {
            // 地址先断言：Bun 的 toMatchObject 会把匹配器写回被比较的对象。
            expect(entry.address).toBe(`skills://${entry.name}`);
            expect(entry).toMatchObject({name: expect.stringMatching(/^builtin\./u), origin: "builtin", meta: {status: "可用", invoke: "不在白名单"}});
        }
        // 来源只给界面分列用，读根得到的文字里没有。
        const rendered = await textOf(resources.read("skills://"));
        expect(rendered).toContain(address);
        expect(rendered).not.toContain("origin");
        expect(await textOf(resources.read(`${address}/SKILL.md`))).toContain("正文");
        expect(await textOf(resources.read(`${address}/references/对白.md`))).toContain("对白规范");
        expect(await resources.readPath(`${address}/SKILL.md`)).toMatchObject({ok: true, value: {path: join(await realpath(w.stateRoot), "user", "skills", name, "SKILL.md")}});
        // 与 docs:// 一样：方案本身只读。
        expect(await resources.write(`${address}/SKILL.md`, "改", {expect: "any"})).toMatchObject({ok: false, code: "unsupported-capability"});
        expect(await resources.read("skills://user.nothing/SKILL.md")).toMatchObject({ok: false, code: "not-found"});
    }, 20_000);

    test("输出 5：虚拟根列出说明与带全局地址的条目，读根得到文字，写根被拒；docs:// 读得到 SDK 的作者文档", async () => {
        const w = await world();
        const {id, resources} = await open(w);
        const listed = await resources.list("sessions://");
        expect(listed.ok && "kind" in listed.value && listed.value.entries.some((entry) => entry.address === `sessions://${id}`)).toBe(true);
        // 后台会话不列，按 id 仍然读得到。
        const background = await w.service.startTask({taskId: "6d2b1f30-0000-4000-8000-000000000001", profile: WRITER, input: {text: "后台"}, background: true});
        if (!background.ok) throw new Error(background.code);
        await background.result;
        const again = await resources.list("sessions://");
        expect(again.ok && "kind" in again.value && again.value.entries.map((entry) => entry.address)).not.toContain(`sessions://${background.sessionId}`);
        expect(await resources.list(`sessions://${background.sessionId}`)).toMatchObject({ok: true});
        expect(await textOf(resources.read("profiles://"))).toContain(`profiles://${WRITER}`);
        expect(await resources.write("sessions://", "x", {expect: {hash: "0"}})).toMatchObject({ok: false, code: "permission-denied"});
        expect(await resources.readPath("skills://")).toMatchObject({ok: false, code: "unsupported-capability"});

        const readme = await textOf(resources.read("docs://builtin/sdk/README.md"));
        expect(readme).toContain("docs/exports.md");
        expect(await resources.read("docs://builtin/sdk/docs/exports.md")).toMatchObject({ok: true});
        // 插件规范与 README 一起交给 Agent；README 指向它的链接能打开。
        expect(await textOf(resources.read("docs://builtin/sdk/GUIDELINES.md"))).toContain("nbook-tts");
        expect(readme).toContain("](GUIDELINES.md)");
        const spec = /\]\((specs\/[^)#]+)/u.exec(readme)?.[1];
        expect(spec).toBeDefined();
        expect(await resources.read(`docs://builtin/sdk/${spec as string}`)).toMatchObject({ok: true});
        expect(await resources.read("docs://agent/addresses.md")).toMatchObject({ok: true});
        // `docs://` 没有写能力：在授权之前就拒绝。
        expect(await resources.create("docs://agent/x.md", "file")).toMatchObject({ok: false, code: "unsupported-capability"});
    });
});

describe("写入接口的会话绑定版", () => {
    test("输出 17：代码里调的工具的写入：同一个父调用里的几次调用共用一个组，标题是父调用的工具；来源是各自的嵌套调用", async () => {
        const w = await world();
        const {id, resources} = await open(w);
        const messages: ChangesMessage[] = [];
        const subscribed = await remote!.use(userFilesContract).events.changes.subscribe({}, (message) => messages.push(message));
        expect(subscribed.ok).toBe(true);
        await waitUntil("订阅就绪", () => messages.some((message) => message.kind === "ready"));
        const signal = new AbortController().signal;
        const within = {tool: "nbook.agent.eval", invocation: `parent-${id}`};
        expect(await resources.call({invocation: "nested-1", signal, within}).write("user://甲.md", "甲", {expect: "absent"})).toMatchObject({ok: true});
        expect(await resources.call({invocation: "nested-2", signal, within}).write("user://乙.md", "乙", {expect: "absent"})).toMatchObject({ok: true});
        const events = (): FileChange[] => messages.flatMap((message) => (message.kind === "batch" ? message.events : [])).filter((event) => ["甲.md", "乙.md"].includes(event.path));
        await waitUntil("两条事件", () => events().length === 2);
        expect(events().map((event) => event.source.kind === "agent" ? event.source.entry : null).sort()).toEqual(["nested-1", "nested-2"]);
        expect(new Set(events().map((event) => event.group?.id)).size).toBe(1);
        expect(events()[0]?.group?.title).toBe("nbook.agent.eval");
    });

    test("验收 6：一次调用里写两个、删一个，三条事件都是这个会话、带这次调用的条目 id 与同一个组（标题是工具 id）；取消后不再写", async () => {
        const w = await world();
        const {id, resources} = await open(w);
        const messages: ChangesMessage[] = [];
        const subscribed = await remote!.use(userFilesContract).events.changes.subscribe({}, (message) => messages.push(message));
        expect(subscribed.ok).toBe(true);
        await waitUntil("订阅就绪", () => messages.some((message) => message.kind === "ready"));
        await writeFile(join(w.stateRoot, "user", "旧.md"), "要删的");

        const controller = new AbortController();
        const at = resources.call({invocation: "call-1", signal: controller.signal});
        expect(await at.write("user://上.md", "上半", {expect: "absent"})).toMatchObject({ok: true});
        expect(await at.write("user://下.md", "下半", {expect: "absent"})).toMatchObject({ok: true});
        expect(await at.delete([{address: "user://旧.md"}])).toMatchObject({ok: true});
        const events = (): FileChange[] => messages.flatMap((message) => (message.kind === "batch" ? message.events : [])).filter((event) => ["上.md", "下.md", "旧.md"].includes(event.path));
        await waitUntil("三条事件", () => events().length === 3);
        expect(events().every((event) => event.source.kind === "agent" && event.source.session === id && event.source.entry === "call-1")).toBe(true);
        expect(new Set(events().map((event) => event.group?.id)).size).toBe(1);
        expect(events()[0]?.group?.title).toBe(GRAB);

        controller.abort();
        expect(await at.write("user://取消后.md", "x", {expect: "absent"})).toMatchObject({ok: false, code: "cancelled"});
        expect(await lstat(join(w.stateRoot, "user", "取消后.md")).catch(() => null)).toBeNull();
        // 读别的会话的日志照旧可以：只有写按分类判。
        const other = await open(w);
        expect(await other.resources.read(`sessions://${id}/session.jsonl`)).toMatchObject({ok: true});
    });

    test("host-kit 输出 8、验收 2：两次调用的写分属两个组；给了标题用标题，没给用工具 id", async () => {
        const w = await world();
        const {resources} = await open(w);
        const messages: ChangesMessage[] = [];
        const subscribed = await remote!.use(userFilesContract).events.changes.subscribe({}, (message) => messages.push(message));
        expect(subscribed.ok).toBe(true);
        await waitUntil("订阅就绪", () => messages.some((message) => message.kind === "ready"));

        const signal = new AbortController().signal;
        expect(await resources.call({invocation: "call-a", signal}, {title: "整理大纲"}).write("user://甲.md", "甲", {expect: "absent"})).toMatchObject({ok: true});
        expect(await resources.call({invocation: "call-b", signal}).write("user://乙.md", "乙", {expect: "absent"})).toMatchObject({ok: true});
        const events = (): FileChange[] => messages.flatMap((message) => (message.kind === "batch" ? message.events : [])).filter((event) => ["甲.md", "乙.md"].includes(event.path));
        await waitUntil("两条事件", () => events().length === 2);
        const byPath = Object.fromEntries(events().map((event) => [event.path, event.group]));
        expect(byPath["甲.md"]?.title).toBe("整理大纲");
        expect(byPath["乙.md"]?.title).toBe(GRAB);
        expect(byPath["甲.md"]?.id).not.toBe(byPath["乙.md"]?.id);
        // 来源的条目 id 是这次调用跨回复唯一的 invocation（agent/resources.md 输出 10）。
        const entries = Object.fromEntries(events().map((event) => [event.path, event.source.kind === "agent" ? event.source.entry : null]));
        expect(entries).toEqual({"甲.md": "call-a", "乙.md": "call-b"});
    });
});

describe("按需建目录与临时目录", () => {
    test("已打开着的会话目录在请求之前被换成指向别处的链接：建 home 之前就认出根换了，不经链接把 home 建到别处", async () => {
        const base = join(root, `swapped-${String((counter += 1))}`);
        const sessionsRoot = join(base, "sessions");
        const sessionDir = join(sessionsRoot, "s1");
        const elsewhere = join(base, "elsewhere");
        await mkdir(sessionDir, {recursive: true});
        await mkdir(elsewhere);
        await writeFile(join(sessionDir, "session.jsonl"), "{}\n");
        const {files, close} = await sessionsOnly(base, hookedSessions(sessionsRoot, () => undefined));
        try {
            const as = {as: {agent: {session: "s1", profile: "p"}}};
            // 读日志打开挂载点（读不建 home），之后挂载点一直开着。
            expect(await files.read("sessions://s1/session.jsonl", as)).toMatchObject({ok: true});
            await rename(sessionDir, join(sessionsRoot, "s1-old"));
            await symlink(elsewhere, sessionDir);
            expect(await files.write("sessions://s1/home/x.md", "x", {expect: "absent", createParents: true, ...as})).toMatchObject({ok: false, code: "not-a-directory"});
            expect(await lstat(join(elsewhere, "home")).catch(() => null)).toBeNull();
        } finally {
            await close();
        }
    });

    test("输出 6：真实路径与第一次写入建好 home、Profile 笔记目录与临时目录；被拒的请求不建目录", async () => {
        const w = await world();
        const {id, resources} = await open(w);
        const home = await resources.readPath("session://");
        expect(home).toEqual({ok: true, value: {path: join(await realpath(w.stateRoot), "agent", "sessions", id, "home"), kind: "directory"}});
        const temp = await resources.readPath("tmp://");
        expect(temp.ok && (await lstat(temp.value.path)).isDirectory()).toBe(true);
        expect(await resources.create(`profiles://${EDITOR}/x.md`, "file")).toMatchObject({ok: false, code: "permission-denied"});
        expect(await lstat(join(w.stateRoot, "agent", "profiles", EDITOR)).catch(() => null)).toBeNull();
    });

    test("验收 4：归档时不删临时目录；重启时只删本状态根分区里已归档的会话的目录，索引读不了的会话照样保留，另一个状态根的不受影响", async () => {
        const at = join(root, `restart-${String((counter += 1))}`);
        const first = await world(at);
        const kept = await open(first);
        const archived = await open(first);
        const unreadable = await open(first);
        expect(await put(unreadable.resources, "tmp://still.txt", "还在")).toMatchObject({ok: true});
        const unreadableDir = await unreadable.resources.readPath("tmp://");
        if (!unreadableDir.ok) throw new Error(unreadableDir.code);
        expect(await put(kept.resources, "tmp://keep.txt", "留")).toMatchObject({ok: true});
        expect(await put(archived.resources, "tmp://gone.txt", "删")).toMatchObject({ok: true});
        const goneDir = await archived.resources.readPath("tmp://");
        if (!goneDir.ok) throw new Error(goneDir.code);
        expect((await archived.session.archive({commandId: cid(), archived: true})).ok).toBe(true);
        expect((await lstat(goneDir.value.path)).isDirectory()).toBe(true);

        // 另一个状态根：它的启动扫描不碰第一个状态根的分区。
        const other = await world();
        const otherSession = await open(other);
        expect(await put(otherSession.resources, "tmp://mine.txt", "别人的")).toMatchObject({ok: true});

        await first.close();
        worlds.splice(worlds.indexOf(first), 1);
        // 索引坏了的会话不出现在会话列表里，但会话目录还在：不能当作不存在。
        await writeFile(join(at, "state", "agent", "sessions", unreadable.id, "index.json"), "{坏了");
        const again = await world(at);
        const reopened = await open(again);
        expect(await lstat(goneDir.value.path).catch(() => null)).toBeNull();
        expect(await readFile(join(unreadableDir.value.path, "still.txt"), "utf8")).toBe("还在");
        expect(await textOf(reopened.resources.read(`temps://${kept.id}/keep.txt`))).toBe("留");
        expect(await textOf(otherSession.resources.read("tmp://mine.txt"))).toBe("别人的");
    });
});

describe("内核的资源接口", () => {
    test("输出 9：内核的 resolve 交回全局地址；read 不存在为空、别的失败抛出", async () => {
        const w = await world();
        const {id, resources} = await open(w);
        expect(await put(resources, "session://note.md", "笔记")).toMatchObject({ok: true});
        // 内核的接口由同一个资源视图包出（agent.ts 的 `resources`）：这里核对包装的规则。
        const kernel = kernelResources(resources);
        expect(await kernel.read("session://note.md")).toBe("笔记");
        expect(await kernel.read("session://missing.md")).toBeUndefined();
        expect(kernel.resolve("session://note.md")).toBe(`sessions://${id}/home/note.md`);
        expect(kernel.resolve("session://../x")).toBe("session://../x");
        await expect(kernel.read("docs://")).resolves.toContain("产品文档");
        // 不存在为空，别的失败（这里是会话目录里不露出的文件）抛出，不当作不存在。
        expect(await kernel.read("sessions://nobody/home/x")).toBeUndefined();
        await expect(kernel.read(`sessions://${id}/index.json`)).rejects.toThrow("protected-path");
    });
});

// harness.host-kit 全部输出：NeuroBook 的实现（资源视图加布局）经真实插件过 kit 的 `SessionFiles` 合同，与 kit 的本机参考实现是同一份。
sessionFilesContract("NeuroBook 的实现", async () => {
    const w = await world(undefined, true);
    // 带主项目：合同的 present 部分（host-kit 输出 14）按 project:// 的写法核对。
    const {id, resources} = await open(w, WRITER, "book");
    const artifacts = grabbedArtifacts as SessionArtifacts | null;
    if (artifacts === null) throw new Error("工具没有拿到写全文的服务");
    const writablePath = join(w.stateRoot, "agent", "sessions", id, "home", "contract");
    await mkdir(writablePath, {recursive: true});
    return {
        files: sessionFiles(resources, {sessionId: id, profile: WRITER, project: "book"}, new Map()),
        artifacts,
        writable: `sessions://${id}/home/contract`,
        singular: "session://contract",
        writablePath,
        denied: "session://attachments/contract.md",
        virtual: "sessions://",
        protected: `sessions://${id}/index.json`,
        presented: {global: "projects://book/a.md", shown: "project://a.md", outside: `sessions://${id}/home/contract`},
        close: () => w.close(),
    };
});

describe("浏览器访问 Agent 的方案", () => {
    /** 订阅一个方案的根，交回收到的消息；等到 `ready`。 */
    async function rootsOf(w: AgentWorld, scheme: string): Promise<RootsMessage[]> {
        const {remote: windowRemote} = await w.window(`w-${scheme}`);
        const messages: RootsMessage[] = [];
        const subscribed = await windowRemote.use(schemesFilesContract).events.roots.subscribe({scheme}, (message) => messages.push(message));
        if (!subscribed.ok) throw new Error(subscribed.code);
        await waitUntil(`${scheme}:// 的根订阅就绪`, () => messages.some((message) => message.kind === "ready"));
        return messages;
    }
    const changedCount = (messages: readonly RootsMessage[]): number => messages.filter((message) => message.kind === "changed").length;
    /** 推进合并窗口直到又推了一次 `changed`。 */
    const nextChange = (w: AgentWorld, messages: readonly RootsMessage[], before: number, description: string) => waitUntil(description, () => {
        w.settings.clock.advance(ROOT_BATCH_MS);
        return changedCount(messages) > before;
    }, {timeoutMs: 10_000});

    test("会话的根带标题与 Profile；浏览器不受 Agent 的写入限制，能写宿主写的附件目录；日志与 home 本身删不掉；新会话、改标题与 fork 时根推 changed", async () => {
        const w = await world();
        const roots = await rootsOf(w, "sessions");
        const {remote: windowRemote} = await w.window("w1");
        const files = windowRemote.use(schemesFilesContract);
        const a = await open(w);
        await nextChange(w, roots, 0, "新会话写下第一条日志后根推 changed");
        // 同一个会话再跑一次：只是活动，不推；之后改标题推一次。两件事之间推进过合并窗口，若运行也推了，这里会多出一次。
        const settledCount = changedCount(roots);
        endpoint.script("又一句");
        const sent = await a.session.send({commandId: cid(), input: {text: "再说一句"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(`send failed: ${JSON.stringify(sent)}`);
        await a.session.waitRun(sent.value.runId);
        w.settings.clock.advance(ROOT_BATCH_MS);
        expect(await a.session.setTitle({commandId: cid(), title: "雾港"})).toMatchObject({ok: true});
        await nextChange(w, roots, settledCount, "改标题后根推 changed");
        await files.schemes({});
        expect(changedCount(roots)).toBe(settledCount + 1);
        const listed = await files.list({scheme: "sessions", path: ""});
        const entry = listed.ok && "kind" in listed.value ? listed.value.entries.find((item) => item.name === a.id) : undefined;
        expect(entry).toMatchObject({name: a.id, title: "雾港", address: `sessions://${a.id}`, meta: {profile: WRITER}});
        // fork 不经会话表打开新会话（没有新会话的日志）：源会话已被看到过，它的受理记录也不算，只有 fork 自己的通知让根重列。
        const beforeFork = changedCount(roots);
        const forked = await a.session.fork({commandId: cid()});
        if (!forked.ok) throw new Error(forked.code);
        await nextChange(w, roots, beforeFork, "fork 后根推 changed");
        const relisted = await files.list({scheme: "sessions", path: ""});
        expect(relisted.ok && "kind" in relisted.value && relisted.value.entries.some((item) => item.name === forked.value.sessionId)).toBe(true);

        // 浏览器不受“只写自己的 home”的限制，也能写宿主写的附件目录。
        expect(await files.create({scheme: "sessions", path: `${a.id}/home/attachments`, kind: "directory"})).toMatchObject({ok: true});
        expect(await files.create({scheme: "sessions", path: `${a.id}/home/attachments/note.md`, kind: "file"})).toMatchObject({ok: true});
        expect(await textOf(a.resources.read("session://attachments/note.md"))).toBe("");
        expect(await files.delete({scheme: "sessions", operation: "d1", items: [{path: `${a.id}/session.jsonl`}]})).toMatchObject({ok: false, code: "permission-denied"});
        expect(await files.delete({scheme: "sessions", operation: "d2", items: [{path: `${a.id}/home`}]})).toMatchObject({ok: false, code: "permission-denied"});
        expect(await lstat(join(w.stateRoot, "agent", "sessions", a.id, "session.jsonl"))).toBeTruthy();
    });

    test("workspace/resources 验收 25：一批移动或复制里前项改变了后项落点的上级，后项按执行时的真实位置判、单项失败，其余照常；预检时就经链接的整批被拒；profiles:// 同形照常", async () => {
        const w = await world();
        const a = await open(w);
        const {remote: windowRemote} = await w.window("w-transfer");
        const files = windowRemote.use(schemesFilesContract);
        const sessionDir = join(w.stateRoot, "agent", "sessions", a.id);
        const home = await a.resources.readPath("session://");
        if (!home.ok) throw new Error(home.code);
        const at = (name: string): string => join(home.value.path, name);
        const there = async (path: string): Promise<boolean> => (await lstat(path).catch(() => null)) !== null;
        for (const name of ["f.md", "g.md", "k.md", "c.md", "d.md"]) await writeFile(at(name), name);
        for (const name of ["L", "L2", "L3", "L4"]) await symlink(sessionDir, at(name));
        const item = (source: string, target: string) => ({source: `${a.id}/home/${source}`, target: `${a.id}/home/${target}`});

        // 移动：前项把指回会话目录根的链接放到 home/N，后项落点经它到了根下（home/ 之外）。
        expect(await files.move({scheme: "sessions", operation: "m1", items: [item("L", "N"), item("f.md", "N/f.md"), item("g.md", "h.md")]})).toMatchObject({ok: true, value: {items: [{status: "done"}, {status: "failed", code: "protected-path"}, {status: "done"}]}});
        expect(await there(at("f.md"))).toBe(true);
        expect(await there(join(sessionDir, "f.md"))).toBe(false);
        expect(await readFile(at("h.md"), "utf8")).toBe("g.md");

        // 复制同形：链接按链接复制到 home/M。第三项换一个源（同一批里重复的源按重复跳过）。
        expect(await files.copy({scheme: "sessions", operation: "c1", items: [item("L2", "M"), item("c.md", "M/c.md"), item("d.md", "d-copy.md")]})).toMatchObject({ok: true, value: {items: [{status: "done"}, {status: "failed", code: "protected-path"}, {status: "done"}]}});
        expect(await there(join(sessionDir, "c.md"))).toBe(false);
        expect(await readFile(at("d-copy.md"), "utf8")).toBe("d.md");

        // 落点经链接就是 home 本身：结构性保护按落点判。
        expect(await files.move({scheme: "sessions", operation: "m2", items: [item("L3", "P"), item("k.md", "P/home")]})).toMatchObject({ok: true, value: {items: [{status: "done"}, {status: "failed", code: "permission-denied"}]}});
        expect(await readFile(at("k.md"), "utf8")).toBe("k.md");

        // 后项的源经前项刚放下的链接：源在任何一项执行之前就解析好，经链接才在的源是 not-found，日志不动。
        expect(await files.move({scheme: "sessions", operation: "m3", items: [item("L4", "Q"), item("Q/session.jsonl", "s.jsonl")]})).toMatchObject({ok: true, value: {items: [{status: "done"}, {status: "failed", code: "not-found"}]}});
        expect(await there(join(sessionDir, "session.jsonl"))).toBe(true);
        expect(await there(at("s.jsonl"))).toBe(false);

        // 对照：目标的父路径在预检时就是这条链接，整批被拒、不动任何文件。
        expect(await files.move({scheme: "sessions", operation: "m4", items: [item("d.md", "e.md"), item("k.md", "N/k.md")]})).toMatchObject({ok: false, code: "protected-path"});
        expect(await there(at("d.md"))).toBe(true);
        expect(await there(at("e.md"))).toBe(false);

        // profiles:// 只按挂载点授权：同形的一批照常完成，落点在挂载点根。
        const profile = await a.resources.readPath("profile://");
        if (!profile.ok) throw new Error(profile.code);
        await mkdir(join(profile.value.path, "sub"));
        await writeFile(join(profile.value.path, "sub", "f.md"), "笔记");
        await symlink(profile.value.path, join(profile.value.path, "L"));
        expect(await files.move({scheme: "profiles", operation: "m5", items: [{source: `${WRITER}/L`, target: `${WRITER}/N`}, {source: `${WRITER}/sub/f.md`, target: `${WRITER}/N/f.md`}]})).toMatchObject({ok: true, value: {items: [{status: "done"}, {status: "done"}]}});
        expect(await readFile(join(profile.value.path, "f.md"), "utf8")).toBe("笔记");
    });

    test("一批移动里前项把另一条链接放到后项源路径的上级：后项经它解析到的源按这次的真实位置判，即使是同一个文件（硬链接）也不能从受保护的位置移走", async () => {
        const w = await world();
        const a = await open(w);
        const {remote: windowRemote} = await w.window("w-source");
        const files = windowRemote.use(schemesFilesContract);
        const sessionDir = join(w.stateRoot, "agent", "sessions", a.id);
        const home = await a.resources.readPath("session://");
        if (!home.ok) throw new Error(home.code);
        const at = (name: string): string => join(home.value.path, name);
        const kept = join(sessionDir, "kept");
        await mkdir(at("A"));
        await mkdir(kept);
        await writeFile(at("A/f.md"), "同一个文件");
        // 会话目录根下受保护的 kept/f.md 与 home/A/f.md 是同一个目录项身份（硬链接）：身份令牌分不开两处。
        await link(at("A/f.md"), join(kept, "f.md"));
        await symlink(at("A"), at("L"));
        await symlink(kept, at("M"));
        const item = (source: string, target: string) => ({source: `${a.id}/home/${source}`, target: `${a.id}/home/${target}`});
        // 预检时 home/L/f.md 是 home/A/f.md；前两项把 L 换成指向 kept 的链接之后，它解析到 kept/f.md。
        expect(await files.move({scheme: "sessions", operation: "m1", items: [item("L", "X"), item("M", "L"), item("L/f.md", "y.md")]})).toMatchObject({ok: true, value: {items: [{status: "done"}, {status: "done"}, {status: "failed", code: "protected-path"}]}});
        expect(await lstat(join(kept, "f.md")).catch(() => null)).not.toBeNull();
        expect(await lstat(at("y.md")).catch(() => null)).toBeNull();
    });

    test("临时文件的根列出已有临时目录的会话；第一次写 tmp:// 后根推 changed、出现这个会话；外部在容器里新建、删除临时目录时根也推 changed", async () => {
        const w = await world();
        const a = await open(w);
        const b = await open(w);
        const {remote: windowRemote} = await w.window("w1");
        const files = windowRemote.use(schemesFilesContract);
        const names = async (): Promise<string[]> => {
            const listed = await files.list({scheme: "temps", path: ""});
            return listed.ok && "kind" in listed.value ? listed.value.entries.map((item) => item.name) : [];
        };
        expect(await names()).toEqual([]);
        const roots = await rootsOf(w, "temps");

        expect(await put(a.resources, "tmp://x.txt", "临时")).toMatchObject({ok: true});
        await nextChange(w, roots, 0, "第一次写 tmp:// 后根推 changed");
        expect(await names()).toEqual([a.id]);

        const temp = await a.resources.readPath("tmp://");
        if (!temp.ok) throw new Error(temp.code);
        const container = dirname(temp.value.path);
        // 像 Agent 的 shell 那样直接在容器里建、删目录，不经文件服务。
        let before = changedCount(roots);
        await mkdir(join(container, b.id));
        await nextChange(w, roots, before, "外部新建临时目录后根推 changed");
        expect((await names()).sort()).toEqual([a.id, b.id].sort());
        before = changedCount(roots);
        await rmdir(join(container, b.id));
        await nextChange(w, roots, before, "外部删除临时目录后根推 changed");
        expect(await names()).toEqual([a.id]);

        // 条目的标题取自会话列表：会话改标题，临时根也推 changed。
        before = changedCount(roots);
        expect(await a.session.setTitle({commandId: cid(), title: "港口地图"})).toMatchObject({ok: true});
        await nextChange(w, roots, before, "会话改标题后临时根推 changed");
        const listed = await files.list({scheme: "temps", path: ""});
        expect(listed.ok && "kind" in listed.value ? listed.value.entries : []).toMatchObject([{name: a.id, title: "港口地图"}]);
    });

    test("Skill 目录变了（放进一个 Skill）时 skills:// 的根推 changed", async () => {
        const w = await world();
        const roots = await rootsOf(w, "skills");
        const directory = join(w.stateRoot, "user", "skills", "outline");
        await mkdir(directory, {recursive: true});
        await writeFile(join(directory, "SKILL.md"), "---\nname: outline\ndescription: 列大纲\n---\n\n正文\n");
        // 目录的重扫按宿主时钟防抖：推时钟等它重扫，再等 Files 的合并窗口。
        await waitUntil("放进 Skill 后根推 changed", () => {
            w.settings.clock.advance(1_000);
            return changedCount(roots) > 0;
        }, {timeoutMs: 10_000});
    });
});
