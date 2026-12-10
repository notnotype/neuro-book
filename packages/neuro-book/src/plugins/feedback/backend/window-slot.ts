/**
 * 一个窗口（一个调用方）在服务端的槽，与“这个窗口此刻能不能收通知”的判断。邀请、询问与草稿提醒等要把东西交给窗口的路径
 * 共用它（surveys.md 输出 5 的“合格的窗口”）。
 *
 * 合格的窗口：订阅着 `invited`（连接还在，服务端能把邀请交到它）、最近一次报告说在前台且在 90 秒以内（窗口在前台时每 60 秒续报）、
 * 15 分钟以内报过有真实输入。时刻都按服务端收到报告的时刻算，不信窗口给的时刻；前台续报不刷新“有过输入”。窗口按 `provideRemote`
 * 给的调用方身份区分（`plugin.ts`）；连接断开时订阅结束、门面释放，这个窗口随之不算。
 */

import type {EventSource} from "@notnotype/nb-runtime/remote";
import {eventSource} from "@notnotype/nb-runtime/remote";

import type {Inquiry, InquiryWithdrawn, Invite, PresenceReport, Reminder} from "../shared/contracts";

/** 前台报告过了这么久就不算。 */
export const PRESENCE_TTL_MS = 90_000;
/** 这么久以内有过真实输入才算。 */
export const INPUT_WITHIN_MS = 15 * 60_000;

/** 窗口里显示着的反馈插件常驻通知的种类（`notices.ts`）。 */
export type NoticeKind = "invite" | "reminder" | "inquiry";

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

/** 一个窗口（一个调用方）在服务端的槽：报告、交出邀请、提醒与询问用的事件源，和它此刻显示着哪一类通知。 */
export class WindowSlot {
    foreground = false;
    reportedAt: number | null = null;
    inputAt: number | null = null;
    readonly invites: EventSource<Invite>;
    readonly reminders: EventSource<Reminder>;
    /** 询问与撤回询问：窗口要订阅前者才可能被选中交出询问。 */
    readonly inquiries: EventSource<Inquiry>;
    readonly inquiryWithdrawals: EventSource<InquiryWithdrawn>;
    /** 窗口里此刻显示着的通知；窗口回告移除、或槽被清掉时为 null。只由 `Notices` 与交出邀请的路径写。 */
    shown: NoticeKind | null = null;

    constructor(
        invites: EventSource<Invite>,
        reminders: EventSource<Reminder> = eventSource<Reminder>(),
        inquiries: EventSource<Inquiry> = eventSource<Inquiry>(),
        inquiryWithdrawals: EventSource<InquiryWithdrawn> = eventSource<InquiryWithdrawn>(),
    ) {
        this.invites = invites;
        this.reminders = reminders;
        this.inquiries = inquiries;
        this.inquiryWithdrawals = inquiryWithdrawals;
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
