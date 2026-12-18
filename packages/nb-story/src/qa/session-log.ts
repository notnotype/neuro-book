/**
 * 问答记录里存的会话日志（`<对话 id>.<轮>-<随机>.session.jsonl`）与 nb-harness 内核日志之间的换算。
 *
 * 存的形状：第一行是内核的会话头（`format: 1`），之后每行一条内核事件（`LogEvent`，大块内容已换回原文，没有写入批标记）。
 * 它不是内核 JSONL 存储的落盘格式：问答在内存存储里跑完一问，再整份导出存进书目录（docs/specs/story/qa.md 的“副作用与数据”），
 * 续问时整份导回内存存储。这里只认外形（会话头、每行有 `seq` 与 `type`）；事件是否合内核的规矩，导回时由存储的校验判断。
 *
 * 第一行不是这个格式的会话头，就是换引擎之前的旧格式（nb-session 的条目，第一行 `session_snapshot`），只能查看。
 */

import {LOG_FORMAT, type LogEvent, type SessionHeader} from "@notnotype/nb-harness/kernel/contracts";

/** 旧格式的日志：网页上看不了过程（`qa.get` 的 `log.problem`）。 */
export const LEGACY_LOG_PROBLEM = "这份会话日志是早先的格式，运行 nbstory qa migrate --apply 后可以在网页上看过程";

export type ParsedSessionLog =
    | {readonly ok: true; readonly header: SessionHeader; readonly events: LogEvent[]}
    /** `legacy`：第一行不是内核的会话头（旧格式）；否则是新格式里有读不成的行。 */
    | {readonly ok: false; readonly legacy: boolean; readonly problem: string};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function parseLine(line: string): unknown {
    try {
        return JSON.parse(line);
    } catch {
        return undefined;
    }
}

export function parseSessionLog(jsonl: string): ParsedSessionLog {
    const lines = jsonl.split("\n").filter(line => line !== "");
    const header = parseLine(lines[0] ?? "");
    if (!isRecord(header) || header.format !== LOG_FORMAT || typeof header.id !== "string" || typeof header.profile !== "string") return {ok: false, legacy: true, problem: LEGACY_LOG_PROBLEM};
    const events: LogEvent[] = [];
    for (const line of lines.slice(1)) {
        const event = parseLine(line);
        if (!isRecord(event) || !Number.isInteger(event.seq) || typeof event.type !== "string") return {ok: false, legacy: false, problem: "会话日志有读不成的行"};
        events.push(event as unknown as LogEvent);
    }
    return {ok: true, header: header as unknown as SessionHeader, events};
}

export function sessionLogJsonl(header: SessionHeader, events: readonly LogEvent[]): string {
    return [header, ...events].map(item => `${JSON.stringify(item)}\n`).join("");
}
