/**
 * 别处嵌的审批模式控件（docs/specs/agent/conversation.md 输出 67）的数据与宿主：读一个会话的 `core.approvalMode`、跟着帧更新，选了经
 * `changeSettings` 写。“Bot”页的“审批模式”一行经服务 `approvalModeControlKey` 取这里包好的组件，不深导入本插件。
 *
 * 不复用对话宿主（`session-host.ts`）：那里要取路径、拼消息，这里只要快照里的三样（审批模式、只读的原因、日志写坏了没有）与之后的帧。
 * 打开的先后照对话宿主（输出 5）：先订阅并缓存帧，再取快照（见 `follow`）。
 *
 * 只读的原因不进日志：变成只读时服务端发一条诊断帧，Profile 换回来时有 `profileChanged`，两种都重取快照（已知限制：没有这两种帧的
 * 恢复，例如插件装回之后的重新装配成功，要等下次打开才看得到）。
 *
 * 用 `bun test` 跑真实的服务端，所以这里不导入 `.vue`；组件由调用方交进 `approvalModeControlHost`。
 */

import {computed, defineComponent, h, onBeforeUnmount, shallowRef, watch} from "vue";
import type {Component, PropType, ShallowRef} from "vue";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {TextResolver} from "nbook/shared/localized-text";

import type {ApprovalModeControlProps} from "../shared/contracts";
import type {agentSessionsContract, RemoteFrame, RemoteSessionSnapshot} from "../shared/remote";
import {agentText} from "../shared/text";
import {APPROVAL_OPTIONS, shownApproval, UNKNOWN_OUTCOME} from "./session-settings";

type SessionsRemote = Pick<RemoteClient<typeof agentSessionsContract>, "snapshot" | "changeSettings" | "events">;

export interface ApprovalModeDeps {
    readonly remote: SessionsRemote;
    readonly sessionId: string;
    readonly text: TextResolver;
    /** 每次写入的指令 id：每次选择都是新的一条指令，不重发上一次的。 */
    readonly newId: () => string;
    readonly report: ApprovalModeControlProps["report"];
    /** 不打断控件、只进诊断的失败（已经显示着值时重取快照失败）。 */
    readonly diagnose: (code: string, message: string) => void;
}

/** 控件看到的状态。 */
export interface ApprovalModeState {
    /** 第一次的快照还没到。 */
    readonly loading: boolean;
    /** 显示的值：回执之前（直到帧追上回执的 seq）是这次选的，否则是会话里的实际值；还没读到或打不开时为 null。 */
    readonly value: string | null;
    /** 有一次写入还没定。 */
    readonly writing: boolean;
    /** 停用的原因，按会话交来的码（只读的码、`log-broken`，或快照、订阅失败的码）；能选时为 null。 */
    readonly blocked: string | null;
}

export interface ApprovalModeModel {
    readonly state: Readonly<ShallowRef<ApprovalModeState>>;
    /** 选一档。停用、还在读取、与会话里的值相同或不是两档之一时不写；会话停在旧的档位上时，选显示着的那一档也写。 */
    choose(key: string): void;
    /** 取消订阅；之后到的写入结果仍照常报告失败（设置页离开之后晚到的失败也通知，settings-window.md 输出 14）。 */
    dispose(): void;
}

/** 控件的一项，文字已按当前语言翻好。 */
export interface ApprovalModeOptionView {
    readonly key: string;
    readonly label: string;
    readonly description: string;
    readonly icon: string;
}

/** 停用原因的文字：会话交来的码里常见的几种说人话，其余带上码。 */
const BLOCKED_KEYS = {
    "session-retired": "approvalControl.blocked.sessionRetired",
    "unknown-profile": "approvalControl.blocked.unknownProfile",
    "tools-missing": "approvalControl.blocked.toolsMissing",
    "dependency-missing": "approvalControl.blocked.dependencyMissing",
    "reassembly-failed": "approvalControl.blocked.reassemblyFailed",
    "log-broken": "approvalControl.blocked.logBroken",
    "log-corrupt": "approvalControl.blocked.logCorrupt",
    "session-not-found": "approvalControl.blocked.sessionNotFound",
    "session-busy": "approvalControl.blocked.sessionBusy",
    "needs-migration": "approvalControl.blocked.needsMigration",
    "unavailable": "approvalControl.blocked.unreachable",
    "timeout": "approvalControl.blocked.unreachable",
    "disconnected": "approvalControl.blocked.unreachable",
} as const;

/** 写入被拒的原因：`changeSettings` 的码里常见的几种说人话（会话本身的问题与停用原因同一句），其余带上码。 */
const REJECTED_KEYS = {
    "session-retired": "approvalControl.blocked.sessionRetired",
    "invalid-value": "approvalControl.rejected.unsupported",
    "unknown-key": "approvalControl.rejected.unsupported",
    "unknown-extension": "approvalControl.rejected.unsupported",
    "session-closed": "approvalControl.rejected.sessionClosed",
    "log-broken": "approvalControl.blocked.logBroken",
    "log-corrupt": "approvalControl.blocked.logCorrupt",
    "session-not-found": "approvalControl.blocked.sessionNotFound",
    "session-busy": "approvalControl.blocked.sessionBusy",
    "needs-migration": "approvalControl.blocked.needsMigration",
} as const;

/** 两档按当前语言翻好：控件的宿主与 Lab 夹具共用。 */
export function approvalOptionViews(text: TextResolver): readonly ApprovalModeOptionView[] {
    return APPROVAL_OPTIONS.map((option) => ({
        key: option.key,
        label: text.t(option.label),
        description: text.t(option.description),
        icon: option.icon,
    }));
}

/** 停用原因的文字。 */
export function blockedText(code: string, text: TextResolver): string {
    return text.t(code in BLOCKED_KEYS ? agentText(BLOCKED_KEYS[code as keyof typeof BLOCKED_KEYS]) : agentText("approvalControl.blocked.other", {code}));
}

/** 写入失败交给设置窗口的原因。结果未知时只说没有回复：可能已经改了由窗口通知的标题说。 */
function writeFailureText(code: string, uncertain: boolean, text: TextResolver): string {
    if (uncertain) return text.t(agentText("approvalControl.unknown"));
    return text.t(code in REJECTED_KEYS ? agentText(REJECTED_KEYS[code as keyof typeof REJECTED_KEYS]) : agentText("approvalControl.rejected.other", {code}));
}

/** 这条日志事件改了核心设置里的审批模式时交回新值。 */
function approvalModeOf(event: unknown): string | null {
    const {type, data} = event as {readonly type?: unknown; readonly data?: {readonly extension?: unknown; readonly patch?: {readonly approvalMode?: unknown}}};
    if (type !== "settingsChanged" || data?.extension !== "core") return null;
    return typeof data.patch?.approvalMode === "string" ? data.patch.approvalMode : null;
}

export function createApprovalModeModel(deps: ApprovalModeDeps): ApprovalModeModel {
    const state = shallowRef<ApprovalModeState>({loading: true, value: null, writing: false, blocked: null});
    /** 会话里的实际值与它来自哪条日志（快照的 `head` 或 `settingsChanged` 的 seq）：晚到的旧快照不盖新值。 */
    let actual: string | null = null;
    let actualSeq = -1;
    let readOnly: string | null = null;
    let broken = false;
    /** 打不开：第一次读到值之前快照取不到，或者订阅结束了、再订也订不上。 */
    let failed: string | null = null;
    let loaded = false;
    /** 订阅已经扫到的日志 seq。 */
    let seen = 0;
    /** 还没定的那次写入；`seq` 是回执的 seq，帧追上它之前仍显示这次选的。只记最后一次：更早的回执不改显示。 */
    let pending: {readonly token: number; readonly key: string; readonly seq: number | null} | null = null;
    let tokens = 0;
    /** 只认最后一次取快照：接连来的诊断帧各重取一次，晚到的旧结果丢掉。打开时那一次也算在里面。 */
    let refreshes = 0;
    /** 第几次订阅：订阅结束后会再订一次，旧订阅晚到的回调按这个丢掉。 */
    let follows = 0;
    /** 订阅结束后已经再订过一次、新订阅还没收到帧：再结束就停用，不接着重订（会话真的打不开时不会一直重来）。 */
    let resubscribed = false;
    let disposed = false;
    let release: (() => void) | null = null;

    const publish = (): void => {
        const blocked = failed ?? readOnly ?? (broken ? "log-broken" : null);
        const mode = blocked === null ? (pending?.key ?? actual) : actual;
        state.value = {loading: !loaded && failed === null, value: mode === null ? null : shownApproval(mode), writing: blocked === null && pending !== null, blocked};
    };
    /**
     * 订阅扫过回执的 seq：这次写入定了。回执说明会话在那个 seq 上换成了这一档，所以它也是实际值（除非之后又有改动）：自己那条事件被
     * 出站过滤滤掉、只来了 `progress` 时，不靠事件也知道新值。
     */
    const settle = (): void => {
        if (pending === null || pending.seq === null || seen < pending.seq) return;
        if (pending.seq >= actualSeq) {
            actual = pending.key;
            actualSeq = pending.seq;
        }
        pending = null;
    };
    const apply = (snapshot: Awaited<ReturnType<SessionsRemote["snapshot"]>>): void => {
        if (!snapshot.ok) {
            // 已经显示着值：重取失败（多是传输抖动）不把控件换成打不开，留着上一份，下一次重取（诊断帧、重连等）接上。
            if (loaded) deps.diagnose("approval-control-refresh-failed", `snapshot of session ${deps.sessionId}: ${snapshot.code}`);
            else failed = snapshot.code;
            return;
        }
        const value: RemoteSessionSnapshot = snapshot.value;
        failed = null;
        loaded = true;
        readOnly = value.readOnly?.code ?? null;
        broken = value.status.state === "broken";
        if (value.head >= actualSeq) {
            actual = value.settings.approvalMode;
            actualSeq = value.head;
        }
        seen = Math.max(seen, value.head);
        settle();
    };
    const refresh = async (): Promise<void> => {
        const mine = (refreshes += 1);
        const snapshot = await deps.remote.snapshot({sessionId: deps.sessionId});
        if (disposed || mine !== refreshes) return;
        apply(snapshot);
        publish();
    };
    const take = (frame: RemoteFrame): void => {
        switch (frame.type) {
            case "log": {
                const item = frame.item;
                const seq = item.kind === "event" ? item.event.seq : item.seq;
                if (seq <= seen) return;
                seen = seq;
                if (item.kind === "event") {
                    const mode = approvalModeOf(item.event);
                    if (mode !== null) {
                        actual = mode;
                        actualSeq = seq;
                    }
                    if (item.event.type === "profileChanged") void refresh();
                } else if (item.type === "settingsChanged" || item.type === "profileChanged") void refresh();
                settle();
                return;
            }
            case "progress":
                seen = Math.max(seen, frame.through);
                settle();
                return;
            case "status":
                broken = frame.status.state === "broken";
                return;
            case "diagnostic":
            case "reset":
                void refresh();
                return;
            default:
                return;
        }
    };

    /**
     * 订阅并取快照（输出 5 的先后）：先订阅、缓存帧，再取快照。快照回来后，缓存里的日志帧按 seq 与快照的 `head` 去重后补上；
     * 状态、诊断与 reset 帧可能晚于服务端读快照的那一刻（例如读完之后 Profile 没了），有过就再取一次。订阅结束后由 `onEnd` 再走一遍。
     */
    const follow = async (): Promise<void> => {
        const mine = (follows += 1);
        const early: RemoteFrame[] = [];
        let live = false;
        const subscription = await deps.remote.events.frames.subscribe({sessionId: deps.sessionId}, (frame) => {
            if (disposed || mine !== follows) return;
            if (!live) {
                early.push(frame);
                return;
            }
            resubscribed = false;
            take(frame);
            publish();
        }, {
            onResync: () => {
                if (!disposed && mine === follows) void refresh();
            },
            onEnd: (reason) => {
                // 服务端换了进程走应用的重新加载页，这里不另说明。已经停在会话交来的原因上时留着它（它比订阅的原因具体）。
                if (disposed || mine !== follows || reason === "server-restarted" || failed !== null) return;
                release = null;
                if (resubscribed) {
                    failed = String(reason);
                    publish();
                    return;
                }
                resubscribed = true;
                void follow();
            },
        });
        if (disposed || mine !== follows) {
            if (subscription.ok) subscription.value.release();
            return;
        }
        if (!subscription.ok) {
            // 订阅的失败码是通道的（会话打不开时是 provider-error）：取一次快照，会话自己交来的码更具体。
            const snapshot = await deps.remote.snapshot({sessionId: deps.sessionId});
            if (disposed || mine !== follows) return;
            failed = snapshot.ok ? subscription.code : snapshot.code;
            publish();
            return;
        }
        release = () => subscription.value.release();
        const ticket = (refreshes += 1);
        const snapshot = await deps.remote.snapshot({sessionId: deps.sessionId});
        if (disposed || mine !== follows) return;
        if (ticket === refreshes) apply(snapshot);
        let stale = false;
        for (const frame of early.splice(0)) {
            if (frame.type === "log" || frame.type === "progress") take(frame);
            else if (frame.type === "status" || frame.type === "diagnostic" || frame.type === "reset") stale = true;
        }
        live = true;
        publish();
        if (stale) void refresh();
    };
    void follow();

    return {
        state,
        choose(key) {
            const now = state.value;
            if (now.loading || now.blocked !== null || key === (pending?.key ?? actual) || !APPROVAL_OPTIONS.some((option) => option.key === key)) return;
            const token = (tokens += 1);
            pending = {token, key, seq: null};
            publish();
            void deps.remote.changeSettings({sessionId: deps.sessionId, commandId: deps.newId(), patch: {core: {approvalMode: key}}}).then((result) => {
                if (result.ok) {
                    if (pending?.token === token) {
                        pending = {token, key, seq: result.value.seq};
                        settle();
                    }
                } else {
                    // 回到会话里的实际值；结果未知时它也可能已经改了，帧会带来真正的值。
                    if (pending?.token === token) pending = null;
                    const uncertain = UNKNOWN_OUTCOME.has(result.code);
                    deps.report(deps.text.t(agentText("approvalControl.label")), {
                        reason: writeFailureText(result.code, uncertain, deps.text),
                        ...(uncertain ? {uncertain: true} : {}),
                    });
                }
                if (!disposed) publish();
            });
        },
        dispose() {
            disposed = true;
            release?.();
            release = null;
        },
    };
}

export interface ApprovalModeHostDeps {
    readonly remote: SessionsRemote;
    readonly text: TextResolver;
    readonly newId: () => string;
    readonly diagnose: (code: string, message: string) => void;
}

/**
 * 把展示组件包成服务交出去的组件：收 `ApprovalModeControlProps`，自己持有模型；换 `sessionId` 时换一个模型，卸载时取消订阅。
 * 展示组件收 `options`、`value`、`loading`、`writing`、`reason`，发出 `select(key)`。
 */
export function approvalModeControlHost(component: Component, deps: ApprovalModeHostDeps): Component {
    return defineComponent({
        name: "ApprovalModeControlHost",
        inheritAttrs: false,
        props: {
            sessionId: {type: String, required: true},
            report: {type: Function as PropType<ApprovalModeControlProps["report"]>, required: true},
        },
        setup(props, {attrs}) {
            const open = (sessionId: string): ApprovalModeModel => createApprovalModeModel({...deps, sessionId, report: (subject, failure) => props.report(subject, failure)});
            const model = shallowRef(open(props.sessionId));
            watch(() => props.sessionId, (sessionId) => {
                model.value.dispose();
                model.value = open(sessionId);
            });
            onBeforeUnmount(() => model.value.dispose());
            const options = computed(() => approvalOptionViews(deps.text));
            return () => {
                const current = model.value.state.value;
                return h(component, {
                    ...attrs,
                    options: options.value,
                    value: current.value,
                    loading: current.loading,
                    writing: current.writing,
                    reason: current.blocked === null ? null : blockedText(current.blocked, deps.text),
                    onSelect: (key: string) => model.value.choose(key),
                });
            };
        },
    });
}
