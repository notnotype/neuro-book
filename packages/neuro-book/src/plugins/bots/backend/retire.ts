/**
 * 删掉的聊天不再运行（chats.md 输出 11，bots.md 输出 23）：先让会话退役，再停下它名下在跑的子代理与后台任务。先退役是因为它们停下时会
 * 给会话发回执，会话没退役就会被叫醒再跑一轮。
 */

import type {AgentService} from "nbook/plugins/agent/shared/contracts";

import {HEADER_TAKEN} from "./create";

export type RetireAgent = Pick<AgentService, "retire" | "stopDescendants">;
type Report = (code: string, message: string, data: Readonly<Record<string, unknown>>) => void;

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * 让会话退役，做成交回 null，没做成交回码。没有会话可退役的也算做成：不在、打不开的运行不了，不是本插件的不去动它。不抛。
 */
export async function retireSession(agent: RetireAgent, sessionId: string, report: Report): Promise<string | null> {
    try {
        const retired = await agent.retire(sessionId);
        if (retired.ok || retired.code === "session-not-found") return null;
        if (retired.code !== "not-owner" && !HEADER_TAKEN.has(retired.code)) return retired.code;
        report("session-retire-skipped", `session ${sessionId} was not retired: ${retired.code}`, {session: sessionId, code: retired.code});
        return null;
    } catch (error) {
        return message(error);
    }
}

/** 停下它名下在跑的工作；停不下的写诊断，不抛。它们停不下也不会再叫醒已退役的会话。 */
export async function stopBelow(agent: RetireAgent, sessionId: string, signal: AbortSignal, report: Report): Promise<void> {
    let left: readonly string[];
    let code: string;
    try {
        const stopped = await agent.stopDescendants(sessionId);
        if (stopped.ok ? stopped.left.length === 0 : stopped.code === "session-not-found" || stopped.code === "not-owner" || HEADER_TAKEN.has(stopped.code)) return;
        left = stopped.ok ? stopped.left : [];
        code = stopped.ok ? "still-running" : stopped.code;
    } catch (error) {
        left = [];
        code = message(error);
    }
    if (!signal.aborted) report("session-work-left", `some work started by session ${sessionId} could not be stopped: ${code}`, {session: sessionId, code, left});
}
