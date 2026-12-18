/**
 * 零外部依赖的 SOCKS5 / SOCKS4a HTTP(S) 隧道抓取实现：
 * - Bun 1.4 的原生 `fetch(..., {proxy})` 仅支持 `http://` 与 `https://` 代理；
 * - 当用户配置 `socks5://` / `socks5h://` / `socks4://`（含可选 RFC 1929 用户名密码认证）时，
 *   通过 `node:net` 建立 SOCKS 隧道，再交给 `node:http` / `node:https` 完成标准 HTTP(S) 报文与 TLS SNI 通信；
 * - 严格尊重 `AbortSignal`，连接/响应结束后及时释放 socket，不泄露任何代理凭据到错误消息中。
 */

import {Agent as HttpAgent, request as httpRequest} from "node:http";
import {Agent as HttpsAgent, request as httpsRequest} from "node:https";
import {connect as netConnect} from "node:net";
import type {Socket} from "node:net";
import {connect as tlsConnect} from "node:tls";

const DEFAULT_CONNECT_TIMEOUT_MS = 15_000;

function writeAll(socket: Socket, chunk: Uint8Array): Promise<void> {
    return new Promise((resolve, reject) => {
        socket.write(chunk, (err) => {
            if (err) reject(err);
            else resolve();
        });
    });
}

class SocketReader {
    private buffer: Buffer = Buffer.alloc(0);
    private ended = false;
    private error: Error | null = null;
    private waiters: Array<{
        readonly need: number;
        readonly resolve: (buf: Buffer) => void;
        readonly reject: (err: Error) => void;
    }> = [];

    constructor(private readonly socket: Socket) {
        socket.on("data", this.onData);
        socket.on("end", this.onEnd);
        socket.on("close", this.onEnd);
        socket.on("error", this.onError);
    }

    private onData = (chunk: Buffer): void => {
        this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
        this.flush();
    };

    private onEnd = (): void => {
        this.ended = true;
        this.flush();
    };

    private onError = (err: Error): void => {
        this.error = err;
        this.flush();
    };

    private flush(): void {
        while (this.waiters.length > 0) {
            const first = this.waiters[0]!;
            if (this.buffer.length >= first.need) {
                this.waiters.shift();
                const slice = this.buffer.subarray(0, first.need);
                this.buffer = this.buffer.subarray(first.need);
                first.resolve(slice);
                continue;
            }
            if (this.error !== null) {
                this.waiters.shift();
                first.reject(this.error);
                continue;
            }
            if (this.ended) {
                this.waiters.shift();
                first.reject(new Error("SOCKS proxy closed connection unexpectedly."));
                continue;
            }
            break;
        }
    }

    readExact(length: number): Promise<Buffer> {
        if (this.buffer.length >= length) {
            const slice = this.buffer.subarray(0, length);
            this.buffer = this.buffer.subarray(length);
            return Promise.resolve(slice);
        }
        if (this.error !== null) return Promise.reject(this.error);
        if (this.ended) return Promise.reject(new Error("SOCKS proxy closed connection unexpectedly."));
        return new Promise((resolve, reject) => {
            this.waiters.push({need: length, resolve, reject});
        });
    }

    detach(): Buffer {
        this.socket.off("data", this.onData);
        this.socket.off("end", this.onEnd);
        this.socket.off("close", this.onEnd);
        this.socket.off("error", this.onError);
        const leftover = this.buffer;
        this.buffer = Buffer.alloc(0);
        return leftover;
    }
}

async function openSocksTunnel(
    proxyUrl: URL,
    targetHost: string,
    targetPort: number,
    signal?: AbortSignal | null,
): Promise<Socket> {
    const proxyHost = proxyUrl.hostname.replace(/^\[|\]$/gu, "");
    const proxyPort = proxyUrl.port === "" ? 1080 : Number(proxyUrl.port);
    const protocol = proxyUrl.protocol.toLowerCase();
    const username = proxyUrl.username !== "" ? decodeURIComponent(proxyUrl.username) : "";
    const password = proxyUrl.password !== "" ? decodeURIComponent(proxyUrl.password) : "";
    const hasAuth = username !== "" || password !== "";

    const socket = await new Promise<Socket>((resolve, reject) => {
        if (signal?.aborted) {
            reject(signal.reason instanceof Error ? signal.reason : new Error("Request aborted."));
            return;
        }
        const s = netConnect({host: proxyHost, port: proxyPort});
        const onAbort = (): void => {
            s.destroy();
            reject(signal?.reason instanceof Error ? signal.reason : new Error("Request aborted."));
        };
        const timer = setTimeout(() => {
            s.destroy();
            reject(new Error("SOCKS proxy connection timed out."));
        }, DEFAULT_CONNECT_TIMEOUT_MS);

        const cleanup = (): void => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", onAbort);
        };
        signal?.addEventListener("abort", onAbort, {once: true});
        s.once("connect", () => {
            cleanup();
            resolve(s);
        });
        s.once("error", (err) => {
            cleanup();
            reject(new Error(`SOCKS proxy connection failed: ${err.message}`));
        });
    });

    const reader = new SocketReader(socket);
    const onAbort = (): void => {
        socket.destroy(new Error("Request aborted."));
    };
    signal?.addEventListener("abort", onAbort, {once: true});

    try {
        if (protocol === "socks4:") {
            // SOCKS4a: VN=4, CD=1 (CONNECT), DSTPORT(2), DSTIP=0.0.0.1, USERID\0, DOMAIN\0
            const userBytes = Buffer.from(username, "utf8");
            const hostBytes = Buffer.from(targetHost, "utf8");
            const req = Buffer.alloc(8 + userBytes.length + 1 + hostBytes.length + 1);
            req[0] = 0x04;
            req[1] = 0x01;
            req.writeUInt16BE(targetPort, 2);
            req[4] = 0x00;
            req[5] = 0x00;
            req[6] = 0x00;
            req[7] = 0x01;
            userBytes.copy(req, 8);
            req[8 + userBytes.length] = 0x00;
            hostBytes.copy(req, 9 + userBytes.length);
            req[9 + userBytes.length + hostBytes.length] = 0x00;
            await writeAll(socket, req);

            const reply = await reader.readExact(8);
            if (reply[1] !== 0x5a) {
                throw new Error(`SOCKS4 proxy rejected connection (code 0x${(reply[1] ?? 0).toString(16)}).`);
            }
        } else {
            // SOCKS5 (RFC 1928) greeting
            const methods = hasAuth ? [0x00, 0x02] : [0x00];
            await writeAll(socket, Buffer.from([0x05, methods.length, ...methods]));
            const greeting = await reader.readExact(2);
            if (greeting[0] !== 0x05) {
                throw new Error("Invalid SOCKS5 proxy response.");
            }
            const method = greeting[1];
            if (method === 0xff) {
                throw new Error("SOCKS5 proxy rejected authentication methods.");
            }
            if (method === 0x02) {
                if (!hasAuth) {
                    throw new Error("SOCKS5 proxy requires username/password authentication.");
                }
                const u = Buffer.from(username, "utf8");
                const p = Buffer.from(password, "utf8");
                if (u.length > 255 || p.length > 255) {
                    throw new Error("SOCKS5 credentials exceed 255 bytes.");
                }
                await writeAll(socket, Buffer.concat([Buffer.from([0x01, u.length]), u, Buffer.from([p.length]), p]));
                const authReply = await reader.readExact(2);
                if (authReply[1] !== 0x00) {
                    throw new Error("SOCKS5 proxy authentication failed.");
                }
            } else if (method !== 0x00) {
                throw new Error(`Unsupported SOCKS5 auth method: ${String(method)}`);
            }

            // SOCKS5 CONNECT with domain name (ATYP = 0x03)
            const hostBytes = Buffer.from(targetHost, "utf8");
            if (hostBytes.length > 255) {
                throw new Error("Target hostname exceeds SOCKS5 domain length limit.");
            }
            const connectReq = Buffer.alloc(4 + 1 + hostBytes.length + 2);
            connectReq[0] = 0x05;
            connectReq[1] = 0x01; // CONNECT
            connectReq[2] = 0x00; // RSV
            connectReq[3] = 0x03; // DOMAINNAME
            connectReq[4] = hostBytes.length;
            hostBytes.copy(connectReq, 5);
            connectReq.writeUInt16BE(targetPort, 5 + hostBytes.length);
            await writeAll(socket, connectReq);

            const head = await reader.readExact(4);
            if (head[0] !== 0x05 || head[1] !== 0x00) {
                throw new Error(`SOCKS5 CONNECT failed (reply 0x${(head[1] ?? 0).toString(16)}).`);
            }
            const atyp = head[3];
            if (atyp === 0x01) {
                await reader.readExact(4 + 2);
            } else if (atyp === 0x03) {
                const lenBuf = await reader.readExact(1);
                await reader.readExact((lenBuf[0] ?? 0) + 2);
            } else if (atyp === 0x04) {
                await reader.readExact(16 + 2);
            } else {
                throw new Error(`SOCKS5 proxy returned unknown address type 0x${(atyp ?? 0).toString(16)}.`);
            }
        }

        const leftover = reader.detach();
        signal?.removeEventListener("abort", onAbort);
        if (leftover.length > 0) {
            socket.unshift(leftover);
        }
        return socket;
    } catch (error) {
        reader.detach();
        signal?.removeEventListener("abort", onAbort);
        socket.destroy();
        throw error;
    }
}

async function normalizeBody(body: NonNullable<Parameters<typeof fetch>[1]>["body"] | null | undefined): Promise<Buffer | null> {
    if (body === undefined || body === null) return null;
    if (typeof body === "string") return Buffer.from(body, "utf8");
    if (body instanceof Uint8Array) return Buffer.from(body);
    if (body instanceof ArrayBuffer) return Buffer.from(body);
    if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
    if (body instanceof URLSearchParams) return Buffer.from(body.toString(), "utf8");
    return Buffer.from(await new Response(body).arrayBuffer());
}

/**
 * 通过 SOCKS5 / SOCKS4a 代理发起单次 HTTP(S) 请求并返回标准 `Response`。
 */
export async function fetchViaSocksProxy(
    proxyHref: string,
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
): Promise<Response> {
    const proxyUrl = new URL(proxyHref);
    const reqObj = input instanceof Request ? input : null;
    const targetUrl = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? reqObj?.method ?? "GET").toUpperCase();
    const signal = init?.signal ?? reqObj?.signal ?? undefined;

    const mergedHeaders = new Headers(reqObj?.headers);
    if (init?.headers !== undefined) {
        new Headers(init.headers).forEach((value, key) => mergedHeaders.set(key, value));
    }
    const headerRecord: Record<string, string> = {};
    mergedHeaders.forEach((value, key) => {
        headerRecord[key] = value;
    });

    const bodyBuffer = await normalizeBody(init?.body ?? (reqObj?.body ?? null));
    if (bodyBuffer !== null && !mergedHeaders.has("content-length")) {
        headerRecord["content-length"] = String(bodyBuffer.byteLength);
    }

    const isHttps = targetUrl.protocol === "https:";
    const targetHost = targetUrl.hostname.replace(/^\[|\]$/gu, "");
    const targetPort = targetUrl.port === "" ? (isHttps ? 443 : 80) : Number(targetUrl.port);
    const tunnel = await openSocksTunnel(proxyUrl, targetHost, targetPort, signal);

    const transportSocket: Socket = isHttps
        ? tlsConnect({socket: tunnel, servername: targetHost})
        : tunnel;

    return new Promise<Response>((resolve, reject) => {
        const requester = isHttps ? httpsRequest : httpRequest;
        const agent = isHttps ? new HttpsAgent({keepAlive: false}) : new HttpAgent({keepAlive: false});
        (agent as unknown as {createConnection: () => Socket}).createConnection = () => transportSocket;
        const req = requester(
            {
                protocol: targetUrl.protocol,
                hostname: targetHost,
                port: targetPort,
                path: `${targetUrl.pathname}${targetUrl.search}`,
                method,
                headers: headerRecord,
                agent,
            },
            (res) => {
                const chunks: Buffer[] = [];
                res.on("data", (chunk: Buffer) => chunks.push(chunk));
                res.on("end", () => {
                    const outHeaders = new Headers();
                    for (const [key, value] of Object.entries(res.headers)) {
                        if (value === undefined) continue;
                        if (Array.isArray(value)) {
                            for (const item of value) outHeaders.append(key, item);
                        } else {
                            outHeaders.set(key, value);
                        }
                    }
                    const status = res.statusCode ?? 200;
                    const body = status === 204 || status === 304 || method === "HEAD" ? null : Buffer.concat(chunks);
                    resolve(new Response(body, {status, statusText: res.statusMessage ?? "", headers: outHeaders}));
                });
                res.on("error", (err) => {
                    transportSocket.destroy();
                    reject(err);
                });
            },
        );

        const onAbort = (): void => {
            req.destroy();
            transportSocket.destroy();
            reject(signal?.reason instanceof Error ? signal.reason : new Error("Request aborted."));
        };
        if (signal !== undefined) {
            if (signal.aborted) {
                onAbort();
                return;
            }
            signal.addEventListener("abort", onAbort, {once: true});
            req.once("close", () => signal.removeEventListener("abort", onAbort));
        }

        req.on("error", (err) => {
            transportSocket.destroy();
            reject(err);
        });

        if (bodyBuffer !== null) req.write(bodyBuffer);
        req.end();
    });
}
