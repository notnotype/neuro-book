/**
 * 插件包与包说明的格式（docs/specs/runtime/plugin-sources.md 的“插件包”）。
 *
 * - **插件包**：把一个构建好的插件目录按 `files` 规则打成的 zip，根上就是清单；文件名 `<插件 id>-<版本><扩展名>`。
 * - **包说明**：与插件包同时发布、文件名固定的小 JSON。它写着 id、版本、兼容范围与包的 sha256 和大小，读它就能判断装不装得上，
 *   不用先下载整个包；发布到市场索引时每个版本就是这份说明加上下载地址。
 * - **路径与上限检查** `checkPackageRange`：打包与解包对包里的文件名单跑同一套规则（上传文件夹的路径规则与上限），
 *   本地文件夹、上传与插件包三种来源装出来的东西受同一套限制，不会出现“能打出来、装不上”。
 *
 * 模式标记、文件名与扩展名都由调用方的分发取值（`distribution.ts`）给出，这里不写应用的名字。本文件不依赖 Node 的文件 API：浏览器一侧也可以读包说明。
 */

import {Type} from "typebox";
import {Value} from "typebox/value";
import {isPluginId, MAX_HOST_FEATURE_LENGTH, MAX_HOST_FEATURES} from "@notnotype/nb-runtime/plugin-manifest";
import type {PluginManifest} from "@notnotype/nb-runtime/plugin-manifest";

import type {DistributionFormat} from "./distribution";
import {readCategories, readKeywords} from "./catalog-fields";
import {frameBytes, normalizeUploadPath, UPLOAD_LIMITS, UploadError, UploadPathSet} from "./plugin-upload";
import type {UploadLimits} from "./plugin-upload";
import {isCanonicalVersion, npmVersions} from "./versions";

/** 贡献点 id：数插件带了多少 Agent 工具、视图、Skill、Profile 与 bot 预设用。 */
const AGENT_TOOLS_POINT = "agent.tools";
const VIEWS_POINT = "workbench.views";
const SKILLS_POINT = "agent.skills";
const PROFILES_POINT = "agent.profiles";
/** 与应用里 bots 插件的贡献点 id 同值（docs/specs/bots/bots.md）；本包不依赖应用，所以自己写一份。 */
const BOT_PRESETS_POINT = "bots.presets";

/** 插件带了什么：确认框、更新时“新增了什么”的比较与市场列表共用这一份。 */
export interface ContributionSummary {
    /** 有 `server` 或 `project` 位置的入口：这些代码跑在用户的电脑上、能碰全部作品。 */
    readonly serverCode: boolean;
    /** 有 `browser` 位置的入口。 */
    readonly browserCode: boolean;
    readonly agentTools: number;
    readonly views: number;
    readonly skills: number;
    readonly profiles: number;
    /**
     * `bots.presets` 贡献的个数。没有预设时不写这个键：没有预设的插件的包说明与安装信息逐字节不变，旧的包说明与旧市场索引本来就没有它，
     * 读的一边把缺省当 0（docs/specs/runtime/plugin-sources.md“插件包”）。
     */
    readonly botPresets?: number;
}

/** 由清单算出贡献摘要；顶层的贡献与各入口下的贡献都算。 */
export function summarizeContributions(manifest: PluginManifest): ContributionSummary {
    const count = (capability: string): number =>
        [...manifest.contributes, ...manifest.entries.flatMap((entry) => entry.contributes)].filter((contribution) => contribution.capability === capability).length;
    const botPresets = count(BOT_PRESETS_POINT);
    return {
        serverCode: manifest.entries.some((entry) => entry.location === "server" || entry.location === "project"),
        browserCode: manifest.entries.some((entry) => entry.location === "browser"),
        agentTools: count(AGENT_TOOLS_POINT),
        views: count(VIEWS_POINT),
        skills: count(SKILLS_POINT),
        profiles: count(PROFILES_POINT),
        ...(botPresets > 0 ? {botPresets} : {}),
    };
}

/** 包说明。读取宽容：不认识的字段忽略；`extra` 留给以后放签名、发布者认证等，客户端原样保存、不解释。 */
export interface PackageInfo {
    readonly schema: string;
    readonly id: string;
    readonly version: string;
    /** `<引擎键>` 到版本范围；只要求平台的引擎键。 */
    readonly engines: Readonly<Record<string, string>>;
    readonly pluginVersions?: Readonly<Record<string, string>>;
    /** 需要的宿主特性，抄自清单；旧的包说明没有它，选版本时当作空，下载后安装再按清单检查。 */
    readonly hostFeatures?: ReadonlyArray<string>;
    readonly displayName?: string;
    readonly description?: string;
    readonly license?: string;
    /** 代码仓库的 https 地址。 */
    readonly repository?: string;
    /** 分类与标签（`./package` 的 `catalog-fields` 规范化过的），只给市场的列表与筛选用，选版本、安装与检查更新都不读。 */
    readonly categories?: ReadonlyArray<string>;
    readonly keywords?: ReadonlyArray<string>;
    readonly contributes: ContributionSummary;
    /** 包的文件名，不含目录。 */
    readonly file: string;
    /** 包的字节数。 */
    readonly size: number;
    /** 包的 SHA-256，十六进制小写。 */
    readonly sha256: string;
    readonly extra?: Readonly<Record<string, unknown>>;
}

/** 插件包的文件名：`<插件 id>-<版本><扩展名>`。 */
export function packageFileName(profile: DistributionFormat, id: string, version: string): string {
    return `${id}-${version}${profile.packageExtension}`;
}

const NonEmpty = Type.String({minLength: 1});
const Count = Type.Integer({minimum: 0});

/** 贡献摘要的 TypeBox 定义：包说明与安装预览（`InstallPreview.contributes`）共用。 */
export const ContributionSummarySchema = Type.Object({
    serverCode: Type.Boolean(),
    browserCode: Type.Boolean(),
    agentTools: Count,
    views: Count,
    skills: Count,
    profiles: Count,
    botPresets: Type.Optional(Count),
});

/** 包说明的 TypeBox 定义；模式标记取自分发取值。 */
export function packageInfoSchema(profile: DistributionFormat) {
    return Type.Object({
        schema: Type.Literal(profile.packageSchema),
        id: NonEmpty,
        version: NonEmpty,
        engines: Type.Record(Type.String(), NonEmpty),
        pluginVersions: Type.Optional(Type.Record(Type.String(), NonEmpty)),
        hostFeatures: Type.Optional(Type.Array(Type.String({minLength: 1, maxLength: MAX_HOST_FEATURE_LENGTH}), {maxItems: MAX_HOST_FEATURES})),
        displayName: Type.Optional(Type.String()),
        description: Type.Optional(Type.String()),
        license: Type.Optional(Type.String()),
        repository: Type.Optional(Type.String()),
        // 写成 Unknown 而不是字符串数组：一个写错的标签不该让整个版本被拒收；读出后再按 catalog-fields 规范化。
        categories: Type.Optional(Type.Unknown()),
        keywords: Type.Optional(Type.Unknown()),
        contributes: ContributionSummarySchema,
        file: NonEmpty,
        size: Type.Integer({minimum: 1}),
        sha256: Type.String({pattern: "^[0-9a-f]{64}$"}),
        extra: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    });
}

export type PackageInfoResult = {readonly ok: true; readonly info: PackageInfo} | {readonly ok: false; readonly problems: ReadonlyArray<string>};

/**
 * 读一份包说明（已解析的 JSON）：结构、id 与版本的写法、兼容范围的写法与包文件名都合格才收。包说明来自网络，这里只认形状，
 * 它说的 sha256 与大小要与包对上由下载方核对。`file` 要与 `<id>-<版本><扩展名>` 一致，免得说明指到别的文件。
 */
export function parsePackageInfo(profile: DistributionFormat, value: unknown): PackageInfoResult {
    const schema = packageInfoSchema(profile);
    if (!Value.Check(schema, value)) {
        return {ok: false, problems: [...Value.Errors(schema, value)].map((error) => `${error.instancePath === "" ? "/" : error.instancePath}：${error.message}`)};
    }
    const {categories: rawCategories, keywords: rawKeywords, ...rest} = value as Omit<PackageInfo, "categories" | "keywords"> & {readonly categories?: unknown; readonly keywords?: unknown};
    const categories = readCategories(rawCategories).values;
    const keywords = readKeywords(rawKeywords).values;
    const info: PackageInfo = {...rest, ...(categories.length > 0 ? {categories} : {}), ...(keywords.length > 0 ? {keywords} : {})};
    const problems: string[] = [];
    const engine = profile.format.platform.engine;
    if (!profile.format.platform.engine || info.engines[engine] === undefined) problems.push(`engines.${engine}：缺少`);
    for (const [key, range] of Object.entries(info.engines)) {
        if (!npmVersions.isRange(range)) problems.push(`engines.${key}：必须是版本范围：${range}`);
    }
    for (const [pluginId, range] of Object.entries(info.pluginVersions ?? {})) {
        if (!npmVersions.isRange(range)) problems.push(`pluginVersions.${pluginId}：必须是版本范围：${range}`);
    }
    if (!isCanonicalVersion(info.version)) problems.push(`version：必须是规范的 semver：${info.version}`);
    if (!isPluginId(info.id)) problems.push(`id：必须是 <发布者>.<名字>：${info.id}`);
    if (info.file !== packageFileName(profile, info.id, info.version)) problems.push(`file：必须是 ${packageFileName(profile, info.id, info.version)}：${info.file}`);
    return problems.length > 0 ? {ok: false, problems} : {ok: true, info};
}

/** 复制范围或包里的一个文件：相对插件文件夹的路径与字节数。 */
export interface PackageRangeEntry {
    readonly path: string;
    readonly size: number;
}

export type PackageRangeResult =
    | {readonly ok: true; /** 与输入同序的、写盘用的路径（NFC）。 */ readonly written: ReadonlyArray<string>}
    | {readonly ok: false; readonly code: "path-invalid" | "too-large"; readonly detail: string};

/**
 * 对一份文件名单跑上传文件夹的路径规则（`UploadPathSet`：Windows 也合法的名字、不撞名、文件与目录不同名）与上限（文件数、
 * 单个文件、总量；总量按分帧后的字节数算，与上传同一个口径）。打包对复制范围调用，解包对包里的条目调用：一份名单两边都过。
 */
export function checkPackageRange(entries: ReadonlyArray<PackageRangeEntry>, limits: UploadLimits = UPLOAD_LIMITS): PackageRangeResult {
    if (entries.length > limits.maxFiles) return {ok: false, code: "too-large", detail: `文件超过 ${String(limits.maxFiles)} 个`};
    const paths = new UploadPathSet();
    const written: string[] = [];
    let total = 0;
    for (const entry of entries) {
        if (!Number.isSafeInteger(entry.size) || entry.size < 0) return {ok: false, code: "path-invalid", detail: `${entry.path}：大小不对：${String(entry.size)}`};
        if (entry.size > limits.maxFileBytes) return {ok: false, code: "too-large", detail: `${entry.path} 超过单个文件的上限 ${String(limits.maxFileBytes)} 字节`};
        try {
            written.push(paths.add(entry.path));
            total += frameBytes(normalizeUploadPath(entry.path), entry.size);
        } catch (error) {
            if (error instanceof UploadError) return {ok: false, code: "path-invalid", detail: `${entry.path}：${error.message}`};
            throw error;
        }
        if (total > limits.maxTotalBytes) return {ok: false, code: "too-large", detail: `总大小超过 ${String(limits.maxTotalBytes)} 字节`};
    }
    return {ok: true, written};
}
