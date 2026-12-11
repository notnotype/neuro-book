/**
 * 通用插件管理自己的测试用的平台档案：一个叫 acme 的应用。这个目录的测试不用 NeuroBook 的档案，用它们证明通用部分不依赖
 * 任何一个应用（design 见 w00027 t13）。
 */

import {npmVersions} from "@notnotype/nb-plugin-format/package";
import {createManifestFormat} from "@notnotype/nb-runtime/plugin-manifest";

import type {PlatformProfile} from "../shared/profile";

export const ACME_PROFILE: PlatformProfile = {
    format: createManifestFormat({engine: "acme", reservedPublishers: ["acme"]}, npmVersions),
    productName: "Acme",
    productVersion: "0.1.0",
    pluginApiSince: "0.1.0",
    hostFeatures: new Set(["acme.views", "acme.themes"]),
    registrySchema: "acme.plugins/v2",
    packageSchema: "acme.plugin-package/v1",
    packageInfoFile: "acme-plugin.json",
    packageExtension: ".acme.zip",
    marketSchema: "acme.marketplace/v1",
    marketSignature: {schema: "acme.marketplace-signature/v1", context: "acme-marketplace-signature/v1"},
    marketSourcesSchema: "acme.plugin-markets/v2",
    marketSourcesLegacySchema: "acme.plugin-markets/v1",
    marketFile: "acme-marketplace.json",
    officialMarket: {key: "official", url: "https://market.acme.example/acme-marketplace.json", live: false, urlEnv: "ACME_OFFICIAL_MARKET_URL", keys: [], keysEnv: "ACME_OFFICIAL_MARKET_KEYS"},
    safeModeEnv: "ACME_SAFE_MODE",
    authorField: "acme",
    registryGlobal: "__ACME_PLUGIN_REGISTRY__",
    styleDataset: "acmePluginStyle",
    filesMount: "/acme/files-api",
    buildTempPrefix: ".acme-plugin-build-",
    repositoryPrefix: "acme-",
    hostPackages: ["@acme/sdk"],
    notSharedHints: [],
    sharedModules: {browser: ["vue", "@vue/reactivity", "@acme/sdk"], server: ["@vue/reactivity", "@acme/sdk"]},
};

/** 换一个产品版本的同一份档案（兼容检查的用例）；兼容起点缺省等于这个版本，即只看当前版本。 */
export function acmeAt(productVersion: string, pluginApiSince = productVersion): PlatformProfile {
    return {...ACME_PROFILE, productVersion, pluginApiSince};
}
