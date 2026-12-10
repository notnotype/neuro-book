/**
 * 报告里“工具”字段的归类（docs/specs/feedback/issue-reports.md 输出 3）：模型写的工具名是自由文字，只有认得出是内置的才照写，
 * 其余折成固定的词，开发者看不到第三方插件的名字，也不会收到模型编的任何别的字符串。纯函数：目录由调用方从 `agentKey.toolCatalog()` 取。
 */

import type {ToolCatalogEntry} from "nbook/plugins/agent/shared/contracts";

/** 内置插件的 id 以它开头；第三方插件的 id 不能以它开头（`agent.contributions` 的 id 前缀规则）。 */
const BUILTIN_PREFIX = "nbook.";

/** 目录读不到（没有 `nbook.agent`、门面作废）、或认不出是哪个工具时的归类。 */
export const UNCLASSIFIED_TOOL = "other";
/** 第三方插件的工具。 */
export const PLUGIN_TOOL = "plugin";

const isBuiltin = (entry: ToolCatalogEntry): boolean => entry.plugin.startsWith(BUILTIN_PREFIX);

/**
 * `tool` 已去掉首尾空白。顺序：
 * 1. 按交给模型的名字（`providerName`）在目录里找：内置插件的工具照写，第三方的记 `plugin`；
 * 2. 形如 `<对象名>.<方法名>`、对象与方法都已登记：内置插件登记的照写，第三方的记 `plugin`（同第 1 条：不泄露第三方插件的对象名）；
 * 3. 都不是：`other`。
 * `catalog` 为 null 表示目录读不到。
 */
export function toolKindOf(catalog: readonly ToolCatalogEntry[] | null, tool: string): string {
    if (catalog === null) return UNCLASSIFIED_TOOL;
    const named = catalog.find((entry) => entry.providerName === tool);
    if (named !== undefined) return isBuiltin(named) ? tool : PLUGIN_TOOL;
    const dot = tool.indexOf(".");
    if (dot > 0) {
        const object = tool.slice(0, dot);
        const method = tool.slice(dot + 1);
        const registered = catalog.find((entry) => entry.object?.name === object && entry.object.method === method);
        if (registered !== undefined) return isBuiltin(registered) ? tool : PLUGIN_TOOL;
    }
    return UNCLASSIFIED_TOOL;
}
