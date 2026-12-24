/** 额度窗口写成人看的样子（docs/specs/agent/external-sessions.md 输出 23）：窗口的名字、还有多久重置。纯函数，时刻由调用方给。 */

import type {TextRef} from "@notnotype/nb-ui/text";

import {agentText} from "../shared/text";

const HOUR = 60;
const DAY = 24 * HOUR;
const MINUTE_MS = 60_000;

/** 窗口按长短起名，Codex 不给名字，各套餐的长短也不一样。 */
export function windowName(minutes: number | null): TextRef {
    if (minutes === null || minutes <= 0) return agentText("externalChats.usage.window.unknown");
    if (minutes === 7 * DAY) return agentText("externalChats.usage.window.week");
    if (minutes === DAY) return agentText("externalChats.usage.window.day");
    if (minutes % DAY === 0) return agentText("externalChats.usage.window.days", {count: minutes / DAY});
    if (minutes % HOUR === 0) return agentText("externalChats.usage.window.hours", {count: minutes / HOUR});
    return agentText("externalChats.usage.window.minutes", {count: minutes});
}

/** 还有多久重置，向上取整到分钟：写“1 分后”时一定还没到。 */
export function resetIn(resetsAt: number, now: number): TextRef {
    const left = Math.ceil((resetsAt - now) / MINUTE_MS);
    if (left <= 0) return agentText("externalChats.usage.resets.now");
    if (left >= DAY) return agentText("externalChats.usage.resets.days", {days: Math.floor(left / DAY), hours: Math.floor((left % DAY) / HOUR)});
    if (left >= HOUR) return agentText("externalChats.usage.resets.hours", {hours: Math.floor(left / HOUR), minutes: left % HOUR});
    return agentText("externalChats.usage.resets.minutes", {minutes: left});
}
