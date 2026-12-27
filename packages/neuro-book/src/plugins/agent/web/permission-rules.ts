/**
 * “以后都允许”（permissions.md 输出 23）：从审批请求取要记的规则，加到用户规则的末尾。一批审批在同一拍里追加两条也不能互相盖掉，所以走
 * 写入队列（`setting-writes.ts`）。
 */

export {appendRules, createRulesWriter, rulesToRemember} from "../shared/permission-rules";
export type {RulesWriter} from "../shared/permission-rules";
