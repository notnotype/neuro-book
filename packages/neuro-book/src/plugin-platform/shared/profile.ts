/**
 * 平台档案：通用的第三方插件管理（`src/plugin-platform/`）里凡是“这是哪个应用”的事实都从这里来，这个目录自己不写任何
 * 应用的名字（`architecture.test.ts` 扫描）。应用在 `src/plugin-platform-profile.ts` 给出自己的取值，宿主、构建预设与作者
 * 命令都把它交给这里的函数。
 *
 * 只含常量与纯函数：构建预设在 Node 里导入它，不能连带加载宿主的模块；宿主模块表的模块对象另由应用按运行位置提供。
 */

import type {SignatureFormat} from "@notnotype/nb-plugin-format/format";
import type {ManifestFormat} from "@notnotype/nb-runtime/plugin-manifest";

export interface PlatformProfile {
    /** 按平台建好的清单格式：引擎键、保留发布者与 id 规则（`createManifestFormat`）。 */
    readonly format: ManifestFormat;
    /** 写进给人看的说明，例如“插件要求 <产品名> ^1.0.0”。 */
    readonly productName: string;
    /** 第三方插件 `engines.<引擎键>` 的兼容检查以它为准。 */
    readonly productVersion: string;
    /**
     * 插件 API 的兼容起点：从这个版本到 `productVersion` 插件能用的接口没有不兼容的改动，插件的范围与这一段有交集就兼容
     * （`engineAccepts`）。不晚于 `productVersion`；等于它时就是只看当前版本。
     */
    readonly pluginApiSince: string;
    /**
     * 这一份宿主有的宿主特性（docs/specs/runtime/plugin-manifest.md 的术语）：内置插件提供的贡献点 id，加上贡献点发布之后才加的
     * 可选字段 `<贡献点 id>/<字段>`。插件清单的 `hostFeatures` 里有这里没有的名字就不兼容（`hostAccepts`）。分叉版改了宿主就改这张表。
     */
    readonly hostFeatures: ReadonlySet<string>;
    /** 登记表文件的模式标记。已经写进用户的状态根，改了旧文件就读不了。 */
    readonly registrySchema: string;
    /** 包说明（`package-format.ts`）的模式标记，例如 `<应用>.plugin-package/v1`。写进作者发布的文件，改了旧说明就读不了。 */
    readonly packageSchema: string;
    /** 包说明的固定文件名：发布方式（Release、索引）按它找说明，不用先下载整个包。 */
    readonly packageInfoFile: string;
    /** 插件包的扩展名，含开头的点，例如 `.<应用>.zip`；包文件名是 `<插件 id>-<版本><扩展名>`。 */
    readonly packageExtension: string;
    /** 市场索引（`marketplace-format.ts`）的模式标记，例如 `<应用>.marketplace/v1`。写进市场维护者发布的索引，改了旧索引就读不了。 */
    readonly marketSchema: string;
    /** 市场索引签名文件的两个标记（`@notnotype/nb-plugin-format`）。写进市场维护者发布的签名文件。 */
    readonly marketSignature: SignatureFormat;
    /** 市场源文件（`<状态根>/plugin-sources/markets.json`）现在写的模式标记。 */
    readonly marketSourcesSchema: string;
    /** 还读得懂的上一版市场源文件；读到后第一次写入时升到现在的版本。 */
    readonly marketSourcesLegacySchema: string;
    /** GitHub 简写 `o/r` 展开成 raw 地址时的索引文件名：`https://raw.githubusercontent.com/o/r/HEAD/<这个名字>`。 */
    readonly marketFile: string;
    /**
     * 预先配好、不能删的官方市场。`live` 为 false 时（官方站还没出索引）不发任何请求，状态是“尚未开放”；`urlEnv` 指名的环境变量
     * 有值时换掉地址并视为已上线（测试与预发布用）。`key` 是它在市场源里的本地名字，别的市场不能取这个名字。
     *
     * 官方索引只认 `keys` 里的钥（plugin-marketplace 输出 19）。`keysEnv` 指名的环境变量只在 `urlEnv` 有值时生效，整个换掉 `keys`
     * （输出 22）。
     */
    readonly officialMarket: {readonly key: string; readonly url: string; readonly live: boolean; readonly urlEnv: string; readonly keys: ReadonlyArray<OfficialMarketKey>; readonly keysEnv: string};
    /** 安全模式的环境变量：值为 `1` 时本次启动不加载任何第三方插件。 */
    readonly safeModeEnv: string;
    /** 作者 `package.json` 里放构建设置（例如入口定义模块）的字段名。已经写进作者的目录，改了旧目录就读不到。 */
    readonly authorField: string;
    /** 浏览器产物登记工厂用的全局对象名：构建预设写进产物，窗口的装载器在同名对象上收登记。 */
    readonly registryGlobal: string;
    /** 窗口里插件样式表 `<link>` 的 dataset 名，用来认出自己挂上的样式。 */
    readonly styleDataset: string;
    /** 插件文件端点挂在哪个路径前缀下（不以 `/` 结尾），浏览器引导据此拼出文件地址。 */
    readonly filesMount: string;
    /** 构建预设在输出目录里放中间产物的隐藏目录前缀。 */
    readonly buildTempPrefix: string;
    /**
     * 插件仓库名的前缀（带连字符的一段，例如 `<应用>-`）。它只用在仓库名与目录名上，不进插件 id：作者命令从目录名或已有 `package.json` 的
     * `name` 推导插件名时去掉它，构建时作者的 `name` 带着它就给警告（已经发出去的 id 不能改，所以不让构建失败）。
     */
    readonly repositoryPrefix: string;
    /** 宿主提供、不许打进插件产物的包（Vue 由构建预设自己认）：打进去会出现第二份，例如第二份内核或 SDK。 */
    readonly hostPackages: ReadonlyArray<string>;
    /** 构建时报“未共享”时按包名附上的改法提示。 */
    readonly notSharedHints: ReadonlyArray<{readonly packageName: string; readonly hint: string}>;
    /** 宿主与第三方插件共享的模块名（plugin-code-loading.md 输出 2–5），按运行位置。构建预设把它们留作外部引用。 */
    readonly sharedModules: {readonly browser: ReadonlyArray<string>; readonly server: ReadonlyArray<string>};
}
/** 官方公钥表里的一把钥。`generation` 递增：接受过某一代之后，更早的代不再算数。`publicKey` 写作 `ed25519:<base64>`。 */
export interface OfficialMarketKey {
    readonly generation: number;
    readonly publicKey: string;
}
