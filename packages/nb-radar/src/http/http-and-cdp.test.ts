import {afterEach, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {gzipSync} from "node:zlib";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {CdpBrowserManager} from "../cdp/client";
import type {CdpSocketLike} from "../cdp/client";
import {discoverLocalBrowserExecutable, validateLoopbackCdpEndpoint} from "../cdp/endpoint";
import {isRadarError} from "../errors";
import {parseManualSnapshot} from "../manual/parser";
import {createManualRadarClock} from "../testing/font-fixtures";
import {DirectHttpClient, parseRawHttp1Response} from "./client";
import {evaluateBoardQuality} from "./drift";

const tempDirs: string[] = [];

afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
        await rm(dir, {recursive: true, force: true});
    }
});

describe("直连限速传输、折行头宽容解析、结构漂移熔断与 Chrome CDP 契约（Spec radar.data-layer 输出 4–7、10–11）", () => {
    it("同主机礼貌限速与 AbortSignal 立即取消排队请求", async () => {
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

        // 模拟七猫带 obs-fold 多行折行 CSP 头 + chunked + gzip 的原始 HTTP/1.1 响应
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

    it("结构漂移熔断：空列表或核心字段非空率低于 50% 报 schema_drift", () => {
        expect(evaluateBoardQuality([])).toMatchObject({ok: false, code: "schema_drift"});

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
        if (!drift.ok) expect(drift.code).toBe("schema_drift");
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

    it("CDP 后台标签页创建/关闭与人机验证挂起人工完成协同（绝不自动绕过）", async () => {
        const tmp = await createTestTmpRoot("nb-radar", "cdp-client");
        tempDirs.push(tmp);
        const clock = createManualRadarClock();

        const sentMethods: Array<{readonly method: string; readonly params: Record<string, unknown>}> = [];
        let evalCount = 0;

        const createFakeSocket = (): CdpSocketLike => {
            const listeners = new Map<string, Array<(event: {readonly data?: unknown}) => void>>();
            const emit = (type: string, data?: unknown): void => {
                for (const fn of listeners.get(type) ?? []) fn({data});
            };
            queueMicrotask(() => emit("open"));

            return {
                addEventListener(type, listener) {
                    const arr = listeners.get(type) ?? [];
                    arr.push(listener);
                    listeners.set(type, arr);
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
                            // 第一次命中验证页，第二次模拟用户在真实 Chrome 窗口手动通过验证后恢复正常
                            const payload = evalCount === 1
                                ? {blocked: true, reason: "安全验证"}
                                : {blocked: false, reason: ""};
                            result = {result: {type: "string", value: JSON.stringify(payload)}};
                        } else {
                            result = {result: {type: "string", value: JSON.stringify({books: ["101", "102"]})}};
                        }
                    }
                    queueMicrotask(() => emit("message", JSON.stringify({id: req.id, result})));
                },
            };
        };

        const waitingEvents: string[] = [];
        let resolvedUrl = "";

        const manager = new CdpBrowserManager({
            radarDir: tmp,
            endpoint: 9222,
            clock,
            fetch: (async () =>
                new Response(
                    JSON.stringify({Browser: "Chrome/126.0", webSocketDebuggerUrl: "ws://127.0.0.1:9222/devtools/browser/1"}),
                    {status: 200},
                )) as unknown as typeof fetch,
            createWebSocket: () => createFakeSocket(),
        });

        const data = await manager.withPage(
            "https://www.qidian.com/all/action0-size1-update1/",
            (page) => page.evaluateJson<{readonly books: readonly string[]}>("extractBooks()"),
            {
                captchaPollIntervalMs: 1000,
                captchaTimeoutMs: 5000,
                onCaptchaWaiting: (ev) => waitingEvents.push(ev.reason),
                onCaptchaResolved: (u) => {
                    resolvedUrl = u;
                },
            },
        );

        expect(data.books).toEqual(["101", "102"]);
        expect(waitingEvents).toEqual(["安全验证"]);
        expect(resolvedUrl).toBe("https://www.qidian.com/all/action0-size1-update1/");
        // 验证创建的是后台不抢焦点标签页，命中验证时激活供用户查看，且退出时关闭标签页
        expect(sentMethods.find((m) => m.method === "Target.createTarget")?.params.background).toBe(true);
        expect(sentMethods.some((m) => m.method === "Target.activateTarget")).toBe(true);
        expect(sentMethods.some((m) => m.method === "Target.closeTarget")).toBe(true);
    });

    it("Mode C 手动快照解析：同时支持 JSON、oh-story Markdown 与网页复制纯文本行", () => {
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

        const textSnap = parseManualSnapshot({
            platform: "fanqie",
            snapshotDate: "2026-12-26",
            rawContent: "1. 《十日终焉》 杀虫队队员 悬疑脑洞 152万在读 210万字",
        });
        expect(textSnap.entries).toHaveLength(1);
        expect(textSnap.entries[0]!.work.platformWorkId).toMatch(/^manual_[a-f0-9]{16}$/u);
        expect(textSnap.entries[0]!.primaryMetricValue).toBe(1_520_000);
    });
});
