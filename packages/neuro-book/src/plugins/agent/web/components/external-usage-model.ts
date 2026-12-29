/**
 * `ExternalUsagePage.vue` 的纯视图数据转换辅助模块：
 * - 240° 环形仪表弧长与偏移计算；
 * - 双家外部 Agent 用量卡片视图模型（圆环 / 多模型组进度条 / 按量计费 / 失败 / 加载 / 引导动作）；
 * - 常驻左栏本机程序条目与顶栏一眼结论汇总。
 */

import type {TextPort} from "@notnotype/nb-ui/text-port";

import {applyExternalModelSettings} from "../../shared/external-chats";
import type {CodexOverview, CodexUsageWindow, ExternalAccountKind, ExternalRuntime} from "../../shared/external-chats";
import type {ExternalModelsMap} from "../../shared/settings";
import type {CodexStatus} from "../codex-status";
import {resetIn, windowName} from "../codex-usage-text";
import {EXTERNAL_RUNTIME_META} from "../external-chats";
import {maxUsedPercentOf} from "../external-quota-status";
import type {useAgentPageText} from "../text";
import type {ExternalRailProgramItem} from "./ExternalAgentRail.vue";

type AgentPageTranslate = ReturnType<typeof useAgentPageText>;

// 240° 环形仪表参数（r=32，周长约 201.06，240° 弧长约 134.04）
export const DIAL_RADIUS = 32;
export const DIAL_CIRC = 2 * Math.PI * DIAL_RADIUS;
export const DIAL_ARC = (DIAL_CIRC * 240) / 360;

export function dialDashOffset(percent: number): number {
    const clamped = Math.min(100, Math.max(0, percent));
    return DIAL_ARC * (1 - clamped / 100);
}

export function windowToneOf(percent: number): "normal" | "warning" | "danger" {
    if (percent >= 100) return "danger";
    if (percent >= 80) return "warning";
    return "normal";
}

export interface FormattedUsageWindow {
    readonly label: string;
    readonly percent: number;
    readonly tone: "normal" | "warning" | "danger";
    readonly reset: string;
}

export function formatUsageWindow(win: CodexUsageWindow, port: TextPort, nowMs: number): FormattedUsageWindow {
    const pct = Math.round(Math.min(100, Math.max(0, win.usedPercent)));
    return {
        label: port.t(windowName(win.minutes)),
        percent: pct,
        tone: windowToneOf(pct),
        reset: win.resetsAt === null ? "" : port.t(resetIn(win.resetsAt, nowMs)),
    };
}

export function formatExternalPlan(overview: CodexOverview | null, text: AgentPageTranslate): string {
    const account = overview?.account ?? null;
    if (account === null) return "";
    const rawPlan = account.plan === null || account.plan === "unknown"
        ? null
        : account.plan.split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
    const kindKey: Record<ExternalAccountKind, Parameters<AgentPageTranslate>[0]> = {
        "chatgpt": "settingsPages.codex.accountKinds.chatgpt",
        "google": "settingsPages.codex.accountKinds.google",
        "gcp": "settingsPages.codex.accountKinds.gcp",
        "api-key": "settingsPages.codex.accountKinds.api-key",
        "other": "settingsPages.codex.accountKinds.other",
    };
    const kindLabel = text(kindKey[account.kind]);
    if (rawPlan !== null && rawPlan.toLowerCase().includes(kindLabel.toLowerCase())) return rawPlan;
    return [kindLabel, rawPlan].filter((part) => part !== null && part !== "").join(" ");
}

export interface RuntimeCardModel {
    readonly runtime: ExternalRuntime;
    readonly iconId: "openai-codex" | "google-antigravity";
    readonly name: string;
    readonly enabled: boolean;
    readonly plan: string;
    readonly email: string | null;
    readonly badgeTone: "ok" | "warning" | "danger" | "muted";
    readonly badgeText: string;
    readonly bodyKind: "dials" | "groups" | "payg" | "failed" | "loading" | "action";
    readonly bodyNote: string;
    readonly dialWindows: readonly FormattedUsageWindow[];
    readonly limitGroups: ReadonlyArray<{
        readonly name: string;
        readonly windows: readonly FormattedUsageWindow[];
    }>;
    readonly maxPercent: number | null;
    readonly tightestGroup: string | null;
    readonly tightestReset: string | null;
}

export function buildRuntimeCardModel(input: {
    readonly runtime: ExternalRuntime;
    readonly status: CodexStatus;
    readonly enabled: boolean;
    readonly nowMs: number;
    readonly port: TextPort;
    readonly text: AgentPageTranslate;
}): RuntimeCardModel {
    const {runtime, status, enabled, nowMs, port, text} = input;
    const overview = status.overview.value;
    const meta = EXTERNAL_RUNTIME_META[runtime];
    const iconId = runtime === "antigravity" ? "google-antigravity" : "openai-codex";
    const failure = overview?.failure ?? status.failure.value;
    const plan = formatExternalPlan(overview, text);
    const email = overview?.account?.email ?? null;

    if (!enabled) {
        return {
            runtime,
            iconId,
            name: meta.name,
            enabled: false,
            plan,
            email: null,
            badgeTone: "muted",
            badgeText: text("externalUsage.card.disabled"),
            bodyKind: "action",
            bodyNote: text("externalUsage.card.disabledHint"),
            dialWindows: [],
            limitGroups: [],
            maxPercent: null,
            tightestGroup: null,
            tightestReset: null,
        };
    }

    if (overview === null && status.loading.value) {
        return {
            runtime,
            iconId,
            name: meta.name,
            enabled: true,
            plan: "",
            email: null,
            badgeTone: "muted",
            badgeText: text("externalUsage.card.checking"),
            bodyKind: "loading",
            bodyNote: text("externalChats.usage.loading"),
            dialWindows: [],
            limitGroups: [],
            maxPercent: null,
            tightestGroup: null,
            tightestReset: null,
        };
    }

    if (overview === null || failure !== null) {
        const code = failure?.code;
        const badgeText = code === "not-installed"
            ? text("externalUsage.card.notInstalled")
            : code === "invalid-path"
                ? text("externalUsage.card.invalidPath")
                : code === "not-logged-in"
                    ? text("externalUsage.card.notLoggedIn")
                    : text("externalUsage.card.failedBadge");
        const bodyNote = code === "not-installed"
            ? text("externalUsage.card.notInstalledHint")
            : code === "invalid-path"
                ? text("externalUsage.card.invalidPathHint")
                : text("externalUsage.card.notLoggedInHint");
        return {
            runtime,
            iconId,
            name: meta.name,
            enabled: true,
            plan,
            email: null,
            badgeTone: code === "not-logged-in" ? "warning" : "danger",
            badgeText,
            bodyKind: "action",
            bodyNote,
            dialWindows: [],
            limitGroups: [],
            maxPercent: null,
            tightestGroup: null,
            tightestReset: null,
        };
    }

    const usage = overview.usage;
    if (usage.state === "none") {
        const kind = overview.account?.kind;
        const note = kind === "api-key"
            ? text("externalChats.usage.noneApiKey")
            : kind === "gcp"
                ? text("externalChats.usage.noneGcp")
                : text("externalChats.usage.none", {agent: meta.name});
        return {
            runtime,
            iconId,
            name: meta.name,
            enabled: true,
            plan,
            email,
            badgeTone: "ok",
            badgeText: kind === "api-key" || kind === "gcp" ? text("externalUsage.card.payg") : text("externalUsage.card.canWrite"),
            bodyKind: "payg",
            bodyNote: note,
            dialWindows: [],
            limitGroups: [],
            maxPercent: null,
            tightestGroup: null,
            tightestReset: null,
        };
    }

    if (usage.state === "failed") {
        return {
            runtime,
            iconId,
            name: meta.name,
            enabled: true,
            plan,
            email,
            badgeTone: "warning",
            badgeText: text("externalUsage.card.failedBadge"),
            bodyKind: "failed",
            bodyNote: text("externalChats.usage.failed"),
            dialWindows: [],
            limitGroups: [],
            maxPercent: null,
            tightestGroup: null,
            tightestReset: null,
        };
    }

    const groups = usage.limits.map((group) => ({
        name: group.name ?? text("externalUsage.card.primaryGroup"),
        rawName: group.name,
        windows: group.windows.map((win) => formatUsageWindow(win, port, nowMs)),
    }));
    let highest = 0;
    let tightestGroup: string | null = null;
    let tightestReset: string | null = null;
    for (const grp of groups) {
        for (const win of grp.windows) {
            if (win.percent >= highest) {
                highest = win.percent;
                tightestGroup = grp.rawName;
                tightestReset = win.reset || null;
            }
        }
    }
    const badgeTone = highest >= 100 ? "danger" : highest >= 80 ? "warning" : "ok";
    const badgeText = highest >= 100
        ? text("externalUsage.card.exhausted")
        : highest >= 80
            ? text("externalUsage.card.tight")
            : text("externalUsage.card.canWrite");

    const singleUnnamedPair = groups.length === 1 && groups[0]!.rawName === null && groups[0]!.windows.length <= 2;

    return {
        runtime,
        iconId,
        name: meta.name,
        enabled: true,
        plan,
        email,
        badgeTone,
        badgeText,
        bodyKind: singleUnnamedPair ? "dials" : "groups",
        bodyNote: "",
        dialWindows: singleUnnamedPair ? groups[0]!.windows : [],
        limitGroups: groups.map(({name, windows}) => ({name, windows})),
        maxPercent: highest,
        tightestGroup,
        tightestReset,
    };
}

export function buildRailProgramItem(input: {
    readonly runtime: ExternalRuntime;
    readonly status: CodexStatus;
    readonly enabled: boolean;
    readonly overrides: ExternalModelsMap;
    readonly text: AgentPageTranslate;
}): ExternalRailProgramItem {
    const {runtime, status, enabled, overrides, text} = input;
    const overview = status.overview.value;
    const meta = EXTERNAL_RUNTIME_META[runtime];
    const iconId = runtime === "antigravity" ? "google-antigravity" : "openai-codex";
    const failure = overview?.failure ?? status.failure.value;
    const maxPct = maxUsedPercentOf(overview);
    const rawCatalog = overview?.catalog ?? status.catalog.value;
    const enabledCount = rawCatalog !== null && failure === null
        ? applyExternalModelSettings(rawCatalog, overrides).models.length
        : null;

    if (!enabled) {
        return {
            id: runtime,
            iconId,
            name: meta.name,
            enabled: false,
            enabledModelCount: null,
            statusTone: "muted",
            statusText: text("externalUsage.card.disabled"),
            troubled: false,
        };
    }
    if (failure !== null) {
        const isWarn = failure.code === "not-logged-in";
        return {
            id: runtime,
            iconId,
            name: meta.name,
            enabled: true,
            enabledModelCount: null,
            statusTone: isWarn ? "warning" : "danger",
            statusText: text(`externalChats.failure.${failure.code}.title`, {agent: meta.name}),
            troubled: true,
        };
    }
    if (maxPct !== null && maxPct >= 100) {
        return {
            id: runtime,
            iconId,
            name: meta.name,
            enabled: true,
            enabledModelCount: enabledCount,
            statusTone: "danger",
            statusText: text("externalUsage.card.exhausted"),
            troubled: true,
        };
    }
    return {
        id: runtime,
        iconId,
        name: meta.name,
        enabled: true,
        enabledModelCount: enabledCount,
        statusTone: maxPct !== null && maxPct >= 80 ? "warning" : overview !== null ? "ok" : "muted",
        statusText: text("externalUsage.card.canWrite"),
        troubled: false,
    };
}

export function deriveUsageVerdict(
    cards: readonly RuntimeCardModel[],
    text: AgentPageTranslate,
): {readonly tone: "ok" | "warning" | "danger" | "muted"; readonly text: string} {
    const activeReady = cards.filter((card) => card.enabled && (card.bodyKind === "dials" || card.bodyKind === "groups" || card.bodyKind === "payg"));
    if (activeReady.length === 0) {
        return {tone: "muted", text: text("externalUsage.verdict.noneReady")};
    }
    const exhausted = activeReady.find((card) => (card.maxPercent ?? 0) >= 100);
    if (exhausted !== undefined) {
        return {
            tone: "danger",
            text: exhausted.tightestReset !== null
                ? text("externalUsage.verdict.exhaustedReset", {agent: exhausted.name, reset: exhausted.tightestReset})
                : text("externalUsage.verdict.exhausted", {agent: exhausted.name}),
        };
    }
    const tight = [...activeReady]
        .filter((card) => (card.maxPercent ?? 0) >= 80)
        .sort((a, b) => (b.maxPercent ?? 0) - (a.maxPercent ?? 0))[0];
    if (tight !== undefined && tight.maxPercent !== null) {
        return {
            tone: "warning",
            text: tight.tightestGroup !== null && tight.tightestReset !== null
                ? text("externalUsage.verdict.tightGroup", {
                    agent: tight.name,
                    group: tight.tightestGroup,
                    percent: tight.maxPercent,
                    reset: tight.tightestReset,
                })
                : text("externalUsage.verdict.tight", {agent: tight.name, percent: tight.maxPercent}),
        };
    }
    return {
        tone: "ok",
        text: activeReady.length >= 2
            ? text("externalUsage.verdict.bothReady")
            : text("externalUsage.verdict.oneReady", {agent: activeReady[0]!.name}),
    };
}
