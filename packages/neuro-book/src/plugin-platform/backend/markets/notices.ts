/**
 * 待通知的封禁（docs/specs/runtime/plugin-marketplace.md 输出 12）：`<状态根>/plugin-sources/ban-notices.json`。
 *
 * 为什么存文件：刷新可能发生在没有窗口的时候（命令行、没人开着的服务端），封禁要等窗口打开时补发；窗口显示了通知才算通知过
 * （`ackNotice`），重启前没人看到的也不丢。服务端与命令行都写，经 `replaceLocked` 互斥。
 *
 * 一条通知的身份是 `(id, version, market)`，`market` 是市场的本地名字（给人看的）。同步时只留仍然命中的：封禁撤销、插件换了版本、
 * 插件被禁用或卸载、移除了封禁它的市场，这一条都删掉，之后再被封禁是一条新的、重新通知。
 */

import {mkdir, readFile} from "node:fs/promises";
import {join} from "node:path";

import {errno, replaceLocked} from "@notnotype/nb-file-lock";
import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import type {Origin} from "../../shared/origin";
import type {PlatformProfile} from "../../shared/profile";
import {readRecord} from "../record";
import {banFor, marketUrlOf, readMarketBans} from "./bans";
import type {MarketBans} from "./bans";

export const BAN_NOTICES_FILE = "ban-notices.json";

export const BanNoticeSchema = Type.Object({
    id: Type.String({minLength: 1}),
    version: Type.String({minLength: 1}),
    market: Type.String({minLength: 1}),
    reason: Type.String(),
    at: Type.String(),
    /** 窗口显示这条通知的时刻（毫秒）；还没显示过为 null。 */
    ackedAt: Type.Union([Type.Number(), Type.Null()]),
}, {additionalProperties: false});

export type BanNotice = Static<typeof BanNoticeSchema>;

const FileSchema = Type.Object({items: Type.Array(BanNoticeSchema)});

type Report = (event: string, error: unknown) => void;

/** 文件读不懂当作没有：通知丢了只是少提醒一次，封禁本身按缓存判断，不受影响。 */
function itemsOf(text: string | null, report: Report | undefined): ReadonlyArray<BanNotice> {
    if (text === null) return [];
    try {
        const parsed: unknown = JSON.parse(text);
        if (Value.Check(FileSchema, parsed)) return parsed.items;
    } catch {
        // 落到下面的诊断。
    }
    report?.("markets.notices-invalid", new Error("待通知的封禁文件读不懂，当作没有"));
    return [];
}

const sameNotice = (left: Pick<BanNotice, "id" | "version" | "market">, right: Pick<BanNotice, "id" | "version" | "market">): boolean => left.id === right.id && left.version === right.version && left.market === right.market;

/** 登记表里的一个插件：同步通知只要这几项（`RegistryTarget` 满足它）。 */
export interface NoticeTarget {
    readonly id: string;
    /** 目标版本（`pendingVersion ?? version`）：下次启动要加载的就是它。 */
    readonly version: string;
    readonly origin: Origin;
    readonly state: "enabled" | "disabled" | "uninstalling";
}

export type NoticeResult = {readonly ok: true} | {readonly ok: false; readonly detail: string};

/**
 * 改文件：`change` 是当前内容的纯函数（锁里可能重做），返回 null 表示不用写。
 * 失败（写不进去）只交回说明，由调用方记诊断：通知是补充，不让刷新或启动因它失败。
 */
async function mutate(root: string, report: Report | undefined, change: (items: ReadonlyArray<BanNotice>) => ReadonlyArray<BanNotice> | null): Promise<NoticeResult> {
    const file = join(root, BAN_NOTICES_FILE);
    try {
        await mkdir(root, {recursive: true});
    } catch (error) {
        return {ok: false, detail: `无法创建 ${root}：${error instanceof Error ? error.message : String(error)}`};
    }
    const replaced = await replaceLocked<null, string>(file, {
        lockPath: `${file}.lock`,
        decide: (current) => {
            const next = change(itemsOf(current === null ? null : Buffer.from(current.bytes).toString("utf8"), report));
            return next === null ? {done: null} : {write: `${JSON.stringify({items: next}, null, 4)}\n`};
        },
        report: (event, error) => report?.(`markets.${event}`, error),
    });
    return replaced.ok ? {ok: true} : {ok: false, detail: replaced.detail};
}

export interface SyncOptions {
    readonly targets: ReadonlyArray<NoticeTarget>;
    readonly bans: ReadonlyArray<MarketBans>;
    /** 为 false 时只删不再命中的，不记新的（窗口取通知时用：封禁是刷新时发现的，不是读通知时）。 */
    readonly add: boolean;
    readonly report?: Report;
}

/**
 * 按现在的封禁列表同步待通知的项：仍命中的留着（已确认的保持已确认），新命中的已启用插件记为待通知，不再命中的删掉。
 * 命中的判断与启动时同一个 `banFor`，目标版本取登记表的目标版本。
 */
export async function syncNotices(root: string, options: SyncOptions): Promise<NoticeResult> {
    const hits = options.targets.filter((target) => target.state === "enabled").flatMap((target) => banFor(target.id, target.version, marketUrlOf(target.origin), options.bans).map((hit) => ({id: target.id, version: target.version, market: hit.market, reason: hit.reason, at: hit.at})));
    return mutate(root, options.report, (items) => {
        const kept = items.flatMap((item) => {
            const hit = hits.find((candidate) => sameNotice(candidate, item));
            return hit === undefined ? [] : [{...item, reason: hit.reason, at: hit.at}];
        });
        const added = options.add ? hits.filter((hit) => !items.some((item) => sameNotice(item, hit))).map((hit): BanNotice => ({...hit, ackedAt: null})) : [];
        const next = [...kept, ...added];
        return JSON.stringify(next) === JSON.stringify(items) ? null : next;
    });
}

/**
 * 读登记表与现在的封禁列表再同步：服务端刷新之后与命令行刷新之后都调它，所以两边记下的通知一样。`pluginsRoot` 是
 * `<状态根>/plugins`，`sourcesRoot` 是 `<状态根>/plugin-sources`。登记表读不了时不同步（交回说明），封禁列表读不懂的市场当没有。
 */
export async function syncNoticesFromRegistry(roots: {readonly pluginsRoot: string; readonly sourcesRoot: string}, profile: PlatformProfile, options: {readonly add: boolean; readonly report?: Report}): Promise<NoticeResult> {
    const read = await readRecord(roots.pluginsRoot, profile);
    if (!read.ok) return {ok: false, detail: read.detail};
    const targets = Object.entries(read.record.plugins).map(([id, entry]): NoticeTarget => ({id, version: entry.pendingVersion ?? entry.version, origin: entry.origin, state: entry.state}));
    const bans = await readMarketBans(roots.sourcesRoot, profile, options.report);
    return syncNotices(roots.sourcesRoot, {targets, bans, add: options.add, ...(options.report === undefined ? {} : {report: options.report})});
}

/** 还没通知过的项（窗口取来发通知）。文件不存在或读不懂是没有。 */
export async function pendingNotices(root: string, report?: Report): Promise<ReadonlyArray<BanNotice>> {
    let text: string | null = null;
    try {
        text = await readFile(join(root, BAN_NOTICES_FILE), "utf8");
    } catch (error) {
        if (errno(error) === null) throw error;
        return [];
    }
    return itemsOf(text, report).filter((item) => item.ackedAt === null);
}

/** 窗口显示了这条通知：记下确认时刻。没有这一项（已被撤销或同步删掉）不算错。 */
export function ackNotice(root: string, key: Pick<BanNotice, "id" | "version" | "market">, now: number, report?: Report): Promise<NoticeResult> {
    return mutate(root, report, (items) => {
        if (!items.some((item) => sameNotice(item, key) && item.ackedAt === null)) return null;
        return items.map((item) => (sameNotice(item, key) && item.ackedAt === null ? {...item, ackedAt: now} : item));
    });
}
