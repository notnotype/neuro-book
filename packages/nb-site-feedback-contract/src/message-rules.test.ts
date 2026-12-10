/**
 * 报告与反馈的格式规则（`./message-rules`）对着 Spec 逐条核对：protocol 的报告表、反馈表与输出 14、17，
 * messages.md 与 issue-reports.md 的输入一节（应用一侧的草稿规则）。期望值照 Spec 手写。
 */

import {describe, expect, it} from "bun:test";

import {issueBatchShape, issueDraftIssue, issueReportIssues, messageDraftIssue, messageIssues} from "./message-rules";
import type {Issue} from "./rules";

const ENVIRONMENT = {appVersion: "0.19.0", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"};
const REPORT = {reportId: "r".repeat(22), tool: "canon_read", issue: "返回的版本与说明对不上", profile: "nbook.main", environment: ENVIRONMENT};
const MESSAGE = {format: 1, messageId: "m".repeat(22), category: "problem", title: "标题", body: "正文"};

function list(issues: Issue[]): string[] {
    return issues.map((issue) => `${issue.path}:${issue.reason}`);
}

describe("报告整批的外壳（protocol 输出 14）", () => {
    it("合格", () => {
        expect(issueBatchShape({format: 1, reports: [REPORT]})).toBeNull();
        expect(issueBatchShape({format: 1, reports: Array.from({length: 16}, () => REPORT)})).toBeNull();
    });

    it("请求体不是对象时路径为空串（field 为 null）", () => {
        for (const body of [null, [], "x", 1]) expect(issueBatchShape(body)).toEqual({path: "", reason: "type"});
    });

    it.each([
        ["format 缺", {reports: [REPORT]}, "format"],
        ["format 不是认识的版本", {format: 2, reports: [REPORT]}, "format"],
        ["format 不是数字", {format: "1", reports: [REPORT]}, "format"],
        ["reports 缺", {format: 1}, "reports"],
        ["reports 不是数组", {format: 1, reports: {}}, "reports"],
        ["reports 为空", {format: 1, reports: []}, "reports"],
        ["reports 17 项", {format: 1, reports: Array.from({length: 17}, () => REPORT)}, "reports"],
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

describe("应用一侧判报告的两个字段（issue-reports.md 输入一节）", () => {
    it("工具名 1 到 64 个码点，简述 1 到 500 个码点，都按去掉首尾空白后算", () => {
        expect(issueDraftIssue({tool: "canon_read", issue: "对不上"})).toBeNull();
        expect(issueDraftIssue({tool: ` ${"x".repeat(64)} `, issue: ` ${"𝄞".repeat(500)} `})).toBeNull();
        expect(issueDraftIssue({tool: "x".repeat(65), issue: "a"})).toBe("invalid-tool");
        expect(issueDraftIssue({tool: "  ", issue: "a"})).toBe("invalid-tool");
        expect(issueDraftIssue({tool: "t", issue: "x".repeat(501)})).toBe("invalid-issue");
        expect(issueDraftIssue({tool: "t", issue: " \n "})).toBe("invalid-issue");
    });
});
