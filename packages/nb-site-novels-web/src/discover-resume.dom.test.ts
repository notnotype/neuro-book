/**
 * 首页“继续阅读”条：本机没有存档时不出现也不请求；有存档时一次批量取回、顺序按本机阅读时间、水合前后同一块外框；
 * 接口丢掉的项不显示也不删存档；移除只删本机存档并可撤销；接口失败整条不出现。版式、手机形态与过渡在 `e2e/`。
 */
import {afterEach, describe, expect, it, vi} from "vitest";
import {createMemoryHistory} from "vue-router";

import {startNovelsSite, type StartedNovelsSite} from "./site";

const POSITION_KEY = (workId: string): string => `nb-site-novels.reading-pos:${workId}`;

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}});
}

function summary(id: string): Record<string, unknown> {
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
    };
}

function resumeItem(workId: string, chapterId: string, chapterTitle: string, chapterIndex = 3): Record<string, unknown> {
    return {workId, title: `书${workId}`, authorName: "林青", themeColor: null, hasCover: false, coverUrl: null, chapterId, chapterTitle, chapterIndex, publishedChapterCount: 9};
}

/** 本机存档：`updatedAt` 决定排位，章 id 写成 `c_<作品>`。 */
function seed(workId: string, updatedAt: number, chapterId = `c_${workId}`): void {
    localStorage.setItem(POSITION_KEY(workId), JSON.stringify({chapterId, updatedAt}));
}

interface ResumeCall {
    readonly items: ReadonlyArray<{workId: string; chapterId: string}>;
    readonly signal: AbortSignal | null | undefined;
}

interface Mounted {
    readonly site: StartedNovelsSite;
    readonly resumeCalls: ResumeCall[];
}

let activeSite: StartedNovelsSite | null = null;

afterEach(() => {
    activeSite?.unmount();
    activeSite = null;
    document.body.innerHTML = "";
    localStorage.clear();
});

/** `answer` 收到批量请求，返回响应；没给时按请求里的项回一条一条，章名“第N章 标题”。`signedIn` 决定 `/me`。 */
async function mount(
    options: {path?: string; answer?: (call: ResumeCall) => Response | Promise<Response>; signedIn?: boolean} = {},
): Promise<Mounted> {
    const resumeCalls: ResumeCall[] = [];
    const defaultAnswer = (call: ResumeCall): Response => json({items: call.items.map((item) => resumeItem(item.workId, item.chapterId, "第三章 钟声"))});
    const answer = options.answer ?? defaultAnswer;
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), "http://novels.test");
        if (url.pathname.endsWith("/meta")) return json({accountUrl: "https://account.test", termsUrl: "https://account.test/terms", privacyUrl: "https://account.test/privacy"});
        if (url.pathname.endsWith("/me")) {
            return options.signedIn === true ? json({user: {id: 7, username: "reader", displayName: "读者", role: "user"}}) : json({error: "unauthenticated", message: ""}, 401);
        }
        if (url.pathname === "/api/novels/v1/works/resume" && init?.method === "POST") {
            const call: ResumeCall = {items: (JSON.parse(String(init.body)) as {items: ResumeCall["items"]}).items, signal: init.signal};
            resumeCalls.push(call);
            return answer(call);
        }
        if (url.pathname === "/api/novels/v1/works") return json({items: [summary("a")], total: 1, nextCursor: null});
        return json({error: "not_found", message: ""}, 404);
    }) as typeof fetch;

    window.matchMedia = (() => ({matches: false, addEventListener: () => {}, removeEventListener: () => {}})) as unknown as typeof window.matchMedia;
    const target = document.body.appendChild(document.createElement("div"));
    const history = createMemoryHistory();
    history.replace(options.path ?? "/");
    activeSite = startNovelsSite({target, window, fetch: fakeFetch, history, leave: () => {}});
    await activeSite.router.isReady();
    return {site: activeSite, resumeCalls};
}

/** 阅读页按需加载：首次转换它的模块链要几秒，等路由落定时放宽 `vi.waitFor` 的默认 1 秒。 */
const READER_LOAD = {timeout: 15_000};

const one = <T extends Element = HTMLElement>(selector: string): T | null => document.body.querySelector<T>(selector);
const section = (): HTMLElement | null => one("[data-discover-resume]");
const stateOf = (): string | null => section()?.getAttribute("data-resume-state") ?? null;
const listed = (): Promise<void> => vi.waitFor(() => expect(one("[data-library-grid]")).not.toBeNull());
/** 等在读内容真的进了页面：外框上的状态属性先变，`Transition` 的换手要等骨架退场之后。整份测试并行跑时第一次挂载还要冷转换整条模块链，所以放宽默认的 1 秒。 */
const hydrated = (): Promise<void> => vi.waitFor(() => expect(one("[data-resume-card]")).not.toBeNull(), {timeout: 8000});
const click = (selector: string): void => {
    const element = one(selector);
    expect(element, selector).not.toBeNull();
    element!.click();
};
const primaryWork = (): string | null => one("[data-resume-card]")?.getAttribute("data-resume-work-id") ?? null;
const stored = (workId: string): string | null => localStorage.getItem(POSITION_KEY(workId));

describe("有没有这一条", () => {
    it("本机没有存档：整条不出现、不请求批量接口，列表照常", async () => {
        const {resumeCalls} = await mount();
        await listed();
        expect(section()).toBeNull();
        expect(resumeCalls).toEqual([]);
    });

    it("存档的键里混着别的数据或坏数据：只算能解析的阅读存档", async () => {
        localStorage.setItem(POSITION_KEY("w_bad"), "{oops");
        localStorage.setItem("nb-site-novels.reader-prefs", JSON.stringify({chapterId: "x", updatedAt: 1}));
        const {resumeCalls} = await mount();
        await listed();
        expect(section()).toBeNull();
        expect(resumeCalls).toEqual([]);
    });

    it("搜索页与标签页不出现，也不请求", async () => {
        seed("w_1", 10);
        const {resumeCalls} = await mount({path: "/search?q=灯"});
        await listed();
        expect(section()).toBeNull();
        expect(resumeCalls).toEqual([]);
    });

    it.each([[false], [true]])("游客与登录用户一样（登录=%s）", async (signedIn) => {
        seed("w_1", 10);
        await mount({signedIn});
        await hydrated();
        expect(primaryWork()).toBe("w_1");
    });
});

describe("批量水合", () => {
    it("只发一次请求，最近读的一部在最前；顺序按本机时间、不按接口返回的顺序", async () => {
        seed("w_old", 100);
        seed("w_new", 900);
        seed("w_mid", 500);
        const {resumeCalls} = await mount({
            // 接口故意倒着回。
            answer: (call) => json({items: [...call.items].reverse().map((item) => resumeItem(item.workId, item.chapterId, "第三章 钟声"))}),
        });
        await hydrated();

        expect(resumeCalls).toHaveLength(1);
        expect(resumeCalls[0]!.items).toEqual([
            {workId: "w_new", chapterId: "c_w_new"},
            {workId: "w_mid", chapterId: "c_w_mid"},
            {workId: "w_old", chapterId: "c_w_old"},
        ]);
        expect(primaryWork()).toBe("w_new");
        expect(one('[data-resume-field="title"]')?.textContent).toBe("书w_new");
        expect(one('[data-resume-field="chapter"]')?.textContent).toContain("第三章 钟声");
        expect(one('[data-resume-field="age"]')?.textContent).toContain("林青");
        expect(one('[data-resume-action="others"]')?.textContent).toContain("其余 2 部");
    });

    it("只取最近的 20 条，其余仍留在本机", async () => {
        for (let index = 0; index < 25; index += 1) seed(`w_${String(index).padStart(2, "0")}`, 1000 + index);
        const {resumeCalls} = await mount();
        await hydrated();
        expect(resumeCalls[0]!.items).toHaveLength(20);
        expect(resumeCalls[0]!.items[0]!.workId).toBe("w_24");
        expect(stored("w_00")).not.toBeNull();
    });

    it("水合前是同一块外框的骨架，水合回来外框还是同一个元素", async () => {
        seed("w_1", 10);
        let release: (response: Response) => void = () => {};
        const pending = new Promise<Response>((resolve) => {
            release = resolve;
        });
        await mount({answer: () => pending});
        await vi.waitFor(() => expect(stateOf()).toBe("hydrating"));
        const frame = section()!;
        expect(one("[data-resume-skeleton]")).not.toBeNull();
        expect(one("[data-resume-card]")).toBeNull();

        release(json({items: [resumeItem("w_1", "c_w_1", "第三章 钟声")]}));
        await hydrated();
        expect(section()).toBe(frame);
        expect(one("[data-resume-skeleton]")).toBeNull();
    });

    it("接口没返回的项不显示，也不从本机删除；一条都没返回时整条卸载", async () => {
        seed("w_hidden", 900);
        seed("w_seen", 500);
        await mount({answer: () => json({items: [resumeItem("w_seen", "c_w_seen", "第三章 钟声")]})});
        await hydrated();
        expect(primaryWork()).toBe("w_seen");
        expect(one('[data-resume-action="others"]')).toBeNull();
        expect(stored("w_hidden")).not.toBeNull();
        activeSite!.unmount();
        activeSite = null;
        document.body.innerHTML = "";

        const second = await mount({answer: () => json({items: []})});
        await vi.waitFor(() => expect(second.resumeCalls).toHaveLength(1));
        await listed();
        await vi.waitFor(() => expect(section()).toBeNull());
        expect(stored("w_hidden")).not.toBeNull();
        expect(stored("w_seen")).not.toBeNull();
    });

    it("接口失败：整条不出现、不弹错，列表照常", async () => {
        seed("w_1", 10);
        await mount({answer: () => json({error: "unavailable", message: ""}, 503)});
        await listed();
        await vi.waitFor(() => expect(section()).toBeNull());
        expect(one("[role='alert']")).toBeNull();
        expect(stored("w_1")).not.toBeNull();
    });

    it("离开首页时中止在途的请求", async () => {
        seed("w_1", 10);
        const {site, resumeCalls} = await mount({answer: () => new Promise<Response>(() => {})});
        await vi.waitFor(() => expect(resumeCalls).toHaveLength(1));
        expect(resumeCalls[0]!.signal?.aborted).toBe(false);
        await site.router.push("/search?q=灯");
        await vi.waitFor(() => expect(resumeCalls[0]!.signal?.aborted).toBe(true));
    });
});

describe("直达阅读页", () => {
    it("主按钮带本机存档里的章", async () => {
        seed("w_1", 10);
        const {site} = await mount();
        await hydrated();
        click('[data-resume-action="open"]');
        await vi.waitFor(() => expect(site.router.currentRoute.value.fullPath).toBe("/novels/w_1/chapters/c_w_1"), READER_LOAD);
    });
});

/** 键盘打开下拉：与 nb-ui 自己的菜单测试同一个做法，happy-dom 里指针事件打不开 Reka 的菜单。 */
/** 下拉项的两行：名称（书名）与说明行（经 aria-describedby 指向的那一格）。 */
function menuItemLines(item: HTMLElement): {label: string; description: string} {
    const descriptionId = item.getAttribute("aria-describedby");
    const description = descriptionId === null ? null : document.getElementById(descriptionId);
    const full = item.textContent?.trim() ?? "";
    const note = description?.textContent?.trim() ?? "";
    return {label: full.endsWith(note) ? full.slice(0, full.length - note.length).trim() : full, description: note};
}

function openOthers(): void {
    const trigger = one('[data-resume-action="others"]')!;
    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true, cancelable: true}));
}

describe("其余在读的书", () => {
    it("下拉里每项两行：书名，加“第N章 · 多久以前读的”，按本机时间排，点一项直达它的阅读页", async () => {
        seed("w_a", 900);
        seed("w_b", 500);
        seed("w_c", 100);
        const {site} = await mount();
        await hydrated();

        openOthers();
        await vi.waitFor(() => expect(document.body.querySelectorAll('[role="menuitem"]')).toHaveLength(2));
        const items = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')];
        const lines = items.map(menuItemLines);
        expect(lines.map((line) => line.label)).toEqual(["书w_b", "书w_c"]);
        for (const line of lines) expect(line.description).toMatch(/^第三章 · .+/);

        items[1]!.click();
        await vi.waitFor(() => expect(site.router.currentRoute.value.fullPath).toBe("/novels/w_c/chapters/c_w_c"), READER_LOAD);
    });

    it("章标题没有章序时（尾声、序章），说明行写章标题，不拿已发布章序号顶替", async () => {
        seed("w_a", 900);
        seed("w_b", 500);
        await mount({answer: (call) => json({items: call.items.map((item) => resumeItem(item.workId, item.chapterId, "尾声 灯灭", 12))})});
        await hydrated();
        openOthers();
        await vi.waitFor(() => expect(document.body.querySelectorAll('[role="menuitem"]')).toHaveLength(1));
        const line = menuItemLines(document.body.querySelector<HTMLElement>('[role="menuitem"]')!);
        expect(line.label).toBe("书w_b");
        expect(line.description).toMatch(/^尾声 灯灭 · .+/);
        // 主条显示章标题原文。
        expect(one('[data-resume-field="chapter"]')?.textContent).toContain("尾声 灯灭");
    });
});

describe("移除与撤销", () => {
    it("移除最近一部：删本机存档、下一部接棒、可撤销写回原存档", async () => {
        seed("w_a", 900);
        seed("w_b", 500);
        await mount();
        await hydrated();

        click('[data-resume-action="remove"]');
        await vi.waitFor(() => expect(primaryWork()).toBe("w_b"));
        expect(stored("w_a")).toBeNull();
        expect(stored("w_b")).not.toBeNull();

        click('[data-resume-action="undo"]');
        await vi.waitFor(() => expect(primaryWork()).toBe("w_a"));
        // 写回的是移除前的内容，`updatedAt` 不变所以排位也不变。
        expect(JSON.parse(stored("w_a")!)).toMatchObject({chapterId: "c_w_a", updatedAt: 900});
        expect(one('[data-resume-action="undo"]')).toBeNull();
    });

    it("移除最后一条：外框原位换成回执，撤销回到在读；回执留到离开首页，再进入时不挂载", async () => {
        seed("w_a", 900);
        const {site} = await mount();
        await hydrated();
        const frame = section()!;

        click('[data-resume-action="remove"]');
        await vi.waitFor(() => expect(one("[data-resume-receipt]")).not.toBeNull());
        expect(stateOf()).toBe("receipt");
        expect(section()).toBe(frame);
        expect(stored("w_a")).toBeNull();
        expect(one("[data-resume-receipt]")?.textContent).toContain("书w_a");

        click('[data-resume-action="undo"]');
        await hydrated();
        expect(stored("w_a")).not.toBeNull();

        click('[data-resume-action="remove"]');
        await vi.waitFor(() => expect(one("[data-resume-receipt]")).not.toBeNull());
        await site.router.push("/search?q=灯");
        await vi.waitFor(() => expect(section()).toBeNull());
        await site.router.push("/");
        await listed();
        expect(section()).toBeNull();
    });
});
