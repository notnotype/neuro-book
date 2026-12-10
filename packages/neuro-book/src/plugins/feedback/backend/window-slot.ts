/**
 * 一个窗口（一个调用方）在服务端的槽，与“这个窗口此刻能不能收通知”的判断。邀请、询问与草稿提醒等要把东西交给窗口的路径
 * 共用它（surveys.md 输出 5 的“合格的窗口”）。
 *
 * 合格的窗口：订阅着 `invited`（连接还在，服务端能把邀请交到它）、最近一次报告说在前台且在 90 秒以内（窗口在前台时每 60 秒续报）、
 * 15 分钟以内报过有真实输入。时刻都按服务端收到报告的时刻算，不信窗口给的时刻；前台续报不刷新“有过输入”。窗口按 `provideRemote`
 * 给的调用方身份区分（`plugin.ts`）；连接断开时订阅结束、门面释放，这个窗口随之不算。
 */

import type {EventSource} from "@notnotype/nb-runtime/remote";

import type {Invite, PresenceReport} from "../shared/contracts";

/** 前台报告过了这么久就不算。 */
export const PRESENCE_TTL_MS = 90_000;
/** 这么久以内有过真实输入才算。 */
export const INPUT_WITHIN_MS = 15 * 60_000;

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
