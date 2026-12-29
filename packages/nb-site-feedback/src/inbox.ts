/**
 * Agent 报告与用户反馈的读写（docs/specs/feedback/protocol.md 输出 13 到 23；docs/specs/site/feedback.md 输出 19 到 23）。
 *
 * 与 `store.ts` 同一套规则：每个写操作是同步的 `BEGIN IMMEDIATE` 事务，没有 `await`，所以“份数上限按这次写入时的份数判”
 * “同一个编号并发到达只记入一次”不需要别的锁。库一时用不了的错误照原样抛给调用方（回 503）。唯一的例外是按筛选批量
 * 删除：它分块，块间 `await` 让出事件循环（见 `removeReports`），每块仍是这样一个同步事务。
 *
 * 两个地址的校验先后不同，各自逐字照 Spec：
 * - 报告（输出 15）：外壳（调用方在进事务之前判）、收件端已满、逐份“字段、编号已记入过、每小时额度、记入”；
 * - 反馈（输出 17）：字段（调用方判）、编号已记入过、收件端已满、每小时额度、记入。所以表满时重发已记入的反馈仍得 200。
 *
 * 份数与字节数的计数在 `feedback_usage`，随记入与删除在同一个事务里加减（迁移里播种了两行）。字节数是估算：各列的 UTF-8 长度
 * 加每份固定的开销，不是库文件的真实占用。
 *
 * 一批报告里的每小时额度严格依次做“`check`、记入、`commit`”：限流包的 `commit` 用 `check` 时捕获的计数加 1，批内先连续
 * `check` 再连续 `commit` 只会多记 1，额度形同虚设。事务回滚时已 `commit` 的计数会多记，量有限（一批至多 16 份），接受。
 */

import type {Database} from "bun:sqlite";
import {REPORT_EXPORT_LIMIT, type IssueBatchResult, type IssueFormat, type MessageSchema, type ReportSchema, type ReportV2Schema} from "@notnotype/nb-site-feedback-contract";
import type {RateLimitCheck} from "@notnotype/nb-site-rate-limit";

import type {TableLimits} from "./config";
import {DAY_MS, formatServerDay, serverDayAt} from "./store";

/** 每份在 `bytes` 里加的固定开销：行头、主键与索引项（估算，偏高即可，上限只用来防库无限涨）。 */
const ROW_OVERHEAD_BYTES = 200;

const utf8 = (text: string | null): number => (text === null ? 0 : Buffer.byteLength(text, "utf8"));

export type ReportResult = IssueBatchResult["results"][number];

/** 交给 `recordIssues` 的一份：合格的报告（v1 或 v2），或按逐份规则判出问题的（带 `field`，输出 13 的 `invalid`）。 */
export type ReportInput = ReportSchema | ReportV2Schema | {readonly reportId: string; readonly invalidField: string};

/** 记入一批报告的结果（输出 13、15、22）。 */
export type RecordIssuesOutcome = {readonly kind: "full"} | {readonly kind: "results"; readonly results: ReportResult[]; readonly retryAfter: number | undefined};

/** 记入一份反馈的结果（输出 16、17、18、22）。 */
export type RecordMessageOutcome =
    | {readonly kind: "accepted"; readonly countQuota: () => void}
    | {readonly kind: "duplicate"}
    | {readonly kind: "full"}
    | {readonly kind: "rate_limited"; readonly retryAfterSeconds: number};

/** 报告的筛选：日期是服务端日的编号（含两端）。 */
export interface ReportFilter {
    readonly tool?: string;
    readonly category?: string;
    readonly appVersion?: string;
    readonly fromDay?: number;
    readonly toDay?: number;
}

export interface MessageFilter {
    readonly category?: string;
    readonly fromDay?: number;
    readonly toDay?: number;
    /** 联系方式里含有这段文字（`LIKE`，ASCII 字母不分大小写）。 */
    readonly contact?: string;
    readonly unread?: boolean;
}

export interface ReportRow {
    readonly report_id: string;
    readonly day: number;
    readonly tool: string;
    readonly issue: string;
    readonly profile: string;
    readonly environment_json: string;
    readonly format: number;
    readonly category: string | null;
    readonly error_code: string | null;
    readonly details_json: string | null;
}

export interface MessageRow {
    readonly message_id: string;
    readonly day: number;
    readonly category: string;
    readonly title: string;
    readonly body: string;
    readonly contact: string | null;
    readonly environment_json: string | null;
    readonly read: number;
}

export interface TableUsage {
    readonly rows: number;
    readonly bytes: number;
    readonly maxRows: number;
    readonly maxBytes: number;
}

/** `LIKE` 的通配符与转义符先转义，管理员搜“100%”“a_b”时按字面找。 */
export function escapeLike(text: string): string {
    return text.replace(/[\\%_]/gu, (char) => `\\${char}`);
}

/** 筛选子句与参数：只拼固定的子句文字，取值都走参数，所以没有注入面；子句各自走自己的索引。 */
function where(clauses: readonly string[]): string {
    return clauses.length === 0 ? "" : ` WHERE ${clauses.join(" AND ")}`;
}

function reportClauses(filter: ReportFilter, anchorDay?: number): {readonly clauses: string[]; readonly params: Record<string, string | number>} {
    const clauses: string[] = [];
    const params: Record<string, string | number> = {};
    if (anchorDay !== undefined) {
        clauses.push("day <= $anchor");
        params.$anchor = anchorDay;
    }
    if (filter.tool !== undefined) {
        clauses.push("tool = $tool");
        params.$tool = filter.tool;
    }
    if (filter.category !== undefined) {
        clauses.push("category = $category");
        params.$category = filter.category;
    }
    if (filter.appVersion !== undefined) {
        clauses.push("app_version = $appVersion");
        params.$appVersion = filter.appVersion;
    }
    if (filter.fromDay !== undefined) {
        clauses.push("day >= $from");
        params.$from = filter.fromDay;
    }
    if (filter.toDay !== undefined) {
        clauses.push("day <= $to");
        params.$to = filter.toDay;
    }
    return {clauses, params};
}

function messageClauses(filter: MessageFilter, anchorDay: number): {readonly clauses: string[]; readonly params: Record<string, string | number>} {
    const clauses = ["day <= $anchor"];
    const params: Record<string, string | number> = {$anchor: anchorDay};
    if (filter.category !== undefined) {
        clauses.push("category = $category");
        params.$category = filter.category;
    }
    if (filter.fromDay !== undefined) {
        clauses.push("day >= $from");
        params.$from = filter.fromDay;
    }
    if (filter.toDay !== undefined) {
        clauses.push("day <= $to");
        params.$to = filter.toDay;
    }
    if (filter.contact !== undefined) {
        clauses.push("contact LIKE $contact ESCAPE '\\'");
        params.$contact = `%${escapeLike(filter.contact)}%`;
    }
    if (filter.unread === true) clauses.push("read = 0");
    return {clauses, params};
}

/** `YYYY-MM-DD` 的服务端日编号；不是真实存在的日期（例如 2026-02-31）为 null。 */
export function serverDayNumber(text: string): number | null {
    const ms = Date.parse(`${text}T00:00:00Z`);
    if (!Number.isFinite(ms)) return null;
    const day = serverDayAt(ms);
    return ms % DAY_MS === 0 && formatServerDay(day) === text ? day : null;
}

/** 批量删除每块的行数：一块的删除是一次同步事务，别的请求只在块间被服务，所以块不能大到停上几百毫秒。 */
export const DEFAULT_DELETE_CHUNK_ROWS = 5000;

/**
 * `reportSummary` 给出的工具个数上限。工具名由未登录的上报方在长度范围内任选，不设上限的话汇总可以涨到整张表那么多项，
 * 响应与管理页的渲染都没有界。超出的按份数从多到少截掉（不并入“其它”：合同的汇总只有 `tool` 与 `count`，造一个假的工具名会与真名撞）。
 */
export const REPORT_SUMMARY_MAX_TOOLS = 200;

export interface InboxOptions {
    /** 批量删除每块的行数，缺省 `DEFAULT_DELETE_CHUNK_ROWS`；测试用小块覆盖跨块的边界。 */
    readonly deleteChunkRows?: number;
    /** 管理接口单次导出报告的份数上限，缺省 `REPORT_EXPORT_LIMIT`；测试用小上限覆盖截断边界。 */
    readonly exportLimit?: number;
}

export function createInboxStore(db: Database, limits: {readonly issues: TableLimits; readonly messages: TableLimits}, options: InboxOptions = {}) {
    const deleteChunkRows = options.deleteChunkRows ?? DEFAULT_DELETE_CHUNK_ROWS;
    const exportLimit = options.exportLimit ?? REPORT_EXPORT_LIMIT;
    const q = {
        issueExists: db.query<{one: number}, [{$id: string}]>("SELECT 1 AS one FROM feedback_issue WHERE report_id = $id"),
        insertIssue: db.query<unknown, [{$id: string; $day: number; $tool: string; $issue: string; $profile: string; $version: string; $environment: string; $format: number; $category: string | null; $errorCode: string | null; $details: string | null; $bytes: number}]>(
            "INSERT INTO feedback_issue (report_id, day, tool, issue, profile, app_version, environment_json, format, category, error_code, details_json, bytes) VALUES ($id, $day, $tool, $issue, $profile, $version, $environment, $format, $category, $errorCode, $details, $bytes)",
        ),
        messageExists: db.query<{one: number}, [{$id: string}]>("SELECT 1 AS one FROM feedback_message WHERE message_id = $id"),
        insertMessage: db.query<unknown, [{$id: string; $day: number; $category: string; $title: string; $body: string; $contact: string | null; $environment: string | null; $bytes: number}]>(
            "INSERT INTO feedback_message (message_id, day, category, title, body, contact, environment_json, bytes) VALUES ($id, $day, $category, $title, $body, $contact, $environment, $bytes)",
        ),
        usage: db.query<{rows: number; bytes: number}, [{$kind: string}]>("SELECT rows, bytes FROM feedback_usage WHERE kind = $kind"),
        addUsage: db.query<unknown, [{$kind: string; $rows: number; $bytes: number}]>("UPDATE feedback_usage SET rows = rows + $rows, bytes = bytes + $bytes WHERE kind = $kind"),
        deleteIssue: db.query<{bytes: number}, [{$id: string}]>("DELETE FROM feedback_issue WHERE report_id = $id RETURNING bytes"),
        deleteMessage: db.query<{bytes: number}, [{$id: string}]>("DELETE FROM feedback_message WHERE message_id = $id RETURNING bytes"),
        setRead: db.query<unknown, [{$id: string; $read: number}]>("UPDATE feedback_message SET read = $read WHERE message_id = $id"),
        messageExistsRow: db.query<{one: number}, [{$id: string}]>("SELECT 1 AS one FROM feedback_message WHERE message_id = $id"),
    };

    const immediate = <Result>(work: () => Result): Result => db.transaction(work).immediate();
    const tableOf = (kind: "issue" | "message"): {readonly maxRows: number; readonly maxBytes: number} => (kind === "issue" ? limits.issues : limits.messages);

    /** 这张表再记入一份占 `bytes` 字节会不会越过份数或字节上限（输出 22：已有加这一份超过上限算满）。 */
    const wouldExceed = (kind: "issue" | "message", extraBytes: number): boolean => {
        const used = q.usage.get({$kind: kind})!;
        const table = tableOf(kind);
        return used.rows + 1 > table.maxRows || used.bytes + extraBytes > table.maxBytes;
    };

    /** 一批里已经满了就不再进（输出 22：一批记到一半越过上限时照常记完，所以只在批头判一次，且只判份数与已有的字节）。 */
    const isFull = (kind: "issue" | "message"): boolean => {
        const used = q.usage.get({$kind: kind})!;
        const table = tableOf(kind);
        return used.rows >= table.maxRows || used.bytes >= table.maxBytes;
    };

    const issueBytes = (report: ReportSchema | ReportV2Schema, environment: string, category: string | null, errorCode: string | null, details: string | null): number =>
        ROW_OVERHEAD_BYTES
        + utf8(report.reportId)
        + utf8(report.tool)
        + utf8(report.issue)
        + utf8(report.profile)
        + utf8(report.environment.appVersion)
        + utf8(environment)
        + utf8(category)
        + utf8(errorCode)
        + utf8(details);

    const v2Columns = (report: ReportSchema | ReportV2Schema, format: IssueFormat): {readonly category: string | null; readonly errorCode: string | null; readonly details: string | null} => {
        if (format !== 2) return {category: null, errorCode: null, details: null};
        const v2 = report as ReportV2Schema;
        const detailsObject: Record<string, unknown> = {};
        if (v2.expected !== undefined) detailsObject.expected = v2.expected;
        if (v2.steps !== undefined) detailsObject.steps = v2.steps;
        if (v2.recentErrors !== undefined) detailsObject.recentErrors = v2.recentErrors;
        const details = Object.keys(detailsObject).length === 0 ? null : JSON.stringify(detailsObject);
        return {category: v2.category, errorCode: v2.errorCode ?? null, details};
    };

    return {
        /**
         * 记入一批报告（输出 13、15、22）。外壳与逐份规则已由调用方判过（`ReportInput`）；收件端已满排在逐份之前，所以满了
         * 之后不合格的也只得到 `full`。`hourly` 判每个来源每小时的报告额度。
         */
        recordIssues: (
            reports: readonly ReportInput[],
            now: number,
            hourly: () => RateLimitCheck,
            format: IssueFormat = 1,
        ): RecordIssuesOutcome =>
            immediate((): RecordIssuesOutcome => {
                if (isFull("issue")) return {kind: "full"};
                const results: ReportResult[] = [];
                let retryAfter: number | undefined;
                for (const report of reports) {
                    if ("invalidField" in report) {
                        results.push({reportId: report.reportId, status: "invalid", field: report.invalidField});
                        continue;
                    }
                    if (q.issueExists.get({$id: report.reportId}) !== null) {
                        results.push({reportId: report.reportId, status: "duplicate"});
                        continue;
                    }
                    const quota = hourly();
                    if (!quota.ok) {
                        results.push({reportId: report.reportId, status: "deferred"});
                        retryAfter = Math.max(retryAfter ?? 0, quota.retryAfterSeconds);
                        continue;
                    }
                    const environment = JSON.stringify(report.environment);
                    const {category, errorCode, details} = v2Columns(report, format);
                    const bytes = issueBytes(report, environment, category, errorCode, details);
                    q.insertIssue.run({
                        $id: report.reportId,
                        $day: serverDayAt(now),
                        $tool: report.tool,
                        $issue: report.issue,
                        $profile: report.profile,
                        $version: report.environment.appVersion,
                        $environment: environment,
                        $format: format,
                        $category: category,
                        $errorCode: errorCode,
                        $details: details,
                        $bytes: bytes,
                    });
                    q.addUsage.run({$kind: "issue", $rows: 1, $bytes: bytes});
                    quota.commit();
                    results.push({reportId: report.reportId, status: "recorded"});
                }
                return {kind: "results", results, retryAfter};
            }),

        /** 记入一份反馈（输出 16 到 19、22）。`message` 已按 `messageIssues` 判过。成功时的 `countQuota` 由调用方在事务提交之后调用。 */
        recordMessage: (message: MessageSchema, now: number, hourly: () => RateLimitCheck): RecordMessageOutcome =>
            immediate((): RecordMessageOutcome => {
                if (q.messageExists.get({$id: message.messageId}) !== null) return {kind: "duplicate"};
                const contact = message.contact ?? null;
                const environment = message.environment === undefined ? null : JSON.stringify(message.environment);
                const bytes = ROW_OVERHEAD_BYTES + utf8(message.messageId) + utf8(message.category) + utf8(message.title) + utf8(message.body) + utf8(contact) + utf8(environment);
                if (wouldExceed("message", bytes)) return {kind: "full"};
                const quota = hourly();
                if (!quota.ok) return {kind: "rate_limited", retryAfterSeconds: quota.retryAfterSeconds};
                q.insertMessage.run({$id: message.messageId, $day: serverDayAt(now), $category: message.category, $title: message.title, $body: message.body, $contact: contact, $environment: environment, $bytes: bytes});
                q.addUsage.run({$kind: "message", $rows: 1, $bytes: bytes});
                return {kind: "accepted", countQuota: quota.commit};
            }),

        reportsPage: (filter: ReportFilter, anchorDay: number, page: number, pageSize: number): {readonly rows: ReportRow[]; readonly total: number} => {
            const {clauses, params} = reportClauses(filter, anchorDay);
            const rows = db
                .query<ReportRow, [Record<string, string | number>]>(
                    `SELECT report_id, day, tool, issue, profile, environment_json, format, category, error_code, details_json FROM feedback_issue${where(clauses)} ORDER BY day DESC, report_id LIMIT $limit OFFSET $offset`,
                )
                .all({...params, $limit: pageSize, $offset: (page - 1) * pageSize});
            const total = db.query<{count: number}, [Record<string, string | number>]>(`SELECT count(*) AS count FROM feedback_issue${where(clauses)}`).get(params)!.count;
            return {rows, total};
        },

        reportSummary: (filter: ReportFilter): {readonly tool: string; readonly count: number}[] => {
            const {clauses, params} = reportClauses(filter);
            return db
                .query<{tool: string; count: number}, [Record<string, string | number>]>(`SELECT tool, count(*) AS count FROM feedback_issue${where(clauses)} GROUP BY tool ORDER BY count DESC, tool LIMIT ${REPORT_SUMMARY_MAX_TOOLS}`)
                .all(params);
        },

        /**
         * 按筛选条件导出报告（按服务端日倒序、同一天按报告编号排，至多 `exportLimit` 份）：多取 1 行判是否超出上限，
         * 避免把整张表一次读入内存；`total` 为筛选命中的总份数，供界面在截断时提示管理员缩小筛选范围。
         */
        exportReports: (filter: ReportFilter): {readonly rows: ReportRow[]; readonly total: number; readonly truncated: boolean; readonly limit: number} => {
            const {clauses, params} = reportClauses(filter);
            const rows = db
                .query<ReportRow, [Record<string, string | number>]>(
                    `SELECT report_id, day, tool, issue, profile, environment_json, format, category, error_code, details_json FROM feedback_issue${where(clauses)} ORDER BY day DESC, report_id LIMIT $limit`,
                )
                .all({...params, $limit: exportLimit + 1});
            const truncated = rows.length > exportLimit;
            if (truncated) rows.pop();
            const total = truncated
                ? Math.max(db.query<{count: number}, [Record<string, string | number>]>(`SELECT count(*) AS count FROM feedback_issue${where(clauses)}`).get(params)!.count, exportLimit + 1)
                : rows.length;
            return {rows, total, truncated, limit: exportLimit};
        },

        removeReport: (reportId: string): boolean =>
            immediate(() => {
                const removed = q.deleteIssue.get({$id: reportId});
                if (removed === null) return false;
                q.addUsage.run({$kind: "issue", $rows: -1, $bytes: -removed.bytes});
                return true;
            }),

        /**
         * 按筛选批量删除，回实删份数（输出 22）。筛选至少一项由调用方保证。
         *
         * 分块：每块一个同步事务（删这一块的行，同一个事务里减用量），块与块之间 `await` 让出事件循环。`bun:sqlite` 是同步的，
         * 一个事务删十万行会把整个站点进程（账号、统计、同一模块的收件）停上几秒；分块之后别的请求在块间照常被服务。
         * 代价是不再原子：进程在中途停下时已提交的块不回滚，用量与剩下的行始终对得上，管理员再点一次删完。块与块之间新记入
         * 的、也符合筛选的报告会被后面的块一并删掉并计入返回的份数，所以实删份数可能比点之前的 `total` 多。
         */
        removeReports: async (filter: ReportFilter): Promise<number> => {
            const {clauses, params} = reportClauses(filter);
            const deleteChunk = db.query<{bytes: number}, [Record<string, string | number>]>(
                `DELETE FROM feedback_issue WHERE report_id IN (SELECT report_id FROM feedback_issue${where(clauses)} LIMIT $chunkRows) RETURNING bytes`,
            );
            let deleted = 0;
            for (;;) {
                const removed = immediate(() => {
                    const rows = deleteChunk.all({...params, $chunkRows: deleteChunkRows});
                    if (rows.length > 0) q.addUsage.run({$kind: "issue", $rows: -rows.length, $bytes: -rows.reduce((sum, row) => sum + row.bytes, 0)});
                    return rows.length;
                });
                deleted += removed;
                if (removed < deleteChunkRows) return deleted;
                // 真的让出：宏任务队列里等着的请求先跑，下一块再接着删。
                await new Promise<void>((resolve) => setImmediate(resolve));
            }
        },

        messagesPage: (filter: MessageFilter, anchorDay: number, page: number, pageSize: number): {readonly rows: MessageRow[]; readonly total: number} => {
            const {clauses, params} = messageClauses(filter, anchorDay);
            const rows = db
                .query<MessageRow, [Record<string, string | number>]>(
                    `SELECT message_id, day, category, title, body, contact, environment_json, read FROM feedback_message${where(clauses)} ORDER BY day DESC, message_id LIMIT $limit OFFSET $offset`,
                )
                .all({...params, $limit: pageSize, $offset: (page - 1) * pageSize});
            const total = db.query<{count: number}, [Record<string, string | number>]>(`SELECT count(*) AS count FROM feedback_message${where(clauses)}`).get(params)!.count;
            return {rows, total};
        },

        /** 改已读（输出 23）：不在回 false。 */
        setMessageRead: (messageId: string, read: boolean): boolean =>
            immediate(() => {
                if (q.messageExistsRow.get({$id: messageId}) === null) return false;
                q.setRead.run({$id: messageId, $read: read ? 1 : 0});
                return true;
            }),

        removeMessage: (messageId: string): boolean =>
            immediate(() => {
                const removed = q.deleteMessage.get({$id: messageId});
                if (removed === null) return false;
                q.addUsage.run({$kind: "message", $rows: -1, $bytes: -removed.bytes});
                return true;
            }),

        usage: (): {readonly issues: TableUsage; readonly messages: TableUsage} => {
            const issue = q.usage.get({$kind: "issue"})!;
            const message = q.usage.get({$kind: "message"})!;
            return {
                issues: {...issue, maxRows: limits.issues.maxRows, maxBytes: limits.issues.maxBytes},
                messages: {...message, maxRows: limits.messages.maxRows, maxBytes: limits.messages.maxBytes},
            };
        },
    };
}

export type InboxStore = ReturnType<typeof createInboxStore>;
