/**
 * 权限规则的写入队列与“以后都允许”（docs/specs/agent/permissions.md 输出 23）：前后端共用纯函数与 `SettingsService` 串行 CAS 写入器。
 * 外部调用的“以后都允许”由服务端在确认待批事项仍有效并胜出时原子落盘，避免已拒绝或已过期的迟到点击污染用户规则。
 */

import type {SettingDefinition, SettingsService, SettingWriteResult} from "nbook/shared/settings";

import type {Rule} from "./permissions";
import {agentSettings} from "./settings";

export interface SettingWriter<T> {
    /** 写的那一刻对当时的值求改动。别处抢先写了（另一个窗口、设置文件）就按新值再求一次，只重试一次。 */
    edit(change: (current: T) => T): Promise<SettingWriteResult>;
}

export function createSettingWriter<T>(settings: SettingsService, setting: SettingDefinition<T>): SettingWriter<T> {
    let queue: Promise<unknown> = Promise.resolve();
    const enqueue = (write: () => Promise<SettingWriteResult>): Promise<SettingWriteResult> => {
        const result = queue.then(write);
        queue = result.catch(() => undefined);
        return result;
    };
    const writeOnce = (change: (current: T) => T): Promise<SettingWriteResult> => {
        const {value, user} = settings.inspect(setting);
        return settings.update(setting, change(value as T) as never, {expect: {value: user.status === "ok" ? user.value : undefined}});
    };
    return {
        edit: (change) => enqueue(async () => {
            const first = await writeOnce(change);
            return first.ok || first.code !== "conflict" ? first : writeOnce(change);
        }),
    };
}

/**
 * “以后都允许”要写进用户规则的（permissions.md 输出 23、28）：
 * - `remember === false` 时不能记；
 * - 询问来自用户或作品规则（`cause.kind === "rule"`）时，追加到用户规则末尾也盖不过那条询问，不写；
 * - 有 `remember.rules` 时记那组规则，否则记整个工具。
 */
export function rulesToRemember(request: {readonly tool?: string; readonly remember?: unknown; readonly cause?: unknown}): readonly Rule[] {
    const remember = request.remember;
    if (remember === false) return [];
    if (typeof request.cause === "object" && request.cause !== null && (request.cause as {kind?: unknown}).kind === "rule") return [];
    if (typeof remember === "object" && remember !== null && "rules" in remember && Array.isArray(remember.rules)) return remember.rules as Rule[];
    return request.tool === undefined ? [] : [{tool: request.tool, action: "allow"}];
}

/** 加在末尾：第一条命中算数，放在末尾才不会盖过已有的拒绝。一样的不重复写。 */
export function samePermissionRule(left: Rule, right: Rule): boolean {
    return JSON.stringify([left.tool, left.when, left.action, left.reason]) === JSON.stringify([right.tool, right.when, right.action, right.reason]);
}

export function appendRules(rules: readonly Rule[], added: readonly Rule[]): readonly Rule[] {
    const same = (left: Rule, right: Rule): boolean => JSON.stringify([left.tool, left.when, left.action]) === JSON.stringify([right.tool, right.when, right.action]);
    return added.reduce((list, rule) => (list.some((item) => same(item, rule)) ? list : [...list, rule]), rules);
}

/** 撤回一条与目标内容一致的规则（优先按索引对准，若并发写挪了位置则退回删除第一条内容相同的规则）。 */
export function removeRule(rules: readonly Rule[], target: Rule, hintIndex?: number): readonly Rule[] {
    if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < rules.length && samePermissionRule(rules[hintIndex]!, target)) {
        return [...rules.slice(0, hintIndex), ...rules.slice(hintIndex + 1)];
    }
    const index = rules.findIndex((item) => samePermissionRule(item, target));
    return index < 0 ? rules : [...rules.slice(0, index), ...rules.slice(index + 1)];
}

export interface RulesWriter {
    /** 加到末尾。别处抢先写了（另一个窗口、设置文件）就按新值再合并一次。 */
    append(rules: readonly Rule[]): Promise<SettingWriteResult>;
    /** 从用户规则里撤回指定的一条。 */
    revoke(target: Rule, hintIndex?: number): Promise<SettingWriteResult>;
}

export function createRulesWriter(settings: SettingsService): RulesWriter {
    const writer = createSettingWriter(settings, agentSettings.settings.permissionRules);
    return {
        append: (rules) => writer.edit((current) => appendRules(current, rules) as Rule[]),
        revoke: (target, hintIndex) => writer.edit((current) => removeRule(current, target, hintIndex) as Rule[]),
    };
}
