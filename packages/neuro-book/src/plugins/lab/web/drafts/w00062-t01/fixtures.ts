/**
 * w00062 t01（小说站 novels.neurobook.net 站点外壳与账号站外壳对比）可交互原型场景登记（含 r1、r2、r3 与 r4）。
 */
import {defineLabFixture} from "../../fixtures/define";
import type NovelsShell from "./NovelsShell.vue";
import type SiteAccountShell from "./SiteAccountShell.vue";

type NovelsProps = InstanceType<typeof NovelsShell>["$props"];
type AccountProps = InstanceType<typeof SiteAccountShell>["$props"];
const novelsScene = (id: string, label: string, props: NovelsProps) => ({id, label, input: {props}});
const accountScene = (id: string, label: string, props: AccountProps) => ({id, label, input: {props}});
export const fixtures = [
    defineLabFixture<typeof NovelsShell>({
        component: "NovelsShell",
        scenes: [
            novelsScene("r1-home-user", "r1 首页（已登录）", {initialRoute: "home", initialRole: "user"}),
            novelsScene("r1-home-guest", "r1 首页（未登录）", {initialRoute: "home", initialRole: "guest"}),
            novelsScene("r1-me", "r1 用户中心 /me", {initialRoute: "me", initialRole: "user", initialMeSection: "profile"}),
            novelsScene("r1-studio", "r1 创作中心列表 /studio", {initialRoute: "studio", initialRole: "user"}),
            novelsScene("r1-workbench", "r1 创作工作台 /studio/:id", {initialRoute: "workbench", initialRole: "user", initialWorkId: "fog-harbor"}),
            novelsScene("r1-admin", "r1 管理页 /admin", {initialRoute: "admin", initialRole: "admin", initialAdminSection: "reviews"}),
            novelsScene("r1-reader", "r1 沉浸阅读器占位", {initialRoute: "reader", initialRole: "user", initialWorkId: "fog-harbor"}),
            novelsScene("r1-loading", "r1 慢网加载中途", {initialRoute: "home", initialRole: "user", initialLatencyMs: 1500, initialLoading: true}),
            novelsScene("r1-404", "r1 404 占位", {initialRoute: "not-found", initialRole: "user"}),
            novelsScene("r1-home-drawer", "r1 首页（移动端抽屉）", {initialRoute: "home", initialRole: "admin", mobileNav: "drawer"}),
            novelsScene("r1-home-drawer-open", "r1 首页（移动端抽屉展开）", {initialRoute: "home", initialRole: "admin", mobileNav: "drawer", initialDrawerOpen: true}),
            novelsScene("r1-me-drawer", "r1 用户中心（移动端抽屉）", {initialRoute: "me", initialRole: "user", mobileNav: "drawer", initialMeSection: "profile"}),
            novelsScene("r1-slide", "r1 首页（旧版短移 + 400ms 延迟）", {initialRoute: "home", initialRole: "admin", transition: "slide", initialLatencyMs: 400}),
            novelsScene("r2-home", "r2 首页（短横移）", {initialRoute: "home", initialRole: "user", mobileNav: "tabs", transition: "slide-short"}),
            novelsScene("r2-home-full", "r2 首页（整页推入）", {initialRoute: "home", initialRole: "user", mobileNav: "tabs", transition: "slide-full"}),
            novelsScene("r2-me", "r2 用户中心（资料）", {initialRoute: "me", initialRole: "user", initialMeSection: "profile", mobileNav: "tabs", transition: "slide-short"}),
            novelsScene("r2-me-shelf", "r2 用户中心（书架）", {initialRoute: "me", initialRole: "user", initialMeSection: "shelf", mobileNav: "tabs", transition: "slide-short"}),
            novelsScene("r2-admin", "r2 管理页（管理员）", {initialRoute: "admin", initialRole: "admin", initialAdminSection: "reviews", mobileNav: "tabs", transition: "slide-short"}),
            novelsScene("r2-loading", "r2 慢网加载中途", {initialRoute: "home", initialRole: "user", mobileNav: "tabs", transition: "slide-short", initialLatencyMs: 1500, initialLoading: true}),
            novelsScene("r2-motion-slow", "r2 动效慢放（×8）", {initialRoute: "home", initialRole: "user", mobileNav: "tabs", transition: "slide-short", motionScale: 8}),
            novelsScene("r3-me-profile-a", "r3 用户中心（资料 A · 单卡名刺）", {initialRoute: "me", initialRole: "user", initialMeSection: "profile", profileVariant: "a", mobileNav: "tabs", transition: "slide-full"}),
            novelsScene("r3-me-profile-b", "r3 用户中心（资料 B · 双卡分离）", {initialRoute: "me", initialRole: "user", initialMeSection: "profile", profileVariant: "b", mobileNav: "tabs", transition: "slide-full"}),
            novelsScene("r3-me-settings", "r3 用户中心（小说站设置）", {initialRoute: "me", initialRole: "user", initialMeSection: "settings", mobileNav: "tabs", transition: "slide-full"}),
            novelsScene("r3-me-shelf", "r3 用户中心（书架）", {initialRoute: "me", initialRole: "user", initialMeSection: "shelf", mobileNav: "tabs", transition: "slide-full"}),
            novelsScene("r3-me-history", "r3 用户中心（阅读历史）", {initialRoute: "me", initialRole: "user", initialMeSection: "history", mobileNav: "tabs", transition: "slide-full"}),
            novelsScene("r3-me-comments", "r3 用户中心（我的评论）", {initialRoute: "me", initialRole: "user", initialMeSection: "comments", mobileNav: "tabs", transition: "slide-full"}),
            novelsScene("r3-me-empty", "r3 用户中心（各节空态）", {initialRoute: "me", initialRole: "user", initialMeSection: "shelf", meEmpty: true, mobileNav: "tabs", transition: "slide-full"}),
            novelsScene("r4-home", "r4 首页（对齐 1160px 容器）", {initialRoute: "home", initialRole: "user", mobileNav: "tabs", transition: "crossfade"}),
            novelsScene("r4-me-profile", "r4 用户中心（资料 · 扉页双卡）", {initialRoute: "me", initialRole: "user", initialMeSection: "profile", profileVariant: "b", mobileNav: "tabs", transition: "crossfade"}),
            novelsScene("r4-me-shelf", "r4 用户中心（书架）", {initialRoute: "me", initialRole: "user", initialMeSection: "shelf", mobileNav: "tabs", transition: "crossfade"}),
            novelsScene("r4-me-history", "r4 用户中心（阅读历史）", {initialRoute: "me", initialRole: "user", initialMeSection: "history", mobileNav: "tabs", transition: "crossfade"}),
            novelsScene("r4-me-comments", "r4 用户中心（我的评论）", {initialRoute: "me", initialRole: "user", initialMeSection: "comments", mobileNav: "tabs", transition: "crossfade"}),
            novelsScene("r4-me-settings", "r4 用户中心（小说站设置）", {initialRoute: "me", initialRole: "user", initialMeSection: "settings", mobileNav: "tabs", transition: "crossfade"}),
            novelsScene("r4-me-empty", "r4 用户中心（空态）", {initialRoute: "me", initialRole: "user", initialMeSection: "shelf", meEmpty: true, mobileNav: "tabs", transition: "crossfade"}),
            novelsScene("r4-motion-slow", "r4 淡入淡出慢放（×8）", {initialRoute: "me", initialRole: "user", initialMeSection: "profile", profileVariant: "b", mobileNav: "tabs", transition: "crossfade", motionScale: 8}),
            novelsScene("r4-motion-slow-through", "r4 先淡出再淡入慢放（×8）", {initialRoute: "me", initialRole: "user", initialMeSection: "profile", profileVariant: "b", mobileNav: "tabs", transition: "fade-through", motionScale: 8}),
        ],
        load: async () => (await import("./NovelsShellFixture.vue")).default as never,
    }),
    defineLabFixture<typeof SiteAccountShell>({
        component: "SiteAccountShell",
        scenes: [
            accountScene("r2-account-sidebar", "r2 账号站（全高侧栏 · 资料）", {layout: "sidebar", initialRole: "user", initialSection: "profile", transition: "slide-short"}),
            accountScene("r2-account-header", "r2 账号站（顶栏+左导航 · 资料）", {layout: "header", initialRole: "user", initialSection: "profile", transition: "slide-short"}),
            accountScene("r2-account-admin-sidebar", "r2 账号站（全高侧栏 · 看板）", {layout: "sidebar", initialRole: "admin", initialSection: "admin-dashboard", transition: "slide-short"}),
            accountScene("r2-account-admin-header", "r2 账号站（顶栏+左导航 · 看板）", {layout: "header", initialRole: "admin", initialSection: "admin-dashboard", transition: "slide-short"}),
            accountScene("r4-account-profile", "r4 账号站（全高侧栏 · 资料）", {layout: "sidebar", initialRole: "user", initialSection: "profile", transition: "crossfade"}),
            accountScene("r4-account-sessions", "r4 账号站（全高侧栏 · 设备）", {layout: "sidebar", initialRole: "user", initialSection: "sessions", transition: "crossfade"}),
            accountScene("r5-account-profile", "r5 账号站（资料 · 完整用户）", {layout: "sidebar", initialRole: "user", initialSection: "profile", profilePreset: "r5-user"}),
            accountScene("r5-account-profile-new", "r5 账号站（资料 · 新注册待补邮箱）", {layout: "sidebar", initialRole: "user", initialSection: "profile", profilePreset: "r5-new", emailPending: true}),
            accountScene("r5-account-profile-admin", "r5 账号站（资料 · 管理员）", {layout: "sidebar", initialRole: "admin", initialSection: "profile", profilePreset: "r5-admin"}),
        ],
        load: async () => (await import("./SiteAccountShellFixture.vue")).default as never,
    }),
];
