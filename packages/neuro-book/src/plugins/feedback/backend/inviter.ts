/**
 * 邀请（surveys.md 输出 5；计划 3.6 与第 12 节第 10 条）。
 *
 * 先后：条件都成立、有合适的问卷时，先等到有一个合格的窗口；有了之后在一次 `update` 里再查一遍条件，写下“这份问卷邀请过”与此刻，
 * 写成了才把邀请交给那一个窗口；写不下就不发。交出之后窗口没显示出来算漏掉，不补发。判断与交出排在一条队列上，一次运行至多一次。
 *
 * 合格的窗口：订阅着 `invited`（连接还在，服务端能把邀请交到它）、最近一次报告说在前台且在 90 秒以内（窗口在前台时每 60 秒续报）、
 * 15 分钟以内报过有真实输入。时刻都按服务端收到报告的时刻算，不信窗口给的时刻；前台续报不刷新“有过输入”。窗口按 `provideRemote`
 * 给的调用方身份区分（`plugin.ts`）；连接断开时订阅结束、门面释放，这个窗口随之不算。
 */

import type {EventSource} from "@notnotype/nb-runtime/remote";

import type {FeedbackState, Invite, PresenceReport, StoredSurvey} from "../shared/contracts";
import {eligible} from "./audience";
import type {LocalFacts} from "./audience";
import {DAY_MS, markOf, pendingOf, withMark} from "./state";
import type {FeedbackStore} from "./state";

/** 两次邀请（任何一份问卷）之间至少隔这么久。 */
export const INVITE_INTERVAL_MS = 14 * DAY_MS;
/** 前台报告过了这么久就不算。 */
export const PRESENCE_TTL_MS = 90_000;
/** 这么久以内有过真实输入才算。 */
export const INPUT_WITHIN_MS = 15 * 60_000;

/**
 * 有没有可以邀请的问卷、是哪一份（输出 5 里与记录有关的条件）：没交过、没有待发的答卷、从没邀请过、合适；距上一次邀请满 14 天（记下的
 * 时刻晚于此刻时按此刻算）。有几份时取本机清单里最靠前的（服务端按发布时间从早到晚排）。设置、前提与“这次运行还没邀请过”由调用方判。
 */
export function inviteCandidate(state: FeedbackState, local: LocalFacts, now: number): StoredSurvey | null {
    if (state.list === null) return null;
    if (state.lastInviteAt !== null && now - Math.min(state.lastInviteAt, now) < INVITE_INTERVAL_MS) return null;
    for (const survey of state.list.surveys) {
        if (markOf(state, survey.id) !== null || pendingOf(state, survey.id) !== null) continue;
        if (eligible(survey, local, now, state.list.skewMs)) return survey;
    }
    return null;
}

/** 一个窗口在服务端记下的样子。`reportedAt`、`inputAt` 是服务端收到报告的时刻。 */
export interface WindowPresence {
    readonly foreground: boolean;
    readonly reportedAt: number | null;
    readonly inputAt: number | null;
    /** 订阅着 `invited`。 */
    readonly listening: boolean;
}

/** 这个窗口此刻合不合格。 */
export function windowEligible(window: WindowPresence, now: number): boolean {
    return window.listening
        && window.foreground
        && window.reportedAt !== null && now - window.reportedAt <= PRESENCE_TTL_MS
        && window.inputAt !== null && now - window.inputAt <= INPUT_WITHIN_MS;
}

/** 一个窗口（一个调用方）在服务端的槽：报告与交出邀请用的事件源。 */
export class WindowSlot {
    foreground = false;
    reportedAt: number | null = null;
    inputAt: number | null = null;
    readonly invites: EventSource<Invite>;

    constructor(invites: EventSource<Invite>) {
        this.invites = invites;
    }

    report(report: PresenceReport, now: number): void {
        this.foreground = report.foreground;
        this.reportedAt = now;
        if (report.input) this.inputAt = now;
    }

    get presence(): WindowPresence {
        return {foreground: this.foreground, reportedAt: this.reportedAt, inputAt: this.inputAt, listening: this.invites.size > 0};
    }
}

type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export interface InviterOptions {
    readonly store: FeedbackStore;
    readonly now: () => number;
    /** 自动取清单与邀请的前提，加上“邀请我参加问卷”开着。 */
    readonly allowed: () => boolean;
    /** 本机条件；安装天数从记录里的安装日算。 */
    readonly facts: (state: FeedbackState) => LocalFacts;
    /** 此刻登记着的窗口（按登记先后）。 */
    readonly windows: () => Iterable<WindowSlot>;
    readonly changed: () => void;
    readonly warn: Warn;
}

export class Inviter {
    readonly #options: InviterOptions;
    #invited = false;
    #queue: Promise<void> = Promise.resolve();
    #stopped = false;

    constructor(options: InviterOptions) {
        this.#options = options;
    }

    /** 这次运行里已经邀请过。 */
    get invitedThisRun(): boolean {
        return this.#invited;
    }

    /** 再看一次（窗口报告了、清单变了、设置变了）。排在队列上，不并发。 */
    evaluate(): Promise<void> {
        const run = this.#queue.then(() => this.#evaluate());
        this.#queue = run.catch((error: unknown) => {
            this.#options.warn("feedback.invite-failed", "judging the invitation failed", {error: error instanceof Error ? `${error.name}: ${error.message}` : String(error)});
        });
        return this.#queue;
    }

    stop(): Promise<void> {
        this.#stopped = true;
        return this.#queue;
    }

    async #evaluate(): Promise<void> {
        const {store, now, warn} = this.#options;
        if (this.#stopped || this.#invited || !this.#options.allowed()) return;
        const read = await store.read();
        if (!read.ok) return;
        const first = inviteCandidate(read.state, this.#options.facts(read.state), now());
        if (first === null) return;
        const window = [...this.#options.windows()].find((slot) => windowEligible(slot.presence, now()));
        if (window === undefined) return;

        // 再查一遍：读与写之间别的路径（提交、别的进程）可能改了记录。条件只在这一次 `update` 里判定。
        const written = await store.update((state) => {
            const at = now();
            const survey = inviteCandidate(state, this.#options.facts(state), at);
            if (survey === null || !this.#options.allowed()) return {state, result: null};
            return {state: {...withMark(state, survey.id, "invited"), lastInviteAt: at}, result: survey};
        });
        if (!written.ok) {
            // 记不下“邀请过”就不发：否则每次运行都会再邀请这一份。
            warn("feedback.state-unwritable", "the invitation could not be recorded; it is not shown", {step: "invite", code: written.code, detail: written.detail});
            return;
        }
        const survey = written.result;
        if (survey === null) return;
        this.#invited = true;
        window.invites.emit({surveyId: survey.id, title: survey.title, questions: survey.questions.length});
        this.#options.changed();
    }
}
