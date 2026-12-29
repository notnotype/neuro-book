import {afterEach, describe, expect, it, vi} from "vitest";
import {createMemoryHistory} from "vue-router";

import {startNovelsSite, type StartedNovelsSite} from "./site";

const ISO = "2026-12-01T00:00:00.000Z";

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: {"Content-Type": "application/json; charset=utf-8"},
    });
}

async function settle(): Promise<void> {
    for (let i = 0; i < 12; i += 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
}

function chapter(id: string, title: string, volumeId: string, sortOrder: number, kind = "chapter") {
    return {
        id,
        volumeId,
        title,
        kind,
        sortOrder,
        status: "published",
        wordCount: 1200,
        publishedAt: "2026-12-02T00:00:00.000Z",
        publishedRevisionId: `rev_${id}`,
        latestRevisionId: `rev_${id}`,
        draftVersion: 1,
    };
}

const WORK = {
    id: "w_demo",
    title: "青灯录",
    subtitle: null,
    synopsis: "一座没有时钟的城。",
    themeColor: null,
    aiDisclosure: "human",
    serialStatus: "ongoing",
    visibility: "public",
    commentsEnabled: true,
    tags: ["奇幻"],
    hasCover: false,
    coverUrl: null,
    wordCount: 4800,
    publishedChapterCount: 4,
    author: {id: 1, username: "alice", displayName: "林青"},
    createdAt: ISO,
    updatedAt: "2026-12-05T00:00:00.000Z",
};

/** 两卷：卷一（第一、二章）较早，卷二（序章、第三章）含最新章。 */
const TOC = {
    workId: "w_demo",
    tocVersion: 1,
    volumes: [
        {id: "v_1", workId: "w_demo", title: "卷一", sortOrder: 0, createdAt: ISO, updatedAt: ISO},
        {id: "v_2", workId: "w_demo", title: "卷二", sortOrder: 1, createdAt: ISO, updatedAt: ISO},
    ],
    chapters: [
        chapter("c_1", "第一章 雾起", "v_1", 0),
        chapter("c_2", "第二章 渡口", "v_1", 1),
        chapter("c_p", "序章 归来", "v_2", 2, "prologue"),
        chapter("c_3", "第三章 钟声", "v_2", 3),
    ],
};

/** 个别用例要换目录（例如让一个前面的章没发布）：用完在 afterEach 里还原。 */
let activeToc: typeof TOC = TOC;

const fakeFetch: typeof fetch = (async (input) => {
    const url = String(input);
    if (url.includes("/api/novels/v1/meta")) {
        return jsonResponse({accountUrl: "https://account.neurobook.net", novelsUrl: "https://novels.neurobook.net", currentTermsVersion: "2026-12-07"});
    }
    if (url.includes("/api/novels/v1/me")) return jsonResponse({error: "unauthenticated", message: "no session"}, 401);
    if (url.endsWith("/api/novels/v1/works/w_demo")) return jsonResponse(WORK);
    if (url.includes("/api/novels/v1/works/w_demo/toc")) return jsonResponse(activeToc);
    if (url.includes("/api/novels/v1/works/w_demo/comments")) return jsonResponse({items: [], total: 3, nextCursor: null});
    return jsonResponse({error: "not_found", message: "not found"}, 404);
}) as typeof fetch;

let activeSite: StartedNovelsSite | null = null;
let mountEl: HTMLElement | null = null;

function closeSite(): void {
    activeSite?.unmount();
    activeSite = null;
    mountEl?.remove();
    mountEl = null;
}

afterEach(() => {
    activeToc = TOC;
    closeSite();
    localStorage.clear();
    sessionStorage.clear();
});

async function openWorkPage(): Promise<StartedNovelsSite> {
    mountEl = document.createElement("div");
    document.body.appendChild(mountEl);
    if (!window.matchMedia) {
        window.matchMedia = (() => ({
            matches: false,
            media: "",
            onchange: null,
            addListener: () => {},
            removeListener: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
            dispatchEvent: () => false,
        })) as typeof window.matchMedia;
    }
    const history = createMemoryHistory();
    history.replace("/novels/w_demo");
    activeSite = startNovelsSite({target: mountEl, window, fetch: fakeFetch, history, leave: () => {}});
    await activeSite.router.isReady();
    await settle();
    return activeSite;
}

function chapterLinkTexts(): string[] {
    return [...mountEl!.querySelectorAll("[data-toc-chapter]")].map((el) => el.querySelector(".nd-chapter-title")?.textContent?.trim() ?? "");
}

describe("作品详情页", () => {
    it("没有本机存档时主按钮是“开始阅读”并进入第一个已发布章", async () => {
        const site = await openWorkPage();

        const primary = mountEl!.querySelector<HTMLElement>("[data-work-action='primary-read']");
        expect(primary?.textContent).toContain("开始阅读");
        primary!.click();
        // 阅读页是按需加载的块，整包并行跑时冷转换会超过默认的 1 秒
        await vi.waitFor(() => expect(site.router.currentRoute.value.fullPath).toBe("/novels/w_demo/chapters/c_1"), {timeout: 10_000});
    });

    it("目录只展开最新卷：较早的卷折叠，点卷标题后展开", async () => {
        await openWorkPage();

        expect(chapterLinkTexts()).toEqual(["序章 归来", "第三章 钟声"]);
        mountEl!.querySelector<HTMLElement>("[data-volume-id='v_1'] button")!.click();
        await settle();
        expect(chapterLinkTexts()).toEqual(expect.arrayContaining(["第一章 雾起", "第二章 渡口"]));
    });

    it("目录正倒序轻切钮：点击切换正序与倒序并翻转卷章顺序", async () => {
        await openWorkPage();

        const sortBtn = mountEl!.querySelector<HTMLButtonElement>("[data-work-toc-sort]")!;
        expect(sortBtn.textContent?.trim()).toBe("正序");
        expect(sortBtn.getAttribute("aria-pressed")).toBe("false");
        expect(chapterLinkTexts()).toEqual(["序章 归来", "第三章 钟声"]);

        sortBtn.click();
        await settle();
        expect(sortBtn.textContent?.trim()).toBe("倒序");
        expect(sortBtn.getAttribute("aria-pressed")).toBe("true");
        expect(chapterLinkTexts()).toEqual(["第三章 钟声", "序章 归来"]);

        sortBtn.click();
        await settle();
        expect(sortBtn.textContent?.trim()).toBe("正序");
        expect(chapterLinkTexts()).toEqual(["序章 归来", "第三章 钟声"]);
    });

    it("作品评论默认收起、标题带条数，点标题后出现评论区", async () => {
        await openWorkPage();

        const toggle = mountEl!.querySelector<HTMLElement>("[data-work-comments-toggle]");
        expect(toggle?.textContent).toContain("3");
        expect(mountEl!.querySelector("[data-work-comments] .nd-comments")).toBeNull();
        toggle!.click();
        await settle();
        expect(mountEl!.querySelector("[data-work-comments] .nd-comments")).not.toBeNull();
    });

    it("本机存档指向已发布章时主按钮是“继续阅读 第N章”，序章只显示“继续阅读”，存档章不在目录里则回到“开始阅读”", async () => {
        localStorage.setItem("nb-site-novels.reading-pos:w_demo", JSON.stringify({chapterId: "c_3", updatedAt: 1}));
        const site = await openWorkPage();
        const primary = () => mountEl!.querySelector<HTMLElement>("[data-work-action='primary-read']")!;
        // 章序取自标题，序章没有章序。
        expect(primary().textContent).toContain("继续阅读 第三章");
        primary().click();
        await vi.waitFor(() => expect(site.router.currentRoute.value.fullPath).toBe("/novels/w_demo/chapters/c_3"));
        closeSite();

        localStorage.setItem("nb-site-novels.reading-pos:w_demo", JSON.stringify({chapterId: "c_p", updatedAt: 1}));
        await openWorkPage();
        expect(primary().textContent?.trim()).toBe("继续阅读");
        closeSite();

        localStorage.setItem("nb-site-novels.reading-pos:w_demo", JSON.stringify({chapterId: "c_gone", updatedAt: 1}));
        await openWorkPage();
        expect(primary().textContent).toContain("开始阅读");
    });

    it("“继续阅读 第N章”的 N 取自标题、与阅读器章扉同一个来源：前面有未发布的章也不错位，标题没有章序的章退回“继续阅读”", async () => {
        activeToc = {
            ...TOC,
            chapters: [
                {...chapter("c_1", "第一章 雾起", "v_1", 0), status: "draft"},
                chapter("c_2", "第二章 渡口", "v_1", 1),
                chapter("c_3", "第三章 钟声", "v_2", 3),
                chapter("c_e", "尾声 灯灭", "v_2", 4),
            ],
        };
        const primary = () => mountEl!.querySelector<HTMLElement>("[data-work-action='primary-read']")!;

        localStorage.setItem("nb-site-novels.reading-pos:w_demo", JSON.stringify({chapterId: "c_3", updatedAt: 1}));
        await openWorkPage();
        // 已发布序列里它排第 2，但章序是标题上的“三”。
        expect(primary().textContent).toContain("继续阅读 第三章");
        closeSite();

        localStorage.setItem("nb-site-novels.reading-pos:w_demo", JSON.stringify({chapterId: "c_e", updatedAt: 1}));
        await openWorkPage();
        expect(primary().textContent?.trim()).toBe("继续阅读");
    });
});
