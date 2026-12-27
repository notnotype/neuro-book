/**
 * 工作台底部状态栏按需本地服务状态源：
 * - 单实例正常运行时（桌面版自有托管或单个浏览器服务，且当前作品历史账本未被另一实例锁住）返回 `null`，状态栏零打扰；
 * - 仅在①桌面窗口附着外部同版本 CLI 服务、②本机发现多个运行中的 NeuroBook 实例、或③当前打开作品的历史账本因另一实例持锁降级时，
 *   计算状态栏胶囊与快捷浮层所需的摘要与一键接管动作。
 */

import type {ActivationContext} from "@notnotype/nb-runtime/plugins";
import type {TextParams} from "@notnotype/nb-ui/text";
import {computed, ref, shallowRef} from "vue";
import type {ComputedRef} from "vue";

import {historyProjectContract} from "nbook/plugins/history/shared/contracts";
import type {HistoryStatus} from "nbook/plugins/history/shared/contracts";
import {localServiceContract} from "nbook/plugins/mcp-server/shared/contracts";
import type {LocalServiceBrowserSnapshot, LocalServiceBrowserState, LocalServiceOverview} from "nbook/plugins/mcp-server/shared/contracts";
import type {ServerOwnershipInfo} from "nbook/shared/desktop-bridge";
import type {WindowConnection, WindowDesktop} from "nbook/shared/host";

import type {WorkbenchTextKey} from "../shared/text";

export interface StatusBarLocalService {
    readonly kind: "external-cli" | "external-service" | "multi-instance" | "history-locked";
    readonly label: string;
    readonly title: string;
    readonly summary: string;
    readonly canAdopt?: boolean;
    readonly adopting?: boolean;
    readonly error?: string | null;
}

export interface LocalServiceStatusSource {
    readonly state: ComputedRef<StatusBarLocalService | null>;
    refresh(): Promise<void>;
    adopt(): Promise<void>;
}

export interface LocalServiceStatusDeps {
    readonly remote: ActivationContext["remote"];
    readonly serviceState?: LocalServiceBrowserState | null;
    readonly desktop: WindowDesktop | null;
    readonly connection: WindowConnection | null;
    readonly currentUrl: () => string;
    readonly hasProject: boolean;
    readonly translate: (key: WorkbenchTextKey, params?: TextParams) => string;
    readonly openSettings: () => void;
    readonly signal: AbortSignal;
}

const browserGlobal = globalThis as {
    readonly location?: {readonly pathname: string};
    readonly addEventListener?: (type: string, listener: () => void) => void;
    readonly removeEventListener?: (type: string, listener: () => void) => void;
};

function urlPort(rawUrl: string): number | null {
    try {
        const port = Number(new URL(rawUrl).port);
        return Number.isInteger(port) && port > 0 ? port : null;
    } catch {
        return null;
    }
}

function urlHost(rawUrl: string): string | null {
    try {
        const host = new URL(rawUrl).host;
        return host === "" ? null : host;
    } catch {
        return null;
    }
}

function readDesktopOwnership(desktop: WindowDesktop | null): ServerOwnershipInfo | null {
    if (desktop === null) return null;
    if (desktop.serverOwnership !== undefined) return desktop.serverOwnership();
    if (desktop.serverOwned !== undefined) {
        const owned = desktop.serverOwned();
        return owned === null ? null : {owned, mode: owned ? "owned" : "external", targetRunId: null};
    }
    return null;
}

export function createLocalServiceStatus(deps: LocalServiceStatusDeps): LocalServiceStatusSource {
    const sharedState = deps.serviceState ?? null;
    const sharedSnapshot = shallowRef<LocalServiceBrowserSnapshot | null>(sharedState?.snapshot() ?? null);
    if (sharedState !== null) {
        const off = sharedState.subscribe(() => {
            sharedSnapshot.value = sharedState.snapshot();
        });
        deps.signal.addEventListener("abort", off, {once: true});
    }

    const fallbackOverview = shallowRef<LocalServiceOverview | null>(null);
    const fallbackOwnership = shallowRef<ServerOwnershipInfo | null>(readDesktopOwnership(deps.desktop));
    const historyStatus = shallowRef<HistoryStatus | null>(null);
    const adopting = ref(false);
    const adoptError = ref<WorkbenchTextKey | null>(null);

    const serviceClient = sharedState === null ? deps.remote.use(localServiceContract) : null;
    const historyClient = deps.hasProject ? deps.remote.use(historyProjectContract) : null;

    let historyInflight: Promise<void> | null = null;
    let historyNeedsRerun = false;
    const refreshHistory = (): Promise<void> => {
        if (historyClient === null || deps.signal.aborted) return Promise.resolve();
        if (historyInflight !== null) {
            historyNeedsRerun = true;
            return historyInflight;
        }
        const loop = (async () => {
            do {
                historyNeedsRerun = false;
                const res = await historyClient.status({});
                if (!deps.signal.aborted && res.ok) historyStatus.value = res.value;
            } while (historyNeedsRerun && !deps.signal.aborted);
        })().finally(() => {
            historyInflight = null;
        });
        historyInflight = loop;
        return loop;
    };

    let fallbackInflight: Promise<void> | null = null;
    let fallbackNeedsRerun = false;
    const refreshFallbackOverview = (): Promise<void> => {
        if (serviceClient === null || deps.signal.aborted) return Promise.resolve();
        if (fallbackInflight !== null) {
            fallbackNeedsRerun = true;
            return fallbackInflight;
        }
        const loop = (async () => {
            do {
                fallbackNeedsRerun = false;
                const res = await serviceClient.overview({});
                if (!deps.signal.aborted && res.ok) fallbackOverview.value = res.value;
            } while (fallbackNeedsRerun && !deps.signal.aborted);
        })().finally(() => {
            fallbackInflight = null;
        });
        fallbackInflight = loop;
        return loop;
    };

    const refresh = async (): Promise<void> => {
        if (deps.signal.aborted) return;
        await Promise.all([
            sharedState !== null ? sharedState.refresh() : refreshFallbackOverview(),
            refreshHistory(),
        ]);
    };

    if (browserGlobal.location?.pathname.startsWith("/lab") !== true) {
        if (deps.desktop?.onServerOwnership !== undefined) {
            const offOwnership = deps.desktop.onServerOwnership((info) => {
                fallbackOwnership.value = info;
                adoptError.value = null;
                void (sharedState !== null ? refreshHistory() : refresh());
            });
            deps.signal.addEventListener("abort", offOwnership, {once: true});
        } else if (deps.desktop?.onServerOwned !== undefined) {
            const offOwned = deps.desktop.onServerOwned((owned) => {
                fallbackOwnership.value = {owned, mode: owned ? "owned" : "external", targetRunId: null};
                adoptError.value = null;
                void (sharedState !== null ? refreshHistory() : refresh());
            });
            deps.signal.addEventListener("abort", offOwned, {once: true});
        }
        if (deps.connection !== null) {
            const offConn = deps.connection.onChange((connState) => {
                if (connState === "online") {
                    void (sharedState !== null ? refreshHistory() : refresh());
                }
            });
            deps.signal.addEventListener("abort", offConn, {once: true});
        }
        const onFocus = (): void => {
            void (sharedState !== null ? refreshHistory() : refresh());
        };
        browserGlobal.addEventListener?.("focus", onFocus);
        deps.signal.addEventListener("abort", () => browserGlobal.removeEventListener?.("focus", onFocus), {once: true});
        void (sharedState !== null ? refreshHistory() : refresh());
    }

    const currentOverviewOf = (): LocalServiceOverview | null =>
        sharedState !== null ? (sharedSnapshot.value?.overview ?? null) : fallbackOverview.value;

    const currentOwnershipOf = (): ServerOwnershipInfo | null =>
        sharedState !== null ? (sharedSnapshot.value?.ownership ?? null) : fallbackOwnership.value;

    const adopt = async (): Promise<void> => {
        if (adopting.value) return;
        const expectedRunId = currentOverviewOf()?.current.runId;
        if (sharedState === null && deps.desktop?.adoptServer === undefined) return;
        adopting.value = true;
        adoptError.value = null;
        try {
            const result = sharedState !== null
                ? await sharedState.adoptServer({force: false, ...(expectedRunId === undefined ? {} : {expectedRunId})})
                : await deps.desktop!.adoptServer!({force: false, ...(expectedRunId === undefined ? {} : {expectedRunId})});
            if (result.ok) {
                await refresh();
                return;
            }
            if (result.code === "work-running") {
                adoptError.value = "statusBar.localService.adoptWorkRunning";
                deps.openSettings();
                return;
            }
            if (result.code === "instance-changed") {
                await refresh();
            }
            adoptError.value = "statusBar.localService.adoptFailed";
        } finally {
            adopting.value = false;
        }
    };

    const state = computed((): StatusBarLocalService | null => {
        const inDesktop = deps.desktop !== null;
        const ownership = currentOwnershipOf();
        const currentOverview = currentOverviewOf();
        const externalAttached =
            inDesktop &&
            ownership?.mode === "external" &&
            (ownership.targetRunId === null || currentOverview === null || ownership.targetRunId === currentOverview.current.runId);
        const canAdopt = externalAttached && deps.desktop?.adoptServer !== undefined;
        const errorText = adoptError.value === null ? null : deps.translate(adoptError.value);

        const hist = historyStatus.value;
        if (hist !== null && !hist.available && hist.reason === "locked") {
            return {
                kind: "history-locked",
                label: deps.translate("statusBar.localService.historyLockedLabel"),
                title: deps.translate("statusBar.localService.historyLockedTitle"),
                summary: deps.translate("statusBar.localService.historyLockedSummary"),
                canAdopt,
                adopting: adopting.value,
                error: errorText,
            };
        }

        const othersCount = currentOverview?.others.length ?? 0;
        const currentPort =
            currentOverview?.current.httpPort ??
            (currentOverview?.current.url != null ? urlPort(currentOverview.current.url) : null) ??
            urlPort(deps.currentUrl());
        const endpoint =
            (currentOverview?.current.url != null ? urlHost(currentOverview.current.url) : null) ??
            urlHost(deps.currentUrl()) ??
            (currentPort !== null ? `127.0.0.1:${String(currentPort)}` : "127.0.0.1");
        const currentPid = currentOverview?.current.pid ?? null;
        const isServiceForm = currentOverview?.current.runForm === "service";

        if (externalAttached) {
            if (isServiceForm) {
                const summary =
                    othersCount > 0 && currentPid !== null
                        ? deps.translate("statusBar.localService.externalServiceMultiSummary", {endpoint, pid: currentPid, others: othersCount})
                        : currentPid !== null
                          ? deps.translate("statusBar.localService.externalServiceSummary", {endpoint, pid: currentPid})
                          : deps.translate("statusBar.localService.externalServiceSimpleSummary");
                return {
                    kind: "external-service",
                    label: currentPort !== null
                        ? deps.translate("statusBar.localService.externalServicePort", {port: currentPort})
                        : deps.translate("statusBar.localService.externalService"),
                    title: deps.translate("statusBar.localService.externalServiceTitle"),
                    summary,
                    canAdopt,
                    adopting: adopting.value,
                    error: errorText,
                };
            }
            const summary =
                othersCount > 0 && currentPid !== null
                    ? deps.translate("statusBar.localService.externalCliMultiSummary", {endpoint, pid: currentPid, others: othersCount})
                    : currentPid !== null
                      ? deps.translate("statusBar.localService.externalCliSummary", {endpoint, pid: currentPid})
                      : deps.translate("statusBar.localService.externalCliSimpleSummary");
            return {
                kind: "external-cli",
                label: currentPort !== null
                    ? deps.translate("statusBar.localService.externalCliPort", {port: currentPort})
                    : deps.translate("statusBar.localService.externalCli"),
                title: deps.translate("statusBar.localService.externalCliTitle"),
                summary,
                canAdopt,
                adopting: adopting.value,
                error: errorText,
            };
        }

        if (othersCount > 0 && currentOverview !== null) {
            const total = 1 + othersCount;
            return {
                kind: "multi-instance",
                label: deps.translate("statusBar.localService.multiLabel", {count: total}),
                title: deps.translate("statusBar.localService.multiTitle", {count: total}),
                summary: deps.translate("statusBar.localService.multiSummary", {
                    others: othersCount,
                    endpoint,
                }),
                canAdopt: false,
                adopting: false,
                error: null,
            };
        }

        return null;
    });

    return {state, refresh, adopt};
}
