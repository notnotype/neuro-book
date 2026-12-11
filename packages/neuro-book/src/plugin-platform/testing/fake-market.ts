/**
 * 本机的假市场：`Bun.serve` 在回环地址上出索引文件（市场客户端的测试与命令行的测试共用）。测试按路径放文档，经镜像表或
 * 官方市场地址的环境变量接入。文档可以带 ETag（`If-None-Match` 对上时应答 304）、指定状态码，或设 `gate` 让应答等一等。
 *
 * `sign(路径, …)` 之后，请求 `<路径>.sig` 时按那份文档此刻的正文现签；显式放一份 `<路径>.sig` 的文档就用它（坏签名、旧签名）。
 */

import {generateSigningKey, signIndex} from "@notnotype/nb-plugin-format/signature";
import type {SignatureFormat} from "@notnotype/nb-plugin-format/signature";

import type {PlatformProfile} from "../shared/profile";

export interface FakeDocument {
    /** 对象按 JSON 写出；字符串与字节原样（插件包）。 */
    body: unknown;
    etag?: string;
    status?: number;
    /** 设了它，应答要等它 resolve：测试借此在“正在取”时再发一个请求。应答的是收到请求时放着的那一份。 */
    gate?: Promise<void>;
}

export interface FakeSigner {
    readonly format: SignatureFormat;
    readonly privateKeyPem: string;
    /** 签发时刻；缺省取系统时间。 */
    readonly now?: () => number;
}

/** 文档正文的字节：对象按 JSON 写出。签名与应答用同一个函数。 */
const bytesOf = (body: unknown): Uint8Array => (body instanceof Uint8Array ? body : new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body)));

export class FakeMarket {
    readonly server: ReturnType<typeof Bun.serve>;
    readonly documents = new Map<string, FakeDocument>();
    private readonly signers = new Map<string, FakeSigner>();
    /** 当官方市场接入时用的钥：一个假市场一把，同一个测试里重启后缓存仍认。 */
    private officialKey: ReturnType<typeof generateSigningKey> | null = null;
    /** 收到的请求：路径与 If-None-Match，按先后。 */
    readonly requests: Array<{readonly path: string; readonly ifNoneMatch: string | null}> = [];
    /** 同上的请求，路径带查询串。 */
    readonly addresses: string[] = [];

    constructor() {
        this.server = Bun.serve({port: 0, hostname: "127.0.0.1", fetch: (request) => this.handle(request)});
    }

    get origin(): string {
        return `http://127.0.0.1:${String(this.server.port)}`;
    }

    /** 放（或换）一份文档。 */
    put(path: string, document: FakeDocument): void {
        this.documents.set(path, document);
    }

    /**
     * 把 `url` 当官方市场接入：给它路径上的索引签名，交回地址与测试公钥两个环境变量。`url` 可以是经镜像表指到这里的地址。
     */
    officialEnv(profile: PlatformProfile, url: string, now?: () => number): Record<string, string> {
        this.officialKey ??= generateSigningKey();
        const key = this.officialKey;
        this.sign(new URL(url).pathname, {format: profile.marketSignature, privateKeyPem: key.privateKeyPem, ...(now === undefined ? {} : {now})});
        return {[profile.officialMarket.urlEnv]: url, [profile.officialMarket.keysEnv]: JSON.stringify([{generation: 1, publicKey: key.publicKey.text}])};
    }

    /** 之后这个路径的索引有签名文件；换钥就再调一次。 */
    sign(path: string, signer: FakeSigner): void {
        this.signers.set(path, signer);
    }

    /** 路径此刻的签名文件内容（测试借此存一份旧签名，之后再放回去）。 */
    signatureOf(path: string): Record<string, unknown> {
        const signer = this.signers.get(path);
        const document = this.documents.get(path);
        if (signer === undefined || document === undefined) throw new Error(`没有可签的文档：${path}`);
        return {...signIndex(signer.format, {indexBytes: bytesOf(document.body), privateKeyPem: signer.privateKeyPem, generatedAtMs: (signer.now ?? Date.now)()})};
    }

    private async handle(request: Request): Promise<Response> {
        const path = new URL(request.url).pathname;
        const ifNoneMatch = request.headers.get("if-none-match");
        this.requests.push({path, ifNoneMatch});
        this.addresses.push(`${path}${new URL(request.url).search}`);
        const indexPath = path.endsWith(".sig") ? path.slice(0, -4) : null;
        const document = this.documents.get(path)
            ?? (indexPath !== null && this.signers.has(indexPath) && this.documents.has(indexPath) ? {body: this.signatureOf(indexPath)} : undefined);
        if (document === undefined) return new Response("not found", {status: 404});
        if (document.gate !== undefined) await document.gate;
        if (document.etag !== undefined && ifNoneMatch === document.etag) return new Response(null, {status: 304, headers: {etag: document.etag}});
        return new Response(bytesOf(document.body), {status: document.status ?? 200, headers: {"content-type": "application/json", ...(document.etag === undefined ? {} : {etag: document.etag})}});
    }

    stop(): void {
        void this.server.stop(true);
    }
}

/** 一个合格的版本项（索引里的写法：包说明去掉 `file`、加上 `url`）。 */
export function marketVersionItem(profile: PlatformProfile, id: string, version: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id,
        version,
        engines: {[profile.format.platform.engine]: `^${profile.productVersion}`},
        contributes: {serverCode: false, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 0},
        size: 10,
        sha256: "a".repeat(64),
        url: `packages/${id}-${version}.zip`,
        ...overrides,
    };
}

/** 一个合格的索引；`plugins` 缺省是一个插件。 */
export function marketIndexDocument(profile: PlatformProfile, name: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        schema: profile.marketSchema,
        name,
        plugins: [{id: "example.notes", displayName: "Notes", versions: [marketVersionItem(profile, "example.notes", "1.0.0")]}],
        ...overrides,
    };
}
