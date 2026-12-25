/**
 * 反馈窗口的会话控制器（docs/specs/feedback/messages.md 输出 3、9 到 11、16 到 21）：窗口外壳建一份并 `provide`，子组件 `inject` 取用，
 * 子组件自己不碰远程。窗口只是显示与编辑，草稿与待发的反馈在服务端插件里（`backend/messages.ts`）。
 *
 * 最难懂的是草稿字段的保存，先说清：
 * - 输入框以**本地缓冲**（`buffer`）为准：每次输入立即改缓冲，不等服务端回来；服务端的值只在“别处改过”并由用户点“重新载入”时才覆盖缓冲。
 * - **串行保存队列**：同一时刻至多一个 `saveDraft` 在途，带着上一次回复的版本；在途期间的改动合并进 `pending`，回复之后接着存。
 *   保存队列不丢字的前提是：`drain` 的循环判断与退出之间没有 `await`，所以在它退出之前调 `drain` 的人总会被这一轮循环带上。
 * - **回声**：自己的保存引起的 `draftChanged` 事件版本号等于回复里的版本，不算别处改过；在途期间的事件一律不看，由回复判定（别处先存了，
 *   这次回 `stale`）。回复之后，版本号高于自己最近一次回复的事件才是“别处改过”。草稿归属变了（版本不变）也不算。
 * - 点“下一步”、切页签、换草稿、关窗前**冲刷**（`flush`）：等队列走空。冲刷不成（冲突、保存失败、超长）时，“下一步”与“发送”留在原处，页脚状态行写原因；
 *   切页签不丢缓冲，照切；会换掉缓冲的动作（打开别的草稿、新建、关窗）在缓冲里有没落盘的改动（`unsaved`）时先问一句“放弃没保存的修改”
 *   （`leaveBuffer`，问的框由窗口外壳经 `bindDiscardPrompt` 接上），没有就直接走：冲突、保存失败不能让窗口关不掉或停在原处。
 *
 * 页脚状态行交出的是结构化的 `status`，文字由组件按语言取，这里不碰界面文案。
 */

import {messageDraftIssue} from "@notnotype/nb-site-feedback-contract/constants";
import type {DraftField} from "@notnotype/nb-site-feedback-contract/constants";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {computed, ref, shallowRef} from "vue";
import type {ComputedRef, Ref} from "vue";

import type {ConfirmOutcome, Draft, DraftPatch, DraftSummary, MessageEnvironment, MessageIndex, messagesContract, OutboxView, ReturnReason} from "../shared/messages";

export type FeedbackTab = "compose" | "drafts" | "sent" | "issues";
export type ComposeStep = "edit" | "preview" | "result";
export type ResultKind = "recorded" | "uncertain";
export type DraftFieldReason = NonNullable<ReturnType<typeof messageDraftIssue>>["reason"];

/** 页脚状态行此刻要写的内容（优先级从上到下，见 `status`）。 */
export type FooterStatus =
    | {readonly kind: "field"; readonly field: DraftField; readonly reason: DraftFieldReason}
    | {readonly kind: "conflict"}
    | {readonly kind: "save-failed"}
    | {readonly kind: "too-long"}
    | {readonly kind: "send-failed"}
    | {readonly kind: "preview-stale"}
    | {readonly kind: "pending-full"}
    | {readonly kind: "returned"; readonly reason: ReturnReason}
    | {readonly kind: "disconnected"}
    | {readonly kind: "saving"}
    | {readonly kind: "saved"}
    | {readonly kind: "none"};

/** 本地缓冲：输入框读写它。 */
export interface DraftBuffer {
    readonly id: string;
    readonly origin: Draft["origin"];
    readonly sessionId: string | null;
    readonly category: Draft["category"];
    readonly title: string;
    readonly body: string;
    readonly contact: string;
    readonly includeEnvironment: boolean;
    readonly returnedReason: ReturnReason | null;
}

/** 窗口调服务端的窄接口：远程调用失败（断开、超时、入口停止）一律 reject，结局由服务端的回应表达。 */
export interface MessagesApi {
    index(): Promise<MessageIndex>;
    newDraft(): Promise<{outcome: "created" | "reused"; id: string} | {outcome: "full"} | {outcome: "failed"}>;
    readDraft(id: string): Promise<Draft | null>;
    saveDraft(id: string, version: number, patch: DraftPatch): Promise<{outcome: "saved"; version: number; summary: DraftSummary} | {outcome: "stale" | "missing" | "too-long" | "failed"}>;
    openDraft(id: string): Promise<boolean>;
    deleteDraft(id: string): Promise<boolean>;
    confirm(id: string, version: number, environment: MessageEnvironment | null): Promise<{outcome: ConfirmOutcome; field?: string | undefined}>;
    cancel(id: string): Promise<"cancelled" | "not-cancellable">;
    abandon(id: string): Promise<"abandoned" | "missing">;
    deleteSent(id: string): Promise<boolean>;
    /** 订阅三个事件；`resync` 在断线重连后调用（断线期间的事件不补发，窗口据此重读）。交回取消订阅。 */
    subscribe(listener: MessagesListener): Promise<() => void>;
}

export interface MessagesListener {
    draftChanged(summary: DraftSummary): void;
    draftRemoved(id: string): void;
    outboxChanged(view: OutboxView): void;
    resync(): void;
}

/** 真实的远程合同接成窄接口。 */
export function remoteMessagesApi(remote: RemoteUse<typeof messagesContract>): MessagesApi {
    const unwrap = <T>(result: {readonly ok: true; readonly value: T} | {readonly ok: false; readonly code: string}): T => {
        if (!result.ok) throw new Error(`feedback call failed: ${result.code}`);
        return result.value;
    };
    return {
        index: async () => unwrap(await remote.index({})),
        newDraft: async () => unwrap(await remote.newDraft({})),
        readDraft: async (id) => unwrap(await remote.readDraft({id})).draft,
        saveDraft: async (id, version, patch) => unwrap(await remote.saveDraft({id, version, patch})),
        openDraft: async (id) => unwrap(await remote.openDraft({id})).opened,
        deleteDraft: async (id) => unwrap(await remote.deleteDraft({id})).deleted,
        confirm: async (id, version, environment) => unwrap(await remote.confirm({id, version, environment})),
        cancel: async (id) => unwrap(await remote.cancel({id})).outcome,
        abandon: async (id) => unwrap(await remote.abandon({id})).outcome,
        deleteSent: async (id) => unwrap(await remote.deleteSent({id})).deleted,
        subscribe: async (listener) => {
            const onResync = {onResync: () => listener.resync()};
            const changed = unwrap(await remote.events.draftChanged.subscribe({}, (summary) => listener.draftChanged(summary), onResync));
            const removed = unwrap(await remote.events.draftRemoved.subscribe({}, (payload) => listener.draftRemoved(payload.id), onResync));
            const outbox = unwrap(await remote.events.outboxChanged.subscribe({}, (view) => listener.outboxChanged(view), onResync));
            return () => {
                changed.release();
                removed.release();
                outbox.release();
            };
        },
    };
}

export interface SessionOptions {
    readonly api: MessagesApi;
    /** 此刻窗口的环境（`environment.ts`）；点“发送”时勾上了环境才取。 */
    readonly environment: () => MessageEnvironment;
    /** 排一次到点的调用，交回取消；缺省用 `setTimeout`。测试给手动时钟。 */
    readonly schedule?: (callback: () => void, ms: number) => () => void;
    /** 出错的诊断（窗口没有诊断出口时可以不给）。 */
    readonly warn?: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

/** 输入停下来多久之后存（毫秒）。 */
export const SAVE_DEBOUNCE_MS = 400;

/** 草稿、已发送页上的动作没做成：窗口页脚的状态行按它写一句带下一步的话（`FeedbackWindow.vue`）。 */
export type ActionFailure = "delete-draft" | "cancel" | "cancel-unavailable" | "abandon" | "delete-sent";

type Entry = {readonly kind: "new"} | {readonly kind: "draft"; readonly id: string} | {readonly kind: "issues"} | {readonly kind: "sent"};

const hasPatch = (patch: DraftPatch): boolean => Object.values(patch).some((value) => value !== undefined);

export class FeedbackSession {
    readonly tab: Ref<FeedbackTab> = ref("compose");
    readonly step: Ref<ComposeStep> = ref("edit");
    readonly result: Ref<ResultKind | null> = ref(null);
    /** 服务端的全部草稿，含还没动过的空白草稿。 */
    readonly #all = shallowRef<readonly DraftSummary[]>([]);
    /**
     * 列给人看的草稿：打开窗口就建的那份空白草稿不算（服务端留着它复用），写下第一个字才出现；只是打开看一眼不会在草稿页留下
     * “无标题草稿”。
     */
    readonly drafts: ComputedRef<readonly DraftSummary[]> = computed(() => this.#all.value.filter((draft) => draft.edited || draft.origin !== "user" || draft.returnedReason !== null));
    readonly outbox = shallowRef<OutboxView>({pending: [], sent: []});
    readonly network: Ref<MessageIndex["network"]> = ref("ok");
    readonly buffer = shallowRef<DraftBuffer | null>(null);
    /** 别处改过这份草稿：不再往服务端存，直到“重新载入”。 */
    readonly conflict = ref(false);
    readonly submitting = ref(false);
    /** 窗口与服务端之间断了、或第一次读不到。 */
    readonly disconnected = ref(false);
    /**
     * 第一份摘要（草稿与待发、已发送）的读取：读到之前是 loading，第一次读不到是 failed（`retryIndex` 重来）。读到之后断线不回到
     * 这里，列表留着旧的、只有 `disconnected` 为真。草稿与已发送两页据此分开画“读取中”“没读到”“没有”，没读到不能画成没有。
     */
    readonly indexState: Ref<"loading" | "ready" | "failed"> = ref("loading");
    /** 最近一次没做成的动作；下一次动作开始、换页签时清掉。 */
    readonly actionFailure: Ref<ActionFailure | null> = ref(null);
    /** 缓冲里有没落盘的改动：输入时置真，一次保存把它们都存下、或换了缓冲时清掉。冲突与保存失败时它还是真：本地的字只剩这一份。 */
    readonly unsaved = ref(false);
    /** 请求把焦点放到某个字段（`n` 递增，同一个字段连续请求也能触发）。 */
    readonly focusRequest: Ref<{readonly field: DraftField; readonly n: number} | null> = ref(null);

    readonly #options: SessionOptions;
    readonly #schedule: (callback: () => void, ms: number) => () => void;
    #version = 0;
    #pending: DraftPatch = {};
    #inflight: Promise<void> | null = null;
    #cancelDebounce: (() => void) | null = null;
    readonly #saveState: Ref<"idle" | "saving" | "saved" | "failed" | "too-long"> = ref("idle");
    readonly #notice: Ref<Extract<FooterStatus, {kind: "field" | "send-failed" | "preview-stale" | "pending-full"}> | null> = ref(null);
    #unsubscribe: (() => void) | null = null;
    #stopped = false;
    #discardPrompt: (() => Promise<boolean>) | null = null;

    constructor(options: SessionOptions) {
        this.#options = options;
        this.#schedule = options.schedule ?? ((callback, ms) => {
            const timer = setTimeout(callback, ms);
            return () => clearTimeout(timer);
        });
    }

    readonly draftCount: ComputedRef<number> = computed(() => this.drafts.value.length);
    readonly sentCount: ComputedRef<number> = computed(() => this.outbox.value.sent.length);
    readonly pendingCount: ComputedRef<number> = computed(() => this.outbox.value.pending.length);

    /** 页脚状态行此刻的内容。 */
    readonly status: ComputedRef<FooterStatus> = computed(() => {
        const notice = this.#notice.value;
        if (notice?.kind === "field") return notice;
        if (this.conflict.value) return {kind: "conflict"};
        if (this.#saveState.value === "failed") return {kind: "save-failed"};
        if (this.#saveState.value === "too-long") return {kind: "too-long"};
        if (notice !== null) return notice;
        const returned = this.buffer.value?.returnedReason ?? null;
        if (returned !== null) return {kind: "returned", reason: returned};
        if (this.disconnected.value) return {kind: "disconnected"};
        if (this.#saveState.value === "saving") return {kind: "saving"};
        if (this.#saveState.value === "saved") return {kind: "saved"};
        return {kind: "none"};
    });

    /** 订阅事件并读第一份摘要；订阅或读取失败时标记断开，窗口照样能开。 */
    async start(): Promise<void> {
        await this.#subscribe();
        await this.#readIndex();
    }

    /** 第一份摘要没读到时的“重试”：没订阅上的补订阅，再读一次。 */
    async retryIndex(): Promise<void> {
        if (this.#stopped) return;
        this.indexState.value = "loading";
        if (this.#unsubscribe === null) await this.#subscribe();
        await this.#readIndex();
    }

    async #subscribe(): Promise<void> {
        try {
            this.#unsubscribe = await this.#options.api.subscribe({
                draftChanged: (summary) => this.#onDraftChanged(summary),
                draftRemoved: (id) => this.#onDraftRemoved(id),
                outboxChanged: (view) => {
                    this.outbox.value = view;
                },
                resync: () => void this.#resync(),
            });
        } catch (error) {
            this.#fail("feedback.window-unsubscribed", "the window could not subscribe to draft changes", error);
        }
    }

    /**
     * 窗口关闭：取消防抖、退订；不冲刷，没存的字直接丢（`#stopped` 之后保存队列不再存）。窗口关之前应先调 `flush` 或 `leaveBuffer`
     * 把没存的字存下或让用户放弃；入口停止时由宿主先 `flush` 再调它（`window-host.ts` 的 `dispose`）。
     */
    async stop(): Promise<void> {
        this.#stopped = true;
        this.#cancelDebounce?.();
        this.#cancelDebounce = null;
        this.#unsubscribe?.();
        this.#unsubscribe = null;
    }

    /**
     * 入口（输出 18）：新建（已有没动过的空白草稿时用它）、打开一份草稿、或只切页签。已有窗口时再触发也走这里，先冲刷当前草稿。
     * 打开草稿经 `openDraft`：用户亲手打开，Agent 的草稿归用户。
     */
    async enter(entry: Entry): Promise<void> {
        if (entry.kind === "issues" || entry.kind === "sent") {
            // 只切页签：缓冲留着，冲刷不成也照切（状态行在每个页签都看得到）。
            await this.flush();
            this.#notice.value = null;
            this.tab.value = entry.kind;
            return;
        }
        if (!(await this.leaveBuffer())) return;
        this.#notice.value = null;
        this.tab.value = "compose";
        if (entry.kind === "new") {
            await this.createDraft();
            return;
        }
        try {
            if (!(await this.#options.api.openDraft(entry.id))) {
                this.#clearBuffer();
                return;
            }
        } catch (error) {
            this.#fail("feedback.window-open-failed", "the draft could not be opened", error);
            return;
        }
        await this.#load(entry.id);
    }

    /** 新建一份（或复用空白的）用户草稿并打开；满了时缓冲清空、状态行写原因。 */
    async createDraft(): Promise<void> {
        try {
            const created = await this.#options.api.newDraft();
            if (created.outcome === "full") {
                this.#clearBuffer();
                this.#notice.value = null;
                this.draftsFull.value = true;
                return;
            }
            if (created.outcome === "failed") {
                this.#clearBuffer();
                this.#notice.value = {kind: "send-failed"};
                return;
            }
            this.draftsFull.value = false;
            await this.#load(created.id);
        } catch (error) {
            this.#fail("feedback.window-new-failed", "a new draft could not be created", error);
        }
    }
    /**
     * 用户的草稿满 20 份、新建不了（输出 19、15）。服务端回 `full` 时置真；草稿少了（自己删、别处删）或摘要重读之后清掉，
     * 下一次新建仍满时服务端会再回 `full`。
     */
    readonly draftsFull: Ref<boolean> = ref(false);

    /** 切页签：先尽力冲刷，不成也切（缓冲留着，冲突与保存失败的状态行在每个页签都看得到）。 */
    async setTab(tab: FeedbackTab): Promise<void> {
        if (tab === this.tab.value) return;
        await this.flush();
        this.actionFailure.value = null;
        this.tab.value = tab;
    }

    /** 窗口外壳接上“放弃没保存的修改”的确认（交回 true 是放弃）；交回的函数解除。没接上时 `leaveBuffer` 一律不放行。 */
    bindDiscardPrompt(prompt: () => Promise<boolean>): () => void {
        this.#discardPrompt = prompt;
        return () => {
            if (this.#discardPrompt === prompt) this.#discardPrompt = null;
        };
    }

    /**
     * 要换掉缓冲（打开别的草稿、新建、关窗）之前：冲刷；冲刷不成而缓冲里还有没落盘的改动时，问用户放不放弃。交回能不能接着走。
     * 冲突时没有本地改动（别处改了而自己没动过）直接放行；放行之后调用方换缓冲或关窗，不在这里清缓冲（关窗的过渡里不该闪出空白）。
     */
    async leaveBuffer(): Promise<boolean> {
        if (await this.flush()) {
            this.#dropEmptied();
            return true;
        }
        if (!this.unsaved.value) return true;
        const prompt = this.#discardPrompt;
        return prompt === null ? false : prompt();
    }

    /** 写过又全删空了的那份离开时一并删掉：里面什么都没有，留着只是一条“无标题草稿”。删不掉就留着，不打扰。 */
    #dropEmptied(): void {
        const buffer = this.buffer.value;
        if (buffer === null || buffer.origin !== "user" || [buffer.title, buffer.body, buffer.contact].some((value) => value.trim() !== "")) return;
        if (!this.drafts.value.some((draft) => draft.id === buffer.id)) return;
        void this.#options.api.deleteDraft(buffer.id).catch((error: unknown) => {
            this.#options.warn?.("feedback.window-delete-failed", "the emptied draft could not be deleted", {error: error instanceof Error ? error.message : String(error)});
        });
    }

    /** 输入：立即改缓冲，合并进待存的改动，输入停下来之后存。 */
    edit(patch: DraftPatch): void {
        const buffer = this.buffer.value;
        if (buffer === null || this.conflict.value) return;
        const defined = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as DraftPatch;
        if (!hasPatch(defined)) return;
        this.buffer.value = {...buffer, ...defined};
        this.#pending = {...this.#pending, ...defined};
        this.unsaved.value = true;
        this.#notice.value = null;
        this.#saveState.value = "saving";
        this.#cancelDebounce?.();
        this.#cancelDebounce = this.#schedule(() => {
            this.#cancelDebounce = null;
            void this.#drain();
        }, SAVE_DEBOUNCE_MS);
    }

    /** 等待存的改动都存下。交回有没有存成：冲突、保存失败时是 false，状态行写着原因。 */
    async flush(): Promise<boolean> {
        this.#cancelDebounce?.();
        this.#cancelDebounce = null;
        await this.#drain();
        return !this.conflict.value && this.#saveState.value !== "failed" && this.#saveState.value !== "too-long" && !hasPatch(this.#pending);
    }

    /** 点“重新载入”：丢掉本地没存下的改动，换成服务端的那一版。 */
    async reload(): Promise<void> {
        const buffer = this.buffer.value;
        if (buffer === null) return;
        this.#cancelDebounce?.();
        this.#cancelDebounce = null;
        await this.#inflight;
        this.#pending = {};
        await this.#load(buffer.id);
    }

    /** 点“下一步”（输出 19）：冲刷、校验，不合的字段写在页脚并把焦点交给第一个，合格进预览。 */
    async next(): Promise<void> {
        const buffer = this.buffer.value;
        if (buffer === null) return;
        if (!(await this.flush())) return;
        const problem = messageDraftIssue(buffer);
        if (problem !== null) {
            this.#notice.value = {kind: "field", field: problem.field, reason: problem.reason};
            this.focusRequest.value = {field: problem.field, n: (this.focusRequest.value?.n ?? 0) + 1};
            return;
        }
        this.#notice.value = null;
        this.step.value = "preview";
    }

    back(): void {
        this.#notice.value = null;
        this.step.value = "edit";
    }

    /** 预览里勾或不勾“附上应用版本与环境”：存下，预览的版本随之前进。 */
    async setIncludeEnvironment(value: boolean): Promise<void> {
        this.edit({includeEnvironment: value});
        await this.flush();
    }

    /** 点“发送”（输出 10、11、21）：以预览时的版本为准，等服务端回结局（至多约 8 秒）。 */
    async send(): Promise<void> {
        const buffer = this.buffer.value;
        if (buffer === null || this.submitting.value) return;
        this.submitting.value = true;
        this.#notice.value = null;
        try {
            if (this.conflict.value) {
                // 预览期间别处改过（事件先到了）：不发，换成新的一版再看一遍，同服务端回 `stale` 时一样。
                await this.#load(buffer.id);
                this.step.value = "preview";
                this.#notice.value = {kind: "preview-stale"};
                return;
            }
            if (!(await this.flush())) return;
            const outcome = await this.#options.api.confirm(buffer.id, this.#version, buffer.includeEnvironment ? this.#options.environment() : null);
            await this.#applyOutcome(buffer.id, outcome);
        } catch (error) {
            this.#fail("feedback.window-send-failed", "the draft could not be handed to the server", error);
            this.#notice.value = {kind: "send-failed"};
        } finally {
            this.submitting.value = false;
        }
    }

    /** 结果页的“完成”：回到新的空白草稿。 */
    async finish(): Promise<void> {
        this.result.value = null;
        this.step.value = "edit";
        await this.createDraft();
    }

    async deleteDraft(id: string): Promise<void> {
        this.actionFailure.value = null;
        const active = this.buffer.value?.id === id;
        if (active) {
            this.#cancelDebounce?.();
            this.#cancelDebounce = null;
            await this.#inflight;
            this.#pending = {};
        }
        try {
            await this.#options.api.deleteDraft(id);
        } catch (error) {
            this.#fail("feedback.window-delete-failed", "the draft could not be deleted", error);
            this.actionFailure.value = "delete-draft";
            return;
        }
        this.#all.value = this.#all.value.filter((draft) => draft.id !== id);
        this.draftsFull.value = false;
        if (active) this.#clearBuffer();
    }

    async cancelPending(id: string): Promise<"cancelled" | "not-cancellable" | "failed"> {
        const outcome = await this.#act(() => this.#options.api.cancel(id), "failed" as const, "cancel");
        // 已经有请求发出过（别处刚发出、或按钮停用之前点下）：取消不了，页上写出来，不静默。
        if (outcome === "not-cancellable") this.actionFailure.value = "cancel-unavailable";
        return outcome;
    }

    async abandonPending(id: string): Promise<"abandoned" | "missing" | "failed"> {
        return this.#act(() => this.#options.api.abandon(id), "failed", "abandon");
    }

    async deleteSent(id: string): Promise<boolean> {
        return this.#act(() => this.#options.api.deleteSent(id), false, "delete-sent");
    }

    async #act<T, F>(call: () => Promise<T>, failed: F, failure: ActionFailure): Promise<T | F> {
        this.actionFailure.value = null;
        try {
            return await call();
        } catch (error) {
            this.#fail("feedback.window-action-failed", "the request did not reach the server", error);
            this.actionFailure.value = failure;
            return failed;
        }
    }

    async #applyOutcome(id: string, outcome: {outcome: ConfirmOutcome; field?: string | undefined}): Promise<void> {
        switch (outcome.outcome) {
            case "recorded":
            case "uncertain":
                this.result.value = outcome.outcome;
                this.step.value = "result";
                this.#clearBuffer();
                return;
            case "returned":
                // 内容回到同编号的草稿，原因写在页脚；回到编辑页。
                await this.#load(id);
                this.step.value = "edit";
                return;
            case "stale":
                // 草稿在别处改过：换成服务端的那一版，停在预览，提示再看一遍。
                await this.#load(id);
                this.step.value = "preview";
                this.#notice.value = {kind: "preview-stale"};
                return;
            case "invalid":
                this.step.value = "edit";
                if (outcome.field === "title" || outcome.field === "body" || outcome.field === "contact") {
                    this.#notice.value = {kind: "field", field: outcome.field, reason: "required"};
                    this.focusRequest.value = {field: outcome.field, n: (this.focusRequest.value?.n ?? 0) + 1};
                }
                return;
            case "full":
                this.#notice.value = {kind: "pending-full"};
                return;
            case "missing":
                this.#clearBuffer();
                return;
            case "failed":
                this.#notice.value = {kind: "send-failed"};
                return;
        }
    }

    /** 把一份草稿读进缓冲：版本、待存的改动、冲突标记都重新开始。 */
    async #load(id: string): Promise<void> {
        try {
            const draft = await this.#options.api.readDraft(id);
            if (draft === null) {
                this.#clearBuffer();
                return;
            }
            this.#version = draft.version;
            this.#pending = {};
            this.unsaved.value = false;
            this.conflict.value = false;
            this.#saveState.value = "idle";
            this.disconnected.value = false;
            this.buffer.value = {id: draft.id, origin: draft.origin, sessionId: draft.sessionId, category: draft.category, title: draft.title, body: draft.body, contact: draft.contact, includeEnvironment: draft.includeEnvironment, returnedReason: draft.returnedReason};
            this.step.value = "edit";
            this.result.value = null;
        } catch (error) {
            this.#fail("feedback.window-load-failed", "the draft could not be read", error);
        }
    }

    #clearBuffer(): void {
        this.buffer.value = null;
        this.#pending = {};
        this.unsaved.value = false;
        this.conflict.value = false;
        this.#saveState.value = "idle";
        if (this.step.value !== "result") this.step.value = "edit";
    }

    /** 串行保存队列（见文件头）。 */
    #drain(): Promise<void> {
        if (this.#inflight !== null) return this.#inflight;
        const run = (async (): Promise<void> => {
            // 先让出一次：同步走完（没有待存的改动）时 `finally` 会在下面的赋值之前清掉 `#inflight`，赋值再把它写回去，之后每次都等一个永不结算的假在途。
            await Promise.resolve();
            try {
                while (hasPatch(this.#pending) && !this.conflict.value && !this.#stopped) {
                    const buffer = this.buffer.value;
                    if (buffer === null) {
                        this.#pending = {};
                        return;
                    }
                    const patch = this.#pending;
                    this.#pending = {};
                    this.#saveState.value = "saving";
                    let saved: Awaited<ReturnType<MessagesApi["saveDraft"]>>;
                    try {
                        saved = await this.#options.api.saveDraft(buffer.id, this.#version, patch);
                    } catch (error) {
                        // 没到服务端或没有回应：改动放回去（比期间新输入的旧），状态行写“没有保存下来”。
                        this.#pending = {...patch, ...this.#pending};
                        this.#saveState.value = "failed";
                        this.#fail("feedback.window-save-failed", "the draft could not be saved", error);
                        return;
                    }
                    // 保存途中切到了别的草稿（或草稿没了）：这次的回复与现在的缓冲无关。
                    if (this.buffer.value?.id !== buffer.id) return;
                    switch (saved.outcome) {
                        case "saved":
                            this.#version = saved.version;
                            this.disconnected.value = false;
                            break;
                        case "stale":
                            this.conflict.value = true;
                            this.#pending = {};
                            this.#saveState.value = "idle";
                            return;
                        case "missing":
                            this.#clearBuffer();
                            return;
                        case "too-long":
                            this.#saveState.value = "too-long";
                            return;
                        case "failed":
                            this.#pending = {...patch, ...this.#pending};
                            this.#saveState.value = "failed";
                            return;
                    }
                }
                if (this.buffer.value !== null && this.#saveState.value === "saving") {
                    this.#saveState.value = "saved";
                    // 因为存完而退出（不是冲突、停止）：缓冲里的改动都落盘了。保存失败、超长之后的空转不算，那时字还没存下。
                    if (!hasPatch(this.#pending) && !this.conflict.value && !this.#stopped) this.unsaved.value = false;
                }
            } finally {
                this.#inflight = null;
            }
        })();
        this.#inflight = run;
        return run;
    }

    #onDraftChanged(summary: DraftSummary): void {
        const rest = this.#all.value.filter((draft) => draft.id !== summary.id);
        this.#all.value = [...rest, summary];
        const buffer = this.buffer.value;
        if (buffer?.id !== summary.id || this.#inflight !== null) return;
        // 自己的保存引起的回声（版本不高于最近一次回复）与归属变化（版本不变）不算；高了就是别处改过。
        if (summary.version > this.#version) this.conflict.value = true;
    }

    #onDraftRemoved(id: string): void {
        this.#all.value = this.#all.value.filter((draft) => draft.id !== id);
        this.draftsFull.value = false;
        if (this.buffer.value?.id === id) this.#clearBuffer();
    }

    /** 断线重连之后：重读摘要，再核对正在编辑的那份有没有被别处改过或删掉。 */
    async #resync(): Promise<void> {
        await this.#readIndex();
        const buffer = this.buffer.value;
        if (buffer === null || this.#inflight !== null) return;
        try {
            const draft = await this.#options.api.readDraft(buffer.id);
            if (draft === null) this.#clearBuffer();
            else if (draft.version > this.#version) this.conflict.value = true;
        } catch (error) {
            this.#fail("feedback.window-resync-failed", "the open draft could not be checked after reconnecting", error);
        }
    }

    async #readIndex(): Promise<void> {
        try {
            const index = await this.#options.api.index();
            this.#all.value = index.drafts;
            this.draftsFull.value = false;
            this.outbox.value = index.outbox;
            this.network.value = index.network;
            this.disconnected.value = false;
            this.indexState.value = "ready";
        } catch (error) {
            this.#fail("feedback.window-index-failed", "the feedback lists could not be read", error);
            if (this.indexState.value !== "ready") this.indexState.value = "failed";
        }
    }

    #fail(event: string, message: string, error: unknown): void {
        this.disconnected.value = true;
        this.#options.warn?.(event, message, {error: error instanceof Error ? error.message : String(error)});
    }
}
