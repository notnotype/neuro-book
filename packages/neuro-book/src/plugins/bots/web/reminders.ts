/**
 * 一个 bot 的主对话上要显示的提醒（docs/specs/bots/view.md 输出 9）：由服务端随 bot 数据推来的状态（`BotItem.health`）算出。
 * 只有“人设已变”带动作（应用 = 重新载入）：记忆读不了、frontmatter 写坏、放不全时重新载入也修不好，所以没有动作。文字是短句，状态栏窄时要放得下。
 */

import type {OwnerReminder} from "nbook/plugins/agent/shared/contracts";
import type {BoundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../locales/zh-CN.json";
import type {BotHealth, MemoryProblem} from "../shared/contracts";

const MEMORY_KEYS = {
    unreadable: "reminders.unreadable",
    frontmatter: "reminders.frontmatter",
    incomplete: "reminders.incomplete",
} as const satisfies Record<MemoryProblem, string>;

export function botReminders(health: BotHealth, t: BoundText<typeof zhCN>): readonly OwnerReminder[] {
    const reminders: OwnerReminder[] = [];
    if (health.personaChanged) reminders.push({id: "persona-changed", text: t("reminders.persona"), action: {kind: "reload", label: t("reminders.apply")}});
    // 几种记忆问题并成一块：窄宽放不下几块。只有一种时写具体的。
    if (health.memory.length > 0) reminders.push({id: "memory-problem", text: health.memory.length === 1 ? t(MEMORY_KEYS[health.memory[0]!]) : t("reminders.several")});
    return reminders;
}
