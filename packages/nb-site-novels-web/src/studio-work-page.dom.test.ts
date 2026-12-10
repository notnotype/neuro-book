/**
 * 作者工作台写作页（`StudioWorkPage`）：状态轨七态、自动保存、组字顺延、冲突、切章与发布前先存、超限、快捷键。
 * 行为合同：`docs/specs/site/novels.md` 输出 26b（快捷键）、26c（字数与上限）、26d（保存状态与冲突）。
 * 编辑器经挂在 `[data-studio-editor-body]` 上的 TipTap 实例驱动，不合成键盘。
 */
import type {Editor} from "@tiptap/core";
import {Slice} from "@tiptap/pm/model";
import {afterEach, describe, expect, it, vi} from "vitest";
import {createMemoryHistory} from "vue-router";

import {AUTOSAVE_MS} from "./components/studio/studio-model";
import {startNovelsSite, type StartedNovelsSite} from "./site";

type EditorRoot = HTMLElement & {editor: Editor};

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json; charset=utf-8"}});
}

const WORK = {
    id: "w_demo",
    title: "青灯录",
    subtitle: "",
    synopsis: "一座没有时钟的城。",
    themeColor: "#4a6b5d",
    aiDisclosure: "human",
    serialStatus: "ongoing",
    visibility: "public",
    commentsEnabled: true,
    tags: [],
    hasCover: false,
    coverUrl: null,
    wordCount: 0,
    publishedChapterCount: 0,
    author: {id: 1, username: "alice", displayName: "林青"},
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-05T00:00:00.000Z",
};

function tocChapter(id: string, title: string, sortOrder: number, draftVersion: number) {
    return {
        id,
        volumeId: "v_1",
        title,
        kind: "chapter",
        sortOrder,
        status: "draft",
        wordCount: 0,
        publishedAt: null,
        publishedRevisionId: null,
        latestRevisionId: null,
        draftVersion,
    };
}

const TOC = {
    workId: "w_demo",
    tocVersion: 3,
    volumes: [{id: "v_1", workId: "w_demo", title: "卷一", sortOrder: 0, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z"}],
    chapters: [tocChapter("c_1", "第一章 雾起", 0, 2), tocChapter("c_2", "第二章 渡口", 1, 1), tocChapter("c_3", "第三章 灯塔", 2, 1)],
};

function draftBody(chapterId: string, contentMd: string, draftVersion: number) {
    return {
        chapterId,
        workId: "w_demo",
        volumeId: "v_1",
        status: "draft",
        title: chapterId === "c_1" ? "第一章 雾起" : "第二章 渡口",
        kind: "chapter",
        contentMd,
        authorNote: "",
        draftVersion,
        publishedRevisionId: null,
        latestRevisionId: null,
        updatedAt: "2026-12-02T00:00:00.000Z",
    };
}

const REVISION_TEXT: Record<string, string> = {rev_1: "第一版的旧正文", rev_2: "第二版的新正文"};

function revisionSummary(id: string, versionNo: number) {
    return {
        id,
        chapterId: "c_1",
        versionNo,
        sourceKind: "publish",
        rollbackFromRevisionId: null,
        title: "第一章 雾起",
        kind: "chapter",
        changeNote: "",
        wordCount: 7,
        sanitizerVersion: 1,
        createdAt: "2026-12-03T08:00:00.000Z",
    };
}

function revisionDetail(id: string) {
    return {
        ...revisionSummary(id, id === "rev_1" ? 1 : 2),
        contentMd: REVISION_TEXT[id]!,
        authorNote: "",
        blocks: [{blockIndex: 0, paragraphKey: null, commentable: false, blockType: "paragraph", renderedHtml: `<p>${REVISION_TEXT[id]!}</p>`}],
    };
}

/** 假后端：记下每次请求，PUT 的回答由用例决定。 */
interface FakeServer {
    readonly fetch: typeof fetch;
    readonly calls: string[];
    readonly puts: {chapterId: string; version: number; text: string}[];
    /** 下一次 PUT 的回答；缺省按期望版本加一接受。 */
    putHandler: ((chapterId: string, body: {expectedDraftVersion: number; contentMd: string}) => Promise<Response> | Response) | null;
    /** 草稿里服务端当前的正文，冲突后“载入”用。 */
    remoteDraft: {contentMd: string; draftVersion: number};
    visibility: string;
    /** 读这些章的草稿时回 500（载入失败的用例）。 */
    readonly failDraftGet: Set<string>;
    /** 读这些章的草稿时一直不回答，直到页面中止请求（载入还在途中的用例）。 */
    readonly holdDraftGet: Set<string>;
    /** 读草稿的请求到达时先执行一下（在回答之前），用来在载入途中制造作者的操作。 */
    onDraftGet: ((chapterId: string) => void) | null;
}

function fakeServer(): FakeServer {
    const server: FakeServer = {
        calls: [],
        puts: [],
        putHandler: null,
        remoteDraft: {contentMd: "旧正文", draftVersion: 2},
        visibility: "public",
        failDraftGet: new Set<string>(),
        holdDraftGet: new Set<string>(),
        onDraftGet: null,
        fetch: (async (input, init) => {
            const url = String(input);
            const method = init?.method ?? "GET";
            if (url.includes("/api/novels/v1/me/reading-sync")) return jsonResponse({error: "not_found", message: "x"}, 404);
            if (url.includes("/api/novels/v1/meta")) {
                return jsonResponse({accountUrl: "https://account.neurobook.net", novelsUrl: "https://novels.neurobook.net", currentTermsVersion: "2026-12-07"});
            }
            if (url.includes("/api/novels/v1/me")) return jsonResponse({user: {id: 1, username: "alice", displayName: "林青", role: "user"}});
            if (url.endsWith("/api/novels/v1/works/w_demo")) return jsonResponse({...WORK, visibility: server.visibility});
            if (url.includes("/api/novels/v1/works/w_demo/toc")) return jsonResponse(TOC);
            if (url.includes("/hidden-comments")) return jsonResponse({items: [], nextCursor: null});
            const draftMatch = /\/api\/novels\/v1\/chapters\/(c_\d)\/draft$/.exec(url);
            if (draftMatch) {
                const chapterId = draftMatch[1]!;
                if (method === "GET") {
                    server.calls.push(`GET:${chapterId}`);
                    server.onDraftGet?.(chapterId);
                    if (server.holdDraftGet.has(chapterId)) {
                        return new Promise<Response>((_resolve, reject) => {
                            init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
                        });
                    }
                    if (server.failDraftGet.has(chapterId)) return jsonResponse({error: "internal", message: "boom"}, 500);
                    const remote = chapterId === "c_1" ? server.remoteDraft : {contentMd: "第二章正文", draftVersion: 1};
                    return jsonResponse(draftBody(chapterId, remote.contentMd, remote.draftVersion));
                }
                const body = JSON.parse(String(init?.body ?? "{}")) as {expectedDraftVersion: number; contentMd: string};
                server.calls.push(`PUT:${chapterId}`);
                server.puts.push({chapterId, version: body.expectedDraftVersion, text: body.contentMd});
                if (server.putHandler) return server.putHandler(chapterId, body);
                return jsonResponse(draftBody(chapterId, body.contentMd, body.expectedDraftVersion + 1));
            }
            if (/\/chapters\/c_1\/revisions$/u.test(url)) return jsonResponse({items: [revisionSummary("rev_2", 2), revisionSummary("rev_1", 1)]});
            const revisionMatch = /\/chapters\/c_1\/revisions\/(rev_\d)$/u.exec(url);
            if (revisionMatch) return jsonResponse(revisionDetail(revisionMatch[1]!));
            if (url.endsWith("/publish") && method === "POST") {
                server.calls.push("POST:publish");
                return jsonResponse({chapterId: "c_1", revisionId: "rev_9", versionNo: 1, wordCount: 3, draftVersion: 4, publishedAt: "2026-12-10T00:00:00.000Z", detachedCount: 0, reattachedCount: 0});
            }
            return jsonResponse({error: "not_found", message: "not found"}, 404);
        }) as typeof fetch,
    };
    return server;
}

let activeSite: StartedNovelsSite | null = null;
let mountEl: HTMLElement | null = null;

const realResizeObserver = globalThis.ResizeObserver;
const realSetTimeout = globalThis.setTimeout;

afterEach(() => {
    globalThis.setTimeout = realSetTimeout;
    globalThis.ResizeObserver = realResizeObserver;
    Reflect.deleteProperty(window, "confirm");
    activeSite?.unmount();
    activeSite = null;
    mountEl?.remove();
    mountEl = null;
    localStorage.clear();
    sessionStorage.clear();
});

async function flushUi(): Promise<void> {
    for (let i = 0; i < 12; i += 1) {
        await Promise.resolve();
    }
}

/**
 * 自动保存的防抖计时器（`AUTOSAVE_MS`）跑完的信号：要断言“到点了也没有发请求”时，据此知道到点已过，不按固定时长等。
 * 在引发编辑之前调用；返回的函数给出“下一次这个计时器跑完”的承诺（回调已执行，页面据此发起的保存尚在异步途中，调用方再让微任务排空）。
 */
function watchAutosaveTimer(): () => Promise<void> {
    let waiters: (() => void)[] = [];
    globalThis.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]) => {
        if (delay !== AUTOSAVE_MS || typeof handler !== "function") return realSetTimeout(handler, delay, ...args);
        return realSetTimeout(() => {
            handler(...args);
            const released = waiters;
            waiters = [];
            for (const release of released) release();
        }, delay);
    }) as typeof setTimeout;
    return () => new Promise<void>((resolve) => waiters.push(resolve));
}

async function openStudio(server: FakeServer): Promise<EditorRoot> {
    mountEl = document.createElement("div");
    document.body.appendChild(mountEl);
    const history = createMemoryHistory();
    history.replace("/studio/works/w_demo");
    activeSite = startNovelsSite({target: mountEl, window, fetch: server.fetch, history, leave: () => {}});
    await activeSite.router.isReady();
    await vi.waitFor(() => expect(mountEl?.querySelector("[data-studio-editor-body]")).not.toBeNull());
    await vi.waitFor(() => expect(railState()).toBe("saved"));
    await vi.waitFor(() => expect(bodyText()).toBe("旧正文"));
    return editorRoot();
}

function editorRoot(): EditorRoot {
    const el = mountEl?.querySelector<EditorRoot>("[data-studio-editor-body]") ?? null;
    if (!el) throw new Error("编辑器还没有挂上");
    return el;
}

function bodyText(): string {
    return editorRoot().editor.state.doc.textContent;
}

function railState(): string | null {
    return mountEl?.querySelector("[data-studio-status-rail]")?.getAttribute("data-state") ?? null;
}

function click(selector: string): void {
    const el = mountEl?.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`没有 ${selector}`);
    el.click();
}

function disabled(selector: string): boolean {
    return mountEl?.querySelector<HTMLButtonElement>(selector)?.disabled ?? false;
}

/** 作者把整篇正文换成这一段；`blur` 为真时离开稿面，让编辑器立即交稿，不等 150 毫秒的停手写出。 */
function writeBody(text: string, blur = true): void {
    const {editor} = editorRoot();
    editor.commands.setContent(`<p>${text}</p>`);
    if (blur) editor.view.dom.dispatchEvent(new FocusEvent("blur"));
}

/** 段首是会开启 HTML 块的原样片段：读回会成为别的块，写不出 Markdown。 */
function breakDocument(): void {
    const {editor} = editorRoot();
    const {schema} = editor;
    const broken = schema.nodes.paragraph!.create(null, [schema.nodes.rawInline!.create({raw: "<div>"}), schema.text("文字")]);
    editor.view.dispatch(editor.state.tr.insert(editor.state.doc.content.size, broken));
    editor.view.dom.dispatchEvent(new FocusEvent("blur"));
}

describe("状态轨七态（输出 26d）", () => {
    it("saved、dirty、saving、error 随保存进程原位切换，状态轨始终只有一份", async () => {
        const server = fakeServer();
        let release: (r: Response) => void = () => {};
        server.putHandler = () => new Promise<Response>((resolve) => { release = resolve; });
        await openStudio(server);
        expect(mountEl!.querySelectorAll("[data-studio-status-rail]")).toHaveLength(1);

        writeBody("新稿");
        await vi.waitFor(() => expect(railState()).toBe("dirty"));
        click("[data-studio-save-draft]");
        await vi.waitFor(() => expect(railState()).toBe("saving"));

        release(jsonResponse({error: "internal", message: "boom"}, 500));
        await vi.waitFor(() => expect(railState()).toBe("error"));
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-save-retry]")).not.toBeNull());

        // 重试成功后回到 saved
        server.putHandler = null;
        click("[data-studio-save-retry]");
        await vi.waitFor(() => expect(railState()).toBe("saved"));
        expect(server.puts.map((p) => p.text.trim())).toEqual(["新稿", "新稿"]);
    });

    it("贴图提示只在已保存、有未保存改动时占右侧槽位：保存失败与写不出时让位给原因与“重试”", async () => {
        const server = fakeServer();
        server.putHandler = () => jsonResponse({error: "internal", message: "boom"}, 500);
        await openStudio(server);

        const {view} = editorRoot().editor;
        const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "shot.png", {type: "image/png"});
        const event = {clipboardData: {files: [png], getData: () => ""}, preventDefault: () => {}} as unknown as ClipboardEvent;
        view.someProp("handlePaste", (handle) => handle(view, event, Slice.empty));
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-paste-notice]")).not.toBeNull());

        writeBody("贴图之后写的");
        click("[data-studio-save-draft]");
        await vi.waitFor(() => expect(railState()).toBe("error"));
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-save-retry]")).not.toBeNull());
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-paste-notice]")).toBeNull());

        // 写不出同理
        server.putHandler = null;
        click("[data-studio-save-retry]");
        await vi.waitFor(() => expect(railState()).toBe("saved"));
        view.someProp("handlePaste", (handle) => handle(view, event, Slice.empty));
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-paste-notice]")).not.toBeNull());
        breakDocument();
        await vi.waitFor(() => expect(railState()).toBe("unwritable"));
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-paste-notice]")).toBeNull());
    });

    it("conflict：保存撞上 409 进入冲突态，保存与发布禁用", async () => {
        const server = fakeServer();
        server.putHandler = () => jsonResponse({error: "draft_conflict", message: "conflict", details: {draftVersion: 5}}, 409);
        await openStudio(server);
        writeBody("本地稿");
        click("[data-studio-save-draft]");
        await vi.waitFor(() => expect(railState()).toBe("conflict"));
        expect(disabled("[data-studio-save-draft]")).toBe(true);
        expect(disabled("[data-studio-publish]")).toBe(true);
        expect(bodyText()).toBe("本地稿");
    });

    it("unwritable：编辑器写不出 Markdown 时进入该态，保存与发布禁用，改回后恢复", async () => {
        const server = fakeServer();
        await openStudio(server);
        breakDocument();
        await vi.waitFor(() => expect(railState()).toBe("unwritable"));
        expect(disabled("[data-studio-save-draft]")).toBe(true);
        expect(disabled("[data-studio-publish]")).toBe(true);
        expect(server.puts).toHaveLength(0);

        editorRoot().editor.commands.undo();
        await vi.waitFor(() => expect(railState()).not.toBe("unwritable"));
        await vi.waitFor(() => expect(disabled("[data-studio-save-draft]")).toBe(false));
    });

    it("unwritable：先输入排上自动保存，再变成写不出，防抖计时器到点也不发保存请求", async () => {
        const server = fakeServer();
        await openStudio(server);
        const autosaveRan = watchAutosaveTimer()();
        writeBody("写得出的一笔");
        // 已交稿、计时器已排上：状态轨是未保存。
        await vi.waitFor(() => expect(railState()).toBe("dirty"));
        breakDocument();
        await vi.waitFor(() => expect(railState()).toBe("unwritable"));

        // 计时器没被取消，到点的那次自动保存必须被“写不出”拦下（不是根本没排上：没排上这里会一直等不到）。
        await autosaveRan;
        await flushUi();
        expect(server.puts).toHaveLength(0);
        expect(railState()).toBe("unwritable");
    });

    it("readonly：作品已下架时进入只读态，编辑器不可编辑，保存与发布禁用", async () => {
        const server = fakeServer();
        server.visibility = "removed";
        mountEl = document.createElement("div");
        document.body.appendChild(mountEl);
        const history = createMemoryHistory();
        history.replace("/studio/works/w_demo");
        activeSite = startNovelsSite({target: mountEl, window, fetch: server.fetch, history, leave: () => {}});
        await activeSite.router.isReady();
        await vi.waitFor(() => expect(railState()).toBe("readonly"));
        await vi.waitFor(() => expect(editorRoot().getAttribute("contenteditable")).toBe("false"));
        expect(disabled("[data-studio-save-draft]")).toBe(true);
        expect(disabled("[data-studio-publish]")).toBe(true);
    });
});

describe("自动保存（输出 26d）", () => {
    it("停手后约 1.5 秒自动保存：交稿当下不发请求，保存发出时离交稿不少于 1.4 秒", async () => {
        const server = fakeServer();
        await openStudio(server);

        const typedAt = performance.now();
        writeBody("停手之后");
        await vi.waitFor(() => expect(railState()).toBe("dirty"));
        expect(server.puts).toHaveLength(0);

        await vi.waitFor(() => expect(server.puts).toHaveLength(1), {timeout: 5000});
        expect(performance.now() - typedAt).toBeGreaterThanOrEqual(1400);
        expect(server.puts[0]).toMatchObject({chapterId: "c_1", version: 2});
        await vi.waitFor(() => expect(railState()).toBe("saved"));
    });

    it("组字期间不保存：此时按 Ctrl+S 也要等组字结束才发出，保存的是组字后的稿", async () => {
        const server = fakeServer();
        await openStudio(server);
        const {editor} = editorRoot();

        editor.view.dom.dispatchEvent(new CompositionEvent("compositionstart"));
        writeBody("拼音输入中", false);
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "s", ctrlKey: true, cancelable: true}));
        await flushUi();
        expect(server.puts).toHaveLength(0);

        editor.view.dom.dispatchEvent(new CompositionEvent("compositionend"));
        await vi.waitFor(() => expect(server.puts).toHaveLength(1));
        expect(server.puts[0]!.text).toContain("拼音输入中");
        await vi.waitFor(() => expect(railState()).toBe("saved"));
    });
});

describe("冲突的两条出路（输出 26d）", () => {
    it("载入服务端稿：确认后换成服务端的正文，回到 saved，丢弃本地改动", async () => {
        const server = fakeServer();
        server.putHandler = () => jsonResponse({error: "draft_conflict", message: "conflict", details: {draftVersion: 5}}, 409);
        await openStudio(server);
        writeBody("本地稿");
        click("[data-studio-save-draft]");
        await vi.waitFor(() => expect(railState()).toBe("conflict"));

        server.remoteDraft = {contentMd: "服务端的新稿", draftVersion: 5};
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-load-remote]")).not.toBeNull());
        click("[data-studio-load-remote]");
        await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"] [data-alert-confirm]')).not.toBeNull());
        document.querySelector<HTMLButtonElement>('[role="alertdialog"] [data-alert-confirm]')!.click();

        await vi.waitFor(() => expect(bodyText()).toBe("服务端的新稿"));
        await vi.waitFor(() => expect(railState()).toBe("saved"));
        expect(server.calls.filter((c) => c === "GET:c_1")).toHaveLength(2);
    });

    it("覆盖保存：带服务端版本再存一次，本地正文写进去", async () => {
        const server = fakeServer();
        server.putHandler = (_id, body) => body.expectedDraftVersion === 2
            ? jsonResponse({error: "draft_conflict", message: "conflict", details: {draftVersion: 5}}, 409)
            : jsonResponse(draftBody("c_1", body.contentMd, 6));
        await openStudio(server);
        writeBody("本地稿");
        click("[data-studio-save-draft]");
        await vi.waitFor(() => expect(railState()).toBe("conflict"));
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-overwrite-remote]")).not.toBeNull());
        click("[data-studio-overwrite-remote]");
        await vi.waitFor(() => expect(railState()).toBe("saved"));
        expect(server.puts.map((p) => p.version)).toEqual([2, 5]);
        expect(server.puts[1]!.text).toContain("本地稿");
    });
});

describe("切章与发布前先存（输出 26d）", () => {
    it("改完立即切章：先存旧章再载入新章", async () => {
        const server = fakeServer();
        await openStudio(server);
        writeBody("旧章新写的", false);
        click('[data-studio-chapter="c_2"]');
        await vi.waitFor(() => expect(bodyText()).toBe("第二章正文"));
        expect(server.calls).toEqual(["GET:c_1", "PUT:c_1", "GET:c_2"]);
        expect(server.puts[0]!.text).toContain("旧章新写的");
    });

    it("载入别的章失败：留在原章，稿面还是原章的内容，之后保存写给原章而不是没载入的那一章", async () => {
        const server = fakeServer();
        server.failDraftGet.add("c_2");
        await openStudio(server);
        click('[data-studio-chapter="c_2"]');
        await vi.waitFor(() => expect(railState()).toBe("error"));
        expect(server.calls).toEqual(["GET:c_1", "GET:c_2"]);
        expect(mountEl!.querySelector('[data-studio-chapter="c_1"]')?.getAttribute("aria-current")).toBe("true");
        expect(mountEl!.querySelector('[data-studio-chapter="c_2"]')?.getAttribute("aria-current")).not.toBe("true");
        expect(bodyText()).toBe("旧正文");

        writeBody("失败后继续写的");
        await vi.waitFor(() => expect(disabled("[data-studio-save-draft]")).toBe(false));
        click("[data-studio-save-draft]");
        await vi.waitFor(() => expect(server.puts).toHaveLength(1));
        expect(server.puts[0]!.chapterId).toBe("c_1");
        await vi.waitFor(() => expect(railState()).toBe("saved"));

        // 恢复后再点能正常换章。
        server.failDraftGet.clear();
        click('[data-studio-chapter="c_2"]');
        await vi.waitFor(() => expect(bodyText()).toBe("第二章正文"));
        expect(mountEl!.querySelector('[data-studio-chapter="c_2"]')?.getAttribute("aria-current")).toBe("true");
    });

    it("连点换章、第二次载入失败：稿面还是原章，之后保存只能写给原章，不会写给没载入的章", async () => {
        const server = fakeServer();
        server.holdDraftGet.add("c_2");
        server.failDraftGet.add("c_3");
        await openStudio(server);

        click('[data-studio-chapter="c_2"]');
        await vi.waitFor(() => expect(server.calls).toContain("GET:c_2"));
        // c_2 的载入还在途中，作者又点了 c_3，c_3 的载入失败
        click('[data-studio-chapter="c_3"]');
        await vi.waitFor(() => expect(railState()).toBe("error"));
        expect(bodyText()).toBe("旧正文");
        expect(mountEl!.querySelector('[data-studio-chapter="c_1"]')?.getAttribute("aria-current")).toBe("true");

        writeBody("失败后继续写的");
        await vi.waitFor(() => expect(disabled("[data-studio-save-draft]")).toBe(false));
        click("[data-studio-save-draft]");
        await vi.waitFor(() => expect(server.puts.length).toBeGreaterThan(0));
        await vi.waitFor(() => expect(railState()).toBe("saved"));
        expect(server.puts.map((p) => p.chapterId)).toEqual(["c_1"]);
    });

    it("换章载入完成、旧编辑器卸载前一刻还有补交：补交被丢弃，新章不被标脏、不写入旧章的字", async () => {
        const server = fakeServer();
        await openStudio(server);
        // 先交稿的那一步已经过去；GET 回答之前，旧编辑器（此刻只读）里又有了没交出的改动。
        server.onDraftGet = (chapterId) => {
            if (chapterId === "c_2") editorRoot().editor.commands.setContent("<p>迟到的字</p>");
        };
        click('[data-studio-chapter="c_2"]');
        await vi.waitFor(() => expect(bodyText()).toBe("第二章正文"));
        await flushUi();
        expect(bodyText()).toBe("第二章正文");
        expect(railState()).toBe("saved");
        expect(server.puts).toHaveLength(0);
    });

    it("写不出时切章：留在原章，不发任何保存与载入请求", async () => {
        const server = fakeServer();
        await openStudio(server);
        breakDocument();
        await vi.waitFor(() => expect(railState()).toBe("unwritable"));
        click('[data-studio-chapter="c_2"]');
        // 切章的第一步 flush 立即得出结论；让可能错发的保存与载入请求有机会出现
        await flushUi();
        expect(server.calls).toEqual(["GET:c_1"]);
        expect(railState()).toBe("unwritable");
        expect(mountEl!.querySelector('[data-studio-chapter="c_1"]')?.getAttribute("aria-current")).toBe("true");
    });

    it("发布：确认后先把没存的改动存下，再发出发布请求", async () => {
        const server = fakeServer();
        await openStudio(server);
        writeBody("发布前的最后一笔", false);
        click("[data-studio-publish]");
        await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull());
        const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find((b) => b.textContent?.includes("确认发布本章"));
        expect(confirm).toBeDefined();
        confirm!.click();
        await vi.waitFor(() => expect(server.calls).toContain("POST:publish"));
        // 发布成功后页面会再读一次草稿对齐版本号，先后只看前三步
        expect(server.calls.slice(0, 3)).toEqual(["GET:c_1", "PUT:c_1", "POST:publish"]);
        expect(server.puts[0]!.text).toContain("发布前的最后一笔");
    });
});

describe("字数上限（输出 26c）", () => {
    it("超过上限：状态轨显示“当前 / 上限”，保存与发布禁用；自动保存与 Ctrl+S 都不发请求，删回上限内后自动保存恢复", async () => {
        const server = fakeServer();
        await openStudio(server);
        const autosaveRan = watchAutosaveTimer()();
        writeBody("字".repeat(100_001));
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-limit-badge]")).not.toBeNull());
        expect(disabled("[data-studio-save-draft]")).toBe(true);
        expect(disabled("[data-studio-publish]")).toBe(true);
        expect(mountEl!.querySelector("[data-studio-limit-badge]")?.textContent).toContain("100,000");
        // 超出以危险色标出：断言 nb-ui 徽章的语气类，不写死色值。
        expect(mountEl!.querySelector("[data-studio-limit-badge]")?.classList.contains("nb-badge--danger")).toBe(true);

        // 自动保存的防抖计时器到点之后，也没有请求发出。
        await autosaveRan;
        await flushUi();
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "s", ctrlKey: true, cancelable: true}));
        await flushUi();
        expect(server.puts).toHaveLength(0);
        expect(railState()).not.toBe("error");

        writeBody("删回上限内");
        await vi.waitFor(() => expect(server.puts).toHaveLength(1), {timeout: 5000});
        expect(server.puts[0]!.text).toContain("删回上限内");
        await vi.waitFor(() => expect(railState()).toBe("saved"));
    });

    it("接近上限（80%）才出现徽标，平时不出现", async () => {
        const server = fakeServer();
        await openStudio(server);
        expect(mountEl!.querySelector("[data-studio-limit-badge]")).toBeNull();
        writeBody("字".repeat(80_000));
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-limit-badge]")).not.toBeNull());
        expect(disabled("[data-studio-save-draft]")).toBe(false);
        // 未超出时是提醒色，不是危险色。
        const badge = mountEl!.querySelector("[data-studio-limit-badge]")!;
        expect(badge.classList.contains("nb-badge--warning")).toBe(true);
        expect(badge.classList.contains("nb-badge--danger")).toBe(false);
    });
});

describe("版本历史对话框的预览（输出 26 总述：对话框外观不变）", () => {
    it("打开后预览显示当前版本的标题与正文；点另一版换成那一版的正文", async () => {
        const server = fakeServer();
        await openStudio(server);
        click("[data-studio-history]");
        const preview = (): string => document.querySelector(".chd-preview")?.textContent ?? "";
        await vi.waitFor(() => expect(preview()).toContain("第二版的新正文"));
        expect(preview()).toContain("第一章 雾起");
        expect(document.querySelector(".chd-preview p")?.textContent).toBe("第二版的新正文");
        expect(preview()).not.toContain("第一版的旧正文");

        document.querySelector<HTMLElement>('[data-revision-id="rev_1"]')!.click();
        await vi.waitFor(() => expect(preview()).toContain("第一版的旧正文"));
        expect(preview()).not.toContain("第二版的新正文");
    });
});

/**
 * 把页面容器的宽度“变成”给定值：页面按容器宽度（不是窗口）分桌面与手机壳，happy-dom 没有布局，
 * 所以包住 `ResizeObserver`，对观察页面根的那个回调手动推一次尺寸。必须在挂载页面之前调用。
 */
function controlContainerWidth(): (width: number) => void {
    const observers: {callback: ResizeObserverCallback; target: Element}[] = [];
    class FakeResizeObserver {
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe(target: Element): void {
            observers.push({callback: this.callback, target});
        }
        unobserve(): void {}
        disconnect(): void {}
    }
    globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
    return (width) => {
        const page = observers.filter((o) => o.target.hasAttribute("data-studio-work-page"));
        if (page.length === 0) throw new Error("页面还没有观察容器宽度");
        for (const o of page) o.callback([{contentRect: {width}, target: o.target} as unknown as ResizeObserverEntry], {} as ResizeObserver);
    };
}

describe("按键与离开页面的保护（输出 26b、26d）", () => {
    function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = window): KeyboardEvent {
        const event = new KeyboardEvent("keydown", {key, ctrlKey: true, bubbles: true, cancelable: true, ...init});
        Object.defineProperty(event, "keyCode", {value: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0});
        target.dispatchEvent(event);
        return event;
    }
    const expanded = (): string | null => mountEl!.querySelector("[data-studio-toggle-tree]")?.getAttribute("aria-expanded") ?? null;

    it("焦点在稿面里：Ctrl+S 保存一次，Ctrl+\\ 开合目录一次；Ctrl+Shift+S 归编辑器（删除线），页面不保存", async () => {
        const server = fakeServer();
        await openStudio(server);
        const {editor} = editorRoot();
        const dom = editor.view.dom;

        writeBody("稿面里按保存");
        expect(press("s", {}, dom).defaultPrevented).toBe(true);
        await vi.waitFor(() => expect(server.puts).toHaveLength(1));
        await vi.waitFor(() => expect(railState()).toBe("saved"));

        const before = expanded();
        press("\\", {}, dom);
        await vi.waitFor(() => expect(expanded()).not.toBe(before));
        await flushUi();
        expect(expanded()).not.toBe(before);

        editor.commands.focus();
        editor.commands.setTextSelection({from: 1, to: 3});
        press("S", {shiftKey: true}, dom);
        await flushUi();
        expect(server.puts).toHaveLength(1);
        expect(JSON.stringify(editor.getJSON())).toContain("strike");
    });

    it("焦点在批注卡的意见框里：Ctrl+S 与 Ctrl+\\ 同样只触发一次", async () => {
        const server = fakeServer();
        await openStudio(server);
        const {editor} = editorRoot();
        editor.commands.focus();
        editor.commands.setTextSelection({from: 1, to: 3});
        press("m", {altKey: true}, editor.view.dom);
        await vi.waitFor(() => expect(document.body.querySelector("[data-comment-input]")).not.toBeNull());
        const input = document.body.querySelector<HTMLElement>("[data-comment-input]")!;

        writeBody("批注卡里按保存", false);
        press("s", {}, input);
        await vi.waitFor(() => expect(server.puts).toHaveLength(1));

        const before = expanded();
        press("\\", {}, input);
        await vi.waitFor(() => expect(expanded()).not.toBe(before));
        await flushUi();
        expect(expanded()).not.toBe(before);
        expect(server.puts).toHaveLength(1);
    });

    it("输入法组字中的 Ctrl+S 页面不响应", async () => {
        const server = fakeServer();
        await openStudio(server);
        writeBody("组字中的稿");
        await vi.waitFor(() => expect(railState()).toBe("dirty"));
        const event = press("s", {isComposing: true});
        await flushUi();
        expect(event.defaultPrevented).toBe(false);
        expect(server.puts).toHaveLength(0);
        expect(railState()).toBe("dirty");
    });

    it("冲突期间不自动保存：防抖计时器到点也不再发请求", async () => {
        const server = fakeServer();
        server.putHandler = () => jsonResponse({error: "draft_conflict", message: "conflict", details: {draftVersion: 5}}, 409);
        const nextAutosave = watchAutosaveTimer();
        await openStudio(server);
        writeBody("本地稿");
        click("[data-studio-save-draft]");
        await vi.waitFor(() => expect(railState()).toBe("conflict"));
        expect(server.puts).toHaveLength(1);

        const autosaveRan = nextAutosave();
        writeBody("冲突后又改的");
        await autosaveRan;
        await flushUi();
        expect(server.puts).toHaveLength(1);
        expect(railState()).toBe("conflict");
    });

    it("关闭标签页（beforeunload）：有未保存的改动或写不出时拦下，干净时放行", async () => {
        const server = fakeServer();
        await openStudio(server);
        const unload = (): boolean => {
            const event = new Event("beforeunload", {cancelable: true});
            window.dispatchEvent(event);
            return event.defaultPrevented;
        };
        expect(unload()).toBe(false);

        writeBody("还没保存的字", false);
        expect(unload()).toBe(true);
        await vi.waitFor(() => expect(railState()).toBe("dirty"));
        click("[data-studio-save-draft]");
        await vi.waitFor(() => expect(server.puts).toHaveLength(1));
        await vi.waitFor(() => expect(railState()).toBe("saved"));
        expect(unload()).toBe(false);

        breakDocument();
        await vi.waitFor(() => expect(railState()).toBe("unwritable"));
        expect(unload()).toBe(true);
    });

    it("离开页面（路由守卫）：先存再走；写不出时按确认框的回答，选留下就不走", async () => {
        const server = fakeServer();
        await openStudio(server);
        const router = activeSite!.router;

        writeBody("离开前的最后一笔", false);
        await router.push("/");
        expect(server.puts).toHaveLength(1);
        expect(server.puts[0]!.text).toContain("离开前的最后一笔");
        expect(router.currentRoute.value.path).toBe("/");

        await router.push("/studio/works/w_demo");
        await vi.waitFor(() => expect(bodyText()).toBe("旧正文"));
        breakDocument();
        await vi.waitFor(() => expect(railState()).toBe("unwritable"));
        // happy-dom 的 window 没有 confirm：补一个假的，记下被问过几次。
        let asked = 0;
        window.confirm = () => {
            asked += 1;
            return false;
        };
        await router.push("/");
        expect(asked).toBe(1);
        expect(router.currentRoute.value.path).toBe("/studio/works/w_demo");
        expect(server.puts).toHaveLength(1);
    });
});

describe("手机壳与桌面壳来回切换（输出 26b、26f）", () => {
    it("容器宽度从手机变回桌面后，稿面里的 Ctrl+K、Ctrl+Alt+M、斜杠菜单的方向键与 Enter 仍有效", async () => {
        const setWidth = controlContainerWidth();
        await openStudio(fakeServer());
        const inDocument = (selector: string): Element | null => document.body.querySelector(selector);
        const press = (key: string, init: KeyboardEventInit = {}): void => {
            const event = new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true, ...init});
            Object.defineProperty(event, "keyCode", {value: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0});
            editorRoot().editor.view.dom.dispatchEvent(event);
        };
        const select = (): void => {
            editorRoot().editor.commands.focus();
            editorRoot().editor.commands.setTextSelection({from: 1, to: 3});
        };

        setWidth(600);
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-dock]")).not.toBeNull());
        setWidth(1000);
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-dock]")).toBeNull());
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-toolbar]")).not.toBeNull());
        await flushUi();

        select();
        press("k", {ctrlKey: true});
        await vi.waitFor(() => expect(inDocument("[data-editor-link-card]")).not.toBeNull());
        press("Escape");
        await vi.waitFor(() => expect(inDocument("[data-editor-link-card]")).toBeNull());

        select();
        press("m", {ctrlKey: true, altKey: true});
        await vi.waitFor(() => expect(inDocument("[data-comment-input]")).not.toBeNull());
        press("Escape");
        await vi.waitFor(() => expect(inDocument("[data-comment-input]")).toBeNull());

        // 斜杠菜单：空段落行首打 /，Enter 选中第一项（不是换段）。
        const {editor} = editorRoot();
        editor.commands.setContent("<p></p>");
        editor.commands.focus("start");
        editor.commands.insertContent("/");
        await vi.waitFor(() => expect(inDocument("[data-studio-slash]")).not.toBeNull());
        press("ArrowDown");
        press("Enter");
        await vi.waitFor(() => expect(inDocument("[data-studio-slash]")).toBeNull());
        expect(editor.getText()).not.toContain("/");
    });
});

describe("快捷键只触发一次（输出 26b）", () => {
    function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent {
        const event = new KeyboardEvent("keydown", {key, ctrlKey: true, bubbles: true, cancelable: true, ...init});
        target.dispatchEvent(event);
        return event;
    }

    it("Ctrl+\\ 收起再展开目录：一次按键只翻一次", async () => {
        await openStudio(fakeServer());
        const expanded = (): string | null => mountEl!.querySelector("[data-studio-toggle-tree]")?.getAttribute("aria-expanded") ?? null;
        const before = expanded();
        press("\\");
        await vi.waitFor(() => expect(expanded()).not.toBe(before));
        const after = expanded();
        press("\\");
        await vi.waitFor(() => expect(expanded()).toBe(before));
        expect(after).not.toBe(before);
    });

    it("Ctrl+S 保存一次；已被别处 preventDefault 的按键不再处理", async () => {
        const server = fakeServer();
        await openStudio(server);
        writeBody("快捷键保存");
        const saved = press("s");
        expect(saved.defaultPrevented).toBe(true);
        await vi.waitFor(() => expect(server.puts).toHaveLength(1));
        await vi.waitFor(() => expect(railState()).toBe("saved"));

        writeBody("被别处接管的按键");
        const claim = (event: Event): void => event.preventDefault();
        document.body.addEventListener("keydown", claim, {once: true});
        press("s");
        await flushUi();
        expect(server.puts).toHaveLength(1);
    });
});
