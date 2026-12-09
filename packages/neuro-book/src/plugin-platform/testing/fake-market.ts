/**
 * 本机的假市场：`Bun.serve` 在回环地址上出索引文件（市场客户端的测试与命令行的测试共用）。测试按路径放文档，经镜像表或
 * 官方市场地址的环境变量接入。文档可以带 ETag（`If-None-Match` 对上时应答 304）、指定状态码，或设 `gate` 让应答等一等。
 */

import type {PlatformProfile} from "../shared/profile";

export interface FakeDocument {
    /** 对象按 JSON 写出；字符串与字节原样（插件包）。 */
    body: unknown;
    etag?: string;
    status?: number;
    /** 设了它，应答要等它 resolve：测试借此在“正在取”时再发一个请求。 */
    gate?: Promise<void>;
}

export class FakeMarket {
    readonly server: ReturnType<typeof Bun.serve>;
    readonly documents = new Map<string, FakeDocument>();
    /** 收到的请求：路径与 If-None-Match，按先后。 */
    readonly requests: Array<{readonly path: string; readonly ifNoneMatch: string | null}> = [];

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

    private async handle(request: Request): Promise<Response> {
        const path = new URL(request.url).pathname;
        const ifNoneMatch = request.headers.get("if-none-match");
        this.requests.push({path, ifNoneMatch});
        const document = this.documents.get(path);
        if (document === undefined) return new Response("not found", {status: 404});
        if (document.gate !== undefined) await document.gate;
        if (document.etag !== undefined && ifNoneMatch === document.etag) return new Response(null, {status: 304, headers: {etag: document.etag}});
        const body = typeof document.body === "string" || document.body instanceof Uint8Array ? document.body : JSON.stringify(document.body);
        return new Response(body, {status: document.status ?? 200, headers: {"content-type": "application/json", ...(document.etag === undefined ? {} : {etag: document.etag})}});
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
