import {BUN_ENGINE, PRODUCT_STAGE, PRODUCT_VERSION} from "nbook/shared/product";
import type {ProductStage} from "nbook/shared/product";

import rawManifest from "./release-manifest.json";

export interface ReleaseAssetEntry {
    readonly name: string;
    readonly url: string;
    readonly sizeBytes: number;
    readonly sha256: string | null;
    readonly tag: string;
    readonly version: string;
    readonly publishedAt: string;
    /** 为 true 时表示最新版暂缺该平台安装包，自动回退展示最近包含该包的发布版本。 */
    readonly fallback: boolean;
}

export interface SiteReleaseManifest {
    readonly schema: "nbook.site-release-manifest/v1";
    readonly syncedAt: string;
    readonly repo: string;
    readonly latest: {
        readonly tag: string;
        readonly version: string;
        readonly stage: ProductStage;
        readonly publishedAt: string;
        readonly releaseUrl: string;
        readonly sourceTarballUrl: string;
        readonly sourceTreeUrl: string;
        readonly assets: {
            readonly winSetup: ReleaseAssetEntry | null;
            readonly winPortable: ReleaseAssetEntry | null;
            readonly macosArm64: ReleaseAssetEntry | null;
        };
    };
}

export const RELEASE_MANIFEST: SiteReleaseManifest = rawManifest as SiteReleaseManifest;
export const SITE_VERSION = RELEASE_MANIFEST.latest.version || PRODUCT_VERSION;
export const SITE_STAGE: ProductStage = RELEASE_MANIFEST.latest.stage || PRODUCT_STAGE;
export const SITE_BUN_ENGINE = BUN_ENGINE;

export function formatMegabytes(bytes: number): string {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDateZh(iso: string): string {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return iso;
    const y = parsed.getUTCFullYear();
    const m = String(parsed.getUTCMonth() + 1).padStart(2, "0");
    const d = String(parsed.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

export function stageLabel(stage: ProductStage): string {
    if (stage === "stable") return "正式版";
    if (stage === "preview") return "预览版";
    return "canary 预览版";
}
