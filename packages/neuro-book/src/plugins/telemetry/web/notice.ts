/**
 * 窗口里的告知（docs/specs/telemetry/client.md 输出 2、3、15）：工作台通知，以及交给桌面插件首次启动向导的那一步（`telemetryWindowKey`）。
 *
 * 谁先出：窗口里没有桌面壳（浏览器）时，告知记录还没有就发通知。有桌面壳时等首次启动向导的宿主调 `noticeSettled`：向导不会打开、
 * 关掉时没经过那一步才发；经过了那一步（向导按“下一步”时已经写下记录）不发。一直不调就不发：宁可不告知、不发数据。
 *
 * 再次告知（输出 14）：记录已有、`status()` 的 `renotice` 不为 null 时发，文案按它的种类选；入口与“谁先出”同第一次（桌面里记录已有，
 * 向导不会打开，所以是 `wizard-will-not-open` 之后发）。这一页里打开了停着的那一档时 `renotice` 才变成不为 null，那时随之发。同样只在点了动作或关掉时交 `finishNotice({where: "workbench"})`，服务端据记录
 * 版本落后把它改成最新版本。
 *
 * 通知只在用户点了动作或关掉时调 `finishNotice({where: "workbench"})`，那时才算告知过；刷新、关窗没有点，下次照样出现。服务端写下
 * 记录后经 `changed` 推给所有窗口，别的窗口里那条随之撤掉。一页里至多发一次：撤掉、点掉之后，状态再变也不再发；还开着的那条换了种类时换成新的一条。
 *
 * 先订阅 `changed` 再读 `status()`：反过来，读与订阅之间别的窗口写下的记录会被漏掉，这一页就留着一条已经告知过的通知。订阅断了
 * 重新接上时（`onResync`）重读一次。
 *
 * 通知服务、桌面壳、命令服务都是可选依赖：没有工作台的窗口（设置窗口、测试窗口）没有通知服务，这里只交出窗口服务、不发通知。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";

import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {OPEN_SETTINGS_COMMAND, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {notificationsKey} from "nbook/plugins/workbench/shared/contracts";
import type {NotificationHandle, NotificationInput} from "nbook/plugins/workbench/shared/contracts";
import {windowDesktopKey} from "nbook/shared/host";

import {TELEMETRY_PLUGIN, TELEMETRY_SECTION, telemetryContract, telemetryWindowKey} from "../shared/contracts";
import type {NoticeOutcome, TelemetryStatus, TelemetryWindowService} from "../shared/contracts";
import {telemetryText} from "../shared/text";
import {createWizardStep} from "./wizard-step";

export const noticeEntry = defineEntry({
    id: "notice",
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [
        {key: diagnosticsKey},
        {key: settingsKey},
        {key: notificationsKey, required: false},
        {key: windowDesktopKey, required: false},
        {key: commandServiceKey, required: false},
    ],
    provides: [telemetryWindowKey],
    activate: async (context) => {
        const diagnostics = context.services.require(diagnosticsKey);
        const settings = context.services.require(settingsKey);
        const [notificationsResolved, desktopResolved, commandsResolved] = await Promise.all([
            context.services.resolve(notificationsKey, {signal: context.signal}),
            context.services.resolve(windowDesktopKey, {signal: context.signal}),
            context.services.resolve(commandServiceKey, {signal: context.signal}),
        ]);
        const notifications = notificationsResolved.status === "resolved" ? notificationsResolved.instance : null;
        const inDesktop = desktopResolved.status === "resolved" && desktopResolved.instance.available;
        const commands = commandsResolved.status === "resolved" ? commandsResolved.instance : null;
        const remote = context.remote.use(telemetryContract);
        // 遥测自己的诊断一律 `warn`、不带错误码：带了码会被本机统计记成错误码，再出现在下一份使用档里。失败码放在 `failure` 里。
        const warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>): void => {
            diagnostics.record({level: "warn", event, message, ...(data === undefined ? {} : {data}), source: {plugin: TELEMETRY_PLUGIN}});
        };

        let status: TelemetryStatus | null = null;
        let outcome: NoticeOutcome | null = null;
        let handle: NotificationHandle | null = null;
        /** 发出去的那一条是哪一种（`noticeKind`）：状态变得不再要这一种时撤掉。 */
        let shownKind: string | null = null;
        /** 这一页已经发过通知（不论之后撤掉、点掉）：不再发第二次。 */
        let notified = false;

        const finish = (): void => {
            handle = null;
            void remote.finishNotice({where: "workbench"}).then((result) => {
                // 入口停止时在途的调用以取消结算，不是问题。没写下的，下次打开时照样告知。
                if (result.ok || context.signal.aborted) return;
                warn("telemetry.notice-not-recorded", "the window could not record that the telemetry notice was shown", {failure: result.code});
            });
        };
        const openSettings = (): void => {
            if (commands === null) {
                warn("telemetry.notice-open-failed", "the privacy page could not be opened: no command service in this window");
                return;
            }
            void commands.execute(OPEN_SETTINGS_COMMAND, {section: TELEMETRY_SECTION}).then((result) => {
                if (!result.ok) warn("telemetry.notice-open-failed", "the privacy page could not be opened", {failure: result.code});
            });
        };
        const evaluate = (): void => {
            const kind = noticeKind(status);
            if (notified || notifications === null || status === null || kind === null) return;
            if (inDesktop && (outcome === null || outcome === "wizard-showed-notice")) return;
            notified = true;
            shownKind = kind;
            handle = notifications.notify({
                tone: "info",
                sticky: true,
                ...noticeText(status),
                action: {label: telemetryText("notice.toast.open"), run: () => {
                    openSettings();
                    finish();
                }},
                onClose: finish,
            });
        };
        const take = (next: TelemetryStatus): void => {
            status = forward(status, next);
            const kind = noticeKind(status);
            if (handle !== null && kind !== shownKind) {
                handle.dismiss();
                handle = null;
                // 还开着的那条换了种类（这一页里开关了一档，再次告知涉及的档跟着变）：换成新的一条，不算第二次发。
                if (kind !== null) notified = false;
            }
            evaluate();
        };
        const read = async (): Promise<void> => {
            const result = await remote.status({});
            if (result.ok) take(result.value);
            else if (!context.signal.aborted) warn("telemetry.status-unreadable", "the window could not read the telemetry status; no notice is shown", {failure: result.code});
        };
        const subscribed = await remote.events.changed.subscribe({}, take, {onResync: () => void read()});
        if (subscribed.ok) context.onStop(() => subscribed.value.release());
        else warn("telemetry.notice-unsubscribed", "telemetry status changes will not reach this window", {failure: subscribed.code});
        // 第一次读完之前 `wizardStep()` 等着它：环境变量关掉了遥测时，向导不加这一步。
        const firstRead = read();

        const step = createWizardStep({settings, remote, component: async () => (await import("./components/TelemetryWizardStep.vue")).default, report: warn});
        const service: TelemetryWindowService = {
            async wizardStep() {
                await firstRead;
                return status === null || status.notice === "off" ? null : step;
            },
            noticeSettled(settled) {
                outcome = settled;
                evaluate();
            },
        };
        return {services: [provideService(telemetryWindowKey, service)]};
    },
});

/**
 * 告知只往前走（一次运行里）：记录只会写下、不会撤回，记录里的清单版本只升不降。看到“告知过”之后又来的“没告知”、记录的版本比已经
 * 看到的低的，是更早发出的读晚到了（`status()` 的回复与 `changed` 交错），不让它退回去发通知。版本相同时“要不要再次告知”照新来的：
 * 它随设置变（打开一档时那一档停着、要再次告知，client.md 输出 14）。
 */
function forward(previous: TelemetryStatus | null, next: TelemetryStatus): TelemetryStatus {
    if (previous?.notice !== "shown" || next.notice === "off") return next;
    if (next.notice === "missing" || behind(next.recorded, previous.recorded)) return {...next, notice: "shown", recorded: previous.recorded, renotice: previous.renotice};
    return next;
}

/** 记录的版本 `next` 比 `previous` 低（任一档更低，或已有记录时读到没有）。 */
function behind(next: TelemetryStatus["recorded"], previous: TelemetryStatus["recorded"]): boolean {
    if (previous === null) return false;
    return next === null || next.anonymous < previous.anonymous || next.usage < previous.usage;
}

/** 此刻要发的是哪一条告知：第一次的、再次告知的哪一种；不用发为 null。 */
function noticeKind(status: TelemetryStatus | null): string | null {
    if (status === null || status.notice === "off") return null;
    if (status.notice === "missing") return "first";
    const renotice = status.renotice;
    if (renotice === null) return null;
    return renotice.kind === "category" ? "category" : `${renotice.kind}:${renotice.tiers}`;
}

/** 告知的标题与正文（client.md 输出 2、14）：第一次的、使用档新增类别、几档新增字段。 */
function noticeText(status: TelemetryStatus): Pick<NotificationInput, "title" | "message"> {
    const renotice = status.notice === "shown" ? status.renotice : null;
    if (renotice === null) return {title: telemetryText("notice.toast.title"), message: telemetryText("notice.toast.message")};
    if (renotice.kind === "category") return {title: telemetryText("notice.renotice.category.title"), message: telemetryText("notice.renotice.category.message")};
    return {title: telemetryText("notice.renotice.changed"), message: telemetryText(`notice.renotice.${renotice.kind}.${renotice.tiers}`)};
}
