import {describe, expect, test} from "bun:test";

import {createCosmosEgress} from "./backend/egress";

describe("cosmos.network", () => {
    test("配置自定义代理或环境变量代理时，127.0.0.1 / localhost / ::1 始终强制绕过代理直连", async () => {
        const egress = createCosmosEgress({
            setting: () => ({mode: "custom", url: "http://198.51.100.10:7890"}),
            startupEnv: {
                HTTP_PROXY: "http://198.51.100.10:7890",
                HTTPS_PROXY: "http://198.51.100.10:7890",
            },
            platform: "linux",
        });

        const route = egress.routeFor();
        for (const loopbackUrl of [
            "http://127.0.0.1:3000/get_login_info",
            "http://localhost:3000/send_group_msg",
            "http://[::1]:3000/get_group_list",
        ]) {
            const decision = await route(new URL(loopbackUrl));
            expect(decision).toEqual({ok: true, proxy: false});
            const summary = await egress.describe(new URL(loopbackUrl));
            expect(summary.route).toBe("bypassed");
            expect(summary.source).toEqual({kind: "local"});
        }

        // 外网目标正常走配置的代理
        const externalDecision = await route(new URL("https://example.com/feed.xml"));
        expect(externalDecision).toEqual({ok: true, proxy: "http://198.51.100.10:7890/"});
    });

    test("fetchFor 对本地 QQ LLBot 地址显式传递 proxy: false，对外网地址传递代理地址", async () => {
        const captured: Array<{url: string; proxy: unknown}> = [];
        const fakeFetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
            const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
            captured.push({url, proxy: (init as {proxy?: unknown} | undefined)?.proxy});
            return new Response("ok", {status: 200});
        }) as unknown as typeof fetch;

        const egress = createCosmosEgress({
            setting: () => ({mode: "custom", url: "http://198.51.100.10:7890"}),
            startupEnv: {},
            platform: "linux",
            fetch: fakeFetch,
        });

        const fetchFn = egress.fetchFor();
        await fetchFn("http://127.0.0.1:3000/get_status");
        await fetchFn("https://rss.example.org/atom.xml");

        expect(captured).toEqual([
            {url: "http://127.0.0.1:3000/get_status", proxy: false},
            {url: "https://rss.example.org/atom.xml", proxy: "http://198.51.100.10:7890/"},
        ]);
    });
});
