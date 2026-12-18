/**
 * `cosmos.agent` 公开合同：
 * - 进程内服务 `cosmosAgentKey`（封装 `AgentHost`、`SessionTable`、`complete` 与受限 `memory/` 文件夹服务）；
 * - 扩展贡献点 `agent.profiles`、`agent.tools`、`agent.extensions`；
 * - 远程合同 `cosmos.agent/agent`（会话列表与 `memory/` 目录读写）。
 */

import {Type} from "typebox";

import type {
    AgentHost,
    AnyExtension,
    AnyProfile,
    Complete,
    ToolDeclaration,
    ToolImplementation,
} from "@notnotype/nb-harness/kernel/contracts";
import type {SessionFiles} from "@notnotype/nb-harness/kit/files";
import type {SessionTable} from "@notnotype/nb-harness/kit/sessions";
import type {ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export const AGENT_PROFILES_POINT = "agent.profiles";
export const AGENT_TOOLS_POINT = "agent.tools";
export const AGENT_EXTENSIONS_POINT = "agent.extensions";

export const agentProfilesPoint: ContributionPointDefinition = {
    id: AGENT_PROFILES_POINT,
    implementation: "required",
    schema: Type.Object({
        title: Type.Optional(Type.String()),
        description: Type.Optional(Type.String()),
    }),
};

export const agentToolsPoint: ContributionPointDefinition = {
    id: AGENT_TOOLS_POINT,
    implementation: "required",
    schema: Type.Object({
        description: Type.Optional(Type.String()),
    }),
};

export const agentExtensionsPoint: ContributionPointDefinition = {
    id: AGENT_EXTENSIONS_POINT,
    implementation: "required",
    schema: Type.Object({
        dependsOn: Type.Optional(Type.Array(Type.String())),
        tags: Type.Optional(Type.Array(Type.String())),
        install: Type.Optional(Type.Literal("on-request")),
    }),
};

export interface ContributedToolProvider {
    readonly declaration: ToolDeclaration;
    readonly create: () => ToolImplementation | Promise<ToolImplementation>;
}

export type ContributedProfile = AnyProfile;
export type ContributedAgentExtension = AnyExtension;

export interface MemoryFileEntry {
    readonly path: string;
    readonly kind: "file" | "directory";
}

export type MemoryOpResult<T> =
    | {readonly ok: true; readonly value: T}
    | {readonly ok: false; readonly code: string; readonly detail: string};

export interface CosmosMemoryService {
    readonly rootDir: string;
    readonly sessionFiles: SessionFiles;
    list(relativeDir?: string): Promise<MemoryOpResult<readonly MemoryFileEntry[]>>;
    read(relativePath: string): Promise<MemoryOpResult<{readonly path: string; readonly content: string; readonly hash: string}>>;
    /**
     * `expectedHash` 是写入的条件：字符串表示文件仍是读到时的版本才写，`null` 表示文件还不存在才写，不给表示无条件覆盖。
     * 条件不成立返回 `conflict`。
     */
    write(relativePath: string, content: string, options?: {readonly expectedHash?: string | null; readonly createParents?: boolean}): Promise<MemoryOpResult<{readonly path: string; readonly hash: string}>>;
}

/** 兜底模型口的设置键与密钥引用；密钥永远只在 `cosmos.secrets` 里。 */
export const AGENT_MODEL_SETTING_KEY = "agent.model";
export const AGENT_MODEL_SECRET_REF = "sec_model_default";

export interface AgentModelConnection {
    readonly baseUrl: string;
    readonly modelId: string;
    /** 明文密钥只在写入时出现一次，之后只能看到 `hasKey`。 */
    readonly apiKey?: string;
    /** 本机无需认证的端点。 */
    readonly keyless?: boolean;
    readonly contextWindow?: number;
    readonly maxTokens?: number;
}

export interface AgentModelConnectionView {
    readonly configured: boolean;
    readonly baseUrl: string | null;
    readonly modelId: string | null;
    readonly keyless: boolean;
    readonly hasKey: boolean;
}

export const AgentModelConnectionBodySchema = Type.Object({
    baseUrl: Type.String({minLength: 1, maxLength: 512}),
    modelId: Type.String({minLength: 1, maxLength: 200}),
    apiKey: Type.Optional(Type.String({minLength: 1, maxLength: 1024})),
    keyless: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

export interface CosmosAgentService {
    readonly host: AgentHost;
    readonly sessions: SessionTable;
    readonly memory: CosmosMemoryService;
    readonly complete: (options: Parameters<Complete>[1] & {readonly role?: string}) => ReturnType<Complete>;
    /** 同步检查某个角色（或默认链路）当前能解析出的模型标识；不会发起网络请求。 */
    resolveModel?(role?: string): {readonly ok: true; readonly modelId: string} | {readonly ok: false; readonly code: string};
    listSessions(): Promise<readonly {readonly id: string; readonly profile: string; readonly createdAt: number}[]>;
    listProfiles(): readonly string[];
    /** `cosmos.models` 之外的兜底模型口：地址写设置，密钥写 `cosmos.secrets`。 */
    readonly modelConnection: {
        view(): Promise<AgentModelConnectionView>;
        save(connection: AgentModelConnection): Promise<void>;
        clearKey(): Promise<void>;
    };
}

export const cosmosAgentKey: ServiceKey<CosmosAgentService> = defineServiceKey<CosmosAgentService>("cosmos.agent/agent");

const ErrorDetailSchema = Type.Object({detail: Type.String()});

export const cosmosAgentContract = defineRemoteService({
    id: "cosmos.agent/agent",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        listSessions: {
            effect: "read",
            input: Type.Object({}),
            output: Type.Object({
                sessions: Type.Array(Type.Object({
                    id: Type.String(),
                    profile: Type.String(),
                    createdAt: Type.Number(),
                })),
            }),
            errors: {},
        },
        listMemory: {
            effect: "read",
            input: Type.Object({
                dir: Type.Optional(Type.String()),
            }),
            output: Type.Object({
                entries: Type.Array(Type.Object({
                    path: Type.String(),
                    kind: Type.Union([Type.Literal("file"), Type.Literal("directory")]),
                })),
            }),
            errors: {
                "invalid-address": ErrorDetailSchema,
                "outside-root": ErrorDetailSchema,
                "not-found": ErrorDetailSchema,
                "io-failed": ErrorDetailSchema,
            },
        },
        readMemory: {
            effect: "read",
            input: Type.Object({
                path: Type.String({minLength: 1}),
            }),
            output: Type.Object({
                path: Type.String(),
                content: Type.String(),
                hash: Type.String(),
            }),
            errors: {
                "invalid-address": ErrorDetailSchema,
                "outside-root": ErrorDetailSchema,
                "not-found": ErrorDetailSchema,
                "not-a-file": ErrorDetailSchema,
                "io-failed": ErrorDetailSchema,
            },
        },
        writeMemory: {
            effect: "write",
            input: Type.Object({
                path: Type.String({minLength: 1}),
                content: Type.String(),
                /** 同 `CosmosMemoryService.write`：`null` 表示仅当文件不存在时写。 */
                expectedHash: Type.Optional(Type.Union([Type.String(), Type.Null()])),
            }),
            output: Type.Object({
                path: Type.String(),
                hash: Type.String(),
            }),
            errors: {
                "invalid-address": ErrorDetailSchema,
                "outside-root": ErrorDetailSchema,
                conflict: ErrorDetailSchema,
                "permission-denied": ErrorDetailSchema,
                "io-failed": ErrorDetailSchema,
            },
        },
    },
});
