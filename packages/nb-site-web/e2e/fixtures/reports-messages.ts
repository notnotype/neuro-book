/**
 * 假接口回答的报告与反馈数据（w00053 t11 计划第 8 节“测试分工”第 3 项）：管理面板“Agent 的报告”“用户反馈”两页要看的几份。
 * 每份用合同类型 `satisfies` 写，形状错了类型检查失败；`reports-messages.e2e.ts` 的第一个用例再用合同的 schema 逐份核对（类型查不出的：
 * 编号与 Profile 的写法、环境里版本号的写法），所以夹具与合同漂移时先在那里失败。
 *
 * 服务端日写死而不相对“现在”算：两页的日期筛选按服务端日（UTC）的字符串比，与日历无关。每次调用得到一份全新的副本，用例改它不会漏进别的用例。
 */

import type {AdminMessageItem, AdminReportItem, UsageResponse} from "@notnotype/nb-site-feedback-contract";

type Environment = AdminReportItem["environment"];

const STABLE_WINDOWS: Environment = {appVersion: "0.9.3", channel: "stable", form: "desktop", os: "windows", locale: "zh-CN"};
const STABLE_MAC: Environment = {appVersion: "0.9.3", channel: "stable", form: "desktop", os: "macos", locale: "zh-CN"};
const CANARY_LINUX: Environment = {appVersion: "0.9.4", channel: "canary", form: "desktop", os: "linux", locale: "en-US"};
const PREVIEW_CLI: Environment = {appVersion: "0.9.2", channel: "preview", form: "cli", os: "linux", locale: "other"};

/** 一份报告的编号：22 个字符，合 `RESPONSE_ID` 的写法。 */
export function reportId(n: number): string {
    return `report-${String(n).padStart(2, "0")}`.padEnd(22, "x");
}

export function messageId(n: number): string {
    return `message-${String(n).padStart(2, "0")}`.padEnd(22, "x");
}

/** 含标签与脚本的简述：页面要当纯文字显示（Spec 输出 24 末句）。 */
export const MARKUP_ISSUE = "<img src=x onerror=\"window.__reportXss = true\"><b>粗体</b>";
export const MARKUP_ID = reportId(1);

/**
 * 十二份报告，按服务端日倒序、同一天按编号：三种工具（`edit_chapter` 五份、`search_canon` 四份、`web_fetch` 三份），三个应用版本。
 * `from`、`to`、`appVersion` 筛出的份数在用例里数。
 */
export function feedbackReports(): AdminReportItem[] {
    return [
        {reportId: MARKUP_ID, day: "2026-12-08", format: 1, tool: "edit_chapter", category: null, issue: MARKUP_ISSUE, errorCode: null, expected: null, steps: null, recentErrors: null, profile: "writer", environment: CANARY_LINUX},
        {
            reportId: reportId(2),
            day: "2026-12-08",
            format: 2,
            tool: "search_canon",
            category: "canon",
            issue: "检索设定时一直转圈，没有结果",
            errorCode: "timeout",
            expected: "应返回匹配的角色与地点条目",
            steps: "1. 打开设定面板\n2. 输入角色名并回车",
            recentErrors: [{tool: "canon.search", code: "timeout", ageSec: 18}],
            profile: "writer",
            environment: STABLE_WINDOWS,
        },
        {reportId: reportId(3), day: "2026-12-07", format: 2, tool: "edit_chapter", category: "tool", issue: "改写后的段落丢了开头的缩进", errorCode: "indent-lost", expected: null, steps: null, recentErrors: null, profile: "editor", environment: STABLE_MAC},
        {reportId: reportId(4), day: "2026-12-06", format: 1, tool: "web_fetch", category: null, issue: "抓取网页时返回了空正文", errorCode: null, expected: null, steps: null, recentErrors: null, profile: "researcher", environment: STABLE_WINDOWS},
        {reportId: reportId(5), day: "2026-12-05", tool: "edit_chapter", issue: "章节编号写成了重复的两个", profile: "writer", environment: STABLE_WINDOWS},
        {reportId: reportId(6), day: "2026-12-04", tool: "search_canon", issue: "同名角色只返回了一个", profile: "writer", environment: STABLE_MAC},
        {reportId: reportId(7), day: "2026-12-03", tool: "edit_chapter", issue: "撤销之后文本没有回到原样", profile: "editor", environment: PREVIEW_CLI},
        {reportId: reportId(8), day: "2026-12-02", tool: "web_fetch", issue: "超时之后没有给出原因", profile: "researcher", environment: PREVIEW_CLI},
        {reportId: reportId(9), day: "2026-12-01", tool: "search_canon", issue: "关键词里有引号时报错", profile: "writer", environment: STABLE_WINDOWS},
        {reportId: reportId(10), day: "2026-11-30", tool: "edit_chapter", issue: "长章节保存很慢", profile: "writer", environment: STABLE_MAC},
        {reportId: reportId(11), day: "2026-11-29", tool: "search_canon", issue: "结果顺序和上次不一样", profile: "writer", environment: CANARY_LINUX},
        {reportId: reportId(12), day: "2026-11-28", tool: "web_fetch", issue: "重定向后丢了查询串", profile: "researcher", environment: STABLE_WINDOWS},
    ] satisfies AdminReportItem[];
}

/** 五份反馈：三个类别各有；有的没留联系方式、没附环境；两份已读。 */
export function feedbackMessages(): AdminMessageItem[] {
    return [
        {
            messageId: messageId(1),
            day: "2026-12-08",
            category: "problem",
            title: "导出之后图片丢了",
            body: "导出成 Markdown 之后，章节里的插图都没有了。\n第二行：我用的是桌面版。",
            contact: "Alice@Example.com",
            environment: STABLE_WINDOWS,
            read: false,
        },
        {
            messageId: messageId(2),
            day: "2026-12-07",
            category: "suggestion",
            title: "希望能按角色筛选伏笔",
            body: "伏笔列表太长，想按相关角色筛一下。",
            contact: "bob-writes",
            environment: STABLE_MAC,
            read: false,
        },
        {
            messageId: messageId(3),
            day: "2026-12-05",
            category: "other",
            title: "<script>window.__messageXss = true</script>谢谢",
            body: "用了一个月，<b>很喜欢</b>。",
            contact: null,
            environment: null,
            read: true,
        },
        {
            messageId: messageId(4),
            day: "2026-12-03",
            category: "problem",
            title: "暗色主题下按钮看不清",
            body: "设置页里的次要按钮在暗色主题下对比度太低。",
            contact: "carol@example.org",
            environment: CANARY_LINUX,
            read: true,
        },
        {
            messageId: messageId(5),
            day: "2026-12-01",
            category: "suggestion",
            title: "导入旧作品时给个进度",
            body: "导入几十万字时界面像卡住了。",
            contact: null,
            environment: PREVIEW_CLI,
            read: false,
        },
    ] satisfies AdminMessageItem[];
}

/** 两张表的上限（`NB_SITE_FEEDBACK_*_MAX_*` 的缺省）。 */
export const TABLE_LIMITS = {
    issues: {maxRows: 100_000, maxBytes: 200 * 1_048_576},
    messages: {maxRows: 20_000, maxBytes: 100 * 1_048_576},
} as const satisfies Record<keyof UsageResponse, {maxRows: number; maxBytes: number}>;
