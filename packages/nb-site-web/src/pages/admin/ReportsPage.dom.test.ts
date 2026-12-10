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
