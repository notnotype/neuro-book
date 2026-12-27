/**
 * 七猫中文网宽容 HTTP/1.1 TLS 传输客户端。
 *
 * 工程背景（提案第 3.3 节）：
 * 七猫服务器响应头包含已废弃的 RFC 7230 `obs-fold` 折行头（多行行首带空格/Tab 的
 * `Content-Security-Policy`），导致 `Bun.fetch` 严格解析器直接抛 `Malformed_HTTP_Response`。
 * 本模块基于 `node:tls` / `node:net` 与 `node:zlib` 实现零第三方依赖的宽容 HTTP/1.1 客户端：
 * - 展开 `\r?\n[ \t]+` 折行响应头；
 * - 严格按长度解码 `Transfer-Encoding: chunked`（兼容 chunk extensions 与块内 CRLF）；
 * - 支持 `gzip`、`deflate`（含 raw deflate 回退）、`br` 解压；
 * - 支持 `AbortSignal` 取消（结束后自动解绑监听器防泄漏）与超时销毁；
 * - 支持 HTTP `CONNECT` 代理隧道及自定义底层 Socket 注入。
 */

import * as net from "node:net";
import type { Duplex } from "node:stream";
import * as tls from "node:tls";
import { TextDecoder as NodeTextDecoder } from "node:util";
import * as zlib from "node:zlib";

const DEFAULT_DESKTOP_UA =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const DEFAULT_MAX_REDIRECTS = 3;

export class TolerantHttpError extends Error {
    readonly code: "ABORTED" | "TIMEOUT" | "MAX_BYTES" | "PARSE_ERROR" | "REDIRECT_ERROR" | "PROXY_ERROR" | "NETWORK_ERROR";

    constructor(
        code: TolerantHttpError["code"],
        message: string,
        options?: { readonly cause?: unknown },
    ) {
        super(message, options);
        this.name = "TolerantHttpError";
        this.code = code;
    }
}

export interface SocketConnectParams {
    readonly host: string;
    readonly port: number;
    readonly protocol: "http:" | "https:";
    readonly servername: string;
}

export interface TolerantHttpOptions {
    readonly method?: "GET" | "HEAD";
    readonly headers?: Readonly<Record<string, string>>;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
    readonly maxBytes?: number;
    readonly maxRedirects?: number;
    readonly validateRedirect?: (nextUrl: URL, currentUrl: URL) => string | null;
    /** 可选 HTTP 代理地址（如 `http://127.0.0.1:7890`）；`null` 或未传表示直连 */
    readonly proxyUrl?: string | null;
    readonly rejectUnauthorized?: boolean;
    readonly ca?: string | Buffer | ReadonlyArray<string | Buffer>;
    readonly servername?: string;
    /** 自定义底层流工厂（用于注入特定代理通道或测试替身） */
    readonly connectSocket?: (params: SocketConnectParams) => Promise<Duplex> | Duplex;
}

export interface TolerantHttpResponse {
    readonly status: number;
    readonly statusText: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly setCookies: readonly string[];
    readonly body: Uint8Array;
    readonly text: string;
    readonly finalUrl: string;
    readonly redirected: boolean;
}

export type TolerantHttpFetcher = (
    url: string | URL,
    options?: TolerantHttpOptions,
) => Promise<TolerantHttpResponse>;

function sanitizeHeaderToken(value: string): string {
    return value.replace(/[\r\n]+/g, " ").trim();
}

function findHeaderSeparator(buf: Buffer): { readonly sepIndex: number; readonly sepLength: number } | null {
    const crlfIdx = buf.indexOf("\r\n\r\n");
    const lfIdx = buf.indexOf("\n\n");
    if (crlfIdx >= 0 && (lfIdx < 0 || crlfIdx <= lfIdx)) {
        return { sepIndex: crlfIdx, sepLength: 4 };
    }
    if (lfIdx >= 0) {
        return { sepIndex: lfIdx, sepLength: 2 };
    }
    return null;
}

/**
 * 解码 HTTP/1.1 `Transfer-Encoding: chunked` 报文体。
 * 严格遵循 `<hex-size>[;ext]\r\n<payload>\r\n...0\r\n\r\n` 帧边界，不受 payload 内含 `\r\n` 影响。
 */
export function decodeChunkedBody(rawBody: Buffer, maxOutputBytes: number = DEFAULT_MAX_BYTES): Buffer {
    const chunks: Buffer[] = [];
    let pos = 0;
    let sawTerminator = false;

    while (pos < rawBody.length) {
        let lineEnd = rawBody.indexOf("\r\n", pos);
        let eolLen = 2;
        if (lineEnd < 0) {
            lineEnd = rawBody.indexOf("\n", pos);
            eolLen = 1;
        }
        if (lineEnd < 0) {
            throw new TolerantHttpError("PARSE_ERROR", "Malformed chunked body: missing chunk size CRLF");
        }

        const sizeLine = rawBody.subarray(pos, lineEnd).toString("ascii");
        const sizeHex = (sizeLine.split(";")[0] ?? "").trim();
        if (!/^[0-9a-fA-F]+$/.test(sizeHex)) {
            throw new TolerantHttpError("PARSE_ERROR", `Malformed chunk size hex: "${sizeHex}"`);
        }

        const chunkSize = Number.parseInt(sizeHex, 16);
        pos = lineEnd + eolLen;

        if (chunkSize === 0) {
            sawTerminator = true;
            break;
        }

        if (pos + chunkSize > rawBody.length) {
            throw new TolerantHttpError(
                "PARSE_ERROR",
                `Incomplete chunked response body: expected ${chunkSize} bytes at offset ${pos}, remaining ${rawBody.length - pos}`,
            );
        }

        chunks.push(rawBody.subarray(pos, pos + chunkSize));
        const totalSoFar = chunks.reduce((acc, c) => acc + c.byteLength, 0);
        if (totalSoFar > maxOutputBytes) {
            throw new TolerantHttpError(
                "MAX_BYTES",
                `Chunked HTTP body exceeded maxBytes limit (${maxOutputBytes} bytes)`,
            );
        }
        pos += chunkSize;

        if (rawBody[pos] === 0x0d && rawBody[pos + 1] === 0x0a) {
            pos += 2;
        } else if (rawBody[pos] === 0x0a) {
            pos += 1;
        } else {
            throw new TolerantHttpError("PARSE_ERROR", "Malformed chunked body: missing trailing CRLF after chunk data");
        }
    }

    if (!sawTerminator) {
        throw new TolerantHttpError("PARSE_ERROR", "Incomplete chunked response body: missing zero-length terminator chunk");
    }

    return Buffer.concat(chunks);
}

function isMaxOutputLengthZlibError(err: unknown): boolean {
    if (!(err instanceof Error)) return false;
    const code = (err as NodeJS.ErrnoException).code;
    return (
        code === "ERR_BUFFER_TOO_LARGE" ||
        /maxOutputLength|Cannot create a Buffer larger than|output length exceeds/iu.test(err.message)
    );
}

/**
 * 按 `Content-Encoding` 列表顺序解压 HTTP 响应体（支持 gzip / deflate / raw-deflate / br），
 * 强制限制编码层数与 `maxOutputLength` 防止压缩炸弹同步 OOM（radar.data-layer 信任边界）。
 */
export function decompressHttpBody(
    body: Buffer,
    contentEncodingHeader: string | undefined,
    maxOutputBytes: number = DEFAULT_MAX_BYTES,
): Buffer {
    if (!contentEncodingHeader || body.length === 0) {
        if (body.byteLength > maxOutputBytes) {
            throw new TolerantHttpError("MAX_BYTES", `HTTP body exceeded maxBytes limit (${maxOutputBytes} bytes)`);
        }
        return body;
    }
    const encodings = contentEncodingHeader
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.length > 0 && e !== "identity");

    if (encodings.length > 2) {
        throw new TolerantHttpError(
            "PARSE_ERROR",
            `Refused excessive Content-Encoding chain (${encodings.length} layers > 2)`,
        );
    }

    let current = body;
    // 多重编码按服务端编码的逆序解码
    for (let i = encodings.length - 1; i >= 0; i--) {
        const enc = encodings[i];
        try {
            if (enc === "gzip" || enc === "x-gzip") {
                current = zlib.gunzipSync(current, { maxOutputLength: maxOutputBytes });
            } else if (enc === "deflate") {
                try {
                    current = zlib.inflateSync(current, { maxOutputLength: maxOutputBytes });
                } catch (inflateErr) {
                    if (isMaxOutputLengthZlibError(inflateErr)) {
                        throw inflateErr;
                    }
                    // 兼容部分服务器下发无 zlib 包装头的 raw deflate 流
                    current = zlib.inflateRawSync(current, { maxOutputLength: maxOutputBytes });
                }
            } else if (enc === "br") {
                current = zlib.brotliDecompressSync(current, { maxOutputLength: maxOutputBytes });
            }
        } catch (err) {
            if (err instanceof TolerantHttpError) throw err;
            if (isMaxOutputLengthZlibError(err)) {
                throw new TolerantHttpError(
                    "MAX_BYTES",
                    `Decompressed HTTP body (${enc}) exceeded maxBytes limit (${maxOutputBytes} bytes)`,
                    { cause: err },
                );
            }
            throw new TolerantHttpError(
                "PARSE_ERROR",
                `Failed to decompress HTTP body (${enc}): ${err instanceof Error ? err.message : String(err)}`,
                { cause: err },
            );
        }
        if (current.byteLength > maxOutputBytes) {
            throw new TolerantHttpError(
                "MAX_BYTES",
                `Decompressed HTTP body (${enc}) exceeded maxBytes limit (${maxOutputBytes} bytes)`,
            );
        }
    }
    return current;
}

/**
 * 宽容解析原始 HTTP/1.1 响应字节（展开 RFC 7230 `obs-fold` 折行头 + chunked + 有界压缩解码）。
 */
export function parseTolerantHttp11Response(
    raw: Buffer,
    method: "GET" | "HEAD" = "GET",
    maxOutputBytes: number = DEFAULT_MAX_BYTES,
): Omit<TolerantHttpResponse, "finalUrl" | "redirected"> {
    const sep = findHeaderSeparator(raw);
    if (!sep) {
        throw new TolerantHttpError("PARSE_ERROR", "Malformed HTTP/1.1 response: missing header separator");
    }

    // 核心修复：将 `\r\n` 或 `\n` 后紧跟空格/Tab 的折行头展开为单空格连接
    const unfoldedHeaderBlock = raw
        .subarray(0, sep.sepIndex)
        .toString("latin1")
        .replace(/\r?\n[ \t]+/g, " ");

    const headerLines = unfoldedHeaderBlock.split(/\r?\n/);
    const statusLine = headerLines[0] ?? "";
    const statusMatch = statusLine.match(/^HTTP\/1\.[01]\s+(\d{3})(?:\s+(.*))?$/);
    if (!statusMatch?.[1]) {
        throw new TolerantHttpError("PARSE_ERROR", `Invalid HTTP/1.1 status line: "${statusLine.slice(0, 80)}"`);
    }

    const status = Number.parseInt(statusMatch[1], 10);
    const statusText = (statusMatch[2] ?? "").trim();

    const headers: Record<string, string> = {};
    const setCookies: string[] = [];

    for (let i = 1; i < headerLines.length; i++) {
        const line = headerLines[i]!;
        if (!line) continue;
        const colonIdx = line.indexOf(":");
        if (colonIdx <= 0) continue;
        const name = line.slice(0, colonIdx).trim().toLowerCase();
        const val = line.slice(colonIdx + 1).trim();
        if (name === "set-cookie") {
            setCookies.push(val);
            headers[name] = headers[name] ? `${headers[name]}; ${val}` : val;
        } else {
            headers[name] = headers[name] ? `${headers[name]}, ${val}` : val;
        }
    }

    let payload = raw.subarray(sep.sepIndex + sep.sepLength);

    if (method === "HEAD" || status === 204 || status === 304) {
        payload = Buffer.alloc(0);
    } else {
        const transferEncoding = (headers["transfer-encoding"] ?? "").toLowerCase();
        if (transferEncoding.includes("chunked")) {
            payload = decodeChunkedBody(payload, maxOutputBytes);
        } else if (headers["content-length"] !== undefined) {
            const declaredLen = Number.parseInt(headers["content-length"], 10);
            if (Number.isFinite(declaredLen) && declaredLen >= 0) {
                if (declaredLen > maxOutputBytes) {
                    throw new TolerantHttpError(
                        "MAX_BYTES",
                        `Declared Content-Length (${declaredLen}) exceeded maxBytes limit (${maxOutputBytes} bytes)`,
                    );
                }
                if (payload.length < declaredLen) {
                    throw new TolerantHttpError(
                        "PARSE_ERROR",
                        `Incomplete HTTP response body: Content-Length=${declaredLen}, received=${payload.length}`,
                    );
                }
                payload = payload.subarray(0, declaredLen);
            }
        }

        payload = decompressHttpBody(payload, headers["content-encoding"], maxOutputBytes);
    }

    const body = new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
    const text = new NodeTextDecoder("utf-8", { fatal: false }).decode(body);

    return {
        status,
        statusText,
        headers,
        setCookies,
        body,
        text,
    };
}

/**
 * 通过 HTTP 代理发起 `CONNECT host:port` 隧道握手，成功后再升级 TLS 或转发流。
 */
function establishHttpProxyTunnel(
    proxy: URL,
    targetHost: string,
    targetPort: number,
    timeoutMs: number,
    signal?: AbortSignal,
): Promise<net.Socket> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new TolerantHttpError("ABORTED", "Request aborted before proxy tunnel connection"));
            return;
        }

        const proxyHost = proxy.hostname.replace(/^\[|\]$/g, "");
        const proxySn = resolveTlsServername(proxyHost);
        const proxyPort = Number(proxy.port || (proxy.protocol === "https:" ? 443 : 80));
        const socket =
            proxy.protocol === "https:"
                ? tls.connect({
                      host: proxyHost,
                      port: proxyPort,
                      ...(proxySn ? { servername: proxySn } : {}),
                  })
                : net.connect({
                      host: proxyHost,
                      port: proxyPort,
                  });

        let settled = false;
        const headerChunks: Buffer[] = [];

        const cleanup = () => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", onAbort);
            socket.removeListener("data", onData);
            socket.removeListener("error", onError);
            socket.removeListener("close", onCloseBeforeTunnel);
        };

        const fail = (err: TolerantHttpError) => {
            if (settled) return;
            settled = true;
            cleanup();
            socket.destroy();
            reject(err);
        };

        const onAbort = () => {
            fail(new TolerantHttpError("ABORTED", "Request aborted during proxy CONNECT handshake"));
        };

        const timer = setTimeout(() => {
            fail(new TolerantHttpError("TIMEOUT", `Proxy CONNECT timed out after ${timeoutMs}ms`));
        }, timeoutMs);

        const onError = (err: Error) => {
            fail(new TolerantHttpError("PROXY_ERROR", `Proxy connection failed: ${err.message}`, { cause: err }));
        };

        const onCloseBeforeTunnel = () => {
            fail(new TolerantHttpError("PROXY_ERROR", "Proxy closed socket before CONNECT tunnel was established"));
        };

        const onData = (chunk: Buffer) => {
            headerChunks.push(chunk);
            const buf = Buffer.concat(headerChunks);
            const sep = findHeaderSeparator(buf);
            if (!sep) {
                if (buf.length > 32 * 1024) {
                    fail(new TolerantHttpError("PROXY_ERROR", "Proxy CONNECT response header exceeded 32KB"));
                }
                return;
            }
            const headLine = buf.subarray(0, sep.sepIndex).toString("latin1").split(/\r?\n/)[0] ?? "";
            const statusMatch = headLine.match(/^HTTP\/1\.[01]\s+(\d{3})/);
            const statusCode = statusMatch?.[1] ? Number.parseInt(statusMatch[1], 10) : 0;
            if (statusCode !== 200) {
                fail(new TolerantHttpError("PROXY_ERROR", `Proxy CONNECT rejected with status: ${headLine}`));
                return;
            }
            const leftover = buf.subarray(sep.sepIndex + sep.sepLength);
            settled = true;
            cleanup();
            if (leftover.length > 0) {
                socket.unshift(leftover);
            }
            resolve(socket);
        };

        signal?.addEventListener("abort", onAbort, { once: true });
        socket.on("error", onError);
        socket.on("close", onCloseBeforeTunnel);
        socket.on("data", onData);

        const onConnected = () => {
            const targetAuthority = `${targetHost}:${targetPort}`;
            const lines = [
                `CONNECT ${targetAuthority} HTTP/1.1`,
                `Host: ${targetAuthority}`,
                `Proxy-Connection: Keep-Alive`,
            ];
            if (proxy.username || proxy.password) {
                const creds = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`;
                lines.push(`Proxy-Authorization: Basic ${Buffer.from(creds, "utf8").toString("base64")}`);
            }
            lines.push("", "");
            socket.write(lines.join("\r\n"));
        };

        if (proxy.protocol === "https:") {
            socket.once("secureConnect", onConnected);
        } else {
            socket.once("connect", onConnected);
        }
    });
}

function resolveTlsServername(hostname: string, explicitServername?: string): string | undefined {
    const candidate = (explicitServername ?? hostname).replace(/^\[|\]$/g, "");
    if (!candidate || net.isIP(candidate) !== 0) {
        return undefined;
    }
    return candidate;
}

function normalizeTlsCa(
    ca: TolerantHttpOptions["ca"],
): string | Buffer | Array<string | Buffer> | undefined {
    if (ca === undefined) return undefined;
    if (typeof ca === "string" || Buffer.isBuffer(ca)) return ca;
    return [...ca];
}

async function openTransportStream(
    targetUrl: URL,
    options: TolerantHttpOptions,
    timeoutMs: number,
): Promise<Duplex> {
    const protocol = targetUrl.protocol as "http:" | "https:";
    if (protocol !== "https:" && protocol !== "http:") {
        throw new TolerantHttpError("NETWORK_ERROR", `Unsupported protocol "${targetUrl.protocol}"`);
    }
    const rawHost = targetUrl.hostname.replace(/^\[|\]$/g, "");
    const port = Number(targetUrl.port || (protocol === "https:" ? 443 : 80));
    const tlsServername = resolveTlsServername(rawHost, options.servername);
    const normalizedCa = normalizeTlsCa(options.ca);

    if (options.connectSocket) {
        return await options.connectSocket({
            host: rawHost,
            port,
            protocol,
            servername: tlsServername ?? "",
        });
    }

    if (options.proxyUrl) {
        const proxy = new URL(options.proxyUrl);
        const tunnelSocket = await establishHttpProxyTunnel(
            proxy,
            rawHost,
            port,
            timeoutMs,
            options.signal,
        );
        if (protocol === "http:") {
            return tunnelSocket;
        }
        return tls.connect({
            socket: tunnelSocket,
            ...(tlsServername ? { servername: tlsServername } : {}),
            rejectUnauthorized: options.rejectUnauthorized ?? true,
            ...(normalizedCa !== undefined ? { ca: normalizedCa } : {}),
        });
    }

    if (protocol === "http:") {
        return net.connect({
            host: rawHost,
            port,
        });
    }

    return tls.connect({
        host: rawHost,
        port,
        ...(tlsServername ? { servername: tlsServername } : {}),
        rejectUnauthorized: options.rejectUnauthorized ?? true,
        ...(normalizedCa !== undefined ? { ca: normalizedCa } : {}),
    });
}

async function executeSingleHop(
    targetUrl: URL,
    options: TolerantHttpOptions,
): Promise<Omit<TolerantHttpResponse, "finalUrl" | "redirected">> {
    const signal = options.signal;
    if (signal?.aborted) {
        throw new TolerantHttpError("ABORTED", "Request aborted before connection");
    }

    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    const method = options.method ?? "GET";

    const socket = await openTransportStream(targetUrl, options, timeoutMs);

    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            socket.destroy();
            reject(new TolerantHttpError("ABORTED", "Request aborted after connection open"));
            return;
        }

        const chunks: Buffer[] = [];
        let receivedBytes = 0;
        let settled = false;

        const cleanup = () => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", onAbort);
        };

        const finishWithError = (err: TolerantHttpError) => {
            if (settled) return;
            settled = true;
            cleanup();
            socket.destroy();
            reject(err);
        };

        const onAbort = () => {
            finishWithError(new TolerantHttpError("ABORTED", `HTTP request to ${targetUrl.href} was aborted`));
        };

        const timer = setTimeout(() => {
            finishWithError(
                new TolerantHttpError("TIMEOUT", `HTTP request to ${targetUrl.href} timed out after ${timeoutMs}ms`),
            );
        }, timeoutMs);

        signal?.addEventListener("abort", onAbort, { once: true });

        const mergedHeaders: Record<string, string> = {
            Host: targetUrl.host,
            "User-Agent": DEFAULT_DESKTOP_UA,
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
            "Accept-Encoding": "gzip, deflate, br",
            Connection: "close",
        };

        if (options.headers) {
            for (const [k, v] of Object.entries(options.headers)) {
                // 移除大小写不同但同名的默认头，以调用方为准
                for (const existingKey of Object.keys(mergedHeaders)) {
                    if (existingKey.toLowerCase() === k.toLowerCase()) {
                        delete mergedHeaders[existingKey];
                    }
                }
                mergedHeaders[sanitizeHeaderToken(k)] = sanitizeHeaderToken(v);
            }
        }
        // 强制 Connection: close 以便服务端在发完响应后立即发送 FIN 触发 end
        mergedHeaders["Connection"] = "close";

        const pathAndQuery = `${targetUrl.pathname || "/"}${targetUrl.search}`;
        const reqLines = [`${method} ${pathAndQuery} HTTP/1.1`];
        for (const [k, v] of Object.entries(mergedHeaders)) {
            reqLines.push(`${k}: ${v}`);
        }
        reqLines.push("", "");
        const requestPayload = reqLines.join("\r\n");

        socket.on("data", (chunk: Buffer | Uint8Array) => {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            receivedBytes += buf.length;
            if (receivedBytes > maxBytes) {
                finishWithError(
                    new TolerantHttpError("MAX_BYTES", `Response exceeded maxBytes limit (${maxBytes} bytes)`),
                );
                return;
            }
            chunks.push(buf);
        });

        socket.on("error", (err: Error) => {
            finishWithError(
                new TolerantHttpError("NETWORK_ERROR", `Transport error on ${targetUrl.href}: ${err.message}`, {
                    cause: err,
                }),
            );
        });

        const finalizeBuffer = () => {
            if (settled) return;
            settled = true;
            cleanup();
            try {
                const fullBuffer = Buffer.concat(chunks);
                const parsed = parseTolerantHttp11Response(fullBuffer, method, maxBytes);
                resolve(parsed);
            } catch (err) {
                if (err instanceof TolerantHttpError) {
                    reject(err);
                } else {
                    reject(
                        new TolerantHttpError(
                            "PARSE_ERROR",
                            err instanceof Error ? err.message : String(err),
                            { cause: err },
                        ),
                    );
                }
            } finally {
                socket.destroy();
            }
        };

        socket.once("end", finalizeBuffer);
        socket.once("close", () => {
            if (!settled && chunks.length > 0) {
                finalizeBuffer();
            } else if (!settled) {
                finishWithError(
                    new TolerantHttpError("NETWORK_ERROR", `Socket closed before receiving any data from ${targetUrl.href}`),
                );
            }
        });

        const writeRequest = () => {
            if (!settled) {
                socket.write(requestPayload);
            }
        };

        if (socket instanceof tls.TLSSocket && !socket.encrypted) {
            writeRequest();
        } else if (socket instanceof tls.TLSSocket) {
            const isConnecting = Boolean((socket as unknown as { connecting?: boolean }).connecting);
            if (!isConnecting && (socket.authorized || options.rejectUnauthorized === false)) {
                writeRequest();
            } else {
                socket.once("secureConnect", writeRequest);
            }
        } else if (socket instanceof net.Socket && socket.connecting) {
            socket.once("connect", writeRequest);
        } else {
            writeRequest();
        }
    });
}

/**
 * 发起宽容 HTTP/1.1 请求（自动跟随站内重定向、展开折行头、解码 chunked 与压缩包）。
 */
export async function tolerantTlsRequest(
    input: string | URL,
    options: TolerantHttpOptions = {},
): Promise<TolerantHttpResponse> {
    let currentUrl = input instanceof URL ? new URL(input.href) : new URL(input);
    const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
    let redirectsFollowed = 0;

    for (;;) {
        const res = await executeSingleHop(currentUrl, options);
        const location = res.headers["location"];
        const isRedirect =
            (res.status === 301 || res.status === 302 || res.status === 303 || res.status === 307 || res.status === 308) &&
            typeof location === "string" &&
            location.length > 0;

        if (!isRedirect) {
            return {
                ...res,
                finalUrl: currentUrl.href,
                redirected: redirectsFollowed > 0,
            };
        }

        if (redirectsFollowed >= maxRedirects) {
            throw new TolerantHttpError(
                "REDIRECT_ERROR",
                `Exceeded maxRedirects (${maxRedirects}) while requesting ${String(input)}`,
            );
        }

        let nextUrl: URL;
        try {
            nextUrl = new URL(location, currentUrl);
        } catch (err) {
            throw new TolerantHttpError("REDIRECT_ERROR", `Invalid redirect Location header: "${location}"`, {
                cause: err,
            });
        }

        if (options.validateRedirect) {
            const violation = options.validateRedirect(nextUrl, currentUrl);
            if (violation) {
                throw new TolerantHttpError("REDIRECT_ERROR", violation);
            }
        }

        currentUrl = nextUrl;
        redirectsFollowed++;
    }
}
