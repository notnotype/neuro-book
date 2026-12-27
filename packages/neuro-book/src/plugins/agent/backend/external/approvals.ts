/**
 * 外部调用等用户批准（docs/specs/agent/external.md 输出 18、20，external-sessions.md 输出 12）。外部会话没有运行，也不写日志，内核的审批事项用不上：
 * 待批准的事项只在内存里，随发起它的那次调用一起消失。要不要问由同一个审批钩子判（`call.ts`），这里管等待、单条/批量应答、本次运行期间放行，
 * 以及在确认事项仍有效并由本次应答胜出时才原子落盘“以后都允许”的永久规则。
 */

import {randomUUID} from "node:crypto";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {JsonValue, ToolEffect} from "@notnotype/nb-harness/kernel/contracts";

import type {ExternalCallChat, ExternalProject} from "../../shared/contracts";
import type {Rule} from "../../shared/permissions";
import {rulesToRemember} from "../../shared/permission-rules";
import type {RulesWriter} from "../../shared/permission-rules";

/** 没有人应答时等多久。外部 Agent 的超时要比它长（设置页生成的配置按它写）。 */
export const APPROVAL_WAIT_MS = 5 * 60_000;

export type ApprovalDecision = "allow" | "allow-session" | "allow-always" | "deny";

/** 审批卡要显示的与应答要用的。 */
export interface ApprovalRequest {
    readonly session: string;
    readonly client: string;
    /** 来自哪场外部对话、它的哪个条目（external-sessions.md 输出 11 到 13）；别的外部调用没有。 */
    readonly chat?: ExternalCallChat;
    readonly project: ExternalProject | null;
    readonly callId: string;
    /** 工具 id。 */
    readonly tool: string;
    readonly args: Readonly<Record<string, unknown>>;
    readonly effect: ToolEffect;
    readonly reason?: string;
    readonly cause?: JsonValue;
    /** 与内核的审批请求同义：`false` 不能记，有值时记这个值，没有时记整个工具。 */
    readonly remember?: JsonValue;
    /** 内置文件改写工具在询问/预览时拍下的目标文件基线指纹，用于在真正执行前防 TOCTOU 静默覆盖。 */
    readonly baseline?: string | null;
}

export interface PendingApproval extends ApprovalRequest {
    readonly id: string;
    readonly requestedAt: number;
}

export type ApprovalEnd =
    | {readonly kind: "allowed"; readonly baseline?: string | null}
    | {readonly kind: "denied"; readonly note?: string}
    | {readonly kind: "expired" | "cancelled" | "stopping" | "disabled"};

/** 一个外部会话里记住的放行，两类分开存：审批钩子按形状认它们（`ApprovalInfo.remembered` 与 `rememberedRules`）。 */
export interface Remembered {
    readonly tools: readonly string[];
    readonly rules: readonly JsonValue[];
}

export type ApprovalResolveOutcome =
    | {readonly status: "ok"; readonly ruleSaved?: boolean; readonly ruleError?: string}
    | {readonly status: "unknown-interaction" | "invalid-answer"};

export interface BatchResolveInput {
    readonly id: string;
    readonly decision: ApprovalDecision;
    readonly note?: string;
}

const NOTHING: Remembered = {tools: [], rules: []};

interface Entry {
    item: PendingApproval;
    readonly end: (result: ApprovalEnd) => void;
}

export class ExternalApprovals {
    readonly #pending = new Map<string, Entry>();
    /** 按外部会话，应用重启即清：外部会话的 id 永久不变，写进盘里等于永久放行。 */
    readonly #remembered = new Map<string, Remembered>();
    readonly #listeners = new Set<() => void>();
    #stopped = false;

    constructor(private readonly clock: RuntimeClock, private readonly rulesWriter?: RulesWriter) {}

    list(): readonly PendingApproval[] {
        return [...this.#pending.values()].map((entry) => entry.item);
    }

    get(id: string): PendingApproval | undefined {
        return this.#pending.get(id)?.item;
    }

    /** 窗口拉取 `preview` 时刷新目标文件基线，确保执行前对比的是用户亲眼看过的那一版。 */
    setBaseline(id: string, baseline: string | null): void {
        const entry = this.#pending.get(id);
        if (entry !== undefined) entry.item = {...entry.item, baseline};
    }

    remembered(session: string): Remembered {
        return this.#remembered.get(session) ?? NOTHING;
    }

    /** 事项多了或少了。 */
    onChanged(listener: () => void): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    /** 等用户应答；只有 `allowed` 可以接着执行。停止已经开始时不登记，当场结束。 */
    request(request: ApprovalRequest, signal: AbortSignal): Promise<ApprovalEnd> {
        if (this.#stopped) return Promise.resolve({kind: "stopping"});
        if (signal.aborted) return Promise.resolve({kind: "cancelled"});
        return new Promise((resolve) => {
            const id = randomUUID();
            const onAbort = (): void => end({kind: "cancelled"});
            const cancelTimer = this.clock.schedule(() => end({kind: "expired"}), APPROVAL_WAIT_MS);
            const end = (result: ApprovalEnd): void => {
                const current = this.#pending.get(id);
                if (!this.#pending.delete(id)) return;
                cancelTimer();
                signal.removeEventListener("abort", onAbort);
                resolve(result.kind === "allowed" && current?.item.baseline !== undefined ? {...result, baseline: current.item.baseline} : result);
                this.#changed();
            };
            signal.addEventListener("abort", onAbort, {once: true});
            this.#pending.set(id, {item: {...request, id, requestedAt: this.clock.now()}, end});
            this.#changed();
        });
    }

    /** 同步单条应答（供不涉及永久规则写盘的 `allow` / `allow-session` / `deny` 直接调用）。 */
    resolve(id: string, decision: "allow" | "allow-session" | "deny", note?: string): "ok" | "unknown-interaction" | "invalid-answer" {
        const entry = this.#pending.get(id);
        if (entry === undefined) return "unknown-interaction";
        if (decision === "deny") {
            entry.end({kind: "denied", ...(note === undefined || note.trim() === "" ? {} : {note})});
            return "ok";
        }
        if (decision === "allow") {
            entry.end({kind: "allowed"});
            return "ok";
        }
        if (entry.item.remember === false) return "invalid-answer";
        this.#rememberSessionAndSweep(entry.item);
        return "ok";
    }

    /** 支持 `allow-always` 服务端原子写规则的单条应答：已拒绝、过期或撤下的事项直接回 `unknown-interaction`，绝不写永久规则。 */
    async resolveWithRules(id: string, decision: ApprovalDecision, note?: string): Promise<ApprovalResolveOutcome> {
        if (decision !== "allow-always") {
            const sync = this.resolve(id, decision, note);
            return sync === "ok" ? {status: "ok"} : {status: sync};
        }
        const entry = this.#pending.get(id);
        if (entry === undefined) return {status: "unknown-interaction"};
        const rules = rulesToRemember(entry.item);
        if (entry.item.remember === false || rules.length === 0) return {status: "invalid-answer"};
        this.#rememberSessionAndSweep(entry.item);
        return this.#persistPermanentRules(rules);
    }

    /**
     * 批量应答（向导一次提交多张审批卡）：
     * 1. 先校验有效性与参数；
     * 2. 先结算本批所有明确选了 `deny` 的事项，移出 `#pending`；
     * 3. 再结算 `allow`、`allow-session` 与 `allow-always`，使同批里明确拒绝的一项绝不会被另一项的会话放行覆盖。
     */
    async resolveBatch(items: readonly BatchResolveInput[]): Promise<ApprovalResolveOutcome> {
        const liveEntries: Array<{readonly input: BatchResolveInput; readonly entry: Entry; readonly rules: readonly Rule[]}> = [];
        for (const input of items) {
            const entry = this.#pending.get(input.id);
            if (entry === undefined) continue;
            if ((input.decision === "allow-session" || input.decision === "allow-always") && entry.item.remember === false) {
                return {status: "invalid-answer"};
            }
            const rules = input.decision === "allow-always" ? rulesToRemember(entry.item) : [];
            if (input.decision === "allow-always" && rules.length === 0) {
                return {status: "invalid-answer"};
            }
            liveEntries.push({input, entry, rules});
        }
        if (liveEntries.length === 0) return {status: "unknown-interaction"};

        // 第一阶段：所有显式拒绝先落地。
        for (const {input, entry} of liveEntries) {
            if (input.decision !== "deny") continue;
            entry.end({kind: "denied", ...(input.note === undefined || input.note.trim() === "" ? {} : {note: input.note})});
        }

        // 第二阶段：单次批准与会话/永久放行。
        const rulesToSave: Rule[] = [];
        for (const {input, entry, rules} of liveEntries) {
            if (input.decision === "deny") continue;
            if (!this.#pending.has(input.id)) {
                if (input.decision === "allow-always") rulesToSave.push(...rules);
                continue;
            }
            if (input.decision === "allow") {
                entry.end({kind: "allowed"});
                continue;
            }
            if (input.decision === "allow-always") rulesToSave.push(...rules);
            this.#rememberSessionAndSweep(entry.item);
        }

        return rulesToSave.length === 0 ? {status: "ok"} : this.#persistPermanentRules(rulesToSave);
    }

    #rememberSessionAndSweep(item: PendingApproval): void {
        const {session, tool, remember} = item;
        const known = this.remembered(session);
        this.#remembered.set(
            session,
            remember === undefined
                ? {...known, tools: known.tools.includes(tool) ? known.tools : [...known.tools, tool]}
                : {...known, rules: [...known.rules, remember]},
        );
        const same = JSON.stringify(remember);
        for (const other of [...this.#pending.values()]) {
            if (other.item.session === session && other.item.tool === tool && JSON.stringify(other.item.remember) === same) {
                other.end({kind: "allowed"});
            }
        }
    }

    async #persistPermanentRules(rules: readonly Rule[]): Promise<ApprovalResolveOutcome> {
        if (this.rulesWriter === undefined) return {status: "ok", ruleSaved: true};
        const saved = await this.rulesWriter.append(rules);
        return saved.ok ? {status: "ok", ruleSaved: true} : {status: "ok", ruleSaved: false, ruleError: saved.code};
    }

    /** 撤下一场外部对话在等的事项：它停了，或它的进程没了。 */
    cancelChat(chat: string): void {
        for (const entry of [...this.#pending.values()]) if (entry.item.chat?.id === chat) entry.end({kind: "cancelled"});
    }

    /** 总开关关掉：在等的都不执行。 */
    disable(): void {
        this.#endAll({kind: "disabled"});
    }

    /** 停止：结束在等的；之后走到询问的调用当场结束（停止时还在排队的写入会走到这里），不拖住在途请求的排空。 */
    stop(): void {
        this.#stopped = true;
        this.#endAll({kind: "stopping"});
    }

    #endAll(result: ApprovalEnd): void {
        for (const entry of [...this.#pending.values()]) entry.end(result);
    }

    #changed(): void {
        for (const listener of [...this.#listeners]) listener();
    }
}
