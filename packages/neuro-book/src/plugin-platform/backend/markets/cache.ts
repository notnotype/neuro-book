/**
 * 市场的本地缓存（docs/specs/runtime/plugin-marketplace.md 的“副作用与数据”）：
 * - `<根>/markets/<key>.json`：`{url, etag, fetchedAt, index, problems, error}`，读它不联网；`index` 存的是读取之后的形状（地址已是绝对的），
 *   读回时再过一遍宽容读取，所以手改坏、旧版本留下的缓存只会被当作没有；
 * - `<根>/markets/<key>.bans.json`：只存封禁列表，启动时只读它，不读整份索引。
 *
 * 都是临时文件改名的原子替换。`error` 是最近一次刷新失败的原因：有缓存又有 `error` 就是“旧副本”（状态表），写在缓存里是为了
 * 命令行与服务端看到同一个状态；没有缓存时的失败只记在各进程的内存里（`markets.ts`）。
 */

import {randomUUID} from "node:crypto";
import {mkdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {errno} from "@notnotype/nb-file-lock";
import {Type} from "typebox";
import {Value} from "typebox/value";

import {readMarketplace} from "../../shared/marketplace-format";
import type {MarketBan, MarketIndex} from "../../shared/marketplace-format";
import type {PlatformProfile} from "../../shared/profile";
import {MARKET_KEY_PATTERN} from "./store";

export interface CacheError {
    readonly code: string;
    readonly detail: string;
    /** 失败的时刻（毫秒）。 */
    readonly at: number;
}

export interface MarketCache {
    /** 取得这份缓存的索引地址：地址变了（官方市场换了地址）缓存就不再是它的。 */
    readonly url: string;
    readonly etag: string | null;
    readonly fetchedAt: number;
    readonly index: MarketIndex;
    readonly problems: ReadonlyArray<string>;
    readonly error: CacheError | null;
}

const CacheWire = Type.Object({
    url: Type.String({minLength: 1}),
    etag: Type.Union([Type.String(), Type.Null()]),
    fetchedAt: Type.Number(),
    index: Type.Unknown(),
    problems: Type.Array(Type.String()),
    error: Type.Union([Type.Object({code: Type.String(), detail: Type.String(), at: Type.Number()}), Type.Null()]),
});

const BansWire = Type.Object({url: Type.String(), blocked: Type.Array(Type.Object({id: Type.String(), versions: Type.String(), reason: Type.String(), at: Type.String()}))});

/** 缓存文件的路径：key 是文件名的一段，不合格就是程序错误（调用方的 key 来自市场源文件，读取时已按同一规则核对）。 */
function pathOf(root: string, key: string, suffix: ".json" | ".bans.json"): string {
    if (!MARKET_KEY_PATTERN.test(key)) throw new Error(`市场 key 不合格：${key}`);
    return join(root, "markets", `${key}${suffix}`);
}

/** 读缓存文件并解析；不存在是常态（还没刷新过），得到 null 且不记；读不了、不是合法 JSON 也得到 null，但经 `report` 记一条诊断。 */
async function readJson(file: string, key: string, report: ReadCacheOptions["report"]): Promise<unknown> {
    let text: string;
    try {
        text = await readFile(file, "utf8");
    } catch (error) {
        // 不存在、是目录、没权限都按没有处理；不是文件系统错误的才是程序错误。
        if (errno(error) === null) throw error;
        if (errno(error) !== "ENOENT") report?.("markets.cache-invalid", new Error(`市场 ${key} 的缓存读不了（${errno(error) ?? ""}），当作没有`));
        return null;
    }
    try {
        return JSON.parse(text);
    } catch {
        report?.("markets.cache-invalid", new Error(`市场 ${key} 的缓存不是合法的 JSON，当作没有`));
        return null;
    }
}

async function replaceFile(file: string, value: unknown): Promise<void> {
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
        await mkdir(dirname(file), {recursive: true});
        await writeFile(temporary, `${JSON.stringify(value)}\n`, "utf8");
        await rename(temporary, file);
    } catch (error) {
        await rm(temporary, {force: true}).catch(() => undefined);
        throw error;
    }
}

export interface ReadCacheOptions {
    readonly profile: PlatformProfile;
    /** 测试用：同 `readMarketplace`。 */
    readonly relaxRemote?: boolean;
    /** 缓存读不懂时记一条诊断；缓存本身当作没有。 */
    readonly report?: (event: string, error: unknown) => void;
}

/** 读缓存；不存在、坏了、读不懂都得到 null。 */
export async function readCache(root: string, key: string, options: ReadCacheOptions): Promise<MarketCache | null> {
    const parsed = await readJson(pathOf(root, key, ".json"), key, options.report);
    if (parsed === null) return null;
    if (!Value.Check(CacheWire, parsed)) {
        options.report?.("markets.cache-invalid", new Error(`市场 ${key} 的缓存不符合格式，当作没有`));
        return null;
    }
    const read = readMarketplace(options.profile, parsed.index, {baseUrl: parsed.url, ...(options.relaxRemote === undefined ? {} : {relaxRemote: options.relaxRemote})});
    if (!read.ok) {
        options.report?.("markets.cache-invalid", new Error(`市场 ${key} 的缓存里的索引读不懂（${read.detail}），当作没有`));
        return null;
    }
    return {url: parsed.url, etag: parsed.etag, fetchedAt: parsed.fetchedAt, index: read.index, problems: parsed.problems, error: parsed.error};
}

/** 写缓存；`bans` 为 true 时同时重写封禁文件（索引有新内容时）。 */
export async function writeCache(root: string, key: string, cache: MarketCache, options: {readonly bans: boolean}): Promise<void> {
    await replaceFile(pathOf(root, key, ".json"), cache);
    if (options.bans) await replaceFile(pathOf(root, key, ".bans.json"), {url: cache.url, blocked: cache.index.blocked});
}

/**
 * 读封禁文件（启动时判断封禁用）：没有（还没刷新过）得到 null，不是问题；有但读不懂也得到 null，调用方当作没有封禁，这里经 `report`
 * 记一条诊断（缓存坏了不能让插件停用，也不能悄悄放过）。
 */
export async function readBans(root: string, key: string, report?: (event: string, error: unknown) => void): Promise<{readonly url: string; readonly blocked: ReadonlyArray<MarketBan>} | null> {
    const file = pathOf(root, key, ".bans.json");
    let text: string;
    try {
        text = await readFile(file, "utf8");
    } catch (error) {
        if (errno(error) === null) throw error;
        // 不存在是常态；是目录、没权限则文件在却读不了。
        if (errno(error) !== "ENOENT") report?.("markets.bans-invalid", new Error(`市场 ${key} 的封禁文件读不了（${errno(error) ?? ""}），当作没有封禁`));
        return null;
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        parsed = null;
    }
    if (!Value.Check(BansWire, parsed)) {
        report?.("markets.bans-invalid", new Error(`市场 ${key} 的封禁文件不符合格式，当作没有封禁`));
        return null;
    }
    return parsed;
}

/** 删掉一个市场的两份缓存；不存在不算错。 */
export async function removeCache(root: string, key: string): Promise<void> {
    await rm(pathOf(root, key, ".json"), {force: true});
    await rm(pathOf(root, key, ".bans.json"), {force: true});
}
