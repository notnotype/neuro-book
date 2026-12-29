/**
 * 工作台底部状态栏右侧“外部 Agent 额度”胶囊与双家总览弹层状态源：
 * - 仅在至少一家外部 Agent（Codex 或 Antigravity）处于“已启用且已登录”时返回非 null 快照，纯自接 API 用户完全不显示；
 * - 启动时只消费 `CodexStatus` 已水合的本机脱敏缓存，绝不主动调 `load()` 或 `prepare()` 冷启外部子进程；
 * - 胶囊优先展示当前正在看的外部引擎（若其已启用且已登录），否则展示已用百分比更高（更紧）的那一家；
 * - 弹层同时展示两家的真实模型组/时间窗、按量计费说明、失败或未启用状态，并直达“设置 → 外部 Agent → 用量”。
 */

import {computed, effectScope, shallowRef, watch} from "vue";

import type {TextResolver} from "nbook/shared/localized-text";

import type {
    ExternalQuotaBrowserState,
    ExternalQuotaGroupSummary,
    ExternalQuotaProviderSummary,
    StatusBarExternalQuota,
} from "../shared/contracts";
import {externalRuntimes} from "../shared/external-chats";
import type {CodexOverview, ExternalAccountKind, ExternalRuntime} from "../shared/external-chats";
import {agentText} from "../shared/text";
import type {CodexStatus} from "./codex-status";
import {resetIn, windowName} from "./codex-usage-text";
import {EXTERNAL_RUNTIME_META} from "./external-chats";

const RUNTIME_ICONS: Readonly<Record<ExternalRuntime, "openai-codex" | "google-antigravity">> = {
    codex: "openai-codex",
    antigravity: "google-antigravity",
};

export interface ExternalQuotaStatusDeps {
    readonly runtimes: Readonly<Record<ExternalRuntime, CodexStatus>>;
    readonly isEnabled: (runtime: ExternalRuntime) => boolean;
    /** 当前焦点/可见对话若正在使用某家外部程序，优先在胶囊上展示它；没有时为 null。 */
    readonly preferredRuntime: () => ExternalRuntime | null;
    readonly now: () => number;
    readonly formatTime: (at: number) => string;
    readonly text: TextResolver;
    readonly onSettingsChanged?: (listener: () => void) => () => void;
    readonly openSettings: () => void;
    readonly signal: AbortSignal;
}

export function maxUsedPercentOf(overview: CodexOverview | null): number | null {
    if (overview === null || overview.failure !== null || overview.usage.state !== "ready") return null;
    let highest: number | null = null;
    for (const group of overview.usage.limits) {
        for (const win of group.windows) {
            const clamped = Math.round(Math.min(100, Math.max(0, win.usedPercent)));
            if (highest === null || clamped > highest) highest = clamped;
        }
    }
    return highest;
}

export function quotaToneOf(percent: number | null): "normal" | "warning" | "danger" {
    if (percent === null) return "normal";
    if (percent >= 100) return "danger";
    if (percent >= 80) return "warning";
    return "normal";
}

function planLabelOf(overview: CodexOverview | null, say: (key: Parameters<typeof agentText>[0], params?: Parameters<typeof agentText>[1]) => string): string | null {
    const account = overview?.account ?? null;
    if (account === null) return null;
    if (account.plan !== null && account.plan.trim() !== "") return account.plan;
    const kindKey: Record<ExternalAccountKind, Parameters<typeof agentText>[0]> = {
        "chatgpt": "settingsPages.codex.accountKinds.chatgpt",
        "google": "settingsPages.codex.accountKinds.google",
        "gcp": "settingsPages.codex.accountKinds.gcp",
        "api-key": "settingsPages.codex.accountKinds.api-key",
        "other": "settingsPages.codex.accountKinds.other",
    };
    return say(kindKey[account.kind]);
}

export function createExternalQuotaBrowserState(deps: ExternalQuotaStatusDeps): ExternalQuotaBrowserState {
    const say = (key: Parameters<typeof agentText>[0], params?: Parameters<typeof agentText>[1]): string => deps.text.t(agentText(key, params));
    const listeners = new Set<() => void>();
    const settingsTick = shallowRef(0);
    if (deps.onSettingsChanged !== undefined) {
        const offSettings = deps.onSettingsChanged(() => {
            settingsTick.value += 1;
        });
        deps.signal.addEventListener("abort", offSettings, {once: true});
    }

    const buildProvider = (runtime: ExternalRuntime, currentNow: number): ExternalQuotaProviderSummary => {
        const status = deps.runtimes[runtime];
        const overview = status.overview.value;
        const enabled = deps.isEnabled(runtime);
        const meta = EXTERNAL_RUNTIME_META[runtime];
        const iconId = RUNTIME_ICONS[runtime];
        const failure = overview?.failure ?? status.failure.value;
        const loggedIn = overview !== null && failure === null && overview.account !== null;
        const plan = planLabelOf(overview, say);

        if (!enabled) {
            return {
                runtime,
                iconId,
                name: meta.name,
                enabled: false,
                loggedIn: false,
                plan,
                state: "unavailable",
                stateNote: say("externalQuota.disabled"),
                groups: [],
            };
        }

        if (overview === null && status.loading.value) {
            return {
                runtime,
                iconId,
                name: meta.name,
                enabled: true,
                loggedIn: false,
                plan: null,
                state: "loading",
                stateNote: say("externalChats.usage.loading"),
                groups: [],
            };
        }

        if (!loggedIn) {
            const note = failure?.code === "not-installed"
                ? say("externalQuota.notInstalled")
                : failure?.code === "invalid-path"
                    ? say("externalQuota.invalidPath")
                    : say("externalQuota.notLoggedIn");
            return {
                runtime,
                iconId,
                name: meta.name,
                enabled: true,
                loggedIn: false,
                plan,
                state: "unavailable",
                stateNote: note,
                groups: [],
            };
        }

        const usage = overview.usage;
        if (usage.state === "none") {
            const kind = overview.account?.kind;
            const note = kind === "api-key"
                ? say("externalChats.usage.noneApiKey")
                : kind === "gcp"
                    ? say("externalChats.usage.noneGcp")
                    : say("externalChats.usage.none", {agent: meta.name});
            return {
                runtime,
                iconId,
                name: meta.name,
                enabled: true,
                loggedIn: true,
                plan,
                state: "none",
                stateNote: note,
                groups: [],
            };
        }

        if (usage.state === "failed") {
            return {
                runtime,
                iconId,
                name: meta.name,
                enabled: true,
                loggedIn: true,
                plan,
                state: "failed",
                stateNote: say("externalChats.usage.failed"),
                groups: [],
            };
        }

        const groups: ExternalQuotaGroupSummary[] = usage.limits.map((group) => ({
            name: group.name,
            windows: group.windows.map((win) => ({
                label: deps.text.t(windowName(win.minutes)),
                usedPercent: Math.round(Math.min(100, Math.max(0, win.usedPercent))),
                resetText: win.resetsAt === null ? null : deps.text.t(resetIn(win.resetsAt, currentNow)),
            })),
        }));

        return {
            runtime,
            iconId,
            name: meta.name,
            enabled: true,
            loggedIn: true,
            plan,
            state: "ready",
            stateNote: null,
            groups,
        };
    };

    const computedSnapshot = computed((): StatusBarExternalQuota | null => {
        void settingsTick.value;
        const currentNow = deps.now();
        const providers = externalRuntimes.map((runtime) => buildProvider(runtime, currentNow));
        const activeCandidates = providers.filter((item) => item.enabled && item.loggedIn);
        if (activeCandidates.length === 0) return null;

        const preferred = deps.preferredRuntime();
        const preferredCandidate = preferred === null ? undefined : activeCandidates.find((item) => item.runtime === preferred);

        const maxOf = (item: ExternalQuotaProviderSummary): number => {
            let highest = -1;
            for (const group of item.groups) {
                for (const win of group.windows) {
                    if (win.usedPercent > highest) highest = win.usedPercent;
                }
            }
            return highest;
        };

        // 当前在用某家外部 Agent 时优先展示它；但若另一家已到 100% 或 ≥80% 告警且当前未指定，按最紧那家排序。
        const sortedByTightness = [...activeCandidates].sort((left, right) => maxOf(right) - maxOf(left));
        const chosen = preferredCandidate ?? sortedByTightness[0]!;
        const usedPercent = maxUsedPercentOf(deps.runtimes[chosen.runtime].overview.value);
        const tone = quotaToneOf(usedPercent);
        const valueLabel = usedPercent !== null
            ? `${String(usedPercent)}%`
            : chosen.state === "failed"
                ? say("externalQuota.shortFailed")
                : say("externalQuota.shortPayg");
        const title = usedPercent !== null
            ? say("externalQuota.capsuleTitle", {agent: chosen.name, percent: usedPercent})
            : `${chosen.name} · ${chosen.stateNote ?? valueLabel}`;

        let latestAt = 0;
        for (const item of activeCandidates) {
            const at = deps.runtimes[item.runtime].overview.value?.at ?? 0;
            if (at > latestAt) latestAt = at;
        }
        const loading = externalRuntimes.some((runtime) => deps.isEnabled(runtime) && deps.runtimes[runtime].loading.value);
        const updatedLabel = latestAt > 0 ? say("externalChats.usage.updatedAt", {time: deps.formatTime(latestAt)}) : null;

        return {
            primary: {
                runtime: chosen.runtime,
                iconId: chosen.iconId,
                name: chosen.name,
                usedPercent,
                tone,
                valueLabel,
                title,
            },
            providers,
            loading,
            updatedLabel,
        };
    });

    const scope = effectScope(true);
    scope.run(() => {
        watch(computedSnapshot, () => {
            for (const listener of [...listeners]) listener();
        });
    });
    deps.signal.addEventListener("abort", () => {
        scope.stop();
        listeners.clear();
    }, {once: true});

    return {
        snapshot: () => computedSnapshot.value,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        async refresh() {
            settingsTick.value += 1;
            const targets = externalRuntimes.filter((runtime) => deps.isEnabled(runtime));
            await Promise.all(targets.map((runtime) => deps.runtimes[runtime].load()));
        },
        openSettings() {
            deps.openSettings();
        },
    };
}
