/**
 * 下载：来源模块的一切 HTTP 请求都经这里（docs/specs/runtime/plugin-sources.md 输出 3 到 5）。
 *
 * 一次下载是一串“跳”，每一跳依次做：
 * 1. 按这一跳的地址来源查信任分级（第一跳是调用方给的 `trust`，重定向来的一律 `remote`）；
 * 2. 按镜像表替换前缀；替换成功时再按 `user` 的规则查替换后的地址（镜像表是用户亲手写的）；
 * 3. 请求，`redirect: "manual"`：重定向由这里跟，至多 5 跳，每一跳都重新过镜像表、重新交给 `fetch` 选路；
 * 4. 从 https 重定向到 http 不许，哪怕 http 地址按规则本来能发。
 *
 * 镜像表按“逻辑地址”替换：重定向来的相对地址按这一跳实际请求的地址解析，所以镜像自己的相对重定向落在镜像上，而它给出的
 * 绝对地址要过 `remote` 的规则。同一次下载里每个镜像前缀至多替换一次（`pickMirror` 的 `used`），不会无限套下去。
 *
 * 正文边收边算 sha256、边数字节：超过上限就中止，不先读完再看；sha256 按 `fetch` 交出的字节算（传输层解码之后）。结果放在
 * 内存里：包至多 64 MiB，查询应答至多 1 MiB，落盘与解包是暂存的事。
 *
 * 调用方可以依赖：镜像表为空时，注入的 `fetch` 收到的就是逻辑地址，第一跳与每次重定向都是（`new URL` 规范化之后的 `href`）。
 * 要限定能访问哪些主机、或在测试里把请求改道的调用方，在 `fetch` 外面包一层就够，这里没有专门的选项。
 */

import {createHash} from "node:crypto";

import {addressProblem} from "./address";
import type {Trust} from "./address";
import {failure} from "./download-failure";
import type {DownloadFailure} from "./download-failure";
import {pickMirror} from "./mirrors";
import type {Mirror} from "./mirrors";

/** 上限与截止（docs/specs/runtime/plugin-sources.md 输出 5）。 */
export const DOWNLOAD_LIMITS = Object.freeze({
    packageBytes: 64 * 1024 * 1024,
    queryBytes: 1024 * 1024,
    queryTimeoutMs: 30_000,
    packageTimeoutMs: 10 * 60_000,
    maxRedirects: 5,
});

/**
 * 调用方注入的 `fetch`：形如网络出口的 `fetchFor()` 交回的函数（选不出路时 reject `EgressError`，请求没有发出）。
 * 这里只用 `string` 地址与 `RequestInit`，测试能用几行代码替身；`typeof fetch` 可以直接赋给它。
 */
export type SourceFetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface DownloadOptions {
    readonly fetch: SourceFetch;
    readonly mirrors: ReadonlyArray<Mirror>;
    /** 正文的字节上限；超过就中止。 */
    readonly limit: number;
    /** 期望的 sha256（十六进制小写）；给了就核对，不符 `checksum-mismatch`。 */
    readonly sha256?: string;
    readonly signal?: AbortSignal;
    /** 第一跳的地址从哪来：用户亲手写的是 `user`，来自应答、Atom 或索引的是 `remote`。没有缺省值，调用方必须想清楚。 */
    readonly trust: Trust;
    /** 整次下载的截止，含重定向与读正文；缺省查询的 30 秒。 */
    readonly timeoutMs?: number;
    /** 附加的请求头，例如条件请求的 `If-None-Match`。 */
    readonly headers?: Readonly<Record<string, string>>;
    /** 测试用：来自应答的地址也按用户的规则（假服务在回环地址上、走 http）。产品代码不传。 */
    readonly relaxRemote?: boolean;
    /** 毫秒时钟，换算 `Retry-After` 用。 */
    readonly now?: () => number;
    /**
     * 缺省 `GET`。`HEAD` 只问地址在不在：不读正文、不拿应答的 `Content-Length` 与 `limit` 比（它说的是 `GET` 会收到多少），
     * `sha256` 选项不核对。
     */
    readonly method?: "GET" | "HEAD";
}

export interface DownloadSuccess {
    readonly ok: true;
    /** 最后一跳应答的状态码：200 到 299，或 304（带了条件请求头且没有变）。 */
    readonly status: number;
    /** 304 与 `HEAD` 时是空的。 */
    readonly bytes: Uint8Array;
    /** 收到的字节的 sha256，十六进制小写；304 与 `HEAD` 时为 null。 */
    readonly sha256: string | null;
    readonly etag: string | null;
    /** 最后一跳的逻辑地址（替换镜像之前、重定向之后）。 */
    readonly url: string;
}

export type DownloadResult = DownloadSuccess | DownloadFailure;

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/** `Retry-After`：秒数或 HTTP 日期，换算成 ISO 时刻；读不懂时为 null。 */
export function retryAtOf(header: string | null, now: number): string | null {
    if (header === null) return null;
    const text = header.trim();
    if (/^\d+$/u.test(text)) return new Date(now + Number(text) * 1000).toISOString();
    const at = Date.parse(text);
    return Number.isNaN(at) ? null : new Date(at).toISOString();
}

/** `fetchFor` 选不出路时抛 `EgressError`（nb-host，这个目录不引用它）：按名字认，码在 `code` 上。 */
function egressCodeOf(error: unknown): string | null {
    if (error instanceof Error && error.name === "EgressError") {
        const code = (error as Error & {code?: unknown}).code;
        return typeof code === "string" ? code : "unknown";
    }
    return null;
}

function toHex(bytes: Uint8Array): string {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function download(url: string, options: DownloadOptions): Promise<DownloadResult> {
    const now = options.now ?? Date.now;
    const deadline = AbortSignal.timeout(options.timeoutMs ?? DOWNLOAD_LIMITS.queryTimeoutMs);
    // 超过上限时自己中止读取，原因记在 `overflow` 上，不与调用方的中止、截止混淆。
    const overflow = new AbortController();
    const signals = [deadline, overflow.signal, ...(options.signal === undefined ? [] : [options.signal])];
    const signal = AbortSignal.any(signals);
    const interrupted = (): DownloadFailure => {
        if (options.signal?.aborted === true) return failure("source-unreachable", "请求已取消", {cause: "cancelled"});
        if (deadline.aborted) return failure("source-unreachable", "请求超时", {cause: "timeout"});
        return failure("source-unreachable", `应答超过 ${String(options.limit)} 字节的上限`, {cause: "too-large"});
    };

    let logical: URL;
    try {
        logical = new URL(url);
    } catch {
        return failure("source-invalid", `不是合法的地址：${url}`);
    }
    const used = new Set<number>();
    let previous: URL | null = null;
    for (let hop = 0; ; hop += 1) {
        const problem = addressProblem(logical, hop === 0 ? options.trust : "remote", options.relaxRemote);
        if (problem !== null) return failure("source-invalid", `${problem}：${logical.origin}`);
        // `href` 已规范主机大小写、默认端口与路径，镜像的 `from` 按它做前缀比较。
        const picked = pickMirror(logical.href, options.mirrors, used);
        let actual = logical;
        if (picked !== null) {
            used.add(picked.index);
            try {
                actual = new URL(picked.url);
            } catch {
                return failure("source-invalid", `镜像替换出的地址不合法：${picked.url}`);
            }
            const mirrored = addressProblem(actual, "user");
            if (mirrored !== null) return failure("source-invalid", `镜像表：${mirrored}`);
        }
        if (previous?.protocol === "https:" && actual.protocol === "http:") return failure("source-invalid", `不许从 https 跳到 http：${actual.origin}`);
        previous = actual;

        let response: Response;
        try {
            response = await options.fetch(actual.href, {redirect: "manual", signal, ...(options.method === "HEAD" ? {method: "HEAD"} : {}), ...(options.headers === undefined ? {} : {headers: {...options.headers}})});
        } catch (error) {
            if (signal.aborted) return interrupted();
            const egress = egressCodeOf(error);
            const message = error instanceof Error ? error.message : String(error);
            if (egress !== null) return failure("source-unreachable", `网络出口没有选出路：${message}`, {cause: "egress", egressCode: egress});
            return failure("source-unreachable", `连不上 ${actual.origin}：${message}`, {cause: "network"});
        }

        if (REDIRECT_STATUSES.has(response.status)) {
            await response.body?.cancel().catch(() => undefined);
            if (hop >= DOWNLOAD_LIMITS.maxRedirects) return failure("source-unreachable", `重定向超过 ${String(DOWNLOAD_LIMITS.maxRedirects)} 跳`, {cause: "redirects", status: response.status});
            const location = response.headers.get("location");
            if (location === null || location === "") return failure("source-unreachable", `${String(response.status)} 重定向没有给出地址`, {cause: "status", status: response.status});
            try {
                logical = new URL(location, actual);
            } catch {
                return failure("source-invalid", `重定向的地址不合法：${location}`);
            }
            continue;
        }
        return await finish(response, logical, options, now, interrupted, signal, overflow);
    }
}

/** 最后一跳的应答：按状态码分类，成功时读正文。 */
async function finish(response: Response, logical: URL, options: DownloadOptions, now: () => number, interrupted: () => DownloadFailure, signal: AbortSignal, overflow: AbortController): Promise<DownloadResult> {
    const status = response.status;
    if (status === 304) {
        await response.body?.cancel().catch(() => undefined);
        return {ok: true, status, bytes: new Uint8Array(0), sha256: null, etag: response.headers.get("etag"), url: logical.href};
    }
    if (status < 200 || status > 299) {
        await response.body?.cancel().catch(() => undefined);
        const retryAfter = response.headers.get("retry-after");
        if (status === 429 || (status === 403 && retryAfter !== null)) {
            const retryAt = retryAtOf(retryAfter, now());
            return failure("rate-limited", `${logical.hostname} 限流了请求${retryAt === null ? "" : `，${retryAt} 之后再试`}`, {status, retryAt});
        }
        if (status === 404 || status === 410) return failure("source-not-found", `${logical.href} 不存在（${String(status)}）`, {status});
        return failure("source-unreachable", `${logical.hostname} 应答了 ${String(status)}`, {cause: "status", status});
    }

    if (options.method === "HEAD") {
        await response.body?.cancel().catch(() => undefined);
        return {ok: true, status, bytes: new Uint8Array(0), sha256: null, etag: response.headers.get("etag"), url: logical.href};
    }

    const declared = Number(response.headers.get("content-length") ?? Number.NaN);
    if (Number.isFinite(declared) && declared > options.limit) {
        await response.body?.cancel().catch(() => undefined);
        return failure("source-unreachable", `应答有 ${String(declared)} 字节，超过 ${String(options.limit)} 字节的上限`, {cause: "too-large", status});
    }
    const chunks: Uint8Array[] = [];
    const hash = createHash("sha256");
    let total = 0;
    try {
        const reader = response.body?.getReader();
        while (reader !== undefined) {
            const {done, value} = await reader.read();
            if (done) break;
            total += value.length;
            if (total > options.limit) {
                overflow.abort();
                await reader.cancel().catch(() => undefined);
                return interrupted();
            }
            hash.update(value);
            chunks.push(value);
        }
    } catch (error) {
        if (signal.aborted) return interrupted();
        return failure("source-unreachable", `读取应答时中断：${error instanceof Error ? error.message : String(error)}`, {cause: "network", status});
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
    }
    const sha256 = toHex(hash.digest());
    if (options.sha256 !== undefined && sha256 !== options.sha256.toLowerCase()) {
        const encoding = response.headers.get("content-encoding");
        const note = encoding === null || encoding === "" || encoding === "identity" ? "" : `；应答带 Content-Encoding: ${encoding}，校验按解码之后的字节算`;
        return failure("checksum-mismatch", `下载到的内容的 sha256 是 ${sha256}，与期望的 ${options.sha256} 不符${note}`, {status});
    }
    return {ok: true, status, bytes, sha256, etag: response.headers.get("etag"), url: logical.href};
}
