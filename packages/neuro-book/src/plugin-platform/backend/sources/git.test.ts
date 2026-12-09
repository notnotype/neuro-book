/**
 * git 来源（git.ts，plugin-sources 输出 8、验收 5）：本机真实的 `git` 与真实的 `file://` 仓库（测试里 `git init` 建，带多个标签与
 * 构建产物）。https 与代理这一路由本机的假“哑 HTTP”服务（只读仓库文件的静态服务，`ls-remote` 能走）和假代理承担，
 * 不碰网络。结束进程树的用例按记下的 pid 查进程组，不按名字找进程。
 */

import {afterAll, beforeAll, describe, expect, it, setDefaultTimeout} from "bun:test";
import {randomBytes} from "node:crypto";
import {existsSync} from "node:fs";
import {lstat, mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {ACME_PROFILE, acmeAt} from "../../testing/profile";
import {classifyGitUrl, fetchGitRef, gitAddressFor, listGitCandidates, parseTags, resolveGit, runGit} from "./git";
import type {GitNetworkOptions, GitRoute} from "./git";

setDefaultTimeout(60_000);

let tmp = "";
let cases = 0;
beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-plugin-git", "git 来源");
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 测试用的 git：不读开发者本机的全局配置（身份、签名、模板），只管造仓库。 */
function git(cwd: string, ...args: string[]): string {
    const result = Bun.spawnSync(["git", ...args], {
        cwd,
        env: {...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com"},
        stderr: "pipe",
    });
    if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} 失败：${result.stderr.toString()}`);
    return result.stdout.toString().trim();
}

function newDir(name: string): string {
    cases += 1;
    return join(tmp, `${name}-${String(cases)}`);
}

/** 构建好的清单：仓库根上就是它，入口文件在 `dist/`。 */
function builtManifest(version: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        publisher: "example",
        name: "hello",
        version,
        engines: {acme: "^0.1.0"},
        entries: {ui: {location: "browser", main: "dist/ui.js"}},
        contributes: [],
        ...extra,
    };
}

async function commit(repo: string, files: Record<string, string | Uint8Array>, message: string): Promise<string> {
    for (const [path, content] of Object.entries(files)) {
        await mkdir(join(repo, path, ".."), {recursive: true});
        await writeFile(join(repo, path), content);
    }
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", message);
    return git(repo, "rev-parse", "HEAD");
}

function initRepo(name: string): string {
    const repo = newDir(name);
    Bun.spawnSync(["mkdir", "-p", repo]);
    git(repo, "init", "-q", "-b", "main");
    return repo;
}

const fileUrl = (repo: string): string => `file://${repo}`;

/** 默认的仓库：1.0.0（带注解标签 v1.0.0）、1.1.0（轻量标签 1.1.0 不带 v）、预发布与非 semver 标签、main 上更新的 1.2.0 与分支 dev。 */
interface Fixture {
    readonly repo: string;
    readonly url: string;
    readonly c1: string;
    readonly c2: string;
    readonly c3: string;
}

let fixture!: Fixture;
beforeAll(async () => {
    const repo = initRepo("main-repo");
    const c1 = await commit(repo, {"package.json": JSON.stringify(builtManifest("1.0.0")), "dist/ui.js": "export const v = 1;"}, "1.0.0");
    git(repo, "tag", "-a", "v1.0.0", "-m", "release 1.0.0");
    const c2 = await commit(repo, {"package.json": JSON.stringify(builtManifest("1.1.0")), "dist/ui.js": "export const v = 2;"}, "1.1.0");
    git(repo, "tag", "v1.1.0");
    git(repo, "tag", "nightly");
    git(repo, "tag", "v2.0.0-beta.1");
    git(repo, "tag", "1.0.5-not-latest-but-valid");
    const c3 = await commit(repo, {"package.json": JSON.stringify(builtManifest("1.2.0")), "dist/ui.js": "export const v = 3;"}, "1.2.0");
    git(repo, "branch", "dev");
    fixture = {repo, url: fileUrl(repo), c1, c2, c3};
});

/** 每个用例自己的克隆目录（不存在，由 git 建）。 */
function into(): string {
    return newDir("clone");
}

function options(extra: Partial<GitNetworkOptions> = {}): GitNetworkOptions {
    return {mirrors: [], ...extra};
}

function resolveOptions(extra: Partial<GitNetworkOptions> = {}, current: string | null = null) {
    return {...options(extra), profile: ACME_PROFILE, into: into(), current};
}

/** 进程组里还有没有活着的成员：`kill(-pgid, 0)` 在整组都没了时抛 ESRCH。 */
function groupAlive(pid: number): boolean {
    try {
        process.kill(-pid, 0);
        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code !== "ESRCH";
    }
}

describe("地址", () => {
    it("只收 https、ssh（含 scp 写法）与 file://；ext::、git://、http://、本地路径、以 - 开头与带空白的都拒绝", () => {
        for (const url of ["https://example.com/o/r.git", "ssh://git@example.com/o/r.git", "git@example.com:o/r.git", "file:///srv/repo"]) {
            expect(classifyGitUrl(url).ok).toBe(true);
        }
        for (const url of ["ext::sh -c touch /tmp/x", "fd::3", "git://example.com/o/r.git", "http://example.com/o/r.git", "/srv/repo", "-x", "--upload-pack=touch x", "https://example.com/a b", "ssh://-oProxyCommand=x/r", "git@-evil:o/r.git", ""]) {
            expect(classifyGitUrl(url)).toMatchObject({ok: false, code: "source-invalid"});
        }
        expect(classifyGitUrl("git@example.com:o/r.git")).toMatchObject({ok: true, protocol: "ssh"});
    });

    it("https 地址经镜像表改写，按改写后的地址放行 https 或 http；ssh 与 file 不经镜像；错误说明里没有凭据", () => {
        const mirrors = [{from: "https://example.com/", to: "http://127.0.0.1:9/"}];
        expect(gitAddressFor("https://example.com/o/r.git", mirrors)).toEqual({url: "http://127.0.0.1:9/o/r.git", protocol: "http"});
        expect(gitAddressFor("https://other.test/o/r.git", mirrors)).toEqual({url: "https://other.test/o/r.git", protocol: "https"});
        expect(gitAddressFor("ssh://git@example.com/o/r.git", [{from: "ssh://", to: "https://m.test/"}])).toEqual({url: "ssh://git@example.com/o/r.git", protocol: "ssh"});
        // 凭据不收（输出 4）：https 的用户名与口令都拒绝，说明里不回显；ssh 的用户名照收、口令不收。
        for (const url of ["https://user:secret@example.com/o/r.git", "https://secret@example.com/o/r.git"]) {
            const denied = classifyGitUrl(url);
            expect(denied).toMatchObject({ok: false, code: "source-invalid"});
            expect(JSON.stringify(denied)).not.toContain("secret");
        }
        expect(classifyGitUrl("ssh://git:secret@example.com/o/r.git")).toMatchObject({ok: false, code: "source-invalid"});
        expect(classifyGitUrl("ssh://deploy@example.com/o/r.git")).toMatchObject({ok: true, protocol: "ssh"});
        const refused = classifyGitUrl("https://user:secret@-bad/o/r.git");
        expect(refused.ok).toBe(false);
        expect(JSON.stringify(refused)).not.toContain("secret");
    });

    it("标签：去掉前缀 v 后是规范 semver 的才算，预发布不算，按版本从新到旧", () => {
        const sha = (n: number): string => String(n).repeat(40);
        const output = [`${sha(1)}\trefs/tags/v1.0.0`, `${sha(2)}\trefs/tags/1.10.0`, `${sha(3)}\trefs/tags/v1.9.0`, `${sha(4)}\trefs/tags/v2.0.0-rc.1`, `${sha(5)}\trefs/tags/nightly`, `${sha(6)}\trefs/tags/v01.2.3`].join("\n");
        expect(parseTags(output).map((tag) => tag.name)).toEqual(["1.10.0", "v1.9.0", "v1.0.0"]);
    });
});

describe("候选与取代码", () => {
    it("没写 ref：ls-remote 取最新的稳定标签，克隆它，来源记录写标签与提交，不固定", async () => {
        const listed = await listGitCandidates(fixture.url, options());
        expect(listed).toMatchObject({ok: true, latest: {name: "v1.1.0", version: "1.1.0", commit: fixture.c2}});

        const result = await resolveGit({url: fixture.url, ref: null}, resolveOptions());
        expect(result).toMatchObject({ok: true, pinned: false, origin: {kind: "git", url: fixture.url, ref: "v1.1.0", commit: fixture.c2}, incompatible: null});
        if (!result.ok) throw new Error("unreachable");
        expect(result.manifest.version).toBe("1.1.0");
        expect(result.selection.latest?.version).toBe("1.1.0");
        expect(existsSync(join(result.directory, "dist", "ui.js"))).toBe(true);
    });

    it("没有 semver 标签：source-not-found", async () => {
        const repo = initRepo("untagged");
        await commit(repo, {"package.json": JSON.stringify(builtManifest("1.0.0")), "dist/ui.js": ""}, "x");
        git(repo, "tag", "nightly");
        expect(await resolveGit({url: fileUrl(repo), ref: null}, resolveOptions())).toMatchObject({ok: false, code: "source-not-found"});
    });

    it("分支：克隆这个分支，装上即固定", async () => {
        const result = await resolveGit({url: fixture.url, ref: "dev"}, resolveOptions());
        expect(result).toMatchObject({ok: true, pinned: true, origin: {kind: "git", ref: "dev", commit: fixture.c3}});
        if (result.ok) expect(result.manifest.version).toBe("1.2.0");
    });

    it("显式写的标签：固定，取的就是它而不是最新的", async () => {
        const result = await resolveGit({url: fixture.url, ref: "v1.0.0"}, resolveOptions());
        expect(result).toMatchObject({ok: true, pinned: true, origin: {ref: "v1.0.0", commit: fixture.c1}});
        if (result.ok) expect(result.manifest.version).toBe("1.0.0");
    });

    it("按 40 位提交安装：init + fetch + checkout，固定；不存在的提交 git-failed", async () => {
        const result = await resolveGit({url: fixture.url, ref: fixture.c1}, resolveOptions());
        expect(result).toMatchObject({ok: true, pinned: true, origin: {ref: fixture.c1, commit: fixture.c1}});
        if (result.ok) expect(result.manifest.version).toBe("1.0.0");

        const target = into();
        const missing = await fetchGitRef(fixture.url, "0".repeat(40), target, options());
        expect(missing).toMatchObject({ok: false, code: "git-failed"});
        expect(existsSync(target)).toBe(false);
    });

    it("标签不存在：git-failed，目录里什么也不留", async () => {
        const target = into();
        expect(await fetchGitRef(fixture.url, "v9.9.9", target, options())).toMatchObject({ok: false, code: "git-failed"});
        expect(existsSync(target)).toBe(false);
    });
});

describe("构建产物", () => {
    it("根上的清单没有 entries、也没有 dist/：source-not-built", async () => {
        const repo = initRepo("source-only");
        await commit(repo, {"package.json": JSON.stringify({name: "hello", version: "1.0.0"}), "src/index.ts": "export {};"}, "src");
        git(repo, "tag", "v1.0.0");
        expect(await resolveGit({url: fileUrl(repo), ref: null}, resolveOptions())).toMatchObject({ok: false, code: "source-not-built"});
    });

    it("清单写了入口、入口文件却没提交：source-not-built", async () => {
        const repo = initRepo("entry-ignored");
        await commit(repo, {"package.json": JSON.stringify(builtManifest("1.0.0"))}, "no dist");
        git(repo, "tag", "v1.0.0");
        const result = await resolveGit({url: fileUrl(repo), ref: null}, resolveOptions());
        expect(result).toMatchObject({ok: false, code: "source-not-built"});
        if (!result.ok) expect(result.detail).toContain("dist/ui.js");
    });

    it("根是源码清单、构建好的在 dist/：用 dist/", async () => {
        const repo = initRepo("dist-built");
        await commit(repo, {"package.json": JSON.stringify({name: "hello", version: "1.0.0"}), "dist/package.json": JSON.stringify(builtManifest("1.0.0", {entries: {ui: {location: "browser", main: "ui.js"}}})), "dist/ui.js": ""}, "dist");
        git(repo, "tag", "v1.0.0");
        const result = await resolveGit({url: fileUrl(repo), ref: null}, resolveOptions());
        expect(result).toMatchObject({ok: true});
        if (result.ok) expect(result.directory.endsWith("dist")).toBe(true);
    });

    it("带 entries 的清单不合格：package-invalid，不退回去看 dist/", async () => {
        const repo = initRepo("bad-manifest");
        await commit(repo, {"package.json": JSON.stringify(builtManifest("not-a-version")), "dist/ui.js": ""}, "bad");
        git(repo, "tag", "v1.0.0");
        expect(await resolveGit({url: fileUrl(repo), ref: null}, resolveOptions())).toMatchObject({ok: false, code: "package-invalid"});
    });

    it("复制范围过了路径与上限检查：文件名 Windows 上不合法的仓库 package-invalid", async () => {
        const repo = initRepo("bad-path");
        await commit(repo, {"package.json": JSON.stringify(builtManifest("1.0.0")), "dist/ui.js": "", "dist/CON.txt": "x", "dist/a:b.txt": "x"}, "bad names");
        git(repo, "tag", "v1.0.0");
        expect(await resolveGit({url: fileUrl(repo), ref: null}, resolveOptions())).toMatchObject({ok: false, code: "package-invalid"});
    });

    it("清单与当前宿主不兼容：交回目录与选择结果，没写 ref 时提示可写 #旧标签，不往回克隆", async () => {
        const repo = initRepo("incompatible");
        await commit(repo, {"package.json": JSON.stringify(builtManifest("2.0.0", {engines: {acme: "^9.0.0"}})), "dist/ui.js": ""}, "new");
        git(repo, "tag", "v2.0.0");
        const latest = await resolveGit({url: fileUrl(repo), ref: null}, resolveOptions());
        expect(latest).toMatchObject({ok: true, selection: {latest: null, newestIncompatible: {version: "2.0.0"}}});
        if (latest.ok) {
            expect(latest.incompatible).toContain("#<旧标签>");
            expect(latest.incompatible).toContain("^9.0.0");
        }
        const explicit = await resolveGit({url: fileUrl(repo), ref: "v2.0.0"}, resolveOptions());
        if (explicit.ok) expect(explicit.incompatible).not.toContain("#<旧标签>");
        expect(explicit).toMatchObject({ok: true, pinned: true});
    });

    it("更新时仓库里换成了别的插件：package-invalid", async () => {
        expect(await resolveGit({url: fixture.url, ref: null}, {...resolveOptions(), expectId: "example.other"})).toMatchObject({ok: false, code: "package-invalid"});
    });

    it("selection 里的 hasUpdate 按已装版本算；产品版本不在范围里时同样不兼容", async () => {
        const newer = await resolveGit({url: fixture.url, ref: null}, resolveOptions({}, "1.0.0"));
        expect(newer).toMatchObject({ok: true, selection: {hasUpdate: true}});
        const old = await resolveGit({url: fixture.url, ref: null}, {...resolveOptions(), profile: acmeAt("0.2.0")});
        expect(old).toMatchObject({ok: true, selection: {latest: null}});
    });
});

describe("安全", () => {
    it("ext:: 地址在入口就被拒，没有任何命令被执行", async () => {
        const marker = join(tmp, "ext-marker-1");
        const address = `ext::sh -c touch% ${marker}`;
        expect(await listGitCandidates(address, options())).toMatchObject({ok: false, code: "source-invalid"});
        expect(await fetchGitRef(address, "v1.0.0", into(), options())).toMatchObject({ok: false, code: "source-invalid"});
        expect(existsSync(marker)).toBe(false);
    });

    it("即使地址绕过了入口检查，用户环境里设 GIT_ALLOW_PROTOCOL=ext:file 与注入的 GIT_CONFIG_* 也放不开 ext::", async () => {
        const marker = join(tmp, "ext-marker-2");
        const env = {
            ...process.env,
            GIT_ALLOW_PROTOCOL: "ext:file",
            GIT_CONFIG_COUNT: "1",
            GIT_CONFIG_KEY_0: "protocol.ext.allow",
            GIT_CONFIG_VALUE_0: "always",
        };
        const result = await runGit(["ls-remote", "--", `ext::sh -c touch% ${marker}`], {protocol: "file", proxy: false, timeoutMs: 20_000, env});
        expect(result).toMatchObject({ok: false, code: "git-failed"});
        expect(existsSync(marker)).toBe(false);
    });

    it("URL 以 - 开头被拒：不会被当成 git 的选项执行（--upload-pack）", async () => {
        const marker = join(tmp, "option-marker");
        const address = `--upload-pack=touch ${marker}`;
        expect(await listGitCandidates(address, options())).toMatchObject({ok: false, code: "source-invalid"});
        const target = into();
        expect(await fetchGitRef(address, "main", target, options())).toMatchObject({ok: false, code: "source-invalid"});
        expect(await fetchGitRef(fixture.url, "--upload-pack=x", target, options())).toMatchObject({ok: false, code: "source-invalid"});
        expect(existsSync(marker)).toBe(false);
    });

    it("用户全局配置里的模板钩子不执行（core.hooksPath 指向空目录）", async () => {
        const home = newDir("home");
        const template = join(home, "template");
        const marker = join(home, "hook-ran");
        await mkdir(join(template, "hooks"), {recursive: true});
        await writeFile(join(template, "hooks", "post-checkout"), `#!/bin/sh\ntouch '${marker}'\n`, {mode: 0o755});
        await writeFile(join(home, ".gitconfig"), `[init]\n\ttemplateDir = ${template}\n[core]\n\thooksPath = ${join(template, "hooks")}\n`);
        const env = {...process.env, HOME: home, XDG_CONFIG_HOME: join(home, ".config")};
        // 对照：不经本模块的加固，同一份用户配置确实会跑这个钩子。
        const control = newDir("control");
        const raw = Bun.spawnSync(["git", "clone", "-q", fixture.url, control], {env: {...env, GIT_CONFIG_NOSYSTEM: "1"}});
        expect(raw.exitCode).toBe(0);
        expect(existsSync(marker)).toBe(true);
        await rm(marker);

        expect(await fetchGitRef(fixture.url, "v1.1.0", into(), options({env}))).toMatchObject({ok: true});
        expect(await fetchGitRef(fixture.url, fixture.c1, into(), options({env}))).toMatchObject({ok: true});
        expect(existsSync(marker)).toBe(false);
    });

    it("仓库的 .gitattributes 指向用户全局配置里定义的过滤器：检出时不执行", async () => {
        const home = newDir("home-filter");
        const marker = join(home, "filter-ran");
        await mkdir(home, {recursive: true});
        await writeFile(join(home, ".gitconfig"), `[filter "probe"]\n\tsmudge = touch ${marker} && cat\n`);
        const env = {...process.env, HOME: home, XDG_CONFIG_HOME: join(home, ".config")};
        const repo = initRepo("filter");
        await commit(repo, {".gitattributes": "* filter=probe\n", "package.json": JSON.stringify(builtManifest("1.0.0")), "dist/ui.js": ""}, "filter");
        git(repo, "tag", "v1.0.0");
        // 对照：同一份用户配置下，直接 clone 会执行这个过滤器。
        const raw = Bun.spawnSync(["git", "clone", "-q", fileUrl(repo), newDir("control-filter")], {env: {...env, GIT_CONFIG_NOSYSTEM: "1"}});
        expect(raw.exitCode).toBe(0);
        expect(existsSync(marker)).toBe(true);
        await rm(marker);

        expect(await fetchGitRef(fileUrl(repo), "v1.0.0", into(), options({env}))).toMatchObject({ok: true});
        const head = git(repo, "rev-parse", "HEAD");
        expect(await fetchGitRef(fileUrl(repo), head, into(), options({env}))).toMatchObject({ok: true});
        expect(existsSync(marker)).toBe(false);
    });

    it("克隆出的文件里的符号链接不会被检出成链接", async () => {
        const repo = initRepo("symlink");
        await commit(repo, {"package.json": JSON.stringify(builtManifest("1.0.0")), "dist/ui.js": ""}, "x");
        Bun.spawnSync(["ln", "-s", "/etc/passwd", join(repo, "dist", "link.txt")]);
        git(repo, "add", "-A");
        git(repo, "commit", "-q", "-m", "link");
        git(repo, "tag", "v1.0.0");
        const target = into();
        expect(await fetchGitRef(fileUrl(repo), "v1.0.0", target, options())).toMatchObject({ok: true});
        const info = await lstat(join(target, "dist", "link.txt"));
        expect(info.isSymbolicLink()).toBe(false);
        expect(info.isFile()).toBe(true);
    });
});

describe("结束与限额", () => {
    it("找不到 git（PATH 为空）：git-unavailable，说明提示改用 GitHub 或插件包", async () => {
        const env = {...process.env, PATH: ""};
        const listed = await listGitCandidates(fixture.url, options({env}));
        expect(listed).toMatchObject({ok: false, code: "git-unavailable"});
        if (!listed.ok) expect(listed.detail).toContain("GitHub");
        expect(await fetchGitRef(fixture.url, "v1.0.0", into(), options({env}))).toMatchObject({ok: false, code: "git-unavailable"});
    });

    it("取到的内容超过大小上限：整棵结束，失败为 too-large，目录不留，进程组里没有活的成员", async () => {
        const repo = initRepo("big");
        await commit(repo, {"package.json": JSON.stringify(builtManifest("1.0.0")), "dist/ui.js": "", "dist/blob.bin": randomBytes(64 * 1024 * 1024)}, "big");
        git(repo, "tag", "v1.0.0");
        const target = into();
        let pid = 0;
        const result = await fetchGitRef(fileUrl(repo), "v1.0.0", target, options({maxBytes: 2 * 1024 * 1024, sizeCheckIntervalMs: 10, onSpawn: (value) => void (pid = value)}));
        expect(result).toMatchObject({ok: false, code: "git-failed", cause: "too-large"});
        expect(existsSync(target)).toBe(false);
        expect(pid).toBeGreaterThan(0);
        expect(groupAlive(pid)).toBe(false);
    });

    it("git 在两次计数之间就写完退出：成功前再数一次，超过上限照样 too-large，目录不留", async () => {
        const repo = initRepo("big-fast");
        await commit(repo, {"package.json": JSON.stringify(builtManifest("1.0.0")), "dist/ui.js": "", "dist/blob.bin": randomBytes(4 * 1024 * 1024)}, "big");
        git(repo, "tag", "v1.0.0");
        const target = into();
        const result = await fetchGitRef(fileUrl(repo), "v1.0.0", target, options({maxBytes: 1024 * 1024, sizeCheckIntervalMs: 600_000}));
        expect(result).toMatchObject({ok: false, code: "git-failed", cause: "too-large"});
        expect(existsSync(target)).toBe(false);
    });

    it("调用方中止：整棵结束，失败为 cancelled；已经中止的信号根本不启动 git", async () => {
        const repo = initRepo("abort");
        await commit(repo, {"package.json": JSON.stringify(builtManifest("1.0.0")), "dist/ui.js": "", "dist/blob.bin": randomBytes(32 * 1024 * 1024)}, "big");
        git(repo, "tag", "v1.0.0");
        const controller = new AbortController();
        let pid = 0;
        const target = into();
        const result = await fetchGitRef(fileUrl(repo), "v1.0.0", target, options({signal: controller.signal, onSpawn: (value) => {
            pid = value;
            controller.abort();
        }}));
        expect(result).toMatchObject({ok: false, code: "git-failed", cause: "cancelled"});
        expect(existsSync(target)).toBe(false);
        expect(groupAlive(pid)).toBe(false);

        let started = false;
        const already = await listGitCandidates(fixture.url, options({signal: controller.signal, onSpawn: () => void (started = true)}));
        expect(already).toMatchObject({ok: false, cause: "cancelled"});
        expect(started).toBe(false);
    });

    it("超过截止：整棵结束，失败为 timeout", async () => {
        let pid = 0;
        const result = await listGitCandidates(fixture.url, options({listTimeoutMs: 1, onSpawn: (value) => void (pid = value)}));
        expect(result).toMatchObject({ok: false, code: "git-failed", cause: "timeout"});
        if (pid > 0) expect(groupAlive(pid)).toBe(false);
    });
});

describe("镜像与出口", () => {
    /** 把一个裸仓库按“哑 HTTP”放出来：只是读文件，`ls-remote` 就够用；同时记下有没有请求。 */
    async function serveDumb(repo: string): Promise<{readonly port: number; readonly requests: string[]; stop(): void}> {
        const bare = newDir("bare");
        git(tmp, "clone", "-q", "--bare", repo, bare);
        git(bare, "update-server-info");
        const requests: string[] = [];
        const server = Bun.serve({
            port: 0,
            hostname: "127.0.0.1",
            fetch: async (request) => {
                const path = new URL(request.url).pathname;
                requests.push(path);
                const prefix = "/o/r.git/";
                if (!path.startsWith(prefix) || path.includes("..")) return new Response("no", {status: 404});
                const file = Bun.file(join(bare, path.slice(prefix.length)));
                return (await file.exists()) ? new Response(file) : new Response("no", {status: 404});
            },
        });
        return {port: server.port as number, requests, stop: () => void server.stop(true)};
    }

    /** 假代理：记下收到的请求，一律 502。 */
    function fakeProxy(): {readonly url: string; readonly hits: string[]; stop(): void} {
        const hits: string[] = [];
        const server = Bun.serve({port: 0, hostname: "127.0.0.1", fetch: (request) => {
            hits.push(request.url);
            return new Response("proxy", {status: 502});
        }});
        return {url: `http://127.0.0.1:${String(server.port)}`, hits, stop: () => void server.stop(true)};
    }

    it("https 地址经镜像表改写后取到；出口说直连时不走代理，环境里的代理变量也被清掉；出口给了代理就走代理", async () => {
        const origin = await serveDumb(fixture.repo);
        const proxy = fakeProxy();
        try {
            const mirrors = [{from: "https://git.example.test/", to: `http://127.0.0.1:${String(origin.port)}/`}];
            const envWithProxy = {...process.env, HTTP_PROXY: proxy.url, http_proxy: proxy.url, HTTPS_PROXY: proxy.url, https_proxy: proxy.url, ALL_PROXY: proxy.url};
            const address = "https://git.example.test/o/r.git";

            const asked: string[] = [];
            const direct: GitRoute = (url) => {
                asked.push(url.href);
                return Promise.resolve({ok: true, proxy: false});
            };
            const listed = await listGitCandidates(address, {mirrors, route: direct, env: envWithProxy});
            expect(listed).toMatchObject({ok: true, latest: {name: "v1.1.0"}});
            expect(proxy.hits).toEqual([]);
            expect(origin.requests.length).toBeGreaterThan(0);
            // 出口按改写后、真正要连的地址选路。
            expect(asked).toEqual([`http://127.0.0.1:${String(origin.port)}/o/r.git`]);

            const viaProxy: GitRoute = () => Promise.resolve({ok: true, proxy: proxy.url});
            const blocked = await listGitCandidates(address, {mirrors, route: viaProxy, env: {...process.env}});
            expect(blocked).toMatchObject({ok: false, code: "git-failed"});
            expect(proxy.hits.length).toBeGreaterThan(0);

            const noRoute: GitRoute = () => Promise.resolve({ok: false, code: "proxy-invalid", message: "代理地址写得不对"});
            expect(await listGitCandidates(address, {mirrors, route: noRoute})).toMatchObject({ok: false, code: "source-unreachable", cause: "egress", egressCode: "proxy-invalid"});
        } finally {
            origin.stop();
            proxy.stop();
        }
    });
});
