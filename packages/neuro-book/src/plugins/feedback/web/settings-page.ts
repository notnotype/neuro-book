/**
 * 设置窗口“统计与隐私”页里“问卷与反馈”一组（docs/specs/feedback/surveys.md 输出 2、3、6、11、12、13）：`nbook.feedback` 贡献的 column 页面，只在用户层。
 * 窗口第一次显示这页时才激活。页面自己挂一份作答对话框（设置窗口没有工作台的浮层），“当前作答中的问卷”只在这个窗口里。
 *
 * 页面挂着期间订阅 `changed`：别的窗口交了答卷、服务端发出了一份或取到了新清单，列表跟着换。先订阅再读，读与订阅之间的变化不漏；
 * 订阅断了重新接上时（`onResync`）重读。读完再手动取一次清单（输出 2：距上一次成功不到 1 小时等情况下服务端不取，回此刻的状态）。
 * 卸载时退订。“Agent 碰到问题时”与“记下的问题”两行的数据是一份 `IssuesStore`（`issues.ts`，同反馈窗口里的问题报告页），挂载时开始、卸载时停。
 *
 * 用渲染函数包页面，组件在 `load()` 里动态导入：插件的合同测试在 bun test 里导入插件，bun 不能加载 `.vue`。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {defineComponent, h, onBeforeUnmount, onMounted, ref, shallowRef} from "vue";
import type {Component, PropType} from "vue";

import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {displayLocale, SETTINGS_PAGES_POINT, settingsKey, settingsPageEvent, TOGGLE_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {notificationsKey} from "nbook/plugins/workbench/shared/contracts";
import type {Notifications} from "nbook/plugins/workbench/shared/contracts";
import {windowDesktopKey} from "nbook/shared/host";
import type {SettingsService} from "nbook/shared/settings";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {FEEDBACK_PLUGIN, FEEDBACK_SECTION, feedbackContract} from "../shared/contracts";
import type {FeedbackView} from "../shared/contracts";
import {issuesContract} from "../shared/issues";
import {feedbackText} from "../shared/text";
import {createSurveyDialogSlot} from "./dialog-host";
import type {Warn} from "./dialog-host";
import {windowEnvironment} from "./environment";
import {IssuesStore, remoteIssuesApi} from "./issues";
import {useFeedbackText} from "./text";
import {OPEN_FEEDBACK_COMMAND} from "./window-host";

// “统计与隐私”页里排在“隐私”（20）之后。唯一的设置只在用户层。
const SURVEYS_PAGE: WrittenSettingsPageDeclaration = {
    title: feedbackText("settingsPages.nbook.feedback.title"),
    description: feedbackText("settingsPages.nbook.feedback.description"),
    icon: "i-lucide-message-square",
    category: "app",
    place: "privacy",
    order: 30,
    layout: "column",
    layers: ["user"],
    ownHeadings: true,
    settingRows: true,
    keywords: [feedbackText("keywords.surveys"), feedbackText("keywords.issues"), feedbackText("keywords.write")],
};

interface HostInput {
    readonly page: Component;
    readonly dialog: Component;
    readonly remote: RemoteUse<typeof feedbackContract>;
    readonly issuesRemote: RemoteUse<typeof issuesContract>;
    readonly settings: SettingsService;
    readonly desktop: boolean;
    /** 设置窗口的通知服务；拿不到时“参加”打不开只记诊断。 */
    readonly notifications: Notifications | null;
    /** 打开反馈窗口；没有工作台的窗口为 null，页面不画那两行。 */
    readonly open: ((tab: "write" | "issues") => void) | null;
    readonly warn: Warn;
}

/**
 * 设置窗口给页面 `context`；这里拆成页面要的几样，连同配置服务与读到的状态交给页面组件（页面因此能在 Lab 里直接摆）。
 *
 * 状态只收最后的那份：`state()`、`refresh()` 的回复与 `changed` 推来的状态按到达窗口的先后排，后发出的读与后到的推送盖掉先前的；
 * 收到 `changed` 时在途的读作废（它的回复是服务端推这份之前读的，晚到也不盖掉）。读不到时列表保持原样，记一条诊断。
 */
function surveysHost(input: HostInput): Component {
    const {remote, warn} = input;
    return defineComponent({
        name: "FeedbackSettingsHost",
        inheritAttrs: false,
        props: {context: {type: Object as PropType<SettingsPageContext>, required: true}},
        setup(props) {
            const view = shallowRef<FeedbackView | null>(null);
            const cancelling = ref<ReadonlyArray<string>>([]);
            // 发送设置行的数据：同反馈窗口里的“Agent 遇到的问题”页一份来源，别处回答之后服务端推来，这一行随之更新。
            const issues = new IssuesStore({api: remoteIssuesApi(input.issuesRemote), warn});
            const text = useFeedbackText();
            // 回答没写到服务端（断开、超时）：选中项不会动，同设置窗口里别的行一样交给窗口的写入失败通知，用户才知道要再试。
            const answerIssueSetting = async (value: "auto" | "never"): Promise<void> => {
                await issues.answer(value);
                if (issues.failure.value === "answer") props.context.reportWriteFailure(text("page.issues.title"), {reason: text("page.issues.writeFailed")});
            };
            const dialog = createSurveyDialogSlot({remote, warn, environment: () => windowEnvironment({desktop: input.desktop, locale: displayLocale(input.settings)})});
            let reads = 0;
            let release: (() => void) | null = null;
            let unmounted = false;
            const read = async (how: "state" | "refresh"): Promise<void> => {
                reads += 1;
                const mine = reads;
                const result = how === "state" ? await remote.state({}) : await remote.refresh({});
                if (unmounted || mine !== reads) return;
                if (result.ok) view.value = result.value;
                else warn("feedback.state-unreadable", "the surveys page could not read the survey state", {failure: result.code, how});
            };
            /**
             * 行上的“参加”：同邀请的“参加”，先读一次状态、按此刻的样子决定（共用记录的别的进程可能已经交过，`changed` 推不到这里）。
             * 读到的也是一份更新的状态，按读的先后规则收下。打不开时发一条不常驻的通知说明，没有通知服务时只记诊断。
             */
            const join = async (surveyId: string): Promise<void> => {
                reads += 1;
                const mine = reads;
                const result = await remote.state({});
                if (unmounted) return;
                if (!result.ok) {
                    warn("feedback.join-unreadable", "the survey could not be opened: the surveys page could not read the survey state", {failure: result.code});
                    input.notifications?.notify({tone: "info", sticky: false, message: feedbackText("joinFailed.unreadable")});
                    return;
                }
                if (mine === reads) view.value = result.value;
                const entry = result.value.entries.find((candidate) => candidate.surveyId === surveyId);
                if (entry?.survey !== null && entry?.survey !== undefined && entry.state === "open") {
                    dialog.show(entry.survey);
                    return;
                }
                warn("feedback.join-gone", "the survey can no longer be answered", {state: entry?.state ?? "missing"});
                input.notifications?.notify({tone: "info", sticky: false, message: feedbackText("joinFailed.gone")});
            };
            const cancel = async (surveyId: string): Promise<void> => {
                if (cancelling.value.includes(surveyId)) return;
                cancelling.value = [...cancelling.value, surveyId];
                const result = await remote.cancel({surveyId});
                cancelling.value = cancelling.value.filter((id) => id !== surveyId);
                if (unmounted) return;
                if (!result.ok) {
                    warn("feedback.cancel-unreachable", "the surveys page could not cancel sending a response", {failure: result.code});
                    return;
                }
                // 删掉了的经 `changed` 推来；不能取消的（已经有请求发出过）状态多半也已变过，重读一次让行尾跟上。
                if (result.value.outcome === "not-cancellable") void read("state");
            };
            onMounted(async () => {
                void issues.start();
                const subscribed = await remote.events.changed.subscribe({}, (next) => {
                    reads += 1;
                    view.value = next;
                }, {onResync: () => void read("state")});
                if (subscribed.ok) {
                    if (unmounted) subscribed.value.release();
                    else release = () => subscribed.value.release();
                } else {
                    warn("feedback.state-unsubscribed", "the surveys page will not follow survey changes", {failure: subscribed.code});
                }
                if (unmounted) return;
                await read("state");
                if (!unmounted) await read("refresh");
            });
            onBeforeUnmount(() => {
                unmounted = true;
                issues.stop();
                release?.();
            });
            return () => [
                h(input.page, {
                    settings: input.settings,
                    writable: props.context.writable.value,
                    reportWriteFailure: props.context.reportWriteFailure,
                    view: view.value,
                    cancelling: cancelling.value,
                    issueStatus: issues.status.value,
                    issueCounts: issues.loaded.value ? {total: issues.reports.value.length, pending: issues.pending.value.length} : null,
                    canOpen: input.open !== null,
                    onOpen: (tab: "write" | "issues") => input.open?.(tab),
                    onAnswerIssueSetting: (value: "auto" | "never") => void answerIssueSetting(value),
                    onJoin: (surveyId: string) => void join(surveyId),
                    onCancel: (surveyId: string) => void cancel(surveyId),
                }),
                dialog.render(input.dialog),
            ];
        },
    });
}

export const surveysPageEntry = defineEntry({
    id: "surveys-page",
    location: "browser",
    dependencies: [{key: diagnosticsKey}, {key: settingsKey}, {key: windowDesktopKey, required: false}, {key: notificationsKey, required: false}, {key: commandServiceKey, required: false}],
    activationEvents: [settingsPageEvent(FEEDBACK_SECTION)],
    contributions: [{capability: SETTINGS_PAGES_POINT, id: FEEDBACK_SECTION, declaration: SURVEYS_PAGE}],
    activate: async (context) => {
        const diagnostics = context.services.require(diagnosticsKey);
        const settings = context.services.require(settingsKey);
        const [desktopResolved, notificationsResolved, commandsResolved] = await Promise.all([
            context.services.resolve(windowDesktopKey, {signal: context.signal}),
            context.services.resolve(notificationsKey, {signal: context.signal}),
            context.services.resolve(commandServiceKey, {signal: context.signal}),
        ]);
        const commands = commandsResolved.status === "resolved" ? commandsResolved.instance : null;
        // 先关掉设置窗口（这一页开着，窗口一定开着，切换就是关），再打开反馈窗口。有没保存的改动时窗口先问、不关，反馈窗口也不开。
        const open = commands === null ? null : (tab: "write" | "issues"): void => {
            void commands.execute(TOGGLE_SETTINGS_COMMAND, {}).then((closed) => (closed.ok ? commands.execute(OPEN_FEEDBACK_COMMAND, {tab}, {source: "user"}) : closed));
        };
        const desktop = desktopResolved.status === "resolved" && desktopResolved.instance.available;
        const notifications = notificationsResolved.status === "resolved" ? notificationsResolved.instance : null;
        const remote = context.remote.use(feedbackContract);
        const issuesRemote = context.remote.use(issuesContract);
        // 问卷的诊断同遥测，一律 `warn`、不带错误码（`data.code` 会被本机统计记成错误码）。
        const warn: Warn = (event, message, data) => {
            diagnostics.record({level: "warn", event, message, ...(data === undefined ? {} : {data}), source: {plugin: FEEDBACK_PLUGIN}});
        };
        return {contributions: {[SETTINGS_PAGES_POINT]: {
            [FEEDBACK_SECTION]: settingsPage(async () => {
                const [page, dialog] = await Promise.all([import("./components/SurveySettingsPage.vue"), import("./components/SurveyDialog.vue")]);
                return surveysHost({page: page.default, dialog: dialog.default, remote, issuesRemote, settings, desktop, notifications, open, warn});
            }),
        }}};
    },
});
