import {afterEach, describe, expect, it, vi} from "vitest";
import {createMemoryHistory} from "vue-router";

import {startMarketSite, type StartedMarketSite} from "../site";

const META = {siteUrl: "https://neurobook.net", accountUrl: "https://account.neurobook.net", termsUrl: "https://account.neurobook.net/terms", privacyUrl: "https://account.neurobook.net/privacy", marketUrl: "https://market.neurobook.net"};
const ADMIN = {id: 1, username: "root", displayName: "管理员", role: "admin"};
const USER = {id: 7, username: "chen", displayName: "陈", role: "user"};

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json; charset=utf-8"}});
}

function queued(pluginId: string, version: string, pendingReasons: string[]): Record<string, unknown> {
    return {
        pluginId, publisher: "acme", repository: "acme/demo", repositoryOwner: "acme", ownerMismatch: false, author: {userId: 3, username: "lin"},
        version: {version, tag: `v${version}`, state: "pending", failure: null, pendingReasons, findings: [], checkedSource: {repoId: 1, path: "acme/demo"}, sha256: "b".repeat(64), size: 1000, decisionReason: null, withdrawnReason: null, includedAt: null, hostedProblem: null},
    };
}

function featuredItem(pluginId: string): Record<string, unknown> {
    return {pluginId, note: null, createdAt: "2026-12-01T00:00:00.000Z", createdBy: {userId: 1, username: "root"}, visible: true, displayName: pluginId};
}

type Handler = (url: URL, init: RequestInit | undefined) => Response | Promise<Response>;

let site: StartedMarketSite | null = null;
let mountEl: HTMLElement | null = null;

afterEach(() => {
    site?.unmount();
    site = null;
    mountEl?.remove();
    mountEl = null;
    localStorage.clear();
    sessionStorage.clear();
});

async function mount(path: string, options: {user: typeof ADMIN | typeof USER; api: Handler}): Promise<{requests: Array<{method: string; path: string; body: unknown}>}> {
    mountEl = document.createElement("div");
    document.body.appendChild(mountEl);
    if (!window.matchMedia) {
        window.matchMedia = (() => ({matches: false, media: "", onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false})) as typeof window.matchMedia;
    }
    const requests: Array<{method: string; path: string; body: unknown}> = [];
    const fetchImpl = (async (input, init) => {
        const url = new URL(String(input), "http://localhost");
        if (url.pathname.endsWith("/meta")) return json(META);
        if (url.pathname.endsWith("/me")) return json({user: options.user, publishers: [], plugins: []});
        if (init?.method !== undefined && init.method !== "GET") requests.push({method: init.method, path: url.pathname.replace(/^.*\/v1/u, ""), body: typeof init.body === "string" ? JSON.parse(init.body) : null});
        return options.api(url, init);
    }) as typeof fetch;
    const history = createMemoryHistory();
    history.replace(path);
    site = startMarketSite({target: mountEl, window, fetch: fetchImpl, history, leave: () => {}});
    await site.router.isReady();
    return {requests};
}

const qa = <T extends Element = HTMLElement>(selector: string): T[] => [...mountEl!.querySelectorAll<T>(selector)];
const q = <T extends Element = HTMLElement>(selector: string): T | null => mountEl!.querySelector<T>(selector);

describe("管理区的门", () => {
    it("不是管理员的账号进管理区被送回控制台", async () => {
        await mount("/admin", {user: USER, api: () => json({error: "forbidden", message: "x"}, 403)});
        await vi.waitFor(() => expect(q("[data-market-page='console']")).not.toBeNull());
        expect(q("[data-market-page='admin']")).toBeNull();
    });

    it("管理员在控制台页有进入管理区的链接", async () => {
        await mount("/console", {user: ADMIN, api: () => json({error: "not_found", message: "x"}, 404)});
        await vi.waitFor(() => expect(q("[data-console-admin-link]")).not.toBeNull());
        expect(q("[data-console-admin-link]")!.getAttribute("href")).toBe("/admin");
    });
});

describe("待批准队列", () => {
    const queue = (): Response => json({versions: [queued("acme.demo", "1.0.0", ["first"]), queued("acme.demo", "1.1.0", ["source"]), queued("acme.demo", "1.2.0", ["restore"])], sources: []});

    it("待批理由含来源的版本先批来源：复选框置灰、不在默认勾选里；批准只发勾选的版本，成功后重读队列", async () => {
        let reads = 0;
        const mounted = await mount("/admin", {
            user: ADMIN,
            api: (url, init) => {
                if (init?.method === "POST") return new Response(null, {status: 204});
                reads += 1;
                return reads === 1 ? queue() : json({versions: [], sources: []});
            },
        });
        await vi.waitFor(() => expect(q("[data-queue-group='acme.demo']")).not.toBeNull());
        const rows = qa("[data-queue-item]");
        expect(rows.map((row) => row.getAttribute("data-queue-item"))).toEqual(["1.0.0", "1.1.0", "1.2.0"]);
        const boxes = qa<HTMLElement>("[data-queue-select]");
        expect(boxes.map((box) => box.getAttribute("aria-disabled") === "true" || (box as HTMLButtonElement).disabled || box.querySelector("input")?.disabled === true)).toEqual([false, true, false]);
        expect(qa("[data-source-first]")).toHaveLength(1);

        q<HTMLButtonElement>("[data-approve]")!.click();
        await vi.waitFor(() => expect(mounted.requests).toHaveLength(1));
        expect(mounted.requests[0]).toEqual({method: "POST", path: "/admin/plugins/acme.demo/approve", body: {versions: ["1.0.0", "1.2.0"]}});
        await vi.waitFor(() => expect(q("[data-queue-group]")).toBeNull());
    });
});

describe("精选板", () => {
    it("连着两次移出排成一条队：第二次用第一次返回的修订号和表；别人先改了（review_stale）就重读并提示，不再发排着的操作", async () => {
        const state = {revision: 4, items: ["acme.a", "acme.b", "acme.c"]};
        let putCount = 0;
        const mounted = await mount("/admin/featured", {
            user: ADMIN,
            api: async (url, init) => {
                if (init?.method === "PUT") {
                    putCount += 1;
                    const body = JSON.parse(String(init.body)) as {revision: number; items: Array<{pluginId: string}>};
                    if (putCount === 2) {
                        // 第二次：另一个管理员抢先改过，修订号变了。
                        state.revision += 1;
                        state.items = ["acme.b"];
                        return json({error: "review_stale", message: "x"}, 409);
                    }
                    state.revision = body.revision + 1;
                    state.items = body.items.map((entry) => entry.pluginId);
                }
                return json({revision: state.revision, items: state.items.map(featuredItem)});
            },
        });
        await vi.waitFor(() => expect(qa("[data-featured-id]")).toHaveLength(3));
        expect(q("[data-block='featured']")!.getAttribute("data-revision")).toBe("4");

        const removeOf = (id: string): HTMLButtonElement => q(`[data-featured-id='${id}'] [data-featured-remove]`) as HTMLButtonElement;
        removeOf("acme.a").click();
        removeOf("acme.b").click();
        removeOf("acme.c").click();
        await vi.waitFor(() => expect(q("[data-featured-stale]")).not.toBeNull());

        // 第一个成功（修订 4 → 5），第二个 `review_stale`，第三个因代数变了被丢弃：只有两次 PUT。
        expect(mounted.requests.map((request) => request.method)).toEqual(["PUT", "PUT"]);
        expect(mounted.requests[0]!.body).toEqual({revision: 4, items: [{pluginId: "acme.b"}, {pluginId: "acme.c"}]});
        expect(mounted.requests[1]!.body).toEqual({revision: 5, items: [{pluginId: "acme.c"}]});
        await vi.waitFor(() => expect(qa("[data-featured-id]").map((row) => row.getAttribute("data-featured-id"))).toEqual(["acme.b"]));
        expect(q("[data-block='featured']")!.getAttribute("data-revision")).toBe("6");
    });
});

describe("管理区各分区", () => {
    const empty = (url: URL): Response => {
        const page = {items: [], total: 0, page: 1, pageSize: 20, anchor: "t0"};
        if (url.pathname.endsWith("/admin/queue")) return json({versions: [], sources: []});
        if (url.pathname.endsWith("/admin/featured")) return json({revision: 0, items: []});
        if (url.pathname.endsWith("/admin/bans") || url.pathname.endsWith("/admin/name-alerts")) return json({items: []});
        if (url.pathname.endsWith("/admin/publishers")) return json({...page, counts: {active: 0, frozen: 0}});
        return json(page);
    };

    it.each([
        ["/admin", "queue"],
        ["/admin/plugins", "plugins"],
        ["/admin/featured", "featured"],
        ["/admin/bans", "bans"],
        ["/admin/publishers", "publishers"],
        ["/admin/delisted", "delisted"],
        ["/admin/problems", "problems"],
        ["/admin/name-alerts", "name-alerts"],
        ["/admin/audit", "audit"],
    ])("%s 能打开，导航高亮 %s，渲染中没有报错", async (path, section) => {
        const errors: unknown[][] = [];
        const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void errors.push(args));
        try {
            await mount(path, {user: ADMIN, api: empty});
            await vi.waitFor(() => expect(q(`[data-admin-section='${section}']`)).not.toBeNull());
            await vi.waitFor(() => expect(q("[data-state='loading']")).toBeNull());
            expect(errors).toEqual([]);
        } finally {
            spy.mockRestore();
        }
    });
});
