/**
 * 测试用的 GitHub：订阅与 Release 附件，照 `X-Fake-Host` 约定收市场发来的请求（`collect/egress.ts`）。
 * 黑盒合同测试另有一份更完整的（`nb-site-contract-tests`）；这里只做收录流水线单测用得到的部分。
 */

import {createHash} from "node:crypto";

import {zipSync, type Zippable} from "fflate";

export interface FakeRelease {
    readonly tag: string;
    /** 附件名到内容。 */
    assets: Record<string, string | Uint8Array>;
}

export interface FakeRepo {
    path: string;
    id: number;
    /** 新的在前。 */
    readonly releases: FakeRelease[];
}

export class FakeGithub {
    private readonly repos = new Map<string, FakeRepo>();
    /** 改名后旧地址到新地址。 */
    private readonly moved = new Map<string, string>();
    /** 路径里含这个串的请求按它应答，用来造故障与卡住；给 `undefined` 是照常应答（只想把请求按住一会儿）。 */
    readonly faults = new Map<string, () => Response | undefined | Promise<Response | undefined>>();
    readonly requests: string[] = [];
    private readonly server = Bun.serve({port: 0, hostname: "127.0.0.1", idleTimeout: 0, fetch: (request) => this.answer(request)});

    get url(): string {
        return `http://127.0.0.1:${String(this.server.port)}`;
    }

    stop(): void {
        void this.server.stop(true);
    }

    repo(path: string, id: number): FakeRepo {
        const repo = {path, id, releases: []};
        this.repos.set(path.toLowerCase(), repo);
        return repo;
    }

    rename(from: string, to: string): void {
        const repo = this.repos.get(from.toLowerCase())!;
        this.repos.delete(from.toLowerCase());
        this.moved.set(from.toLowerCase(), to);
        repo.path = to;
        this.repos.set(to.toLowerCase(), repo);
    }

    private async answer(request: Request): Promise<Response> {
        const {pathname} = new URL(request.url);
        this.requests.push(pathname);
        for (const [part, fault] of this.faults) {
            if (!pathname.includes(part)) continue;
            const faked = await fault();
            if (faked !== undefined) return faked;
        }
        const [owner, name, ...rest] = pathname.slice(1).split("/");
        const path = `${owner ?? ""}/${name ?? ""}`;
        const target = this.moved.get(path.toLowerCase());
        if (target !== undefined) return Response.redirect(`https://github.com/${target}/${rest.join("/")}`, 301);
        const repo = this.repos.get(path.toLowerCase());
        if (repo === undefined) return new Response("", {status: 404});
        if (rest[0] === "releases.atom") return this.atom(repo, request);
        const release = repo.releases.find((candidate) => candidate.tag === decodeURIComponent(rest[2] ?? ""));
        const asset = release?.assets[decodeURIComponent(rest[3] ?? "")];
        return asset === undefined ? new Response("", {status: 404}) : new Response(asset);
    }

    private atom(repo: FakeRepo, request: Request): Response {
        const entries = repo.releases
            .map(
                (release) =>
                    `<entry><id>tag:github.com,2008:Repository/${String(repo.id)}/${release.tag}</id>` +
                    `<link rel="alternate" type="text/html" href="https://github.com/${repo.path}/releases/tag/${encodeURIComponent(release.tag)}"/></entry>`,
            )
            .join("");
        const body = `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom">${entries}</feed>`;
        const etag = `W/"${createHash("sha256").update(body).digest("hex").slice(0, 16)}"`;
        if (request.headers.get("If-None-Match") === etag) return new Response(null, {status: 304, headers: {ETag: etag}});
        return new Response(body, {headers: {ETag: etag, "Content-Type": "application/atom+xml"}});
    }
}

/** 往仓库里加一个带插件包与包说明的 Release（格式照 `runtime.plugin-sources`）。 */
/** `infoExtra` 并进包说明（例如 `categories`、`keywords`）。 */
export function release(repo: FakeRepo, id: string, version: string, files: Readonly<Record<string, string>> = {}, infoExtra: Readonly<Record<string, unknown>> = {}): FakeRelease {
    const [publisher, name] = id.split(".");
    const encoder = new TextEncoder();
    const manifest = {publisher, name, version, engines: {neurobook: ">=0.1.0"}, entries: {}};
    const entries: Zippable = {"package.json": encoder.encode(JSON.stringify(manifest))};
    for (const [path, content] of Object.entries(files)) entries[path] = encoder.encode(content);
    const bytes = zipSync(entries);
    const file = `${id}-${version}.nbook.zip`;
    const info = {
        schema: "nbook.plugin-package/v1",
        id,
        version,
        engines: manifest.engines,
        contributes: {serverCode: false, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 0},
        file,
        size: bytes.byteLength,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        ...infoExtra,
    };
    const created = {tag: `v${version}`, assets: {"nbook-plugin.json": JSON.stringify(info), [file]: bytes}};
    repo.releases.unshift(created);
    return created;
}
