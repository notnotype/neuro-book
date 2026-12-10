/**
 * 用户中心的五节（t01 定稿：`/me/<节>`，每节一个子页面）。路由表按它写地址里允许的节名，`MePage` 按它画左侧导航与当前节。
 * 这里只放名字与文字键，不导入各节的组件：路由表在入口块里，节的组件在 `/me` 自己的代码块里。
 */
import type {NovelsTextKey} from "../../text";

export type MeSectionId = "profile" | "shelf" | "history" | "comments" | "settings";

export const ME_SECTIONS: readonly {readonly id: MeSectionId; readonly title: NovelsTextKey; readonly icon: string}[] = [
    {id: "profile", title: "me.nav.profile", icon: "i-lucide-user-round"},
    {id: "shelf", title: "me.nav.shelf", icon: "i-lucide-bookmark"},
    {id: "history", title: "me.nav.history", icon: "i-lucide-history"},
    {id: "comments", title: "me.nav.comments", icon: "i-lucide-message-square"},
    {id: "settings", title: "me.nav.settings", icon: "i-lucide-settings-2"},
];

/** 地址里的节名；不是五节之一时回 `undefined`（路由表的参数正则已经挡住，这里给类型收窄）。 */
export function meSectionOf(value: unknown): MeSectionId | undefined {
    return ME_SECTIONS.find((section) => section.id === value)?.id;
}
