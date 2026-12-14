/**
 * 收口那一批（docs/specs/harness/runtime.md 输出 104）：一次运行回到空闲只在这里组批。缓冲区里还就绪的话与收口写在同一个
 * 写入批里转成留着；停止的范围、推迟到收口的放行与下一次运行也在这一批。
 *
 * 只在单写者队列的一项里调用：组批读到的缓冲区与写下之间不会插进别的指令，在这一项之前受理的话由这次运行处理，之后的按空闲。
 */

import type {BufferedInput, EventData, HeldCause, Issuer, JsonValue, KernelEvents, LogEvent, ReleaseMode, RunEndReason, UserInput} from "../api/index.js";
import type {EventDraft, SessionCore} from "../dispatch/core.js";
import {reduceSessionKernel, type SessionKernelState} from "../state/kernel-state.js";
import {byField} from "./input.js";
import {canRemove, releasable} from "./permissions.js";
import {ctrl} from "./writes.js";
import {firstWake, gateDraft, gateOpen, wakeRunDrafts} from "./wake.js";

/** 一次不保留缓冲区的停止：它受理那一刻缓冲区里的条目，能由它的发出者取消的在收口批里清掉。 */
export interface StopClear {
    readonly by: Issuer;
    readonly scope: readonly string[];
}

/**
 * 一次运行的停止受理（输出 30）：同步记下，收口批按它处理。
 *
 * `by` 与 `scope` 是第一次受理的：`runEnded.stoppedBy`、留着的话的 `heldBy` 与留成暂停的范围都按它。清空则按各次受理累加：
 * 每个不带 `keepQueue` 的 `abort`（第一次或后到的）在 `clears` 里记一项，各用自己的发出者与受理那一刻的范围，因为两个发出者
 * 能取消的话不同（`canRemove`），并成一项会让宿主的停止替用户清空、或让用户的停止替宿主留着。带 `keepQueue` 的不记，所以清空永远
 * 优先，后到的保留撤销不了已有的清空。
 */
export interface StopRecord {
    readonly runId: string;
    readonly by: Issuer;
    /** 第一次受理那一刻缓冲区里的条目（就绪与留着）。 */
    readonly scope: readonly string[];
    readonly clears: StopClear[];
    /** 收口前受理的每个 `abort`：都在收口批里写自己的受理记录，交回同样的 `{aborted: true}`。 */
    readonly commands: {readonly commandId: string; readonly argsHash: string}[];
}

/** 运行不再取输入时受理的、要开运行的指令（输出 104）：收口时按受理先后放行并开下一次运行。 */
export interface Deferred {
    readonly issuer: Issuer;
    readonly mode: ReleaseMode;
    /** 这条指令送进来的话（`resume` 没有）。 */
    readonly inputIds: readonly string[];
    /** `release` 按条放行：只放行这几条。 */
    readonly only?: readonly string[];
}

export interface SettleInput {
    readonly runId: string;
    readonly reason: RunEndReason;
    /** `runEnded` 的其余字段（结果、错误）。 */
    readonly data: Omit<EventData<KernelEvents["runEnded"]>, "runId" | "reason" | "stoppedBy">;
    /** 收口前要写的：没结果的模型请求、`turnEnded`、工具结果等。 */
    readonly before: readonly EventDraft[];
    readonly stop: StopRecord | null;
    /** 不带原因关闭会话时的码（`session-closed`），写进留着的原因。 */
    readonly closingCode: string | null;
    readonly deferred: readonly Deferred[];
    /** 为什么开不起运行（待做的重新装配、正在关闭、开不起运行），推迟的指令与唤起共用；能开、或没有要开的时为 null。 */
    readonly skip: string | null;
    /** 收口的运行：只压缩的运行不改门（runtime.md 输出 117）。 */
    readonly kind: "chat" | "compact";
    /** 收件箱里还没写出的外部事实（`SessionCore.takeInbox`），排在 `runEnded` 之后（runtime.md 输出 139）。 */
    readonly external: readonly (readonly EventDraft[])[];
    /** 会话正在关闭或进程正在收尾：这时的收口都关门，`finished` 也算（输出 117）。 */
    readonly closing: boolean;
}

/** 运行的循环交给收口的那部分；其余由运行控制补上。 */
export type SettleRequest = Omit<SettleInput, "runId" | "stop" | "deferred" | "skip" | "closingCode" | "kind" | "closing" | "external">;

export interface SettleBatch {
    readonly drafts: EventDraft[];
    /** 收口批里开了下一次运行：写下之后接着跑它。 */
    readonly next: string | null;
}

/** 把草稿里的 session 事件叠到当前状态上，算出写下之后的缓冲区（放行、开运行要看留着之后的样子）。 */
export function projectSession(state: SessionKernelState, drafts: readonly EventDraft[], fromSeq: number): SessionKernelState {
    let projected = state;
    let seq = fromSeq;
    for (const draft of drafts) {
        if (draft.scope !== "session") continue;
        seq += 1;
        projected = reduceSessionKernel(projected, {id: "", seq, at: 0, parent: null, scope: "session", kind: draft.kind, type: draft.type, version: 1, source: "kernel", data: draft.data} as unknown as LogEvent);
    }
    return projected;
}

/** 缓冲区里就绪的话（运行只取它们，输出 103）。 */
export const readyEntries = (buffer: readonly BufferedInput[]): BufferedInput[] => buffer.filter((item) => item.state === "ready");

/**
 * 取走一条开新的一轮：`inputConsumed`（带取走它的运行）、`turnStarted`、`input` 同批；`input` 带条目的发出者与受理它的指令。
 */
export function takeInputDrafts(entry: {readonly id: string; readonly input: UserInput; readonly by?: Issuer; readonly commandId?: string}, turnId: string, runId: string): EventDraft[] {
    const {text, payload, attachments} = entry.input;
    return [
        {type: "inputConsumed", kind: "ctrl", scope: "session", data: {id: entry.id, runId}},
        ctrl("turnStarted", {turnId, inputId: entry.id}),
        {type: "input", kind: "conv", scope: "path", data: {text, ...(payload === undefined ? {} : {payload: payload as JsonValue}), ...(attachments === undefined ? {} : {attachments: attachments as unknown as JsonValue}), queued: entry.id, ...byField(entry.by), ...(entry.commandId === undefined ? {} : {commandId: entry.commandId})} as JsonValue},
    ];
}

/** 放行：按发出者能放行的写 `inputReleased`；没有能放行的不写。交回放行的 id。 */
export function releaseDrafts(buffer: readonly BufferedInput[], issuer: Issuer, mode: ReleaseMode, only?: readonly string[]): {drafts: EventDraft[]; ids: string[]} {
    const ids = releasable(buffer, issuer).map((item) => item.id).filter((id) => only === undefined || only.includes(id));
    if (ids.length === 0) return {drafts: [], ids};
    return {drafts: [{type: "inputReleased", kind: "ctrl", scope: "session", data: {ids, ...byField(issuer), mode}}], ids};
}

/** 开一次新运行：`runStarted{by}` 与取走投影后缓冲区里就绪的第一条；没有就绪的话时不开。 */
export function openRunDrafts(core: SessionCore, buffer: readonly BufferedInput[], by: Issuer): {drafts: EventDraft[]; runId: string} | null {
    const first = readyEntries(buffer)[0];
    if (first === undefined) return null;
    const runId = core.newId();
    return {runId, drafts: [ctrl("runStarted", {runId, kind: "chat", ...byField(by)}), ...takeInputDrafts(first, core.newId(), runId)]};
}

const held = (ids: readonly string[], cause: HeldCause, heldBy?: Issuer): EventDraft[] =>
    ids.length === 0 ? [] : [{type: "inputHeld", kind: "ctrl", scope: "session", data: {ids: [...ids], cause, ...(heldBy === undefined ? {} : {heldBy: heldBy as unknown as JsonValue})} as JsonValue}];

/** 组收口批。 */
export function settleBatch(core: SessionCore, input: SettleInput): SettleBatch {
    const buffer = core.session.kernel.buffer;
    const {stop, reason} = input;
    const drafts: EventDraft[] = [...input.before];
    drafts.push(ctrl("runEnded", {runId: input.runId, reason, ...input.data, ...(stop !== null && reason === "aborted" ? {stoppedBy: stop.by} : {})}));
    // 运行在最后一个边界之后收口时（只压缩的运行没有边界），排着的外部事实在这里写出：在这次运行之后、收口批开的下一次运行
    // 之前，与空闲时“先写外部事实、再开运行”的先后一致。
    for (const fact of input.external) drafts.push(...fact);

    const arrived = new Set(input.deferred.flatMap((item) => item.inputIds));
    const handled = new Set<string>();
    const cause: HeldCause = input.closingCode === null ? {end: reason} : {end: reason, code: input.closingCode};
    if (stop !== null) {
        const inScope = new Set(stop.scope);
        // 停止受理那一刻已在缓冲区里的都在范围里，推迟送进来的话也一样（输出 30）：被清空的，它的推迟放行随之落空。
        const items = buffer.filter((item) => inScope.has(item.id));
        // 清空按各次受理累加：一条话被某次清空的范围覆盖、且那次的发出者能取消它时清掉，`by` 是那次的发出者；按缓冲区次序写。
        for (const item of buffer) {
            const clear = stop.clears.find((entry) => entry.scope.includes(item.id) && canRemove(item, entry.by));
            if (clear === undefined) continue;
            drafts.push({type: "inputRemoved", kind: "ctrl", scope: "session", data: {id: item.id, reason: "aborted", ...byField(clear.by)} as JsonValue});
            handled.add(item.id);
        }
        const kept = items.filter((item) => item.state === "ready" && !handled.has(item.id)).map((item) => item.id);
        drafts.push(...held(kept, {end: "aborted"}, stop.by));
        for (const id of kept) handled.add(id);
    }
    const rest = buffer.filter((item) => item.state === "ready" && !handled.has(item.id) && (input.skip === null || !arrived.has(item.id))).map((item) => item.id);
    drafts.push(...held(rest, cause));
    for (const command of stop?.commands ?? []) {
        drafts.push({type: "commandAccepted", kind: "ctrl", scope: "session", data: {commandId: command.commandId, name: "abort", value: {aborted: true}, argsHash: command.argsHash}});
    }

    // 门（输出 117）：对话运行有停止的受理、不是正常结束、或会话正在关闭时关。之后的唤起按关过之后的门判。
    let open = gateOpen(core);
    const closeCause = input.kind !== "chat" ? null : stop !== null ? "stopped" : input.closing ? "closing" : reason === "aborted" || reason === "error" || reason === "interrupted" ? reason : null;
    if (open && closeCause !== null) {
        drafts.push(gateDraft(false, closeCause));
        open = false;
    }

    const next = input.deferred.length === 0 ? null : deferredRun(core, input, drafts, buffer, arrived, reason);
    if (next !== null) {
        // 推迟的指令开了运行：待发的提醒随它的第一次请求带上，不另开（输出 116）；它是用户开的就开门。
        if (next.byUser && !open) drafts.push(gateDraft(true, "user"));
        return {drafts, next: next.runId};
    }
    // 唤起（输出 116）：门开着、开得起运行、有带唤起的待发提醒时开一次运行。收口批里叶子上不会有暂停的运行。
    const wake = firstWake(core.session.kernel.notices);
    if (wake === undefined || !open || input.skip !== null) return {drafts, next: null};
    const woken = wakeRunDrafts(core, wake.by);
    drafts.push(...woken.drafts);
    return {drafts, next: woken.runId};
}

/** 推迟到收口的指令开下一次运行（输出 104）；开不起或没有可取的话时为 null，草稿照样写进 `drafts`。 */
function deferredRun(core: SessionCore, input: SettleInput, drafts: EventDraft[], buffer: readonly BufferedInput[], arrived: ReadonlySet<string>, reason: RunEndReason): {runId: string; byUser: boolean} | null {
    if (input.skip !== null) {
        const late = buffer.filter((item) => item.state === "ready" && arrived.has(item.id)).map((item) => item.id);
        drafts.push(...held(late, {end: reason, code: input.skip}));
        core.diagnostics.add({code: "deferred-start-skipped", entry: "host", subject: input.skip, params: {code: input.skip}, message: `inputs that arrived while the run was no longer taking input stay held (${input.skip})`}, core.head);
        return null;
    }
    // 放行要看留着之后的缓冲区：把这一批叠上去再算。
    let projected = projectSession(core.session.kernel, drafts, core.head);
    const effective: Issuer[] = [];
    for (const item of input.deferred) {
        // 送进来的话都被取消了的指令整条不生效：不放行别的话，也不算谁开的（输出 104）。不带话的（`resume`、`release`）照常。
        const present = new Set(projected.buffer.map((entry) => entry.id));
        const arrivedHere = item.inputIds.filter((id) => present.has(id));
        if (item.inputIds.length > 0 && arrivedHere.length === 0) continue;
        const released = releaseDrafts(projected.buffer, item.issuer, item.mode, item.only);
        drafts.push(...released.drafts);
        projected = projectSession(projected, released.drafts, core.head + drafts.length);
        // 真正起作用的指令：送进来的话还在，或真的放行了条目；放行落空的不算。
        if (released.ids.length > 0 || arrivedHere.length > 0) effective.push(item.issuer);
    }
    // 下一次运行记谁开的：起作用的指令里有用户就是用户，否则最先受理的那条。
    const by = effective.find((issuer) => issuer.kind === "user") ?? effective[0];
    if (by === undefined) return null;
    const opened = openRunDrafts(core, projected.buffer, by);
    if (opened === null) return null;
    drafts.push(...opened.drafts);
    return {runId: opened.runId, byUser: by.kind === "user"};
}
