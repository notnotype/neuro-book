/**
 * “以后都允许”（permissions.md 输出 23）：从审批请求取要记的规则，加到用户规则的末尾。一批审批在同一拍里追加两条也不能互相盖掉，所以走
 * 写入队列（`setting-writes.ts`）。
 */

import type {SettingsService, SettingWriteResult} from "nbook/shared/settings";

import type {Rule} from "../shared/permissions";
import {agentSettings} from "../shared/settings";
import {createSettingWriter} from "./setting-writes";

/**
 * “以后都允许”要写进用户规则的（permissions.md 输出 23）：内核请求里 `remember` 的规则；没有时（不看命令的工具）记整个工具。
 * `false` 是这次不能记，界面本来就没有这个按钮。
 */
export function rulesToRemember(request: {readonly tool?: string; readonly remember?: unknown}): readonly Rule[] {
    const remember = request.remember;
    if (remember === false) return [];
    if (typeof remember === "object" && remember !== null && "rules" in remember && Array.isArray(remember.rules)) return remember.rules as Rule[];
    return request.tool === undefined ? [] : [{tool: request.tool, action: "allow"}];
}

/** 加在末尾：第一条命中算数，放在末尾才不会盖过已有的拒绝。一样的不重复写。 */
export function appendRules(rules: readonly Rule[], added: readonly Rule[]): readonly Rule[] {
    const same = (left: Rule, right: Rule): boolean => JSON.stringify([left.tool, left.when, left.action]) === JSON.stringify([right.tool, right.when, right.action]);
    return added.reduce((list, rule) => (list.some((item) => same(item, rule)) ? list : [...list, rule]), rules);
}

export interface RulesWriter {
    /** 加到末尾。别处抢先写了（另一个窗口、设置文件）就按新值再合并一次。 */
    append(rules: readonly Rule[]): Promise<SettingWriteResult>;
}

export function createRulesWriter(settings: SettingsService): RulesWriter {
    const writer = createSettingWriter(settings, agentSettings.settings.permissionRules);
    return {append: (rules) => writer.edit((current) => appendRules(current, rules) as Rule[])};
}
