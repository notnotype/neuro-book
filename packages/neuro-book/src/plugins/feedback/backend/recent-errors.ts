/**
 * 本会话近期失败工具的轻量环形队列（docs/specs/feedback/issue-reports.md）：纯内存、按会话隔离、严格零内容风险。
 *
 * 只记录 `{tool, code, at}` 三项：
 * - `tool` 经内置工具白名单归一化（`toolKindOf`），绝不泄露第三方插件名或任意自由串；
 * - `code` 经严格字符白名单校验（仅允许短错误码/分类词 `^[A-Za-z0-9._-]{1,64}$`），凡含空白、路径分隔符、冒号、引号或超长的
 *   一律退回状态词（`error` / `denied` / `blocked` / `unknown`），绝不存参数、输出、文件路径或作品正文；
 * - 每会话至多留最近 5 条（FIFO 环），总会话数封顶 200（LRU 淘汰），避免常驻内存无限增长。
 */

import {ISSUE_RECENT_ERRORS, ISSUE_RECENT_ERROR_AGE} from "@notnotype/nb-site-feedback-contract/constants";

import {FEEDBACK_REPORT_TOOL} from "../shared/issues";
import type {IssueRecentError} from "../shared/issues";

export interface RecordedToolFailure {
    readonly tool: string;
    readonly code: string;
    readonly at: number;
}

export interface ToolFailureInput {
    readonly sessionId: string;
    readonly tool: string;
    readonly status: string;
    readonly code?: string;
    readonly at: number;
}

const SAFE_ERROR_CODE = /^[A-Za-z0-9._-]{1,64}$/u;
const MAX_SESSIONS = 200;

/** 把工具失败的错误码收紧成安全的短码词；不合白名单时退回状态词，绝不带入参数、路径或正文。 */
export function sanitizeRecentErrorCode(code: string | undefined, fallbackStatus: string): string {
    if (code !== undefined) {
        const trimmed = code.trim();
        if (SAFE_ERROR_CODE.test(trimmed)) return trimmed;
    }
    const status = fallbackStatus.trim();
    return SAFE_ERROR_CODE.test(status) ? status : "error";
}

export class RecentErrorRing {
    readonly #sessions = new Map<string, RecordedToolFailure[]>();
    readonly #maxPerSession: number;
    readonly #maxSessions: number;

    constructor(options: {readonly maxPerSession?: number; readonly maxSessions?: number} = {}) {
        this.#maxPerSession = options.maxPerSession ?? ISSUE_RECENT_ERRORS.max;
        this.#maxSessions = options.maxSessions ?? MAX_SESSIONS;
    }

    /** 记入一条本会话工具失败记录；跳过 `report_issue` 自身，避免报告失败污染诊断线索。 */
    record(event: ToolFailureInput, normalizeTool: (tool: string) => string): void {
        const rawTool = event.tool.trim();
        if (rawTool === "" || rawTool === FEEDBACK_REPORT_TOOL || rawTool === "report_issue") return;
        const entry: RecordedToolFailure = {
            tool: normalizeTool(rawTool),
            code: sanitizeRecentErrorCode(event.code, event.status),
            at: event.at,
        };
        const existing = this.#sessions.get(event.sessionId);
        // 刷新 LRU 位置：先删后插，最早活跃的会话排在最前。
        if (existing !== undefined) this.#sessions.delete(event.sessionId);
        const next = existing === undefined ? [entry] : [...existing, entry].slice(-this.#maxPerSession);
        this.#sessions.set(event.sessionId, next);
        while (this.#sessions.size > this.#maxSessions) {
            const oldestKey = this.#sessions.keys().next().value;
            if (oldestKey === undefined) break;
            this.#sessions.delete(oldestKey);
        }
    }

    /** 快照某会话在 `now` 时刻的近期失败列表（按发生先后，换算为 `ageSec`，丢弃超过 24 小时的陈旧记录）。 */
    snapshot(sessionId: string, now: number): IssueRecentError[] {
        const entries = this.#sessions.get(sessionId);
        if (entries === undefined || entries.length === 0) return [];
        const items: IssueRecentError[] = [];
        for (const entry of entries) {
            const ageSec = Math.max(0, Math.floor((now - entry.at) / 1000));
            if (ageSec > ISSUE_RECENT_ERROR_AGE.max) continue;
            items.push({tool: entry.tool, code: entry.code, ageSec});
        }
        return items.slice(-this.#maxPerSession);
    }

    clear(): void {
        this.#sessions.clear();
    }
}
