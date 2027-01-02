/**
 * `nbook.workflow` 的测试场地：在真实服务端实例、真实 JSON 远程链路与 `ManualClock` 之上装载工作流宿主与后台任务清单。
 * 同一个 `root` 关闭后再打开等同于进程重启；仅供测试使用，不含断言。
 */

import {join} from "node:path";

import type {JsonValue, ModelErrorKind, RunResult, ToolContext, ToolResult, Usage} from "@notnotype/nb-harness/kernel/contracts";
import {RequestRecorder, traceModelPort} from "@notnotype/nb-harness/kit/requests";
import type {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, ContributionHandle, PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {definitionAt} from "nbook/manifest";
import {agentKey, requestTraceKey, TOOLS_POINT} from "nbook/plugins/agent/shared/contracts";
import type {AgentService, AgentToolImplementation, RequestTraceService} from "nbook/plugins/agent/shared/contracts";
import {toolsPoint} from "nbook/plugins/agent/shared/points";
import type {AgentToolDeclaration} from "nbook/plugins/agent/shared/points";
import {modelsKey} from "nbook/plugins/models/shared/contracts";
import {settingsWorld} from "nbook/plugins/settings/testing/world";
import type {SettingsWorld} from "nbook/plugins/settings/testing/world";
import {tasksBackendPlugin} from "nbook/plugins/tasks/backend/plugin";
import {descriptor as tasksDescriptor} from "nbook/plugins/tasks/plugin";
import {tasksContract} from "nbook/plugins/tasks/shared/contracts";
import {projectsKey} from "nbook/shared/projects";
import type {ProjectsService} from "nbook/shared/projects";

import {workflowBackendPlugin} from "../backend/plugin";
import {descriptor} from "../plugin";
import {workflowHostKey, workflowRunsContract} from "../shared/contracts";
import type {WorkflowHost} from "../shared/contracts";
import {scriptedModel} from "./model";
import type {ScriptedModel} from "./model";

export interface FakeProjects {
    readonly service: ProjectsService;
    readonly missing: Set<string>;
    leases: number;
}

const BOOKS: Readonly<Record<string, string>> = {P: "book", Q: "other"};

function fakeProjects(): FakeProjects {
    const unused = (): never => {
        throw new Error("the workflow host does not call this");
    };
    const find = (reference: string) => {
        const found = Object.entries(BOOKS).find(
            ([id, name]) => (id === reference || name === reference) && !fake.missing.has(id),
        );
        return found === undefined ? null : {id: found[0], name: found[1], path: `/books/${found[1]}`};
    };
    const fake: FakeProjects = {
        missing: new Set(),
        leases: 0,
        service: {
            list: unused,
            register: unused,
            create: unused,
            updateMetadata: unused,
            unregister: unused,
            resolve: async (reference) =>
                ({ok: true, value: find(reference)}) as Awaited<ReturnType<ProjectsService["resolve"]>>,
            readMetadata: async (id) =>
                ({
                    ok: true,
                    metadata: {title: `《${BOOKS[id] ?? id}》`, description: null, color: null, cover: null},
                    problems: [],
                }) as unknown as Awaited<ReturnType<ProjectsService["readMetadata"]>>,
            acquire: async (reference) => {
                const found = find(reference);
                if (found === null) {
                    return {status: "rejected", reason: "unknown-project", detail: `no project ${reference}`};
                }
                fake.leases += 1;
                let released = false;
                return {
                    status: "acquired",
                    lease: {
                        id: found.id,
                        name: found.name,
                        generation: 1,
                        revoked: new AbortController().signal,
                        release: () => {
                            if (!released) fake.leases -= 1;
                            released = true;
                        },
                    },
                };
            },
        },
    };
    return fake;
}

const clientOf = (context: ActivationContext) => ({
    runs: context.remote.use(workflowRunsContract),
    tasks: context.remote.use(tasksContract),
});
export type WorkflowClient = ReturnType<typeof clientOf>;

export type SubagentResponder = (input: {
    readonly profile: string;
    readonly prompt: string;
    readonly project?: string;
    readonly signal: AbortSignal;
}) => Promise<{
    readonly text: string;
    readonly value?: JsonValue;
    readonly cost?: number;
    readonly usage?: Partial<Usage>;
    readonly error?: {readonly kind: ModelErrorKind; readonly code?: string; readonly message?: string};
}>;

export interface ScriptedSubagents {
    readonly calls: Array<{readonly profile: string; readonly prompt: string; readonly project?: string}>;
    readonly abortedSessions: string[];
    queue(...responders: readonly SubagentResponder[]): void;
    fallback: SubagentResponder;
}

function scriptedSubagents(): {readonly control: ScriptedSubagents; readonly service: AgentService} {
    const queue: SubagentResponder[] = [];
    const controllers = new Map<string, AbortController>();
    let seq = 0;
    const control: ScriptedSubagents = {
        calls: [],
        abortedSessions: [],
        queue: (...responders) => void queue.push(...responders),
        fallback: async ({profile}) => ({text: `subagent:${profile}:ok`, value: {profile, ok: true}, cost: 0.02}),
    };
    const unused = (): never => {
        throw new Error("unused fake agent service method");
    };
    const service: AgentService = {
        create: unused,
        session: (id) => ({
            abort: async () => {
                control.abortedSessions.push(id);
                controllers.get(id)?.abort(new Error("aborted"));
                return {ok: true};
            },
        }) as unknown as ReturnType<AgentService["session"]>,
        hold: unused,
        header: unused,
        list: unused,
        profiles: () => [],
        toolCatalog: () => [],
        onProfilesChanged: () => () => undefined,
        provideOwnerContext: () => () => undefined,
        running: () => [],
        entry: unused,
        onSessionsChanged: () => () => undefined,
        activity: () => [],
        onActivityChanged: () => () => undefined,
        onSessionOpened: () => () => undefined,
        isOpen: () => false,
        retire: unused,
        stopDescendants: unused,
        changeProfile: unused,
        startTask: async (options) => {
            seq += 1;
            const sessionId = `sub-session-${String(seq)}`;
            const runId = `sub-run-${String(seq)}`;
            const controller = new AbortController();
            controllers.set(sessionId, controller);
            const prompt = options.input.text;
            control.calls.push({profile: options.profile, prompt, ...(options.project === undefined ? {} : {project: options.project})});
            const responder = queue.shift() ?? control.fallback;
            const result: Promise<RunResult> = responder({
                profile: options.profile,
                prompt,
                ...(options.project === undefined ? {} : {project: options.project}),
                signal: controller.signal,
            }).then((res): RunResult => ({
                runId,
                reason: res.error !== undefined ? "error" : "completed",
                stopReason: res.error !== undefined ? "error" : "stop",
                text: res.text,
                result: res.value === undefined ? null : {via: "text", value: res.value, valid: true},
                error: res.error ?? null,
                usage: {
                    input: 60,
                    cacheRead: 10,
                    cacheWrite: 0,
                    output: 40,
                    cost: res.cost ?? 0.02,
                    complete: true,
                    ...res.usage,
                },
                entries: {first: 1, last: 2},
            }));
            return {ok: true, sessionId, runId, result};
        },
    };
    return {control, service};
}

export interface CapturedAgentTool {
    readonly id: string;
    readonly declaration: AgentToolDeclaration;
    readonly implementation: AgentToolImplementation;
    call(
        args: Readonly<Record<string, unknown>>,
        session?: {readonly sessionId?: string; readonly project?: string},
    ): Promise<ToolResult>;
}

export interface WorkflowWorld {
    readonly settings: SettingsWorld;
    readonly clock: ManualClock;
    readonly model: ScriptedModel;
    readonly subagents: ScriptedSubagents | null;
    readonly projects: FakeProjects;
    /** 真实的请求记录器（`withRequests`），装成 Agent 那边提供的样子。 */
    readonly requests: RequestRecorder | null;
    readonly storePath: string;
    readonly agentTools: ReadonlyMap<string, CapturedAgentTool>;
    owner(id: string): Promise<{readonly flows: WorkflowHost; stop(): Promise<void>}>;
    /** 一个窗口；`disconnect` 断开它与服务端的链路，`reconnect` 连回同一个服务端进程。 */
    window(id: string): Promise<WorkflowClient & {disconnect(): void; reconnect(): Promise<void>}>;
    close(): Promise<void>;
}

export async function workflowWorld(
    root: string,
    options: {readonly clock?: ManualClock; readonly withSubagents?: boolean; readonly withRequests?: boolean} = {},
): Promise<WorkflowWorld> {
    const model = scriptedModel();
    const projects = fakeProjects();
    const subagentRig = options.withSubagents === true ? scriptedSubagents() : null;
    const capturedTools = new Map<string, CapturedAgentTool>();
    const requests = options.withRequests === true
        ? new RequestRecorder({root: join(root, "state", "agent", "requests"), settings: () => ({enabled: true, payload: true, headers: false}), report: () => undefined})
        : null;

    const agentReceiverPlugin: PluginDefinition = {
        id: "test.agent-receiver",
        contributionPoints: [toolsPoint],
        entries: [
            defineEntry({
                id: "server",
                location: "server",
                activationEvents: ["onStartup"],
                receives: [TOOLS_POINT],
                activate: () => ({
                    receivers: {
                        [TOOLS_POINT]: {
                            published: (handle: ContributionHandle<AgentToolDeclaration, AgentToolImplementation>) => {
                                const impl = handle.implementation();
                                capturedTools.set(handle.id, {
                                    id: handle.id,
                                    declaration: handle.declaration,
                                    implementation: impl,
                                    call: async (args, session) => {
                                        const hasProject = session !== undefined && "project" in session;
                                        const instance = await impl.create(
                                            {
                                                sessionId: session?.sessionId ?? "sess-test",
                                                project: hasProject ? session.project : "P",
                                            } as unknown as Parameters<AgentToolImplementation["create"]>[0],
                                            {} as unknown as Parameters<AgentToolImplementation["create"]>[1],
                                        );
                                        const res = await instance.execute(args, {
                                            invocation: "inv-test",
                                            signal: new AbortController().signal,
                                        } as unknown as ToolContext);
                                        return typeof res === "string" ? {text: res} : res;
                                    },
                                });
                            },
                            revoke: (handle: ContributionHandle<AgentToolDeclaration, AgentToolImplementation>) => {
                                capturedTools.delete(handle.id);
                            },
                        },
                    },
                }),
            }),
        ],
    };

    const settings = await settingsWorld(
        root,
        [
            agentReceiverPlugin,
            definitionAt("server", tasksDescriptor, tasksBackendPlugin),
            definitionAt("server", descriptor, workflowBackendPlugin),
        ],
        {
            ...(options.clock === undefined ? {} : {clock: options.clock}),
            hubCapabilities: [
                {id: "test.projects", key: projectsKey, create: () => projects.service},
                {id: "test.models", key: modelsKey, create: () => model.service},
                ...(subagentRig === null ? [] : [{id: "test.agent", key: agentKey, create: () => subagentRig.service}]),
                ...(requests === null ? [] : [{id: "test.requests", key: requestTraceKey, create: (): RequestTraceService => ({trace: (port) => traceModelPort(port, requests)})}]),
            ],
        },
    );
    return {
        settings,
        clock: settings.clock,
        model,
        subagents: subagentRig?.control ?? null,
        projects,
        requests,
        storePath: join(root, "state", "workflow", "runs.sqlite"),
        agentTools: capturedTools,
        owner: async (id) => {
            const plugin = `test.${id}`;
            let taken: WorkflowHost | null = null;
            const definition: PluginDefinition = {
                id: plugin,
                entries: [
                    defineEntry({
                        id: "server",
                        location: "server",
                        dependencies: [{key: workflowHostKey}],
                        activate: (context) => {
                            taken = context.services.require(workflowHostKey);
                            return {};
                        },
                    }),
                ],
            };
            const scope = settings.hub.root.createChild(plugin);
            const registered = settings.hub.plugins.register(definition, {scope});
            if (registered.status !== "accepted") {
                throw new Error(`the owner was not accepted: ${JSON.stringify(registered)}`);
            }
            const activated = await settings.hub.plugins.activate({plugin, entry: "server"});
            if (activated.status !== "activated" || taken === null) {
                throw new Error(`the owner did not activate: ${JSON.stringify(activated)}`);
            }
            return {flows: taken, stop: async () => void (await scope.close())};
        },
        window: async (id) => {
            let captured: ActivationContext | null = null;
            const page: PluginDefinition = {
                id: `test.page-${id}`,
                entries: [
                    defineEntry({
                        id: "browser",
                        location: "browser",
                        activationEvents: ["onStartup"],
                        activate: (context) => {
                            captured = context;
                            return {};
                        },
                    }),
                ],
            };
            const opened = await settings.window(id, [page], {bound: false});
            if (captured === null) throw new Error("the test page did not activate");
            return {...clientOf(captured), disconnect: () => opened.disconnect(), reconnect: async () => void (await opened.reconnect())};
        },
        close: async () => {
            for (const result of await settings.close()) {
                if (result.status !== "closed") {
                    throw new Error(`an instance did not close: ${JSON.stringify(result)}`);
                }
            }
        },
    };
}
