/**
 * Agent 报告的纯文本序列化（`/admin/reports` 的详情复制与按筛选导出）。
 *
 * 报告里的 `issue` 与 `tool` 来自上报端，可能含任意标点、换行或反引号：Markdown 导出用动态长度的反引号围栏（始终长于原文中
 * 最长的连续反引号），标题与元信息中的不可信文本统一经 CommonMark 行内代码包裹，保证原样保留用户报告文字而不破坏外层文档结构。
 */

import type {AdminReportItem} from "@notnotype/nb-site-feedback-contract/constants";

import type {ReportSummaryQuery} from "../../../http/feedback-admin";

export type ReportExportFormat = "markdown" | "json";

export interface ReportExportPayload {
    readonly exportedAt: string;
    readonly filter: ReportSummaryQuery;
    readonly items: readonly AdminReportItem[];
    readonly total: number;
    readonly truncated: boolean;
    readonly limit: number;
}

/** 找出文字中最长连续反引号的长度，用于构造不会被原文打断的围栏或行内代码边界。 */
function maxBacktickRun(text: string): number {
    let max = 0;
    for (const match of text.matchAll(/`+/gu)) {
        if (match[0].length > max) max = match[0].length;
    }
    return max;
}

/** 按 CommonMark 行内代码规则包裹单行元信息，将意外换行压成空格。 */
function inlineCode(value: string): string {
    const singleLine = value.replace(/[\r\n]+/gu, " ");
    const ticks = "`".repeat(maxBacktickRun(singleLine) + 1);
    // CommonMark 仅在非全空格且首尾均为单个空格时才会剥离首尾空格；全空格串不需要额外补空格。
    const needsPad = singleLine.startsWith("`") || singleLine.endsWith("`") || (singleLine.startsWith(" ") && singleLine.endsWith(" ") && singleLine.trim() !== "");
    return needsPad ? `${ticks} ${singleLine} ${ticks}` : `${ticks}${singleLine}${ticks}`;
}

/** 将多行原文包进纯文本围栏代码块，保证原文中的任意反引号序列不被截断。 */
function fencedText(value: string): string {
    const fence = "`".repeat(Math.max(3, maxBacktickRun(value) + 1));
    return `${fence}text\n${value}\n${fence}`;
}

function formatEnvironmentLine(environment: AdminReportItem["environment"]): string {
    return `应用版本 ${inlineCode(environment.appVersion)}，渠道 ${inlineCode(environment.channel)}，形态 ${inlineCode(environment.form)}，系统 ${inlineCode(environment.os)}，语言 ${inlineCode(environment.locale)}`;
}

function formatFilterSummary(filter: ReportSummaryQuery): string {
    const parts: string[] = [];
    if (filter.tool !== undefined) parts.push(`工具 ${inlineCode(filter.tool)}`);
    if (filter.category !== undefined) parts.push(`类别 ${inlineCode(filter.category)}`);
    if (filter.appVersion !== undefined) parts.push(`应用版本 ${inlineCode(filter.appVersion)}`);
    if (filter.from !== undefined && filter.to !== undefined) parts.push(`服务端日 ${inlineCode(filter.from)} 到 ${inlineCode(filter.to)}`);
    else if (filter.from !== undefined) parts.push(`服务端日 ${inlineCode(filter.from)} 起`);
    else if (filter.to !== undefined) parts.push(`服务端日 ${inlineCode(filter.to)} 止`);
    return parts.length === 0 ? "无（全部）" : parts.join("、");
}

/** 单条报告的元信息与原文主体（单条摘要与批量 Markdown 导出共用，兼容 format: 1 与 format: 2）。 */
export function formatReportSectionLines(report: AdminReportItem): string[] {
    const lines: string[] = [
        `- 报告编号：${inlineCode(report.reportId)}`,
        `- 服务端日（UTC）：${inlineCode(report.day)}`,
        ...(report.format === undefined ? [] : [`- 格式版本：${inlineCode(`v${String(report.format)}`)}`]),
        `- 工具：${inlineCode(report.tool)}`,
        ...(report.category === undefined || report.category === null ? [] : [`- 问题类别：${inlineCode(report.category)}`]),
        ...(report.errorCode === undefined || report.errorCode === null || report.errorCode === "" ? [] : [`- 错误码：${inlineCode(report.errorCode)}`]),
        `- Profile：${inlineCode(report.profile)}`,
        `- 环境：${formatEnvironmentLine(report.environment)}`,
        "",
        fencedText(report.issue),
    ];
    if (report.steps !== undefined && report.steps !== null && report.steps !== "") {
        lines.push("", "#### 复现步骤", "", fencedText(report.steps));
    }
    if (report.expected !== undefined && report.expected !== null && report.expected !== "") {
        lines.push("", "#### 预期行为", "", fencedText(report.expected));
    }
    if (report.recentErrors !== undefined && report.recentErrors !== null && report.recentErrors.length > 0) {
        lines.push(
            "",
            "#### 近期失败工具",
            "",
            ...report.recentErrors.map((entry) => `- ${inlineCode(entry.tool)} · ${inlineCode(entry.code)}（${String(entry.ageSec)} 秒前）`),
        );
    }
    return lines;
}

/** 单条报告的 Markdown 摘要：结构清晰，可直接粘贴给 Agent 排查。 */
export function formatReportMarkdown(report: AdminReportItem): string {
    return [`### Agent 报告：${inlineCode(report.tool)}（${report.day}）`, "", ...formatReportSectionLines(report)].join("\n");
}

/** 单条报告的原始 JSON（2 空格缩进）。 */
export function formatReportJson(report: AdminReportItem): string {
    return JSON.stringify(report, null, 2);
}

/** 按筛选导出的 Markdown 文档（含导出时间、筛选条件、总数、截断说明与全部条目原文）。 */
export function formatReportsExportMarkdown(payload: ReportExportPayload): string {
    const header = [
        "# NeuroBook Agent 报告导出",
        "",
        `- 导出时间（UTC）：${inlineCode(payload.exportedAt)}`,
        `- 筛选条件：${formatFilterSummary(payload.filter)}`,
        `- 命中总条数：${payload.total}（本文件包含 ${payload.items.length} 条）`,
        ...(payload.truncated ? [`- 截断说明：超过单次导出上限 ${payload.limit} 条，仅导出按服务端日倒序的前 ${payload.items.length} 条，请缩小筛选范围导出其余。`] : []),
    ];

    const sections = payload.items.map((report, index) => [`## ${index + 1}. [${report.day}] ${inlineCode(report.tool)}`, "", ...formatReportSectionLines(report)].join("\n"));

    return `${[...header, ...sections].join("\n\n")}\n`;
}

/** 按筛选导出的 JSON 文档。 */
export function formatReportsExportJson(payload: ReportExportPayload): string {
    return `${JSON.stringify(
        {
            exportedAt: payload.exportedAt,
            filters: payload.filter,
            total: payload.total,
            count: payload.items.length,
            truncated: payload.truncated,
            limit: payload.limit,
            reports: payload.items,
        },
        null,
        2,
    )}\n`;
}

/** 按当前 UTC 日期生成导出文件名：`nb-agent-reports-YYYY-MM-DD.md` 或 `.json`。 */
export function exportFilename(format: ReportExportFormat, nowMs: number): string {
    const day = new Date(nowMs).toISOString().slice(0, 10);
    return `nb-agent-reports-${day}.${format === "json" ? "json" : "md"}`;
}
