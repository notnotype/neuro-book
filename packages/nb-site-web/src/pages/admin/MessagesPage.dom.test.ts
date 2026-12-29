/**
 * 管理面板的“用户反馈”页（`MessagesPage.vue`）：装起整个站点（`testing/site-harness.ts`），以管理员身份打开 `/admin/messages`，
 * 反馈接口由 `testing/inbox-answers.ts` 的假接口回答，时间由手动时钟推进。断言看得到的与发出去的：筛选写进地址与请求、联系方式搜索的停顿、
 * 点一份打开详情并自动标已读（已读的不重复调接口）、标回未读、表里这一行的标记立刻变而不重取列表、删除要确认、文字当纯文字显示。
 * 日期输入（`DateInput` 的分段键入）与版面在真实浏览器里才量得准，在 `e2e/reports-messages.e2e.ts`。
 */

import {afterEach, describe, expect, it, vi} from "vitest";

import {INBOX_URLS, inboxHandlers, message} from "../../testing/inbox-answers";
import type {InboxServer} from "../../testing/inbox-answers";
import {SETTLE_TIMEOUT_MS, cleanUp, nextTask, settledAt, startAt} from "../../testing/site-harness";
import type {Handler, Harness} from "../../testing/site-harness";
import zhCN from "../../locales/zh-CN.json";
import adminZhCN from "./locales/zh-CN.json";
import {SEARCH_PAUSE_MS} from "./use-admin-list";

const text = adminZhCN.admin.messages;

afterEach(cleanUp);

function fill(template: string, values: Readonly<Record<string, string | number>>): string {
    return template.replace(/\{\{(\w+)\}\}/gu, (_match, key: string) => String(values[key]));
}

/**
 * 45 份反馈：编号 1 到 45，类别按 problem、suggestion、other 轮流，3 的倍数已读，奇数留了联系方式（`user<n>@example.com`），
 * 第 1 份的正文有换行、带着像标签的字。服务端日从 11 月 20 日起每五份往前一天。
 */
function server(): InboxServer {
    const categories = ["problem", "suggestion", "other"] as const;
    return {
        reports: [],
        messages: Array.from({length: 45}, (_, offset) => {
            const index = offset + 1;
            return message(index, {
                category: categories[offset % 3]!,
                read: index % 3 === 0,
                contact: index % 2 === 1 ? `user${index}@example.com` : null,
                day: `2026-11-${String(20 - Math.floor(offset / 5)).padStart(2, "0")}`,
                ...(index === 1
                    ? {body: "第一行\n第二行 <script>alert(1)</script>", title: "<b>标题</b>", environment: {appVersion: "1.2.3", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"} as const}
                    : {}),
            });
        }),
    };
}

async function openMessages(path = "/admin/messages", fake: InboxServer = server(), handlers: Readonly<Record<string, Handler>> = {}): Promise<Harness> {
    const harness = startAt(path, {session: {role: "admin", consentRequired: false}, handlers: {...inboxHandlers(fake), ...handlers}});
    const url = new URL(path, "http://site.invalid");
    await settledAt(harness, `${url.pathname}${url.search}`, "admin-messages");
    await vi.waitFor(() => expect(ids(harness).length).toBeGreaterThan(0), {timeout: SETTLE_TIMEOUT_MS});
    return harness;
}

function table(harness: Harness): HTMLElement {
    return harness.target.querySelector<HTMLElement>('[data-site-admin-list="messages"]')!;
}

/** 表格里每一行的反馈编号。 */
function ids(harness: Harness): string[] {
    return [...table(harness).querySelectorAll<HTMLElement>("[data-site-admin-message]")].map((item) => item.dataset.siteAdminMessage ?? "");
}

function rowOf(harness: Harness, id: string): HTMLElement {
    return table(harness).querySelector<HTMLElement>(`[data-site-admin-message="${id}"]`)!;
}

/** 列表请求的查询参数，按发出的先后。 */
function listQueries(harness: Harness): Record<string, string>[] {
    return harness.requests.filter((request) => request.method === "GET" && request.path.startsWith(INBOX_URLS.messages)).map((request) => Object.fromEntries(new URL(request.path, "http://site.invalid").searchParams));
}

function query(harness: Harness): Record<string, unknown> {
    return {...harness.site.router.currentRoute.value.query};
}

function mutations(harness: Harness, method: string): {path: string; body: unknown}[] {
    return harness.requests.filter((request) => request.method === method).map(({path, body}) => ({path, body}));
}

function detail(): HTMLElement | null {
    return document.body.querySelector<HTMLElement>("[data-site-admin-message-detail]");
}

async function detailOpen(): Promise<HTMLElement> {
    await vi.waitFor(() => expect(detail()).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
    return detail()!;
}

describe("列表与筛选", () => {
    it("打开时取第 1 页、每页 20 条；每行带反馈编号与已读标记，未读的有“未读”标记", async () => {
        const harness = await openMessages();
        expect(listQueries(harness)).toEqual([{page: "1", pageSize: "20"}]);
        expect(ids(harness)).toHaveLength(20);
        expect(rowOf(harness, "message-001").dataset.read).toBe("false");
        expect(rowOf(harness, "message-003").dataset.read).toBe("true");
        const stateCell = (id: string): string => rowOf(harness, id).closest("tr")!.querySelectorAll("td")[4]!.textContent?.trim() ?? "";
        expect(stateCell("message-001")).toBe(text.unread);
        expect(stateCell("message-003")).toBe(text.read);
        // 没留联系方式的写明；留了的是原文。
        const contactCell = (id: string): string => rowOf(harness, id).closest("tr")!.querySelectorAll("td")[3]!.textContent?.trim() ?? "";
        expect(contactCell("message-002")).toBe(text.noContact);
        expect(contactCell("message-001")).toBe("user1@example.com");
    });

    it("类别筛选写进地址（push）并取，回到第 1 页；选“全部”时地址里不留参数", async () => {
        const harness = await openMessages("/admin/messages?page=2");
        harness.target.querySelector<HTMLButtonElement>('[data-site-admin-filter] button[data-filter-value="suggestion"]')!.click();
        await settledAt(harness, "/admin/messages?category=suggestion", "admin-messages");
        await vi.waitFor(() => expect(ids(harness)).toHaveLength(15));
        expect(listQueries(harness).at(-1)).toEqual({page: "1", pageSize: "20", category: "suggestion"});

        harness.target.querySelector<HTMLButtonElement>('[data-site-admin-filter] button[data-filter-value="all"]')!.click();
        await settledAt(harness, "/admin/messages", "admin-messages");
        await vi.waitFor(() => expect(ids(harness)).toHaveLength(20));
    });

    it("“只看未读”开关写进地址并取：只列未读的", async () => {
        const harness = await openMessages();
        const toggle = harness.target.querySelector<HTMLElement>("[data-site-admin-unread]")!;
        expect((toggle.querySelector("[role=switch]") ?? toggle).getAttribute("aria-checked")).toBe("false");
        (toggle.querySelector<HTMLElement>("[role=switch]") ?? toggle).click();
        await settledAt(harness, "/admin/messages?unread=true", "admin-messages");
        await vi.waitFor(() => expect(ids(harness)).toHaveLength(20));
        expect(listQueries(harness).at(-1)).toEqual({page: "1", pageSize: "20", unread: "true"});
        expect(ids(harness).every((id) => rowOf(harness, id).dataset.read === "false")).toBe(true);
        expect((harness.target.querySelector("[data-site-admin-unread] [role=switch]") ?? harness.target.querySelector("[data-site-admin-unread]"))!.getAttribute("aria-checked")).toBe("true");
    });

    it("联系方式搜索停 300 毫秒才写进地址（replace）并取：包含、不分大小写；框里是地址里的搜索词", async () => {
        const harness = await openMessages("/admin/messages?page=2");
        const before = listQueries(harness).length;
        const input = harness.target.querySelector<HTMLInputElement>("[data-site-admin-search] input")!;
        input.value = "USER1";
        input.dispatchEvent(new Event("input", {bubbles: true}));
        harness.clock.advance(SEARCH_PAUSE_MS - 1);
        await nextTask();
        expect(listQueries(harness)).toHaveLength(before);
        expect(query(harness)).toEqual({page: "2"});

        harness.clock.advance(1);
        await settledAt(harness, "/admin/messages?contact=USER1", "admin-messages");
        await vi.waitFor(() => expect(ids(harness)).toEqual(["message-001", "message-011", "message-013", "message-015", "message-017", "message-019"]));
        expect(listQueries(harness).at(-1)).toEqual({page: "1", pageSize: "20", contact: "USER1"});

        const reopened = await openMessages("/admin/messages?contact=user3");
        expect(reopened.target.querySelector<HTMLInputElement>("[data-site-admin-search] input")!.value).toBe("user3");
    });

    it("服务端日范围按地址取、含两端", async () => {
        const harness = await openMessages("/admin/messages?from=2026-11-19&to=2026-11-19");
        expect(listQueries(harness)).toEqual([{page: "1", pageSize: "20", from: "2026-11-19", to: "2026-11-19"}]);
        expect(ids(harness)).toEqual(["message-006", "message-007", "message-008", "message-009", "message-010"]);
    });
});

describe("详情与已读", () => {
    it("点标题打开详情：标题、类别、服务端日、联系方式、环境与正文全文都是纯文字，正文保留换行；未读的自动标已读，这一行立刻变而不重取列表", async () => {
        const harness = await openMessages();
        const listsBefore = listQueries(harness).length;
        rowOf(harness, "message-001").click();
        const dialog = await detailOpen();
        expect(dialog.textContent).toContain("<b>标题</b>");
        expect(dialog.textContent).toContain("user1@example.com");
        expect(dialog.textContent).toContain("2026-11-20");
        expect(dialog.textContent).toContain(fill(text.detail.environment, {version: "1.2.3", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"}));
        expect(dialog.querySelector("[data-site-admin-message-body]")!.textContent).toBe("第一行\n第二行 <script>alert(1)</script>");
        expect(dialog.querySelector("b, script")).toBeNull();

        await vi.waitFor(() => expect(mutations(harness, "PATCH")).toEqual([{path: INBOX_URLS.message("message-001"), body: {read: true}}]), {timeout: SETTLE_TIMEOUT_MS});
        await vi.waitFor(() => expect(rowOf(harness, "message-001").dataset.read).toBe("true"));
        expect(listQueries(harness)).toHaveLength(listsBefore);
        expect(rowOf(harness, "message-001").closest("tr")!.querySelectorAll("td")[4]!.textContent?.trim()).toBe(text.read);
    });

    it("点行的别处也能打开；已读的打开时不调接口", async () => {
        const harness = await openMessages();
        rowOf(harness, "message-003").closest("tr")!.querySelector("td")!.click();
        await detailOpen();
        await nextTask();
        expect(mutations(harness, "PATCH")).toEqual([]);
    });

    it("“标为未读”改回未读：表里这一行变回未读、按钮换成“标为已读”；再标已读也行", async () => {
        const harness = await openMessages();
        rowOf(harness, "message-003").click();
        const dialog = await detailOpen();
        dialog.querySelector<HTMLButtonElement>("[data-site-admin-message-unread]")!.click();
        await vi.waitFor(() => expect(mutations(harness, "PATCH")).toEqual([{path: INBOX_URLS.message("message-003"), body: {read: false}}]), {timeout: SETTLE_TIMEOUT_MS});
        await vi.waitFor(() => expect(rowOf(harness, "message-003").dataset.read).toBe("false"));
        await vi.waitFor(() => expect(dialog.querySelector("[data-site-admin-message-unread]")).toBeNull());
        dialog.querySelector<HTMLButtonElement>("[data-site-admin-message-read]")!.click();
        await vi.waitFor(() => expect(rowOf(harness, "message-003").dataset.read).toBe("true"));
        expect(mutations(harness, "PATCH").map((request) => request.body)).toEqual([{read: false}, {read: true}]);
    });

    it("标已读失败：状态行写原因，行的标记不变；详情照样开着", async () => {
        const harness = await openMessages("/admin/messages", server(), {
            [`PATCH ${INBOX_URLS.message("message-001")}`]: () => Response.json({error: {code: "unavailable"}}, {status: 503}),
        });
        rowOf(harness, "message-001").click();
        const dialog = await detailOpen();
        await vi.waitFor(() => expect(dialog.textContent).toContain(zhCN.errors.feedback.unavailable), {timeout: SETTLE_TIMEOUT_MS});
        expect(rowOf(harness, "message-001").dataset.read).toBe("false");
    });

    it("反馈已经被别处删掉了（标已读回 not_found）：详情关上、列表重取，不写失败文案", async () => {
        const harness = await openMessages("/admin/messages", server(), {
            [`PATCH ${INBOX_URLS.message("message-001")}`]: () => Response.json({error: {code: "not_found"}}, {status: 404}),
        });
        const listsBefore = listQueries(harness).length;
        rowOf(harness, "message-001").click();
        // 回答来得快，详情可能还没来得及被看见就关了：等的是重取列表与详情不在。
        await vi.waitFor(() => expect(listQueries(harness)).toHaveLength(listsBefore + 1), {timeout: SETTLE_TIMEOUT_MS});
        await vi.waitFor(() => expect(detail()).toBeNull());
        expect(mutations(harness, "PATCH")).toEqual([{path: INBOX_URLS.message("message-001"), body: {read: true}}]);
    });
});

describe("删除", () => {
    it("详情里的“删除”要确认，写明是哪一份；确认后发 DELETE、关掉详情、重取列表", async () => {
        const harness = await openMessages();
        rowOf(harness, "message-003").click();
        const dialog = await detailOpen();
        dialog.querySelector<HTMLButtonElement>("[data-site-admin-message-delete]")!.click();
        await vi.waitFor(() => expect(document.body.querySelector("[data-site-admin-confirm]")).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
        const confirm = document.body.querySelector<HTMLElement>("[data-site-admin-confirm]")!;
        expect(confirm.textContent).toContain(fill(text.deleteConfirm.description, {title: "第 3 份反馈"}));
        expect(mutations(harness, "DELETE")).toEqual([]);

        const listsBefore = listQueries(harness).length;
        confirm.querySelector<HTMLButtonElement>("[data-alert-confirm]")!.click();
        await vi.waitFor(() => expect(ids(harness)).not.toContain("message-003"), {timeout: SETTLE_TIMEOUT_MS});
        expect(mutations(harness, "DELETE")).toEqual([{path: INBOX_URLS.message("message-003"), body: undefined}]);
        expect(listQueries(harness)).toHaveLength(listsBefore + 1);
        await vi.waitFor(() => expect(detail()).toBeNull());
    });

    it("取消确认：什么都不删，详情还开着", async () => {
        const harness = await openMessages();
        rowOf(harness, "message-003").click();
        const dialog = await detailOpen();
        dialog.querySelector<HTMLButtonElement>("[data-site-admin-message-delete]")!.click();
        await vi.waitFor(() => expect(document.body.querySelector("[data-site-admin-confirm]")).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
        document.body.querySelector<HTMLButtonElement>("[data-site-admin-confirm] [data-alert-cancel]")!.click();
        await nextTask();
        expect(mutations(harness, "DELETE")).toEqual([]);
        expect(detail()).not.toBeNull();
    });
});
