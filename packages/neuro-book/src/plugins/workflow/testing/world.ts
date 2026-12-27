/**
 * `nbook.workflow` 的测试场地：在真实服务端实例、真实 JSON 远程链路与 `ManualClock` 之上装载工作流宿主与后台任务清单。
 * 同一个 `root` 关闭后再打开等同于进程重启；仅供测试使用，不含断言。
 */

import {join} from "node:path";

import type {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {definitionAt} from "nbook/manifest";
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

export interface WorkflowWorld {
    readonly settings: SettingsWorld;
    readonly clock: ManualClock;
    readonly model: ScriptedModel;
    readonly projects: FakeProjects;
    readonly storePath: string;
    owner(id: string): Promise<{readonly flows: WorkflowHost; stop(): Promise<void>}>;
    window(id: string): Promise<WorkflowClient>;
    close(): Promise<void>;
}

export async function workflowWorld(root: string, options: {readonly clock?: ManualClock} = {}): Promise<WorkflowWorld> {
    const model = scriptedModel();
    const projects = fakeProjects();
    const settings = await settingsWorld(
        root,
        [definitionAt("server", tasksDescriptor, tasksBackendPlugin), definitionAt("server", descriptor, workflowBackendPlugin)],
        {
            ...(options.clock === undefined ? {} : {clock: options.clock}),
            hubCapabilities: [
                {id: "test.projects", key: projectsKey, create: () => projects.service},
                {id: "test.models", key: modelsKey, create: () => model.service},
            ],
        },
    );
    return {
        settings,
        clock: settings.clock,
        model,
        projects,
        storePath: join(root, "state", "workflow", "runs.sqlite"),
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
            await settings.window(id, [page], {bound: false});
            if (captured === null) throw new Error("the test page did not activate");
            return clientOf(captured);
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
