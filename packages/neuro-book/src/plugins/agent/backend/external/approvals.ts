/**
 * 外部调用等用户批准（docs/specs/agent/external.md 输出 18、20）。外部会话没有运行，也不写日志，内核的审批事项用不上：待批准的事项只在
 * 内存里，随发起它的那次调用一起消失。要不要问由同一个审批钩子判（`call.ts`），这里只管等、应答与“本次运行期间都批准”。
 */

import {randomUUID} from "node:crypto";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {JsonValue, ToolEffect} from "@notnotype/nb-harness/kernel/contracts";

import type {ExternalCallChat, ExternalProject} from "../../shared/contracts";

/** 没有人应答时等多久。外部 Agent 的超时要比它长（设置页生成的配置按它写）。 */
export const APPROVAL_WAIT_MS = 5 * 60_000;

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
}

export interface PendingApproval extends ApprovalRequest {
    readonly id: string;
    readonly requestedAt: number;
}

export type ApprovalEnd =
    | {readonly kind: "allowed"}
    | {readonly kind: "denied"; readonly note?: string}
    | {readonly kind: "expired" | "cancelled" | "stopping" | "disabled"};

/** 一个外部会话里记住的放行，两类分开存：审批钩子按形状认它们（`ApprovalInfo.remembered` 与 `rememberedRules`）。 */
export interface Remembered {
    readonly tools: readonly string[];
    readonly rules: readonly JsonValue[];
}

const NOTHING: Remembered = {tools: [], rules: []};

interface Entry {
    readonly item: PendingApproval;
    readonly end: (result: ApprovalEnd) => void;
}

export class ExternalApprovals {
    readonly #pending = new Map<string, Entry>();
    /** 按外部会话，应用重启即清：外部会话的 id 永久不变，写进盘里等于永久放行。 */
    readonly #remembered = new Map<string, Remembered>();
    readonly #listeners = new Set<() => void>();
    #stopped = false;

    constructor(private readonly clock: RuntimeClock) {}

    list(): readonly PendingApproval[] {
        return [...this.#pending.values()].map((entry) => entry.item);
    }

    get(id: string): PendingApproval | undefined {
        return this.#pending.get(id)?.item;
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
                if (!this.#pending.delete(id)) return;
                cancelTimer();
                signal.removeEventListener("abort", onAbort);
                resolve(result);
                this.#changed();
            };
            signal.addEventListener("abort", onAbort, {once: true});
            this.#pending.set(id, {item: {...request, id, requestedAt: this.clock.now()}, end});
            this.#changed();
        });
    }

    /** 用户的应答。`allow-session` 同时批准同一会话里等着的、记住的内容相同的其余事项。 */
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
        const {session, tool, remember} = entry.item;
        if (remember === false) return "invalid-answer";
        const known = this.remembered(session);
        this.#remembered.set(session, remember === undefined ? {...known, tools: [...known.tools, tool]} : {...known, rules: [...known.rules, remember]});
        const same = JSON.stringify(remember);
        for (const other of [...this.#pending.values()]) {
            if (other.item.session === session && other.item.tool === tool && JSON.stringify(other.item.remember) === same) other.end({kind: "allowed"});
        }
        return "ok";
    }

    /** 撤下一场外部对话在等的事项：它停了，或它的 Codex 没了。 */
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
