/**
 * GitHub 来源（github.ts，plugin-sources 输出 7）：本机的 `Bun.serve` 扮演 GitHub，Atom 应答是真实 `releases.atom` 的录制样本
 * （fixtures/README.md），经镜像表把 `https://github.com/` 指到它；请求走真实的 `fetch`，选路与重定向都是 `download` 自己的。
 */

import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {join} from "node:path";

import {afterAll, beforeAll, beforeEach, describe, expect, it} from "bun:test";

import {ACME_PROFILE} from "../../testing/profile";
import type {PackageInfo} from "../../shared/package-format";
import type {Mirror} from "../../shared/mirrors";
import {download} from "./download";
import type {SourceFetch} from "./download";
import {atomUrl, downloadGithubPackage, githubOrigin, listReleaseTags, parseAtomTags, releaseAssetUrl, resolveGithub} from "./github";
import type {GithubCache, GithubOptions, GithubPlan} from "./github";
import {noCompatibleDetail} from "./select";

const ATOM = readFileSync(join(import.meta.dir, "fixtures/vuejs-core-releases.atom"), "utf8");
const REAL_TAGS = ["v3.6.0-rc.18", "v3.5.47", "v3.6.0-rc.17", "v3.6.0-rc.16", "v3.5.46", "v3.6.0-rc.15", "v3.5.45", "v3.6.0-rc.14", "v3.6.0-rc.13", "v3.6.0-rc.12"];
const INFO_FILE = ACME_PROFILE.packageInfoFile;
const sha256Of = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");

/** 假 GitHub 上一个标签的内容。`info` 是包说明（对象，或原文），没有就是 404；`bytes` 是包。 */
interface FakeRelease {
    info?: PackageInfo | string;
    bytes?: Uint8Array;
    /** 包的下载先 302 到这里。 */
    redirectTo?: string;
}

class FakeGithub {
    readonly server: ReturnType<typeof Bun.serve>;
    atom: string | {status: number; retryAfter?: string} = ATOM;
    etag = "W/\"atom-1\"";
    releases = new Map<string, FakeRelease>();
    /** 收到的请求：方法、路径与 If-None-Match。 */
    requests: Array<{path: string; ifNoneMatch: string | null}> = [];

    constructor(private readonly repo: string) {
        this.server = Bun.serve({port: 0, hostname: "127.0.0.1", fetch: (request) => this.handle(request)});
    }

    get mirrors(): Mirror[] {
        return [{from: "https://github.com/", to: `http://127.0.0.1:${String(this.server.port)}/`}];
    }

    get origin(): string {
        return `http://127.0.0.1:${String(this.server.port)}`;
    }

    private handle(request: Request): Response {
        const url = new URL(request.url);
        this.requests.push({path: url.pathname, ifNoneMatch: request.headers.get("if-none-match")});
        const prefix = `/${this.repo}/`;
        if (url.pathname === `${prefix}releases.atom`) {
            if (typeof this.atom !== "string") return new Response("", {status: this.atom.status, headers: this.atom.retryAfter === undefined ? {} : {"retry-after": this.atom.retryAfter}});
            if (request.headers.get("if-none-match") === this.etag) return new Response(null, {status: 304, headers: {etag: this.etag}});
            return new Response(this.atom, {headers: {"content-type": "application/atom+xml", etag: this.etag}});
        }
        const download = new RegExp(`^${prefix.replace(/\//gu, "\\/")}releases\\/download\\/([^/]+)\\/([^/]+)$`, "u").exec(url.pathname);
        if (download !== null) {
            const release = this.releases.get(decodeURIComponent(download[1]!));
            const file = decodeURIComponent(download[2]!);
            if (release === undefined) return new Response("not found", {status: 404});
            if (file === INFO_FILE) {
                if (release.info === undefined) return new Response("not found", {status: 404});
                return new Response(typeof release.info === "string" ? release.info : JSON.stringify(release.info));
            }
            if (release.redirectTo !== undefined) return new Response(null, {status: 302, headers: {location: release.redirectTo}});
            return release.bytes === undefined ? new Response("not found", {status: 404}) : new Response(release.bytes);
        }
        return new Response("not found", {status: 404});
    }

    stop(): void {
        void this.server.stop(true);
    }

    /** 请求过的、不是 Atom 的路径里的标签与文件。 */
    get downloads(): string[] {
        return this.requests.filter((item) => !item.path.endsWith("releases.atom")).map((item) => item.path.replace(/^.*\/releases\/download\//u, ""));
    }
}

function infoOf(version: string, overrides: Partial<PackageInfo> = {}, bytes: Uint8Array = new TextEncoder().encode(`package ${version}`)): PackageInfo {
    return {
        schema: ACME_PROFILE.packageSchema,
        id: "acme.tts",
        version,
        engines: {acme: "^0.1.0"},
        contributes: {serverCode: true, browserCode: false, agentTools: 1, views: 0, skills: 0, profiles: 0},
        file: `acme.tts-${version}${ACME_PROFILE.packageExtension}`,
        size: bytes.length,
        sha256: sha256Of(bytes),
        ...overrides,
    };
}

const realFetch: SourceFetch = (input, init) => fetch(input, init);

/** 内存里的检查状态缓存，记下读写次数。 */
function memoryCache(): GithubCache & {readonly atoms: Map<string, {etag: string; tags: ReadonlyArray<string>}>; readonly infos: Map<string, PackageInfo>} {
    const atoms = new Map<string, {etag: string; tags: ReadonlyArray<string>}>();
    const infos = new Map<string, PackageInfo>();
    return {
        atoms,
        infos,
        atom: (repo) => atoms.get(repo),
        setAtom: (repo, entry) => void atoms.set(repo, entry),
        info: (repo, tag) => infos.get(`${repo}@${tag}`),
        setInfo: (repo, tag, info) => void infos.set(`${repo}@${tag}`, info),
    };
}

let github: FakeGithub;
beforeAll(() => {
    github = new FakeGithub("vuejs/core");
});
afterAll(() => {
    github.stop();
});
beforeEach(() => {
    github.atom = ATOM;
    github.requests = [];
    github.releases = new Map();
});

function options(extra: Partial<GithubOptions> = {}): GithubOptions {
    return {profile: ACME_PROFILE, fetch: realFetch, mirrors: github.mirrors, current: null, relaxRemote: true, ...extra};
}

/** 标准的一组 Release：从新到旧依次是预发布、不兼容、没有包说明、包说明坏了、兼容。 */
function standardReleases(): void {
    github.releases.set("v3.6.0-rc.18", {info: infoOf("1.2.0-rc.1")});
    github.releases.set("v3.5.47", {info: infoOf("1.1.0", {engines: {acme: "^0.2.0"}})});
    github.releases.set("v3.6.0-rc.17", {});
    github.releases.set("v3.6.0-rc.16", {info: "oops, not json"});
    github.releases.set("v3.5.46", {info: infoOf("1.0.0")});
    github.releases.set("v3.5.45", {info: infoOf("0.9.0")});
}

describe("Atom", () => {
    it("真实样本：按 Atom 的先后读出 10 个标签，不读订阅自己的链接", () => {
        expect(parseAtomTags(ATOM)).toEqual(REAL_TAGS);
    });

    it("只有一个条目、标签带转义、没有条目、不是 Atom 时的读法", () => {
        const one = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><link rel="alternate" href="https://github.com/o/r/releases/tag/feature%2Fx"/></entry></feed>`;
        expect(parseAtomTags(one)).toEqual(["feature/x"]);
        expect(parseAtomTags(`<feed xmlns="http://www.w3.org/2005/Atom"><title>empty</title></feed>`)).toEqual([]);
        expect(parseAtomTags("<html><body>rate limited</body></html>")).toBeNull();
        expect(parseAtomTags("")).toBeNull();
    });

    it("取回的标签最多 10 个", () => {
        const many = `<feed>${Array.from({length: 15}, (_, index) => `<entry><link rel="alternate" href="https://github.com/o/r/releases/tag/v${String(index)}"/></entry>`).join("")}</feed>`;
        expect(parseAtomTags(many)).toHaveLength(10);
    });
});

describe("选版本", () => {
    it("从新到旧取包说明，找到第一个兼容的稳定版就停；预发布、不兼容、没有包说明、包说明坏了的都跳过或记下", async () => {
        standardReleases();
        const result = await resolveGithub({repo: "vuejs/core", sel: null}, options({current: "0.9.0"}));
        if (!result.ok) throw new Error(result.detail);
        expect(result.selection.latest?.version).toBe("1.0.0");
        expect(result.selection.latest?.fetch.tag).toBe("v3.5.46");
        expect(result.selection.latest?.fetch.url).toBe("https://github.com/vuejs/core/releases/download/v3.5.46/acme.tts-1.0.0.acme.zip");
        expect(result.selection.newestIncompatible?.version).toBe("1.1.0");
        expect(result.selection.hasUpdate).toBe(true);
        expect(result.skipped.map((item) => [item.tag, item.reason])).toEqual([["v3.6.0-rc.17", "no-package-info"], ["v3.6.0-rc.16", "invalid-package-info"]]);
        // 找到兼容的就停：v3.5.46 之后的标签没有请求过，也没有调用 REST API。
        expect(github.downloads).toEqual(["v3.6.0-rc.18/acme-plugin.json", "v3.5.47/acme-plugin.json", "v3.6.0-rc.17/acme-plugin.json", "v3.6.0-rc.16/acme-plugin.json", "v3.5.46/acme-plugin.json"]);
        expect(github.requests.every((item) => item.path.startsWith("/vuejs/core/"))).toBe(true);
    });

    it("第一个标签就是兼容的稳定版时，只取它的包说明", async () => {
        github.releases.set("v3.6.0-rc.18", {info: infoOf("1.0.0")});
        const result = await resolveGithub({repo: "vuejs/core", sel: null}, options());
        expect(result.ok && result.selection.latest?.version).toBe("1.0.0");
        expect(github.downloads).toEqual(["v3.6.0-rc.18/acme-plugin.json"]);
    });

    it("全部不兼容：latest 为空，说明里写最新版本与它要求的范围", async () => {
        github.releases.set("v3.6.0-rc.18", {info: infoOf("2.0.0", {engines: {acme: "^0.3.0"}})});
        github.releases.set("v3.5.47", {info: infoOf("1.0.0", {engines: {acme: "^0.2.0"}})});
        const result = await resolveGithub({repo: "vuejs/core", sel: null}, options());
        if (!result.ok) throw new Error(result.detail);
        expect(result.selection.latest).toBeNull();
        expect(noCompatibleDetail(result.selection, ACME_PROFILE)).toBe("最新版本 2.0.0 要求 Acme ^0.3.0，当前是 0.1.0");
    });

    it("已装的目标版本更新或相同时没有更新", async () => {
        github.releases.set("v3.6.0-rc.18", {info: infoOf("1.0.0")});
        const same = await resolveGithub({repo: "vuejs/core", sel: null}, options({current: "1.0.0"}));
        expect(same.ok && same.selection.hasUpdate).toBe(false);
        const newer = await resolveGithub({repo: "vuejs/core", sel: null}, options({current: "1.5.0"}));
        expect(newer.ok && newer.selection.hasUpdate).toBe(false);
    });

    it("10 个 Release 里一个包说明都没有：source-not-found，说明写出文件名并提示 git+https", async () => {
        const result = await resolveGithub({repo: "vuejs/core", sel: null}, options());
        expect(result).toMatchObject({ok: false, code: "source-not-found"});
        expect(!result.ok && result.detail).toContain("没有 acme-plugin.json");
        expect(!result.ok && result.detail).toContain("git+https://github.com/vuejs/core");
        expect(github.downloads).toHaveLength(10);
    });

    it("Release 里的插件不是已装的那个：package-invalid", async () => {
        github.releases.set("v3.6.0-rc.18", {info: infoOf("1.0.0", {id: "acme.other", file: "acme.other-1.0.0.acme.zip"})});
        const result = await resolveGithub({repo: "vuejs/core", sel: null}, options({expectId: "acme.tts"}));
        expect(result).toMatchObject({ok: false, code: "package-invalid"});
    });

    it("exclude 排除的版本不会当最新", async () => {
        github.releases.set("v3.6.0-rc.18", {info: infoOf("1.1.0")});
        github.releases.set("v3.5.47", {info: infoOf("1.0.0")});
        const result = await resolveGithub({repo: "vuejs/core", sel: null}, options({exclude: (candidate) => candidate.version === "1.1.0"}));
        expect(result.ok && result.selection.latest?.version).toBe("1.0.0");
    });

    it("仓库写得不对不发请求", async () => {
        expect(await resolveGithub({repo: "not a repo", sel: null}, options())).toMatchObject({ok: false, code: "source-invalid"});
        expect(github.requests).toHaveLength(0);
    });
});

describe("@sel 与页面地址", () => {
    it("先试标签 sel，再试 v<sel>；不读 Atom；指定的版本装上要固定的由调用方按 sel 是否写了决定", async () => {
        github.releases.set("v1.0.0", {info: infoOf("1.0.0")});
        const result = await resolveGithub({repo: "vuejs/core", sel: "1.0.0"}, options());
        expect(result.ok && result.selection.latest?.fetch.tag).toBe("v1.0.0");
        expect(github.requests.map((item) => item.path)).toEqual(["/vuejs/core/releases/download/1.0.0/acme-plugin.json", "/vuejs/core/releases/download/v1.0.0/acme-plugin.json"]);
    });

    it("sel 带 v 或与标签同名时第一次就取到；包说明的版本必须等于 sel 或去掉 v 的 sel", async () => {
        github.releases.set("v1.0.0", {info: infoOf("1.0.0")});
        github.releases.set("2.0.0", {info: infoOf("2.0.1")});
        expect((await resolveGithub({repo: "vuejs/core", sel: "v1.0.0"}, options())).ok).toBe(true);
        expect(github.downloads).toEqual(["v1.0.0/acme-plugin.json"]);
        const mismatch = await resolveGithub({repo: "vuejs/core", sel: "2.0.0"}, options());
        expect(mismatch).toMatchObject({ok: false, code: "source-not-found"});
    });

    it("粘贴 Release 页面地址等于 @标签", async () => {
        const {parseSourceSpec} = await import("./spec");
        const parsed = parseSourceSpec("https://github.com/vuejs/core/releases/tag/v1.0.0", {exists: () => false});
        if (!parsed.ok || parsed.spec.kind !== "github") throw new Error("没有解析成 GitHub 来源");
        github.releases.set("v1.0.0", {info: infoOf("1.0.0")});
        const result = await resolveGithub(parsed.spec, options());
        expect(result.ok && result.selection.latest?.version).toBe("1.0.0");
    });

    it("显式指定的预发布不去掉；不兼容的显式版本 latest 为空", async () => {
        github.releases.set("v1.3.0-beta.1", {info: infoOf("1.3.0-beta.1")});
        const beta = await resolveGithub({repo: "vuejs/core", sel: "1.3.0-beta.1"}, options());
        expect(beta.ok && beta.selection.latest?.version).toBe("1.3.0-beta.1");
        github.releases.set("v2.0.0", {info: infoOf("2.0.0", {engines: {acme: "^0.5.0"}})});
        const blocked = await resolveGithub({repo: "vuejs/core", sel: "2.0.0"}, options());
        expect(blocked.ok && blocked.selection.latest).toBeNull();
        expect(blocked.ok && noCompatibleDetail(blocked.selection, ACME_PROFILE)).toContain("最新版本 2.0.0 要求 Acme ^0.5.0");
    });

    it("两个标签都没有：source-not-found，说明写出试过的标签", async () => {
        const result = await resolveGithub({repo: "vuejs/core", sel: "9.9.9"}, options());
        expect(result).toMatchObject({ok: false, code: "source-not-found"});
        expect(!result.ok && result.detail).toContain("9.9.9、v9.9.9");
    });
});

describe("ETag 与缓存", () => {
    it("第二次带上次的 ETag：Atom 304 用缓存的标签，只为没缓存的标签发请求", async () => {
        standardReleases();
        const cache = memoryCache();
        const first = await resolveGithub({repo: "vuejs/core", sel: null}, options({cache}));
        expect(first.ok && first.selection.latest?.version).toBe("1.0.0");
        expect(cache.atoms.get("vuejs/core")).toEqual({etag: "W/\"atom-1\"", tags: REAL_TAGS});
        expect([...cache.infos.keys()].sort()).toEqual(["vuejs/core@v3.5.46", "vuejs/core@v3.5.47", "vuejs/core@v3.6.0-rc.18"]);

        github.requests = [];
        const second = await resolveGithub({repo: "vuejs/core", sel: null}, options({cache}));
        expect(second.ok && second.selection.latest?.version).toBe("1.0.0");
        const atomRequests = github.requests.filter((item) => item.path.endsWith("releases.atom"));
        expect(atomRequests).toEqual([{path: "/vuejs/core/releases.atom", ifNoneMatch: "W/\"atom-1\""}]);
        // 没有包说明与包说明坏了的标签不缓存，每次重试：作者可能随后才补传文件。
        expect(github.downloads).toEqual(["v3.6.0-rc.17/acme-plugin.json", "v3.6.0-rc.16/acme-plugin.json"]);
    });

    it("缓存里不合格的包说明当没有，重新取", async () => {
        github.releases.set("v3.6.0-rc.18", {info: infoOf("1.0.0")});
        const cache = memoryCache();
        cache.infos.set("vuejs/core@v3.6.0-rc.18", {broken: true} as unknown as PackageInfo);
        const result = await resolveGithub({repo: "vuejs/core", sel: null}, options({cache}));
        expect(result.ok && result.selection.latest?.version).toBe("1.0.0");
        expect(github.downloads).toEqual(["v3.6.0-rc.18/acme-plugin.json"]);
    });

    it("Atom 换了 ETag 时重新读", async () => {
        const cache = memoryCache();
        cache.atoms.set("vuejs/core", {etag: "W/\"stale\"", tags: ["old-tag"]});
        const listed = await listReleaseTags("vuejs/core", options({cache}));
        expect(listed.ok && listed.tags).toEqual(REAL_TAGS);
        expect(cache.atoms.get("vuejs/core")?.etag).toBe("W/\"atom-1\"");
    });
});

describe("失败", () => {
    it("仓库不存在（Atom 404）：source-not-found", async () => {
        github.atom = {status: 404};
        const result = await resolveGithub({repo: "vuejs/core", sel: null}, options());
        expect(result).toMatchObject({ok: false, code: "source-not-found", status: 404});
        expect(!result.ok && result.detail).toContain("vuejs/core");
    });

    it("429 与带 Retry-After 的 403：rate-limited，带恢复时刻", async () => {
        const now = (): number => Date.parse("2026-12-08T10:00:00Z");
        github.atom = {status: 429, retryAfter: "90"};
        expect(await resolveGithub({repo: "vuejs/core", sel: null}, options({now}))).toMatchObject({ok: false, code: "rate-limited", retryAt: "2026-12-08T10:01:30.000Z"});
        github.atom = {status: 403, retryAfter: "30"};
        expect(await resolveGithub({repo: "vuejs/core", sel: null}, options({now}))).toMatchObject({ok: false, code: "rate-limited", retryAt: "2026-12-08T10:00:30.000Z"});
    });

    it("取包说明时被限流：整体失败，不当成这个 Release 没有包说明", async () => {
        const limited: SourceFetch = async (input, init) => (input.endsWith(INFO_FILE) ? new Response("", {status: 429, headers: {"retry-after": "5"}}) : await fetch(input, init));
        const result = await resolveGithub({repo: "vuejs/core", sel: null}, options({fetch: limited}));
        expect(result).toMatchObject({ok: false, code: "rate-limited"});
    });

    it("读不懂的 Atom 与空订阅", async () => {
        github.atom = "<html>sign in</html>";
        expect(await resolveGithub({repo: "vuejs/core", sel: null}, options())).toMatchObject({ok: false, code: "source-unreachable", cause: "parse"});
        github.atom = `<feed xmlns="http://www.w3.org/2005/Atom"><title>empty</title></feed>`;
        const empty = await resolveGithub({repo: "vuejs/core", sel: null}, options());
        expect(empty).toMatchObject({ok: false, code: "source-not-found"});
        expect(!empty.ok && empty.detail).toContain("git+https://github.com/vuejs/core");
    });

    it("出口选不出路：source-unreachable，带出口的码", async () => {
        const broken: SourceFetch = () => Promise.reject(Object.assign(new Error("not a valid proxy address"), {name: "EgressError", code: "proxy-invalid"}));
        expect(await resolveGithub({repo: "vuejs/core", sel: null}, options({fetch: broken}))).toMatchObject({ok: false, code: "source-unreachable", cause: "egress", egressCode: "proxy-invalid"});
    });

    it("连不上：source-unreachable", async () => {
        const dead = new FakeGithub("vuejs/core");
        const mirrors = dead.mirrors;
        dead.stop();
        expect(await resolveGithub({repo: "vuejs/core", sel: null}, options({mirrors}))).toMatchObject({ok: false, code: "source-unreachable", cause: "network"});
    });

    it("Atom 请求走镜像表，没有镜像时请求的是 github.com 自己的地址", async () => {
        const seen: string[] = [];
        const spy: SourceFetch = (input) => {
            seen.push(input);
            return Promise.resolve(new Response(ATOM));
        };
        await listReleaseTags("vuejs/core", options({fetch: spy, mirrors: []}));
        expect(seen).toEqual([atomUrl("vuejs/core")]);
    });
});

describe("下载包", () => {
    const bytes = new TextEncoder().encode("the plugin package bytes");

    /** 按 `@v1.0.0` 解析出下载计划。 */
    async function planOf(): Promise<GithubPlan> {
        const resolved = await resolveGithub({repo: "vuejs/core", sel: "v1.0.0"}, options());
        const plan = resolved.ok ? resolved.selection.latest?.fetch : undefined;
        if (plan === undefined) throw new Error("没有选出版本");
        return plan;
    }

    it("按包说明的 sha256 与字节数取包；来源记录由计划得出", async () => {
        const info = infoOf("1.0.0", {}, bytes);
        github.releases.set("v1.0.0", {info, bytes});
        const plan = await planOf();
        const result = await downloadGithubPackage(plan, options());
        expect(result.ok && new TextDecoder().decode(result.bytes)).toBe("the plugin package bytes");
        expect(githubOrigin(plan)).toEqual({kind: "github", repo: "vuejs/core", tag: "v1.0.0", sha256: info.sha256});
        expect(plan.url).toBe(releaseAssetUrl("vuejs/core", "v1.0.0", info.file));
    });

    it("包与包说明的 sha256 不符：checksum-mismatch", async () => {
        github.releases.set("v1.0.0", {info: infoOf("1.0.0", {}, bytes), bytes: new TextEncoder().encode("the plugin package bytez")});
        expect(await downloadGithubPackage(await planOf(), options())).toMatchObject({ok: false, code: "checksum-mismatch"});
    });

    it("包比包说明写的大：按写的字节数中止", async () => {
        const big = new TextEncoder().encode("x".repeat(500));
        github.releases.set("v1.0.0", {info: infoOf("1.0.0", {size: 100, sha256: sha256Of(big)}, big), bytes: big});
        const result = await downloadGithubPackage(await planOf(), options());
        expect(result).toMatchObject({ok: false, code: "source-unreachable", cause: "too-large"});
    });

    it("Release 下载地址 302 到别处（真实的是 release-assets 的签名地址）：跟着去，每一跳重新查", async () => {
        github.releases.set("cdn", {bytes});
        github.releases.set("v1.0.0", {info: infoOf("1.0.0", {}, bytes), redirectTo: `${github.origin}/vuejs/core/releases/download/cdn/anything.zip`});
        const result = await downloadGithubPackage(await planOf(), options());
        expect(result.ok).toBe(true);
    });

    it("重定向指向私网、回环或 http 的地址：被拒，请求没有发出", async () => {
        for (const target of ["https://127.0.0.1:1/x", "https://10.1.2.3/x", "https://[::1]/x", "https://169.254.169.254/latest", `${github.origin}/vuejs/core/releases/download/cdn/anything.zip`]) {
            github.releases.set("v1.0.0", {info: infoOf("1.0.0", {}, bytes), redirectTo: target});
            const plan = await planOf();
            // 不放宽：这是产品里的规则。镜像到回环 http 是用户的规则，所以第一跳能到假服务，第二跳（应答给的地址）被拒。
            const result = await downloadGithubPackage(plan, options({relaxRemote: false}));
            expect({target, result}).toMatchObject({result: {ok: false, code: "source-invalid"}});
        }
    });

    it("重定向从 https 跳到 http 被拒（不经镜像，替身 fetch 记下实际发出的请求）", async () => {
        const sent: string[] = [];
        const stub: SourceFetch = (input) => {
            sent.push(input);
            return Promise.resolve(input.includes("github.com") ? new Response(null, {status: 302, headers: {location: "http://release-assets.example/x.zip"}}) : new Response("secret"));
        };
        const plan = {repo: "o/r", tag: "v1", info: infoOf("1.0.0", {}, bytes), url: releaseAssetUrl("o/r", "v1", "acme.tts-1.0.0.acme.zip")};
        const result = await downloadGithubPackage(plan, {fetch: stub, mirrors: []});
        expect(result).toMatchObject({ok: false, code: "source-invalid"});
        expect(sent).toEqual([plan.url]);
    });

    it("从 Atom 与包说明里来的地址都在 github.com 的 Release 路径下：标签里的斜杠与点点不改变路径层次", () => {
        expect(releaseAssetUrl("o/r", "../../x", "a.zip")).toBe("https://github.com/o/r/releases/download/..%2F..%2Fx/a.zip");
        expect(releaseAssetUrl("o/r", "feature/x", "a b+c.zip")).toBe("https://github.com/o/r/releases/download/feature%2Fx/a%20b%2Bc.zip");
    });
});

describe("下载本身不依赖 GitHub", () => {
    it("download 也能直接取假服务上的文件（镜像的第一跳按用户的规则）", async () => {
        github.releases.set("v1", {bytes: new TextEncoder().encode("hi")});
        const result = await download("https://github.com/vuejs/core/releases/download/v1/x.zip", {fetch: realFetch, mirrors: github.mirrors, limit: 100, trust: "remote"});
        expect(result.ok && new TextDecoder().decode(result.bytes)).toBe("hi");
    });
});
