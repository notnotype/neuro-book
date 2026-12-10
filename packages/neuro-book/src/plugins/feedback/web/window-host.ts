/**
 * 反馈窗口的宿主（docs/specs/feedback/messages.md 输出 1、17、18）：工作台页的浮层（`open.ts`）挂一份 `FeedbackWindow.vue`，这里管“现在开着哪个
 * 会话”。会话（`FeedbackSession`）只在窗口开着时存在：第一次要打开时建并订阅，窗口关闭的过渡走完（`closed`）之后停掉、放掉订阅。
 * 关闭过渡期间再要打开时沿用同一个会话，不另建；请求还在落下（`enter` 要先冲刷、读几次远程）时过渡走完也不卸会话，落下之后窗口重开在
 * 请求指的地方（`busy`）。同一时刻只有一个窗口：已经开着时再触发只按请求切页签与选中项，并把窗口提到最上。
 *
 * 请求落在哪（输出 18）：给了 `draftId` 是“写反馈”页打开那份草稿（`session.enter`，归 Agent 的草稿由它经 `openDraft` 归用户，宿主不再做）；
 * 没给时按 `tab`：缺省或 `write` 是“写反馈”页的一份空白草稿，其余切到对应页签。请求先排队：两次触发连着来时先后落下，不交错建会话。
 *
 * “Agent 遇到的问题”页的数据（`IssuesStore`，输出 7）与会话同生同灭：会话建好时一起建、订阅，关闭的过渡走完时一起停。
 * 宿主没有接 `issuesContract`（`input.issues` 缺省）时窗口没有这份数据，那一页只画插槽。
 *
 * 草稿来源会话的标题（输出 2）由 `loadTitles` 读：窗口打开时读一次，列表里出现读不到的来源会话时再读一次（`drafts` 的监视）。读不到
 * 或没有的会话窗口写“来自一次已删除的对话”。
 *
 * 这个文件在后端的类型检查范围里，没有 DOM 类型；`.vue` 由调用方在 `load()` 里动态导入后交进来。
 */

import type {Environment} from "@notnotype/nb-site-feedback-contract/constants";
import {h, nextTick, ref, shallowRef, watch} from "vue";
import type {Component, Ref, VNode} from "vue";

import {IssuesStore} from "./issues";
import type {IssuesApi} from "./issues";
import {FeedbackSession} from "./session";
import type {MessagesApi} from "./session";

/** 命令 id：命令面板、帮助菜单、卡片的“审阅”与通知的“审阅”都经它（`open.ts`）。 */
export const OPEN_FEEDBACK_COMMAND = "nbook.feedback.open";

export type FeedbackOpenTab = "write" | "drafts" | "sent" | "issues";

/** 命令 `nbook.feedback.open` 的参数。 */
export interface FeedbackOpenRequest {
    readonly tab?: FeedbackOpenTab;
    readonly draftId?: string;
}

/** 窗口外壳交出的一个能力：把窗口提到最上并把焦点放到该放的地方（`FeedbackWindow.vue` 的 `expose`）。 */
interface WindowHandle {
    reveal(): void;
}

export type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export interface FeedbackWindowHost {
    readonly open: Readonly<Ref<boolean>>;
    /** 此刻的会话；窗口没开过或已关闭时为 null。 */
    readonly session: Readonly<Ref<FeedbackSession | null>>;
    /** 浮层组件挂上时调，交回的函数在卸载时调：命令只在有浮层挂着的窗口里能用（没有浮层的窗口里打开会建出一份没人看得到的草稿）。 */
    attach(): () => void;
    /** 此刻有浮层挂着。 */
    readonly attached: () => boolean;
    /** 按请求打开窗口（或切页签、选中项）；交回时请求已落下。 */
    show(request: FeedbackOpenRequest): Promise<void>;
    /** 画窗口；在浮层组件的渲染函数里调，读到的几个 ref 随之成为依赖。窗口没开着时什么也不画。 */
    render(window: Component): VNode | null;
    /** 入口停止：停掉还开着的会话。 */
    dispose(): Promise<void>;
}

export function createFeedbackWindowHost(input: {
    readonly api: MessagesApi;
    /** “Agent 遇到的问题”页的服务端接口；缺省时窗口不带这一页的数据。 */
    readonly issues?: IssuesApi;
    /** 此刻窗口的环境（`environment.ts` 的 `windowEnvironment`）。 */
    readonly environment: () => Environment;
    /** 读各会话的标题；读不到时交回 null。 */
    readonly loadTitles: () => Promise<ReadonlyMap<string, string | null> | null>;
    readonly warn: Warn;
}): FeedbackWindowHost {
    const open = ref(false);
    const session = shallowRef<FeedbackSession | null>(null);
    const issues = shallowRef<IssuesStore | null>(null);
    const titles = shallowRef<ReadonlyMap<string, string | null>>(new Map());
    const handle = shallowRef<WindowHandle | null>(null);
    let queue: Promise<void> = Promise.resolve();
    let reading = false;
    let stopped = false;
    let mounts = 0;
    /** 在已有会话上落下的请求数：关闭的过渡走完时它们还没落完的话，不卸会话（卸了它们落在一个没人画的会话上，请求没有任何可见结果）。 */
    let busy = 0;
    /** 过渡走完时被 `busy` 拦下了卸会话：最后一个请求落完时补上（请求失败、没有把窗口重新打开的情形）。 */
    let closedWhileBusy = false;

    /** 关闭的过渡走完：卸掉会话与问题报告的数据。过渡期间又被要求打开时 `open` 已回到 true，不卸。 */
    const retire = (current: FeedbackSession): void => {
        if (open.value || session.value !== current) return;
        if (busy > 0) {
            closedWhileBusy = true;
            return;
        }
        session.value = null;
        issues.value?.stop();
        issues.value = null;
        handle.value = null;
        void current.stop();
    };

    const refreshTitles = async (): Promise<void> => {
        if (reading) return;
        reading = true;
        try {
            const loaded = await input.loadTitles();
            if (loaded !== null && !stopped) titles.value = loaded;
        } catch (error) {
            input.warn("feedback.window-titles-failed", "the titles of the source conversations could not be read", {error: error instanceof Error ? error.message : String(error)});
        } finally {
            reading = false;
        }
    };

    // 列表里出现标题表里没有的来源会话（刚写了草稿的新会话）：再读一次。读不到的会话读完仍不在表里，下一次列表变化才再读。
    const stopWatching = watch(() => session.value?.drafts.value, (drafts) => {
        if (drafts === undefined) return;
        if (drafts.some((draft) => draft.sessionId !== null && !titles.value.has(draft.sessionId))) void refreshTitles();
    });

    async function apply(current: FeedbackSession, request: FeedbackOpenRequest): Promise<void> {
        if (request.draftId !== undefined) {
            await current.enter({kind: "draft", id: request.draftId});
            return;
        }
        switch (request.tab ?? "write") {
            case "write":
                await current.enter({kind: "new"});
                return;
            case "drafts":
                await current.setTab("drafts");
                return;
            case "sent":
                await current.enter({kind: "sent"});
                return;
            case "issues":
                await current.enter({kind: "issues"});
                return;
        }
    }

    async function run(request: FeedbackOpenRequest): Promise<void> {
        if (stopped) return;
        const existing = session.value;
        if (existing !== null) {
            // 开着（或正在关闭）：沿用同一个会话。
            busy += 1;
            try {
                await apply(existing, request);
                open.value = true;
                void refreshTitles();
                await nextTick();
                handle.value?.reveal();
            } finally {
                busy -= 1;
                if (busy === 0 && closedWhileBusy) {
                    closedWhileBusy = false;
                    retire(existing);
                }
            }
            return;
        }
        const created = new FeedbackSession({api: input.api, environment: input.environment, warn: input.warn});
        const createdIssues = input.issues === undefined ? null : new IssuesStore({api: input.issues, warn: input.warn});
        // 问题报告的读不挡打开窗口：它读完时页面自己更新。
        if (createdIssues !== null) void createdIssues.start();
        await created.start();
        await apply(created, request);
        // 等的期间入口停了：会话没人接，放掉订阅。
        if (stopped) {
            createdIssues?.stop();
            await created.stop();
            return;
        }
        session.value = created;
        issues.value = createdIssues;
        open.value = true;
        void refreshTitles();
    }

    return {
        open,
        session,
        attach() {
            mounts += 1;
            let released = false;
            return () => {
                if (released) return;
                released = true;
                mounts -= 1;
            };
        },
        attached: () => mounts > 0,
        show(request) {
            const next = queue.then(() => run(request));
            // 一次失败不拖垮后面的请求；调用方仍看得到这一次的拒绝。
            queue = next.catch((error: unknown) => {
                input.warn("feedback.window-open-failed", "the feedback window could not be opened", {error: error instanceof Error ? error.message : String(error)});
            });
            return next;
        },
        render(window) {
            const current = session.value;
            if (current === null) return null;
            return h(window, {
                session: current,
                issues: issues.value,
                open: open.value,
                environment: input.environment,
                sessionTitle: (sessionId: string): string | null => titles.value.get(sessionId) ?? null,
                "onUpdate:open": (value: boolean) => {
                    open.value = value;
                },
                // 关闭的过渡走完才卸掉：过渡期间窗口还在画它。
                onClosed: () => retire(current),
                ref: (instance: unknown) => {
                    handle.value = instance === null ? null : (instance as WindowHandle);
                },
            });
        },
        async dispose() {
            stopped = true;
            stopWatching();
            const current = session.value;
            session.value = null;
            issues.value?.stop();
            issues.value = null;
            open.value = false;
            await queue;
            // 入口停止时窗口里距上次输入不到防抖时间的字还没存：先冲刷再停（冲刷不成时远程调用已被取消，那些字存不下，没有别的办法）。
            await current?.flush();
            await current?.stop();
        },
    };
}
