import {afterEach, describe, expect, setDefaultTimeout, test} from "bun:test";
import {rmSync} from "node:fs";
import {join} from "node:path";

import {createCosmosEgress} from "cosmos/plugins/network/backend/egress";
import {openCosmosDatabase} from "cosmos/plugins/storage/backend/database";
import {ManualClock} from "cosmos/server/testing/manual-clock";
import {startTestApp} from "cosmos/server/testing/test-app";
import {makeCosmosTempDir} from "cosmos/server/testing/temp-dir";

import {createMediaService, resolveDefaultReferer, sniffRasterImageMime} from "./backend/service";

setDefaultTimeout(30_000);

// 合法的 1x1 PNG 图像字节（用于验证真实魔数与内容类型检查）
const SAMPLE_PNG = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
    0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
    0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
    0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d,
    0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
    0x44, 0xae, 0x42, 0x60, 0x82,
]);

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
});

describe("cosmos.media", () => {
    test("光栅魔数识别与防盗链默认 Referer 映射", () => {
        expect(sniffRasterImageMime(SAMPLE_PNG)).toBe("image/png");
        expect(sniffRasterImageMime(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toBeNull();
        expect(resolveDefaultReferer(new URL("https://i0.hdslb.com/bfs/archive/abc.jpg"))).toBe("https://www.bilibili.com/");
        expect(resolveDefaultReferer(new URL("https://pbs.twimg.com/media/xyz.jpg"))).toBe("https://x.com/");
        expect(resolveDefaultReferer(new URL("https://cdn.example.net/cover.png"))).toBeNull();
    });

    test("受控入库支持防盗链 Referer、URL/SHA 去重，严格拦截 SSRF、内网重定向、SVG 与超大响应", async () => {
        const requests: Array<{path: string; referer: string | null}> = [];
        const internalHits: string[] = [];

        const internalServer = Bun.serve({
            hostname: "127.0.0.2",
            port: 0,
            fetch(req) {
                internalHits.push(new URL(req.url).pathname);
                return new Response(SAMPLE_PNG, {headers: {"content-type": "image/png"}});
            },
        });
        const externalServer = Bun.serve({
            hostname: "127.0.0.1",
            port: 0,
            fetch(req) {
                const url = new URL(req.url);
                requests.push({path: url.pathname, referer: req.headers.get("referer")});
                if (url.pathname === "/bili-cover.png") {
                    if (req.headers.get("referer") !== "https://www.bilibili.com/") {
                        return new Response("Forbidden", {status: 403});
                    }
                    return new Response(SAMPLE_PNG, {headers: {"content-type": "image/png"}});
                }
                if (url.pathname === "/svg.svg") {
                    return new Response("<svg><script>alert(1)</script></svg>", {headers: {"content-type": "image/svg+xml"}});
                }
                if (url.pathname === "/fake-png.png") {
                    return new Response("<html>not a png</html>", {headers: {"content-type": "image/png"}});
                }
                if (url.pathname === "/huge.png") {
                    const big = new Uint8Array(4096);
                    big.set(SAMPLE_PNG, 0);
                    return new Response(big, {headers: {"content-type": "image/png"}});
                }
                if (url.pathname === "/redirect-internal") {
                    return new Response("", {
                        status: 302,
                        headers: {location: `http://127.0.0.2:${String(internalServer.port)}/secret.png`},
                    });
                }
                if (url.pathname === "/loop") {
                    return new Response("", {status: 302, headers: {location: "/loop"}});
                }
                return new Response("Not Found", {status: 404});
            },
        });
        cleanups.push(() => externalServer.stop(true), () => internalServer.stop(true));

        const dir = makeCosmosTempDir("cosmos-media-");
        cleanups.push(() => rmSync(dir, {recursive: true, force: true}));
        const storage = openCosmosDatabase({dbPath: join(dir, "cosmos.sqlite")});
        cleanups.push(() => storage.close());
        const clock = new ManualClock(Date.parse("2026-12-17T08:00:00.000Z"));
        const network = createCosmosEgress({setting: () => ({mode: "direct"}), startupEnv: {}, platform: process.platform});

        // 注入主机分类器：127.0.0.2 视为内网，127.0.0.1 视为外网图床
        const media = createMediaService({
            storage,
            network,
            cacheDir: join(dir, "media-cache"),
            clock,
            maxBytes: 1024,
            isInternalHost: (host) => host === "127.0.0.2" || host === "169.254.169.254" || host === "10.0.0.1",
        });

        const baseUrl = `http://127.0.0.1:${String(externalServer.port)}`;

        // 1. 无 B 站 Referer 被防盗链 403 拒绝；带 B 站 Referer 正常入库并可读取
        const denied = await media.ingestImage({url: `${baseUrl}/bili-cover.png`});
        expect(denied).toMatchObject({ok: false, code: "http_error"});

        const ingested = await media.ingestImage({
            url: `${baseUrl}/bili-cover.png`,
            referer: "https://www.bilibili.com/",
            kind: "cover",
        });
        expect(ingested.ok).toBe(true);
        if (!ingested.ok) return;
        expect(ingested.cached).toBe(false);
        expect(ingested.media.url).toBe(`/api/cosmos.media/assets/${ingested.media.id}`);

        // 再次抓取同一 URL 直接走本地缓存，不发二次网络请求
        const reqCountBefore = requests.length;
        const cached = await media.ingestImage({url: `${baseUrl}/bili-cover.png`, referer: "https://www.bilibili.com/"});
        expect(cached).toMatchObject({ok: true, cached: true});
        expect(requests.length).toBe(reqCountBefore);

        const asset = media.readAsset(ingested.media.id);
        expect(asset?.mimeType).toBe("image/png");
        expect(asset?.bytes).toEqual(SAMPLE_PNG);

        // 2. SSRF 防线：直连内网/元数据 IP 与外网 302 跳内网一律拦截
        expect(await media.ingestImage({url: `http://127.0.0.2:${String(internalServer.port)}/secret.png`}))
            .toMatchObject({ok: false, code: "ssrf_blocked"});
        expect(await media.ingestImage({url: "http://169.254.169.254/latest/meta-data/"}))
            .toMatchObject({ok: false, code: "ssrf_blocked"});
        expect(await media.ingestImage({url: `${baseUrl}/redirect-internal`}))
            .toMatchObject({ok: false, code: "ssrf_blocked"});
        expect(internalHits).toEqual([]);

        // 3. 协议、重定向环、SVG、伪装 PNG 与超限大小均拒绝
        expect(await media.ingestImage({url: "file:///etc/passwd"})).toMatchObject({ok: false, code: "invalid_url"});
        expect(await media.ingestImage({url: `${baseUrl}/loop`})).toMatchObject({ok: false, code: "too_many_redirects"});
        expect(await media.ingestImage({url: `${baseUrl}/svg.svg`})).toMatchObject({ok: false, code: "unsupported_media"});
        expect(await media.ingestImage({url: `${baseUrl}/fake-png.png`})).toMatchObject({ok: false, code: "unsupported_media"});
        expect(await media.ingestImage({url: `${baseUrl}/huge.png`})).toMatchObject({ok: false, code: "too_large"});
    });

    test("HTTP 路由仅按库内 mediaId 提供只读本地缓存，绝不开放任意 URL 代理", async () => {
        const app = await startTestApp();
        cleanups.push(() => app.stop());

        const missing = await fetch(`${app.baseUrl}/api/cosmos.media/assets/med_nonexistent123`);
        expect(missing.status).toBe(404);

        const traversal = await fetch(`${app.baseUrl}/api/cosmos.media/assets/..%2Fcosmos.sqlite`);
        expect(traversal.status).toBe(404);

        const noOpenProxy = await fetch(`${app.baseUrl}/api/cosmos.media/proxy?url=http://127.0.0.1:4600/`);
        expect(noOpenProxy.status).toBe(404);
    });
});
