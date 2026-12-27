import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

/**
 * 全书多域查找与安全替换（docs/specs/search/search.md）：项目入口拥有搜索域贡献点 `search.providers`、正文卷章增量索引、
 * 逐章条件替换计划与世界讲述影响预检；浏览器入口提供 `searchClientKey`、检索命令与常驻检索页。
 */
export const descriptor: PluginDescriptor = {
    id: "nbook.search",
    version: PRODUCT_VERSION,
    locations: ["project", "browser"],
};
