/**
 * w00062 t04 作者公开主页原型样本数据。
 *
 * - 作品条目与封面 SVG 资源直接复用 `w00062-t03/samples.ts` 的前 12 部作品（保留长书名、
 *   无封面素纸护封、无标签、多种连载状态与创作标注等边界），统一署名到样本作者“林青”。
 * - 顶栏账号菜单复用 `w00062-t01` / `w00062-t03` 的外壳数据；账号头像仅出现在顶栏用户菜单中，
 *   不进入作者公开主页正文与页头。
 */
import sampleAvatarLinxi from "../w00062-t01/sample-avatar-linxi.svg";
import type {ShellUser} from "../w00062-t01/samples";
import {
    DISCOVER_MOBILE_TABS,
    DISCOVER_NAV_ITEMS,
    DISCOVER_USER_FOOTER_ITEMS,
    DISCOVER_USER_MENU_ITEMS,
    SAMPLE_DISCOVER_WORKS,
} from "../w00062-t03/samples";
import {resolveAuthorPenName, type AuthorRecord, type DiscoverWork} from "./model";

export {DISCOVER_MOBILE_TABS, DISCOVER_NAV_ITEMS, DISCOVER_USER_FOOTER_ITEMS, DISCOVER_USER_MENU_ITEMS};

export const UNKNOWN_AUTHOR_USERNAME = "wuciren";

/** 默认样本作者（笔名 2 字，简介 49 字，桌面 34em 与手机 390 下均为克制两行）。 */
export const SAMPLE_AUTHOR_DEFAULT: AuthorRecord = {
    id: 101,
    username: "linqing",
    accountDisplayName: "林青河",
    penName: "林青",
    bio: "长居东南旧港，写无钟之城、失散账簿与停航冬夜里的普通人。早年在地方志馆整理过六年旧报与盐运册页。",
};

/** 长度边界样本作者（笔名 18 字、简介 154 字，均位于 24 / 160 字上限之内）。 */
export const SAMPLE_AUTHOR_LONG: AuthorRecord = {
    id: 102,
    username: "nanhai-shoudeng",
    accountDisplayName: "沈知远",
    penName: "南海旧港气象站第三任夜班守灯人",
    bio: "写海港志怪、地方档案与慢节奏长篇，关心大雾封航之后的日常秩序，以及旧物如何在几代人手里留下并不准确的证词。多数篇目起于一份过期的时刻表、半张水文记录或地方县志里一笔带过的地名勘误。平时散步、修旧磁带、摘录气象年鉴，有空便把没说完的章节慢慢接上，不赶连载日更，完结后通常会回头通校一遍标点。",
};

/** 模拟作者本人已登录时的顶栏账号信息（不渲染进作者页头）。 */
export const SAMPLE_OWNER_SHELL_USER: ShellUser = {
    id: "u-linqing",
    displayName: "林青",
    username: "linqing",
    avatarUrl: sampleAvatarLinxi,
    bio: "",
    website: "",
    role: "user",
    initial: "青",
    joinedAt: "2024-09-18",
};

/** 基于 t03 前 12 部公开作品生成归属指定作者的作品样本。 */
export function buildSampleAuthorWorks(author: AuthorRecord, count: number): DiscoverWork[] {
    const displayName = resolveAuthorPenName(author.penName, author.accountDisplayName);
    const clamped = Math.max(0, Math.min(count, 12));
    return SAMPLE_DISCOVER_WORKS.slice(0, clamped).map((work) => ({
        ...work,
        author: {
            id: author.id,
            username: author.username,
            displayName,
        },
    }));
}
