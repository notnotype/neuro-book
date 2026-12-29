/**
 * 组件测试里“Agent 的报告”与“用户反馈”两页的数据，与一个按内存里的报告和反馈回答的假接口（`inboxHandlers`）。类型都取反馈合同包，
 * 写错形状类型检查不过。浏览器场景另有一份（`e2e/fixtures` 与 `e2e/fake-api.ts`），两边各自准备数据，页面不导入任何一份。
 *
 * 假接口照 `site.feedback` 的接口表：列表按服务端日倒序、同一天按编号排，筛选项都是精确匹配（联系方式是包含，不分大小写），
 * 汇总按份数倒序，批量删除没有筛选项时回 `validation_failed` 并且不删，删除之后份数与用量跟着变。只做页面用得到的部分。
 *
 * 只给测试导入；产品代码不导入它，所以不进构建产物。
 */

import {FEEDBACK_ADMIN_PATHS, FEEDBACK_API_PREFIX, REPORT_EXPORT_LIMIT} from "@notnotype/nb-site-feedback-contract/constants";
import type {
    AdminMessageItem,
    AdminReportItem,
    DeleteReportsRequest,
    MessageListResponse,
    ReportExportResponse,
    ReportListResponse,
    ReportSummary,
    UsageResponse,
} from "@notnotype/nb-site-feedback-contract/constants";

import type {Handler} from "./site-harness";

const at = (template: string, params: Readonly<Record<string, string>> = {}): string =>
    `${FEEDBACK_API_PREFIX}${template.replace(/:(\w+)/gu, (_match, name: string) => params[name] ?? "")}`;

export const INBOX_URLS = {
    reports: at(FEEDBACK_ADMIN_PATHS.reports),
    reportsSummary: at(FEEDBACK_ADMIN_PATHS.reportsSummary),
    reportsExport: at(FEEDBACK_ADMIN_PATHS.reportsExport),
    reportsDelete: at(FEEDBACK_ADMIN_PATHS.reportsDelete),
    report: (reportId: string) => at(FEEDBACK_ADMIN_PATHS.report, {reportId}),
    messages: at(FEEDBACK_ADMIN_PATHS.messages),
    message: (messageId: string) => at(FEEDBACK_ADMIN_PATHS.message, {messageId}),
    usage: at(FEEDBACK_ADMIN_PATHS.usage),
} as const;

/** 用例里服务端回的基准（服务端日的写法，前缀 `d`）。 */
const ANCHOR = "d20261126";

export function report(index: number, overrides: Partial<AdminReportItem> = {}): AdminReportItem {
    return {
        reportId: `report-${String(index).padStart(3, "0")}`,
        day: "2026-11-20",
        tool: "read_file",
        issue: `第 ${index} 份报告：工具没有按说明工作`,
        profile: "default",
        environment: {appVersion: "1.2.3", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"},
        ...overrides,
    };
}

export function message(index: number, overrides: Partial<AdminMessageItem> = {}): AdminMessageItem {
    return {
        messageId: `message-${String(index).padStart(3, "0")}`,
        day: "2026-11-20",
        category: "problem",
        title: `第 ${index} 份反馈`,
        body: `第 ${index} 份反馈的正文`,
        contact: null,
        environment: null,
        read: false,
        ...overrides,
    };
}

/** 假接口背后的数据。用例可以直接改它（再点一次翻页或重取就看得到）。 */
export interface InboxServer {
    reports: AdminReportItem[];
    messages: AdminMessageItem[];
    maxRows?: number;
    maxBytes?: number;
    /** 覆盖单次导出报告的上限，用于测试超上限截断提示。 */
    exportLimit?: number;
}

function pageOf<Item>(items: readonly Item[], query: URLSearchParams): {items: Item[]; total: number; page: number; pageSize: number; anchor: string} {
    const page = Number(query.get("page") ?? "1");
    const pageSize = Number(query.get("pageSize") ?? "20");
    return {items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pageSize, anchor: ANCHOR};
}

const newestFirst = <Item extends {readonly day: string}>(items: readonly Item[], idOf: (item: Item) => string): Item[] =>
    [...items].sort((a, b) => (a.day === b.day ? idOf(a).localeCompare(idOf(b)) : b.day.localeCompare(a.day)));

type ReportFilter = Pick<DeleteReportsRequest, "tool" | "category" | "appVersion" | "from" | "to">;

function reportMatches(item: AdminReportItem, filter: ReportFilter): boolean {
    return (
        (filter.tool === undefined || item.tool === filter.tool) &&
        (filter.category === undefined || item.category === filter.category) &&
        (filter.appVersion === undefined || item.environment.appVersion === filter.appVersion) &&
        (filter.from === undefined || item.day >= filter.from) &&
        (filter.to === undefined || item.day <= filter.to)
    );
}

function filterOf(query: URLSearchParams): ReportFilter {
    const pick = (name: string): string | undefined => query.get(name) ?? undefined;
    const tool = pick("tool");
    const category = pick("category") as ReportFilter["category"];
    const appVersion = pick("appVersion");
    const from = pick("from");
    const to = pick("to");
    return {
        ...(tool === undefined ? {} : {tool}),
        ...(category === undefined ? {} : {category}),
        ...(appVersion === undefined ? {} : {appVersion}),
        ...(from === undefined ? {} : {from}),
        ...(to === undefined ? {} : {to}),
    };
}

const bytesOf = (items: readonly unknown[]): number => items.reduce<number>((sum, item) => sum + JSON.stringify(item).length, 0);

const gone = (): Response => Response.json({error: {code: "not_found"}}, {status: 404});

/**
 * 按 `server` 里的报告与反馈回答的处理器。报告与反馈的单份删除、改已读的键按建的时候有的那些份登记；之后加进 `server` 的份要自己补键。
 * 用例可以在展开之后覆盖其中某个键（让它失败、先不回答）。
 */
export function inboxHandlers(server: InboxServer): Record<string, Handler> {
    const handlers: Record<string, Handler> = {
        [`GET ${INBOX_URLS.reports}`]: (_body, _server, query) => {
            const filter = filterOf(query);
            return Response.json(pageOf(newestFirst(server.reports.filter((item) => reportMatches(item, filter)), (item) => item.reportId), query) satisfies ReportListResponse);
        },
        [`GET ${INBOX_URLS.reportsSummary}`]: (_body, _server, query) => {
            const filter = filterOf(query);
            const counts = new Map<string, number>();
            for (const item of server.reports) if (reportMatches(item, filter)) counts.set(item.tool, (counts.get(item.tool) ?? 0) + 1);
            const tools = [...counts].map(([tool, count]) => ({tool, count})).sort((a, b) => b.count - a.count || a.tool.localeCompare(b.tool));
            return Response.json({tools} satisfies ReportSummary);
        },
        [`GET ${INBOX_URLS.reportsExport}`]: (_body, _server, query) => {
            const filter = filterOf(query);
            const matching = newestFirst(server.reports.filter((item) => reportMatches(item, filter)), (item) => item.reportId);
            const limit = server.exportLimit ?? REPORT_EXPORT_LIMIT;
            const items = matching.slice(0, limit);
            return Response.json({items, total: matching.length, truncated: matching.length > limit, limit} satisfies ReportExportResponse);
        },
        [`POST ${INBOX_URLS.reportsDelete}`]: (body) => {
            const filter = (body ?? {}) as ReportFilter;
            if (Object.keys(filter).length === 0) return Response.json({error: {code: "validation_failed", fields: []}}, {status: 400});
            const before = server.reports.length;
            server.reports = server.reports.filter((item) => !reportMatches(item, filter));
            return Response.json({deleted: before - server.reports.length});
        },
        [`GET ${INBOX_URLS.messages}`]: (_body, _server, query) => {
            const category = query.get("category");
            const from = query.get("from");
            const to = query.get("to");
            const contact = query.get("contact")?.toLowerCase();
            const unread = query.get("unread") === "true";
            const matching = server.messages.filter(
                (item) =>
                    (category === null || item.category === category) &&
                    (from === null || item.day >= from) &&
                    (to === null || item.day <= to) &&
                    (contact === undefined || (item.contact ?? "").toLowerCase().includes(contact)) &&
                    (!unread || !item.read),
            );
            return Response.json(pageOf(newestFirst(matching, (item) => item.messageId), query) satisfies MessageListResponse);
        },
        [`GET ${INBOX_URLS.usage}`]: () =>
            Response.json({
                issues: {rows: server.reports.length, bytes: bytesOf(server.reports), maxRows: server.maxRows ?? 100_000, maxBytes: server.maxBytes ?? 200 * 1024 * 1024},
                messages: {rows: server.messages.length, bytes: bytesOf(server.messages), maxRows: 20_000, maxBytes: 100 * 1024 * 1024},
            } satisfies UsageResponse),
    };
    for (const item of server.reports) {
        handlers[`DELETE ${INBOX_URLS.report(item.reportId)}`] = () => {
            const index = server.reports.findIndex((entry) => entry.reportId === item.reportId);
            if (index < 0) return gone();
            server.reports.splice(index, 1);
            return Response.json({});
        };
    }
    for (const item of server.messages) {
        handlers[`PATCH ${INBOX_URLS.message(item.messageId)}`] = (body) => {
            const index = server.messages.findIndex((entry) => entry.messageId === item.messageId);
            if (index < 0) return gone();
            server.messages[index] = {...server.messages[index]!, read: (body as {read: boolean}).read};
            return Response.json({});
        };
        handlers[`DELETE ${INBOX_URLS.message(item.messageId)}`] = () => {
            const index = server.messages.findIndex((entry) => entry.messageId === item.messageId);
            if (index < 0) return gone();
            server.messages.splice(index, 1);
            return Response.json({});
        };
    }
    return handlers;
}
