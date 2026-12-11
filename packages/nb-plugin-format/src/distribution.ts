/**
 * 一个应用的分发取值：读写插件包、包说明与市场索引时“这是哪个应用”的事实。本包的通用代码按参数取它，自己不写应用名；
 * NeuroBook 的取值在 `./neurobook.ts`。应用的平台档案在它之上扩展安装与运行要的字段。
 */

import type {ManifestFormat} from "@notnotype/nb-runtime/plugin-manifest";

import type {SignatureFormat} from "./format";

export interface DistributionFormat {
    /** 按平台建好的清单格式：引擎键、保留发布者与 id 规则（`createManifestFormat`）。 */
    readonly format: ManifestFormat;
    /** 包说明（`package-format.ts`）的模式标记，例如 `<应用>.plugin-package/v1`。写进作者发布的文件，改了旧说明就读不了。 */
    readonly packageSchema: string;
    /** 包说明的固定文件名：发布方式（Release、索引）按它找说明，不用先下载整个包。 */
    readonly packageInfoFile: string;
    /** 插件包的扩展名，含开头的点，例如 `.<应用>.zip`；包文件名是 `<插件 id>-<版本><扩展名>`。 */
    readonly packageExtension: string;
    /** 市场索引（`marketplace-format.ts`）的模式标记，例如 `<应用>.marketplace/v1`。写进市场维护者发布的索引，改了旧索引就读不了。 */
    readonly marketSchema: string;
    /** 市场索引签名文件的两个标记（`./signature`）。写进市场维护者发布的签名文件。 */
    readonly marketSignature: SignatureFormat;
}
