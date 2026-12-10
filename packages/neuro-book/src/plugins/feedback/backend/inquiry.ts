/**
 * 询问（issue-reports.md 输出 9、10、11、15）：前提成立、发送设置是没问过、有待发的报告时，在一个合格窗口交出一条常驻通知，问要不要把
 * Agent 遇到的问题发给开发者。
 *
 * 先后同邀请（`inviter.ts`）：条件都成立、有合格的窗口时，在一次 `update` 里再查一遍条件，写下“上一次询问的时刻”，写成了才把询问交给
 * 那一个窗口；写不下就不发。交出之后窗口没显示出来算漏掉，不补发（按输出 11 等下一次）。`evaluate` 由 `Notices` 在判通知先后时调用，
 * 排在它的队列上，所以不会与草稿提醒、邀请并发地抢同一个窗口。
 *
 * 再问（输出 11）：上一次询问满 14 天、并且之后有了新的待发报告。用户回答（不论在询问页还是设置页）之后设置不再是没问过，不会再问；
 * 报告格式升级把设置清回没问过时（输出 16）同时清掉上一次询问的时刻，按输出 9 的条件马上再问。
 */

import type {IssuesState} from "../shared/issues";
import type {RecordCell} from "./cell";
import {DAY_MS} from "./state";
import type {WindowSlot} from "./window-slot";

/** 两次询问之间至少隔这么久（输出 11）。 */
export const INQUIRY_INTERVAL_MS = 14 * DAY_MS;

/**
 * 此刻该不该问、问的话待发几份（输出 9、11 里与记录有关的条件）：有待发的；从没问过，或上一次询问满 14 天并且之后记下了新的待发报告。
 * 上一次询问的时刻晚于此刻时按此刻算（同邀请）。设置、前提由调用方判。
 */
export function inquiryCount(state: IssuesState, now: number): number | null {
    const pending = state.reports.filter((report) => report.status === "pending");
    if (pending.length === 0) return null;
    const last = state.lastInquiryAt;
    if (last === null) return pending.length;
    if (now - Math.min(last, now) < INQUIRY_INTERVAL_MS) return null;
    return pending.some((report) => report.at > last) ? pending.length : null;
}

type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export interface InquirerOptions {
    readonly cell: RecordCell<IssuesState>;
    readonly now: () => number;
    /** 前提（发行构建、收件地址、环境变量、基础统计、告知）此刻成不成立。 */
    readonly prerequisite: () => boolean;
    /** 发送设置；没问过为 null。 */
    readonly setting: () => "auto" | "never" | null;
    /** 此刻登记着的全部窗口槽。 */
    readonly windows: () => Iterable<WindowSlot>;
    /** 此刻合格、且没有显示着别的通知的窗口（`Notices.freeWindows`）。 */
    readonly freeWindows: () => WindowSlot[];
    readonly warn: Warn;
}

export class Inquirer {
    readonly #options: InquirerOptions;
    #stopped = false;

    constructor(options: InquirerOptions) {
        this.#options = options;
    }

    /** 判一次，条件成立且有合格的窗口时交出。 */
    async evaluate(): Promise<void> {
        const {cell, now, warn} = this.#options;
        if (this.#stopped || !this.#allowed()) return;
        // 询问一次只交给一个窗口：已经有窗口显示着询问时不再交（上一次的还没被回答、也没被关掉）。
        for (const slot of this.#options.windows()) if (slot.shown === "inquiry") return;
        const read = await cell.read();
        if (!read.ok || inquiryCount(read.state, now()) === null) return;
        // 窗口要订阅了 `inquired` 才选得中：订阅了才交得到。
        const window = this.#options.freeWindows().find((slot) => slot.inquiries.size > 0);
        if (window === undefined || this.#stopped) return;

        // 再查一遍：读与写之间设置、前提与记录都可能变了。条件只在这一次 `update` 里判定。
        const written = await cell.update((state) => {
            const at = now();
            const count = this.#allowed() ? inquiryCount(state, at) : null;
            return count === null ? {state, result: null} : {state: {...state, lastInquiryAt: at}, result: count};
        });
        if (!written.ok) {
            // 记不下“问过”就不发：否则每次判都会再问一次。
            warn("feedback.issues-unwritable", "the inquiry could not be recorded; it is not shown", {step: "inquiry", code: written.code, detail: written.detail});
            return;
        }
        const count = written.result;
        // 写入期间设置有了回答：回答的撤回（`withdraw`）赶在这条询问登记之前跑过了，所以这里要自己再判一次，免得交出一条已经不必问的询问。
        if (count === null || this.#stopped || !this.#allowed()) return;
        window.shown = "inquiry";
        window.inquiries.emit({count});
    }

    /** 发送设置有了回答（来源不分）：把已交出的询问撤掉，槽清掉。交回撤了几个窗口。 */
    withdraw(): number {
        let withdrawn = 0;
        for (const slot of this.#options.windows()) {
            if (slot.shown !== "inquiry") continue;
            slot.shown = null;
            slot.inquiryWithdrawals.emit({});
            withdrawn += 1;
        }
        return withdrawn;
    }

    stop(): void {
        this.#stopped = true;
    }

    #allowed(): boolean {
        return this.#options.prerequisite() && this.#options.setting() === null;
    }
}
