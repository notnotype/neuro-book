/**
 * 模型选择器共用的纯映射函数（对话视图与行内写作轻舱共用）：由模型服务的快照与选用数据的行算出分组、模型、角色与思考档视图。
 * 纯函数，无插件运行时依赖（遵守 `architecture.test.ts` 的 `src/ui/` 规则）。
 */

import type {ComposerEffortView, ComposerGroupView, ComposerIcon, ComposerModelView, ComposerRoleView} from "@notnotype/nb-agent-ui";
import type {EffortSource, ModelReasoning} from "@notnotype/nb-harness/kernel/contracts";
import {roleReference, splitReference} from "@notnotype/nb-models/config";
import {hasCredentials} from "@notnotype/nb-models/contract";
import type {ModelRow, ModelsSnapshot, SnapshotProvider} from "@notnotype/nb-models/contract";
import {textRef} from "@notnotype/nb-ui/text";
import type {TextRef} from "@notnotype/nb-ui/text";

import {roleIconClass} from "nbook/ui/role-icons";

/** 选用数据的一行：模型目录行加上所属服务商实例 id。与 `nbook/plugins/models/shared/contracts` 的 `SelectionRow` 同形。 */
export interface PickerModelRow extends ModelRow {
    readonly provider: string;
}

/** 宿主从模型服务的快照映射来，界面文字按 `status` 取。 */
export interface RoleOption {
    readonly key: string;
    /** 角色 id（`key` 去掉 `role:` 前缀）。 */
    readonly id: string;
    /** 内置角色的名字是文字引用，按界面语言显示。 */
    readonly name: string | TextRef;
    readonly axis: "gradient" | "specialist";
    /** 是否内置角色：自建用途与内置重名时用于标出区分标签。 */
    readonly builtin?: boolean;
    readonly modelLabel: string | null;
    /** 非主力角色未单独选模型、自动跟随主力时为 true。 */
    readonly followingMain?: boolean;
    readonly status: "ok" | "unbound" | "unknown-model" | "no-credentials";
    readonly icon?: ComposerIcon;
    readonly modelIcon?: ComposerIcon;
    /** 角色的默认思考档（`off` 或档位）；没设为 null。 */
    readonly effort: string | null;
    /** 干什么用，一句话。 */
    readonly description?: string | TextRef;
}

type Resolve = (text: TextRef) => string;

const MODELS_NS = "nbook.models";
const AGENT_NS = "nbook.agent";
const defaultProviderIconUrl = (name: string): string => `/api/${MODELS_NS}/icons/${name}`;
const agentTextRef = (key: string): TextRef => textRef(key, undefined, AGENT_NS);
const modelsTextRef = (key: string): TextRef => textRef(key, undefined, MODELS_NS);

/**
 * 服务商图标的引用：用户选的内置图标与模板的图标只放键，图标表在渲染时由图标解析端口取（表晚到时首字母换成图标）；上传的是
 * 状态根里的文件，按读取路由的地址；选了首字母或没有图标可用时画首字母块。同模板的两个实例各用自己的图标。
 */
export function providerIconRef(provider: Pick<SnapshotProvider, "template" | "name" | "icon">): ComposerIcon {
    const icon = provider.icon;
    if (icon === null) return {kind: "key", set: "provider", key: provider.template, fallback: provider.name};
    if (icon.kind === "builtin") return {kind: "key", set: "provider", key: icon.key, fallback: provider.name};
    if (icon.kind === "file") return {kind: "url", src: defaultProviderIconUrl(icon.name), fallback: provider.name};
    return {kind: "initial", text: Array.from(provider.name.trim())[0]?.toUpperCase() ?? "?"};
}

/** 这一家现在用不了的原因：没设置密钥，或要登录还没登录。用得了时没有。 */
function providerProblem(provider: SnapshotProvider): TextRef | undefined {
    if (provider.key.kind !== "login") return hasCredentials(provider) ? undefined : agentTextRef("conversation.model.groupNoKey");
    if (provider.key.state === "signed-in") return undefined;
    return agentTextRef(provider.key.state === "expired" ? "conversation.model.groupExpired" : "conversation.model.groupSignedOut");
}

/** 一个模型自己用不了的原因：服务商那边没有了、不知道窗口大小、发不了它要的请求。 */
const ROW_PROBLEMS = {ok: "conversation.model.rowUnusable", missing: "conversation.model.rowMissing", incomplete: "conversation.model.rowIncomplete", unsupported: "conversation.model.rowUnsupported"} as const;

/** 用户接的每一家都在，用不了的写明原因，不藏起来。 */
export function modelGroups(snapshot: ModelsSnapshot, t: Resolve): ComposerGroupView[] {
    return snapshot.providers.map((provider) => {
        const problem = providerProblem(provider);
        return {id: provider.id, name: provider.name, icon: providerIconRef(provider), ...(problem === undefined ? {} : {unavailable: t(problem)})};
    });
}

export function modelOptions(snapshot: ModelsSnapshot, rows: readonly PickerModelRow[], t: Resolve): ComposerModelView[] {
    const names = new Map(snapshot.providers.map((provider) => [provider.id, provider.name] as const));
    const problems = new Map(snapshot.providers.map((provider) => [provider.id, providerProblem(provider)] as const));
    /** 整家的原因在前：同一家的每一行都一样，选择器据此只在组头写一次。 */
    const problemOf = (row: PickerModelRow): TextRef | undefined => (row.usable ? undefined : problems.get(row.provider) ?? agentTextRef(ROW_PROBLEMS[row.status]));
    const extras = (row: PickerModelRow): Pick<ComposerModelView, "unavailable"> => {
        const problem = problemOf(row);
        return problem === undefined ? {} : {unavailable: t(problem)};
    };
    return rows.map((row) => ({
        key: `${row.provider}/${row.id}`,
        label: row.name,
        supportsImages: row.vision,
        group: names.get(row.provider) ?? row.provider,
        groupId: row.provider,
        contextWindow: row.contextWindow,
        reasoning: row.reasoning,
        price: row.price === null ? null : {input: row.price[0], output: row.price[1]},
        ...extras(row),
    }));
}

function roleNameOf(role: ModelsSnapshot["roles"][number]): RoleOption["name"] {
    if (role.name === "" && role.builtin) return modelsTextRef(`roles.builtin.${role.id}.name`);
    return role.name === "" ? role.id : role.name;
}

/** 用户写过说明的按用户写的，内置的有一句现成的；自己加的用途没写就没有。 */
function roleDescriptionOf(role: ModelsSnapshot["roles"][number]): RoleOption["description"] {
    if (role.description === "" && role.builtin) return modelsTextRef(`roles.builtin.${role.id}.description`);
    return role.description === "" ? undefined : role.description;
}

export function roleOptions(snapshot: ModelsSnapshot, lookup: ReadonlyMap<string, {readonly name: string} | null>): RoleOption[] {
    const providers = new Map(snapshot.providers.map((provider) => [provider.id, provider] as const));
    const mainRole = snapshot.roles.find((role) => role.id === "main") ?? null;
    const mainBound = mainRole === null || mainRole.model === null ? null : splitReference(mainRole.model);
    const mainProvider = mainBound === null ? undefined : providers.get(mainBound.provider);
    const mainModelLabel = mainRole === null || mainRole.model === null ? null : lookup.get(mainRole.model)?.name ?? mainRole.model;
    return snapshot.roles.map((role) => {
        const followingMain = role.id !== "main" && role.model === null;
        const bound = role.model === null ? null : splitReference(role.model);
        const provider = followingMain ? mainProvider : bound === null ? undefined : providers.get(bound.provider);
        const description = roleDescriptionOf(role);
        return {
            key: roleReference(role.id),
            id: role.id,
            name: roleNameOf(role),
            axis: role.axis,
            builtin: role.builtin,
            modelLabel: followingMain ? mainModelLabel : role.model === null ? null : lookup.get(role.model)?.name ?? role.model,
            ...(followingMain ? {followingMain: true} : {}),
            status: role.status,
            icon: {kind: "class", name: roleIconClass(role.id, role.icon)},
            ...(provider === undefined ? {} : {modelIcon: providerIconRef(provider)}),
            effort: followingMain ? (mainRole?.effort ?? null) : role.effort,
            ...(description === undefined ? {} : {description}),
        };
    });
}

/** 选择器里思考档的状态：能力、夹取后的有效档与来源由内核按这次解析算好，这里只翻成视图。 */
export function effortViewFor(reasoning: ModelReasoning, effective: string | null, source: EffortSource | null, follow: ComposerEffortView["follow"]): ComposerEffortView {
    if (reasoning.kind !== "levels") return {kind: reasoning.kind, levels: [], canOff: false, verified: true, value: null, source: null, follow: null};
    return {kind: "levels", levels: [...reasoning.levels], canOff: reasoning.off === "disable", verified: reasoning.verified, value: effective, source, follow};
}

/**
 * “用默认”会回到哪里：内核这次解析走的角色设了默认档时是它，否则是模型自己的默认。
 */
export function followOf(model: {readonly role?: string | null; readonly defaultEffort?: string | null}, roles: readonly ComposerRoleView[]): ComposerEffortView["follow"] {
    if (model.role !== undefined && model.role !== null && model.defaultEffort !== undefined && model.defaultEffort !== null) {
        const matched = roles.find((item) => item.key === roleReference(model.role!));
        // 非主力角色未绑定、实际跟随主力时，思考档来源于主力。
        const effective = matched?.followingMain ? roles.find((item) => item.key === roleReference("main")) ?? matched : matched;
        return {source: "role", name: effective?.name ?? model.role};
    }
    return {source: "model"};
}
