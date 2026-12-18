import {createServer as createHttpServer} from "node:http";
import {connect as netConnect, createServer as createNetServer} from "node:net";
import type {AddressInfo} from "node:net";

import {afterEach, describe, expect, test} from "bun:test";

import {startTestApp} from "cosmos/server/testing/test-app";
import type {CosmosNetworkConfigView, CosmosNetworkTestResult} from "./shared/contracts";
import {createCosmosEgress} from "./backend/egress";

const cleanups: Array<() => void | Promise<void>> = [];

afterEach(async () => {
    while (cleanups.length > 0) {
        await cleanups.pop()!();
    }
});

/** 启动一个支持 RFC 1929 用户名密码认证的最小真实本机 SOCKS5 代理服务器，用于验证真实隧道。 */
async function startFakeSocks5Proxy(expectedUser: string, expectedPass: string): Promise<{
    readonly port: number;
    readonly connections: Array<{readonly host: string; readonly port: number; readonly user: string}>;
    stop(): Promise<void>;
}> {
    const connections: Array<{readonly host: string; readonly port: number; readonly user: string}> = [];
    const server = createNetServer((client) => {
        let stage: "greeting" | "auth" | "connect" | "pipe" = "greeting";
        let buf = Buffer.alloc(0);
        let authedUser = "";

        const handle = (): void => {
            if (stage === "greeting") {
                if (buf.length < 2) return;
                const nMethods = buf[1]!;
                if (buf.length < 2 + nMethods) return;
                const methods = buf.subarray(2, 2 + nMethods);
                buf = buf.subarray(2 + nMethods);
                if (!methods.includes(0x02)) {
                    client.end(Buffer.from([0x05, 0xff]));
                    return;
                }
                client.write(Buffer.from([0x05, 0x02]));
                stage = "auth";
            }
            if (stage === "auth") {
                if (buf.length < 2) return;
                const uLen = buf[1]!;
                if (buf.length < 2 + uLen + 1) return;
                const pLen = buf[2 + uLen]!;
                if (buf.length < 2 + uLen + 1 + pLen) return;
                const user = buf.subarray(2, 2 + uLen).toString("utf8");
                const pass = buf.subarray(3 + uLen, 3 + uLen + pLen).toString("utf8");
                buf = buf.subarray(3 + uLen + pLen);
                if (user !== expectedUser || pass !== expectedPass) {
                    client.end(Buffer.from([0x01, 0x01]));
                    return;
                }
                authedUser = user;
                client.write(Buffer.from([0x01, 0x00]));
                stage = "connect";
            }
            if (stage === "connect") {
                if (buf.length < 5) return;
                const atyp = buf[3]!;
                if (atyp !== 0x03) {
                    client.end(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
                    return;
                }
                const dLen = buf[4]!;
                if (buf.length < 5 + dLen + 2) return;
                const host = buf.subarray(5, 5 + dLen).toString("utf8");
                const port = buf.readUInt16BE(5 + dLen);
                const leftover = buf.subarray(5 + dLen + 2);
                buf = Buffer.alloc(0);
                stage = "pipe";
                connections.push({host, port, user: authedUser});

                // 隧道目标重定向到本机 127.0.0.1:<port> 以避免任何外网流量
                const upstream = netConnect({host: "127.0.0.1", port});
                upstream.once("connect", () => {
                    client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
                    if (leftover.length > 0) upstream.write(leftover);
                    client.pipe(upstream);
                    upstream.pipe(client);
                });
                upstream.on("error", () => {
                    client.destroy();
                });
                client.on("error", () => {
                    upstream.destroy();
                });
            }
        };

        client.on("data", (chunk: Buffer) => {
            if (stage === "pipe") return;
            buf = Buffer.concat([buf, chunk]);
            handle();
        });
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const port = (server.address() as AddressInfo).port;
    return {
        port,
        connections,
        stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
    };
}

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

    test("全局与分渠道代理配置：凭据仅加密存 SecretStore、永不回显密码，支持分渠道分流与回环铁律", async () => {
        const app = await startTestApp({
            env: {HTTPS_PROXY: "http://198.51.100.2:8080"},
        });
        cleanups.push(() => app.stop());

        // 默认检测到进程环境变量代理
        const initial = await app.api<CosmosNetworkConfigView>("cosmos.network", "GET", "/config");
        expect(initial.status).toBe(200);
        expect(initial.body.global.mode).toBe("system");
        expect(initial.body.env.detected).toBe(true);
        expect(initial.body.env.origin).toBe("http://198.51.100.2:8080");

        const globalSecret = "super_global_proxy_pass_999";
        const xSecret = "super_x_proxy_pass_888";

        const updated = await app.api<CosmosNetworkConfigView>("cosmos.network", "PUT", "/config", {
            global: {
                mode: "custom",
                protocol: "http",
                host: "198.51.100.50",
                port: 7890,
                username: "cosmos-user",
                password: globalSecret,
            },
            channels: {
                bilibili: {policy: "direct"},
                x: {
                    policy: "custom",
                    protocol: "socks5",
                    host: "198.51.100.60",
                    port: 1080,
                    username: "x-user",
                    password: xSecret,
                },
                rss: {policy: "global"},
                media: {policy: "direct"},
            },
        });
        expect(updated.status).toBe(200);
        expect(updated.body.global.mode).toBe("custom");
        expect(updated.body.global.hasCredentials).toBe(true);
        expect(updated.body.channels.bilibili.policy).toBe("direct");
        expect(updated.body.channels.x.policy).toBe("custom");
        expect(updated.body.channels.x.protocol).toBe("socks5");
        expect(updated.body.channels.x.hasCredentials).toBe(true);

        // 响应与整个状态根文件绝不包含明文密码（仅存在加密后的 SecretStore 信封内）
        const responseJson = JSON.stringify(updated.body);
        expect(responseJson).not.toContain(globalSecret);
        expect(responseJson).not.toContain(xSecret);
        expect(app.filesContaining(globalSecret)).toEqual([]);
        expect(app.filesContaining(xSecret)).toEqual([]);

        // 清除全局代理凭据后 hasCredentials 复位
        const cleared = await app.api<CosmosNetworkConfigView>("cosmos.network", "PUT", "/config", {
            global: {clearCredentials: true},
        });
        expect(cleared.status).toBe(200);
        expect(cleared.body.global.hasCredentials).toBe(false);
    });

    test("SOCKS5 代理隧道支持 RFC 1929 账密认证并经真实本地代理完成出口测速", async () => {
        const targetServer = createHttpServer((_req, res) => {
            res.writeHead(200, {"content-type": "text/plain"});
            res.end("socks-ok");
        });
        await new Promise<void>((resolve) => targetServer.listen(0, "127.0.0.1", () => resolve()));
        cleanups.push(() => new Promise<void>((resolve) => targetServer.close(() => resolve())));
        const targetPort = (targetServer.address() as AddressInfo).port;

        const socks = await startFakeSocks5Proxy("alice", "s3cr3t");
        cleanups.push(() => socks.stop());

        const secretsMap = new Map<string, string>();
        const settingsMap = new Map<string, unknown>();
        const egress = createCosmosEgress({
            setting: () => ({mode: "system", url: null}),
            settings: {
                filePath: "",
                snapshot: () => Object.fromEntries(settingsMap),
                get: <T>(key: string, fallback: T): T => (settingsMap.has(key) ? (settingsMap.get(key) as T) : fallback),
                raw: (key: string) => settingsMap.get(key),
                set: async (key: string, value: unknown) => {
                    settingsMap.set(key, value);
                    return {ok: true as const};
                },
                remove: async (key: string) => {
                    settingsMap.delete(key);
                    return {ok: true as const};
                },
                onDidChange: () => () => undefined,
            },
            secrets: {
                verifyConfiguration: async () => ({source: "local_file", keyId: "k1", keyFilePath: null}),
                put: async (ref, val) => void secretsMap.set(ref, val),
                read: async (ref) => secretsMap.get(ref) ?? null,
                has: async (ref) => secretsMap.has(ref),
                delete: async (ref) => secretsMap.delete(ref),
                listRefs: async () => [...secretsMap.keys()],
            },
            startupEnv: {},
            platform: "linux",
            testTargets: {
                x: `http://tunnel-test.example:${String(targetPort)}/ping`,
            },
        });

        await egress.updateConfig({
            channels: {
                x: {
                    policy: "custom",
                    protocol: "socks5",
                    host: "127.0.0.1",
                    port: socks.port,
                    username: "alice",
                    password: "s3cr3t",
                },
            },
        });

        // 即使 X 渠道配置了独立 SOCKS5 代理，发往 127.0.0.1 的请求仍强制直连
        const loopbackRoute = await egress.routeForChannel("x")(new URL("http://127.0.0.1:3000/llbot"));
        expect(loopbackRoute).toEqual({ok: true, proxy: false});

        // 外域请求走 SOCKS5 隧道并携带加密认证凭据，响应 200 且代理 origin 已脱敏
        const probe: CosmosNetworkTestResult = await egress.testConnectivity({channel: "x"});
        expect(probe.ok).toBe(true);
        expect(probe.status).toBe(200);
        expect(probe.route).toBe("proxy");
        expect(probe.proxyOrigin).toBe(`socks5://127.0.0.1:${String(socks.port)}`);
        expect(probe.proxyOrigin).not.toContain("s3cr3t");
        expect(socks.connections).toEqual([{host: "tunnel-test.example", port: targetPort, user: "alice"}]);
    });
});
