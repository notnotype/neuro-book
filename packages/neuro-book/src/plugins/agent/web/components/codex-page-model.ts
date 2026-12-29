/**
 * `CodexPage.vue` 的纯视图数据派生与模型清单筛选辅助模块：
 * - 7 态头部状态圆点与错误说明推导；
 * - 账号套餐格式化与官方安装命令选择；
 * - 模型清单能力富化、标星键、单模型覆盖合并与多维筛选。
 */

import type {FilterBarOption, SelectOption} from "@notnotype/nb-ui/components";

import type {ChatFailure, CodexModel, CodexOverview, ExternalRuntime} from "../../shared/external-chats";
import type {ExternalModelsMap, ExternalModelSetting} from "../../shared/settings";
import {externalModelKey} from "../external-models";
import type {useAgentPageText} from "../text";

export type AgentPageTranslate = ReturnType<typeof useAgentPageText>;
export type ModelFilter = "all" | "reasoning" | "vision" | "enabled" | "starred" | "no_vision";

export interface CodexStatusInfo {
    readonly tone: "ok" | "warning" | "danger" | "muted";
    readonly text: string;
}

export interface EnrichedCodexModelRow {
    readonly model: CodexModel;
    readonly enabled: boolean;
    readonly starred: boolean;
    readonly reasoning: boolean;
    readonly vision: boolean;
    readonly explicitVision: boolean;
    readonly explicitNoVision: boolean;
    readonly effortValue: string;
    readonly effortOptions: SelectOption[];
}

export function deriveCodexStatusInfo(input: {
    readonly runtimeEnabled: boolean;
    readonly unreachable: string | null;
    readonly overview: CodexOverview | null;
    readonly loading: boolean;
    readonly failure: ChatFailure | null;
    readonly maxUsedPercent: number | null;
    readonly rawModelsCount: number;
    readonly agentName: string;
    readonly text: AgentPageTranslate;
}): CodexStatusInfo {
    const {text} = input;
    if (!input.runtimeEnabled) {
        return {tone: "muted", text: text("settingsPages.codex.status.disabled")};
    }
    if (input.unreachable !== null) {
        return {tone: "danger", text: text("settingsPages.codex.unavailable")};
    }
    if (input.overview === null) {
        return input.loading
            ? {tone: "muted", text: text("settingsPages.codex.status.checking")}
            : {tone: "danger", text: text("settingsPages.codex.unavailable")};
    }
    if (input.failure !== null) {
        switch (input.failure.code) {
            case "not-installed":
                return {tone: "danger", text: text("settingsPages.codex.status.notInstalled")};
            case "invalid-path":
                return {tone: "danger", text: text("settingsPages.codex.status.invalidPath", {agent: input.agentName})};
            case "not-logged-in": {
                const detail = input.failure.detail ?? "";
                const expired = /expir|invalid.*token|revok/iu.test(detail);
                return expired
                    ? {tone: "danger", text: text("settingsPages.codex.status.expired")}
                    : {tone: "warning", text: text("settingsPages.codex.status.notLoggedIn")};
            }
            case "usage-limit":
                return {tone: "danger", text: text("settingsPages.codex.status.quotaExhausted")};
            case "start-failed":
                return {tone: "danger", text: text("settingsPages.codex.status.startFailed")};
            default:
                return {tone: "danger", text: text(`externalChats.failure.${input.failure.code}.title`, {agent: input.agentName})};
        }
    }
    if (input.maxUsedPercent !== null && input.maxUsedPercent >= 100) {
        return {tone: "danger", text: text("settingsPages.codex.status.quotaExhausted")};
    }
    if (input.rawModelsCount === 0 && input.overview.account?.kind !== "other") {
        return {tone: "warning", text: text("settingsPages.codex.status.catalogFailed")};
    }
    return {tone: "ok", text: text("settingsPages.codex.status.ready")};
}

export function deriveCodexProblemNotice(input: {
    readonly unreachable: string | null;
    readonly failure: ChatFailure | null;
    readonly agentName: string;
    readonly loginCommand: string;
    readonly text: AgentPageTranslate;
}): string | null {
    if (input.unreachable !== null) {
        return input.text("settingsPages.codex.unreachable", {code: input.unreachable});
    }
    const f = input.failure;
    if (f === null || f.code === "not-installed" || f.code === "not-logged-in") return null;
    return input.text(`externalChats.failure.${f.code}.message`, {agent: input.agentName, loginCommand: input.loginCommand});
}

export function deriveCodexAccount(
    overview: CodexOverview | null,
    text: AgentPageTranslate,
): {readonly email: string | null; readonly plan: string} | null {
    const value = overview?.account;
    if (value == null) return null;
    const plan = value.plan === null || value.plan === "unknown"
        ? null
        : value.plan.split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
    const kindText = text(`settingsPages.codex.accountKinds.${value.kind}`);
    const planIncludesKind = plan !== null && plan.toLowerCase().includes(kindText.toLowerCase());
    return {
        email: value.email,
        plan: planIncludesKind ? plan! : [kindText, plan].filter((part) => part !== null).join(" "),
    };
}

export function installCommandForRuntime(runtime: ExternalRuntime): string | null {
    if (runtime === "codex") return "npm i -g @openai/codex";
    const isMac = typeof navigator !== "undefined" && /Mac/iu.test(navigator.userAgent || navigator.platform || "");
    return isMac ? "brew install --cask antigravity" : null;
}

export function starKeyOfExternalModel(runtime: ExternalRuntime, modelId: string): string {
    return externalModelKey(runtime, modelId);
}

export function effectiveModelEffort(model: CodexModel, overrides: ExternalModelsMap): string {
    const preferred = overrides[model.id]?.defaultEffort;
    if (preferred !== undefined && preferred !== "" && model.efforts.includes(preferred)) return preferred;
    if (model.defaultEffort !== null && model.efforts.includes(model.defaultEffort)) return model.defaultEffort;
    return model.efforts[0] ?? "";
}

export function mergeExternalModelSetting(
    currentMap: ExternalModelsMap,
    modelId: string,
    patch: Partial<ExternalModelSetting>,
): Record<string, ExternalModelSetting> {
    const existing = currentMap[modelId] ?? {};
    const merged: ExternalModelSetting = {
        ...(existing.enabled === undefined ? {} : {enabled: existing.enabled}),
        ...(existing.defaultEffort === undefined ? {} : {defaultEffort: existing.defaultEffort}),
        ...patch,
    };
    const nextMap: Record<string, ExternalModelSetting> = {...currentMap};
    if (merged.enabled !== false && (merged.defaultEffort === undefined || merged.defaultEffort === "")) {
        delete nextMap[modelId];
    } else {
        nextMap[modelId] = {
            ...(merged.enabled === false ? {enabled: false} : {}),
            ...(merged.defaultEffort !== undefined && merged.defaultEffort !== "" ? {defaultEffort: merged.defaultEffort} : {}),
        };
    }
    return nextMap;
}

export function enrichCodexModels(input: {
    readonly models: readonly CodexModel[];
    readonly overrides: ExternalModelsMap;
    readonly isStarred: (modelId: string) => boolean;
    readonly levelName: (level: string) => string;
    readonly text: AgentPageTranslate;
}): readonly EnrichedCodexModelRow[] {
    return input.models.map((model) => {
        const enabled = input.overrides[model.id]?.enabled !== false;
        const starred = input.isStarred(model.id);
        const reasoning = model.efforts.length > 0;
        const vision = model.supportsImages !== false;
        const effortOptions: SelectOption[] = model.efforts.map((lv) => ({
            value: lv,
            label: input.text("settingsPages.codex.catalog.effortPrefix", {level: input.levelName(lv)}),
        }));
        return {
            model,
            enabled,
            starred,
            reasoning,
            vision,
            explicitVision: model.supportsImages === true,
            explicitNoVision: model.supportsImages === false,
            effortValue: effectiveModelEffort(model, input.overrides),
            effortOptions,
        };
    });
}

export function buildCodexFilterOptions(
    list: readonly EnrichedCodexModelRow[],
    text: AgentPageTranslate,
): FilterBarOption[] {
    return [
        {value: "all", label: text("settingsPages.codex.catalog.filters.all"), iconClass: "i-lucide-layout-grid", count: list.length},
        {value: "reasoning", label: text("settingsPages.codex.catalog.filters.reasoning"), iconClass: "i-lucide-brain", count: list.filter((r) => r.reasoning).length},
        {value: "vision", label: text("settingsPages.codex.catalog.filters.vision"), iconClass: "i-lucide-eye", count: list.filter((r) => r.vision).length},
        {value: "enabled", label: text("settingsPages.codex.catalog.filters.enabled"), iconClass: "i-lucide-check", count: list.filter((r) => r.enabled).length},
        {value: "starred", label: text("settingsPages.codex.catalog.filters.starred"), iconClass: "i-lucide-star", count: list.filter((r) => r.starred).length},
        {value: "no_vision", label: text("settingsPages.codex.catalog.filters.noVision"), iconClass: "i-lucide-image-off", count: list.filter((r) => r.explicitNoVision).length},
    ];
}

export function filterCodexModels(
    list: readonly EnrichedCodexModelRow[],
    filter: ModelFilter,
    query: string,
): readonly EnrichedCodexModelRow[] {
    const q = query.trim().toLowerCase();
    return list.filter((row) => {
        if (q !== "" && !row.model.name.toLowerCase().includes(q) && !row.model.id.toLowerCase().includes(q)) return false;
        if (filter === "reasoning") return row.reasoning;
        if (filter === "vision") return row.vision;
        if (filter === "enabled") return row.enabled;
        if (filter === "starred") return row.starred;
        if (filter === "no_vision") return row.explicitNoVision;
        return true;
    });
}
