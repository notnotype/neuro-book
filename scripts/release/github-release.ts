#!/usr/bin/env bun
/**
 * 桌面版的 GitHub Release（`.github/workflows/release.yml` 的 `gate` 与 `github-release` 作业；docs/proposals/desktop-distribution.md 4.8）。
 * 经 `gh` CLI 调用（runner 自带，令牌是作业的 `GITHUB_TOKEN`），调用经注入的 `run` 端口，单测用记录调用的替身。
 *
 * - `draft <版本> <资产目录> <说明文件> <阶段>`：没有这个标签的 Release 就建草稿（标题按阶段，正文是 `gate` 作业用
 *   release-notes.ts 生成的说明）；已有草稿时把标题与正文换成这次的；只上传缺的资产，同名资产的摘要与本地不同就失败；
 *   已公开的只核对，不改正文。
 * - `publish <版本> <资产目录>`：资产齐全、摘要一致后公开；公开与是否设为最新在同一个请求里定（草稿不能设为最新，
 *   公开时不带 `make_latest` 会缺省设为最新）。已公开的只核对，必要时补设最新，不撤掉已有的标记。
 * - `sums <资产目录>`：写 `SHA256SUMS`（`<64 位十六进制>  <文件名>`，换行是 LF，覆盖目录里除它以外的全部文件）；桌面作业冻结资产时用。
 * - `previous <版本>`：上一个正式桌面版本的标签（Release 历史里低于本次、有正式 Setup 资产的最高稳定版本），打 `previous=<标签>`，
 *   没有时 `previous=`。不从可变的“最新”推断，整轮重跑时得到同一个。
 *
 * 只升不降、不往回拨“最新”：本次版本不低于当前最新时才设为最新（当前最新就是本次时按应为最新处理，重跑时不撤）。
 * 退出码：0 通过；1 失败（原因在 stderr）；2 用法错误。
 */

import {copyFile, readdir, readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {sha256Of} from "#scripts/release/manifest";
import {compareVersions} from "#scripts/release/semver";
import type {ReleaseStage} from "#scripts/release/tag";

export class ReleaseFailure extends Error {}
class UsageError extends Error {}

export type RunResult = {code: number; stdout: string; stderr: string};
export type Run = (argv: readonly string[]) => Promise<RunResult>;

/** `gh release list --json tagName,isDraft,isPrerelease,isLatest` 的一项。 */
export type ReleaseSummary = {tagName: string; isDraft: boolean; isPrerelease: boolean; isLatest: boolean};
/** `gh release view --json assets` 的一项里用到的字段；`digest` 形如 `sha256:<64 位十六进制>`，资产没传完时可能没有。 */
export type ReleaseAsset = {name: string; digest?: string | null; state?: string};

/**
 * 安装包与便携版：名字里不带版本号，`releases/latest/download/<名>` 是固定的“下载最新版”链接（开发者 2026-11-15 定，
 * w00046 t12）。Hutch 产出的是 `win-x64-NeuroBook-Setup.zip`，桌面作业冻结资产时改名；v0.13.0 用的就是这个旧名。
 */
export const SETUP_ASSET = "NeuroBook-win-x64-Setup.zip";
export const LEGACY_SETUP_ASSET = "win-x64-NeuroBook-Setup.zip";
export const PORTABLE_ASSET = "NeuroBook-win-x64-portable.zip";
export const SUMS_ASSET = "SHA256SUMS";
const PATCH_ASSET = /^stable-win-x64-[a-z0-9]{1,13}\.patch$/;

/**
 * 每个桌面 Release 都有的资产；补丁另按 `stable-win-x64-<上一版哈希>.patch` 认，可以没有。更新器的文件名由 Electrobun 定，不改。
 * Hutch 0.30.0 起不再产出 `stable-win-x64-update-v2.json`，归档摘要放在固定名的 `stable-win-x64-checksum.json`（2.0.8 的更新器读它）。
 * 没有 `update-v2.json` 时，已发布的 2.0.6 客户端取它得 404、退回读 `update.json`，仍能升级，只是这一次没有归档摘要核对。
 * 旧名不在这份清单里，混进资产目录会被当作不认识的文件拒收。
 */
export const REQUIRED_ASSETS: readonly string[] = [
    SETUP_ASSET,
    PORTABLE_ASSET,
    "stable-win-x64-NeuroBook.tar.zst",
    "stable-win-x64-update.json",
    "stable-win-x64-checksum.json",
    SUMS_ASSET,
];

/**
 * macOS 版（w00046 t24，Apple Silicon、不签名）的资产：可有可无，有就要齐全。由 desktop-macos.yml 构建，与 Windows 的资产放进
 * 同一个目录再建草稿；它们的摘要另写在 `SHA256SUMS-macos`（macOS 作业自己写），`SHA256SUMS` 只管 Windows 的。macOS 构建失败
 * 时 Release 照常只带 Windows 的资产（macOS 是尽力而为）。
 */
export const MACOS_SUMS_ASSET = "SHA256SUMS-macos";
export const MACOS_ASSETS: readonly string[] = [
    "NeuroBook-macos-arm64.dmg",
    "stable-macos-arm64-NeuroBook.app.tar.zst",
    "stable-macos-arm64-update.json",
    "stable-macos-arm64-checksum.json",
    MACOS_SUMS_ASSET,
];
const MACOS_PATCH_ASSET = /^stable-macos-arm64-[a-z0-9]{1,13}\.patch$/;
const isMacAsset = (name: string): boolean => MACOS_ASSETS.includes(name) || MACOS_PATCH_ASSET.test(name);

/** 一份校验和文件与它该覆盖的文件比：读不懂的行、摘要不同或漏列的、列了不在的。 */
function sumsProblems(label: string, files: ReadonlyMap<string, string>, sums: string): string[] {
    const problems: string[] = [];
    const listed = new Map<string, string>();
    for (const line of sums.split("\n")) {
        if (line.trim() === "") continue;
        const match = /^([a-f0-9]{64}) [ *](.+)$/.exec(line);
        if (match === null) problems.push(`${label} 的一行读不懂：${line}`);
        // 同名的两行不让后一行盖掉前一行：用户 `shasum -c` 两行都会核对，有一行不对就失败。
        else if (listed.has(match[2]!)) problems.push(`${label} 里 ${match[2]!} 列了不止一次`);
        else listed.set(match[2]!, match[1]!);
    }
    for (const [name, digest] of files) {
        if (listed.get(name) !== digest) problems.push(`${label} 里 ${name} 的摘要${listed.has(name) ? "与文件不同" : "没有列出"}`);
    }
    for (const name of listed.keys()) if (!files.has(name)) problems.push(`${label} 列了不在资产目录里的 ${name}`);
    return problems;
}

/**
 * 本地资产目录（`release-assets/`，由桌面作业冻结）的问题：缺必有的、多了不认识的、校验和与文件对不上。
 * `local` 是文件名到 SHA-256；`sums` 是 `SHA256SUMS` 的内容（`<64 位十六进制>  <文件名>` 每行一个，覆盖 Windows 的全部其余文件），
 * `macSums` 是 `SHA256SUMS-macos` 的内容（覆盖 macOS 的其余文件；没有 macOS 资产时不看）。
 */
export function localAssetProblems(local: ReadonlyMap<string, string>, sums: string, macSums = ""): string[] {
    const problems: string[] = [];
    for (const name of REQUIRED_ASSETS) if (!local.has(name)) problems.push(`资产目录里缺 ${name}`);
    const hasMac = [...local.keys()].some(isMacAsset);
    if (hasMac) for (const name of MACOS_ASSETS) if (!local.has(name)) problems.push(`资产目录里有 macOS 的资产，却缺 ${name}`);
    for (const name of local.keys()) {
        if (!REQUIRED_ASSETS.includes(name) && !PATCH_ASSET.test(name) && !isMacAsset(name)) problems.push(`资产目录里有不认识的文件 ${name}`);
    }
    const windows = new Map([...local].filter(([name]) => name !== SUMS_ASSET && !isMacAsset(name)));
    problems.push(...sumsProblems(SUMS_ASSET, windows, sums));
    if (hasMac) problems.push(...sumsProblems(MACOS_SUMS_ASSET, new Map([...local].filter(([name]) => name !== MACOS_SUMS_ASSET && isMacAsset(name))), macSums));
    return problems;
}

/** 远端已有的资产与本地比：要上传的（远端没有的）与问题（同名摘要不同、没传完、远端多出的）。 */
export function assetUploads(local: ReadonlyMap<string, string>, remote: readonly ReleaseAsset[]): {upload: string[]; problems: string[]} {
    const problems: string[] = [];
    const present = new Set<string>();
    // 这一轮没有 macOS 的资产（构建失败、或在 macOS 并入流水线之前发的）而 Release 上已有：那是手动补包补上的，不算多出来的。
    const localHasMac = [...local.keys()].some(isMacAsset);
    for (const asset of remote) {
        present.add(asset.name);
        if (!localHasMac && isMacAsset(asset.name)) continue;
        const expected = local.get(asset.name);
        if (expected === undefined) problems.push(`Release 上多了本地没有的资产 ${asset.name}`);
        else if (asset.state !== undefined && asset.state !== "uploaded") problems.push(`Release 上的 ${asset.name} 没有传完（${asset.state}）：在 GitHub 上删掉它再重跑`);
        else if (asset.digest !== `sha256:${expected}`) problems.push(`Release 上的 ${asset.name} 与本地的摘要不同（${asset.digest ?? "没有摘要"}）：不是同一次构建的，停下`);
    }
    return {upload: [...local.keys()].filter((name) => !present.has(name)), problems};
}

/** 本次版本该不该是最新：没有最新、或当前最新不高于本次（等于时是重跑，不撤）。当前最新可以是旧应用带预发布段的标签。 */
export function shouldBeLatest(version: string, currentLatest: string | null): boolean {
    return currentLatest === null || compareVersions(version, currentLatest) >= 0;
}

/** 当前最新的标签；没有 Release 时为 null。 */
export function latestTag(releases: readonly ReleaseSummary[]): string | null {
    return releases.find((release) => release.isLatest)?.tagName ?? null;
}

const STABLE_TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** 这个 Release 是不是桌面版本：有正式的安装包，新名或 v0.13.0 的旧名都算（旧应用的 Release 两个都没有）。 */
export function hasDesktopSetup(assets: readonly ReleaseAsset[]): boolean {
    return assets.some((asset) => asset.name === SETUP_ASSET || asset.name === LEGACY_SETUP_ASSET);
}

/**
 * 上一个正式桌面版本：公开的、稳定版本标签、低于本次的 Release，从高往低找第一个有正式 Setup 资产的（旧应用的 Release 没有）。
 * `hasSetup` 读一个 Release 的资产。
 */
export async function previousDesktopRelease(version: string, releases: readonly ReleaseSummary[], hasSetup: (tag: string) => Promise<boolean>): Promise<string | null> {
    const candidates = releases
        .filter((release) => !release.isDraft && !release.isPrerelease && STABLE_TAG.test(release.tagName) && compareVersions(release.tagName, version) < 0)
        .map((release) => release.tagName)
        .sort((left, right) => compareVersions(right, left));
    for (const tag of candidates) if (await hasSetup(tag)) return tag;
    return null;
}

/** 调 `gh` 的那几步。`repo` 是 `owner/name`。 */
export class GitHubReleases {
    constructor(private readonly run: Run, private readonly repo: string) {}

    async #gh(args: readonly string[]): Promise<string> {
        const result = await this.run(["gh", ...args, "--repo", this.repo]);
        if (result.code !== 0) throw new ReleaseFailure(`gh ${args.slice(0, 2).join(" ")} 失败（退出码 ${result.code}）：${result.stderr.trim() || result.stdout.trim()}`);
        return result.stdout;
    }

    /** 全部 Release（含草稿；作业的令牌有写权限才看得到草稿）。按列表判断有没有，不按 `gh release view` 的错误文字。 */
    async list(): Promise<ReleaseSummary[]> {
        return JSON.parse(await this.#gh(["release", "list", "--limit", "1000", "--json", "tagName,isDraft,isPrerelease,isLatest"])) as ReleaseSummary[];
    }

    async assets(tag: string): Promise<ReleaseAsset[]> {
        return (JSON.parse(await this.#gh(["release", "view", tag, "--json", "assets"])) as {assets: ReleaseAsset[]}).assets;
    }

    async createDraft(tag: string, title: string, notesFile: string): Promise<void> {
        // --verify-tag：标签不在远端时不让 gh 顺手建一个。
        await this.#gh(["release", "create", tag, "--draft", "--verify-tag", "--title", title, "--notes-file", notesFile]);
    }

    /** 草稿的标题与正文换成这一轮的（重跑时说明来自同一提交、同一个上一版，内容相同）。只对草稿调用。 */
    async editDraft(tag: string, title: string, notesFile: string): Promise<void> {
        await this.#gh(["release", "edit", tag, "--title", title, "--notes-file", notesFile]);
    }

    async upload(tag: string, paths: readonly string[]): Promise<void> {
        // 不带 --clobber：同名资产不覆盖，摘要不同已在 assetUploads 里拦下。
        await this.#gh(["release", "upload", tag, ...paths]);
    }

    async publish(tag: string, latest: boolean): Promise<void> {
        await this.#gh(["release", "edit", tag, "--draft=false", `--latest=${String(latest)}`]);
    }

    async markLatest(tag: string): Promise<void> {
        await this.#gh(["release", "edit", tag, "--latest"]);
    }
}

/** `SHA256SUMS` 的内容：按文件名排序，每行 `<摘要>  <文件名>`，LF 换行（Windows 上也是，按行读的核对不处理 CR）。 */
export function sumsText(digests: ReadonlyMap<string, string>): string {
    return [...digests].filter(([name]) => name !== SUMS_ASSET).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([name, digest]) => `${digest}  ${name}\n`).join("");
}

async function writeSums(directory: string): Promise<void> {
    const digests = new Map<string, string>();
    for (const name of await readdir(directory)) if (name !== SUMS_ASSET) digests.set(name, await sha256Of(join(directory, name)));
    const text = sumsText(digests);
    await writeFile(join(directory, SUMS_ASSET), text);
    process.stdout.write(text);
}

/**
 * 把 macOS 构建的产物并进资产目录（release.yml 的 github-release 作业）：macOS 那一套齐全、没有不认识的文件、`SHA256SUMS-macos`
 * 对得上才复制过去，交回空数组；否则一个也不复制，交回问题。macOS 是尽力而为：不合格时调用方只告警，Release 照常只带 Windows 的。
 */
export async function mergeMacAssets(from: string, into: string): Promise<string[]> {
    const local = new Map<string, string>();
    let names: string[];
    try {
        names = (await readdir(from)).sort();
    } catch (error) {
        return [`读不了 macOS 的产物目录 ${from}：${(error as Error).message}`];
    }
    for (const name of names) local.set(name, await sha256Of(join(from, name)));
    const problems: string[] = [];
    for (const name of MACOS_ASSETS) if (!local.has(name)) problems.push(`macOS 的产物里缺 ${name}`);
    for (const name of local.keys()) if (!isMacAsset(name)) problems.push(`macOS 的产物里有不认识的文件 ${name}`);
    if (local.has(MACOS_SUMS_ASSET)) {
        const files = new Map([...local].filter(([name]) => name !== MACOS_SUMS_ASSET));
        problems.push(...sumsProblems(MACOS_SUMS_ASSET, files, await readFile(join(from, MACOS_SUMS_ASSET), "utf8")));
    }
    if (problems.length > 0) return problems;
    for (const name of local.keys()) await copyFile(join(from, name), join(into, name));
    return [];
}

/** 读冻结的资产目录：文件名到 SHA-256；缺必有的、多了不认识的、校验和对不上时抛出。 */
export async function readLocalAssets(directory: string): Promise<Map<string, string>> {
    const local = new Map<string, string>();
    for (const name of (await readdir(directory)).sort()) local.set(name, await sha256Of(join(directory, name)));
    const read = async (name: string): Promise<string> => (local.has(name) ? await readFile(join(directory, name), "utf8") : "");
    const problems = localAssetProblems(local, await read(SUMS_ASSET), await read(MACOS_SUMS_ASSET));
    if (problems.length > 0) throw new ReleaseFailure(problems.join("\n"));
    return local;
}

/** Release 的标题：带阶段（ADR 0053），稳定版不带。 */
export function releaseTitle(version: string, stage: ReleaseStage): string {
    return stage === "stable" ? `NeuroBook ${version}` : `NeuroBook ${version}（${stage}）`;
}

/** 草稿：建或更新标题与正文、补资产。已经公开的 Release 只核对，不上传、不改正文。 */
export async function draftRelease(github: GitHubReleases, version: string, directory: string, notes: {file: string; stage: ReleaseStage}, log: (line: string) => void = console.log): Promise<void> {
    const tag = `v${version}`;
    const title = releaseTitle(version, notes.stage);
    const local = await readLocalAssets(directory);
    const existing = (await github.list()).find((release) => release.tagName === tag);
    if (existing === undefined) {
        await github.createDraft(tag, title, notes.file);
        log(`✓ 建了草稿 ${tag}（${title}）`);
    } else if (existing.isDraft) {
        await github.editDraft(tag, title, notes.file);
        log(`✓ 草稿 ${tag} 的标题与正文换成这一轮的`);
    }
    const {upload, problems} = assetUploads(local, existing === undefined ? [] : await github.assets(tag));
    if (problems.length > 0) throw new ReleaseFailure(problems.join("\n"));
    if (existing !== undefined && !existing.isDraft) {
        // 已公开的只补 macOS 的一整套（上一轮 macOS 失败、Windows 先公开了，这一轮重跑 macOS 成功）；缺 Windows 的不补。
        const missingWindows = upload.filter((name) => !isMacAsset(name));
        if (missingWindows.length > 0) throw new ReleaseFailure(`${tag} 已经公开，却缺资产 ${missingWindows.join("、")}：公开的 Release 不再补传，人工处理`);
        if (upload.length > 0) {
            await github.upload(tag, upload.map((name) => join(directory, name)));
            log(`✓ ${tag} 已经公开，补传了 macOS 的 ${String(upload.length)} 个资产`);
            return;
        }
        log(`✓ ${tag} 已经公开，资产齐全、摘要一致`);
        return;
    }
    if (upload.length > 0) await github.upload(tag, upload.map((name) => join(directory, name)));
    log(`✓ ${tag} 的资产：上传 ${upload.length} 个，已有 ${local.size - upload.length} 个摘要一致`);
}

/** 公开：资产齐全、摘要一致之后，同一个请求里公开并定是否设为最新。 */
export async function publishRelease(github: GitHubReleases, version: string, directory: string, log: (line: string) => void = console.log): Promise<{latest: boolean}> {
    const tag = `v${version}`;
    const local = await readLocalAssets(directory);
    const releases = await github.list();
    const existing = releases.find((release) => release.tagName === tag);
    if (existing === undefined) throw new ReleaseFailure(`没有 ${tag} 的 Release：先跑 draft`);
    const {upload, problems} = assetUploads(local, await github.assets(tag));
    if (upload.length > 0) problems.push(`${tag} 还缺资产 ${upload.join("、")}：先跑 draft`);
    if (problems.length > 0) throw new ReleaseFailure(problems.join("\n"));
    const current = latestTag(releases);
    const latest = shouldBeLatest(version, current);
    if (existing.isDraft) {
        await github.publish(tag, latest);
        log(`✓ 公开了 ${tag}${latest ? "，设为最新" : `，不设为最新（当前最新是 ${current ?? "无"}）`}`);
    } else if (latest && current !== tag) {
        // 上一次公开成功了、设最新没有落下（或别处改过）：补设。不撤：当前最新更高时 latest 已是 false。
        await github.markLatest(tag);
        log(`✓ ${tag} 已经公开，补设为最新（之前是 ${current ?? "无"}）`);
    } else {
        log(`✓ ${tag} 已经公开${current === tag ? "，是最新" : `，当前最新是 ${current ?? "无"}`}`);
    }
    return {latest};
}

/** 真正调 `gh` 的 `Run`：stdin 不接、stdout 与 stderr 收下。 */
export async function spawnRun(argv: readonly string[]): Promise<RunResult> {
    const child = Bun.spawn([...argv], {stdin: "ignore", stdout: "pipe", stderr: "pipe"});
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    return {code, stdout, stderr};
}

async function main(argv: readonly string[]): Promise<void> {
    const [command, version, directory, ...extra] = argv;
    if (command === "merge-macos") {
        // 这里两个参数是目录：macOS 的产物、资产目录。不合格只告警（::warning 进作业摘要），退出码 0。
        if (version === undefined || directory === undefined || extra.length > 0) throw new UsageError("用法：bun scripts/release/github-release.ts merge-macos <macOS 产物目录> <资产目录>");
        const problems = await mergeMacAssets(version, directory);
        if (problems.length === 0) console.log("✓ macOS 的资产并进了资产目录");
        else for (const problem of problems) console.log(`::warning::macOS 的资产不并入，这个 Release 只带 Windows 的：${problem}`);
        return;
    }
    if (command === "sums") {
        // 这里第二个参数是目录。
        if (version === undefined || directory !== undefined) throw new UsageError("用法：bun scripts/release/github-release.ts sums <资产目录>");
        await writeSums(version);
        return;
    }
    const repo = process.env.GITHUB_REPOSITORY;
    const usage = "用法：bun scripts/release/github-release.ts draft <版本> <资产目录> <说明文件> <阶段> | publish <版本> <资产目录> | previous <版本>（仓库取自 GITHUB_REPOSITORY） | sums <资产目录>";
    const draftArgs = command === "draft" && extra.length === 2 ? {file: extra[0] as string, stage: extra[1] as string} : null;
    if (repo === undefined || repo === "" || version === undefined || (extra.length > 0 && draftArgs === null)) throw new UsageError(usage);
    const github = new GitHubReleases(spawnRun, repo);
    if (command === "previous" && directory === undefined) {
        const previous = await previousDesktopRelease(version, await github.list(), async (tag) => hasDesktopSetup(await github.assets(tag)));
        console.log(`previous=${previous ?? ""}`);
        return;
    }
    if (directory === undefined) throw new UsageError(usage);
    if (command === "draft") {
        const stage = draftArgs?.stage;
        if (draftArgs === null || !(stage === "canary" || stage === "preview" || stage === "stable")) throw new UsageError(usage);
        await draftRelease(github, version, directory, {file: draftArgs.file, stage});
    }
    else if (command === "publish") await publishRelease(github, version, directory);
    else throw new UsageError(usage);
}

if (import.meta.main) {
    try {
        await main(Bun.argv.slice(2));
    } catch (error) {
        console.error(error instanceof ReleaseFailure || error instanceof UsageError ? error.message : error);
        process.exitCode = error instanceof UsageError ? 2 : 1;
    }
}
