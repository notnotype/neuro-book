/**
 * 安装预览里的市场信息（docs/specs/runtime/plugin-marketplace.md 输出 7）：来源记录里只有索引地址，市场的显示名、是否官方与索引
 * 自称的发布者要按地址去市场缓存里查。服务端（插件页的预览）与命令行共用，所以放在这里而不是预览的计算里：预览的计算只看
 * 安装源，不读市场。
 *
 * 发布者以清单的发布者段为准；索引写的发布者与它不同才另给 `marketPublisher`，免得用户把市场的说法当成插件真正的发布者。
 */

import type {Origin} from "../../shared/origin";
import type {InstallPreview} from "../../shared/types";
import type {MarketEntry} from "./markets";

export function marketOfPreview(entries: ReadonlyArray<MarketEntry>, preview: {readonly id: string; readonly publisher: string; readonly origin: Origin}): InstallPreview["market"] {
    if (preview.origin.kind !== "market") return undefined;
    const {market: url} = preview.origin;
    const entry = entries.find((candidate) => candidate.url === url);
    if (entry === undefined) return undefined;
    const written = entry.cache?.index.plugins.find((plugin) => plugin.id === preview.id)?.publisher?.name;
    return {
        key: entry.key,
        displayName: entry.cache === null ? null : (entry.cache.index.displayName ?? (entry.cache.index.name === "" ? null : entry.cache.index.name)),
        official: entry.official,
        ...(written === undefined || written === preview.publisher ? {} : {marketPublisher: written}),
    };
}
