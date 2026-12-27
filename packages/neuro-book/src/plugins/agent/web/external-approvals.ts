/**
 * 外部 Agent 的审批卡的数据与应答（docs/specs/agent/external.md 输出 18、20）：订阅之后取清单，`changed` 时重取；每个事项取一次
 * 改前改后的预览；把用户点的换成远程调用。画在页面上的是 `components/ExternalApprovals.vue`。
 *
 * 用 `bun test` 能导入，所以不碰 `.vue` 与 DOM。
 */

import {computed, defineComponent, h, markRaw, shallowRef, watch} from "vue";
import type {Component, ComputedRef} from "vue";

import type {ApprovalPreviewView, PendingApprovalView} from "@notnotype/nb-agent-ui";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import type {TextRef} from "@notnotype/nb-ui/text";

import type {WorkbenchOverlayImplementation} from "nbook/plugins/workbench/web/contracts";
import type {SettingWriteResult} from "nbook/shared/settings";

import type {ExternalApprovalItem, externalApprovalsContract} from "../shared/external-approvals";
import type {Rule} from "../shared/permissions";
import type {agentSessionsContract} from "../shared/remote";
import {agentText} from "../shared/text";
import {approvalPreviewView, approvalView} from "./approval-view";
import type {ApprovalViewDeps} from "./approval-view";
import {rulesToRemember} from "./permission-rules";

export interface ExternalApprovalsDeps {
    readonly remote: RemoteClient<typeof externalApprovalsContract>;
    /** 放不进一条消息的预览从对话那边的合同分段读。 */
    readonly sessions: Pick<RemoteClient<typeof agentSessionsContract>, "previewChunk">;
    readonly card: NonNullable<ApprovalViewDeps["card"]>;
    readonly translate: (ref: TextRef) => string;
    /** 可选的客户端规则写入器（测试注入用）；省略时交由服务端在批准生效的同一事务内原子持久化规则。 */
    readonly rememberRules?: (rules: readonly Rule[]) => Promise<SettingWriteResult>;
    /** 用户点了却没成的：告诉用户。 */
    readonly notify: (message: TextRef) => void;
    readonly report: (message: string) => void;
    /** 这个窗口正画着哪一场外部对话：它的事项画在对话里，不进页面底部的卡。 */
    readonly shownChat: () => string | null;
}

/** 向导交来的决定。`allow-always` 先写用户规则，再按“本次运行期间都批准”应答。 */
export interface ExternalAnswer {
    readonly decision: "allow" | "allow-session" | "allow-always" | "deny";
    readonly note?: string;
}

export interface ExternalApprovals {
    /** 页面底部的卡要画的：不含正画着的那场外部对话的。 */
    readonly items: ComputedRef<readonly PendingApprovalView[]>;
    /** 这场外部对话在等的，放在对话的输入框位置（external-sessions.md 输出 13）。 */
    forChat(chat: string): readonly PendingApprovalView[];
    answer(id: string, answer: ExternalAnswer): Promise<void>;
    start(signal: AbortSignal): Promise<void>;
}

/** 页面浮层：第一次有事项时才加载组件（对话视图的 Vue 层不小），打开窗口不多花时间。 */
export function externalApprovalsOverlay(approvals: ExternalApprovals, report: (message: string) => void): WorkbenchOverlayImplementation {
    return {
        load: async () => defineComponent({
            name: "ExternalApprovalsOverlay",
            setup() {
                const view = shallowRef<Component | null>(null);
                let loading = false;
                watch(() => approvals.items.value.length > 0, (any) => {
                    if (!any || loading) return;
                    loading = true;
                    import("./components/ExternalApprovals.vue").then((module) => {
                        view.value = markRaw(module.default);
                    }, (error: unknown) => {
                        // 下一个事项来时再试一次。
                        loading = false;
                        report(`card: ${String(error)}`);
                    });
                }, {immediate: true});
                return () => (view.value === null ? null : h(view.value, {
                    items: approvals.items.value,
                    onAnswer: (id: string, answer: ExternalAnswer) => void approvals.answer(id, answer),
                }));
            },
        }),
    };
}

export function createExternalApprovals(deps: ExternalApprovalsDeps): ExternalApprovals {
    const raw = shallowRef<readonly ExternalApprovalItem[]>([]);
    const previews = shallowRef<ReadonlyMap<string, ApprovalPreviewView>>(new Map());
    /** 点过、服务端还没回话的：先不显示，用户不会对同一张卡再点一次；没成的放回来。 */
    const answering = shallowRef<ReadonlySet<string>>(new Set());

    const loadPreview = async (id: string): Promise<void> => {
        const result = await deps.remote.preview({id});
        const view: ApprovalPreviewView = result.ok ? await approvalPreviewView(result.value, (token, index) => deps.sessions.previewChunk({token, index})) : {state: "failed"};
        if (raw.value.some((item) => item.id === id)) previews.value = new Map(previews.value).set(id, view);
    };

    // 只有最后发出的那次读取算数：`changed` 连着来时先发的可能后到。
    let turn = 0;
    const refresh = async (): Promise<void> => {
        turn += 1;
        const mine = turn;
        const result = await deps.remote.list({});
        if (mine !== turn) return;
        if (!result.ok) {
            deps.report(`list: ${result.code}`);
            return;
        }
        const {items} = result.value;
        const before = new Set(raw.value.map((item) => item.id));
        const now = new Set(items.map((item) => item.id));
        raw.value = items;
        previews.value = new Map([...previews.value].filter(([id]) => now.has(id)));
        for (const item of items) if (!before.has(item.id)) void loadPreview(item.id);
    };

    const viewDeps: ApprovalViewDeps = {
        card: deps.card,
        translate: deps.translate,
        // 外部会话没有 Agent 模式，“为什么问”里不会出现模式名。
        modeName: (mode) => mode,
    };
    const waiting = computed(() => raw.value.filter((item) => !answering.value.has(item.id)));
    const items = computed(() => waiting.value.filter((item) => item.chat === undefined || item.chat.id !== deps.shownChat()).map((item) => approvalView({id: item.id, callId: item.id, request: item, preview: previews.value.get(item.id)}, {
        source: {
            // 同一个客户端在同一本作品上就是同一个来源；向导不用它打开什么。
            sessionId: `${item.client}\n${item.project?.id ?? ""}`,
            name: item.client === "" ? deps.translate(agentText("externalApprovals.unnamed")) : item.client,
            icon: "i-lucide-plug",
            kind: "external",
            ...(item.project === null ? {} : {place: item.project.title ?? item.project.name}),
        },
    }, viewDeps)));

    const mark = (id: string, on: boolean): void => {
        const next = new Set(answering.value);
        if (on) next.add(id);
        else next.delete(id);
        answering.value = next;
    };

    interface QueuedAnswer {
        readonly item: ExternalApprovalItem;
        readonly answer: ExternalAnswer;
        readonly done: () => void;
        readonly fail: (error: unknown) => void;
    }
    let queued: QueuedAnswer[] = [];
    let flushing = false;

    const resolveSingle = async ({item, answer: {decision, note}}: Pick<QueuedAnswer, "item" | "answer">): Promise<void> => {
        const useClientRules = deps.rememberRules !== undefined && decision === "allow-always";
        const remoteDecision = useClientRules ? "allow-session" : decision;
        const result = await deps.remote.resolve({id: item.id, decision: remoteDecision, ...(note === undefined ? {} : {note})});
        if (!result.ok) {
            // 别的窗口先答了（例如已拒绝），或者调用方已经不等了：绝不补写永久规则。
            if (result.code !== "unknown-interaction") deps.notify(agentText("conversation.reject.other", {code: result.code}));
            return;
        }
        raw.value = raw.value.filter((candidate) => candidate.id !== item.id);
        if (useClientRules) {
            const rules = rulesToRemember(item);
            const saved = rules.length === 0 ? null : await deps.rememberRules!(rules);
            if (saved?.ok === false) deps.notify(agentText("conversation.reject.ruleNotSaved", {code: saved.code}));
        } else if (result.value?.ruleSaved === false) {
            deps.notify(agentText("conversation.reject.ruleNotSaved", {code: result.value.ruleError ?? "write-failed"}));
        }
    };

    const flushQueued = async (): Promise<void> => {
        if (flushing || queued.length === 0) return;
        flushing = true;
        try {
            while (queued.length > 0) {
                const batch = queued;
                queued = [];
                // 同一拍提交的一批里，显式拒绝永远排在放行与会话级规则之前，防止“本会话都批准”在服务端顺带放走同批拒绝项。
                const ordered = [
                    ...batch.filter((entry) => entry.answer.decision === "deny"),
                    ...batch.filter((entry) => entry.answer.decision !== "deny"),
                ];
                try {
                    if (ordered.length > 1 && deps.rememberRules === undefined && typeof deps.remote.resolveBatch === "function") {
                        const result = await deps.remote.resolveBatch({
                            items: ordered.map(({item, answer: {decision, note}}) => ({
                                id: item.id,
                                decision,
                                ...(note === undefined ? {} : {note}),
                            })),
                        });
                        if (!result.ok) {
                            deps.notify(agentText("conversation.reject.other", {code: result.code}));
                        } else {
                            const settledIds = new Set(ordered.map(({item}) => item.id));
                            raw.value = raw.value.filter((candidate) => !settledIds.has(candidate.id));
                            if (result.value.ruleSaved === false) {
                                deps.notify(agentText("conversation.reject.ruleNotSaved", {code: result.value.ruleError ?? "write-failed"}));
                            }
                        }
                    } else {
                        for (const entry of ordered) await resolveSingle(entry);
                    }
                    for (const entry of batch) mark(entry.item.id, false);
                    await refresh();
                    for (const entry of batch) entry.done();
                } catch (error) {
                    for (const entry of batch) mark(entry.item.id, false);
                    for (const entry of batch) entry.fail(error);
                }
            }
        } finally {
            flushing = false;
        }
    };

    return {
        items,
        // 不带 `source`：它就是眼前这场对话的，向导按对话自己的事项画（“本会话都批准”）。
        forChat: (chat) => waiting.value.filter((item) => item.chat?.id === chat).map((item) => approvalView({id: item.id, callId: item.chat?.item ?? item.id, request: item, preview: previews.value.get(item.id)}, {}, viewDeps)),
        answer(id, answer) {
            const item = raw.value.find((candidate) => candidate.id === id);
            if (item === undefined || answering.value.has(id)) return Promise.resolve();
            mark(id, true);
            return new Promise<void>((resolve, reject) => {
                queued.push({item, answer, done: resolve, fail: reject});
                queueMicrotask(() => void flushQueued());
            });
        },
        async start(signal) {
            const subscription = await deps.remote.events.changed.subscribe({}, () => void refresh(), {
                onResync: () => void refresh(),
                onEnd: (reason) => {
                    if (!signal.aborted && reason !== "server-restarted") deps.report(`stream-ended: ${String(reason)}`);
                },
            });
            if (!subscription.ok) {
                deps.report(`subscribe: ${subscription.code}`);
                return;
            }
            signal.addEventListener("abort", () => subscription.value.release(), {once: true});
            await refresh();
        },
    };
}
