import {describe, expect, it} from "bun:test";

import {buildReleaseManifest, MACOS_ARM64_NAME, parseSha256Sums, WIN_PORTABLE_NAME, WIN_SETUP_NAME} from "./sync-release-manifest";
import type {GitHubRelease} from "./sync-release-manifest";

const HASH_SETUP = "d180a1f7b968b3479e01d46e71e6a5ec2284604336d415413a170182501bffbf";
const HASH_PORTABLE = "fd0aa9eed732fa05f3b9699411d7ecc98a366e9c08ac3e64c04117ec059352f8";
const HASH_MAC_NEW = "2bc75dd87d77ef2b48f07954dbf2ddf9998e454487cd5bf8db5d36da5bee14b3";
const HASH_MAC_OLD = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

function makeRelease(tag: string, assetNames: string[], extra: Partial<GitHubRelease> = {}): GitHubRelease {
    return {
        tag_name: tag,
        name: `NeuroBook ${tag} (canary)`,
        draft: false,
        prerelease: false,
        published_at: "2026-12-02T13:51:53Z",
        html_url: `https://github.com/notnotype/neuro-book/releases/tag/${tag}`,
        assets: assetNames.map((name, idx) => ({
            name,
            size: 80_000_000 + idx * 10_000_000,
            browser_download_url: `https://github.com/notnotype/neuro-book/releases/download/${tag}/${name}`,
        })),
        ...extra,
    };
}

describe("parseSha256Sums", () => {
    it("解析标准双空格与星号格式，忽略空行与非 64 位脏行", () => {
        const text = [
            `${HASH_SETUP.toUpperCase()}  ${WIN_SETUP_NAME}`,
            `${HASH_PORTABLE} *${WIN_PORTABLE_NAME}`,
            "",
            "not-a-hash  broken.zip",
            `${HASH_MAC_NEW}  ${MACOS_ARM64_NAME}`,
        ].join("\r\n");

        const map = parseSha256Sums(text);
        expect(map.get(WIN_SETUP_NAME)).toBe(HASH_SETUP);
        expect(map.get(WIN_PORTABLE_NAME)).toBe(HASH_PORTABLE);
        expect(map.get(MACOS_ARM64_NAME)).toBe(HASH_MAC_NEW);
        expect(map.has("broken.zip")).toBe(false);
    });
});

describe("buildReleaseManifest", () => {
    it("最新版三包齐全时全部绑定最新 tag 且 fallback=false", () => {
        const releases = [
            makeRelease("v0.19.3-draft", [WIN_SETUP_NAME], {draft: true}),
            makeRelease("v0.19.2", [WIN_SETUP_NAME, WIN_PORTABLE_NAME, MACOS_ARM64_NAME]),
        ];
        const sums = new Map<string, ReadonlyMap<string, string>>([
            ["v0.19.2", new Map([[WIN_SETUP_NAME, HASH_SETUP], [WIN_PORTABLE_NAME, HASH_PORTABLE], [MACOS_ARM64_NAME, HASH_MAC_NEW]])],
        ]);

        const manifest = buildReleaseManifest(releases, sums, {syncedAt: "2026-12-03T00:00:00Z"});
        expect(manifest.latest.tag).toBe("v0.19.2");
        expect(manifest.latest.version).toBe("0.19.2");
        expect(manifest.latest.sourceTarballUrl).toBe("https://github.com/notnotype/neuro-book/archive/refs/tags/v0.19.2.tar.gz");
        expect(manifest.latest.assets.winSetup?.sha256).toBe(HASH_SETUP);
        expect(manifest.latest.assets.winPortable?.sha256).toBe(HASH_PORTABLE);
        expect(manifest.latest.assets.macosArm64?.tag).toBe("v0.19.2");
        expect(manifest.latest.assets.macosArm64?.fallback).toBe(false);
        expect(manifest.latest.assets.macosArm64?.sha256).toBe(HASH_MAC_NEW);
    });

    it("最新版缺少 macOS DMG 时自动回退最近含 DMG 的历史版本并标注 fallback=true", () => {
        const releases = [
            makeRelease("v0.19.3", [WIN_SETUP_NAME, WIN_PORTABLE_NAME], {published_at: "2026-12-05T10:00:00Z"}),
            makeRelease("v0.19.2", [WIN_SETUP_NAME], {published_at: "2026-12-03T10:00:00Z"}),
            makeRelease("v0.19.1", [WIN_SETUP_NAME, MACOS_ARM64_NAME], {published_at: "2026-12-01T10:00:00Z"}),
        ];
        const sums = new Map<string, ReadonlyMap<string, string>>([
            ["v0.19.3", new Map([[WIN_SETUP_NAME, HASH_SETUP], [WIN_PORTABLE_NAME, HASH_PORTABLE]])],
            ["v0.19.1", new Map([[MACOS_ARM64_NAME, HASH_MAC_OLD]])],
        ]);

        const manifest = buildReleaseManifest(releases, sums);
        expect(manifest.latest.tag).toBe("v0.19.3");
        expect(manifest.latest.assets.winSetup?.fallback).toBe(false);
        expect(manifest.latest.assets.macosArm64?.tag).toBe("v0.19.1");
        expect(manifest.latest.assets.macosArm64?.version).toBe("0.19.1");
        expect(manifest.latest.assets.macosArm64?.fallback).toBe(true);
        expect(manifest.latest.assets.macosArm64?.sha256).toBe(HASH_MAC_OLD);
    });

    it("历史版本均无 macOS DMG 时优雅返回 null 不抛错", () => {
        const releases = [makeRelease("v0.19.2", [WIN_SETUP_NAME])];
        const manifest = buildReleaseManifest(releases, new Map());
        expect(manifest.latest.assets.macosArm64).toBeNull();
        expect(manifest.latest.assets.winPortable).toBeNull();
    });
});
