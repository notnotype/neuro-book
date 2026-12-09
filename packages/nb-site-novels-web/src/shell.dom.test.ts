/**
 * 站点版式：换页的过渡与阅读器不套版式，搜索词跟着地址走，要登录的页面上退出时先离开再退出。常驻顶栏、手机形态与账号菜单在浏览器场景里
 * 看（`e2e/`）。
 */
import {afterEach, describe, expect, it, vi} from "vitest";
import {createMemoryHistory} from "vue-router";

import {startNovelsSite, type StartedNovelsSite} from "./site";

const WORK = {
    id: "w_demo",
    title: "青灯录",
    subtitle: "",
    synopsis: "一座没有时钟的城。",
    themeColor: "teal",
    aiDisclosure: "human",
    serialStatus: "ongoing",
    visibility: "public",
    commentsEnabled: true,
    tags: [],
    hasCover: false,
    coverUrl: null,
    wordCount: 3200,
    publishedChapterCount: 0,
    author: {id: 1, username: "alice", displayName: "林青"},
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-05T00:00:00.000Z",
};

let activeSite: StartedNovelsSite | null = null;

afterEach(() => {
    activeSite?.unmount();
    activeSite = null;
    document.body.innerHTML = "";
    localStorage.clear();
});

interface Mounted {
    readonly site: StartedNovelsSite;
    /** 页面发出的请求，`方法 路径?查询串`。 */
    readonly requests: string[];
    /** 退出请求发出时页面所在的地址。 */
    readonly logoutFrom: string[];
}

async function mount(path: string, me: "anonymous" | "consent_required" = "anonymous"): Promise<Mounted> {
    const requests: string[] = [];
    const logoutFrom: string[] = [];
    const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}});
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), "http://novels.test");
        requests.push(`${init?.method ?? "GET"} ${url.pathname}${decodeURIComponent(url.search)}`);
        if (url.pathname.endsWith("/meta")) return json({accountUrl: "https://account.test", termsUrl: "https://account.test/terms", privacyUrl: "https://account.test/privacy"});
        if (url.pathname.endsWith("/logout")) {
            logoutFrom.push(activeSite!.router.currentRoute.value.path);
            return new Response(null, {status: 204});
        }
        if (url.pathname.endsWith("/me")) {
            return me === "anonymous" ? json({error: "unauthenticated", message: ""}, 401) : json({error: "consent_required", message: ""}, 403);
        }
        if (url.pathname === "/api/novels/v1/works") return json({items: [WORK], total: 1, nextCursor: null});
        if (url.pathname === "/api/novels/v1/works/w_demo") return json(WORK);
        if (url.pathname.endsWith("/toc")) return json({workId: "w_demo", tocVersion: 1, volumes: [], chapters: []});
        if (url.pathname.endsWith("/comments")) return json({items: [], total: 0, nextCursor: null});
        return json({error: "not_found", message: ""}, 404);
    }) as typeof fetch;

    window.matchMedia ??= (() => ({matches: false, addEventListener: () => {}, removeEventListener: () => {}})) as unknown as typeof window.matchMedia;
    const target = document.body.appendChild(document.createElement("div"));
    const history = createMemoryHistory();
    history.replace(path);
    activeSite = startNovelsSite({target, window, fetch: fakeFetch, history, leave: () => {}});
    await activeSite.router.isReady();
    return {site: activeSite, requests, logoutFrom};
}

const one = <T extends Element = HTMLElement>(selector: string): T | null => document.body.querySelector<T>(selector);
const settled = (): Promise<void> => vi.waitFor(() => expect(one("[data-nb-site-transitioning]")).toBeNull());

describe("版式", () => {
    it("从带站点版式的页进阅读器：旧版式连内容淡出、新旧两页都不接操作，落定后只剩没有顶栏的可用的阅读器", async () => {
        const {site} = await mount("/");
        await vi.waitFor(() => expect(one("[data-library-grid]")).not.toBeNull());

        await site.router.push("/novels/w_demo/chapters/c_1");
        await vi.waitFor(() => expect(one(".nr-root")).not.toBeNull());

        // 先确认旧内容还在页面上：只写 `?.closest` 时，它已经被移除也照样通过。
        expect(one("[data-library-grid]")).not.toBeNull();
        expect(one("[data-library-grid]")!.closest("[inert]")).not.toBeNull();
        // 旧页还在时看不见的新页也不接操作（点击、Tab 都到不了），落定后阅读器才可用。
        expect(one(".nr-root")!.closest("[inert]")).not.toBeNull();
        await settled();
        expect(one("[data-library-grid]")).toBeNull();
        expect(one("[data-novels-brand]")).toBeNull();
        expect(one(".nr-root")!.closest("[inert]")).toBeNull();
    });
});

describe("搜索", () => {
    const input = (): HTMLInputElement => one<HTMLInputElement>("[data-novels-search] input")!;
    const summary = (): string => one("[data-library-total]")?.textContent?.trim() ?? "";
    const listed = (requests: readonly string[]): string[] => requests.filter((request) => request.startsWith("GET /api/novels/v1/works?"));
    const search = (value: string): void => {
        input().value = value;
        input().dispatchEvent(new Event("input", {bubbles: true}));
        input().closest("form")!.requestSubmit();
    };

    it("顶栏提交到 /search?q=，后退时搜索框、结果与计数行跟着地址；页面上只有顶栏这一个搜索框", async () => {
        const {site, requests} = await mount("/");
        await vi.waitFor(() => expect(one("[data-library-grid]")).not.toBeNull());

        search(" 青灯 ");
        await vi.waitFor(() => expect(site.router.currentRoute.value.fullPath).toBe(`/search?q=${encodeURIComponent("青灯")}`));
        await settled();
        await vi.waitFor(() => expect(listed(requests).at(-1)).toContain("q=青灯"));
        expect(summary()).toContain("“青灯”");
        expect(document.querySelectorAll("input[type=search]")).toHaveLength(1);

        search("时钟");
        await vi.waitFor(() => expect(summary()).toContain("“时钟”"));

        requests.length = 0;
        site.router.back();
        await vi.waitFor(() => expect(summary()).toContain("“青灯”"));
        expect(input().value).toBe("青灯");
        await vi.waitFor(() => expect(listed(requests).at(-1)).toContain("q=青灯"));

        requests.length = 0;
        site.router.back();
        await vi.waitFor(() => expect(site.router.currentRoute.value.path).toBe("/"));
        await settled();
        expect(input().value).toBe("");
        // 淡出中的搜索页不跟着新地址再取一次，只有首页取。
        expect(listed(requests)).toEqual(["GET /api/novels/v1/works?sort=updated"]);
    });

    it("直接打开带词的搜索页，搜索框里是这个词；清空后回车回到全部结果", async () => {
        const {site, requests} = await mount(`/search?q=${encodeURIComponent("青灯")}`);
        await vi.waitFor(() => expect(one("[data-library-grid]")).not.toBeNull());
        expect(input().value).toBe("青灯");

        requests.length = 0;
        search("");
        await vi.waitFor(() => expect(site.router.currentRoute.value.fullPath).toBe("/search"));
        await vi.waitFor(() => expect(listed(requests)).toEqual(["GET /api/novels/v1/works?sort=updated"]));
        expect(summary()).not.toContain("青灯");
    });

    it("带着标签换词只取一次结果", async () => {
        const {site, requests} = await mount("/search?tag=x&q=aaa");
        await vi.waitFor(() => expect(one("[data-library-grid]")).not.toBeNull());

        requests.length = 0;
        // 用假时钟走过任何延后补发的请求。
        vi.useFakeTimers();
        try {
            search("bbb");
            await vi.waitFor(() => expect(site.router.currentRoute.value.query.q).toBe("bbb"));
            await vi.advanceTimersByTimeAsync(1_000);
        } finally {
            vi.useRealTimers();
        }
        expect(listed(requests)).toEqual(["GET /api/novels/v1/works?sort=updated&q=bbb"]);
    });
});

describe("退出登录", () => {
    it("在创作中心退出：先离开再发退出请求", async () => {
        const {site, logoutFrom} = await mount("/studio", "consent_required");
        await vi.waitFor(() => expect(one("[data-novels-logout]")).not.toBeNull());

        one<HTMLButtonElement>("[data-novels-logout]")!.click();

        await vi.waitFor(() => expect(site.ctx.sessionState.value).toBe("anonymous"));
        expect(logoutFrom).toEqual(["/"]);
    });
});
