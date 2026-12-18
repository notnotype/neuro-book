/**
 * `cosmos.agent` 服务端入口：
 * - 基于 `@notnotype/nb-harness/kernel`（`createAgentHost`、`createJsonlStore`、`complete`）
 *   + `@notnotype/nb-harness/kit/sessions`（`SessionTable`）
 *   + `@notnotype/nb-harness/kit/files/local`（`<stateRoot>/memory/`）；
 * - 接收 `agent.profiles`、`agent.tools`、`agent.extensions` 扩展贡献点；
 * - 提供内置的 `cosmos.research` 默认 Profile，并暴露远程会话与 `memory/` 读写合同。
 */

import {mkdir} from "node:fs/promises";
import {join} from "node:path";

import {Hono} from "hono";

import {HTTP_ROUTES_POINT, rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";

import {
    complete as kernelComplete,
    createAgentHost,
    createJsonlStore,
    defineProfile,
    systemClock as kernelSystemClock,
} from "@notnotype/nb-harness/kernel";
import type {
    AnyExtension,
    AnyProfile,
    Complete,
    ModelPort,
    SessionEnv,
    ToolDeclaration,
    ToolImplementation,
} from "@notnotype/nb-harness/kernel/contracts";
import {kernelResources} from "@notnotype/nb-harness/kit/files";
import {SessionTable} from "@notnotype/nb-harness/kit/sessions";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {ContributionHandle, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {cosmosModelsKey} from "cosmos/plugins/models/shared/contracts";
import {cosmosNetworkKey} from "cosmos/plugins/network/shared/contracts";
import {cosmosSecretsKey} from "cosmos/plugins/secrets/shared/contracts";
import {cosmosSettingsKey} from "cosmos/plugins/settings/shared/contracts";
import {clockKey, stateRootKey} from "cosmos/shared/host";
import {apiError, readBody} from "cosmos/shared/http";

import {descriptor} from "../plugin";
import {
    AGENT_EXTENSIONS_POINT,
    AGENT_PROFILES_POINT,
    AGENT_TOOLS_POINT,
    agentExtensionsPoint,
    AgentModelConnectionBodySchema,
    agentProfilesPoint,
    agentToolsPoint,
    cosmosAgentContract,
    cosmosAgentKey,
} from "../shared/contracts";
import type {ContributedToolProvider, CosmosAgentService} from "../shared/contracts";
import {createCosmosMemoryService} from "./memory";
import {chainModelPorts, createSecretModelPort} from "./secret-model-port";
import type {SecretModelPort} from "./secret-model-port";

const DEFAULT_RESEARCH_PROFILE: AnyProfile = defineProfile({
    id: "cosmos.research",
    version: "1",
    name: "Cosmos 研究助手",
    description: "基于可验证证据与 memory/ 长期记忆回答情报研究问题",
    system: "你是 Cosmos 个人情报研究助手，基于可验证证据与 memory/ 长期记忆回答问题。",
});

export interface CreateCosmosAgentRuntimeOptions {
    readonly stateRoot: string;
    readonly modelPort: ModelPort;
    /** 兜底模型口的读写；测试不关心模型连接时可不给。 */
    readonly modelConnection?: Pick<SecretModelPort, "view" | "save" | "clearKey">;
    readonly clock: {schedule(cb: () => void, ms: number): () => void; now(): number};
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

export interface CosmosAgentRuntime {
    readonly service: CosmosAgentService;
    readonly profilesReceiver: {
        published(handle: ContributionHandle): void;
        revoke(handle: ContributionHandle): void;
    };
    readonly toolsReceiver: {
        published(handle: ContributionHandle): void;
        revoke(handle: ContributionHandle): void;
    };
    readonly extensionsReceiver: {
        prepare(handle: ContributionHandle): void;
        published(handle: ContributionHandle): void;
        revoke(handle: ContributionHandle): Promise<void>;
    };
    stop(): Promise<void>;
}

export async function createCosmosAgentRuntime(options: CreateCosmosAgentRuntimeOptions): Promise<CosmosAgentRuntime> {
    const sessionsDir = join(options.stateRoot, "agent", "sessions");
    await mkdir(sessionsDir, {recursive: true, mode: 0o700});

    const memory = await createCosmosMemoryService(options.stateRoot);
    const store = createJsonlStore({root: sessionsDir});

    const profileHandles = new Map<string, ContributionHandle>();
    const toolHandles = new Map<string, ContributionHandle>();

    const resolveProfile = (key: string): AnyProfile | undefined => {
        const handle = profileHandles.get(key);
        if (handle !== undefined) {
            return handle.implementation() as AnyProfile;
        }
        return key === DEFAULT_RESEARCH_PROFILE.id ? DEFAULT_RESEARCH_PROFILE : undefined;
    };

    const resourcesFor = () => kernelResources(memory.sessionFiles);

    let sessionTable: SessionTable | null = null;

    const baseEnv: Omit<SessionEnv, "extensions"> = {
        store,
        profiles: {resolve: resolveProfile},
        models: options.modelPort,
        tools: {
            declarations: (): readonly ToolDeclaration[] =>
                [...toolHandles.values()].map((handle) => (handle.implementation() as ContributedToolProvider).declaration),
            create: async (id: string): Promise<ToolImplementation> => {
                const handle = toolHandles.get(id);
                if (handle === undefined) {
                    throw new Error(`未注册的工具：${id}`);
                }
                return (handle.implementation() as ContributedToolProvider).create();
            },
        },
        resources: resourcesFor,
        sessions: {
            get: async (id, issuer) => {
                if (sessionTable === null) throw new Error("SessionTable 未初始化");
                return sessionTable.view(id, issuer);
            },
        },
        clock: kernelSystemClock,
        approve: async () => ({verdict: "allow", by: "cosmos.default"}),
    };

    const host = createAgentHost(baseEnv);
    sessionTable = new SessionTable({
        host,
        clock: options.clock,
        beforeOpen: async () => undefined,
        report: options.report,
    });

    const service: CosmosAgentService = {
        host,
        sessions: sessionTable,
        memory,
        complete: (completeOptions: Parameters<Complete>[1] & {readonly role?: string}) => {
            const {role, ...rest} = completeOptions;
            const rolePort: ModelPort = role === undefined
                ? options.modelPort
                : {resolve: (query) => options.modelPort.resolve({...query, role})};
            return kernelComplete(
                {
                    models: rolePort,
                    resources: resourcesFor,
                    clock: kernelSystemClock,
                    profiles: {resolve: resolveProfile},
                },
                rest,
            );
        },
        resolveModel: (role?: string) => {
            const resolved = options.modelPort.resolve({
                settings: {model: null, effort: null, approvalMode: "ask", readOnly: false},
                purpose: "background",
                profile: DEFAULT_RESEARCH_PROFILE.id,
                ...(role === undefined ? {} : {role}),
            });
            return resolved.ok ? {ok: true, modelId: resolved.info.id} : {ok: false, code: resolved.code};
        },
        listSessions: async () => {
            const listed = await store.list();
            if (!listed.ok) return [];
            return listed.value.map((header) => ({
                id: header.id,
                profile: header.profile,
                createdAt: header.createdAt,
            }));
        },
        listProfiles: () => [DEFAULT_RESEARCH_PROFILE.id, ...profileHandles.keys()].sort(),
        modelConnection: options.modelConnection ?? {
            view: async () => ({configured: false, baseUrl: null, modelId: null, keyless: false, hasKey: false}),
            save: async () => {
                throw new Error("model connection is not available in this runtime");
            },
            clearKey: async () => undefined,
        },
    };

    return {
        service,
        profilesReceiver: {
            published(handle) {
                profileHandles.set(handle.id, handle);
                void host.profilesChanged([handle.id]);
            },
            revoke(handle) {
                if (profileHandles.get(handle.id) === handle) {
                    profileHandles.delete(handle.id);
                    void host.profilesChanged([handle.id]);
                }
            },
        },
        toolsReceiver: {
            published(handle) {
                toolHandles.set(handle.id, handle);
            },
            revoke(handle) {
                if (toolHandles.get(handle.id) === handle) {
                    toolHandles.delete(handle.id);
                }
            },
        },
        extensionsReceiver: {
            prepare(handle) {
                host.extensions.prepare({
                    id: handle.id,
                    plugin: handle.plugin,
                    declaration: handle.declaration as {dependsOn?: string[]; tags?: string[]; install?: "on-request"},
                    implementation: () => handle.implementation() as AnyExtension,
                });
            },
            published(handle) {
                host.extensions.published({
                    id: handle.id,
                    plugin: handle.plugin,
                    declaration: handle.declaration as {dependsOn?: string[]; tags?: string[]; install?: "on-request"},
                    implementation: () => handle.implementation() as AnyExtension,
                });
            },
            async revoke(handle) {
                await host.extensions.revoke({
                    id: handle.id,
                    plugin: handle.plugin,
                    declaration: handle.declaration as {dependsOn?: string[]; tags?: string[]; install?: "on-request"},
                    implementation: () => handle.implementation() as AnyExtension,
                }, "deactivated");
            },
        },
        async stop() {
            await sessionTable?.stop();
        },
    };
}

function createAgentRoutes(modelConnection: Pick<SecretModelPort, "view" | "save" | "clearKey">): Hono<{Bindings: HttpRouteEnv}> {
    const app = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);

    app.get("/model", async (c) => c.json(await modelConnection.view()));

    app.put("/model", async (c) => {
        const body = await readBody(c, AgentModelConnectionBodySchema);
        try {
            await modelConnection.save({
                baseUrl: body.baseUrl,
                modelId: body.modelId,
                ...(body.apiKey === undefined ? {} : {apiKey: body.apiKey}),
                ...(body.keyless === true ? {keyless: true} : {}),
            });
            return c.json(await modelConnection.view());
        } catch (error) {
            if (error instanceof Error && error.name === "InvalidConnectionError") {
                throw apiError(400, "invalid-connection", error.message);
            }
            throw error;
        }
    });

    app.post("/model/clear-key", async (c) => {
        await modelConnection.clearKey();
        return c.json(await modelConnection.view());
    });

    return app;
}

export const agentBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    contributionPoints: [agentProfilesPoint, agentToolsPoint, agentExtensionsPoint],
    entries: [defineEntry({
        id: "server",
        location: "server",
        dependencies: [
            {key: diagnosticsKey},
            {key: stateRootKey},
            {key: clockKey},
            {key: cosmosModelsKey, required: false},
            {key: cosmosSettingsKey},
            {key: cosmosSecretsKey},
            {key: cosmosNetworkKey},
        ],
        provides: [cosmosAgentKey],
        remoteProvides: [cosmosAgentContract],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        receives: [AGENT_PROFILES_POINT, AGENT_TOOLS_POINT, AGENT_EXTENSIONS_POINT],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const stateRoot = context.services.require(stateRootKey).path;
            const clock = context.services.require(clockKey);
            const models = await context.services.resolve(cosmosModelsKey);
            const secretModel = createSecretModelPort({
                settings: context.services.require(cosmosSettingsKey),
                secrets: context.services.require(cosmosSecretsKey),
                network: context.services.require(cosmosNetworkKey),
            });

            const runtime = await createCosmosAgentRuntime({
                stateRoot,
                modelPort: chainModelPorts(models.status === "resolved" ? models.instance.port() : null, secretModel.port),
                modelConnection: secretModel,
                clock,
                report: (code, message, data) => diagnostics.record({
                    level: "warn",
                    event: `cosmos.agent.${code}`,
                    message,
                    ...(data ? {data} : {}),
                    source: {plugin: descriptor.id},
                }),
            });

            context.scope.register({
                kind: "agent-runtime",
                label: `${descriptor.id} runtime`,
                value: runtime,
                release: (value) => value.stop(),
            });

            return {
                services: [provideService(cosmosAgentKey, runtime.service)],
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: createAgentRoutes(secretModel)}},
                receivers: {
                    [AGENT_PROFILES_POINT]: runtime.profilesReceiver,
                    [AGENT_TOOLS_POINT]: runtime.toolsReceiver,
                    [AGENT_EXTENSIONS_POINT]: runtime.extensionsReceiver,
                },
                remote: [provideRemote(cosmosAgentContract, () => ({
                    methods: {
                        listSessions: async (_input, ctx) => ctx.ok({sessions: [...await runtime.service.listSessions()]}),
                        listMemory: async ({dir}, ctx) => {
                            const res = await runtime.service.memory.list(dir ?? "");
                            if (!res.ok) {
                                switch (res.code) {
                                    case "invalid-address":
                                        return ctx.fail("invalid-address", {detail: res.detail});
                                    case "outside-root":
                                        return ctx.fail("outside-root", {detail: res.detail});
                                    case "not-found":
                                        return ctx.fail("not-found", {detail: res.detail});
                                    default:
                                        return ctx.fail("io-failed", {detail: res.detail});
                                }
                            }
                            return ctx.ok({entries: [...res.value]});
                        },
                        readMemory: async ({path}, ctx) => {
                            const res = await runtime.service.memory.read(path);
                            if (!res.ok) {
                                switch (res.code) {
                                    case "invalid-address":
                                        return ctx.fail("invalid-address", {detail: res.detail});
                                    case "outside-root":
                                        return ctx.fail("outside-root", {detail: res.detail});
                                    case "not-found":
                                        return ctx.fail("not-found", {detail: res.detail});
                                    case "not-a-file":
                                        return ctx.fail("not-a-file", {detail: res.detail});
                                    default:
                                        return ctx.fail("io-failed", {detail: res.detail});
                                }
                            }
                            return ctx.ok(res.value);
                        },
                        writeMemory: async ({path, content, expectedHash}, ctx) => {
                            const res = await runtime.service.memory.write(path, content, {expectedHash});
                            if (!res.ok) {
                                switch (res.code) {
                                    case "invalid-address":
                                        return ctx.fail("invalid-address", {detail: res.detail});
                                    case "outside-root":
                                        return ctx.fail("outside-root", {detail: res.detail});
                                    case "conflict":
                                        return ctx.fail("conflict", {detail: res.detail});
                                    case "permission-denied":
                                        return ctx.fail("permission-denied", {detail: res.detail});
                                    default:
                                        return ctx.fail("io-failed", {detail: res.detail});
                                }
                            }
                            return ctx.ok(res.value);
                        },
                    },
                }))],
            };
        },
    })],
};
