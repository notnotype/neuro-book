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
import type {LocalServiceOverview} from "nbook/plugins/mcp-server/shared/contracts";
import type {WindowConnection, WindowDesktop} from "nbook/shared/host";

import type {WorkbenchTextKey} from "../shared/text";

export interface StatusBarLocalService {
    readonly kind: "external-cli" | "multi-instance" | "history-locked";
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

export function createLocalServiceStatus(deps: LocalServiceStatusDeps): LocalServiceStatusSource {
    const overview = shallowRef<LocalServiceOverview | null>(null);
    const historyStatus = shallowRef<HistoryStatus | null>(null);
    const serverOwned = ref<boolean | null>(deps.desktop?.serverOwned?.() ?? null);
    const adopting = ref(false);
    const adoptError = ref<WorkbenchTextKey | null>(null);

    const serviceClient = deps.remote.use(localServiceContract);
    const historyClient = deps.hasProject ? deps.remote.use(historyProjectContract) : null;

    let inflight: Promise<void> | null = null;
    const refresh = (): Promise<void> => {
        if (deps.signal.aborted) return Promise.resolve();
        if (inflight !== null) return inflight;
        const run = (async () => {
            const [serviceRes, historyRes] = await Promise.all([
                serviceClient.overview({}),
                historyClient === null ? Promise.resolve(null) : historyClient.status({}),
            ]);
            if (serviceRes.ok) overview.value = serviceRes.value;
            if (historyRes !== null && historyRes.ok) historyStatus.value = historyRes.value;
        })().finally(() => {
            inflight = null;
        });
        inflight = run;
        return run;
    };

    if (browserGlobal.location?.pathname.startsWith("/lab") !== true) {
        if (deps.desktop?.onServerOwned !== undefined) {
            const offOwned = deps.desktop.onServerOwned((owned) => {
                serverOwned.value = owned;
                adoptError.value = null;
                void refresh();
            });
            deps.signal.addEventListener("abort", offOwned, {once: true});
        }
        if (deps.connection !== null) {
            const offConn = deps.connection.onChange((connState) => {
                if (connState === "online") void refresh();
            });
            deps.signal.addEventListener("abort", offConn, {once: true});
        }
        const onFocus = (): void => {
            void refresh();
        };
        browserGlobal.addEventListener?.("focus", onFocus);
        deps.signal.addEventListener("abort", () => browserGlobal.removeEventListener?.("focus", onFocus), {once: true});
        void refresh();
    }

    const adopt = async (): Promise<void> => {
        const adoptFn = deps.desktop?.adoptServer;
        if (adoptFn === undefined || adopting.value) return;
        adopting.value = true;
        adoptError.value = null;
        try {
            const result = await adoptFn({force: false});
            if (result.ok) {
                await refresh();
                return;
            }
            if (result.code === "work-running") {
                adoptError.value = "statusBar.localService.adoptWorkRunning";
                deps.openSettings();
                return;
            }
            adoptError.value = "statusBar.localService.adoptFailed";
        } finally {
            adopting.value = false;
        }
    };

    const state = computed((): StatusBarLocalService | null => {
        const inDesktop = deps.desktop !== null;
        const externalCli = inDesktop && serverOwned.value === false;
        const canAdopt = externalCli && deps.desktop?.adoptServer !== undefined;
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

        const currentOverview = overview.value;
        const othersCount = currentOverview?.others.length ?? 0;
        const currentPort = currentOverview?.current.httpPort ?? urlPort(deps.currentUrl());
        const currentPid = currentOverview?.current.pid ?? null;

        if (externalCli) {
            const summary =
                othersCount > 0 && currentPort !== null && currentPid !== null
                    ? deps.translate("statusBar.localService.externalCliMultiSummary", {port: currentPort, pid: currentPid, others: othersCount})
                    : currentPort !== null && currentPid !== null
                      ? deps.translate("statusBar.localService.externalCliSummary", {port: currentPort, pid: currentPid})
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
                    port: currentPort ?? 4217,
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
