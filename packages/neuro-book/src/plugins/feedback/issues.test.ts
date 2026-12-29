/**
 * 问题报告的本机记录（docs/specs/feedback/issue-reports.md 输出 1 到 6、13 与“失败与恢复”）：服务端是真实的内核实例（`testing/world.ts`：
 * 真实的存储、设置与诊断），会话调工具用入口交出的真实实现，窗口经真实的内核远程服务调 `issuesContract`。项目登记表是替身
 * （`testing/projects.ts`：真实的项目管理器要起子进程），其中的路径都是测试里建的真实目录。时钟是手动的，同一个根、同一只时钟再开一次就是重启。
 *
 * 发送、询问与设置行（输出 7 至 12、14 至 16）是 S11 的范围，不在这里。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm, symlink} from "node:fs/promises";
import {join} from "node:path";

import type {ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {PRODUCT_STAGE, PRODUCT_VERSION} from "nbook/shared/product";
import {RUN_FORM_ENV} from "nbook/shared/run-form";

import type {ToolCatalogEntry} from "nbook/plugins/agent/shared/contracts";

import {TITLE_CACHE_MS} from "./backend/known-values";
import {ISSUE_EXPIRY_MS, MAX_ISSUES, MAX_ISSUES_BYTES, MAX_ISSUES_PER_SESSION} from "./shared/issues";
import type {IssueEnvironment, IssueList, IssueReport, IssuesState, IssueStatus} from "./shared/issues";
import {feedbackWorld} from "./testing/world";
import type {FeedbackWorld, FeedbackWorldOptions} from "./testing/world";

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60_000;

let root = "";
let clock: ManualClock;
const worlds: FeedbackWorld[] = [];

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-feedback", "issues");
    clock = new ManualClock();
    // 本机时区的 2026-12-01 12:00。
    clock.advance(new Date(2026, 11, 1, 12, 0, 0).getTime());
});

afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
    await rm(root, {recursive: true, force: true});
});

let seed = 500;
function seeded(): () => number {
    let state = (seed += 1) >>> 0;
    return () => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        return state / 2 ** 32;
    };
}

async function open(options: FeedbackWorldOptions = {}): Promise<FeedbackWorld> {
    const world = await feedbackWorld(join(root, "app"), clock, {...options, params: {release: true, origin: "", random: seeded(), ...options.params}});
    worlds.push(world);
    return world;
}

async function restart(world: FeedbackWorld): Promise<FeedbackWorld> {
    worlds.splice(worlds.indexOf(world), 1);
    await world.close();
    return open();
}

/** 调 `report_issue`；缺省会话 `s1`、Profile 主创、分类 `tool`。 */
function report(
    world: FeedbackWorld,
    issue: string,
    options: {
        readonly tool?: string;
        readonly category?: string;
        readonly errorCode?: string;
        readonly expected?: string;
        readonly steps?: string;
        readonly session?: string;
        readonly profile?: string;
    } = {},
): Promise<ToolResult> {
    return world.callReportTool(options.session ?? "s1", options.profile ?? "nbook.agent.main", {
        tool: options.tool ?? "read",
        category: options.category ?? "tool",
        issue,
        ...(options.errorCode === undefined ? {} : {errorCode: options.errorCode}),
        ...(options.expected === undefined ? {} : {expected: options.expected}),
        ...(options.steps === undefined ? {} : {steps: options.steps}),
    });
}

async function reportsOf(world: FeedbackWorld): Promise<readonly IssueReport[]> {
    return (await world.issues())?.reports ?? [];
}

const ENVIRONMENT: IssueEnvironment = {appVersion: "1.2.3", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"};

/** 直接写进记录的一份报告（等于更早的运行写下的）：会话各不相同，免得撞会话限额。 */
function seededReport(index: number, status: IssueStatus, at: number): IssueReport {
    return {reportId: `seeded-report-${String(index).padStart(8, "0")}`, at, sessionId: `seeded-session-${String(index)}`, tool: "read", issue: `第 ${String(index)} 份`, environment: ENVIRONMENT, profile: "nbook.agent.main", status, redactionFailed: false, sentEver: false, attempt: false};
}

const withReports = (reports: readonly IssueReport[]) => (state: IssuesState): IssuesState => ({...state, reports: [...reports]});

describe("输出 1、4：记下一份", () => {
    it("回“已记下。”，返回时这份已写进记录；重启之后仍在", async () => {
        let world = await open();
        const result = await report(world, "read 回的内容和说明对不上");
        expect(result).toMatchObject({text: "已记下。"});
        // 结果带记下的工具字段、分类与脱敏后的简述（输出 17：对话里的一行展开时画它）：没有工具目录时工具字段记 other。
        expect(result.details).toEqual({tool: "other", category: "tool", issue: "read 回的内容和说明对不上"});

        // 返回之后立即读记录就有：写入在工具回答之前完成。
        const stored = await reportsOf(world);
        expect(stored).toHaveLength(1);
        expect(stored[0]).toMatchObject({sessionId: "s1", issue: "read 回的内容和说明对不上", status: "pending", redactionFailed: false, sentEver: false, attempt: false, at: clock.now()});
        expect(stored[0]!.reportId.length).toBeGreaterThanOrEqual(22);

        world = await restart(world);
        expect((await reportsOf(world)).map((entry) => entry.issue)).toEqual(["read 回的内容和说明对不上"]);
    });

    it("每份带环境五项；运行形态取启动环境", async () => {
        const cli = await open();
        await report(cli, "出错了");
        const environment = (await reportsOf(cli))[0]!.environment;
        expect(environment).toMatchObject({appVersion: PRODUCT_VERSION, channel: PRODUCT_STAGE, form: "cli"});
        expect(["windows", "macos", "linux", "other"]).toContain(environment.os);
        expect(["zh-CN", "en-US", "other"]).toContain(environment.locale);

        await cli.close();
        worlds.splice(worlds.indexOf(cli), 1);
        await rm(join(root, "app"), {recursive: true, force: true});
        const desktop = await open({env: {[RUN_FORM_ENV]: "desktop"}});
        await report(desktop, "出错了");
        expect((await reportsOf(desktop))[0]!.environment.form).toBe("desktop");
    });

    it("Profile：内置的照写，用户的与第三方的记 custom", async () => {
        const world = await open();
        await report(world, "甲", {session: "a", profile: "nbook.agent.main"});
        await report(world, "乙", {session: "b", profile: "user.我的助手"});
        await report(world, "丙", {session: "c", profile: "acme.helper"});
        expect((await reportsOf(world)).map((entry) => entry.profile)).toEqual(["nbook.agent.main", "custom", "custom"]);
    });

    it("工具字段：没有 nbook.agent 时读不到工具目录，一律记 other，模型写的名字不进记录", async () => {
        const world = await open();
        await report(world, "出错了", {tool: "read"});
        await report(world, "又出错了", {tool: "我自己编的工具 名", session: "s2"});
        const stored = await reportsOf(world);
        expect(stored.map((entry) => entry.tool)).toEqual(["other", "other"]);
        expect(JSON.stringify(stored)).not.toContain("我自己编的工具");
    });
});

describe("输出 3：工具字段按 nbook.agent 的工具目录归类", () => {
    const catalog: readonly ToolCatalogEntry[] = [
        {id: "nbook.agent.read", description: "", providerName: "read", effect: "read", plugin: "nbook.agent"},
        {id: "acme.tools.search", description: "", providerName: "acme_search", effect: "read", plugin: "acme.tools"},
    ];

    it("内置工具照写，第三方记 plugin，模型编的名字记 other", async () => {
        const world = await open({toolCatalog: catalog});
        const results = [await report(world, "甲", {tool: "read"}), await report(world, "乙", {tool: "acme_search"}), await report(world, "丙", {tool: "我自己编的工具"})];
        // 结果带的是归类后的工具字段，模型写的名字不回到对话卡片。
        expect(results.map((result) => (result.details as {tool: string}).tool)).toEqual(["read", "plugin", "other"]);
        const stored = await reportsOf(world);
        expect(stored.map((entry) => entry.tool)).toEqual(["read", "plugin", "other"]);
        expect(JSON.stringify(stored)).not.toContain("acme_search");
    });
});

describe("输出 2：会话限额与去重", () => {
    it(`一个会话至多记 ${String(MAX_ISSUES_PER_SESSION)} 份，再报回 session-limit；别的会话不受影响`, async () => {
        const world = await open();
        for (let index = 0; index < MAX_ISSUES_PER_SESSION; index += 1) expect(await report(world, `第 ${String(index)} 个问题`)).toMatchObject({text: "已记下。"});
        const over = await report(world, "多出来的一个问题");
        expect(over).toMatchObject({status: "error", code: "session-limit"});
        expect(await reportsOf(world)).toHaveLength(MAX_ISSUES_PER_SESSION);
        expect(await report(world, "多出来的一个问题", {session: "s2"})).toMatchObject({text: "已记下。"});
    });

    it("同一会话里脱敏后相同的简述不另记，照样回已记下；已满限额时重复也不算超限", async () => {
        const world = await open();
        // 两段文字只在主目录之后的部分不同，脱敏之后都是“~/<path>”。
        expect(await report(world, `打不开 ${world.home}/a/一.md`)).toMatchObject({text: "已记下。"});
        expect(await report(world, `打不开 ${world.home}/b/二.md`)).toMatchObject({text: "已记下。"});
        const duplicate = await report(world, `  打不开 ${world.home}/c/三.md  `);
        expect(duplicate).toMatchObject({text: "已记下。"});
        // 重复的回已有那一份的内容，不是这次的原文。
        expect(duplicate.details).toEqual({tool: "other", category: "tool", issue: "打不开 ~/<path>"});
        expect((await reportsOf(world)).map((entry) => entry.issue)).toEqual(["打不开 ~/<path>"]);

        for (let index = 1; index < MAX_ISSUES_PER_SESSION; index += 1) await report(world, `别的问题 ${String(index)}`);
        expect(await reportsOf(world)).toHaveLength(MAX_ISSUES_PER_SESSION);
        expect(await report(world, `打不开 ${world.home}/c/三.md`)).toMatchObject({text: "已记下。"});
        expect(await reportsOf(world)).toHaveLength(MAX_ISSUES_PER_SESSION);
    });

    it("去重只在同一个会话里：别的会话写同样的话照记", async () => {
        const world = await open();
        await report(world, "同一句话", {session: "a"});
        await report(world, "同一句话", {session: "b"});
        expect((await reportsOf(world)).map((entry) => entry.sessionId)).toEqual(["a", "b"]);
    });
});

describe("输出 5：脱敏", () => {
    it("记下的是脱敏后的简述：主目录、状态根、项目根目录、书名都换掉，记录里没有原文", async () => {
        const book = join(root, "书架", "我的书");
        await mkdir(book, {recursive: true});
        const world = await open({projects: [{id: "p1", name: "wo-de-shu", path: book, title: "雾城纪事"}]});
        const original = `${world.home}/Documents/第一章.md 与 ${world.stateRoot}/user.sqlite 与 ${book}/正文/第一章.md 里《雾城纪事》的章节`;
        await report(world, original);
        const stored = (await reportsOf(world))[0]!;
        expect(stored.issue).toContain("~/<path>");
        expect(stored.issue).toContain("<state>/<path>");
        expect(stored.issue).toContain("<project>/<path>");
        expect(stored.issue).toContain("《<project>》");
        for (const secret of [world.home, world.stateRoot, book, "雾城纪事"]) expect(JSON.stringify(await world.issues())).not.toContain(secret);
        expect(stored.redactionFailed).toBe(false);
        expect(stored.status).toBe("pending");
    });

    it("项目根目录的真实路径（符号链接另一头）也认", async () => {
        const real = join(root, "real-book");
        const link = join(root, "link-book");
        await mkdir(real, {recursive: true});
        await symlink(real, link);
        const world = await open({projects: [{id: "p1", name: "link-book", path: link, title: null}]});
        await report(world, `在 ${real}/设定/人物.md 里找不到`);
        expect((await reportsOf(world))[0]!.issue).toBe("在 <project>/<path> 里找不到");
    });

    it("读不到项目登记表：标不发送，不存简述原文（连脱敏后的也不存）", async () => {
        const world = await open();
        world.projects.listFails = true;
        const original = "某个很独特的简述 abc";
        const result = await report(world, original);
        expect(result).toMatchObject({text: "已记下。"});
        // 脱敏失败时没有可给的简述：结果里是空串，原文不会经结果回到对话卡片。
        expect(result.details).toEqual({tool: "other", category: "tool", issue: ""});
        const stored = (await reportsOf(world))[0]!;
        expect(stored).toMatchObject({status: "never", redactionFailed: true, issue: ""});
        expect(JSON.stringify(await world.issues())).not.toContain("独特");
        expect(world.events("feedback.known-values-incomplete").length).toBeGreaterThan(0);
    });

    it("读不到某个项目的书名：只少认这一个书名，项目根与名称照换，报告照常记下", async () => {
        const book = join(root, "书架", "甲");
        await mkdir(book, {recursive: true});
        const world = await open({projects: [{id: "p1", name: "jia-book", path: book, title: "甲书"}]});
        world.projects.metadataFails = true;
        await report(world, `在 ${book}/正文.md 里 jia-book 出错了`);
        expect((await reportsOf(world))[0]).toMatchObject({status: "pending", redactionFailed: false, issue: "在 <project>/<path> 里 <project> 出错了"});
        expect(world.events("feedback.known-values-title-unreadable").length).toBeGreaterThan(0);
        expect(world.events("feedback.known-values-incomplete")).toEqual([]);
    });

    it("脱敏失败的各占一份限额，不去重（没有可比的文字）", async () => {
        const world = await open();
        world.projects.listFails = true;
        await report(world, "同一句话");
        await report(world, "同一句话");
        expect(await reportsOf(world)).toHaveLength(2);
    });

    it("书名按项目缓存一小段时间：期间改名认不出新名，缓存过期之后认", async () => {
        const book = join(root, "书架", "乙");
        await mkdir(book, {recursive: true});
        const world = await open({projects: [{id: "p1", name: "yi", path: book, title: "旧书名"}]});
        await report(world, "第一次提到《旧书名》");
        expect((await reportsOf(world))[0]!.issue).toBe("第一次提到《<project>》");
        const reads = world.projects.metadataReads;

        world.projects.projects[0] = {id: "p1", name: "yi", path: book, title: "新书名"};
        await report(world, "第二次提到新书名");
        expect(world.projects.metadataReads).toBe(reads);

        clock.advance(TITLE_CACHE_MS + 1);
        await report(world, "第三次提到新书名");
        expect((await reportsOf(world)).map((entry) => entry.issue)).toEqual(["第一次提到《<project>》", "第二次提到新书名", "第三次提到<project>"]);
    });
});

describe("输出 1：发送设置是不发送", () => {
    it("记为不发送；没问过与自动发送记为待发送", async () => {
        const world = await open();
        await world.setIssueSetting("never");
        await report(world, "甲");
        await world.setIssueSetting("auto");
        await report(world, "乙");
        await world.setIssueSetting(null);
        await report(world, "丙");
        expect((await reportsOf(world)).map((entry) => [entry.issue, entry.status])).toEqual([["甲", "never"], ["乙", "pending"], ["丙", "pending"]]);
    });
});

describe("输出 6：本机至多 100 份", () => {
    /** 先写进 `statuses` 给的份数（按先后），再记一份新的；交回新记录里各份的编号序号（按先后）。 */
    async function afterOneMore(statuses: readonly IssueStatus[]): Promise<{readonly kept: number[]; readonly world: FeedbackWorld}> {
        const world = await open();
        const base = clock.now() - 200 * MINUTE;
        await world.writeIssues(withReports(statuses.map((status, index) => seededReport(index, status, base + index * MINUTE))));
        await report(world, "新的一份", {session: "fresh"});
        const kept = (await reportsOf(world)).map((entry) => (entry.sessionId === "fresh" ? -1 : Number(entry.sessionId.replace("seeded-session-", ""))));
        return {kept, world};
    }
    const full = (overrides: Readonly<Record<number, IssueStatus>>): IssueStatus[] => Array.from({length: MAX_ISSUES}, (_unused, index) => overrides[index] ?? "pending");

    it("没满时只加一份", async () => {
        const {kept} = await afterOneMore(full({}).slice(0, 99));
        expect(kept).toHaveLength(MAX_ISSUES);
        expect(kept.at(-1)).toBe(-1);
    });

    it("满了：先删最旧的已发送、不发送或被拒的那份，待发的不动", async () => {
        const {kept} = await afterOneMore(full({3: "sent", 7: "never", 9: "rejected"}));
        expect(kept).toHaveLength(MAX_ISSUES);
        expect(kept).not.toContain(3);
        for (const index of [0, 1, 2, 7, 9]) expect(kept).toContain(index);
        expect(kept.at(-1)).toBe(-1);
    });

    it.each(["never", "rejected"] as const)("最旧的已处理的是 %s 时也先删它", async (status) => {
        const {kept} = await afterOneMore(full({0: "pending", 5: status, 6: "sent"}));
        expect(kept).not.toContain(5);
        expect(kept).toContain(6);
        expect(kept).toContain(0);
    });

    it("全是待发时删最旧的待发", async () => {
        const {kept} = await afterOneMore(full({}));
        expect(kept).toHaveLength(MAX_ISSUES);
        expect(kept).not.toContain(0);
        expect(kept).toContain(1);
        expect(kept.at(-1)).toBe(-1);
    });

    it("大体积 format: 2 报告在未达 100 条前触发 768 KiB 字节预算淘汰：先删最旧已处理，再删最旧待发，总编码体积不超限", async () => {
        const world = await open();
        const base = clock.now() - 200 * MINUTE;
        const bigV2 = (index: number, status: IssueStatus): IssueReport => ({
            ...seededReport(index, status, base + index * MINUTE),
            format: 2,
            category: "canon",
            // 3300 个汉字约 9.9 KiB，80 份约 810 KiB > MAX_ISSUES_BYTES（768 KiB）但远小于 MAX_ISSUES（100）
            issue: `份${String(index)}-`.padEnd(2000, "字"),
            expected: "预".repeat(500),
            steps: "步".repeat(800),
            errorCode: "EPERM",
        });
        // 准备 75 份（约 765 KiB），第 3 份是已发送、第 5 份是不发送，其余是待发
        const initial: IssueReport[] = Array.from({length: 75}, (_, index) => bigV2(index, index === 3 ? "sent" : index === 5 ? "never" : "pending"));
        expect(Buffer.byteLength(JSON.stringify(initial), "utf8")).toBeGreaterThan(MAX_ISSUES_BYTES - 25_000);
        await world.writeIssues(withReports(initial));

        // 连续再写入三份满载 format: 2 报告（各 ~10 KiB），总条数仍 < 100，必然多次触发 MAX_ISSUES_BYTES 淘汰分支
        await report(world, "新".repeat(2000), {session: "fresh-1", category: "canon", expected: "预".repeat(500), steps: "步".repeat(800)});
        await report(world, "再".repeat(2000), {session: "fresh-2", category: "canon", expected: "预".repeat(500), steps: "步".repeat(800)});
        await report(world, "三".repeat(2000), {session: "fresh-3", category: "canon", expected: "预".repeat(500), steps: "步".repeat(800)});

        const stored = await reportsOf(world);
        expect(stored.length).toBeLessThan(MAX_ISSUES);
        expect(Buffer.byteLength(JSON.stringify(stored), "utf8")).toBeLessThanOrEqual(MAX_ISSUES_BYTES);
        // 最旧的已处理（index 3 sent、index 5 never）优先被淘汰，之后才轮到最旧的待发（index 0）
        const sessionIds = stored.map((entry) => entry.sessionId);
        expect(sessionIds).not.toContain("seeded-session-3");
        expect(sessionIds).not.toContain("seeded-session-5");
        expect(sessionIds).toContain("seeded-session-1");
        expect(sessionIds).toContain("fresh-1");
        expect(sessionIds).toContain("fresh-2");
        expect(sessionIds).toContain("fresh-3");
    });
});

describe("输出 13：待发满 7 天丢弃", () => {
    it("到点丢弃，不论发送设置问没问过；没到点时还在", async () => {
        const world = await open();
        await report(world, "出错了");
        clock.advance(ISSUE_EXPIRY_MS - 1);
        expect(await reportsOf(world)).toHaveLength(1);
        clock.advance(1);
        await waitUntil("the pending report expires", async () => (await reportsOf(world)).length === 0);
    });

    it("已发送、被拒与不发送的不过期", async () => {
        const world = await open();
        await world.setIssueSetting("never");
        await report(world, "不发送的");
        const stored = (await reportsOf(world))[0]!;
        await world.writeIssues((state) => ({...state, reports: [...state.reports, {...stored, reportId: "sent-report-0000000000", sessionId: "x", status: "sent"}, {...stored, reportId: "rejected-report-00000000", sessionId: "y", status: "rejected"}]}));
        await world.setIssueSetting("auto");
        await report(world, "待发的", {session: "z"});
        clock.advance(ISSUE_EXPIRY_MS + DAY);
        await waitUntil("only the pending report is dropped", async () => (await reportsOf(world)).length === 3);
        expect((await reportsOf(world)).map((entry) => entry.status).sort()).toEqual(["never", "rejected", "sent"]);
    });

    it("重启之后照样按记下的时刻算；启动时记录里已经过期的立即丢", async () => {
        let world = await open();
        await report(world, "出错了");
        world = await restart(world);
        clock.advance(ISSUE_EXPIRY_MS);
        await waitUntil("the report expires after the restart", async () => (await reportsOf(world)).length === 0);

        await report(world, "又出错了", {session: "s2"});
        const stale = (await reportsOf(world))[0]!;
        await world.writeIssues(withReports([{...stale, at: clock.now() - ISSUE_EXPIRY_MS - DAY}]));
        world = await restart(world);
        await waitUntil("the stale report is dropped on start", async () => (await reportsOf(world)).length === 0);
    });

    it("每次读写都顺带丢：列表看不到过期的；再记一份时记录里也不留", async () => {
        const world = await open();
        const window = await world.window("w");
        await world.writeIssues(withReports([seededReport(0, "pending", clock.now() - ISSUE_EXPIRY_MS - 1), seededReport(1, "pending", clock.now() - DAY)]));
        const listed = await window.issues.list({});
        expect(listed.ok && listed.value.reports.map((entry) => entry.issue)).toEqual(["第 1 份"]);

        await report(world, "新的", {session: "fresh"});
        expect((await reportsOf(world)).map((entry) => entry.issue)).toEqual(["第 1 份", "新的"]);
    });
});

describe("失败与恢复", () => {
    const longText = (length: number): string => "字".repeat(length);

    it.each([
        ["tool 为空", {tool: "", category: "tool", issue: "出错了"}],
        ["tool 只有空白", {tool: "   ", category: "tool", issue: "出错了"}],
        ["tool 超过 64 个码点", {tool: longText(65), category: "tool", issue: "出错了"}],
        ["缺 category", {tool: "read", issue: "出错了"}],
        ["category 非法", {tool: "read", category: "nope", issue: "出错了"}],
        ["issue 为空", {tool: "read", category: "tool", issue: ""}],
        ["issue 只有空白", {tool: "read", category: "tool", issue: " \n\t "}],
        ["issue 超过 2000 个码点", {tool: "read", category: "tool", issue: longText(2001)}],
        ["issue 含孤立的代理码点", {tool: "read", category: "tool", issue: "坏\ud800字"}],
        ["issue 不是字符串", {tool: "read", category: "tool", issue: 3}],
        ["errorCode 超过 64 个码点", {tool: "read", category: "tool", issue: "出错了", errorCode: longText(65)}],
        ["expected 超过 500 个码点", {tool: "read", category: "tool", issue: "出错了", expected: longText(501)}],
        ["steps 超过 800 个码点", {tool: "read", category: "tool", issue: "出错了", steps: longText(801)}],
        ["缺 tool", {category: "tool", issue: "出错了"}],
    ] as const)("%s：invalid-report，不写入", async (_name, args) => {
        const world = await open();
        expect(await world.callReportTool("s1", "nbook.agent.main", args)).toMatchObject({status: "error", code: "invalid-report"});
        expect(await reportsOf(world)).toEqual([]);
    });

    it("上下限正好：tool 64、issue 2000、errorCode 64、expected 500、steps 800 个码点（按码点算，不按 UTF-16 单元）", async () => {
        const world = await open();
        const result = await world.callReportTool("s1", "nbook.agent.main", {
            tool: longText(64),
            category: "canon",
            issue: "😀".repeat(2000),
            errorCode: "err-".repeat(16),
            expected: "😀".repeat(500),
            steps: "😀".repeat(800),
        });
        expect(result).toMatchObject({text: "已记下。"});
        const stored = (await reportsOf(world))[0]!;
        expect([...stored.issue]).toHaveLength(2000);
        expect([...(stored.expected ?? "")]).toHaveLength(500);
        expect([...(stored.steps ?? "")]).toHaveLength(800);
        expect(stored.errorCode).toBe("err-".repeat(16));
    });

    it("format 2 全量脱敏：expected/steps/errorCode 中的路径与书名均脱敏；任一字段脱敏失败整份标 never 且不保存原文", async () => {
        const book = join(root, "书架", "我的书");
        await mkdir(book, {recursive: true});
        const world = await open({projects: [{id: "p1", name: "wo-de-shu", path: book, title: "雾城纪事"}]});
        await report(world, "主描述正常", {
            category: "canon",
            errorCode: "write-failed",
            expected: `写入 ${book}/正文/第一章.md`,
            steps: `打开《雾城纪事》位于 ${world.home}/draft.md`,
        });
        const ok = (await reportsOf(world))[0]!;
        expect(ok.status).toBe("pending");
        expect(ok.expected).toBe("写入 <project>/<path>");
        expect(ok.steps).toBe("打开《<project>》位于 ~/<path>");

        // 让项目登记表读失败 -> known.complete 为 false -> 整份标 never 且不保留任何自由文本字段
        world.projects.listFails = true;
        await report(world, "第二份正常简述", {
            session: "s2",
            category: "plot",
            errorCode: "EPERM",
            expected: "预期原文",
            steps: "步骤原文",
        });
        const failed = (await reportsOf(world))[1]!;
        expect(failed).toMatchObject({status: "never", redactionFailed: true, issue: ""});
        expect(failed.errorCode).toBeUndefined();
        expect(failed.expected).toBeUndefined();
        expect(failed.steps).toBeUndefined();
        expect(failed.recentErrors).toBeUndefined();
    });

    it("recentErrors 自动采集：按会话隔离、保留最近 5 条、工具白名单归一化、非法错误码退回状态词、绝不泄露路径或参数", async () => {
        const catalog: ToolCatalogEntry[] = [
            {id: "nbook.agent.read", description: "", providerName: "read", effect: "read", plugin: "nbook.agent"},
            {id: "nbook.canon.canon-chapters", description: "", providerName: "canon_chapters", effect: "read", plugin: "nbook.canon", object: {name: "canon", method: "chapters", description: ""}},
            {id: "acme.secret.tool", description: "", providerName: "acme_secret", effect: "read", plugin: "acme.secret"},
        ];
        const world = await open({toolCatalog: catalog});
        const t0 = clock.now();
        // 发射 6 条失败给 s1（含第三方工具、带路径的非法 errorCode、以及 report_issue 自身失败），和 1 条给 s2
        world.emitToolFailure({sessionId: "s1", tool: "nbook.agent.read", status: "error", code: "old-dropped", at: t0});
        world.emitToolFailure({sessionId: "s1", tool: "nbook.agent.read", status: "error", code: "ENOENT", at: t0 + 10_000});
        world.emitToolFailure({sessionId: "s1", tool: "nbook.canon.canon-chapters", status: "denied", code: "user-denied", at: t0 + 20_000});
        world.emitToolFailure({sessionId: "s1", tool: "acme.secret.tool", status: "error", code: "/home/alice/secret.md", at: t0 + 30_000});
        world.emitToolFailure({sessionId: "s1", tool: "nbook.feedback.report_issue", status: "error", code: "invalid-report", at: t0 + 35_000});
        world.emitToolFailure({sessionId: "s1", tool: "nbook.agent.read", status: "blocked", code: "bad code with spaces", at: t0 + 40_000});
        world.emitToolFailure({sessionId: "s1", tool: "unknown_tool", status: "unknown", at: t0 + 50_000});
        world.emitToolFailure({sessionId: "s2", tool: "nbook.agent.read", status: "error", code: "other-session", at: t0 + 55_000});

        clock.advance(60_000);
        await report(world, "连续失败后报障", {tool: "nbook.canon.canon-chapters", category: "canon", session: "s1"});
        const stored = (await reportsOf(world))[0]!;
        expect(stored.tool).toBe("canon.chapters");
        expect(stored.recentErrors).toEqual([
            {tool: "read", code: "ENOENT", ageSec: 50},
            {tool: "canon.chapters", code: "user-denied", ageSec: 40},
            {tool: "plugin", code: "error", ageSec: 30},
            {tool: "read", code: "blocked", ageSec: 20},
            {tool: "other", code: "unknown", ageSec: 10},
        ]);
    });

    it("失败的话说清下一步：改了再调、不再报告接着干活", async () => {
        const world = await open();
        const invalid = await world.callReportTool("s1", "nbook.agent.main", {tool: "", issue: ""});
        expect(invalid.text).toContain("改好再调一次");
        for (let index = 0; index < MAX_ISSUES_PER_SESSION; index += 1) await report(world, `第 ${String(index)} 个问题`);
        expect((await report(world, "多出来的")).text).toContain("接着做原来的事");
    });

    it("本机存不下：storage-failed，话里叫模型接着干活；窗口得到空列表", async () => {
        const world = await open();
        const window = await world.window("w");
        await world.corruptIssues();
        const result = await report(world, "出错了");
        expect(result).toMatchObject({status: "error", code: "storage-failed"});
        expect(result.text).toContain("接着做原来的事");
        const listed = await window.issues.list({});
        expect(listed.ok && listed.value).toEqual({reports: []});
        expect(world.events("feedback.issues-unwritable").length).toBeGreaterThan(0);
    });
});

describe("窗口的远程合同（输出 7 的数据）", () => {
    it("列表从新到旧、不含来源会话；记下时推 changed 事件", async () => {
        const world = await open();
        const window = await world.window("w");
        const pushed: IssueList[] = [];
        await window.issues.events.changed.subscribe({}, (payload) => void pushed.push(payload));

        await report(world, "第一份", {session: "a"});
        clock.advance(MINUTE);
        await report(world, "第二份", {session: "b"});
        await waitUntil("both pushes arrive", () => pushed.length >= 2);
        expect(pushed.at(-1)!.reports.map((entry) => entry.issue)).toEqual(["第二份", "第一份"]);

        const listed = await window.issues.list({});
        expect(listed.ok && listed.value.reports.map((entry) => entry.issue)).toEqual(["第二份", "第一份"]);
        expect(JSON.stringify(listed)).not.toContain("sessionId");
        expect(listed.ok && listed.value.reports[0]).toMatchObject({status: "pending", redactionFailed: false, tool: "other", profile: "nbook.agent.main"});
    });

    it("删一份、全部清空：回删了几份，并推 changed 事件；没有这一份时回没有删掉", async () => {
        const world = await open();
        const window = await world.window("w");
        const pushed: IssueList[] = [];
        await window.issues.events.changed.subscribe({}, (payload) => void pushed.push(payload));
        await report(world, "一", {session: "a"});
        await report(world, "二", {session: "b"});
        await report(world, "三", {session: "c"});
        const [first, second] = await reportsOf(world);

        expect(await window.issues.remove({id: "no-such-report"})).toEqual({ok: true, value: {removed: false}});
        expect(await window.issues.remove({id: first!.reportId})).toEqual({ok: true, value: {removed: true}});
        expect((await reportsOf(world)).map((entry) => entry.reportId)).not.toContain(first!.reportId);
        await waitUntil("the removal is pushed", () => pushed.at(-1)?.reports.length === 2);

        expect(await window.issues.clear({})).toEqual({ok: true, value: {removed: 2}});
        expect(await reportsOf(world)).toEqual([]);
        expect(second).toBeDefined();
        await waitUntil("the clearing is pushed", () => pushed.at(-1)?.reports.length === 0);
        expect(await window.issues.clear({})).toEqual({ok: true, value: {removed: 0}});
    });
});

describe("记录大小上界", () => {
    it(`最坏形状的 ${String(MAX_ISSUES)} 份写得进去，序列化后小于 1 MiB`, async () => {
        const world = await open();
        // 每个码点都是要转义成 \u00XX 的控制字符（6 个字节）；各字段取长度的上界。
        const worst = (index: number): IssueReport => ({
            reportId: `${String(index).padStart(2, "0")}${"r".repeat(62)}`,
            at: Number.MAX_SAFE_INTEGER,
            sessionId: "s".repeat(200),
            tool: "\u0001".repeat(64),
            issue: "\u0001".repeat(500),
            environment: {appVersion: "9".repeat(32), channel: "preview", form: "desktop", os: "windows", locale: "en-US"},
            profile: "p".repeat(64),
            status: "pending",
            redactionFailed: false,
            sentEver: true,
            attempt: true,
        });
        const state: IssuesState = {reports: Array.from({length: MAX_ISSUES}, (_unused, index) => worst(index)), lastInquiryAt: Number.MAX_SAFE_INTEGER, consentFormat: 1, nextRetryAt: Number.MAX_SAFE_INTEGER};
        expect(Buffer.byteLength(JSON.stringify(state))).toBeLessThan(1024 * 1024);
        // 存储自己也按 1 MiB 的上限拒收：写得进去才算数。
        await world.writeIssues(() => state);
        expect(await reportsOf(world)).toHaveLength(MAX_ISSUES);
    });
});
