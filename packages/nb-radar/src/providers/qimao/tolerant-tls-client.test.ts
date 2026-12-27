import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import * as net from "node:net";
import { join } from "node:path";
import * as tls from "node:tls";
import * as zlib from "node:zlib";

import { createTestTmpRoot } from "@notnotype/neuro-book-test-support/tmp";

import {
    decompressHttpBody,
    parseTolerantHttp11Response,
    TolerantHttpError,
    tolerantTlsRequest,
} from "./tolerant-tls-client";

let certTempDir = "";
let tlsKeyPem = "";
let tlsCertPem = "";

const activeServers: Array<net.Server | tls.Server> = [];
const activeSockets = new Set<net.Socket>();

function trackServer<T extends net.Server | tls.Server>(server: T): T {
    activeServers.push(server);
    server.on("connection", (sock: net.Socket) => {
        activeSockets.add(sock);
        sock.on("close", () => activeSockets.delete(sock));
    });
    server.on("secureConnection", (sock: tls.TLSSocket) => {
        activeSockets.add(sock);
        sock.on("close", () => activeSockets.delete(sock));
    });
    return server;
}

function listenOnRandomPort(server: net.Server | tls.Server): Promise<number> {
    return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            const addr = server.address();
            if (!addr || typeof addr === "string") {
                reject(new Error("Unexpected server address format"));
                return;
            }
            resolve(addr.port);
        });
    });
}

function encodeHttpChunk(data: Buffer, extension = ""): Buffer {
    const extSuffix = extension ? `;${extension}` : "";
    const head = Buffer.from(`${data.length.toString(16)}${extSuffix}\r\n`, "ascii");
    const tail = Buffer.from("\r\n", "ascii");
    return Buffer.concat([head, data, tail]);
}

beforeAll(async () => {
    certTempDir = await createTestTmpRoot("nb-radar", "qimao-tls");
    const keyPath = join(certTempDir, "loopback.key");
    const certPath = join(certTempDir, "loopback.crt");
    execFileSync(
        "openssl",
        [
            "req",
            "-x509",
            "-newkey",
            "ec",
            "-pkeyopt",
            "ec_paramgen_curve:prime256v1",
            "-nodes",
            "-keyout",
            keyPath,
            "-out",
            certPath,
            "-days",
            "1",
            "-subj",
            "/CN=127.0.0.1",
        ],
        { stdio: "ignore" },
    );
    tlsKeyPem = readFileSync(keyPath, "utf8");
    tlsCertPem = readFileSync(certPath, "utf8");
});

afterEach(async () => {
    for (const sock of activeSockets) {
        sock.destroy();
    }
    activeSockets.clear();
    while (activeServers.length > 0) {
        const srv = activeServers.pop()!;
        await new Promise<void>((resolve) => {
            srv.close(() => resolve());
        });
    }
});

afterAll(async () => {
    if (certTempDir) {
        await rm(certTempDir, { recursive: true, force: true });
        certTempDir = "";
    }
});

describe("七猫宽容 HTTP/1.1 TLS 传输客户端（tolerant-tls-client）", () => {
    it("在真实 TLS loopback 下无损解析 RFC 7230 obs-fold 折行响应头 + chunked 分块 + gzip 压缩", async () => {
        const htmlText = "<!DOCTYPE html><html><head><title>七猫大热榜</title></head><body>\r\n<h1>第1名：「盖世神医」</h1>\r\n</body></html>";
        const gzPayload = zlib.gzipSync(Buffer.from(htmlText, "utf8"));
        // 切成 3 个 chunk，带 chunk extension，且原文自带 CRLF
        const part1 = gzPayload.subarray(0, 15);
        const part2 = gzPayload.subarray(15, 42);
        const part3 = gzPayload.subarray(42);

        const chunkedBody = Buffer.concat([
            encodeHttpChunk(part1, "ext=qimao1"),
            encodeHttpChunk(part2),
            encodeHttpChunk(part3, "trace=abc"),
            Buffer.from("0\r\n\r\n", "ascii"),
        ]);

        const server = trackServer(
            tls.createServer({ key: tlsKeyPem, cert: tlsCertPem }, (socket) => {
                socket.once("data", () => {
                    // 真实复现导致 Bun.fetch 报 Malformed_HTTP_Response 的多行空格/Tab 折行头
                    const rawHead = [
                        "HTTP/1.1 200 OK",
                        "Content-Type: text/html; charset=utf-8",
                        "Content-Security-Policy: default-src 'self' *.qimao.com;",
                        "  script-src 'self' 'unsafe-inline'",
                        "\thttps://static.qimao.com;",
                        " \timg-src * data:",
                        "Transfer-Encoding: chunked",
                        "Content-Encoding: gzip",
                        "Set-Cookie: qm_sid=alpha; Path=/",
                        "Set-Cookie: qm_uid=beta; Path=/",
                        "Connection: close",
                        "",
                        "",
                    ].join("\r\n");

                    socket.write(Buffer.from(rawHead, "latin1"));
                    // 分两次 TCP 写入以验证跨包边界拼接
                    socket.write(chunkedBody.subarray(0, 25));
                    socket.end(chunkedBody.subarray(25));
                });
            }),
        );

        const port = await listenOnRandomPort(server);
        const res = await tolerantTlsRequest(`https://127.0.0.1:${port}/paihang/boy/hot/date/`, {
            rejectUnauthorized: false,
        });

        expect(res.status).toBe(200);
        expect(res.text).toBe(htmlText);
        expect(res.headers["content-security-policy"]).toBe(
            "default-src 'self' *.qimao.com; script-src 'self' 'unsafe-inline' https://static.qimao.com; img-src * data:",
        );
        expect(res.setCookies).toEqual(["qm_sid=alpha; Path=/", "qm_uid=beta; Path=/"]);
    });

    it("同时兼容 deflate（含无头 raw deflate）与 br（Brotli）压缩响应体", async () => {
        const expectedBrotli = "七猫书库：3天内更新·30万以下·连载中";
        const expectedRawDeflate = "七猫热门书评：已读至第128章";

        const server = trackServer(
            tls.createServer({ key: tlsKeyPem, cert: tlsCertPem }, (socket) => {
                socket.once("data", (reqBuf) => {
                    const reqStr = reqBuf.toString("latin1");
                    const isBr = reqStr.includes("/brotli");
                    const compressed = isBr
                        ? zlib.brotliCompressSync(Buffer.from(expectedBrotli, "utf8"))
                        : zlib.deflateRawSync(Buffer.from(expectedRawDeflate, "utf8"));
                    const encoding = isBr ? "br" : "deflate";
                    const head = [
                        "HTTP/1.1 200 OK",
                        `Content-Encoding: ${encoding}`,
                        `Content-Length: ${compressed.length}`,
                        "Connection: close",
                        "",
                        "",
                    ].join("\r\n");
                    socket.write(Buffer.from(head, "latin1"));
                    socket.end(compressed);
                });
            }),
        );

        const port = await listenOnRandomPort(server);
        const brRes = await tolerantTlsRequest(`https://127.0.0.1:${port}/brotli`, {
            rejectUnauthorized: false,
        });
        expect(brRes.text).toBe(expectedBrotli);

        const deflateRes = await tolerantTlsRequest(`https://127.0.0.1:${port}/raw-deflate`, {
            rejectUnauthorized: false,
        });
        expect(deflateRes.text).toBe(expectedRawDeflate);
    });

    it("对中途截断缺失 0 长度终止块的残缺 chunked 响应明确报错，拒绝静默返回残缺 HTML", async () => {
        const server = trackServer(
            tls.createServer({ key: tlsKeyPem, cert: tlsCertPem }, (socket) => {
                socket.once("data", () => {
                    const head = [
                        "HTTP/1.1 200 OK",
                        "Transfer-Encoding: chunked",
                        "Connection: close",
                        "",
                        "",
                    ].join("\r\n");
                    // 声明 chunk 长度为 0x20 (32 字节)，但只发了 5 字节就断开连接
                    socket.end(Buffer.concat([Buffer.from(head, "latin1"), Buffer.from("20\r\nhello", "ascii")]));
                });
            }),
        );

        const port = await listenOnRandomPort(server);
        let caught: unknown;
        try {
            await tolerantTlsRequest(`https://127.0.0.1:${port}/truncated`, {
                rejectUnauthorized: false,
            });
        } catch (err) {
            caught = err;
        }
        expect(caught).toBeInstanceOf(TolerantHttpError);
        expect((caught as TolerantHttpError).code).toBe("PARSE_ERROR");
    });

    it("支持请求超时主动销毁连接与 AbortSignal 事件驱动即时取消", async () => {
        let abortOnRequestReceived: (() => void) | null = null;

        const hangingServer = trackServer(
            tls.createServer({ key: tlsKeyPem, cert: tlsCertPem }, (socket) => {
                socket.once("data", () => {
                    // 收到请求后若挂了取消钩子则立即触发 abort（零固定等待）；否则保持挂起测试客户端超时
                    if (abortOnRequestReceived) {
                        const fn = abortOnRequestReceived;
                        abortOnRequestReceived = null;
                        fn();
                    }
                });
            }),
        );

        const port = await listenOnRandomPort(hangingServer);

        // 1. 测试客户端超时控制
        let timeoutErr: unknown;
        try {
            await tolerantTlsRequest(`https://127.0.0.1:${port}/hang-timeout`, {
                rejectUnauthorized: false,
                timeoutMs: 40,
            });
        } catch (err) {
            timeoutErr = err;
        }
        expect(timeoutErr).toBeInstanceOf(TolerantHttpError);
        expect((timeoutErr as TolerantHttpError).code).toBe("TIMEOUT");

        // 2. 测试传输途中的 AbortSignal 即时取消
        const inFlightController = new AbortController();
        abortOnRequestReceived = () => inFlightController.abort();
        let abortErr: unknown;
        try {
            await tolerantTlsRequest(`https://127.0.0.1:${port}/hang-abort`, {
                rejectUnauthorized: false,
                signal: inFlightController.signal,
                timeoutMs: 5_000,
            });
        } catch (err) {
            abortErr = err;
        }
        expect(abortErr).toBeInstanceOf(TolerantHttpError);
        expect((abortErr as TolerantHttpError).code).toBe("ABORTED");

        // 3. 测试预先已取消的 AbortSignal 零连接快速拒绝
        const preAborted = new AbortController();
        preAborted.abort();
        let preAbortErr: unknown;
        try {
            await tolerantTlsRequest(`https://127.0.0.1:${port}/never-connect`, {
                rejectUnauthorized: false,
                signal: preAborted.signal,
            });
        } catch (err) {
            preAbortErr = err;
        }
        expect(preAbortErr).toBeInstanceOf(TolerantHttpError);
        expect((preAbortErr as TolerantHttpError).code).toBe("ABORTED");
    });

    it("支持站内重定向跟随、越界重定向拦截以及 HTTP CONNECT 代理隧道注入", async () => {
        const targetServer = trackServer(
            tls.createServer({ key: tlsKeyPem, cert: tlsCertPem }, (socket) => {
                socket.once("data", (buf) => {
                    const reqLine = buf.toString("latin1").split("\r\n")[0] ?? "";
                    if (reqLine.includes("GET /old-path ")) {
                        socket.end(
                            "HTTP/1.1 302 Found\r\nLocation: /shuku/195958/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                        );
                        return;
                    }
                    if (reqLine.includes("GET /evil-redirect ")) {
                        socket.end(
                            "HTTP/1.1 302 Found\r\nLocation: https://captcha.external.invalid/gate\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                        );
                        return;
                    }
                    const body = Buffer.from("proxied-and-redirected-ok", "utf8");
                    socket.write(
                        `HTTP/1.1 200 OK\r\nX-Folded: alpha\r\n beta\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n`,
                    );
                    socket.end(body);
                });
            }),
        );
        const targetPort = await listenOnRandomPort(targetServer);

        // 启动真实本地 HTTP CONNECT 代理服务器
        let proxyAuthHeader = "";
        const proxyServer = trackServer(
            net.createServer((clientSocket) => {
                clientSocket.once("data", (headBuf) => {
                    const headStr = headBuf.toString("latin1");
                    const connectMatch = headStr.match(/^CONNECT\s+([^:\s]+):(\d+)\s+HTTP\/1\.[01]/);
                    const authMatch = headStr.match(/Proxy-Authorization:\s*([^\r\n]+)/i);
                    proxyAuthHeader = authMatch?.[1]?.trim() ?? "";
                    if (!connectMatch?.[1] || !connectMatch[2]) {
                        clientSocket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
                        return;
                    }
                    const upstream = net.connect(Number(connectMatch[2]), connectMatch[1], () => {
                        clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
                        upstream.pipe(clientSocket);
                        clientSocket.pipe(upstream);
                    });
                    upstream.on("error", () => clientSocket.destroy());
                    clientSocket.on("error", () => upstream.destroy());
                });
            }),
        );
        const proxyPort = await listenOnRandomPort(proxyServer);

        // 穿过 HTTP CONNECT 代理隧道 + 跟随 302 重定向 + 读取折行头
        const okRes = await tolerantTlsRequest(`https://127.0.0.1:${targetPort}/old-path`, {
            proxyUrl: `http://user1:pass2@127.0.0.1:${proxyPort}`,
            rejectUnauthorized: false,
            validateRedirect: (next) =>
                next.hostname === "127.0.0.1" ? null : `Blocked redirect to ${next.hostname}`,
        });

        expect(okRes.status).toBe(200);
        expect(okRes.redirected).toBe(true);
        expect(okRes.finalUrl).toBe(`https://127.0.0.1:${targetPort}/shuku/195958/`);
        expect(okRes.headers["x-folded"]).toBe("alpha beta");
        expect(okRes.text).toBe("proxied-and-redirected-ok");
        expect(proxyAuthHeader).toBe(`Basic ${Buffer.from("user1:pass2").toString("base64")}`);

        // 越界重定向被 validateRedirect 立即阻断
        let redirectErr: unknown;
        try {
            await tolerantTlsRequest(`https://127.0.0.1:${targetPort}/evil-redirect`, {
                rejectUnauthorized: false,
                validateRedirect: (next) =>
                    next.hostname === "127.0.0.1" ? null : `Blocked redirect to ${next.hostname}`,
            });
        } catch (err) {
            redirectErr = err;
        }
        expect(redirectErr).toBeInstanceOf(TolerantHttpError);
        expect((redirectErr as TolerantHttpError).code).toBe("REDIRECT_ERROR");
    });

    it("同步解压强制限制 maxOutputLength 与编码链层数，阻断 gzip/brotli/deflate 压缩炸弹 OOM（MF-2）", async () => {
        const twoMiBZeros = Buffer.alloc(2 * 1024 * 1024, 0x41);
        const gzipBomb = zlib.gzipSync(twoMiBZeros);
        const brotliBomb = zlib.brotliCompressSync(twoMiBZeros);
        const rawDeflateBomb = zlib.deflateRawSync(twoMiBZeros);
        expect(gzipBomb.byteLength).toBeLessThan(8192);

        const rawHttpFrame = Buffer.concat([
            Buffer.from(
                `HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Length: ${String(gzipBomb.byteLength)}\r\n\r\n`,
                "latin1",
            ),
            gzipBomb,
        ]);

        let parseErr: unknown;
        try {
            parseTolerantHttp11Response(rawHttpFrame, "GET", 64 * 1024);
        } catch (err) {
            parseErr = err;
        }
        expect(parseErr).toBeInstanceOf(TolerantHttpError);
        expect((parseErr as TolerantHttpError).code).toBe("MAX_BYTES");

        for (const [enc, payload] of [
            ["br", brotliBomb],
            ["deflate", rawDeflateBomb],
        ] as const) {
            let encErr: unknown;
            try {
                decompressHttpBody(payload, enc, 64 * 1024);
            } catch (err) {
                encErr = err;
            }
            expect(encErr).toBeInstanceOf(TolerantHttpError);
            expect((encErr as TolerantHttpError).code).toBe("MAX_BYTES");
        }

        let chainErr: unknown;
        try {
            decompressHttpBody(gzipBomb, "gzip, gzip, gzip", 64 * 1024);
        } catch (err) {
            chainErr = err;
        }
        expect(chainErr).toBeInstanceOf(TolerantHttpError);
        expect((chainErr as TolerantHttpError).code).toBe("PARSE_ERROR");

        // 真实回环 TLS 服务端返回高压缩比小包（传输字节远小于 maxBytes，但解压体积超限）时同样以 MAX_BYTES 拦截并销毁 socket
        const server = trackServer(
            tls.createServer({ key: tlsKeyPem, cert: tlsCertPem }, (socket) => {
                socket.once("data", () => {
                    socket.end(rawHttpFrame);
                });
            }),
        );
        const port = await listenOnRandomPort(server);

        let liveErr: unknown;
        try {
            await tolerantTlsRequest(`https://127.0.0.1:${port}/bomb`, {
                rejectUnauthorized: false,
                maxBytes: 64 * 1024,
            });
        } catch (err) {
            liveErr = err;
        }
        expect(liveErr).toBeInstanceOf(TolerantHttpError);
        expect((liveErr as TolerantHttpError).code).toBe("MAX_BYTES");
    });
});
