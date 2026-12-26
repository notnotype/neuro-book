import {afterEach, describe, expect, it} from "bun:test";
import {mkdirSync, writeFileSync} from "node:fs";
import {rm} from "node:fs/promises";
import {createServer} from "node:net";
import {join} from "node:path";
import {gzipSync} from "node:zlib";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {CdpBrowserManager} from "../cdp/client";
import type {CdpSocketLike, SpawnedBrowserHandle} from "../cdp/client";
import {discoverLocalBrowserExecutable, validateLoopbackCdpEndpoint} from "../cdp/endpoint";
import type {FetchedBoardPayload} from "../contracts";
import {isRadarError} from "../errors";
import {parseManualSnapshot, previewManualSnapshot} from "../manual/parser";
import {createManualRadarClock} from "../testing/font-fixtures";
import {DirectHttpClient, parseRawHttp1Response} from "./client";
import {evaluateBoardQuality} from "./drift";

const tempDirs: string[] = [];

afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
        await rm(dir, {recursive: true, force: true});
    }
});

describe("直连限速传输、代理一致性、结构漂移熔断、双轨 Chrome CDP 与 Mode C 预演契约（Spec radar.data-layer）", () => {
    it("同主机礼貌限速、AbortSignal 取消排队请求与 tolerant-tls 代理不一致 fail-closed（proxy-unsupported）", async () => {
        const clock = createManualRadarClock();
        const timestamps: number[] = [];
        const client = new DirectHttpClient({
            clock,
            minIntervalMs: 800,
            fetch: (async () => {
                timestamps.push(clock.now());
                return new Response(JSON.stringify({ok: true}), {status: 200});
            }) as unknown as typeof fetch,
        });

        const r1 = await client.getJson("https://fanqienovel.com/api/a");
        const r2 = await client.getJson("https://fanqienovel.com/api/b");
        expect(r1.ok).toBe(true);
        expect(r2.ok).toBe(true);
        expect(timestamps).toHaveLength(2);
        expect(timestamps[1]! - timestamps[0]!).toBeGreaterThanOrEqual(800);

        const controller = new AbortController();
        controller.abort();
        const cancelled = await client.getText("https://fanqienovel.com/api/c", {signal: controller.signal});
        expect(cancelled).toEqual({
            ok: false,
            kind: "cancelled",
            status: null,
            message: "request cancelled before dispatch",
        });

        // 配置了 socks5:// 代理时，tolerant-tls 不支持 SOCKS5 隧道，严禁绕过代理裸连，必须以 proxy-unsupported fail-closed
        const proxiedClient = new DirectHttpClient({
            clock,
            minIntervalMs: 0,
            getProxyRoute: () => ({ok: true, proxy: "socks5://127.0.0.1:1080"}),
        });
        const tlsBlocked = await proxiedClient.getText("https://www.qimao.com/paihang/boy/hot/date/", {
            transport: "tolerant-tls",
        });
        expect(tlsBlocked.ok).toBe(false);
        if (!tlsBlocked.ok) {
            expect(tlsBlocked.kind).toBe("proxy-unsupported");
        }
    });

    it("HTTP 202 WAF 挑战壳立即识别不盲目重试，RFC 7230 折行响应头加 chunked + gzip 正确解包", async () => {
        let callCount = 0;
        const client = new DirectHttpClient({
            clock: createManualRadarClock(),
            minIntervalMs: 0,
            maxRetries: 3,
            fetch: (async () => {
                callCount += 1;
                return new Response("<html><script src='/C2WF946J0/probe.js?v=1'></script></html>", {status: 202});
            }) as unknown as typeof fetch,
        });

        const res = await client.getText("https://www.qidian.com/all/action0-size1-update1/");
        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.kind).toBe("challenge");
        expect(callCount).toBe(1);

        const bodyGz = gzipSync(Buffer.from("<html><title>七猫大热榜</title></html>", "utf8"));
        const chunkHex = bodyGz.byteLength.toString(16);
        const rawHeader =
            "HTTP/1.1 200 OK\r\n" +
            "Content-Type: text/html; charset=utf-8\r\n" +
            "Content-Security-Policy: default-src 'self';\r\n" +
            " \tscript-src 'self' https://cdn.qimao.com\r\n" +
            "Transfer-Encoding: chunked\r\n" +
            "Content-Encoding: gzip\r\n\r\n";
        const rawResponse = Buffer.concat([
            Buffer.from(rawHeader, "latin1"),
            Buffer.from(`${chunkHex}\r\n`, "latin1"),
            bodyGz,
            Buffer.from("\r\n0\r\n\r\n", "latin1"),
        ]);

        const parsed = parseRawHttp1Response(new Uint8Array(rawResponse));
        expect(parsed.status).toBe(200);
        expect(parsed.headers["content-security-policy"]).toContain("https://cdn.qimao.com");
        expect(new TextDecoder().decode(parsed.body)).toBe("<html><title>七猫大热榜</title></html>");
    });

    it("结构漂移熔断：空列表、核心字段非空率低于 50% 或跨期混采报 schema-drift，而合法空分类榜放行", () => {
        expect(evaluateBoardQuality([])).toMatchObject({ok: false, code: "schema-drift"});

        const parsed = parseManualSnapshot({
            platform: "qidian",
            boardId: "qidian:yuepiao",
            snapshotDate: "2026-12-26",
            rawContent: JSON.stringify([
                {bookId: "1", title: "第一本书", category: "仙侠", rankValue: 5000},
                {bookId: "2", title: "第二本书", category: "", rankValue: 4000},
                {bookId: "3", title: "第三本书", category: "", rankValue: 3000},
            ]),
        });
        const drift = evaluateBoardQuality(parsed.entries, {requireCategory: true});
        expect(drift.ok).toBe(false);
        if (!drift.ok) expect(drift.code).toBe("schema-drift");

        const explicitEmpty: FetchedBoardPayload = {
            boardId: "fanqie:niche_empty",
            platform: "fanqie",
            snapshotDate: "2026-12-26",
            isExplicitEmptyCategory: true,
            entries: [],
        };
        expect(evaluateBoardQuality(explicitEmpty).ok).toBe(true);

        const mixedPeriod: FetchedBoardPayload = {
            ...parsed,
            mixedSourcePeriods: true,
        };
        expect(evaluateBoardQuality(mixedPeriod)).toMatchObject({ok: false, code: "schema-drift"});
    });

    it("CDP 端点强制校验 127.0.0.1/localhost 回环地址与三平台浏览器路径探测", () => {
        expect(validateLoopbackCdpEndpoint(9222).httpBaseUrl).toBe("http://127.0.0.1:9222");
        expect(validateLoopbackCdpEndpoint("ws://localhost:9333/devtools/browser/abc").host).toBe("localhost");

        for (const unsafe of ["http://0.0.0.0:9222", "http://192.168.1.50:9222", "https://remote.example.com:9222", "http://user:pass@127.0.0.1:9222", 70000]) {
            let caught: unknown = null;
            try {
                validateLoopbackCdpEndpoint(unsafe as string | number);
            } catch (err) {
                caught = err;
            }
            expect(isRadarError(caught, "invalid-endpoint")).toBe(true);
        }

        const winExe = discoverLocalBrowserExecutable({
            platform: "win32",
            env: {PROGRAMFILES: "C:\\Program Files"},
            exists: (p) => p.includes("Edge"),
        });
        expect(winExe).toContain("msedge.exe");

        const macExe = discoverLocalBrowserExecutable({
            platform: "darwin",
            env: {},
            exists: (p) => p === "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        });
        expect(macExe).toBe("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
    });

    it("双轨 CDP：--remote-debugging-port=0 经 DevToolsActivePort 避开被占端口，external_attach 强制用户归属确认，无人值守 0s 跳过验证码", async () => {
        const tmp = await createTestTmpRoot("nb-radar", "cdp-dual-track");
        tempDirs.push(tmp);
        const clock = createManualRadarClock();

        // 占用一个真实回环端口模拟用户机器已有其它调试进程占着端口
        const blocker = createServer();
        await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", () => resolve()));

        const createSimpleSocket = (options?: {readonly captchaAlways?: boolean}): {
            readonly socket: CdpSocketLike;
            readonly sentMethods: Array<{readonly method: string; readonly params: Record<string, unknown>}>;
        } => {
            const sentMethods: Array<{readonly method: string; readonly params: Record<string, unknown>}> = [];
            let evalCount = 0;
            const listeners = new Map<string, Array<(event: {readonly data?: unknown}) => void>>();
            const emit = (type: string, data?: unknown): void => {
                for (const fn of listeners.get(type) ?? []) fn({data});
            };
            queueMicrotask(() => emit("open"));
            return {
                sentMethods,
                socket: {
                    addEventListener(type, listener) {
                        listeners.set(type, [...(listeners.get(type) ?? []), listener]);
                    },
                    close() {
                        emit("close");
                    },
                    send(raw: string) {
                        const req = JSON.parse(raw) as {readonly id: number; readonly method: string; readonly params: Record<string, unknown>};
                        sentMethods.push({method: req.method, params: req.params});
                        let result: Record<string, unknown> = {};
                        if (req.method === "Target.createTarget") {
                            result = {targetId: "tab_bg_1"};
                        } else if (req.method === "Target.attachToTarget") {
                            result = {sessionId: "sess_1"};
                        } else if (req.method === "Runtime.evaluate") {
                            const expr = String(req.params.expression ?? "");
                            if (expr === "document.readyState") {
                                result = {result: {type: "string", value: "complete"}};
                            } else if (expr.includes("captcha")) {
                                evalCount += 1;
                                const blocked = options?.captchaAlways === true ? true : evalCount === 1;
                                result = {
                                    result: {
                                        type: "string",
                                        value: JSON.stringify({blocked, reason: blocked ? "安全验证" : ""}),
                                    },
                                };
                            } else {
                                result = {result: {type: "string", value: JSON.stringify({books: ["101", "102"]})}};
                            }
                        }
                        queueMicrotask(() => emit("message", JSON.stringify({id: req.id, result})));
                    },
                },
            };
        };

        try {
            // 1. managed_dynamic 轨：核对传入 --remote-debugging-port=0 且读取 <chrome-profile>/DevToolsActivePort
            let spawnedArgs: readonly string[] = [];
            let connectedWsUrl = "";
            const managedMgr = new CdpBrowserManager({
                radarDir: join(tmp, "managed"),
                autoLaunch: true,
                clock,
                discoverExecutable: () => "/usr/bin/google-chrome",
                spawnBrowser: (_exe, args, profileDir): SpawnedBrowserHandle => {
                    spawnedArgs = args;
                    mkdirSync(profileDir, {recursive: true});
                    writeFileSync(join(profileDir, "DevToolsActivePort"), "54123\n/devtools/browser/dynamic-uuid\n", "utf8");
                    let alive = true;
                    return {
                        pid: 4242,
                        isAlive: () => alive,
                        kill: () => {
                            alive = false;
                        },
                    };
                },
                fetch: (async () => new Response("skip", {status: 404})) as unknown as typeof fetch,
                createWebSocket: (wsUrl) => {
                    connectedWsUrl = wsUrl;
                    return createSimpleSocket().socket;
                },
            });

            const res = await managedMgr.withPage(
                "https://www.qidian.com/all/",
                (page) => page.evaluateJson<{readonly books: readonly string[]}>("extractBooks()"),
                {captchaPollIntervalMs: 200, captchaTimeoutMs: 2000},
            );
            expect(res.books).toEqual(["101", "102"]);
            expect(spawnedArgs).toContain("--remote-debugging-port=0");
            expect(spawnedArgs).toContain("--remote-debugging-address=127.0.0.1");
            expect(connectedWsUrl).toBe("ws://127.0.0.1:54123/devtools/browser/dynamic-uuid");

            // 无人值守模式遇验证码 0s 立即抛 captcha-timeout 且绝不发送 Target.activateTarget
            const unattendedSentMethods: Array<{readonly method: string; readonly params: Record<string, unknown>}> = [];
            const unattendedMgr = new CdpBrowserManager({
                radarDir: join(tmp, "unattended"),
                endpoint: 9222,
                clock,
                fetch: (async () =>
                    new Response(
                        JSON.stringify({Browser: "Chrome/128.0", webSocketDebuggerUrl: "ws://127.0.0.1:9222/devtools/browser/u"}),
                        {status: 200},
                    )) as unknown as typeof fetch,
                createWebSocket: () => {
                    const created = createSimpleSocket({captchaAlways: true});
                    return {
                        ...created.socket,
                        send(raw: string) {
                            unattendedSentMethods.push(JSON.parse(raw) as {readonly method: string; readonly params: Record<string, unknown>});
                            created.socket.send(raw);
                        },
                    };
                },
            });
            const t0 = clock.now();
            let unattendedErr: unknown = null;
            try {
                await unattendedMgr.withPage("https://www.qidian.com/all/", async () => "never", {unattended: true});
            } catch (err) {
                unattendedErr = err;
            }
            expect(isRadarError(unattendedErr, "captcha-timeout")).toBe(true);
            expect(clock.now() - t0).toBe(0);
            expect(unattendedSentMethods.some((m) => m.method === "Target.activateTarget")).toBe(false);

            // 2. external_attach 轨：开启 requireExternalConfirmation 时未确认前报 cdp-unconfirmed-target，确认后放行
            const externalMgr = new CdpBrowserManager({
                radarDir: join(tmp, "external"),
                endpoint: 9333,
                requireExternalConfirmation: true,
                clock,
                fetch: (async () =>
                    new Response(
                        JSON.stringify({Browser: "Chrome/128.0", webSocketDebuggerUrl: "ws://127.0.0.1:9333/devtools/browser/ext"}),
                        {status: 200},
                    )) as unknown as typeof fetch,
                createWebSocket: () => createSimpleSocket().socket,
            });

            const statusBefore = await externalMgr.probeStatus();
            expect(statusBefore.mode).toBe("external_attach");
            expect(statusBefore.targetConfirmed).toBe(false);

            let unconfirmedErr: unknown = null;
            try {
                await externalMgr.withPage("https://www.jjwxc.net/", async () => "ok");
            } catch (err) {
                unconfirmedErr = err;
            }
            expect(isRadarError(unconfirmedErr, "cdp-unconfirmed-target")).toBe(true);

            await externalMgr.confirmExternalTarget();
            const statusAfter = await externalMgr.probeStatus();
            expect(statusAfter.targetConfirmed).toBe(true);
            const extRes = await externalMgr.withPage(
                "https://www.jjwxc.net/",
                (page) => page.evaluateJson<{readonly books: readonly string[]}>("extractBooks()"),
                {captchaPollIntervalMs: 100, captchaTimeoutMs: 1000},
            );
            expect(extRes.books).toEqual(["101", "102"]);
            managedMgr.close();
            externalMgr.close();
        } finally {
            await new Promise<void>((resolve) => blocker.close(() => resolve()));
        }
    });

    it("Mode C 收窄确定性快照：支持 JSON / oh-story Markdown / TSV / 三元组两步预演，并拒绝误贴小说正文（not-a-board-snapshot）", () => {
        const mdSnap = parseManualSnapshot({
            snapshotDate: "2026-12-26",
            rawContent: [
                "# 起点 · 月票榜",
                "",
                "## #1 玄鉴仙族",
                "*季越人 · 仙侠 · 连载*",
                "**字数：671.97万字**",
                "**榜单值：7.86万月票**",
                "**标签：** 家族修仙、群像",
                "[作品页](https://m.qidian.com/book/1035420986/)",
                "> 陆江仙熬夜猝死，残魂附在了一面满是裂痕的青灰色铜镜上。",
            ].join("\n"),
        });
        expect(mdSnap.platform).toBe("qidian");
        expect(mdSnap.entries).toHaveLength(1);
        expect(mdSnap.entries[0]!.work.platformWorkId).toBe("1035420986");
        expect(mdSnap.entries[0]!.primaryMetricValue).toBe(78_600);
        expect(mdSnap.entries[0]!.work.wordCount).toBe(6_719_700);

        const preview = previewManualSnapshot({
            platform: "fanqie",
            boardId: "fanqie:male_read",
            genderChannel: "male",
            snapshotDate: "2026-12-26",
            rawContent: [
                "1. 《十日终焉》 杀虫队队员 悬疑脑洞 152万在读 210万字",
                "1. 《十日终焉》 杀虫队队员 悬疑脑洞 152万在读 210万字",
                "2. 《我不是戏神》 三九音域 都市高武 138万在读 190万字",
            ].join("\n"),
        });
        expect(preview.validCount).toBe(2);
        expect(preview.duplicateCount).toBe(1);
        expect(preview.coverageKind).toBe("manual_excerpt");
        expect(preview.rows.find((r) => r.status === "duplicate")?.reason).toBe("duplicate_work_in_snapshot");

        // 误贴小说正文必须以 not-a-board-snapshot 拒绝
        let proseErr: unknown = null;
        try {
            previewManualSnapshot({
                platform: "qidian",
                boardId: "qidian:yuepiao",
                genderChannel: "male",
                rawContent: [
                    "第一章 古镜苏醒",
                    "陆江仙猛地睁开双眼，发现自己正置身于一片漆黑潮湿的祠堂深处，窗外电闪雷鸣。",
                    "“老祖当真醒了？”李通崖握紧腰间长剑，呼吸急促地盯着供桌上的青灰铜镜。",
                ].join("\n"),
            });
        } catch (err) {
            proseErr = err;
        }
        expect(isRadarError(proseErr, "not-a-board-snapshot")).toBe(true);
    });
});
