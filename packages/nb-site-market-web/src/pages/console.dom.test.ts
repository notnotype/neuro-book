import {afterEach, describe, expect, it, vi} from "vitest";
import {createMemoryHistory} from "vue-router";

import {startMarketSite, type StartedMarketSite} from "../site";

const META = {siteUrl: "https://neurobook.net", accountUrl: "https://account.neurobook.net", termsUrl: "https://account.neurobook.net/terms", privacyUrl: "https://account.neurobook.net/privacy", marketUrl: "https://market.neurobook.net"};
const USER = {id: 7, username: "chen", displayName: "陈", role: "user"};

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json; charset=utf-8", ...headers}});
}

function summary(id: string, patch: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id, publisher: id.split(".")[0], repository: "acme/demo", verified: true, delisted: false, checking: false, lastCheckAt: null, transientReason: null, checkError: null, sourcePending: null,
        versionCounts: {check_failed: 0, pending: 0, included: 1, refused: 0, withdrawn: 0}, nextManualCheckAt: null, ...patch,
    };
}

function detail(id: string, patch: Record<string, unknown> = {}): Record<string, unknown> {
    return {...summary(id, patch), source: {repoId: 1, path: "acme/demo"}, requestedRepository: null, versions: [], waitingTags: []};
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

interface Mounted {
    readonly left: string[];
    readonly requests: string[];
}

async function mount(path: string, options: {me: () => Response; api?: Handler}): Promise<Mounted> {
    mountEl = document.createElement("div");
    document.body.appendChild(mountEl);
    if (!window.matchMedia) {
        window.matchMedia = (() => ({matches: false, media: "", onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false})) as typeof window.matchMedia;
    }
    const left: string[] = [];
    const requests: string[] = [];
    const fetchImpl = (async (input, init) => {
        const url = new URL(String(input), "http://localhost");
        requests.push(`${init?.method ?? "GET"} ${url.pathname}`);
        if (url.pathname.endsWith("/meta")) return json(META);
        if (url.pathname.endsWith("/me")) return options.me();
        return options.api?.(url, init) ?? json({error: "not_found", message: "x"}, 404);
    }) as typeof fetch;
    const history = createMemoryHistory();
    history.replace(path);
    site = startMarketSite({target: mountEl, window, fetch: fetchImpl, history, leave: (url) => left.push(url)});
    await site.router.isReady();
    return {left, requests};
}

const q = <T extends Element = HTMLElement>(selector: string): T | null => mountEl!.querySelector<T>(selector);
const setValue = (selector: string, value: string): void => {
    const input = q<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
};

describe("控制台的门", () => {
    it("匿名访问整页跳登录，next 带路径与查询串；登录回来仍匿名就停在错误页，不再跳", async () => {
        const first = await mount("/console/plugins/acme/demo?tab=x", {me: () => json({error: "unauthenticated", message: "x"}, 401)});
        await vi.waitFor(() => expect(first.left).toEqual([`/auth/login?next=${encodeURIComponent("/console/plugins/acme/demo?tab=x")}`]));
        // 第一次进门：正在跳转，不是“登录没有生效”的循环保护页。
        expect(q("[data-gate-loop]")).toBeNull();
        site!.unmount();
        mountEl!.remove();
        // 同一个标签页里再次进入：跳转记录还在，`/me` 仍是匿名。
        const second = await mount("/console", {me: () => json({error: "unauthenticated", message: "x"}, 401)});
        await vi.waitFor(() => expect(q("[data-gate-loop]")).not.toBeNull());
        expect(second.left).toEqual([]);
    });

    it("条款待补与被封不跳登录，也不画控制台内容", async () => {
        const consent = await mount("/console", {me: () => json({error: "consent_required", message: "x"}, 403)});
        await vi.waitFor(() => expect(q("[data-gate-blocked]")).not.toBeNull());
        expect(consent.left).toEqual([]);
        expect(q("[data-market-page='console']")).toBeNull();
    });

    it("服务不可达时给重试，重试成功后画出控制台", async () => {
        let up = false;
        await mount("/console", {me: () => (up ? json({user: USER, publishers: [], plugins: []}) : json({error: "unavailable", message: "x"}, 503))});
        await vi.waitFor(() => expect(q("[data-gate-unavailable]")).not.toBeNull());
        up = true;
        q<HTMLButtonElement>("[data-gate-retry]")!.click();
        await vi.waitFor(() => expect(q("[data-market-page='console']")).not.toBeNull());
    });
});

describe("控制台首页", () => {
    const me = (): Response => json({user: USER, publishers: [{name: "acme", state: "active", createdAt: "2026-08-02T12:00:00.000Z"}], plugins: [summary("acme.demo")]});

    it("登记：写错的 id 在本地提示、不发请求；写操作 401 就地提示登录过期并保留输入", async () => {
        const mounted = await mount("/console", {me, api: (url, init) => (init?.method === "POST" ? json({error: "unauthenticated", message: "x"}, 401) : json({error: "not_found", message: "x"}, 404))});
        await vi.waitFor(() => expect(q("[data-register-form]")).not.toBeNull());
        setValue("[data-register-id] input, input[data-register-id]", "other.demo");
        setValue("[data-register-repo] input, input[data-register-repo]", "acme/demo");
        q<HTMLButtonElement>("[data-register-submit]")!.click();
        await vi.waitFor(() => expect(q("[data-field-problem]")).not.toBeNull());
        expect(mounted.requests.some((request) => request.startsWith("POST"))).toBe(false);

        setValue("[data-register-id] input, input[data-register-id]", "acme.demo2");
        q<HTMLButtonElement>("[data-register-submit]")!.click();
        await vi.waitFor(() => expect(q("[data-session-expired]")).not.toBeNull());
        expect(q<HTMLInputElement>("[data-register-id] input, input[data-register-id]")!.value).toBe("acme.demo2");
        q<HTMLButtonElement>("[data-reauth]")!.click();
        expect(mounted.left[0]).toBe(`/auth/login?next=${encodeURIComponent("/console")}`);
    });

    it("我的插件列出登记，状态跟着摘要", async () => {
        await mount("/console", {me: () => json({user: USER, publishers: [], plugins: [summary("acme.demo", {checking: true})]})});
        await vi.waitFor(() => expect(q("[data-my-plugin='acme.demo']")).not.toBeNull());
        expect(q("[data-my-plugin='acme.demo']")!.getAttribute("data-status")).toBe("checking");
        expect(q("[data-register-need-publisher]")).not.toBeNull();
    });
});

describe("控制台插件页", () => {
    const me = (): Response => json({user: USER, publishers: [{name: "acme", state: "active", createdAt: "2026-08-02T12:00:00.000Z"}], plugins: [summary("acme.demo")]});

    it("手动检查在冷却内停用并标出剩余时间", async () => {
        const future = new Date(Date.now() + 120_000).toISOString();
        await mount("/console/plugins/acme/demo", {me, api: () => json(detail("acme.demo", {nextManualCheckAt: future}))});
        await vi.waitFor(() => expect(q("[data-check-now]")).not.toBeNull());
        expect(q<HTMLButtonElement>("[data-check-now]")!.disabled).toBe(true);
        expect(q("[data-check-now]")!.hasAttribute("data-cooldown")).toBe(true);
    });

    it("不是自己的插件、也不是管理员时显示未找到", async () => {
        await mount("/console/plugins/other/demo", {me, api: () => json({error: "forbidden", message: "x"}, 403)});
        await vi.waitFor(() => expect(q("[data-market-not-found]")).not.toBeNull());
    });
});

describe("已登录之后的会话变化", () => {
    const signedIn = (): Response => json({user: USER, publishers: [{name: "acme", state: "active", createdAt: "2026-08-02T12:00:00.000Z"}], plugins: []});

    it("在控制台退出登录回首页，不被送去登录", async () => {
        const mounted = await mount("/console", {me: signedIn, api: (url, init) => (url.pathname.endsWith("/logout") && init?.method === "POST" ? new Response(null, {status: 204}) : json({error: "not_found", message: "x"}, 404))});
        await vi.waitFor(() => expect(q("[data-register-form]")).not.toBeNull());
        q<HTMLButtonElement>("[data-market-logout]")!.click();
        await vi.waitFor(() => expect(site!.router.currentRoute.value.fullPath).toBe("/"));
        expect(mounted.left).toEqual([]);
    });

    it("写操作遇到 503、随后读会话也失败时，表单与输入留着，只在状态行提示", async () => {
        let down = false;
        await mount("/console", {
            me: () => (down ? json({error: "unavailable", message: "x"}, 503) : signedIn()),
            api: (_url, init) => {
                if (init?.method === "POST") {
                    down = true;
                    return json({error: "unavailable", message: "x"}, 503);
                }
                return json({error: "not_found", message: "x"}, 404);
            },
        });
        await vi.waitFor(() => expect(q("[data-register-form]")).not.toBeNull());
        setValue("[data-register-id] input, input[data-register-id]", "acme.demo2");
        setValue("[data-register-repo] input, input[data-register-repo]", "acme/demo");
        q<HTMLButtonElement>("[data-register-submit]")!.click();
        await vi.waitFor(() => expect(q("[data-market-session-rail]")).not.toBeNull());
        expect(q("[data-register-form]")).not.toBeNull();
        expect(q<HTMLInputElement>("[data-register-id] input, input[data-register-id]")!.value).toBe("acme.demo2");
    });

    it("登录中途过期（读会话回匿名）时页面留着，不整页跳走", async () => {
        let expired = false;
        const mounted = await mount("/console", {
            me: () => (expired ? json({error: "unauthenticated", message: "x"}, 401) : signedIn()),
            api: (_url, init) => {
                if (init?.method === "POST") {
                    expired = true;
                    return json({error: "unauthenticated", message: "x"}, 401);
                }
                return json({error: "not_found", message: "x"}, 404);
            },
        });
        await vi.waitFor(() => expect(q("[data-register-form]")).not.toBeNull());
        setValue("[data-register-id] input, input[data-register-id]", "acme.demo2");
        setValue("[data-register-repo] input, input[data-register-repo]", "acme/demo");
        q<HTMLButtonElement>("[data-register-submit]")!.click();
        await vi.waitFor(() => expect(q("[data-session-expired]")).not.toBeNull());
        expect(mounted.left).toEqual([]);
        expect(q<HTMLInputElement>("[data-register-id] input, input[data-register-id]")!.value).toBe("acme.demo2");
    });

    it("门开着时读接口回 401、会话变匿名：页面留着，不整页跳走（写操作自己提示过期）", async () => {
        let expired = false;
        const mounted = await mount("/console/plugins/acme/demo", {
            me: () => (expired ? json({error: "unauthenticated", message: "x"}, 401) : signedIn()),
            api: () => {
                expired = true;
                return json({error: "unauthenticated", message: "x"}, 401);
            },
        });
        await vi.waitFor(() => expect(mounted.requests.filter((request) => request.endsWith("/me")).length).toBeGreaterThan(1));
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(mounted.left).toEqual([]);
        expect(q("[data-market-account]")!.getAttribute("data-gate")).toBe("open");
    });
});
