/**
 * 版本写法与版本之间的先后、封禁范围，按 npm semver（docs/specs/runtime/plugin-manifest.md 的输入表）。读包说明与市场索引的
 * 几方都要同一套语义；“插件与某个宿主兼容不兼容”只有应用要判断，不在这里。
 *
 * 用 `semver` 包而不是 `Bun.semver`：后者把写错的范围当成匹配一切（`satisfies("0.1.0", "not a range")` 为 true），
 * 也没有写法校验；清单校验与兼容判断要用同一套语义。
 */

import type {VersionSyntax} from "@notnotype/nb-runtime/plugin-manifest";
import semver from "semver";

/**
 * 版本只接受规范写法：`semver.valid` 也接受 `v1.0.0` 与带首尾空白的写法并把它们规范成 `1.0.0`，而版本会当安装目录名、
 * 按字符串比较是否已安装，同一个版本有两种写法就会装成两个目录。规范写法带上构建元数据（`semver.valid` 会去掉它）。
 */
export function isCanonicalVersion(value: string): boolean {
    const parsed = semver.parse(value);
    return parsed !== null && `${parsed.version}${parsed.build.length > 0 ? `+${parsed.build.join(".")}` : ""}` === value;
}

export const npmVersions: VersionSyntax = {
    isVersion: isCanonicalVersion,
    isRange: (value) => semver.validRange(value) !== null,
};

/**
 * 两个合法版本的先后：大于 0 表示 `left` 更新。semver 的优先级不看构建元数据（`1.0.0+abc` 与 `1.0.0` 相等），这里再按
 * 构建元数据排出先后，两个不同的版本总有先后，不会把同优先级的另一个构建当成降级。
 */
export function compareVersions(left: string, right: string): number {
    return semver.compareBuild(left, right);
}

/**
 * 版本在不在市场封禁项的范围里（docs/specs/runtime/plugin-marketplace.md 输出 9）：`"*"` 是全部；范围包含预发布，
 * 否则 `*` 与 `>=1.0.0` 这类范围按 semver 的缺省规则放过 `2.0.0-beta.1`，封禁就能被预发布号绕开。范围写法读索引时已核对过，
 * 读不懂的范围当作不命中。
 */
export function versionInBanRange(version: string, range: string): boolean {
    return range === "*" || semver.satisfies(version, range, {includePrerelease: true});
}
