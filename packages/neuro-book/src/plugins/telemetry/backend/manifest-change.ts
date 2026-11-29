/**
 * 清单变更（docs/specs/telemetry/client.md 输出 14）：告知记录里存着告知时两档清单的版本，这份构建认识的版本表里，从那一版之后到最新
 * 一版之间最重的变更种类决定这一档还发不发。纯函数：服务端入口在激活时与告知记录变化时现算（`notice.ts`）。
 *
 * 按区间里的每一个版本看，不只看最新的一版：从第 1 版升到第 3 版时，第 2 版加了字段、第 3 版只改了说明，照样要停发。
 */

import {ANONYMOUS_MANIFESTS, USAGE_MANIFESTS} from "@notnotype/nb-site-telemetry-contract";
import type {AnonymousManifest, ManifestChange, UsageManifest} from "@notnotype/nb-site-telemetry-contract";

import type {NoticeValue} from "../shared/contracts";

/**
 * 这份构建认识的两档清单的各个版本，版本从小到大，最后一个是最新的（组装上报用它）。产品取合同包的版本表；测试经装配参数给
 * 多一版的表，造出“告知记录的版本落后”（合同包里只有第 1 版时）。
 */
export interface ManifestHistory {
    readonly anonymous: readonly AnonymousManifest[];
    readonly usage: readonly UsageManifest[];
}

function ascending<M extends {readonly version: number}>(versions: Iterable<M>): readonly M[] {
    return [...versions].sort((a, b) => a.version - b.version);
}

export const PRODUCT_MANIFEST_HISTORY: ManifestHistory = {anonymous: ascending(ANONYMOUS_MANIFESTS.values()), usage: ascending(USAGE_MANIFESTS.values())};

/** 一档里最新的版本。版本表是空的说明装配给错了，直接抛。 */
export function latestOf<M extends {readonly version: number}>(versions: readonly M[]): M {
    const latest = versions.at(-1);
    if (latest === undefined) throw new Error("the manifest history of a tier is empty");
    return latest;
}

/** 两档的最新版本，交给组装上报与发送器。 */
export function latestManifests(history: ManifestHistory): {readonly anonymous: AnonymousManifest; readonly usage: UsageManifest} {
    return {anonymous: latestOf(history.anonymous), usage: latestOf(history.usage)};
}

/**
 * 一档相对告知记录的变化：`null` 是没变（版本相同）；`values`、`fields`、`category` 是区间里最重的变更种类；`downgrade` 是记录里的版本
 * 比这份构建认识的最新版还新（装回了旧版本）。
 */
export type TierChange = ManifestChange | "downgrade" | null;

const WEIGHT: Readonly<Record<ManifestChange, number>> = {values: 1, fields: 2, category: 3};

/** 一档从记录里的版本 `recorded` 到最新版之间最重的变更种类。 */
export function changeSince(versions: ReadonlyArray<{readonly version: number; readonly change: ManifestChange | null}>, recorded: number): TierChange {
    if (recorded > latestOf(versions).version) return "downgrade";
    let heaviest: ManifestChange | null = null;
    for (const manifest of versions) {
        if (manifest.version <= recorded) continue;
        // 第 1 版以后的版本都标了种类（合同包的 `ManifestChange`）；没标的是合同包写漏了，按会停发的“新增字段”算：宁可不发。
        const change = manifest.change ?? "fields";
        if (heaviest === null || WEIGHT[change] > WEIGHT[heaviest]) heaviest = change;
    }
    return heaviest;
}

export interface NoticeChange {
    readonly anonymous: TierChange;
    readonly usage: TierChange;
}

/** 告知记录里的两档版本相对这份构建的变化。 */
export function noticeChangeOf(history: ManifestHistory, recorded: NoticeValue["manifests"]): NoticeChange {
    return {anonymous: changeSince(history.anonymous, recorded.anonymous), usage: changeSince(history.usage, recorded.usage)};
}

/**
 * 这一档要不要停发、等再次告知：只加取值或改说明的照发；新增字段或改分档表、使用档新增类别、记录比这份构建新（不发这份构建
 * 认识的版本以外的东西，也不让用户以为发的还是告知时那份）都停发。
 */
export function pausesTier(change: TierChange): boolean {
    return change === "fields" || change === "category" || change === "downgrade";
}
