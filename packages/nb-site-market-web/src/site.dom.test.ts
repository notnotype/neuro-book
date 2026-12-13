import {afterEach, describe, expect, it, vi} from "vitest";
import {createMemoryHistory} from "vue-router";

import {startMarketSite, type StartedMarketSite} from "./site";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json; charset=utf-8", ...headers}});
}

const META = {siteUrl: "https://neurobook.net", accountUrl: "https://account.neurobook.net", termsUrl: "https://account.neurobook.net/terms", privacyUrl: "https://account.neurobook.net/privacy", marketUrl: "https://market.neurobook.net"};
const ME = {user: {id: 7, username: "alice", displayName: "林青", role: "user"}, publishers: [], plugins: []};

let site: StartedMarketSite | null = null;
let mountEl: HTMLElement | null = null;

afterEach(() => {
    site?.unmount();
    site = null;
    mountEl?.remove();
    mountEl = null;
    localStorage.clear();
});

/** `me` 给出会话那一次的回应；别的接口都回 404。 */
function fetchWith(me: () => Response, gate: Promise<void> = Promise.resolve()): typeof fetch {
    return (async (input) => {
        const url = String(input);
        if (url.endsWith("/api/market/v1/meta")) return jsonResponse(META);
        if (url.endsWith("/api/market/v1/me")) {
            await gate;
            return me();
        }
        return jsonResponse({error: "not_found", message: "not found"}, 404);
    }) as typeof fetch;
}

async function mount(fetchImpl: typeof fetch, path = "/", leave: (url: string) => void = () => {}): Promise<StartedMarketSite> {
    mountEl = document.createElement("div");
    document.body.appendChild(mountEl);
    if (!window.matchMedia) {
        window.matchMedia = (() => ({matches: false, media: "", onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false})) as typeof window.matchMedia;
    }
    const history = createMemoryHistory();
    history.replace(path);
    site = startMarketSite({target: mountEl, window, fetch: fetchImpl, history, leave});
    await site.router.isReady();
    return site;
}

const state = (): string | null => mountEl!.querySelector("[data-market-session]")?.getAttribute("data-state") ?? null;

describe("nb-site-market-web 会话与外壳", () => {
    it("首帧先画首页，会话读完之前顶栏的会话格是 loading，读完后是登录按钮", async () => {
        const opened: string[] = [];
        let release = (): void => {};
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        await mount(fetchWith(() => jsonResponse({error: "unauthenticated", message: "no"}, 401), gate), "/", (url) => opened.push(url));
        // 会话的回应被扣着：首页已经画出来，会话格还是 loading。
        expect(mountEl!.querySelector('[data-market-page="home"]')).not.toBeNull();
        expect(state()).toBe("loading");
        release();
        await vi.waitFor(() => expect(state()).toBe("anonymous"));
        mountEl!.querySelector<HTMLButtonElement>("[data-market-login]")!.click();
        expect(opened).toEqual(["/auth/login"]);
    });

    it("登录用户的顶栏有“我的插件”，普通用户没有管理入口", async () => {
        await mount(fetchWith(() => jsonResponse(ME)));
        await vi.waitFor(() => expect(state()).toBe("authenticated"));
        expect(mountEl!.querySelector("[data-market-console]")).not.toBeNull();
        expect(mountEl!.querySelector("[data-market-admin]")).toBeNull();
    });

    it("管理员的顶栏有管理入口", async () => {
        await mount(fetchWith(() => jsonResponse({...ME, user: {...ME.user, role: "admin"}})));
        await vi.waitFor(() => expect(mountEl!.querySelector("[data-market-admin]")).not.toBeNull());
    });

    it("consent_required 保留已登录态：状态行给出前往账号中心的入口，不显示登录按钮", async () => {
        await mount(fetchWith(() => jsonResponse({error: "consent_required", message: "x"}, 403)));
        await vi.waitFor(() => expect(state()).toBe("consent_required"));
        expect(mountEl!.querySelector("[data-market-session-rail]")).not.toBeNull();
        expect(mountEl!.querySelector("[data-market-login]")).toBeNull();
    });

    it("account_banned 显示状态行，不当匿名", async () => {
        await mount(fetchWith(() => jsonResponse({error: "account_banned", message: "x"}, 403)));
        await vi.waitFor(() => expect(state()).toBe("banned"));
        expect(mountEl!.querySelector("[data-market-session-rail]")).not.toBeNull();
        expect(mountEl!.querySelector("[data-market-login]")).toBeNull();
    });

    it("服务不可达不等于已登出：状态是 unavailable，给重试而不是登录", async () => {
        await mount(fetchWith(() => jsonResponse({error: "unavailable", message: "x"}, 503)));
        await vi.waitFor(() => expect(state()).toBe("unavailable"));
        expect(mountEl!.querySelector("[data-market-login]")).toBeNull();
    });

    it("未知地址落到“没有找到”页", async () => {
        await mount(fetchWith(() => jsonResponse({error: "unauthenticated", message: "no"}, 401)), "/no/such/page");
        expect(mountEl!.querySelector("[data-market-not-found]")).not.toBeNull();
    });
});
