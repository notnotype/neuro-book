/**
 * 市场的本地缓存（docs/specs/runtime/plugin-marketplace.md 的“副作用与数据”）：
 * - `<根>/markets/<key>.json`：`{url, etag, fetchedAt, index, problems, error}`，读它不联网；`index` 存的是读取之后的形状（地址已是绝对的），
 *   读回时再过一遍宽容读取，所以手改坏、旧版本留下的缓存只会被当作没有；
 * - `<根>/markets/<key>.bans.json`：只存封禁列表，启动时只读它，不读整份索引；
 * - `<根>/markets/<key>.generation.json`：接受过的最大钥代号，按索引地址记，只增不减。它不是缓存：缓存坏了、删了它还在
 *   （docs/specs/runtime/plugin-marketplace.md 输出 19）。
 *
 * 写这三个文件只经 `updateCache`：服务端与命令行同时刷新同一个市场，读、决定、写要在同一把锁里。写的先后固定为代号、封禁、
 * 缓存。缓存里的哈希决定下次要不要重新下载索引，所以它最后写：中途崩溃时缓存还是旧的，下次刷新会把前两个一起补上。
 *
 * 都是临时文件改名的原子替换。`error` 是最近一次刷新失败的原因：有缓存又有 `error` 就是“旧副本”（状态表），写在缓存里是为了
 * 命令行与服务端看到同一个状态；没有缓存时的失败只记在各进程的内存里（`markets.ts`）。
 */

import {randomUUID} from "node:crypto";
import {mkdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {errno, holdLock} from "@notnotype/nb-file-lock";
import {readMarketplace} from "@notnotype/nb-plugin-format/marketplace";
import type {MarketBan, MarketIndex} from "@notnotype/nb-plugin-format/marketplace";
import {readSignatureFile} from "@notnotype/nb-plugin-format/signature";
import type {SignatureFile} from "@notnotype/nb-plugin-format/signature";
import {Type} from "typebox";
import {Value} from "typebox/value";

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
    /** 带签名的市场：这份索引对应的签名文件。不带签名的市场与升级前写的缓存为 null。 */
    readonly signed: SignatureFile | null;
}

const CacheWire = Type.Object({
    url: Type.String({minLength: 1}),
    etag: Type.Union([Type.String(), Type.Null()]),
    fetchedAt: Type.Number(),
    index: Type.Unknown(),
    problems: Type.Array(Type.String()),
    error: Type.Union([Type.Object({code: Type.String(), detail: Type.String(), at: Type.Number()}), Type.Null()]),
    signed: Type.Optional(Type.Unknown()),
});

const GenerationsWire = Type.Record(Type.String(), Type.Integer({minimum: 0}));

const BansWire = Type.Object({url: Type.String(), blocked: Type.Array(Type.Object({id: Type.String(), versions: Type.String(), reason: Type.String(), at: Type.String()}))});

/** 缓存文件的路径：key 是文件名的一段，不合格就是程序错误（调用方的 key 来自市场源文件，读取时已按同一规则核对）。 */
function pathOf(root: string, key: string, suffix: ".json" | ".bans.json" | ".generation.json" | ".lock"): string {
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
    const signed = parsed.signed === undefined || parsed.signed === null ? null : readSignatureFile(options.profile.marketSignature, parsed.signed);
    // 签名记录读不懂当作没有：带签名的市场因此不用这份缓存，下一次刷新重新取。
    if (signed !== null && !signed.ok) options.report?.("markets.cache-invalid", new Error(`市场 ${key} 缓存里的签名记录读不懂（${signed.detail}）`));
    return {url: parsed.url, etag: parsed.etag, fetchedAt: parsed.fetchedAt, index: read.index, problems: parsed.problems, error: parsed.error, signed: signed?.ok === true ? signed.file : null};
}

async function readGenerations(root: string, key: string, report: ReadCacheOptions["report"]): Promise<Record<string, number>> {
    const parsed = await readJson(pathOf(root, key, ".generation.json"), key, report);
    if (parsed === null) return {};
    if (Value.Check(GenerationsWire, parsed)) return parsed;
    report?.("markets.cache-invalid", new Error(`市场 ${key} 的代号记录读不懂，从 0 记起`));
    return {};
}

/** 这个地址接受过的最大钥代号；没记过为 0。 */
export async function readGeneration(root: string, key: string, url: string, report?: ReadCacheOptions["report"]): Promise<number> {
    return (await readGenerations(root, key, report))[url] ?? 0;
}

export interface CacheWrite {
    readonly cache: MarketCache;
    /** 同时按 `cache.index` 重写封禁文件。 */
    readonly bans: boolean;
    /** 这次接受的钥代号：记到 `cache.url` 名下；不带签名的市场与只记失败时为 null。 */
    readonly generation: number | null;
}

export interface CurrentCache {
    readonly cache: MarketCache | null;
    /** `url` 接受过的最大钥代号。 */
    generation(url: string): number;
}

export type CacheUpdate =
    | {readonly ok: true; readonly written: boolean}
    /** 取不到锁、锁中途丢了或写盘失败：什么都不保证写了。 */
    | {readonly ok: false; readonly detail: string};

/** 持这个市场的锁做一件事。锁的父目录要先在。 */
async function locked<T>(root: string, key: string, report: ReadCacheOptions["report"], task: (stillHeld: () => Promise<string | null>) => Promise<T>): Promise<{readonly ok: true; readonly value: T} | {readonly ok: false; readonly detail: string}> {
    const lockPath = pathOf(root, key, ".lock");
    try {
        await mkdir(dirname(lockPath), {recursive: true});
    } catch (error) {
        return {ok: false, detail: `无法创建市场缓存目录：${errno(error) ?? "未知错误"}`};
    }
    const held = await holdLock(lockPath, (event, error) => report?.(`markets.${event}`, error));
    if (!held.ok) return {ok: false, detail: held.reason === "locked" ? "市场缓存的写入锁一直被别的进程占着" : held.detail};
    try {
        return {ok: true, value: await task(() => held.lock.stillHeld())};
    } finally {
        await held.lock.release();
    }
}

/**
 * 在锁里读当前缓存、让 `decide` 决定写什么。`decide` 交回 null 表示不写（别人已经写了更新的，或要写的东西不再适用）。
 * 取索引在锁外做，所以 `decide` 要按它拿到的当前内容判断，不能按取索引之前读到的。
 */
export async function updateCache(root: string, key: string, options: ReadCacheOptions, decide: (current: CurrentCache) => CacheWrite | null | Promise<CacheWrite | null>): Promise<CacheUpdate> {
    const outcome = await locked(root, key, options.report, async (stillHeld): Promise<CacheUpdate> => {
        const generations = await readGenerations(root, key, options.report);
        const write = await decide({cache: await readCache(root, key, options), generation: (url) => generations[url] ?? 0});
        if (write === null) return {ok: true, written: false};
        const lost = await stillHeld();
        if (lost !== null) return {ok: false, detail: lost};
        const {cache, bans, generation} = write;
        try {
            if (generation !== null && generation > (generations[cache.url] ?? 0)) await replaceFile(pathOf(root, key, ".generation.json"), {...generations, [cache.url]: generation});
            if (bans) await replaceFile(pathOf(root, key, ".bans.json"), {url: cache.url, blocked: cache.index.blocked});
            await replaceFile(pathOf(root, key, ".json"), cache);
        } catch (error) {
            if (errno(error) === null) throw error;
            return {ok: false, detail: `写市场缓存失败：${errno(error) ?? ""}`};
        }
        return {ok: true, written: true};
    });
    return outcome.ok ? outcome.value : outcome;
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

/** 删掉一个市场的缓存与封禁文件；不存在不算错。代号记录留着。持写入锁删，进行中的刷新不会在删完之后又写回来。 */
export async function removeCache(root: string, key: string, report?: ReadCacheOptions["report"]): Promise<void> {
    const remove = async (): Promise<void> => {
        await rm(pathOf(root, key, ".json"), {force: true});
        await rm(pathOf(root, key, ".bans.json"), {force: true});
    };
    const outcome = await locked(root, key, report, remove);
    // 取不到锁也要删：市场源里已经没有它了，留下的缓存没有人认。
    if (!outcome.ok) await remove();
}
