/**
 * 模型用不了或发话遇到凭据/额度故障时的内嵌眉区（docs/specs/agent/conversation.md 输出 42）：按会话的解析失败、运行时错误与模型服务的快照，
 * 定出哪条提示、一步修复按钮去哪里。宿主组上下文与处理按钮时用同一份输入调它，按钮去的地方与眉区写的一致。
 */

import type {Cause} from "@notnotype/nb-agent-ui";

import {PROVIDERS_SECTION, ROLES_SECTION, splitReference} from "nbook/plugins/models/shared/contracts";
import type {TextResolver} from "nbook/shared/localized-text";

import {agentText} from "../shared/text";

/** 解析失败的码对应的原因；没有更具体的提示时标题写它。 */
export const MODEL_KEYS = {
    "no-model": "conversation.model.none",
    "no-credentials": "conversation.model.noCredentials",
    "unknown-model": "conversation.model.unknown",
    "role-unbound": "conversation.model.roleUnbound",
} as const;

/** 会话快照里 `model` 的失败分支（harness/runtime.md 输出 77）：走到的角色、卡住的服务商是端口给了才有。 */
export interface ModelFailure {
    readonly code: string;
    readonly role?: string;
    readonly provider?: string;
}

export interface ModelNoticeProvider {
    readonly id: string;
    readonly name: string;
    /** 靠登录而不是密钥（用 ChatGPT 登录，models/service.md 输出 33）。 */
    readonly signIn?: boolean;
    /** 登录型服务商的当前状态；`expired` 时直白提示“登录已过期”。 */
    readonly loginState?: "signed-out" | "pending" | "signed-in" | "expired";
    /** 服务商连接摘要（密钥、地址或认证输入改变即变）。 */
    readonly connection?: string;
}

export interface ModelNoticeInput {
    /** 有没有会话：没有时只判“一家服务商都没有”，别的要建了会话才知道选中了什么。 */
    readonly session: boolean;
    /** 会话的模型解析失败的结果；解析成功或还不知道时为 null。 */
    readonly failure: ModelFailure | null;
    /** 模型服务快照里的服务商；还没读到、模型服务不在时为 null。 */
    readonly providers: readonly ModelNoticeProvider[] | null;
    /** 角色 id 对应的显示名；查不到为 null。 */
    readonly roleName: (role: string) => string | null;
    readonly profileName: string;
    /** 会话直接选的模型的显示名；选的是角色、跟随默认时为 null。 */
    readonly modelName: string | null;
    /** 当前尝试解析的具体模型引用（`<服务商>/<模型>`）：直接选的模型，或所走角色绑着的模型；用于区分模型已停用与服务商已移除。 */
    readonly targetReference?: string | null;
    /** 按引用查模型行（含已停用的行）；未读到时为 undefined，不存在时为 null。 */
    readonly lookupModel?: (reference: string) => {readonly name: string; readonly enabled: boolean; readonly status: string} | null | undefined;
    readonly text: TextResolver;
}

export interface ModelNotice {
    readonly tone?: "warning" | "danger";
    readonly title: string;
    readonly message: string;
    readonly icon: string;
    readonly action: {readonly id: string; readonly label: string};
    /**
     * 按钮打开设置到哪里（settings/settings-window.md 输出 15 的 `section`、`focus` 与 `layer`）。模型的两页只在用户标签下可用：
     * 窗口上次停在“本作品”时不带 `layer` 会落在不可用的说明上，`focus` 也等不到页面，所以都带 `layer: "user"`。
     */
    readonly target: {readonly section: string; readonly focus?: string; readonly layer: "user"};
    /** 模型已停用时可就地一步重新启用的引用（`<服务商>/<模型>`）。 */
    readonly enableReference?: string;
    /** 运行时凭据或额度故障在外部充值、配额恢复或放行权限后，供用户就地解除眉区并解锁发送/继续的次要动作。 */
    readonly dismissAction?: {readonly id: string; readonly label: string};
}

/** 没有服务商时的动作：宿主在当前对话位置打开接上模型的面板（conversation.md 输出 79）；宿主没给这条路时去设置。 */
export const CONNECT_MODEL_ACTION = "connect-model";
/** 模型已停用时的动作：宿主直接将该模型重新启用，无需打开设置窗口。 */
export const ENABLE_MODEL_ACTION = "enable-model";
/** 运行时故障在外部处理完毕后的动作：宿主将本轮错误标记为已确认解除，立即收起眉区并放行发送与继续。 */
export const DISMISS_FAULT_ACTION = "dismiss-fault";

/** 按顺序取第一条符合的模型配置故障提示；不用出提示时为 null。 */
export function modelNotice(input: ModelNoticeInput): ModelNotice | null {
    const t = (key: Parameters<typeof agentText>[0], params?: Readonly<Record<string, string>>): string => input.text.t(agentText(key, params));
    const {failure} = input;
    // 一家服务商都没有时，选中了什么都一样走不通：先接上模型。
    if (input.providers !== null && input.providers.length === 0 && (!input.session || failure !== null)) {
        return {
            title: t("conversation.notice.noProvider.title"),
            message: t("conversation.notice.noProvider.body"),
            icon: "i-lucide-plug-zap",
            action: {id: CONNECT_MODEL_ACTION, label: t("conversation.notice.noProvider.action")},
            target: {section: PROVIDERS_SECTION, focus: "add", layer: "user"},
        };
    }
    if (!input.session || failure === null) return null;
    if (failure.code === "role-unbound" && failure.role !== undefined) {
        const role = input.roleName(failure.role) ?? failure.role;
        return {
            title: t("conversation.notice.roleUnbound.title", {role}),
            message: t("conversation.notice.roleUnbound.body", {role, profile: input.profileName}),
            icon: "i-lucide-link-2-off",
            action: {id: "bind-role", label: t("conversation.notice.roleUnbound.action")},
            target: {section: ROLES_SECTION, focus: failure.role, layer: "user"},
        };
    }
    if (failure.code === "no-credentials" && failure.provider !== undefined) {
        const providerId = failure.provider;
        const found = input.providers?.find((candidate) => candidate.id === providerId);
        const provider = found?.name ?? providerId;
        const role = failure.role === undefined ? null : input.roleName(failure.role) ?? failure.role;
        const expired = found?.signIn === true && found.loginState === "expired";
        // 登录型服务商没有密钥可设：卡上说登录或重新登录，按钮打开的那一页把焦点交给登录按钮（models/settings-pages.md 输出 18）。
        const keys = expired
            ? {title: "conversation.notice.signInExpired.title", bodyRole: "conversation.notice.signInExpired.bodyRole", bodyModel: "conversation.notice.signInExpired.bodyModel", action: "conversation.notice.signInExpired.action"} as const
            : found?.signIn === true
                ? {title: "conversation.notice.signIn.title", bodyRole: "conversation.notice.signIn.bodyRole", bodyModel: "conversation.notice.signIn.bodyModel", action: "conversation.notice.signIn.action"} as const
                : {title: "conversation.notice.noCredentials.title", bodyRole: "conversation.notice.noCredentials.bodyRole", bodyModel: "conversation.notice.noCredentials.bodyModel", action: "conversation.notice.noCredentials.action"} as const;
        const message = role !== null
            ? t(keys.bodyRole, {role, provider})
            : input.modelName === null ? "" : t(keys.bodyModel, {model: input.modelName, provider});
        return {
            ...(expired ? {tone: "danger" as const} : {}),
            title: t(keys.title, {provider}),
            message,
            icon: found?.signIn === true ? "i-lucide-log-in" : "i-lucide-key-round",
            action: found?.signIn === true ? {id: "sign-in", label: t(keys.action)} : {id: "set-key", label: t(keys.action)},
            target: {section: PROVIDERS_SECTION, focus: providerId, layer: "user"},
        };
    }
    if (failure.code === "unknown-model") {
        const ref = input.targetReference ?? null;
        const split = ref === null ? null : splitReference(ref);
        const looked = ref === null ? undefined : input.lookupModel?.(ref);
        if (ref !== null && looked !== null && looked !== undefined && !looked.enabled && looked.status === "ok") {
            const model = looked.name || input.modelName || ref;
            return {
                title: t("conversation.notice.modelDisabled.title", {model}),
                message: t("conversation.notice.modelDisabled.body"),
                icon: "i-lucide-ban",
                action: {id: ENABLE_MODEL_ACTION, label: t("conversation.notice.modelDisabled.action")},
                target: {section: PROVIDERS_SECTION, ...(split === null ? {} : {focus: split.provider}), layer: "user"},
                enableReference: ref,
            };
        }
        if (split !== null && input.providers !== null && input.providers.length > 0 && !input.providers.some((candidate) => candidate.id === split.provider)) {
            return {
                tone: "danger",
                title: t("conversation.notice.providerRemoved.title", {provider: split.provider}),
                message: t("conversation.notice.providerRemoved.body"),
                icon: "i-lucide-circle-alert",
                action: {id: "open-settings", label: t("conversation.notice.providerRemoved.action")},
                target: {section: PROVIDERS_SECTION, layer: "user"},
            };
        }
    }
    return {
        title: t(MODEL_KEYS[failure.code as keyof typeof MODEL_KEYS] ?? MODEL_KEYS["no-model"]),
        message: "",
        icon: "i-lucide-circle-alert",
        action: {id: "open-settings", label: t("conversation.openSettings")},
        target: {section: PROVIDERS_SECTION, layer: "user"},
    };
}

export interface RuntimeModelFaultInput {
    readonly cause: Cause;
    /** 当前会话解析到的模型引用（`<服务商>/<模型>`）；未知时为 null。 */
    readonly modelId: string | null;
    readonly providers: readonly ModelNoticeProvider[] | null;
    readonly text: TextResolver;
}

/**
 * 发话后在对话轮次中遇到的模型凭据或额度故障（`auth` 密钥被拒/登录过期、`quota` 额度或余额用完）：
 * 网络抖动、5xx 与限流重试仍按普通运行错误可重试处理，不归为模型故障眉区。
 */
export function runtimeModelFault(input: RuntimeModelFaultInput): ModelNotice | null {
    const {cause} = input;
    if (cause.kind !== "auth" && cause.kind !== "quota") return null;
    const t = (key: Parameters<typeof agentText>[0], params?: Readonly<Record<string, string>>): string => input.text.t(agentText(key, params));
    const split = input.modelId === null ? null : splitReference(input.modelId);
    const found = split === null ? undefined : input.providers?.find((candidate) => candidate.id === split.provider);
    const providerName = found?.name ?? split?.provider ?? "";
    const target = {section: PROVIDERS_SECTION, ...(split === null ? {} : {focus: split.provider}), layer: "user" as const};

    const dismissAction = {id: DISMISS_FAULT_ACTION, label: t("conversation.notice.dismissFault")};

    if (cause.kind === "auth") {
        if (found?.signIn === true) {
            const provider = providerName || "ChatGPT";
            return {
                tone: "danger",
                title: t("conversation.notice.signInExpired.title", {provider}),
                message: t("conversation.notice.signInExpired.runtimeBody"),
                icon: "i-lucide-log-in",
                action: {id: "sign-in", label: t("conversation.notice.signInExpired.action")},
                dismissAction,
                target,
            };
        }
        const title = providerName !== "" && cause.status !== undefined
            ? t("conversation.notice.keyRejected.titleStatus", {provider: providerName, status: String(cause.status)})
            : providerName !== ""
                ? t("conversation.notice.keyRejected.title", {provider: providerName})
                : t("conversation.notice.keyRejected.titleGeneric");
        return {
            tone: "danger",
            title,
            message: t("conversation.notice.keyRejected.body"),
            icon: "i-lucide-key-round",
            action: {id: "set-key", label: t("conversation.notice.keyRejected.action")},
            dismissAction,
            target,
        };
    }

    const title = providerName !== ""
        ? t("conversation.notice.quotaExhausted.title", {provider: providerName})
        : t("conversation.notice.quotaExhausted.titleGeneric");
    return {
        title,
        message: t("conversation.notice.quotaExhausted.body"),
        icon: "i-lucide-gauge",
        action: {id: "check-provider", label: t("conversation.notice.quotaExhausted.action")},
        dismissAction,
        target,
    };
}
