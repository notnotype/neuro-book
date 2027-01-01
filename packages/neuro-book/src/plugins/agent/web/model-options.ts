/**
 * 模型选择器与 agent 标签用的选项（docs/specs/ui/agent-conversation-view.md 的模型选择器）：由模型服务的快照与选用数据的行算出。
 * 纯函数，`web/plugin.ts` 在快照或行换了的时候调用。
 */

import type {ComposerGroupView, ComposerIcon, ComposerModelView} from "@notnotype/nb-agent-ui";
import type {TextRef} from "@notnotype/nb-ui/text";

import {builtinRoleDescriptionKey, builtinRoleNameKey, hasCredentials, modelsText, providerIconUrl, roleReference, splitReference} from "nbook/plugins/models/shared/contracts";
import type {ModelsSnapshot, SelectionRow, SnapshotProvider} from "nbook/plugins/models/shared/contracts";
import {roleIconClass} from "nbook/ui/role-icons";

import {agentText} from "../shared/text";
import type {RoleOption} from "./session-host";

/**
 * 服务商图标的引用：用户选的内置图标与模板的图标只放键，图标表在渲染时由图标解析端口取（表晚到时首字母换成图标）；上传的是
 * 状态根里的文件，按读取路由的地址；选了首字母或没有图标可用时画首字母块。同模板的两个实例各用自己的图标。
 */
export function providerIconRef(provider: Pick<SnapshotProvider, "template" | "name" | "icon">): ComposerIcon {
    const icon = provider.icon;
    if (icon === null) return {kind: "key", set: "provider", key: provider.template, fallback: provider.name};
    if (icon.kind === "builtin") return {kind: "key", set: "provider", key: icon.key, fallback: provider.name};
    if (icon.kind === "file") return {kind: "url", src: providerIconUrl(icon.name), fallback: provider.name};
    return {kind: "initial", text: Array.from(provider.name.trim())[0]?.toUpperCase() ?? "?"};
}

/** 这一家现在用不了的原因：没设置密钥，或要登录还没登录。用得了时没有。 */
function providerProblem(provider: SnapshotProvider): TextRef | undefined {
    if (provider.key.kind !== "login") return hasCredentials(provider) ? undefined : agentText("conversation.model.groupNoKey");
    if (provider.key.state === "signed-in") return undefined;
    return agentText(provider.key.state === "expired" ? "conversation.model.groupExpired" : "conversation.model.groupSignedOut");
}

/** 一个模型自己用不了的原因：服务商那边没有了、不知道窗口大小、发不了它要的请求。 */
const ROW_PROBLEMS = {ok: "conversation.model.rowUnusable", missing: "conversation.model.rowMissing", incomplete: "conversation.model.rowIncomplete", unsupported: "conversation.model.rowUnsupported"} as const;

type Resolve = (text: TextRef) => string;

/** 用户接的每一家都在，用不了的写明原因，不藏起来。 */
export function modelGroups(snapshot: ModelsSnapshot, t: Resolve): ComposerGroupView[] {
    return snapshot.providers.map((provider) => {
        const problem = providerProblem(provider);
        return {id: provider.id, name: provider.name, icon: providerIconRef(provider), ...(problem === undefined ? {} : {unavailable: t(problem)})};
    });
}

export function modelOptions(snapshot: ModelsSnapshot, rows: readonly SelectionRow[], t: Resolve): ComposerModelView[] {
    const names = new Map(snapshot.providers.map((provider) => [provider.id, provider.name] as const));
    const problems = new Map(snapshot.providers.map((provider) => [provider.id, providerProblem(provider)] as const));
    /** 整家的原因在前：同一家的每一行都一样，选择器据此只在组头写一次。 */
    const problemOf = (row: SelectionRow): TextRef | undefined => (row.usable ? undefined : problems.get(row.provider) ?? agentText(ROW_PROBLEMS[row.status]));
    const extras = (row: SelectionRow): Pick<ComposerModelView, "unavailable"> => {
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
    const key = builtinRoleNameKey(role);
    return key === null ? (role.name === "" ? role.id : role.name) : modelsText(key);
}

/** 用户写过说明的按用户写的，内置的有一句现成的；自己加的用途没写就没有。 */
function roleDescriptionOf(role: ModelsSnapshot["roles"][number]): RoleOption["description"] {
    const key = builtinRoleDescriptionKey(role);
    return key === null ? (role.description === "" ? undefined : role.description) : modelsText(key);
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

