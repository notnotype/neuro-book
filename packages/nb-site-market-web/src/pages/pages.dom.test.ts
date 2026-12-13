import {afterEach, describe, expect, it, vi} from "vitest";
import {createMemoryHistory} from "vue-router";

import {startMarketSite, type StartedMarketSite} from "../site";

const META = {siteUrl: "https://neurobook.net", accountUrl: "https://account.neurobook.net", termsUrl: "https://account.neurobook.net/terms", privacyUrl: "https://account.neurobook.net/privacy", marketUrl: "https://market.neurobook.net"};

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json; charset=utf-8", ...headers}});
}

function plugin(id: string, patch: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id, publisher: id.split(".")[0], displayName: `插件 ${id}`, description: "一句话说明", categories: ["writing"], keywords: ["大纲"], license: "MIT",
        repository: "https://github.com/acme/demo", version: "1.0.0", engines: ">=0.9.0", hostFeatures: [],
        contributes: {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0},
        firstIncludedAt: "2026-08-02T12:00:00.000Z", updatedAt: "2026-11-01T12:00:00.000Z", ...patch,
    };
}

const version = {version: "1.0.0", state: "included", engines: ">=0.9.0", hostFeatures: [], contributes: {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0}, sha256: "a".repeat(64), size: 2048, includedAt: "2026-11-01T12:00:00.000Z", source: "acme/demo", bans: []};

type Handler = (url: URL) => Response | Promise<Response>;

let site: StartedMarketSite | null = null;
let mountEl: HTMLElement | null = null;

afterEach(() => {
    site?.unmount();
    site = null;
    mountEl?.remove();
    mountEl = null;
    localStorage.clear();
});

const seen: string[] = [];

async function mount(path: string, catalog: Handler): Promise<void> {
    seen.length = 0;
    mountEl = document.createElement("div");
    document.body.appendChild(mountEl);
    if (!window.matchMedia) {
        window.matchMedia = (() => ({matches: false, media: "", onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false})) as typeof window.matchMedia;
    }
    const fetchImpl = (async (input) => {
        const url = new URL(String(input), "http://localhost");
        if (url.pathname.endsWith("/meta")) return json(META);
        if (url.pathname.endsWith("/me")) return json({error: "unauthenticated", message: "no"}, 401);
        seen.push(`${url.pathname}${url.search}`);
        return catalog(url);
    }) as typeof fetch;
    const history = createMemoryHistory();
    history.replace(path);
    site = startMarketSite({target: mountEl, window, fetch: fetchImpl, history, leave: () => {}});
    await site.router.isReady();
}

const q = <T extends Element = HTMLElement>(selector: string): T | null => mountEl!.querySelector<T>(selector);

describe("市场公开页", () => {
    it("首页：骨架先占位，精选失败按空处理，分类与最近更新照常显示", async () => {
        await mount("/", (url) => {
            if (url.pathname.endsWith("/catalog/featured")) return json({error: "unavailable", message: "x"}, 503);
            if (url.pathname.endsWith("/catalog/categories")) return json({items: [{id: "writing", count: 1}]});
            return json({items: [plugin("acme.demo")], total: 1, page: 1, pageSize: 6});
        });
        expect(q('[data-block="hero"]')?.getAttribute("data-state")).toBe("loading");
        await vi.waitFor(() => expect(q('[data-block="hero"]')?.getAttribute("data-state")).toBe("ready"));
        expect(q("[data-featured-item]")).toBeNull();
        await vi.waitFor(() => expect(q('[data-plugin-card="acme.demo"]')).not.toBeNull());
        expect(q("[data-category-tile]")).not.toBeNull();
    });

    it("详情：可安装时给 nbook:// 唤起链接与来源写法；被封时按钮不可点并说明原因", async () => {
        const detail = (installable: boolean): Handler => () => json({...plugin("acme.demo"), install: "official:acme.demo", installable, versionsTotal: 1, versions: [version]});
        await mount("/plugins/acme/demo", detail(true));
        await vi.waitFor(() => expect(q("[data-install-button]")).not.toBeNull());
        expect(q("[data-install-button]")!.getAttribute("href")).toBe(`nbook://install?source=${encodeURIComponent("official:acme.demo")}`);
        expect(q("[data-install-source]")!.textContent).toBe("official:acme.demo");
        expect(q("[data-install-blocked]")).toBeNull();
        site!.unmount();
        mountEl!.remove();
        await mount("/plugins/acme/demo", detail(false));
        await vi.waitFor(() => expect(q("[data-install-blocked]")).not.toBeNull());
        expect(q("[data-install-button]")!.hasAttribute("href")).toBe(false);
    });

    it("详情：不存在的插件显示未找到页", async () => {
        await mount("/plugins/acme/none", () => json({error: "not_found", message: "x"}, 404));
        await vi.waitFor(() => expect(q("[data-market-not-found]")).not.toBeNull());
    });

    it("列表：rate_limited 时保留提示与重试倒计时，旧结果不清空", async () => {
        let calls = 0;
        await mount("/plugins", () => {
            calls += 1;
            if (calls === 1) return json({items: [plugin("acme.demo")], total: 1, page: 1, pageSize: 24});
            return json({error: "rate_limited", message: "x"}, 429, {"Retry-After": "9"});
        });
        await vi.waitFor(() => expect(q('[data-plugin-card="acme.demo"]')).not.toBeNull());
        const input = q<HTMLInputElement>('[data-filter="q"] input') ?? q<HTMLInputElement>('input[data-filter="q"]');
        input!.value = "大纲";
        input!.dispatchEvent(new Event("input", {bubbles: true}));
        q<HTMLButtonElement>("[data-filter-submit]")!.click();
        await vi.waitFor(() => expect(q("[data-block-error]")).not.toBeNull());
        expect(q('[data-plugin-card="acme.demo"]')).not.toBeNull();
        expect(q("[data-retry]")!.getAttribute("data-retry-after")).toBe("9");
    });
});

describe("离开页面", () => {
    const catalog = (url: URL): Response => {
        if (url.pathname.endsWith("/catalog/categories")) return json({items: [{id: "writing", count: 1}]});
        if (/\/catalog\/publishers\//u.test(url.pathname)) return json({items: [plugin("acme.demo")], total: 1, page: 1, pageSize: 24, publisher: {name: "acme", since: "2026-08-02T12:00:00.000Z"}});
        if (/\/catalog\/plugins\/[^/]+$/u.test(url.pathname)) return json({...plugin("acme.demo"), versions: [version], versionsTotal: 1, installable: true, bans: []});
        return json({items: [plugin("acme.demo")], total: 1, page: 1, pageSize: 24});
    };

    it("从列表页走到别的页不再读目录列表（不带着别的页的查询串多发一条）", async () => {
        await mount("/plugins?q=abc&category=writing", catalog);
        await vi.waitFor(() => expect(q("[data-plugin-card]")).not.toBeNull());
        seen.length = 0;
        await site!.router.push("/categories");
        // 新页画出来、换页过渡落定之后，旧页的监听才算没有再触发的机会。
        await vi.waitFor(() => expect(q("[data-market-page='categories']")).not.toBeNull());
        await vi.waitFor(() => expect(q("[data-nb-site-transitioning]")).toBeNull());
        expect(seen.filter((path) => path.includes("/catalog/plugins?"))).toEqual([]);
    });

    it("从作者页进插件详情不会拿插件名去读作者", async () => {
        await mount("/publishers/acme", catalog);
        await vi.waitFor(() => expect(q("[data-plugin-card]")).not.toBeNull());
        seen.length = 0;
        await site!.router.push("/plugins/acme/demo");
        await vi.waitFor(() => expect(q("[data-market-page='plugin-detail']")).not.toBeNull());
        await vi.waitFor(() => expect(q("[data-nb-site-transitioning]")).toBeNull());
        expect(seen.filter((path) => path.includes("/catalog/publishers/"))).toEqual([]);
    });
});
