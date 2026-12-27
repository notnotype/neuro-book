/**
 * 页面一侧的更新提示（docs/specs/runtime/browser-host.md 输出 11，docs/specs/runtime/desktop-update.md 输出 3 到 10）：把桌面壳交来
 * 的提示发成工作台通知，把用户的选择交回壳；页面就绪与离开就绪时告诉壳，壳据此交付、转交提示。不依赖 Vue 与 DOM：桥、窗口
 * 与页面事件由装配方（`boot.ts`）给出。普通浏览器里没有壳：收不到提示，报就绪与离开时发不出去也不写诊断（这是常态），
 * 下一次状态变化时照常再试（预加载脚本的发送函数出现的时刻不由页面决定）。
 *
 * - 就绪：窗口状态是 `ready`，且页面已经挂好（`pagesMounted`，挂的是页面而不是启动失败页）。每个运行实例只报一次
 *   `page-ready`，连接在在线与离线之间变化不再报；离开 `ready` 与 `pagehide` 时报 `page-gone`，从往返缓存恢复（`pageshow`）时
 *   重新报就绪。发送抛错时写诊断，下一次状态变化时再试。
 * - 就绪之前来的提示先存着，就绪后再发。
 * - 同一个 id 再来时，这一页已经发过就不再发（点了动作、被用户关掉、到时消失都算发过）：壳在需要时会换新 id。
 * - `update-hint-end`：撤掉这条通知，连通知中心的记录一起删（被新阶段取代后，留着旧的“下载”只会让人点到旧版本）；之后同一个
 *   id 再交来时重新发（提示转走后又转回这个窗口）。
 * - 发出通知后回 `update-hint-shown`。
 * - `terminal-command-failed`：壳没能把终端里的 `nbook` 放上 PATH（desktop-shell 输出 41），发一条警告通知，不回消息、不按 id 去重（壳每次运行至多交一条）。
 *   与更新提示一样，就绪之前先存着。
 * - “已更新”“更新没有完成”另交给升级结果的转发（`createUpdateOutcomes`），插件经 `windowDesktopKey.onUpdateOutcome` 订阅
 *   （docs/specs/telemetry/client.md 输出 12）。收到就转，不等就绪与通知服务：遥测记的是“壳交来了这条结果”，与通知显示没显示无关。
 */

import type {DiagnosticInput} from "@notnotype/nb-runtime/diagnostics";
import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {NotificationHandle, NotificationInput, Notifications} from "nbook/plugins/workbench/shared/contracts";
import type {DesktopBridge, HostReply, ManualUpdateCheckResult, UpdateChoice, UpdateHint} from "nbook/shared/desktop-bridge";
import type {DesktopActiveUpdateHint, UpdateOutcome} from "nbook/shared/host";

import {hostText} from "../host-text";
import type {WindowState} from "./window";

export interface DesktopUpdatesWindow {
    readonly state: WindowState;
    onChange(listener: (state: WindowState) => void): () => void;
    notifications(): Notifications | null;
}

/** 页面全局对象里用到的部分：页面卸载与从往返缓存恢复。 */
export interface DesktopUpdatesPage {
    addEventListener(type: "pagehide" | "pageshow", listener: () => void): void;
    removeEventListener(type: "pagehide" | "pageshow", listener: () => void): void;
}

export interface DesktopUpdatesOptions {
    readonly bridge: DesktopBridge;
    readonly window: DesktopUpdatesWindow;
    readonly page: DesktopUpdatesPage;
    /** 收到的升级结果交给它（`createUpdateOutcomes` 的 `publish`）。 */
    readonly outcomes: Pick<UpdateOutcomes, "publish">;
    readonly report: (input: DiagnosticInput) => void;
    readonly clock?: RuntimeClock;
}

/** 手动检查更新等待桌面壳回执的上限（毫秒）。 */
export const MANUAL_UPDATE_CHECK_TIMEOUT_MS = 15_000;

/** 这一页收到的升级结果：更新提示一侧写入，插件经 `WindowDesktop.onUpdateOutcome` 订阅。 */
export interface UpdateOutcomes {
    /** 收到一条；同一个 `id` 再来不再转。 */
    publish(outcome: UpdateOutcome): void;
    /** 订阅：先补交这一页已经收到的，之后每收到一条通知一次。返回取消订阅。 */
    subscribe(listener: (outcome: UpdateOutcome) => void): () => void;
}

/**
 * 升级结果的转发。在窗口装配之前建好（`boot.ts`）：插件入口在窗口启动中激活，更新提示的处理在那之后才建，两边都只拿它。记下这一页
 * 收到的全部结果，补交给后订阅的监听（一页至多几条，不清理）。监听抛错写诊断，不挡别的监听。
 */
export function createUpdateOutcomes(report: (input: DiagnosticInput) => void): UpdateOutcomes {
    const received = new Map<number, UpdateOutcome>();
    const listeners = new Set<(outcome: UpdateOutcome) => void>();
    const deliver = (listener: (outcome: UpdateOutcome) => void, outcome: UpdateOutcome): void => {
        try {
            listener(outcome);
        } catch (error) {
            report({level: "warn", event: "browser-host.update.outcome-listener-failed", message: "An update outcome listener threw", error, data: {kind: outcome.kind}});
        }
    };
    return {
        publish(outcome) {
            if (received.has(outcome.id)) return;
            received.set(outcome.id, outcome);
            for (const listener of [...listeners]) deliver(listener, outcome);
        },
        subscribe(listener) {
            listeners.add(listener);
            for (const outcome of [...received.values()]) deliver(listener, outcome);
            return () => void listeners.delete(listener);
        },
    };
}

export interface DesktopUpdates {
    /** 页面（不是启动失败页）挂好了。 */
    pagesMounted(): void;
    /** 此刻壳交来的活跃更新提示；没有为 null。 */
    currentHint(): DesktopActiveUpdateHint | null;
    /** 活跃更新提示变化时通知；返回取消订阅。 */
    onHint(listener: (hint: DesktopActiveUpdateHint | null) => void): () => void;
    /** 提交用户对更新提示的选择，并收起对应的工作台通知。 */
    choose(id: number, choice: UpdateChoice): void;
    /** 主动请求壳检查一次更新；不在壳里或超时时优雅回退。 */
    checkForUpdates(): Promise<ManualUpdateCheckResult>;
    dispose(): void;
}

/**
 * 每种提示怎么显示（计划“页面一侧”的表）；`choice` 是动作按钮交回的选择，`closeChoice` 是用户关掉时交回的。`tray` 为真时
 * 关窗不会退出，“下次打开时安装”换成从托盘退出再打开（desktop-update 输出 6）。
 */
function presentation(hint: UpdateHint, tray: boolean): {readonly input: Omit<NotificationInput, "action" | "onClose">; readonly action: {readonly label: string; readonly choice: UpdateChoice} | null; readonly closeChoice: UpdateChoice | null} {
    const version = {version: hint.version};
    switch (hint.kind) {
        case "available":
            return {input: {tone: "info", sticky: true, title: hostText("update.available.title", version), message: hostText(tray ? "update.available.trayMessage" : "update.available.message")}, action: {label: "update.action.download", choice: "download"}, closeChoice: "later"};
        case "notify-only":
            return {input: {tone: "info", sticky: true, title: hostText("update.notifyOnly.title", version), message: hostText(hint.envRoot === true ? "update.notifyOnly.envRootMessage" : "update.notifyOnly.message")}, action: {label: "update.action.openPage", choice: "open-page"}, closeChoice: "later"};
        case "downloading":
            return {input: {tone: "info", sticky: true, progress: null, title: hostText("update.downloading.title", version), message: hostText("update.downloading.message")}, action: null, closeChoice: null};
        case "download-failed":
            return {input: {tone: "warning", sticky: true, title: hostText("update.downloadFailed.title"), message: hostText("update.downloadFailed.message", version)}, action: {label: "update.action.retry", choice: "retry"}, closeChoice: "later"};
        case "downloaded":
            // `terminal`：壳启动时发现终端里的 nbook 占着安装锁，没装上，推迟到下次启动（desktop-update 输出 6、12）。这是要用户动手
            // （关掉终端）才会继续的事，不是完成的报告：提醒色，常驻到用户关掉，漏看一眼不会一直停在旧版本。
            if (hint.terminal === true) return {input: {tone: "warning", sticky: true, title: hostText("update.downloaded.title", version), message: hostText(downloadedMessageKey(true, tray))}, action: null, closeChoice: null};
            return {input: {tone: "success", sticky: false, title: hostText("update.downloaded.title", version), message: hostText(downloadedMessageKey(false, tray))}, action: null, closeChoice: null};
        case "updated":
            return {input: {tone: "success", sticky: false, title: hostText("update.updated.title", version), message: hostText("update.updated.message")}, action: null, closeChoice: null};
        case "update-failed":
            return {input: {tone: "warning", sticky: false, title: hostText("update.updateFailed.title"), message: hostText("update.updateFailed.message", version)}, action: null, closeChoice: null};
    }
}

function downloadedMessageKey(terminal: boolean, tray: boolean): string {
    if (terminal) return tray ? "update.downloaded.terminalTrayMessage" : "update.downloaded.terminalMessage";
    return tray ? "update.downloaded.trayMessage" : "update.downloaded.message";
}

export function createDesktopUpdates(options: DesktopUpdatesOptions): DesktopUpdates {
    const clock = options.clock ?? systemClock;
    let mounted = false;
    let disposed = false;
    /** 已报过 `page-ready` 的运行实例；离开就绪（报过 `page-gone`）后为 null。 */
    let reportedReady: string | null = null;
    /** 还没发出的提示（还没就绪，或工作台没交出通知服务）。 */
    const pending = new Map<number, {readonly hint: UpdateHint; readonly tray: boolean}>();
    /** 还没发出的“没能把 nbook 放上 PATH”。 */
    const pendingFailures: Array<{readonly reason: string; readonly directory: string}> = [];
    /** 这一页已经发过的提示；句柄在被撤掉时用。 */
    const shown = new Map<number, NotificationHandle>();
    /** 此刻活跃的更新提示（供“关于”页实时展示并触发动作）。 */
    let activeHint: DesktopActiveUpdateHint | null = null;
    const hintListeners = new Set<(hint: DesktopActiveUpdateHint | null) => void>();
    let nextCheckRequestId = 0;
    const pendingChecks = new Map<number, {readonly resolve: (result: ManualUpdateCheckResult) => void; readonly cancelTimer: () => void; readonly clearOutcomeId: number | null}>();

    const isOutcomeNotice = (kind: UpdateHint["kind"]): boolean => kind === "updated" || kind === "update-failed";

    const setActiveHint = (next: DesktopActiveUpdateHint | null): void => {
        activeHint = next;
        for (const listener of [...hintListeners]) {
            try {
                listener(next);
            } catch (error) {
                options.report({level: "warn", event: "browser-host.update.hint-listener-failed", message: "An update hint listener threw", error});
            }
        }
    };

    const send = (message: HostReply): boolean => {
        try {
            if (options.bridge.send(message)) return true;
            // 就绪、离开与主动检查探测是页面主动报的，普通浏览器里没有壳时静默返回 false；只有回复壳交来的提示时没有发送函数才不正常。
            if (message.type === "page-ready" || message.type === "page-gone" || message.type === "update-check") return false;
            options.report({level: "warn", event: "browser-host.update.no-bridge", message: "页面里没有桌面壳的发送函数，更新提示的回复发不出去", data: {type: message.type}});
        } catch (error) {
            options.report({level: "warn", event: "browser-host.update.send-failed", message: "给桌面壳回消息失败", error, data: {type: message.type}});
        }
        return false;
    };

    const choose = (id: number, choice: UpdateChoice): void => {
        send({type: "update-choice", id, choice});
        if (choice === "later" || choice === "open-page") {
            if (activeHint?.id === id) setActiveHint(null);
        }
        shown.get(id)?.dismiss();
    };

    const show = (id: number, hint: UpdateHint, tray: boolean, notifications: Notifications): void => {
        const {input, action, closeChoice} = presentation(hint, tray);
        const handle = notifications.notify({
            ...input,
            ...(action === null ? {} : {action: {label: hostText(action.label), run: () => choose(id, action.choice)}}),
            ...(closeChoice === null ? {} : {onClose: () => choose(id, closeChoice)}),
        });
        shown.set(id, handle);
        send({type: "update-hint-shown", id});
    };

    const ready = (): boolean => mounted && options.window.state.status === "ready";

    const flush = (): void => {
        if (!ready() || (pending.size === 0 && pendingFailures.length === 0)) return;
        const notifications = options.window.notifications();
        if (notifications === null) {
            options.report({level: "warn", event: "browser-host.update.no-notifications", message: "工作台没有交出通知服务，更新提示显示不了", data: {pending: pending.size + pendingFailures.length}});
            return;
        }
        for (const [id, {hint, tray}] of [...pending]) {
            pending.delete(id);
            show(id, hint, tray, notifications);
        }
        for (const failure of pendingFailures.splice(0)) {
            notifications.notify({
                tone: "warning",
                sticky: true,
                title: hostText("terminalCommand.failed.title"),
                message: hostText("terminalCommand.failed.message"),
                // 目录要能复制去改 PATH，通知正文不供选择，所以放详情；原因是壳给的英文诊断原文，不翻译，也只放详情。
                detail: `${failure.directory}\n${failure.reason}`,
            });
        }
    };

    const sync = (): void => {
        const state = options.window.state;
        if (state.status === "ready" && mounted) {
            if (reportedReady !== state.instanceId && send({type: "page-ready"})) reportedReady = state.instanceId;
            flush();
            return;
        }
        if (state.status !== "ready" && reportedReady !== null && send({type: "page-gone"})) reportedReady = null;
    };

    const stopListening = options.bridge.listen((message) => {
        if (message.type === "update-check-result") {
            const waiter = pendingChecks.get(message.requestId);
            if (waiter !== undefined) {
                pendingChecks.delete(message.requestId);
                waiter.cancelTimer();
                if (waiter.clearOutcomeId !== null && activeHint?.id === waiter.clearOutcomeId) {
                    setActiveHint(null);
                }
                waiter.resolve(message.result);
            }
            return;
        }
        if (message.type === "update-hint") {
            const {kind, version, outcomeId} = message.hint;
            if (kind === "updated" || kind === "update-failed") {
                // 壳给这两种提示都带结果的身份；没带的提示照常显示，只是认不出它是哪一条结果，不交给升级结果的订阅者。
                if (outcomeId === undefined) options.report({level: "warn", event: "browser-host.update.outcome-unidentified", message: "An update outcome hint came without an outcome id; it is shown but not reported", data: {kind}});
                else options.outcomes.publish({id: message.id, outcomeId, kind, version});
            }
            setActiveHint({id: message.id, hint: message.hint, tray: message.tray === true});
            if (shown.has(message.id)) return;
            pending.set(message.id, {hint: message.hint, tray: message.tray === true});
            flush();
            return;
        }
        if (message.type === "terminal-command-failed") {
            pendingFailures.push({reason: message.reason, directory: message.directory});
            flush();
            return;
        }
        if (message.type === "update-hint-end") {
            pending.delete(message.id);
            shown.get(message.id)?.dismiss();
            shown.delete(message.id);
            if (activeHint?.id === message.id) setActiveHint(null);
        }
    });
    const stopWatching = options.window.onChange(sync);
    const onPageHide = (): void => {
        if (reportedReady !== null && send({type: "page-gone"})) reportedReady = null;
    };
    options.page.addEventListener("pagehide", onPageHide);
    options.page.addEventListener("pageshow", sync);

    return {
        pagesMounted() {
            mounted = true;
            sync();
        },
        currentHint() {
            return activeHint;
        },
        onHint(listener) {
            hintListeners.add(listener);
            return () => void hintListeners.delete(listener);
        },
        choose,
        checkForUpdates() {
            if (disposed) return Promise.resolve({status: "unavailable"});
            const requestId = (nextCheckRequestId += 1);
            const clearOutcomeId = activeHint !== null && isOutcomeNotice(activeHint.hint.kind) ? activeHint.id : null;
            if (!send({type: "update-check", requestId})) {
                return Promise.resolve({status: "unavailable"});
            }
            return new Promise<ManualUpdateCheckResult>((resolve) => {
                const cancelTimer = clock.schedule(() => {
                    if (pendingChecks.delete(requestId)) {
                        if (clearOutcomeId !== null && activeHint?.id === clearOutcomeId) setActiveHint(null);
                        resolve({status: "failed"});
                    }
                }, MANUAL_UPDATE_CHECK_TIMEOUT_MS);
                pendingChecks.set(requestId, {resolve, cancelTimer, clearOutcomeId});
            });
        },
        dispose() {
            disposed = true;
            stopListening();
            stopWatching();
            options.page.removeEventListener("pagehide", onPageHide);
            options.page.removeEventListener("pageshow", sync);
            for (const [, waiter] of pendingChecks) {
                waiter.cancelTimer();
                waiter.resolve({status: "unavailable"});
            }
            pendingChecks.clear();
        },
    };
}
