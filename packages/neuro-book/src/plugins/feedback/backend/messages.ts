/**
 * 反馈与草稿的服务（docs/specs/feedback/messages.md）：窗口调用的 `messagesContract` 的实现体。草稿与待发的反馈各一条记录
 * （`shared/messages.ts` 说明了为什么拆开），搬动它们的固定先后与发送见 `message-sender.ts`。
 *
 * 所有会改草稿的操作（新建、保存、打开、删除、确认、取消）在同一把进程内的锁里一个接一个做：确认要先读草稿、再存待发、再删草稿，
 * 中间不能被保存插进来（否则删掉的是比预览更新的一版）。发送不在锁里：发送要等网络。
 */

import {FORMAT_VERSION, messageDraftIssue, messageIssues} from "@notnotype/nb-site-feedback-contract";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {DRAFT_LIMITS, MAX_AGENT_DRAFTS, MAX_AGENT_DRAFTS_PER_SESSION, MAX_DRAFTS, MAX_PENDING_MESSAGES, MAX_USER_DRAFTS} from "../shared/messages";
import type {ConfirmOutcome, Draft, DraftPatch, DraftsState, DraftSummary, MessageEnvironment, MessageIndex, OutboxState, OutboxView} from "../shared/messages";
import type {NetworkState} from "../shared/contracts";
import type {RecordCell} from "./cell";
import {excerptOf, MessageSender} from "./message-sender";
import type {MessagePostResult} from "./message-sender";
import {newResponseId} from "./sender";

/** 确认之后等这次发送有结果的最长时间（messages.md 输出 21：不明时窗口显示“已保存，稍后自动发送”）。 */
export const CONFIRM_WAIT_MS = 8_000;

export interface MessageServiceOptions {
    readonly drafts: RecordCell<DraftsState>;
    readonly outbox: RecordCell<OutboxState>;
    readonly clock: RuntimeClock;
    readonly random: () => number;
    readonly post: (body: string) => Promise<MessagePostResult>;
    readonly network: NetworkState;
    readonly emit: {
        readonly draftChanged: (summary: DraftSummary) => void;
        readonly draftRemoved: (id: string) => void;
        readonly outboxChanged: (view: OutboxView) => void;
    };
    /** Agent 写了或改了一份草稿（草稿已存下）：要提醒用户审阅。 */
    readonly agentDrafted: (id: string) => void;
    readonly warn: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

export function summaryOf(draft: Draft): DraftSummary {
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

export function viewOf(outbox: OutboxState): OutboxView {
    return {
        pending: outbox.pending.map((item) => ({draftId: item.draftId, title: item.title, category: item.category, storedAt: item.storedAt, sentEver: item.sentEver, cancellable: !item.sentEver && !item.attempt})),
        sent: outbox.sent,
    };
}

/** `feedback_draft` 的失败码（messages.md 失败表）。 */
export type AgentDraftFailure = "invalid-draft" | "drafts-full" | "draft-not-found" | "draft-taken" | "storage-failed";

/** 码点数（按去掉首尾空白前的原文算存储上限，`DRAFT_LIMITS`）。 */
const codePoints = (text: string): number => [...text].length;

export class MessageService {
    readonly #options: MessageServiceOptions;
    readonly #sender: MessageSender;
    #lock: Promise<unknown> = Promise.resolve();

    constructor(options: MessageServiceOptions) {
        this.#options = options;
        this.#sender = new MessageSender({
            drafts: options.drafts,
            outbox: options.outbox,
            clock: options.clock,
            post: options.post,
            networkOk: () => options.network === "ok",
            draftChanged: (draft) => options.emit.draftChanged(summaryOf(draft)),
            outboxChanged: (outbox) => options.emit.outboxChanged(viewOf(outbox)),
            warn: options.warn,
        });
    }

    start(): Promise<void> {
        return this.#sender.start();
    }

    async stop(): Promise<void> {
        await this.#sender.stop();
        await this.#lock;
    }

    /** 在锁里做一件事；上一件失败不影响下一件。 */
    #locked<T>(task: () => Promise<T>): Promise<T> {
        const run = this.#lock.then(task, task);
        this.#lock = run.catch(() => undefined);
        return run;
    }

    async index(): Promise<MessageIndex> {
        const [drafts, outbox] = await Promise.all([this.#options.drafts.read(), this.#options.outbox.read()]);
        if (!drafts.ok) this.#options.warn("feedback.drafts-unreadable", "the drafts could not be read", {code: drafts.code, detail: drafts.detail});
        if (!outbox.ok) this.#options.warn("feedback.outbox-unreadable", "the outbox could not be read", {code: outbox.code, detail: outbox.detail});
        return {
            drafts: drafts.ok ? drafts.state.drafts.map(summaryOf) : [],
            outbox: outbox.ok ? viewOf(outbox.state) : {pending: [], sent: []},
            network: this.#options.network,
        };
    }

    newDraft(): Promise<{outcome: "created" | "reused"; id: string} | {outcome: "full"} | {outcome: "failed"}> {
        return this.#locked(async () => {
            const {drafts, clock, random, warn} = this.#options;
            const id = newResponseId(random);
            type Created = {readonly outcome: "reused"; readonly id: string; readonly draft: null} | {readonly outcome: "full"} | {readonly outcome: "created"; readonly id: string; readonly draft: Draft};
            const written = await drafts.update((state): {state: DraftsState; result: Created} => {
                const blank = state.drafts.find((draft) => draft.owner === "user" && draft.origin === "user" && !draft.edited && draft.returnedReason === null);
                if (blank !== undefined) return {state, result: {outcome: "reused" as const, id: blank.id, draft: null}};
                if (state.drafts.filter((draft) => draft.owner === "user").length >= MAX_USER_DRAFTS) return {state, result: {outcome: "full" as const}};
                const draft: Draft = {id, origin: "user", owner: "user", sessionId: null, category: "other", title: "", body: "", contact: "", includeEnvironment: false, edited: false, version: 1, updatedAt: clock.now(), returnedReason: null};
                return {state: {drafts: [...state.drafts, draft]}, result: {outcome: "created" as const, id, draft}};
            });
            if (!written.ok) {
                warn("feedback.drafts-unwritable", "a new draft could not be stored", {step: "new", code: written.code, detail: written.detail});
                return {outcome: "failed" as const};
            }
            const result = written.result;
            if (result.outcome === "full") return result;
            if (result.draft !== null) this.#options.emit.draftChanged(summaryOf(result.draft));
            return {outcome: result.outcome, id: result.id};
        });
    }

    async readDraft(id: string): Promise<{draft: Draft | null}> {
        const read = await this.#options.drafts.read();
        if (!read.ok) {
            this.#options.warn("feedback.drafts-unreadable", "the draft could not be read", {code: read.code, detail: read.detail});
            return {draft: null};
        }
        return {draft: read.state.drafts.find((draft) => draft.id === id) ?? null};
    }

    saveDraft(id: string, version: number, patch: DraftPatch): Promise<{outcome: "saved"; version: number; summary: DraftSummary} | {outcome: "stale" | "missing" | "too-long" | "failed"}> {
        return this.#locked(async () => {
            const {drafts, clock, warn} = this.#options;
            for (const key of ["title", "body", "contact"] as const) {
                const value = patch[key];
                if (value !== undefined && codePoints(value) > DRAFT_LIMITS[key]) return {outcome: "too-long" as const};
            }
            type Saved = {readonly outcome: "stale" | "missing"} | {readonly outcome: "saved"; readonly draft: Draft; readonly changed: boolean};
            const written = await drafts.update((state): {state: DraftsState; result: Saved} => {
                const draft = state.drafts.find((entry) => entry.id === id);
                if (draft === undefined) return {state, result: {outcome: "missing" as const}};
                if (draft.version !== version) return {state, result: {outcome: "stale" as const}};
                const next: Draft = {...draft, ...definedOnly(patch)};
                const changed = (Object.keys(patch) as (keyof DraftPatch)[]).some((key) => patch[key] !== undefined && patch[key] !== draft[key]);
                if (!changed) return {state, result: {outcome: "saved" as const, draft, changed: false}};
                const saved: Draft = {...next, owner: "user", edited: true, version: draft.version + 1, updatedAt: clock.now()};
                return {state: {drafts: state.drafts.map((entry) => (entry.id === id ? saved : entry))}, result: {outcome: "saved" as const, draft: saved, changed: true}};
            });
            if (!written.ok) {
                warn("feedback.drafts-unwritable", "the draft could not be saved", {step: "save", code: written.code, detail: written.detail});
                return {outcome: "failed" as const};
            }
            const result = written.result;
            if (result.outcome !== "saved") return result;
            const summary = summaryOf(result.draft);
            if (result.changed) this.#options.emit.draftChanged(summary);
            return {outcome: "saved" as const, version: result.draft.version, summary};
        });
    }

    /** 用户亲手打开：Agent 的草稿归用户（输出 6）。 */
    openDraft(id: string): Promise<{opened: boolean}> {
        return this.#locked(async () => {
            const written = await this.#options.drafts.update((state) => {
                const draft = state.drafts.find((entry) => entry.id === id);
                if (draft === undefined) return {state, result: null};
                if (draft.owner === "user") return {state, result: {draft, changed: false}};
                const opened: Draft = {...draft, owner: "user"};
                return {state: {drafts: state.drafts.map((entry) => (entry.id === id ? opened : entry))}, result: {draft: opened, changed: true}};
            });
            if (!written.ok) {
                this.#options.warn("feedback.drafts-unwritable", "the draft could not be opened", {step: "open", code: written.code, detail: written.detail});
                return {opened: false};
            }
            if (written.result === null) return {opened: false};
            if (written.result.changed) this.#options.emit.draftChanged(summaryOf(written.result.draft));
            return {opened: true};
        });
    }

    deleteDraft(id: string): Promise<{deleted: boolean}> {
        return this.#locked(async () => {
            const written = await this.#options.drafts.update((state) => {
                const kept = state.drafts.filter((entry) => entry.id !== id);
                return kept.length === state.drafts.length ? {state, result: false} : {state: {drafts: kept}, result: true};
            });
            if (!written.ok) {
                this.#options.warn("feedback.drafts-unwritable", "the draft could not be deleted", {step: "delete", code: written.code, detail: written.detail});
                return {deleted: false};
            }
            if (written.result) this.#options.emit.draftRemoved(id);
            return {deleted: written.result};
        });
    }

    /**
     * 确认（输出 10、11）：核对版本与内容、定下请求体、先存待发再删草稿，然后发送并等结果（至多 `CONFIRM_WAIT_MS`）。
     * 同一份草稿再次确认（连点、另一个窗口）时草稿已经不在：待发里有它回 `uncertain`，已发送里有它回 `recorded`。
     */
    async confirm(id: string, version: number, environment: MessageEnvironment | null): Promise<{outcome: ConfirmOutcome; field?: string}> {
        const stored = await this.#locked(() => this.#store(id, version, environment));
        if (stored.kind === "done") return stored.result;
        const waited = await this.#waitFor(this.#sender.send(stored.messageId));
        switch (waited) {
            case "recorded":
                return {outcome: "recorded"};
            case "returned":
                return {outcome: "returned"};
            default:
                return {outcome: "uncertain"};
        }
    }

    /** 锁内：把草稿转成待发。交回 `done`（已有结局）或要发送的 `messageId`。 */
    async #store(id: string, version: number, environment: MessageEnvironment | null): Promise<{kind: "done"; result: {outcome: ConfirmOutcome; field?: string}} | {kind: "send"; messageId: string}> {
        const {drafts, outbox, clock, random, network, warn} = this.#options;
        if (network !== "ok") return {kind: "done", result: {outcome: "failed"}};
        const read = await drafts.read();
        if (!read.ok) {
            warn("feedback.drafts-unreadable", "the draft could not be read for confirming", {code: read.code, detail: read.detail});
            return {kind: "done", result: {outcome: "failed"}};
        }
        const draft = read.state.drafts.find((entry) => entry.id === id);
        if (draft === undefined) return {kind: "done", result: {outcome: await this.#settledOutcome(id)}};
        if (draft.version !== version) return {kind: "done", result: {outcome: "stale"}};
        const problem = messageDraftIssue(draft);
        if (problem !== null) return {kind: "done", result: {outcome: "invalid", field: problem.field}};
        const messageId = newResponseId(random);
        const contact = draft.contact.trim();
        const body = {
            format: FORMAT_VERSION,
            messageId,
            category: draft.category,
            title: draft.title.trim(),
            body: draft.body.trim(),
            ...(contact === "" ? {} : {contact}),
            ...(environment === null ? {} : {environment}),
        };
        const issues = messageIssues(body);
        if (issues.length > 0) {
            // 草稿规则与协议规则对不上（环境里的值不合格之类）：不发，窗口显示“发送失败”。
            warn("feedback.message-invalid", "the confirmed draft does not satisfy the message format", {paths: issues.map((issue) => issue.path)});
            return {kind: "done", result: {outcome: "failed"}};
        }
        const added = await outbox.update((state) => {
            if (state.pending.some((item) => item.draftId === id)) return {state, result: "duplicate" as const};
            if (state.pending.length >= MAX_PENDING_MESSAGES) return {state, result: "full" as const};
            const item = {draftId: id, messageId, body: JSON.stringify(body), title: body.title, category: draft.category, origin: draft.origin, sessionId: draft.sessionId, storedAt: clock.now(), sentEver: false, attempt: false, retryAfter: null};
            return {state: {...state, pending: [...state.pending, item]}, result: "added" as const};
        });
        if (!added.ok) {
            warn("feedback.outbox-unwritable", "the confirmed message could not be stored; it is not sent", {step: "confirm", code: added.code, detail: added.detail});
            return {kind: "done", result: {outcome: "failed"}};
        }
        if (added.result === "full") return {kind: "done", result: {outcome: "full"}};
        if (added.result === "duplicate") return {kind: "done", result: {outcome: "uncertain"}};
        // 先存待发、再删草稿：中途退出时内容只会多、不会丢，启动时对账（`reconcileDrafts`）。
        const removed = await drafts.update((state) => ({state: {drafts: state.drafts.filter((entry) => entry.id !== id)}, result: null}));
        if (!removed.ok) warn("feedback.drafts-unwritable", "the confirmed draft could not be deleted; it is dropped at the next start", {step: "confirm", code: removed.code, detail: removed.detail});
        else this.#options.emit.draftRemoved(id);
        this.#options.emit.outboxChanged(viewOf(added.state));
        return {kind: "send", messageId};
    }

    /** 草稿已经不在：它在待发里、已发送里，或者真没了。 */
    async #settledOutcome(id: string): Promise<ConfirmOutcome> {
        const read = await this.#options.outbox.read();
        if (!read.ok) return "failed";
        if (read.state.pending.some((item) => item.draftId === id)) return "uncertain";
        if (read.state.sent.some((item) => item.draftId === id)) return "recorded";
        return "missing";
    }

    /** 等发送有结果，最多 `CONFIRM_WAIT_MS`；超时回 `unclear`（发送在后台继续）。 */
    #waitFor(sending: Promise<"recorded" | "returned" | "unclear" | "skipped">): Promise<"recorded" | "returned" | "unclear" | "skipped"> {
        return new Promise((resolve) => {
            const cancel = this.#options.clock.schedule(() => resolve("unclear"), CONFIRM_WAIT_MS);
            sending.then(
                (value) => {
                    cancel();
                    resolve(value);
                },
                () => {
                    cancel();
                    resolve("unclear");
                },
            );
        });
    }

    /**
     * Agent 写草稿（messages.md 输出 4、5、6 与工具的失败表）：不带 `draft` 新建一份 Agent 的草稿，带了就替换标题与正文。
     * 返回前草稿已经写进存储；成功才发 `draftChanged`。
     */
    agentDraft(sessionId: string, input: {readonly title: string; readonly body: string; readonly draft?: string | undefined}): Promise<{ok: true; id: string} | {ok: false; code: AgentDraftFailure}> {
        return this.#locked(async () => {
            const {drafts, clock, random, warn} = this.#options;
            const title = input.title.trim();
            const body = input.body.trim();
            if (messageDraftIssue({title, body, contact: ""}) !== null) return {ok: false as const, code: "invalid-draft" as const};
            const id = input.draft === undefined ? newResponseId(random) : input.draft;
            type Written = {readonly ok: true; readonly draft: Draft} | {readonly ok: false; readonly code: AgentDraftFailure};
            const written = await drafts.update((state): {state: DraftsState; result: Written} => {
                if (input.draft === undefined) {
                    const agentDrafts = state.drafts.filter((entry) => entry.owner === "agent");
                    // 总数上界：用户打开 Agent 草稿后它转成 user、不再占 Agent 名额，只数名额的话 Agent 可以接着写，草稿记录就没有上界。
                    if (state.drafts.length >= MAX_DRAFTS || agentDrafts.length >= MAX_AGENT_DRAFTS || agentDrafts.filter((entry) => entry.sessionId === sessionId).length >= MAX_AGENT_DRAFTS_PER_SESSION) {
                        return {state, result: {ok: false, code: "drafts-full"}};
                    }
                    const draft: Draft = {id, origin: "agent", owner: "agent", sessionId, category: "other", title, body, contact: "", includeEnvironment: false, edited: false, version: 1, updatedAt: clock.now(), returnedReason: null};
                    return {state: {drafts: [...state.drafts, draft]}, result: {ok: true, draft}};
                }
                // 只有同一个会话写的才改得了；别的会话、已发出（草稿已不在）的都当不存在。
                const draft = state.drafts.find((entry) => entry.id === id && entry.origin === "agent" && entry.sessionId === sessionId);
                if (draft === undefined) return {state, result: {ok: false, code: "draft-not-found"}};
                if (draft.owner === "user") return {state, result: {ok: false, code: "draft-taken"}};
                const next: Draft = {...draft, title, body, version: draft.version + 1, updatedAt: clock.now()};
                return {state: {drafts: state.drafts.map((entry) => (entry.id === id ? next : entry))}, result: {ok: true, draft: next}};
            });
            if (!written.ok) {
                warn("feedback.drafts-unwritable", "the agent draft could not be stored", {step: "agent-draft", code: written.code, detail: written.detail});
                return {ok: false as const, code: "storage-failed" as const};
            }
            if (!written.result.ok) return written.result;
            this.#options.emit.draftChanged(summaryOf(written.result.draft));
            this.#options.agentDrafted(written.result.draft.id);
            return {ok: true as const, id: written.result.draft.id};
        });
    }

    cancel(draftId: string): Promise<{outcome: "cancelled" | "not-cancellable"}> {
        return this.#locked(async () => ({outcome: await this.#sender.cancel(draftId)}));
    }

    async abandon(draftId: string): Promise<{outcome: "abandoned" | "missing"}> {
        return {outcome: await this.#sender.abandon(draftId)};
    }

    async deleteSent(draftId: string): Promise<{deleted: boolean}> {
        return {deleted: await this.#sender.deleteSent(draftId)};
    }
}

/** 去掉值为 undefined 的键（`exactOptionalPropertyTypes` 下展开可选对象会带进 undefined）。 */
function definedOnly(patch: DraftPatch): Partial<Draft> {
    return Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as Partial<Draft>;
}
