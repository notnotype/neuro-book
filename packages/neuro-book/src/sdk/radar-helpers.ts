/**
 * `nbook.radar` 的作者贡献助手（docs/specs/radar/data-layer.md 输入与前置条件 2、输出 1–2）：
 * 供第三方或扩展插件在服务端入口声明并交付开放扫榜数据源提供方（`RadarSourceProvider`）。
 */

import {isValidRadarSourceDeclaration, RADAR_SOURCES_POINT} from "nbook/plugins/radar/shared/point";
import type {RadarSourceDeclaration, RadarSourceProvider} from "nbook/plugins/radar/shared/point";

import {bound} from "./plugin";
import type {BoundImplementation, ContributionHelper, PluginBuilder} from "./plugin";

export interface RadarSourceHelper<Id extends string = string> extends ContributionHelper<typeof RADAR_SOURCES_POINT, Id, RadarSourceDeclaration> {
    readonly where: "anywhere";
    implement(provider: RadarSourceProvider): BoundImplementation<typeof RADAR_SOURCES_POINT, Id>;
}

/**
 * 声明一个扫榜平台数据源贡献（写进 `location: "server"` 入口的 `contributions`）。
 *
 * - 贡献 id 派生为 `${plugin.id}.source.${declaration.platform}`：同一插件重复登记同一 `platform` 由宿主按
 *   `duplicate-contribution` 拒绝；两个不同插件登记同一 `platform` 经不同贡献 id 到达 `nbook.radar`，触发两层冲突裁决与
 *   `radar.source-conflict` 诊断（radar.data-layer 输出 1）。
 * - 自动并入 `onStartup` 激活事件，确保服务端启动后数据源立即可见。
 */
export function radarSource<const Id extends string, const Platform extends string>(
    plugin: PluginBuilder<Id>,
    declaration: RadarSourceDeclaration & {readonly platform: Platform},
): RadarSourceHelper<`${Id}.source.${Platform}`> {
    if (!isValidRadarSourceDeclaration(declaration)) {
        throw new TypeError(
            `扫榜数据源声明 ${String((declaration as {platform?: unknown})?.platform ?? "<unknown>")} 不合契约：核对 platform 格式（^[a-z][a-z0-9_-]{1,31}$）、榜单与指标键绑定及 derivedRatio 引用`,
        );
    }
    const id = `${plugin.id}.source.${declaration.platform}` as const;
    if (id.length > 128) {
        throw new TypeError(`扫榜数据源贡献 id ${id} 超过 128 个字符`);
    }
    return {
        id,
        contribution: {
            capability: RADAR_SOURCES_POINT,
            id,
            declaration,
        },
        where: "anywhere",
        activationEvents: ["onStartup"],
        implement: (provider) => {
            if (provider.platform !== declaration.platform) {
                throw new TypeError(
                    `扫榜数据源 ${id} 的实现 platform（${provider.platform}）与声明 platform（${declaration.platform}）不一致`,
                );
            }
            return bound(RADAR_SOURCES_POINT, id, provider);
        },
    };
}
