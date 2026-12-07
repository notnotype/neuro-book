import {afterEach, describe, expect, it} from "vitest";
import {createMemoryHistory} from "vue-router";

import {startNovelsSite, type StartedNovelsSite} from "./site";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: {"Content-Type": "application/json; charset=utf-8", ...headers},
    });
}

async function flushUi(): Promise<void> {
    for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
    }
}

function makeWork(overrides: Record<string, unknown> = {}) {
    return {
        id: "w_demo",
        title: "青灯录",
        subtitle: "夜行记",
        synopsis: "一座没有时钟的城。",
        themeColor: "#4a6b5d",
        aiDisclosure: "human",
        serialStatus: "ongoing",
        visibility: "public",
        commentsEnabled: true,
        tags: ["奇幻"],
        hasCover: false,
        coverUrl: null,
        wordCount: 3200,
        publishedChapterCount: 2,
        author: {id: 1, username: "alice", displayName: "林青"},
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-05T00:00:00.000Z",
        ...overrides,
    };
}

function makeToc(workId = "w_demo") {
    return {
        workId,
        tocVersion: 3,
        volumes: [{id: "v_1", workId, title: "卷一", sortOrder: 0, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z"}],
        chapters: [
            {
                id: "c_1",
                volumeId: "v_1",
                title: "第一章 雾起",
                kind: "chapter",
                sortOrder: 0,
                status: "published",
                wordCount: 1600,
                publishedAt: "2026-12-02T00:00:00.000Z",
                publishedRevisionId: "rev_1",
                latestRevisionId: "rev_1",
                draftVersion: 2,
            },
            {
                id: "c_2",
                volumeId: "v_1",
                title: "第二章 渡口",
                kind: "chapter",
                sortOrder: 1,
                status: "published",
                wordCount: 1600,
                publishedAt: "2026-12-03T00:00:00.000Z",
                publishedRevisionId: "rev_2",
                latestRevisionId: "rev_2",
                draftVersion: 1,
            },
        ],
    };
}

let activeSite: StartedNovelsSite | null = null;
let mountEl: HTMLElement | null = null;

afterEach(() => {
    activeSite?.unmount();
    activeSite = null;
    mountEl?.remove();
    mountEl = null;
    localStorage.clear();
    sessionStorage.clear();
});

function mountWithFetch(fetchImpl: typeof fetch, initialPath = "/"): StartedNovelsSite {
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
    history.replace(initialPath);
    activeSite = startNovelsSite({
        target: mountEl,
        window,
        fetch: fetchImpl,
        history,
        leave: () => {},
    });
    return activeSite;
}

describe("nb-site-novels-web DOM 集成测试", () => {
    it("书库展示公开作品，consent_required 保留已登录态并给出前往条款页入口（I4）", async () => {
        const fakeFetch: typeof fetch = (async (input) => {
            const url = String(input);
            if (url.includes("/api/novels/v1/meta")) {
                return jsonResponse({accountUrl: "https://account.neurobook.net", novelsUrl: "https://novels.neurobook.net", currentTermsVersion: "2026-12-07"});
            }
            if (url.includes("/api/novels/v1/me")) {
                return jsonResponse({error: {code: "consent_required", message: "consent required"}}, 403);
            }
            if (url.includes("/api/novels/v1/works")) {
                return jsonResponse({items: [makeWork()], total: 1, nextCursor: null});
            }
            return jsonResponse({error: {code: "not_found"}}, 404);
        }) as typeof fetch;

        const site = mountWithFetch(fakeFetch, "/");
        await site.router.isReady();
        await flushUi();

        expect(mountEl!.textContent).toContain("青灯录");
        expect(site.ctx.sessionState.value).toBe("consent_required");
        expect(mountEl!.querySelector("[data-novels-session-rail]")?.textContent).toContain("前往账号中心确认条款");
    });

    it("阅读器默认居中章扉、支持段评 409 revision_outdated 刷新恢复（I7）", async () => {
        let revId = "rev_1";
        let postAttempts = 0;

        const fakeFetch: typeof fetch = (async (input, init) => {
            const url = String(input);
            const method = init?.method ?? "GET";
            if (url.includes("/api/novels/v1/meta")) {
                return jsonResponse({accountUrl: "https://account.neurobook.net", novelsUrl: "https://novels.neurobook.net", currentTermsVersion: "2026-12-07"});
            }
            if (url.includes("/api/novels/v1/me")) {
                return jsonResponse({user: {id: 2, username: "bob", displayName: "读者乙", role: "user"}});
            }
            if (url.endsWith("/api/novels/v1/works/w_demo")) {
                return jsonResponse(makeWork());
            }
            if (url.includes("/api/novels/v1/works/w_demo/toc")) {
                return jsonResponse(makeToc());
            }
            if (url.endsWith("/api/novels/v1/chapters/c_1")) {
                return jsonResponse({
                    id: "c_1",
                    workId: "w_demo",
                    volumeId: "v_1",
                    title: "第一章 雾起",
                    kind: "chapter",
                    revisionId: revId,
                    versionNo: revId === "rev_1" ? 1 : 2,
                    wordCount: 1600,
                    authorNote: "作者后记测试",
                    publishedAt: "2026-12-02T00:00:00.000Z",
                    updatedAt: "2026-12-02T00:00:00.000Z",
                    prevChapterId: null,
                    nextChapterId: "c_2",
                    blocks: [
                        {blockIndex: 0, paragraphKey: "p_a", commentable: true, blockType: "paragraph", renderedHtml: '<p>雾从桥下升起来，带着<span data-color="#4a6b5d">苔藓</span>气息。</p>'},
                    ],
                });
            }
            if (url.includes("/paragraph-counts")) {
                return jsonResponse({counts: {p_a: 1}, detachedCount: 0});
            }
            if (url.includes("/paragraphs/p_a/comments") && method === "GET") {
                return jsonResponse({items: [], total: 0, nextCursor: null});
            }
            if (url.includes("/paragraphs/p_a/comments") && method === "POST") {
                postAttempts += 1;
                if (postAttempts === 1) {
                    revId = "rev_2";
                    return jsonResponse({error: {code: "revision_outdated"}}, 409);
                }
                return jsonResponse({comment: {id: "cm_1"}}, 201);
            }
            if (url.includes("/chapters/c_1/comments")) {
                return jsonResponse({items: [], total: 0, nextCursor: null});
            }
            return jsonResponse({error: {code: "not_found"}}, 404);
        }) as typeof fetch;

        const site = mountWithFetch(fakeFetch, "/novels/w_demo/chapters/c_1");
        await site.router.isReady();
        await flushUi();

        // 默认居中章扉
        expect(mountEl!.querySelector('[data-folio-style="centered"]')).not.toBeNull();
        // SanitizedBlockHtml 为合法 data-color 应用行内色值
        const colored = mountEl!.querySelector<HTMLElement>("[data-color]");
        expect(colored?.style.color).not.toBe("");

        // 打开段评抽屉，发评触发 409 revision_outdated
        const bubble = mountEl!.querySelector<HTMLButtonElement>('[data-para-bubble="p_a"]');
        expect(bubble).not.toBeNull();
        bubble!.click();
        await flushUi();

        const drawer = document.querySelector("[data-reader-paragraph-drawer]");
        expect(drawer).not.toBeNull();
        const textarea = drawer!.querySelector<HTMLTextAreaElement>("textarea[data-comment-input], [data-comment-input] textarea")
            ?? drawer!.querySelector<HTMLTextAreaElement>("textarea");
        expect(textarea).not.toBeNull();
        textarea!.value = "这段描写很棒";
        textarea!.dispatchEvent(new Event("input", {bubbles: true}));
        await flushUi();

        const submitBtn = drawer!.querySelector<HTMLButtonElement>("[data-comment-submit]");
        expect(submitBtn).not.toBeNull();
        submitBtn!.click();
        await flushUi();

        // 固定状态轨出现刷新按钮，点击刷新到 rev_2 并保留草稿
        const refreshBtn = drawer!.querySelector<HTMLButtonElement>("[data-reader-refresh-revision]");
        expect(refreshBtn).not.toBeNull();
        refreshBtn!.click();
        await flushUi();
        const textareaAfter = drawer!.querySelector<HTMLTextAreaElement>("textarea");
        expect(textareaAfter?.value).toBe("这段描写很棒");
    });

    it("创作工作台处理 409 draft_conflict 时保留本地正文并支持覆盖保存（I6）", async () => {
        const putVersions: number[] = [];

        const fakeFetch: typeof fetch = (async (input, init) => {
            const url = String(input);
            const method = init?.method ?? "GET";
            if (url.includes("/api/novels/v1/meta")) {
                return jsonResponse({accountUrl: "https://account.neurobook.net", novelsUrl: "https://novels.neurobook.net", currentTermsVersion: "2026-12-07"});
            }
            if (url.includes("/api/novels/v1/me")) {
                return jsonResponse({user: {id: 1, username: "alice", displayName: "林青", role: "user"}});
            }
            if (url.endsWith("/api/novels/v1/works/w_demo")) {
                return jsonResponse(makeWork());
            }
            if (url.includes("/api/novels/v1/works/w_demo/toc")) {
                return jsonResponse(makeToc());
            }
            if (url.includes("/hidden-comments")) {
                return jsonResponse({items: [], nextCursor: null});
            }
            if (url.endsWith("/api/novels/v1/chapters/c_1/draft") && method === "GET") {
                return jsonResponse({
                    chapterId: "c_1",
                    workId: "w_demo",
                    volumeId: "v_1",
                    status: "published",
                    title: "第一章 雾起",
                    kind: "chapter",
                    contentMd: "旧正文",
                    authorNote: "",
                    draftVersion: 2,
                    publishedRevisionId: "rev_1",
                    latestRevisionId: "rev_1",
                    updatedAt: "2026-12-02T00:00:00.000Z",
                });
            }
            if (url.endsWith("/api/novels/v1/chapters/c_1/draft") && method === "PUT") {
                const body = JSON.parse(String(init?.body ?? "{}")) as {expectedDraftVersion: number; contentMd: string};
                putVersions.push(body.expectedDraftVersion);
                if (body.expectedDraftVersion === 2) {
                    return jsonResponse({error: {code: "draft_conflict", details: {draftVersion: 5}}}, 409);
                }
                return jsonResponse({
                    chapterId: "c_1",
                    workId: "w_demo",
                    volumeId: "v_1",
                    status: "published",
                    title: "第一章 雾起",
                    kind: "chapter",
                    contentMd: body.contentMd,
                    authorNote: "",
                    draftVersion: 6,
                    publishedRevisionId: "rev_1",
                    latestRevisionId: "rev_1",
                    updatedAt: "2026-12-02T00:00:00.000Z",
                });
            }
            return jsonResponse({error: {code: "not_found"}}, 404);
        }) as typeof fetch;

        const site = mountWithFetch(fakeFetch, "/studio/works/w_demo");
        await site.router.isReady();
        await flushUi();
        await flushUi();

        const host = mountEl!.querySelector<HTMLElement>("[data-studio-draft-body]");
        const bodyInput = host?.tagName === "TEXTAREA" ? (host as HTMLTextAreaElement) : host?.querySelector("textarea") ?? null;
        expect(bodyInput).not.toBeNull();
        bodyInput!.value = "本地未保存的新稿件";
        bodyInput!.dispatchEvent(new Event("input", {bubbles: true}));
        await flushUi();

        const saveBtn = mountEl!.querySelector<HTMLButtonElement>("[data-studio-save-draft]");
        saveBtn!.click();
        await flushUi();

        // 触发 409 后本地文本不丢失，出现覆盖保存按钮
        expect(bodyInput!.value).toBe("本地未保存的新稿件");
        const overwriteBtn = mountEl!.querySelector<HTMLButtonElement>("[data-studio-overwrite-remote]");
        expect(overwriteBtn).not.toBeNull();
        overwriteBtn!.click();
        await flushUi();

        expect(putVersions).toEqual([2, 5]);
        expect(mountEl!.querySelector("[data-studio-status-rail]")?.textContent).toContain("v6");
    });
});
