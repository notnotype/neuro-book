/**
 * 窗口里的“Agent 遇到的问题”与设置页的发送设置行共用的数据（docs/specs/feedback/issue-reports.md 输出 7、8、9、10）：一份 `IssuesStore`
 * 接 `issuesContract`，保存报告列表与发送设置的取值、前提不成立的原因。反馈窗口与设置窗口各建自己的一份；报告与设置都在服务端，
 * 两份看到的是同一份数据，回答一处另一处随之更新（服务端监听设置的变化，来源不分）。组件不碰远程，只读这里的 ref、调这里的动作。
 *
 * 最难懂的是读与事件的先后，同 `session.ts`、`draft-index.ts`：先订阅再读，订阅期间到达的事件直接并进内存；读的过程中到达的事件让这次读
 * 之后再读一遍（`dirty`），免得旧的读结果盖掉较新的事件；断线重连之后事件不补发，`resync` 重读（nb-runtime 的约定）。
 * `changed` 事件只带报告列表，发送设置或前提变了时服务端也推它（`shared/issues.ts`），所以每次收到都重读一次 `status()`。
 *
 * 动作不做乐观更新：删除、清空、回答都等服务端回应，再整份重读。窗口看到的永远是服务端的状态，写失败时列表原样不动。
 *
 * 这个文件在后端的类型检查范围里（入口导入它），不碰 DOM。
 */

import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {computed, ref, shallowRef} from "vue";
import type {ComputedRef, Ref, ShallowRef} from "vue";

import type {issuesContract, IssueBlocked, IssueList, IssueSettingStatus, IssueView} from "../shared/issues";

/** 前提不成立的原因对应的文案键（询问页、设置页的发送设置行共用）。 */
export const ISSUE_REASON_KEY = {
    "dev": "issues.reasons.dev",
    "env": "issues.reasons.env",
    "basic-off": "issues.reasons.basicOff",
    "no-notice": "issues.reasons.noNotice",
} as const satisfies Record<IssueBlocked, string>;

/** 窗口调服务端的窄接口：远程调用失败（断开、超时、入口停止）一律 reject。 */
export interface IssuesApi {
    list(): Promise<IssueList>;
    status(): Promise<IssueSettingStatus>;
    remove(reportId: string): Promise<boolean>;
    /** 交回删掉了几份。 */
    clear(): Promise<number>;
    /** 交回有没有写下。 */
    answer(value: "auto" | "never"): Promise<boolean>;
    /** 订阅 `changed`；`resync` 在断线重连后调用。交回取消订阅。 */
    subscribe(listener: IssuesListener): Promise<() => void>;
}

export interface IssuesListener {
    changed(list: IssueList): void;
    resync(): void;
}

/** 真实的远程合同接成窄接口。 */
export function remoteIssuesApi(remote: RemoteUse<typeof issuesContract>): IssuesApi {
    const unwrap = <T>(result: {readonly ok: true; readonly value: T} | {readonly ok: false; readonly code: string}): T => {
        if (!result.ok) throw new Error(`feedback issues call failed: ${result.code}`);
        return result.value;
    };
    return {
        list: async () => unwrap(await remote.list({})),
        status: async () => unwrap(await remote.status({})),
        remove: async (reportId) => unwrap(await remote.remove({id: reportId})).removed,
        clear: async () => unwrap(await remote.clear({})).removed,
        answer: async (value) => unwrap(await remote.answerIssueSetting({value})).written,
        subscribe: async (listener) => {
            const changed = unwrap(await remote.events.changed.subscribe({}, (list) => listener.changed(list), {onResync: () => listener.resync()}));
            return () => changed.release();
        },
    };
}

type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export interface IssuesStoreOptions {
    readonly api: IssuesApi;
    /** 出错的诊断；缺省不记。 */
    readonly warn?: Warn;
}

/** 页上的动作没做成：窗口页脚的状态行、设置页的写入失败通知按它写一句话。 */
export type IssueActionFailure = "remove" | "clear" | "answer";

export class IssuesStore {
    /** 全部报告，从新到旧（服务端给的顺序）。 */
    readonly reports: ShallowRef<readonly IssueView[]> = shallowRef([]);
    /** 发送设置的取值与前提不成立的原因；第一次读到之前为 null。 */
    readonly status: ShallowRef<IssueSettingStatus | null> = shallowRef(null);
    /** 第一份列表读到了：没读到之前页面不写“还没有问题报告”。 */
    readonly loaded: Ref<boolean> = ref(false);
    /** 第一次读不到、或订阅断了之后重读也不成：显示的是旧的数据（或没有）。 */
    readonly disconnected: Ref<boolean> = ref(false);
    /** 最近一次没做成的动作（远程调用失败）；下一次动作开始时清掉。服务端回“没删到、没写下”不算失败。 */
    readonly failure: Ref<IssueActionFailure | null> = ref(null);
    /** 有待发的报告（询问页要列出的）。 */
    readonly pending: ComputedRef<readonly IssueView[]> = computed(() => this.reports.value.filter((report) => report.status === "pending"));

    readonly #api: IssuesApi;
    readonly #warn: Warn | undefined;
    #unsubscribe: (() => void) | null = null;
    #stopped = true;
    #reading = false;
    #dirty = false;
    /** 状态读的先后：后发出的读盖掉先前的，晚到的旧回复丢弃。 */
    #statusReads = 0;

    constructor(options: IssuesStoreOptions) {
        this.#api = options.api;
        this.#warn = options.warn;
    }

    /** 先订阅、再读。订阅不上时仍读一次：有第一份数据，只是之后不会实时更新。 */
    async start(): Promise<void> {
        if (!this.#stopped) return;
        this.#stopped = false;
        await this.#subscribe();
        if (!this.#stopped) await this.refresh();
    }

    /** 第一份列表没读到时的“重试”：没订阅上的补订阅，再读一次。 */
    async retry(): Promise<void> {
        if (this.#stopped) return;
        if (!this.loaded.value) this.disconnected.value = false;
        if (this.#unsubscribe === null) await this.#subscribe();
        await this.refresh();
    }

    async #subscribe(): Promise<void> {
        try {
            const unsubscribe = await this.#api.subscribe({
                changed: (list) => this.#onChanged(list),
                resync: () => void this.refresh(),
            });
            // 等订阅的过程中停了：订阅已经没有人要。
            if (this.#stopped) unsubscribe();
            else this.#unsubscribe = unsubscribe;
        } catch (error) {
            this.disconnected.value = true;
            this.#note("feedback.issues-unsubscribed", "the issue reports will not follow changes", error);
        }
    }

    stop(): void {
        this.#stopped = true;
        this.#unsubscribe?.();
        this.#unsubscribe = null;
    }

    /** 重读列表与发送设置；读的过程中又有变化时读到不再有为止。读不到时留着原样。 */
    async refresh(): Promise<void> {
        if (this.#reading) {
            this.#dirty = true;
            return;
        }
        this.#reading = true;
        try {
            do {
                this.#dirty = false;
                this.#statusReads += 1;
                const mine = this.#statusReads;
                const [list, status] = await Promise.all([this.#api.list(), this.#api.status()]);
                if (this.#stopped) return;
                this.reports.value = list.reports;
                // 读的过程中事件触发了更新的状态读：它的回复在先，这一份旧的不盖它。
                if (mine === this.#statusReads) this.status.value = status;
                this.loaded.value = true;
                this.disconnected.value = false;
            } while (this.#dirty);
        } catch (error) {
            this.disconnected.value = true;
            this.#note("feedback.issues-unreadable", "the issue reports could not be read", error);
        } finally {
            this.#reading = false;
        }
    }

    /** 离开“Agent 遇到的问题”页时清掉上一次的失败，回来不看到旧的提示。 */
    clearFailure(): void {
        this.failure.value = null;
    }

    /** 删一份。交回有没有这一份；失败（断开）时交回 false，列表不动。 */
    async remove(reportId: string): Promise<boolean> {
        this.failure.value = null;
        try {
            const removed = await this.#api.remove(reportId);
            await this.refresh();
            return removed;
        } catch (error) {
            this.#note("feedback.issue-remove-failed", "an issue report could not be removed", error);
            this.failure.value = "remove";
            return false;
        }
    }

    /** 全部清空；交回删掉了几份，失败时 0。 */
    async clear(): Promise<number> {
        this.failure.value = null;
        try {
            const removed = await this.#api.clear();
            await this.refresh();
            return removed;
        } catch (error) {
            this.#note("feedback.issues-clear-failed", "the issue reports could not be cleared", error);
            this.failure.value = "clear";
            return 0;
        }
    }

    /** 回答发送设置（询问页的两个按钮、设置页的两个选项都经它）；交回有没有写下。 */
    async answer(value: "auto" | "never"): Promise<boolean> {
        this.failure.value = null;
        try {
            const written = await this.#api.answer(value);
            await this.refresh();
            return written;
        } catch (error) {
            this.#note("feedback.issue-answer-failed", "the issue report setting could not be written", error);
            this.failure.value = "answer";
            return false;
        }
    }

    #onChanged(list: IssueList): void {
        if (this.#stopped) return;
        // 读的过程中到达的事件让这次读之后再读一遍，免得旧的读结果盖掉它。
        if (this.#reading) this.#dirty = true;
        this.reports.value = list.reports;
        void this.#readStatus();
    }

    /** 只读发送设置：事件带的列表已经是新的，不再整份重读。 */
    async #readStatus(): Promise<void> {
        this.#statusReads += 1;
        const mine = this.#statusReads;
        try {
            const status = await this.#api.status();
            if (this.#stopped || mine !== this.#statusReads) return;
            this.status.value = status;
        } catch (error) {
            this.#note("feedback.issue-status-unreadable", "the issue report setting could not be read", error);
        }
    }

    #note(event: string, message: string, error: unknown): void {
        this.#warn?.(event, message, {failure: error instanceof Error ? error.message : String(error)});
    }
}
