/**
 * 选模型浮层里“外部 Agent”那一块的数据（docs/specs/agent/external-sessions.md“选模型”）：由本机缓存的清单、检测状态与用户的开关算出，
 * 不起外部进程。纯函数。
 */

import type {ComposerEffortView, ComposerGroupView, ComposerIcon, ComposerModelView} from "@notnotype/nb-agent-ui";

import type {ExternalAgentRow} from "nbook/plugins/models/shared/contracts";
import type {TextResolver} from "nbook/shared/localized-text";

import {applyExternalModelSettings, externalModelKey, parseExternalModelKey} from "../shared/external-chats";
import type {ChatFailure, ChatFailureCode, CodexCatalog, CodexModel, CodexOverview, ExternalRuntime, RuntimePick} from "../shared/external-chats";
import type {ExternalModelsMap} from "../shared/settings";
import {agentText} from "../shared/text";

type Say = (key: Parameters<typeof agentText>[0], params?: Parameters<typeof agentText>[1]) => string;

/** 写成文字要的：文案、时刻的写法与此刻。 */
export interface ExternalTexts {
    readonly say: Say;
    readonly formatTime: (at: number) => string;
    readonly now: () => number;
}

/** 换一个模型、登录或等一等就能接着聊的失败：画成输入框上方的纸签。其余的只写在出错的那一轮里。 */
export const faultCodes: ReadonlySet<ChatFailureCode> = new Set<ChatFailureCode>([
    "not-installed", "invalid-path", "not-logged-in", "usage-limit", "model-unavailable", "tools-unavailable", "memory-not-isolated", "network", "start-failed",
]);

export {externalModelKey, parseExternalModelKey};
export const externalGroupId = (runtime: ExternalRuntime): string => `external:${runtime}`;

export function runtimeOfGroup(groupId: string): ExternalRuntime | null {
    return groupId === "external:codex" ? "codex" : groupId === "external:antigravity" ? "antigravity" : null;
}

/** 一个引擎此刻的样子，全部来自本机缓存与这个窗口问到过的结果。 */
export interface ExternalEngine {
    readonly runtime: ExternalRuntime;
    readonly name: string;
    readonly enabled: boolean;
    readonly failure: ChatFailure | null;
    readonly catalog: CodexCatalog | null;
    readonly overview: CodexOverview | null;
    /** 正在问。 */
    readonly loading: boolean;
    readonly loggingIn: boolean;
    /** 用户点过“去安装”、还没重新检测。 */
    readonly installing: boolean;
    readonly overrides: ExternalModelsMap;
}

export const PROVIDER_ICONS: Readonly<Record<ExternalRuntime, string>> = {codex: "openai-codex", antigravity: "google-antigravity"};

/** 装好了而且登录着：有了它就算“有模型”，不管额度剩多少。 */
export const engineConnected = (engine: ExternalEngine): boolean => (
    engine.enabled && engine.failure?.code !== "not-installed" && engine.failure?.code !== "invalid-path" && engine.failure?.code !== "not-logged-in"
    && (engine.overview !== null && engine.overview.account !== null || (engine.catalog?.models.length ?? 0) > 0)
);

/** 每一组限额都有一个窗口用满：哪个模型都发不出去。缓存里过了恢复时刻的不算。`resetsAt` 是最早能再用的时刻。 */
function exhausted(engine: ExternalEngine, now: number): {readonly resetsAt: number | null} | null {
    const past = (at: number | null | undefined): boolean => at != null && at <= now;
    if (engine.failure?.code === "usage-limit" && !past(engine.failure.resetsAt)) return {resetsAt: engine.failure.resetsAt ?? null};
    const usage = engine.overview?.usage;
    if (usage?.state !== "ready" || usage.limits.length === 0) return null;
    const waits = usage.limits.map((limit) => limit.windows.filter((window) => window.usedPercent >= 100 && !past(window.resetsAt)));
    if (waits.some((windows) => windows.length === 0)) return null;
    // 一组要等它用满的窗口都恢复；几组里最早恢复的那一组先能用。
    const resets = waits.map((windows) => (windows.some((window) => window.resetsAt === null) ? null : Math.max(...windows.map((window) => window.resetsAt!))));
    const known = resets.filter((at): at is number => at !== null);
    return {resetsAt: known.length === 0 ? null : Math.min(...known)};
}

/** 能选的模型；清单为空而账号连着的（用自己的服务商时）给一项“照引擎自己的配置”。 */
function modelsOf(engine: ExternalEngine, say: Say): readonly CodexModel[] {
    const catalog = engine.catalog ?? engine.overview?.catalog ?? null;
    if (catalog === null) return [];
    if (catalog.models.length === 0) {
        if (engine.overview?.account == null) return [];
        return [{id: "", name: catalog.configured.model ?? say("externalChats.picker.ownConfig", {agent: engine.name}), efforts: [], defaultEffort: null, isDefault: true}];
    }
    return applyExternalModelSettings(catalog, engine.overrides).models;
}

/** 一个模型键的来路图标：外部的是那个引擎，内置的取它所在的组。 */
export function originIcon(key: string, models: readonly ComposerModelView[], groups: readonly ComposerGroupView[]): ComposerIcon | undefined {
    const runtime = parseExternalModelKey(key)?.runtime;
    if (runtime !== undefined) return {kind: "key", set: "provider", key: PROVIDER_ICONS[runtime]};
    const groupId = models.find((model) => model.key === key)?.groupId;
    return groupId === undefined ? undefined : groups.find((group) => group.id === groupId)?.icon;
}

type Notice = NonNullable<ComposerGroupView["notice"]>;

/** 这一组挑不了模型时写什么、给哪一步；挑得了为 null。 */
export function engineNotice(engine: ExternalEngine, texts: ExternalTexts): Notice | null {
    const {say, formatTime} = texts;
    const agent = engine.name;
    const act = (id: "install" | "retry" | "login" | "usage" | "manage", label: "recheck" | typeof id = id): NonNullable<Notice["action"]> => ({id, label: say(`externalChats.picker.action.${label}`)});
    if (engine.loggingIn) return {text: say("externalChats.picker.loggingIn"), tone: "neutral"};
    if (engine.loading && engine.catalog === null) return {text: say("externalChats.picker.loading"), tone: "neutral"};
    const code = engine.failure?.code;
    if (code === "not-installed") {
        return engine.installing
            ? {text: say("externalChats.picker.installing"), tone: "neutral", action: act("retry", "recheck")}
            : {text: say("externalChats.picker.notInstalled", {agent}), tone: "warning", action: act("install")};
    }
    if (code === "invalid-path") return {text: say("externalChats.failure.invalid-path.title", {agent}), tone: "warning", action: act("manage")};
    if (code === "not-logged-in") return {text: say("externalChats.picker.notLoggedIn"), tone: "warning", action: act("login")};
    const full = exhausted(engine, texts.now());
    if (full !== null) {
        const text = full.resetsAt === null ? say("externalChats.picker.usedUp") : say("externalChats.picker.usedUpUntil", {time: formatTime(full.resetsAt)});
        return {text, tone: "warning", action: act("usage")};
    }
    if (engine.failure !== null) return {text: say(`externalChats.failure.${engine.failure.code}.title`, {agent}), tone: "warning", action: act("retry")};
    if (modelsOf(engine, say).length > 0) return null;
    // 清单取到过、只是都关着：重取没有用。
    if ((engine.catalog?.models.length ?? 0) > 0) return {text: say("externalChats.picker.allOff"), tone: "neutral", action: act("manage")};
    return {text: say("externalChats.picker.noCatalog"), tone: "neutral", action: act("retry")};
}

/** 停用的一家整组不出现。 */
export function externalGroups(engines: readonly ExternalEngine[], texts: ExternalTexts): ComposerGroupView[] {
    return engines.filter((engine) => engine.enabled).map((engine) => {
        const notice = engineNotice(engine, texts);
        return {
            id: externalGroupId(engine.runtime),
            name: engine.name,
            icon: {kind: "key" as const, set: "provider" as const, key: PROVIDER_ICONS[engine.runtime], fallback: engine.name},
            origin: "external" as const,
            ...(notice === null ? {} : {notice}),
        };
    });
}

const thinks = (model: CodexModel): boolean => model.efforts.some((effort) => effort !== "none");

/** 挑不了的那一家不列模型，理由在组里。上下文窗口官方没有给，不写。 */
export function externalModels(engines: readonly ExternalEngine[], texts: ExternalTexts): ComposerModelView[] {
    return engines
        .filter((engine) => engine.enabled && engineNotice(engine, texts) === null)
        .flatMap((engine) => modelsOf(engine, texts.say).map((model): ComposerModelView => ({
            key: externalModelKey(engine.runtime, model.id === "" ? null : model.id),
            label: model.name,
            supportsImages: model.supportsImages !== false,
            group: engine.name,
            groupId: externalGroupId(engine.runtime),
            contextWindow: null,
            reasoning: thinks(model),
            priceText: texts.say("externalChats.picker.included"),
        })));
}

/** 账号写成“ChatGPT Plus”这样的一行：套餐名里已经带着账号种类时不重复。 */
export function deriveCodexAccount(overview: CodexOverview | null, say: Say): {readonly email: string | null; readonly plan: string} | null {
    const value = overview?.account;
    if (value == null) return null;
    const plan = value.plan === null || value.plan === "unknown"
        ? null
        : value.plan.split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
    const kindText = say(`settingsPages.codex.accountKinds.${value.kind}`);
    const planIncludesKind = plan !== null && plan.toLowerCase().includes(kindText.toLowerCase());
    return {
        email: value.email,
        plan: planIncludesKind ? plan! : [kindText, plan].filter((part) => part !== null).join(" "),
    };
}

/** 接上模型面板里的一行：不看设置里的开关，没开的在开始聊时打开。 */
export function externalAgentRow(engine: ExternalEngine, text: TextResolver): ExternalAgentRow {
    const {failure} = engine;
    const row = {id: engine.runtime, name: engine.name, template: PROVIDER_ICONS[engine.runtime]};
    if (engine.loggingIn) return {...row, state: "signing-in", note: null};
    if (engine.loading) return {...row, state: "checking", note: null};
    if (failure?.code === "not-installed") return {...row, state: "missing", note: null};
    if (failure?.code === "not-logged-in") return {...row, state: "signed-out", note: null};
    if (failure !== null) return {...row, state: "problem", note: text.t(agentText(`externalChats.failure.${failure.code}.title`, {agent: engine.name}))};
    if (engineConnected({...engine, enabled: true})) return {...row, state: "ready", note: deriveCodexAccount(engine.overview, (name, params) => text.t(agentText(name, params)))?.plan ?? null};
    return {...row, state: engine.overview === null ? "unknown" : "signed-out", note: null};
}

/** 引擎说的 `none` 就是界面上的“关”。 */
export const effortToLevel = (effort: string): string => (effort === "none" ? "off" : effort);
export const levelToEffort = (level: string): string => (level === "off" ? "none" : level);

/** 外部模型的思考档换成选择器的状态；`chosen` 是这场对话明确选的档。 */
export function externalEffort(engine: ExternalEngine, picked: RuntimePick, chosen: string | null): ComposerEffortView {
    const catalog = engine.catalog === null ? null : applyExternalModelSettings(engine.catalog, engine.overrides);
    const model = catalog?.models.find(({id}) => id === picked.model);
    if (model === undefined || !thinks(model)) return {kind: "none", levels: [], canOff: false, verified: true, value: null, source: null, follow: null};
    const explicit = chosen !== null && model.efforts.includes(chosen);
    return {
        kind: "levels",
        levels: model.efforts.filter((effort) => effort !== "none"),
        canOff: model.efforts.includes("none"),
        verified: true,
        value: picked.effort === null ? null : effortToLevel(picked.effort),
        source: explicit ? "session" : picked.effort === null ? null : "model",
        follow: {source: "model", ...(model.defaultEffort === null ? {} : {value: effortToLevel(model.defaultEffort)})},
    };
}
