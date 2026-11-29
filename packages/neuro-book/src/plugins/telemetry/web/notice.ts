/**
 * 窗口里的告知（docs/specs/telemetry/client.md 输出 2、3、15）：工作台通知，以及交给桌面插件首次启动向导的那一步（`telemetryWindowKey`）。
 *
 * 谁先出：窗口里没有桌面壳（浏览器）时，告知记录还没有就发通知。有桌面壳时等首次启动向导的宿主调 `noticeSettled`：向导不会打开、
 * 关掉时没经过那一步才发；经过了那一步（向导按“下一步”时已经写下记录）不发。一直不调就不发：宁可不告知、不发数据。
 *
 * 通知只在用户点了动作或关掉时调 `finishNotice({where: "workbench"})`，那时才算告知过；刷新、关窗没有点，下次照样出现。服务端写下
 * 记录后经 `changed` 推给所有窗口，别的窗口里那条随之撤掉。一页里至多发一次：撤掉、点掉之后，状态再变也不再发。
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
import type {NotificationHandle} from "nbook/plugins/workbench/shared/contracts";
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
            if (notified || notifications === null || status?.notice !== "missing") return;
            if (inDesktop && (outcome === null || outcome === "wizard-showed-notice")) return;
            notified = true;
            handle = notifications.notify({
                tone: "info",
                sticky: true,
                title: telemetryText("notice.toast.title"),
                message: telemetryText("notice.toast.message"),
                action: {label: telemetryText("notice.toast.open"), run: () => {
                    openSettings();
                    finish();
                }},
                onClose: finish,
            });
        };
        const take = (next: TelemetryStatus): void => {
            // 告知记录只会写下、不会撤回（一次运行里）：看到“告知过”之后又来的“没告知”是更早发出的读晚到了（`status()` 的回复与
            // `changed` 交错），不让它退回去发通知。
            status = status?.notice === "shown" && next.notice === "missing" ? {...next, notice: "shown"} : next;
            if (next.notice !== "missing" && handle !== null) {
                handle.dismiss();
                handle = null;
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
