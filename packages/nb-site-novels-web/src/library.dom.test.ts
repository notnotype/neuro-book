/**
 * 首页、搜索页与标签页的作品列表：请求跟着地址与筛选，命中词标亮，条件芯片逐个移除，加载更多追加，乱序响应只认最新，
 * 错误可重试，空书库与筛没了分开显示。版式、过渡与手机形态在 `e2e/`。
 */
import {afterEach, describe, expect, it, vi} from "vitest";
import {createMemoryHistory} from "vue-router";

import {startNovelsSite, type StartedNovelsSite} from "./site";

const WORKS_URL = "GET /api/novels/v1/works";

function work(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id,
        title: `书${id}`,
        subtitle: "",
        synopsis: "一座没有时钟的城。",
        themeColor: null,
        aiDisclosure: "human",
        serialStatus: "ongoing",
        visibility: "public",
        commentsEnabled: true,
        tags: [],
        hasCover: false,
        coverUrl: null,
        wordCount: 3200,
        publishedChapterCount: 2,
        lastChapterPublishedAt: null,
        tocVersion: 1,
        author: {id: 1, username: "alice", displayName: "林青"},
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-05T00:00:00.000Z",
        ...overrides,
    };
}

const list = (items: readonly Record<string, unknown>[], nextCursor: string | null = null, total = items.length): Response => json({items, total, nextCursor});

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}});
}

let activeSite: StartedNovelsSite | null = null;

afterEach(() => {
    activeSite?.unmount();
    activeSite = null;
    document.body.innerHTML = "";
    localStorage.clear();
});

interface Mounted {
    readonly site: StartedNovelsSite;
    /** 列表请求，`GET 路径?查询串`（已解码）。 */
    readonly requests: string[];
}

/** `answer` 收到每个列表请求的查询串，返回响应；没给时返回一部书。 */
async function mount(path: string, answer: (search: URLSearchParams, index: number) => Response | Promise<Response> = () => list([work("a")]), narrow = false): Promise<Mounted> {
    const requests: string[] = [];
    const fakeFetch = (async (input: RequestInfo | URL) => {
        const url = new URL(String(input), "http://novels.test");
        if (url.pathname.endsWith("/meta")) return json({accountUrl: "https://account.test", termsUrl: "https://account.test/terms", privacyUrl: "https://account.test/privacy"});
        if (url.pathname.endsWith("/me")) return json({error: "unauthenticated", message: ""}, 401);
        if (url.pathname === "/api/novels/v1/works") {
            requests.push(`${WORKS_URL}${decodeURIComponent(url.search)}`);
            return answer(url.searchParams, requests.length - 1);
        }
        return json({error: "not_found", message: ""}, 404);
    }) as typeof fetch;

    window.matchMedia = ((query: string) => ({matches: narrow && query === "(max-width: 720px)", addEventListener: () => {}, removeEventListener: () => {}})) as unknown as typeof window.matchMedia;
    const target = document.body.appendChild(document.createElement("div"));
    const history = createMemoryHistory();
    history.replace(path);
    activeSite = startNovelsSite({target, window, fetch: fakeFetch, history, leave: () => {}});
    await activeSite.router.isReady();
    return {site: activeSite, requests};
}

const one = <T extends Element = HTMLElement>(selector: string): T | null => document.body.querySelector<T>(selector);
const all = <T extends Element = HTMLElement>(selector: string): T[] => [...document.body.querySelectorAll<T>(selector)];
const listed = (): Promise<void> => vi.waitFor(() => expect(one("[data-library-grid]")).not.toBeNull());
const cards = (): HTMLElement[] => all("[data-work-card]");
const chipIds = (): string[] => all("[data-discover-chip]").map((chip) => chip.getAttribute("data-discover-chip")!);
const marks = (root: ParentNode): string[] => [...root.querySelectorAll("mark")].map((mark) => mark.textContent ?? "");
const click = (selector: string): void => {
    const element = one(selector);
    expect(element, selector).not.toBeNull();
    element!.click();
};

/** 打开筛选浮层并点其中一项。浮层里的内容在 body 下，不在页面里。 */
async function pickFilter(testId: string): Promise<void> {
    if (one("[data-discover-filter-panel]") === null) {
        click("[data-discover-filter-trigger]");
        await vi.waitFor(() => expect(one("[data-discover-filter-panel]")).not.toBeNull());
    }
    if (testId.startsWith("discover-sort-")) {
        const value = testId.slice("discover-sort-".length);
        const trigger = one<HTMLElement>("[data-discover-sort]");
        expect(trigger, "[data-discover-sort]").not.toBeNull();
        trigger!.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        await vi.waitFor(() => expect(one(`[role="option"][data-value="${value}"]`)).not.toBeNull());
        const option = one<HTMLElement>(`[role="option"][data-value="${value}"]`)!;
        option.focus();
        option.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        return;
    }
    click(`[data-testid="${testId}"]`);
}

/** 卡面上有标题、作者显示名与简介；副标题与用户名不在卡面上，也不在后端的搜索范围里。 */
const SEARCHED = work("a", {title: "青灯录", synopsis: "青灯下的一座城。", subtitle: "外传：雾港", author: {id: 1, username: "qingdeng", displayName: "青灯客"}});

describe("请求与标亮", () => {
    it("地址带词时请求带词；标题、作者显示名、简介里的命中词标亮", async () => {
        const {requests} = await mount(`/search?q=${encodeURIComponent("青灯")}`, () => list([SEARCHED]));
        await listed();

        expect(requests).toEqual([`${WORKS_URL}?sort=updated&q=青灯`]);
        const card = cards()[0]!;
        expect(marks(card.querySelector('[data-discover-field="title"]')!)).toEqual(["青灯"]);
        expect(marks(card.querySelector('[data-discover-field="author"]')!)).toEqual(["青灯"]);
        expect(marks(card.querySelector('[data-discover-field="synopsis"]')!)).toEqual(["青灯"]);
    });

    // 否定断言：与上一条同一张卡、同样的挂载方式，只有词换成副标题或用户名里的；每次挂载在列表首次画出时就带着最终的标亮。
    it.each([["副标题", "雾港"], ["用户名", "qingdeng"]])("只在%s里的词不标亮", async (_field, term) => {
        await mount(`/search?q=${encodeURIComponent(term)}`, () => list([SEARCHED]));
        await listed();
        expect(marks(cards()[0]!)).toEqual([]);
    });

    it("多个词各自标亮，大小写不敏感", async () => {
        const searched = work("a", {title: "Harbor Lights", synopsis: "雾港里的灯。"});
        await mount(`/search?q=${encodeURIComponent("harbor 雾港")}`, () => list([searched]));
        await listed();
        expect(marks(cards()[0]!.querySelector('[data-discover-field="title"]')!)).toEqual(["Harbor"]);
        expect(marks(cards()[0]!.querySelector('[data-discover-field="synopsis"]')!)).toEqual(["雾港"]);
    });
});

describe("条件芯片", () => {
    it("标签、状态、标注与非默认排序各一枚；移除其中一枚只去掉那一项并重取", async () => {
        const {site, requests} = await mount(`/search?q=${encodeURIComponent("灯")}&tag=${encodeURIComponent("奇幻")}`);
        await listed();
        await pickFilter("discover-serial-dropped");
        await pickFilter("discover-ai-ai_generated");
        await pickFilter("discover-sort-words");
        await vi.waitFor(() => expect(chipIds()).toEqual(["tag", "serial", "ai", "sort"]));
        await vi.waitFor(() => expect(requests.at(-1)).toContain("serialStatus=dropped"));
        expect(one("[data-discover-filter-count]")?.textContent?.trim()).toBe("3");

        // 地址里的两项：只去掉标签，词留着。
        click('[data-discover-chip="tag"]');
        await vi.waitFor(() => expect(site.router.currentRoute.value.query).toEqual({q: "灯"}));
        await vi.waitFor(() => expect(chipIds()).toEqual(["serial", "ai", "sort"]));
        await vi.waitFor(() => expect(requests.at(-1)).toBe(`${WORKS_URL}?sort=words&serialStatus=dropped&aiDisclosure=ai_generated&q=灯`));

        // 页内的三项：只复位被点的那一项。
        click('[data-discover-chip="serial"]');
        await vi.waitFor(() => expect(chipIds()).toEqual(["ai", "sort"]));
        click('[data-discover-chip="sort"]');
        await vi.waitFor(() => expect(chipIds()).toEqual(["ai"]));
        await vi.waitFor(() => expect(requests.at(-1)).toBe(`${WORKS_URL}?sort=updated&aiDisclosure=ai_generated&q=灯`));

        // 搜索词不是芯片：标题里写着，不重复一枚。
        expect(one('[data-discover-chip="q"]')).toBeNull();
        expect(one("[data-discover-heading]")?.textContent?.trim()).toBe("搜索“灯”");
    });

    it("只有搜索词时没有芯片，但有清除筛选，点了回到不带词的结果", async () => {
        const {site} = await mount(`/search?q=${encodeURIComponent("灯")}`);
        await listed();
        expect(chipIds()).toEqual([]);
        click("[data-discover-clear]");
        await vi.waitFor(() => expect(site.router.currentRoute.value.fullPath).toBe("/search"));
    });

    it("清除筛选：词、标签、状态、标注与排序一起复位，路径不变", async () => {
        const {site, requests} = await mount(`/search?q=${encodeURIComponent("灯")}&tag=${encodeURIComponent("奇幻")}`);
        await listed();
        await pickFilter("discover-serial-hiatus");
        await pickFilter("discover-sort-newest");
        await vi.waitFor(() => expect(chipIds()).toHaveLength(3));

        click("[data-discover-clear]");
        await vi.waitFor(() => expect(site.router.currentRoute.value.fullPath).toBe("/search"));
        await vi.waitFor(() => expect(chipIds()).toEqual([]));
        expect(one("[data-discover-clear]")).toBeNull();
        expect(one("[data-discover-filter-count]")).toBeNull();
        await vi.waitFor(() => expect(requests.at(-1)).toBe(`${WORKS_URL}?sort=updated`));
    });

    it("筛选项取全：连载状态四项、创作标注三项、排序三项，各带“全部”", async () => {
        await mount("/");
        await listed();
        click("[data-discover-filter-trigger]");
        await vi.waitFor(() => expect(one("[data-discover-filter-panel]")).not.toBeNull());
        const ids = (prefix: string): string[] => all(`[data-testid^="${prefix}"]`).map((option) => option.getAttribute("data-testid")!.slice(prefix.length));
        expect(ids("discover-serial-")).toEqual(["__all__", "ongoing", "completed", "hiatus", "dropped"]);
        expect(ids("discover-ai-")).toEqual(["__all__", "human", "ai_assisted", "ai_generated"]);
        const sortTrigger = one<HTMLElement>("[data-discover-sort]")!;
        sortTrigger.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        await vi.waitFor(() => expect(all('[role="option"]')).toHaveLength(3));
        expect(all('[role="option"]').map((option) => option.getAttribute("data-value"))).toEqual(["updated", "newest", "words"]);
    });

    it("窄屏用抽屉装同一份筛选，页脚的“查看 N 部”收起它", async () => {
        await mount("/", () => list([work("a"), work("b")], null, 2), true);
        await listed();
        click("[data-discover-filter-trigger]");
        await vi.waitFor(() => expect(one("[data-discover-filter-done]")).not.toBeNull());
        expect(one("[data-discover-filter-done]")!.textContent).toContain("查看 2 部");
        click('[data-testid="discover-serial-completed"]');
        await vi.waitFor(() => expect(chipIds()).toEqual(["serial"]));

        click("[data-discover-filter-done]");
        await vi.waitFor(() => expect(one("[data-discover-filter-done]")).toBeNull());
    });
});

describe("加载更多与请求次序", () => {
    it("加载更多带着游标追加，不替换已有的；没有下一页时写“已显示全部”", async () => {
        const {requests} = await mount("/", (search) => (search.get("cursor") === "c2" ? list([work("c")], null, 3) : list([work("a"), work("b")], "c2", 3)));
        await listed();
        expect(cards().map((card) => card.dataset.workCard)).toEqual(["a", "b"]);
        expect(one("[data-discover-end]")).toBeNull();

        click("[data-discover-more]");
        await vi.waitFor(() => expect(cards().map((card) => card.dataset.workCard)).toEqual(["a", "b", "c"]));
        expect(requests.at(-1)).toBe(`${WORKS_URL}?sort=updated&cursor=c2`);
        expect(one("[data-discover-more]")).toBeNull();
        expect(one("[data-discover-end]")?.textContent).toContain("3");
    });

    it("加载更多失败：已有的列表留着，失败写在列表下面，可重试", async () => {
        let failNext = true;
        await mount("/", (search) => {
            if (search.get("cursor") === null) return list([work("a")], "c2", 2);
            if (failNext) {
                failNext = false;
                return json({error: "unavailable", message: ""}, 503);
            }
            return list([work("b")], null, 2);
        });
        await listed();

        click("[data-discover-more]");
        await vi.waitFor(() => expect(document.body.textContent).toContain("没能加载更多"));
        expect(one("[data-discover-error]")).toBeNull();
        expect(cards()).toHaveLength(1);

        click("[data-discover-more]");
        await vi.waitFor(() => expect(cards()).toHaveLength(2));
    });

    it("乱序响应：先发的后到，也不盖掉后发的结果", async () => {
        const held: ((response: Response) => void)[] = [];
        const {site, requests} = await mount(`/search?q=a`, () => new Promise<Response>((resolve) => held.push(resolve)));
        await vi.waitFor(() => expect(held).toHaveLength(1));

        await site.router.push({path: "/search", query: {q: "b"}});
        await vi.waitFor(() => expect(held).toHaveLength(2));
        expect(requests).toEqual([`${WORKS_URL}?sort=updated&q=a`, `${WORKS_URL}?sort=updated&q=b`]);

        held[1]!(list([work("b")]));
        await listed();
        held[0]!(list([work("a")]));
        // test-lint-allow fixed-wait: 否定断言，给晚到的旧响应被读取并丢掉的机会
        await new Promise<void>((resolve) => setTimeout(resolve, 50));
        expect(cards().map((card) => card.dataset.workCard)).toEqual(["b"]);
    });
});

describe("错误与空结果", () => {
    it("首次加载失败：显示错误与重试，重试后列表出来", async () => {
        let failures = 1;
        const {requests} = await mount("/", () => {
            if (failures-- > 0) return json({error: "unavailable", message: ""}, 503);
            return list([work("a")]);
        });
        await vi.waitFor(() => expect(one("[data-discover-error]")).not.toBeNull());
        expect(one("[data-library-grid]")).toBeNull();

        click("[data-discover-retry]");
        await listed();
        expect(requests).toHaveLength(2);
        expect(one("[data-discover-error]")).toBeNull();
    });

    it("书库本来就空：显示空书库与去写作，没有清除筛选", async () => {
        await mount("/", () => list([]));
        await vi.waitFor(() => expect(one("[data-discover-empty-catalog]")).not.toBeNull());
        expect(one("[data-discover-empty-match]")).toBeNull();
        expect(one("[data-discover-clear]")).toBeNull();
    });

    it("排序不缩小结果：书库空时选了别的排序仍是空书库", async () => {
        await mount("/", () => list([]));
        await vi.waitFor(() => expect(one("[data-discover-empty-catalog]")).not.toBeNull());
        await pickFilter("discover-sort-words");
        await vi.waitFor(() => expect(chipIds()).toEqual(["sort"]));
        await vi.waitFor(() => expect(one("[data-discover-empty-catalog]")).not.toBeNull());
    });

    it("筛没了：显示无结果，带清除筛选；有搜索词时才有修改搜索词", async () => {
        const {site} = await mount(`/search?q=${encodeURIComponent("找不到")}`, () => list([]));
        await vi.waitFor(() => expect(one("[data-discover-empty-match]")).not.toBeNull());
        expect(one("[data-discover-empty-catalog]")).toBeNull();
        expect(one("[data-discover-edit-search]")).not.toBeNull();

        click("[data-discover-empty-clear]");
        await vi.waitFor(() => expect(site.router.currentRoute.value.fullPath).toBe("/search"));

        await site.router.push({path: "/", query: {tag: "x"}});
        await vi.waitFor(() => expect(one("[data-discover-empty-match]")).not.toBeNull());
        expect(one("[data-discover-edit-search]")).toBeNull();
    });

    it("修改搜索词聚焦顶栏的搜索框", async () => {
        await mount(`/search?q=${encodeURIComponent("找不到")}`, () => list([]));
        await vi.waitFor(() => expect(one("[data-discover-edit-search]")).not.toBeNull());
        click("[data-discover-edit-search]");
        expect(document.activeElement).toBe(one("[data-novels-search] input"));
    });
});

describe("书目里的标签", () => {
    it("点标签按它筛，搜索词保留；再点已选中的取消", async () => {
        const {site} = await mount(`/search?q=${encodeURIComponent("灯")}`, () => list([work("a", {tags: ["奇幻", "悬疑", "群像", "冷门"]})]));
        await listed();
        expect(all("[data-discover-tag]").map((tag) => tag.textContent?.trim())).toEqual(["奇幻", "悬疑", "群像"]);

        click("[data-discover-tag]");
        await vi.waitFor(() => expect(site.router.currentRoute.value.query).toEqual({q: "灯", tag: "奇幻"}));
        await vi.waitFor(() => expect(chipIds()).toEqual(["tag"]));
        expect(one("[data-discover-tag]")!.getAttribute("aria-pressed")).toBe("true");

        click("[data-discover-tag]");
        await vi.waitFor(() => expect(site.router.currentRoute.value.query).toEqual({q: "灯"}));
    });
});
