/**
 * 市场索引的格式与宽容读取（docs/specs/runtime/plugin-marketplace.md 的“输入与前置条件”与输出 1）。
 *
 * 索引是第三方写的 JSON，读的原则是“坏一项只丢一项”：
 * - 顶层不合格（模式标记不对、`plugins` 不是数组）时整份读取失败，调用方沿用旧缓存；
 * - 单个插件条目、版本项、封禁项不合格时跳过它，原因记进问题清单，其余照收；
 * - 预留字段（`verified`、`rating`、`signature`）与不认识的字段一律忽略，不保存、不解释。版本项的 `extra` 是例外：它属于包说明，
 *   原样随版本项保留（`package-format.ts`）。
 *
 * 版本项就是包说明去掉 `file`（由 id 与版本推出）、加上 `url`：包说明里的规则（id 与版本的写法、兼容范围、sha256）这里不重写，
 * 补回 `file` 后交给 `parsePackageInfo`。地址按 `trust: "remote"` 收（下载来自别人的索引，不许借它访问内网），相对地址按索引
 * 地址解析。模式标记、内置命名空间都由调用方的分发取值（`distribution.ts`）给出，这里不写应用名。
 */

import {Type} from "typebox";
import type {TSchema} from "typebox";
import {Value} from "typebox/value";
import {isPluginId} from "@notnotype/nb-runtime/plugin-manifest";

import {addressProblem} from "./address";
import {packageFileName, parsePackageInfo} from "./package-format";
import type {PackageInfo} from "./package-format";
import type {DistributionFormat} from "./distribution";
import {npmVersions} from "./versions";

/** 索引正文的上限（docs/specs/runtime/plugin-marketplace.md 的已知限制）：整份读入内存。 */
export const MARKET_INDEX_MAX_BYTES = 8 * 1024 * 1024;

/** 封禁原因的上限：界面与通知都要显示它，超出的截断。 */
export const MARKET_REASON_MAX = 500;

/** 索引里的一个版本：包说明去掉 `schema` 与 `file`（都由分发取值与 id、版本推出），加上下载地址。 */
export interface MarketVersion extends Omit<PackageInfo, "schema" | "file"> {
    /** 绝对的 https 地址（相对地址已按索引地址解析）。 */
    readonly url: string;
    readonly publishedAt?: string;
}

export interface MarketLink {
    readonly name: string;
    readonly url?: string;
}

export interface MarketPlugin {
    readonly id: string;
    readonly displayName?: string;
    readonly description?: string;
    readonly keywords: ReadonlyArray<string>;
    readonly categories: ReadonlyArray<string>;
    readonly publisher?: MarketLink;
    /** 只收 https，否则当没写。 */
    readonly repository?: string;
    readonly homepage?: string;
    readonly license?: string;
    /** 官方市场写的首次收录时刻（RFC 3339 UTC）；客户端只读不用，第三方市场没有。 */
    readonly firstIncludedAt?: string;
    /** 至少有一个版本；一个合格的版本都没有的条目整条丢弃。 */
    readonly versions: ReadonlyArray<MarketVersion>;
}

export interface MarketBan {
    readonly id: string;
    /** semver 范围，`"*"` 是全部；写法已核对。 */
    readonly versions: string;
    readonly reason: string;
    readonly at: string;
}

export interface MarketIndex {
    readonly schema: string;
    /** 市场自报的名字；写得不合规矩时原样保留，本地名字（key）另取（应用的 `markets/store.ts`）。 */
    readonly name: string;
    readonly displayName?: string;
    readonly description?: string;
    readonly owner?: MarketLink;
    readonly plugins: ReadonlyArray<MarketPlugin>;
    readonly blocked: ReadonlyArray<MarketBan>;
}

export type ReadMarketplace =
    | {readonly ok: true; readonly index: MarketIndex; /** 跳过的项与原因，给人看。 */ readonly problems: ReadonlyArray<string>}
    /** `unknown-schema`：同一个索引格式的别的版本，调用方提示“需要更新应用”；`invalid`：其余顶层问题。 */
    | {readonly ok: false; readonly kind: "unknown-schema" | "invalid"; readonly detail: string};

/** 市场自报的名字应有的写法；key 取名时也按这个清洗。 */
export const MARKET_NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u;

const Shell = (profile: DistributionFormat) => Type.Object({schema: Type.Literal(profile.marketSchema), plugins: Type.Array(Type.Unknown())});
const EntryShape = Type.Object({id: Type.String({minLength: 1}), versions: Type.Array(Type.Unknown())});
const BanShape = Type.Object({id: Type.String({minLength: 1}), versions: Type.String(), reason: Type.String()});

export interface ReadMarketplaceOptions {
    /** 索引的地址：相对的下载地址按它解析。 */
    readonly baseUrl: string;
    /** 测试用：来自索引的地址也按用户的规则（假市场在回环地址上、走 http）。 */
    readonly relaxRemote?: boolean;
}

/** 只回答“合不合格”，不收窄类型：对象上还有 schema 没写的字段，后面要按 `unknown` 逐个读。 */
function conforms(schema: TSchema, value: unknown): boolean {
    return Value.Check(schema, value);
}

function record(value: unknown): Record<string, unknown> | null {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function text(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
}

/** 只收 https 的链接（代码仓库、主页、发布者与所有者的网址）：别的写法当没写。 */
function httpsLink(value: unknown): string | undefined {
    if (typeof value !== "string") return undefined;
    try {
        return new URL(value).protocol === "https:" ? value : undefined;
    } catch {
        return undefined;
    }
}

function strings(value: unknown): ReadonlyArray<string> {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function link(value: unknown): MarketLink | undefined {
    const object = record(value);
    const name = object === null ? undefined : text(object.name);
    if (object === null || name === undefined || name === "") return undefined;
    const url = httpsLink(object.url);
    return {name, ...(url === undefined ? {} : {url})};
}

/** 只在有值时带上字段：不写 `undefined` 值，缓存的 JSON 与测试的相等比较都更干净。 */
function defined<T extends object>(value: T): T {
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}

function readVersion(profile: DistributionFormat, entryId: string, raw: unknown, options: ReadMarketplaceOptions): {readonly version: MarketVersion} | {readonly problem: string} {
    const item = record(raw);
    if (item === null) return {problem: "不是对象"};
    if (typeof item.id !== "string" || typeof item.version !== "string") return {problem: "缺少 id 或 version"};
    const label = `${item.id}@${item.version}`;
    // 版本项可以不写 schema（它由索引的模式标记决定）；写了就得是本平台的包说明格式，否则是将来的格式，读不懂。
    if (item.schema !== undefined && item.schema !== profile.packageSchema) return {problem: `${label}：包说明的模式标记不是 ${profile.packageSchema}`};
    // `file` 由 id 与版本推出，索引里写了也不采用。
    const parsed = parsePackageInfo(profile, {...item, schema: profile.packageSchema, file: packageFileName(profile, item.id, item.version)});
    if (!parsed.ok) return {problem: `${label}：${parsed.problems.join("；")}`};
    const info = parsed.info;
    if (info.id !== entryId) return {problem: `${label}：与条目的 id ${entryId} 不同`};
    if (typeof item.url !== "string") return {problem: `${label}：缺少下载地址 url`};
    let url: URL;
    try {
        url = new URL(item.url, options.baseUrl);
    } catch {
        return {problem: `${label}：下载地址不合法：${item.url}`};
    }
    const problem = addressProblem(url, "remote", options.relaxRemote === true);
    if (problem !== null) return {problem: `${label}：下载地址被拒：${problem}`};
    const publishedAt = text(item.publishedAt);
    const repository = httpsLink(info.repository);
    return {
        version: defined({
            id: info.id,
            version: info.version,
            engines: info.engines,
            pluginVersions: info.pluginVersions,
            hostFeatures: info.hostFeatures,
            displayName: info.displayName,
            description: info.description,
            license: info.license,
            repository,
            contributes: info.contributes,
            size: info.size,
            sha256: info.sha256,
            extra: info.extra,
            url: url.href,
            publishedAt,
        }),
    };
}

function readPlugin(profile: DistributionFormat, raw: unknown, options: ReadMarketplaceOptions, problems: string[]): MarketPlugin | null {
    const object = record(raw);
    if (object === null || !conforms(EntryShape, object)) {
        problems.push("插件条目缺少 id 或 versions，已跳过");
        return null;
    }
    const id = object.id as string;
    if (!isPluginId(id)) {
        problems.push(`插件条目的 id 不合格，已跳过：${id}`);
        return null;
    }
    // 内置命名空间属于应用自己：市场里出现这样的条目（想顶替内置插件）一律丢弃。
    if (profile.format.isBuiltinId(id)) {
        problems.push(`${id}：内置插件的 id，已丢弃`);
        return null;
    }
    const versions: MarketVersion[] = [];
    for (const [position, rawVersion] of (object.versions as unknown[]).entries()) {
        const read = readVersion(profile, id, rawVersion, options);
        if ("problem" in read) {
            problems.push(`${id} 的第 ${String(position + 1)} 个版本已跳过：${read.problem}`);
        } else if (versions.some((existing) => existing.version === read.version.version)) {
            problems.push(`${id} 的版本 ${read.version.version} 重复，已跳过`);
        } else {
            versions.push(read.version);
        }
    }
    if (versions.length === 0) {
        problems.push(`${id}：没有合格的版本，已跳过`);
        return null;
    }
    const publisher = link(object.publisher);
    return defined({
        id,
        displayName: text(object.displayName),
        description: text(object.description),
        keywords: strings(object.keywords),
        categories: strings(object.categories),
        publisher,
        repository: httpsLink(object.repository),
        homepage: httpsLink(object.homepage),
        license: text(object.license),
        firstIncludedAt: text(object.firstIncludedAt),
        versions,
    });
}

function readBan(raw: unknown, problems: string[]): MarketBan | null {
    const object = record(raw);
    if (object === null || !conforms(BanShape, object)) {
        problems.push("封禁项缺少 id、versions 或 reason，已跳过");
        return null;
    }
    const ban = object as {readonly id: string; readonly versions: string; readonly reason: string; readonly at?: unknown};
    if (!npmVersions.isRange(ban.versions)) {
        problems.push(`${ban.id} 的封禁项已跳过：versions 不是合法的版本范围：${ban.versions}`);
        return null;
    }
    // 封禁是安全上的权威：缺 `at`（只是记账用的时刻）不该让一条有效的封禁失效，按空字符串收。
    return {id: ban.id, versions: ban.versions, reason: [...ban.reason].slice(0, MARKET_REASON_MAX).join(""), at: text(ban.at) ?? ""};
}

/** 同一个索引格式的别的版本：模式标记 `<应用>.marketplace/v1` 对 `<应用>.marketplace/v2`。 */
function isOtherVersion(profile: DistributionFormat, schema: unknown): boolean {
    if (typeof schema !== "string" || schema === profile.marketSchema) return false;
    const family = profile.marketSchema.slice(0, profile.marketSchema.lastIndexOf("/") + 1);
    return family.length > 1 && schema.startsWith(family);
}

/** 读一份已解析的索引（JSON 值）。见文件头注释的规则；`problems` 在成功时是被跳过的项。 */
export function readMarketplace(profile: DistributionFormat & {/** 写进“需要更新 <产品名>”。 */ readonly productName: string}, value: unknown, options: ReadMarketplaceOptions): ReadMarketplace {
    const object = record(value);
    if (object === null) return {ok: false, kind: "invalid", detail: "索引不是 JSON 对象"};
    if (isOtherVersion(profile, object.schema)) return {ok: false, kind: "unknown-schema", detail: `索引格式是 ${String(object.schema)}，需要更新 ${profile.productName}`};
    if (!conforms(Shell(profile), object)) {
        const first = [...Value.Errors(Shell(profile), object)][0];
        return {ok: false, kind: "invalid", detail: `索引顶层不合格：${first === undefined ? "" : `${first.instancePath === "" ? "/" : first.instancePath} ${first.message}`}`};
    }
    const problems: string[] = [];
    const name = text(object.name);
    if (name === undefined || !MARKET_NAME_PATTERN.test(name)) problems.push(`name 应是小写字母、数字与连字符：${name ?? "（没写）"}`);
    const plugins: MarketPlugin[] = [];
    const seen = new Set<string>();
    for (const raw of object.plugins as unknown[]) {
        const plugin = readPlugin(profile, raw, options, problems);
        if (plugin === null) continue;
        if (seen.has(plugin.id)) {
            problems.push(`${plugin.id}：条目重复，已跳过后面的`);
            continue;
        }
        seen.add(plugin.id);
        plugins.push(plugin);
    }
    const blocked = (Array.isArray(object.blocked) ? (object.blocked as unknown[]) : []).flatMap((raw) => {
        const ban = readBan(raw, problems);
        return ban === null ? [] : [ban];
    });
    const owner = link(object.owner);
    return {
        ok: true,
        index: defined({
            schema: profile.marketSchema,
            name: name ?? "",
            displayName: text(object.displayName),
            description: text(object.description),
            owner,
            plugins,
            blocked,
        }),
        problems,
    };
}

/** 把索引里的版本项还原成包说明（补回 `schema` 与 `file`），下载与解包沿用 t03 的流程。 */
export function marketVersionInfo(profile: DistributionFormat, version: MarketVersion): PackageInfo {
    const {url: _url, publishedAt: _publishedAt, ...info} = version;
    return {...info, schema: profile.packageSchema, file: packageFileName(profile, version.id, version.version)};
}
