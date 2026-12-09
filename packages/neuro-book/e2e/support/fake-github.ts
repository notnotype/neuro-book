/**
 * 假 GitHub（docs/specs/runtime/plugin-sources.md 验收 2 与“Smoke”，t03 计划 3.6）：本机的一个 HTTP 服务，只出插件来源用到的两类地址：
 *
 * - `/<o>/<r>/releases.atom`：Release 订阅，条目的先后与格式照真实样本（`src/plugin-platform/backend/sources/fixtures/vuejs-core-releases.atom`），
 *   新发布的在最前，至多 10 条；
 * - `/<o>/<r>/releases/download/<标签>/<文件>`：Release 的附件，也就是 `nbooke pack` 打出的插件包与 `nbook-plugin.json`。
 *
 * 接入方式（与真实镜像相同）：用户层 `settings.json` 的 `nbook.plugins/mirrors` 把 `https://github.com/` 换成假服务的回环地址，
 * 被测进程带环境变量 `NBOOK_PLUGIN_SOURCES_TEST=1`（来自应答的地址也按用户输入的规则放行回环地址）。`writeMirrorSettings` 与
 * `PLUGIN_SOURCES_TEST_ENV` 把这两步包好。
 *
 * 发布走真实的 `nbooke pack`（子进程里跑 `plugin-sdk/cli.ts`），所以包与包说明的字节、sha256 与作者发布的一致；用例拿
 * `publish` 交回的 `info` 对来源记录里的 sha256。
 */

import {execFile} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdir, mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {createServer} from "node:http";
import type {Server} from "node:http";
import type {AddressInfo} from "node:net";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {promisify} from "node:util";

import {unzipSync, zipSync} from "fflate";

import {PACKAGE_ROOT} from "../fixtures";

const run = promisify(execFile);

/** 被测进程要带上的环境变量名；值是 `1`。与 `src/plugins/plugins/shared/settings.ts` 的 `PLUGIN_SOURCES_TEST_ENV` 同一个名字（e2e 在 Node 里跑，不引应用源码）。 */
export const PLUGIN_SOURCES_TEST_ENV = "NBOOK_PLUGIN_SOURCES_TEST";

/** 包说明里用到的字段（`nbook-plugin.json`，`schema: "nbook.plugin-package/v1"`）。 */
export interface PublishedInfo {
    readonly id: string;
    readonly version: string;
    readonly engines: {readonly neurobook: string};
    readonly file: string;
    readonly size: number;
    readonly sha256: string;
}

export interface PublishedRelease {
    /** Release 的标签，缺省是 `v<版本>`。 */
    readonly tag: string;
    /** `nbooke pack` 写出的包说明：用例拿它的 `sha256`、`file` 对服务端记下的来源。 */
    readonly info: PublishedInfo;
}

export interface FakeGithub {
    /** 假服务的根地址，不带结尾的斜杠，例如 `http://127.0.0.1:41234`。 */
    readonly origin: string;
    /** 服务收到的请求，`<方法> <路径>`（不含查询），按先后；用例用它证明流量真的走了镜像表。 */
    readonly requests: ReadonlyArray<string>;
    /** 镜像表项：把 `https://github.com/` 换成假服务。 */
    readonly mirror: {readonly from: string; readonly to: string};
    /**
     * 发布一个新 Release：用 `nbooke pack` 把插件目录（`nbooke build` 的产物，根上有 `package.json`）打包，挂到 `repo`（`o/r`）下，
     * 之后 Atom 里它排在最前。同一个仓库同一个标签再发布会覆盖。
     *
     * `engines`：发布成要求另一个 `engines.neurobook` 的版本。`nbooke pack` 的自检会真的装一遍，拒绝打出当前 NeuroBook 装不上的包，所以
     * 先按兼容的范围打包，再把包里的清单与包说明改成这个范围、重新算 sha256（相当于作者在更新的 NeuroBook 上打了包）。
     */
    publish(repo: string, directory: string, options?: {readonly tag?: string; readonly engines?: string}): Promise<PublishedRelease>;
    /** 摘掉一个 Release（Atom 与附件都不再有它）。 */
    unpublish(repo: string, tag: string): void;
    /**
     * 扣住所有 `/releases/download/` 的请求（包说明与包），直到调用 `release()`；扣住期间进来的请求都排队。用来让“正在获取…”这类
     * 只存在于下载期间的状态稳定地被看见。服务停止时也会放行。
     */
    holdDownloads(): {release(): void};
    stop(): Promise<void>;
}

interface Release {
    readonly tag: string;
    readonly updated: Date;
    readonly files: Map<string, Buffer>;
}

/** 在回环地址上起假 GitHub，端口由系统分配。 */
export async function startFakeGithub(): Promise<FakeGithub> {
    const repos = new Map<string, Release[]>();
    const requests: string[] = [];
    /** 发布先后的计数：Atom 的 `updated` 单调递增，不依赖本机时钟的分辨率。 */
    let clock = 0;
    let gate: {readonly promise: Promise<void>; readonly open: () => void} | null = null;

    const server: Server = createServer((request, response) => {
        const url = new URL(request.url ?? "/", "http://fake.invalid");
        const path = url.pathname;
        requests.push(`${request.method ?? "GET"} ${path}`);
        void (async () => {
            const parts = path.split("/").filter((part) => part !== "").map((part) => decodeURIComponent(part));
            const releases = repos.get(`${parts[0] ?? ""}/${parts[1] ?? ""}`);
            if (releases === undefined || request.method !== "GET") return notFound(response);
            if (parts.length === 3 && parts[2] === "releases.atom") {
                const body = atomOf(parts[0]!, parts[1]!, releases);
                const etag = `"${createHash("sha256").update(body).digest("hex").slice(0, 16)}"`;
                if (request.headers["if-none-match"] === etag) {
                    response.writeHead(304, {etag});
                    return void response.end();
                }
                response.writeHead(200, {"content-type": "application/atom+xml; charset=utf-8", etag});
                return void response.end(body);
            }
            if (parts.length === 6 && parts[2] === "releases" && parts[3] === "download") {
                if (gate !== null) {
                    let closed = false;
                    response.on("close", () => {
                        closed = true;
                    });
                    await gate.promise;
                    if (closed) return;
                }
                const data = releases.find((release) => release.tag === parts[4])?.files.get(parts[5]!);
                if (data === undefined) return notFound(response);
                response.writeHead(200, {"content-type": parts[5]!.endsWith(".json") ? "application/json; charset=utf-8" : "application/octet-stream", "content-length": data.length});
                return void response.end(data);
            }
            return notFound(response);
        })();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;

    return {
        origin,
        requests,
        mirror: {from: "https://github.com/", to: `${origin}/`},
        async publish(repo, directory, options = {}) {
            const out = await mkdtemp(join(tmpdir(), "fake-github-pack-"));
            try {
                // `nbooke pack`：与作者发布时同一条路径。cwd 是应用包目录，`plugin-sdk/cli.ts` 在源码里直接跑。
                await run("bun", [join("plugin-sdk", "cli.ts"), "pack", directory, "--out", out], {cwd: PACKAGE_ROOT});
                let info = JSON.parse(await readFile(join(out, "nbook-plugin.json"), "utf8")) as PublishedInfo;
                let archive = await readFile(join(out, info.file));
                if (options.engines !== undefined) {
                    const entries = unzipSync(new Uint8Array(archive));
                    const manifest = JSON.parse(Buffer.from(entries["package.json"]!).toString("utf8")) as {engines: Record<string, string>};
                    manifest.engines = {...manifest.engines, neurobook: options.engines};
                    entries["package.json"] = Buffer.from(`${JSON.stringify(manifest)}\n`);
                    archive = Buffer.from(zipSync(Object.fromEntries(Object.entries(entries).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, data]) => [name, [data, {mtime: new Date(1980, 0, 1)}]]))));
                    info = {...info, engines: {neurobook: options.engines}, size: archive.length, sha256: createHash("sha256").update(archive).digest("hex")};
                }
                const files = new Map<string, Buffer>([
                    ["nbook-plugin.json", Buffer.from(`${JSON.stringify(info, null, 4)}\n`)],
                    [info.file, archive],
                ]);
                const tag = options.tag ?? `v${info.version}`;
                clock += 1;
                const releases = (repos.get(repo) ?? []).filter((release) => release.tag !== tag);
                releases.unshift({tag, updated: new Date(Date.UTC(2026, 11, 1) + clock * 3_600_000), files});
                repos.set(repo, releases);
                return {tag, info};
            } finally {
                await rm(out, {recursive: true, force: true});
            }
        },
        unpublish(repo, tag) {
            repos.set(repo, (repos.get(repo) ?? []).filter((release) => release.tag !== tag));
        },
        holdDownloads() {
            if (gate !== null) throw new Error("下载已经被扣住");
            const opened = Promise.withResolvers<void>();
            const held = {promise: opened.promise, open: opened.resolve};
            gate = held;
            return {
                release() {
                    if (gate === held) gate = null;
                    held.open();
                },
            };
        },
        async stop() {
            gate?.open();
            gate = null;
            server.closeAllConnections();
            await new Promise<void>((resolve) => server.close(() => resolve()));
        },
    };
}

function notFound(response: import("node:http").ServerResponse): void {
    response.writeHead(404, {"content-type": "text/plain; charset=utf-8"});
    response.end("Not Found");
}

const escapeXml = (text: string): string => text.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;");

/** Release 订阅：结构、命名空间与条目字段照真实应答（见文件头的样本），只留解析要用的与几个无关字段；至多 10 条，新的在前。 */
function atomOf(owner: string, repo: string, releases: ReadonlyArray<Release>): string {
    const base = `https://github.com/${owner}/${repo}`;
    const entries = releases.slice(0, 10).map((release) => `  <entry>
    <id>tag:github.com,2008:Repository/1/${escapeXml(release.tag)}</id>
    <updated>${release.updated.toISOString().replace(/\.\d{3}Z$/u, "Z")}</updated>
    <link rel="alternate" type="text/html" href="${base}/releases/tag/${escapeXml(encodeURIComponent(release.tag))}"/>
    <title>${escapeXml(release.tag)}</title>
    <content type="html">&lt;p&gt;${escapeXml(release.tag)}&lt;/p&gt;</content>
    <author>
      <name>github-actions[bot]</name>
    </author>
    <media:thumbnail height="30" width="30" url="https://avatars.githubusercontent.com/in/15368?s=60&amp;v=4"/>
  </entry>`);
    return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/" xml:lang="en-US">
  <id>tag:github.com,2008:https://github.com/${owner}/${repo}/releases</id>
  <link type="text/html" rel="alternate" href="${base}/releases"/>
  <link type="application/atom+xml" rel="self" href="${base}/releases.atom"/>
  <title>Release notes from ${escapeXml(repo)}</title>
  <updated>${(releases[0]?.updated ?? new Date(0)).toISOString().replace(/\.\d{3}Z$/u, "Z")}</updated>
${entries.join("\n")}
</feed>
`;
}

/** 在用户层 `settings.json` 写镜像表（保留文件里已有的键）：状态根的缺省设置层就是 `<状态根>/settings.json`。 */
export async function writeMirrorSettings(stateRoot: string, github: FakeGithub, extra: Readonly<Record<string, unknown>> = {}): Promise<void> {
    await mkdir(stateRoot, {recursive: true});
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({"nbook.plugins/mirrors": [github.mirror], ...extra}));
}

export interface DemoPluginOptions {
    readonly publisher?: string;
    readonly name?: string;
    readonly version: string;
    /** `engines.neurobook`，缺省 `>=0.1.0`（装得上）。要发布“要求更新的 NeuroBook”的版本不在这里写（`nbooke pack` 会拒绝），用 `publish` 的 `engines` 选项。 */
    readonly engines?: string;
    /** 缺省 `NBook Demo`。 */
    readonly displayName?: string;
}

/**
 * 在 `directory` 写一个构建好的最小插件（没有入口，只有清单与一个文件），可以直接交给 `publish`。缺省的发布者与名字是 `acme` 与
 * `nbook-demo`，插件 id 即 `acme.nbook-demo`。文件内容带版本号，两个版本的包字节不同。
 */
export async function writeDemoPlugin(directory: string, options: DemoPluginOptions): Promise<string> {
    await mkdir(join(directory, "dist"), {recursive: true});
    await writeFile(join(directory, "package.json"), JSON.stringify({
        publisher: options.publisher ?? "acme",
        name: options.name ?? "nbook-demo",
        version: options.version,
        displayName: options.displayName ?? "NBook Demo",
        engines: {neurobook: options.engines ?? ">=0.1.0"},
        license: "MIT",
    }));
    await writeFile(join(directory, "dist", "notes.txt"), `演示插件 ${options.version}\n`);
    return directory;
}
