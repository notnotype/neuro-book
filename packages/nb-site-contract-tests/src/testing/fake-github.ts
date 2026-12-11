/**
 * 假 GitHub（`site.market` 输出 3、5、8、10、11；`runtime.plugin-sources` 输出 7）：只给市场的合同测试用。
 *
 * 市场进程设了 `NB_SITE_MARKET_TEST_GITHUB` 时，发往 `github.com`、`release-assets.githubusercontent.com`、
 * `objects.githubusercontent.com` 的请求改发到这里，原主机名放在请求头 `X-Fake-Host`，路径与查询串不变。回跳转时
 * `Location` 写原样的 https 地址，由市场再改发一次。
 *
 * 照真实 GitHub 的几点：`releases.atom` 只给最近 10 个，带 ETag、认条件请求；条目 id 里有数字仓库 id；附件地址先 302 到
 * `release-assets`；改名后旧路径 301 到新路径，数字 id 不变。不含断言。
 */

import {createHash} from "node:crypto";

const GITHUB_HOST = "github.com";
const ASSET_HOSTS = new Set(["release-assets.githubusercontent.com", "objects.githubusercontent.com"]);
const ATOM_LIMIT = 10;

export type FakeContent = Uint8Array | string;

/** 收到的一个请求；`host` 是 `X-Fake-Host`，没带时为空串。 */
export interface FakeRequest {
    readonly method: string;
    readonly host: string;
    readonly path: string;
    readonly search: string;
    readonly headers: Headers;
}

export interface FakeFailure {
    readonly status: number;
    /** 写成 `Retry-After` 头（秒）。 */
    readonly retryAfterSeconds?: number;
    /** 写成 `Location` 头；配 3xx 状态让任意一个请求（例如 `releases.atom`）跳到别处。 */
    readonly location?: string;
}

export interface FakeRepository {
    /** 现在的 `owner/repo`。 */
    readonly path: string;
    readonly id: number;
    /** 发一个 Release，排到最前（最新）。不给文件时只有标签：之后用 `upload` 补包说明。同一个标签再发一次替换原来的。 */
    release(tag: string, files?: Readonly<Record<string, FakeContent>>): void;
    /** 给已有的标签加一个附件或换掉同名的（`--clobber`）；不改变 `releases.atom`。 */
    upload(tag: string, file: string, content: FakeContent): void;
    removeAsset(tag: string, file: string): void;
    removeRelease(tag: string): void;
    /** 让一个附件跳到别的地址（例如名单外的主机）。 */
    redirectAsset(tag: string, file: string, location: string): void;
    /** 改名或转让：数字 id 不变，旧路径从此 301 到新路径。 */
    rename(path: string): void;
    /** 同一个路径换成另一个仓库：数字 id 变了。 */
    setId(id: number): void;
}

export interface FakeGithub {
    /** 根地址，不带末尾的 `/`，直接用作 `NB_SITE_MARKET_TEST_GITHUB`。 */
    readonly url: string;
    /** 建一个仓库（`owner/repo`）；已经建过时交回它。`id` 缺省自动给一个。 */
    repository(path: string, options?: {readonly id?: number}): FakeRepository;
    removeRepository(path: string): void;
    /**
     * 让符合 `match` 的请求回 `failure`，`times` 次之后恢复（缺省一直）。返回撤掉它的函数。
     * 例：`fail((r) => r.method === "HEAD", {status: 404})`、`fail((r) => r.path.endsWith(".atom"), {status: 429, retryAfterSeconds: 60}, 1)`。
     */
    fail(match: (request: FakeRequest) => boolean, failure: FakeFailure, times?: number): () => void;
    /** 挡住符合 `match` 的请求：收到并记进 `requests()`，调用返回的函数之后才应答。测“检查进行中”用。 */
    hold(match: (request: FakeRequest) => boolean): () => void;
    requests(): readonly FakeRequest[];
    /** 没带 `X-Fake-Host` 或主机不在三台之内的请求：改发写错时出现在这里。 */
    unexpected(): readonly FakeRequest[];
    clearRequests(): void;
    close(): Promise<void>;
}

interface Asset {
    readonly key: string;
    readonly content: Uint8Array;
}

interface Release {
    readonly tag: string;
    readonly updated: string;
    readonly assets: Map<string, Asset>;
    readonly redirects: Map<string, string>;
}

interface Repo {
    path: string;
    id: number;
    releases: Release[];
}

function xml(text: string): string {
    return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function atom(repo: Repo): string {
    const base = `https://github.com/${repo.path}`;
    const entries = repo.releases.slice(0, ATOM_LIMIT).map(
        (release) => `  <entry>
    <id>tag:github.com,2008:Repository/${String(repo.id)}/${xml(release.tag)}</id>
    <updated>${release.updated}</updated>
    <link rel="alternate" type="text/html" href="${xml(`${base}/releases/tag/${encodeURIComponent(release.tag)}`)}"/>
    <title>${xml(release.tag)}</title>
    <content type="html">&lt;p&gt;Release&lt;/p&gt;</content>
    <author>
      <name>author</name>
    </author>
  </entry>`,
    );
    return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/" xml:lang="en-US">
  <id>tag:github.com,2008:${xml(`${base}/releases`)}</id>
  <link type="text/html" rel="alternate" href="${xml(`${base}/releases`)}"/>
  <link type="application/atom+xml" rel="self" href="${xml(`${base}/releases.atom`)}"/>
  <title>Release notes from ${xml(repo.path.split("/")[1] ?? "")}</title>
  <updated>${repo.releases[0]?.updated ?? "2026-01-01T00:00:00Z"}</updated>
${entries.join("\n")}
</feed>
`;
}

export function startFakeGithub(): FakeGithub {
    /** 按小写路径找：GitHub 的 owner 与仓库名不分大小写。 */
    const repos = new Map<string, Repo>();
    const renamed = new Map<string, Repo>();
    /** 附件键到内容：`release-assets` 上的地址只认键，换过附件后旧地址 404。 */
    const assets = new Map<string, Uint8Array>();
    let nextRepoId = 500_000;
    let nextAsset = 0;
    let releases = 0;
    const requests: FakeRequest[] = [];
    const unexpected: FakeRequest[] = [];
    let failures: {match: (request: FakeRequest) => boolean; failure: FakeFailure; times: number}[] = [];
    let holds: {match: (request: FakeRequest) => boolean; released: Promise<void>; release: () => void}[] = [];

    const answer = (request: FakeRequest): Response => {
        const failing = failures.find((entry) => entry.times > 0 && entry.match(request));
        if (failing !== undefined) {
            failing.times -= 1;
            const {status, retryAfterSeconds, location} = failing.failure;
            const headers = new Headers();
            if (retryAfterSeconds !== undefined) headers.set("Retry-After", String(retryAfterSeconds));
            if (location !== undefined) headers.set("Location", location);
            return new Response("injected failure", {status, headers});
        }
        if (request.method !== "GET" && request.method !== "HEAD") return new Response("method", {status: 405});
        if (ASSET_HOSTS.has(request.host)) {
            const content = assets.get(request.path.split("/").at(-1) ?? "");
            if (content === undefined) return new Response("not found", {status: 404});
            return new Response(new Uint8Array(content), {headers: {"Content-Type": "application/octet-stream", "Content-Length": String(content.byteLength)}});
        }
        if (request.host !== GITHUB_HOST) {
            unexpected.push(request);
            return new Response(`fake GitHub got a request without a known X-Fake-Host: "${request.host}"`, {status: 400});
        }
        const [owner, name, ...rest] = request.path.slice(1).split("/").map((part) => decodeURIComponent(part));
        const key = `${owner ?? ""}/${name ?? ""}`.toLowerCase();
        const repo = repos.get(key);
        if (repo === undefined) {
            const moved = renamed.get(key);
            if (moved === undefined) return new Response("Not Found", {status: 404});
            const tail = request.path.split("/").slice(3).join("/");
            return new Response(null, {status: 301, headers: {Location: `https://github.com/${moved.path}/${tail}${request.search}`}});
        }
        if (rest.length === 1 && rest[0] === "releases.atom") {
            const body = atom(repo);
            const etag = `W/"${createHash("sha256").update(body).digest("hex")}"`;
            if (request.headers.get("if-none-match") === etag) return new Response(null, {status: 304, headers: {ETag: etag}});
            return new Response(body, {headers: {"Content-Type": "application/atom+xml; charset=utf-8", ETag: etag}});
        }
        if (rest.length === 4 && rest[0] === "releases" && rest[1] === "download") {
            const [, , tag = "", file = ""] = rest;
            const release = repo.releases.find((candidate) => candidate.tag === tag);
            const redirect = release?.redirects.get(file);
            if (redirect !== undefined) return new Response(null, {status: 302, headers: {Location: redirect}});
            const asset = release?.assets.get(file);
            if (asset === undefined) return new Response("Not Found", {status: 404});
            const location = `https://release-assets.githubusercontent.com/github-production-release-asset/${String(repo.id)}/${asset.key}?sp=r`;
            return new Response(null, {status: 302, headers: {Location: location}});
        }
        return new Response("Not Found", {status: 404});
    };

    const server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        // 挡住的请求可以很久不应答，不让服务端按空闲超时先断开。
        idleTimeout: 0,
        async fetch(incoming) {
            const url = new URL(incoming.url);
            const request: FakeRequest = {
                method: incoming.method,
                host: (incoming.headers.get("x-fake-host") ?? "").toLowerCase(),
                path: url.pathname,
                search: url.search,
                headers: new Headers(incoming.headers),
            };
            requests.push(request);
            await holds.find((entry) => entry.match(request))?.released;
            return answer(request);
        },
    });

    const handle = (repo: Repo): FakeRepository => {
        const releaseOf = (tag: string): Release => {
            const release = repo.releases.find((candidate) => candidate.tag === tag);
            if (release === undefined) throw new Error(`${repo.path} has no release ${tag}`);
            return release;
        };
        const drop = (release: Release, file: string): void => {
            const old = release.assets.get(file);
            if (old !== undefined) assets.delete(old.key);
            release.assets.delete(file);
            release.redirects.delete(file);
        };
        const put = (release: Release, file: string, content: FakeContent): void => {
            drop(release, file);
            nextAsset += 1;
            const bytes = typeof content === "string" ? new TextEncoder().encode(content) : new Uint8Array(content);
            const asset = {key: `asset-${String(nextAsset)}`, content: bytes};
            release.assets.set(file, asset);
            assets.set(asset.key, bytes);
        };
        const removeRelease = (tag: string): void => {
            const release = repo.releases.find((candidate) => candidate.tag === tag);
            if (release === undefined) return;
            for (const file of [...release.assets.keys()]) drop(release, file);
            repo.releases = repo.releases.filter((candidate) => candidate !== release);
        };
        return {
            get path() {
                return repo.path;
            },
            get id() {
                return repo.id;
            },
            release: (tag, files = {}) => {
                removeRelease(tag);
                releases += 1;
                const updated = new Date(Date.UTC(2026, 0, 1) + releases * 1000).toISOString().replace(".000Z", "Z");
                const release: Release = {tag, updated, assets: new Map(), redirects: new Map()};
                for (const [file, content] of Object.entries(files)) put(release, file, content);
                repo.releases.unshift(release);
            },
            upload: (tag, file, content) => put(releaseOf(tag), file, content),
            removeAsset: (tag, file) => drop(releaseOf(tag), file),
            removeRelease,
            redirectAsset: (tag, file, location) => {
                releaseOf(tag).redirects.set(file, location);
            },
            rename: (path) => {
                const from = repo.path.toLowerCase();
                repos.delete(from);
                repo.path = path;
                renamed.delete(path.toLowerCase());
                repos.set(path.toLowerCase(), repo);
                if (from !== path.toLowerCase()) renamed.set(from, repo);
            },
            setId: (id) => {
                repo.id = id;
            },
        };
    };

    return {
        url: `http://127.0.0.1:${String(server.port)}`,
        repository: (path, options = {}) => {
            const existing = repos.get(path.toLowerCase());
            if (existing !== undefined) return handle(existing);
            nextRepoId += 1;
            const repo: Repo = {path, id: options.id ?? nextRepoId, releases: []};
            repos.set(path.toLowerCase(), repo);
            renamed.delete(path.toLowerCase());
            return handle(repo);
        },
        removeRepository: (path) => {
            repos.delete(path.toLowerCase());
        },
        fail: (match, failure, times = Number.POSITIVE_INFINITY) => {
            const entry = {match, failure, times};
            failures.push(entry);
            return () => {
                failures = failures.filter((candidate) => candidate !== entry);
            };
        },
        hold: (match) => {
            const {promise, resolve} = Promise.withResolvers<void>();
            const entry = {match, released: promise, release: resolve};
            holds.push(entry);
            return () => {
                holds = holds.filter((candidate) => candidate !== entry);
                entry.release();
            };
        },
        requests: () => requests,
        unexpected: () => unexpected,
        clearRequests: () => {
            requests.length = 0;
            unexpected.length = 0;
        },
        close: () => {
            for (const entry of holds) entry.release();
            holds = [];
            return server.stop(true);
        },
    };
}
