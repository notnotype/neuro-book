/**
 * 清单变更（docs/specs/telemetry/client.md 输出 14）的测试用版本表：合同包里只有第 1 版时，在合同包的版本表后面接几版，每版的字段照抄
 * 最新的一版、只换版本号与变更种类，经装配参数 `manifests` 交给遥测，造出“告知记录的版本落后于最新的”。字段不变，所以组出来的
 * 上报照样过写入口的校验；版本号比写入口认识的新，写入口按协议处理（匿名档按它认识的最新版收，使用档较新时丢掉使用档段）。
 *
 * 只由测试使用，不含断言。
 */

import type {AnonymousManifest, UsageManifest} from "@notnotype/nb-site-telemetry-contract";

import {latestOf, PRODUCT_MANIFEST_HISTORY} from "../backend/manifest-change";
import type {ManifestHistory} from "../backend/manifest-change";

/** 在合同包的版本表后面按顺序各接几版：`anonymous: ["fields"]` 是匿名档多一个第 2 版、相对第 1 版新增了字段。 */
export function manifestHistory(after: {readonly anonymous?: ReadonlyArray<AnonymousManifest["change"]>; readonly usage?: ReadonlyArray<UsageManifest["change"]>}): ManifestHistory {
    return {anonymous: extend(PRODUCT_MANIFEST_HISTORY.anonymous, after.anonymous ?? []), usage: extend(PRODUCT_MANIFEST_HISTORY.usage, after.usage ?? [])};
}

function extend<M extends AnonymousManifest | UsageManifest>(versions: readonly M[], changes: ReadonlyArray<M["change"]>): readonly M[] {
    const latest = latestOf(versions);
    return [...versions, ...changes.map((change, index) => ({...latest, version: latest.version + index + 1, change}))];
}
