/**
 * 合适的问卷（surveys.md 术语）：`audience` 每一项都满足、截止时刻还没到。题型与邀请条件认不认识在取清单时已判过（不认识的整份
 * 跳过，`fetcher.ts`）；这里只判取值。纯函数，本机条件由调用方取好交进来。
 */

import {compareCoreVersions, coreVersion} from "@notnotype/nb-site-feedback-contract/constants";
import type {Survey} from "@notnotype/nb-site-feedback-contract/constants";

/** 本机条件（surveys.md“输入与前置条件”的取法）。`os`、`locale` 已按协议的取值归过类，不在表里的写 `other`。 */
export interface LocalFacts {
    readonly appVersion: string;
    readonly channel: string;
    readonly os: string;
    readonly locale: string;
    /** 从安装日算到本机今天的天数。 */
    readonly installDays: number;
}

/**
 * 截止时刻还没到：按取清单时服务端时间与本机时钟的差（`skewMs` = 服务端时间 − 本机时钟）换算成服务端此刻再比
 * （protocol 输出 1）。截止时刻写法不对（不会出现：取清单时判过）按已截止。
 */
export function stillOpen(survey: Pick<Survey, "closesAt">, now: number, skewMs: number): boolean {
    const closesAt = Date.parse(survey.closesAt);
    return Number.isFinite(closesAt) && now + skewMs < closesAt;
}

/**
 * `audience` 的每一项都满足（protocol 的 `audience` 表）：省掉的项不筛；列表里不认识的取值当作不匹配（本机的取值都是认识的，所以
 * 只要本机的取值在列表里就算满足）；应用版本去掉预发布与构建后缀后按三段比较，两端都含。本机版本读不出三段时，带版本条件的问卷
 * 不匹配。
 */
export function audienceMatches(survey: Pick<Survey, "audience">, local: LocalFacts): boolean {
    const audience = survey.audience;
    if (audience.appVersion !== undefined) {
        const version = coreVersion(local.appVersion);
        if (version === null) return false;
        const {min, max} = audience.appVersion;
        const low = min === undefined ? null : coreVersion(min);
        const high = max === undefined ? null : coreVersion(max);
        // 写法不对的端点（取清单时判过，不会出现）当作不匹配，不当作不限。
        if ((min !== undefined && low === null) || (max !== undefined && high === null)) return false;
        if (low !== null && compareCoreVersions(version, low) < 0) return false;
        if (high !== null && compareCoreVersions(version, high) > 0) return false;
    }
    if (audience.os !== undefined && !audience.os.includes(local.os)) return false;
    if (audience.locale !== undefined && !audience.locale.includes(local.locale)) return false;
    if (audience.channel !== undefined && !audience.channel.includes(local.channel)) return false;
    if (audience.minInstallDays !== undefined && local.installDays < audience.minInstallDays) return false;
    return true;
}

/** 合适的问卷：邀请条件都满足，截止时刻还没到。 */
export function eligible(survey: Pick<Survey, "audience" | "closesAt">, local: LocalFacts, now: number, skewMs: number): boolean {
    return stillOpen(survey, now, skewMs) && audienceMatches(survey, local);
}
