/**
 * 先存下、再发的上报（每日上报与立即事件共用，docs/specs/telemetry/client.md 输出 7、8、12 与“失败与恢复”）：编号在第一次尝试之前
 * 随原文一起存进发送状态；每次尝试之前核对、连同尝试次数写回（写不下就不发），再经出口发出；按回应删掉、丢弃或排下一次。存下超过
 * 48 小时或已尝试 16 次还没被确认的丢弃。
 *
 * 两种上报只差这几处，由 `PendingSlot` 给：存在发送状态的哪里（每日上报是 `pending` 一份，立即事件是 `events` 里按编号找）、看关卡
 * 的哪一项、关卡关着时丢弃还是留着、内容核对，以及写入口收下时同一次写入里另外要改的。
 *
 * `PendingRunner` 不自带队列：到点的尝试经调用方交来的 `enqueue` 排进调用方的队列，与它别的读写发送状态的步骤互不交错。计时按编号
 * 各排各的，同一个编号再排时换掉原来的那一次；每个计时记着是“到点尝试”还是“到点看过期”（`TimerKind`），调用方的 `evaluate` 据此
 * 在关卡放行时把后者换成尝试。停止时先置 `#stopped`、取消计时；在途的请求由出口的停止信号中止，被中止的那次尝试不改状态。
 */

import type {DailyResponse, IngestKind} from "@notnotype/nb-site-telemetry-contract";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {GateDecision, GateItem, GateReason} from "../shared/contracts";
import {MAX_RETRY_WAIT_MS} from "./egress";
import type {Post, PostOutcome} from "./egress";
import type {SendState} from "./records";

/** 退避从 1 分钟起逐次加倍（client.md 输出 7），上限 `MAX_RETRY_WAIT_MS`。 */
export const RETRY_BASE_MS = 60_000;
/** 待发的一份至多留 48 小时、至多尝试 16 次（client.md 输出 7）。 */
export const PENDING_MAX_AGE_MS = 48 * 60 * 60 * 1000;
export const PENDING_MAX_ATTEMPTS = 16;

/** 上报编号的字符（协议的 `reportId`）；22 个字符，每个 6 比特，共 132 比特。 */
const ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
const ID_LENGTH = 22;

/** 由装配参数 `random`（取值在 [0, 1)）生成一个上报编号。 */
export function reportIdFrom(random: () => number): string {
    let id = "";
    for (let index = 0; index < ID_LENGTH; index += 1) id += ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length)] ?? "_";
    return id;
}

/** 第 `attempts` 次尝试失败之后等多久再试。 */
export function backoffMs(attempts: number): number {
    return Math.min(RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1), MAX_RETRY_WAIT_MS);
}

/** 已经过了 48 小时或用完了 16 次尝试。 */
export function isExpired(item: StoredReport, now: number): boolean {
    return now - item.storedAt >= PENDING_MAX_AGE_MS || item.attempts >= PENDING_MAX_ATTEMPTS;
}

/**
 * 本机时钟快过一段又改回之后，存下的一份带着快的时刻：存下时刻晚于此刻的按此刻算（否则要等真实时间追上那一刻才开始数 48 小时），
 * 下一次尝试的时刻晚于此刻加最长退避的夹到此刻加最长退避（退避与 `Retry-After` 都不超过它，更晚只能是快过的时钟定的，否则要等到
 * 那一刻才再试）。夹到上限而不是清掉：封顶的退避与 `Retry-After` 定下的时刻正好是发出时刻加最长退避，时钟随后往回校一点（例如 NTP
 * 的阶跃校正）也会落进“更晚”，清掉就成了几分钟后重试、不守服务端要的等待。没有要改的交回原样（同一个对象）。
 */
export function realigned<T extends StoredReport>(item: T, now: number): T {
    const storedLate = item.storedAt > now;
    const notBeforeLate = item.notBefore !== null && item.notBefore > now + MAX_RETRY_WAIT_MS;
    if (!storedLate && !notBeforeLate) return item;
    return {...item, storedAt: storedLate ? now : item.storedAt, notBefore: notBeforeLate ? now + MAX_RETRY_WAIT_MS : item.notBefore};
}

/** 两种上报存下的一份共有的字段（`records.ts` 的 `PendingDaily`、`PendingEvent`）。 */
export interface StoredReport {
    readonly reportId: string;
    readonly body: string;
    readonly storedAt: number;
    readonly attempts: number;
    readonly notBefore: number | null;
}

/** 尝试之前按此刻的依据核对之后：发这一份（原文可能被改写，例如去掉使用档），或丢弃。 */
export type SlotCheck<T extends StoredReport> = {readonly kind: "send"; readonly item: T} | {readonly kind: "discard"; readonly reason: string};

/** 一种上报在发送状态里的位置与它自己的规则；见文件头。 */
export interface PendingSlot<T extends StoredReport> {
    readonly ingest: Exclude<IngestKind, "heartbeat">;
    /** 诊断里的事件名与称呼：每日上报沿用第 2 片起的事件名。 */
    readonly diagnostics: {readonly discarded: string; readonly retry: string; readonly dropped: string; readonly noun: string};
    /** 发送状态里编号为 `reportId` 的那一份；没有为 null。 */
    find(state: SendState, reportId: string): T | null;
    /** 把编号为 `reportId` 的那一份换成 `next`（为 null 时删掉）；没有这一份时原样交回。 */
    replace(state: SendState, reportId: string, next: T | null): SendState;
    /** 关卡里管这种上报的那一项。 */
    gateItem(gate: GateDecision): GateItem;
    /** 关卡因 `reason` 关着时：交回丢弃的原因，或 null（留着，等关卡再放行或到期）。 */
    discardWhenClosed(reason: GateReason): string | null;
    /** 关卡放行之后的内容核对。 */
    check(item: T, state: SendState, gate: GateDecision): SlotCheck<T>;
    /** 写入口收下：删掉这一份之后，同一次写入里另外要改的。 */
    accepted(state: SendState, item: T, response: DailyResponse, now: number): SendState;
}

/** 发送状态记录的读写；`update` 一次写完，失败时交回原因。 */
export interface SendStateStore {
    read(): Promise<{readonly ok: true; readonly value: SendState} | {readonly ok: false; readonly detail: string}>;
    update(change: (current: SendState) => SendState): Promise<{readonly ok: true; readonly value: SendState} | {readonly ok: false; readonly detail: string}>;
}

/** 遥测自己的诊断：一律 `warn`、不带错误码（不被本机统计当成错误码计数，再被上报出去）。 */
export type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export interface PendingRunnerOptions<T extends StoredReport> {
    readonly clock: RuntimeClock;
    readonly state: SendStateStore;
    readonly gate: () => GateDecision;
    readonly post: Post;
    readonly warn: Warn;
    readonly slot: PendingSlot<T>;
    /** 把一步排进调用方的队列；到点的尝试经它执行。 */
    readonly enqueue: (task: () => Promise<void>) => Promise<void>;
    /** 写入口收下、成功写进发送状态之后调（服务端据此把新的“最近一次发送”推给窗口）；写不下时不调。 */
    readonly onAccepted?: () => void;
}

/** `preview` 的结果：此刻核对之后要发的那一份，或没有（不存在、刚丢弃、关卡关着留着）。 */
export type PreviewCheck<T extends StoredReport> = {readonly kind: "send"; readonly item: T} | {readonly kind: "none"};

/**
 * 一个计时是为什么排的：`attempt` 是到点尝试（第一次、退避或 `Retry-After` 之后）；`expiry` 是关卡关着、留着的那份排在它满 48 小时的
 * 那一刻再看一次（到时按过期丢弃）。两者到点做的事相同（`attempt`），区别只在关卡放行时：前者照旧，后者要换成尝试。
 */
export type TimerKind = "attempt" | "expiry";

export class PendingRunner<T extends StoredReport> {
    readonly #options: PendingRunnerOptions<T>;
    readonly #timers = new Map<string, {readonly cancel: () => void; readonly kind: TimerKind}>();
    /**
     * 尝试之前写不下尝试次数时（`attempt`），内存里接着数的次数：记录一直写不下时退避照样逐次加倍，而不是每分钟试一次。按编号记；
     * 写下了就以记录为准。
     */
    readonly #unsavedAttempts = new Map<string, number>();
    #stopped = false;

    constructor(options: PendingRunnerOptions<T>) {
        this.#options = options;
    }

    /** 这个编号已经排着一次计时（不论哪一种）。 */
    scheduled(reportId: string): boolean {
        return this.#timers.has(reportId);
    }

    /** 这个编号排着的计时是哪一种；没有排着为 null。 */
    scheduledKind(reportId: string): TimerKind | null {
        return this.#timers.get(reportId)?.kind ?? null;
    }

    /** `delayMs` 之后尝试编号为 `reportId` 的那一份；已经排着的换掉。`kind` 见 `TimerKind`。 */
    schedule(reportId: string, delayMs: number, kind: TimerKind = "attempt"): void {
        if (this.#stopped) return;
        this.#timers.get(reportId)?.cancel();
        const cancel = this.#options.clock.schedule(() => {
            this.#timers.delete(reportId);
            void this.#options.enqueue(() => this.attempt(reportId));
        }, Math.max(0, delayMs));
        this.#timers.set(reportId, {cancel, kind});
    }

    /** 停止：不再排新的尝试，取消排着的。调用方随后等自己的队列走完。 */
    stop(): void {
        this.#stopped = true;
        for (const timer of this.#timers.values()) timer.cancel();
        this.#timers.clear();
    }

    /** 尝试一次（在调用方的队列里执行）。 */
    async attempt(reportId: string): Promise<void> {
        const {state, clock, slot} = this.#options;
        const checked = await this.#check(reportId);
        if (checked === null) return;
        const now = clock.now();
        if (checked.kind === "kept") {
            // 关卡关着、这一份留着（例如退避期间清单停发）：之后关卡在这次运行里不再放行时，没有别的计时会再看它，排在满 48 小时的那一刻
            // 按过期丢弃（与 `events.ts` 关着时的排法相同）；关卡放行时调用方的 `evaluate` 把它换成尝试。
            this.schedule(reportId, checked.stored.storedAt + PENDING_MAX_AGE_MS - now, "expiry");
            return;
        }
        const {stored} = checked;
        // 退避或 `Retry-After` 定下的时刻还没到：到那时再试。目前排计时的几处都不早于它（每日上报与事件的 `evaluate` 取它与此刻较晚的，
        // 退避按回应排），这一步是兜底：防的是本机时钟在排下计时与到点之间往回拨（计时按推进的量到点，`notBefore` 按墙钟比）。
        // 这一次核对才夹回的（`notBeforeClamped`）不再等：存着的时刻晚于此刻加最长退避，说明排下这个计时之后时钟往回拨过，或排的时候
        // 已经按夹回的时刻排了；计时按推进的量到点，最长退避已经等过，再按夹回的时刻排就成了每到点一次往后推一次。
        if (!checked.notBeforeClamped && stored.notBefore !== null && stored.notBefore > now) {
            this.schedule(reportId, stored.notBefore - now);
            return;
        }
        const attempts = stored.attempts + 1;
        const toSend: T = {...checked.item, attempts};
        // 先把这一次要发的原文与尝试次数写下再发：写不下就不发（client.md 输出 7），重启之后的计数也不会少算这一次。核对之后这一份可能
        // 已经不在（事件满 4 条时被崩溃或升级结果那一方的写入挤掉，那次写入不在这条队列上）：那就不发。条件写冲突时 `change` 会重算，`gone` 以最后一次算的为准。
        let gone = false;
        const before = await state.update((value) => {
            gone = slot.find(value, reportId) === null;
            return gone ? value : slot.replace(value, reportId, toSend);
        });
        if (before.ok && gone) {
            this.#unsavedAttempts.delete(reportId);
            return;
        }
        if (!before.ok) {
            const known = this.#unsavedAttempts.get(reportId);
            const unsaved = known === undefined ? attempts : Math.max(known, stored.attempts) + 1;
            this.#unsavedAttempts.set(reportId, unsaved);
            this.#options.warn("telemetry.state-unwritable", "telemetry send state could not be written; the attempt was not made", {step: "attempt", report: slot.ingest, detail: before.detail});
            this.schedule(reportId, backoffMs(unsaved));
            return;
        }
        this.#unsavedAttempts.delete(reportId);
        const outcome = await this.#options.post(slot.ingest, toSend.body);
        await this.#settle(toSend, outcome);
    }

    /**
     * “查看将要发送的内容”（client.md 输出 13，在调用方的队列里执行）：做 `attempt` 发出之前的那几步核对，不发、不加尝试次数、不管
     * 下一次尝试的时刻。过期的与关卡要求丢弃的随之丢弃；核对改了原文（例如去掉使用档）就把改后的写回，下一次尝试从写回的那份核对，
     * 得到的仍是同一份原文。核对只由此刻的设置与记录定，所以随后那次尝试发出的与这里交回的逐字节相同（设置在这之间又变了的除外）。
     *
     * 写回失败时照样交回核对之后的那一份并记一条诊断：下一次尝试会按同样的依据再核对一次。
     */
    async preview(reportId: string): Promise<PreviewCheck<T>> {
        const {state, slot} = this.#options;
        const checked = await this.#check(reportId);
        if (checked === null || checked.kind === "kept") return {kind: "none"};
        if (checked.item.body !== checked.stored.body) {
            const written = await state.update((value) => (slot.find(value, reportId) === null ? value : slot.replace(value, reportId, checked.item)));
            if (!written.ok) this.#options.warn("telemetry.state-unwritable", "telemetry send state could not be written", {step: "preview", report: slot.ingest, detail: written.detail});
        }
        return {kind: "send", item: checked.item};
    }

    /**
     * `attempt` 与 `preview` 共用的发出之前的核对：读记录、找到这一份，过期的丢弃，关卡关着时按这种上报的规则丢弃或留着（留着的由调用方
     * 的 `evaluate` 再排），再做内容核对。交回存着的那一份与核对之后要发的那一份（原文可能被改写）；关卡关着、留着时交回 `kept`
     * （调用方决定要不要再排计时）；不发时交回 null，要丢的已经丢了。
     *
     * 存着的时刻快于此刻的先按 `realigned` 改回并写回（写不下记一条诊断、照改回的算）：之后的过期、`notBefore` 与重启后的排法都从改回的
     * 时刻起算。`notBeforeClamped` 说这一次核对夹回了下一次尝试的时刻（`attempt` 据此不再等）。
     */
    async #check(reportId: string): Promise<{readonly kind: "check"; readonly stored: T; readonly item: T; readonly notBeforeClamped: boolean} | {readonly kind: "kept"; readonly stored: T} | null> {
        const {state, clock, slot} = this.#options;
        const read = await state.read();
        if (!read.ok) {
            this.#options.warn("telemetry.state-unreadable", "telemetry send state could not be read", {detail: read.detail});
            return null;
        }
        const found = slot.find(read.value, reportId);
        if (found === null) return null;
        const now = clock.now();
        const stored = realigned(found, now);
        if (stored !== found) {
            const written = await state.update((value) => {
                const current = slot.find(value, reportId);
                return current === null ? value : slot.replace(value, reportId, realigned(current, now));
            });
            if (!written.ok) this.#options.warn("telemetry.state-unwritable", "telemetry send state could not be written", {step: "realign", report: slot.ingest, detail: written.detail});
        }
        if (isExpired(stored, now)) {
            await this.drop(reportId, "expired");
            return null;
        }
        const gate = this.#options.gate();
        const allowed = slot.gateItem(gate);
        if (!allowed.ok) {
            const reason = slot.discardWhenClosed(allowed.reason);
            if (reason === null) return {kind: "kept", stored};
            await this.drop(reportId, reason);
            return null;
        }
        const checked = slot.check(stored, read.value, gate);
        if (checked.kind === "discard") {
            await this.drop(reportId, checked.reason);
            return null;
        }
        return {kind: "check", stored, item: checked.item, notBeforeClamped: stored.notBefore !== found.notBefore};
    }

    async #settle(sent: T, outcome: PostOutcome): Promise<void> {
        const {state, clock, slot} = this.#options;
        const {reportId, attempts} = sent;
        switch (outcome.kind) {
            case "accepted": {
                const response = outcome.response;
                if (response === null) return;
                if (response.dropped.length > 0) this.#options.warn(slot.diagnostics.dropped, `the ingest dropped fields of the ${slot.diagnostics.noun}`, {count: response.dropped.length});
                const now = clock.now();
                const updated = await state.update((value) => slot.accepted(slot.replace(value, reportId, null), sent, response, now));
                if (!updated.ok) {
                    // 写入口已经记下了，这里没记成：这一份还在，稍后用同一个编号重发，写入口按重发去重（协议输出 2、8）。
                    this.#options.warn("telemetry.state-unwritable", `the ${slot.diagnostics.noun} was accepted but the send state could not be written`, {step: "accepted", report: slot.ingest, detail: updated.detail});
                    this.schedule(reportId, backoffMs(attempts));
                    return;
                }
                this.#options.onAccepted?.();
                return;
            }
            case "discard":
                await this.drop(reportId, outcome.reason, outcome.status);
                return;
            case "retry": {
                this.#options.warn(slot.diagnostics.retry, `the ${slot.diagnostics.noun} will be sent again later`, {reason: outcome.reason, status: outcome.status, attempts, ...(outcome.detail === undefined ? {} : {detail: outcome.detail})});
                if (attempts >= PENDING_MAX_ATTEMPTS) {
                    await this.drop(reportId, "expired");
                    return;
                }
                const wait = outcome.waitMs ?? backoffMs(attempts);
                const notBefore = clock.now() + wait;
                const updated = await state.update((value) => {
                    const current = slot.find(value, reportId);
                    return current === null ? value : slot.replace(value, reportId, {...current, notBefore});
                });
                if (!updated.ok) this.#options.warn("telemetry.state-unwritable", "telemetry send state could not be written", {step: "retry", report: slot.ingest, detail: updated.detail});
                this.schedule(reportId, wait);
                return;
            }
            case "blocked": {
                // 核对与发出之间关卡变了（例如刚关掉基础统计）：按这种上报的规则丢弃，或留着等关卡再放行。
                const reason = slot.discardWhenClosed(outcome.reason);
                if (reason !== null) await this.drop(reportId, reason);
                return;
            }
            case "aborted":
                // 停止时被中止：写入口收没收到不知道，这一份原样留着，下一次启动用同一个编号重发。
                return;
        }
    }

    /** 丢弃编号为 `reportId` 的那一份，记一条诊断。 */
    async drop(reportId: string, reason: string, status?: number | null): Promise<void> {
        const {slot} = this.#options;
        this.#unsavedAttempts.delete(reportId);
        const updated = await this.#options.state.update((value) => slot.replace(value, reportId, null));
        if (!updated.ok) {
            this.#options.warn("telemetry.state-unwritable", "telemetry send state could not be written", {step: "discard", report: slot.ingest, detail: updated.detail});
            return;
        }
        this.#options.warn(slot.diagnostics.discarded, `the ${slot.diagnostics.noun} was discarded`, {reason, ...(status === undefined || status === null ? {} : {status})});
    }
}
