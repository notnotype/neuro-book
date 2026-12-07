/**
 * 新建会话时先选 Profile 的候选（docs/specs/agent/conversation.md 输出 1）：不隐藏、可用的；写作助手固定排第一，其余按目录顺序。
 * 目录顺序由插件登记的先后定、Spec 不保证，所以不靠它：别的 Profile 登记得早，也不能让选择框第一项悄悄换了人。
 */

import {MAIN_PROFILE} from "../shared/contracts";
import type {ProfileEntry} from "../shared/contracts";

export function pickableProfiles(entries: readonly ProfileEntry[]): readonly ProfileEntry[] {
    const available = entries.filter((profile) => profile.hidden !== true && profile.status === "ok");
    return [...available.filter((profile) => profile.key === MAIN_PROFILE), ...available.filter((profile) => profile.key !== MAIN_PROFILE)];
}
