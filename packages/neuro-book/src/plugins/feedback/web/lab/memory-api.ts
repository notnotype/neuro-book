/**
 * 反馈窗口的内存里的 `MessagesApi`（Lab 场景与 dom 测试用）：语义对着 `backend/messages.ts` 的 `MessageService` 与
 * `backend/message-sender.ts` 写，让真实的 `FeedbackSession` 在没有服务端的地方照样能走完整条路径。
 *
 * 对着服务端写的几处，改动时要一起核对：
 * - 事件在方法交回之前同步发出（服务端在锁里发事件、再回应）；`FeedbackSession` 靠“保存在途期间不看事件”识别自己的回声。
 * - 保存带的版本不是当前版本回 `stale`，不覆盖；有改动时草稿归用户、记为编辑过、版本加一；没有改动回当前版本、不发事件。
 * - 新建先复用没编辑过的空白用户草稿，用户的草稿满 20 份回 `full`。
 * - 确认先核对联网前提、版本与内容，再把草稿换成待发的一份；之后的结局由 `confirmOutcome` 定：`recorded` 记入已发送，
 *   `uncertain` 留在待发，`returned` 回到同编号的草稿并写退回原因。
 * - 取消发送只对还没有请求发出过的有效；放弃发送随时有效。
 *
 * 场景与测试用的钩子：`editElsewhere`（模拟别处改了这份草稿）、`reconnect`（断线重连）、`broken`（所有调用 reject，模拟断开）。
 */

import {FORMAT_VERSION, messageDraftIssue} from "@notnotype/nb-site-feedback-contract/constants";

import {DRAFT_LIMITS, EXCERPT_LENGTH, MAX_PENDING_MESSAGES, MAX_USER_DRAFTS} from "../../shared/messages";
import type {ConfirmOutcome, Draft, DraftPatch, DraftSummary, MessageEnvironment, MessageIndex, OutboxView, PendingMessage, ReturnReason, SentMessage} from "../../shared/messages";
import type {MessagesApi, MessagesListener} from "../session";

export interface MemorySeed {
    readonly drafts?: readonly Draft[];
    readonly pending?: readonly PendingMessage[];
    readonly sent?: readonly SentMessage[];
}

export interface MemoryApiOptions {
    readonly seed?: MemorySeed;
    readonly now?: () => number;
    /** 回应前等多久（毫秒）；缺省不等。Lab 里给几百毫秒，让“保存中”“发送中”看得见。 */
    readonly latency?: {readonly save?: number; readonly confirm?: number};
    /** 等一段时间；缺省 `setTimeout`。 */
    readonly wait?: (ms: number) => Promise<void>;
}

/** 确认之后的结局：和服务端的 `confirm` 回的三种“已定下”的结果对应。 */
export type MemoryConfirmOutcome = "recorded" | "uncertain" | "returned";

const excerptOf = (text: string): string => [...text].slice(0, EXCERPT_LENGTH).join("");
const codePoints = (text: string): number => [...text].length;

function summaryOf(draft: Draft): DraftSummary {
    return {
        id: draft.id,
        origin: draft.origin,
        owner: draft.owner,
        sessionId: draft.sessionId,
        category: draft.category,
        title: draft.title,
        excerpt: excerptOf(draft.body),
        updatedAt: draft.updatedAt,
        returnedReason: draft.returnedReason,
        edited: draft.edited,
        version: draft.version,
    };
}

export class MemoryMessagesApi implements MessagesApi {
    /** 联网的前提；不是 `ok` 时确认回 `failed`，窗口的“发送”也停用。 */
    network: MessageIndex["network"] = "ok";
    confirmOutcome: MemoryConfirmOutcome = "recorded";
    /** `uncertain` 时这次请求有没有发出过：为真时只能放弃发送。 */
    uncertainSentEver = false;
    /** `returned` 时写的退回原因。 */
    returnedReason: ReturnReason = "invalid";
    /** 为真时除订阅外的调用都 reject：模拟窗口与服务端断开。 */
    broken = false;
    /** 不为 null 时 `index` 先等它：Lab 用 `holdIndex` 摆“读取中”。 */
    #indexGate: Promise<void> | null = null;

    #drafts: Draft[];
    #pending: PendingMessage[];
    #sent: SentMessage[];
    readonly #listeners = new Set<MessagesListener>();
    readonly #now: () => number;
    readonly #latency: {readonly save: number; readonly confirm: number};
    readonly #wait: (ms: number) => Promise<void>;
    #serial = 100;

    constructor(options: MemoryApiOptions = {}) {
        this.#drafts = [...(options.seed?.drafts ?? [])];
        this.#pending = [...(options.seed?.pending ?? [])];
        this.#sent = [...(options.seed?.sent ?? [])];
        this.#now = options.now ?? Date.now;
        this.#latency = {save: options.latency?.save ?? 0, confirm: options.latency?.confirm ?? 0};
        this.#wait = options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    }

    /** 服务端此刻的草稿（测试核对用）。 */
    get drafts(): readonly Draft[] {
        return this.#drafts;
    }

    get pending(): readonly PendingMessage[] {
        return this.#pending;
    }

    get sent(): readonly SentMessage[] {
        return this.#sent;
    }

    #guard(): void {
        if (this.broken) throw new Error("memory api: disconnected");
    }

    #nextId(prefix: string): string {
        this.#serial += 1;
        return `${prefix}${String(this.#serial).padStart(8, "0")}`;
    }

    #view(): OutboxView {
        return {
            pending: this.#pending.map((item) => ({draftId: item.draftId, title: item.title, category: item.category, storedAt: item.storedAt, sentEver: item.sentEver, cancellable: !item.sentEver && !item.attempt})),
            sent: this.#sent,
        };
    }

    #emitDraft(draft: Draft): void {
        const summary = summaryOf(draft);
        for (const listener of this.#listeners) listener.draftChanged(summary);
    }

    #emitRemoved(id: string): void {
        for (const listener of this.#listeners) listener.draftRemoved(id);
    }

    #emitOutbox(): void {
        const view = this.#view();
        for (const listener of this.#listeners) listener.outboxChanged(view);
    }

    #replace(draft: Draft): void {
        this.#drafts = this.#drafts.some((entry) => entry.id === draft.id) ? this.#drafts.map((entry) => (entry.id === draft.id ? draft : entry)) : [...this.#drafts, draft];
    }

    /** 暂停 `index` 的回应，直到交回的函数被调用。 */
    holdIndex(): () => void {
        let release!: () => void;
        this.#indexGate = new Promise<void>((resolve) => {
            release = resolve;
        });
        return () => {
            this.#indexGate = null;
            release();
        };
    }

    async index(): Promise<MessageIndex> {
        await this.#indexGate;
        this.#guard();
        return {drafts: this.#drafts.map(summaryOf), outbox: this.#view(), network: this.network};
    }

    async newDraft(): Promise<{outcome: "created" | "reused"; id: string} | {outcome: "full"} | {outcome: "failed"}> {
        this.#guard();
        const blank = this.#drafts.find((draft) => draft.owner === "user" && draft.origin === "user" && !draft.edited && draft.returnedReason === null);
        if (blank !== undefined) return {outcome: "reused", id: blank.id};
        if (this.#drafts.filter((draft) => draft.owner === "user").length >= MAX_USER_DRAFTS) return {outcome: "full"};
        const draft: Draft = {id: this.#nextId("d-"), origin: "user", owner: "user", sessionId: null, category: "other", title: "", body: "", contact: "", includeEnvironment: false, edited: false, version: 1, updatedAt: this.#now(), returnedReason: null};
        this.#replace(draft);
        this.#emitDraft(draft);
        return {outcome: "created", id: draft.id};
    }

    async readDraft(id: string): Promise<Draft | null> {
        this.#guard();
        return this.#drafts.find((draft) => draft.id === id) ?? null;
    }

    async saveDraft(id: string, version: number, patch: DraftPatch): Promise<{outcome: "saved"; version: number; summary: DraftSummary} | {outcome: "stale" | "missing" | "too-long" | "failed"}> {
        this.#guard();
        for (const key of ["title", "body", "contact"] as const) {
            const value = patch[key];
            if (value !== undefined && codePoints(value) > DRAFT_LIMITS[key]) return {outcome: "too-long"};
        }
        const draft = this.#drafts.find((entry) => entry.id === id);
        let reply: {outcome: "saved"; version: number; summary: DraftSummary} | {outcome: "stale" | "missing"};
        if (draft === undefined) reply = {outcome: "missing"};
        else if (draft.version !== version) reply = {outcome: "stale"};
        else {
            const defined = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as Partial<Draft>;
            const changed = (Object.keys(patch) as (keyof DraftPatch)[]).some((key) => patch[key] !== undefined && patch[key] !== draft[key]);
            if (!changed) reply = {outcome: "saved", version: draft.version, summary: summaryOf(draft)};
            else {
                const saved: Draft = {...draft, ...defined, owner: "user", edited: true, version: draft.version + 1, updatedAt: this.#now()};
                this.#replace(saved);
                this.#emitDraft(saved);
                reply = {outcome: "saved", version: saved.version, summary: summaryOf(saved)};
            }
        }
        if (this.#latency.save > 0) await this.#wait(this.#latency.save);
        return reply;
    }

    async openDraft(id: string): Promise<boolean> {
        this.#guard();
        const draft = this.#drafts.find((entry) => entry.id === id);
        if (draft === undefined) return false;
        if (draft.owner === "agent") {
            const opened: Draft = {...draft, owner: "user"};
            this.#replace(opened);
            this.#emitDraft(opened);
        }
        return true;
    }

    async deleteDraft(id: string): Promise<boolean> {
        this.#guard();
        if (!this.#drafts.some((entry) => entry.id === id)) return false;
        this.#drafts = this.#drafts.filter((entry) => entry.id !== id);
        this.#emitRemoved(id);
        return true;
    }

    async confirm(id: string, version: number, environment: MessageEnvironment | null): Promise<{outcome: ConfirmOutcome; field?: string | undefined}> {
        this.#guard();
        if (this.network !== "ok") return {outcome: "failed"};
        const draft = this.#drafts.find((entry) => entry.id === id);
        if (draft === undefined) {
            if (this.#pending.some((item) => item.draftId === id)) return {outcome: "uncertain"};
            if (this.#sent.some((row) => row.draftId === id)) return {outcome: "recorded"};
            return {outcome: "missing"};
        }
        if (draft.version !== version) return {outcome: "stale"};
        const problem = messageDraftIssue(draft);
        if (problem !== null) return {outcome: "invalid", field: problem.field};
        const messageId = this.#nextId("memory-message-");
        const contact = draft.contact.trim();
        const body = {format: FORMAT_VERSION, messageId, category: draft.category, title: draft.title.trim(), body: draft.body.trim(), ...(contact === "" ? {} : {contact}), ...(environment === null ? {} : {environment})};
        if (this.#pending.length >= MAX_PENDING_MESSAGES) return {outcome: "full"};
        const item: PendingMessage = {draftId: id, messageId, body: JSON.stringify(body), title: body.title, category: draft.category, origin: draft.origin, sessionId: draft.sessionId, storedAt: this.#now(), sentEver: false, attempt: false, retryAfter: null};
        this.#pending = [...this.#pending, item];
        this.#drafts = this.#drafts.filter((entry) => entry.id !== id);
        this.#emitRemoved(id);
        this.#emitOutbox();
        if (this.#latency.confirm > 0) await this.#wait(this.#latency.confirm);
        return this.#settle(item);
    }

    /** 这一次发送的结局（`confirmOutcome`）。 */
    #settle(item: PendingMessage): {outcome: ConfirmOutcome} {
        switch (this.confirmOutcome) {
            case "recorded":
                this.#pending = this.#pending.filter((entry) => entry.messageId !== item.messageId);
                this.#sent = [{draftId: item.draftId, messageId: item.messageId, title: item.title, category: item.category, excerpt: excerptOf(bodyTextOf(item)), sentAt: this.#now()}, ...this.#sent];
                this.#emitOutbox();
                return {outcome: "recorded"};
            case "uncertain":
                this.#pending = this.#pending.map((entry) => (entry.messageId === item.messageId ? {...entry, sentEver: this.uncertainSentEver} : entry));
                this.#emitOutbox();
                return {outcome: "uncertain"};
            case "returned": {
                this.#pending = this.#pending.filter((entry) => entry.messageId !== item.messageId);
                const draft = draftFromPending(item, this.returnedReason, this.#now());
                if (draft !== null) {
                    this.#replace(draft);
                    this.#emitDraft(draft);
                }
                this.#emitOutbox();
                return {outcome: "returned"};
            }
        }
    }

    async cancel(id: string): Promise<"cancelled" | "not-cancellable"> {
        this.#guard();
        const item = this.#pending.find((entry) => entry.draftId === id);
        if (item === undefined || item.sentEver || item.attempt) return "not-cancellable";
        const draft = draftFromPending(item, null, this.#now());
        if (draft === null) return "not-cancellable";
        this.#pending = this.#pending.filter((entry) => entry.messageId !== item.messageId);
        this.#replace(draft);
        this.#emitDraft(draft);
        this.#emitOutbox();
        return "cancelled";
    }

    async abandon(id: string): Promise<"abandoned" | "missing"> {
        this.#guard();
        const item = this.#pending.find((entry) => entry.draftId === id);
        if (item === undefined) return "missing";
        this.#pending = this.#pending.filter((entry) => entry.messageId !== item.messageId);
        this.#emitOutbox();
        return "abandoned";
    }

    async deleteSent(id: string): Promise<boolean> {
        this.#guard();
        const kept = this.#sent.filter((row) => row.draftId !== id);
        if (kept.length === this.#sent.length) return false;
        this.#sent = kept;
        this.#emitOutbox();
        return true;
    }

    async subscribe(listener: MessagesListener): Promise<() => void> {
        this.#listeners.add(listener);
        return () => {
            this.#listeners.delete(listener);
        };
    }

    /** 模拟别处（另一个窗口或工具）改了这份草稿：版本加一，发 `draftChanged`。草稿不在时不做事。 */
    editElsewhere(id: string, patch: DraftPatch): void {
        const draft = this.#drafts.find((entry) => entry.id === id);
        if (draft === undefined) return;
        const defined = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as Partial<Draft>;
        const edited: Draft = {...draft, ...defined, owner: "user", edited: true, version: draft.version + 1, updatedAt: this.#now()};
        this.#replace(edited);
        this.#emitDraft(edited);
    }

    /** 模拟断线重连：订阅者收到 `resync`（断线期间的事件不补发）。 */
    reconnect(): void {
        for (const listener of this.#listeners) listener.resync();
    }
}

function bodyOf(item: PendingMessage): Record<string, unknown> {
    const parsed: unknown = JSON.parse(item.body);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
}

const bodyTextOf = (item: PendingMessage): string => {
    const text = bodyOf(item).body;
    return typeof text === "string" ? text : "";
};

/** 待发的反馈回到草稿：内容取自存下的请求体，版本重新开始；`reason` 为 null 是取消发送。 */
function draftFromPending(item: PendingMessage, reason: ReturnReason | null, now: number): Draft | null {
    const body = bodyOf(item);
    if (typeof body.title !== "string" || typeof body.body !== "string") return null;
    return {
        id: item.draftId,
        origin: item.origin,
        owner: "user",
        sessionId: item.sessionId,
        category: item.category,
        title: body.title,
        body: body.body,
        contact: typeof body.contact === "string" ? body.contact : "",
        includeEnvironment: body.environment !== undefined,
        edited: true,
        version: 1,
        updatedAt: now,
        returnedReason: reason,
    };
}
