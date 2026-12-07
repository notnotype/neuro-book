/**
 * 设定工具指明一本书，接真实的 `nbook.agent`（docs/specs/canon/agent-tools.md 输出 27 到 30、验收 7 到 13；
 * docs/specs/agent/permissions.md 输出 8 的限制句）：真实项目子进程与世界服务，真实内核、工具装配与审批流程，模型是本机的假端点
 * （脚本化）。工具层的落点、标注与失败文字在 `agent-books.test.ts` 里直接调工具实现测过；这里只测经过内核才有的部分：参数声明的校验、
 * 审批请求带什么、用户规则怎么拦、子会话继承会话头的作品。
 *
 * 装配照 `agent/permissions.test.ts` 的 `projectWorld` 与 `canon-object.llm.test.ts`：真实项目子进程加真实 `nbook.agent`，再装
 * `nbook.canon` 的服务端入口；场地里有两部作品（短名 `book` 与 `other`），各有两章。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import type {SessionApi} from "@notnotype/nb-harness/kernel/contracts";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {definitionAt} from "nbook/manifest";
import {agentBackendPlugin} from "nbook/plugins/agent/backend/plugin";
import {descriptor as agentDescriptor} from "nbook/plugins/agent/plugin";
import {agentKey, MAIN_PROFILE} from "nbook/plugins/agent/shared/contracts";
import type {AgentService} from "nbook/plugins/agent/shared/contracts";
import type {Rule} from "nbook/plugins/agent/shared/permissions";
import {fakeEndpoint, localModelSettings} from "nbook/plugins/agent/testing/endpoint";
import type {FakeEndpoint} from "nbook/plugins/agent/testing/endpoint";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor as filesDescriptor} from "nbook/plugins/files/plugin";
import {modelsBackendPlugin} from "nbook/plugins/models/backend/plugin";
import {descriptor as modelsDescriptor} from "nbook/plugins/models/plugin";
import {networkBackendPlugin} from "nbook/plugins/network/backend/plugin";
import {descriptor as networkDescriptor} from "nbook/plugins/network/plugin";
import {settingsBackendPlugin} from "nbook/plugins/settings/backend/plugin";
import {descriptor as settingsDescriptor} from "nbook/plugins/settings/plugin";
import {createProjectRegistry} from "nbook/server/projects/registry";
import {killSpawnedProjects, projectHarness} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {startupEnvKey} from "nbook/shared/host";
import {projectsKey} from "nbook/shared/projects";
import type {ProjectsService} from "nbook/shared/projects";

import type {CanonClient} from "./shared/contracts";

import {canonServerPlugin} from "./backend/agent-tools";
import {descriptor as canonDescriptor} from "./plugin";
import {windowOf} from "./testing/harness";
import type {TestWindow} from "./testing/harness";

let root = "";
let endpoint: FakeEndpoint;
const harnesses: ProjectHarness[] = [];
const windows: TestWindow[] = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-canon", "agent-books-session");
    endpoint = fakeEndpoint();
});
afterEach(async () => {
    endpoint.reset();
    try {
        for (const window of windows.splice(0)) await window.close();
        for (const harness of harnesses.splice(0)) await harness.parent.stop();
    } finally {
        killSpawnedProjects();
    }
});
afterAll(async () => {
    endpoint.stop();
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const cid = () => crypto.randomUUID();
const BINDER = `<binder><chapter id="1"/><chapter id="2"/></binder>`;
let counter = 0;

/**
 * 真实项目子进程上的 `nbook.agent` 与 `nbook.canon`：`book` 是场地自带的作品，`other` 在启动前登记（第一次用到才起子进程）。
 * `rules` 是用户层的权限规则。交回场地、Agent 服务、两部作品的 id 与短名；`authorOf` 开一个绑着某部作品的作者窗口（场地关闭时一并关）。
 */
async function world(rules: readonly Rule[] | ((other: {readonly name: string}) => readonly Rule[]) = []) {
    let agent: AgentService | null = null;
    let projects: ProjectsService | null = null;
    const take: PluginDefinition = {id: "test.books-session", entries: [defineEntry({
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
    const other = {id: "", name: "", path: ""};
    counter += 1;
    const h = await projectHarness(join(root, `w${String(counter)}`), {
        plugins: [
            createDiagnosticsPlugin({location: "server", store: createDiagnosticsStore({identity: {location: "server", instanceId: "hub"}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
            definitionAt("server", settingsDescriptor, settingsBackendPlugin),
            definitionAt("server", filesDescriptor, filesBackendPlugin),
            definitionAt("server", networkDescriptor, networkBackendPlugin),
            definitionAt("server", modelsDescriptor, modelsBackendPlugin),
            definitionAt("server", agentDescriptor, agentBackendPlugin),
            definitionAt("server", canonDescriptor, canonServerPlugin),
            take,
        ],
        // 模型服务不取在线目录：测试不出本机。
        capabilities: [{id: "host.startup-env", key: startupEnvKey, create: () => ({env: {NBOOK_MODELS_CATALOG_URL: ""}})}],
        prepare: async ({root: caseRoot, stateRoot, home, project}) => {
            for (const dir of [project.path, join(caseRoot, "Other")]) {
                await mkdir(join(dir, "manuscripts.binder"), {recursive: true});
                await writeFile(join(dir, "manuscripts.binder", "binder.xml"), BINDER);
            }
            const registered = await createProjectRegistry({stateRoot, cwd: caseRoot, home}).register("Other");
            if (!registered.ok) throw new Error(registered.detail);
            other.id = registered.project.id;
            other.name = registered.project.name;
            other.path = join(caseRoot, "Other");
            await mkdir(stateRoot, {recursive: true});
            await writeFile(join(stateRoot, "settings.json"), JSON.stringify({
                ...localModelSettings(endpoint.baseUrl),
                "nbook.agent/modelRetries": 0,
                "nbook.agent/permissionRules": typeof rules === "function" ? rules(other) : rules,
                "nbook.agent/profileSettings": {[MAIN_PROFILE]: {agents: {added: [MAIN_PROFILE], removed: []}}},
            }));
        },
    });
    harnesses.push(h);
    if (agent === null || projects === null) throw new Error("the test plugin did not activate");
    const authorOf = async (reference: string): Promise<TestWindow> => {
        const window = await windowOf(h, `browser-${String(windows.length + 1)}`, `profile-${String(windows.length + 1)}`, [], reference);
        windows.push(window);
        return window;
    };
    /** 建一个会话：`project` 缺省是没有所属作品的（bot 主对话一类），给 id 是绑着那部作品的；审批模式缺省 `yolo`（不问，被拒只能是规则或校验拦的）。 */
    const open = async (project?: string, approval: "ask" | "allow-writes" | "auto" | "yolo" = "yolo"): Promise<SessionApi> => {
        const created = await (agent as AgentService).create({profile: MAIN_PROFILE, ...(project === undefined ? {} : {project})}, {asUser: true});
        if (!created.ok) throw new Error(created.code);
        const changed = await created.value.changeSettings({commandId: cid(), patch: {core: {approvalMode: approval}}});
        if (!changed.ok) throw new Error(changed.code);
        return created.value;
    };
    return {h, agent: agent as AgentService, projects: projects as ProjectsService, book: {id: h.project.id, name: h.project.name}, other, authorOf, open};
}

/** 这本书的改动记录里 Agent 写的修订（场地建库时作者那边另有一条系统的“章序调整”）：标题与写入的会话。 */
async function agentRevisions(window: {readonly canon: CanonClient}): Promise<Array<{title: string; session: string}>> {
    const read = await window.canon.call("revisions", {});
    if (!read.ok) throw new Error(JSON.stringify(read.failure));
    return read.value.items.flatMap((item) => (item.by.kind === "agent" ? [{title: item.title, session: item.by.session}] : []));
}

/** 发一句话，等这次运行收口。 */
async function run(session: SessionApi, text = "做"): Promise<void> {
    const sent = await session.send({commandId: cid(), input: {text}});
    if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
    await session.waitRun(sent.value.runId);
}

describe("两类会话都装得起来", () => {
    test("没有所属作品的会话与绑着作品的会话各建一个，模型都拿得到四个设定工具", async () => {
        const {book, open} = await world();
        const loose = await open();
        const bound = await open(book.id);
        endpoint.script("好", "好");
        await run(loose);
        await run(bound);
        expect((await loose.snapshot()).header.project).toBeUndefined();
        expect((await bound.snapshot()).header.project).toBe(book.id);
        for (const request of endpoint.requests) expect(request.tools).toEqual(expect.arrayContaining(["canon_lookup", "canon_tree", "canon_read", "canon_write"]));
        expect(endpoint.requests).toHaveLength(2);
    }, 90_000);
});
