/**
 * 本包测试用的分发取值：一个叫 acme 的应用。通用代码的测试不用 NeuroBook 的取值，用它证明通用部分不依赖任何一个应用。
 */

import {createManifestFormat} from "@notnotype/nb-runtime/plugin-manifest";

import type {DistributionFormat} from "../distribution";
import {npmVersions} from "../versions";

export const ACME = {
    productName: "Acme",
    format: createManifestFormat({engine: "acme", reservedPublishers: ["acme"]}, npmVersions),
    packageSchema: "acme.plugin-package/v1",
    packageInfoFile: "acme-plugin.json",
    packageExtension: ".acme.zip",
    marketSchema: "acme.marketplace/v1",
    marketSignature: {schema: "acme.marketplace-signature/v1", context: "acme-marketplace-signature/v1"},
} satisfies DistributionFormat & {readonly productName: string};
