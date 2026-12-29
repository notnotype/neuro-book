/**
 * 报告里“工具”字段的归类（docs/specs/feedback/issue-reports.md 输出 3）：模型写的工具名或运行层传来的工具 id 是自由/异构文字，
 * 只有认得出是内置工具、内置 `eval` 对象/方法或内置模块/子命令时才规范化写出，其余折成固定的词（第三方插件记 `plugin`，
 * 认不出的记 `other`），开发者看不到第三方插件的名字，也不会收到模型编的任何别的字符串。
 */

import type {ToolCatalogEntry} from "nbook/plugins/agent/shared/contracts";

/** 内置插件的 id 以它开头；第三方插件的 id 不能以它开头（`agent.contributions` 的 id 前缀规则）。 */
const BUILTIN_PREFIX = "nbook.";

/** 目录读不到（没有 `nbook.agent`、门面作废）、或认不出是哪个工具时的归类。 */
export const UNCLASSIFIED_TOOL = "other";
/** 第三方插件的工具。 */
export const PLUGIN_TOOL = "plugin";

/** 内置非工具模块/子系统白名单（不含第三方插件名，避免非具体工具的故障全部掉进 `other`）。 */
const BUILTIN_MODULES: ReadonlySet<string> = new Set([
    "cli",
    "ui",
    "workbench",
    "editor",
    "provider",
    "model",
    "agent",
    "harness",
    "compaction",
    "subagent",
    "skills",
    "rules",
    "memory",
    "mcp",
    "canon",
    "plot",
    "story",
    "workflow",
    "files",
    "storage",
    "resources",
    "projects",
    "search",
    "radar",
    "bots",
    "feedback",
    "telemetry",
    "settings",
    "stickers",
    "history",
    "time",
    "docs",
    "plugin-platform",
    "nbook",
    "nbstory",
]);

/** 内置 CLI 主命令及其允许的子命令白名单（绝不放行自由参数，防止泄露项目名或路径）。 */
const BUILTIN_CLI_BINARIES: ReadonlySet<string> = new Set(["nbook", "nbstory"]);
const BUILTIN_CLI_SUBCOMMANDS: ReadonlySet<string> = new Set([
    "tool",
    "tools",
    "check",
    "fix",
    "serve",
    "mcp",
    "story",
    "canon",
    "plot",
    "project",
    "projects",
    "session",
    "sessions",
    "plugin",
    "plugins",
    "profile",
    "profiles",
    "skill",
    "skills",
    "workflow",
    "help",
    "version",
    "status",
    "config",
    "init",
    "export",
    "import",
    "search",
    "query",
    "validate",
]);

const isBuiltin = (entry: ToolCatalogEntry): boolean => entry.plugin.startsWith(BUILTIN_PREFIX);

/** 把一个内置目录项归一成稳定名称：全局对象方法写成 `<对象>.<方法>`，其余写成 `providerName`。 */
const canonicalName = (entry: ToolCatalogEntry): string => (entry.object === undefined ? entry.providerName : `${entry.object.name}.${entry.object.method}`);

/** 宽松键：统一小写并把 `-` 与 `_` 折成 `_`，用于容忍模型写错大小写或连字符。 */
const foldKey = (value: string): string => value.toLowerCase().replaceAll("-", "_");

/** 贡献 id 的末段（例如 `nbook.agent.edit-replace` → `edit-replace`）。 */
const idTail = (id: string): string => {
    const dot = id.lastIndexOf(".");
    return dot >= 0 ? id.slice(dot + 1) : id;
};

/** 匹配内置 CLI 子命令写法（如 `nbook tool`、`nbstory query`），返回规范小写写法，不匹配返回 null。 */
function matchBuiltinCli(tool: string): string | null {
    const parts = tool.toLowerCase().split(/\s+/u).filter((part) => part !== "");
    if (parts.length !== 2) return null;
    const [bin, sub] = parts;
    if (bin !== undefined && sub !== undefined && BUILTIN_CLI_BINARIES.has(bin) && BUILTIN_CLI_SUBCOMMANDS.has(sub)) {
        return `${bin} ${sub}`;
    }
    return null;
}

/**
 * `tool` 已去掉首尾空白。顺序：
 * 1. 按目录精确匹配 `providerName`、`<对象名>.<方法名>` 或完整贡献 `id`：内置的写出规范名，第三方的记 `plugin`；
 * 2. 按大小写与 `-`/`_` 折叠匹配目录里的 `providerName`、`<对象名>.<方法名>`、`<对象名>_<方法名>` 或贡献 id 末段：内置写出规范名，第三方记 `plugin`；
 * 3. 只写了已登记的全局对象名（如 `canon`、`ui`）：有内置插件登记它时写出对象名，只有第三方时记 `plugin`；
 * 4. 内置模块白名单（如 `cli`、`provider`、`compaction`）或内置 CLI 子命令白名单（如 `nbook tool`）：写出规范小写名；
 * 5. 都不是：`other`。
 * `catalog` 为 null 时跳过前 3 步（仍可识别第 4 步的静态内置模块/子命令，普通工具名记 `other`）。
 */
export function toolKindOf(catalog: readonly ToolCatalogEntry[] | null, tool: string): string {
    const trimmed = tool.trim();
    if (trimmed === "") return UNCLASSIFIED_TOOL;

    if (catalog !== null) {
        // 1. 精确匹配 providerName
        const byProvider = catalog.find((entry) => entry.providerName === trimmed);
        if (byProvider !== undefined) return isBuiltin(byProvider) ? trimmed : PLUGIN_TOOL;

        // 2. 精确匹配 <对象名>.<方法名>
        const dot = trimmed.indexOf(".");
        if (dot > 0) {
            const object = trimmed.slice(0, dot);
            const method = trimmed.slice(dot + 1);
            const byObjectMethod = catalog.find((entry) => entry.object?.name === object && entry.object.method === method);
            if (byObjectMethod !== undefined) return isBuiltin(byObjectMethod) ? `${object}.${method}` : PLUGIN_TOOL;
        }

        // 3. 精确匹配完整贡献 id（例如内核 toolResult.data.tool 传来的 `nbook.agent.edit-replace` 或 `nbook.canon.canon-chapters`）
        const byId = catalog.find((entry) => entry.id === trimmed);
        if (byId !== undefined) return isBuiltin(byId) ? canonicalName(byId) : PLUGIN_TOOL;

        // 4. 大小写 / 连字符容错匹配（如 `Read`、`edit-replace`、`Canon.Chapters`、`ask-form`）
        const folded = foldKey(trimmed);
        const byLoose = catalog.find((entry) => {
            if (foldKey(entry.providerName) === folded) return true;
            if (foldKey(idTail(entry.id)) === folded) return true;
            if (entry.object !== undefined) {
                const dotted = `${entry.object.name}.${entry.object.method}`;
                const underscored = `${entry.object.name}_${entry.object.method}`;
                if (foldKey(dotted) === folded || foldKey(underscored) === folded) return true;
            }
            return false;
        });
        if (byLoose !== undefined) return isBuiltin(byLoose) ? canonicalName(byLoose) : PLUGIN_TOOL;

        // 5. 只写了已登记的 eval 全局对象名（如 `canon`、`ui`）
        const lower = trimmed.toLowerCase();
        const objectMatches = catalog.filter((entry) => entry.object?.name.toLowerCase() === lower);
        if (objectMatches.length > 0) {
            const builtinObj = objectMatches.find(isBuiltin);
            return builtinObj !== undefined ? builtinObj.object!.name : PLUGIN_TOOL;
        }
    }

    // 6. 静态内置模块或内置 CLI 子命令白名单
    const lower = trimmed.toLowerCase();
    if (BUILTIN_MODULES.has(lower)) return lower;
    const cli = matchBuiltinCli(trimmed);
    if (cli !== null) return cli;

    return UNCLASSIFIED_TOOL;
}
