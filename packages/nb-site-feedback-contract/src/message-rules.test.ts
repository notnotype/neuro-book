/**
 * 报告与反馈的格式规则（`./message-rules`）对着 Spec 逐条核对：protocol 的报告表、反馈表与输出 14、17，
 * messages.md 与 issue-reports.md 的输入一节（应用一侧的草稿规则）。期望值照 Spec 手写。
 */

import {describe, expect, it} from "bun:test";

import {ISSUE_BATCH_V2, ISSUE_CATEGORIES, ISSUE_MAX_BYTES} from "./limits";
import {issueBatchShape, issueDraftIssue, issueReportIssues, messageDraftIssue, messageIssues} from "./message-rules";
import type {Issue} from "./rules";

const ENVIRONMENT = {appVersion: "0.19.0", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"};
const REPORT = {reportId: "r".repeat(22), tool: "canon_read", issue: "返回的版本与说明对不上", profile: "nbook.main", environment: ENVIRONMENT};
const REPORT_V2 = {
    ...REPORT,
    category: "canon" as const,
    errorCode: "version-mismatch",
    expected: "返回最新修订版本",
    steps: "1. 读取条目\n2. 对比返回值与说明",
    recentErrors: [{tool: "canon.chapters", code: "not-found", ageSec: 12}],
};
const MESSAGE = {format: 1, messageId: "m".repeat(22), category: "problem", title: "标题", body: "正文"};

function list(issues: Issue[]): string[] {
    return issues.map((issue) => `${issue.path}:${issue.reason}`);
}

describe("报告整批的外壳（protocol 输出 14）", () => {
    it("合格：format 1 至多 16 份，format 2 至多 6 份", () => {
        expect(issueBatchShape({format: 1, reports: [REPORT]})).toBeNull();
        expect(issueBatchShape({format: 1, reports: Array.from({length: 16}, () => REPORT)})).toBeNull();
        expect(issueBatchShape({format: 2, reports: [REPORT_V2]})).toBeNull();
        expect(issueBatchShape({format: 2, reports: Array.from({length: ISSUE_BATCH_V2.max}, () => REPORT_V2)})).toBeNull();
    });

    it("请求体不是对象时路径为空串（field 为 null）", () => {
        for (const body of [null, [], "x", 1]) expect(issueBatchShape(body)).toEqual({path: "", reason: "type"});
    });

    it.each([
        ["format 缺", {reports: [REPORT]}, "format"],
        ["format 不是认识的版本", {format: 3, reports: [REPORT]}, "format"],
        ["format 不是数字", {format: "1", reports: [REPORT]}, "format"],
        ["reports 缺", {format: 1}, "reports"],
        ["reports 不是数组", {format: 1, reports: {}}, "reports"],
        ["reports 为空", {format: 1, reports: []}, "reports"],
        ["format 1 的 reports 17 项", {format: 1, reports: Array.from({length: 17}, () => REPORT)}, "reports"],
        ["format 2 的 reports 7 项", {format: 2, reports: Array.from({length: ISSUE_BATCH_V2.max + 1}, () => REPORT_V2)}, "reports"],
        ["外壳有不认识的字段", {format: 1, reports: [REPORT], extra: 1}, "extra"],
    ])("%s", (_name, body, field) => {
        expect(issueBatchShape(body)?.path).toBe(field);
    });
});

describe("一份报告（protocol 报告表）", () => {
    it("合格", () => {
        expect(issueReportIssues(REPORT, "reports.0")).toEqual([]);
    });

    it("边界：工具 64 个码点、简述 500 个四字节码点合格；65、501 不合格；空串不合格", () => {
        expect(issueReportIssues({...REPORT, tool: "x".repeat(64), issue: "𝄞".repeat(500)})).toEqual([]);
        expect(list(issueReportIssues({...REPORT, tool: "x".repeat(65)}))).toEqual(["tool:too_long"]);
        expect(list(issueReportIssues({...REPORT, issue: "𝄞".repeat(501)}))).toEqual(["issue:too_long"]);
        expect(list(issueReportIssues({...REPORT, tool: "", issue: ""}))).toEqual(["tool:too_short", "issue:too_short"]);
    });

    it("字符串要是合格的 Unicode（落单的代理码点不收）", () => {
        expect(list(issueReportIssues({...REPORT, issue: "ab\uD800"}))).toEqual(["issue:ill_formed"]);
    });

    it("编号、profile 的写法", () => {
        expect(list(issueReportIssues({...REPORT, reportId: "短"}))).toEqual(["reportId:pattern"]);
        expect(list(issueReportIssues({...REPORT, profile: "User.Main"}))).toEqual(["profile:pattern"]);
        expect(issueReportIssues({...REPORT, profile: "a".repeat(64)})).toEqual([]);
        expect(list(issueReportIssues({...REPORT, profile: "a".repeat(65)}))).toEqual(["profile:pattern"]);
    });

    it("环境必填，字段写法同答卷", () => {
        expect(list(issueReportIssues({...REPORT, environment: undefined}))).toEqual(["environment:missing"]);
        expect(list(issueReportIssues({...REPORT, environment: {...ENVIRONMENT, os: "beos"}}, "reports.2"))).toEqual(["reports.2.environment.os:pattern"]);
    });

    it("多余的键、缺的键各报一处，路径带前缀", () => {
        expect(list(issueReportIssues({...REPORT, extra: 1, tool: undefined}, "reports.1"))).toEqual(["reports.1.extra:unknown_field", "reports.1.tool:missing"]);
    });

    it("format 1 拒收 format 2 才有的字段（严格向后兼容）", () => {
        expect(list(issueReportIssues(REPORT_V2, "reports.0", 1))).toContain("reports.0.category:unknown_field");
    });
});

describe("一份 format 2 报告（protocol 报告表与输出 23）", () => {
    it("合格：仅必填项、或带全量可选结构化字段", () => {
        expect(issueReportIssues({...REPORT, category: "tool"}, "reports.0", 2)).toEqual([]);
        expect(issueReportIssues(REPORT_V2, "reports.0", 2)).toEqual([]);
        for (const category of ISSUE_CATEGORIES) expect(issueReportIssues({...REPORT, category}, "reports.0", 2)).toEqual([]);
    });

    it("category 必填且只在 9 项枚举内", () => {
        expect(list(issueReportIssues(REPORT, "reports.0", 2))).toEqual(["reports.0.category:missing"]);
        expect(list(issueReportIssues({...REPORT, category: "unknown"}, "reports.0", 2))).toEqual(["reports.0.category:pattern"]);
        expect(list(issueReportIssues({...REPORT, category: 1}, "reports.0", 2))).toEqual(["reports.0.category:type"]);
    });

    it("边界：issue 2000、errorCode 64、expected 500、steps 800 个四字节码点合格，多一个不合格，空串不合格", () => {
        expect(issueReportIssues({
            ...REPORT,
            category: "tool",
            issue: "𝄞".repeat(2000),
            errorCode: "𝄞".repeat(64),
            expected: "𝄞".repeat(500),
            steps: "𝄞".repeat(800),
            recentErrors: Array.from({length: 5}, () => ({tool: "𝄞".repeat(64), code: "𝄞".repeat(64), ageSec: 86400})),
        }, "reports.0", 2)).toEqual([]);
        expect(list(issueReportIssues({...REPORT, category: "tool", issue: "𝄞".repeat(2001)}, "reports.0", 2))).toEqual(["reports.0.issue:too_long"]);
        expect(list(issueReportIssues({...REPORT, category: "tool", errorCode: "x".repeat(65)}, "reports.0", 2))).toEqual(["reports.0.errorCode:too_long"]);
        expect(list(issueReportIssues({...REPORT, category: "tool", expected: "x".repeat(501)}, "reports.0", 2))).toEqual(["reports.0.expected:too_long"]);
        expect(list(issueReportIssues({...REPORT, category: "tool", steps: "x".repeat(801)}, "reports.0", 2))).toEqual(["reports.0.steps:too_long"]);
        expect(list(issueReportIssues({...REPORT, category: "tool", errorCode: "", expected: "", steps: ""}, "reports.0", 2))).toEqual([
            "reports.0.errorCode:too_short",
            "reports.0.expected:too_short",
            "reports.0.steps:too_short",
        ]);
    });

    it("recentErrors 校验：0 到 5 项、字段完整、ageSec 为 0..86400 整数、拒收多余键", () => {
        expect(issueReportIssues({...REPORT, category: "tool", recentErrors: []}, "reports.0", 2)).toEqual([]);
        expect(list(issueReportIssues({...REPORT, category: "tool", recentErrors: "bad"}, "reports.0", 2))).toEqual(["reports.0.recentErrors:type"]);
        expect(list(issueReportIssues({...REPORT, category: "tool", recentErrors: Array.from({length: 6}, () => ({tool: "read", code: "err", ageSec: 0}))}, "reports.0", 2))).toEqual([
            "reports.0.recentErrors:out_of_range",
        ]);
        expect(list(issueReportIssues({...REPORT, category: "tool", recentErrors: [{tool: "read", code: "err", ageSec: -1, args: "leak"}]}, "reports.0", 2))).toEqual([
            "reports.0.recentErrors.0.args:unknown_field",
            "reports.0.recentErrors.0.ageSec:out_of_range",
        ]);
        expect(list(issueReportIssues({...REPORT, category: "tool", recentErrors: [{tool: "read", code: "err", ageSec: 1.5}]}, "reports.0", 2))).toEqual([
            "reports.0.recentErrors.0.ageSec:type",
        ]);
        expect(list(issueReportIssues({...REPORT, category: "tool", recentErrors: [{tool: "read", code: "err", ageSec: 86401}]}, "reports.0", 2))).toEqual([
            "reports.0.recentErrors.0.ageSec:out_of_range",
        ]);
    });

    it("装得下（protocol 输出 23）：最坏 3 字节汉字与 4 字节码点写满一整批（6 份），紧凑 UTF-8 JSON 均严格小于 ISSUE_MAX_BYTES（128 KiB）", () => {
        const makeMax = (char: string) => ({
            reportId: "r".repeat(64),
            tool: char.repeat(64),
            issue: char.repeat(2000),
            category: "provider" as const,
            errorCode: char.repeat(64),
            expected: char.repeat(500),
            steps: char.repeat(800),
            recentErrors: Array.from({length: 5}, () => ({tool: char.repeat(64), code: char.repeat(64), ageSec: 86400})),
            profile: "a".repeat(64),
            environment: {appVersion: "1.2.3-canary.1234567890123456789", channel: "preview" as const, form: "desktop" as const, os: "windows" as const, locale: "zh-CN" as const},
        });
        for (const char of ["汉", "𝄞"]) {
            const batch = {format: 2 as const, reports: Array.from({length: ISSUE_BATCH_V2.max}, () => makeMax(char))};
            expect(issueBatchShape(batch)).toBeNull();
            for (const [index, item] of batch.reports.entries()) expect(issueReportIssues(item, `reports.${index}`, 2)).toEqual([]);
            const bytes = Buffer.byteLength(JSON.stringify(batch), "utf8");
            expect(bytes).toBeLessThan(ISSUE_MAX_BYTES);
        }
    });
});

describe("一份反馈（protocol 反馈表、输出 17）", () => {
    it("合格：联系方式与环境可省", () => {
        expect(messageIssues(MESSAGE)).toEqual([]);
        expect(messageIssues({...MESSAGE, contact: "a@b.cc", environment: ENVIRONMENT})).toEqual([]);
    });

    it("请求体不是对象时路径为空串；format 不认识时只报 format", () => {
        expect(list(messageIssues(null))).toEqual([":type"]);
        expect(list(messageIssues({...MESSAGE, format: 2}))).toEqual(["format:out_of_range"]);
        expect(list(messageIssues({...MESSAGE, format: undefined}))).toEqual(["format:missing"]);
    });

    it("类别只有三个", () => {
        for (const category of ["problem", "suggestion", "other"]) expect(messageIssues({...MESSAGE, category})).toEqual([]);
        expect(list(messageIssues({...MESSAGE, category: "praise"}))).toEqual(["category:pattern"]);
    });

    it("边界：标题 100、正文 5000 个四字节码点合格，多一个不合格，空串不合格，联系方式 200", () => {
        expect(messageIssues({...MESSAGE, title: "𝄞".repeat(100), body: "𝄞".repeat(5000), contact: "x".repeat(200)})).toEqual([]);
        expect(list(messageIssues({...MESSAGE, title: "x".repeat(101)}))).toEqual(["title:too_long"]);
        expect(list(messageIssues({...MESSAGE, body: "x".repeat(5001)}))).toEqual(["body:too_long"]);
        expect(list(messageIssues({...MESSAGE, contact: "x".repeat(201)}))).toEqual(["contact:too_long"]);
        expect(list(messageIssues({...MESSAGE, title: "", body: "", contact: ""}))).toEqual(["title:too_short", "body:too_short", "contact:too_short"]);
    });

    it("多余的键、环境写法", () => {
        expect(list(messageIssues({...MESSAGE, extra: 1}))).toEqual(["extra:unknown_field"]);
        expect(list(messageIssues({...MESSAGE, environment: {...ENVIRONMENT, channel: "nightly"}}))).toEqual(["environment.channel:pattern"]);
    });
});

describe("应用一侧判草稿（messages.md 输入一节）", () => {
    const draft = {title: "标题", body: "正文", contact: ""};

    it("合格：联系方式可以是空", () => {
        expect(messageDraftIssue(draft)).toBeNull();
    });

    it("码点数按去掉首尾空白后算：上限处加空白仍合格", () => {
        expect(messageDraftIssue({...draft, title: `  ${"x".repeat(100)}\n`})).toBeNull();
        expect(messageDraftIssue({...draft, title: "x".repeat(101)})).toEqual({field: "title", reason: "too_long"});
        expect(messageDraftIssue({...draft, body: "𝄞".repeat(5000)})).toBeNull();
    });

    it("空白算空：标题与正文必填，联系方式不必", () => {
        expect(messageDraftIssue({...draft, title: "  \n"})).toEqual({field: "title", reason: "required"});
        expect(messageDraftIssue({...draft, body: ""})).toEqual({field: "body", reason: "required"});
        expect(messageDraftIssue({...draft, contact: "   "})).toBeNull();
    });

    it("控制字符：标题与联系方式一个都不许，正文只许换行与制表", () => {
        expect(messageDraftIssue({...draft, body: "第一行\n\t第二行"})).toBeNull();
        expect(messageDraftIssue({...draft, body: "a\u0007b"})).toEqual({field: "body", reason: "control"});
        expect(messageDraftIssue({...draft, title: "a\nb"})).toEqual({field: "title", reason: "control"});
        expect(messageDraftIssue({...draft, contact: "a\tb"})).toEqual({field: "contact", reason: "control"});
    });

    it("先后：标题、正文、联系方式；落单代理码点算 ill_formed", () => {
        expect(messageDraftIssue({title: "", body: "", contact: "x".repeat(201)})).toEqual({field: "title", reason: "required"});
        expect(messageDraftIssue({...draft, body: "a\uDC00"})).toEqual({field: "body", reason: "ill_formed"});
    });
});

describe("应用一侧判报告的字段（issue-reports.md 输入一节）", () => {
    it("tool 1..64、category 9 项枚举、issue 1..2000、可选 errorCode 64 / expected 500 / steps 800（按去掉首尾空白后的码点算）", () => {
        expect(issueDraftIssue({tool: "canon_read", category: "canon", issue: "对不上"})).toBeNull();
        expect(issueDraftIssue({
            tool: ` ${"x".repeat(64)} `,
            category: "tool",
            issue: ` ${"𝄞".repeat(2000)} `,
            errorCode: ` ${"e".repeat(64)} `,
            expected: ` ${"𝄞".repeat(500)} `,
            steps: ` ${"𝄞".repeat(800)} `,
        })).toBeNull();
        expect(issueDraftIssue({tool: "t", category: "other", issue: "x", errorCode: "  ", expected: "", steps: "\n"})).toBeNull();
        expect(issueDraftIssue({tool: "x".repeat(65), category: "tool", issue: "a"})).toBe("invalid-tool");
        expect(issueDraftIssue({tool: "  ", category: "tool", issue: "a"})).toBe("invalid-tool");
        expect(issueDraftIssue({tool: "t", category: "bad", issue: "a"})).toBe("invalid-category");
        expect(issueDraftIssue({tool: "t", category: "tool", issue: "x".repeat(2001)})).toBe("invalid-issue");
        expect(issueDraftIssue({tool: "t", category: "tool", issue: " \n "})).toBe("invalid-issue");
        expect(issueDraftIssue({tool: "t", category: "tool", issue: "a", errorCode: "x".repeat(65)})).toBe("invalid-error-code");
        expect(issueDraftIssue({tool: "t", category: "tool", issue: "a", expected: "x".repeat(501)})).toBe("invalid-expected");
        expect(issueDraftIssue({tool: "t", category: "tool", issue: "a", steps: "x".repeat(801)})).toBe("invalid-steps");
        expect(issueDraftIssue({tool: "t", category: "tool", issue: "a", steps: "\uD800"})).toBe("invalid-steps");
    });
});
