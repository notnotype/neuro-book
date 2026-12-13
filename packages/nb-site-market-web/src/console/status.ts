import type {PluginSummary} from "@notnotype/nb-site-market-contract/constants";

/** 插件状态行上显示的一枚状态。优先级：检查中、已下架、来源待批准、未验证，其余是已验证。 */
export type PluginStatusKind = "checking" | "delisted" | "sourcePending" | "unverified" | "verified";

export function pluginStatusKind(plugin: Pick<PluginSummary, "checking" | "delisted" | "sourcePending" | "verified">): PluginStatusKind {
    if (plugin.checking) return "checking";
    if (plugin.delisted) return "delisted";
    if (plugin.sourcePending !== null) return "sourcePending";
    return plugin.verified ? "verified" : "unverified";
}

export const STATUS_TONE: Record<PluginStatusKind, "neutral" | "info" | "success" | "warning"> = {
    checking: "info",
    delisted: "neutral",
    sourcePending: "warning",
    unverified: "warning",
    verified: "success",
};
