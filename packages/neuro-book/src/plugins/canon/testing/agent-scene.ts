/**
 * Agent 工具与 eval 对象 `canon` 的方法的测试场地（docs/specs/canon/agent-tools.md）：项目跑在真实子进程里，世界服务是真实的；工具与方法
 * 的实现是产品代码，测试插件在服务端拿到项目登记与远程节点后直接调用它们（同 `agent/builtin-tools-project.test.ts`），审批、工具表与
 * eval 的内核由 agent 插件自己的测试管。作品 `book` 有两章。
 */

import {mkdir} from "node:fs/promises";
import {join} from "node:path";

import {expect} from "bun:test";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {ToolContext, ToolImplementation, ToolResult, ToolSessionContext} from "@notnotype/nb-harness/kernel/contracts";
import {replaceLocked} from "@notnotype/nb-file-lock";

import {leaseOf, projectHarness} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {projectsKey} from "nbook/shared/projects";
import type {ProjectsService} from "nbook/shared/projects";

import {canonObjectMethods} from "../backend/agent-object";
import {canonAgentTools} from "../backend/agent-tools";
import {BUILTIN_ENTRY_KINDS} from "../shared/components";
import {mergeEntryKinds} from "../shared/entry-kinds";
import {serverPlugins, until, windowOf} from "./harness";

let invocation = 0;

/**
 * 一个跑着 `book` 的服务端与项目子进程，加一个拿项目登记与远程节点的测试插件；`run` 以会话 `s1` 的身份调一个工具或方法（按工具 id）。
 * 起好的场地放进 `harnesses`，由调用方在 `afterEach` 里停掉。
 */
export async function agentScene(tmp: string, harnesses: ProjectHarness[], project: string | null = "book") {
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
    const h = await projectHarness(tmp, {plugins: [...serverPlugins(), consumer]});
    harnesses.push(h);
    const keep = leaseOf(await h.manager.acquire("book", "test"));
    await h.ready(1);
    const author = await windowOf(h, "browser-1", "profile-1");
    await mkdir(join(h.project.path, "manuscripts.binder"), {recursive: true});
    const binder = await replaceLocked(join(h.project.path, "manuscripts.binder", "binder.xml"), {lockPath: join(h.project.path, ".nbook", "locks", "binder.lock"), decide: () => ({write: `<binder><chapter id="1"/><chapter id="2"/></binder>`}), report: () => undefined});
    expect(binder.ok).toBe(true);
    await until(async () => {
        const read = await author.canon.call("chapters", {});
        return read.ok && read.value.items.length === 2;
    });
    // 服务端实例里种类的登记就是插件描述里的内置四条（这个场地的服务端没装 canon 的服务端入口，直接给同一份）。
    const services = {projects: held.projects, remote: held.remote!, entryKinds: () => mergeEntryKinds(BUILTIN_ENTRY_KINDS)};
    const tools = {...canonAgentTools(services), ...canonObjectMethods(services)};
    const session = {sessionId: "s1", profile: "p", ...(project === null ? {} : {project})} as ToolSessionContext;
    const built = new Map<string, ToolImplementation>();
    const run = async (tool: string, args: Readonly<Record<string, unknown>>, at: {readonly invocation?: string; readonly callId?: string} = {}): Promise<ToolResult> => {
        let implementation = built.get(tool);
        if (implementation === undefined) {
            implementation = await tools[tool]!.create(session, {} as never);
            built.set(tool, implementation);
        }
        const call = {signal: new AbortController().signal, callId: at.callId ?? "call-1", invocation: at.invocation ?? `inv-${String(++invocation)}`, sessionId: "s1", initial: undefined, read: () => undefined} as unknown as ToolContext;
        return await implementation.execute(args, call) as ToolResult;
    };
    return {h, author, run, close: async () => {
        await author.close();
        keep.release();
    }};
}
