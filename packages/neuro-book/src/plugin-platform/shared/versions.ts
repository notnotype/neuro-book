/**
 * 宿主兼容判断按 npm semver（docs/specs/runtime/plugin-manifest.md 的 `pluginVersions`、plugin-install.md 的兼容检查）。
 * 放在 shared：服务端、项目实例与窗口的插件宿主都要同一个范围判断。版本的写法、先后与封禁范围在
 * `@notnotype/nb-plugin-format/package`，用 `semver` 包的理由也写在那里。
 */

import semver from "semver";

/** 宿主接受的插件 API 版本：兼容起点到当前产品版本（两端都含）。 */
export interface EngineWindow {
    readonly productVersion: string;
    readonly pluginApiSince: string;
}

/**
 * 插件声明的 `engines.<引擎键>` 与宿主接受的那一段（`pluginApiSince` 到 `productVersion`）有没有交集；范围已由清单校验过写法。
 * 按交集而不是“当前版本在不在范围里”：插件写的是它按哪几版的 API 写的（构建缺省是 `^<SDK 版本>`，0.x 时只含同一个 minor），
 * 产品提版而插件 API 没破时，它照样能用（docs/specs/runtime/plugin-api.md 的“兼容”）。要更新版本的范围（下限高于当前版本）
 * 与这一段没有交集，仍不兼容。
 */
export function engineAccepts(host: EngineWindow, range: string): boolean {
    return semver.intersects(range, `>=${host.pluginApiSince} <=${host.productVersion}`);
}

/** 不兼容时给人看的说明，例如“要求 <产品名> ^0.11.0，当前是 0.13.0（兼容 0.12.1 起的插件）”。 */
export function engineMismatch(host: EngineWindow & {readonly productName: string}, range: string): string {
    const since = host.pluginApiSince === host.productVersion ? "" : `（兼容 ${host.pluginApiSince} 起的插件）`;
    return `要求 ${host.productName} ${range}，当前是 ${host.productVersion}${since}`;
}

/** 宿主的兼容判断要的全部事实：版本窗口，加上这一份宿主有的宿主特性（平台档案的 `hostFeatures`）。 */
export interface HostWindow extends EngineWindow {
    readonly hostFeatures: ReadonlySet<string>;
}

/** 一个版本对宿主的要求：清单的 `engines.<引擎键>` 与 `hostFeatures`；后者在旧的包说明与清单里没有，当作空。 */
export interface HostNeeds {
    readonly engines: string;
    readonly hostFeatures?: ReadonlyArray<string>;
}

/** 要求里宿主没有的宿主特性，按要求的顺序。 */
export function missingHostFeatures(host: HostWindow, needs: HostNeeds): string[] {
    return (needs.hostFeatures ?? []).filter((feature) => !host.hostFeatures.has(feature));
}

/**
 * 兼容（docs/specs/runtime/plugin-install.md 的“边界与兼容”）：版本范围与宿主的窗口有交集，且要的宿主特性宿主都有。
 * 安装、启动加载、选版本与检查更新都经这一个判断，结论才处处一致。
 */
export function hostAccepts(host: HostWindow, needs: HostNeeds): boolean {
    return engineAccepts(host, needs.engines) && missingHostFeatures(host, needs).length === 0;
}

/** 不兼容时给人看的说明：版本对不上的写 `engineMismatch` 那句，缺宿主特性的写“需要 a、b，当前 <产品名> 没有”，两样都有时两句都写。 */
export function hostMismatch(host: HostWindow & {readonly productName: string}, needs: HostNeeds): string {
    const missing = missingHostFeatures(host, needs);
    const parts = [
        ...(engineAccepts(host, needs.engines) ? [] : [engineMismatch(host, needs.engines)]),
        ...(missing.length === 0 ? [] : [`需要 ${missing.join("、")}，当前 ${host.productName} 没有`]),
    ];
    return parts.join("；");
}

/**
 * 插件版本是否满足另一个插件 `pluginVersions` 里的范围。三处宿主注入内核（`satisfies`）与插件页的升级预览都用它，
 * 预览的结论才与重启后实际受阻的一致（plugin-install.md 输出 8.1）。预发布版本按 semver 的缺省规则：范围里没写预发布时不匹配。
 */
export function pluginVersionSatisfies(version: string, range: string): boolean {
    return semver.satisfies(version, range);
}
