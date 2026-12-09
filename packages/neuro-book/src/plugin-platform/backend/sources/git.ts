/**
 * 别的 git 服务的来源（docs/specs/runtime/plugin-sources.md 输出 8）：调用本机 `git`，不引入 git 库。
 *
 * 仓库是别人的、命令是用户在提示下写的，所以每次调用 git 都按“对方不可信、用户的环境不可信”处理（计划 3.7、设计审查 28 到 31）：
 * - 协议白名单只靠环境变量 `GIT_ALLOW_PROTOCOL`：它压过一切 `-c protocol.*.allow`（实测），所以子进程环境里的值只能由这里设，
 *   继承来的 `GIT_CONFIG_*`、`GIT_SSH`、`GIT_ALLOW_PROTOCOL` 等先删光；
 * - 不弹任何提示：`GIT_TERMINAL_PROMPT=0` 管不到 ssh 直接开 `/dev/tty` 的口令与主机密钥提示，所以再加 `BatchMode`（目标进程由
 *   owned-process 放进独立会话，本来也没有控制终端，两道都留着）；
 * - 不执行仓库的钩子、不检出符号链接、不拉 LFS 文件与子模块、取到的对象都过 fsck；
 * - 子进程树归 `@notnotype/owned-process`：中止、超时、超过大小上限时整棵结束，`git clone` 起的 `git-remote-https`、`ssh`
 *   不会留成孤儿继续下载。
 *
 * 本模块只回答“有什么候选、取到了什么”，交回克隆出的目录与来源记录；复制、暂存与安装是调用方的事。
 * `into` 是调用方的临时目录：本模块在取代码失败时清空它，成功后的清理（也包括清单不兼容时）归调用方。
 */

import {mkdir, mkdtemp, lstat, readdir, realpath, rm, stat, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import type {Readable} from "node:stream";

import {OwnedProcessError, spawnOwnedProcess} from "@notnotype/owned-process";
import type {OwnedProcessTerminationReason} from "@notnotype/owned-process";
import type {PluginManifest} from "@notnotype/nb-runtime/plugin-manifest";

import type {Origin} from "../../shared/origin";
import {checkPackageRange} from "../../shared/package-format";
import type {PlatformProfile} from "../../shared/profile";
import {compareVersions, isCanonicalVersion} from "../../shared/versions";
import {redactCredentials} from "../../shared/address";
import {pickMirror} from "../../shared/mirrors";
import type {Mirror} from "../../shared/mirrors";
import {collectCopyRange} from "../copy";
import {filesOf} from "../inventory";
import {brief} from "../record";
import {installedManifest, missingEntries} from "../version-dir";
import {failure} from "./failure";
import type {FailureCause, SourceFailure} from "./failure";
import {noCompatibleDetail, pickVersion} from "./select";
import type {Candidate, Selection} from "./select";

/** 上限与截止（Spec 输出 8：`ls-remote` 2 分钟，取代码 10 分钟，取到的内容 128 MiB）。 */
export const GIT_LIMITS = Object.freeze({
    listTimeoutMs: 2 * 60_000,
    fetchTimeoutMs: 10 * 60_000,
    maxBytes: 128 * 1024 * 1024,
    sizeCheckIntervalMs: 1000,
    /** git 的标准输出上限：`ls-remote` 一个标签一行，几万个标签也远小于它。 */
    outputBytes: 16 * 1024 * 1024,
});

/** 给 git 放行的协议。`http` 只会在镜像表把 https 地址改写到用户自己写的回环或私网 http 地址时出现。 */
export type GitProtocol = "https" | "http" | "ssh" | "file";

/** 出口选路的结果：形状与网络出口的 `EgressRouter` 一致（那个包这个目录不引用，调用方直接把 `routeFor()` 交进来）。 */
export type GitRoute = (url: URL) => Promise<{readonly ok: true; readonly proxy: string | false} | {readonly ok: false; readonly code: string; readonly message: string}>;

// ---------------------------------------------------------------- 地址

const SCP_ADDRESS = /^[A-Za-z0-9._~-]+@([^:/\s]+):(?!\/\/)[^\s]+$/u;
const CONTROL = /[\u0000- \u007f]/u;

export type GitAddress = {readonly ok: true; readonly protocol: GitProtocol} | SourceFailure;

/**
 * 地址是不是 git 能放心取的：只收 https、ssh（含 `git@主机:路径`）与 `file://`；以 `-` 开头会被 git 当成选项，空白与控制字符不收；
 * 别的写法（`ext::…`、`fd::…`、本地路径、`http://`、`git://`）都拒绝。来源写法的解析（`shared/source-spec.ts`）已经拦过一道，这里是第二道：
 * 本模块的函数也被更新检查按登记表里的旧地址调用。
 */
export function classifyGitUrl(url: string): GitAddress {
    const bad = (detail: string): SourceFailure => failure("source-invalid", detail);
    if (url === "" || CONTROL.test(url)) return bad("git 地址不能为空，也不能含空白或控制字符");
    if (url.startsWith("-")) return bad(`git 地址不能以 - 开头：${redactCredentials(url)}`);
    const scp = SCP_ADDRESS.exec(url);
    if (scp !== null && !/^[A-Za-z][A-Za-z0-9+.-]*:\/\//u.test(url)) {
        return scp[1]!.startsWith("-") ? bad(`主机不能以 - 开头：${scp[1]!}`) : {ok: true, protocol: "ssh"};
    }
    const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//u.exec(url)?.[1]?.toLowerCase();
    if (scheme !== "https" && scheme !== "ssh" && scheme !== "file") return bad(`git 来源只收 https、ssh 与 git+file://：${redactCredentials(url)}`);
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        return bad(`不是合法的地址：${redactCredentials(url)}`);
    }
    if (scheme !== "file" && (parsed.hostname === "" || parsed.hostname.startsWith("-"))) return bad(`地址里的主机不对：${redactCredentials(url)}`);
    // 凭据不收（输出 4）：https 地址的用户名与口令会随请求发出、写进登记表；ssh 的用户名（`ssh://git@host/…`）是登录名，照收，口令不收。
    if (scheme === "https" && (parsed.username !== "" || parsed.password !== "")) return bad(`地址里不能带用户名或口令：${redactCredentials(url)}`);
    if (scheme === "ssh" && parsed.password !== "") return bad(`ssh 地址里不能带口令：${redactCredentials(url)}`);
    return {ok: true, protocol: scheme};
}


/**
 * https 地址经镜像表改写（每个前缀至多用一次，与下载共用 `pickMirror` 的规则），再按改写后的地址决定放行哪一种协议：
 * 镜像的 `to` 由用户亲手写，只会是 https 或回环、私网的 http。ssh 与 `file://` 地址不经镜像。
 */
export function gitAddressFor(url: string, mirrors: ReadonlyArray<Mirror>): {readonly url: string; readonly protocol: GitProtocol} | SourceFailure {
    const classified = classifyGitUrl(url);
    if (!classified.ok) return classified;
    if (classified.protocol !== "https") return {url, protocol: classified.protocol};
    let current = url;
    const used = new Set<number>();
    for (;;) {
        const picked = pickMirror(current, mirrors, used);
        if (picked === null) break;
        used.add(picked.index);
        current = picked.url;
    }
    if (current.startsWith("http://")) return {url: current, protocol: "http"};
    if (current.startsWith("https://")) return {url: current, protocol: "https"};
    return failure("source-invalid", `镜像把地址改写成了 git 不收的写法：${redactCredentials(current)}`);
}

// ---------------------------------------------------------------- 调用 git

/** 子进程环境里要删掉的变量：用户的 git 配置注入、认证与 ssh 的替换、改写仓库位置的变量，以及上一次放行的协议。 */
const STRIPPED_ENV = /^(?:GIT_CONFIG(?:_.*)?|GIT_SSH|GIT_SSH_COMMAND|GIT_PROXY_COMMAND|GIT_ASKPASS|SSH_ASKPASS|GIT_DIR|GIT_WORK_TREE|GIT_INDEX_FILE|GIT_OBJECT_DIRECTORY|GIT_ALTERNATE_OBJECT_DIRECTORIES|GIT_COMMON_DIR|GIT_NAMESPACE|GIT_TEMPLATE_DIR|GIT_EXEC_PATH|GIT_ALLOW_PROTOCOL|GIT_PROTOCOL_FROM_USER)$/iu;
const PROXY_ENV = /^(?:http_proxy|https_proxy|all_proxy|no_proxy)$/iu;

export interface GitRunOptions {
    /** 工作目录；缺省是一个空的临时目录（不在任何仓库里，免得读到别的仓库的 `.git/config`）。 */
    readonly cwd?: string;
    /** 放行的协议：只放这一种。 */
    readonly protocol: GitProtocol;
    /** 出口选路的结果：代理地址，或 `false` 直连。直连时写空的 `http.proxy` 并清掉子进程环境里的代理变量。 */
    readonly proxy: string | false;
    readonly signal?: AbortSignal;
    /** 截止；到点整棵结束，失败为 `git-failed`、`cause: "timeout"`。 */
    readonly timeoutMs: number;
    /** 子进程环境的底：缺省 `process.env`。再经上面的删除与设置，测试用它放进“用户环境里的恶意变量”。 */
    readonly env?: NodeJS.ProcessEnv;
    /** 盯住这个目录的大小：每 `intervalMs` 数一次，超过 `maxBytes` 整棵结束（`cause: "too-large"`）；git 成功退出后再数一次，超过同样失败。 */
    readonly sizeGuard?: {readonly directory: string; readonly maxBytes: number; readonly intervalMs: number};
    /** 目标进程创建后回报它的 pid（它是独立进程组的组长）：测试用它核对结束后没有留下子进程。 */
    readonly onSpawn?: (pid: number) => void;
}

export type GitRun = {readonly ok: true; readonly stdout: string; readonly stderr: string} | SourceFailure;

/**
 * 子进程环境。用户全局配置（`~/.gitconfig`、`$XDG_CONFIG_HOME/git/config`）换成一份空文件：仓库的 `.gitattributes` 可以把文件
 * 指给任意名字的过滤器，名字在用户配置里有定义时 git 会在检出时执行它，只关 LFS 的过滤器挡不住。git 2.32 之前不认
 * `GIT_CONFIG_GLOBAL`，仍会读用户配置（已知限制，见 plugin-sources 的“目标与非目标”）。
 */
function envFor(base: NodeJS.ProcessEnv, protocol: GitProtocol, globalConfig: string): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {};
    for (const [key, value] of Object.entries(base)) {
        if (value === undefined || STRIPPED_ENV.test(key) || PROXY_ENV.test(key)) continue;
        env[key] = value;
    }
    return {
        ...env,
        GIT_ALLOW_PROTOCOL: protocol,
        GIT_TERMINAL_PROMPT: "0",
        GCM_INTERACTIVE: "never",
        // 保留用户 `~/.ssh/config` 里的配置；口令与主机密钥提示一律失败，不等人。
        GIT_SSH_COMMAND: "ssh -o BatchMode=yes",
        GIT_LFS_SKIP_SMUDGE: "1",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: globalConfig,
    };
}

function configFor(hooksDir: string, proxy: string | false): string[] {
    const options = [
        "credential.helper=",
        `core.hooksPath=${hooksDir}`,
        "core.symlinks=false",
        "filter.lfs.smudge=",
        "filter.lfs.process=",
        "filter.lfs.required=false",
        "transfer.fsckObjects=true",
        `http.proxy=${proxy === false ? "" : proxy}`,
    ];
    return options.flatMap((option) => ["-c", option]);
}

/** 在环境的 `PATH` 里找 `git`；`Path`、`PATH` 的大小写不同时按 Windows 的习惯认。 */
function findGit(env: NodeJS.ProcessEnv): string | null {
    const key = Object.keys(env).find((name) => name.toUpperCase() === "PATH");
    return Bun.which("git", {PATH: key === undefined ? "" : env[key] ?? ""});
}

/** 读完一个输出流。`tail` 为真时只留最后 `limit` 字节（错误说明看结尾）；否则超过 `limit` 就丢弃并报一次溢出。 */
async function collect(stream: Readable | undefined, limit: number, tail: boolean, onOverflow: () => void): Promise<string> {
    if (stream === undefined) return "";
    const chunks: Buffer[] = [];
    let size = 0;
    let overflowed = false;
    try {
        for await (const chunk of stream) {
            const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
            if (tail) {
                chunks.push(bytes);
                size += bytes.length;
                while (chunks.length > 1 && size - chunks[0]!.length >= limit) size -= chunks.shift()!.length;
            } else if (size + bytes.length > limit) {
                if (!overflowed) onOverflow();
                overflowed = true;
            } else {
                chunks.push(bytes);
                size += bytes.length;
            }
        }
    } catch {
        // 进程被结束时流可能带着错误关闭：读到的部分照用。
    }
    const all = Buffer.concat(chunks);
    return (tail ? all.subarray(Math.max(0, all.length - limit)) : all).toString("utf8");
}

/** 目录下全部文件的字节数（不跟随链接）；遍历中文件被 git 挪走、删掉不算错。 */
export async function directoryBytes(root: string): Promise<number> {
    let total = 0;
    const pending = [root];
    while (pending.length > 0) {
        const directory = pending.pop()!;
        let entries;
        try {
            entries = await readdir(directory, {withFileTypes: true});
        } catch {
            continue;
        }
        for (const entry of entries) {
            const path = join(directory, entry.name);
            if (entry.isDirectory()) pending.push(path);
            else {
                try {
                    total += (await lstat(path)).size;
                } catch {
                    // 刚被 git 换名或删除。
                }
            }
        }
    }
    return total;
}

const TERMINATION: Readonly<Record<"timeout" | "cancelled" | "too-large", OwnedProcessTerminationReason>> = {timeout: "timeout", cancelled: "abort", "too-large": "cancel"};

/** git 的错误输出尾部，给人看：去掉凭据与首尾空白，留最后几行。 */
function stderrTail(stderr: string): string {
    const lines = redactCredentials(stderr).split(/\r?\n/u).map((line) => line.trim()).filter((line) => line !== "");
    return lines.slice(-6).join("；");
}

/**
 * 经 owned-process 跑一次 git。`args` 是子命令与它的参数，地址由调用方放在 `--` 之后。结果只有两种：退出码 0 时交回输出；
 * 其余都是失败：`git-unavailable`（找不到 git）或 `git-failed`（`cause` 为 `timeout`、`cancelled`、`too-large` 时是本模块结束的它，
 * 没有 `cause` 时是 git 自己失败）。返回时整棵进程树已经确认结束。
 */
export async function runGit(args: ReadonlyArray<string>, options: GitRunOptions): Promise<GitRun> {
    if (options.signal?.aborted === true) return failure("git-failed", "已取消", {cause: "cancelled"});
    // 带上 PATH 之外的环境变量找不到 git 时，用户装 git、或改用别的来源；不把它说成别的失败。
    const git = findGit(options.env ?? process.env);
    if (git === null) return failure("git-unavailable", "本机找不到 git：请安装 git，或改用 GitHub Release 与插件包安装");

    // 空目录同时当缺省工作目录与钩子目录：不在任何仓库里，也没有钩子可执行。
    const scratch = await mkdtemp(join(tmpdir(), "plugin-git-"));
    const globalConfig = join(scratch, "empty.gitconfig");
    await writeFile(globalConfig, "");
    const env = envFor(options.env ?? process.env, options.protocol, globalConfig);
    let stopped: "timeout" | "cancelled" | "too-large" | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let guard: ReturnType<typeof setInterval> | undefined;
    let onAbort: (() => void) | undefined;
    try {
        let lease;
        try {
            lease = spawnOwnedProcess({
                command: git,
                args: [...configFor(scratch, options.proxy), ...args],
                cwd: options.cwd ?? scratch,
                env,
                stdin: "ignore",
                stdout: "pipe",
                stderr: "pipe",
                windowsHide: true,
            });
        } catch (error) {
            return failure("git-failed", `无法启动 git：${brief(error)}`);
        }
        const stop = (why: "timeout" | "cancelled" | "too-large"): void => {
            if (stopped !== null) return;
            stopped = why;
            void lease.terminate(TERMINATION[why]).catch(() => undefined);
        };
        timer = setTimeout(() => stop("timeout"), options.timeoutMs);
        if (options.signal !== undefined) {
            onAbort = () => stop("cancelled");
            options.signal.addEventListener("abort", onAbort, {once: true});
        }
        if (options.sizeGuard !== undefined) {
            const {directory, maxBytes, intervalMs} = options.sizeGuard;
            let counting = false;
            guard = setInterval(() => {
                if (counting || stopped !== null) return;
                counting = true;
                void directoryBytes(directory).then((bytes) => {
                    if (bytes > maxBytes) stop("too-large");
                }).finally(() => {
                    counting = false;
                });
            }, intervalMs);
        }
        void lease.rootPid.then((pid) => {
            if (pid !== null) options.onSpawn?.(pid);
        });

        const output = collect(lease.stdout, GIT_LIMITS.outputBytes, false, () => stop("too-large"));
        const errors = collect(lease.stderr, 8 * 1024, true, () => undefined);
        let completion;
        try {
            completion = await lease.completion;
        } catch (error) {
            // 没能确认收口（监督进程失联等）：不当成成功，也不假装树已经结束。
            if (error instanceof OwnedProcessError && error.stage === "spawn" && /ENOENT/u.test(error.message)) {
                return failure("git-unavailable", "本机找不到 git：请安装 git，或改用 GitHub Release 与插件包安装");
            }
            return failure("git-failed", `git 进程没有正常结束：${brief(error)}`, stopped === null ? {} : {cause: stopped satisfies FailureCause});
        }
        const [stdout, stderr] = await Promise.all([output, errors]);
        const why = stopped as "timeout" | "cancelled" | "too-large" | null;
        if (why === "timeout") return failure("git-failed", `git 超过 ${String(Math.round(options.timeoutMs / 1000))} 秒没有完成，已结束`, {cause: "timeout"});
        if (why === "cancelled") return failure("git-failed", "已取消", {cause: "cancelled"});
        if (why === "too-large") return failure("git-failed", "取到的内容超过大小上限，已结束", {cause: "too-large"});
        if (completion.exitCode !== 0) {
            const tail = stderrTail(stderr);
            return failure("git-failed", `git ${args[0] ?? ""} 失败（${completion.exitCode === null ? `被信号 ${completion.signal ?? "?"} 结束` : `退出码 ${String(completion.exitCode)}`}）${tail === "" ? "" : `：${tail}`}`);
        }
        // 定时数只能限制超出的程度：两次计数之间 git 就可能写完退出。成功前再数一次，结果不超过上限才算取到。
        if (options.sizeGuard !== undefined && await directoryBytes(options.sizeGuard.directory) > options.sizeGuard.maxBytes) {
            return failure("git-failed", "取到的内容超过大小上限，已结束", {cause: "too-large"});
        }
        return {ok: true, stdout, stderr};
    } finally {
        if (timer !== undefined) clearTimeout(timer);
        if (guard !== undefined) clearInterval(guard);
        if (onAbort !== undefined) options.signal?.removeEventListener("abort", onAbort);
        await rm(scratch, {recursive: true, force: true}).catch(() => undefined);
    }
}

// ---------------------------------------------------------------- 候选与取代码

/** 调用 git 的共同输入：出口、镜像与可注入的限额（产品不传，测试给小值）。 */
export interface GitNetworkOptions {
    readonly mirrors: ReadonlyArray<Mirror>;
    /** 出口选路：不给时直连。只对 https（或镜像改写成的 http）地址问；ssh 不受出口管（已知限制）。 */
    readonly route?: GitRoute;
    readonly signal?: AbortSignal;
    readonly env?: NodeJS.ProcessEnv;
    readonly listTimeoutMs?: number;
    readonly fetchTimeoutMs?: number;
    readonly maxBytes?: number;
    readonly sizeCheckIntervalMs?: number;
    readonly onSpawn?: (pid: number) => void;
}

interface Prepared {
    readonly url: string;
    readonly protocol: GitProtocol;
    readonly proxy: string | false;
}

/** 地址过镜像与出口：交回真正交给 git 的地址、放行的协议与代理。选不出路时 `source-unreachable`，`egressCode` 是出口的码。 */
async function prepare(url: string, options: GitNetworkOptions): Promise<Prepared | SourceFailure> {
    const address = gitAddressFor(url, options.mirrors);
    if ("ok" in address) return address;
    let proxy: string | false = false;
    if ((address.protocol === "https" || address.protocol === "http") && options.route !== undefined) {
        const route = await options.route(new URL(address.url));
        if (!route.ok) return failure("source-unreachable", `选不出这个地址的出口：${route.message}`, {cause: "egress", egressCode: route.code});
        proxy = route.proxy;
    }
    return {url: address.url, protocol: address.protocol, proxy};
}

function runOptions(prepared: Prepared, options: GitNetworkOptions, extra: Pick<GitRunOptions, "timeoutMs"> & Partial<GitRunOptions>): GitRunOptions {
    return {
        protocol: prepared.protocol,
        proxy: prepared.proxy,
        ...(options.signal === undefined ? {} : {signal: options.signal}),
        ...(options.env === undefined ? {} : {env: options.env}),
        ...(options.onSpawn === undefined ? {} : {onSpawn: options.onSpawn}),
        ...extra,
    };
}

/** 一个 semver 标签：`name` 是标签原名（可带 `v`），`version` 是去掉 `v` 后的规范版本，`commit` 是标签指向的对象。 */
export interface GitTag {
    readonly name: string;
    readonly version: string;
    readonly commit: string;
}

export type GitListResult = {readonly ok: true; /** 最新的稳定版标签；没有可用标签为 null。 */ readonly latest: GitTag | null} | SourceFailure;

/** 从 `ls-remote` 的输出读出 semver 标签（去掉前缀 `v` 后是规范版本的），不含预发布，按版本从新到旧。 */
export function parseTags(output: string): GitTag[] {
    const tags: GitTag[] = [];
    for (const line of output.split(/\r?\n/u)) {
        const match = /^([0-9a-f]{40,64})\trefs\/tags\/(.+)$/u.exec(line);
        if (match === null) continue;
        const name = match[2]!;
        const version = name.startsWith("v") ? name.slice(1) : name;
        if (!isCanonicalVersion(version) || version.includes("-")) continue;
        tags.push({name, version, commit: match[1]!});
    }
    return tags.sort((left, right) => compareVersions(right.version, left.version));
}

/** `git ls-remote --tags --refs`：一次往返、不克隆。只取最新的一个稳定 semver 标签（不往回找兼容的旧标签）。 */
export async function listGitCandidates(url: string, options: GitNetworkOptions): Promise<GitListResult> {
    const prepared = await prepare(url, options);
    if ("ok" in prepared) return prepared;
    const result = await runGit(["ls-remote", "--tags", "--refs", "--", prepared.url], runOptions(prepared, options, {timeoutMs: options.listTimeoutMs ?? GIT_LIMITS.listTimeoutMs}));
    if (!result.ok) return result;
    return {ok: true, latest: parseTags(result.stdout)[0] ?? null};
}

const COMMIT = /^[0-9a-f]{40}$/iu;

/**
 * 取一个标签、分支或 40 位提交到 `into`（不存在或是空目录），交回 `git rev-parse HEAD`。
 * 标签与分支直接浅克隆；提交不能 `clone --branch`（实测不可行），改 `init` + `fetch --depth 1` + `checkout FETCH_HEAD`，服务不允许按提交取时
 * `git-failed`。克隆期间每 `sizeCheckIntervalMs` 数一次 `into` 的大小，超过 `maxBytes` 整棵结束。失败时 `into` 里什么也不留。
 */
export async function fetchGitRef(url: string, ref: string, into: string, options: GitNetworkOptions): Promise<{readonly ok: true; readonly commit: string} | SourceFailure> {
    if (ref === "" || ref.startsWith("-") || CONTROL.test(ref)) return failure("source-invalid", `# 后面的标签、分支或提交写得不对：${ref}`);
    const prepared = await prepare(url, options);
    if ("ok" in prepared) return prepared;
    const target = resolve(into);
    const deadline = Date.now() + (options.fetchTimeoutMs ?? GIT_LIMITS.fetchTimeoutMs);
    const step = (cwd?: string): GitRunOptions => runOptions(prepared, options, {
        timeoutMs: Math.max(1, deadline - Date.now()),
        sizeGuard: {directory: target, maxBytes: options.maxBytes ?? GIT_LIMITS.maxBytes, intervalMs: options.sizeCheckIntervalMs ?? GIT_LIMITS.sizeCheckIntervalMs},
        ...(cwd === undefined ? {} : {cwd}),
    });
    const wipe = async (): Promise<void> => {
        await rm(target, {recursive: true, force: true}).catch(() => undefined);
    };
    const quiet = ["-c", "advice.detachedHead=false"];
    let result: GitRun;
    if (COMMIT.test(ref)) {
        await mkdir(target, {recursive: true});
        const steps: ReadonlyArray<readonly string[]> = [
            ["init", "--quiet", "--template="],
            [...quiet, "fetch", "--quiet", "--depth", "1", "--no-tags", "--no-recurse-submodules", "--", prepared.url, ref],
            [...quiet, "checkout", "--quiet", "--detach", "FETCH_HEAD"],
        ];
        result = {ok: true, stdout: "", stderr: ""};
        for (const args of steps) {
            result = await runGit(args, step(target));
            if (!result.ok) break;
        }
        if (!result.ok && result.cause === undefined && /not our ref|unadvertised|does not allow|couldn't find remote ref/iu.test(result.detail)) {
            result = failure("git-failed", `这个服务不允许按提交取代码，请改用标签或分支：${result.detail}`);
        }
    } else {
        result = await runGit([...quiet, "clone", "--quiet", "--depth", "1", "--branch", ref, "--single-branch", "--no-tags", "--no-recurse-submodules", "--", prepared.url, target], step());
    }
    if (!result.ok) {
        await wipe();
        return result;
    }
    const head = await runGit(["rev-parse", "HEAD"], runOptions(prepared, options, {timeoutMs: 30_000, cwd: target}));
    const commit = head.ok ? head.stdout.trim() : "";
    if (!head.ok || !/^[0-9a-f]{40,64}$/u.test(commit)) {
        await wipe();
        return head.ok ? failure("git-failed", "git rev-parse HEAD 没有给出提交") : head;
    }
    if (COMMIT.test(ref) && commit !== ref.toLowerCase()) {
        await wipe();
        return failure("git-failed", `取到的提交 ${commit} 与要求的 ${ref} 不一致`);
    }
    return {ok: true, commit};
}

// ---------------------------------------------------------------- 解析：取代码、读构建产物

/** 下载计划：选择只用清单里的版本与兼容范围，这一份是调用方记账用的。 */
export interface GitPlan {
    readonly url: string;
    readonly ref: string;
    readonly commit: string;
}

export interface GitResolveOptions extends GitNetworkOptions {
    readonly profile: PlatformProfile;
    /** 克隆到哪里（不存在或空目录）；清理归调用方。 */
    readonly into: string;
    /** 已装的目标版本；没装时为 null。 */
    readonly current: string | null;
    /** 更新时已装插件的 id：仓库里的插件不是它时 `package-invalid`（仓库换了东西）。 */
    readonly expectId?: string;
    /** 版本的排除判断，见 `pickVersion`。 */
    readonly exclude?: (candidate: Candidate) => boolean;
}

export interface GitResolved {
    readonly ok: true;
    /** 插件目录：克隆出的仓库根，或其中的 `dist/`。已过复制范围的路径与上限检查。 */
    readonly directory: string;
    readonly manifest: PluginManifest;
    readonly raw: unknown;
    /** 装上后写进登记表的来源记录：`url` 是用户写的地址（不是镜像改写后的），`ref` 是解析到的标签、分支或提交。 */
    readonly origin: Extract<Origin, {kind: "git"}>;
    /** 分支、提交与用户显式写的标签装上即固定；没写 `#ref`、取最新标签的不固定。 */
    readonly pinned: boolean;
    /** 与 `pickVersion` 同一个选择（只有这一个候选）：`latest` 为 null 表示清单与当前宿主不兼容。 */
    readonly selection: Selection<GitPlan>;
    /** 不兼容时调用方报 `no-compatible-version` 用的说明（没写 `#ref` 时带“可写 #<旧标签>”的提示）；兼容时为 null。 */
    readonly incompatible: string | null;
}

export type GitResolution = GitResolved | SourceFailure;

function isBuiltManifest(raw: unknown): boolean {
    return typeof raw === "object" && raw !== null && "entries" in raw && typeof raw.entries === "object" && raw.entries !== null;
}

/** 读构建产物：仓库根上有带 `entries` 的清单就用根，否则看 `dist/`；都不是 `source-not-built`。 */
async function findBuild(root: string, profile: PlatformProfile): Promise<{readonly directory: string; readonly manifest: PluginManifest; readonly raw: unknown} | SourceFailure> {
    const notBuilt = (detail: string): SourceFailure => failure("source-not-built", `所选提交里没有构建产物：${detail}。请作者把构建产物（根上带 entries 的 package.json，或 dist/）提交进仓库，或发 Release`);
    for (const directory of [root, join(root, "dist")]) {
        const isRoot = directory === root;
        const read = await installedManifest(directory, profile.format);
        if (!read.ok) {
            // 根上的清单没有 entries 是源码仓库的常态，去看 dist/；写了 entries 却不合格，或 dist/ 里有清单却不合格，是作者的错。
            if (isRoot && !isBuiltManifest(read.raw)) continue;
            if (!isRoot && read.detail.includes("没有 package.json")) continue;
            return failure("package-invalid", `${isRoot ? "仓库根" : "dist/"} 的 package.json 不合格：${read.detail}`);
        }
        if (isRoot && !isBuiltManifest(read.raw)) continue;
        const missing = await missingEntries(directory, read.manifest);
        if (missing.length > 0) return notBuilt(`清单里的入口文件不在仓库里（${missing.slice(0, 3).join("、")}）`);
        return {directory, manifest: read.manifest, raw: read.raw};
    }
    return notBuilt("仓库根的 package.json 没有 entries，也没有 dist/package.json");
}

/** 复制范围的路径与上限检查（与本地文件夹、上传、插件包同一套）。 */
async function checkRange(directory: string, raw: unknown): Promise<SourceFailure | null> {
    const files = filesOf(raw);
    if (files === undefined) return failure("package-invalid", "package.json 的 files 必须是字符串数组");
    const real = await realpath(directory);
    const collected = await collectCopyRange(real, files, raw);
    if (!collected.ok) return failure("package-invalid", collected.detail);
    let sized;
    try {
        sized = await Promise.all(collected.files.map(async (path) => ({path, size: (await stat(join(real, path))).size})));
    } catch (error) {
        return failure("package-invalid", `读取仓库里的插件文件失败：${brief(error)}`);
    }
    const checked = checkPackageRange(sized);
    return checked.ok ? null : failure("package-invalid", checked.detail, checked.code === "too-large" ? {cause: "too-large"} : {});
}

/**
 * 求一个 git 来源的结果。
 * - 没写 `ref`：`ls-remote` 取最新的稳定 semver 标签（一个也没有 `source-not-found`），克隆它；
 * - 写了 `ref`：标签、分支或 40 位提交，直接取。
 * 清单与当前宿主不兼容时仍交回目录与 `selection`，由调用方报 `no-compatible-version`（或在检查更新里记 `newestIncompatible`）；
 * 不往回逐个克隆旧标签。
 */
export async function resolveGit(source: {readonly url: string; readonly ref: string | null}, options: GitResolveOptions): Promise<GitResolution> {
    let ref = source.ref;
    if (ref === null) {
        const listed = await listGitCandidates(source.url, options);
        if (!listed.ok) return listed;
        if (listed.latest === null) return failure("source-not-found", "这个仓库没有 semver 标签（形如 v1.2.0 的稳定版）；要装某个分支或提交请写 #分支 或 #提交");
        ref = listed.latest.name;
    }
    const fetched = await fetchGitRef(source.url, ref, options.into, options);
    if (!fetched.ok) return fetched;
    const build = await findBuild(options.into, options.profile);
    if ("ok" in build) return build;
    if (options.expectId !== undefined && build.manifest.id !== options.expectId) {
        return failure("package-invalid", `这个仓库里是插件 ${build.manifest.id}，不是已装的 ${options.expectId}`);
    }
    const refused = await checkRange(build.directory, build.raw);
    if (refused !== null) return refused;

    const plan: GitPlan = {url: source.url, ref, commit: fetched.commit};
    const candidate: Candidate<GitPlan> = {version: build.manifest.version, engines: build.manifest.engine, pluginVersions: build.manifest.pluginVersions, fetch: plan};
    const host = {productVersion: options.profile.productVersion, pluginApiSince: options.profile.pluginApiSince};
    const selection = pickVersion([candidate], {host, current: options.current, explicit: source.ref !== null, ...(options.exclude === undefined ? {} : {exclude: options.exclude})});
    const detail = noCompatibleDetail(selection, {...host, productName: options.profile.productName});
    return {
        ok: true,
        directory: build.directory,
        manifest: build.manifest,
        raw: build.raw,
        origin: {kind: "git", url: source.url, ref, commit: fetched.commit},
        pinned: source.ref !== null,
        selection,
        incompatible: detail === null ? null : source.ref === null ? `${detail}；可以写 #<旧标签> 安装更早的版本` : detail,
    };
}
