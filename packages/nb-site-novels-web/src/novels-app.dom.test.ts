import type {Editor} from "@tiptap/core";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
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

type EditorRoot = HTMLElement & {editor: Editor};

/** 编辑器的可编辑根；挂在它上面的 `editor` 是 TipTap 实例，测试经它驱动输入，免得在 happy-dom 里合成键盘事件。 */
function editorRoot(): EditorRoot {
    const el = mountEl?.querySelector<EditorRoot>("[data-studio-editor-body]") ?? null;
    if (!el) throw new Error("编辑器还没有挂上");
    return el;
}

async function editorReady(): Promise<EditorRoot> {
    await vi.waitFor(() => expect(mountEl?.querySelector("[data-studio-editor-body]")).not.toBeNull());
    return editorRoot();
}

/** 作者把整篇正文换成这一段并离开稿面：失焦让编辑器立即把稿交给页面，不等 150 毫秒的停手写出。 */
function writeBody(text: string): void {
    const {editor} = editorRoot();
    editor.commands.setContent(`<p>${text}</p>`);
    editor.view.dom.dispatchEvent(new FocusEvent("blur"));
}

function bodyText(): string {
    return editorRoot().editor.state.doc.textContent;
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

/**
 * 各用例的假 fetch 多按 `includes("/api/novels/v1/me")` 匹配登录概要，会把阅读同步的拉取也吞成概要体，
 * 同步层读不到 `positions` 而抛出未处理的拒绝；这里统一让拉取回 404（503 会触发全站“服务不可用”提示），同步本身的行为由 `host/reading-sync*.dom.test.ts` 覆盖。
 */
function withoutReadingSync(fetchImpl: typeof fetch): typeof fetch {
    // 不用 async 包一层：多一次微任务会让依赖 flushUi 轮数的用例错位
    return ((input, init) => {
        if (String(input).includes("/api/novels/v1/me/reading-sync")) {
            return Promise.resolve(jsonResponse({error: "not_found", message: "not found"}, 404));
        }
        return fetchImpl(input, init);
    }) as typeof fetch;
}

function mountWithFetch(fetchImpl: typeof fetch, initialPath = "/", leave: (url: string) => void = () => {}): StartedNovelsSite {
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
        fetch: withoutReadingSync(fetchImpl),
        history,
        leave,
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
                return jsonResponse({error: "consent_required", message: "consent required"}, 403);
            }
            if (url.includes("/api/novels/v1/works")) {
                return jsonResponse({items: [makeWork()], total: 1, nextCursor: null});
            }
            return jsonResponse({error: "not_found", message: "not found"}, 404);
        }) as typeof fetch;

        const site = mountWithFetch(fakeFetch, "/");
        await site.router.isReady();
        await flushUi();

        // 列表在加载阶段淡出之后才出来，等到它出来。
        await vi.waitFor(() => expect(mountEl!.textContent).toContain("青灯录"));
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
                    return jsonResponse({error: "revision_outdated", message: "revision outdated"}, 409);
                }
                return jsonResponse({comment: {id: "cm_1"}}, 201);
            }
            if (url.includes("/chapters/c_1/comments")) {
                return jsonResponse({items: [], total: 0, nextCursor: null});
            }
            return jsonResponse({error: "not_found", message: "not found"}, 404);
        }) as typeof fetch;

        const site = mountWithFetch(fakeFetch, "/novels/w_demo/chapters/c_1");
        await site.router.isReady();
        await flushUi();

        // 默认居中章扉
        expect(mountEl!.querySelector('[data-folio-style="centered"]')).not.toBeNull();
        // 阅读器为合法 data-color 算出浅深两张纸面各自的色值
        const colored = mountEl!.querySelector<HTMLElement>("[data-color]");
        expect(colored?.style.getPropertyValue("--nb-reader-color-light")).not.toBe("");
        expect(colored?.style.getPropertyValue("--nb-reader-color-dark")).not.toBe("");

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
        const refreshBtn = drawer!.querySelector<HTMLButtonElement>("[data-comment-status-action]");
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
                    return jsonResponse({error: "draft_conflict", message: "draft conflict", details: {draftVersion: 5}}, 409);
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
            return jsonResponse({error: "not_found", message: "not found"}, 404);
        }) as typeof fetch;

        const site = mountWithFetch(fakeFetch, "/studio/works/w_demo");
        await site.router.isReady();
        await flushUi();
        await flushUi();

        await editorReady();
        writeBody("本地未保存的新稿件");

        const saveBtn = mountEl!.querySelector<HTMLButtonElement>("[data-studio-save-draft]");
        saveBtn!.click();

        // 触发 409 后进入冲突态，本地文本不丢失，出现覆盖保存按钮
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-status-rail]")?.getAttribute("data-state")).toBe("conflict"));
        expect(bodyText()).toBe("本地未保存的新稿件");
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-overwrite-remote]")).not.toBeNull());
        mountEl!.querySelector<HTMLButtonElement>("[data-studio-overwrite-remote]")!.click();

        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-status-rail]")?.getAttribute("data-state")).not.toBe("conflict"));
        expect(putVersions).toEqual([2, 5]);
        // 状态轨内行用 out-in 过渡切换，版本号在过渡之后才出现
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-status-rail]")?.textContent).toContain("v6"));
    });

    it("匿名 /me 返回 NovelsErrorBody unauthenticated 时切为 anonymous，不误判 unavailable", async () => {
        const fakeFetch: typeof fetch = (async (input) => {
            const url = String(input);
            if (url.includes("/api/novels/v1/meta")) {
                return jsonResponse({accountUrl: "https://account.neurobook.net", novelsUrl: "https://novels.neurobook.net", currentTermsVersion: "2026-12-07"});
            }
            if (url.includes("/api/novels/v1/me")) {
                return jsonResponse({error: "unauthenticated", message: "请先登录"}, 401);
            }
            if (url.includes("/api/novels/v1/works")) {
                return jsonResponse({items: [makeWork()], total: 1, nextCursor: null});
            }
            return jsonResponse({error: "not_found", message: "not found"}, 404);
        }) as typeof fetch;

        const site = mountWithFetch(fakeFetch, "/");
        await site.router.isReady();
        await flushUi();

        expect(site.ctx.sessionState.value).toBe("anonymous");
        expect(mountEl!.querySelector("[data-novels-login]")).not.toBeNull();
    });

    it("保存进行中继续编辑会自动补发后续保存且重复点击当前章不覆盖未保存编辑", async () => {
        let releaseFirstPut: () => void = () => {};
        const firstPutGate = new Promise<void>((resolve) => {
            releaseFirstPut = resolve;
        });
        const savedPayloads: Array<{expectedDraftVersion: number; contentMd: string}> = [];
        let draftGetCount = 0;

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
                draftGetCount += 1;
                return jsonResponse({
                    chapterId: "c_1",
                    workId: "w_demo",
                    volumeId: "v_1",
                    status: "published",
                    title: "第一章 雾起",
                    kind: "chapter",
                    contentMd: "初始稿件",
                    authorNote: "",
                    draftVersion: 2,
                    publishedRevisionId: "rev_1",
                    latestRevisionId: "rev_1",
                    updatedAt: "2026-12-02T00:00:00.000Z",
                });
            }
            if (url.endsWith("/api/novels/v1/chapters/c_1/draft") && method === "PUT") {
                const body = JSON.parse(String(init?.body ?? "{}")) as {expectedDraftVersion: number; contentMd: string};
                savedPayloads.push({expectedDraftVersion: body.expectedDraftVersion, contentMd: body.contentMd});
                if (savedPayloads.length === 1) {
                    await firstPutGate;
                }
                const nextVer = body.expectedDraftVersion + 1;
                return jsonResponse({
                    chapterId: "c_1",
                    workId: "w_demo",
                    volumeId: "v_1",
                    status: "published",
                    title: "第一章 雾起",
                    kind: "chapter",
                    contentMd: body.contentMd,
                    authorNote: "",
                    draftVersion: nextVer,
                    publishedRevisionId: "rev_1",
                    latestRevisionId: "rev_1",
                    updatedAt: "2026-12-02T00:00:00.000Z",
                });
            }
            return jsonResponse({error: "not_found", message: "not found"}, 404);
        }) as typeof fetch;

        const site = mountWithFetch(fakeFetch, "/studio/works/w_demo");
        await site.router.isReady();
        await flushUi();
        await flushUi();

        await editorReady();

        // 第一次编辑并点击保存（请求挂起）
        writeBody("第一版正文");
        mountEl!.querySelector<HTMLButtonElement>("[data-studio-save-draft]")!.click();
        await vi.waitFor(() => expect(savedPayloads).toHaveLength(1));

        // 保存进行中继续键入第二版正文
        writeBody("第二版正文（保存中追加）");
        await flushUi();

        // 放行第一次保存：队列自动以 v3 补发第二次保存，保存“第二版正文（保存中追加）”
        releaseFirstPut();
        await vi.waitFor(() => expect(savedPayloads).toHaveLength(2));

        expect(savedPayloads).toEqual([
            {expectedDraftVersion: 2, contentMd: "第一版正文"},
            {expectedDraftVersion: 3, contentMd: "第二版正文（保存中追加）"},
        ]);

        // 再次编辑后点击当前章节按钮：不得重新 GET 覆盖本地未保存文本
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-status-rail]")?.getAttribute("data-state")).toBe("saved"));
        writeBody("未保存的本地改动");
        const sameChapterBtn = mountEl!.querySelector<HTMLButtonElement>(".tree-chapter--active");
        sameChapterBtn?.click();
        await flushUi();
        expect(draftGetCount).toBe(1);
        expect(bodyText()).toBe("未保存的本地改动");
    });

    it("阻断 #1：编辑后立即切章先保存旧章再载入新章，且新章加载期间禁止串章保存", async () => {
        const callOrder: string[] = [];
        let resolveChapter2Get!: (res: Response) => void;

        const fakeFetch: typeof fetch = (async (input, init) => {
            const url = String(input);
            const method = init?.method ?? "GET";
            if (url.includes("/api/novels/v1/meta")) {
                return jsonResponse({accountUrl: "https://account.neurobook.net", novelsUrl: "https://novels.neurobook.net", currentTermsVersion: "2026-12-07"});
            }
            if (url.includes("/api/novels/v1/me")) {
                return jsonResponse({user: {id: 1, username: "alice", displayName: "林青", role: "user"}});
            }
            if (url.endsWith("/api/novels/v1/works/w_demo")) return jsonResponse(makeWork());
            if (url.includes("/api/novels/v1/works/w_demo/toc")) return jsonResponse(makeToc());
            if (url.endsWith("/api/novels/v1/chapters/c_1/draft") && method === "GET") {
                callOrder.push("GET:c_1");
                return jsonResponse({
                    chapterId: "c_1",
                    workId: "w_demo",
                    volumeId: "v_1",
                    status: "published",
                    title: "第一章 雾起",
                    kind: "chapter",
                    contentMd: "旧正文一",
                    authorNote: "",
                    draftVersion: 2,
                    publishedRevisionId: "rev_1",
                    latestRevisionId: "rev_1",
                    updatedAt: "2026-12-02T00:00:00.000Z",
                });
            }
            if (url.endsWith("/api/novels/v1/chapters/c_1/draft") && method === "PUT") {
                const body = JSON.parse(String(init?.body ?? "{}")) as {contentMd: string};
                callOrder.push(`PUT:c_1:${body.contentMd}`);
                return jsonResponse({
                    chapterId: "c_1",
                    workId: "w_demo",
                    volumeId: "v_1",
                    status: "published",
                    title: "第一章 雾起",
                    kind: "chapter",
                    contentMd: body.contentMd,
                    authorNote: "",
                    draftVersion: 3,
                    publishedRevisionId: "rev_1",
                    latestRevisionId: "rev_1",
                    updatedAt: "2026-12-02T00:01:00.000Z",
                });
            }
            if (url.endsWith("/api/novels/v1/chapters/c_2/draft") && method === "GET") {
                callOrder.push("GET:c_2");
                return new Promise<Response>((resolve) => {
                    resolveChapter2Get = resolve;
                });
            }
            if (url.endsWith("/api/novels/v1/chapters/c_2/draft") && method === "PUT") {
                callOrder.push("PUT:c_2:FORBIDDEN");
                return jsonResponse({error: "bad_request"}, 400);
            }
            return jsonResponse({error: "not_found"}, 404);
        }) as typeof fetch;

        const site = mountWithFetch(fakeFetch, "/studio/works/w_demo");
        await site.router.isReady();
        await flushUi();
        await flushUi();

        const oldEditor = await editorReady();
        // 不失焦：交稿由切章前的 flush 完成，覆盖“还没来得及自己写出”的那一小段。
        oldEditor.editor.commands.setContent("<p>新写的一章内容</p>");

        // 立即点击第二章：必须先 PUT c_1 再 GET c_2
        const ch2Btn = mountEl!.querySelector<HTMLButtonElement>('[data-studio-chapter="c_2"]');
        expect(ch2Btn).not.toBeNull();
        ch2Btn!.click();
        await vi.waitFor(() => expect(callOrder).toEqual(["GET:c_1", "PUT:c_1:新写的一章内容", "GET:c_2"]));
        // c_2 草稿尚未返回时，保存按钮应禁用且编辑器只读，防止把 c_1 文本写进 c_2
        const saveBtn = mountEl!.querySelector<HTMLButtonElement>("[data-studio-save-draft]");
        expect(saveBtn?.disabled).toBe(true);
        expect(editorRoot().getAttribute("contenteditable")).toBe("false");

        resolveChapter2Get(
            jsonResponse({
                chapterId: "c_2",
                workId: "w_demo",
                volumeId: "v_1",
                status: "published",
                title: "第二章 渡口",
                kind: "chapter",
                contentMd: "第二章正文",
                authorNote: "",
                draftVersion: 1,
                publishedRevisionId: "rev_2",
                latestRevisionId: "rev_2",
                updatedAt: "2026-12-03T00:00:00.000Z",
            }),
        );
        await vi.waitFor(() => expect(bodyText()).toBe("第二章正文"));
        expect(callOrder).not.toContain("PUT:c_2:FORBIDDEN");
    });

    it("阻断 #3 与重要 #16：AlertDialog 确认回滚正常发出 POST，且作品设置支持取消隐藏评论", async () => {
        const rolledBackUrls: string[] = [];
        const unhiddenComments: string[] = [];

        const fakeFetch: typeof fetch = (async (input, init) => {
            const url = String(input);
            const method = init?.method ?? "GET";
            if (url.includes("/api/novels/v1/meta")) {
                return jsonResponse({accountUrl: "https://account.neurobook.net", novelsUrl: "https://novels.neurobook.net", currentTermsVersion: "2026-12-07"});
            }
            if (url.includes("/api/novels/v1/me")) {
                return jsonResponse({user: {id: 1, username: "alice", displayName: "林青", role: "user"}});
            }
            if (url.endsWith("/api/novels/v1/works/w_demo")) return jsonResponse(makeWork());
            if (url.includes("/api/novels/v1/works/w_demo/toc")) return jsonResponse(makeToc());
            if (url.includes("/api/novels/v1/chapters/c_1/draft")) {
                return jsonResponse({
                    chapterId: "c_1",
                    workId: "w_demo",
                    volumeId: "v_1",
                    status: "published",
                    title: "第一章 雾起",
                    kind: "chapter",
                    contentMd: "正文",
                    authorNote: "",
                    draftVersion: 2,
                    publishedRevisionId: "rev_1",
                    latestRevisionId: "rev_1",
                    updatedAt: "2026-12-02T00:00:00.000Z",
                });
            }
            if (url.endsWith("/api/novels/v1/chapters/c_1/revisions") && method === "GET") {
                return jsonResponse({
                    items: [
                        {
                            id: "rev_1",
                            chapterId: "c_1",
                            versionNo: 2,
                            wordCount: 1600,
                            changeNote: "最新修订",
                            sourceKind: "publish",
                            createdAt: "2026-12-02T00:00:00.000Z",
                        },
                        {
                            id: "rev_0",
                            chapterId: "c_1",
                            versionNo: 1,
                            wordCount: 1500,
                            changeNote: "初版",
                            sourceKind: "publish",
                            createdAt: "2026-12-01T00:00:00.000Z",
                        },
                    ],
                });
            }
            if (url.includes("/revisions/rev_0") && url.includes("/rollback") && method === "POST") {
                rolledBackUrls.push(url);
                return jsonResponse({revisionId: "rev_2", versionNo: 3, draftVersion: 3});
            }
            if (url.includes("/revisions/rev_") && method === "GET") {
                const revId = url.endsWith("rev_0") ? "rev_0" : "rev_1";
                return jsonResponse({
                    id: revId,
                    chapterId: "c_1",
                    versionNo: revId === "rev_0" ? 1 : 2,
                    wordCount: 1500,
                    changeNote: "",
                    sourceKind: "publish",
                    contentMd: revId === "rev_0" ? "初版正文内容" : "新版正文内容",
                    authorNote: "",
                    createdAt: "2026-12-01T00:00:00.000Z",
                });
            }
            if (url.includes("/api/novels/v1/studio/works/w_demo/hidden-comments")) {
                return jsonResponse({
                    items: unhiddenComments.length > 0
                        ? []
                        : [
                              {
                                  id: "cm_hidden_1",
                                  workId: "w_demo",
                                  targetType: "work",
                                  chapterId: null,
                                  chapterTitle: null,
                                  parentId: null,
                                  body: "被隐藏的读者评论",
                                  author: {id: 2, username: "bob", displayName: "读者乙"},
                                  hiddenAt: "2026-12-04T00:00:00.000Z",
                                  createdAt: "2026-12-04T00:00:00.000Z",
                              },
                          ],
                    total: unhiddenComments.length > 0 ? 0 : 1,
                    nextCursor: null,
                });
            }
            if (url.endsWith("/api/novels/v1/comments/cm_hidden_1/hide") && method === "DELETE") {
                unhiddenComments.push("cm_hidden_1");
                return jsonResponse({ok: true});
            }
            return jsonResponse({error: "not_found"}, 404);
        }) as typeof fetch;

        const site = mountWithFetch(fakeFetch, "/studio/works/w_demo");
        await site.router.isReady();
        await flushUi();
        await flushUi();

        // 打开历史弹窗 -> 选中历史版本 rev_0 -> 点击回滚 -> 在 AlertDialog 点确认 -> 断言发出 POST rollback
        mountEl!.querySelector<HTMLButtonElement>("[data-studio-history]")!.click();
        await flushUi();
        await flushUi();
        const revBtns = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-history-dialog] button")).filter(
            (b) => b.textContent?.includes("v1"),
        );
        expect(revBtns.length).toBeGreaterThanOrEqual(1);
        revBtns[0]!.click();
        await flushUi();
        await flushUi();

        const rollbackBtn = document.querySelector<HTMLButtonElement>("[data-history-rollback]");
        expect(rollbackBtn).not.toBeNull();
        expect(rollbackBtn!.disabled).toBe(false);
        rollbackBtn!.click();
        await flushUi();

        const confirmBtn = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
            (b) => b.textContent?.trim() === "确认回滚",
        );
        expect(confirmBtn).not.toBeNull();
        confirmBtn!.click();
        await flushUi();
        await flushUi();
        expect(rolledBackUrls.length).toBe(1);

        // 切换到作品设置 tab，加载已隐藏评论并点击恢复显示
        const tabs = Array.from(mountEl!.querySelectorAll<HTMLButtonElement>("[data-studio-tabs] [role='tab']"));
        expect(tabs.length).toBe(3);
        tabs[2]!.click();
        await flushUi();
        await flushUi();
        const unhideBtn = mountEl!.querySelector<HTMLButtonElement>('[data-hidden-comment="cm_hidden_1"] button');
        expect(unhideBtn).not.toBeNull();
        unhideBtn!.click();
        await flushUi();
        await flushUi();
        expect(unhiddenComments).toEqual(["cm_hidden_1"]);
    });

    /** 作品工作台用的最小接口：作品、目录、第一章草稿与版本列表；回滚的回答由用例给。 */
    function studioFetch(rollback: () => Response): typeof fetch {
        return (async (input, init) => {
            const url = String(input);
            const method = init?.method ?? "GET";
            if (url.includes("/api/novels/v1/meta")) {
                return jsonResponse({accountUrl: "https://account.neurobook.net", novelsUrl: "https://novels.neurobook.net", currentTermsVersion: "2026-12-07"});
            }
            if (url.includes("/api/novels/v1/me")) {
                return jsonResponse({user: {id: 1, username: "alice", displayName: "林青", role: "user"}});
            }
            if (url.endsWith("/api/novels/v1/works/w_demo")) return jsonResponse(makeWork());
            if (url.includes("/api/novels/v1/works/w_demo/toc")) return jsonResponse(makeToc());
            if (url.includes("/api/novels/v1/chapters/c_1/draft")) {
                return jsonResponse({
                    chapterId: "c_1",
                    workId: "w_demo",
                    volumeId: "v_1",
                    status: "published",
                    title: "第一章 雾起",
                    kind: "chapter",
                    contentMd: "正文",
                    authorNote: "",
                    draftVersion: 2,
                    publishedRevisionId: "rev_1",
                    latestRevisionId: "rev_1",
                    updatedAt: "2026-12-02T00:00:00.000Z",
                });
            }
            if (url.endsWith("/api/novels/v1/chapters/c_1/revisions") && method === "GET") {
                const base = {chapterId: "c_1", wordCount: 1500, sourceKind: "publish", createdAt: "2026-12-01T00:00:00.000Z"};
                return jsonResponse({items: [{...base, id: "rev_1", versionNo: 2, changeNote: "最新修订"}, {...base, id: "rev_0", versionNo: 1, changeNote: "初版"}]});
            }
            if (url.includes("/revisions/rev_0") && url.includes("/rollback") && method === "POST") return rollback();
            if (url.includes("/revisions/rev_") && method === "GET") {
                return jsonResponse({
                    id: url.endsWith("rev_0") ? "rev_0" : "rev_1",
                    chapterId: "c_1",
                    versionNo: url.endsWith("rev_0") ? 1 : 2,
                    wordCount: 1500,
                    changeNote: "",
                    sourceKind: "publish",
                    contentMd: "正文内容",
                    authorNote: "",
                    createdAt: "2026-12-01T00:00:00.000Z",
                });
            }
            return jsonResponse({error: "not_found"}, 404);
        }) as typeof fetch;
    }

    it("回滚失败：原因写在确认框里、框留着，版本历史没关；换成成功的回答再点一次就关两层", async () => {
        let failing = true;
        const site = mountWithFetch(studioFetch(() => (failing ? jsonResponse({error: "internal_error"}, 500) : jsonResponse({revisionId: "rev_2", versionNo: 3, draftVersion: 3}))), "/studio/works/w_demo");
        await site.router.isReady();
        await flushUi();
        await flushUi();

        mountEl!.querySelector<HTMLButtonElement>("[data-studio-history]")!.click();
        await vi.waitFor(() => expect(document.querySelector("[data-history-dialog]")).not.toBeNull());
        await vi.waitFor(() => expect(Array.from(document.querySelectorAll<HTMLButtonElement>("[data-history-dialog] button")).some((b) => b.textContent?.includes("v1"))).toBe(true));
        Array.from(document.querySelectorAll<HTMLButtonElement>("[data-history-dialog] button")).find((b) => b.textContent?.includes("v1"))!.click();
        await vi.waitFor(() => expect(document.querySelector<HTMLButtonElement>("[data-history-rollback]")?.disabled).toBe(false));
        document.querySelector<HTMLButtonElement>("[data-history-rollback]")!.click();

        await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"] [data-alert-confirm]')).not.toBeNull());
        document.querySelector<HTMLButtonElement>('[role="alertdialog"] [data-alert-confirm]')!.click();
        await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"] [data-alert-failure]')?.textContent?.trim()).toBeTruthy());
        expect(document.querySelector("[data-history-dialog]")).not.toBeNull();

        failing = false;
        document.querySelector<HTMLButtonElement>('[role="alertdialog"] [data-alert-confirm]')!.click();
        await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).toBeNull());
        await vi.waitFor(() => expect(document.querySelector("[data-history-dialog]")).toBeNull());
    });

    it("新建分卷：填了名称之后取消先问“放弃没保存的修改？”，继续编辑留着输入，放弃才关；没填时取消直接关", async () => {
        const site = mountWithFetch(studioFetch(() => jsonResponse({}, 500)), "/studio/works/w_demo");
        await site.router.isReady();
        await flushUi();
        await flushUi();

        const open = async (): Promise<void> => {
            // “新建分卷”在目录页签里。
            await vi.waitFor(() => expect(mountEl!.querySelectorAll("[data-studio-tabs] [role='tab']")).toHaveLength(3));
            if (mountEl!.querySelector("[data-studio-new-volume]") === null) mountEl!.querySelectorAll<HTMLButtonElement>("[data-studio-tabs] [role='tab']")[1]!.click();
            await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-new-volume]")).not.toBeNull());
            mountEl!.querySelector<HTMLButtonElement>("[data-studio-new-volume]")!.click();
        };
        const cancelButton = (): HTMLButtonElement | undefined => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find((b) => b.textContent?.trim() === "取消");
        const cancel = async (): Promise<void> => {
            await vi.waitFor(() => expect(cancelButton()).toBeDefined());
            cancelButton()!.click();
        };
        const titleInput = (): HTMLInputElement => document.querySelector<HTMLInputElement>("[data-new-volume-title]")!;

        await open();
        await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull());
        await cancel();
        await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());

        await open();
        await vi.waitFor(() => expect(titleInput()).not.toBeNull());
        titleInput().value = "第二卷 雾港";
        titleInput().dispatchEvent(new Event("input", {bubbles: true}));
        // 输入要先落到页面的状态、再传到对话框的 dirty，用例等“放弃”的确认出现来证明。
        await vi.waitFor(async () => {
            await cancel();
            expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
        });
        Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((b) => b.textContent?.trim() === "继续编辑")!.click();
        await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).toBeNull());
        expect(titleInput().value).toBe("第二卷 雾港");

        await cancel();
        await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).not.toBeNull());
        Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((b) => b.textContent?.trim() === "放弃")!.click();
        await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    });

    it("打开一章就记下读到了这一章，换章后存档跟到新章", async () => {
        const chapterBody = (id: string, next: string | null) => ({
            id,
            workId: "w_demo",
            volumeId: "v_1",
            title: id === "c_1" ? "第一章 雾起" : "第二章 渡口",
            kind: "chapter",
            revisionId: `rev_${id}`,
            versionNo: 1,
            wordCount: 1600,
            authorNote: "",
            publishedAt: "2026-12-02T00:00:00.000Z",
            updatedAt: "2026-12-02T00:00:00.000Z",
            prevChapterId: id === "c_2" ? "c_1" : null,
            nextChapterId: next,
            blocks: [{blockIndex: 0, paragraphKey: `p_${id}`, commentable: true, blockType: "paragraph", renderedHtml: "<p>雾从桥下升起来。</p>"}],
        });
        const fakeFetch: typeof fetch = (async (input) => {
            const url = String(input);
            if (url.includes("/api/novels/v1/meta")) return jsonResponse({accountUrl: "https://account.neurobook.net", novelsUrl: "https://novels.neurobook.net", currentTermsVersion: "2026-12-07"});
            if (url.includes("/api/novels/v1/me")) return jsonResponse({user: null}, 401);
            if (url.endsWith("/api/novels/v1/works/w_demo")) return jsonResponse(makeWork());
            if (url.includes("/api/novels/v1/works/w_demo/toc")) return jsonResponse(makeToc());
            if (url.endsWith("/api/novels/v1/chapters/c_1")) return jsonResponse(chapterBody("c_1", "c_2"));
            if (url.endsWith("/api/novels/v1/chapters/c_2")) return jsonResponse(chapterBody("c_2", null));
            if (url.includes("/paragraph-counts")) return jsonResponse({counts: {}, detachedCount: 0});
            if (url.includes("/comments")) return jsonResponse({items: [], total: 0, nextCursor: null});
            return jsonResponse({error: "not_found", message: "not found"}, 404);
        }) as typeof fetch;
        const saved = (): {chapterId?: string; paragraphKey?: string | null} => JSON.parse(localStorage.getItem("nb-site-novels.reading-pos:w_demo") ?? "{}") as {chapterId?: string};

        // 第一次进 c_1：没有存档，只开章不滚动也要记下读到了这一章。
        const site = mountWithFetch(fakeFetch, "/novels/w_demo/chapters/c_1");
        await site.router.isReady();
        await flushUi();
        await flushUi();
        expect(saved().chapterId).toBe("c_1");

        // 换到 c_2：存档跟到 c_2。
        await site.router.push("/novels/w_demo/chapters/c_2");
        await flushUi();
        await flushUi();
        expect(saved().chapterId).toBe("c_2");
    });

    it("阻断 #4/#5 与重要 #6/#10：抽屉位于滚动容器外、分页模式含真实测量层与章末评论入口、409 删段迁草稿", async () => {
        let revId = "rev_1";
        let blocks = [
            {blockIndex: 0, paragraphKey: "p_a", commentable: true, blockType: "paragraph", renderedHtml: "<p>雾从桥下升起来，带着苔藓气息。</p>"},
        ];

        const fakeFetch: typeof fetch = (async (input, init) => {
            const url = String(input);
            const method = init?.method ?? "GET";
            if (url.includes("/api/novels/v1/meta")) {
                return jsonResponse({accountUrl: "https://account.neurobook.net", novelsUrl: "https://novels.neurobook.net", currentTermsVersion: "2026-12-07"});
            }
            if (url.includes("/api/novels/v1/me")) {
                return jsonResponse({user: {id: 2, username: "bob", displayName: "读者乙", role: "user"}});
            }
            if (url.endsWith("/api/novels/v1/works/w_demo")) return jsonResponse(makeWork());
            if (url.includes("/api/novels/v1/works/w_demo/toc")) return jsonResponse(makeToc());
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
                    authorNote: "",
                    publishedAt: "2026-12-02T00:00:00.000Z",
                    updatedAt: "2026-12-02T00:00:00.000Z",
                    prevChapterId: null,
                    nextChapterId: "c_2",
                    blocks,
                });
            }
            if (url.includes("/paragraph-counts")) return jsonResponse({counts: {p_a: 2}, detachedCount: 0});
            if (url.includes("/paragraphs/p_a/comments") && method === "GET") {
                return jsonResponse({items: [], total: 0, nextCursor: null});
            }
            if (url.includes("/paragraphs/p_a/comments") && method === "POST") {
                // 模拟改稿后原段 p_a 已被删除，返回 409 revision_outdated
                revId = "rev_2";
                blocks = [
                    {blockIndex: 0, paragraphKey: "p_new", commentable: true, blockType: "paragraph", renderedHtml: "<p>全新改写的段落。</p>"},
                ];
                return jsonResponse({error: "revision_outdated", message: "revision outdated"}, 409);
            }
            if (url.includes("/chapters/c_1/comments")) {
                return jsonResponse({items: [], total: 0, nextCursor: null});
            }
            return jsonResponse({error: "not_found"}, 404);
        }) as typeof fetch;

        const site = mountWithFetch(fakeFetch, "/novels/w_demo/chapters/c_1");
        await site.router.isReady();
        await flushUi();
        await flushUi();

        // 打开段评面板后，面板不在正文滚动容器里：否则它会随正文滚出视口
        const bubble = mountEl!.querySelector<HTMLButtonElement>('[data-para-bubble="p_a"]');
        expect(bubble).not.toBeNull();
        bubble!.click();
        await flushUi();

        const scrollBody = mountEl!.querySelector("[data-reader-scroll-body]");
        const drawer = mountEl!.querySelector("[data-reader-paragraph-drawer]");
        expect(scrollBody).not.toBeNull();
        expect(drawer).not.toBeNull();
        expect(scrollBody!.contains(drawer)).toBe(false);

        // Important #10：发评 409 后刷新，原段 p_a 已删除 -> 草稿自动迁入章末评论抽屉
        const textarea = drawer!.querySelector<HTMLTextAreaElement>("textarea");
        expect(textarea).not.toBeNull();
        textarea!.value = "这段非常精彩";
        textarea!.dispatchEvent(new Event("input", {bubbles: true}));
        await flushUi();
        drawer!.querySelector<HTMLButtonElement>("[data-comment-submit]")!.click();
        await flushUi();
        await flushUi();

        const refreshBtn = drawer!.querySelector<HTMLButtonElement>("[data-comment-status-action]");
        expect(refreshBtn).not.toBeNull();
        refreshBtn!.click();
        await flushUi();
        await flushUi();

        const migratedTextarea = mountEl!.querySelector<HTMLTextAreaElement>("[data-reader-paragraph-drawer] textarea");
        expect(migratedTextarea?.value).toBe("这段非常精彩");
        expect(mountEl!.querySelector("[data-reader-paragraph-drawer]")?.textContent).toContain("原段落已改写");

        // 切到分页模式后存在离屏测量层与章末评论按钮；这里写的是旧版只有四个字段的偏好存档，顺带核对新版读得懂它
        localStorage.setItem("nb-site-novels.reader-prefs", JSON.stringify({mode: "paged-single", fontSize: 17, folio: "centered", showBubbles: true}));
        site.unmount();
        mountEl!.remove();
        const pagedSite = mountWithFetch(fakeFetch, "/novels/w_demo/chapters/c_1");
        await pagedSite.router.isReady();
        await flushUi();
        await flushUi();
        expect(mountEl!.querySelector("[data-reader-measure-layer]")).not.toBeNull();
        const pagedEndCommentsBtn = mountEl!.querySelector<HTMLButtonElement>("[data-paged-chapter-comments]");
        expect(pagedEndCommentsBtn).not.toBeNull();
    });
});

/**
 * 阅读页装配的几条关键路径：草稿按章保留、换章失败后外壳重建、离开页面存最后位置、外观只有一个来源、链接协议。
 * 作品有三章；章内容由 `chapterBody` 造，`failing` 里的章 id 返回 500。
 */
describe("阅读页装配", () => {
    const TITLES: Record<string, string> = {c_1: "第一章 雾起", c_2: "第二章 渡口", c_3: "第三章 钟声"};
    const NEIGHBOURS: Record<string, {prev: string | null; next: string | null}> = {c_1: {prev: null, next: "c_2"}, c_2: {prev: "c_1", next: "c_3"}, c_3: {prev: "c_2", next: null}};

    function chapterBody(id: string, blockCount: number, firstBlockHtml = "<p>雾从桥下升起来。</p>") {
        return {
            id,
            workId: "w_demo",
            volumeId: "v_1",
            title: TITLES[id],
            kind: "chapter",
            revisionId: `rev_${id}`,
            versionNo: 1,
            wordCount: 1600,
            authorNote: "",
            publishedAt: "2026-12-02T00:00:00.000Z",
            updatedAt: "2026-12-02T00:00:00.000Z",
            prevChapterId: NEIGHBOURS[id]!.prev,
            nextChapterId: NEIGHBOURS[id]!.next,
            blocks: Array.from({length: blockCount}, (_, index) => ({
                blockIndex: index,
                paragraphKey: `p_${id}_${index}`,
                commentable: true,
                blockType: "paragraph",
                renderedHtml: index === 0 ? firstBlockHtml : `<p>第 ${index} 段正文</p>`,
            })),
        };
    }

    function readerFetch(options: {blockCount?: number; failing?: readonly string[]; firstBlockHtml?: string} = {}): typeof fetch {
        return (async (input) => {
            const url = String(input);
            if (url.includes("/api/novels/v1/meta")) return jsonResponse({accountUrl: "https://account.neurobook.net", novelsUrl: "https://novels.neurobook.net", currentTermsVersion: "2026-12-07"});
            if (url.includes("/api/novels/v1/me")) return jsonResponse({user: {id: 2, username: "bob", displayName: "读者乙", role: "user"}});
            if (url.endsWith("/api/novels/v1/works/w_demo")) return jsonResponse(makeWork());
            if (url.includes("/api/novels/v1/works/w_demo/toc")) {
                const toc = makeToc();
                return jsonResponse({...toc, chapters: [...toc.chapters, {...toc.chapters[1]!, id: "c_3", title: "第三章 钟声", sortOrder: 2}]});
            }
            const chapterMatch = /\/api\/novels\/v1\/chapters\/(c_\d)$/u.exec(url);
            if (chapterMatch !== null) {
                const id = chapterMatch[1]!;
                if (options.failing?.includes(id)) return jsonResponse({error: "internal", message: "boom"}, 500);
                return jsonResponse(chapterBody(id, options.blockCount ?? 3, options.firstBlockHtml));
            }
            if (url.includes("/paragraph-counts")) return jsonResponse({counts: {}, detachedCount: 0});
            if (url.includes("/comments")) return jsonResponse({items: [], total: 0, nextCursor: null});
            return jsonResponse({error: "not_found", message: "not found"}, 404);
        }) as typeof fetch;
    }

    /** 等当前阅读页的章加载完：根上的章 id 到位。 */
    async function untilChapter(id: string): Promise<void> {
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-reader-root]")?.getAttribute("data-chapter-id")).toBe(id));
        await flushUi();
    }

    /** 分页要量块高：happy-dom 没有布局，测量层的块与章扉给固定高度，容器给桌面宽度。 */
    function mockPagedLayout(): void {
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) { // test-lint-allow spy: happy-dom 没有布局，用固定尺寸替代真实布局，不是断言内部调用
            const height = this.hasAttribute("data-measure-idx") ? 140 : this.classList.contains("nbr-measure__folio") ? 80 : 0;
            return {x: 0, y: 0, left: 0, top: 0, right: 0, bottom: height, width: 0, height, toJSON: () => ({})} as DOMRect;
        });
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => 1440); // test-lint-allow spy: 同上，容器宽度
        vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => 760); // test-lint-allow spy: 同上，容器高度
    }

    const stageAttr = (name: string) => mountEl!.querySelector("[data-reader-stage]")?.getAttribute(name);
    const visibleBlocks = () => [...mountEl!.querySelectorAll("[data-reader-leaf] [data-block-index]")].map((row) => Number(row.getAttribute("data-block-index")));
    const savedPosition = () => JSON.parse(localStorage.getItem("nb-site-novels.reading-pos:w_demo") ?? "{}") as {chapterId?: string; blockIndex?: number; pageIndex?: number};

    beforeEach(() => {
        localStorage.clear();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("段评草稿按章保留：在第 1 章写了没发，翻到第 2 章再翻回来，那一段的草稿还在", async () => {
        const site = mountWithFetch(readerFetch(), "/novels/w_demo/chapters/c_1");
        await site.router.isReady();
        await untilChapter("c_1");

        const draftOf = (): HTMLTextAreaElement => mountEl!.querySelector<HTMLTextAreaElement>("[data-reader-paragraph-drawer] textarea")!;
        mountEl!.querySelector<HTMLButtonElement>('[data-para-bubble="p_c_1_0"]')!.click();
        await vi.waitFor(() => expect(draftOf()).not.toBeNull());
        draftOf().value = "还没写完的草稿";
        draftOf().dispatchEvent(new Event("input", {bubbles: true}));
        await flushUi();

        await site.router.push("/novels/w_demo/chapters/c_2");
        await untilChapter("c_2");
        await site.router.push("/novels/w_demo/chapters/c_1");
        await untilChapter("c_1");

        mountEl!.querySelector<HTMLButtonElement>('[data-para-bubble="p_c_1_0"]')!.click();
        await vi.waitFor(() => expect(draftOf()?.value).toBe("还没写完的草稿"));
    });

    it("换章加载失败后外壳重建：旧章的起始位置不会用到别的章上", async () => {
        mockPagedLayout();
        localStorage.setItem("nb-site-novels.reader-prefs", JSON.stringify({mode: "paged-single"}));
        // 存档在第 1 章靠后的位置：套到别的章上就会落在后面的页。
        localStorage.setItem("nb-site-novels.reading-pos:w_demo", JSON.stringify({chapterId: "c_1", paragraphKey: "p_c_1_20", blockIndex: 20, updatedAt: 1}));
        const site = mountWithFetch(readerFetch({blockCount: 24, failing: ["c_2"]}), "/novels/w_demo/chapters/c_1");
        await site.router.isReady();
        await untilChapter("c_1");
        await vi.waitFor(() => expect(stageAttr("data-measure-state")).toBe("ready"));
        await vi.waitFor(() => expect(visibleBlocks()).toContain(20));

        // 换到第 2 章失败：页面画“章节不存在”，外壳卸载；再去第 3 章，外壳重建。
        await site.router.push("/novels/w_demo/chapters/c_2");
        await vi.waitFor(() => expect(mountEl!.querySelector('[data-reader-state="missing"]')).not.toBeNull());
        await site.router.push("/novels/w_demo/chapters/c_3");
        await untilChapter("c_3");
        await vi.waitFor(() => expect(stageAttr("data-measure-state")).toBe("ready"));
        await vi.waitFor(() => expect(visibleBlocks()).toContain(0));
        expect(stageAttr("data-current-page")).toBe("1");
    });

    it("离开阅读页时存档是最后一次位置，不是节流窗口里已经落盘的那一份", async () => {
        mockPagedLayout();
        localStorage.setItem("nb-site-novels.reader-prefs", JSON.stringify({mode: "paged-single"}));
        const site = mountWithFetch(readerFetch({blockCount: 24}), "/novels/w_demo/chapters/c_1");
        await site.router.isReady();
        await untilChapter("c_1");
        await vi.waitFor(() => expect(stageAttr("data-measure-state")).toBe("ready"));
        expect(savedPosition()).toMatchObject({chapterId: "c_1", blockIndex: 0});

        // 翻一页：位置变化落在节流窗口里，还没落盘；紧接着离开。
        mountEl!.querySelector<HTMLElement>('[data-reader-pager="next"]')!.click();
        await vi.waitFor(() => expect(stageAttr("data-current-page")).toBe("2"));
        const firstBlockOfPage2 = visibleBlocks()[0]!;
        expect(firstBlockOfPage2).toBeGreaterThan(0);
        expect(savedPosition().blockIndex).toBe(0);

        await site.router.push("/novels/w_demo");
        await flushUi();
        expect(savedPosition()).toMatchObject({chapterId: "c_1", blockIndex: firstBlockOfPage2, pageIndex: 1});
    });

    it("外观只有站点外观一个来源：阅读偏好里存过深色，进阅读页也不改站点外观", async () => {
        localStorage.setItem("nb-site-novels.reader-prefs", JSON.stringify({theme: "dark"}));
        const site = mountWithFetch(readerFetch(), "/novels/w_demo/chapters/c_1");
        await site.router.isReady();
        await untilChapter("c_1");

        expect(document.documentElement.dataset.nbAppearance ?? "light").toBe("light");
        expect(mountEl!.querySelector("[data-reader-root]")?.getAttribute("data-theme-mode")).toBe("follow");
        expect(localStorage.getItem("nb-site-novels.appearance")).toBeNull();
    });

    it("正文链接：http 在新标签页打开，mailto 交给浏览器默认处理，javascript 等其它协议不放行", async () => {
        const html = [
            '<p><a href="https://example.com/a">外链</a> <a href="mailto:author@example.com">写信</a> <a href="javascript:alert(1)">脚本</a> <a href="ftp://example.com/f">文件</a></p>',
        ].join("");
        const leave = vi.fn();
        const open = vi.spyOn(window, "open").mockImplementation(() => null); // test-lint-allow spy: window.open 是浏览器边界，happy-dom 没有真实实现，断言的是打开新标签这个可观察动作
        const site = mountWithFetch(readerFetch({firstBlockHtml: html}), "/novels/w_demo/chapters/c_1", leave);
        await site.router.isReady();
        await untilChapter("c_1");

        const click = (selector: string) => mountEl!.querySelector<HTMLElement>(selector)!.click();
        click('a[href^="mailto:"]');
        expect(leave).toHaveBeenCalledWith("mailto:author@example.com");
        expect(open).not.toHaveBeenCalled();

        click('a[href^="https:"]');
        expect(open).toHaveBeenCalledWith("https://example.com/a", "_blank", "noopener,noreferrer");

        leave.mockClear();
        open.mockClear();
        click('a[href^="javascript:"]');
        click('a[href^="ftp:"]');
        expect(leave).not.toHaveBeenCalled();
        expect(open).not.toHaveBeenCalled();
    });
});
