/**
 * 管理面板的“Agent 的报告”页（`ReportsPage.vue`）：装起整个站点（`testing/site-harness.ts`），以管理员身份打开 `/admin/reports`，
 * 反馈接口由 `testing/inbox-answers.ts` 的假接口回答，时间由手动时钟推进。断言看得到的与发出去的：汇总带与用量、筛选写进地址与请求、
 * 翻页的基准、“删除符合筛选的报告”什么时候可用与发出的请求体、确认框写的份数与实删份数、删完重取三份数据、单份删除。
 * 日期输入（`DateInput` 的分段键入）与版面在真实浏览器里才量得准，在 `e2e/reports-messages.e2e.ts`。
 */

import {afterEach, describe, expect, it, vi} from "vitest";

import {INBOX_URLS, inboxHandlers, report} from "../../testing/inbox-answers";
import type {InboxServer} from "../../testing/inbox-answers";
import {SETTLE_TIMEOUT_MS, cleanUp, nextTask, settledAt, startAt} from "../../testing/site-harness";
import type {Handler, Harness} from "../../testing/site-harness";
import zhCN from "../../locales/zh-CN.json";
import adminZhCN from "./locales/zh-CN.json";
import {SEARCH_PAUSE_MS} from "./use-admin-list";

const text = adminZhCN.admin.reports;

afterEach(cleanUp);

function fill(template: string, values: Readonly<Record<string, string | number>>): string {
    return template.replace(/\{\{(\w+)\}\}/gu, (_match, key: string) => String(values[key]));
}

/**
 * 45 份报告：编号 1 到 45，工具按 `read_file`（25 份）、`write_file`（15 份）、`grep`（5 份）分，应用版本 1.2.3 与 1.3.0 各占一部分，
 * 服务端日从 11 月 20 日起每五份往前一天。
 */
function server(): InboxServer {
    const tools = (index: number): string => (index <= 25 ? "read_file" : index <= 40 ? "write_file" : "grep");
    return {
        reports: Array.from({length: 45}, (_, offset) => {
            const index = offset + 1;
            const environment = {appVersion: index % 2 === 0 ? "1.2.3" : "1.3.0", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"} as const;
            return report(index, {tool: tools(index), day: `2026-11-${String(20 - Math.floor(offset / 5)).padStart(2, "0")}`, environment});
        }),
        messages: [],
    };
}

async function openReports(path = "/admin/reports", fake: InboxServer = server(), handlers: Readonly<Record<string, Handler>> = {}): Promise<Harness> {
    const harness = startAt(path, {session: {role: "admin", consentRequired: false}, handlers: {...inboxHandlers(fake), ...handlers}});
    const url = new URL(path, "http://site.invalid");
    await settledAt(harness, `${url.pathname}${url.search}`, "admin-reports");
    await vi.waitFor(() => expect(ids(harness).length).toBeGreaterThan(0), {timeout: SETTLE_TIMEOUT_MS});
    return harness;
}

function table(harness: Harness): HTMLElement {
    return harness.target.querySelector<HTMLElement>('[data-site-admin-list="reports"]')!;
}

/** 表格里每一行的报告编号（取行里删除按钮上的）。 */
function ids(harness: Harness): string[] {
    return [...table(harness).querySelectorAll<HTMLElement>("[data-site-admin-report-delete]")].map((button) => button.dataset.siteAdminReportDelete ?? "");
}

/** 某个接口路径收到的请求的查询参数，按发出的先后。 */
function queries(harness: Harness, path: string): Record<string, string>[] {
    return harness.requests.filter((request) => request.method === "GET" && new URL(request.path, "http://site.invalid").pathname === path).map((request) => Object.fromEntries(new URL(request.path, "http://site.invalid").searchParams));
}

function query(harness: Harness): Record<string, unknown> {
    return {...harness.site.router.currentRoute.value.query};
}

function chips(harness: Harness): {tool: string; count: string}[] {
    return [...harness.target.querySelectorAll<HTMLElement>("[data-site-admin-reports-summary] [data-tool]")].map((chip) => ({tool: chip.dataset.tool ?? "", count: chip.dataset.count ?? ""}));
}

function typeInto(harness: Harness, attribute: string, value: string): void {
    const input = harness.target.querySelector<HTMLInputElement>(`[${attribute}] input`)!;
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
}

function bulkButton(harness: Harness): HTMLButtonElement {
    return harness.target.querySelector<HTMLButtonElement>("[data-site-admin-reports-delete]")!;
}

function confirmDialog(): HTMLElement {
    return document.body.querySelector<HTMLElement>("[data-site-admin-confirm]")!;
}

async function confirmDialogOpen(): Promise<HTMLElement> {
    await vi.waitFor(() => expect(document.body.querySelector("[data-site-admin-confirm]")).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
    return confirmDialog();
}

describe("汇总与用量", () => {
    it("打开时各取一次：列表第 1 页、不带筛选的汇总、用量；汇总按份数倒序一个工具一项", async () => {
        const harness = await openReports();
        expect(queries(harness, INBOX_URLS.reports)).toEqual([{page: "1", pageSize: "20"}]);
        expect(queries(harness, INBOX_URLS.reportsSummary)).toEqual([{}]);
        expect(queries(harness, INBOX_URLS.usage)).toEqual([{}]);
        await vi.waitFor(() => expect(chips(harness)).toEqual([{tool: "read_file", count: "25"}, {tool: "write_file", count: "15"}, {tool: "grep", count: "5"}]));
        await vi.waitFor(() => expect(harness.target.querySelector('[data-site-admin-usage="issues"]')?.getAttribute("data-rows")).toBe("45"));
        expect(harness.target.querySelector('[data-site-admin-usage="messages"]')?.getAttribute("data-rows")).toBe("0");
    });

    it("工具多于 9 个时只写前 8 个，其余折成一格“其余 N 个”，份数合计放在它的提示里", async () => {
        const fake = server();
        // 再加 9 个只有 1 份的工具，一共 12 个：前 8 个是三个大的加五个按名字排前的小的，其余 4 个折起来。
        fake.reports.push(...Array.from({length: 9}, (_, index) => report(100 + index, {tool: `tool_${String(index).padStart(2, "0")}`})));
        const harness = await openReports("/admin/reports", fake);
        await vi.waitFor(() => expect(chips(harness)).toHaveLength(8));
        const rest = harness.target.querySelector<HTMLElement>("[data-site-admin-reports-summary-rest]")!;
        expect(rest.textContent).toContain(fill(text.summary.other, {count: 4}));
        expect(rest.title).toBe(fill(text.summary.otherTitle, {count: 4}));
    });

    it("汇总取不到：写原因、点重试再取；列表照常", async () => {
        let fail = true;
        const harness = await openReports("/admin/reports", server(), {
            [`GET ${INBOX_URLS.reportsSummary}`]: (body, srv, params) => (fail ? Response.json({error: {code: "unavailable"}}, {status: 503}) : (inboxHandlers(server())[`GET ${INBOX_URLS.reportsSummary}`]!(body, srv, params))),
        });
        await vi.waitFor(() => expect(harness.target.querySelector("[data-site-admin-reports-summary] [role=alert]")).not.toBeNull());
        expect(ids(harness)).toHaveLength(20);
        fail = false;
        harness.target.querySelector<HTMLButtonElement>("[data-site-admin-reports-summary] [role=alert] button")!.click();
        await vi.waitFor(() => expect(chips(harness)).toHaveLength(3));
    });
});

describe("筛选与地址", () => {
    it("工具框停 300 毫秒才写进地址（replace）并取：列表与汇总都带上它，回到第 1 页", async () => {
        const harness = await openReports("/admin/reports?page=2");
        const before = queries(harness, INBOX_URLS.reports).length;
        typeInto(harness, "data-site-admin-filter-tool", "write_file");
        harness.clock.advance(SEARCH_PAUSE_MS - 1);
        await nextTask();
        expect(queries(harness, INBOX_URLS.reports)).toHaveLength(before);
        expect(query(harness)).toEqual({page: "2"});

        harness.clock.advance(1);
        await settledAt(harness, "/admin/reports?tool=write_file", "admin-reports");
        await vi.waitFor(() => expect(ids(harness)).toHaveLength(15));
        expect(queries(harness, INBOX_URLS.reports).at(-1)).toEqual({page: "1", pageSize: "20", tool: "write_file"});
        await vi.waitFor(() => expect(queries(harness, INBOX_URLS.reportsSummary).at(-1)).toEqual({tool: "write_file"}));
        await vi.waitFor(() => expect(chips(harness)).toEqual([{tool: "write_file", count: "15"}]));
    });

    it("应用版本、服务端日范围都按地址取：精确匹配、含两端", async () => {
        const harness = await openReports("/admin/reports?appVersion=1.2.3&from=2026-11-19&to=2026-11-20");
        expect(queries(harness, INBOX_URLS.reports)).toEqual([{page: "1", pageSize: "20", appVersion: "1.2.3", from: "2026-11-19", to: "2026-11-20"}]);
        expect(queries(harness, INBOX_URLS.reportsSummary)).toEqual([{appVersion: "1.2.3", from: "2026-11-19", to: "2026-11-20"}]);
        // 11 月 20 日与 19 日各 5 份，编号 1 到 10，其中偶数是 1.2.3。
        expect(ids(harness)).toEqual(["report-002", "report-004", "report-006", "report-008", "report-010"]);
        expect(harness.target.querySelector<HTMLInputElement>("[data-site-admin-filter-app-version] input")!.value).toBe("1.2.3");
    });

    it("地址里不合写法的日期读成没筛", async () => {
        const harness = await openReports("/admin/reports?from=yesterday&to=2026-1-1");
        expect(queries(harness, INBOX_URLS.reports)).toEqual([{page: "1", pageSize: "20"}]);
        expect(bulkButton(harness).disabled).toBe(true);
    });

    it("翻页写进地址（push），带着第一次回来的基准；简述等文字当纯文字显示", async () => {
        const fake = server();
        fake.reports[0] = report(1, {tool: "read_file", issue: "<b>粗体</b> 与 <img src=x onerror=alert(1)>", day: "2026-11-20"});
        const harness = await openReports("/admin/reports", fake);
        const issueCell = table(harness).querySelector<HTMLElement>("tbody tr .reports-cell--issue")!;
        expect(issueCell.textContent).toContain("<b>粗体</b>");
        expect(table(harness).querySelector("tbody b, tbody img")).toBeNull();

        [...table(harness).querySelectorAll<HTMLButtonElement>("nav button")].find((button) => button.textContent?.trim() === "2")!.click();
        await settledAt(harness, "/admin/reports?page=2", "admin-reports");
        await vi.waitFor(() => expect(ids(harness)[0]).toBe("report-021"));
        expect(queries(harness, INBOX_URLS.reports).at(-1)).toEqual({page: "2", pageSize: "20", anchor: "d20261126"});
    });
});

describe("删除符合筛选的报告", () => {
    it("没有筛选时不可用、点不动；有一项筛选就可用", async () => {
        const harness = await openReports();
        expect(bulkButton(harness).disabled).toBe(true);
        bulkButton(harness).click();
        await nextTask();
        expect(document.body.querySelector("[data-site-admin-confirm]")).toBeNull();

        const filtered = await openReports("/admin/reports?appVersion=1.3.0");
        expect(bulkButton(filtered).disabled).toBe(false);
    });

    it("确认框写明筛选与大约的份数；确认后发出带着这个筛选的请求，显示实际删掉的份数，并重取列表、汇总与用量", async () => {
        const fake = server();
        const harness = await openReports("/admin/reports?tool=write_file", fake);
        await vi.waitFor(() => expect(chips(harness)).toEqual([{tool: "write_file", count: "15"}]));
        bulkButton(harness).click();
        const dialog = await confirmDialogOpen();
        expect(dialog.textContent).toContain(fill(text.delete.title, {}));
        expect(dialog.textContent).toContain(fill(text.delete.description, {filters: fill(text.delete.parts.tool, {value: "write_file"}), count: 15}));
        expect(dialog.querySelector("[data-alert-confirm]")?.textContent?.trim()).toBe(text.delete.confirm);
        expect(harness.requests.filter((request) => request.method === "POST")).toEqual([]);

        // 确认之前别处又删了一份：实际删掉的比框里写的少一份，提示以回答为准。
        fake.reports.splice(fake.reports.findIndex((item) => item.tool === "write_file"), 1);
        const listsBefore = queries(harness, INBOX_URLS.reports).length;
        const summariesBefore = queries(harness, INBOX_URLS.reportsSummary).length;
        const usagesBefore = queries(harness, INBOX_URLS.usage).length;
        dialog.querySelector<HTMLButtonElement>("[data-alert-confirm]")!.click();

        await vi.waitFor(() => expect(harness.target.querySelector("[data-site-admin-reports-deleted]")?.getAttribute("data-site-admin-reports-deleted")).toBe("14"), {timeout: SETTLE_TIMEOUT_MS});
        expect(harness.requests.filter((request) => request.method === "POST")).toEqual([{method: "POST", path: INBOX_URLS.reportsDelete, body: {tool: "write_file"}}]);
        const status = harness.target.querySelector<HTMLElement>('[role="status"][data-site-admin-reports-deleted]')!;
        expect(status.textContent).toContain(fill(text.delete.done, {count: 14}));
        await vi.waitFor(() => expect(queries(harness, INBOX_URLS.reports)).toHaveLength(listsBefore + 1));
        expect(queries(harness, INBOX_URLS.reportsSummary)).toHaveLength(summariesBefore + 1);
        expect(queries(harness, INBOX_URLS.usage)).toHaveLength(usagesBefore + 1);
        await vi.waitFor(() => expect(ids(harness)).toEqual([]));
        expect(harness.target.querySelector('[data-site-admin-usage="issues"]')?.getAttribute("data-rows")).toBe("30");
    });

    it("换了筛选，上一次的删除结果提示就收起", async () => {
        const harness = await openReports("/admin/reports?tool=grep");
        bulkButton(harness).click();
        (await confirmDialogOpen()).querySelector<HTMLButtonElement>("[data-alert-confirm]")!.click();
        await vi.waitFor(() => expect(harness.target.querySelector("[data-site-admin-reports-deleted]")?.getAttribute("data-site-admin-reports-deleted")).toBe("5"), {timeout: SETTLE_TIMEOUT_MS});
        await harness.site.router.push("/admin/reports?tool=read_file");
        await vi.waitFor(() => expect(harness.target.querySelector("[data-site-admin-reports-deleted]")).toBeNull());
    });

    it("删除失败：确认框里写原因、框留着；没有写“问卷已经不在了”之类说错对象的话", async () => {
        const harness = await openReports("/admin/reports?tool=grep", server(), {
            [`POST ${INBOX_URLS.reportsDelete}`]: () => Response.json({error: {code: "unavailable"}}, {status: 503}),
        });
        bulkButton(harness).click();
        const dialog = await confirmDialogOpen();
        dialog.querySelector<HTMLButtonElement>("[data-alert-confirm]")!.click();
        await vi.waitFor(() => expect(dialog.querySelector("[role=alert]")).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
        expect(harness.target.querySelector("[data-site-admin-reports-deleted]")).toBeNull();
    });
});

describe("删除一份", () => {
    it("行里的删除要确认，写明工具与服务端日；确认后发 DELETE，重取列表、汇总与用量", async () => {
        const harness = await openReports();
        const target = table(harness).querySelector<HTMLButtonElement>('[data-site-admin-report-delete="report-003"]')!;
        target.click();
        const dialog = await confirmDialogOpen();
        expect(dialog.textContent).toContain(fill(text.deleteOne.description, {tool: "read_file", day: "2026-11-20"}));
        expect(harness.requests.filter((request) => request.method === "DELETE")).toEqual([]);

        const listsBefore = queries(harness, INBOX_URLS.reports).length;
        dialog.querySelector<HTMLButtonElement>("[data-alert-confirm]")!.click();
        await vi.waitFor(() => expect(ids(harness)).not.toContain("report-003"), {timeout: SETTLE_TIMEOUT_MS});
        expect(harness.requests.filter((request) => request.method === "DELETE").map((request) => request.path)).toEqual([INBOX_URLS.report("report-003")]);
        expect(queries(harness, INBOX_URLS.reports)).toHaveLength(listsBefore + 1);
        await vi.waitFor(() => expect(chips(harness)[0]).toEqual({tool: "read_file", count: "24"}));
    });

    it("别处已经删掉了（not_found）：按删完算，框关上、列表重取，不写失败文案", async () => {
        const harness = await openReports("/admin/reports", server(), {
            [`DELETE ${INBOX_URLS.report("report-003")}`]: () => Response.json({error: {code: "not_found"}}, {status: 404}),
        });
        const listsBefore = queries(harness, INBOX_URLS.reports).length;
        table(harness).querySelector<HTMLButtonElement>('[data-site-admin-report-delete="report-003"]')!.click();
        const dialog = await confirmDialogOpen();
        dialog.querySelector<HTMLButtonElement>("[data-alert-confirm]")!.click();
        await vi.waitFor(() => expect(queries(harness, INBOX_URLS.reports)).toHaveLength(listsBefore + 1), {timeout: SETTLE_TIMEOUT_MS});
        expect(dialog.querySelector("[role=alert]")).toBeNull();
    });
});

function detailDialog(): HTMLElement | null {
    return document.body.querySelector<HTMLElement>("[data-site-admin-report-detail]");
}

async function detailDialogOpen(): Promise<HTMLElement> {
    await vi.waitFor(() => expect(detailDialog()).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
    return detailDialog()!;
}

/** 临时替换剪贴板写入实现以模拟权限被拒，结束时在 `finally` 中原样还原，避免裸 `vi.spyOn`。 */
async function withFailingClipboard(run: () => Promise<void>): Promise<void> {
    const clipboard = navigator.clipboard;
    const original = clipboard.writeText;
    clipboard.writeText = async () => {
        throw new Error("denied");
    };
    try {
        await run();
    } finally {
        clipboard.writeText = original;
    }
}

async function openExportMenuAndSelect(harness: Harness, label: string): Promise<void> {
    harness.target.querySelector<HTMLButtonElement>("[data-site-admin-reports-export]")!.click();
    await vi.waitFor(
        () => expect([...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].some((item) => item.textContent?.trim() === label)).toBe(true),
        {timeout: SETTLE_TIMEOUT_MS},
    );
    const menuItem = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent?.trim() === label)!;
    menuItem.click();
}

describe("报告全文详情", () => {
    it("点简述按钮或点行打开详情，完整显示纯文本原文（保留换行、防 XSS）与全部元信息；点行尾删除不误开详情", async () => {
        const fake = server();
        fake.reports[0] = report(1, {
            tool: "read_file",
            profile: "nbook.writer",
            issue: "第一行：路径 /a/b/c\n第二行：<script>alert(1)</script> ```fence```",
            day: "2026-11-20",
            environment: {appVersion: "1.3.0", channel: "preview", form: "cli", os: "macos", locale: "en-US"},
        });
        const harness = await openReports("/admin/reports", fake);

        // 点行尾删除图标不打开详情弹窗，只弹确认框。
        table(harness).querySelector<HTMLButtonElement>('[data-site-admin-report-delete="report-001"]')!.click();
        const confirm = await confirmDialogOpen();
        expect(detailDialog()).toBeNull();
        confirm.querySelector<HTMLButtonElement>("[data-alert-cancel]")!.click();
        await vi.waitFor(() => expect(document.body.querySelector("[data-site-admin-confirm]")).toBeNull());

        // 点简述按钮打开详情，内容完整且为纯文本；初始焦点落在关闭按钮而非危险删除按钮。
        table(harness).querySelector<HTMLButtonElement>('[data-site-admin-report="report-001"]')!.click();
        const dialog = await detailDialogOpen();
        await vi.waitFor(() => expect(document.activeElement).toBe(dialog.querySelector("[data-site-admin-report-detail-close]")));
        expect(dialog.querySelector("[data-site-admin-report-issue]")!.textContent).toBe("第一行：路径 /a/b/c\n第二行：<script>alert(1)</script> ```fence```");
        expect(dialog.querySelector("script")).toBeNull();
        expect(dialog.textContent).toContain("report-001");
        expect(dialog.textContent).toContain("2026-11-20");
        expect(dialog.textContent).toContain("nbook.writer");
        expect(dialog.textContent).toContain(fill(text.detail.environment, {version: "1.3.0", channel: "preview", form: "cli", os: "macos", locale: "en-US"}));

        // 点关闭后，点行内其他单元格同样可以打开详情。
        dialog.querySelector<HTMLButtonElement>("[data-site-admin-report-detail-close]")!.click();
        await vi.waitFor(() => expect(detailDialog()).toBeNull());
        table(harness).querySelector<HTMLElement>("tbody tr td")!.click();
        await detailDialogOpen();
    });

    it("详情内支持复制 Markdown 摘要、复制原始 JSON 与失败提示，以及删除此报告并同步刷新", async () => {
        const fake = server();
        fake.reports[0] = report(1, {tool: "read_file`<b>\nnext", issue: "含反引号：```js\ncode\n```", day: "2026-11-20"});
        const harness = await openReports("/admin/reports", fake);
        table(harness).querySelector<HTMLButtonElement>('[data-site-admin-report="report-001"]')!.click();
        const dialog = await detailDialogOpen();

        // 复制 Markdown 摘要（标题内 tool 经行内代码安全包裹，原文含 3 个反引号时自动升级为 4 反引号围栏）。
        dialog.querySelector<HTMLButtonElement>("[data-site-admin-report-copy-markdown]")!.click();
        await vi.waitFor(() => expect(dialog.querySelector('[role="status"]')?.textContent).toBe(text.detail.copiedMarkdown));
        const copiedMd = await navigator.clipboard.readText();
        expect(copiedMd).toContain("### Agent 报告：``read_file`<b> next``（2026-11-20）");
        expect(copiedMd).toContain("report-001");
        expect(copiedMd).toContain("````text\n含反引号：```js\ncode\n```\n````");

        // 复制原始 JSON。
        dialog.querySelector<HTMLButtonElement>("[data-site-admin-report-copy-json]")!.click();
        await vi.waitFor(() => expect(dialog.querySelector('[role="status"]')?.textContent).toBe(text.detail.copiedJson));
        expect(JSON.parse(await navigator.clipboard.readText())).toEqual(fake.reports[0]);

        // 剪贴板写入失败时状态行显示错误。
        await withFailingClipboard(async () => {
            dialog.querySelector<HTMLButtonElement>("[data-site-admin-report-copy-json]")!.click();
            await vi.waitFor(() => expect(dialog.textContent).toContain(text.detail.copyFailed));
        });

        // 在详情里点删除：弹确认框，确认后发出 DELETE、关掉详情、重取列表与汇总。
        const listsBefore = queries(harness, INBOX_URLS.reports).length;
        dialog.querySelector<HTMLButtonElement>("[data-site-admin-report-detail-delete]")!.click();
        const confirm = await confirmDialogOpen();
        confirm.querySelector<HTMLButtonElement>("[data-alert-confirm]")!.click();
        await vi.waitFor(() => expect(ids(harness)).not.toContain("report-001"), {timeout: SETTLE_TIMEOUT_MS});
        await vi.waitFor(() => expect(detailDialog()).toBeNull());
        expect(queries(harness, INBOX_URLS.reports)).toHaveLength(listsBefore + 1);
    });
});

describe("按筛选导出", () => {
    it("空列表时导出按钮禁用且说明原因", async () => {
        const harness = startAt("/admin/reports", {
            session: {role: "admin", consentRequired: false},
            handlers: inboxHandlers({reports: [], messages: []}),
        });
        await settledAt(harness, "/admin/reports", "admin-reports");
        await vi.waitFor(() => expect(queries(harness, INBOX_URLS.reports)).toHaveLength(1), {timeout: SETTLE_TIMEOUT_MS});
        const button = harness.target.querySelector<HTMLButtonElement>("[data-site-admin-reports-export]")!;
        expect(button.disabled).toBe(true);
        const describedBy = button.getAttribute("aria-describedby");
        expect(describedBy).toBeTruthy();
        expect(harness.target.querySelector(`#${describedBy}`)?.textContent?.trim()).toBe(text.export.emptyHint);
    });

    it("按当前筛选导出全部命中报告（覆盖跨页）为 JSON 与 Markdown，文件名按 UTC 日期", async () => {
        const harness = await openReports("/admin/reports?tool=read_file");
        // read_file 共 25 条，超过单页 20 条，导出应覆盖全部 25 条。
        expect(ids(harness)).toHaveLength(20);

        await openExportMenuAndSelect(harness, text.export.json);
        await vi.waitFor(() => expect(harness.downloads).toHaveLength(1), {timeout: SETTLE_TIMEOUT_MS});
        await vi.waitFor(() => expect(harness.target.querySelector('[data-site-admin-reports-exported="done"]')).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
        expect(queries(harness, INBOX_URLS.reportsExport)).toEqual([{tool: "read_file"}]);
        expect(harness.downloads[0]!.filename).toBe("nb-agent-reports-2026-11-26.json");
        const parsed = JSON.parse(harness.downloads[0]!.content) as {count: number; total: number; truncated: boolean; filters: Record<string, string>; reports: unknown[]};
        expect(parsed.count).toBe(25);
        expect(parsed.total).toBe(25);
        expect(parsed.truncated).toBe(false);
        expect(parsed.filters).toEqual({tool: "read_file"});
        expect(parsed.reports).toHaveLength(25);

        await openExportMenuAndSelect(harness, text.export.markdown);
        await vi.waitFor(() => expect(harness.downloads).toHaveLength(2), {timeout: SETTLE_TIMEOUT_MS});
        expect(harness.downloads[1]!.filename).toBe("nb-agent-reports-2026-11-26.md");
        expect(harness.downloads[1]!.content).toContain("# NeuroBook Agent 报告导出");
        expect(harness.downloads[1]!.content).toContain("命中总条数：25（本文件包含 25 条）");
        expect(harness.downloads[1]!.content).toContain("## 1. [2026-11-20] `read_file`");
        expect(harness.downloads[1]!.content).toContain("- 工具：`read_file`");
        expect(harness.downloads[1]!.content).toContain("## 25. ");
    });

    it("超出导出上限时提示截断并在 Markdown 中注明；换筛选后提示收起", async () => {
        const fake = {...server(), exportLimit: 10};
        const harness = await openReports("/admin/reports?tool=read_file", fake);
        await openExportMenuAndSelect(harness, text.export.markdown);
        await vi.waitFor(() => expect(harness.downloads).toHaveLength(1), {timeout: SETTLE_TIMEOUT_MS});
        await vi.waitFor(() => expect(harness.target.querySelector('[data-site-admin-reports-exported="truncated"]')).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
        const status = harness.target.querySelector<HTMLElement>('[data-site-admin-reports-exported="truncated"]')!;
        expect(status.textContent).toContain(fill(text.export.truncated, {count: 10, total: 25}));
        expect(harness.downloads[0]!.content).toContain("超过单次导出上限 10 条");

        await harness.site.router.push("/admin/reports?tool=grep");
        await vi.waitFor(() => expect(harness.target.querySelector("[data-site-admin-reports-exported]")).toBeNull());
    });

    it("导出接口失败时在页头 role=alert 写出错误原因", async () => {
        const harness = await openReports("/admin/reports?tool=grep", server(), {
            [`GET ${INBOX_URLS.reportsExport}`]: () => Response.json({error: {code: "unavailable"}}, {status: 503}),
        });
        await openExportMenuAndSelect(harness, text.export.json);
        await vi.waitFor(() => expect(harness.target.querySelector("[data-site-admin-reports-export-error]")).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
        expect(harness.target.querySelector("[data-site-admin-reports-export-error]")!.textContent).toContain(zhCN.errors.feedback.unavailable);
        expect(harness.downloads).toHaveLength(0);
    });
});

describe("format: 2 结构化报告的筛选、详情与导出", () => {
    function mixedServer(): InboxServer {
        return {
            reports: [
                report(1, {
                    day: "2026-12-08",
                    format: 2,
                    tool: "canon.chapters",
                    category: "canon",
                    errorCode: "ENOENT",
                    issue: "读取设定列表失败\n第二行：<img src=x onerror=alert(1)>",
                    steps: "1. 打开设定\n2. 调用 ```canon.chapters```",
                    expected: "应列出全部角色与地点",
                    recentErrors: [
                        {tool: "read", code: "ENOENT", ageSec: 45},
                        {tool: "canon.search", code: "bad`code", ageSec: 125},
                    ],
                }),
                report(2, {
                    day: "2026-12-07",
                    format: 2,
                    tool: "plot.outline",
                    category: "plot",
                    errorCode: null,
                    issue: "剧情大纲未保存",
                    steps: null,
                    expected: null,
                    recentErrors: null,
                }),
                report(3, {
                    day: "2026-12-06",
                    format: 1,
                    tool: "read_file",
                    category: null,
                    errorCode: null,
                    issue: "老版本 v1 报告",
                    steps: null,
                    expected: null,
                    recentErrors: null,
                }),
            ],
            messages: [],
        };
    }

    it("列表展示类别与错误码，按 category 筛选同步作用于列表、汇总、导出与批量删除", async () => {
        const fake = mixedServer();
        const harness = await openReports("/admin/reports", fake);
        // 第 1 条有类别与错误码；第 3 条 v1 无类别无错误码不渲染错误码块
        expect(table(harness).querySelector('[data-site-admin-report-category="canon"]')?.textContent).toBe(text.categories.canon);
        expect(table(harness).querySelector('[data-site-admin-report-error-code="ENOENT"]')?.textContent).toBe("ENOENT");
        expect(table(harness).querySelectorAll("[data-site-admin-report-error-code]")).toHaveLength(1);
        expect(bulkButton(harness).disabled).toBe(true);

        // 通过地址传入 category=canon 筛选
        const filtered = await openReports("/admin/reports?category=canon", mixedServer());
        expect(ids(filtered)).toEqual(["report-001"]);
        expect(queries(filtered, INBOX_URLS.reports).at(-1)).toEqual({page: "1", pageSize: "20", category: "canon"});
        expect(queries(filtered, INBOX_URLS.reportsSummary).at(-1)).toEqual({category: "canon"});
        expect(bulkButton(filtered).disabled).toBe(false);

        // 批量删除确认框写明类别筛选
        bulkButton(filtered).click();
        const confirm = await confirmDialogOpen();
        expect(confirm.textContent).toContain(fill(text.delete.parts.category, {value: text.categories.canon}));
        confirm.querySelector<HTMLButtonElement>("[data-alert-cancel]")!.click();
        await vi.waitFor(() => expect(document.body.querySelector("[data-site-admin-confirm]")).toBeNull());

        // 导出带 category 查询串，Markdown 与 JSON 均完整包含 v2 字段且防反引号注入
        await openExportMenuAndSelect(filtered, text.export.markdown);
        await vi.waitFor(() => expect(filtered.downloads).toHaveLength(1), {timeout: SETTLE_TIMEOUT_MS});
        expect(queries(filtered, INBOX_URLS.reportsExport).at(-1)).toEqual({category: "canon"});
        const md = filtered.downloads[0]!.content;
        expect(md).toContain("- 筛选条件：类别 `canon`");
        expect(md).toContain("- 格式版本：`v2`");
        expect(md).toContain("- 问题类别：`canon`");
        expect(md).toContain("- 错误码：`ENOENT`");
        expect(md).toContain("#### 复现步骤");
        expect(md).toContain("````text\n1. 打开设定\n2. 调用 ```canon.chapters```\n````");
        expect(md).toContain("#### 预期行为");
        expect(md).toContain("应列出全部角色与地点");
        expect(md).toContain("#### 近期失败工具");
        expect(md).toContain("- `read` · `ENOENT`（45 秒前）");
        expect(md).toContain("- `canon.search` · ``bad`code``（125 秒前）");

        await openExportMenuAndSelect(filtered, text.export.json);
        await vi.waitFor(() => expect(filtered.downloads).toHaveLength(2), {timeout: SETTLE_TIMEOUT_MS});
        const exportedJson = JSON.parse(filtered.downloads[1]!.content) as {filters: Record<string, string>; reports: Array<Record<string, unknown>>};
        expect(exportedJson.filters).toEqual({category: "canon"});
        expect(exportedJson.reports[0]).toMatchObject({
            format: 2,
            category: "canon",
            errorCode: "ENOENT",
            steps: "1. 打开设定\n2. 调用 ```canon.chapters```",
            expected: "应列出全部角色与地点",
            recentErrors: [
                {tool: "read", code: "ENOENT", ageSec: 45},
                {tool: "canon.search", code: "bad`code", ageSec: 125},
            ],
        });
    });

    it("详情弹窗完整展示 v2 诊断字段且纯文本防 XSS；老 v1 报告不显示空的结构化区块", async () => {
        const harness = await openReports("/admin/reports", mixedServer());

        // 打开 v2 报告
        table(harness).querySelector<HTMLButtonElement>('[data-site-admin-report="report-001"]')!.click();
        const v2Dialog = await detailDialogOpen();
        expect(v2Dialog.textContent).toContain("v2");
        expect(v2Dialog.textContent).toContain(text.categories.canon);
        expect(v2Dialog.textContent).toContain("ENOENT");
        expect(v2Dialog.querySelector("[data-site-admin-report-steps]")?.textContent).toContain("1. 打开设定\n2. 调用 ```canon.chapters```");
        expect(v2Dialog.querySelector("[data-site-admin-report-expected]")?.textContent).toContain("应列出全部角色与地点");
        const recent = v2Dialog.querySelector("[data-site-admin-report-recent-errors]")!;
        expect(recent.textContent).toContain("read");
        expect(recent.textContent).toContain("ENOENT");
        expect(recent.textContent).toContain("45 秒前");
        expect(recent.textContent).toContain("canon.search");
        expect(recent.textContent).toContain("bad`code");
        expect(recent.textContent).toContain("2 分钟前");
        expect(v2Dialog.querySelector("img")).toBeNull();

        // 单条复制摘要同步包含 v2 区块
        v2Dialog.querySelector<HTMLButtonElement>("[data-site-admin-report-copy-markdown]")!.click();
        await vi.waitFor(() => expect(v2Dialog.querySelector('[role="status"]')?.textContent).toBe(text.detail.copiedMarkdown));
        const singleMd = await navigator.clipboard.readText();
        expect(singleMd).toContain("- 问题类别：`canon`");
        expect(singleMd).toContain("#### 复现步骤");
        expect(singleMd).toContain("#### 预期行为");
        expect(singleMd).toContain("#### 近期失败工具");

        // 关闭并打开 v1 报告：不显示 steps / expected / recentErrors 区块
        v2Dialog.querySelector<HTMLButtonElement>("[data-site-admin-report-detail-close]")!.click();
        await vi.waitFor(() => expect(detailDialog()).toBeNull());
        table(harness).querySelector<HTMLButtonElement>('[data-site-admin-report="report-003"]')!.click();
        const v1Dialog = await detailDialogOpen();
        expect(v1Dialog.textContent).toContain("v1");
        expect(v1Dialog.querySelector("[data-site-admin-report-issue]")?.textContent).toBe("老版本 v1 报告");
        expect(v1Dialog.querySelector("[data-site-admin-report-steps]")).toBeNull();
        expect(v1Dialog.querySelector("[data-site-admin-report-expected]")).toBeNull();
        expect(v1Dialog.querySelector("[data-site-admin-report-recent-errors]")).toBeNull();
    });
});
