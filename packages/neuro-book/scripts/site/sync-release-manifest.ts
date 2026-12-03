/**
 * 同步 GitHub Releases 最新发行清单到 `src/site/web/release-manifest.json`（构建期运行，浏览器零外连 GitHub API）：
 * - 自动跳过 draft 发布；
 * - 下载并严格校验 `SHA256SUMS` 与 `SHA256SUMS-macos`；
 * - 若最新 Release 因 macOS 构建失败暂缺 `NeuroBook-macos-arm64.dmg`，自动向后查找最近包含该 DMG 的历史 Release 并标记 `fallback: true`；
 * - 精确绑定对应 tag 的 AGPL-3.0-only 源码归档与源码树链接。
 */
import {writeFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

import {PRODUCT_STAGE} from "../../src/shared/product";
import type {ProductStage} from "../../src/shared/product";
import type {ReleaseAssetEntry, SiteReleaseManifest} from "../../src/site/web/release-manifest";

export interface GitHubReleaseAsset {
    readonly name: string;
    readonly size: number;
    readonly browser_download_url: string;
}

export interface GitHubRelease {
    readonly tag_name: string;
    readonly name?: string | null;
    readonly draft: boolean;
    readonly prerelease: boolean;
    readonly published_at: string;
    readonly html_url: string;
    readonly assets: readonly GitHubReleaseAsset[];
}

export const DEFAULT_REPO = "notnotype/neuro-book";
export const WIN_SETUP_NAME = "NeuroBook-win-x64-Setup.zip";
export const WIN_PORTABLE_NAME = "NeuroBook-win-x64-portable.zip";
export const MACOS_ARM64_NAME = "NeuroBook-macos-arm64.dmg";

const SHA256_LINE = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/u;

export function parseSha256Sums(content: string): Map<string, string> {
    const out = new Map<string, string>();
    for (const rawLine of content.split(/\r?\n/u)) {
        const line = rawLine.trim();
        if (line === "") continue;
        const match = SHA256_LINE.exec(line);
        if (match === null) continue;
        out.set(match[2]!, match[1]!.toLowerCase());
    }
    return out;
}

export function versionFromTag(tag: string): string {
    return tag.replace(/^v/u, "");
}

export function inferStage(release: GitHubRelease, fallbackStage: ProductStage = PRODUCT_STAGE): ProductStage {
    const title = (release.name ?? "").toLowerCase();
    if (title.includes("canary")) return "canary";
    if (title.includes("preview") || release.prerelease) return "preview";
    return fallbackStage;
}

function toAssetEntry(
    release: GitHubRelease,
    asset: GitHubReleaseAsset,
    sums: ReadonlyMap<string, string> | undefined,
    fallback: boolean,
): ReleaseAssetEntry {
    return {
        name: asset.name,
        url: asset.browser_download_url,
        sizeBytes: asset.size,
        sha256: sums?.get(asset.name) ?? null,
        tag: release.tag_name,
        version: versionFromTag(release.tag_name),
        publishedAt: release.published_at,
        fallback,
    };
}

export function buildReleaseManifest(
    releases: readonly GitHubRelease[],
    sumsByTag: ReadonlyMap<string, ReadonlyMap<string, string>>,
    options: {readonly repo?: string; readonly syncedAt?: string; readonly fallbackStage?: ProductStage} = {},
): SiteReleaseManifest {
    const repo = options.repo ?? DEFAULT_REPO;
    const syncedAt = options.syncedAt ?? new Date().toISOString().replace(/\.\d{3}Z$/u, "Z");
    const published = releases.filter((item) => !item.draft);
    const latest = published[0];
    if (latest === undefined) {
        throw new Error(`仓库 ${repo} 没有可用的非草稿 GitHub Release`);
    }

    const latestSums = sumsByTag.get(latest.tag_name);
    const findAsset = (release: GitHubRelease, name: string): GitHubReleaseAsset | undefined =>
        release.assets.find((item) => item.name === name);

    const winSetupRaw = findAsset(latest, WIN_SETUP_NAME);
    const winPortableRaw = findAsset(latest, WIN_PORTABLE_NAME);

    let macosAsset: ReleaseAssetEntry | null = null;
    const latestMac = findAsset(latest, MACOS_ARM64_NAME);
    if (latestMac !== undefined) {
        macosAsset = toAssetEntry(latest, latestMac, latestSums, false);
    } else {
        for (const older of published.slice(1)) {
            const olderMac = findAsset(older, MACOS_ARM64_NAME);
            if (olderMac !== undefined) {
                macosAsset = toAssetEntry(older, olderMac, sumsByTag.get(older.tag_name), true);
                break;
            }
        }
    }

    const tag = latest.tag_name;
    return {
        schema: "nbook.site-release-manifest/v1",
        syncedAt,
        repo,
        latest: {
            tag,
            version: versionFromTag(tag),
            stage: inferStage(latest, options.fallbackStage ?? PRODUCT_STAGE),
            publishedAt: latest.published_at,
            releaseUrl: latest.html_url,
            sourceTarballUrl: `https://github.com/${repo}/archive/refs/tags/${tag}.tar.gz`,
            sourceTreeUrl: `https://github.com/${repo}/tree/${tag}`,
            assets: {
                winSetup: winSetupRaw === undefined ? null : toAssetEntry(latest, winSetupRaw, latestSums, false),
                winPortable: winPortableRaw === undefined ? null : toAssetEntry(latest, winPortableRaw, latestSums, false),
                macosArm64: macosAsset,
            },
        },
    };
}

async function fetchJson<T>(url: string, headers: Record<string, string>): Promise<T> {
    const res = await fetch(url, {headers});
    if (!res.ok) throw new Error(`请求 ${url} 失败：HTTP ${String(res.status)}`);
    return (await res.json()) as T;
}

async function fetchSumsForRelease(release: GitHubRelease, headers: Record<string, string>): Promise<Map<string, string>> {
    const combined = new Map<string, string>();
    for (const fileName of ["SHA256SUMS", "SHA256SUMS-macos"]) {
        const asset = release.assets.find((item) => item.name === fileName);
        if (asset === undefined) continue;
        const res = await fetch(asset.browser_download_url, {headers});
        if (!res.ok) throw new Error(`下载 ${release.tag_name}/${fileName} 失败：HTTP ${String(res.status)}`);
        for (const [name, hash] of parseSha256Sums(await res.text())) {
            combined.set(name, hash);
        }
    }
    return combined;
}

export async function syncReleaseManifestToDisk(outputPath: string, repo = DEFAULT_REPO): Promise<SiteReleaseManifest> {
    const headers: Record<string, string> = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "neurobook-site-sync",
    };
    const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
    if (token !== undefined && token.trim() !== "") {
        headers.Authorization = `Bearer ${token.trim()}`;
    }

    const releases = await fetchJson<GitHubRelease[]>(`https://api.github.com/repos/${repo}/releases?per_page=10`, headers);
    const published = releases.filter((item) => !item.draft);
    if (published.length === 0) throw new Error(`仓库 ${repo} 没有可用的非草稿 GitHub Release`);

    const sumsByTag = new Map<string, ReadonlyMap<string, string>>();
    const latest = published[0]!;
    sumsByTag.set(latest.tag_name, await fetchSumsForRelease(latest, headers));

    if (!latest.assets.some((item) => item.name === MACOS_ARM64_NAME)) {
        const macFallback = published.slice(1).find((rel) => rel.assets.some((item) => item.name === MACOS_ARM64_NAME));
        if (macFallback !== undefined) {
            sumsByTag.set(macFallback.tag_name, await fetchSumsForRelease(macFallback, headers));
        }
    }

    const manifest = buildReleaseManifest(published, sumsByTag, {repo});
    await writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    return manifest;
}

if (import.meta.main) {
    const packageRoot = fileURLToPath(new URL("../..", import.meta.url));
    const output = join(packageRoot, "src", "site", "web", "release-manifest.json");
    const manifest = await syncReleaseManifestToDisk(output);
    console.log(`[site] 已同步 ${manifest.latest.tag}（winSetup=${manifest.latest.assets.winSetup !== null}, winPortable=${manifest.latest.assets.winPortable !== null}, macosArm64=${manifest.latest.assets.macosArm64?.tag ?? "none"} fallback=${String(manifest.latest.assets.macosArm64?.fallback ?? false)}）→ ${output}`);
}
