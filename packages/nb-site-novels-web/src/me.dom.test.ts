/**
 * 用户中心 `/me/<节>`、顶栏书架按钮、手机底部标签栏与详情页“加入书架”：用真实的接口客户端与路由，只替掉 `fetch`。
 * 版式、过渡与手机形态的像素级表现在 `e2e/`。
 */
import {afterEach, describe, expect, it, vi} from "vitest";
import {createMemoryHistory} from "vue-router";

import {listReadingPositions, writeReadingPosition} from "./host/storage";
import {startNovelsSite, type StartedNovelsSite} from "./site";

const API = "/api/novels/v1";

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}});
}
const failure = (error: string, status: number): Response => json({error, message: ""}, status);
const empty = (): Response => new Response(null, {status: 204});

const USER = {id: 7, username: "reader", displayName: "读者甲", role: "user"};

function shelfItem(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        workId: id,
        title: `书${id}`,
        authorName: "林青",
        authorUsername: "linqing",
        themeColor: null,
        hasCover: false,
        coverUrl: null,
        serialStatus: "ongoing",
        aiDisclosure: "human",
        publishedChapterCount: 10,
        lastChapterPublishedAt: "2026-12-01T00:00:00.000Z",
        addedAt: "2026-11-20T00:00:00.000Z",
        readChapterIndex: 10,
        ...overrides,
    };
}

function historyItem(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        workId: id,
        title: `书${id}`,
        authorName: "林青",
        themeColor: null,
        hasCover: false,
        coverUrl: null,
        chapterId: `c_${id}`,
        chapterTitle: "第三章 渡口",
        chapterIndex: 3,
        publishedChapterCount: 10,
        paragraphKey: null,
        updatedAt: Date.now() - 3_600_000,
        ...overrides,
    };
}

function commentItem(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id,
        parentId: null,
        workId: "w1",
        workTitle: "书w1",
        chapterId: "c1",
        chapterTitle: "第一章 雾起",
        targetType: "paragraph",
        anchorQuote: "雾从桥下升起来",
        body: `评论${id}`,
        createdAt: "2026-12-05T00:00:00.000Z",
        ...overrides,
    };
}

const list = (items: readonly unknown[], nextCursor: string | null = null, total = items.length): Response => json({items, total, nextCursor});

type Handler = (request: {readonly url: URL; readonly body: unknown}) => Response | Promise<Response>;

/** 一次挂载的世界：`routes` 按 `方法 路径` 找处理函数，没有的回 404；`calls` 按顺序记下所有 API 请求。 */
interface World {
    readonly site: StartedNovelsSite;
    readonly calls: string[];
    readonly left: string[];
    readonly routes: Map<string, Handler>;
}

let activeSite: StartedNovelsSite | null = null;

afterEach(() => {
    activeSite?.unmount();
    activeSite = null;
    document.body.innerHTML = "";
    localStorage.clear();
    sessionStorage.clear();
});

async function mount(path: string, options: {anonymous?: boolean; routes?: Record<string, Handler>; narrow?: boolean} = {}): Promise<World> {
    const calls: string[] = [];
    const left: string[] = [];
    const routes = new Map<string, Handler>(Object.entries(options.routes ?? {}));
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), "http://novels.test");
        const method = init?.method ?? "GET";
        const route = `${method} ${url.pathname.replace(API, "")}`;
        calls.push(route + (url.search === "" ? "" : decodeURIComponent(url.search)));
        if (route === "GET /meta") return json({accountUrl: "https://account.test", termsUrl: "https://account.test/terms", privacyUrl: "https://account.test/privacy"});
        if (route === "GET /me") return options.anonymous === true ? failure("unauthenticated", 401) : json({user: USER, author: {penName: null, bio: ""}});
        const handler = routes.get(route);
        if (handler === undefined) return failure("not_found", 404);
        const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
        return handler({url, body});
    }) as typeof fetch;

    window.matchMedia = ((query: string) => ({matches: options.narrow === true && query === "(max-width: 720px)", addEventListener: () => {}, removeEventListener: () => {}})) as unknown as typeof window.matchMedia;
    const target = document.body.appendChild(document.createElement("div"));
    const history = createMemoryHistory();
    history.replace(path);
    activeSite = startNovelsSite({target, window, fetch: fakeFetch, history, leave: (url) => left.push(url)});
    await activeSite.router.isReady();
    return {site: activeSite, calls, left, routes};
}

const one = <T extends Element = HTMLElement>(selector: string): T | null => document.body.querySelector<T>(selector);
const all = <T extends Element = HTMLElement>(selector: string): T[] => [...document.body.querySelectorAll<T>(selector)];
const text = (selector: string): string => one(selector)?.textContent?.replace(/\s+/g, " ").trim() ?? "";
function click(selector: string): void {
    const element = one(selector);
    expect(element, selector).not.toBeNull();
    element!.click();
}
const rows = (): string[] => all("[data-me-row]").map((row) => row.getAttribute("data-me-work") ?? "");
const section = (id: string): Promise<void> => vi.waitFor(() => expect(one(`[data-me-section="${id}"]`)).not.toBeNull());
const loaded = async (id: string): Promise<void> => {
    await section(id);
    await vi.waitFor(() => expect(one(`[data-me-section="${id}"] [data-me-loading]`)).toBeNull());
};
/** 改输入框的值并让 `v-model` 看到。 */
function type(selector: string, value: string): void {
    const input = one<HTMLInputElement | HTMLTextAreaElement>(selector);
    expect(input, selector).not.toBeNull();
    input!.value = value;
    input!.dispatchEvent(new Event("input", {bubbles: true}));
}

const SUMMARY = {bookshelfCount: 3, readingWorkCount: 2, commentCount: 5, publicWorkCount: 1};
const base: Record<string, Handler> = {"GET /me/summary": () => json(SUMMARY)};

describe("路由与登录门", () => {
    it("/me 去 /me/profile；未登录确认后整页跳登录并带回当前地址", async () => {
        const world = await mount("/me", {anonymous: true, routes: base});
        expect(world.site.router.currentRoute.value.fullPath).toBe("/me/profile");
        await vi.waitFor(() => expect(world.left).toHaveLength(1));
        expect(world.left[0]).toContain("/login?next=");
        expect(decodeURIComponent(world.left[0]!)).toContain("next=/me/profile");
        // 门没开：不画任何一节，也不取用户中心的数据。
        expect(one("[data-me-rail]")).toBeNull();
        expect(world.calls.some((call) => call.includes("/me/summary"))).toBe(false);
    });

    it("五节同一个页面实例：换节时 MePage 的根节点不重建，左栏跟着当前节", async () => {
        const world = await mount("/me/shelf", {routes: {...base, "GET /me/bookshelf": () => list([shelfItem("a")]), "GET /me/reading-history": () => list([])}});
        await loaded("shelf");
        const page = one("[data-me-page]");
        expect(page?.getAttribute("data-me-current")).toBe("shelf");
        expect(one('[data-me-nav="shelf"]')?.getAttribute("aria-current")).toBe("page");

        click('[data-me-nav="history"]');
        await vi.waitFor(() => expect(one('[data-me-section="history"]')).not.toBeNull());
        expect(one("[data-me-page]")).toBe(page);
        expect(page?.getAttribute("data-me-current")).toBe("history");
        expect(world.site.router.currentRoute.value.path).toBe("/me/history");
    });

    it("页面标题带节名并加 noindex，离开后还原", async () => {
        document.title = "原标题";
        const world = await mount("/me/history", {routes: {...base, "GET /me/reading-history": () => list([])}});
        await section("history");
        expect(document.title).toContain("阅读历史");
        expect(document.head.querySelector('meta[name="robots"][content="noindex"]')).not.toBeNull();
        await world.site.router.push("/");
        await vi.waitFor(() => expect(document.title).toBe("原标题"));
        expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
    });
});

describe("资料", () => {
    it("显示名、用户名、角色与四个计数；计数点进对应的一节；编辑账号外跳账号中心", async () => {
        const world = await mount("/me/profile", {routes: {...base, "GET /me/bookshelf": () => list([])}});
        await vi.waitFor(() => expect(text('[data-me-stat="shelf"]')).toContain("3"));
        expect(text("[data-me-display-name]")).toBe("读者甲");
        expect(text("[data-me-account-meta]")).toContain("@reader");
        expect(text('[data-me-stat="comments"]')).toContain("5");
        expect(text('[data-me-stat="reading"]')).toContain("2");
        expect(text('[data-me-stat="works"]')).toContain("1");

        click('[data-me-stat="shelf"]');
        await section("shelf");
        expect(world.site.router.currentRoute.value.path).toBe("/me/shelf");
    });

    it("计数取失败时给重试，重试后补上数字", async () => {
        let attempt = 0;
        await mount("/me/profile", {routes: {"GET /me/summary": () => (++attempt === 1 ? failure("unavailable", 503) : json(SUMMARY))}});
        await vi.waitFor(() => expect(one("[data-me-counts-retry]")).not.toBeNull());
        click("[data-me-counts-retry]");
        await vi.waitFor(() => expect(text('[data-me-stat="shelf"]')).toContain("3"));
    });
});

describe("书架", () => {
    it("按加入时间列出；读到的章少于已发布章数的行有“有更新”，读完的没有", async () => {
        await mount("/me/shelf", {routes: {...base, "GET /me/bookshelf": () => list([shelfItem("a", {readChapterIndex: 4}), shelfItem("b"), shelfItem("c", {readChapterIndex: null})], null, 3)}});
        await loaded("shelf");
        expect(rows()).toEqual(["a", "b", "c"]);
        const badge = (id: string): string => text(`[data-me-work="${id}"] [data-me-badge]`);
        expect(badge("a")).toBe("有更新");
        expect(badge("b")).toBe("");
        // 没有阅读位置不算有更新。
        expect(badge("c")).toBe("");
    });

    it("加载中先出骨架；失败给重试，重试后列表出来", async () => {
        let attempt = 0;
        await mount("/me/shelf", {routes: {...base, "GET /me/bookshelf": () => (++attempt === 1 ? failure("unavailable", 503) : list([shelfItem("a")]))}});
        await vi.waitFor(() => expect(one("[data-me-failed]")).not.toBeNull());
        click("[data-me-retry]");
        await vi.waitFor(() => expect(rows()).toEqual(["a"]));
    });

    it("加载更多带上游标追加，没有下一页时按钮消失", async () => {
        const world = await mount("/me/shelf", {
            routes: {...base, "GET /me/bookshelf": ({url}) => (url.searchParams.get("cursor") === "p2" ? list([shelfItem("c")], null, 3) : list([shelfItem("a"), shelfItem("b")], "p2", 3))},
        });
        await loaded("shelf");
        expect(rows()).toEqual(["a", "b"]);
        click("[data-me-more]");
        await vi.waitFor(() => expect(rows()).toEqual(["a", "b", "c"]));
        expect(world.calls.filter((call) => call.startsWith("GET /me/bookshelf"))[1]).toContain("cursor=p2");
        expect(one("[data-me-more]")).toBeNull();
    });

    it("移出：先从列表拿掉、再等服务端；成功后计数重取", async () => {
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        const world = await mount("/me/shelf", {
            routes: {...base, "GET /me/bookshelf": () => list([shelfItem("a"), shelfItem("b")]), "DELETE /me/bookshelf/a": async () => (await gate, empty())},
        });
        await loaded("shelf");
        click('[data-me-work="a"] [data-me-remove]');
        await vi.waitFor(() => expect(rows()).toEqual(["b"]));
        expect(world.calls).toContain("DELETE /me/bookshelf/a");
        release();
        await vi.waitFor(() => expect(text("[data-me-status]")).toContain("已把《书a》移出书架"));
    });

    it("移出失败：条目回到原位并说明原因", async () => {
        await mount("/me/shelf", {routes: {...base, "GET /me/bookshelf": () => list([shelfItem("a"), shelfItem("b")]), "DELETE /me/bookshelf/a": () => failure("unavailable", 503)}});
        await loaded("shelf");
        click('[data-me-work="a"] [data-me-remove]');
        await vi.waitFor(() => expect(text("[data-me-status]")).toContain("没有移出书架"));
        expect(rows()).toEqual(["a", "b"]);
    });

    it("空书架给空态，主按钮回首页", async () => {
        const world = await mount("/me/shelf", {routes: {...base, "GET /me/bookshelf": () => list([])}});
        await vi.waitFor(() => expect(one("[data-me-empty]")).not.toBeNull());
        click("[data-me-browse]");
        await vi.waitFor(() => expect(world.site.router.currentRoute.value.path).toBe("/"));
    });
});

describe("阅读历史", () => {
    const history = (): Record<string, Handler> => ({...base, "GET /me/reading-history": () => list([historyItem("a"), historyItem("b")])});

    it("行显示作者与读到的章，点进上次读到的章", async () => {
        const world = await mount("/me/history", {routes: history()});
        await loaded("history");
        expect(rows()).toEqual(["a", "b"]);
        expect(text('[data-me-work="a"]')).toContain("林青");
        expect(text('[data-me-work="a"]')).toContain("第三章 渡口");
        expect(one('[data-me-work="a"] [data-me-row-link]')?.getAttribute("href")).toBe("/novels/a/chapters/c_a");
        void world;
    });

    it("移除一条：服务端成功之后才删本机存档", async () => {
        writeReadingPosition(localStorage, "a", {chapterId: "c_a", updatedAt: 1});
        writeReadingPosition(localStorage, "b", {chapterId: "c_b", updatedAt: 1});
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        await mount("/me/history", {routes: {...history(), "DELETE /me/reading-positions/a": async () => (await gate, empty())}});
        await loaded("history");
        click('[data-me-work="a"] [data-me-remove]');
        await vi.waitFor(() => expect(one('[data-me-work="a"] [data-me-remove]')?.hasAttribute("disabled") || one('[data-me-work="a"] [data-me-remove]')?.getAttribute("aria-busy") === "true").toBe(true));
        // 请求还没回：本机存档原样在。
        expect(listReadingPositions(localStorage).map((entry) => entry.workId).sort()).toEqual(["a", "b"]);
        release();
        await vi.waitFor(() => expect(rows()).toEqual(["b"]));
        expect(listReadingPositions(localStorage).map((entry) => entry.workId)).toEqual(["b"]);
    });

    it("移除失败：列表与本机存档都不动，说明原因", async () => {
        writeReadingPosition(localStorage, "a", {chapterId: "c_a", updatedAt: 1});
        await mount("/me/history", {routes: {...history(), "DELETE /me/reading-positions/a": () => failure("unavailable", 503)}});
        await loaded("history");
        click('[data-me-work="a"] [data-me-remove]');
        await vi.waitFor(() => expect(text("[data-me-status]")).toContain("没有移除"));
        expect(rows()).toEqual(["a", "b"]);
        expect(listReadingPositions(localStorage)).toHaveLength(1);
    });

    it("清空：先确认；服务端成功后清空列表并删光本机存档，取消则什么都不做", async () => {
        writeReadingPosition(localStorage, "a", {chapterId: "c_a", updatedAt: 1});
        writeReadingPosition(localStorage, "x", {chapterId: "c_x", updatedAt: 1});
        const world = await mount("/me/history", {routes: {...history(), "DELETE /me/reading-positions": () => empty()}});
        await loaded("history");

        click("[data-me-clear]");
        await vi.waitFor(() => expect(one('[role="alertdialog"] [data-alert-confirm]')).not.toBeNull());
        expect(world.calls).not.toContain("DELETE /me/reading-positions");
        Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((button) => button.textContent?.trim() === "取消")!.click();
        await vi.waitFor(() => expect(one('[role="alertdialog"]')).toBeNull());
        expect(world.calls).not.toContain("DELETE /me/reading-positions");
        expect(listReadingPositions(localStorage)).toHaveLength(2);

        click("[data-me-clear]");
        await vi.waitFor(() => expect(one('[role="alertdialog"] [data-alert-confirm]')).not.toBeNull());
        document.querySelector<HTMLButtonElement>('[role="alertdialog"] [data-alert-confirm]')!.click();
        await vi.waitFor(() => expect(one("[data-me-empty]")).not.toBeNull());
        expect(listReadingPositions(localStorage)).toEqual([]);
    });

    it("清空失败：弹框里说明原因，列表与本机存档都在", async () => {
        writeReadingPosition(localStorage, "a", {chapterId: "c_a", updatedAt: 1});
        await mount("/me/history", {routes: {...history(), "DELETE /me/reading-positions": () => failure("unavailable", 503)}});
        await loaded("history");
        click("[data-me-clear]");
        await vi.waitFor(() => expect(one('[role="alertdialog"] [data-alert-confirm]')).not.toBeNull());
        document.querySelector<HTMLButtonElement>('[role="alertdialog"] [data-alert-confirm]')!.click();
        await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"] [data-alert-failure]')?.textContent?.trim()).toBeTruthy());
        expect(rows()).toEqual(["a", "b"]);
        expect(listReadingPositions(localStorage)).toHaveLength(1);
    });

    it("空历史给空态且没有“清空”按钮", async () => {
        await mount("/me/history", {routes: {...base, "GET /me/reading-history": () => list([])}});
        await vi.waitFor(() => expect(one("[data-me-empty]")).not.toBeNull());
        expect(one("[data-me-clear]")).toBeNull();
    });
});

describe("我的评论", () => {
    it("列出评论正文与引用原文，回复带“回复”标记，点标题去所在章", async () => {
        await mount("/me/comments", {routes: {...base, "GET /me/comments": () => list([commentItem("1"), commentItem("2", {parentId: "1", anchorQuote: null, targetType: "chapter"}), commentItem("3", {chapterId: null, chapterTitle: null, targetType: "work", anchorQuote: null})])}});
        await loaded("comments");
        const rowsOf = all("[data-me-row]");
        expect(rowsOf).toHaveLength(3);
        expect(text("[data-me-text]")).toBe("评论1");
        expect(rowsOf[0]!.querySelector("[data-me-quote]")?.textContent).toContain("雾从桥下升起来");
        expect(rowsOf[0]!.querySelector("[data-me-reply-badge]")).toBeNull();
        expect(rowsOf[1]!.querySelector("[data-me-reply-badge]")).not.toBeNull();
        expect(rowsOf[0]!.querySelector("[data-me-row-link]")?.getAttribute("href")).toBe("/novels/w1/chapters/c1");
        expect(rowsOf[2]!.querySelector("[data-me-row-link]")?.getAttribute("href")).toBe("/novels/w1");
    });

    it("没有评论时给空态", async () => {
        await mount("/me/comments", {routes: {...base, "GET /me/comments": () => list([])}});
        await vi.waitFor(() => expect(one("[data-me-empty]")).not.toBeNull());
    });
});

describe("设置", () => {
    it("作者资料：预填、有改动才能保存，保存发 PATCH 并回显；超长挡住保存", async () => {
        let patched: unknown = null;
        await mount("/me/settings", {routes: {...base, "PATCH /me/author-profile": ({body}) => ((patched = body), json({penName: "青灯", bio: "写雾港的人"}))}});
        await loaded("settings");
        await vi.waitFor(() => expect(one("[data-me-save]")).not.toBeNull());
        expect(one("[data-me-save]")?.hasAttribute("disabled")).toBe(true);

        type("[data-me-pen-name]", "青灯");
        type("[data-me-bio]", "写雾港的人");
        await vi.waitFor(() => expect(one("[data-me-save]")?.hasAttribute("disabled")).toBe(false));
        click("[data-me-save]");
        await vi.waitFor(() => expect(text("[data-me-status]")).toContain("已保存"));
        expect(patched).toEqual({penName: "青灯", bio: "写雾港的人"});
        expect(one("[data-me-save]")?.hasAttribute("disabled")).toBe(true);

        type("[data-me-pen-name]", "字".repeat(25));
        await vi.waitFor(() => expect(one("[data-me-save]")?.hasAttribute("disabled")).toBe(true));
        expect(patched).toEqual({penName: "青灯", bio: "写雾港的人"});
    });

    it("阅读偏好：点“增大字号”写进阅读页共用的那一份存取，重新读就是新值", async () => {
        const world = await mount("/me/settings", {routes: base});
        await loaded("settings");
        const before = world.site.ctx.readerPrefs.read().fontSize;
        await vi.waitFor(() => expect(one('[data-reader-setting="font-inc"]')).not.toBeNull());
        click('[data-reader-setting="font-inc"]');
        await vi.waitFor(() => expect(world.site.ctx.readerPrefs.read().fontSize).toBeGreaterThan(before));
    });
});

describe("外壳入口", () => {
    it("顶栏书架按钮带名字、去 /me/shelf", async () => {
        const world = await mount("/", {routes: {...base, "GET /works": () => list([]), "GET /me/bookshelf": () => list([])}});
        const button = one("[data-novels-shelf]");
        expect(button?.getAttribute("aria-label")).toBe("我的书架");
        button!.click();
        await vi.waitFor(() => expect(world.site.router.currentRoute.value.path).toBe("/me/shelf"));
    });

    it("底部标签栏只有首页、书架、我的三项；游客点书架与我的走登录，点首页不走", async () => {
        const world = await mount("/", {anonymous: true, routes: {"GET /works": () => list([])}});
        expect(all("[data-novels-tab]").map((tab) => tab.getAttribute("data-novels-tab"))).toEqual(["home", "shelf", "me"]);
        expect(one('[data-novels-tab="home"]')?.getAttribute("aria-current")).toBe("page");

        click('[data-novels-tab="shelf"]');
        expect(decodeURIComponent(world.left.at(-1) ?? "")).toContain("next=/me/shelf");
        click('[data-novels-tab="me"]');
        expect(decodeURIComponent(world.left.at(-1) ?? "")).toContain("next=/me/profile");
        expect(world.left).toHaveLength(2);
    });

    it("登录用户点标签栏在站内换页；当前节对应的标签亮", async () => {
        const world = await mount("/", {routes: {...base, "GET /works": () => list([]), "GET /me/bookshelf": () => list([])}});
        await vi.waitFor(() => expect(world.site.ctx.sessionState.value).toBe("authenticated"));
        click('[data-novels-tab="shelf"]');
        await section("shelf");
        expect(one('[data-novels-tab="shelf"]')?.getAttribute("aria-current")).toBe("page");
        expect(one('[data-novels-tab="me"]')?.getAttribute("aria-current")).toBeNull();
        expect(world.left).toEqual([]);
    });

    it("沉浸页（阅读器）没有底部标签栏", async () => {
        await mount("/novels/w1/chapters/c1", {routes: {...base}});
        await vi.waitFor(() => expect(one("[data-novels-brand]")).toBeNull());
        expect(one("[data-novels-tabs]")).toBeNull();
    });
});

describe("详情页“加入书架”", () => {
    const WORK = {
        id: "w1", title: "青灯录", subtitle: "", synopsis: "一座没有时钟的城。", themeColor: null, aiDisclosure: "human", serialStatus: "ongoing", visibility: "public",
        commentsEnabled: true, tags: [], hasCover: false, coverUrl: null, wordCount: 3200, publishedChapterCount: 0, lastChapterPublishedAt: null, tocVersion: 1,
        author: {id: 1, username: "alice", displayName: "林青"}, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-05T00:00:00.000Z",
    };
    const detail = (): Record<string, Handler> => ({
        ...base,
        "GET /works/w1": () => json(WORK),
        "GET /works/w1/toc": () => json({workId: "w1", tocVersion: 1, volumes: [], chapters: []}),
        "GET /works/w1/comments": () => list([]),
    });
    const state = (): string | null => one("[data-work-shelf]")?.getAttribute("data-work-shelf") ?? null;

    it("取到状态之前按钮占位且点不动；取到后按在不在书架画", async () => {
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        const world = await mount("/novels/w1", {routes: {...detail(), "GET /me/bookshelf/w1": async () => (await gate, json({inBookshelf: true}))}});
        await vi.waitFor(() => expect(state()).toBe("unknown"));
        expect(one("[data-work-shelf]")?.hasAttribute("disabled")).toBe(true);
        expect(world.calls.some((call) => call.startsWith("PUT"))).toBe(false);
        release();
        await vi.waitFor(() => expect(state()).toBe("in"));
        expect(text("[data-work-shelf]")).toBe("已在书架");
    });

    it("不在书架：点击后请求还没回就已是“已在书架”，成功后提示；再点一次发 DELETE", async () => {
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        const world = await mount("/novels/w1", {
            routes: {...detail(), "GET /me/bookshelf/w1": () => json({inBookshelf: false}), "PUT /me/bookshelf/w1": async () => (await gate, empty()), "DELETE /me/bookshelf/w1": () => empty()},
        });
        await vi.waitFor(() => expect(state()).toBe("out"));
        click("[data-work-shelf]");
        await vi.waitFor(() => expect(state()).toBe("in"));
        expect(text("[data-work-shelf-status]")).toBe("");
        release();
        await vi.waitFor(() => expect(text("[data-work-shelf-status]")).toBe("已加入书架"));
        expect(world.calls).toContain("PUT /me/bookshelf/w1");
        await vi.waitFor(() => expect(one("[data-work-shelf]")?.hasAttribute("disabled")).toBe(false));
        click("[data-work-shelf]");
        await vi.waitFor(() => expect(text("[data-work-shelf-status]")).toBe("已移出书架"));
        expect(world.calls).toContain("DELETE /me/bookshelf/w1");
        expect(state()).toBe("out");
    });

    it("写入失败回滚；书架已满时提示上限", async () => {
        await mount("/novels/w1", {routes: {...detail(), "GET /me/bookshelf/w1": () => json({inBookshelf: false}), "PUT /me/bookshelf/w1": () => failure("shelf_full", 409)}});
        await vi.waitFor(() => expect(state()).toBe("out"));
        click("[data-work-shelf]");
        await vi.waitFor(() => expect(text("[data-work-shelf-status]")).toContain("500"));
        expect(state()).toBe("out");
        expect(text("[data-work-shelf-status]")).toContain("书架已满");
    });

    it("游客点击走登录并带回当前页，不请求书架", async () => {
        const world = await mount("/novels/w1", {anonymous: true, routes: detail()});
        await vi.waitFor(() => expect(one("[data-work-shelf]")).not.toBeNull());
        click("[data-work-shelf]");
        expect(decodeURIComponent(world.left.at(-1) ?? "")).toContain("next=/novels/w1");
        expect(world.calls.some((call) => call.includes("/me/bookshelf"))).toBe(false);
    });
});
