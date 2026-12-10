/**
 * 一个订阅了反馈插件全部常驻通知的窗口（邀请、草稿提醒、询问与询问的撤回）：测试里“窗口收到了什么”读它收集的数组。
 * 前台报告在看完通知之后才回应，所以 `present()` 返回时这次报告带来的通知已经到了。
 *
 * 只由测试使用，不含断言。
 */

import type {Inquiry, Invite, Reminder} from "../shared/contracts";
import type {FeedbackWindow, FeedbackWorld} from "./world";

export interface ListeningWindow {
    readonly window: FeedbackWindow;
    readonly invites: Invite[];
    readonly reminders: Reminder[];
    readonly inquiries: Inquiry[];
    /** 收到的询问撤回的次数。 */
    readonly withdrawn: {count: number};
    /** 报告：在前台、有过真实输入（合格窗口的条件）。 */
    present(): Promise<void>;
    /** 回告某一类通知被移除了（用户按了动作或关掉）。 */
    settle(kind: "invite" | "reminder" | "inquiry"): Promise<void>;
}

export async function listening(world: FeedbackWorld, id: string): Promise<ListeningWindow> {
    const window = await world.window(id);
    const invites: Invite[] = [];
    const reminders: Reminder[] = [];
    const inquiries: Inquiry[] = [];
    const withdrawn = {count: 0};
    const subscriptions = [
        await window.remote.events.invited.subscribe({}, (invite) => void invites.push(invite)),
        await window.remote.events.reminded.subscribe({}, (reminder) => void reminders.push(reminder)),
        await window.remote.events.inquired.subscribe({}, (inquiry) => void inquiries.push(inquiry)),
        await window.remote.events.inquiryWithdrawn.subscribe({}, () => void (withdrawn.count += 1)),
    ];
    if (subscriptions.some((subscription) => !subscription.ok)) throw new Error("the notices were not subscribed");
    return {
        window,
        invites,
        reminders,
        inquiries,
        withdrawn,
        present: async () => {
            const result = await window.remote.reportPresence({foreground: true, input: true});
            if (!result.ok) throw new Error(`reportPresence failed: ${JSON.stringify(result)}`);
        },
        settle: async (kind) => {
            const result = await window.remote.noticeSettled({kind});
            if (!result.ok) throw new Error(`noticeSettled failed: ${JSON.stringify(result)}`);
        },
    };
}
