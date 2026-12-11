/**
 * 公开子路径 `./neurobook`：NeuroBook 的分发取值与清单平台。应用的平台档案、作者命令与官方市场服务端都从这里取，
 * 这几个字面量在产品代码里只写在这个文件（签名文件的两个标记在 `./format.ts`），`neurobook.test.ts` 扫仓库检查。
 *
 * 浏览器与后端都能引。通用代码（本包别的文件、应用的 `plugin-platform/`）不引它：取值按参数传。
 */

import {createManifestFormat} from "@notnotype/nb-runtime/plugin-manifest";
import type {PluginPlatform} from "@notnotype/nb-runtime/plugin-manifest";

import type {DistributionFormat} from "./distribution";
import {MARKETPLACE_SIGNATURE} from "./format";
import {npmVersions} from "./versions";

// 市场服务端判断发布者名要用的两个规则，从这里转出，它不必直接依赖内核。
export {isIdSegment, isReservedPublisher} from "@notnotype/nb-runtime/plugin-manifest";
// 封禁的版本范围按读索引时同一套写法核对。
export {npmVersions};
export {MARKETPLACE_SIGNATURE};

export const NEUROBOOK_PLATFORM: PluginPlatform = {engine: "neurobook", reservedPublishers: ["nbook"]};

/** 清单格式：读、生成清单与内置判断只有这一份。 */
export const manifestFormat = createManifestFormat(NEUROBOOK_PLATFORM, npmVersions);

/** 这些值写进用户与作者发布的文件，改了旧文件就读不了。 */
export const NEUROBOOK_DISTRIBUTION = Object.freeze({
    /** 写进给人看的说明。 */
    productName: "NeuroBook",
    format: manifestFormat,
    packageSchema: "nbook.plugin-package/v1",
    packageInfoFile: "nbook-plugin.json",
    packageExtension: ".nbook.zip",
    marketSchema: "nbook.marketplace/v1",
    marketSignature: MARKETPLACE_SIGNATURE,
    /** 市场索引的固定文件名：GitHub 简写 `o/r` 按它展开。 */
    marketFile: "nbook-marketplace.json",
}) satisfies DistributionFormat;
