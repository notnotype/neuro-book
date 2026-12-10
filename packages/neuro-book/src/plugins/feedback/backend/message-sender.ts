/**
 * 反馈的发送、重发、取消与放弃（messages.md 输出 10 到 13、状态表）。结构照 `sender.ts` 的 `ResponseSender`：每一次尝试先在一次 `update` 里
 * 写下 `attempt`，再发请求，有结果之后在下一次 `update` 里结算；取消与发送在同一种 `update` 里认领，谁先写下谁赢；同一时刻至多一个请求在途。
 *
 * 与答卷的差别：
 * - 待发的反馈不过期，一直重发到有明确结果；
 * - 草稿与待发在两条记录里（`shared/messages.ts` 说明了为什么），搬动不能一次写完。固定的先后：**先写接收方、再删来源**，所以中途退出时
 *   内容只会多、不会丢：确认是先存待发、再删草稿；退回与取消是先加草稿、再删待发。启动时按编号对账（`reconcile`）：草稿的编号与待发或已发送的相同
 *   时，说明确认已经完成，草稿丢掉；退回或取消只写了一半时，待发仍在，重新发一次或再取消一次，结果会收敛。
 * - 被服务端判为不合格（`invalid_message`）或过大（`payload_too_large`）的，内容连同原因回到草稿，版本重新开始。
 *
 * `sentEver` 与 `attempt` 的改法同答卷：已知的建立连接之前的失败只清 `attempt`；拿到任何回应、超时、读一半断开都写 `sentEver` 并清 `attempt`；
 * 停止时中止的不改（下一次启动时按发出过算）。
 */

import {FEEDBACK_PATHS} from "@notnotype/nb-site-feedback-contract";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {errorText} from "nbook/backend/egress";

import {EXCERPT_LENGTH, MAX_SENT_MESSAGES} from "../shared/messages";
import type {Draft, DraftsState, OutboxState, PendingMessage, ReturnReason, SentMessage} from "../shared/messages";
import type {RecordCell} from "./cell";
import {parseJson} from "./request";
import type {RequestOptions} from "./request";
import {BackoffTable, backoffDelay, WakeTimer} from "./retry";
import {CODE_STATUS, postBody} from "./sender";

/**
 * 一次发送的结果（按 protocol 失败表归类，状态码与 `code` 都对得上才算明确）：
 * - `accepted`：201 `{"duplicate":false}` 或 200 `{"duplicate":true}`；
 * - `rejected`：400 `invalid_message`（`invalid`）、413 `payload_too_large`（`too-large`）；
 * - `unclear`：其余（限流、`storage_full`、`unavailable`、5xx、重定向、不认识的码、码与状态对不上、读不出的回应体、超时、读一半断开）；
 *   `retryAfterMs` 在 429 与 `storage_full` 时给；
 * - `not-sent`：已知的建立连接之前的失败；`aborted`：停止时中止了在途的请求。
 */
export type MessagePostResult =
    | {readonly kind: "accepted"; readonly duplicate: boolean}
    | {readonly kind: "rejected"; readonly reason: ReturnReason}
    | {readonly kind: "unclear"; readonly status: number | null; readonly retryAfterMs: number | null; readonly detail: string}
    | {readonly kind: "not-sent"; readonly detail: string}
    | {readonly kind: "aborted"};

export function classifyMessageResponse(status: number, text: string, retryAfter: () => number | null): MessagePostResult {
    const body = parseJson(text);
    const record = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
    if (status === 201 || status === 200) {
        const duplicate = record?.duplicate;
        if (status === 201 && duplicate === false) return {kind: "accepted", duplicate: false};
        if (status === 200 && duplicate === true) return {kind: "accepted", duplicate: true};
        return {kind: "unclear", status, retryAfterMs: null, detail: "a success status without the protocol body"};
    }
    const code = typeof record?.code === "string" ? record.code : null;
    const known = code !== null && Object.hasOwn(CODE_STATUS, code) ? (code as keyof typeof CODE_STATUS) : null;
    if (known === null || CODE_STATUS[known] !== status) {
        return {kind: "unclear", status, retryAfterMs: null, detail: known === null ? `status ${String(status)} without a known code` : `code ${known} came with status ${String(status)}`};
    }
    switch (known) {
        case "invalid_message":
            return {kind: "rejected", reason: "invalid"};
        case "payload_too_large":
            return {kind: "rejected", reason: "too-large"};
        case "rate_limited":
        case "storage_full":
            return {kind: "unclear", status, retryAfterMs: retryAfter(), detail: known};
        default:
            return {kind: "unclear", status, retryAfterMs: null, detail: `code ${known}`};
    }
}

/** 发一份反馈：`POST /feedback/v1/messages`。 */
export function postMessage(origin: string, body: string, options: RequestOptions): Promise<MessagePostResult> {
    return postBody(FEEDBACK_PATHS.messages, origin, body, options, classifyMessageResponse);
}

/** 前 `EXCERPT_LENGTH` 个码点（已发送与摘要里的正文）。 */
export function excerptOf(text: string): string {
    return [...text].slice(0, EXCERPT_LENGTH).join("");
}

/** 待发的反馈回到草稿时的那份草稿：内容取自存下的请求体，版本重新开始；`reason` 为 null 是取消发送。 */
export function draftFromPending(item: PendingMessage, reason: ReturnReason | null, now: number): Draft | null {
    const parsed = parseJson(item.body);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const body = parsed as Record<string, unknown>;
    return {
        id: item.draftId,
        origin: item.origin,
        owner: "user",
        sessionId: item.sessionId,
        category: item.category,
        title: typeof body.title === "string" ? body.title : item.title,
        body: typeof body.body === "string" ? body.body : "",
        contact: typeof body.contact === "string" ? body.contact : "",
        includeEnvironment: typeof body.environment === "object" && body.environment !== null,
        edited: true,
        version: 1,
        updatedAt: now,
        returnedReason: reason,
    };
}

/** 对账（见文件头）：草稿的编号与待发或已发送的相同，说明确认已经完成，草稿丢掉。 */
export function reconcileDrafts(drafts: DraftsState, outbox: OutboxState): DraftsState {
    const confirmed = new Set([...outbox.pending.map((item) => item.draftId), ...outbox.sent.map((item) => item.draftId)]);
    return drafts.drafts.some((draft) => confirmed.has(draft.id)) ? {drafts: drafts.drafts.filter((draft) => !confirmed.has(draft.id))} : drafts;
}

/** 启动时：上一次运行没清掉的 `attempt` 说明那次尝试在途中退出了，请求可能已经到了服务端，按发出过算。 */
export function settleInterruptedMessages(outbox: OutboxState): OutboxState {
    if (!outbox.pending.some((item) => item.attempt)) return outbox;
    return {...outbox, pending: outbox.pending.map((item) => (item.attempt ? {...item, attempt: false, sentEver: true} : item))};
}

const withPending = (outbox: OutboxState, messageId: string, change: (item: PendingMessage) => PendingMessage): OutboxState => ({...outbox, pending: outbox.pending.map((item) => (item.messageId === messageId ? change(item) : item))});
const withoutPending = (outbox: OutboxState, messageId: string): OutboxState => ({...outbox, pending: outbox.pending.filter((item) => item.messageId !== messageId)});

/** 加一行已发送；超过 `MAX_SENT_MESSAGES` 时删最旧的。 */
function withSent(outbox: OutboxState, row: SentMessage): OutboxState {
    return {...outbox, sent: [...outbox.sent, row].slice(-MAX_SENT_MESSAGES)};
}

/** 一次尝试在队列里的结局：`settled` 带发送的结果；`skipped` 没发（联网的前提不满足、退避中、反馈不在、已有在途的、记录写不进）。 */
type AttemptOutcome = {readonly kind: "settled"; readonly result: MessagePostResult} | {readonly kind: "skipped"};

type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export interface MessageSenderOptions {
    readonly drafts: RecordCell<DraftsState>;
    readonly outbox: RecordCell<OutboxState>;
    readonly clock: RuntimeClock;
    readonly post: (body: string) => Promise<MessagePostResult>;
    /** 联网的前提此刻成不成立。不成立时不发，留着。 */
    readonly networkOk: () => boolean;
    /** 草稿的内容或归属变了（退回、取消）。 */
    readonly draftChanged: (draft: Draft) => void;
    /** 待发与已发送变了。 */
    readonly outboxChanged: (outbox: OutboxState) => void;
    readonly warn: Warn;
}

export class MessageSender {
    readonly #options: MessageSenderOptions;
    #queue: Promise<unknown> = Promise.resolve();
    readonly #backoff: BackoffTable;
    #storeBackoff: {readonly failures: number; readonly notBefore: number} | null = null;
    readonly #timer: WakeTimer;
    #stopped = false;

    constructor(options: MessageSenderOptions) {
        this.#options = options;
        this.#backoff = new BackoffTable(options.clock);
        this.#timer = new WakeTimer(options.clock);
    }

    /** 启动：对账、把上一次运行里没清掉的 `attempt` 记成发出过，然后排上该发的。 */
    async start(): Promise<void> {
        await this.#enqueue(async () => {
            const outbox = await this.#options.outbox.update((state) => ({state: settleInterruptedMessages(state), result: null}));
            if (!outbox.ok) {
                this.#options.warn("feedback.outbox-unwritable", "the outbox could not be written; pending messages wait for the next run", {step: "start", code: outbox.code, detail: outbox.detail});
                return;
            }
            const drafts = await this.#options.drafts.update((state) => ({state: reconcileDrafts(state, outbox.state), result: null}));
            if (!drafts.ok) this.#options.warn("feedback.drafts-unwritable", "the drafts could not be reconciled", {step: "start", code: drafts.code, detail: drafts.detail});
            this.#options.outboxChanged(outbox.state);
        });
        await this.#reschedule();
    }

    /** 置上停止（同步，在第一个 `await` 之前），再等队列里在途的那一次结算。 */
    async stop(): Promise<void> {
        this.#stopped = true;
        this.#timer.cancel();
        await this.#queue;
    }

    /** 发这一份，等到这次尝试有结果（或没发）。`"skipped"` 是没发：交回时反馈仍在待发里。 */
    async send(messageId: string): Promise<"recorded" | "returned" | "unclear" | "skipped"> {
        const outcome = await this.#enqueue(() => this.#attempt(messageId));
        await this.#reschedule();
        if (outcome === undefined || outcome.kind === "skipped") return "skipped";
        switch (outcome.result.kind) {
            case "accepted":
                return "recorded";
            case "rejected":
                return "returned";
            default:
                return "unclear";
        }
    }

    /**
     * 取消发送（输出 13）：只在没有请求发出过、此刻没有尝试在途时。先把内容加回草稿，再在 `update` 里认领删除；认领时发现已经不能取消
     * （期间有尝试认领了）就把刚加的草稿撤回。
     */
    async cancel(draftId: string): Promise<"cancelled" | "not-cancellable"> {
        const {drafts, outbox, clock, warn} = this.#options;
        const before = await outbox.read();
        const item = before.ok ? before.state.pending.find((pending) => pending.draftId === draftId) : undefined;
        if (item === undefined || item.sentEver || item.attempt) return "not-cancellable";
        const draft = draftFromPending(item, null, clock.now());
        if (draft === null) return "not-cancellable";
        const added = await drafts.update((state) => ({state: {drafts: [...state.drafts.filter((entry) => entry.id !== draft.id), draft]}, result: null}));
        if (!added.ok) {
            warn("feedback.drafts-unwritable", "the cancelled message could not be put back as a draft", {step: "cancel", code: added.code, detail: added.detail});
            return "not-cancellable";
        }
        const removed = await outbox.update((state) => {
            const current = state.pending.find((pending) => pending.messageId === item.messageId);
            if (current === undefined || current.sentEver || current.attempt) return {state, result: false};
            return {state: withoutPending(state, item.messageId), result: true};
        });
        if (!removed.ok || !removed.result) {
            // 撤回刚加的草稿；窗口还没收到过它的事件，不用通知。
            await drafts.update((state) => ({state: {drafts: state.drafts.filter((entry) => entry.id !== draft.id)}, result: null}));
            return "not-cancellable";
        }
        this.#options.draftChanged(draft);
        this.#options.outboxChanged(removed.state);
        await this.#reschedule();
        return "cancelled";
    }

    /** 放弃发送（输出 13）：删掉待发的反馈，不再重发、不回到草稿。 */
    async abandon(draftId: string): Promise<"abandoned" | "missing"> {
        const written = await this.#options.outbox.update((state) => {
            const item = state.pending.find((pending) => pending.draftId === draftId);
            return item === undefined ? {state, result: false} : {state: withoutPending(state, item.messageId), result: true};
        });
        if (!written.ok) {
            this.#options.warn("feedback.outbox-unwritable", "the pending message could not be abandoned", {step: "abandon", code: written.code, detail: written.detail});
            return "missing";
        }
        if (!written.result) return "missing";
        this.#options.outboxChanged(written.state);
        await this.#reschedule();
        return "abandoned";
    }

    /** 从本机删掉一行已发送的（只删本机，不影响服务端）。 */
    async deleteSent(draftId: string): Promise<boolean> {
        const written = await this.#options.outbox.update((state) => {
            const sent = state.sent.filter((row) => row.draftId !== draftId);
            return sent.length === state.sent.length ? {state, result: false} : {state: {...state, sent}, result: true};
        });
        if (!written.ok) {
            this.#options.warn("feedback.outbox-unwritable", "the sent message could not be deleted", {step: "delete-sent", code: written.code, detail: written.detail});
            return false;
        }
        if (written.result) this.#options.outboxChanged(written.state);
        return written.result;
    }

    /** 排在队列上；停止之后不再排新的，交回 undefined。一步抛错时记诊断、交回 undefined（理由同 `ResponseSender`）。 */
    #enqueue<T>(task: () => Promise<T>): Promise<T | undefined> {
        if (this.#stopped) return Promise.resolve(undefined);
        const run = this.#queue.then(() => (this.#stopped ? undefined : task())).catch((error: unknown) => {
            this.#options.warn("feedback.message-sender-failed", "a send step failed", {error: errorText(error)});
            return undefined;
        });
        this.#queue = run;
        return run;
    }

    /** 一次尝试：认领（写 `attempt`）→ 发 → 结算。 */
    async #attempt(messageId: string): Promise<AttemptOutcome> {
        const {outbox, clock, warn} = this.#options;
        if (this.#stopped || !this.#options.networkOk()) return {kind: "skipped"};
        const notBefore = this.#backoff.notBefore(messageId);
        if (notBefore !== undefined && notBefore > clock.now()) return {kind: "skipped"};
        const claimed = await outbox.update((state) => {
            const item = state.pending.find((pending) => pending.messageId === messageId);
            if (item === undefined || item.attempt || (item.retryAfter !== null && item.retryAfter > clock.now())) return {state, result: null};
            return {state: withPending(state, messageId, (pending) => ({...pending, attempt: true})), result: item.body};
        });
        if (!claimed.ok) {
            // 写不下 `attempt` 就不发：否则分不清这一次有没有发出。
            warn("feedback.outbox-unwritable", "the message could not be claimed for sending; it waits for the next try", {step: "claim", code: claimed.code, detail: claimed.detail});
            this.#backoff.note(messageId);
            return {kind: "skipped"};
        }
        const body = claimed.result;
        if (body === null) return {kind: "skipped"};

        const result = await this.#options.post(body);
        if (result.kind === "aborted") return {kind: "settled", result};
        const settled = await this.#settle(messageId, result);
        if (!settled) return {kind: "settled", result};
        if (result.kind === "unclear" || result.kind === "not-sent") {
            warn("feedback.message-retry", "the message will be sent again later", {result: result.kind, detail: result.detail, ...(result.kind === "unclear" ? {status: result.status} : {})});
            this.#backoff.note(messageId);
        } else {
            this.#backoff.clear(messageId);
            if (result.kind === "rejected") warn("feedback.message-rejected", "the feedback module rejected the message; it is back in the drafts", {reason: result.reason});
        }
        return {kind: "settled", result};
    }

    /**
     * 结算一次尝试；交回有没有写成。被拒的先把内容加回草稿，再删待发；删待发时发现它已经不在（读待发与条件写之间用户放弃了发送）
     * 就把刚加的草稿撤回，被放弃的反馈不复活成草稿（同 `cancel` 里撤回的做法）。
     */
    async #settle(messageId: string, result: Exclude<MessagePostResult, {kind: "aborted"}>): Promise<boolean> {
        const {outbox, drafts, clock, warn} = this.#options;
        let returned: Draft | null = null;
        if (result.kind === "rejected") {
            const read = await outbox.read();
            const item = read.ok ? read.state.pending.find((pending) => pending.messageId === messageId) : undefined;
            returned = item === undefined ? null : draftFromPending(item, result.reason, clock.now());
            if (returned !== null) {
                const draft = returned;
                const added = await drafts.update((state) => ({state: {drafts: [...state.drafts.filter((entry) => entry.id !== draft.id), draft]}, result: null}));
                if (!added.ok) {
                    // 加不回草稿就不删待发：内容只会多、不会丢，下一次重发还会被拒、再试。
                    warn("feedback.drafts-unwritable", "the rejected message could not be put back as a draft", {step: "settle", code: added.code, detail: added.detail});
                    return false;
                }
            }
        }
        const written = await outbox.update((state) => {
            const item = state.pending.find((pending) => pending.messageId === messageId);
            // 结算时已经不在了（用户放弃了发送）：不记已发送，也不动别的。
            if (item === undefined) return {state, result: false};
            switch (result.kind) {
                case "accepted":
                    return {state: withSent(withoutPending(state, messageId), {draftId: item.draftId, messageId, title: item.title, category: item.category, excerpt: excerptOf(messageBodyText(item.body)), sentAt: clock.now()}), result: true};
                case "rejected":
                    return {state: withoutPending(state, messageId), result: true};
                case "not-sent":
                    return {state: withPending(state, messageId, (pending) => ({...pending, attempt: false})), result: true};
                case "unclear":
                    return {
                        state: withPending(state, messageId, (pending) => ({
                            ...pending,
                            attempt: false,
                            sentEver: true,
                            retryAfter: result.retryAfterMs === null ? pending.retryAfter : clock.now() + result.retryAfterMs,
                        })),
                        result: true,
                    };
            }
        });
        if (!written.ok) {
            // `attempt` 留着：下一次启动时按发出过算，不会把可能已记入的那一份当作没发过。
            warn("feedback.outbox-unwritable", "the send result could not be recorded", {step: "settle", result: result.kind, code: written.code, detail: written.detail});
            return false;
        }
        if (returned !== null) {
            if (written.result) {
                this.#options.draftChanged(returned);
            } else {
                // 撤回刚加的草稿；窗口还没收到过它的事件，不用通知。撤不掉时那份草稿留着（内容只会多、不会丢）。
                const draft = returned;
                const removed = await drafts.update((state) => ({state: {drafts: state.drafts.filter((entry) => entry.id !== draft.id)}, result: null}));
                if (!removed.ok) warn("feedback.drafts-unwritable", "the abandoned message could not be taken back out of the drafts", {step: "settle", code: removed.code, detail: removed.detail});
            }
        }
        this.#options.outboxChanged(written.state);
        return true;
    }

    /** 按记录排下一次醒来：最早该发的一份（联网的前提成立时）。 */
    async #reschedule(): Promise<void> {
        if (this.#stopped) return;
        const read = await this.#options.outbox.read();
        if (!read.ok) {
            this.#options.warn("feedback.outbox-unreadable", "the outbox could not be read; pending messages wait for the next run", {code: read.code, detail: read.detail});
            return;
        }
        this.#timer.cancel();
        if (!this.#options.networkOk()) return;
        const now = this.#options.clock.now();
        let wake: number | null = null;
        for (const item of read.state.pending) {
            if (item.attempt) continue;
            const at = Math.max(item.retryAfter ?? now, this.#backoff.notBefore(item.messageId) ?? now);
            wake = wake === null ? at : Math.min(wake, at);
        }
        if (wake === null || this.#stopped) return;
        this.#timer.set(Math.max(wake, this.#storeBackoff?.notBefore ?? now), () => void this.#wake());
    }

    /** 到点：依次试该发的，再排下一次。 */
    async #wake(): Promise<void> {
        await this.#enqueue(async () => {
            const read = await this.#options.outbox.read();
            if (!read.ok) {
                const failures = (this.#storeBackoff?.failures ?? 0) + 1;
                this.#storeBackoff = {failures, notBefore: this.#options.clock.now() + backoffDelay(failures)};
                this.#options.warn("feedback.outbox-unreadable", "the outbox could not be read; sending waits", {step: "wake", failures, code: read.code, detail: read.detail});
                return;
            }
            this.#storeBackoff = null;
            const now = this.#options.clock.now();
            const due = read.state.pending.filter((item) => !item.attempt && (item.retryAfter === null || item.retryAfter <= now) && (this.#backoff.notBefore(item.messageId) ?? now) <= now);
            for (const item of due) {
                if (this.#stopped) return;
                await this.#attempt(item.messageId);
            }
        });
        await this.#reschedule();
    }
}

/** 存下的请求体里的正文（已发送的摘要用）；读不出时为空串。 */
function messageBodyText(body: string): string {
    const parsed = parseJson(body);
    return typeof parsed === "object" && parsed !== null && typeof (parsed as {body?: unknown}).body === "string" ? (parsed as {body: string}).body : "";
}
