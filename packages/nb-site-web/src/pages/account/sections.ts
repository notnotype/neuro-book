/**
 * 账号页的五节（w00037 t14 第 1 条：每节一个子页面 `/account/<节>`）。路由表按它写地址里允许的节名，外壳按它画侧栏里“我的账号”
 * 一组，账号页按它画当前那一节。路由表在入口块里，所以这里只放名字与文字键，不导入各节的组件。
 */

import type {SiteTextKey} from "../../text";

export type AccountSectionId = "profile" | "security" | "sessions" | "invites" | "apps";

export const ACCOUNT_SECTIONS: readonly {readonly id: AccountSectionId; readonly title: SiteTextKey; readonly icon: string}[] = [
    {id: "profile", title: "account.profile.title", icon: "i-lucide-user-round"},
    {id: "security", title: "account.security.title", icon: "i-lucide-shield"},
    {id: "sessions", title: "account.sessions.title", icon: "i-lucide-monitor-smartphone"},
    {id: "invites", title: "account.invites.title", icon: "i-lucide-user-plus"},
    {id: "apps", title: "account.apps.title", icon: "i-lucide-blocks"},
];

/** 地址里的节名；不是五节之一时回 `undefined`（路由表的参数正则已经挡住，这里给类型收窄）。 */
export function accountSectionOf(value: unknown): AccountSectionId | undefined {
    return ACCOUNT_SECTIONS.find((section) => section.id === value)?.id;
}
