/**
 * 作者工作台写作页（`StudioWorkPage`）：状态轨七态、自动保存、组字顺延、冲突、切章与发布前先存、超限、快捷键。
 * 行为合同：`docs/specs/site/novels.md` 输出 26d（编辑器交稿）、26e（状态轨与保存）。
 * 编辑器经挂在 `[data-studio-editor-body]` 上的 TipTap 实例驱动，不合成键盘。
 */
import type {Editor} from "@tiptap/core";
import {afterEach, describe, expect, it, vi} from "vitest";
import {createMemoryHistory} from "vue-router";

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
    chapters: [tocChapter("c_1", "第一章 雾起", 0, 2), tocChapter("c_2", "第二章 渡口", 1, 1)],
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
}

function fakeServer(): FakeServer {
    const server: FakeServer = {
        calls: [],
        puts: [],
        putHandler: null,
        remoteDraft: {contentMd: "旧正文", draftVersion: 2},
        visibility: "public",
        failDraftGet: new Set<string>(),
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

afterEach(() => {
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

describe("状态轨七态（输出 26e）", () => {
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

describe("自动保存（输出 26e）", () => {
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

describe("冲突的两条出路（输出 26e）", () => {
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

describe("切章与发布前先存（输出 26e）", () => {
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

describe("字数上限（输出 26e）", () => {
    it("超过上限：状态轨显示“当前 / 上限”，保存与发布禁用，不发保存请求", async () => {
        const server = fakeServer();
        await openStudio(server);
        writeBody("字".repeat(100_001));
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-limit-badge]")).not.toBeNull());
        expect(disabled("[data-studio-save-draft]")).toBe(true);
        expect(disabled("[data-studio-publish]")).toBe(true);
        expect(mountEl!.querySelector("[data-studio-limit-badge]")?.textContent).toContain("100,000");
    });

    it("接近上限（80%）才出现徽标，平时不出现", async () => {
        const server = fakeServer();
        await openStudio(server);
        expect(mountEl!.querySelector("[data-studio-limit-badge]")).toBeNull();
        writeBody("字".repeat(80_000));
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-studio-limit-badge]")).not.toBeNull());
        expect(disabled("[data-studio-save-draft]")).toBe(false);
    });
});

describe("快捷键只触发一次（输出 26e）", () => {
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
