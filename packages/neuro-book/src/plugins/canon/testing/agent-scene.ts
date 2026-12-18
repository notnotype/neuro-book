/**
 * Agent 工具与 eval 对象 `canon` 的方法的测试场地（docs/specs/canon/agent-tools.md）：项目跑在真实子进程里，世界服务是真实的；工具与方法
 * 的实现是产品代码，测试插件在服务端拿到项目登记与远程节点后直接调用它们（同 `agent/builtin-tools-project.test.ts`），审批、工具表与
 * eval 的内核由 agent 插件自己的测试管。场地里有两部作品，各有两章、各有书名：`book`（书名“长夜”）与 `other`（书名“雾港”）；会话
 * 的作品由调用方给，产品的会话头里是项目 id，缺省为了老用例仍是短名 `book`。
 */

import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect} from "bun:test";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {ToolContext, ToolImplementation, ToolResult, ToolSessionContext} from "@notnotype/nb-harness/kernel/contracts";
import {replaceLocked} from "@notnotype/nb-file-lock";

import {createProjectRegistry} from "nbook/server/projects/registry";
import {leaseOf, projectHarness} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {projectsKey} from "nbook/shared/projects";
import type {ProjectsService} from "nbook/shared/projects";

import {canonObjectMethods} from "../backend/agent-object";
import type {CausalChecks} from "../shared/contracts";
import {canonAgentTools} from "../backend/agent-tools";
import {BUILTIN_ENTRY_KINDS} from "../shared/components";
import {mergeEntryKinds} from "../shared/entry-kinds";
import {serverPlugins, until, windowOf} from "./harness";
import type {TestWindow} from "./harness";

let invocation = 0;

const BINDER = `<binder><chapter id="1"/><chapter id="2"/></binder>`;
const BOOK_TITLE = "长夜";
const OTHER_TITLE = "雾港";

export interface AgentSceneOptions {
    /** 剧情插件经 `canon.causal-checks` 贡献点提供的因果检查；不给就是没启用剧情插件。 */
    readonly causalChecks?: CausalChecks;
    /** 交给项目子进程的环境，例如 `NBOOK_TEST_PLUGINS` 装测试插件。 */
    readonly env?: Readonly<Record<string, string>>;
}

/**
 * 一个跑着 `book` 的服务端与项目子进程（`other` 登记着、第一次用到才启动），加一个拿项目登记与远程节点的测试插件；`run` 以会话 `s1`
 * 的身份调一个工具或方法（按工具 id）。`project` 是会话头里的作品（引用），`null` 是没有作品的会话。`authorOf` 开一个绑着某部作品
 * 的作者窗口，场地关闭时一并关掉。起好的场地放进 `harnesses`，由调用方在 `afterEach` 里停掉。
 */
export async function agentScene(tmp: string, harnesses: ProjectHarness[], project: string | null = "book", options: AgentSceneOptions = {}) {
    const held: {projects: ProjectsService | null; remote: ActivationContext["remote"] | null} = {projects: null, remote: null};
    const consumer: PluginDefinition = {id: "test.consumer", entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: projectsKey}],
        activate: (context) => {
            held.projects = context.services.require(projectsKey);
            held.remote = context.remote;
            return {};
        },
    })]};
    const other = {id: "", name: "", root: ""};
    const h = await projectHarness(tmp, {plugins: [...serverPlugins(), consumer], ...(options.env === undefined ? {} : {env: options.env}), prepare: async ({root, stateRoot, home}) => {
        other.root = join(root, "Other");
        await mkdir(join(other.root, "manuscripts.binder"), {recursive: true});
        await writeFile(join(other.root, "manuscripts.binder", "binder.xml"), BINDER);
        const registered = await createProjectRegistry({stateRoot, cwd: root, home}).register("Other");
        if (!registered.ok) throw new Error(registered.detail);
        other.id = registered.project.id;
        other.name = registered.project.name;
    }});
    harnesses.push(h);
    const keep = leaseOf(await h.manager.acquire("book", "test"));
    await h.ready(1);
    for (const [id, title] of [[h.project.id, BOOK_TITLE], [other.id, OTHER_TITLE]] as const) {
        expect(await held.projects!.updateMetadata(id, {title})).toMatchObject({ok: true});
    }
    const author = await windowOf(h, "browser-1", "profile-1");
    const extraWindows: TestWindow[] = [];
    const authorOf = async (reference: string): Promise<TestWindow> => {
        const window = await windowOf(h, `browser-${String(extraWindows.length + 2)}`, `profile-${String(extraWindows.length + 2)}`, [], reference);
        extraWindows.push(window);
        return window;
    };
    await mkdir(join(h.project.path, "manuscripts.binder"), {recursive: true});
    const binder = await replaceLocked(join(h.project.path, "manuscripts.binder", "binder.xml"), {lockPath: join(h.project.path, ".nbook", "locks", "binder.lock"), decide: () => ({write: BINDER}), report: () => undefined});
    expect(binder.ok).toBe(true);
    await until(async () => {
        const read = await author.canon.call("chapters", {});
        return read.ok && read.value.items.length === 2;
    });
    // 服务端实例里种类的登记就是插件描述里的内置四条（这个场地的服务端没装 canon 的服务端入口，直接给同一份）。
    const services = {projects: held.projects, remote: held.remote!, entryKinds: () => mergeEntryKinds(BUILTIN_ENTRY_KINDS), causalChecks: async () => options.causalChecks ?? null};
    const tools = {...canonAgentTools(services), ...canonObjectMethods(services)};
    /** 会话头里是 `project` 的会话 `s1`：工具实现按会话建一次，同一个 `run` 里复用（编辑快照在实例里）。 */
    const runAs = (headProject: string | null) => {
        const session = {sessionId: "s1", profile: "p", ...(headProject === null ? {} : {project: headProject})} as ToolSessionContext;
        const built = new Map<string, ToolImplementation>();
        return async (tool: string, args: Readonly<Record<string, unknown>>, at: {readonly invocation?: string; readonly callId?: string} = {}): Promise<ToolResult> => {
            let implementation = built.get(tool);
            if (implementation === undefined) {
                implementation = await tools[tool]!.create(session, {} as never);
                built.set(tool, implementation);
            }
            const call = {signal: new AbortController().signal, callId: at.callId ?? "call-1", invocation: at.invocation ?? `inv-${String(++invocation)}`, sessionId: "s1", initial: undefined, read: () => undefined} as unknown as ToolContext;
            return await implementation.execute(args, call) as ToolResult;
        };
    };
    const run = runAs(project);
    return {h, author, authorOf, run, runAs, book: {id: h.project.id, name: "book", title: BOOK_TITLE}, other: {id: other.id, name: other.name, title: OTHER_TITLE}, close: async () => {
        for (const window of extraWindows) await window.close();
        await author.close();
        keep.release();
    }};
}
