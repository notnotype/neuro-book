/**
 * `nbook.feedback` 的服务端入口（docs/specs/feedback/surveys.md）：取问卷清单（`fetcher.ts`）、选窗口交出邀请（`inviter.ts`）、存下与
 * 发送答卷（`sender.ts`），状态都在一条用户层的记录里（`state.ts`）。
 *
 * 远程合同 `feedbackContract` 在每条路径上都交出（内核要求交出的与 `remoteProvides` 一致）：记录打不开时窗口照样调得通，看到的是空的
 * 问卷入口，提交回“提交失败”。
 *
 * 前提（surveys.md“输入与前置条件”）：
 * - 联网：发行构建、收件地址不为空、`NBOOK_TELEMETRY` 不是 `off`。启动时定下，这次运行里不变。
 * - 自动取清单与邀请：联网的前提，加上遥测的“基础统计”开着（经设置服务现读），加上遥测的只读查询说告知在这次运行之前就已写下。
 *   遥测的服务端插件不在、或它的查询失效时按没告知过。
 *
 * 停止：先中止在途的请求，撤掉排好的计时与设置的监听，再等取清单、发送、邀请的队列走完；队列里的结算写入因此落在存储停止之前。
 */

import {homedir, tmpdir, userInfo} from "node:os";
import {platform} from "node:process";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {eventSource, provideRemote} from "@notnotype/nb-runtime/remote";
import type {EventSource, RemoteImplementation, RemoteProvision} from "@notnotype/nb-runtime/remote";

import {errorText} from "nbook/backend/egress";
import {earliestStateRootTime} from "nbook/backend/install-day";
import {networkKey} from "nbook/plugins/network/shared/contracts";
import {displayLocale, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {dayNumber} from "nbook/plugins/stats/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import type {SettingsService} from "nbook/shared/settings";
import type {StorageService} from "nbook/shared/storage";
import {telemetryNoticeKey, telemetrySettings} from "nbook/plugins/telemetry/shared/contracts";
import type {TelemetryNoticeQuery} from "nbook/plugins/telemetry/shared/contracts";
import {clockKey, startupEnvKey, stateRootKey, userDirectoriesKey} from "nbook/shared/host";
import {localDate} from "nbook/shared/local-date";
import {PRODUCT_STAGE, PRODUCT_VERSION} from "nbook/shared/product";
import {projectsKey} from "nbook/shared/projects";
import {RUN_FORM_ENV, runFormOf} from "nbook/shared/run-form";
import type {RecordHandle} from "nbook/shared/storage";
import {envTurnsOff, TELEMETRY_ENV} from "nbook/shared/telemetry-env";

import {descriptor} from "../plugin";
import {FEEDBACK_STATE, feedbackContract, feedbackSettings} from "../shared/contracts";
import {emptyIssues, FEEDBACK_ISSUES, FEEDBACK_REPORT_TOOL, issuesContract} from "../shared/issues";
import type {IssueBlocked, IssueEnvironment, IssueList, IssueSettingStatus} from "../shared/issues";
import {FEEDBACK_DRAFT_TOOL, FEEDBACK_DRAFTS, FEEDBACK_OUTBOX, messagesContract} from "../shared/messages";
import type {DraftSummary, OutboxView} from "../shared/messages";
import type {CancelOutcome, FeedbackEntry, FeedbackState, FeedbackView, Inquiry, InquiryWithdrawn, Invite, NetworkState, Reminder, SubmitOutcome} from "../shared/contracts";
import {eligible} from "./audience";
import type {LocalFacts} from "./audience";
import {ListFetcher} from "./fetcher";
import {agentKey, TOOLS_POINT} from "nbook/plugins/agent/shared/contracts";

import {RecordCell} from "./cell";
import {Inquirer} from "./inquiry";
import {Inviter} from "./inviter";
import {IssueSender, postIssues} from "./issue-sender";
import {IssueSettingFollower} from "./issue-setting";
import {IssueService} from "./issues";
import {KnownValueCollector} from "./known-values";
import {Notices} from "./notices";
import {MessageService} from "./messages";
import {RecentErrorRing} from "./recent-errors";
import {redact} from "./redact";
import {toolKindOf} from "./tool-kind";
import {draftImplementation, draftTool, reportImplementation, reportTool} from "./tools";
import {postMessage} from "./message-sender";
import {WindowSlot} from "./window-slot";
import type {NoticeKind} from "./window-slot";
import {postResponse, ResponseSender} from "./sender";
import type {RequestOptions} from "./request";
import {FeedbackStore, initialState, markOf, pendingOf} from "./state";

/**
 * 装配参数（ADR 0026）：产品取遥测 `backend/build.ts` 的两个常量与系统随机源，在 `src/server/plugins.ts` 里给（插件之间的运行时导入
 * 只能指向对方的 `shared/contracts.ts`，这里引不到遥测的 `build.ts`）；测试给 `true`、测试收件端的地址、可重复的随机数。
 */
export interface FeedbackBackendParams {
    /** 是不是发行构建。 */
    readonly release: boolean;
    /** 收件地址（协议、主机与端口），与遥测的写入口相同；空串时不发任何请求。 */
    readonly origin: string;
    /** 取值在 [0, 1) 的随机数：答卷编号与自动取清单的延迟。 */
    readonly random: () => number;
    /** 计时与时刻；不给时取宿主的时钟（`clockKey`）。 */
    readonly clock?: RuntimeClock;
}

/** 产品定义是 `src/server/plugins.ts` 里用产品参数建的常量；别的参数只给 `testing/` 用（测试插件可以带参数，ADR 0026）。 */
export function createFeedbackBackendPlugin(params: FeedbackBackendParams): PluginDefinition {
    return {
        id: descriptor.id,
        entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup", draftTool.activationEvent, reportTool.activationEvent],
            dependencies: [
                {key: diagnosticsKey},
                {key: clockKey},
                {key: storageKey},
                {key: settingsKey},
                {key: networkKey},
                {key: startupEnvKey},
                {key: stateRootKey},
                // 脱敏要认各已登记项目的根目录与书名（issue-reports.md 输出 5）；读不到时报告标“不发送”，所以必须有它。
                {key: projectsKey},
                // 主目录：缺它时取进程的 `os.homedir()`。
                {key: userDirectoriesKey, required: false},
                // 工具字段按工具目录归类（输出 3）：没有 `nbook.agent` 时一律记 `other`。
                {key: agentKey, required: false},
                // 遥测不在时按没告知过：不自动取、不邀请，手动打开问卷入口照常（surveys.md 边界与兼容）。
                {key: telemetryNoticeKey, required: false},
            ],
            // 工具 `feedback_draft`（messages.md）与 `report_issue`（issue-reports.md）：声明在这里，实现随激活交出。
            contributions: [draftTool.contribution, reportTool.contribution],
            remoteProvides: [feedbackContract, messagesContract, issuesContract],
            activate: async (context) => {
                const diagnostics = context.services.require(diagnosticsKey);
                const clock = params.clock ?? context.services.require(clockKey);
                const settings = context.services.require(settingsKey);
                const storage = context.services.require(storageKey);
                const env = context.services.require(startupEnvKey).env;
                const warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>): void => {
                    diagnostics.record({level: "warn", event, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}});
                };
                const noticeResolved = await context.services.resolve(telemetryNoticeKey, {signal: context.signal});
                const noticeQuery: TelemetryNoticeQuery | null = noticeResolved.status === "resolved" ? noticeResolved.instance : null;
                if (noticeQuery === null) warn("feedback.telemetry-unavailable", "the telemetry notice query is unavailable; surveys are not fetched automatically and no invitation is shown");

                const network: NetworkState = !params.release || params.origin === "" ? "dev" : envTurnsOff(env[TELEMETRY_ENV]) ? "env" : "ok";
                const networkOk = (): boolean => network === "ok";
                let noticeFailed = false;
                const noticeBeforeRun = (): boolean => {
                    if (noticeQuery === null || noticeFailed) return false;
                    try {
                        return noticeQuery.noticeWrittenBeforeRun();
                    } catch (error) {
                        // 遥测的服务端入口停了（门面作废）：这次运行余下的时间都按没告知过，诊断只记一次。
                        noticeFailed = true;
                        warn("feedback.telemetry-unavailable", "the telemetry notice query failed; treated as no notice for the rest of this run", {error: errorText(error)});
                        return false;
                    }
                };
                // 前提不成立的原因（issue-reports.md 输出 7）：先后同 `ISSUE_BLOCKED`；自动取清单、邀请、询问与发送都按它是否为 null 判。
                const blocked = (): IssueBlocked | null => {
                    if (network !== "ok") return network;
                    if (!settings.get(telemetrySettings.settings.basic)) return "basic-off";
                    return noticeBeforeRun() ? null : "no-notice";
                };
                const autoOk = (): boolean => blocked() === null;
                const facts = (state: FeedbackState): LocalFacts => localFacts(state.installDay, clock.now(), displayLocale(settings));

                // 记录打不开时这些保持为 null：窗口照样调得通（见文件头）。
                let store: FeedbackStore | null = null;
                let fetcher: ListFetcher | null = null;
                let sender: ResponseSender | null = null;
                let inviter: Inviter | null = null;
                const inquirer: {current: Inquirer | null} = {current: null};
                const windows = new Set<WindowSlot>();
                const changed = eventSource<FeedbackView>();
                const view = async (): Promise<FeedbackView> => {
                    const empty: FeedbackView = {network, stale: fetcher?.stale ?? false, entries: []};
                    if (store === null) return empty;
                    const read = await store.read();
                    if (!read.ok) {
                        warn("feedback.state-unreadable", "the feedback state could not be read", {code: read.code, detail: read.detail});
                        return empty;
                    }
                    return {...empty, entries: entriesOf(read.state, facts(read.state), clock.now())};
                };
                const publish = (): void => {
                    if (changed.size === 0) return;
                    void view().then((value) => changed.emit(value)).catch((error: unknown) => warn("feedback.publish-failed", "the survey state could not be pushed to the windows", {error: errorText(error)}));
                };
                let messages: MessageService | null = null;
                // 常驻通知的先后（notices.ts）：邀请与草稿提醒都经它交出；各依赖在后面才建好，这里按引用取。
                const notices = new Notices({
                    now: () => clock.now(),
                    windows: () => windows,
                    noticeWritten: noticeBeforeRun,
                    draftWanted: async (id) => {
                        const read = await messages?.readDraft(id);
                        return read?.draft?.owner === "agent";
                    },
                    inquire: () => inquirer.current?.evaluate() ?? Promise.resolve(),
                    invite: () => inviter?.evaluate() ?? Promise.resolve(),
                    warn,
                });
                const evaluateInvite = (): Promise<void> => notices.evaluate();

                const stopping = new AbortController();
                const requestOptions = {fetch: context.services.require(networkKey).fetchFor(), clock, signal: stopping.signal};
                // 各条发送队列的停止：先让每条队列同步地置上停止、再中止在途的请求，否则中止之后、轮到某条队列停之前，它会认领下一份，
                // 请求因信号已中止而作罢，那一份却留着 `attempt`，下次启动被当成发出过（不能再取消）。所以只注册一个停止回调统一排这个先后。
                const stopHooks: (() => Promise<unknown>)[] = [];
                context.onStop(async () => {
                    const stopped = stopHooks.map((hook) => hook());
                    stopping.abort();
                    const results = await Promise.allSettled(stopped);
                    for (const result of results) {
                        if (result.status === "rejected") warn("feedback.stop-failed", "a queue did not stop cleanly", {error: errorText(result.reason)});
                    }
                });

                // 反馈与草稿（messages.md）不依赖问卷的记录：问卷的记录打不开时它们照样可用。记录打不开时服务为 null，窗口得到空的列表与“失败”。
                const messageEvents = {draftChanged: eventSource<DraftSummary>(), draftRemoved: eventSource<{id: string}>(), outboxChanged: eventSource<OutboxView>()};
                const draftsOpened = await storage.open(FEEDBACK_DRAFTS);
                const outboxOpened = await storage.open(FEEDBACK_OUTBOX);
                if (draftsOpened.ok && outboxOpened.ok) {
                    messages = new MessageService({
                        drafts: new RecordCell(draftsOpened.handle, {initial: () => ({drafts: []})}),
                        outbox: new RecordCell(outboxOpened.handle, {initial: () => ({pending: [], sent: []})}),
                        clock,
                        random: params.random,
                        post: (body) => postMessage(params.origin, body, requestOptions),
                        network,
                        emit: {
                            draftChanged: (summary) => messageEvents.draftChanged.emit(summary),
                            draftRemoved: (id) => messageEvents.draftRemoved.emit({id}),
                            outboxChanged: (view) => messageEvents.outboxChanged.emit(view),
                        },
                        agentDrafted: (id) => void notices.remind(id),
                        warn,
                    });
                } else {
                    for (const opened of [draftsOpened, outboxOpened]) {
                        if (!opened.ok) warn("feedback.messages-unavailable", "a feedback record could not be opened; drafts and messages are unavailable", {code: opened.code, detail: opened.detail});
                    }
                }
                stopHooks.push(() => notices.stop());
                const messageService = messages;
                if (messageService !== null) {
                    stopHooks.push(() => messageService.stop());
                    await messageService.start();
                }

                // 问题报告（issue-reports.md）：同草稿，不依赖问卷的记录。记录打不开时服务为 null：工具回 `storage-failed`，窗口得到空列表与
                // 发送设置、前提的状态，询问与发送都不在。
                const issueEvents = {changed: eventSource<IssueList>()};
                const issues = await openIssues({
                    context,
                    storage,
                    clock,
                    settings,
                    env,
                    random: params.random,
                    origin: params.origin,
                    request: requestOptions,
                    prerequisite: autoOk,
                    blocked,
                    notices,
                    windows,
                    inquirer,
                    changed: issueEvents.changed,
                    stopHooks,
                    warn,
                });
                const issueService = issues.service;

                const output = {remote: [feedbackRemote({
                    clock,
                    view,
                    changed,
                    windows,
                    settled: (slot, kind) => notices.settled(slot, kind),
                    submit: async (surveyId, rawBody) => {
                        if (sender === null) return "failed";
                        const outcome = await sender.submit(surveyId, rawBody);
                        publish();
                        return outcome;
                    },
                    cancel: async (surveyId) => (sender === null ? "not-cancellable" : await sender.cancel(surveyId)),
                    refresh: async () => {
                        await fetcher?.fetch("manual");
                        return view();
                    },
                    presence: evaluateInvite,
                }), messagesRemote(messageService, messageEvents, network), issuesRemote(issues, issueEvents)] as const, contributions: {[TOOLS_POINT]: {[FEEDBACK_DRAFT_TOOL]: draftImplementation(() => messageService), [FEEDBACK_REPORT_TOOL]: reportImplementation(() => issueService)}}};

                const opened = await storage.open(FEEDBACK_STATE);
                if (!opened.ok) {
                    warn("feedback.state-unavailable", "the feedback state could not be opened; nothing is fetched or sent", {code: opened.code, detail: opened.detail});
                    return output;
                }
                const stateRoot = context.services.require(stateRootKey).path;
                if (!(await initialize(opened.handle, stateRoot, localDate(clock.now()), warn))) return output;
                const ready = new FeedbackStore(opened.handle, () => clock.now());
                store = ready;

                const onChanged = (): void => {
                    publish();
                    void evaluateInvite();
                };
                const listFetcher = new ListFetcher({store: ready, clock, random: params.random, origin: params.origin, request: requestOptions, networkOk, autoOk, changed: onChanged, warn});
                fetcher = listFetcher;
                const responseSender = new ResponseSender({
                    store: ready,
                    clock,
                    random: params.random,
                    post: (body) => postResponse(params.origin, body, requestOptions),
                    networkOk,
                    changed: publish,
                    warn,
                });
                sender = responseSender;
                const invites = new Inviter({
                    store: ready,
                    now: () => clock.now(),
                    allowed: () => autoOk() && settings.get(feedbackSettings.settings.invites),
                    facts,
                    windows: () => notices.freeWindows(),
                    changed: publish,
                    warn,
                });
                inviter = invites;

                const watched = new Set([telemetrySettings.settings.basic.key, feedbackSettings.settings.invites.key]);
                const stopSettings = settings.onDidChange((keys) => {
                    if (![...keys].some((key) => watched.has(key))) return;
                    void listFetcher.armAuto();
                    void evaluateInvite();
                });
                stopHooks.push(async () => {
                    const stopped = [responseSender.stop(), invites.stop()];
                    listFetcher.stop();
                    stopSettings();
                    // 三条队列各自收尾；一条出错不跳过别的。
                    const results = await Promise.allSettled([listFetcher.settled(), ...stopped]);
                    for (const result of results) {
                        if (result.status === "rejected") throw result.reason;
                    }
                });
                await responseSender.start();
                await listFetcher.armAuto();
                void evaluateInvite();
                return output;
            },
        })],
    };
}

/** 丢到期的报告没成功时的重试间隔。 */
const EXPIRE_RETRY_MS = 60_000;

type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

/** 问题报告装配出来的部分：服务（记录打不开时为 null）与窗口调的发送设置状态、回答。 */
interface IssueParts {
    readonly service: IssueService | null;
    /** 发送设置的取值与前提不成立的原因；记录打不开时照样有。 */
    readonly status: () => IssueSettingStatus;
    /** 询问页的回答：写发送设置（选自动发送时先记同意时的格式版本）；交回有没有写下。 */
    readonly answer: (value: "auto" | "never") => Promise<boolean>;
}

/**
 * 装配问题报告：记录与服务、脱敏用的已知值、工具归类、环境、过期的计时、发送、询问、设置的联动与给窗口的事件。记录打不开时没有服务、
 * 发送与询问，只有状态。
 *
 * 停止：先同步地让发送置上停止（再由 `onStop` 中止在途的请求，见 `activate`），撤掉过期的计时与设置的监听，再等在途的发送、联动、过期与推送走完
 * （它们的写入要落在存储停止之前）。
 */
async function openIssues(input: {
    readonly context: ActivationContext;
    readonly storage: StorageService;
    readonly clock: RuntimeClock;
    readonly settings: SettingsService;
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly random: () => number;
    readonly origin: string;
    readonly request: RequestOptions;
    /** 前提（`autoOk`）：发送、询问都按它。 */
    readonly prerequisite: () => boolean;
    readonly blocked: () => IssueBlocked | null;
    readonly notices: Notices;
    readonly windows: Set<WindowSlot>;
    /** 询问建好之后放进这里，`Notices` 判通知先后时调它。 */
    readonly inquirer: {current: Inquirer | null};
    readonly changed: EventSource<IssueList>;
    readonly stopHooks: (() => Promise<unknown>)[];
    readonly warn: Warn;
}): Promise<IssueParts> {
    const {context, storage, clock, settings, env, changed, stopHooks, notices, warn} = input;
    const sendSetting = (): "auto" | "never" | null => settings.get(feedbackSettings.settings.issueReports);
    const status = (): IssueSettingStatus => ({setting: sendSetting(), blocked: input.blocked()});
    const opened = await storage.open(FEEDBACK_ISSUES);
    if (!opened.ok) {
        warn("feedback.issues-unavailable", "the issue report record could not be opened; reports are not kept", {code: opened.code, detail: opened.detail});
        return {service: null, status, answer: async () => false};
    }
    const projects = context.services.require(projectsKey);
    const directories = await context.services.resolve(userDirectoriesKey, {signal: context.signal});
    const agent = await context.services.resolve(agentKey, {signal: context.signal});
    const catalogOwner = agent.status === "resolved" ? agent.instance : null;
    if (catalogOwner === null) warn("feedback.agent-unavailable", "the agent service is unavailable; issue report tools are recorded as other");
    const collector = new KnownValueCollector({
        stateRoot: context.services.require(stateRootKey).path,
        home: () => (directories.status === "resolved" ? directories.instance.home : homedir()),
        tmp: () => tmpdir(),
        login: () => userInfo().username,
        projects,
        now: () => clock.now(),
        warn,
    });
    const cell = new RecordCell(opened.handle, {initial: emptyIssues});

    let stopped = false;
    let cancelExpiry: (() => void) | null = null;
    let armTicket = 0;
    const inflight = new Set<Promise<unknown>>();
    const track = (work: Promise<unknown>): void => {
        inflight.add(work);
        void work.finally(() => inflight.delete(work));
    };
    let service: IssueService | null = null;
    /**
     * 按最早到期的待发报告重排过期的计时；后到的调用盖掉先到的（读记录是异步的）。`afterExpire`：刚丢过一次、此刻仍有到期的
     * （存储写失败了）时隔一分钟再试，不空转。
     */
    const armExpiry = async (afterExpire = false): Promise<void> => {
        const ticket = (armTicket += 1);
        const at = await service?.nextExpiryAt();
        if (stopped || ticket !== armTicket) return;
        cancelExpiry?.();
        cancelExpiry = null;
        if (at === undefined || at === null) return;
        const expireNow = (): void => {
            cancelExpiry = null;
            // 无论这一次丢没丢，丢完都要再排下一次：系统计时可能比到期时刻早几毫秒到。
            track((service?.expire() ?? Promise.resolve(0)).catch((error: unknown) => warn("feedback.issues-expire-failed", "expired issue reports could not be dropped", {error: errorText(error)})).then(() => armExpiry(true)));
        };
        // 已经到期的（启动时记录里留着过期的、读记录的这段时间里时钟走过了到期时刻）不排计时，立即丢。
        if (at <= clock.now() && !afterExpire) expireNow();
        else cancelExpiry = clock.schedule(expireNow, afterExpire && at <= clock.now() ? EXPIRE_RETRY_MS : at - clock.now());
    };
    const publish = async (): Promise<void> => {
        if (changed.size === 0 || service === null) return;
        changed.emit(await service.list());
    };
    const pushList = (): void => track(publish().catch((error: unknown) => warn("feedback.publish-failed", "the issue report list could not be pushed to the windows", {error: errorText(error)})));

    // 发送：下面各条路径调 `trigger` 排随机延迟。`sender` 在服务之后才建，记下一份时它已经在了。
    const normalizeTool = (tool: string): string => toolKindOf(catalogOwner === null ? null : catalogOwner.toolCatalog(), tool);
    const recentErrors = new RecentErrorRing();
    let stopToolFailures: (() => void) | null = null;
    if (catalogOwner?.onToolFailed !== undefined) {
        try {
            stopToolFailures = catalogOwner.onToolFailed((event) => recentErrors.record(event, normalizeTool));
        } catch (error) {
            warn("feedback.agent-unavailable", "subscribing to tool failures failed; recentErrors will be empty", {error: errorText(error)});
        }
    }
    let sender: IssueSender | null = null;
    service = new IssueService({
        cell,
        clock,
        random: input.random,
        environment: () => environmentOf(displayLocale(settings), env),
        prepareRedactor: async () => {
            const known = await collector.collect();
            return (text, maxCodePoints) => redact(text, known, maxCodePoints);
        },
        toolKind: normalizeTool,
        recentErrors: (sessionId, now) => recentErrors.snapshot(sessionId, now),
        sendSetting,
        warn,
        changed: () => {
            pushList();
            track(armExpiry());
        },
        recorded: () => {
            sender?.trigger();
            track(notices.evaluate());
        },
    });
    const issueService = service;
    const issueSender = new IssueSender({
        cell,
        clock,
        random: input.random,
        post: (body, ids) => postIssues(input.origin, body, ids, input.request),
        prerequisite: input.prerequisite,
        setting: sendSetting,
        changed: pushList,
        warn,
    });
    sender = issueSender;
    const inquirer = new Inquirer({
        cell,
        now: () => clock.now(),
        prerequisite: input.prerequisite,
        setting: sendSetting,
        windows: () => input.windows,
        freeWindows: () => notices.freeWindows(),
        warn,
    });
    input.inquirer.current = inquirer;
    const follower = new IssueSettingFollower({
        service: issueService,
        setting: sendSetting,
        prerequisite: input.prerequisite,
        write: async (value) => (await settings.update(feedbackSettings.settings.issueReports, value, {layer: "user"})).ok,
        withdraw: () => void inquirer.withdraw(),
        trigger: () => issueSender.trigger(),
        // 窗口重读设置与前提（`changed` 带整份列表，窗口收到后重读 `status()`）；设置变回没问过、基础统计变了都可能让询问条件成立。
        changed: () => {
            pushList();
            track(notices.evaluate());
        },
        warn,
    });
    const watched = new Set([feedbackSettings.settings.issueReports.key, telemetrySettings.settings.basic.key]);
    const stopSettings = settings.onDidChange((keys) => {
        if ([...keys].some((key) => watched.has(key))) track(follower.follow());
    });
    stopHooks.push(async () => {
        stopped = true;
        cancelExpiry?.();
        cancelExpiry = null;
        stopToolFailures?.();
        stopToolFailures = null;
        recentErrors.clear();
        // `issueSender.stop()` 的同步部分在这里就跑完（置上停止），早于 `onStop` 里的中止。
        const senderStopped = issueSender.stop();
        inquirer.stop();
        stopSettings();
        await Promise.allSettled([senderStopped, follower.settled(), ...inflight]);
    });
    track(armExpiry());
    await follower.start();
    await issueSender.start();
    return {
        service: issueService,
        status,
        answer: async (value) => {
            // 选自动发送时先记同意：中途退出时留下的是“同意了、设置还是没问过”，下次启动时报告格式的核对不会误清。
            if (value === "auto" && !(await issueService.recordConsent())) return false;
            const written = await settings.update(feedbackSettings.settings.issueReports, value, {layer: "user"});
            if (!written.ok) return false;
            await follower.follow();
            return true;
        },
    };
}

/** 报告里的环境五项（输出 4）：版本、渠道、运行形态（桌面壳设的启动环境）、系统、界面语言；取法同问卷的本机条件（`localFacts`）。 */
export function environmentOf(locale: string, env: Readonly<Record<string, string | undefined>>): IssueEnvironment {
    return {
        appVersion: PRODUCT_VERSION,
        channel: PRODUCT_STAGE,
        form: runFormOf(env[RUN_FORM_ENV]),
        os: osOf(platform),
        locale: locale === "zh-CN" || locale === "en-US" ? locale : "other",
    };
}

/**
 * 第一次激活时写下初值，记下安装日（surveys.md“输入与前置条件”）：状态根里已有今天以前的文件或目录时取其中最早的那个日子，没有时取
 * 今天。已有记录时不动。交回记录能不能用。
 */
async function initialize(handle: RecordHandle<FeedbackState>, stateRoot: string, today: string, warn: Warn): Promise<boolean> {
    const snapshot = await handle.read();
    if (snapshot.status === "ok") return true;
    if (snapshot.status !== "missing") {
        warn("feedback.state-unreadable", "the feedback state could not be read; nothing is fetched or sent", {status: snapshot.status, detail: snapshot.detail});
        return false;
    }
    const earliest = await earliestStateRootTime(stateRoot, (issue) => warn("feedback.state-root-unreadable", "a state root entry could not be inspected for the install day", {kind: issue.kind, path: issue.path, error: issue.error}));
    const earliestDay = earliest === null ? null : localDate(earliest);
    const installDay = earliestDay !== null && earliestDay < today ? earliestDay : today;
    const written = await handle.update((current) => current ?? initialState(installDay));
    if (written.ok) return true;
    warn("feedback.state-unwritable", "the feedback state could not be written; nothing is fetched or sent", {step: "initialize", code: written.code, detail: written.detail});
    return false;
}

/** 本机条件（surveys.md“输入与前置条件”的取法）。 */
export function localFacts(installDay: string, now: number, locale: string): LocalFacts {
    const today = dayNumber(localDate(now));
    const installed = dayNumber(installDay);
    return {
        appVersion: PRODUCT_VERSION,
        channel: PRODUCT_STAGE,
        os: osOf(platform),
        locale: locale === "zh-CN" || locale === "en-US" ? locale : "other",
        installDays: today === null || installed === null ? 0 : Math.max(0, today - installed),
    };
}

/** `process.platform` 到 protocol 的系统取值；别的系统是 `other`（邀请条件里不会有它，环境里写它）。 */
export function osOf(value: string): "windows" | "macos" | "linux" | "other" {
    if (value === "win32") return "windows";
    if (value === "darwin") return "macos";
    if (value === "linux") return "linux";
    return "other";
}

/**
 * 问卷入口要列的问卷（surveys.md 输出 6、11、12、13）：本机清单里合适的，按清单的先后；再加上有待发答卷的。后者在等待发送时可能已经
 * 不合适（过了截止），或已经离开清单（服务端的清单不再列截止、收满、关闭的问卷），用户仍要能看到“待发送”、能取消；离开清单的排在
 * 最后、按存下的先后，没有问卷内容。已结束的不列。
 */
export function entriesOf(state: FeedbackState, local: LocalFacts, now: number): FeedbackEntry[] {
    const entries: FeedbackEntry[] = [];
    const listed = new Set<string>();
    for (const survey of state.list?.surveys ?? []) {
        listed.add(survey.id);
        const mark = markOf(state, survey.id);
        const pending = pendingOf(state, survey.id);
        const base = {surveyId: survey.id, title: survey.title, survey};
        if (mark === "ended") continue;
        if (pending === null && !eligible(survey, local, now, state.list?.skewMs ?? 0)) continue;
        if (pending !== null) entries.push({...base, state: "pending", cancellable: !pending.sentEver && !pending.attempt});
        else if (mark === "submitted") entries.push({...base, state: "done", cancellable: false});
        else if (mark === "unconfirmed") entries.push({...base, state: "unconfirmed", cancellable: false});
        else entries.push({...base, state: "open", cancellable: false});
    }
    for (const pending of state.pending) {
        if (listed.has(pending.surveyId) || markOf(state, pending.surveyId) === "ended") continue;
        entries.push({surveyId: pending.surveyId, title: pending.title, survey: null, state: "pending", cancellable: !pending.sentEver && !pending.attempt});
    }
    return entries;
}

/**
 * 交给窗口的远程合同。每个调用方（窗口）一份门面：门面建出时登记一个窗口槽（前台报告与只发给它的 `invited` 事件源），门面释放（窗口
 * 断开、入口停止）时撤掉。`changed` 是激活函数里建的一份，所有窗口共享。
 */
function feedbackRemote(handlers: {
    readonly clock: RuntimeClock;
    readonly view: () => Promise<FeedbackView>;
    readonly changed: EventSource<FeedbackView>;
    readonly windows: Set<WindowSlot>;
    /** 这个窗口里那一类通知被移除了：清掉槽上的占用、交下一条。 */
    readonly settled: (slot: WindowSlot, kind: NoticeKind) => Promise<void>;
    readonly submit: (surveyId: string, rawBody: string) => Promise<SubmitOutcome>;
    readonly cancel: (surveyId: string) => Promise<CancelOutcome>;
    readonly refresh: () => Promise<FeedbackView>;
    /** 有窗口报告了、或开始收邀请：邀请再看一次；看完（交出或不交）时 resolve。 */
    readonly presence: () => Promise<void>;
}): RemoteProvision<typeof feedbackContract> {
    // 门面对象到窗口槽：`release` 交回的是同一个门面对象。
    const slots = new WeakMap<RemoteImplementation<typeof feedbackContract>, WindowSlot>();
    return provideRemote(feedbackContract, () => {
        // `invited` 在工厂里建：每个窗口一份，`emit` 只到这个窗口（单窗口交出）。窗口开始收邀请时邀请再看一次。
        const slot = new WindowSlot(
            eventSource<Invite>({onSubscribe: () => void handlers.presence()}),
            eventSource<Reminder>({onSubscribe: () => void handlers.presence()}),
            eventSource<Inquiry>({onSubscribe: () => void handlers.presence()}),
            eventSource<InquiryWithdrawn>(),
        );
        handlers.windows.add(slot);
        const facade: RemoteImplementation<typeof feedbackContract> = {
            methods: {
                state: async (_input, call) => call.ok(await handlers.view()),
                submit: async ({surveyId, rawBody}, call) => call.ok({outcome: await handlers.submit(surveyId, rawBody)}),
                cancel: async ({surveyId}, call) => call.ok({outcome: await handlers.cancel(surveyId)}),
                refresh: async (_input, call) => call.ok(await handlers.refresh()),
                // 看完邀请再回应：要交给这个窗口的邀请排在回应之前到达，窗口与测试据此知道这次报告有没有带来邀请。
                reportPresence: async (report, call) => {
                    slot.report(report, handlers.clock.now());
                    await handlers.presence();
                    return call.ok(null);
                },
                noticeSettled: async ({kind}, call) => {
                    await handlers.settled(slot, kind);
                    return call.ok(null);
                },
            },
            events: {changed: handlers.changed, invited: slot.invites, reminded: slot.reminders, inquired: slot.inquiries, inquiryWithdrawn: slot.inquiryWithdrawals},
        };
        slots.set(facade, slot);
        return facade;
    }, {
        release: (facade) => {
            const slot = slots.get(facade);
            if (slot === undefined) return;
            // 槽连同它占着的通知随窗口清掉（不会再被回告）；等着的通知按剩下的窗口重判。
            handlers.windows.delete(slot);
            void handlers.presence();
        },
    });
}

/**
 * 交给窗口的问题报告合同（`shared/issues.ts`）。服务为 null（记录打不开）时：列表为空，删除回没有删掉，回答回没有写下；
 * 发送设置与前提的状态照样回；窗口照样调得通。
 */
function issuesRemote(parts: IssueParts, events: {readonly changed: EventSource<IssueList>}): RemoteProvision<typeof issuesContract> {
    const {service} = parts;
    return provideRemote(issuesContract, () => ({
        methods: {
            list: async (_input, call) => call.ok(service === null ? {reports: []} : await service.list()),
            remove: async ({id}, call) => call.ok(service === null ? {removed: false} : await service.remove(id)),
            clear: async (_input, call) => call.ok(service === null ? {removed: 0} : await service.clear()),
            status: async (_input, call) => call.ok(parts.status()),
            answerIssueSetting: async ({value}, call) => call.ok({written: await parts.answer(value)}),
        },
        events,
    }));
}

/**
 * 交给窗口的反馈与草稿合同（`shared/messages.ts`）。服务为 null（记录打不开）时：列表为空，写操作回失败，窗口照样调得通。
 * 事件源是激活函数里建的、所有窗口共享的几份。
 */
function messagesRemote(
    service: MessageService | null,
    events: {readonly draftChanged: EventSource<DraftSummary>; readonly draftRemoved: EventSource<{id: string}>; readonly outboxChanged: EventSource<OutboxView>},
    network: NetworkState,
): RemoteProvision<typeof messagesContract> {
    return provideRemote(messagesContract, () => ({
        methods: {
            index: async (_input, call) => call.ok(service === null ? {drafts: [], outbox: {pending: [], sent: []}, network} : await service.index()),
            newDraft: async (_input, call) => call.ok(service === null ? {outcome: "failed"} : await service.newDraft()),
            readDraft: async ({id}, call) => call.ok(service === null ? {draft: null} : await service.readDraft(id)),
            saveDraft: async ({id, version, patch}, call) => call.ok(service === null ? {outcome: "failed"} : await service.saveDraft(id, version, patch)),
            openDraft: async ({id}, call) => call.ok(service === null ? {opened: false} : await service.openDraft(id)),
            deleteDraft: async ({id}, call) => call.ok(service === null ? {deleted: false} : await service.deleteDraft(id)),
            confirm: async ({id, version, environment}, call) => call.ok(service === null ? {outcome: "failed"} : await service.confirm(id, version, environment)),
            cancel: async ({id}, call) => call.ok(service === null ? {outcome: "not-cancellable"} : await service.cancel(id)),
            abandon: async ({id}, call) => call.ok(service === null ? {outcome: "missing"} : await service.abandon(id)),
            deleteSent: async ({id}, call) => call.ok(service === null ? {deleted: false} : await service.deleteSent(id)),
        },
        events,
    }));
}
