/**
 * 常驻通知的先后（issue-reports.md 输出 15）：一个窗口里同一时刻至多一条反馈插件的常驻通知。问卷邀请、草稿提醒、询问都要经这里
 * 交出，各路径不自己找窗口。
 *
 * 做法：每个窗口槽（`WindowSlot.shown`）记着它此刻显示着哪一类通知，窗口回告被移除（用户点了动作、关掉、被通知中心挤出：`noticeSettled`）
 * 或连接断开时清掉。`evaluate` 排在一条队列上，每次从头判：告知记录还没写下就都先不发；草稿提醒有空的合格窗口就交出；再让邀请去找
 * 空的窗口。同时等着的几条依次是询问、草稿提醒、问卷邀请：高的先拿到空窗口，低的只看得到剩下的空窗口。询问与邀请一样自己判条件、
 * 自己从 `freeWindows()` 里挑窗口并在槽上登记占用（`Inquirer`、`Inviter`）。等待的状态都在这里
 * （服务端插件），窗口刷新后重新订阅、再报告，按这里的状态重判。
 *
 * 草稿提醒同一时刻只留最新的一条：等着时新的替换旧的；已经显示在某个窗口里的，新的提醒直接发给那个窗口，窗口里换掉那一条，槽仍是占着。
 */

import type {Reminder} from "../shared/contracts";
import {windowEligible} from "./window-slot";
import type {NoticeKind, WindowSlot} from "./window-slot";

type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export interface NoticesOptions {
    readonly now: () => number;
    /** 此刻登记着的窗口（按登记先后）。 */
    readonly windows: () => Iterable<WindowSlot>;
    /** 遥测的告知记录在这次运行开始之前已写下（与问卷的邀请同一个判断）。 */
    readonly noticeWritten: () => boolean;
    /** 这份草稿还值得提醒：还在、还归 Agent。 */
    readonly draftWanted: (draft: string) => Promise<boolean>;
    /** 让询问看一次：条件与交出同邀请，排在草稿提醒与邀请之前。 */
    readonly inquire: () => Promise<void>;
    /** 让邀请看一次：它从 `freeWindows()` 里挑窗口，交出时经 `shown` 登记占用。 */
    readonly invite: () => Promise<void>;
    readonly warn: Warn;
}

export class Notices {
    readonly #options: NoticesOptions;
    #reminder: string | null = null;
    #queue: Promise<void> = Promise.resolve();
    #stopped = false;

    constructor(options: NoticesOptions) {
        this.#options = options;
    }

    /** 此刻合格、且没有显示着通知的窗口（邀请只能用这些）。告知记录没写下时没有。 */
    freeWindows(): WindowSlot[] {
        if (!this.#options.noticeWritten()) return [];
        const now = this.#options.now();
        return [...this.#options.windows()].filter((slot) => slot.shown === null && windowEligible(slot.presence, now));
    }

    /** 请求交一条草稿提醒；已有等着的就替换。 */
    remind(draft: string): Promise<void> {
        this.#reminder = draft;
        return this.evaluate();
    }

    /** 窗口回告它显示的这一类通知被移除了（询问被撤回时服务端自己清槽，不经这里）。不是这一类（或槽已清）时忽略。 */
    settled(slot: WindowSlot, kind: NoticeKind): Promise<void> {
        if (slot.shown === kind) slot.shown = null;
        return this.evaluate();
    }

    /** 再判一次（窗口报告了、开始收通知、断开了，设置或告知变了）。排在队列上，不并发。 */
    evaluate(): Promise<void> {
        const run = this.#queue.then(() => this.#evaluate());
        this.#queue = run.catch((error: unknown) => {
            this.#options.warn("feedback.notice-failed", "judging the notices failed", {error: error instanceof Error ? `${error.name}: ${error.message}` : String(error)});
        });
        return this.#queue;
    }

    stop(): Promise<void> {
        this.#stopped = true;
        return this.#queue;
    }

    async #evaluate(): Promise<void> {
        if (this.#stopped || !this.#options.noticeWritten()) return;
        await this.#options.inquire();
        if (this.#stopped) return;
        await this.#deliverReminder();
        if (this.#stopped) return;
        await this.#options.invite();
    }

    async #deliverReminder(): Promise<void> {
        const draft = this.#reminder;
        if (draft === null) return;
        if (this.#reminderTarget() === undefined) return;
        if (!(await this.#options.draftWanted(draft))) {
            if (this.#reminder === draft) this.#reminder = null;
            return;
        }
        // 判断期间有更新的提醒时让它自己再走一遍。
        if (this.#reminder !== draft) return;
        // 等待期间窗口可能断开（槽已从 `windows()` 删掉）或被别的通知占了：目标要在等待之后重选，不能沿用等待之前选的，
        // 否则提醒发给没人听的槽、`#reminder` 又已清空，这条提醒就丢了。没有合格的就留着，窗口再报告或槽空出来时重判。
        const target = this.#reminderTarget();
        if (target === undefined) return;
        this.#reminder = null;
        target.shown = "reminder";
        const reminder: Reminder = {draft};
        target.reminders.emit(reminder);
    }

    /** 提醒该交给的窗口：已经显示着提醒的优先（新的替换它，不另占一个窗口），否则第一个空的合格窗口。 */
    #reminderTarget(): WindowSlot | undefined {
        const showing = [...this.#options.windows()].find((slot) => slot.shown === "reminder" && slot.reminders.size > 0);
        return showing ?? this.freeWindows().find((slot) => slot.reminders.size > 0);
    }
}
