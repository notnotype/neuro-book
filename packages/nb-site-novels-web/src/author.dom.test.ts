/**
 * 作者公开主页 `/authors/<用户名>`、书目与详情页里指向它的作者名链接、`DiscoverCard` 的 `showAuthor`：
 * 用真实的接口客户端与路由，只替掉 `fetch`。版式、过渡与手机形态的像素级表现在 `e2e/`。
 */
import {afterEach, describe, expect, it, vi} from "vitest";
import {createMemoryHistory} from "vue-router";

import {startNovelsSite, type StartedNovelsSite} from "./site";

const API = "/api/novels/v1";

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}});
}
const failure = (error: string, status: number): Response => json({error, message: ""}, status);

const AUTHOR = {username: "linqing", name: "林青", bio: "写雾港与灯塔的故事。", workCount: 3, wordCount: 12_345, lastUpdatedAt: "2026-12-05T08:00:00.000Z"};

function work(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id,
        title: `书${id}`,
        subtitle: "",
        synopsis: `书${id}的简介`,
        themeColor: null,
        aiDisclosure: "human",
        serialStatus: "ongoing",
        visibility: "public",
        commentsEnabled: true,
        tags: ["奇幻"],
        hasCover: false,
        coverUrl: null,
        wordCount: 3200,
        publishedChapterCount: 2,
        lastChapterPublishedAt: null,
        tocVersion: 1,
        author: {id: 1, username: "linqing", displayName: "林青"},
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-05T00:00:00.000Z",
        ...overrides,
    };
}

const list = (items: readonly unknown[], nextCursor: string | null = null, total = items.length): Response => json({items, total, nextCursor});

type Handler = (request: {readonly url: URL}) => Response | Promise<Response>;

interface World {
    readonly site: StartedNovelsSite;
    /** 所有 API 请求，`方法 路径?查询串`（已解码）。 */
    readonly calls: string[];
    readonly routes: Map<string, Handler>;
}

let activeSite: StartedNovelsSite | null = null;

afterEach(() => {
    activeSite?.unmount();
    activeSite = null;
    document.body.innerHTML = "";
    localStorage.clear();
    sessionStorage.clear();
    document.title = "";
});

/** `viewer` 是登录用户的用户名，缺省是访客；`routes` 按 `方法 路径` 找处理函数，没有的回 404。 */
async function mount(path: string, options: {viewer?: string; routes?: Record<string, Handler>} = {}): Promise<World> {
    const calls: string[] = [];
    const routes = new Map<string, Handler>(Object.entries(options.routes ?? {}));
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), "http://novels.test");
        const route = `${init?.method ?? "GET"} ${url.pathname.replace(API, "")}`;
        calls.push(route + (url.search === "" ? "" : decodeURIComponent(url.search)));
        if (route === "GET /meta") return json({accountUrl: "https://account.test", termsUrl: "https://account.test/terms", privacyUrl: "https://account.test/privacy"});
        if (route === "GET /me") {
            if (options.viewer === undefined) return failure("unauthenticated", 401);
            return json({user: {id: 7, username: options.viewer, displayName: "读者甲", role: "user"}, author: {penName: null, bio: ""}});
        }
        const handler = routes.get(route);
        return handler === undefined ? failure("not_found", 404) : handler({url});
    }) as typeof fetch;

    window.matchMedia = ((query: string) => ({matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {}})) as unknown as typeof window.matchMedia;
    const target = document.body.appendChild(document.createElement("div"));
    const history = createMemoryHistory();
    history.replace(path);
    activeSite = startNovelsSite({target, window, fetch: fakeFetch, history, leave: () => {}});
    await activeSite.router.isReady();
    return {site: activeSite, calls, routes};
}

/** 作者 `linqing` 的主页与列表；`worksAnswer` 决定列表怎么回。 */
function authorRoutes(worksAnswer: Handler = () => list([work("a"), work("b"), work("c")]), page: Handler = () => json(AUTHOR)): Record<string, Handler> {
    return {"GET /authors/linqing": page, "GET /works": worksAnswer};
}

const one = <T extends Element = HTMLElement>(selector: string): T | null => document.body.querySelector<T>(selector);
const all = <T extends Element = HTMLElement>(selector: string): T[] => [...document.body.querySelectorAll<T>(selector)];
const text = (selector: string): string => one(selector)?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const click = (selector: string): void => {
    const element = one(selector);
    expect(element, selector).not.toBeNull();
    element!.click();
};
async function pickSort(value: "updated" | "words"): Promise<void> {
    const trigger = one<HTMLElement>("[data-author-sort]");
    expect(trigger, "[data-author-sort]").not.toBeNull();
    trigger!.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
    await vi.waitFor(() => expect(one(`[role="option"][data-value="${value}"]`)).not.toBeNull());
    const option = one<HTMLElement>(`[role="option"][data-value="${value}"]`)!;
    option.focus();
    option.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
}
const ready = (): Promise<void> => vi.waitFor(() => expect(one("[data-author-works-grid]")).not.toBeNull(), {timeout: 5000});
const cardIds = (): string[] => all("[data-work-card]").map((card) => card.getAttribute("data-work-card") ?? "");
/** 路由页面是按需加载的：第一次进某个页面要等它的块载入，比默认的 1 秒久。 */
const arrived = (site: StartedNovelsSite, fullPath: string): Promise<void> => vi.waitFor(() => expect(site.router.currentRoute.value.fullPath).toBe(fullPath), {timeout: 10_000});
const worksCalls = (world: World): string[] => world.calls.filter((call) => call.startsWith("GET /works?"));

describe("页头与列表", () => {
    it("笔名、简介、三行著录与按最近更新排的作品；作者页的条目不写作者署名", async () => {
        const world = await mount("/authors/linqing", {routes: authorRoutes()});
        await ready();

        expect(text("[data-author-name]")).toBe("林青");
        expect(text("[data-author-bio]")).toBe("写雾港与灯塔的故事。");
        expect(text('[data-author-stat="works"]')).toBe("3 部");
        expect(text('[data-author-stat="words"]')).toBe("1.2 万字");
        expect(text('[data-author-stat="updated"]')).toBe("2026-12-05");
        expect(text("#au-works-heading")).toBe("作品");
        expect(text("[data-author-total]")).toBe("共 3 部");
        expect(cardIds()).toEqual(["a", "b", "c"]);
        expect(one('[data-discover-field="author"]')).toBeNull();
        // 署名行没了，创作标注并进指标行，所以卡面上仍看得到它。
        expect(one("[data-work-card]")!.textContent).toContain("人工原创");
        expect(worksCalls(world)).toEqual(["GET /works?author=linqing&sort=updated"]);
        expect(document.title).toBe("林青 · 作者主页");
    });

    it("没有简介：不画简介，页头其余照常", async () => {
        await mount("/authors/linqing", {routes: authorRoutes(undefined, () => json({...AUTHOR, bio: ""}))});
        await ready();

        expect(one("[data-author-bio]")).toBeNull();
        expect(text("[data-author-name]")).toBe("林青");
        expect(text('[data-author-stat="works"]')).toBe("3 部");
    });

    it("用户名带特殊字符：请求与地址都编码", async () => {
        const world = await mount("/authors/a%2Fb", {routes: {"GET /authors/a%2Fb": () => json({...AUTHOR, username: "a/b"}), "GET /works": () => list([work("a")])}});
        await ready();

        expect(world.calls).toContain("GET /authors/a%2Fb");
        expect(worksCalls(world)).toEqual(["GET /works?author=a/b&sort=updated"]);
    });

    it("同一个页面换到另一位作者：页头与列表都重取，排序回到默认", async () => {
        const world = await mount("/authors/linqing", {
            routes: {
                ...authorRoutes(),
                "GET /authors/other": () => json({...AUTHOR, username: "other", name: "旁人"}),
            },
        });
        await ready();
        await pickSort("words");
        await vi.waitFor(() => expect(worksCalls(world)).toContain("GET /works?author=linqing&sort=words"));

        await world.site.router.push("/authors/other");
        await vi.waitFor(() => expect(text("[data-author-name]")).toBe("旁人"));
        await ready();
        expect(worksCalls(world).at(-1)).toBe("GET /works?author=other&sort=updated");
        expect(document.title).toBe("旁人 · 作者主页");
    });
});

describe("本人态的“编辑主页”", () => {
    const slot = (): HTMLElement => one("[data-author-owner-slot]")!;

    it("访客与别的用户：槽位在但不可见、inert、不进读屏；用户名比较不分大小写时本人才能点，并进设置页", async () => {
        await mount("/authors/linqing", {routes: authorRoutes()});
        await ready();
        expect(slot().hasAttribute("inert")).toBe(true);
        expect(slot().getAttribute("aria-hidden")).toBe("true");
        expect(slot().classList.contains("is-visible")).toBe(false);
        activeSite!.unmount();
        document.body.innerHTML = "";

        await mount("/authors/linqing", {viewer: "someone-else", routes: authorRoutes()});
        await ready();
        expect(slot().hasAttribute("inert")).toBe(true);
        activeSite!.unmount();
        document.body.innerHTML = "";

        const world = await mount("/authors/linqing", {viewer: "LinQing", routes: authorRoutes()});
        await ready();
        await vi.waitFor(() => expect(slot().hasAttribute("inert")).toBe(false));
        expect(slot().getAttribute("aria-hidden")).toBe("false");
        expect(slot().classList.contains("is-visible")).toBe(true);
        click("[data-author-edit]");
        await arrived(world.site, "/me/settings");
    });
});

describe("404、加载中与失败", () => {
    it("页头 not_found 与“页头在、列表却空”画同一个站点 404，不暴露用户名是否存在", async () => {
        await mount("/authors/ghost", {routes: {"GET /works": () => list([])}});
        await vi.waitFor(() => expect(one("[data-not-found]")).not.toBeNull());
        const missing = one("[data-not-found]")!.innerHTML;
        expect(one("[data-author-ready]")).toBeNull();
        activeSite!.unmount();
        document.body.innerHTML = "";

        await mount("/authors/linqing", {routes: authorRoutes(() => list([]))});
        await vi.waitFor(() => expect(one("[data-not-found]")).not.toBeNull());
        expect(one("[data-author-ready]")).toBeNull();
        expect(one("[data-not-found]")!.innerHTML).toBe(missing);
    });

    it("加载中：与真实页头、条目同一套骨架，回来后换成真实内容", async () => {
        let release: (response: Response) => void = () => {};
        const pending = new Promise<Response>((resolve) => {
            release = resolve;
        });
        await mount("/authors/linqing", {routes: authorRoutes(() => list([work("a"), work("b"), work("c")]), () => pending)});

        await vi.waitFor(() => expect(one("[data-author-loading]")).not.toBeNull());
        expect(one("[data-author-header-skeleton]")).not.toBeNull();
        expect(all("[data-discover-skeleton]")).toHaveLength(6);
        expect(one("[data-author-name]")).toBeNull();

        release(json(AUTHOR));
        await ready();
        expect(one("[data-author-loading]")).toBeNull();
        expect(all("[data-discover-skeleton]")).toHaveLength(0);
    });

    it("页头失败：整页换成错误与重试，重试后恢复", async () => {
        let attempts = 0;
        const world = await mount("/authors/linqing", {
            routes: authorRoutes(undefined, () => (++attempts === 1 ? failure("internal", 500) : json(AUTHOR))),
        });
        await vi.waitFor(() => expect(one("[data-author-error]")).not.toBeNull());
        expect(one("[data-author-ready]")).toBeNull();

        click("[data-author-retry]");
        await ready();
        expect(text("[data-author-name]")).toBe("林青");
        expect(world.calls.filter((call) => call === "GET /authors/linqing")).toHaveLength(2);
    });

    it("列表失败：页头留着，只有列表区换成错误，重试后列表出来", async () => {
        let attempts = 0;
        await mount("/authors/linqing", {routes: authorRoutes(() => (++attempts === 1 ? failure("internal", 500) : list([work("a")])))});
        await vi.waitFor(() => expect(one("[data-author-works-error]")).not.toBeNull());
        expect(text("[data-author-name]")).toBe("林青");
        expect(one("[data-author-error]")).toBeNull();

        click("[data-author-works-retry]");
        await ready();
        expect(cardIds()).toEqual(["a"]);
    });
});

describe("排序与加载更多", () => {
    it("排序“字数最多”按新排序重取并整批替换；回到“最近更新”再取一次", async () => {
        const world = await mount("/authors/linqing", {
            routes: authorRoutes(({url}) => (url.searchParams.get("sort") === "words" ? list([work("c"), work("a"), work("b")]) : list([work("a"), work("b"), work("c")]))),
        });
        await ready();
        expect(cardIds()).toEqual(["a", "b", "c"]);

        await pickSort("words");
        await vi.waitFor(() => expect(cardIds()).toEqual(["c", "a", "b"]));
        await pickSort("updated");
        await vi.waitFor(() => expect(cardIds()).toEqual(["a", "b", "c"]));
        expect(worksCalls(world)).toEqual(["GET /works?author=linqing&sort=updated", "GET /works?author=linqing&sort=words", "GET /works?author=linqing&sort=updated"]);
    });

    it("只有一部作品：排序槽在但不可见且 inert", async () => {
        await mount("/authors/linqing", {routes: authorRoutes(() => list([work("a")]), () => json({...AUTHOR, workCount: 1}))});
        await ready();

        const slot = one("[data-author-sort-slot]")!;
        expect(slot.hasAttribute("inert")).toBe(true);
        expect(slot.getAttribute("aria-hidden")).toBe("true");
        expect(text("[data-author-total]")).toBe("共 1 部");
    });

    it("加载更多带着游标追加、不替换已有的，换了排序之后游标不带；到底写“已显示全部”；失败写在列表下面、可重试", async () => {
        let secondAttempts = 0;
        const world = await mount("/authors/linqing", {
            routes: authorRoutes(({url}) => {
                const cursor = url.searchParams.get("cursor");
                if (cursor === null) return list([work("a"), work("b")], "c1", 4);
                if (++secondAttempts === 1) return failure("internal", 500);
                return list([work("c"), work("d")], null, 4);
            }),
        });
        await ready();
        expect(text("[data-author-total]")).toBe("共 4 部");
        expect(one("[data-author-end]")).toBeNull();

        click("[data-author-more]");
        await vi.waitFor(() => expect(text(".au__more")).toContain("没能加载更多"));
        expect(cardIds()).toEqual(["a", "b"]);

        click("[data-author-more]");
        await vi.waitFor(() => expect(cardIds()).toEqual(["a", "b", "c", "d"]));
        expect(worksCalls(world).slice(1)).toEqual(["GET /works?author=linqing&sort=updated&cursor=c1", "GET /works?author=linqing&sort=updated&cursor=c1"]);
        expect(text("[data-author-end]")).toBe("已显示全部 4 部");
        expect(one("[data-author-more]")).toBeNull();
    });
});

describe("作者名链接", () => {
    it("首页书目里的作者名是真链接，指向作者主页；点它去作者主页而不是作品页；条目上的其它链接不受影响", async () => {
        const world = await mount("/", {
            routes: {"GET /works": () => list([work("a", {author: {id: 3, username: "q/r", displayName: "青 灯"}})])},
        });
        await vi.waitFor(() => expect(one("[data-discover-author-link]")).not.toBeNull());
        const link = one<HTMLAnchorElement>("[data-discover-author-link]")!;
        expect(link.tagName).toBe("A");
        expect(link.getAttribute("href")).toBe("/authors/q%2Fr");
        expect(link.textContent?.trim()).toBe("青 灯");
        expect(one<HTMLAnchorElement>("[data-work-card] h2 a")!.getAttribute("href")).toBe("/novels/a");

        link.click();
        await arrived(world.site, "/authors/q%2Fr");
    });

    it("搜索页里命中的作者名仍标亮，标亮在链接里", async () => {
        await mount("/search?q=青", {routes: {"GET /works": () => list([work("a", {author: {id: 3, username: "qing", displayName: "青灯客"}})])}});
        await vi.waitFor(() => expect(one("[data-discover-author-link]")).not.toBeNull());
        expect([...one("[data-discover-author-link]")!.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual(["青"]);
    });

    it("详情页头区的作者名是真链接，指向作者主页", async () => {
        const world = await mount("/novels/w1", {routes: {"GET /works/w1": () => json({...work("w1"), author: {id: 3, username: "linqing", displayName: "林青"}})}});
        await vi.waitFor(() => expect(one("[data-work-author-link]")).not.toBeNull());
        const link = one<HTMLAnchorElement>("[data-work-author-link]")!;
        expect(link.tagName).toBe("A");
        expect(link.getAttribute("href")).toBe("/authors/linqing");
        expect(link.textContent?.trim()).toBe("林青");

        link.click();
        await arrived(world.site, "/authors/linqing");
    });
});

describe("DiscoverCard 的 showAuthor", () => {
    it("首页与搜索页的条目照旧写作者署名与创作标注", async () => {
        await mount("/", {routes: {"GET /works": () => list([work("a", {aiDisclosure: "ai_assisted"})])}});
        await vi.waitFor(() => expect(one("[data-work-card]")).not.toBeNull());

        expect(text('[data-discover-field="author"]')).toBe("林青");
        expect(text(".dc-card__byline")).toContain("AI 辅助");
        expect(one(".dc-card__metrics")!.textContent).not.toContain("AI 辅助");
    });

    it("作者页的条目没有署名行，创作标注在指标行里", async () => {
        await mount("/authors/linqing", {routes: authorRoutes(() => list([work("a", {aiDisclosure: "ai_generated"})]), () => json({...AUTHOR, workCount: 1}))});
        await ready();

        expect(one(".dc-card__byline")).toBeNull();
        expect(one(".dc-card__metrics")!.textContent).toContain("AI 生成");
    });
});

describe("设置页的“查看”链接", () => {
    it("有公开作品时是指向作者主页的真链接", async () => {
        await mount("/me/settings", {
            viewer: "linqing",
            routes: {"GET /me/summary": () => json({bookshelfCount: 0, readingWorkCount: 0, commentCount: 0, publicWorkCount: 2})},
        });
        await vi.waitFor(() => expect(one("[data-me-homepage-link]")).not.toBeNull());
        const link = one<HTMLAnchorElement>("[data-me-homepage-link]")!;
        expect(link.tagName).toBe("A");
        expect(link.getAttribute("href")).toBe("/authors/linqing");
    });
});
