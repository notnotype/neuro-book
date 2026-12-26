/**
 * 工作台页里的问卷（docs/specs/feedback/surveys.md 输出 5、7；计划 3.6 的 `invite.ts`）：收邀请、发工作台通知，前台报告，以及作答
 * 对话框的浮层宿主。
 *
 * 浮层总是贡献：贡献点要求每条贡献都有实现，没有通知服务的窗口（设置窗口、测试窗口）里浮层也挂不上，交出的组件不画任何东西。
 *
 * 邀请：服务端入口只把邀请交给一个合格的窗口（订阅着 `invited`、前台报告新鲜、近来有过真实输入，`backend/inviter.ts`），交出之后
 * 不补发。所以只有拿得到通知服务的窗口才订阅 `invited`、才报告前台：订阅着却发不出通知的窗口会白白吞掉这次邀请。点“参加”时先读
 * 一次状态，取那份问卷此刻的样子：通知发出到点下之间，问卷可能已经离开清单、在别的窗口里交过，那时不打开。
 *
 * 草稿提醒（messages.md 输出 8，issue-reports.md 输出 15）：同一套订阅还订阅 `reminded`，服务端把提醒只交给两个事件都订阅着的窗口。通知常驻，
 * 动作“审阅”执行命令 `nbook.feedback.open`（`open.ts`）；同一时刻只留最新的一条：新的提醒来时先移除旧的（`dismiss`，不算用户关闭、不回告：窗口
 * 仍占着这一类通知的位置），再发新的。没有命令服务的窗口打不开反馈窗口，所以不订阅 `reminded`，提醒就不会交给它。
 *
 * 问题报告的询问（issue-reports.md 输出 9、10、15）：再订阅 `inquired` 与 `inquiryWithdrawn`；服务端把询问只交给三个事件（`invited`、`reminded`、
 * `inquired`）都订阅着的窗口，所以三个都建好之后才报前台。通知常驻，标题问要不要把问题发给开发者，正文写份数与不带什么，动作“查看”执行命令
 * `nbook.feedback.open {tab: "issues"}`（用户在页上回答，窗口不替他选）。关闭只回告 `noticeSettled({kind: "inquiry"})`，不写发送设置。
 * 发送设置有了回答（来源不分）时服务端推 `inquiryWithdrawn`，窗口把通知移除：同样用 `dismiss`，不算用户关闭、不回告（服务端已经撤回了）。
 * 同样要命令服务，所以没有它的窗口不订阅 `reminded` 与 `inquired`。
 *
 * 回告：邀请、提醒与询问被用户“点动作”“点关闭”或被通知中心挤出（超过 100 条，`onRemoved` 的 `evicted`）时各调一次 `noticeSettled(kind)`，服务端据此把下一条交出去
 * （`backend/notices.ts`）。每条通知只回告第一次（先关弹出的、再在通知中心点动作，两条路都会走到）。发出方自己 `dismiss`（换新的、询问撤回）不回告。
 *
 * 前台报告（计划 3.6）：窗口拿到、失去焦点，页面显示、隐藏，各报一次；指针按下、按键报一次，至多每分钟一次（节流只看上一次因输入
 * 而报的时刻，同遥测的 `presence.ts`，按两次之差的绝对值比，墙钟往回拨不会一直不报）；窗口在前台时每 60 秒续报一次，服务端把
 * 90 秒内没续报的当作不在前台。`input` 只说“上一次报告以来有过真实输入”，被节流掉的输入随下一次报告带上；续报不凭空造输入，
 * 服务端也不按它刷新“有过输入”。
 *
 * 这个文件在后端的类型检查范围里，没有 DOM 类型：`document` 从 `globalThis` 取，只写用到的成员。入口也会在没有页面的宿主里激活
 * （窗口合同测试用 Bun），那里没有 `document`，不报前台。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext} from "@notnotype/nb-runtime/plugins";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {defineComponent} from "vue";

import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {displayLocale, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {notificationsKey, WORKBENCH_OVERLAYS_POINT} from "nbook/plugins/workbench/shared/contracts";
import type {NotificationHandle, NotificationRemoval} from "nbook/plugins/workbench/shared/contracts";
import type {WorkbenchOverlayImplementation} from "nbook/plugins/workbench/web/contracts";
import {clockKey, windowDesktopKey} from "nbook/shared/host";

import {FEEDBACK_PLUGIN, feedbackContract} from "../shared/contracts";
import type {Inquiry, Invite, Reminder} from "../shared/contracts";
import {feedbackText} from "../shared/text";
import {createSurveyDialogSlot} from "./dialog-host";
import type {Warn} from "./dialog-host";
import {windowEnvironment} from "./environment";
import {OPEN_FEEDBACK_COMMAND} from "./window-host";

/** 两次因输入而报之间至少隔这么久；窗口在前台时也按这个间隔续报。 */
export const PRESENCE_INTERVAL_MS = 60_000;

const SURVEY_OVERLAY = "nbook.feedback.survey";

/** 算作用户输入的事件。 */
const INPUT_EVENTS = ["pointerdown", "keydown"] as const;

type Listener = () => void;
interface ListenerTarget {
    addEventListener(type: string, listener: Listener, options?: {readonly capture?: boolean; readonly passive?: boolean}): void;
    removeEventListener(type: string, listener: Listener, options?: {readonly capture?: boolean}): void;
}
interface PageDocument extends ListenerTarget {
    readonly visibilityState: string;
    hasFocus(): boolean;
}

export const inviteEntry = defineEntry({
    id: "invite",
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [
        {key: diagnosticsKey},
        {key: clockKey},
        {key: settingsKey},
        {key: notificationsKey, required: false},
        {key: windowDesktopKey, required: false},
        {key: commandServiceKey, required: false},
    ],
    contributions: [{capability: WORKBENCH_OVERLAYS_POINT, id: SURVEY_OVERLAY, declaration: {}}],
    activate: async (context) => {
        const diagnostics = context.services.require(diagnosticsKey);
        const clock = context.services.require(clockKey);
        const settings = context.services.require(settingsKey);
        const [notificationsResolved, desktopResolved, commandsResolved] = await Promise.all([
            context.services.resolve(notificationsKey, {signal: context.signal}),
            context.services.resolve(windowDesktopKey, {signal: context.signal}),
            context.services.resolve(commandServiceKey, {signal: context.signal}),
        ]);
        const notifications = notificationsResolved.status === "resolved" ? notificationsResolved.instance : null;
        const commands = commandsResolved.status === "resolved" ? commandsResolved.instance : null;
        const inDesktop = desktopResolved.status === "resolved" && desktopResolved.instance.available;
        const remote = context.remote.use(feedbackContract);
        // 问卷的诊断同遥测，一律 `warn`、不带错误码（`data.code` 会被本机统计记成错误码）：失败码放在 `failure` 里。
        const warn: Warn = (event, message, data) => {
            diagnostics.record({level: "warn", event, message, ...(data === undefined ? {} : {data}), source: {plugin: FEEDBACK_PLUGIN}});
        };

        const dialog = createSurveyDialogSlot({remote, warn, environment: () => windowEnvironment({desktop: inDesktop, locale: displayLocale(settings)})});
        const overlay: WorkbenchOverlayImplementation = {
            // `.vue` 只在 load() 里动态导入：插件的合同测试在 bun test 里导入本文件，bun 不能加载 `.vue`。
            load: async () => {
                if (notifications === null) return defineComponent({name: "FeedbackSurveyOverlay", setup: () => () => null});
                const component = (await import("./components/SurveyDialog.vue")).default;
                return defineComponent({name: "FeedbackSurveyOverlay", setup: () => () => dialog.render(component)});
            },
        };
        const contributions = {[WORKBENCH_OVERLAYS_POINT]: {[SURVEY_OVERLAY]: overlay}};
        if (notifications === null) return {contributions};

        // 打不开时用户点了“参加”却什么也没出现：发一条不常驻的通知说明，诊断照记。
        const join = async (invite: Invite): Promise<void> => {
            const result = await remote.state({});
            if (!result.ok) {
                // 入口停止时在途的读取以取消结算，窗口已经不在了，不用告诉谁。
                if (context.signal.aborted) return;
                warn("feedback.join-unreadable", "the survey could not be opened: the window could not read the survey state", {failure: result.code});
                notifications.notify({tone: "info", sticky: false, message: feedbackText("joinFailed.unreadable")});
                return;
            }
            const entry = result.value.entries.find((candidate) => candidate.surveyId === invite.surveyId);
            if (entry === undefined || entry.survey === null || entry.state !== "open") {
                warn("feedback.join-gone", "the invited survey can no longer be answered", {state: entry?.state ?? "missing"});
                notifications.notify({tone: "info", sticky: false, message: feedbackText("joinFailed.gone")});
                return;
            }
            dialog.show(entry.survey);
        };
        // 告诉服务端这一类通知被移除了：它据此把下一条交出去。不等回应，失败只记诊断。
        const settled = (kind: "invite" | "reminder" | "inquiry"): void => {
            void remote.noticeSettled({kind}).then((result) => {
                if (result.ok || context.signal.aborted) return;
                warn("feedback.notice-settle-failed", "the server could not be told that a notice was removed", {kind, failure: result.code});
            });
        };
        // 每条通知各建一份：用户先关掉弹出的那一份、再在通知中心里点动作（或相反）时，两条路都会走到这里，回告只发第一次，
        // 免得服务端把同一条通知算成两次移除、多交一条出去。
        const settleOnce = (kind: "invite" | "reminder" | "inquiry"): (() => void) => {
            let done = false;
            return () => {
                if (done) return;
                done = true;
                settled(kind);
            };
        };
        // 通知被中心挤出时用户没有任何动作，`onClose` 与动作都不会再来：靠 `onRemoved` 回告。
        const settleWhenEvicted = (settle: () => void) => (reason: NotificationRemoval): void => {
            if (reason === "evicted") settle();
        };
        const subscribed = await remote.events.invited.subscribe({}, (invite) => {
            const settle = settleOnce("invite");
            notifications.notify({
                tone: "neutral",
                background: true,
                sticky: true,
                title: invite.title,
                message: feedbackText("invite.message", {count: invite.questions}),
                action: {label: feedbackText("invite.join"), run: () => {
                    settle();
                    void join(invite);
                }},
                onClose: settle,
                onRemoved: settleWhenEvicted(settle),
            });
        });
        if (!subscribed.ok) {
            warn("feedback.invite-unsubscribed", "survey invitations will not reach this window", {failure: subscribed.code});
            return {contributions};
        }
        context.onStop(() => subscribed.value.release());

        // 草稿提醒：服务端要两个事件都订阅了才把提醒交给这个窗口，所以两个都建好之后才报前台。
        if (commands !== null) {
            let current: NotificationHandle | null = null;
            const remind = (reminder: Reminder): void => {
                // 替换旧的：`dismiss` 不触发 `onClose`，窗口仍占着这一类通知的位置，不回告。
                current?.dismiss();
                const settle = settleOnce("reminder");
                current = notifications.notify({
                    tone: "neutral",
                    background: true,
                    sticky: true,
                    message: feedbackText("notice.reminder.message"),
                    action: {label: feedbackText("notice.reminder.review"), run: () => {
                        settle();
                        void commands.execute(OPEN_FEEDBACK_COMMAND, {draftId: reminder.draft}, {source: "user"});
                    }},
                    onClose: settle,
                onRemoved: settleWhenEvicted(settle),
                });
            };
            const reminded = await remote.events.reminded.subscribe({}, remind);
            if (reminded.ok) context.onStop(() => reminded.value.release());
            else warn("feedback.reminder-unsubscribed", "draft reminders will not reach this window", {failure: reminded.code});

            // 问题报告的询问：同提醒一条路；撤回时把通知移除。
            let inquiry: NotificationHandle | null = null;
            const inquire = (inquired: Inquiry): void => {
                inquiry?.dismiss();
                const settle = settleOnce("inquiry");
                inquiry = notifications.notify({
                    tone: "neutral",
                    background: true,
                    sticky: true,
                    title: feedbackText("notice.inquiry.title"),
                    message: feedbackText("notice.inquiry.message", {count: inquired.count}),
                    action: {label: feedbackText("notice.inquiry.view"), run: () => {
                        settle();
                        void commands.execute(OPEN_FEEDBACK_COMMAND, {tab: "issues"}, {source: "user"});
                    }},
                    onClose: settle,
                onRemoved: settleWhenEvicted(settle),
                });
            };
            const inquired = await remote.events.inquired.subscribe({}, inquire);
            if (inquired.ok) context.onStop(() => inquired.value.release());
            else warn("feedback.inquiry-unsubscribed", "issue report inquiries will not reach this window", {failure: inquired.code});
            const withdrawn = await remote.events.inquiryWithdrawn.subscribe({}, () => {
                inquiry?.dismiss();
                inquiry = null;
            });
            if (withdrawn.ok) context.onStop(() => withdrawn.value.release());
            else warn("feedback.inquiry-withdraw-unsubscribed", "withdrawn issue report inquiries will not reach this window", {failure: withdrawn.code});
        }
        reportPresence(context, remote, clock, warn);
        return {contributions};
    },
});

/** 前台报告（见文件头）。订阅了 `invited` 之后才开始：服务端只把订阅着的窗口当作候选。 */
function reportPresence(context: ActivationContext, remote: RemoteUse<typeof feedbackContract>, clock: RuntimeClock, warn: Warn): void {
    const page = (globalThis as {readonly document?: PageDocument}).document;
    if (page === undefined) return;
    // 有 `document` 的宿主就是页面，`globalThis` 是窗口。
    const view = globalThis as unknown as ListenerTarget;
    const foreground = (): boolean => page.visibilityState === "visible" && page.hasFocus();

    /** 上一次报告以来有过真实输入、还没报出去。 */
    let input = false;
    let lastInputReport: number | null = null;
    // 连不上服务端时每分钟都会失败一次：同一个失败码只记一条，成功一次之后再记。
    let failed: string | null = null;
    const report = async (): Promise<void> => {
        const carried = input;
        input = false;
        const result = await remote.reportPresence({foreground: foreground(), input: carried});
        if (result.ok) {
            failed = null;
            return;
        }
        // 没报出去的输入留给下一次。
        if (carried) input = true;
        // 入口停止时在途的调用以取消结算，不是问题。
        if (context.signal.aborted || failed === result.code) return;
        failed = result.code;
        warn("feedback.presence-failed", "the window could not report whether it is in the foreground", {failure: result.code});
    };
    const onInput = (): void => {
        input = true;
        const now = clock.now();
        if (lastInputReport !== null && Math.abs(now - lastInputReport) < PRESENCE_INTERVAL_MS) return;
        lastInputReport = now;
        void report();
    };
    const onChange = (): void => void report();

    let cancel: (() => void) | null = null;
    const tick = (): void => {
        if (foreground()) void report();
        cancel = clock.schedule(tick, PRESENCE_INTERVAL_MS);
    };

    for (const type of INPUT_EVENTS) page.addEventListener(type, onInput, {capture: true, passive: true});
    page.addEventListener("visibilitychange", onChange);
    view.addEventListener("focus", onChange);
    view.addEventListener("blur", onChange);
    void report();
    cancel = clock.schedule(tick, PRESENCE_INTERVAL_MS);
    context.onStop(() => {
        cancel?.();
        for (const type of INPUT_EVENTS) page.removeEventListener(type, onInput, {capture: true});
        page.removeEventListener("visibilitychange", onChange);
        view.removeEventListener("focus", onChange);
        view.removeEventListener("blur", onChange);
    });
}
