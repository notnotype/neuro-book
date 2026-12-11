/**
 * 求最新兼容版本（docs/specs/runtime/plugin-sources.md 输出 9）：每种来源交出候选，共用这一个选择。选择只看候选自己写的版本
 * （包说明里的），不看 Release 或标签的先后。
 */

import {compareVersions} from "@notnotype/nb-plugin-format/package";
import semver from "semver";

import {hostAccepts, hostMismatch} from "../../shared/versions";
import type {HostWindow} from "../../shared/versions";

/** 一个候选版本；`fetch` 是各来源自己的下载计划，选择不看它。 */
export interface Candidate<Plan = unknown> {
    readonly version: string;
    /** 平台引擎键（例如产品的 `engines.<引擎键>`）下的版本范围。 */
    readonly engines: string;
    /** 需要的宿主特性（清单或包说明的 `hostFeatures`）；旧的包说明没有它。 */
    readonly hostFeatures?: ReadonlyArray<string>;
    readonly pluginVersions?: Readonly<Record<string, string>>;
    readonly fetch: Plan;
}

export interface PickOptions {
    /** 宿主接受的插件 API 窗口，兼容判断用。 */
    readonly host: HostWindow;
    /** 已装的目标版本（`pendingVersion ?? version`）；没装时为 null。 */
    readonly current: string | null;
    /** 判为排除的版本（市场的封禁）；排除的版本既不当最新，也不当最新不兼容。 */
    readonly exclude?: (candidate: Candidate) => boolean;
    /** 用户显式指定了版本：预发布不去掉。 */
    readonly explicit?: boolean;
}

export interface Selection<Plan> {
    /** 最新兼容版本；一个兼容的都没有时为 null。 */
    readonly latest: Candidate<Plan> | null;
    /** 比 `latest` 新、但当前宿主不兼容的最新一个；没有 `latest` 时是全部里最新的不兼容版本。 */
    readonly newestIncompatible: Candidate<Plan> | null;
    /** `latest` 比 `current` 新：更旧或相等都不算更新（不提示降级）；没装时为 false。 */
    readonly hasUpdate: boolean;
}

/** 最新的一个（相同时取靠前的）。 */
function newest<Plan>(candidates: ReadonlyArray<Candidate<Plan>>): Candidate<Plan> | null {
    let best: Candidate<Plan> | null = null;
    for (const candidate of candidates) {
        if (best === null || compareVersions(candidate.version, best.version) > 0) best = candidate;
    }
    return best;
}

export function pickVersion<Plan>(candidates: ReadonlyArray<Candidate<Plan>>, options: PickOptions): Selection<Plan> {
    const pool = candidates.filter((candidate) => (options.explicit === true || semver.prerelease(candidate.version) === null)
        && !(options.exclude?.(candidate) ?? false));
    const compatible = pool.filter((candidate) => hostAccepts(options.host, candidate));
    const latest = newest(compatible);
    const incompatible = pool.filter((candidate) => !compatible.includes(candidate));
    const newestIncompatible = newest(latest === null ? incompatible : incompatible.filter((candidate) => compareVersions(candidate.version, latest.version) > 0));
    const hasUpdate = latest !== null && options.current !== null && compareVersions(latest.version, options.current) > 0;
    return {latest, newestIncompatible, hasUpdate};
}

/**
 * 一个兼容版本都没有时安装失败 `no-compatible-version` 的说明：写最新版本与它要求的范围；有兼容版本时返回 null。
 * 候选为空（来源里什么也没有）不归这里管，调用方先按 `source-not-found` 处理。
 */
export function noCompatibleDetail<Plan>(selection: Selection<Plan>, host: HostWindow & {readonly productName: string}): string | null {
    if (selection.latest !== null) return null;
    const blocked = selection.newestIncompatible;
    if (blocked === null) return "没有可安装的稳定版本（预发布与被排除的版本不算）";
    return `最新版本 ${blocked.version} ${hostMismatch(host, blocked)}`;
}
