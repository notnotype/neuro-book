/**
 * 本机的假 GitHub：`Bun.serve` 在回环地址上出 `releases.atom` 与 Release 附件，经镜像表把 `https://github.com/` 指到它
 * （来源模块的测试与插件合同、命令行的测试共用）。Atom 应答是真实 `releases.atom` 的录制样本（见
 * `packages/nb-plugin-format/src/fixtures/README.md`），所以标签是样本里的那十个；测试在 `releases` 里按这些标签放内容。
 */

import {readFileSync} from "node:fs";
import {join} from "node:path";

import type {Mirror} from "@notnotype/nb-plugin-format/fetch";
import type {PackageInfo} from "@notnotype/nb-plugin-format/package";

/** 录制的 Atom 样本里依次（新到旧）的十个标签。 */
export const FAKE_ATOM_TAGS = ["v3.6.0-rc.18", "v3.5.47", "v3.6.0-rc.17", "v3.6.0-rc.16", "v3.5.46", "v3.6.0-rc.15", "v3.5.45", "v3.6.0-rc.14", "v3.6.0-rc.13", "v3.6.0-rc.12"] as const;
export const FAKE_ATOM = readFileSync(join(import.meta.dir, "../../../../nb-plugin-format/src/fixtures/vuejs-core-releases.atom"), "utf8");

/** 假 GitHub 上一个标签的内容。`info` 是包说明（对象，或原文），没有就是 404；`bytes` 是包。 */
export interface FakeRelease {
    info?: PackageInfo | string;
    bytes?: Uint8Array;
    /** 包的下载先 302 到这里。 */
    redirectTo?: string;
}

export class FakeGithub {
    readonly server: ReturnType<typeof Bun.serve>;
    atom: string | {status: number; retryAfter?: string} = FAKE_ATOM;
    etag = "W/\"atom-1\"";
    releases = new Map<string, FakeRelease>();
    /** 收到的请求：方法、路径与 If-None-Match。 */
    requests: Array<{path: string; ifNoneMatch: string | null}> = [];
    /** 设了它，包的下载（不是包说明）要等它 resolve 才应答：测试借此在“正在下载”时取消。 */
    gate: Promise<void> | null = null;
    /** 等闸门期间被客户端中止的下载（路径）。 */
    abortedDownloads: string[] = [];

    constructor(private readonly repo: string, private readonly infoFile: string) {
        this.server = Bun.serve({port: 0, hostname: "127.0.0.1", fetch: (request) => this.handle(request)});
    }

    get mirrors(): Mirror[] {
        return [{from: "https://github.com/", to: `http://127.0.0.1:${String(this.server.port)}/`}];
    }

    get origin(): string {
        return `http://127.0.0.1:${String(this.server.port)}`;
    }

    private async handle(request: Request): Promise<Response> {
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
            if (file === this.infoFile) {
                if (release.info === undefined) return new Response("not found", {status: 404});
                return new Response(typeof release.info === "string" ? release.info : JSON.stringify(release.info));
            }
            if (this.gate !== null) {
                // 客户端在等闸门时放弃了这次下载（连接断了）：记下来，测试借此确认调用方真的中止了请求，而不是只丢掉结果。
                request.signal.addEventListener("abort", () => this.abortedDownloads.push(url.pathname), {once: true});
                await this.gate;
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
