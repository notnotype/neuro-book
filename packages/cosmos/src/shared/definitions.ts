/**
 * 按运行位置（server / browser）从产品清单推导本侧需登记的插件定义。
 */

import type {RuntimeLocation} from "@notnotype/nb-runtime/lifecycle";
import type {PluginDefinition, PluginDescriptor} from "@notnotype/nb-runtime/plugins";

export function pluginsAt(location: RuntimeLocation, descriptors: ReadonlyArray<PluginDescriptor>): PluginDescriptor[] {
    return descriptors.filter((descriptor) => descriptor.locations.includes(location) || (descriptor.contributions ?? []).length > 0);
}

export function definitionAt(location: RuntimeLocation, descriptor: PluginDescriptor, definition: PluginDefinition | undefined): PluginDefinition {
    const contributions = descriptor.contributions ?? [];
    const points = descriptor.contributionPoints ?? [];
    if (!descriptor.locations.includes(location)) {
        return {
            id: descriptor.id,
            version: descriptor.version,
            entries: [],
            contributions,
            ...(points.length === 0 ? {} : {contributionPoints: points}),
        };
    }
    if (definition === undefined) {
        throw new Error(`清单中的插件 ${descriptor.id} 没有 ${location} 入口定义`);
    }
    if (definition.id !== descriptor.id) {
        throw new Error(`${location} 入口定义的插件 id ${definition.id} 与清单 ${descriptor.id} 不一致`);
    }
    return {
        ...definition,
        version: descriptor.version,
        ...(contributions.length === 0 ? {} : {contributions: [...(definition.contributions ?? []), ...contributions]}),
    };
}
