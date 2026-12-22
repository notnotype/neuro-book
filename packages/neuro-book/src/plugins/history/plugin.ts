import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

/**
 * 改动记账与撤回（docs/specs/workspace/history.md）：项目实例接管这本书的账本、向 `nbook.files` 的记账槽贡献记账者、提供
 * 远程服务 `nbook.history/project`；窗口里的撤回服务先结算编辑器里的文档再撤回。账本的数据与算法在 `@notnotype/nb-history`。
 */
export const descriptor: PluginDescriptor = {
    id: "nbook.history",
    version: PRODUCT_VERSION,
    locations: ["project", "browser"],
};
