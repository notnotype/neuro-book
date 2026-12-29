/**
 * 报告与反馈的存储层（docs/specs/feedback/protocol.md 输出 13、15 到 19、22；docs/specs/site/feedback.md 输出 19 到 23）。
 * 真的 SQLite 文件，按本包的迁移建表。经 HTTP 的黑盒用例在 `nb-site-contract-tests`。
 */

import type {Database} from "bun:sqlite";
import {afterEach, beforeEach, describe, expect, it} from "bun:test";

import type {MessageSchema, ReportSchema, ReportV2Schema} from "@notnotype/nb-site-feedback-contract";
import {createRateLimiter} from "@notnotype/nb-site-rate-limit";

import {createInboxStore, escapeLike, REPORT_SUMMARY_MAX_TOOLS, serverDayNumber, type InboxStore, type ReportInput} from "./inbox";
import {createTestDbRoot, type TestDbRoot} from "./testing/db";
import {DAY, NOW} from "./testing/samples";

const ENVIRONMENT = {appVersion: "0.19.0", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"} as const;
const BIG = {maxRows: 1_000_000, maxBytes: 1_000_000_000};

let root: TestDbRoot;
let db: Database;
let inbox: InboxStore;

function open(limits: {issues: {maxRows: number; maxBytes: number}; messages: {maxRows: number; maxBytes: number}} = {issues: BIG, messages: BIG}): void {
    inbox = createInboxStore(db, limits);
}

beforeEach(async () => {
    root = await createTestDbRoot("inbox");
    db = root.open();
    open();
});

afterEach(async () => {
    await root.cleanup();
});

const unlimited = () => ({ok: true as const, commit: () => undefined});

let counter = 0;
const newId = (prefix: string): string => `${prefix}${String(++counter).padStart(21, "0")}`;

function report(overrides: Partial<ReportSchema> = {}): ReportSchema {
    return {reportId: newId("r"), tool: "canon_read", issue: "返回的版本与说明对不上", profile: "nbook.main", environment: ENVIRONMENT, ...overrides};
}

function reportV2(overrides: Partial<ReportV2Schema> = {}): ReportV2Schema {
    return {
        reportId: newId("v"),
        tool: "canon.chapters",
        issue: "章节列表返回顺序不稳定",
        category: "canon",
        errorCode: "order-mismatch",
        expected: "按章节顺序返回",
        steps: "1. 调 canon.chapters\n2. 对比章节顺序",
        recentErrors: [{tool: "canon.chapters", code: "not-found", ageSec: 15}],
        profile: "nbook.agent.main",
        environment: ENVIRONMENT,
        ...overrides,
    };
}

function message(overrides: Partial<MessageSchema> = {}): MessageSchema {
    return {format: 1, messageId: newId("m"), category: "problem", title: "标题", body: "正文", ...overrides};
}

const day = (ms: number): number => Math.floor(ms / DAY);

function usageOf(): {issueRows: number; issueBytes: number; messageRows: number; messageBytes: number} {
    const usage = inbox.usage();
    return {issueRows: usage.issues.rows, issueBytes: usage.issues.bytes, messageRows: usage.messages.rows, messageBytes: usage.messages.bytes};
}

describe("记入一批报告（protocol 输出 13、15）", () => {
    it("每份得到自己的结果，顺序与请求相同；不合格的带 field，重发的是 duplicate", () => {
        const first = report();
        const invalid: ReportInput = {reportId: "bad", invalidField: "reports.1.tool"};
        const outcome = inbox.recordIssues([first, invalid], NOW, unlimited);
        expect(outcome).toEqual({
            kind: "results",
            retryAfter: undefined,
            results: [
                {reportId: first.reportId, status: "recorded"},
                {reportId: "bad", status: "invalid", field: "reports.1.tool"},
            ],
        });
        // 内容不同的同一个编号也按重发处理，记入的是第一次。
        const again = inbox.recordIssues([{...first, issue: "改过的简述"}], NOW + 1000, unlimited);
        expect(again).toMatchObject({kind: "results", results: [{reportId: first.reportId, status: "duplicate"}]});
        expect(inbox.reportsPage({}, day(NOW), 1, 20).rows.map((row) => row.issue)).toEqual(["返回的版本与说明对不上"]);
    });

    it("同一批里重复的编号：第二份是 duplicate", () => {
        const one = report();
        const outcome = inbox.recordIssues([one, one], NOW, unlimited);
        expect(outcome).toMatchObject({kind: "results", results: [{status: "recorded"}, {status: "duplicate"}]});
        expect(usageOf().issueRows).toBe(1);
    });

    it("只记服务端日，不记到达的时刻", () => {
        inbox.recordIssues([report()], NOW + 12 * 3_600_000, unlimited);
        expect(inbox.reportsPage({}, day(NOW), 1, 20).rows[0]!.day).toBe(day(NOW));
        const columns = db.query<{name: string}, []>("PRAGMA table_info(feedback_issue)").all().map((column) => column.name);
        expect(columns).toEqual(["report_id", "day", "tool", "issue", "profile", "app_version", "environment_json", "bytes", "format", "category", "error_code", "details_json"]);
    });

    it("format 2 报告落库、计字节、按 category 筛选与相邻版本旧 SQL 读写兼容", () => {
        const v1 = report();
        const v2 = reportV2();
        inbox.recordIssues([v1], NOW, unlimited, 1);
        const bytesAfterV1 = usageOf().issueBytes;
        inbox.recordIssues([v2], NOW, unlimited, 2);
        const bytesAfterV2 = usageOf().issueBytes;
        expect(bytesAfterV2 - bytesAfterV1).toBeGreaterThan(Buffer.byteLength(v2.issue + v2.steps! + v2.expected!, "utf8"));

        // 按 category 筛选只命中 v2
        const canonOnly = inbox.reportsPage({category: "canon"}, day(NOW), 1, 20);
        expect(canonOnly.total).toBe(1);
        expect(canonOnly.rows[0]).toMatchObject({
            report_id: v2.reportId,
            format: 2,
            category: "canon",
            error_code: "order-mismatch",
        });
        expect(JSON.parse(canonOnly.rows[0]!.details_json!)).toEqual({
            expected: v2.expected,
            steps: v2.steps,
            recentErrors: v2.recentErrors,
        });

        // 模拟上一个版本程序（不知道新列）在迁移后的库上写入、查询、删除
        const legacyId = newId("l");
        db.query(
            "INSERT INTO feedback_issue (report_id, day, tool, issue, profile, app_version, environment_json, bytes) VALUES ($id, $day, $tool, $issue, $profile, $version, $environment, $bytes)",
        ).run({
            $id: legacyId,
            $day: day(NOW),
            $tool: "read",
            $issue: "旧版本写入",
            $profile: "nbook.main",
            $version: "0.18.0",
            $environment: JSON.stringify(ENVIRONMENT),
            $bytes: 300,
        });
        const legacyRow = db
            .query<{report_id: string; format: number; category: string | null; error_code: string | null; details_json: string | null}, [{$id: string}]>(
                "SELECT report_id, format, category, error_code, details_json FROM feedback_issue WHERE report_id = $id",
            )
            .get({$id: legacyId});
        expect(legacyRow).toEqual({report_id: legacyId, format: 1, category: null, error_code: null, details_json: null});
        db.query("DELETE FROM feedback_issue WHERE report_id = $id").run({$id: legacyId});

        // 删除 v2 后字节计数精确归回 v1 的水平
        expect(inbox.removeReport(v2.reportId)).toBe(true);
        expect(usageOf().issueBytes).toBe(bytesAfterV1);
    });

    it("每小时额度逐份判与计：额度为 5 时一批 16 份得到 5 份 recorded、11 份 deferred；再来一批仍是 deferred", () => {
        const limiter = createRateLimiter({limit: 5, windowMs: 3_600_000, now: () => NOW});
        const batch = Array.from({length: 16}, () => report());
        const first = inbox.recordIssues(batch, NOW, () => limiter.check("198.51.100.1"));
        if (first.kind !== "results") throw new Error("expected results");
        expect(first.results.filter((entry) => entry.status === "recorded")).toHaveLength(5);
        expect(first.results.filter((entry) => entry.status === "deferred")).toHaveLength(11);
        expect(first.retryAfter).toBeGreaterThan(0);
        const second = inbox.recordIssues([report(), report()], NOW, () => limiter.check("198.51.100.1"));
        expect(second).toMatchObject({kind: "results", results: [{status: "deferred"}, {status: "deferred"}]});
        // 额度用完之后，重发已记入的编号仍得到 duplicate，不占额度也不报 deferred。
        const resend = inbox.recordIssues([batch[0]!], NOW, () => limiter.check("198.51.100.1"));
        expect(resend).toMatchObject({kind: "results", results: [{status: "duplicate"}]});
        expect(usageOf().issueRows).toBe(5);
    });

    it("一批里有的不合格、有的额度用完：各自标出，不合格的不占额度", () => {
        const limiter = createRateLimiter({limit: 1, windowMs: 3_600_000, now: () => NOW});
        const outcome = inbox.recordIssues([{reportId: "x", invalidField: "tool"}, report(), report()], NOW, () => limiter.check("198.51.100.1"));
        expect(outcome).toMatchObject({kind: "results", results: [{status: "invalid"}, {status: "recorded"}, {status: "deferred"}]});
    });
});

describe("收件端已满（protocol 输出 22；site.feedback 输出 21）", () => {
    it("份数到上限：整批 full，不记入，不合格的也得 full；删掉一份后恢复", () => {
        open({issues: {maxRows: 2, maxBytes: 1_000_000}, messages: BIG});
        const [one, two] = [report(), report()];
        inbox.recordIssues([one, two], NOW, unlimited);
        expect(inbox.recordIssues([report()], NOW, unlimited)).toEqual({kind: "full"});
        expect(inbox.recordIssues([{reportId: "bad", invalidField: "tool"}], NOW, unlimited)).toEqual({kind: "full"});
        expect(inbox.removeReport(one.reportId)).toBe(true);
        expect(inbox.recordIssues([report()], NOW, unlimited)).toMatchObject({kind: "results", results: [{status: "recorded"}]});
    });

    it("一批记到一半越过上限时照常记完（至多超出一批）", () => {
        open({issues: {maxRows: 3, maxBytes: 1_000_000}, messages: BIG});
        inbox.recordIssues([report(), report()], NOW, unlimited);
        const outcome = inbox.recordIssues(Array.from({length: 5}, () => report()), NOW, unlimited);
        if (outcome.kind !== "results") throw new Error("expected results");
        expect(outcome.results.every((entry) => entry.status === "recorded")).toBe(true);
        expect(usageOf().issueRows).toBe(7);
        expect(inbox.recordIssues([report()], NOW, unlimited)).toEqual({kind: "full"});
    });

    it("字节数到上限同样算满", () => {
        open({issues: {maxRows: 1_000_000, maxBytes: 1}, messages: BIG});
        expect(inbox.recordIssues([report()], NOW, unlimited)).toMatchObject({kind: "results"});
        expect(inbox.recordIssues([report()], NOW, unlimited)).toEqual({kind: "full"});
    });

    it("反馈：编号已记入过的先得 duplicate，表满时重发仍是 200；新的一份得 full，且不占额度", () => {
        open({issues: BIG, messages: {maxRows: 1, maxBytes: 1_000_000}});
        const limiter = createRateLimiter({limit: 5, windowMs: 3_600_000, now: () => NOW});
        const first = message();
        const accepted = inbox.recordMessage(first, NOW, () => limiter.check("198.51.100.1"));
        if (accepted.kind !== "accepted") throw new Error("expected accepted");
        accepted.countQuota();
        expect(inbox.recordMessage(first, NOW, () => limiter.check("198.51.100.1"))).toEqual({kind: "duplicate"});
        expect(inbox.recordMessage(message(), NOW, () => limiter.check("198.51.100.1"))).toEqual({kind: "full"});
        // 满了的那份没有走到额度：额度里只有第一份。
        for (let used = 1; used < 5; used += 1) {
            const check = limiter.check("198.51.100.1");
            expect(check.ok).toBe(true);
            if (check.ok) check.commit();
        }
        expect(limiter.check("198.51.100.1").ok).toBe(false);
    });

    it("反馈的字节上限按这一份加上已有的判", () => {
        open({issues: BIG, messages: {maxRows: 100, maxBytes: 600}});
        expect(inbox.recordMessage(message({body: "x".repeat(50)}), NOW, unlimited).kind).toBe("accepted");
        expect(inbox.recordMessage(message({body: "x".repeat(500)}), NOW, unlimited)).toEqual({kind: "full"});
        expect(inbox.recordMessage(message({body: "x"}), NOW, unlimited).kind).not.toBe("full");
    });
});

describe("记入一份反馈（protocol 输出 16 到 19）", () => {
    it("记入后读得回；联系方式与环境可以没有", () => {
        const full = message({contact: "a@b.cc", environment: ENVIRONMENT});
        const bare = message();
        inbox.recordMessage(full, NOW, unlimited);
        inbox.recordMessage(bare, NOW, unlimited);
        const rows = inbox.messagesPage({}, day(NOW), 1, 20).rows;
        const byId = new Map(rows.map((row) => [row.message_id, row]));
        expect(byId.get(full.messageId)).toMatchObject({category: "problem", title: "标题", body: "正文", contact: "a@b.cc", read: 0});
        expect(JSON.parse(byId.get(full.messageId)!.environment_json!)).toEqual(ENVIRONMENT);
        expect(byId.get(bare.messageId)).toMatchObject({contact: null, environment_json: null});
    });

    it("每小时额度用完得 rate_limited，不记入；重发已记入的编号不占额度", () => {
        const limiter = createRateLimiter({limit: 1, windowMs: 3_600_000, now: () => NOW});
        const first = message();
        const accepted = inbox.recordMessage(first, NOW, () => limiter.check("198.51.100.1"));
        if (accepted.kind !== "accepted") throw new Error("expected accepted");
        accepted.countQuota();
        expect(inbox.recordMessage(message(), NOW, () => limiter.check("198.51.100.1"))).toMatchObject({kind: "rate_limited"});
        expect(inbox.recordMessage(first, NOW, () => limiter.check("198.51.100.1"))).toEqual({kind: "duplicate"});
        expect(usageOf().messageRows).toBe(1);
    });
});

describe("用量与删除（site.feedback 输出 20、21、22）", () => {
    it("记入与删除让份数与字节数一起加减；删除之后同一个编号按新的处理（protocol 输出 19）", () => {
        const one = report();
        inbox.recordIssues([one, report()], NOW, unlimited);
        const before = usageOf();
        expect(before.issueRows).toBe(2);
        expect(before.issueBytes).toBeGreaterThan(400);
        expect(inbox.removeReport(one.reportId)).toBe(true);
        expect(inbox.removeReport(one.reportId)).toBe(false);
        expect(usageOf().issueRows).toBe(1);
        expect(inbox.recordIssues([one], NOW, unlimited)).toMatchObject({results: [{status: "recorded"}]});
        expect(usageOf().issueBytes).toBe(before.issueBytes);

        const note = message();
        inbox.recordMessage(note, NOW, unlimited);
        expect(usageOf().messageRows).toBe(1);
        expect(inbox.removeMessage(note.messageId)).toBe(true);
        expect(usageOf()).toMatchObject({messageRows: 0, messageBytes: 0});
        expect(inbox.recordMessage(note, NOW, unlimited).kind).toBe("accepted");
    });

    it("用量里带上限", () => {
        open({issues: {maxRows: 5, maxBytes: 7}, messages: {maxRows: 9, maxBytes: 11}});
        expect(inbox.usage()).toEqual({issues: {rows: 0, bytes: 0, maxRows: 5, maxBytes: 7}, messages: {rows: 0, bytes: 0, maxRows: 9, maxBytes: 11}});
    });

    it("按筛选批量删除：回实删份数，用量一起减", async () => {
        inbox.recordIssues([report({tool: "a"}), report({tool: "a"}), report({tool: "b"})], NOW, unlimited);
        expect(await inbox.removeReports({tool: "a"})).toBe(2);
        expect(await inbox.removeReports({tool: "a"})).toBe(0);
        expect(usageOf().issueRows).toBe(1);
        expect(inbox.reportSummary({})).toEqual([{tool: "b", count: 1}]);
    });

    describe("批量删除分块（每块一个事务，块间让出）", () => {
        /** 每块 3 行：行数取在块的边界上下，覆盖“不满一块、正好一块、正好两块、多出一行”。 */
        beforeEach(() => {
            inbox = createInboxStore(db, {issues: BIG, messages: BIG}, {deleteChunkRows: 3});
        });

        for (const rows of [0, 1, 2, 3, 4, 6, 7]) {
            it(`${rows} 行都符合筛选：全删、返回份数对得上，用量回到只剩别的工具的那两份`, async () => {
                inbox.recordIssues([report({tool: "keep"}), report({tool: "keep"})], NOW, unlimited);
                const kept = usageOf();
                inbox.recordIssues(Array.from({length: rows}, () => report({tool: "bulk"})), NOW, unlimited);
                expect(await inbox.removeReports({tool: "bulk"})).toBe(rows);
                expect(inbox.reportSummary({})).toEqual([{tool: "keep", count: 2}]);
                expect(usageOf()).toEqual(kept);
            });
        }

        it("删除中途别的调用能被服务：第一块提交后控制权就回到调用方，其余的块在后面接着删", async () => {
            inbox.recordIssues(Array.from({length: 7}, () => report({tool: "bulk"})), NOW, unlimited);
            const pending = inbox.removeReports({tool: "bulk"});
            // 还没 await：第一块（3 行）已提交，用量跟着减，后面还有 4 行。
            expect(usageOf().issueRows).toBe(4);
            // 这时别的请求照常记入：不符合筛选的新报告不会被后面的块碰到。
            expect(inbox.recordIssues([report({tool: "other"})], NOW, unlimited)).toMatchObject({results: [{status: "recorded"}]});
            expect(await pending).toBe(7);
            expect(inbox.reportSummary({})).toEqual([{tool: "other", count: 1}]);
            expect(usageOf().issueRows).toBe(1);
        });

        it("中途新记入的、也符合筛选的报告被后面的块一起删掉，计入返回的份数", async () => {
            inbox.recordIssues(Array.from({length: 4}, () => report({tool: "bulk"})), NOW, unlimited);
            const pending = inbox.removeReports({tool: "bulk"});
            inbox.recordIssues(Array.from({length: 2}, () => report({tool: "bulk"})), NOW, unlimited);
            expect(await pending).toBe(6);
            expect(usageOf()).toMatchObject({issueRows: 0, issueBytes: 0});
        });
    });

    it("默认块大小下十万行带 secure_delete 照样删净、用量归零（不比用时，只比结果）", async () => {
        // 生产连接开着它（index.ts）：删掉的内容不留在空闲页里，删除比不开时贵。
        db.exec("PRAGMA secure_delete = ON");
        db.transaction(() => {
            const insert = db.query("INSERT INTO feedback_issue (report_id, day, tool, issue, profile, app_version, environment_json, bytes) VALUES (?, ?, 'bulk', ?, 'p', '1', '{}', 300)");
            for (let index = 0; index < 100_000; index += 1) insert.run(`bulk-${String(index).padStart(20, "0")}`, 20_000 + (index % 30), "x".repeat(300));
            db.query("UPDATE feedback_usage SET rows = 100000, bytes = 30000000 WHERE kind = 'issue'").run();
        })();
        expect(await inbox.removeReports({tool: "bulk"})).toBe(100_000);
        expect(usageOf()).toMatchObject({issueRows: 0, issueBytes: 0});
        // 测试自带的超时只是别让负载下的慢机器挂死：不是对删除用时的断言。
    }, 120_000);
});

describe("筛选与翻页（site.feedback 接口表）", () => {
    it("报告：工具与应用版本精确匹配，日期含两端；汇总按份数倒序；列表按服务端日倒序、同一天按编号", () => {
        const older = NOW - 3 * DAY;
        inbox.recordIssues([report({reportId: "r-b".padEnd(22, "0"), tool: "canon_read"}), report({reportId: "r-a".padEnd(22, "0"), tool: "canon_read"})], NOW, unlimited);
        inbox.recordIssues([report({tool: "plot_write", environment: {...ENVIRONMENT, appVersion: "0.18.0"}})], older, unlimited);
        const all = inbox.reportsPage({}, day(NOW), 1, 20);
        expect(all.total).toBe(3);
        expect(all.rows.map((row) => row.report_id).slice(0, 2)).toEqual(["r-a".padEnd(22, "0"), "r-b".padEnd(22, "0")]);
        expect(all.rows[2]!.tool).toBe("plot_write");
        expect(inbox.reportsPage({tool: "plot_write"}, day(NOW), 1, 20).total).toBe(1);
        expect(inbox.reportsPage({tool: "plot"}, day(NOW), 1, 20).total).toBe(0);
        expect(inbox.reportsPage({appVersion: "0.18.0"}, day(NOW), 1, 20).total).toBe(1);
        expect(inbox.reportsPage({fromDay: day(older), toDay: day(older)}, day(NOW), 1, 20).total).toBe(1);
        expect(inbox.reportsPage({fromDay: day(older) + 1}, day(NOW), 1, 20).total).toBe(2);
        expect(inbox.reportSummary({})).toEqual([{tool: "canon_read", count: 2}, {tool: "plot_write", count: 1}]);
        expect(inbox.reportSummary({appVersion: "0.18.0"})).toEqual([{tool: "plot_write", count: 1}]);
    });

    it("导出报告：按当前筛选与服务端日倒序导出，超出上限时截断并标明总数与上限", () => {
        inbox = createInboxStore(db, {issues: BIG, messages: BIG}, {exportLimit: 3});
        const older = NOW - 2 * DAY;
        inbox.recordIssues(
            [
                report({reportId: "r-b".padEnd(22, "0"), tool: "canon_read", issue: "第二条"}),
                report({reportId: "r-a".padEnd(22, "0"), tool: "canon_read", issue: "第一条"}),
                report({reportId: "r-c".padEnd(22, "0"), tool: "canon_read", issue: "第三条"}),
            ],
            NOW,
            unlimited,
        );
        inbox.recordIssues(
            [
                report({reportId: "r-d".padEnd(22, "0"), tool: "canon_read", issue: "第四条", environment: {...ENVIRONMENT, appVersion: "0.18.0"}}),
                report({reportId: "r-e".padEnd(22, "0"), tool: "plot_write", issue: "别的工具"}),
            ],
            older,
            unlimited,
        );

        // 命中 4 条、上限 3 条：返回最新 3 条，标 truncated: true 与 total: 4。
        const truncated = inbox.exportReports({tool: "canon_read"});
        expect(truncated.rows.map((row) => row.report_id)).toEqual(["r-a".padEnd(22, "0"), "r-b".padEnd(22, "0"), "r-c".padEnd(22, "0")]);
        expect({total: truncated.total, truncated: truncated.truncated, limit: truncated.limit}).toEqual({total: 4, truncated: true, limit: 3});

        // 正好命中 3 条（加上 fromDay 过滤）：不截断。
        const exact = inbox.exportReports({tool: "canon_read", fromDay: day(NOW)});
        expect(exact.rows).toHaveLength(3);
        expect({total: exact.total, truncated: exact.truncated, limit: exact.limit}).toEqual({total: 3, truncated: false, limit: 3});

        // 命中 0 条：空数组、不截断。
        const empty = inbox.exportReports({tool: "missing_tool"});
        expect(empty).toEqual({rows: [], total: 0, truncated: false, limit: 3});

        // format: 2 报告导出保留 format/category/error_code/details_json 并支持按 category 筛选。
        inbox.recordIssues(
            [
                {
                    reportId: "r-v2".padEnd(22, "0"),
                    tool: "canon.chapters",
                    category: "canon",
                    issue: "v2 导出检查",
                    errorCode: "EPERM",
                    expected: "应可读",
                    steps: "点击刷新",
                    recentErrors: [{tool: "read", code: "EPERM", ageSec: 8}],
                    profile: "novel-writer",
                    environment: ENVIRONMENT,
                },
            ],
            NOW,
            unlimited,
            2,
        );
        const byCategory = inbox.exportReports({category: "canon"});
        expect(byCategory.total).toBe(1);
        expect(byCategory.rows[0]).toMatchObject({
            report_id: "r-v2".padEnd(22, "0"),
            format: 2,
            category: "canon",
            error_code: "EPERM",
        });
        expect(JSON.parse(byCategory.rows[0]!.details_json ?? "{}")).toEqual({
            expected: "应可读",
            steps: "点击刷新",
            recentErrors: [{tool: "read", code: "EPERM", ageSec: 8}],
        });
    });

    it("汇总的工具个数有上限：份数多的留下，同份数按工具名，截掉的不计入", () => {
        // 每个工具各一份，另有两个工具分别是 3 份、2 份：它们排在最前，其余按名字排。
        const names = Array.from({length: REPORT_SUMMARY_MAX_TOOLS + 5}, (_, index) => `t${String(index).padStart(4, "0")}`);
        inbox.recordIssues(names.map((tool) => report({tool})), NOW, unlimited);
        inbox.recordIssues([report({tool: "many"}), report({tool: "many"}), report({tool: "many"}), report({tool: "some"}), report({tool: "some"})], NOW, unlimited);
        const summary = inbox.reportSummary({});
        expect(summary).toHaveLength(REPORT_SUMMARY_MAX_TOOLS);
        expect(summary.slice(0, 2)).toEqual([{tool: "many", count: 3}, {tool: "some", count: 2}]);
        expect(summary.at(-1)).toEqual({tool: names[REPORT_SUMMARY_MAX_TOOLS - 3], count: 1});
        // 筛选之后个数没到上限就全给。
        expect(inbox.reportSummary({tool: "many"})).toEqual([{tool: "many", count: 3}]);
    });

    it("翻页的基准：anchor 之后记入的不进这一次的翻页，total 也不变", () => {
        inbox.recordIssues([report(), report()], NOW, unlimited);
        const anchor = day(NOW);
        inbox.recordIssues([report()], NOW + 2 * DAY, unlimited);
        expect(inbox.reportsPage({}, anchor, 1, 1)).toMatchObject({total: 2});
        expect(inbox.reportsPage({}, anchor, 2, 1).rows).toHaveLength(1);
        expect(inbox.reportsPage({}, day(NOW + 2 * DAY), 1, 20).total).toBe(3);
    });

    it("反馈：按类别、未读、联系方式（包含、不分大小写）筛；通配符按字面找", () => {
        const a = message({category: "problem", contact: "Alice@example.com"});
        const b = message({category: "suggestion", contact: "100%_done"});
        const c = message({category: "other"});
        for (const entry of [a, b, c]) inbox.recordMessage(entry, NOW, unlimited);
        const ids = (filter: Parameters<InboxStore["messagesPage"]>[0]): string[] => inbox.messagesPage(filter, day(NOW), 1, 20).rows.map((row) => row.message_id).sort();
        expect(ids({category: "suggestion"})).toEqual([b.messageId]);
        expect(ids({contact: "ALICE"})).toEqual([a.messageId]);
        expect(ids({contact: "%"})).toEqual([b.messageId]);
        expect(ids({contact: "_d"})).toEqual([b.messageId]);
        expect(ids({contact: "\\"})).toEqual([]);
        expect(ids({unread: true})).toHaveLength(3);
        expect(inbox.setMessageRead(a.messageId, true)).toBe(true);
        expect(ids({unread: true})).toEqual([b.messageId, c.messageId].sort());
        expect(inbox.setMessageRead(a.messageId, false)).toBe(true);
        expect(ids({unread: true})).toHaveLength(3);
        expect(inbox.setMessageRead("none".padEnd(22, "0"), true)).toBe(false);
    });

    it("escapeLike 转义通配符与转义符，serverDayNumber 只收真实存在的日期", () => {
        expect(escapeLike("a%b_c\\d")).toBe("a\\%b\\_c\\\\d");
        expect(serverDayNumber("2026-12-01")).toBe(day(NOW));
        expect(serverDayNumber("2026-02-31")).toBeNull();
        expect(serverDayNumber("2026-13-01")).toBeNull();
    });
});

describe("迁移播种（site.feedback 副作用一节）", () => {
    it("两行用量一开始就在，所以第一份记入就能加上", () => {
        expect(db.query<{kind: string; rows: number}, []>("SELECT kind, rows FROM feedback_usage ORDER BY kind").all()).toEqual([
            {kind: "issue", rows: 0},
            {kind: "message", rows: 0},
        ]);
    });
});
