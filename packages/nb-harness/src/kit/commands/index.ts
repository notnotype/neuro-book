/**
 * `@notnotype/nb-harness/kit/commands`：命令方言（docs/specs/agent/permissions.md 的“命令与方言”）。审批钩子按它把一段命令拆成规则要看的
 * 单条命令与写重定向；放在审批之下，免得审批依赖工具。
 */

export {createBashDialect} from "./bash-dialect.js";
export type {CommandDialect, CommandRedirect, OpaqueCommand, ParsedCommand, SimpleCommand} from "./bash-dialect.js";
export {createDialects} from "./dialects.js";
export type {Dialects} from "./dialects.js";
