/**
 * 窗口内单一的本地服务快照与动作源（docs/specs/agent/mcp-server.md）：
 * - 由 `nbook.mcp-server` 浏览器入口提供给设置总控台（`LocalServicePage` / `McpServerPage`）与工作台状态栏（`local-service-status`）共用，
 *   避免两处各自维护独立缓存导致启停后状态互相矛盾；
 * - 刷新请求在途期间再次收到失效通知时自动补拉一轮，保证 `await refresh()` 总在最新一轮读取完成后才 settle。
 */

import type {ActivationContext} from "@notnotype/nb-runtime/plugins";
import type {ServerOwnershipInfo} from "nbook/shared/desktop-bridge";
import type {WindowConnection, WindowDesktop} from "nbook/shared/host";

import {localServiceContract} from "../shared/contracts";
import type {
    LocalServiceBrowserSnapshot,
    LocalServiceBrowserState,
    LocalServiceCommandTarget,
    LocalServiceOverview,
} from "../shared/contracts";

export interface LocalServiceBrowserStateDeps {
    readonly remote: ActivationContext["remote"];
    readonly desktop: WindowDesktop | null;
    readonly connection: WindowConnection | null;
    readonly signal: AbortSignal;
    readonly onUpdated?: () => void;
    /** 缺省在非 `/lab` 页面自动监听焦点与连接恢复并立即拉取一次；单测可控关闭。 */
    readonly autoRefresh?: boolean;
}

const browserGlobal = globalThis as {
    readonly location?: {readonly pathname: string};
    readonly addEventListener?: (type: string, listener: () => void) => void;
    readonly removeEventListener?: (type: string, listener: () => void) => void;
};

function readInitialOwnership(desktop: WindowDesktop | null): ServerOwnershipInfo | null {
    if (desktop === null) return null;
    if (desktop.serverOwnership !== undefined) return desktop.serverOwnership();
    if (desktop.serverOwned !== undefined) {
        const owned = desktop.serverOwned();
        return owned === null ? null : {owned, mode: owned ? "owned" : "external", targetRunId: null};
    }
    return null;
}

export function createLocalServiceBrowserState(deps: LocalServiceBrowserStateDeps): LocalServiceBrowserState {
    const serviceRemote = deps.remote.use(localServiceContract);
    let overview: LocalServiceOverview | null = null;
    let loadError: string | null = null;
    let ownership: ServerOwnershipInfo | null = readInitialOwnership(deps.desktop);

    const listeners = new Set<() => void>();
    const notify = (): void => {
        deps.onUpdated?.();
        for (const listener of [...listeners]) listener();
    };

    let inflight: Promise<void> | null = null;
    let needsRerun = false;

    const runOnce = async (): Promise<void> => {
        const result = await serviceRemote.overview({});
        if (deps.signal.aborted) return;
        if (result.ok) {
            overview = result.value;
            loadError = null;
        } else {
            loadError = result.code;
        }
        notify();
    };

    const refresh = (): Promise<void> => {
        if (deps.signal.aborted) return Promise.resolve();
        if (inflight !== null) {
            needsRerun = true;
            return inflight;
        }
        const loop = (async () => {
            do {
                needsRerun = false;
                await runOnce();
            } while (needsRerun && !deps.signal.aborted);
        })().finally(() => {
            inflight = null;
        });
        inflight = loop;
        return loop;
    };

    const loadCommandTarget = async (): Promise<LocalServiceCommandTarget | null> => {
        const result = await serviceRemote.commandTarget({});
        return result.ok ? result.value : null;
    };

    if (deps.desktop?.onServerOwnership !== undefined) {
        const off = deps.desktop.onServerOwnership((info) => {
            ownership = info;
            notify();
            void refresh();
        });
        deps.signal.addEventListener("abort", off, {once: true});
    } else if (deps.desktop?.onServerOwned !== undefined) {
        const off = deps.desktop.onServerOwned((owned) => {
            ownership = {owned, mode: owned ? "owned" : "external", targetRunId: null};
            notify();
            void refresh();
        });
        deps.signal.addEventListener("abort", off, {once: true});
    }

    const shouldAuto = deps.autoRefresh ?? (browserGlobal.location?.pathname.startsWith("/lab") !== true);
    if (shouldAuto) {
        if (deps.connection !== null) {
            const offConn = deps.connection.onChange((state) => {
                if (state === "online") void refresh();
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

    return {
        snapshot(): LocalServiceBrowserSnapshot {
            return {
                overview,
                loadError,
                inDesktop: deps.desktop !== null,
                ownership,
            };
        },
        subscribe(listener: () => void): () => void {
            if (deps.signal.aborted) return () => undefined;
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        refresh,
        loadCommandTarget,
        async adoptServer(options) {
            const adoptFn = deps.desktop?.adoptServer;
            if (adoptFn === undefined) {
                return {ok: false, code: "failed", detail: "not-in-desktop"};
            }
            const result = await adoptFn(options);
            if (result.ok || result.code === "already-owned" || result.code === "instance-changed") {
                await refresh();
            }
            return result;
        },
        async restartCurrent({force}) {
            const res = await serviceRemote.restartCurrent({force});
            return res.ok ? res.value : {ok: false, code: "restart-unavailable", reason: null};
        },
        async stopCurrent({force}) {
            const res = await serviceRemote.stopCurrent({force});
            return res.ok ? res.value : {ok: false, code: "unavailable"};
        },
        async stopInstance({runId, force}) {
            const res = await serviceRemote.stopInstance({runId, force});
            const outcome = res.ok ? res.value : {ok: false as const, code: "failed" as const, detail: res.code};
            if (outcome.ok || outcome.code === "not-found" || outcome.code === "stop-timeout") {
                await refresh();
            }
            return outcome;
        },
    };
}
