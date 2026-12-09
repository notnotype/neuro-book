/**
 * 站点版式：换页时旧页在淡出期间保持原样，搜索词跟着地址走，要登录的页面上退出时先离开再退出。版式的过渡时序、手机形态与账号菜单在
 * 浏览器场景里看（`e2e/`）。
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

describe("换页时的旧页", () => {
    it("淡出中的页面看不到新地址：不拿别的页的参数去取数", async () => {
        const {site, requests} = await mount("/novels/w_demo");
        await vi.waitFor(() => expect(one(".nd-main")?.textContent).toContain("青灯录"));
        requests.length = 0;

        await site.router.push("/");
        await vi.waitFor(() => expect(one(".nl-main")?.textContent).toContain("青灯录"));
        await settled();

        expect(requests.filter((request) => /\/works\//u.test(request))).toEqual([]);
        expect(one(".nd-main")).toBeNull();
    });

    it("从带站点版式的页进阅读器：淡出中的版式里内容还在，且不接操作", async () => {
        const {site} = await mount("/");
        await vi.waitFor(() => expect(one("[data-library-grid]")).not.toBeNull());

        await site.router.push("/novels/w_demo/chapters/c_1");
        await vi.waitFor(() => expect(one(".nr-root")).not.toBeNull());

        expect(one("[data-library-grid]")?.closest("[inert]")).not.toBeNull();
        expect(one(".nr-root")?.closest("[inert]")).toBeNull();
        await settled();
        expect(one("[data-library-grid]")).toBeNull();
        expect(one("[data-novels-brand]")).toBeNull();
    });
});

describe("搜索", () => {
    const topInput = (): HTMLInputElement => one<HTMLInputElement>("[data-novels-search] input")!;
    const pageInput = (): HTMLInputElement => one<HTMLInputElement>(".nl-main input[type=search]")!;
    const type = (input: HTMLInputElement, value: string): void => {
        input.value = value;
        input.dispatchEvent(new Event("input", {bubbles: true}));
    };

    it("顶栏提交到 /search?q=，后退、前进时两个搜索框与结果跟着地址", async () => {
        const {site, requests} = await mount("/");
        await vi.waitFor(() => expect(one("[data-library-grid]")).not.toBeNull());

        type(topInput(), " 青灯 ");
        topInput().closest("form")!.requestSubmit();
        await vi.waitFor(() => expect(site.router.currentRoute.value.fullPath).toBe(`/search?q=${encodeURIComponent("青灯")}`));
        await settled();
        await vi.waitFor(() => expect(requests.some((request) => request.startsWith("GET /api/novels/v1/works?") && request.includes("q=青灯"))).toBe(true));
        expect(pageInput().value).toBe("青灯");

        // 页内改词：地址换掉当前这条记录，顶栏跟着。
        type(pageInput(), "渡口");
        await vi.waitFor(() => expect(site.router.currentRoute.value.query.q).toBe("渡口"));
        expect(topInput().value).toBe("渡口");

        type(topInput(), "时钟");
        topInput().closest("form")!.requestSubmit();
        await vi.waitFor(() => expect(site.router.currentRoute.value.query.q).toBe("时钟"));
        await vi.waitFor(() => expect(pageInput().value).toBe("时钟"));

        requests.length = 0;
        site.router.back();
        await vi.waitFor(() => expect(pageInput().value).toBe("渡口"));
        expect(topInput().value).toBe("渡口");
        await vi.waitFor(() => expect(requests.some((request) => request.includes("q=渡口"))).toBe(true));

        site.router.back();
        await vi.waitFor(() => expect(site.router.currentRoute.value.path).toBe("/"));
        await settled();
        expect(topInput().value).toBe("");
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
